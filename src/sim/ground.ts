/**
 * The Arena's geometry inside the simulation (ADR 0006): which Walk Surface is
 * under a point and how high it is, and the Walls Fighter capsules cannot pass.
 * Pure functions of Tuning Data. The per-Arena lookup grid is a cache derived
 * from Tuning Data only (never state), so it cannot change an outcome.
 *
 * Loads only the Tuning Data, so every walker (nav, levels, collision, the Arena kinds) can use it without loading the
 * Arena registry (`arena.ts`, which turns an Arena name into geometry).
 */
import { surfacePlane, type ArenaGeometry, type TuningData, type WalkSurface, type WallSegment } from '../tuning';
import type { Vec2 } from './state';
import type { Vec3 } from './vec';

/** A Walk Surface ready for queries: its plane (y = a·x + c·z + d) and bounds from above. */
interface IndexedSurface {
  readonly surface: WalkSurface;
  readonly a: number;
  readonly c: number;
  readonly d: number;
  /** +1 or -1: the winding from above, so "inside" is the same side of every edge. */
  readonly winding: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Per edge, how far (scaled by its length) a point may lie outside it and still count as inside: EDGE_EPS × its length. */
  readonly slack: readonly number[];
}

interface ArenaIndex {
  readonly surfaces: readonly IndexedSurface[];
  readonly x0: number;
  readonly z0: number;
  readonly cols: number;
  readonly rows: number;
  /** Per grid cell, the indices of the surfaces whose bounds overlap it, ascending. */
  readonly cells: readonly (readonly number[])[];
  /** The last point looked up and the surfaces there: a Tick asks for the same point several times. A cache of a pure function, so it cannot change an outcome. */
  last: { readonly x: number; readonly z: number; readonly at: readonly number[] } | null;
  /** Per Wall (in file order), its bounds from above: minX, maxX, minZ, maxZ. */
  readonly wallBounds: Float64Array;
  /** Per Wall (in file order), the way it runs from above: x, then z, from its `a` to its `b`. */
  readonly wallRuns: Float64Array;
  /** Per surface, the `floorBetween` that last looked into it, and how many there have been: one that reaches over several cells is looked into once. */
  readonly looked: Uint32Array;
  looks: number;
  /** Per body radius, per grid cell, the Walls (ascending) that come within two radii of it: built on first use. */
  readonly wallCells: Map<number, readonly (readonly number[])[]>;
  /** `[i]` for each surface i, shared, so a lookup that finds one surface allocates nothing. */
  readonly one: readonly (readonly number[])[];
  /** The height of the lowest point of any Walk Surface. */
  readonly lowest: number;
}

/** Grid cell size (m) of the surface lookup. */
const CELL = 1;
/** A point this close outside an edge still counts as on the surface (shared edges never leave a gap). */
const EDGE_EPS = 1e-6;

const indexes = new WeakMap<ArenaGeometry, ArenaIndex>();
const NONE: readonly number[] = [];

