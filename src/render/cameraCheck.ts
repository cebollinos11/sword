/**
 * The camera check (docs/plans/free-brushes.md, Stage 1b): along every route the AI probe finds from the start to each target (`navProbe.ts`),
 * every `SPACING` m (one place a metre square), the third-person camera is placed as play places it (`placeThirdPersonCamera`, the camera
 * Tuning, the collider the game builds for a compiled map: its drawn solids, easing off) at 16 yaws and 3 pitches, and tested against the
 * drawn model's solids: a solid between the pivot over the Fighter's shoulder and the eye, or one of the near plane's
 * corners, is a clip. Rails and low Walls are see-through by design, and props are not solids, so neither counts. Headless (no WebGL) and
 * deterministic: the same map gives the same report.
 */
import * as THREE from 'three';
import type { DraftMap } from '../map/compile';
import type { Brush, MapSource } from '../map/source';
import { isFree, isFreeRamp, rampSlices, segmentCorners } from '../map/source';
import { inside } from '../map/pieces';
import { CameraCollider } from './cameraCollider';
import { cameraSolidsOf, mapModel } from './mapModel';
import { placeThirdPersonCamera } from './thirdPersonCamera';
import { groundBelow, surfaceHeight, surfacesAt } from '../sim/ground';
import type { ArenaGeometry, TuningData } from '../tuning';
import { probeRoutes, type NavIssue, type NavTarget } from '../mapEditor/navProbe';

/** How far apart (m) the places along a route are. */
const SPACING = 2;
/** The yaws (evenly round) and pitches (radians) each place is viewed at. */
const YAWS = 16;
export const CAMERA_PITCHES = [-0.6, 0, 0.9] as const;
/** As the game's camera (`stage.ts`): 60° vertical, near plane 0.05 m; a 16:9 screen. */
const FOV = 60;
const ASPECT = 16 / 9;
const NEAR = 0.05;
/** As `placeThirdPersonCamera`: the pivot's own pull starts this far (m) over the feet. */
const MIN_CAMERA_HEIGHT = 0.3;
/** A clip deeper than this (m) past the face it crosses is a warning; shallower, a note. */
export const CLIP_WARNING_DEPTH = 0.1;

/** One place where the camera clips: the feet, its worst view (deepest), and how many of its views clip. */
export interface CameraClip {
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly pitch: number;
  /** How far (m) past the first solid face it crosses the eye (or the near-plane corner) stands, in the worst view. */
  readonly depth: number;
  /** What the worst view's clip crosses: the Brush kind under it and the face's lie. */
  readonly what: string;
  readonly views: number;
}

export interface CameraReport {
  readonly places: number;
  readonly views: number;
  readonly clipped: number;
  /** Clipped views by what they cross. */
  readonly byKind: ReadonlyMap<string, number>;
  /** Each place with a clipped view, deepest first. */
  readonly clips: readonly CameraClip[];
}

