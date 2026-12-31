import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import type { DelverPostsTuning } from '../../tuning/delver';
import type { Rect } from '../../map/source';
import { deadly, surfaceHeight } from '../ground';
import { buildFloor } from './build';
import { LAVA_KEEP } from './dims';
import { noPosts } from './flat.testdata';
import { judgeAttempt } from './judge';
import { planFloor, type DelverHall, type FloorPlan, type MarkerPoint, type PostGround } from './plan';
import { floorTuningOf } from './troops';
import { deployWarbands, warbandHomes } from './warbands';

/** Guards on the ground their Hall's feature makes (docs/plans/delver-feature-audit.md, "Warbands take the ground"). */
const shipped = loadTuningData();
const withPosts = (posts: Partial<DelverPostsTuning>): TuningData => {
  const floor = shipped.delver.floor;
  return { ...shipped, delver: { ...shipped.delver, floor: { ...floor, posts: { ...floor.posts!, ...posts } } } };
};
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, false, Math.ceil(floor / 3));
const rectDistance = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const SEEDS = Array.from({ length: 60 }, (_, k) => k + 1);
const always = withPosts({ percent: 100 });
const plans = SEEDS.flatMap((s) => [4, 5, 8].map((f) => planOf(always, s, f)));
const taken = plans.flatMap((plan) => plan.markers.posts.filter((p) => p.ground).map((p) => ({ plan, p, hall: plan.halls[p.hall]! })));
const of = (g: PostGround, f: (h: DelverHall) => boolean = () => true) => {
  const l = taken.filter((o) => o.p.ground === g && f(o.hall));
  expect(l.length).toBeGreaterThan(0);
  return l;
};

describe('the posts', () => {
  it('at nothing is the Floor without them, byte for byte; with them only the posts move', () => {
    for (const floor of [2, 5, 8])
      for (const seed of [1, 2, 3, 4]) {
        const old = planOf(noPosts(shipped), seed, floor);
        expect(JSON.stringify(planOf(withPosts({ percent: 0 }), seed, floor))).toBe(JSON.stringify(old));
        const now = planOf(always, seed, floor);
        expect(JSON.stringify({ ...now, markers: { ...now.markers, posts: old.markers.posts } })).toBe(JSON.stringify(old));
        expect(now.markers.posts.map((p) => p.hall)).toEqual(old.markers.posts.map((p) => p.hall));
      }
  });

  it('every ground is taken, in most Halls that have one', () => {
    for (const g of ['brink', 'bank', 'high', 'hidden'] as const) of(g);
    // A vast hall's extra posts keep off lava instead.
    const grounded = plans.flatMap((plan) => plan.markers.posts.filter((p) => !p.extra).map((p) => ({ p, h: plan.halls[p.hall]! }))).filter(({ h }) => h.lava && h.lava.kind !== 'cross' && h.lava.kind !== 'room');
    expect(grounded.filter(({ p }) => p.ground).length / grounded.length).toBeGreaterThan(0.75);
  });

  it('one on the brink or the bank stands near its edge, never nearer lava than LAVA_KEEP', () => {
    for (const { p, hall } of [...of('brink'), ...of('bank')]) {
      const lava = (hall.lava?.rects ?? []).map((r) => rectDistance(r, p.x, p.z));
      for (const d of lava) expect(d).toBeGreaterThanOrEqual(LAVA_KEEP - 1e-9);
      const f = hall.feature;
      const drops = f?.kind === 'split' ? f.tiers.filter((t) => t.y < p.y).map((t) => t.rect) : f?.kind === 'pit' ? [f.pit] : [];
      expect(Math.min(...lava, ...(hall.lava?.bridges ?? []).map((r) => rectDistance(r, p.x, p.z)), ...drops.map((r) => rectDistance(r, p.x, p.z)))).toBeLessThanOrEqual(LAVA_KEEP + 1.5 + 1e-9);
    }
  });

  it('one on high stands over the door the party comes by', () => {
    for (const { plan, p } of of('high')) {
      const ways = plan.passages.flatMap((q) => (q.a === p.hall ? [{ to: q.b, y: q.ya }] : q.b === p.hall ? [{ to: q.a, y: q.yb }] : []));
      const least = Math.min(...ways.map((q) => plan.halls[q.to]!.depth));
      expect(ways.some((q) => plan.halls[q.to]!.depth === least && p.y > q.y + 1)).toBe(true);
    }
  });

  it('a guard that takes ground strolls by it', () => {
    for (const { plan, p } of taken.slice(0, 60)) {
      const home = warbandHomes(plan).posts[plan.markers.posts.indexOf(p as MarkerPoint)]!;
      expect([home.x, home.y, home.z]).toEqual([p.x, p.y, p.z]);
      for (const r of home.dry) expect(r.x0 >= p.x - 4 && r.x1 <= p.x + 4 && r.z0 >= p.z - 4 && r.z1 <= p.z + 4).toBe(true);
    }
  });

  it('every Soldier of a guard that takes ground stands on it: none over lava, none down the drop', () => {
    let seen = 0;
    for (const [seed, floor] of [[4, 8], [8, 8], [11, 8]] as const) {
      const { plan, field, battle } = buildFloor(always, planOf(always, seed, floor));
      const crowd = deployWarbands({ ...always, battle }, plan, field, seed, floor, 2);
      crowd.x.forEach((x, i) => {
        const post = plan.markers.posts[crowd.warbands!.post[crowd.squad[i]!]!];
        if (!post?.ground) return;
        seen++;
        const on = crowd.surface[i]!;
        expect(deadly(field.arena.walk[on]!)).toBe(null);
        expect(Math.abs(surfaceHeight(field.arena, on, x, crowd.z[i]!) - post.y)).toBeLessThanOrEqual(1.01);
      });
    }
    expect(seen).toBeGreaterThan(10);
  }, 60_000);

  it('the judge passes them as often as the Floors without', () => {
    for (const [seed, floor] of [[1, 5], [3, 5], [4, 8], [5, 8], [6, 4]] as const) {
      const old = judgeAttempt(noPosts(shipped), planOf(noPosts(shipped), seed, floor)).reasons;
      expect(judgeAttempt(always, planOf(always, seed, floor)).reasons).toEqual(old);
    }
  }, 60_000);
});
