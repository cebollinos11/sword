/**
 * Its Cartwheels as an Attack (`cartwheelAttack`, `cartwheelSwing`): it turns a shoulder toward its target, Cartwheels in past it
 * and swings in the flight. Those to get off a Throwable's path are in `ai/defence.ts`; the room both need is `wheelIsClear`.
 */
import { BACKFLIP_MAX_CROUCH, canThrow, cartwheelFlightTicks, type Direction, type FighterState, inDuel, type Intent, mirrorDirection, rightOf, type SimState, TICK_SECONDS, type Vec2 } from '../../sim';
import { atan2Angle } from '../../math';
import type { Ally, Sighting, TeamView } from './types';
import { DEG, LEVEL, ZERO } from './constants';
import { type AiContext, attacksOf, chance, guardOf, pick, swingReach, unit, world } from './context';
import { ownTimings } from './sight';
import { pathIsSafe } from './safety';
import { startAttack } from './attack';
import { ownThrowable } from './throwing';
import { narrowLine, ownWindow } from './team';

/** How far off the line to its target it may Cartwheel (radians), the straightest first: in, and past its side. */
const WHEEL_ANGLES = [20, 25, 30, 35].map((d) => d * DEG);

/** It takes off once it faces within this (radians) of the way it means to; not by WHEEL_TURN_SLACK Ticks after it could have, it drops the idea. */
const WHEEL_FACED = 2 * DEG;
const WHEEL_TURN_SLACK = 4;

/**
 * Its blade meets a target from a Cartwheel this much (m) inside its reach across the ground, its feet at most WHEEL_ABOVE (m) above the
 * target's, for WHEEL_CUT Ticks from the middle of the Release (as measured in the Simulation with swords, 1.7 to 3 m off).
 */
const WHEEL_INSIDE = 0.35;
const WHEEL_ABOVE = 0.9;
const WHEEL_CUT = 4;

/** It never swings from a Cartwheel with a teammate within this much (m) beyond its reach of where it would be. */
const WHEEL_ALLY = 0.4;

/** Whether a Cartwheel along `dir` (a unit vector) keeps it on safe ground, a body's width past its Landing, with nobody in the way. */
export function wheelIsClear(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  const wide = 2 * tn.fighter.radius;
  const length = tn.fall.cartwheelSideSpeed * cartwheelFlightTicks(tn) * TICK_SECONDS + wide;
  if (!pathIsSafe(arena, tn, self.position, self.y, dir, length)) return false;
  return !state.fighters.some((o) => {
    if (o === self || !inDuel(o) || Math.abs(o.y - self.y) >= LEVEL) return false;
    const dx = o.position.x - self.position.x;
    const dz = o.position.z - self.position.z;
    const along = dx * dir.x + dz * dir.z;
    return along > 0 && along < length && Math.abs(dx * dir.z - dz * dir.x) < wide;
  });
}

/** The way (a unit vector) a Cartwheel to `side` (1 its right, -1 its left) goes from `facing`. */
function wheelWay(facing: number, side: 1 | -1): Vec2 {
  const right = rightOf(facing);
  return { x: right.x * side, z: right.z * side };
}

/**
 * How many Ticks after its take-off (`wait` Ticks from now, along `dir`) it should let its Attack in `direction` go, pressed on the first
 * Tick of the flight: the soonest whose blade, coming through (WHEEL_CUT Ticks from the middle of the Release), finds the target where it
 * will be, carrying on as seen: WHEEL_INSIDE inside its reach across the ground, no more than WHEEL_ABOVE below it, before it lands. Null
 * when none does.
 */
function wheelRelease(ctx: AiContext, self: FighterState, target: Sighting, dir: Vec2, wait: number, direction: Direction): number | null {
  const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
  const { fall } = ctx.tuning;
  const flight = cartwheelFlightTicks(ctx.tuning);
  const reach = swingReach(ctx, self) - WHEEL_INSIDE;
  const middle = Math.ceil((releaseEnd - windUpEnd) / 2);
  const inReach = (k: number): boolean => {
    const t = k * TICK_SECONDS;
    const lead = ctx.reactionTicks + wait + k;
    const x = target.position.x + target.velocity.x * lead - (self.position.x + dir.x * fall.cartwheelSideSpeed * t);
    const z = target.position.z + target.velocity.z * lead - (self.position.z + dir.z * fall.cartwheelSideSpeed * t);
    const up = self.y + fall.cartwheelUpSpeed * t - (fall.gravity * t * t) / 2 - target.y;
    return up <= WHEEL_ABOVE && Math.hypot(x, z) <= reach;
  };
  for (let at = windUpEnd + 1; at + middle + WHEEL_CUT <= flight; at++) {
    let meets = true;
    for (let k = at + middle; meets && k <= at + middle + WHEEL_CUT; k++) meets = inReach(k);
    if (meets) return at;
  }
  return null;
}

/**
 * Whether no teammate (where it was seen, or where it will be, carrying on) stands in reach of its blade as it swings from the Cartwheel
 * along `dir` that takes off in `wait` Ticks and lets go `release` Ticks later: the swing goes all round it, and Hits whoever is there.
 */
function clearOfMates(ctx: AiContext, self: FighterState, mates: readonly Ally[], dir: Vec2, wait: number, release: number): boolean {
  const flown = ctx.tuning.fall.cartwheelSideSpeed * TICK_SECONDS;
  const within = swingReach(ctx, self) + WHEEL_ALLY;
  const land = cartwheelFlightTicks(ctx.tuning);
  for (const { o } of mates) {
    for (let k = release; k <= land; k++) {
      const x = o.position.x - (self.position.x + dir.x * flown * k);
      const z = o.position.z - (self.position.z + dir.z * flown * k);
      const lead = ctx.reactionTicks + wait + k;
      if (Math.hypot(x, z) <= within || Math.hypot(x + o.velocity.x * lead, z + o.velocity.z * lead) <= within) return false;
    }
  }
  return true;
}

