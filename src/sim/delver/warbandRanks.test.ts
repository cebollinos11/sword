import { describe, expect, it } from 'vitest';
import { rarityPrefabs, type TuningData } from '../../tuning';
import { BOSS, ELITE, GUARD, PLAIN } from '../warband';
import type { FloorPlan } from './plan';
import { floorPrefabs, floorTroops } from './troops';
import { warbandHomes, warbandPools, warbandsFit } from './warbands';
import { tuning, SEEDS, TIMEOUT, noElites, deal, planOf, FACINGS, members, rarityOf } from './warbands.testdata';

/** The bundled Tuning with every tier's elite templates wearing Vital Charm (+20% max HP), so the Relic share shows in an elite's HP. */
const charmed: TuningData = {
  ...tuning,
  delver: { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ ...tier, elite: (tier.elite ?? []).map((e) => ({ ...e, relics: ['Vital Charm'] })) })) },
};
/** The bundled Tuning with every tier's elite pool emptied: no elite is ever dealt. */
const emptyPools: TuningData = { ...tuning, delver: { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ ...tier, elite: [] })) } };
/** The guards of a Floor's plan posts (every guard but the Boss's), as Warband indices. */
const guardsOf = (crowd: ReturnType<typeof deal>['crowd'], plan: FloorPlan): number[] => crowd.warbands!.post.flatMap((p, q) => (p >= 0 && p < plan.markers.posts.length ? [q] : []));

