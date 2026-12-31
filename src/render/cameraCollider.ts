import * as THREE from 'three';
import type { ArenaGeometry, WallSegment } from '../tuning';
import { wallCrossing } from '../sim';
import { DECK_SLAB, MIN_WALL_HEIGHT } from './mapModel';
/**
 * How far off what it hit the camera stops (m), measured square to the face it hit, against an Arena's geometry: clear of a Wall drawn 0.6 m
 * thick round its line (a Map Editor map's Wall Brush: `mapModel`; an Enclosure's, a Delver Floor's Halls and Passages, is drawn outside its
 * line), plus the camera's near plane.
 */
const MARGIN = 0.45;
/** The same against the drawn solids (`cameraSolids`): they are the faces themselves, so only the near plane and a little air. */
const DRAWN_MARGIN = 0.2;
/** The shallowest angle's cosine the margin is scaled by, so a glancing hit does not pull the camera all the way in. */
const MIN_COS = 0.25;
/** How long (s) the eye takes to let out the whole way once what pulled it in is passed. It moves in at once. */
export const EASE_OUT = 0.2;
/** A gap (s) between two frames longer than this starts the easing afresh (a new Floor, a pause). */
const EASE_GAP = 0.5;
/** The grid's cells (m) seen from above. */
const CELL = 2;
/** Hits nearer the ray's start than this share of it are its own start's face (the floor the feet stand on). */
const NEAR_START = 1e-6;

/** Where a segment first crosses the collider: how far along it (0 to 1), and the cosine between it and the face's normal. */
interface Hit {
  t: number;
  cos: number;
}

/**
 * Keeps the third-person camera inside the Arena: a ray from the pivot (over the Fighter's shoulder) to where the camera wants to be, and
 * one to each of its near plane's corners, against the Arena's solids. On a hit, the camera is pulled in to just short of it, and lets out
 * again eased (`EASE_OUT`). Render-only.
 *
 * The solids are triangles bucketed in a 2D grid from above (`CELL`), so a ray costs about the same on any Floor: either a compiled map's
 * drawn solids (`cameraSolids`, `mapModel.ts`: every face as drawn, a Ramp's slope in place of its stairs, less the see-through Rails and
 * low Walls), or, for an Arena drawn otherwise, a cheap proxy of its geometry (its tall Walls, its Walk Surfaces both sides, and a slab's
 * underside under each).
 */
export class CameraCollider {
  /** Each triangle's corners (x, y, z each) and its unit normal (x, y, z): 12 numbers a triangle. */
  private readonly tris: Float64Array;
  private readonly cells = new Map<number, Int32Array>();
  /** The last query that tested each triangle, so a triangle in several cells is tested once. */
  private readonly stamps: Uint32Array;
  private stamp = 0;
  /** The triangle the last hit crossed. */
  private hitTri = -1;
  private readonly margin: number;
  /** Whether the eye lets out eased (off: it goes straight to where it may, as the camera check wants). */
  easing = true;
  /** The Doors standing shut now (docs/plans/doors.md): they stop the camera too. */
  doors: readonly WallSegment[] = [];
  /** The share of the way out the eye stood last frame, and when (s); null: none yet. */
  private last: { share: number; at: number } | null = null;
  /** The clock (s) the easing reads. */
  private readonly now: () => number;

