import { describe, expect, it } from 'vitest';
import type { TuningData } from '../../tuning';
import { groundOf } from '../battlefield';
import { ELITE, GUARD, PLAIN } from '../warband';
import { onlyPrisoner } from './plan';
import { floorTroops } from './troops';
import { deployWarbands, prisonerWarband, stairsPost, warbandHomes, warbandPools, warbandsFit } from './warbands';
import { deal, FACINGS, members, SEEDS, TIMEOUT, tuning } from './warbands.testdata';

describe('the guard at the Stairs (`delver.stairsGuard`)', { timeout: TIMEOUT }, () => {
  const guarded: TuningData = { ...tuning, delver: { ...tuning.delver, stairsGuard: true } };
  const dealt = SEEDS.flatMap((seed) => [1, 2, 7].map((floor) => ({ seed, floor, ...deal(seed, floor, 1, guarded) })));

  it('is one plain guard Warband, last, at the centre of the Stairs Hall', () => {
    for (const { plan, crowd } of dealt) {
      const w = crowd.warbands!;
      const k = stairsPost(plan);
      const home = warbandHomes(plan).posts[k]!;
      const { zone, y } = plan.markers.stairs;
      expect([home.x, home.y, home.z]).toEqual([(zone.x0 + zone.x1) / 2, y, (zone.z0 + zone.z1) / 2]);
      expect(FACINGS).toContain(home.facing);
      const q = w.post.indexOf(k);
      expect(q).toBe(w.mode.length - 1);
      expect(w.post.filter((p) => p === k)).toHaveLength(1);
      expect([w.mode[q], w.rank[q], w.patrol[q]]).toEqual([GUARD, PLAIN, -1]);
      expect(members(crowd, q).length).toBeGreaterThan(0);
    }
  });

  it('stands on its Hall\'s own floor, a party of four\'s too', () => {
    for (const { seed, floor, plan, field, t } of dealt) {
      const { crowd } = deal(seed, floor, 4, guarded);
      const q = crowd.warbands!.post.indexOf(stairsPost(plan));
      const rect = plan.halls[plan.stairs]!.rect;
      for (const i of members(crowd, q)) {
        expect(crowd.x[i]! > rect.x0 && crowd.x[i]! < rect.x1 && crowd.z[i]! > rect.z0 && crowd.z[i]! < rect.z1).toBe(true);
        expect(crowd.surface[i]).toBe(groundOf(t.battle, field, crowd.x[i]!, crowd.z[i]!, plan.markers.stairs.y));
      }
    }
  });

  it('is there however few posts are filled, but not at postFill 0', () => {
    const { plan, field, t, seed, floor } = dealt[0]!;
    const at = (postFill: number) => deployWarbands({ ...t, delver: { ...t.delver, postFill, patrolFill: 0 } }, plan, field, seed, floor, 1).warbands!.post;
    expect(at(1)).toContain(stairsPost(plan));
    expect(at(0)).toEqual([]);
  });

  it('moves no other Warband, and comes after a Prisoner Hall\'s guard', () => {
    const forced = onlyPrisoner(guarded);
    const { seed, floor, plan, field, crowd, t } = [1, 2, 3, 4, 5, 6].map((s) => ({ seed: s, floor: 2, ...deal(s, 2, 1, forced) })).find((d) => d.plan.markers.prisoners)!;
    const bare = deployWarbands({ ...t, delver: { ...t.delver, stairsGuard: false } }, plan, field, seed, floor, 1);
    const last = crowd.warbands!.mode.length - 1;
    expect(crowd.warbands!.post[last]).toBe(stairsPost(plan));
    expect(prisonerWarband(plan, crowd)).toBe(last - 1);
    // Where they stand: which Prefab one is may turn on the themed swaps, which count this guard's Soldiers too.
    const keep = (c: typeof crowd) => c.squad.flatMap((s, i) => (s < last ? [[s, c.place[i], c.x[i], c.z[i]]] : []));
    expect(keep(crowd)).toEqual(keep(bare));
    expect(bare.warbands!.mode).toHaveLength(last);
  });

  it('is absent on a Boss Floor, whose Boss Warband holds the Stairs', () => {
    for (const seed of SEEDS) {
      const { plan, crowd } = deal(seed, 3, 1, guarded);
      expect(stairsPost(plan)).toBe(-1);
      expect(crowd.warbands!.mode).toEqual(deal(seed, 3).crowd.warbands!.mode);
    }
  });

  it('fits the Floor; a resync that makes it an elite or posts a second one there is refused', () => {
    const { plan, crowd, t, floor } = dealt[0]!;
    const fits = (c: typeof crowd) => warbandsFit(c, plan, 4, floorTroops(t.delver).troops.length, warbandPools(t.delver, floor));
    const w = crowd.warbands!;
    const q = w.mode.length - 1;
    expect(fits(crowd)).toBe(true);
    expect(fits({ ...crowd, warbands: { ...w, rank: w.rank.map((r, k) => (k === q ? ELITE : r)), encounter: w.encounter.map((e, k) => (k === q ? 0 : e)) } })).toBe(false);
    const other = w.post.findIndex((p, k) => p >= 0 && k !== q && w.rank[k] === PLAIN);
    expect(other).toBeGreaterThanOrEqual(0);
    expect(fits({ ...crowd, warbands: { ...w, post: w.post.map((p, k) => (k === other ? stairsPost(plan) : p)) } })).toBe(false);
  });
});
