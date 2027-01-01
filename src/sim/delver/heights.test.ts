import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import type { DelverHeightsTuning, DelverPairsTuning } from '../../tuning/delver';
import { LAVA_LANE, LEVEL_RISE, MAX_SLOPE } from './dims';
import { noBigRooms, noThemedRooms, noEdges, noHeights, noPosts, noRoomCount } from './flat.testdata';
import { apartBy } from './geometry';
import { judgeAttempt } from './judge';
import { planFloor, type DelverHall, type FloorPlan } from './plan';
import { floorTuningOf } from './troops';

/** Taller Halls and Passages, and what a Hall may hold two of (docs/plans/delver-heights.md). */
const shipped = noThemedRooms(loadTuningData());
const withThem = (heights: Partial<DelverHeightsTuning>, pairs: Partial<DelverPairsTuning> = {}): TuningData => {
  const floor = shipped.delver.floor;
  return { ...shipped, delver: { ...shipped.delver, floor: { ...floor, heights: { ...floor.heights!, ...heights }, pairs: { ...floor.pairs!, ...pairs } } } };
};
const NO_PAIRS: DelverPairsTuning = { galleryLava: [0], galleryPillars: 0, daisPillars: 0, lavaPillars: 0, pitPillars: 0 };
const ALL_PAIRS: DelverPairsTuning = { galleryLava: [100], galleryPillars: 100, daisPillars: 100, lavaPillars: 100, pitPillars: 100 };
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, false, Math.ceil(floor / 3));
const SEEDS = Array.from({ length: 40 }, (_, k) => k + 1);
const plans = (t: TuningData, floor: number) => SEEDS.map((s) => planOf(t, s, floor));
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

describe('the heights', () => {
  it('with every part at nothing is the Floor without them, byte for byte', () => {
    const off = noPosts(noEdges(noRoomCount(withThem({ ceilingPercent: 0, changePercent: shipped.delver.floor.levels.changePercent, dropPercent: 0, maxDrop: 1 }, NO_PAIRS))));
    // `noHeights` is without the big rooms too (docs/plans/delver-big-rooms.md).
    const none: TuningData = { ...off, delver: { ...off.delver, floor: { ...off.delver.floor, great: noBigRooms(off).delver.floor.great } } };
    for (const floor of [2, 5, 8]) for (const seed of [1, 2, 3, 4]) expect(JSON.stringify(planOf(none, seed, floor))).toBe(JSON.stringify(planOf(noHeights(shipped), seed, floor)));
  });

  it('Passages climb up to maxDrop levels, no leg steeper than MAX_SLOPE', () => {
    const rises = plans(shipped, 5).flatMap((p) =>
      p.passages.map((q) => {
        for (const leg of q.pieces) expect(Math.abs(leg.y1 - leg.y0)).toBeLessThanOrEqual(MAX_SLOPE * (leg.axis === 'x' ? leg.rect.x1 - leg.rect.x0 : leg.rect.z1 - leg.rect.z0));
        return Math.abs(q.ya - q.yb) / LEVEL_RISE;
      }),
    );
    expect(new Set(rises)).toEqual(new Set([0, 1, 2, 3]));
    expect(Math.max(...plans(withThem({ maxDrop: 1 }), 5).flatMap((p) => p.passages.map((q) => Math.abs(q.ya - q.yb) / LEVEL_RISE)))).toBe(1);
  });

  it('a ceiling is never under its least, and is higher the wider the Hall', () => {
    const [on, off] = [plans(shipped, 5), plans(withThem({ ceilingPercent: 0 }), 5)];
    const over: { wide: number; more: number }[] = [];
    on.forEach((p, i) => p.halls.forEach((h, k) => over.push({ wide: Math.min(h.rect.x1 - h.rect.x0, h.rect.z1 - h.rect.z0), more: h.top - off[i]!.halls[k]!.top })));
    for (const o of over) expect([0, 2, 4, 6, 8, 10, 12]).toContain(o.more);
    expect(over.filter((o) => o.wide < 15).every((o) => o.more <= LEVEL_RISE)).toBe(true);
    expect(mean(over.filter((o) => o.wide >= 22).map((o) => o.more))).toBeGreaterThan(mean(over.filter((o) => o.wide < 18).map((o) => o.more)));
  });
});

describe('the pairs', () => {
  const all = plans(withThem({}, ALL_PAIRS), 8);
  const halls = all.flatMap((p) => p.halls);
  const some = (f: (h: DelverHall) => boolean) => {
    const l = halls.filter(f);
    expect(l.length).toBeGreaterThan(0);
    return l;
  };

  it('a gallery stands over lava, clear of its Deck and Ramp', () => {
    for (const kind of ['trough', 'river']) for (const h of some((q) => q.gallery !== undefined && q.lava?.kind === kind)) for (const l of h.lava!.rects) for (const g of [h.gallery!.deck, h.gallery!.ramp]) expect(apartBy(l, g, 0)).toBe(true);
  });

  it('pillars keep clear of a gallery, a dais and lava', () => {
    for (const h of some((q) => q.gallery !== undefined && q.pillars.length > 0)) for (const o of h.pillars) for (const g of [h.gallery!.deck, h.gallery!.ramp]) expect(apartBy(o, g, 1)).toBe(true);
    for (const h of some((q) => q.feature?.kind === 'dais' && q.pillars.length > 0)) for (const o of h.pillars) expect(apartBy(o, (h.feature as { rect: DelverHall['rect'] }).rect, 1)).toBe(true);
    for (const h of some((q) => q.lava !== undefined && q.lava.kind !== 'room' && q.pillars.length > 0)) for (const o of h.pillars) for (const l of h.lava!.rects) expect(apartBy(o, l, LAVA_LANE)).toBe(true);
  });

  // A great hall's pit has a grid of them instead (bigRooms.test.ts).
  it('a pit has its columns in its corners, clear of its steps', () => {
    for (const h of some((q) => !q.great && q.feature?.kind === 'pit' && q.pillars.length > 0)) {
      const f = h.feature!;
      if (f.kind !== 'pit') continue;
      for (const o of h.pillars) {
        expect((o.x0 === f.pit.x0 || o.x1 === f.pit.x1) && (o.z0 === f.pit.z0 || o.z1 === f.pit.z1)).toBe(true);
        for (const s of f.steps) expect(apartBy(o, s.rect, 1)).toBe(true);
      }
    }
  });

  it('the judge passes Floors with every pair', () => {
    const paired = withThem({}, ALL_PAIRS);
    const t = noRoomCount({ ...paired, delver: { ...paired.delver, floor: { ...paired.delver.floor, mirror: undefined } } });
    // Seed 2's first plan is refused for a pedestal by a Lava Bridge's lava, no pair: a Run rerolls it.
    // (So may a layout the Mirror Hall, docs/plans/mirror.md, left on one level be: these are without.)
    for (const s of [1, 3, 4]) expect(judgeAttempt(t, planOf(t, s, 5)).reasons, `seed ${s}`).toEqual([]);
  });
});
