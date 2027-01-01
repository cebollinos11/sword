/**
 * Its own Attacks: starting one (`startAttack`, `chooseDirection`, `chooseFeint`), playing it out (`pressOn`,
 * `playFeint`), when it swings (`beatOf`, `goesFor`), and Kicks (`kicks`).
 */
import * as DMath from '../../detMath';
import { type Action, type Direction, effectOn, type FighterState, type Intent, mirrorDirection, type SimState, stompMeasures, stompReaches, TICK_SECONDS, type Vec2 } from '../../sim';
import { giantStomp, isGiant } from '../../tuning';
import type { Ally, Beat, Enemy, Sighting, TeamView } from './types';
import { LUNGE_POKE, SWING_IN, SWING_IN_HOLD, THRUST_REACH, ZERO } from './constants';
import { type AiContext, attacksOf, blend, chance, circling, closeStep, defenceless, guardOf, lungeReach, pick, random, randomAttack, swingReach, thrustReach } from './context';
import { ownTimings } from './sight';
import { hazardBehind, safeMove, wallBehind } from './safety';
import { allyBehind, allyInLine, narrowLine } from './team';
import { ballBand, spinAim, spinOn } from './spin';
import { unpinch } from './footwork';
import { sweepOdds } from './sweep';
import { answerTo } from './specialSeen';
import { hasShaft, headLands, headStep, swingAt } from './head';
import { SHIELD_KICK_RATE, raisedShield, shieldBlock, shieldOf } from './shield';

/** A target backing off faster than this fraction of walk speed is backing out (`whiffCheck`). */
const BACKING_OUT = 0.1;

/**
 * Rhythm: a beat needs a sum of BEAT_ROLLS uniforms of pace; at BEAT_PAUSE it pauses one to two beats more first, and at
 * BEAT_DOUBLE it is a double threat. With the pauses, a beat needs 1 on average: the coin flip's own mean wait, whatever
 * its tactic or range does to the pace on the way.
 */
const BEAT_ROLLS = 3;
const BEAT_PAUSE = 0.15;
const BEAT_DOUBLE = 0.2;
const BEAT = 1 / (1 + BEAT_PAUSE * 1.5);

/** Spun up as far as it aims, it walks in to Release for at most this many Ticks more, then lets the spin go into a Block. */
const SPIN_PATIENCE = 60;

/**
 * Footwork in close (`closeFootwork`, times these shares of a walk): through its own Wind-up and Release it steps across
 * the line at SWING_SIDESTEP, keeping REACH_KEEP (m) inside its reach; backing out of Recovery, it veers off the line at RECOVERY_SIDESTEP.
 */
const SWING_SIDESTEP = 0.5;
const REACH_KEEP = 0.15;
const RECOVERY_SIDESTEP = 0.6;

/** A Feint switches Direction this many Ticks after the press, plus up to FEINT_DELAY_SPREAD more (rolled). */
const FEINT_DELAY_MIN = 4;
const FEINT_DELAY_SPREAD = 10;

/** It Feints at least this share of its Attacks at an enemy with a Primed Blade it has read: a plain swing is what that one wants to Block. */
const FEINT_PRIMED = 0.5;

/**
 * When its next Attack from its spacing comes (`rhythm`, rolled once per Attack): the pace it needs, bell-shaped about
 * the coin flip's mean wait (BEAT_ROLLS uniforms), now and then with a pause first (BEAT_PAUSE), or as a double threat
 * (BEAT_DOUBLE); whether it swings from out of reach when it comes is the mistake. Not timed, the coin flip it was.
 */
export function beatOf(ctx: AiContext): Beat {
  if (ctx.memory.beat) return ctx.memory.beat;
  if (!chance(ctx, ctx.skill.rhythm)) return (ctx.memory.beat = { timed: false, need: 0, done: 0, double: false, wild: false });
  let sum = 0;
  for (let k = 0; k < BEAT_ROLLS; k++) sum += random(ctx);
  let need = (sum / BEAT_ROLLS) * 2 * BEAT;
  if (random(ctx) < BEAT_PAUSE) need += BEAT * (1 + random(ctx));
  const double = random(ctx) < BEAT_DOUBLE;
  return (ctx.memory.beat = { timed: true, need, done: 0, double, wild: chance(ctx, ctx.skill.mistakeRate) });
}