function buildIndex(arena: ArenaGeometry): ArenaIndex {
  const surfaces = arena.walk.map((surface): IndexedSurface => {
    const { a, c, d } = surfacePlane(surface);
    const xs = surface.points.map((p) => p.x);
    const zs = surface.points.map((p) => p.z);
    let area = 0;
    surface.points.forEach((p, i) => {
      const q = surface.points[(i + 1) % surface.points.length]!;
      area += p.x * q.z - q.x * p.z;
    });
    const slack = surface.points.map((p, i) => {
      const q = surface.points[(i + 1) % surface.points.length]!;
      return EDGE_EPS * Math.hypot(q.x - p.x, q.z - p.z);
    });
    return { surface, a, c, d, winding: Math.sign(area), minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), slack };
  });
  const x0 = Math.floor(Math.min(...surfaces.map((s) => s.minX)));
  const z0 = Math.floor(Math.min(...surfaces.map((s) => s.minZ)));
  const cols = Math.ceil((Math.max(...surfaces.map((s) => s.maxX)) - x0) / CELL) + 1;
  const rows = Math.ceil((Math.max(...surfaces.map((s) => s.maxZ)) - z0) / CELL) + 1;
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  surfaces.forEach((s, i) => {
    const c0 = Math.floor((s.minX - x0) / CELL);
    const c1 = Math.floor((s.maxX - x0) / CELL);
    const r0 = Math.floor((s.minZ - z0) / CELL);
    const r1 = Math.floor((s.maxZ - z0) / CELL);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells[r * cols + c]!.push(i);
  });
  let lowest = Infinity;
  for (const w of arena.walk) for (const p of w.points) if (p.y < lowest) lowest = p.y;
  const wallBounds = new Float64Array(arena.walls.length * 4);
  arena.walls.forEach((w, i) => wallBounds.set([Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x), Math.min(w.a.z, w.b.z), Math.max(w.a.z, w.b.z)], i * 4));
  const wallRuns = new Float64Array(arena.walls.flatMap((w) => [w.b.x - w.a.x, w.b.z - w.a.z]));
  return { surfaces, x0, z0, cols, rows, cells, last: null, wallBounds, wallRuns, looked: new Uint32Array(surfaces.length), looks: 0, wallCells: new Map(), one: surfaces.map((_, i) => [i]), lowest };
}

function indexOf(arena: ArenaGeometry): ArenaIndex {
  let index = indexes.get(arena);
  if (!index) {
    index = buildIndex(arena);
    indexes.set(arena, index);
  }
  return index;
}

/** `arena` with `doors` standing shut in it this Tick (ADR 0037): every Wall test meets them too. It shares `arena`'s index, so it costs nothing to make. */
export function withDoors(arena: ArenaGeometry, doors: readonly WallSegment[]): ArenaGeometry {
  if (doors.length === 0) return arena;
  const shut = { ...arena, doors };
  indexes.set(shut, indexOf(arena));
  return shut;
}

function inside(s: IndexedSurface, x: number, z: number): boolean {
  if (x < s.minX - EDGE_EPS || x > s.maxX + EDGE_EPS || z < s.minZ - EDGE_EPS || z > s.maxZ + EDGE_EPS) return false;
  const pts = s.surface.points;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const cross = (ex * (z - p.z) - ez * (x - p.x)) * s.winding;
    if (cross < -s.slack[i]!) return false;
  }
  return true;
}

/** Surfaces (by index into `arena.walk`) whose polygon, seen from above, contains (x, z), ascending. */
export function surfacesAt(arena: ArenaGeometry, x: number, z: number): readonly number[] {
  const index = indexOf(arena);
  if (index.last && index.last.x === x && index.last.z === z) return index.last.at;
  const c = Math.floor((x - index.x0) / CELL);
  const r = Math.floor((z - index.z0) / CELL);
  const list = c < 0 || r < 0 || c >= index.cols || r >= index.rows ? NONE : index.cells[r * index.cols + c]!;
  // A cell only one surface reaches (most of a map's floor): no array is made.
  const at = list.length === 1 ? (inside(index.surfaces[list[0]!]!, x, z) ? index.one[list[0]!]! : NONE) : list.filter((i) => inside(index.surfaces[i]!, x, z));
  index.last = { x, z, at };
  return at;
}

/** Whether Walk Surface `i`'s polygon, seen from above, contains (x, z) (its edges count). */
export function onSurface(arena: ArenaGeometry, i: number, x: number, z: number): boolean {
  return inside(indexOf(arena).surfaces[i]!, x, z);
}

/** The height of Walk Surface `i` above (x, z) (its plane, wherever the point is). */
export function surfaceHeight(arena: ArenaGeometry, i: number, x: number, z: number): number {
  const s = indexOf(arena).surfaces[i]!;
  return s.a * x + s.c * z + s.d;
}

