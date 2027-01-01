/**
 * What it does as an enemy's cast or hold it has read comes at it (`answerSpecial`; docs/plans/specials.md, Stage 5): hits first, or gets out of its way. And the
 * Kick it gives one no blow hurts (`shoves`). A Whirlwind is `whirlwind.ts`'s, a running effect answered wherever it swings, Blocks and steps (`specialSeen.ts`).
 * It counts on what anyone who knows the game does (how long a Wind-up it sees still takes), never on more than it sees.
 */
import * as DMath from '../../detMath';
import { BACKFLIP_MAX_CROUCH, castOf, castTimings, DASH_HEIGHT, type FighterState, footfall, groundBelow, groundStompOf, holdOf, holdReach, holdTimings, type Intent, nextRound, rightOf, shockReaches, type SimState, stompReaches, TICK_SECONDS, ticksToLand, type Vec2, weaponless } from '../../sim';
import { atan2Angle } from '../../math';
import { type CastDash, type CastShock, type CastSpecial, type CastStomp, type HoldSpecial, isGiant, slamsDown } from '../../tuning';
import type { Enemy, Sighting, TeamView } from './types';
import { DEG, LEVEL, ZERO } from './constants';
import { type AiContext, blend, chance, inSight, isGiantStomp, swingReach, unit, world } from './context';
import { answersKick } from './defence';
import { hazardBehind, retreat, safeMove } from './safety';
import { wheelIsClear } from './cartwheel';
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

/**
 * It Cartwheels off a dash's line from this many Ticks before the dash sets off, and until this many after, at this chance per Tick. Any sooner and the one winding it
 * up turns after it; and now and then it is too late, as a person is.
 */
const WHEEL_EARLY = 14;
const WHEEL_LATE = -6;
const WHEEL_RATE = 0.22;
/** One winding up a dash more than this (degrees) off it is not coming its way. */
const DASH_AIMED = 25;

/** This far (m) off the dash's line it goes on to that side; nearer it, to the side it circles. */
const ASIDE = 0.2;