/** Whether to go for the opening it sees on `fighter` (rolled once per opening, at `punish`). */
export function goesFor(ctx: AiContext, fighter: number, seenTick: number): boolean {
  const o = ctx.memory.opening;
  const same = o && o.fighter === fighter && o.seen >= seenTick - 1;
  const go = same ? o.go : chance(ctx, ctx.skill.punish);
  const fits = same ? o.fits : chance(ctx, ctx.skill.punishFits);
  ctx.memory.opening = { fighter, seen: seenTick, go, fits };
  return go;
}

/**
 * Whether to Kick `target` this Tick: at `kickRate`, when it was last seen moving and is within `kickRange`
 * (the chance is lost at `mistakeRate`), four times as readily with a drop, Lava or Water behind it, twice with a Wall to slam it into; a
 * mistimed Kick from just beyond it, within `attackRange`, is the mistake. A shield-bearer it Kicks moving or not (a Kick always knocks
 * it down), and SHIELD_KICK_RATE times as readily behind a raised shield. Never at an opponent in a Knockdown (`stompDowned` is for that), nor, wary (`AiContext.wary`), with
 * one of its `mates` where the Kick would slide it (`allyBehind`). Draws from the generator only when a Kick is possible.
 */
export function kicks(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, mates: readonly Ally[], enemies: readonly Enemy[] = []): boolean {
  const { kickRange, attackRange } = ctx.tuning.ai;
  const { kickRate, mistakeRate } = ctx.skill;
  if (isGiant(self.size)) return tramples(ctx, self, target, dist, enemies);
  // No Kick knocks a giant down.
  if (isGiant(target.size)) return false;
  // A Kick knocks a shield-bearer down moving or not; behind a raised shield it is turtling, so it Kicks it SHIELD_KICK_RATE times as readily.
  const shielded = !!shieldOf(ctx, target);
  if (kickRate <= 0 || !(target.moving || shielded) || target.action.kind === 'Knockdown' || dist > attackRange) return false;
  // Wary (the party's AIs), never into a mate: its Knockdown would knock the mate down too.
  if (ctx.wary && allyBehind(ctx, mates, target, toward)) return false;
  if (dist > kickRange) return random(ctx) < kickRate * mistakeRate;
  const behind = ctx.skill.footwork <= 0 ? 1 : hazardBehind(ctx, state, target, toward) ? 4 : wallBehind(ctx, state, target, toward) ? 2 : 1;
  const turtle = raisedShield(ctx, target) ? SHIELD_KICK_RATE : 1;
  return random(ctx) < Math.min(1, kickRate * (1 - mistakeRate) * behind * turtle);
}

/** A giant Stomps at an enemy on its feet from no further than this share of how far off it picks whom it comes down on (its Stomp's `range`): what it sees is a Reaction Time old. */
const TRAMPLE_IN = 0.85;

/**
 * Whether a giant Stomps this Tick (its Kick: `src/sim/groundStomp.ts`) at `target`, on its feet: at `kickRate`, moving or not, as many times as readily as there are
 * `enemies` its shock would reach. Nothing is its `mistakeRate`'s here: a Stomp misses often enough. Draws only with `target` in range.
 */
function tramples(ctx: AiContext, self: FighterState, target: Sighting, dist: number, enemies: readonly Enemy[]): boolean {
  if (ctx.skill.kickRate <= 0 || target.airborne || target.action.kind === 'Knockdown' || dist > stompMeasures(self, ctx.tuning).range * TRAMPLE_IN) return false;
  const reach = stompReaches(self, giantStomp(ctx.tuning).stomp).shock;
  const near = enemies.filter(({ o, level }) => level && o.action.kind !== 'Knockdown' && DMath.hypot(o.position.x - target.position.x, o.position.z - target.position.z) <= reach).length;
  return chance(ctx, Math.min(1, ctx.skill.kickRate * Math.max(1, near)));
}