/** The ground a body at (x, z) can stand on: the highest Walk Surface there no higher than `maxY`. */
export interface Ground {
  /** Index into `arena.walk`. */
  readonly surface: number;
  readonly y: number;
}

/**
 * The highest Walk Surface under (x, z) at or below `maxY`, or null when there
 * is none (off the Arena, or only higher ground). Ties go to the lower index.
 */
export function groundBelow(arena: ArenaGeometry, x: number, z: number, maxY: number): Ground | null {
  let best: Ground | null = null;
  for (const i of surfacesAt(arena, x, z)) {
    const y = surfaceHeight(arena, i, x, z);
    if (y > maxY + 1e-9) continue;
    if (!best || y > best.y) best = { surface: i, y };
  }
  return best;
}

/** How far (m) to either side of a line `floorBetween` looks for the cells it goes over: far more than any rounding, and than `EDGE_EPS`. */
const LINE_WIDE = 1e-3;

/**
 * Whether a Walk Surface (a Deck, a ledge's floor, a ramp, a roof) lies across the straight line from (x, y, z) to (tx, ty, tz): the line passes
 * through its plane, from either side, inside its outline. Only the surfaces the line's bounds overlap, with an end on each side, are looked into:
 * those of the grid cells the line goes over, for the point where it passes through one lies in such a cell. (Any one will do, so their order is nothing.)
 */
export function floorBetween(arena: ArenaGeometry, x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
  const minX = Math.min(x, tx);
  const maxX = Math.max(x, tx);
  const minZ = Math.min(z, tz);
  const maxZ = Math.max(z, tz);
  const index = indexOf(arena);
  const { x0, z0, cols, rows, cells, surfaces, looked } = index;
  if (index.looks === 0xffffffff) {
    looked.fill(0);
    index.looks = 0;
  }
  const look = ++index.looks;
  const r0 = Math.max(0, Math.floor((minZ - LINE_WIDE - z0) / CELL));
  const r1 = Math.min(rows - 1, Math.floor((maxZ + LINE_WIDE - z0) / CELL));
  // How far along x the line goes per metre along z. One that hardly leaves its row (or is a point) is looked at over its whole length.
  const slope = maxZ - minZ > LINE_WIDE ? (tx - x) / (tz - z) : null;
  for (let r = r0; r <= r1; r++) {
    // The stretch of the line over this row of cells.
    let from = minX;
    let to = maxX;
    if (slope !== null) {
      const p = x + (z0 + r * CELL - LINE_WIDE - z) * slope;
      const q = x + (z0 + (r + 1) * CELL + LINE_WIDE - z) * slope;
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
    }
    const c0 = Math.max(0, Math.floor((from - LINE_WIDE - x0) / CELL));
    const c1 = Math.min(cols - 1, Math.floor((to + LINE_WIDE - x0) / CELL));
    for (let c = c0; c <= c1; c++) {
      const list = cells[r * cols + c]!;
      for (let k = 0; k < list.length; k++) {
        const i = list[k]!;
        if (looked[i] === look) continue;
        looked[i] = look;
        const s = surfaces[i]!;
        if (maxX < s.minX || minX > s.maxX || maxZ < s.minZ || minZ > s.maxZ) continue;
        const over = y - (s.a * x + s.c * z + s.d);
        const under = ty - (s.a * tx + s.c * tz + s.d);
        if (over * under >= 0) continue;
        const t = over / (over - under);
        if (inside(s, x + (tx - x) * t, z + (tz - z) * t)) return true;
      }
    }
  }
  return false;
}

/** The height of the lowest point of any Walk Surface: a body falling below it will never land. */
export const lowestGround = (arena: ArenaGeometry): number => indexOf(arena).lowest;

/** How far (m) below the Arena's lowest Walk Surface a body is lost: nothing can catch it any more. */
export const VOID_DEPTH = 5;

