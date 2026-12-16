import { it } from 'vitest';
import * as THREE from 'three';
import { loadTuningData, type ArenaGeometry } from '../tuning';
import { compileDraft } from '../map/compile';
import { delverFloor } from '../sim/delver';
import { groundBelow } from '../sim/ground';
import { floorTargets, probeRoutes } from '../mapEditor/navProbe';
import { CameraCollider } from './cameraCollider';
import { mapModel } from './mapModel';
import { SEAM_SHADE } from './seamShade';
import { placeThirdPersonCamera } from './thirdPersonCamera';
import type { Brush } from '../map/source';
import { roundHall } from '../map/freeShapes.testdata';

/**
 * Free Brushes, Stage 0 (docs/plans/free-brushes.md, "The camera"): a first camera check, as a baseline before Stage 1b. Along every route the
 * AI probe finds from a Floor's start to its targets, every 2 m, the camera is placed as play places it (`placeThirdPersonCamera` with today's
 * `CameraCollider`, 16 yaws and 3 pitches) and tested against the drawn model (`mapModel`): a solid between the pivot over the Fighter's
 * shoulder and the eye, or one of the near plane's corners, is a clip. Then the ray's cost with round Halls added. Skipped in the normal
 * suite; run (since Stage 1b the collider is the new one, built from the Arena's geometry, so it no longer measures Stage 0's camera:
 * `npm run camera-check` is the check now)
 *   MEASURE_FREE=1 npx vitest run src/render/cameraBaseline.measure.test.ts --silent=false
 */
const tuning = loadTuningData();
const setup = tuning.camera;
/** As `stage.ts` draws: 60° vertical, near plane 0.05 m; a 16:9 screen. */
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 200);
const PITCHES = [-0.6, 0, 0.9];
const YAWS = 16;
const SPACING = 2;
const MIN_CAMERA_HEIGHT = 0.3;

/** Triangles bucketed in a 2 m grid from above; a segment tests only the cells its bounds cover. */
class TriGrid {
  readonly tris: Float64Array;
  private readonly cells = new Map<number, number[]>();
  private readonly cell = 2;
  constructor(tris: number[]) {
    this.tris = Float64Array.from(tris);
    for (let t = 0; t < tris.length / 9; t++) {
      const xs = [tris[t * 9]!, tris[t * 9 + 3]!, tris[t * 9 + 6]!];
      const zs = [tris[t * 9 + 2]!, tris[t * 9 + 5]!, tris[t * 9 + 8]!];
      for (let cx = Math.floor(Math.min(...xs) / this.cell); cx <= Math.floor(Math.max(...xs) / this.cell); cx++)
        for (let cz = Math.floor(Math.min(...zs) / this.cell); cz <= Math.floor(Math.max(...zs) / this.cell); cz++) {
          const k = cx * 100003 + cz;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(t);
        }
    }
  }
  /** The first triangle the segment a → b crosses (its index and t along the segment), or null. */
  hit(a: THREE.Vector3, b: THREE.Vector3): { tri: number; t: number } | null {
    let best: { tri: number; t: number } | null = null;
    const seen = new Set<number>();
    for (let cx = Math.floor(Math.min(a.x, b.x) / this.cell); cx <= Math.floor(Math.max(a.x, b.x) / this.cell); cx++)
      for (let cz = Math.floor(Math.min(a.z, b.z) / this.cell); cz <= Math.floor(Math.max(a.z, b.z) / this.cell); cz++)
        for (const t of this.cells.get(cx * 100003 + cz) ?? []) {
          if (seen.has(t)) continue;
          seen.add(t);
          const u = segTri(this.tris, t, a, b);
          if (u !== null && (!best || u < best.t)) best = { tri: t, t: u };
        }
    return best;
  }
}