/** An Attack to make: its Direction, and whether it is a leg sweep. */
export interface Swing {
  readonly direction: Direction;
  readonly sweep: boolean;
}

/**
 * How to attack `target`: around the Direction it guards (a shield guards them all: any), Overhead or Thrust against a Crouch or
 * a Fighter in the air (or `narrow`, with an ally beside its line), often a Thrust (the longest reach) from the edge of
 * its reach; with a Weapon that lunges, the lunge from beyond a poke's reach and mostly the poke within it; a random one on a mistake. Now and then, when one suits (`sweepOdds`), a leg sweep: a Left or Right it does not guard. With a
 * shaft, at `headKeep`, one whose Head lands from where it stands (`headLands`).
 */
export function chooseSwing(ctx: AiContext, self: FighterState, target: Sighting, dist: number, narrow = false): Swing {
  const swing = (direction: Direction, sweep = false): Swing => ({ direction, sweep });
  if (chance(ctx, ctx.skill.mistakeRate)) return swing(randomAttack(ctx, self));
  const guard = shieldBlock(ctx, target) || pierces(ctx, self) ? null : guardOf(target.action);
  let options: readonly Direction[] = attacksOf(ctx, self).filter((d) => guard === null || mirrorDirection(d) !== guard);
  if (narrow || target.crouch > 0.5 || target.airborne || target.action.kind === 'Knockdown') {
    const high = options.filter((d) => d === 'Overhead' || d === 'Thrust');
    if (high.length > 0) options = high;
  }
  const sides = options.filter((d) => d === 'Left' || d === 'Right');
  if (sides.length > 0 && chance(ctx, sweepOdds(ctx, self, target, dist))) return swing(pick(ctx, sides), true);
  if (hasShaft(ctx.tuning, self.weapon) && chance(ctx, ctx.skill.headKeep)) options = headLands(ctx, self, options, dist);
  if (options.length > 1 && options.includes('Thrust') && lungeReach(ctx, self) !== null) {
    // Beyond a poke's reach only its lunge gets there; within it, mostly the poke (LUNGE_POKE).
    const poke = dist <= swingReach(ctx, self) + THRUST_REACH && random(ctx) < LUNGE_POKE;
    return swing(poke ? pick(ctx, options.filter((d) => d !== 'Thrust')) : 'Thrust');
  }
  if (options.includes('Thrust') && dist > swingReach(ctx, self) - 0.1 && random(ctx) < 0.6) return swing('Thrust');
  return swing(pick(ctx, options));
}

/** Whether no Block stops its own blade just now (its own `unblockable` effect): it swings at a guard as at none, and Feints around none. */
const pierces = (ctx: AiContext, self: FighterState): boolean => self.special !== undefined && effectOn(self, ctx.tuning)?.unblockable === true;

/** The Direction alone of `chooseSwing`: for a Chain or an answer that has no use for a leg sweep. */
export const chooseDirection = (ctx: AiContext, self: FighterState, target: Sighting, dist: number, narrow = false): Direction => chooseSwing(ctx, self, target, dist, narrow).direction;

/**
 * Press attack: in `direction`, or one chosen against the target's guard. With `swingIn` it may hold the
 * Wind-up while it closes in. At `feintRate` it plans to Feint this Attack into another Direction, unless it is
 * `timed` (its Release must come when it was pressed for), the target cannot Block anyway (`defenceless`), or holds a shield in a Block
 * (it guards every Direction: nothing to Feint around). Pressed from its own shield Block, or while lowering it, the plan is `lowering`:
 * attack stays held until the Attack starts (`pendingSwing`). A leg `sweep` (its own choice, or with a `direction` as given) the plan keeps too.
 */
