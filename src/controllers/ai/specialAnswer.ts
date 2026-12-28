/**
 * What it does as an enemy's cast or hold it has read comes at it (`answerSpecial`; docs/plans/specials.md, Stage 5): hits first, or gets out of its way. And the
 * Kick it gives one no blow hurts (`shoves`). A Whirlwind is `whirlwind.ts`'s, a running effect answered wherever it swings, Blocks and steps (`specialSeen.ts`).
 * It counts on what anyone who knows the game does (how long a Wind-up it sees still takes), never on more than it sees.
 */
import { castOf, castTimings, type FighterState, groundBelow, holdOf, holdReach, holdTimings, type Intent, nextRound, shockReaches, type SimState, TICK_SECONDS, ticksToLand, type Vec2, weaponless } from '../../sim';
import { atan2Angle } from '../../math';
import type { CastSpecial, HoldSpecial } from '../../tuning';
import type { Enemy, Sighting, TeamView } from './types';
import { DEG, LEVEL, ZERO } from './constants';
import { type AiContext, blend, chance, swingReach, unit, world } from './context';
import { hazardBehind, retreat, safeMove } from './safety';
import { narrowLine, turnOf } from './team';
import { ownTimings } from './sight';
import { chooseDirection, startAttack } from './attack';
import { SHOTS_TO } from './specialTable';
import { answerTo, reaching, reads } from './specialSeen';

/** It Jumps a shock from this many Ticks before its moment, and no later than this many: off the ground too soon it lands on it, too late it has not left it. */
const JUMP_EARLY = 22;
const JUMP_LATE = 9;
/** ...at this chance per Tick, so its timing is a person's: a little different each time, and now and then too late. */
const JUMP_RATE = 0.2;

/** It ducks a `high` hold from this many Ticks before it reaches out, at this chance per Tick: now and then too late, as a person is. */
const DUCK_EARLY = 12;
const DUCK_RATE = 0.2;

/** It steps this much (m) clear of a shock's edge, or of where a hold would reach. */
const CLEAR = 0.15;

/** With no Weapon to Block with, or no time, it keeps this far (degrees) out of a fan's spread. */
const FAN_MARGIN = 5;

/** Off a hold's facing by this much (degrees) more than it catches, it is not the one reached for. */
const REACH_MARGIN = 20;

/** The chance per Tick that it Kicks one it wastes no blow on (an Aegis) with a hazard behind it. */
const SHOVE_RATE = 0.25;

/** Facing one it wastes no blow on, near enough: a Kick into the hazard behind it (it still slides), or null. */
export const shoves = (ctx: AiContext, state: SimState, target: Sighting, dist: number, toward: Vec2): boolean =>
  ctx.skill.kickRate > 0 && dist <= ctx.tuning.ai.kickRange && hazardBehind(ctx, state, target, toward) && chance(ctx, SHOVE_RATE);

/** What `answerSpecial` works from. */
interface Threat {
  readonly state: SimState;
  readonly self: FighterState;
  readonly o: Sighting;
  /** It is level enough to be fought (`Enemy.near`). */
  readonly near: boolean;
  readonly flat: number;
  readonly toward: Vec2;
  readonly base: Intent;
  readonly team: TeamView | null;
}

/**
 * A cast or a hold that it reads coming at it, met Idle or in a Block, or in a Wind-up it breaks off: it hits first if its own blow lands in time (`strikesFirst`), and
 * else a shock it walks out of or Jumps, a fan it Blocks (raised as the knives leave the hand, or none counts), a hold it steps back from, or Jumps (one that comes
 * `high` it ducks), for no Block stops one. Null: nothing to answer. The nearest is answered.
 */