/** Möller–Trumbore: where along a → b (0 to 1) it crosses triangle t, or null. */
function segTri(T: Float64Array, t: number, a: THREE.Vector3, b: THREE.Vector3): number | null {
  const o = t * 9;
  const [x0, y0, z0] = [T[o]!, T[o + 1]!, T[o + 2]!];
  const e1 = [T[o + 3]! - x0, T[o + 4]! - y0, T[o + 5]! - z0];
  const e2 = [T[o + 6]! - x0, T[o + 7]! - y0, T[o + 8]! - z0];
  const d = [b.x - a.x, b.y - a.y, b.z - a.z];
  const p = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!];
  const det = e1[0]! * p[0]! + e1[1]! * p[1]! + e1[2]! * p[2]!;
  if (Math.abs(det) < 1e-12) return null;
  const s = [a.x - x0, a.y - y0, a.z - z0];
  const u = (s[0]! * p[0]! + s[1]! * p[1]! + s[2]! * p[2]!) / det;
  if (u < 0 || u > 1) return null;
  const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!];
  const v = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) / det;
  if (v < 0 || u + v > 1) return null;
  const tt = (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) / det;
  // Not within a millimetre of either end: the pivot's own floor or a face it touches.
  return tt > 1e-3 && tt <= 1 ? tt : null;
}

/** The drawn model's solid triangles (no seam shade, no lights, nothing beyond the field). */
function drawnTriangles(model: THREE.Object3D, half: number): number[] {
  const out: number[] = [];
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name === SEAM_SHADE) return;
    const pos = o.geometry.getAttribute('position');
    const index = o.geometry.index;
    const n = index ? index.count : pos.count;
    for (let k = 0; k + 2 < n; k += 3) {
      const v = [0, 1, 2].map((j) => {
        const i = index ? index.getX(k + j) : k + j;
        return [pos.getX(i), pos.getY(i), pos.getZ(i)] as const;
      });
      if (v.some(([x, , z]) => Math.abs(x) > half + 1 || Math.abs(z) > half + 1)) continue;
      for (const [x, y, z] of v) out.push(x, y, z);
    }
  });
  return out;
}

const v = (p: THREE.Vector3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

/** What a clip hit, by the Brush under the hit and the face's lie. */
function kindOf(brushes: readonly Brush[], T: Float64Array, t: number, at: THREE.Vector3): string {
  const o = t * 9;
  const e1 = new THREE.Vector3(T[o + 3]! - T[o]!, T[o + 4]! - T[o + 1]!, T[o + 5]! - T[o + 2]!);
  const e2 = new THREE.Vector3(T[o + 6]! - T[o]!, T[o + 7]! - T[o + 1]!, T[o + 8]! - T[o + 2]!);
  const n = e1.cross(e2).normalize();
  const lie = Math.abs(n.y) > 0.7 ? 'top/underside' : 'side';
  const inRect = (b: Brush, m: number) => 'rect' in b && at.x >= b.rect.x0 - m && at.x <= b.rect.x1 + m && at.z >= b.rect.z0 - m && at.z <= b.rect.z1 + m;
  for (const kind of ['ramp', 'platform', 'block'] as const) if (brushes.some((b) => b.kind === kind && inRect(b, 0.35))) return `${kind} ${lie}`;
  for (const kind of ['wall', 'rail'] as const)
    if (
      brushes.some((b) => {
        if (b.kind !== kind) return false;
        const [ax, az, bx, bz] = [b.a.x, b.a.z, b.b.x, b.b.z];
        const L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        const u = Math.max(0, Math.min(1, ((at.x - ax) * (bx - ax) + (at.z - az) * (bz - az)) / L2));
        return Math.hypot(at.x - ax - u * (bx - ax), at.z - az - u * (bz - az)) < 0.5;
      })
    )
      return `${kind} ${lie}`;
  return lie === 'side' ? 'Hall/Passage wall or other face' : 'floor, Deck or roof slab';
}

/** The points every `SPACING` m along the AI probe's routes from the start to each target, on the floor under them, one per metre square. */
function samples(arena: ArenaGeometry, f: ReturnType<typeof delverFloor>): { x: number; y: number; z: number }[] {
  const t = { ...tuning, battle: f.battle };
  const { start, targets } = floorTargets(f.plan);
  const probe = probeRoutes(arena, t, start, targets);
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
        const g = groundBelow(arena, x, z, y0 + 0.5);
        const y = g ? g.y : y0;
        out.set(`${Math.round(x)},${Math.round(z)},${Math.round(y)}`, { x, y, z });
      }
    }
  }
  return [...out.values()];
}