  /**
   * From the Arena's geometry, or from triangles (`solids`: their corners, 9 numbers a triangle) of what is drawn. `now` is the clock (s)
   * the easing reads (default the page's).
   */
  constructor(arena: ArenaGeometry | { readonly solids: ArrayLike<number> }, now: () => number = () => performance.now() / 1000) {
    this.now = now;
    const corners = 'solids' in arena ? arena.solids : arenaTriangles(arena);
    this.margin = 'solids' in arena ? DRAWN_MARGIN : MARGIN;
    const n = Math.floor(corners.length / 9);
    const tris = new Float64Array(n * 12);
    let kept = 0;
    const lists = new Map<number, number[]>();
    for (let t = 0; t < n; t++) {
      const c = (k: number) => corners[t * 9 + k]!;
      const [e1x, e1y, e1z] = [c(3) - c(0), c(4) - c(1), c(5) - c(2)];
      const [e2x, e2y, e2z] = [c(6) - c(0), c(7) - c(1), c(8) - c(2)];
      let [nx, ny, nz] = [e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x];
      const len = Math.hypot(nx, ny, nz);
      // A triangle with no area stops nothing.
      if (len < 1e-9) continue;
      [nx, ny, nz] = [nx / len, ny / len, nz / len];
      const o = kept * 12;
      for (let k = 0; k < 9; k++) tris[o + k] = c(k);
      tris[o + 9] = nx;
      tris[o + 10] = ny;
      tris[o + 11] = nz;
      const x0 = cellOf(Math.min(c(0), c(3), c(6)));
      const x1 = cellOf(Math.max(c(0), c(3), c(6)));
      const z0 = cellOf(Math.min(c(2), c(5), c(8)));
      const z1 = cellOf(Math.max(c(2), c(5), c(8)));
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = cellKey(cx, cz);
          let l = lists.get(key);
          if (!l) lists.set(key, (l = []));
          l.push(kept);
        }
      kept++;
    }
    this.tris = tris.subarray(0, kept * 12);
    for (const [k, l] of lists) this.cells.set(k, Int32Array.from(l));
    this.stamps = new Uint32Array(kept);
  }

  /** How many triangles it holds. */
  get triangles(): number {
    return this.tris.length / 12;
  }

  /** Where the segment a → b first crosses a solid, or null (`out`, reused). */
  private hit(a: THREE.Vector3Like, b: THREE.Vector3Like, out: Hit): Hit | null {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    if (++this.stamp === 0xffffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    const stamp = this.stamp;
    const T = this.tris;
    let best = Infinity;
    let bestTri = -1;
    const x0 = cellOf(Math.min(a.x, b.x));
    const x1 = cellOf(Math.max(a.x, b.x));
    const z0 = cellOf(Math.min(a.z, b.z));
    const z1 = cellOf(Math.max(a.z, b.z));
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const t = list[i]!;
          if (this.stamps[t] === stamp) continue;
          this.stamps[t] = stamp;
          // Möller–Trumbore, both sides.
          const o = t * 12;
          const e1x = T[o + 3]! - T[o]!;
          const e1y = T[o + 4]! - T[o + 1]!;
          const e1z = T[o + 5]! - T[o + 2]!;
          const e2x = T[o + 6]! - T[o]!;
          const e2y = T[o + 7]! - T[o + 1]!;
          const e2z = T[o + 8]! - T[o + 2]!;
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det;
          const sx = a.x - T[o]!;
          const sy = a.y - T[o + 1]!;
          const sz = a.z - T[o + 2]!;
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y;
          const qy = sz * e1x - sx * e1z;
          const qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const along = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (along > NEAR_START && along <= 1 && along < best) {
            best = along;
            bestTri = t;
          }
        }
      }
    if (bestTri < 0) return null;
    this.hitTri = bestTri;
    const len = Math.hypot(dx, dy, dz) || 1;
    const o = bestTri * 12;
    out.t = best;
    out.cos = Math.abs((T[o + 9]! * dx + T[o + 10]! * dy + T[o + 11]! * dz) / len);
    return out;
  }

  /** The first triangle the segment a → b crosses, and how far along it (0 to 1); null if none. For the camera check. */
  firstHit(a: THREE.Vector3Like, b: THREE.Vector3Like): { t: number; tri: number } | null {
    const h = this.hit(a, b, { t: 0, cos: 0 });
    return h ? { t: h.t, tri: this.hitTri } : null;
  }

  /** The corners of triangle `tri` (as `firstHit` names it): 9 numbers. */
  corners(tri: number): Float64Array {
    return this.tris.subarray(tri * 12, tri * 12 + 9);
  }

  /** `hit`, or where a → b first crosses a shut Door before it. */
  private doorHit(a: THREE.Vector3Like, b: THREE.Vector3Like, hit: Hit | null): Hit | null {
    for (const w of this.doors) {
      const cross = wallCrossing(a, b, { walls: [w] });
      if (!cross || cross.t <= NEAR_START || (hit && hit.t <= cross.t)) continue;
      const [ex, ez] = [w.b.x - w.a.x, w.b.z - w.a.z];
      hit = { t: cross.t, cos: Math.abs((b.x - a.x) * -ez + (b.z - a.z) * ex) / ((Math.hypot(ex, ez) * Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)) || 1) };
    }
    return hit;
  }

  /** How far along a → b (a share, 0 to 1) the camera may stand: short of the first solid by the margin, or 1. */
  private share(a: THREE.Vector3Like, b: THREE.Vector3Like): number {
    const h = this.doorHit(a, b, this.hit(a, b, scratchHit));
    if (!h) return 1;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    // Back off along the ray far enough to stand the margin off the face it hit (further at a glancing angle, within reason).
    return Math.max(0.01, h.t * len - this.margin / Math.max(h.cos, MIN_COS)) / len;
  }

  /** Move `eye` (in place) towards `pivot` if the Arena stands between them: one ray, no easing (the pivot's own pull, the shot and orbit cameras). */
  pull(pivot: THREE.Vector3, eye: THREE.Vector3): void {
    if (eye.distanceToSquared(pivot) < 1e-12) return;
    const s = this.share(pivot, eye);
    if (s < 1) eye.lerpVectors(pivot, eye, s);
  }

  /**
   * Move the third-person `eye` (in place) towards `pivot` so neither it nor its near plane's corners stand behind a solid, the camera
   * looking at `look` with `camera`'s lens; then let it out no faster than easing allows.
   */
  pullEye(pivot: THREE.Vector3, eye: THREE.Vector3, look: THREE.Vector3, camera: THREE.PerspectiveCamera): void {
    if (eye.distanceToSquared(pivot) < 1e-12) return;
    want.copy(eye);
    const h = camera.near * Math.tan((camera.fov * Math.PI) / 360);
    const w = h * camera.aspect;
    // The least share of the way out any of the five rays may go, the eye standing at share `at`: the centre's, and each corner's of the
    // near plane round the eye looking at `look` from there. The corners move in (and turn) with the eye, so once pulled in they are tried
    // again from there (once is enough: they stand a few centimetres off the centre ray).
    const least = (at: number): number => {
      at_.lerpVectors(pivot, want, at);
      let s = at * this.share(pivot, at_);
      fwd.subVectors(look, at_);
      if (fwd.lengthSq() < 1e-12) return s;
      fwd.normalize();
      right.crossVectors(fwd, UP);
      if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
      right.normalize();
      up.crossVectors(right, fwd);
      for (const [sx, sy] of CORNERS) {
        corner.copy(at_).addScaledVector(fwd, camera.near).addScaledVector(right, sx * w).addScaledVector(up, sy * h);
        s = Math.min(s, at * this.share(pivot, corner));
      }
      return s;
    };
    let s = least(1);
    if (s < 1) s = Math.min(s, least(s));
    if (this.easing) {
      const at = this.now();
      const prev = this.last;
      if (prev && at - prev.at <= EASE_GAP && at >= prev.at) s = Math.min(s, prev.share + (at - prev.at) / EASE_OUT);
      this.last = { share: s, at };
    }
    if (s < 1) eye.lerpVectors(pivot, want, s);
  }

  /** Forget the eased distance: the next frame goes straight to where it may (a cut to another place). */
  reset(): void {
    this.last = null;
  }
}

