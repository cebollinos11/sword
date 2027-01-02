/**
 * Safe ground: whether a step or a path keeps it on the ground and off Lava, Water and ledges (`stepIsSafe`,
 * `pathIsSafe`), a move turned aside onto safe ground (`safeMove`), keeping off Lava's edge (`edgeKeep`), and stepping
 * round a Fighter in its way (`sidestep`).
 */
import { type Airborne, type ArcPoint, blockedAt, deadlyGround, type FighterState, groundBelow, inDuel, type Intent, jumpArcFrom, navMesh, navPolygon, type SimState, stompMeasures, stompSpot, type Vec2, type Vec3, wallCrossing, wallHit } from '../../sim';
import { parseFloorArena } from '../../sim/delver';
import { type ArenaGeometry, type TuningData, weaponByName } from '../../tuning';
import type { Sighting } from './types';
import { LEVEL, ZERO } from './constants';
import { type AiContext, attacksOf, unit, world } from './context';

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

/** A Stomp's steps may turn this far (rad) after a body still sliding. */
const STOMP_SWAY = 0.35;

/** ...but on a route, when less than this share of its step gets it on, it goes on while there is floor this far (m) ahead of it. */
const PINCHED = 0.3;
const PINCH_KEEP = 0.3;

/**
 * A wary AI (`AiContext.wary`: the party's, on a Delver Floor) fighting with an enemy within WARY_ENEMY (m, flat, on its level) keeps a
 * Knockdown's Slide from Lava instead (the generator's `LAVA_KEEP`: a 1.5 m Slide and 1 m more, for a blow's push and its body): no closer
 * than WARY_KEEP, and nearer than WARY_NEAR it circles round that enemy toward the inboard side (a step straight inboard runs into the
 * enemy pressing it), so a Kick, a Heavy Blow or a dagger that knocks it down slides it along the edge or inboard, not in (an enemy AI
 * kicks toward Lava on purpose, `hazardBehind`). Its routes keep EDGE_KEEP, so it still walks a 2 m causeway.
 */
const WARY_KEEP = 2.5;
const WARY_NEAR = 2.2;
const WARY_ENEMY = 5;

/** `v` turned by `a` radians about the vertical (same sense as facing). */
const rotate = (v: Vec2, a: number): Vec2 => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), z: -v.x * Math.sin(a) + v.z * Math.cos(a) });

/** How far (m) past touching a Fighter ahead stands in its way, walking to a spot (`sidestep`). */
const WAY_AHEAD = 0.6;

/** How much room (m) it leaves passing a Fighter, walking to a spot (`sidestep`). */
const WAY_CLEAR = 0.15;

/**
 * `move` turned aside (about 50°, away from it, else towards it, onto safe ground that keeps to its route) when the nearest
 * other Fighter in the Duel on its level stands in its way: ahead along `move`, within WAY_AHEAD and less than two Fighters
 * wide off its line. Else (or with no such side) `move`.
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
  return [aside(side), aside(-side)].find((m) => safe(ctx, state, self, m) && onRoute(ctx, state, self, m)) ?? move;
}

/**
 * Whether a step along `dir` (a unit vector, a Fighter's radius ahead) stays on the Walk Surfaces of its route: the one it stands on or
 * one its route goes through (off the navmesh: yes, `safe` judges that ground). A sidestep onto another (the foot of a ramp beside it)
 * routes it from there the next Tick, back the way it came, and the sidestep again: it would turn on the spot for ever.
 */
