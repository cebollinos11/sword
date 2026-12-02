/**
 * Safe ground: whether a step or a path keeps it on the ground and off Lava, Water and ledges (`stepIsSafe`,
 * `pathIsSafe`), a move turned aside onto safe ground (`safeMove`), keeping off Lava's edge (`edgeKeep`), and stepping
 * round a Fighter in its way (`sidestep`).
 */
import { type Airborne, blockedAt, deadlyGround, type FighterState, groundBelow, inDuel, type Intent, jumpArcFrom, type SimState, type Vec2 } from '../../sim';
import { parseFloorArena } from '../../sim/delver';
import type { ArenaGeometry, TuningData } from '../../tuning';
import type { Sighting } from './types';
import { LEVEL, ZERO } from './constants';
import { type AiContext, unit, world } from './context';

/** Moving while it fights, it looks this far (m) ahead of its step for a ledge, Lava or Water. */
const SAFETY_PROBE = 0.8;

/** ...and this far (m) to either side of where it looks. */
const SAFETY_MARGIN = 0.1;

/**
 * On a Delver Floor with Lava (`edgeKeep`) it walks no closer than this (m) to Lava: the outward part of
 * its move is dropped (a walk may still slide along the edge)...
 */
const EDGE_KEEP = 0.5;

/** ...and standing closer than this (m) it steps inboard at EDGE_NUDGE of a walk, so a body push (a Fighter's capsule shoved by the others) never carries it over. */
const EDGE_NEAR = 0.42;

const EDGE_NUDGE = 0.6;

/** `v` turned by `a` radians about the vertical (same sense as facing). */
const rotate = (v: Vec2, a: number): Vec2 => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), z: -v.x * Math.sin(a) + v.z * Math.cos(a) });

/** How far (m) past touching a Fighter ahead stands in its way, walking to a spot (`sidestep`). */
const WAY_AHEAD = 0.6;

/** How much room (m) it leaves passing a Fighter, walking to a spot (`sidestep`). */
const WAY_CLEAR = 0.15;

/**
 * `move` turned aside (about 50°, away from it, else towards it, onto safe ground) when the nearest other Fighter in the
 * Duel on its level stands in its way: ahead along `move`, within WAY_AHEAD and less than two Fighters wide off its line.
 * Else (or with no safe side) `move`.
 */
export function sidestep(ctx: AiContext, state: SimState, self: FighterState, fighter: number, move: Vec2): Vec2 {
  if (move.x === 0 && move.z === 0) return move;
  const wide = 2 * ctx.tuning.fighter.radius + WAY_CLEAR;
  let nearest = Infinity;
  let across = 0;
  for (let i = 0; i < state.fighters.length; i++) {
    const o = state.fighters[i]!;
    if (i === fighter || !inDuel(o) || Math.abs(o.y - self.y) >= LEVEL) continue;
    const d = { x: o.position.x - self.position.x, z: o.position.z - self.position.z };
    const ahead = d.x * move.x + d.z * move.z;
    const off = move.x * d.z - move.z * d.x;
    if (ahead > 0 && ahead < wide + WAY_AHEAD && Math.abs(off) < wide && ahead < nearest) [nearest, across] = [ahead, off];
  }
  if (nearest === Infinity) return move;
  // Perpendicular to `move`, away from the side the Fighter in the way stands on (one way for a head-on one); that side
  // onto a ledge (the edge of a ramp), the other side; both, `move` itself, pushing past along its own route. Never a
  // wider turn: on a narrow ramp the only safe ones point back, and two Fighters there swapped ends every Tick.
  const side = across >= 0 ? 1 : -1;
  const aside = (k: number) => unit({ x: move.x + k * move.z * 1.2, z: move.z - k * move.x * 1.2 });
  return [aside(side), aside(-side)].find((m) => safe(ctx, state, self, m)) ?? move;
}

/** Whether a step along `dir` (a unit vector) keeps it on safe ground: no ledge, no Lava or Water, no higher ground in the way. */
export function safe(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  return stepIsSafe(arena, tn, self.position, self.y, dir);
}

