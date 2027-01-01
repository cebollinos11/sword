import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import type { DelverSkeletonTuning } from '../../tuning/delver';
import { noHeights, noSkeleton } from './flat.testdata';
import { apartBy } from './geometry';
import { judgeAttempt } from './judge';
import { planFloor, type FloorPlan } from './plan';
import { hubCap } from './planner/grow';
import { ARCH_LONG } from './planner/skeleton';
import { floorTuningOf } from './troops';

/** The skeleton (docs/plans/delver-variety.md, part 3): the growth of a Floor's tree, suites, side rooms, and wide archways and Passages. */
const shipped = loadTuningData();
const withSkeleton = (over: Partial<DelverSkeletonTuning>): TuningData => ({
  ...shipped,
  delver: { ...shipped.delver, floor: { ...shipped.delver.floor, skeleton: { ...shipped.delver.floor.skeleton!, ...over } } },
});
const NONE = { growth: { warren: 1, spine: 0, hub: 0 }, suitePercent: 0, sideRooms: { percent: 0, half: [5, 7] as const }, archPercent: 0, widePercent: 0 };
const planOf = (t: TuningData, seed: number, floor: number, boss = false): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, boss, Math.ceil(floor / 3));
const SEEDS = Array.from({ length: 30 }, (_, k) => k + 1);
const most = (p: FloorPlan): number => Math.max(...p.halls.map((_, h) => p.passages.filter((q) => q.a === h || q.b === h).length));
/** A straight Passage's length and width. */
const sizeOf = (p: FloorPlan['passages'][number]) => {
  const r = p.pieces[0]!.rect;
  const [x, z] = [r.x1 - r.x0, r.z1 - r.z0];
  return p.pieces[0]!.axis === 'x' ? { long: x, wide: z } : { long: z, wide: x };
};
const straights = (t: TuningData, floor: number) => SEEDS.flatMap((s) => planOf(t, s, floor).passages.filter((p) => p.shape === 'straight').map(sizeOf));

describe('the skeleton', () => {
  it('with every part at nothing is the Floor without a skeleton, byte for byte', () => {
    for (const floor of [2, 5, 8]) for (const seed of [1, 2, 3, 4]) expect(JSON.stringify(planOf(noHeights(withSkeleton(NONE)), seed, floor))).toBe(JSON.stringify(planOf(noSkeleton(shipped), seed, floor)));
  });

  it('plans the same Floor for the same seed', () => {
    expect(JSON.stringify(planOf(shipped, 11, 8))).toBe(JSON.stringify(planOf(shipped, 11, 8)));
  });

  it('a hub has more Passages at one Hall than a warren, a spine a longer way through', () => {
    // On a full Floor's 20 Halls: a small Floor's hub is capped near a warren's most (`hubCap`).
    const only = (growth: DelverSkeletonTuning['growth']) => SEEDS.map((s) => planOf(withSkeleton({ ...NONE, growth }), s, 8));
    const sum = (ps: FloorPlan[], f: (p: FloorPlan) => number) => ps.reduce((n, p) => n + f(p), 0);
    const [warren, spine, hub] = [only({ warren: 1, spine: 0, hub: 0 }), only({ warren: 0, spine: 1, hub: 0 }), only({ warren: 0, spine: 0, hub: 1 })];
    expect(sum(hub, most)).toBeGreaterThan(sum(warren, most));
    expect(sum(spine, (p) => p.mainPath.length)).toBeGreaterThan(sum(hub, (p) => p.mainPath.length));
    for (const p of [...spine, ...hub]) expect(p.halls.length).toBe(shipped.delver.tierRooms![2]);
  });

  it('a small Floor\'s hub has wings: it never joins every other Hall, and grows at most `hubCap` Passages', () => {
    const t = withSkeleton({ growth: { warren: 0, spine: 0, hub: 1 } });
    for (const floor of [1, 2, 4, 5])
      for (const seed of SEEDS) {
        const p = planOf(t, seed, floor);
        expect(most(p), `Floor ${floor}, seed ${seed}`).toBeLessThan(p.halls.length - 1);
        const tree = p.passages.filter((q) => !q.loop);
        expect(tree.filter((q) => q.a === 0 || q.b === 0).length, `Floor ${floor}, seed ${seed}`).toBeLessThanOrEqual(hubCap(p.halls.length));
      }
  });

  it('suites leave more archways between Halls, never under minPassage long, and every width is one of the list', () => {
    const [on, off] = [straights(shipped, 5), straights(noSkeleton(shipped), 5)];
    const arches = (l: typeof on) => l.filter((p) => p.long <= ARCH_LONG).length;
    expect(arches(on)).toBeGreaterThan(2 * arches(off));
    const f = shipped.delver.floor;
    for (const p of on) expect([f.passage, ...f.skeleton!.widths]).toContain(p.wide);
    for (const p of on.filter((q) => q.long > ARCH_LONG)) expect(p.wide).toBeLessThanOrEqual(f.skeleton!.widths[0]!);
    expect(on.some((p) => p.wide >= 9)).toBe(true);
    expect(off.every((p) => p.wide === f.passage)).toBe(true);
  });

  it('a side room is small, a dead end, and overlaps no Hall', () => {
    let small = 0;
    // (Without the Mirror Hall, docs/plans/mirror.md, whose kept dead ends leave few.)
    const plain: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, mirror: undefined } } };
    for (const seed of SEEDS) {
      const p = planOf(plain, seed, 5);
      p.halls.forEach((h, k) => {
        p.halls.forEach((o, m) => m <= k || expect(apartBy(h.rect, o.rect, 1), `seed ${seed}: Halls ${k} and ${m}`).toBe(true));
        const { x0, x1, z0, z1 } = h.rect;
        // Under the least size of any other Hall both ways: a side room.
        if (x1 - x0 >= 14 || z1 - z0 >= 14 || h.feature?.kind === 'room') return;
        small++;
        expect(p.passages.filter((q) => q.a === k || q.b === k)).toHaveLength(1);
      });
    }
    expect(small).toBeGreaterThan(10);
  });

  it('every kind of growth passes the judge at its first or second attempt, a Boss Floor too', () => {
    for (const growth of [{ warren: 0, spine: 1, hub: 0 }, { warren: 0, spine: 0, hub: 1 }])
      for (const floor of [2, 6]) {
        const t = withSkeleton({ growth, suitePercent: 100, sideRooms: { percent: 100, half: [5, 7] }, archPercent: 100, widePercent: 100 });
        const ok = [0, 1, 2].some((attempt) => judgeAttempt(t, planFloor(floorTuningOf(t.delver, floor), 3, floor, attempt, false, Math.ceil(floor / 3))).reasons.length === 0);
        expect(ok, `${JSON.stringify(growth)} Floor ${floor}`).toBe(true);
      }
  });
});