describe('elite Warbands', { timeout: TIMEOUT }, () => {
  it('puts the elite at the deepest filled post, at rank 1, its Soldiers of that template\'s elite Troops', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const { plan, crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const guards = guardsOf(crowd, plan);
        const depth = (q: number) => plan.halls[plan.markers.posts[w.post[q]!]!.hall]!.depth;
        const deepest = guards.reduce((best, q) => (depth(q) > depth(best) ? q : best));
        expect(guards.filter((q) => w.rank[q] === ELITE)).toEqual([deepest]);
        expect(w.rank.filter((r) => r === ELITE)).toHaveLength(1);
        const tier = Math.ceil(floor / t.delver.floorsPerTier);
        const elite = t.delver.warbands[tier - 1]!.elite![w.encounter[deepest]!]!;
        const ft = floorTroops(tuning.delver);
        const set = ft.elite[ft.eliteSet[tier - 1]![w.encounter[deepest]!]!]!;
        const expected = elite.troops.flatMap((r) => new Array<string | undefined>(r.count).fill(r.rarity));
        const ids = members(crowd, deepest);
        expect(ids.map((i) => rarityOf(t, crowd, i))).toEqual(expected);
        for (const i of ids) {
          const troop = t.battle.troops[crowd.troop[i]!]!;
          expect(set.flat()).toContain(crowd.troop[i]);
          for (const r of elite.relics) expect(troop.relics).toContain(r);
        }
      }
    }
  });

  it('fills a row naming a Troop Rarity only from the Floor\'s Prefabs of the nearest rarity (rarityPrefabs), and a row naming none from any', () => {
    let rare = 0;
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const { crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const prefabs = floorPrefabs(t.delver, seed, floor);
        const tier = t.delver.warbands[Math.ceil(floor / t.delver.floorsPerTier) - 1]!;
        for (let q = 0; q < w.mode.length; q++) {
          if (w.rank[q] !== ELITE && w.rank[q] !== PLAIN) continue;
          const template = w.rank[q] === ELITE ? tier.elite![w.encounter[q]!]! : (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
          const rows = template.troops.flatMap((r) => new Array<typeof r>(r.count).fill(r));
          members(crowd, q).forEach((i, p) => {
            const row = rows[p]!;
            const prefab = t.battle.troops[crowd.troop[i]!]!.prefab!;
            expect(rarityPrefabs(t.delver.troops, prefabs, row.rarity)).toContain(prefab);
            if (row.rarity === 'rare' && t.delver.troops[prefab]!.rarity === 'rare') rare++;
          });
        }
      }
    }
    // The bundled elites' rare leaders do meet rare Prefabs.
    expect(rare).toBeGreaterThan(0);
  });

  it('takes the elite pick from the elite pool, and gives an elite\'s Soldiers its Relics\' max HP share on top of template and tier', () => {
    const { plan, crowd, t } = deal(7, 4, 1, charmed);
    const w = crowd.warbands!;
    const q = guardsOf(crowd, plan).find((k) => w.rank[k] === ELITE)!;
    const tier = t.delver.warbands[1]!;
    const template = tier.elite![w.encounter[q]!]!;
    expect(w.encounter[q]).toBeLessThan(tier.elite!.length);
    for (const i of members(crowd, q)) {
      const troop = t.battle.troops[crowd.troop[i]!]!;
      expect(crowd.hp[i]).toBeCloseTo(troop.hp * template.hpScale * t.delver.tierHp[1]! * 1.2);
      expect(crowd.maxHp![i]).toBe(crowd.hp[i]);
    }
  });

  it('gives the party\'s extras the first row\'s Troop Rarity, as elites', () => {
    const { plan, crowd, t } = deal(7, 4, 4);
    const w = crowd.warbands!;
    const q = guardsOf(crowd, plan).find((k) => w.rank[k] === ELITE)!;
    const ids = members(crowd, q);
    const own = tuning.delver.warbands[1]!.elite![w.encounter[q]!]!.troops.reduce((n, r) => n + r.count, 0);
    expect(ids.length).toBeGreaterThan(own);
    const first = tuning.delver.warbands[1]!.elite![w.encounter[q]!]!.troops[0]!.rarity;
    for (const i of ids.slice(own)) {
      expect(rarityOf(t, crowd, i)).toBe(first);
      expect(t.battle.troops[crowd.troop[i]!]!.name).toMatch(/\(elite\)$/);
    }
  });

  it('deals no elite at elitePosts 0, and the same Crowd as with every elite pool empty', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const none = deal(seed, floor, 2, noElites).crowd;
        expect(none.warbands!.rank.every((r) => r === PLAIN)).toBe(true);
        expect(none).toEqual(deal(seed, floor, 2, emptyPools).crowd);
      }
    }
  });

  it('leaves every other Warband\'s template, post and Soldiers\' Troops and HP as without elites', () => {
    for (const seed of SEEDS) {
      const plain = deal(seed, 4, 1, noElites).crowd;
      const { crowd } = deal(seed, 4);
      const w = crowd.warbands!;
      expect(w.post).toEqual(plain.warbands!.post);
      expect(w.patrol).toEqual(plain.warbands!.patrol);
      expect(w.mode).toEqual(plain.warbands!.mode);
      for (let q = 0; q < w.mode.length; q++) {
        if (w.rank[q] === ELITE) continue;
        expect(w.encounter[q]).toBe(plain.warbands!.encounter[q]);
        expect(members(crowd, q).map((i) => crowd.troop[i])).toEqual(members(plain, q).map((i) => plain.troop[i]));
        expect(members(crowd, q).map((i) => crowd.hp[i])).toEqual(members(plain, q).map((i) => plain.hp[i]));
      }
    }
  });

  it('holds no elite at all in a tier with no elite pool', () => {
    const { crowd } = deal(7, 4, 1, emptyPools);
    expect(crowd.warbands!.rank.every((r) => r === PLAIN)).toBe(true);
  });
});

/** The bundled Tuning with each Boss Variant wearing the Vital Charm (max HP +20%). */
function vitalBoss(): TuningData {
  const bosses = new Set(tuning.delver.warbands.map((t) => t.boss!.troop));
  return { ...tuning, delver: { ...tuning.delver, troops: tuning.delver.troops.map((p) => ({ ...p, variants: p.variants.map((v) => (bosses.has(v.name) ? { ...v, relics: ['Vital Charm'] } : v)) })) } };
}