interface FloorClips {
  readonly views: number;
  readonly clipped: number;
  readonly places: number;
  readonly placesClipped: number;
  readonly byKind: Map<string, number>;
  readonly eyeOnly: number;
  readonly cornerOnly: number;
  /** Per clipped view, how far (m) past the first solid face the eye (or the corner) stands. */
  readonly depths: number[];
  readonly examples: string[];
}

function checkFloor(seed: number, floor: number): FloorClips {
  const f = delverFloor(tuning, seed, floor);
  const arena = f.field.arena;
  const draft = compileDraft(f.source, f.battle);
  const grid = new TriGrid(drawnTriangles(mapModel(f.source, draft), f.source.size / 2));
  const collider = new CameraCollider(arena);
  collider.easing = false;
  const byKind = new Map<string, number>();
  let views = 0;
  let clipped = 0;
  let placesClipped = 0;
  let eyeOnly = 0;
  let cornerOnly = 0;
  const depths: number[] = [];
  const examples: string[] = [];
  const pivot = new THREE.Vector3();
  const feet = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const pts = samples(arena, f);
  for (const p of pts) {
    let any = false;
    for (let k = 0; k < YAWS; k++)
      for (const pitch of PITCHES) {
        const yaw = (2 * Math.PI * k) / YAWS;
        placeThirdPersonCamera(camera, setup, p, yaw, pitch, collider);
        camera.updateMatrixWorld(true);
        // The pivot as placeThirdPersonCamera finds it: over the shoulder, pulled down under a low ceiling.
        const rx = -Math.cos(yaw);
        const rz = Math.sin(yaw);
        pivot.set(p.x + rx * setup.shoulder * 0.5, p.y + setup.lookHeight, p.z + rz * setup.shoulder * 0.5);
        collider.pull(feet.set(pivot.x, p.y + MIN_CAMERA_HEIGHT, pivot.z), pivot);
        views++;
        const eyeHit = grid.hit(pivot, camera.position);
        let hit = eyeHit;
        let end = camera.position.clone();
        let cornerHit = false;
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          corner.set(sx, sy, -1).unproject(camera);
          const h = grid.hit(pivot, corner);
          if (h) {
            cornerHit = true;
            if (!hit) {
              hit = h;
              end = corner.clone();
            }
          }
        }
        if (!hit) continue;
        clipped++;
        any = true;
        if (eyeHit && !cornerHit) eyeOnly++;
        if (!eyeHit && cornerHit) cornerOnly++;
        const at = new THREE.Vector3().lerpVectors(pivot, end, hit.t);
        const kind = kindOf(f.source.brushes, grid.tris, hit.tri, at);
        const depth = at.distanceTo(end);
        depths.push(depth);
        if (depth > 0.3 && examples.length < 3)
          examples.push(`seed ${seed} Floor ${floor}: ${kind}, ${depth.toFixed(2)} m past the face, feet (${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}), yaw ${((yaw * 180) / Math.PI).toFixed(0)}°, pitch ${pitch}; pivot ${v(pivot)} end ${v(end)} hit ${v(at)} tri ${[0, 1, 2].map((j) => `(${[0, 1, 2].map((q) => grid.tris[hit!.tri * 9 + j * 3 + q]!.toFixed(2)).join(', ')})`).join(' ')}`);
        byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
      }
    if (any) placesClipped++;
  }
  return { views, clipped, places: pts.length, placesClipped, byKind, eyeOnly, cornerOnly, depths, examples };
}

