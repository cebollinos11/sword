import { describe, expect, it } from 'vitest';
import { ELITE, GUARD, PLAIN } from '../warband';
import { runPick } from '../runPick';
import { onlyPrisoner } from './plan';
import { floorTroops, soldierHp, tierOf } from './troops';
import { deployWarbands, prisonerPost, prisonerWarband, WARBAND_SALT, warbandHomes, warbandPools, warbandsFit } from './warbands';
import { tuning, SEEDS, TIMEOUT, deal, FACINGS, members } from './warbands.testdata';

describe('the Prisoner Hall guard (docs/plans/prisoner.md, Stage 2)', { timeout: TIMEOUT }, () => {
  /** Every Floor that may hold one rolled for a Prisoner Hall. */
  const forced = onlyPrisoner(tuning);
  /** The (seed, Floor) pairs whose Floor holds a Prisoner Hall, Floor 3 (a Boss Floor) left out. */
  const dealt = [1, 2, 3, 4, 5, 6].flatMap((seed) => [2, 4, 5].map((floor) => ({ seed, floor, ...deal(seed, floor, 1, forced) }))).filter((d) => d.plan.markers.prisoners);

  it('is one elite Warband, last, guarding the cage post: an elite template\'s Soldiers with its Relics, then a Guard template\'s with none', () => {
    expect(dealt.length).toBeGreaterThan(10);
    for (const { seed, floor, plan, crowd, t } of dealt) {
      const w = crowd.warbands!;
      const k = prisonerPost(plan);
      expect(k).toBe(plan.markers.posts.length);
      const q = prisonerWarband(plan, crowd);
      expect(q).toBe(w.mode.length - 1);
      expect(w.post.filter((p) => p === k)).toHaveLength(1);
      expect([w.mode[q], w.rank[q], w.patrol[q]]).toEqual([GUARD, ELITE, -1]);
      // No other post is the cage's, and the elite posts are still `elitePosts` of the Fight posts.
      expect(w.rank.filter((r, r2) => r === ELITE && r2 !== q)).toHaveLength(Math.min(t.delver.elitePosts, w.post.filter((p) => p >= 0 && p !== k).length));
      const tier = t.delver.warbands[tierOf(t.delver, floor) - 1]!;
      const elite = tier.elite![w.encounter[q]!]!;
      expect(w.encounter[q]).toBe(runPick(seed, floor, 0, WARBAND_SALT.prisonerElite, tier.elite!.length));
      const guard = tier.guard[runPick(seed, floor, 0, WARBAND_SALT.prisonerGuard, tier.guard.length)]!;
      const eliteCount = elite.troops.reduce((n, r) => n + r.count, 0);
      const guardCount = guard.troops.reduce((n, r) => n + r.count, 0);
      const them = members(crowd, q);
      expect(them).toHaveLength(eliteCount + guardCount);
      expect(w.size[q]).toBe(them.length);
      const hpOfTier = t.delver.tierHp[tierOf(t.delver, floor) - 1]!;
      const plainTroops = new Set(floorTroops(t.delver).plain.flat());
      them.forEach((i, p) => {
        const troop = t.battle.troops[crowd.troop[i]!]!;
        const own = p < eliteCount ? elite : guard;
        // The elite half wears its set's Relics; the Guard half is plain Variants (a Prefab's own Relics, if any, but no set's).
        if (p < eliteCount) expect(troop.relics).toEqual(expect.arrayContaining([...elite.relics]));
        else expect(plainTroops.has(crowd.troop[i]!)).toBe(true);
        // Each Soldier's HP is scaled by its own template's hpScale.
        expect(crowd.hp[i]).toBeCloseTo(soldierHp(t, troop, false, own.hpScale, hpOfTier), 6);
      });
    }
  });

  it('stands at the Hall\'s centre facing the way the party comes, in a column clear of the cage, on the Hall\'s floor', () => {
    for (const { plan, crowd } of dealt) {
      const pr = plan.markers.prisoners![0]!;
      const q = prisonerWarband(plan, crowd);
      const home = warbandHomes(plan).posts[prisonerPost(plan)]!;
      expect([home.x, home.y, home.z]).toEqual([pr.post.x, pr.post.y, pr.post.z]);
      expect(crowd.squads.x[q]).toBe(pr.post.x);
      expect(crowd.squads.z[q]).toBe(pr.post.z);
      // It wanders the Hall's floor less its cage.
      expect(home.dry.every((r) => r.x1 <= pr.cage.x0 || r.x0 >= pr.cage.x1 || r.z1 <= pr.cage.z0 || r.z0 >= pr.cage.z1)).toBe(true);
      expect(FACINGS).toContain(home.facing);
      // Its column (the party's extras too, for a party of 4) stands 2 m or more from the cage, inside the Hall.
      const { seed, floor } = dealt.find((d) => d.plan === plan)!;
      const rect = plan.halls[pr.hall]!.rect;
      for (const c of [crowd, deal(seed, floor, 4, forced).crowd]) {
        expect(members(c, q).length).toBeGreaterThan(0);
        for (const i of members(c, q)) {
          const dx = Math.max(pr.cage.x0 - c.x[i]!, 0, c.x[i]! - pr.cage.x1);
          const dz = Math.max(pr.cage.z0 - c.z[i]!, 0, c.z[i]! - pr.cage.z1);
          expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(2);
          expect(c.x[i]! > rect.x0 && c.x[i]! < rect.x1 && c.z[i]! > rect.z0 && c.z[i]! < rect.z1).toBe(true);
        }
      }
    }
  });

  it('grows by the party\'s extras, of the elite\'s first row with its Relics', () => {
    const { seed, floor, plan } = dealt[0]!;
    const one = deal(seed, floor, 1, forced).crowd;
    const four = deal(seed, floor, 4, forced).crowd;
    const q = prisonerWarband(plan, one);
    const extra = members(four, q).length - members(one, q).length;
    expect(extra).toBe(Math.floor(forced.delver.perPlayerSoldiers * 3));
    const { t } = deal(seed, floor, 1, forced);
    const elite = t.delver.warbands[tierOf(t.delver, floor) - 1]!.elite![one.warbands!.encounter[q]!]!;
    for (const i of members(four, q).slice(-extra)) expect(t.battle.troops[four.troop[i]!]!.relics).toEqual(expect.arrayContaining([...elite.relics]));
  });

  it('moves no other Warband: every Warband but the last is as on the same plan with no Prisoner Hall', () => {
    for (const { seed, floor, plan, field, crowd, t } of dealt.slice(0, 4)) {
      const { prisoners: _p, ...markers } = plan.markers;
      const bare = deployWarbands(t, { ...plan, markers }, field, seed, floor, 1);
      const q = prisonerWarband(plan, crowd);
      const keep = (c: typeof crowd) => c.squad.flatMap((s, i) => (s < q ? [[s, c.x[i], c.z[i], c.troop[i], c.hp[i]]] : []));
      expect(keep(crowd)).toEqual(keep(bare));
      expect(bare.warbands!.mode).toHaveLength(q);
      expect(prisonerWarband({ ...plan, markers }, bare)).toBe(-1);
    }
  });

  it('is absent on a Floor not rolled for one, and on Floor 1 and a Boss Floor when forced', () => {
    for (const seed of SEEDS) {
      const { plan, crowd } = deal(seed, 2);
      expect(prisonerPost(plan)).toBe(-1);
      expect(prisonerWarband(plan, crowd)).toBe(-1);
      for (const floor of [1, 3]) expect(prisonerWarband(deal(seed, floor, 1, forced).plan, deal(seed, floor, 1, forced).crowd)).toBe(-1);
    }
  });

  it('fits the Floor, and a resync that drops it, makes it plain or posts a second guard at the cage is refused', () => {
    const { plan, crowd, t, floor } = dealt[0]!;
    const fits = (c: typeof crowd) => warbandsFit(c, plan, 4, floorTroops(t.delver).troops.length, warbandPools(t.delver, floor));
    expect(fits(crowd)).toBe(true);
    const w = crowd.warbands!;
    const q = prisonerWarband(plan, crowd);
    expect(fits({ ...crowd, warbands: { ...w, rank: w.rank.map((r, k) => (k === q ? PLAIN : r)), encounter: w.encounter.map((e, k) => (k === q ? 0 : e)) } })).toBe(false);
    expect(fits({ ...crowd, warbands: { ...w, post: w.post.map((p, k) => (k === q ? 0 : p)) } })).toBe(false);
    const other = w.post.findIndex((p, k) => p >= 0 && k !== q && w.rank[k] === ELITE);
    expect(fits({ ...crowd, warbands: { ...w, post: w.post.map((p, k) => (k === other ? prisonerPost(plan) : p)) } })).toBe(false);
  });
});