/**
 * `intent` with the last guard against Lava, on a Delver Floor that has some, for every path that returns a raw walk (a step in on
 * its target, a route's corner, the waiting ring) and against what moves a body that gives no move at all (the other Fighters'
 * capsules push it apart): on the ground, within EDGE_KEEP of Lava its move loses the part that goes toward it, and
 * within EDGE_NEAR it steps inboard. In the air (`airKeep`) it steers its flight off a deadly landing. Not in a jump Link's run-up or flight.
 * Elsewhere (a Battle, a Duel, a Floor with no Lava) the intent is returned as it is: a Duel's edges are the fight.
 */
export function edgeKeep(ctx: AiContext, state: SimState, self: FighterState, intent: Intent): Intent {
  if (ctx.memory.jumpRun || !parseFloorArena(state.arena)) return intent;
  const { tuning: tn, arena } = world(ctx, state);
  if (!hasLava(arena)) return intent;
  if (self.air) return airKeep(arena, tn, self, self.air, intent);
  const { stepUp } = tn.fall;
  const deadlyAt = (x: number, z: number): boolean => {
    const g = groundBelow(arena, x, z, self.y + stepUp);
    return g !== null && deadlyGround(arena, x, z, g.y) === 'Lava';
  };
  const ring = (r: number): Vec2 | null => {
    let hx = 0;
    let hz = 0;
    for (const [dx, dz] of EDGE_DIRS) {
      if (deadlyAt(self.position.x + dx * r, self.position.z + dz * r)) {
        hx += dx;
        hz += dz;
      }
    }
    const len = Math.hypot(hx, hz);
    return len < 1e-9 ? null : { x: hx / len, z: hz / len };
  };
  const away = ring(EDGE_KEEP);
  if (!away) return intent;
  let { x, z } = intent.move;
  const out = x * away.x + z * away.z;
  if (out > 0) {
    x -= away.x * out;
    z -= away.z * out;
  }
  const near = ring(EDGE_NEAR);
  if (near) {
    x -= near.x * EDGE_NUDGE;
    z -= near.z * EDGE_NUDGE;
  }
  if (x === intent.move.x && z === intent.move.z) return intent;
  return { ...intent, move: { x, z } };
}

/**
 * In the air (a hop, a leap, a walk or a shove off a ledge): when its flight, steered along `intent.move`, comes down deadly (on
 * Lava, or never landing), the move steered along the first of these that lands safely instead: its flight's own heading, then each
 * of EDGE_DIRS nearest `intent.move` first. A Fighter that stopped steering mid-hop to Block came down short in a lava river. Its
 * other inputs (a Block, an Attack) it keeps. With no safe way, `intent` as it is.
 */
function airKeep(arena: ArenaGeometry, tn: TuningData, self: FighterState, air: Airborne, intent: Intent): Intent {
  const lands = (move: Vec2) => !jumpArcFrom(arena, tn, { at: self.position, y: self.y, air, move }).deadly;
  if (lands(intent.move)) return intent;
  const m = intent.move;
  const flight = Math.hypot(air.vx, air.vz) > 1e-6 ? [unit({ x: air.vx, z: air.vz })] : [];
  const dirs = EDGE_DIRS.map(([x, z]) => ({ x, z })).sort((a, b) => b.x * m.x + b.z * m.z - (a.x * m.x + a.z * m.z));
  for (const d of [...flight, ...dirs]) if (lands(d)) return { ...intent, move: d };
  return intent;
}

/** `m` if it walks onto safe ground, else the nearest safe heading turned up to 135° aside (keeping its speed), else standing still. */
export function safeMove(ctx: AiContext, state: SimState, self: FighterState, m: Vec2): Vec2 {
  const len = Math.hypot(m.x, m.z);
  if (len === 0) return m;
  const dir = { x: m.x / len, z: m.z / len };
  for (const a of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, (-3 * Math.PI) / 4]) {
    const d = a === 0 ? dir : rotate(dir, a);
    if (safe(ctx, state, self, d)) return { x: d.x * len, z: d.z * len };
  }
  return ZERO;
}

/** Back off along `away`, unless that steps off a ledge: then strafe (left, else right), or hold its ground. */
export function retreat(ctx: AiContext, state: SimState, self: FighterState, away: Vec2): Vec2 {
  return [away, { x: -away.z, z: away.x }, { x: away.z, z: -away.x }].find((m) => safe(ctx, state, self, m)) ?? ZERO;
}