describe('the Boss Warband', { timeout: TIMEOUT }, () => {
  const bossOf = (crowd: ReturnType<typeof deal>['crowd']) => crowd.warbands!.rank.indexOf(BOSS);

  it('is the last Warband of a Boss Floor, rank 2 at the post after the plan\'s, a guard in GUARD', () => {
    for (const seed of SEEDS) {
      const { plan, crowd } = deal(seed, 3);
      const w = crowd.warbands!;
      const q = bossOf(crowd);
      expect(plan.markers.boss).toBeDefined();
      expect(q).toBe(w.mode.length - 1);
      expect(w.rank.filter((r) => r === BOSS)).toHaveLength(1);
      expect(w.post[q]).toBe(plan.markers.posts.length);
      expect(w.patrol[q]).toBe(-1);
      expect(w.mode[q]).toBe(GUARD);
      const at = warbandHomes(plan).posts[plan.markers.posts.length]!;
      expect(crowd.squads.x[q]).toBe(at.x);
      expect(crowd.squads.z[q]).toBe(at.z);
    }
  });

  it('opens with the Boss Soldier of the tier\'s Boss Troop, 250 HP for tier 1, in its fixed Size, then its guard\'s rows', () => {
    for (const seed of SEEDS) {
      const { crowd, t } = deal(seed, 3);
      const q = bossOf(crowd);
      const ids = members(crowd, q);
      const boss = t.delver.warbands[0]!.boss!;
      const index = floorTroops(tuning.delver).boss[0]!;
      expect(crowd.troop[ids[0]!]).toBe(index);
      expect(t.battle.troops[index]!.name).toBe(boss.troop);
      expect(crowd.hp[ids[0]!]).toBeCloseTo(250);
      expect(crowd.maxHp![ids[0]!]).toBe(crowd.hp[ids[0]!]);
      // The Warden is 1.3 tall and 1.35 thick (its Variant's `size`), whatever its HP.
      expect(crowd.sizeHeight[ids[0]!]).toBe(1.3);
      expect(crowd.sizeThick[ids[0]!]).toBe(1.35);
      expect(crowd.look[ids[0]!]).toBe(0);
      expect(crowd.place[ids[0]!]).toBe(0);
      const guard = boss.guard[crowd.warbands!.encounter[q]!]!;
      const rows = guard.troops.flatMap((r) => new Array<string | undefined>(r.count).fill(r.rarity));
      expect(ids.slice(1).map((i) => rarityOf(t, crowd, i))).toEqual(rows);
      ids.slice(1).forEach((i) => expect(crowd.hp[i]).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * guard.hpScale * t.delver.tierHp[0]!));
    }
  });

  it('adds the party\'s extras of the guard\'s first row\'s Troop Rarity for 4 humans, never a second Boss, held to the Squad size', () => {
    for (const seed of SEEDS) {
      const { crowd, t } = deal(seed, 3, 4);
      const q = bossOf(crowd);
      const ids = members(crowd, q);
      const guard = t.delver.warbands[0]!.boss!.guard[crowd.warbands!.encounter[q]!]!;
      const own = guard.troops.reduce((n, r) => n + r.count, 0);
      expect(ids.length).toBeGreaterThan(1 + own);
      expect(ids.length).toBeLessThanOrEqual(t.battle.squad.size);
      for (const i of ids.slice(1 + own)) expect(rarityOf(t, crowd, i)).toBe(guard.troops[0]!.rarity);
      expect(crowd.troop.filter((tr) => t.battle.troops[tr]!.boss === true)).toHaveLength(1);
    }
  });

  it('adds the Relic share of the Boss Variant\'s Relics to its Soldier\'s HP', () => {
    const vital = vitalBoss();
    const { crowd } = deal(7, 3, 1, vital);
    const q = bossOf(crowd);
    expect(crowd.hp[members(crowd, q)[0]!]).toBeCloseTo(250 * 1.2);
  });

  it('gives the Boss\'s guard Soldiers none of the Boss Variant\'s Relic share', () => {
    const vital = vitalBoss();
    const { crowd, t } = deal(7, 3, 1, vital);
    const q = bossOf(crowd);
    const ids = members(crowd, q);
    const guard = t.delver.warbands[0]!.boss!.guard[crowd.warbands!.encounter[q]!]!;
    expect(ids.length).toBeGreaterThan(1);
    for (const i of ids.slice(1)) expect(crowd.hp[i]).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * guard.hpScale * t.delver.tierHp[0]!);
  });

  it('deals none on a non-Boss Floor, and the same Crowd as a Tuning with no Boss (elites aside)', () => {
    const bossless: TuningData = { ...noElites, delver: { ...noElites.delver, warbands: noElites.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
    for (const seed of SEEDS) {
      for (const floor of [1, 2]) {
        const a = deal(seed, floor, 2, noElites).crowd;
        expect(a.warbands!.rank.includes(BOSS)).toBe(false);
        expect(a).toEqual(deal(seed, floor, 2, bossless).crowd);
      }
    }
  });

  it('puts the Boss post in warbandHomes only on a Boss Floor', () => {
    for (const seed of SEEDS) {
      const boss = deal(seed, 3).plan;
      const homes = warbandHomes(boss);
      expect(homes.posts).toHaveLength(boss.markers.posts.length + 1);
      expect(homes.posts[boss.markers.posts.length]).toMatchObject({ x: boss.markers.boss!.x, z: boss.markers.boss!.z });
      const plain = deal(seed, 2).plan;
      expect(plain.markers.boss).toBeUndefined();
      // Its last post is the Stairs' (`stairsPost`).
      expect(warbandHomes(plain).posts).toHaveLength(plain.markers.posts.length + 1);
    }
  });
});