/** It Ducks a hold from this many Ticks before it reaches out, at this chance per Tick: now and then too late, as a person is. */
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
export interface Threat {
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
 * else a shock, a Stomp's too, it walks out of or Jumps, a dash it Cartwheels off the line of, a fan it Blocks (raised as the cards leave the hand, or none counts), a hold it steps back from or Ducks, for no
 * Block stops one. Null: nothing to answer. The nearest is answered.
 */
export function answerSpecial(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent, team: TeamView | null): Intent | null {
  if (ctx.memory.specialReads.length === 0 || self.air) return null;
  const own = self.action;
  const winding = own.kind === 'Attack' && own.phase === 'Wind-up';
  if (own.kind !== 'Idle' && own.kind !== 'Block' && !winding && own.kind !== 'Punch') return null;
  for (const { o, i, flat, near } of enemies) {
    // One up in a Jump is out of the way of everything but its slam, that comes down with it.
    const leaping = o.airborne && o.action.kind === 'Cast' && slamsDown(castOf(o.action, ctx.tuning));
    if ((!near && !leaping) || !reads(ctx, i)) continue;
    const t: Threat = { state, self, o, near, flat, toward: unit({ x: o.position.x - self.position.x, z: o.position.z - self.position.z }), base: aimAt(o, flat), team };
    const a = o.action;
    let met: Intent | null = null;
    if (a.kind === 'Cast') {
      const special = castOf(a, ctx.tuning);
      const left = castTimings(ctx.tuning, o.weapon, special).releaseEnd - o.motionTick - ctx.reactionTicks;
      const slam = slamsDown(special) ? slamOf(ctx, t, left) : null;
      met = (slam && slam.left > 0 ? (special.stomp ? fromStomp(ctx, slam.t, special.stomp, slam.left, slam.ground) : fromShock(ctx, slam.t, special.shock!, slam.left, slam.ground)) : null) ?? (special.shots ? fromShots(ctx, t, special, i, left, nextRound(special, castTimings(ctx.tuning, o.weapon, special), o.motionTick + ctx.reactionTicks) !== null) : null) ?? (special.dash ? fromDash(ctx, t, special, special.dash) : null);
    } else if (reaching(a) && a.phase !== 'Recovery') met = fromHold(ctx, t, holdOf(a, ctx.tuning));
    if (!met) continue;
    ctx.memory.feintPlan = null;
    if (!met.attack) ctx.memory.attackPlan = null;
    // A Wind-up of its own it Feints into a Block first: from there it is free the Tick after.
    return winding && !met.attack ? { ...t.base, block: true, direction: own.direction, ...(met.crouch && { crouch: true }) } : met;
  }
  return null;
}

/** An Attack begun now that lands on `t.o` within `left` Ticks, or its own Wind-up going on, if that does; null when neither does. */
export function strikesFirst(ctx: AiContext, t: Threat, left: number): Intent | null {
  const { state, self, o, flat, toward, base, team } = t;
  // (A giant's Poise takes it, and goes on.)
  if (!t.near || isGiant(o.size) || weaponless(self) || self.sheathed || answerTo(ctx, o)?.spare) return null;
  const reach = swingReach(ctx, self);
  const own = self.action;
  const lands = (direction: Parameters<typeof ownTimings>[2], done: number): boolean => {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
    const walk = Math.ceil(Math.max(0, flat - reach) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
    return Math.max(windUpEnd - done, walk) + Math.ceil((releaseEnd - windUpEnd) / 2) < left;
  };
  if (own.kind === 'Attack') return lands(own.direction, self.motion.tick) ? { ...base, direction: own.direction, move: flat > reach ? toward : ZERO } : null;
  if (own.kind !== 'Idle' || turnOf(ctx, state.tick, self, team, toward, flat, reach).line) return null;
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
  return { t: { ...t, o: { ...o, position }, flat: DMath.hypot(to.x, to.z), toward: unit(to) }, left: lands, ground };
}

/** A shock `left` Ticks off, from ground at height `ground`, where `t.o` is; it strikes first at `who`, whose shock it is. */
function fromShock(ctx: AiContext, t: Threat, shock: Pick<CastShock, 'radius' | 'height'>, left: number, ground: number, who = t): Intent | null {
  const { state, self, o, flat, base } = t;
  const { tuning, arena } = world(ctx, state);
  if (!shockReaches({ ...shock, radius: shock.radius + CLEAR }, { x: o.position.x, y: ground, z: o.position.z }, self, arena, tuning)) return flat <= shock.radius + 1 ? { ...base, move: ZERO } : null;
  const strike = strikesFirst(ctx, who, left);
  if (strike) return strike;
  if (shock.radius + CLEAR - flat <= backedIn(ctx, left)) return backOff(ctx, t);
  if (left > JUMP_EARLY || left < JUMP_LATE || self.action.kind !== 'Idle') return backOff(ctx, t);
  return chance(ctx, JUMP_RATE) ? { ...base, jump: true } : backOff(ctx, t);
}

/** The foot of a `stomp` of `t.o`'s coming down `left` Ticks from now, on ground at height `ground` (`src/sim/groundStomp.ts`): out from under it, and out of its shock or over it, as a cast's. */
function fromStomp(ctx: AiContext, t: Threat, stomp: CastStomp, left: number, ground: number): Intent | null {
  const { self, o } = t;
  const foot = footfall(o, stomp);
  // (It steps in, as it was seen to.)
  const on = o.airborne ? 0 : ctx.reactionTicks;
  const spot = { ...o, position: { x: foot.x + o.velocity.x * on, z: foot.z + o.velocity.z * on } };
  const to = { x: spot.position.x - self.position.x, z: spot.position.z - self.position.z };
  const flat = DMath.hypot(to.x, to.z);
  const toward = flat > 1e-6 ? unit(to) : { x: DMath.sin(self.facing), z: DMath.cos(self.facing) };
  return fromShock(ctx, { ...t, o: spot, flat, toward }, { radius: stompReaches(o, stomp).shock, height: stomp.shockHeight }, left, ground, t);
}

/**
 * A giant's Kick, the Stomp, coming down near it, met Idle or in a Block, or in a Wind-up it breaks off, if it answers Kicks (`answersKick`), as `fromStomp`. Null: nothing to answer. The nearest is answered.
 */
export function answerStomp(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent, team: TeamView | null): Intent | null {
  if (self.air) return null;
  const own = self.action;
  const winding = own.kind === 'Attack' && own.phase === 'Wind-up';
  if (own.kind !== 'Idle' && own.kind !== 'Block' && !winding && own.kind !== 'Punch') return null;
  for (const { o, i, near } of enemies) {
    const special = isGiantStomp(o.action) ? groundStompOf(o.action, ctx.tuning) : null;
    if (!near || !special || !inSight(ctx, self, o) || !answersKick(ctx, i)) continue;
    const left = castTimings(ctx.tuning, o.weapon, special).releaseEnd - o.motionTick - ctx.reactionTicks;
    if (left <= 0) continue;
    const to = { x: o.position.x - self.position.x, z: o.position.z - self.position.z };
    const flat = DMath.hypot(to.x, to.z);
    const t: Threat = { state, self, o, near, flat, toward: unit(to), base: aimAt(o, flat), team };
    const met = fromStomp(ctx, t, special.stomp, left, o.y);
    if (!met) continue;
    ctx.memory.feintPlan = ctx.memory.attackPlan = null;
    return winding ? { ...t.base, block: true, direction: own.direction } : met;
  }
  return null;
}

/** A fan of shots `left` Ticks from leaving the hand of `t.o` (Fighter `thrower`; below 0: the first are that long gone), `more` of them still to leave. */
function fromShots(ctx: AiContext, t: Threat, special: CastSpecial, thrower: number, left: number, more: boolean): Intent | null {
  const { state, self, o, flat, toward, base } = t;
  const shots = special.shots!;
  const off = Math.abs(atan2Angle(DMath.atan2(-toward.x, -toward.z) - o.facing));
  if (flat > SHOTS_TO + 2 || off > (shots.spread / 2 + FAN_MARGIN) * DEG) return null;
  const flown = state.daggers.find((d) => d.owner === thrower && d.kind === shots.projectile && (self.position.x - d.position.x) * d.velocity.x + (self.position.z - d.position.z) * d.velocity.z > 0);
  if (left < 0 && !flown && !more) return null;
  const strike = left > 0 ? strikesFirst(ctx, t, left) : null;
  if (strike) return strike;
  // Nothing to Block with: across the fan, to its nearer edge.
  if (weaponless(self) || self.sheathed) {
    const side = atan2Angle(DMath.atan2(-toward.x, -toward.z) - o.facing) > 0 ? 1 : -1;
    return { ...base, move: safeMove(ctx, state, self, blend(toward, -0.4, side)) };
  }
  const own = self.action;
  // Only a Block raised once they are out stops them: one from before it lets go first.
  if (left > 0) return own.kind === 'Block' ? base : backOff(ctx, t);
  if (own.kind === 'Block' && state.tick - own.age < (flown?.castAt ?? flown?.thrownAt ?? state.tick + left)) return base;
  return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
}

/** A dash about to run it through, or on its way: off its line by a Cartwheel, to the side it already leans to, or on foot where there is no room (or it never Cartwheels). No Block helps. */
function fromDash(ctx: AiContext, t: Threat, special: CastSpecial, dash: CastDash): Intent | null {
  const { state, self, o, flat, toward, base } = t;
  if (Math.abs(o.y - self.y) >= DASH_HEIGHT) return null;
  const { windUpEnd, releaseEnd } = castTimings(ctx.tuning, o.weapon, special);
  const left = windUpEnd - o.motionTick - ctx.reactionTicks;
  if (releaseEnd - o.motionTick - ctx.reactionTicks < 0 || flat > dash.distance + dash.reach + CLEAR) return null;
  const off = atan2Angle(DMath.atan2(-toward.x, -toward.z) - o.facing);
  if (Math.abs(off) > DASH_AIMED * DEG) return null;
  // Once it runs it runs straight: off its line already, it goes by.
  const aside = flat * DMath.sin(off);
  if (o.action.kind === 'Cast' && o.action.phase === 'Release' && Math.abs(aside) > dash.halfWidth + CLEAR) return null;
  const strike = left > 0 ? strikesFirst(ctx, t, left) : null;
  if (strike) return strike;
  // (A larger angle is to the dasher's left, which is to the right of one facing it.)
  const right = rightOf(DMath.atan2(toward.x, toward.z));
  const side = Math.abs(aside) > ASIDE ? Math.sign(aside) : ctx.memory.strafe.sign >= 0 ? 1 : -1;
  const ways = [side, -side].map((k) => ({ x: right.x * k, z: right.z * k }));
  const walk = { ...base, move: safeMove(ctx, state, self, ways[0]!) };
  if (ctx.skill.cartwheelRate <= 0) return walk;
  // Let go of a Block, stand up, and hold the ground until it is time: going too soon only shows it where to aim.
  if (self.action.kind !== 'Idle' || self.crouch > BACKFLIP_MAX_CROUCH) return base;
  const way = ways.find((d) => wheelIsClear(ctx, state, self, d));
  if (!way) return walk;
  if (left > WHEEL_EARLY) return backOff(ctx, t);
  if (left < WHEEL_LATE) return walk;
  return chance(ctx, WHEEL_RATE) ? { ...base, move: way, jump: true, cartwheel: true } : backOff(ctx, t);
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
  const off = Math.abs(atan2Angle(DMath.atan2(-toward.x, -toward.z) - o.facing));
  if (flat > reach + 0.5 || off > (special.arc + REACH_MARGIN) * DEG) return null;
  const strike = left > 0 ? strikesFirst(ctx, t, left) : null;
  if (strike) return strike;
  if (reach - flat <= backedIn(ctx, left)) return backOff(ctx, t);
  return self.crouch > 0 || (left <= DUCK_EARLY && chance(ctx, DUCK_RATE)) ? { ...base, move: ZERO, crouch: true } : backOff(ctx, t);
}