function onRoute(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  const { radius } = tn.fighter;
  const here = navPolygon(arena, tn, { x: self.position.x, z: self.position.z, y: self.y });
  const there = navPolygon(arena, tn, { x: self.position.x + dir.x * radius, z: self.position.z + dir.z * radius, y: self.y });
  if (here < 0 || there < 0 || there === here) return true;
  const route = ctx.memory.route;
  if (!route?.links || route.from !== here) return false;
  const { links } = navMesh(arena, tn);
  return route.to === there || route.links.some((id) => links[id]!.to === there);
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
 * It never Kicks or Stomps toward Lava its own steps in could carry it into.
 * Elsewhere (a Battle, a Duel, a Floor with no Lava) the intent is returned as it is: a Duel's edges are the fight.
 */
export function edgeKeep(ctx: AiContext, state: SimState, self: FighterState, intent: Intent, fighting = false): Intent {
  if (ctx.memory.jumpRun) return intent;
  if (!mindsLava(ctx, state)) return intent;
  const { tuning: tn, arena } = world(ctx, state);
  if (self.air) return airKeep(ctx, state, self, self.air, intent);
  const { stepUp } = tn.fall;
  const deadlyAt = (x: number, z: number): boolean => {
    const g = groundBelow(arena, x, z, self.y + stepUp);
    return g !== null && deadlyGround(arena, x, z, g.y) === 'Lava';
  };
  // A Kick steps in as the leg goes out (`kick.lungeDistance`): never into Lava. With an enemy lying near the way it aims it is a Stomp, which turns to that one
  // and steps in twice (`kick.stompStep`), the second time after a body that may still be sliding: so it looks to either side of it too.
  if (intent.kick) {
    const aim = intent.face ?? self.facing;
    const lying = stompSpot(self, aim, state.fighters.filter(inDuel), tn, true);
    const far = (lying ? 2 * stompMeasures(self, tn).step : tn.kick.lungeDistance) + EDGE_KEEP;
    const over = (yaw: number): boolean => {
      for (let d = EDGE_KEEP / 2; d < far + 1e-9; d += EDGE_KEEP / 2) if (deadlyAt(self.position.x + Math.sin(yaw) * d, self.position.z + Math.cos(yaw) * d)) return true;
      return false;
    };
    if (lying ? [-STOMP_SWAY, 0, STOMP_SWAY].some((by) => over(lying.bearing + by)) : over(aim)) intent = { ...intent, kick: false };
  }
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
  const foe = fighting && ctx.wary ? enemyWithin(ctx, self, WARY_ENEMY) : null;
  const wary = foe !== null;
  if (!lavaMayBeNear(arena, self.position, wary ? WARY_KEEP : EDGE_KEEP)) return intent;
  // Wary, it looks along each way at every half metre out to its keep, so a thin strip of floor between it and the Lava is no screen.
  const within = (r: number): Vec2 | null => {
    if (!wary) return ring(r);
    let hx = 0;
    let hz = 0;
    for (let k = EDGE_KEEP; k <= r + 1e-9; k += 0.5) {
      const d = ring(Math.min(k, r));
      if (d) [hx, hz] = [hx + d.x, hz + d.z];
    }
    const len = Math.hypot(hx, hz);
    return len < 1e-9 ? null : { x: hx / len, z: hz / len };
  };
  const away = within(wary ? WARY_KEEP : EDGE_KEEP);
  if (!away) return intent;
  let { x, z } = intent.move;
  const out = x * away.x + z * away.z;
  if (out > 0) {
    x -= away.x * out;
    z -= away.z * out;
  }
  const near = within(wary ? WARY_NEAR : EDGE_NEAR);
  if (near) {
    // Wary, it circles round its foe toward the inboard side (a step straight inboard runs into the foe pressing it), so a blow's push turns along the edge or inboard.
    let n = { x: -near.x, z: -near.z };
    if (foe) {
      const r = unit({ x: self.position.x - foe.position.x, z: self.position.z - foe.position.z });
      let t = { x: -r.z, z: r.x };
      if (t.x * n.x + t.z * n.z < 0) t = { x: -t.x, z: -t.z };
      if (r.x * n.x + r.z * n.z < 0.7) n = unit({ x: t.x + n.x * 0.5, z: t.z + n.z * 0.5 });
    }
    x += n.x * EDGE_NUDGE;
    z += n.z * EDGE_NUDGE;
  }
  if (x === intent.move.x && z === intent.move.z) return intent;
  // Walking a route (not fighting) and hardly getting on, its way lies through a gap by the Lava: it takes it while there is floor ahead, or it would stand there for good.
  const way = intent.move.x * intent.move.x + intent.move.z * intent.move.z;
  if (!fighting && x * intent.move.x + z * intent.move.z < PINCHED * way) {
    const step = unit(intent.move);
    if (!deadlyAt(self.position.x + step.x * PINCH_KEEP, self.position.z + step.z * PINCH_KEEP)) return intent;
  }
  return { ...intent, move: { x, z } };
}

/** Whether it is on a Delver Floor with Lava (or the editor's AI walk over one: its Arena has another name; `levels.offDeadly` is a Floor's rule). */
function mindsLava(ctx: AiContext, state: SimState): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  return (parseFloorArena(state.arena) !== null || tn.battle.levels.offDeadly === true) && hasLava(arena);
}