/** Whether a body with feet at `y` has fallen out of the Arena (through a gap in it): the safety net that kills it, a Death by Fall. */
export const outOfArena = (arena: ArenaGeometry, y: number): boolean => y < lowestGround(arena) - VOID_DEPTH;

/** What kills a body standing at `y` at (x, z): the ground under its feet is a `lava`, `water` or `abyss` Walk Surface; null if none. */
export function deadlyGround(arena: ArenaGeometry, x: number, z: number, y: number): DeadlyGround | null {
  const g = groundBelow(arena, x, z, y + 1e-6);
  if (!g || g.y < y - 1e-6) return null;
  return deadly(arena.walk[g.surface]!);
}

/** How a deadly Walk Surface kills whoever comes to stand on it: the Death's cause (an Abyss is a Death by Fall). */
export type DeadlyGround = 'Lava' | 'Water' | 'Fall';

/** What a Walk Surface kills whoever stands on with, if anything. */
export const deadly = (s: WalkSurface): DeadlyGround | null => (s.lava ? 'Lava' : s.water ? 'Water' : s.abyss ? 'Fall' : null);

/**
 * Whether a body standing at `y` at (x, z) would be inside solid ground: some
 * Walk Surface there lies above a step (`fall.stepUp`) over its feet but below
 * its top (`fighter.height`). Higher ground than a step is a wall even where no
 * Wall was drawn; ground well overhead (a gallery) is not.
 */
export function blockedAt(arena: ArenaGeometry, x: number, z: number, y: number, tuning: TuningData): boolean {
  for (const i of surfacesAt(arena, x, z)) {
    const h = surfaceHeight(arena, i, x, z);
    if (h > y + tuning.fall.stepUp + 1e-9 && h < y + tuning.fighter.height) return true;
  }
  return false;
}

/**
 * Whether a body standing at `y` at `p` has room over its head to be as tall and wide as `now` has it: no Walk Surface stands in the way
 * (`blockedAt`), and no Wall that hangs over it (a doorway's lintel). A Wall beside it only pushes it aside (`pushOutOfWalls`).
 */
export function headroom(arena: ArenaGeometry, p: Vec2, y: number, now: TuningData): boolean {
  if (blockedAt(arena, p.x, p.z, y, now)) return false;
  const { radius, height } = now.fighter;
  const over = (w: WallSegment): boolean => {
    if (w.bottom <= y + now.fall.stepUp || w.bottom >= y + height) return false;
    const [ex, ez] = [w.b.x - w.a.x, w.b.z - w.a.z];
    const len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - w.a.x) * ex + (p.z - w.a.z) * ez) / len2));
    return Math.hypot(p.x - w.a.x - ex * t, p.z - w.a.z - ez * t) < radius;
  };
  return !arena.walls.some(over) && !arena.doors?.some(over);
}

/**
 * The Walk Surface a body rising from feet at `fromY` to `toY` at (x, z) bumps its head on: the lowest one there
 * between its last top and its new top (`fighter.height` above the feet) and more than a step (`fall.stepUp`)
 * above its new feet. A Walk Surface is solid from below. Null when nothing is overhead.
 */
export function ceilingAbove(arena: ArenaGeometry, x: number, z: number, fromY: number, toY: number, tuning: TuningData): number | null {
  const { height } = tuning.fighter;
  let best: number | null = null;
  for (const i of surfacesAt(arena, x, z)) {
    const h = surfaceHeight(arena, i, x, z);
    if (h < fromY + height - 1e-9 || h > toY + height + 1e-9 || h <= toY + tuning.fall.stepUp + 1e-9) continue;
    if (best === null || h < best) best = h;
  }
  return best;
}

/**
 * Where the segment a→b first crosses a Wall (its vertical face, between `bottom` and `top`): `t` along the
 * segment (0 at a) and the point, or null. Ties go to the Wall earlier in the file.
 */
export function wallCrossing(a: Vec3, b: Vec3, arena: Pick<ArenaGeometry, 'walls' | 'doors'>): { t: number; point: Vec3 } | null {
  const hit = wallHit(a, b, arena);
  return hit && { t: hit.t, point: hit.point };
}