export function answerSpecial(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent, team: TeamView | null): Intent | null {
  if (ctx.memory.specialReads.length === 0 || self.air) return null;
  const own = self.action;
  const winding = own.kind === 'Attack' && own.phase === 'Wind-up';
  if (own.kind !== 'Idle' && own.kind !== 'Block' && !winding && own.kind !== 'Punch') return null;
  for (const { o, i, flat, near } of enemies) {
    // One up in a Jump is out of the way of everything but its slam, that comes down with it.
    const leaping = o.airborne && o.action.kind === 'Cast' && castOf(o.action, ctx.tuning).shock !== undefined;
    if ((!near && !leaping) || !reads(ctx, i)) continue;
    const t: Threat = { state, self, o, near, flat, toward: unit({ x: o.position.x - self.position.x, z: o.position.z - self.position.z }), base: aimAt(o, flat), team };
    const a = o.action;
    let met: Intent | null = null;
    if (a.kind === 'Cast') {
      const special = castOf(a, ctx.tuning);
      const left = castTimings(ctx.tuning, o.weapon, special).releaseEnd - o.motionTick - ctx.reactionTicks;
      const slam = special.shock ? slamOf(ctx, t, left) : null;
      met = (slam && slam.left > 0 ? fromShock(ctx, slam.t, special, slam.left, slam.ground) : null) ?? (special.shots ? fromShots(ctx, t, special, i, left, nextRound(special, castTimings(ctx.tuning, o.weapon, special), o.motionTick + ctx.reactionTicks) !== null) : null);
    } else if (reaching(a) && a.phase !== 'Recovery') met = fromHold(ctx, t, holdOf(a, ctx.tuning));
    if (!met) continue;
    ctx.memory.feintPlan = null;
    if (!met.attack) ctx.memory.attackPlan = null;
    // A Wind-up of its own it Feints into a Block first: from there it is free the Tick after.
    return winding && !met.attack ? { ...t.base, block: true, direction: own.direction } : met;
  }
  return null;
}