/** Whether a Knockdown's Slide along `dir` would carry `target` off a ledge, or into Lava or Water. */
export function hazardBehind(ctx: AiContext, state: SimState, target: Sighting, dir: Vec2): boolean {
  const { arena } = world(ctx, state);
  const { stepUp } = ctx.tuning.fall;
  for (const k of [0.8, 1.6, 2.4]) {
    const x = target.position.x + dir.x * k;
    const z = target.position.z + dir.z * k;
    const g = groundBelow(arena, x, z, target.y + stepUp);
    if (g === null || target.y - g.y > ctx.tuning.fall.safeHeight * 0.5 || deadlyGround(arena, x, z, g.y)) return true;
  }
  return false;
}

/** The eight compass directions (unit vectors) `edgeKeep` looks along. */
const EDGE_DIRS: readonly (readonly [number, number])[] = (() => {
  const d = Math.SQRT1_2;
  return [
    [1, 0],
    [d, d],
    [0, 1],
    [-d, d],
    [-1, 0],
    [-d, -d],
    [0, -1],
    [d, -d],
  ] as const;
})();

const lavaArenas = new WeakMap<ArenaGeometry, boolean>();

/** Whether any Walk Surface of the Arena is Lava (once per Arena). */
export function hasLava(arena: ArenaGeometry): boolean {
  let has = lavaArenas.get(arena);
  if (has === undefined) lavaArenas.set(arena, (has = arena.walk.some((w) => w.lava === true)));
  return has;
}

/**
 * Whether a step from feet at (`at`, `y`) along `dir` (a unit vector) keeps it on safe ground, looking up to SAFETY_PROBE
 * ahead (at a quarter, a half and all of it: a walk that clips a corner within the first quarter is seen): no ledge (a drop of more than a step), no Lava, Water or Abyss, no higher ground in the way. The ground is looked
 * at SAFETY_MARGIN to either side of each point too, so a walk that cuts an open corner between the points is not safe.
 */
export function stepIsSafe(arena: ArenaGeometry, tuning: TuningData, at: Vec2, y: number, dir: Vec2): boolean {
  if (dir.x === 0 && dir.z === 0) return true;
  const { stepUp } = tuning.fall;
  // Each look ahead is measured from the ground of the one before (the first from its feet), so walking down a slope
  // (a ramp) is a run of small steps down, not one drop off a ledge.
  const solid = (x: number, z: number, from: number) => {
    const g = groundBelow(arena, x, z, from + stepUp);
    return g !== null && from - g.y <= stepUp && !deadlyGround(arena, x, z, g.y) ? g : null;
  };
  let from = y;
  for (const k of hasLava(arena) ? [0.25, 0.5, 1] : [0.5, 1]) {
    const x = at.x + dir.x * SAFETY_PROBE * k;
    const z = at.z + dir.z * SAFETY_PROBE * k;
    const g = solid(x, z, from);
    if (!g || blockedAt(arena, x, z, g.y, tuning)) return false;
    for (const side of [-1, 1]) if (!solid(x + side * dir.z * SAFETY_MARGIN, z - side * dir.x * SAFETY_MARGIN, from)) return false;
    from = g.y;
  }
  return true;
}

/**
 * Whether a path of `length` m from feet at (`at`, `y`) along `dir` (a unit vector) keeps it on safe ground: `stepIsSafe` once per
 * SAFETY_PROBE, each from the ground found under the point before (none: not safe). A Wall in the way is not safe either.
 */
export function pathIsSafe(arena: ArenaGeometry, tuning: TuningData, at: Vec2, y: number, dir: Vec2, length: number): boolean {
  let x = at.x;
  let z = at.z;
  let feet = y;
  for (let covered = 0; covered < length; covered += SAFETY_PROBE) {
    if (!stepIsSafe(arena, tuning, { x, z }, feet, dir)) return false;
    x += dir.x * SAFETY_PROBE;
    z += dir.z * SAFETY_PROBE;
    const g = groundBelow(arena, x, z, feet + tuning.fall.stepUp);
    if (!g) return false;
    feet = g.y;
  }
  return true;
}