const scratchHit: Hit = { t: 0, cos: 0 };
const UP = new THREE.Vector3(0, 1, 0);
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const corner = new THREE.Vector3();
const want = new THREE.Vector3();
const at_ = new THREE.Vector3();
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const cellOf = (v: number): number => Math.floor(v / CELL);
/** One number per cell: x and z each well within ±2^20 cells (±2,000 km). */
const cellKey = (cx: number, cz: number): number => (cx + 0x100000) * 0x200000 + (cz + 0x100000);

/** The cheap proxy of an Arena drawn from anything but `mapModel`: its tall Walls, its Walk Surfaces both sides, and a slab's underside under each. */
function arenaTriangles(arena: ArenaGeometry): number[] {
  const positions: number[] = [];
  const tri = (a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like) => positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (const w of arena.walls) {
    if (w.top - w.bottom < MIN_WALL_HEIGHT) continue;
    const p = [
      { x: w.a.x, y: w.bottom, z: w.a.z },
      { x: w.b.x, y: w.bottom, z: w.b.z },
      { x: w.b.x, y: w.top, z: w.b.z },
      { x: w.a.x, y: w.top, z: w.a.z },
    ];
    tri(p[0]!, p[1]!, p[2]!);
    tri(p[0]!, p[2]!, p[3]!);
  }
  for (const s of arena.walk) {
    for (let k = 1; k + 1 < s.points.length; k++) tri(s.points[0]!, s.points[k]!, s.points[k + 1]!);
    // A floor may be drawn as a slab under it (a Deck's): its underside stops a camera under it too. A roof's slab stands over it,
    // and deadly ground is never overhead.
    if (s.roof || s.lava || s.water || s.abyss) continue;
    const under = s.points.map((p) => ({ x: p.x, y: p.y - DECK_SLAB, z: p.z }));
    for (let k = 1; k + 1 < under.length; k++) tri(under[0]!, under[k]!, under[k + 1]!);
  }
  return positions;
}