/**
 * The Direction it swings in from a Cartwheel: Left or Right (an Overhead or a Thrust passes beside a target it flies past), around the one
 * the target guards but on a mistake. Null when neither will do: a Crouch lets both pass over, and an ally beside its line would be caught
 * (`solo`, it goes by `clearOfMates` alone).
 */
function wheelDirection(ctx: AiContext, self: FighterState, target: Sighting, solo: boolean): Direction | null {
  if (target.crouch > 0.5 || (!solo && narrowLine(ctx, self))) return null;
  const sides = attacksOf(ctx, self).filter((d) => d === 'Left' || d === 'Right');
  const guard = chance(ctx, ctx.skill.mistakeRate) ? null : guardOf(target.action);
  const open = sides.filter((d) => guard === null || mirrorDirection(d) !== guard);
  return open.length > 0 ? pick(ctx, open) : null;
}

/**
 * Begin a Cartwheel Attack at `target` (rolled at `cartwheelAttackRate` by the caller): it plans which shoulder to turn to it, the straightest
 * way in past its side from which its swing meets it in the flight (`wheelRelease`) and no teammate (`clearOfMates`), with safe, clear ground for the whole of it
 * (`wheelIsClear`), and starts turning (`cartwheelTurn`). Null when there is none, or with a Throwable that knocks down left to throw.
 * `solo`: it leaves its team's turns out of it, and still spares every teammate.
 */
export function cartwheelAttack(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, toward: Vec2, base: Intent, mates: readonly Ally[], solo: boolean): Intent | null {
  if (self.air || self.sheathed || self.action.kind !== 'Idle' || self.crouch > BACKFLIP_MAX_CROUCH) return null;
  // A Spear or a Fuma still in hand is worth more from out here.
  if (canThrow(self, ctx.tuning) && ownThrowable(ctx, self).onHit === 'knockdown') return null;
  const direction = wheelDirection(ctx, self, target, solo);
  if (direction === null) return null;
  const turnStep = ctx.tuning.fighter.turnSpeed * DEG * TICK_SECONDS;
  const line = Math.atan2(toward.x, toward.z);
  const first: 1 | -1 = ctx.memory.strafe.sign >= 0 ? 1 : -1;
  for (const angle of WHEEL_ANGLES) {
    for (const side of [first, -first as 1 | -1]) {
      // Its shoulder to the target, short of a quarter turn away: a smaller facing is to the right (`rightOf`), so a Cartwheel right wants a larger one.
      const face = line + side * (Math.PI / 2 - angle);
      const wait = Math.ceil(Math.abs(atan2Angle(face - self.facing)) / turnStep);
      const dir = wheelWay(face, side);
      const release = wheelRelease(ctx, self, target, dir, wait, direction);
      if (release === null || !clearOfMates(ctx, self, mates, dir, wait, release) || !wheelIsClear(ctx, state, self, dir)) continue;
      ctx.memory.wheelPlan = { side, face, direction, until: state.tick + wait + WHEEL_TURN_SLACK, ...(solo && { solo: true as const }) };
      return { ...base, face, move: ZERO };
    }
  }
  return null;
}

/**
 * Its Cartwheel Attack planned and still on the ground: it turns its shoulder to the target, and once there takes off if its swing would
 * still meet it. Null, the plan dropped, when it would not, it took too long (something else came up), or, playing as one of a team (not `solo`), an
 * ally on its target is seen swinging by now or its turn is over.
 */
export function cartwheelTurn(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, base: Intent, mates: readonly Ally[], team: TeamView | null): Intent | null {
  const plan = ctx.memory.wheelPlan;
  if (!plan) return null;
  ctx.memory.wheelPlan = null;
  if (plan.releaseAt !== undefined || state.tick > plan.until || self.air || self.crouch > BACKFLIP_MAX_CROUCH || (!plan.solo && ctx.memory.turn === true && team !== null && (team.attacking || !ownWindow(state.tick, team)))) return null;
  if (Math.abs(atan2Angle(plan.face - self.facing)) > WHEEL_FACED) {
    ctx.memory.wheelPlan = plan;
    return { ...base, face: plan.face, move: ZERO };
  }
  const dir = wheelWay(self.facing, plan.side);
  const release = wheelRelease(ctx, self, target, dir, 0, plan.direction);
  if (release === null || !clearOfMates(ctx, self, mates, dir, 0, release) || !wheelIsClear(ctx, state, self, dir)) return null;
  ctx.memory.wheelPlan = { ...plan, releaseAt: state.tick + release };
  return { ...base, face: plan.face, move: unit(dir), jump: true, cartwheel: true };
}

/** In a Cartwheel: the swing it planned (`cartwheelTurn`), let go when it meets the target; null when it planned none (one off a Throwable's path). */
export function cartwheelSwing(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, base: Intent): Intent | null {
  const plan = ctx.memory.wheelPlan;
  if (plan?.releaseAt === undefined || !self.air) return null;
  ctx.memory.wheelPlan = null;
  if (state.tick >= plan.releaseAt) return null;
  return startAttack(ctx, state.tick, self, target, dist, base, { direction: plan.direction, timed: true, releaseAt: plan.releaseAt });
}
