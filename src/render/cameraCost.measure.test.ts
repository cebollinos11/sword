import { it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft } from '../map/compile';
import { delverFloor } from '../sim/delver';
import { floorTargets } from '../mapEditor/navProbe';

/**
 * Free Brushes, Stage 1b (docs/plans/free-brushes.md): what the camera costs with the bucketed collider of a Floor's drawn solids. One ray
 * (`pull`) from random places, a frame (`placeThirdPersonCamera`: the pivot's pull and the eye's five rays) along the AI's routes, and one
 * ray against the Arena's geometry proxy with four 24-sided round Halls added. Skipped in the normal suite; run
 *   MEASURE_FREE=1 npx vitest run src/render/cameraCost.measure.test.ts --silent=false
 */
it.skipIf(!process.env.MEASURE_FREE)('camera cost', async () => {
  const THREE = await import('three');
  const { CameraCollider } = await import('./cameraCollider');
  const { cameraSolidsOf, mapModel } = await import('./mapModel');
  const { placeThirdPersonCamera } = await import('./thirdPersonCamera');
  const { roundHall } = await import('../map/freeShapes.testdata');
  const tuning = loadTuningData();
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 200);
  const rows: string[] = ['| Floor | triangles | one ray | a frame (pivot + five rays) | geometry proxy + four 24/32 round Halls: one ray |', '|---|---|---|---|---|'];
  for (const [seed, floor] of [[1, 1], [5, 5], [9, 9], [3, 9]] as const) {
    const f = delverFloor(tuning, seed, floor);
    const solids = cameraSolidsOf(mapModel(f.source, compileDraft(f.source, f.battle)))!;
    const c = new CameraCollider({ solids });
    c.easing = false;
    const ws = f.field.arena.walk.flatMap((w) => w.points);
    const [lx, hx, lz, hz] = [Math.min(...ws.map((p) => p.x)), Math.max(...ws.map((p) => p.x)), Math.min(...ws.map((p) => p.z)), Math.max(...ws.map((p) => p.z))];
    let r = 12345;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const N = 20000;
    const pivots = Array.from({ length: N }, () => new THREE.Vector3(lx + rnd() * (hx - lx), rnd() * 10, lz + rnd() * (hz - lz)));
    const eyes = pivots.map((p) => {
      const a = rnd() * 2 * Math.PI;
      return new THREE.Vector3(p.x + 2.5 * Math.sin(a), p.y + 1, p.z + 2.5 * Math.cos(a));
    });
    const ray = (col: InstanceType<typeof CameraCollider>) => {
      for (let k = 0; k < 2000; k++) col.pull(pivots[k]!, eyes[k]!.clone());
      const t0 = performance.now();
      for (let k = 0; k < N; k++) col.pull(pivots[k]!, eyes[k]!.clone());
      return ((performance.now() - t0) * 1000) / N;
    };
    const { start, targets } = floorTargets(f.plan);
    const { cameraPlaces } = await import('./cameraCheck');
    const places = cameraPlaces(f.field.arena, { ...tuning, battle: f.battle }, start, targets);
    const frame = () => {
      let k = 0;
      const t0 = performance.now();
      let n = 0;
      for (const p of places) for (let y = 0; y < 16; y++) { placeThirdPersonCamera(cam, tuning.camera, p, (y * Math.PI) / 8, 0.3 * ((k++ % 3) - 1), c); n++; }
      return ((performance.now() - t0) * 1000) / n;
    };
    frame();
    const base = f.field.arena;
    const x0 = Math.max(...base.walk.flatMap((w) => w.points.map((p) => p.x))) + 20;
    const halls = Array.from({ length: 4 }, (_, k) => roundHall(24, 32, 315, x0 + 30 * k, 0));
    const plus = new CameraCollider({ ...base, walk: [...base.walk, ...halls.flatMap((h) => h.walk)], walls: [...base.walls, ...halls.flatMap((h) => h.walls)] });
    rows.push(`| seed ${seed}, Floor ${floor} | ${c.triangles} | ${ray(c).toFixed(1)} µs | ${frame().toFixed(1)} µs | ${ray(plus).toFixed(1)} µs (${plus.triangles}) |`);
  }
  console.log(rows.join('\n'));
}, 600_000);
