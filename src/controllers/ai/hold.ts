/**
 * A hold of its own (docs/plans/specials.md, Stage 5): reaching out it turns to its victim and steps in, and with one up it looks for where to throw it
 * (`throwScore`): lava, water or an Abyss first, then the victim's friends, never its own; it turns there, walking on toward a hazard its throw falls short of as
 * long as the ground bears it and its time lasts, and throws. With nothing to aim at, or a blow coming that would make it drop its victim, it throws at once.
 */
import { deadlyGround, type FighterState, groundBelow, holdOf, holdReach, holdTimings, IDLE_INTENT, type Intent, type SimState, throwDistance, TICK_SECONDS, type Vec2, wallCrossing } from '../../sim';
import { atan2Angle } from '../../math';
import { isGiant, type HoldSpecial } from '../../tuning';
import type { Ally, Enemy } from './types';
import { DEG, LEVEL, ZERO } from './constants';
import { type AiContext, aimedAt, isThreat, swingReach, unit, world } from './context';
import { safeMove, safePath } from './safety';
import { BEST_THROW, GOOD_THROW, type Landing, throwScore } from './specialTable';

/** How far ahead of its thrower (m), and how high above its feet, a body leaves the hold, about. */
const LEAVES_AHEAD = 0.3;
const LEAVES_AT = 1.1;
/** ...out of a giant's left hand, held up (`HurlThrow`), per unit of its height, and how far its feet hang under it. */
const HURLED_AT = 1.8;
const HANGS = 0.7;
const leavesAt = (self: Pick<FighterState, 'size'>, { by }: HoldSpecial): number => (by === 'offHand' ? HURLED_AT * (self.size?.height ?? 1) - HANGS : LEAVES_AT);
/** It flies at whoever stands within this (m) of its way: two bodies' width. */
const IN_LINE = 0.75;
/** A friend of its own must stand this much (m) clear of it. */
const MATE_CLEAR = 1.1;

/** It looks this many ways round for a throw, and this far (m) on at a time for one it has to walk to. */
const WAYS = 24;
const WALK_STEP = 0.6;
/** What a walk (per metre) and a turn (per radian) take off a throw. */
const WALK_COST = 0.8;
const TURN_COST = 0.4;

/** It throws once it faces this near (degrees) where it means to. */
const FACED = 8;

/** With nowhere good to throw, it carries this many Ticks about before it throws anyway. */
const CARRY_ON = 40;

/** What a throw may meet, each looked at only when asked for (`landingOf`, `bestThrow`). */
interface ThrowLooks {
  /** How many of `of` stand within `clear` of its way. */
  inWay(of: readonly Pick<Enemy, 'o'>[], clear: number): number;
  deadly(): boolean;
  wall(): boolean;
}

/** What a throw of `special` along `dir` (the way its thrower faces; one that throws over its head throws the other way) would meet, after `walk` (m) more along it. */
export function landingOf(ctx: AiContext, state: SimState, self: Pick<FighterState, 'position' | 'y' | 'size'>, special: HoldSpecial, dir: Vec2, walk: number, foes: readonly Pick<Enemy, 'o'>[], mates: readonly Ally[]): Landing {
  const look = throwLooks(world(ctx, state), self, special, dir, walk);
  return { wall: look.wall(), deadly: look.deadly(), foes: look.inWay(foes, IN_LINE), mates: look.inWay(mates, MATE_CLEAR) };
}

/** The looks at a throw of `special` along `dir` after `walk` (m) more along it (`landingOf`). */
function throwLooks({ tuning, arena }: ReturnType<typeof world>, self: Pick<FighterState, 'position' | 'y' | 'size'>, special: HoldSpecial, dir: Vec2, walk: number): ThrowLooks {
  const from = { x: self.position.x + dir.x * walk, z: self.position.z + dir.z * walk };
  const high = leavesAt(self, special);
  const sign = special.throwForward < 0 ? -1 : 1;
  const d = { x: dir.x * sign, z: dir.z * sign };
  const far = Math.abs(throwDistance(special, high, tuning)) + LEAVES_AHEAD;
  const at = (k: number, y = self.y + high) => ({ x: from.x + d.x * k, y, z: from.z + d.z * k });
  const lost = (k: number): boolean => {
    const { x, z } = at(k);
    if (arena.radius !== undefined && Math.hypot(x, z) > arena.radius) return false;
    const g = groundBelow(arena, x, z, self.y + high);
    return g === null || deadlyGround(arena, x, z, g.y) !== null;
  };
  const near = (o: Ally['o'], clear: number): boolean => {
    const x = o.position.x - from.x;
    const z = o.position.z - from.z;
    const on = x * d.x + z * d.z;
    return Math.abs(o.y - self.y) < LEVEL * 2 && on > 0 && on < far + 1 && Math.abs(x * d.z - z * d.x) <= clear;
  };
  return {
    wall: () => wallCrossing(at(0), at(far), arena) !== null,
    deadly: () => lost(far) && lost(far + 0.4),
    inWay: (of, clear) => of.reduce((n, { o }) => (near(o, clear) ? n + 1 : n), 0),
  };
}

