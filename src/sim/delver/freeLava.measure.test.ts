import { it } from 'vitest';
import { loadTuningData } from '../../tuning';
import { lavaShapesOf, onlyLava, planFloor, type FloorPlan, type LavaShape } from './plan';
import { floorTuningOf } from './troops';

/**
 * Free Brushes, Stage 7 (docs/plans/free-brushes.md): how much lava a free shape leaves, against the rect lava of the same kind. Every Hall that may hold lava is forced to hold one kind (a
 * pit, a river or troughs; `onlyLava`), once as rects and once in each free shape, the same Hall and the same side. For the Halls that hold the shape in both: the lava's share of the Hall's
 * floor (polygon areas by the shoelace, over the Hall's rect), and the share its bounding boxes cover (what every keep-away reads). Plans are attempt 0, built with no judge.
 * Skipped in the normal suite:
 *   MEASURE_FREE=1 npx vitest run src/sim/delver/freeLava.measure.test.ts --silent=false
 */
const base = loadTuningData();
const SEEDS = Array.from({ length: 20 }, (_, k) => k + 1);
const FLOORS = [1, 2, 4, 5, 7, 8];

/** The plan with every lava Hall of the kind that takes `shape`, free in that shape or (`rect`) as rects of the same kind. */
const plan = (shape: LavaShape, rect: boolean, floor: number, seed: number): FloorPlan => {
  const free = onlyLava(base, shape);
  const t = rect ? { ...free, delver: { ...free.delver, floor: { ...free.delver.floor, lava: { ...free.delver.floor.lava, free: { ...free.delver.floor.lava.free!, percent: [0] } } } } } : free;
  return planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
};
const area = (pts: readonly { x: number; z: number }[]): number => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]!; return a + p.x * q.z - q.x * p.z; }, 0)) / 2;

it.skipIf(!process.env.MEASURE_FREE)('measure the lava share of the free shapes against rect lava', () => {
  const rows: string[] = [];
  for (const shape of ['octagon', 'round', 'bend', 'diagonal', 'curved'] as const) {
    let halls = 0;
    let freeShare = 0;
    let rectShare = 0;
    let freeBox = 0;
    for (const seed of SEEDS)
      for (const floor of FLOORS) {
        const a = plan(shape, true, floor, seed);
        const b = plan(shape, false, floor, seed);
        b.halls.forEach((h, k) => {
          if (h.lava?.shape !== shape || !a.halls[k]?.lava) return;
          const r = h.rect;
          const whole = (r.x1 - r.x0) * (r.z1 - r.z0);
          halls++;
          freeShare += lavaShapesOf(h).reduce((s, p) => s + area(p), 0) / whole;
          freeBox += h.lava.rects.reduce((s, q) => s + (q.x1 - q.x0) * (q.z1 - q.z0), 0) / whole;
          rectShare += a.halls[k]!.lava!.rects.reduce((s, q) => s + (q.x1 - q.x0) * (q.z1 - q.z0), 0) / whole;
        });
      }
    rows.push(`${shape.padEnd(9)} ${String(halls).padStart(3)} Halls: lava ${((100 * freeShare) / halls).toFixed(1)}% of the Hall (its boxes ${((100 * freeBox) / halls).toFixed(1)}%), the rect lava of the same Halls ${((100 * rectShare) / halls).toFixed(1)}%; free is ${((100 * freeShare) / rectShare).toFixed(0)}% of the rect's`);
  }
  console.log(`Lava share per Hall (seeds ${SEEDS[0]}-${SEEDS.at(-1)}, Floors ${FLOORS.join(', ')}, shipped Tuning, every Hall forced):\n${rows.join('\n')}`);
}, 600000);