/** A flight passes a body in its way clear when it stays this much (m) more than touching from it. */
const FLIGHT_CLEAR = 0.1;

/**
 * Whether another Fighter's body could turn a flight along `path` (its feet after each Tick, `JumpResult.path`) into Lava, on a Delver Floor: in its way
 * where it was seen, or where it will be carrying on as seen, with Lava within EDGE_KEEP of the way on from there. `jumpArc` flies as if alone, so a hop
 * along a trough's edge with a mate standing before it was held up in the air, pushed aside and came down in the Lava. A body met past the Lava does no harm.
 */
export function bodyTurnsToLava(ctx: AiContext, state: SimState, self: FighterState, path: readonly ArcPoint[]): boolean {
  if (!mindsLava(ctx, state)) return false;
  const { tuning: tn, arena } = world(ctx, state);
  const { radius, height } = tn.fighter;
  let last = path.length - 1;
  const lavaAt = (x: number, z: number, y: number): boolean => {
    const g = groundBelow(arena, x, z, y + tn.fall.stepUp);
    return g !== null && deadlyGround(arena, x, z, g.y) === 'Lava';
  };
  while (last >= 0) {
    const p = path[last]!;
    if (lavaAt(p.x, p.z, p.y) || EDGE_DIRS.some(([dx, dz]) => lavaAt(p.x + dx * EDGE_KEEP, p.z + dz * EDGE_KEEP, p.y))) break;
    last--;
  }
  if (last < 0) return false;
  const me = state.fighters.indexOf(self);
  // As seen Reaction Time ago (nobody seen yet: nobody in the way).
  const seen = ctx.memory.seen.find((o) => o.tick === state.tick - ctx.reactionTicks)?.fighters ?? [];
  return seen.some((o, i) => {
    if (i === me || o.fallen) return false;
    const touch = radius * (self.size?.thick ?? 1) + radius * (o.size?.thick ?? 1) + FLIGHT_CLEAR;
    let from: Vec2 = self.position;
    for (let k = 0; k <= last; k++) {
      const p = path[k]!;
      const step = { x: p.x - from.x, z: p.z - from.z };
      from = p;
      if (Math.abs(o.y - p.y) >= height * ((o.y > p.y ? self.size?.height : o.size?.height) ?? 1)) continue;
      const meets = (ticks: number): boolean => {
        const x = o.position.x + o.velocity.x * ticks - p.x;
        const z = o.position.z + o.velocity.z * ticks - p.z;
        // Touching but not ahead (beside it, or behind), it holds nothing up.
        return x * step.x + z * step.z > 0 && Math.hypot(x, z) < touch;
      };
      if (meets(0) || meets(ctx.reactionTicks + k + 1)) return true;
    }
    return false;
  });
}

/** Room (m) it wants past the end of a dash or a lunge. */
const CARRY_ROOM = 0.4;

/** Whether being carried `distance` m along `dir` (a dash, a lunge, a cannon's kickback) ends on safe ground: all the way, or as far as the Wall that stops it. */
export function carryIsSafe(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2, distance: number): boolean {
  const { tuning, arena } = world(ctx, state);
  const chest = { x: self.position.x, y: self.y + tuning.fighter.height / 2, z: self.position.z };
  const far = distance + CARRY_ROOM;
  const wall = wallHit(chest, { x: chest.x + dir.x * far, y: chest.y, z: chest.z + dir.z * far }, arena);
  const length = wall === null ? far : wall.t * far - 2 * tuning.fighter.radius;
  return length <= 0 || pathIsSafe(arena, tuning, self.position, self.y, dir, length);
}