/**
 * The best throw from here: the yaw to face, how far (m) to walk on along it first, and how good it is (`throwScore`). It holds someone for many
 * Ticks and looks at a few hundred throws on each, so it looks at a throw only as far as it can still be better than the best so far: who stands in its
 * way first, then the ground it ends on, and the Walls and the walk there, which cost the most, last. The throw it finds is the one a full look at each would.
 */
export function bestThrow(ctx: AiContext, state: SimState, self: FighterState, special: HoldSpecial, foes: readonly Pick<Enemy, 'o'>[], mates: readonly Ally[], walkable: number): { readonly yaw: number; readonly walk: number; readonly score: number } {
  const at = world(ctx, state);
  let best = { yaw: self.facing, walk: 0, score: -Infinity };
  let most = -Infinity;
  for (let k = 0; k < WAYS; k++) {
    const yaw = self.facing + (k / WAYS) * 2 * Math.PI;
    const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const turn = Math.abs(atan2Angle(yaw - self.facing)) * TURN_COST;
    const safe = safePath(at.arena, at.tuning, self.position, self.y, dir);
    for (let walk = 0; walk <= walkable; walk += WALK_STEP) {
      const beats = (score: number): boolean => score - walk * WALK_COST - turn > most;
      // (Every throw after a longer walk this way is worth less still.)
      if (!beats(BEST_THROW)) break;
      const look = throwLooks(at, self, special, dir, walk);
      const landing = { wall: false, deadly: true, foes: look.inWay(foes, IN_LINE), mates: look.inWay(mates, MATE_CLEAR) };
      // At best it ends in a hazard, or (as good as nothing else to aim at) on a Wall.
      if (!beats(throwScore(landing))) continue;
      if (landing.mates === 0) {
        landing.deadly = look.deadly();
        if (!beats(Math.max(GOOD_THROW, throwScore(landing)))) continue;
        landing.wall = look.wall();
      }
      const score = throwScore(landing);
      if (!beats(score)) continue;
      if (walk > 0 && !safe(walk + ctx.tuning.fighter.radius)) break;
      most = score - walk * WALK_COST - turn;
      best = { yaw, walk, score };
    }
  }
  return best;
}

/** Its own hold under way (null when it has none, or in its Recovery, played as any): before any defence, for it can do nothing else. */
export function ownHold(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], mates: readonly Ally[]): Intent | null {
  const a = self.action;
  if (a.kind !== 'Hold' || a.role !== 'Holder' || a.phase === 'Recovery') return null;
  const special = holdOf(a, ctx.tuning);
  if (a.with === undefined) {
    // Reaching out: at the nearest one, stepping in until its hands are on it.
    const o = enemies[0];
    if (!o) return IDLE_INTENT;
    const toward = unit({ x: o.o.position.x - self.position.x, z: o.o.position.z - self.position.z });
    return { ...IDLE_INTENT, face: Math.atan2(toward.x, toward.z), move: o.flat > Math.max(2 * ctx.tuning.fighter.radius + 0.1, isGiant(self.size) ? 0.7 * holdReach(self, special, ctx.tuning) : 0) ? safeMove(ctx, state, self, toward) : ZERO };
  }
  const others = enemies.filter(({ i }) => i !== a.with);
  const left = a.phase === 'Carry' ? holdTimings(ctx.tuning, self.weapon, special).carry - (a.carried ?? 0) : a.phase === 'Lift' ? holdTimings(ctx.tuning, self.weapon, special).carry : 0;
  // (It throws the way it faces as it lets go: once the throw has begun there is nothing left to say.)
  if (left <= 0) return { ...IDLE_INTENT, face: self.facing };
  const pace = special.walk * ctx.tuning.fighter.walkSpeed * TICK_SECONDS;
  const aim = bestThrow(ctx, state, self, special, others, mates, Math.max(0, left - 20) * pace);
  const faced = Math.abs(atan2Angle(aim.yaw - self.facing)) <= FACED * DEG;
  const carrying: Intent = { ...IDLE_INTENT, face: aim.yaw };
  if (a.phase !== 'Carry') return carrying;
  const struck = others.some(({ o, flat, near }) => near && isThreat(o.action) && flat <= swingReach(ctx, o) + 0.3 && aimedAt(o, self));
  const good = aim.score >= GOOD_THROW;
  if (faced && (good ? aim.walk === 0 : (a.carried ?? 0) >= CARRY_ON)) return { ...carrying, attack: true };
  if (struck && aim.score >= -1 && (faced || !good)) return { ...carrying, attack: true };
  return good && aim.walk > 0 && faced ? { ...carrying, move: safeMove(ctx, state, self, { x: Math.sin(aim.yaw), z: Math.cos(aim.yaw) }) } : carrying;
}