describe('a throne post', { timeout: TIMEOUT }, () => {
  const AWAY = { n: Math.PI, e: -Math.PI / 2, s: 0, w: Math.PI / 2 } as const;

  it('faces away from its dais\'s wall, and the Boss Soldier is deployed on the dais', () => {
    let seen = 0;
    /** Whether `plan`'s Boss post stands on a dais in its Boss Hall. */
    const onDais = (plan: FloorPlan) => {
      const dais = plan.halls[plan.stairs]!.feature;
      return plan.markers.boss !== undefined && dais?.kind === 'dais' && plan.markers.boss.y === dais.y;
    };
    for (let seed = 1; seed <= 60 && seen < 3; seed++) {
      // The plan alone first (cheap): only a Floor whose plan has a throne is built.
      if (!onDais(planOf(seed, 3))) continue;
      const { plan, crowd, field } = deal(seed, 3);
      if (!onDais(plan)) continue;
      const dais = plan.halls[plan.stairs]!.feature;
      if (dais?.kind !== 'dais') continue;
      seen++;
      const post = warbandHomes(plan).posts[plan.markers.posts.length]!;
      expect(post.facing).toBe(AWAY[dais.side]);
      const q = crowd.warbands!.rank.indexOf(BOSS);
      const boss = crowd.squad.indexOf(q);
      expect(boss).toBeGreaterThanOrEqual(0);
      expect(crowd.surface[boss]!).toBeGreaterThanOrEqual(0);
      expect(field.arena.walk[crowd.surface[boss]!]!.id.startsWith(`WALK_hall${plan.stairs}-dais`)).toBe(true);
      expect(crowd.squads.heading[q]).toBe(post.facing);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('is a guard\'s facing when the Boss Hall has no dais', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const plan = planOf(seed, 3);
      if (plan.halls[plan.stairs]!.feature?.kind === 'dais') continue;
      expect(FACINGS).toContain(warbandHomes(plan).posts[plan.markers.posts.length]!.facing);
    }
  });
});

describe('warbandsFit and rank', { timeout: TIMEOUT }, () => {
  const fitOf = (seed: number, floor: number) => {
    const { plan, crowd, t } = deal(seed, floor);
    const pools = warbandPools(t.delver, floor);
    const fits = (c: typeof crowd) => warbandsFit(c, plan, 1, t.battle.troops.length, pools);
    const withRank = (rank: (r: number, q: number) => number, extra: Partial<NonNullable<typeof crowd.warbands>> = {}) => ({ ...crowd, warbands: { ...crowd.warbands!, ...extra, rank: crowd.warbands!.rank.map(rank) } });
    return { plan, crowd, fits, withRank };
  };

  it('accepts what a Boss Floor and an ordinary Floor deal', () => {
    for (const [seed, floor] of [[7, 3], [7, 1], [42, 6]] as const) expect(fitOf(seed, floor).fits(fitOf(seed, floor).crowd), `${seed}/${floor}`).toBe(true);
  });

  it('refuses a rank array of the wrong length, and a rank outside 0 to 2', () => {
    const { crowd, fits, withRank } = fitOf(7, 3);
    expect(fits({ ...crowd, warbands: { ...crowd.warbands!, rank: crowd.warbands!.rank.slice(1) } })).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? 3 : r)))).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? -1 : r)))).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? 0.5 : r)))).toBe(false);
  });

  it('refuses two Bosses', () => {
    const { crowd, fits, withRank } = fitOf(7, 3);
    const guards = crowd.warbands!.post.flatMap((p, q) => (p >= 0 ? [q] : []));
    expect(guards.length).toBeGreaterThan(1);
    expect(fits(withRank((r, q) => (q === guards[0] || q === guards[guards.length - 1] ? 2 : r)))).toBe(false);
  });

  it('refuses a Boss Floor with no Boss, and a Boss on an ordinary Floor', () => {
    const boss = fitOf(7, 3);
    expect(boss.fits(boss.withRank((r) => (r === BOSS ? PLAIN : r)))).toBe(false);
    const plain = fitOf(7, 1);
    expect(plain.crowd.warbands!.rank.includes(BOSS)).toBe(false);
    expect(plain.fits(plain.crowd)).toBe(true);
  });

  it('refuses a Boss on an ordinary post, a Boss on a patrol, and a Boss on a Floor with no Boss Hall', () => {
    const boss = fitOf(7, 3);
    const w = boss.crowd.warbands!;
    const ordinary = w.post.findIndex((p) => p >= 0 && p < boss.plan.markers.posts.length);
    expect(boss.fits(boss.withRank((r, q) => (q === ordinary ? 2 : q === w.rank.indexOf(2) ? 0 : r)))).toBe(false);
    const patrol = w.patrol.findIndex((p) => p >= 0);
    expect(boss.fits(boss.withRank((r, q) => (q === patrol ? 2 : q === w.rank.indexOf(2) ? 0 : r)))).toBe(false);
    const plain = fitOf(7, 1);
    expect(plain.fits(plain.withRank((r, q) => (q === 0 ? 2 : r)))).toBe(false);
  });

  it('refuses an elite on a patrol, and an encounter beyond its rank\'s pool', () => {
    const { crowd, fits, withRank } = fitOf(7, 4);
    const w = crowd.warbands!;
    const patrol = w.patrol.findIndex((p) => p >= 0);
    expect(fits(withRank((r, q) => (q === patrol ? 1 : r)))).toBe(false);
    const elite = w.rank.indexOf(1);
    const pool = tuning.delver.warbands[1]!.elite!.length;
    expect(fits({ ...crowd, warbands: { ...w, encounter: w.encounter.map((e, q) => (q === elite ? pool : e)) } })).toBe(false);
    const guard = w.post.findIndex((p, q) => p >= 0 && w.rank[q] === 0);
    expect(fits({ ...crowd, warbands: { ...w, encounter: w.encounter.map((e, q) => (q === guard ? tuning.delver.warbands[1]!.guard.length : e)) } })).toBe(false);
    const bossFloor = fitOf(7, 3);
    const b = bossFloor.crowd.warbands!;
    const at = b.rank.indexOf(2);
    expect(bossFloor.fits({ ...bossFloor.crowd, warbands: { ...b, encounter: b.encounter.map((e, q) => (q === at ? tuning.delver.warbands[0]!.boss!.guard.length : e)) } })).toBe(false);
  });
});