export function startAttack(ctx: AiContext, tick: number, self: FighterState, target: Sighting, dist: number, base: Intent, opts: { direction?: Direction; sweep?: boolean; swingIn?: boolean; holdJump?: number; timed?: boolean; double?: boolean; releaseAt?: number; wave?: 'high' | 'low' } = {}): Intent {
  // No blow does anything to it, and it has read that.
  if (answerTo(ctx, target)?.spare) return base;
  const { direction, sweep } = opts.direction ? { direction: opts.direction, sweep: opts.sweep === true } : chooseSwing(ctx, self, target, dist, narrowLine(ctx, self));
  if (!opts.timed && !defenceless(target) && !shieldBlock(ctx, target) && !pierces(ctx, self) && chance(ctx, answerTo(ctx, target)?.feint ? Math.max(FEINT_PRIMED, ctx.skill.feintRate) : ctx.skill.feintRate)) {
    const at = tick + FEINT_DELAY_MIN + Math.floor(random(ctx) * (FEINT_DELAY_SPREAD + 1));
    ctx.memory.feintPlan = { from: direction, into: chooseFeint(ctx, self, target, direction), at };
  }
  const whiff = !opts.timed && chance(ctx, ctx.skill.whiffCheck);
  const team = ctx.memory.turn === true;
  ctx.memory.turn = null;
  const spin = opts.timed ? 0 : spinAim(ctx, self, target);
  const lowering = shieldOf(ctx, self) !== undefined && (self.action.kind === 'Block' || self.shieldLoweredAt !== undefined);
  const planned = opts.swingIn || ctx.skill.chainRate > 0 || ctx.skill.feintRate > 0 || whiff || team || opts.double || spin > 0 || lowering || opts.releaseAt !== undefined || opts.wave !== undefined || sweep;
  const holdJumpUntil = opts.holdJump === undefined ? -1 : tick + opts.holdJump;
  ctx.memory.attackPlan = planned
    ? {
        direction,
        holdUntil: opts.swingIn ? tick + SWING_IN_HOLD : -1,
        ...(opts.releaseAt !== undefined ? { releaseAt: opts.releaseAt } : {}),
        reFeintRolled: false,
        chainRolled: false,
        chain: null,
        chainHeld: false,
        holdJumpUntil,
        whiff,
        team,
        ...(opts.double ? { double: true } : {}),
        ...(spin > 0 ? { spin, spinUntil: tick + spin + SPIN_PATIENCE } : {}),
        ...(lowering ? { lowering: true } : {}),
        ...(opts.wave ? { wave: opts.wave } : {}),
        ...(sweep ? { sweep: true } : {}),
      }
    : null;
  return { ...base, attack: true, direction };
}

/** The Direction to Feint `from` into: one its Weapon Attacks in, around the target's guard, never `from` itself. */
function chooseFeint(ctx: AiContext, self: FighterState, target: Sighting, from: Direction): Direction {
  const guard = shieldBlock(ctx, target) ? null : guardOf(target.action);
  const options = attacksOf(ctx, self).filter((d) => d !== from && (guard === null || mirrorDirection(d) !== guard));
  return options.length > 0 ? pick(ctx, options) : randomAttack(ctx, self, from);
}

/**
 * Its own Attack under way. Wind-up: hold it while it closes in (swinging into the Attack), Feint away
 * from a Block it sees raised against it, else let it Release. Release: walk on into it. Recovery: Chain
 * another Attack while the target is still in reach, or step back out of reach. Played as one of a team
 * (`AttackPlan.team`), it takes its turn without a Chain when others share its target or an ally is in its swing line.
 */