/** An Attack begun now that lands on `t.o` within `left` Ticks, or its own Wind-up going on, if that does; null when neither does. */
function strikesFirst(ctx: AiContext, t: Threat, left: number): Intent | null {
  const { state, self, o, flat, toward, base, team } = t;
  if (!t.near || weaponless(self) || self.sheathed || answerTo(ctx, o)?.spare) return null;
  const reach = swingReach(ctx, self);
  const own = self.action;
  const lands = (direction: Parameters<typeof ownTimings>[2], done: number): boolean => {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
    const walk = Math.ceil(Math.max(0, flat - reach) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
    return Math.max(windUpEnd - done, walk) + Math.ceil((releaseEnd - windUpEnd) / 2) < left;
  };
  if (own.kind === 'Attack') return lands(own.direction, self.motion.tick) ? { ...base, direction: own.direction, move: flat > reach ? toward : ZERO } : null;
  if (own.kind !== 'Idle' || turnOf(ctx, state.tick, self, team, toward, reach).line) return null;
  const direction = chooseDirection(ctx, self, o, flat, narrowLine(ctx, self));
  return lands(direction, 0) ? startAttack(ctx, state.tick, self, o, flat, flat > reach ? { ...base, move: toward } : base, { swingIn: flat > reach, direction, timed: true }) : null;
}

/** How far (m) it backs away in `ticks`, facing what it backs away from. */
const backedIn = (ctx: AiContext, ticks: number): number => Math.max(0, ticks) * ctx.tuning.fighter.walkSpeed * ctx.tuning.fighter.backwardWalkFactor * TICK_SECONDS;

const backOff = (ctx: AiContext, t: Threat): Intent => ({ ...t.base, move: retreat(ctx, t.state, t.self, { x: -t.toward.x, z: -t.toward.z }) });

/** Where and when a slam `left` Ticks off comes down: from the ground, where its wielder stands; from a Jump, as it lands, going on as it is seen to fly. */
function slamOf(ctx: AiContext, t: Threat, left: number): { readonly t: Threat; readonly left: number; readonly ground: number } {
  const { o, self, state } = t;
  if (!o.airborne) return { t, left, ground: o.y };
  const { tuning, arena } = world(ctx, state);
  const under = groundBelow(arena, o.position.x, o.position.z, o.y)?.y ?? o.y;
  const lands = Math.max(left, ticksToLand(o.y, o.rise / TICK_SECONDS, under, tuning) - ctx.reactionTicks);
  const ahead = Math.max(0, lands + ctx.reactionTicks);
  const position = { x: o.position.x + o.velocity.x * ahead, z: o.position.z + o.velocity.z * ahead };
  const ground = groundBelow(arena, position.x, position.z, o.y)?.y;
  // Off the edge of what it can stand on it does not get: where it is, then.
  if (ground === undefined) return { t, left: lands, ground: under };
  const to = { x: position.x - self.position.x, z: position.z - self.position.z };
  return { t: { ...t, o: { ...o, position }, flat: Math.hypot(to.x, to.z), toward: unit(to) }, left: lands, ground };
}

/** A shock `left` Ticks off, from ground at height `ground`. */
function fromShock(ctx: AiContext, t: Threat, special: CastSpecial, left: number, ground: number): Intent | null {
  const { state, self, o, flat, base } = t;
  const shock = special.shock!;
  const { tuning, arena } = world(ctx, state);
  if (!shockReaches({ ...shock, radius: shock.radius + CLEAR }, { x: o.position.x, y: ground, z: o.position.z }, self, arena, tuning)) return flat <= shock.radius + 1 ? { ...base, move: ZERO } : null;
  const strike = strikesFirst(ctx, t, left);
  if (strike) return strike;
  if (shock.radius + CLEAR - flat <= backedIn(ctx, left)) return backOff(ctx, t);
  if (left > JUMP_EARLY || left < JUMP_LATE || self.action.kind !== 'Idle') return backOff(ctx, t);
  return chance(ctx, JUMP_RATE) ? { ...base, jump: true } : backOff(ctx, t);
}

/** A fan of shots `left` Ticks from leaving the hand of `t.o` (Fighter `thrower`; below 0: the first are that long gone), `more` of them still to leave. */
function fromShots(ctx: AiContext, t: Threat, special: CastSpecial, thrower: number, left: number, more: boolean): Intent | null {
  const { state, self, o, flat, toward, base } = t;
  const shots = special.shots!;
  const off = Math.abs(atan2Angle(Math.atan2(-toward.x, -toward.z) - o.facing));
  if (flat > SHOTS_TO + 2 || off > (shots.spread / 2 + FAN_MARGIN) * DEG) return null;
  const flown = state.daggers.find((d) => d.owner === thrower && d.kind === shots.projectile && (self.position.x - d.position.x) * d.velocity.x + (self.position.z - d.position.z) * d.velocity.z > 0);
  if (left < 0 && !flown && !more) return null;
  const strike = left > 0 ? strikesFirst(ctx, t, left) : null;
  if (strike) return strike;
  // Nothing to Block with: across the fan, to its nearer edge.
  if (weaponless(self) || self.sheathed) {
    const side = atan2Angle(Math.atan2(-toward.x, -toward.z) - o.facing) > 0 ? 1 : -1;
    return { ...base, move: safeMove(ctx, state, self, blend(toward, -0.4, side)) };
  }
  const own = self.action;
  // Only a Block raised once they are out stops them: one from before it lets go first.
  if (left > 0) return own.kind === 'Block' ? base : backOff(ctx, t);
  if (own.kind === 'Block' && state.tick - own.age < (flown?.castAt ?? flown?.thrownAt ?? state.tick + left)) return base;
  return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
}

/** A hold reaching out for it. */
function fromHold(ctx: AiContext, t: Threat, special: HoldSpecial): Intent | null {
  const { self, o, flat, toward, base } = t;
  if (Math.abs(o.y - self.y) >= LEVEL * 2) return null;
  const { windUpEnd, releaseEnd } = holdTimings(ctx.tuning, o.weapon, special);
  const left = windUpEnd - o.motionTick - ctx.reactionTicks;
  if (releaseEnd - o.motionTick - ctx.reactionTicks < 0) return null;
  // Where it could reach by then, walking in as it reaches out.
  const reach = holdReach(o, special, ctx.tuning) + special.lunge + special.walk * ctx.tuning.fighter.walkSpeed * TICK_SECONDS * Math.max(0, left) + CLEAR;
  const off = Math.abs(atan2Angle(Math.atan2(-toward.x, -toward.z) - o.facing));
  if (flat > reach + 0.5 || off > (special.arc + REACH_MARGIN) * DEG) return null;
  const strike = left > 0 ? strikesFirst(ctx, t, left) : null;
  if (strike) return strike;
  if (reach - flat <= backedIn(ctx, left)) return backOff(ctx, t);
  if (special.high) return self.crouch > 0 || (left <= DUCK_EARLY && chance(ctx, DUCK_RATE)) ? { ...base, move: ZERO, crouch: true } : backOff(ctx, t);
  return self.action.kind === 'Idle' ? { ...base, jump: true } : base;
}
