/**
 * A Spin-up (the Flail): how far it spins an Attack up and where the ball lands (`spinAim`, `ballBand`), playing its own
 * spin (`spinOn`), and reading an enemy's (`spinUnder`, `readSpin`).
 */
import { type Action, type Direction, type FighterState, type Intent, mirrorDirection, type SimState, TICK_SECONDS, type Vec2 } from '../../sim';
import { attackDirection, hasShield, type Size, spinUpChargeTicks, weaponByName } from '../../tuning';
import type { AttackPlan, DefencePlan, Sighting, TeamView } from './types';
import { CHAMBER_AT, SWING_IN, ZERO } from './constants';
import { type AiContext, aimedAt, chance, defenceless, guardOf, swingReach, unit, thrustReach } from './context';
import { openingLeft, ownTimings, seenTimings } from './sight';
import { safeMove } from './safety';
import { allyInLine, teamRoll } from './team';

/**
 * With a Spin-up (the Flail), where the ball lands on a body, per Direction: from `lo` to `hi` (m, × Size) beyond its reach
 * (`swingReach`; negative: inside it), as `src/sim/flail.test.ts` measures its swings standing (Overhead 2.1 to 2.2 m, Left 1.7 to
 * 2.1 m, Right 1.9 to 2.1 m at standard Size). Closer only the shaft lands, and a spin pays nothing; further it whiffs.
 */
const SPIN_BALL: Readonly<Record<Direction, { readonly lo: number; readonly hi: number }>> = {
  Overhead: { lo: 0.08, hi: 0.22 },
  Left: { lo: -0.3, hi: 0.1 },
  Right: { lo: -0.1, hi: 0.1 },
  Thrust: { lo: -0.3, hi: 0.1 },
};

/** The charge (Ticks) it spins an Attack of its own up to (`spinHold` of full; at a shield-bearer `target`, full), or 0: no Spin-up, or no knob. */
export function spinAim(ctx: AiContext, self: FighterState, target?: { readonly weapon: string }): number {
  if (ctx.skill.spinHold <= 0) return 0;
  // At a shield, only a full Heavy Blow breaks it or pushes it back: it spins all the way up.
  const hold = target && hasShield(ctx.tuning, target.weapon) ? 1 : ctx.skill.spinHold;
  return Math.round(hold * spinUpChargeTicks(weaponByName(ctx.tuning, self.weapon)));
}

/**
 * Its own Wind-up with a Spin-up planned (`AttackPlan.spin`), no enemy Attack coming (`spinUnder` has those). Short of
 * its aim, it spins on (holds the Wind-up) while it has room (`spinRoom`), and while the target stands behind a Block that
 * meets it (a shield's meets every one); a target open in the ball's reach, it lets go. It never stands spinning where only the shaft lands: it backs out
 * to the ball's reach (or, with no safe way back, lets go). Spun up, it walks in and Releases at the ball's reach; a target
 * still out of reach SPIN_PATIENCE Ticks after, it lets the spin go into a Block rather than swing at air. Null: Release (or
 * whatever `pressOn` does next).
 */
export function spinOn(ctx: AiContext, state: SimState, self: FighterState, a: Extract<Action, { kind: 'Attack' }>, plan: AttackPlan, target: Sighting, dist: number, toward: Vec2, base: Intent, team: TeamView | null): Intent | null {
  if (self.air || plan.spin === undefined || plan.spinUntil === undefined) return null;
  const { lo, hi } = ballBand(ctx, self, a.direction);
  const hold = (move: Vec2): Intent => ({ ...base, attack: true, direction: a.direction, move });
  // Spun as long as it will: it lets the spin go into a Block rather than swing at air or with the shaft.
  if (state.tick >= plan.spinUntil) return dist > hi || dist < lo ? { ...base, block: true, direction: a.direction } : null;
  // Where only the shaft lands: back out to the ball's reach (with no safe way back, let go).
  if (dist < lo) {
    const back = safeMove(ctx, state, self, { x: -toward.x, z: -toward.z });
    return back.x === 0 && back.z === 0 ? null : hold(back);
  }
  const charge = a.charge ?? 0;
  if (charge >= plan.spin) return dist > hi ? hold(safeMove(ctx, state, self, toward)) : null;
  if (dist > hi) return hold(dist > hi + SWING_IN ? safeMove(ctx, state, self, toward) : ZERO);
  if (spinRoom(ctx, self, a, plan.spin - charge, target, team)) return hold(ZERO);
  return guardOf(target.action) === mirrorDirection(a.direction) || (target.action.kind === 'Block' && hasShield(ctx.tuning, target.weapon)) ? hold(ZERO) : null;
}

/** Where its ball lands in `direction` (`SPIN_BALL`), as distances (m) from its target. */
export function ballBand(ctx: AiContext, self: { readonly weapon: string; readonly size?: Size | undefined }, direction: Direction): { lo: number; hi: number } {
  const reach = swingReach(ctx, self);
  const k = self.size?.height ?? 1;
  return { lo: reach + SPIN_BALL[direction].lo * k, hi: reach + SPIN_BALL[direction].hi * k };
}

/**
 * Whether `target`, in its reach, leaves it room to spin `left` Ticks more and still land: Staggered for longer than that and
 * the Release's way to contact, lying in a Knockdown (not yet Rising), Sheathed (or Sheathing, Drawing), or facing an ally
 * on it and not itself.
 */
