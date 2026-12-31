/**
 * Arenas as Tuning Data (data/arenas/<name>.json): the geometry the
 * simulation stands Fighters on (ADR 0006). Exported from Blender by
 * art/build_<name>.py (or written by hand for the flat `circle`), and hashed
 * with the rest of Tuning Data, since it decides where bodies walk and fall.
 *
 * - Walk Surfaces: planar convex polygons (floors and ramps) Fighters stand on.
 *   Seen from above, polygons that share an edge are neighbours (the navmesh).
 *   One marked `lava`, `water` or `abyss` kills whoever lands on it.
 * - Walls: vertical segments with a bottom and a top height, that Fighter
 *   capsules cannot pass where their heights overlap.
 * - Spawns: where each team's k-th Fighter starts a Duel.
 * - An optional `radius`: a circular boundary every capsule stays inside (the flat circle).
 */
import { array, finiteNumber, nonEmptyString, positiveNumber, record, TuningDataError } from './validate';

export interface ArenaPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A floor or ramp: a planar, convex, non-vertical polygon (at least three corners, in order around it). */
export interface WalkSurface {
  readonly id: string;
  readonly points: readonly ArenaPoint[];
  /** Lava: a Fighter that comes to stand on it dies (a Death by Lava). */
  readonly lava?: boolean;
  /** Water: a Fighter that comes to stand on it drowns (a Death by Water). */
  readonly water?: boolean;
  /** Abyss: ground so far below the fight that a Fighter landing on it dies (a Death by Fall), however it got there, a Jump or not. */
  readonly abyss?: boolean;
  /**
   * Roof: a Battle map's floor Soldiers need never walk to (an Enclosure's roof, which a Player's Jump gets onto): the walk check leaves it
   * out, and no Soldier is put down on it nor any Objective or Base stood on it. Never deadly.
   */
  readonly roof?: boolean;
  /**
   * Stairs: a sloped floor drawn as steps each rising at most this far (m). Bodies still walk its slope; only the feet stand on the
   * treads (`stairHeight`).
   */
  readonly stairs?: number;
}

/** The tread a foot stands on over a stairs surface (`WalkSurface.stairs`) whose slope is at height `h` there: steps rise from its lowest to its highest corner, the first tread one rise above the foot. */
export function stairHeight(s: WalkSurface, h: number): number {
  if (!s.stairs) return h;
  const ys = s.points.map((p) => p.y);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  if (hi - lo < 1e-9) return h;
  const count = stairCount(lo, hi, s.stairs);
  const n = Math.min(count - 1, Math.max(0, Math.floor(((h - lo) / (hi - lo)) * count + 1e-9)));
  return lo + ((n + 1) / count) * (hi - lo);
}

/** How far (m) a Ramp's stairs rise per step, at most. */
export const STEP_RISE = 0.25;

/** How many steps a flight from `lo` to `hi` has when each rises at most `rise`. */
export const stairCount = (lo: number, hi: number, rise: number): number => Math.max(1, Math.ceil((hi - lo) / rise - 0.05));

/** A vertical wall segment from `a` to `b` (ground plane), solid between heights `bottom` and `top`. */
export interface WallSegment {
  readonly id: string;
  readonly a: { readonly x: number; readonly z: number };
  readonly b: { readonly x: number; readonly z: number };
  readonly bottom: number;
  readonly top: number;
}

/** Where team `team`'s Fighter number `slot` (0-based, in Fighter order) starts each Duel. */
export interface SpawnPoint {
  readonly team: number;
  readonly slot: number;
  readonly position: ArenaPoint;
  /** Yaw in radians; 0 faces +z. */
  readonly facing: number;
}