/** A segment no longer than this (m) along x and z is only tried against the Walls about its start: half of `WALLS_AROUND`, so none it could cross is ever left out. */
const SHORT = 0.5;

/** A segment that passes a Wall's bounds by more than this (m) does not cross it, and the two are not so near parallel (the cross product of their runs) that rounding could say it does. */
const CLEAR_BY = 1e-3;
const PARALLEL = 1e-6;

/** `wallsAround`, for whatever Walls a segment is tried against: null too where they are no indexed Arena's. */
const wallsAbout = (arena: Pick<ArenaGeometry, 'walls' | 'doors'>, x: number, z: number): readonly number[] | null => (indexes.has(arena as ArenaGeometry) ? wallsAround(arena as ArenaGeometry, x, z) : null);

/**
 * `wallCrossing`, also naming the Wall crossed (for a render-only effect that needs its face's direction). A short segment (a step of a shock, a Tick of a
 * Throwable's flight) only looks at the Walls near it, in file order, so it finds what a look at every one would: a deep Delver Floor has over 600. A longer
 * one passes over those whose bounds it stays clear of.
 */
export function wallHit(a: Vec3, b: Vec3, arena: Pick<ArenaGeometry, 'walls' | 'doors'>): { t: number; point: Vec3; wall: WallSegment } | null {
  let best: { t: number; point: Vec3; wall: WallSegment } | null = null;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const near = Math.abs(dx) <= SHORT && Math.abs(dz) <= SHORT ? wallsAbout(arena, a.x, a.z) : null;
  const walls = near ? near.length : arena.walls.length;
  const count = walls + (arena.doors?.length ?? 0);
  const index = near ? undefined : indexes.get(arena as ArenaGeometry);
  const minX = Math.min(a.x, b.x) - CLEAR_BY;
  const maxX = Math.max(a.x, b.x) + CLEAR_BY;
  const minZ = Math.min(a.z, b.z) - CLEAR_BY;
  const maxZ = Math.max(a.z, b.z) + CLEAR_BY;
  for (let k = 0; k < count; k++) {
    if (index && k < walls) {
      const { wallBounds: box, wallRuns: run } = index;
      if ((maxX < box[k * 4]! || minX > box[k * 4 + 1]! || maxZ < box[k * 4 + 2]! || minZ > box[k * 4 + 3]!) && Math.abs(dx * run[k * 2 + 1]! - dz * run[k * 2]!) > PARALLEL) continue;
    }
    const w = k < walls ? arena.walls[near ? near[k]! : k]! : arena.doors![k - walls]!;
    const ex = w.b.x - w.a.x;
    const ez = w.b.z - w.a.z;
    const denom = dx * ez - dz * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const t = ((w.a.x - a.x) * ez - (w.a.z - a.z) * ex) / denom;
    const u = ((w.a.x - a.x) * dz - (w.a.z - a.z) * dx) / denom;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const y = a.y + (b.y - a.y) * t;
    if (y < w.bottom || y > w.top) continue;
    if (!best || t < best.t) best = { t, point: { x: a.x + dx * t, y, z: a.z + dz * t }, wall: w };
  }
  return best;
}

/** Whether a Wall's solid height range overlaps a capsule standing at `y` (from `stepUp` above its feet to its top). */
const wallOverlaps = (w: WallSegment, y: number, stepUp: number, height: number): boolean => w.bottom < y + height && w.top > y + stepUp;