it.skipIf(!process.env.MEASURE_FREE)('measure the camera baseline', () => {
  const seeds = Array.from({ length: Number(process.env.SEEDS ?? 20) }, (_, k) => k + 1);
  const floors = [1, 5, 9];
  const total = new Map<string, number>();
  let [views, clipped, places, placesClipped, eyeOnly, cornerOnly] = [0, 0, 0, 0, 0, 0];
  const rows: string[] = [];
  const depths: number[] = [];
  const examples: string[] = [];
  for (const seed of seeds)
    for (const floor of floors) {
      const c = checkFloor(seed, floor);
      views += c.views;
      clipped += c.clipped;
      places += c.places;
      placesClipped += c.placesClipped;
      eyeOnly += c.eyeOnly;
      cornerOnly += c.cornerOnly;
      for (const [k, n] of c.byKind) total.set(k, (total.get(k) ?? 0) + n);
      depths.push(...c.depths);
      examples.push(...c.examples);
      rows.push(`seed ${seed} Floor ${floor}: ${c.placesClipped}/${c.places} places, ${c.clipped}/${c.views} views`);
    }
  const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(2)}%`;
  const out = [
    '### Camera baseline (today: one ray, the Simulation\'s tall Walls and Walk Surfaces)',
    '',
    `${seeds.length} seeds × Floors ${floors.join(', ')}; ${places} places along the AI routes, ${views} views (16 yaws × pitches ${PITCHES.join(', ')}).`,
    `Clipped views: ${clipped} (${pct(clipped, views)}); places with a clipped view: ${placesClipped} (${pct(placesClipped, places)}). Of the clipped views, ${eyeOnly} by the eye only, ${cornerOnly} by a near-plane corner only.`,
    '',
    '| What the clip hits | Views |',
    '|---|---|',
    ...[...total.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${k} | ${n} (${pct(n, clipped)}) |`),
    '',
    `How far past the first face it crosses the eye (or corner) stands (not how deep inside a solid): ${[0.05, 0.1, 0.2, 0.3, 0.5, 1].map((d) => `over ${d} m ${pct(depths.filter((x) => x > d).length, depths.length)}`).join(', ')}.`,
    '',
    ...examples.slice(0, 12),
    '',
    ...rows,
  ];
  console.log(out.join('\n'));
}, 3_600_000);

it.skipIf(!process.env.MEASURE_FREE)('measure the camera ray with round Halls', () => {
  const out = ['### One camera ray (`CameraCollider.pull`, today: every triangle)', '', '| Floor | as built | + one 24-sided Hall, 32-slice Ramp | + four |', '|---|---|---|---|'];
  for (const [seed, floor] of [
    [1, 1],
    [3, 9],
  ] as const) {
    const f = delverFloor(tuning, seed, floor);
    const base = f.field.arena;
    const xs = base.walk.flatMap((w) => w.points.map((p) => p.x));
    const x0 = Math.max(...xs) + 20;
    const plus = (n: number): ArenaGeometry => {
      const halls = Array.from({ length: n }, (_, k) => roundHall(24, 32, 315, x0 + 30 * k, 0));
      return { ...base, walk: [...base.walk, ...halls.flatMap((h) => h.walk)], walls: [...base.walls, ...halls.flatMap((h) => h.walls)] };
    };
    const cell = (a: ArenaGeometry) => {
      const c = new CameraCollider(a);
      const tris = c.triangles;
      const ws = a.walk.flatMap((w) => w.points);
      const [lx, hx, lz, hz] = [Math.min(...ws.map((p) => p.x)), Math.max(...ws.map((p) => p.x)), Math.min(...ws.map((p) => p.z)), Math.max(...ws.map((p) => p.z))];
      let r = 12345;
      const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      const N = 20000;
      const pivots = Array.from({ length: N }, () => new THREE.Vector3(lx + rnd() * (hx - lx), rnd() * 10, lz + rnd() * (hz - lz)));
      const eyes = pivots.map((p) => {
        const a = rnd() * 2 * Math.PI;
        return new THREE.Vector3(p.x + 2.5 * Math.sin(a), p.y + 1, p.z + 2.5 * Math.cos(a));
      });
      for (let k = 0; k < 2000; k++) c.pull(pivots[k]!, eyes[k]!.clone());
      const t0 = performance.now();
      for (let k = 0; k < N; k++) c.pull(pivots[k]!, eyes[k]!.clone());
      return `${(((performance.now() - t0) * 1000) / N).toFixed(0)} µs (${tris} triangles)`;
    };
    out.push(`| seed ${seed}, Floor ${floor} | ${cell(base)} | ${cell(plus(1))} | ${cell(plus(4))} |`);
  }
  console.log(out.join('\n'));
}, 600_000);