export interface ArenaGeometry {
  readonly name: string;
  /** A circular boundary (m, around the origin) every Fighter capsule stays inside, if any. */
  readonly radius?: number;
  readonly walk: readonly WalkSurface[];
  readonly walls: readonly WallSegment[];
  readonly spawns: readonly SpawnPoint[];
  /**
   * On a Battle map (docs/plans/battle-objectives.md, Stage 3a) `false`: its navmesh has no jump Links, so a big map builds cheaply and the AI
   * never leaps off its walls. `'shortcuts'` (Stage 6, a map that asks for `shortcuts`): only the Links onto a Walk Surface walking already
   * reaches (ADR 0013), never onto a roof. Absent everywhere else: every jump Link.
   */
  readonly jumpLinks?: false | 'shortcuts';
  /** The Doors standing shut this Tick (docs/plans/doors.md): Walls past `walls`, put there by `withDoors` for one Tick, never in an Arena's file. */
  readonly doors?: readonly WallSegment[];
}

/** Which Arena each kind of play uses. */
export interface ArenaSelection {
  /** The Arena every Match is fought in. */
  readonly match: string;
  /** The Arena of the Editor sandbox (and the default of `createInitialState`). */
  readonly editor: string;
}

/** `[x, y, z]` as the files write it, or `{ x, y, z }` as parsed (so parsed Tuning Data parses again). */
const triple = (v: unknown, where: string): ArenaPoint => {
  if (!Array.isArray(v)) {
    const o = record(v, where);
    return { x: finiteNumber(o, 'x', where), y: finiteNumber(o, 'y', where), z: finiteNumber(o, 'z', where) };
  }
  const a = array(v, where);
  if (a.length !== 3 || !a.every((n) => typeof n === 'number' && Number.isFinite(n))) throw new TuningDataError(`${where} must be [x, y, z], got ${JSON.stringify(v)}`);
  return { x: a[0] as number, y: a[1] as number, z: a[2] as number };
};

const pair = (v: unknown, where: string): { x: number; z: number } => {
  if (!Array.isArray(v)) {
    const o = record(v, where);
    return { x: finiteNumber(o, 'x', where), z: finiteNumber(o, 'z', where) };
  }
  const a = array(v, where);
  if (a.length !== 2 || !a.every((n) => typeof n === 'number' && Number.isFinite(n))) throw new TuningDataError(`${where} must be [x, z], got ${JSON.stringify(v)}`);
  return { x: a[0] as number, z: a[1] as number };
};

/** Twice the signed area of the polygon seen from above (x, z). */
function signedArea2(points: readonly ArenaPoint[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    s += p.x * q.z - q.x * p.z;
  }
  return s;
}

/** Throws unless the polygon is convex and non-degenerate from above, and planar (within 1 cm). */
export function checkSurface(s: Pick<WalkSurface, 'id' | 'points'>, where: string): void {
  const pts = s.points;
  if (pts.length < 3) throw new TuningDataError(`${where}.points must have at least 3 corners`);
  const area = signedArea2(pts);
  if (Math.abs(area) < 1e-6) throw new TuningDataError(`${where} is degenerate (no area from above)`);
  const sign = Math.sign(area);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const c = pts[(i + 2) % pts.length]!;
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (cross * sign < -1e-9) throw new TuningDataError(`${where} is not convex (at corner ${(i + 1) % pts.length})`);
  }
  const plane = surfacePlane(s);
  for (const p of pts) {
    if (Math.abs(plane.a * p.x + plane.c * p.z + plane.d - p.y) > 0.01) throw new TuningDataError(`${where} is not planar`);
  }
}

/** The surface's plane as y = a·x + c·z + d (through its first three corners' best fit: Newell's normal). */
export function surfacePlane(s: WalkSurface): { readonly a: number; readonly c: number; readonly d: number } {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const pts = s.points;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    nx += (p.y - q.y) * (p.z + q.z);
    ny += (p.z - q.z) * (p.x + q.x);
    nz += (p.x - q.x) * (p.y + q.y);
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  const n = pts.length;
  if (Math.abs(ny) < 1e-9) throw new TuningDataError(`arena surface ${s.id} is vertical`);
  // n·(p - centroid) = 0  →  y = cy - (nx (x - cx) + nz (z - cz)) / ny
  const a = -nx / ny;
  const c = -nz / ny;
  return { a, c, d: cy / n - a * (cx / n) - c * (cz / n) };
}