export function pressOn(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, base: Intent, team: TeamView | null): Intent {
  const a = self.action as Extract<Action, { kind: 'Attack' }>;
  const tick = state.tick;
  let plan = ctx.memory.attackPlan;
  if (plan && plan.direction !== a.direction && !plan.chain) plan = ctx.memory.attackPlan = { ...plan, direction: a.direction };
  const myReach = swingReach(ctx, self) + (a.direction === 'Thrust' ? thrustReach(ctx, self) : 0);
  const closeIn = dist > swingAt(ctx, self, a.direction) ? toward : ZERO;
  // Its step through its Wind-up and Release: to where its Head lands, or walking in and then across the line.
  const stride = (): Vec2 => safeMove(ctx, state, self, headStride(ctx, state, self, a.direction, target, toward, team !== null) ?? (closeIn === ZERO ? closeStepOf(ctx, state, self, a.direction, dist, myReach, toward, team !== null) : closeIn));
  const inLine = plan?.team === true && team !== null && allyInLine(ctx, self, team, toward, dist, myReach);
  if (a.phase === 'Wind-up') {
    // At one it now wastes no blow on (an Aegis raised under its swing): let it go into a Block.
    if (answerTo(ctx, target)?.spare) return { ...base, block: true, direction: a.direction };
    const guard = guardOf(target.action);
    if (plan && !plan.reFeintRolled && guard === mirrorDirection(a.direction) && !shieldBlock(ctx, target) && !pierces(ctx, self)) {
      const go = chance(ctx, Math.min(1, ctx.skill.feintRate * 2));
      plan = ctx.memory.attackPlan = { ...plan, reFeintRolled: true };
      if (go) {
        const into = chooseFeint(ctx, self, target, a.direction);
        ctx.memory.attackPlan = { ...plan, direction: into };
        return { ...base, attack: true, direction: into, move: closeIn };
      }
    }
    const spun = plan?.spin !== undefined ? spinOn(ctx, state, self, a, plan, target, dist, toward, base, team) : null;
    if (spun) return spun;
    if (plan?.releaseAt !== undefined && tick < plan.releaseAt) return { ...base, attack: true, direction: a.direction, move: self.air ? toward : safeMove(ctx, state, self, toward) };
    if (plan && tick < plan.holdUntil && dist > myReach - 0.05) return { ...base, attack: true, direction: a.direction, move: self.air ? toward : safeMove(ctx, state, self, toward) };
    // About to Release at a target seen backing out of reach: hold on while it may close in, else Feint into a Block.
    if (plan?.whiff && !self.air && backingOut(ctx, self, target, dist, toward, a.direction, myReach)) {
      if (tick < plan.holdUntil) return { ...base, attack: true, direction: a.direction, move: safeMove(ctx, state, self, toward) };
      return { ...base, block: true, direction: a.direction };
    }
    return { ...base, move: self.air ? toward : stride() };
  }
  // A spin pays only at the ball's reach: it stands its ground through the Release rather than walk on into shaft range.
  const spinning = plan?.spin !== undefined && dist <= ballBand(ctx, self, a.direction).hi;
  if (a.phase === 'Release') return { ...base, move: self.air ? toward : spinning ? ZERO : stride() };
  // Recovery.
  if (plan && (ctx.skill.chainRate > 0 || plan.double)) {
    if (!plan.chainRolled) {
      // A double threat always Chains.
      const p = plan.double ? 1 : ctx.skill.chainRate * (ctx.memory.tactic.mode === 'Pressure' ? 1.5 : 1) * (a.landed ? 1.2 : 1);
      const chain = chance(ctx, Math.min(1, p)) ? chooseDirection(ctx, self, target, dist) : null;
      plan = ctx.memory.attackPlan = { ...plan, chainRolled: true, chain };
    }
    const myTurn = !plan.team || team === null || (team.on.length < 2 && !inLine);
    if (plan.chain && myTurn && !answerTo(ctx, target)?.back && dist <= swingReach(ctx, self) + SWING_IN * 0.5 && target.action.kind !== 'Knockdown') {
      ctx.memory.attackPlan = { ...plan, chainHeld: true };
      return { ...base, attack: true, direction: plan.chain, move: safeMove(ctx, state, self, closeIn) };
    }
    ctx.memory.attackPlan = { ...plan, chainHeld: false };
  }
  // Not Chaining, in a pincer (`keepInView`): out of it, back out of its target's reach.
  const out = unpinch(ctx, state, self, Math.max(dist, swingReach(ctx, target) + 0.2), ctx.skill.footwork);
  if (out) return { ...base, move: out };
  // Not Chaining: step back out of a counter, if it is cautious (an effect of its own running, it makes the most of it).
  if (ctx.skill.caution > 0 && !(self.special && effectOn(self, ctx.tuning)) && (ctx.memory.tactic.mode !== 'Pressure' || !a.landed) && dist < swingReach(ctx, target) + 0.2) {
    return { ...base, move: safeMove(ctx, state, self, blend(toward, -ctx.skill.caution, circling(ctx) * RECOVERY_SIDESTEP * closeStep(ctx, team !== null))) };
  }
  return base;
}