/** The places every `SPACING` m along the AI probe's routes from `start` to each target, on the floor under them, one per metre square, where a body can stand. */
export function cameraPlaces(arena: ArenaGeometry, tuning: TuningData, start: NavTarget, targets: readonly NavTarget[]): { x: number; y: number; z: number }[] {
  const probe = probeRoutes(arena, tuning, start, targets);
  const radius = tuning.fighter.radius;
  const out = new Map<string, { x: number; y: number; z: number }>();
  for (const r of probe.routes) {
    const c = r.there?.corners;
    if (!c) continue;
    for (let k = 0; k + 1 < c.length; k++) {
      const [a, b] = [c[k]!, c[k + 1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s < len; s += SPACING) {
        const u = s / len;
        const x = a.x + (b.x - a.x) * u;
        const z = a.z + (b.z - a.z) * u;
        const y0 = a.y + (b.y - a.y) * u;
        // A route's corners are where it turns, so between two the straight line can run under a Ramp it climbs (from a foot to past
        // its head, say), where nothing lies below: then the lowest floor above. It can lie well above the line: one corner at a Ramp's foot
        // and the next on the ground past a Platform the route crosses (up the Ramp, over the top, down off its far side) put the line metres
        // under the top. With no floor at all there, the line cuts through a solid nobody stands in: no place.
        const g = groundBelow(arena, x, z, y0 + 0.5) ?? floorAbove(arena, x, z, y0 + 0.5);
        if (!g) continue;
        const y = g.y;
        const key = `${Math.round(x)},${Math.round(z)},${Math.round(y)}`;
        if (!out.has(key) && standable(arena, radius, x, y, z)) out.set(key, { x, y, z });
      }
    }
  }
  return [...out.values()];
}

/** The lowest Walk Surface at (x, z) higher than `y`, or null. */
function floorAbove(arena: ArenaGeometry, x: number, z: number, y: number): { y: number } | null {
  let best: number | null = null;
  for (const i of surfacesAt(arena, x, z)) {
    const h = surfaceHeight(arena, i, x, z);
    if (h > y && (best === null || h < best)) best = h;
  }
  return best === null ? null : { y: best };
}

/**
 * Whether a body could stand with its feet at (x, y, z): no Wall it would bump (one standing over its feet and under its head) within
 * nearly its `radius`. A route's corners lie on the Walls' lines (where the navmesh's portals end); a Fighter keeps its radius off them.
 */
function standable(arena: ArenaGeometry, radius: number, x: number, y: number, z: number): boolean {
  const r = radius * 0.9;
  for (const w of arena.walls) {
    if (w.top <= y + 0.3 || w.bottom >= y + 1.5) continue;
    const [ax, az, bx, bz] = [w.a.x, w.a.z, w.b.x, w.b.z];
    if (Math.min(ax, bx) - r > x || Math.max(ax, bx) + r < x || Math.min(az, bz) - r > z || Math.max(az, bz) + r < z) continue;
    const L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2));
    if (Math.hypot(x - ax - u * (bx - ax), z - az - u * (bz - az)) < r) return false;
  }
  return true;
}

/** What a clip crosses: the Brush kind under the hit (a Ramp, Platform or Block whose rect or outline holds it, a Wall whose line passes by) and whether the face is a side or a top. */
function kindOf(brushes: readonly Brush[], corners: ArrayLike<number>, at: THREE.Vector3): string {
  const e1 = new THREE.Vector3(corners[3]! - corners[0]!, corners[4]! - corners[1]!, corners[5]! - corners[2]!);
  const e2 = new THREE.Vector3(corners[6]! - corners[0]!, corners[7]! - corners[1]!, corners[8]! - corners[2]!);
  const lie = Math.abs(e1.cross(e2).normalize().y) > 0.7 ? 'top or underside' : 'side';
  const inRect = (b: Brush, m: number) => {
    if (!('rect' in b) || at.x < b.rect.x0 - m || at.x > b.rect.x1 + m || at.z < b.rect.z0 - m || at.z > b.rect.z1 + m) return false;
    // A free Brush (an octagonal Platform) by its outline, a free Ramp by its slices, within `m` of it, not its bounds.
    if (isFreeRamp(b)) return rampSlices(b).some((o) => near(o, m));
    if (!isFree(b)) return true;
    return near(b.outline, m);
  };
  const near = (o: readonly { x: number; z: number }[], m: number): boolean => {
    if (inside(o, { x: at.x, z: at.z })) return true;
    return o.some((p, k) => {
      const q = o[(k + 1) % o.length]!;
      const L2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2 || 1;
      const u = Math.max(0, Math.min(1, ((at.x - p.x) * (q.x - p.x) + (at.z - p.z) * (q.z - p.z)) / L2));
      return Math.hypot(at.x - p.x - u * (q.x - p.x), at.z - p.z - u * (q.z - p.z)) <= m;
    });
  };
  for (const kind of ['ramp', 'platform', 'block'] as const) if (brushes.some((b) => b.kind === kind && inRect(b, 0.35))) return `${kind} ${lie}`;
  const nearLine = (b: Brush) => {
    if (b.kind !== 'wall') return false;
    const c = segmentCorners(b);
    for (let k = 0; k + 1 < c.length; k++) {
      const [p, q] = [c[k]!, c[k + 1]!];
      const L2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2 || 1;
      const u = Math.max(0, Math.min(1, ((at.x - p.x) * (q.x - p.x) + (at.z - p.z) * (q.z - p.z)) / L2));
      if (Math.hypot(at.x - p.x - u * (q.x - p.x), at.z - p.z - u * (q.z - p.z)) < 0.5) return true;
    }
    return false;
  };
  if (brushes.some(nearLine)) return `wall ${lie}`;
  return lie === 'side' ? 'Hall or Passage wall' : 'floor, Deck or roof slab';
}