/** Validate one raw Arena file. Throws TuningDataError naming the path. */
export function parseArena(raw: unknown, where: string): ArenaGeometry {
  const r = record(raw, where);
  const name = nonEmptyString(r, 'name', where);
  const ids = new Set<string>();
  const walk = array(r.walk, `${where}.walk`).map((w, i): WalkSurface => {
    const at = `${where}.walk[${i}]`;
    const o = record(w, at);
    const id = nonEmptyString(o, 'id', at);
    if (ids.has(id)) throw new TuningDataError(`${at}: duplicate id "${id}"`);
    ids.add(id);
    const kinds = (['lava', 'water', 'abyss'] as const).filter((k) => {
      if (o[k] !== undefined && typeof o[k] !== 'boolean') throw new TuningDataError(`${at}.${k} must be true or false`);
      return o[k] === true;
    });
    if (kinds.length > 1) throw new TuningDataError(`${at} cannot be both ${kinds.join(' and ')}`);
    const points = array(o.points, `${at}.points`).map((p, k) => triple(p, `${at}.points[${k}]`));
    if (o.roof !== undefined && o.roof !== true) throw new TuningDataError(`${at}.roof must be true or left out`);
    if (o.roof && kinds[0]) throw new TuningDataError(`${at}: a roof is never ${kinds[0]}`);
    if (o.stairs !== undefined && !(typeof o.stairs === 'number' && o.stairs > 0)) throw new TuningDataError(`${at}.stairs must be a rise above 0 or left out`);
    const base: WalkSurface = kinds[0] ? { id, points, [kinds[0]]: true } : o.roof ? { id, points, roof: true } : { id, points };
    const surface: WalkSurface = o.stairs === undefined ? base : { ...base, stairs: o.stairs as number };
    checkSurface(surface, at);
    return surface;
  });
  if (walk.length === 0) throw new TuningDataError(`${where}.walk must hold at least one Walk Surface`);
  const walls = array(r.walls ?? [], `${where}.walls`).map((w, i): WallSegment => {
    const at = `${where}.walls[${i}]`;
    const o = record(w, at);
    const bottom = finiteNumber(o, 'bottom', at);
    const top = finiteNumber(o, 'top', at);
    if (top <= bottom) throw new TuningDataError(`${at}.top must be above its bottom`);
    return { id: nonEmptyString(o, 'id', at), a: pair(o.a, `${at}.a`), b: pair(o.b, `${at}.b`), bottom, top };
  });
  const spawnsOf = (raw: unknown, where: string) =>
    array(raw ?? [], where).map((s, i): SpawnPoint => {
      const at = `${where}[${i}]`;
      const o = record(s, at);
      const team = finiteNumber(o, 'team', at);
      const slot = finiteNumber(o, 'slot', at);
      if (team !== 0 && team !== 1) throw new TuningDataError(`${at}.team must be 0 or 1`);
      if (!Number.isInteger(slot) || slot < 0) throw new TuningDataError(`${at}.slot must be an integer >= 0`);
      return { team, slot, position: triple(o.position, `${at}.position`), facing: finiteNumber(o, 'facing', at) };
    });
  const spawns = spawnsOf(r.spawns, `${where}.spawns`);
  const arena: ArenaGeometry = { name, walk, walls, spawns };
  return r.radius === undefined ? arena : { ...arena, radius: positiveNumber(r, 'radius', where) };
}

export function parseArenaSelection(raw: unknown, arenas: Readonly<Record<string, ArenaGeometry>>): ArenaSelection {
  const r = record(raw, 'arena');
  const pick = (key: 'match' | 'editor') => {
    const name = nonEmptyString(r, key, 'arena');
    if (!arenas[name]) throw new TuningDataError(`arena.${key}: no Arena "${name}" (have: ${Object.keys(arenas).join(', ')})`);
    return name;
  };
  return { match: pick('match'), editor: pick('editor') };
}