/** Whether its Weapon's lunge along `dir` (unit) stays on safe ground; true for a Weapon with none. */
export function lungeIsSafe(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2): boolean {
  const { lunge } = weaponByName(ctx.tuning, self.weapon);
  return !lunge || carryIsSafe(ctx, state, self, dir, lunge.distance);
}

/**
 * `intent` without a lunge (`WeaponTuning.lunge`) off safe ground, whatever asked for the Thrust: pressed toward Lava, Water or a drop it is another
 * of its Weapon's Attacks, and one winding up is Feinted into that. Any other intent is returned as it is.
 */
export function lungeKeep(ctx: AiContext, state: SimState, self: FighterState, intent: Intent): Intent {
  if (self.air || self.sheathed) return intent;
  const { lunge } = weaponByName(ctx.tuning, self.weapon);
  if (!lunge) return intent;
  const winding = self.action.kind === 'Attack' && self.action.phase === 'Wind-up';
  const thrusts = winding && !intent.attack ? self.action.kind === 'Attack' && self.action.direction === 'Thrust' && !intent.block : intent.attack && intent.direction === 'Thrust';
  if (!thrusts) return intent;
  const yaw = intent.face ?? self.facing;
  if (lungeIsSafe(ctx, state, self, { x: Math.sin(yaw), z: Math.cos(yaw) })) return intent;
  const other = attacksOf(ctx, self).find((d) => d !== 'Thrust');
  return other ? { ...intent, attack: true, direction: other } : { ...intent, attack: false, block: winding };
}

/**
 * Whether it leaves its Lost Weapon lying at `at` (docs/plans/disarm.md) until it comes back by itself: wary, with an enemy within WARY_ENEMY, and
 * Lava within WARY_KEEP of it, where `edgeKeep` would not let it go anyway.
 */
export function keepsOffFor(ctx: AiContext, state: SimState, self: FighterState, at: Vec3): boolean {
  if (!ctx.wary) return false;
  if (!mindsLava(ctx, state) || !enemyWithin(ctx, self, WARY_ENEMY)) return false;
  const { tuning: tn, arena } = world(ctx, state);
  for (let r = EDGE_KEEP; r <= WARY_KEEP + 1e-9; r += 0.5) {
    for (const [dx, dz] of EDGE_DIRS) {
      const g = groundBelow(arena, at.x + dx * r, at.z + dz * r, at.y + tn.fall.stepUp);
      if (g && deadlyGround(arena, at.x + dx * r, at.z + dz * r, g.y) === 'Lava') return true;
    }
  }
  return false;
}

/** The nearest Fighter of another Team in the Duel within `r` (m, flat) of `self` on its level, as it saw them (its oldest Observation kept), or null. */
function enemyWithin(ctx: AiContext, self: FighterState, r: number): Sighting | null {
  let best: Sighting | null = null;
  let bestD = r;
  for (const o of ctx.memory.seen[0]?.fighters ?? []) {
    if (o.team === self.team || o.fallen || Math.abs(o.y - self.y) >= LEVEL) continue;
    const d = Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    if (d <= bestD) [best, bestD] = [o, d];
  }
  return best;
}

/**
 * In the air (a hop, a leap, a walk or a shove off a ledge): when its flight, steered along `intent.move`, comes down deadly (on
 * Lava, or never landing), the move steered along the first of these that lands safely instead: its flight's own heading, then each
 * of EDGE_DIRS nearest `intent.move` first. A Fighter that stopped steering mid-hop to Block came down short in a lava river. Its
 * other inputs (a Block, an Attack) it keeps. A flight a body could turn into Lava (`bodyTurnsToLava`: one stepped in its way) it turns off
 * the same way, where it can. With no safe way, `intent` as it is.
 */