/**
 * The camera check of `source` as compiled (`draft`), over the AI's routes from `start` to `targets` (`tuning` for the navmesh, its
 * `camera` for where the camera sits). `hidden`: Blocks drawn otherwise (as `mapModel` takes them).
 */
export function cameraCheck(
  tuning: TuningData,
  source: MapSource,
  draft: DraftMap,
  start: NavTarget,
  targets: readonly NavTarget[],
  hidden: ReadonlySet<string> = new Set(),
): CameraReport {
  const arena = draft.arena;
  const solids = cameraSolidsOf(mapModel(source, draft, hidden))!;
  // The game's collider, easing off (each view is placed afresh), and the same solids to check against.
  const collider = new CameraCollider({ solids });
  collider.easing = false;
  const check = new CameraCollider({ solids });
  const camera = new THREE.PerspectiveCamera(FOV, ASPECT, NEAR, 200);
  const setup = tuning.camera;
  const pivot = new THREE.Vector3();
  const feet = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const end = new THREE.Vector3();
  const hitAt = new THREE.Vector3();
  const byKind = new Map<string, number>();
  const clips: CameraClip[] = [];
  let views = 0;
  let clipped = 0;
  const places = cameraPlaces(arena, tuning, start, targets);
  for (const p of places) {
    let worst: CameraClip | null = null;
    let n = 0;
    for (let k = 0; k < YAWS; k++)
      for (const pitch of CAMERA_PITCHES) {
        const yaw = (2 * Math.PI * k) / YAWS;
        placeThirdPersonCamera(camera, setup, p, yaw, pitch, collider);
        camera.updateMatrixWorld(true);
        // The pivot as placeThirdPersonCamera finds it: over the shoulder, pulled down under a low ceiling.
        const rx = -Math.cos(yaw);
        const rz = Math.sin(yaw);
        pivot.set(p.x + rx * setup.shoulder * 0.5, p.y + setup.lookHeight, p.z + rz * setup.shoulder * 0.5);
        collider.pull(feet.set(pivot.x, p.y + MIN_CAMERA_HEIGHT, pivot.z), pivot);
        views++;
        // The eye, then the near plane's corners: the deepest past its face is this view's clip.
        let best: { tri: number; depth: number } | null = null;
        const test = (to: THREE.Vector3) => {
          const h = check.firstHit(pivot, to);
          if (!h) return;
          hitAt.lerpVectors(pivot, to, h.t);
          const depth = hitAt.distanceTo(to);
          if (!best || depth > best.depth) {
            best = { tri: h.tri, depth };
            end.copy(hitAt);
          }
        };
        test(camera.position);
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const)
          test(corner.set(sx, sy, -1).unproject(camera));
        const b = best as { tri: number; depth: number } | null;
        if (!b) continue;
        clipped++;
        n++;
        const what = kindOf(source.brushes, check.corners(b.tri), end);
        byKind.set(what, (byKind.get(what) ?? 0) + 1);
        if (!worst || b.depth > worst.depth) worst = { at: { x: p.x, y: p.y, z: p.z }, yaw, pitch, depth: b.depth, what, views: 0 };
      }
    if (worst) clips.push({ ...worst, views: n });
  }
  clips.sort((a, b) => b.depth - a.depth);
  return { places: places.length, views, clipped, byKind, clips };
}

/** The camera check's findings as the Map Editor lists them: a place clipping deeper than `CLIP_WARNING_DEPTH` is a warning, else a note. */
export function cameraIssues(report: CameraReport): NavIssue[] {
  return report.clips.map((c) => ({
    severity: c.depth > CLIP_WARNING_DEPTH ? 'warning' : 'note',
    message: `Camera clips: ${c.what}, ${c.depth.toFixed(2)} m past the face (${c.views} of ${YAWS * CAMERA_PITCHES.length} views here; worst at yaw ${Math.round((c.yaw * 180) / Math.PI)}°, pitch ${c.pitch})`,
    at: { x: c.at.x, z: c.at.z },
    y: c.at.y,
  }));
}

/** The report's summary line. */
export function cameraSummary(report: CameraReport): string {
  const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(2)}%`;
  const warned = report.clips.filter((c) => c.depth > CLIP_WARNING_DEPTH).length;
  return `${report.places} places, ${report.views} views: ${report.clipped} clip (${pct(report.clipped, report.views)}) at ${report.clips.length} places, ${warned} deeper than ${CLIP_WARNING_DEPTH} m`;
}