/** The Walls (ascending) that come within two radii (`radius`) of grid cell (c, r) of `index`. */
function wallsNear(index: ArenaIndex, radius: number, c: number, r: number): readonly number[] {
  let cells = index.wallCells.get(radius);
  if (!cells) {
    const near = 2 * radius + 1e-9;
    const b = index.wallBounds;
    const all: number[][] = Array.from({ length: index.cols * index.rows }, () => []);
    for (let k = 0; k < b.length / 4; k++) {
      const c0 = Math.max(0, Math.floor((b[k * 4]! - near - index.x0) / CELL));
      const c1 = Math.min(index.cols - 1, Math.floor((b[k * 4 + 1]! + near - index.x0) / CELL));
      const r0 = Math.max(0, Math.floor((b[k * 4 + 2]! - near - index.z0) / CELL));
      const r1 = Math.min(index.rows - 1, Math.floor((b[k * 4 + 3]! + near - index.z0) / CELL));
      for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) all[rr * index.cols + cc]!.push(k);
    }
    cells = all;
    index.wallCells.set(radius, cells);
  }
  return cells[r * index.cols + c]!;
}

/** How far (m) from a point `wallsAround` looks at least. */
export const WALLS_AROUND = 1;

/** The Walls (indices into `arena.walls`, ascending) within `WALLS_AROUND` of (x, z), and some a little farther; null off the Arena's grid (then any Wall may be). Doors are not among them. */
export function wallsAround(arena: ArenaGeometry, x: number, z: number): readonly number[] | null {
  const index = indexOf(arena);
  const c = Math.floor((x - index.x0) / CELL);
  const r = Math.floor((z - index.z0) / CELL);
  return c >= 0 && r >= 0 && c < index.cols && r < index.rows ? wallsNear(index, WALLS_AROUND / 2, c, r) : null;
}

/**
 * Push a circle (a Fighter capsule from above) of `radius` at `p` out of
 * every Wall it overlaps at its height, in file order. Deterministic.
 *
 * Only the Walls within two radii of its grid cell are looked at, while the pushes move it less than a radius
 * altogether (so no other Wall comes within reach); otherwise, or off the grid, every Wall is. Either way the
 * result is the same as pushing it out of every Wall in turn.
 */
export function pushOutOfWalls(p: Vec2, y: number, arena: ArenaGeometry, tuning: TuningData): Vec2 {
  const index = indexOf(arena);
  const c = Math.floor((p.x - index.x0) / CELL);
  const r = Math.floor((p.z - index.z0) / CELL);
  if (c >= 0 && r >= 0 && c < index.cols && r < index.rows) {
    const near = pushOut(p, y, arena, tuning, wallsNear(index, tuning.fighter.radius, c, r));
    if (near.moved < tuning.fighter.radius) return near.at;
  }
  return pushOut(p, y, arena, tuning, null).at;
}

/**
 * The longest step, as a share of the body's radius, a body may move between two pushes out of the Walls (`sweepOutOfWalls`). A body pushed
 * out stands a radius or more from every Wall's line, so a step no longer than this cannot carry its centre across one, however thin.
 */
export const SWEEP_STEP = 0.5;

/**
 * Where a body (a circle of `fighter.radius`, its feet going from `fromY` to `toY`) moving straight from `from` to `to` this Tick ends,
 * kept out of the Walls all the way (ADR 0035). Pushing a body out of the Walls only where it ends (`pushOutOfWalls`) pushes a centre that
 * crossed a Wall's line out on the far side: a fast push went through. So a move longer than `SWEEP_STEP` radii whose centre crosses a
 * Wall it meets at its height is cut into equal steps no longer than that, pushed out of the Walls after each: it stops at the Wall's
 * face, sliding along it as a body pushed out at the end does. Any other move is `to` itself, untouched (the cheap, usual case: a
 * walk, a slow push, or a fast one through the open). Deterministic: the steps are fixed by the move alone.
 */