function airKeep(ctx: AiContext, state: SimState, self: FighterState, air: Airborne, intent: Intent): Intent {
  const { tuning: tn, arena } = world(ctx, state);
  const fly = (move: Vec2) => jumpArcFrom(arena, tn, { at: self.position, y: self.y, air, move });
  const lands = (move: Vec2) => !fly(move).deadly;
  const clear = (move: Vec2) => {
    const r = fly(move);
    return !r.deadly && !bodyTurnsToLava(ctx, state, self, r.path);
  };
  if (clear(intent.move)) return intent;
  const m = intent.move;
  const flight = Math.hypot(air.vx, air.vz) > 1e-6 ? [unit({ x: air.vx, z: air.vz })] : [];
  const dirs = EDGE_DIRS.map(([x, z]) => ({ x, z })).sort((a, b) => b.x * m.x + b.z * m.z - (a.x * m.x + a.z * m.z));
  const ways = [...flight, ...dirs];
  const way = ways.find(clear) ?? (lands(intent.move) ? undefined : ways.find(lands));
  return way ? { ...intent, move: way } : intent;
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
export function hazardBehind(ctx: AiContext, state: SimState, target: Pick<FighterState, 'position' | 'y'>, dir: Vec2): boolean {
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

/** How far (m) before `target` a Wall may stand for a Kick to slam it there: most of its Knockdown's Slide is still to come. */
const WALL_NEAR = 1;

/** Whether a Kick along `dir` would drive `target` into a Wall (a Wall Slam). */
export function wallBehind(ctx: AiContext, state: SimState, target: Pick<FighterState, 'position' | 'y'>, dir: Vec2): boolean {
  const { arena, tuning } = world(ctx, state);
  const y = target.y + tuning.fighter.height / 2;
  const { x, z } = target.position;
  const far = tuning.fighter.radius + WALL_NEAR;
  return wallCrossing({ x, y, z }, { x: x + dir.x * far, y, z: z + dir.z * far }, arena) !== null;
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
/** The bounds from above of each Lava Walk Surface of an Arena: minX, maxX, minZ, maxZ (once per Arena; the key is its `walk`, which the Arena with its Doors shut shares). */
const lavaBounds = new WeakMap<ArenaGeometry['walk'], readonly (readonly [number, number, number, number])[]>();
function lavaOf(arena: ArenaGeometry): readonly (readonly [number, number, number, number])[] {
  let of = lavaBounds.get(arena.walk);
  if (!of) {
    of = arena.walk.filter((w) => w.lava === true).map(({ points }) => {
      const xs = points.map((p) => p.x);
      const zs = points.map((p) => p.z);
      return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] as const;
    });
    lavaBounds.set(arena.walk, of);
  }
  return of;
}

/** Whether any Walk Surface of the Arena is Lava. */
export const hasLava = (arena: ArenaGeometry): boolean => lavaOf(arena).length > 0;

/** Whether any Lava may lie within `r` (m, flat) of `at`: false only where there is surely none, which most places are, at little cost. */
export function lavaMayBeNear(arena: ArenaGeometry, at: Vec2, r: number): boolean {
  const far = r + 1e-3;
  return lavaOf(arena).some(([x0, x1, z0, z1]) => at.x > x0 - far && at.x < x1 + far && at.z > z0 - far && at.z < z1 + far);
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
  return safePath(arena, tuning, at, y, dir)(length);
}

/** `pathIsSafe` for one path asked about at several lengths: what it found safe already it does not look at again. */
export function safePath(arena: ArenaGeometry, tuning: TuningData, at: Vec2, y: number, dir: Vec2): (length: number) => boolean {
  let x = at.x;
  let z = at.z;
  let feet = y;
  let covered = 0;
  // How long a path along it is safe, once found: as far as the step that is not.
  let end = Infinity;
  return (length) => {
    for (; end === Infinity && covered < length; covered += SAFETY_PROBE) {
      const safe = stepIsSafe(arena, tuning, { x, z }, feet, dir);
      x += dir.x * SAFETY_PROBE;
      z += dir.z * SAFETY_PROBE;
      const g = safe ? groundBelow(arena, x, z, feet + tuning.fall.stepUp) : null;
      if (g) feet = g.y;
      else end = covered;
    }
    return length <= end;
  };
}