/**
 * Its step through its own Wind-up and Release with a shaft (`headKeep`): along the line to where its Head lands (`headStep`), and across it into the
 * cut as `swingStep`, but out of a pincer (`keepInView`) at that distance. Null without `headKeep`, or a shaft.
 */
function headStride(ctx: AiContext, state: SimState, self: FighterState, direction: Direction, target: Sighting, toward: Vec2, flanking: boolean): Vec2 | null {
  const radial = headStep(ctx, state, self, direction, target, toward);
  if (radial === null) return null;
  return unpinch(ctx, state, self, swingAt(ctx, self, direction), ctx.skill.closeFootwork) ?? blend(toward, radial, across(ctx, direction, flanking));
}

/** Its step through its own Wind-up and Release in close: out of a pincer (`keepInView`), keeping its target in reach, else `swingStep`. */
function closeStepOf(ctx: AiContext, state: SimState, self: FighterState, direction: Direction, dist: number, myReach: number, toward: Vec2, flanking: boolean): Vec2 {
  return unpinch(ctx, state, self, myReach - REACH_KEEP, ctx.skill.closeFootwork) ?? swingStep(ctx, direction, dist, myReach, toward, flanking);
}

/**
 * Its step through its own Wind-up and Release in close (`closeFootwork`, SWING_SIDESTEP of it): across the line into the cut
 * (a Right sweeps to its left, so it steps left; a Left, right; an Overhead or Thrust, the side it circles), so the
 * body's way adds to the blade's, pulled back in when the step would take it out of `myReach`.
 */
function swingStep(ctx: AiContext, direction: Direction, dist: number, myReach: number, toward: Vec2, flanking: boolean): Vec2 {
  const side = across(ctx, direction, flanking);
  if (side === 0) return ZERO;
  return blend(toward, Math.max(0, Math.min(1, (dist - (myReach - REACH_KEEP)) * 2.5)), side);
}

/** How far across the line it steps into the cut (`closeFootwork`, SWING_SIDESTEP of it), positive to its right. */
const across = (ctx: AiContext, direction: Direction, flanking: boolean): number =>
  (direction === 'Right' ? -1 : direction === 'Left' ? 1 : circling(ctx)) * SWING_SIDESTEP * closeStep(ctx, flanking);

/**
 * Whether its own Wind-up in `direction` is about to Release (its last Tick before the held pose, or held) at `target`
 * seen backing off, and the target, carrying on as seen (since it was seen) while it walks on after it from now (as
 * `pressOn` does from beyond `swingAt`), will be beyond `myReach` by the middle of the Release.
 */
function backingOut(ctx: AiContext, self: FighterState, target: Sighting, dist: number, toward: Vec2, direction: Direction, myReach: number): boolean {
  const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
  if (self.motion.tick < windUpEnd - 1) return false;
  const step = ctx.tuning.fighter.walkSpeed * TICK_SECONDS;
  const away = target.velocity.x * toward.x + target.velocity.z * toward.z;
  if (away <= BACKING_OUT * step) return false;
  const after = dist > swingAt(ctx, self, direction) ? step : 0;
  // It saw the target Reaction Time ago; its own walk from now on.
  const ticks = 1 + Math.ceil((releaseEnd - windUpEnd) / 2);
  return dist + away * (ctx.reactionTicks + ticks) - after * ticks > myReach;
}

/** While a planned Feint's Wind-up runs: hold attack, then switch Direction (the Feint) and let the new Attack Release. */
export function playFeint(ctx: AiContext, tick: number, self: Action, base: Intent): Intent | null {
  const plan = ctx.memory.feintPlan;
  if (!plan) return null;
  if (self.kind !== 'Attack' || self.phase !== 'Wind-up' || self.direction !== plan.from) {
    ctx.memory.feintPlan = null;
    return null;
  }
  if (tick < plan.at) return { ...base, attack: true, direction: plan.from };
  ctx.memory.feintPlan = null;
  if (ctx.memory.attackPlan) ctx.memory.attackPlan = { ...ctx.memory.attackPlan, direction: plan.into };
  return { ...base, attack: true, direction: plan.into };
}