export function sweepOutOfWalls(from: Vec2, fromY: number, to: Vec2, toY: number, arena: ArenaGeometry, tuning: TuningData): Vec2 {
  if (arena.walls.length === 0) return to;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const most = tuning.fighter.radius * SWEEP_STEP;
  const len = Math.hypot(dx, dz);
  // `>` is false for NaN too: nothing to sweep.
  if (!(len > most) || !crossesWall(from, fromY, to, toY, arena, tuning)) return to;
  const n = Math.ceil(len / most);
  const sx = dx / n;
  const sz = dz / n;
  let p = from;
  for (let k = 1; k <= n; k++) p = pushOutOfWalls({ x: p.x + sx, z: p.z + sz }, fromY + ((toY - fromY) * k) / n, arena, tuning);
  return p;
}

/** Whether the centre's path `from` → `to` (feet from `fromY` to `toY`) crosses a Wall that stands at the body's height where it crosses. */
function crossesWall(from: Vec2, fromY: number, to: Vec2, toY: number, arena: ArenaGeometry, tuning: TuningData): boolean {
  const bounds = indexOf(arena).wallBounds;
  const { stepUp } = tuning.fall;
  const { height } = tuning.fighter;
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minZ = Math.min(from.z, to.z);
  const maxZ = Math.max(from.z, to.z);
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const count = arena.walls.length + (arena.doors?.length ?? 0);
  for (let k = 0; k < count; k++) {
    // (A Door has no bounds in the index: a comparison with none is false.)
    if (maxX < bounds[k * 4]! || minX > bounds[k * 4 + 1]! || maxZ < bounds[k * 4 + 2]! || minZ > bounds[k * 4 + 3]!) continue;
    const w = arena.walls[k] ?? arena.doors![k - arena.walls.length]!;
    const ex = w.b.x - w.a.x;
    const ez = w.b.z - w.a.z;
    const denom = dx * ez - dz * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const t = ((w.a.x - from.x) * ez - (w.a.z - from.z) * ex) / denom;
    const u = ((w.a.x - from.x) * dz - (w.a.z - from.z) * dx) / denom;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    if (wallOverlaps(w, fromY + (toY - fromY) * t, stepUp, height)) return true;
  }
  return false;
}

/** Push the circle at `p` out of the Walls `walls` (indices, ascending; null: all of them) in turn: where it ends, and how far it was pushed altogether. */
function pushOut(p: Vec2, y: number, arena: ArenaGeometry, tuning: TuningData, walls: readonly number[] | null): { at: Vec2; moved: number } {
  const { radius, height } = tuning.fighter;
  const bounds = indexOf(arena).wallBounds;
  // Beyond a Wall's bounds by more than the radius, the circle cannot touch it.
  const far = radius + 1e-9;
  let { x, z } = p;
  let moved = 0;
  const count = walls ? walls.length : arena.walls.length;
  // The Doors standing shut come after the Walls, all of them every time (they are few, and have no bounds in the index).
  const all = count + (arena.doors?.length ?? 0);
  for (let n = 0; n < all; n++) {
    const k = n >= count ? arena.walls.length + n - count : walls ? walls[n]! : n;
    const w = arena.walls[k] ?? arena.doors![n - count]!;
    if (x < bounds[k * 4]! - far || x > bounds[k * 4 + 1]! + far || z < bounds[k * 4 + 2]! - far || z > bounds[k * 4 + 3]! + far) continue;
    if (!wallOverlaps(w, y, tuning.fall.stepUp, height)) continue;
    const ex = w.b.x - w.a.x;
    const ez = w.b.z - w.a.z;
    const len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - w.a.x) * ex + (z - w.a.z) * ez) / len2));
    const qx = w.a.x + ex * t;
    const qz = w.a.z + ez * t;
    let dx = x - qx;
    let dz = z - qz;
    const d = Math.hypot(dx, dz);
    if (d >= radius) continue;
    if (d < 1e-12) {
      // Exactly on the wall: out along its left-hand normal.
      const l = Math.sqrt(len2) || 1;
      dx = -ez / l;
      dz = ex / l;
    } else {
      dx /= d;
      dz /= d;
    }
    moved += radius - d;
    x = qx + dx * radius;
    z = qz + dz * radius;
  }
  return { at: { x, z }, moved };
}