function spinRoom(ctx: AiContext, self: FighterState, a: Extract<Action, { kind: 'Attack' }>, left: number, target: Sighting, team: TeamView | null): boolean {
  const t = target.action;
  if (t.kind === 'Stagger') {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, a.direction);
    return openingLeft(ctx, target) > left + Math.ceil((releaseEnd - windUpEnd) / 2);
  }
  return (t.kind === 'Knockdown' && t.phase !== 'Rising') || defenceless(target) || team?.exposed === true;
}

/**
 * Its own spin under way (`AttackPlan.spin`) against `seen`'s Attack coming: one busy with an ally (not aimed at it), or
 * whose Release (as far as its pose shows) comes after its spin is done, it spins on through; one that would Release inside
 * what is left of its spin, it lets go at once if it is at its held pose with the attacker in its reach (an Outpace). Null:
 * defend as ever (it may still Outpace, or Feint into a Block, which drops the spin).
 */
export function spinUnder(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, base: Intent, team: TeamView | null): Intent | null {
  const own = self.action;
  const plan = ctx.memory.attackPlan;
  if (own.kind !== 'Attack' || own.phase !== 'Wind-up' || plan?.spin === undefined || plan.spinUntil === undefined || self.air || state.tick >= plan.spinUntil) return null;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  if (atk.phase !== 'Wind-up') return null;
  const left = plan.spin - (own.charge ?? 0);
  const theirs = seenTimings(ctx, seen, atk.direction, atk.rear);
  const theirRelease = Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks);
  const mine = ownTimings(ctx, self, own.direction);
  // Each blow lands about half its Release after it lets go: its own after the spin it has left, theirs after their Release.
  const myContact = Math.ceil((mine.releaseEnd - mine.windUpEnd) / 2);
  const theirContact = Math.ceil((theirs.releaseEnd - theirs.windUpEnd) / 2);
  if (left > 0 && (theirRelease + theirContact > left + myContact || !aimedAt(seen, self))) return { ...base, attack: true, direction: own.direction };
  if (self.motion.tick < mine.windUpEnd || flat > ballBand(ctx, self, own.direction).hi) return null;
  // Played as one of a team, it lets no spin go with an ally in its swing line.
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  if (team !== null && teamRoll(ctx) && allyInLine(ctx, self, team, toward, flat, swingReach(ctx, self), own.direction)) return null;
  ctx.memory.defencePlan = { attacker, attackStart: seen.attackStart!, kind: 'Outpace', direction: mirrorDirection(atk.direction), pressAt: -1 };
  return base;
}

/**
 * Reading the spin of `seen`'s Attack (a Weapon with a Spin-up): once the charge it sees reaches `ai.spinThreat` of full in
 * the Wind-up, it rolls once (`spinRespect`) to read it. Read, rather than stand and Block a Heavy Blow, it hits first if its
 * own Wind-up Releases before the spin could land (Outpace), Chambers a Wind-up still rising to its held pose (a spin Feinted
 * into a new Direction, or one full from its first Tick) if its Weapon can answer it, `press` Ticks into its Release, and otherwise steps out of the spinner's reach (Back).
 */
export function readSpin(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, meets: Direction, team: TeamView | null, press: () => number = () => CHAMBER_AT): void {
  const plan = ctx.memory.defencePlan!;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  if (plan.spinRead !== undefined || ctx.skill.spinRespect <= 0 || atk.phase !== 'Wind-up') return;
  const full = spinUpChargeTicks(weaponByName(ctx.tuning, seen.weapon));
  if (full === 0 || (atk.charge ?? 0) < (ctx.tuning.ai.spinThreat ?? 1) * full) return;
  if (!chance(ctx, ctx.skill.spinRespect)) {
    ctx.memory.defencePlan = { ...plan, spinRead: false };
    return;
  }
  const { raiseAt: _late, ...rest } = plan;
  const read = (kind: DefencePlan['kind'], pressAt = -1): void => {
    ctx.memory.defencePlan = { ...rest, kind, direction: meets, pressAt, spinRead: true };
    if (kind !== 'Outpace') ctx.memory.attackPlan = null;
  };
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  const swings = team === null || !teamRoll(ctx) || !allyInLine(ctx, self, team, toward, flat, swingReach(ctx, self), 'Left');
  const theirs = seenTimings(ctx, seen, atk.direction, atk.rear);
  const theirRelease = Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks);
  const own = self.action;
  if (swings && own.kind === 'Attack' && own.phase === 'Wind-up' && flat <= swingReach(ctx, self) + (own.direction === 'Thrust' ? thrustReach(ctx, self) : 0)) {
    // The spin lands no sooner than its Release's way to contact, and its walk into reach.
    const walk = Math.max(0, flat - ballBand(ctx, seen, atk.direction).hi) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
    const lands = theirRelease + Math.ceil((theirs.releaseEnd - theirs.windUpEnd) / 2) + walk;
    // Its own blow lands its Wind-up's rest and about half its Release from now.
    const mine = ownTimings(ctx, self, own.direction);
    if (Math.max(0, mine.windUpEnd - self.motion.tick) + Math.ceil((mine.releaseEnd - mine.windUpEnd) / 2) < lands) return read('Outpace');
  }
  const canChamber = attackDirection(weaponByName(ctx.tuning, self.weapon), meets) === meets;
  if (seen.motionTick < theirs.windUpEnd && own.kind === 'Idle' && !self.air && !self.sheathed && swings && canChamber) {
    const release = state.tick - ctx.reactionTicks + theirs.windUpEnd - 1 - seen.motionTick;
    if (release + CHAMBER_AT > state.tick) return read('Chamber', Math.max(state.tick + 1, release + press()));
  }
  read('Back');
}
