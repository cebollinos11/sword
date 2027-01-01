import { describe, expect, it } from 'vitest';
import { loadTuningData, rarityPrefabs, regularPrefab, type TuningData } from '../../tuning';
import { delverBattle } from './build';
import { DUEL_TROOP_TIER, fieldedPrefabs, floorGiant, floorLooks, floorPrefabs, floorTroops, floorTuningOf, isBossFloor, resolveTroop, soldierHp, themedPrefabs, tierOf, troopLabel, troopMods } from './troops';
import { relicMods, relicOf } from '../inventory';
import { foldMods, NO_MODS } from '../mods';
import { delverFloor } from './generate';

const tuning = loadTuningData();
const { battle, delver } = tuning;
const without = (tier: number) => ({ ...delver, warbands: delver.warbands.map((t, i) => (i === tier ? { guard: t.guard, patrol: t.patrol, elite: t.elite } : t)) });
const variants = delver.troops.reduce((n, p) => n + p.variants.length, 0);
const plainVariants = delver.troops.reduce((n, p) => n + p.variants.filter((v) => !v.boss && !v.giant).length, 0);

describe('floorTroops', () => {
  const ft = floorTroops(delver);

  it('lists every Variant, Prefab by Prefab, then each ordinary Variant (no Boss, no giant) again per elite Relic set', () => {
    let next = 0;
    delver.troops.forEach((p, i) =>
      p.variants.forEach((v, k) => {
        expect(ft.plain[i]![k]).toBe(next);
        expect(ft.troops[next++]!.name).toBe(v.name);
      }),
    );
    expect(next).toBe(variants);
    // Two distinct sets: [Whetstone] and [Heavy Gauntlet, Glass Cannon].
    expect(ft.elite).toHaveLength(2);
    expect(ft.troops).toHaveLength(variants + 2 * plainVariants);
    expect(ft.eliteSet).toEqual([[0], [0, 1], [1, 0]]);
    for (const set of ft.elite)
      delver.troops.forEach((p, i) =>
        p.variants.forEach((v, k) => {
          if (v.boss || v.giant) expect(set[i]![k]).toBe(-1);
          else expect(ft.troops[set[i]![k]!]!.name).toBe(`${v.name} (elite)`);
        }),
      );
  });

  it('a Troop is its Prefab\'s look and its Variant\'s stats, in its own tint', () => {
    const at = delver.troops.findIndex((p) => p.name === 'Pirate Queen');
    const p = delver.troops[at]!;
    const v = p.variants[0]!;
    expect(ft.troops[ft.plain[at]![0]!]).toEqual({
      name: v.name,
      weight: 1,
      bodies: [p.body],
      weapon: p.weapon,
      difficulty: 'Expert',
      size: { height: 1, thick: 1 },
      style: v.style,
      relics: v.relics,
      quirks: ['Eager'],
      special: 'Hook and Fling',
      throwable: 'Grappling Hook',
      hp: v.hp,
      damage: v.damage,
      hitChance: v.hitChance,
      engageReach: v.engageReach,
      mods: v.mods,
      prefab: at,
      tint: 0x146a78,
    });
    // An elite of it is the same colour: the tint says who it is.
    expect(ft.troops[ft.elite[0]![at]![0]!]!.tint).toBe(0x146a78);
  });

  it('every Troop has a tint no other has', () => {
    const tints = delver.troops.flatMap((p) => p.variants.map((v) => v.tint));
    expect(tints).not.toContain(undefined);
    expect(new Set(tints).size).toBe(tints.length);
  });

  it('an elite Troop wears its Variant\'s Relics and then its set\'s', () => {
    const e = ft.troops[ft.elite[1]![delver.troops.findIndex((p) => p.name === 'Cutthroat')]![0]!]!;
    expect(e.relics).toEqual(['Throwable Bandolier', 'Heavy Gauntlet', 'Glass Cannon']);
    expect(e.boss).toBeUndefined();
    expect(ft.troops[ft.elite[0]![0]![0]!]!.relics).toEqual(['Whetstone']);
  });

  it('each tier\'s Boss is its Boss Variant\'s Troop, flagged', () => {
    expect(ft.boss.map((b) => ft.troops[b]!.name)).toEqual(['Warden', 'Grand Duelist', 'Wraith Lord']);
    for (const b of ft.boss) expect(ft.troops[b]!.boss).toBe(true);
    expect(ft.troops[ft.boss[2]!]!).toMatchObject({ bodies: ['wraith'], weapon: 'Flail', special: 'Life Link', relics: ['Heavy Gauntlet'], mods: { damage: 0.93 } });
  });

  it('is cached per delver object, and a changed Tuning gives its own list', () => {
    expect(floorTroops(delver)).toBe(ft);
    const other = without(0);
    expect(floorTroops(other)).not.toBe(ft);
    expect(floorTroops(other)).toBe(floorTroops(other));
    expect(floorTroops(other).boss[0]).toBe(-1);
  });

  it('delverBattle carries them as the Floor\'s troops, and leaves battle.troops alone', () => {
    const base = battle.troops.length;
    const b = delverBattle(tuning, { ...(Object.values(battle.maps)[0] ?? ({} as never)) });
    expect(b.troops).toBe(ft.troops);
    expect(battle.troops.length).toBe(base);
  });
});

describe('floorPrefabs and floorLooks', () => {
  it('picks prefabsPerFloor different Prefabs, ascending, the same for the same (seed, Floor)', () => {
    for (let seed = 1; seed < 30; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const picked = floorPrefabs(delver, seed, floor);
        expect(picked).toHaveLength(delver.prefabsPerFloor);
        expect(new Set(picked).size).toBe(picked.length);
        expect(picked).toEqual([...picked].sort((a, b) => a - b));
        expect(floorPrefabs(delver, seed, floor)).toEqual(picked);
      }
  });

  it('varies from Floor to Floor, a Prefab free to come back, and over a few Runs fields every Prefab', () => {
    const seen = new Set<number>();
    let changed = 0;
    let repeated = 0;
    for (let seed = 1; seed < 20; seed++)
      for (let floor = 1; floor < 9; floor++) {
        const a = floorPrefabs(delver, seed, floor);
        const b = floorPrefabs(delver, seed, floor + 1);
        a.forEach((p) => seen.add(p));
        if (a.join() !== b.join()) changed++;
        if (a.some((p) => b.includes(p))) repeated++;
      }
    // A Boss-only Prefab (the Warden) is never drawn for a Floor's rows: only its Boss Floor brings it (floorLooks).
    expect(seen.size).toBe(delver.troops.filter(regularPrefab).length);
    expect(changed).toBeGreaterThan(100);
    expect(repeated).toBeGreaterThan(0);
  });

  it('fields every Prefab of its tier when there are no more than prefabsPerFloor', () => {
    const last = delver.tiers * delver.floorsPerTier;
    expect(floorPrefabs({ ...delver, prefabsPerFloor: 99 }, 3, last)).toEqual(fieldedPrefabs(delver, last));
  });

  it('fills a row of a Troop Rarity from the Floor\'s Prefabs of it, else of the nearest rarity (the commoner first), and a row of none from all', () => {
    const troops = [{ rarity: 'common' as const }, { rarity: 'uncommon' as const }, { rarity: 'rare' as const }, {}];
    expect(rarityPrefabs(troops, [0, 1, 2, 3], undefined)).toEqual([0, 1, 2, 3]);
    // Absent counts as common.
    expect(rarityPrefabs(troops, [0, 1, 2, 3], 'common')).toEqual([0, 3]);
    expect(rarityPrefabs(troops, [0, 1, 2, 3], 'rare')).toEqual([2]);
    expect(rarityPrefabs(troops, [0, 1], 'rare')).toEqual([1]);
    expect(rarityPrefabs(troops, [0, 3], 'rare')).toEqual([0, 3]);
    // An uncommon row with none: common before rare.
    expect(rarityPrefabs(troops, [0, 2], 'uncommon')).toEqual([0]);
    expect(rarityPrefabs(troops, [2], 'uncommon')).toEqual([2]);
    expect(rarityPrefabs(troops, [2], 'common')).toEqual([2]);
  });

  it('takes rarityMix\'s count of each Troop Rarity first, then fills the slots left from the rest, in the seeded order', () => {
    const { rarityMix: _mix, ...unmixed } = delver;
    const mix = delver.rarityMix!;
    expect(mix).toEqual({ common: 2, uncommon: 3, rare: 3 });
    const rarityOf = (i: number) => delver.troops[i]!.rarity ?? 'common';
    for (let seed = 1; seed < 40; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const picked = floorPrefabs(delver, seed, floor);
        expect(picked).toHaveLength(delver.prefabsPerFloor);
        expect(new Set(picked).size).toBe(picked.length);
        for (const rarity of ['common', 'uncommon', 'rare'] as const) {
          const fielded = fieldedPrefabs(delver, floor).filter((i) => rarityOf(i) === rarity).length;
          // Each rarity gets its count, or every one its tier fields when there are fewer.
          expect(picked.filter((i) => rarityOf(i) === rarity).length).toBeGreaterThanOrEqual(Math.min(mix[rarity], fielded));
        }
      }
    // Without a mix, the draw is as before: the first prefabsPerFloor in the seeded order whatever their rarity.
    const counts = { common: 0, uncommon: 0, rare: 0 };
    for (let seed = 1; seed < 40; seed++) for (const i of floorPrefabs(unmixed, seed, 7)) counts[rarityOf(i)]++;
    expect(counts.rare).toBeGreaterThan(counts.common);
    // A mix of all zeros fills every slot from the seeded order, as no mix does.
    expect(floorPrefabs({ ...delver, rarityMix: { common: 0, uncommon: 0, rare: 0 } }, 5, 4)).toEqual(floorPrefabs(unmixed, 5, 4));
  });

  it("always fields one themed Prefab of each Troop Rarity the Floor's theme has, and none of another theme (\"Themed Troops\")", () => {
    const own = [
      { common: ['Old Bones', 'Old Bones Guard'], uncommon: ['Crusader', 'Flagellant'] },
      { common: ["Sultan's Guard"], uncommon: ['Palace Dancer'] },
      { common: ['Keep Warden'], uncommon: ['Gaoler'] },
    ];
    const met = new Set<string>();
    for (let seed = 1; seed < 60; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const { common, uncommon } = own[tierOf(delver, floor) - 1]!;
        const names = floorPrefabs(delver, seed, floor).map((i) => delver.troops[i]!).filter((p) => p.theme).map((p) => p.name);
        expect(names).toHaveLength(2);
        expect(common).toContain(names[0]);
        expect(uncommon).toContain(names[1]);
        expect(themedPrefabs(delver, seed, floor).map((i) => delver.troops[i]!.name).sort()).toEqual(names.slice().sort());
        names.forEach((n) => met.add(n));
      }
    // The castle's pairs take turns.
    expect(met.size).toBe(8);
    // They come first even where the mix leaves their rarity no slot, up to the Floor's Prefabs.
    const rares = { ...delver, prefabsPerFloor: 4, rarityMix: { common: 0, uncommon: 0, rare: 4 } };
    expect(floorPrefabs(rares, 3, 5)).toEqual(expect.arrayContaining(themedPrefabs(rares, 3, 5)));
    expect(floorPrefabs(rares, 3, 5)).toHaveLength(4);
    expect(themedPrefabs({ ...delver, prefabsPerFloor: 1 }, 3, 5)).toHaveLength(1);
    // With no themes, a themed Prefab is like any other.
    const { themes: _themes, ...floor } = delver.floor;
    expect(themedPrefabs({ ...delver, floor }, 3, 5)).toEqual([]);
    expect(fieldedPrefabs({ ...delver, floor }, 9)).toEqual(delver.troops.flatMap((p, i) => (regularPrefab(p) ? [i] : [])));
  });

  it('fields a Prefab only up to its maxTier', () => {
    // The bundled Prefabs all stay to the last tier; two of them made to leave after tier 2.
    const delver = { ...tuning.delver, troops: tuning.delver.troops.map((p, i) => (i < 2 ? { ...p, maxTier: 2 } : p)) };
    const early = delver.troops.flatMap((p, i) => ((p.maxTier ?? delver.tiers) < delver.tiers ? [i] : []));
    expect(early.length).toBeGreaterThan(0);
    for (let seed = 1; seed < 30; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const tier = tierOf(delver, floor);
        for (const p of floorPrefabs(delver, seed, floor)) expect(delver.troops[p]!.maxTier ?? delver.tiers).toBeGreaterThanOrEqual(tier);
      }
    // It is fielded up to that tier, and not after.
    for (const i of early) {
      const max = delver.troops[i]!.maxTier!;
      expect(floorPrefabs({ ...delver, prefabsPerFloor: 99 }, 3, (max - 1) * delver.floorsPerTier + 1)).toContain(i);
      expect(floorPrefabs({ ...delver, prefabsPerFloor: 99 }, 3, max * delver.floorsPerTier + 1)).not.toContain(i);
    }
  });

  it('fields a Prefab only from its minTier on', () => {
    const late = delver.troops.flatMap((p, i) => ((p.minTier ?? 1) > 1 ? [i] : []));
    expect(late.length).toBeGreaterThan(0);
    for (let seed = 1; seed < 30; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const tier = tierOf(delver, floor);
        for (const p of floorPrefabs(delver, seed, floor)) expect(delver.troops[p]!.minTier ?? 1).toBeLessThanOrEqual(tier);
      }
    // Every Prefab may be fielded once its tier has come, on a Floor of its theme.
    expect(fieldedPrefabs(delver, 1)).toEqual(delver.troops.flatMap((p, i) => (regularPrefab(p) && (p.minTier ?? 1) <= 1 && (p.theme ?? 'castle') === 'castle' ? [i] : [])));
  });

  it('adds the Boss\'s Prefab on a Boss Floor, and the giant\'s on a Floor that rolls one, only', () => {
    for (let seed = 1; seed < 30; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const looks = floorLooks(delver, seed, floor);
        const prefabs = floorPrefabs(delver, seed, floor);
        const boss = delver.warbands[tierOf(delver, floor) - 1]!.boss!.prefab;
        const giant = floorGiant(delver, seed, floor);
        const expected = new Set([...prefabs, ...(isBossFloor(delver, floor) ? [boss] : []), ...(giant ? [floorTroops(delver).troops[giant.troop]!.prefab!] : [])]);
        expect(looks).toEqual([...expected].sort((a, b) => a - b));
      }
  });
});

describe('troop sizes', () => {
  it("gives each Floor Troop its Variant's Size, set in the data whatever its HP; the standard body where none is set", () => {
    const size = (variant: string) => floorTroops(delver).troops.find((t) => t.name === variant)!.size;
    expect(size('Goblin (Beginner)')).toEqual({ height: 0.7, thick: 0.7 });
    expect(size('Old Bones (Beginner)')).toEqual({ height: 1, thick: 0.8 });
    expect(size('Sellsword (Skilled)')).toEqual({ height: 1, thick: 1 });
    expect(size('Ork (Skilled)')).toEqual({ height: 1.05, thick: 1.15 });
    expect(size('Hamster (Expert)')).toEqual({ height: 0.7, thick: 0.8 });
    expect(size('Snowman (Expert)')).toEqual({ height: 1.25, thick: 1.4 });
    // A Boss is bigger than the Prefab it is a Variant of.
    expect(size('Duelist (Expert)')).toEqual({ height: 1, thick: 0.95 });
    expect(size('Grand Duelist')).toEqual({ height: 1.3, thick: 1.2 });
    // An elite Troop is its Variant's Size too.
    expect(size('Goblin (Beginner) (elite)')).toEqual({ height: 0.7, thick: 0.7 });
  });
});

describe('tierOf and isBossFloor', () => {
  it('tiers by floorsPerTier, capped at the last tier, and every third Floor is a Boss Floor', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((f) => tierOf(delver, f))).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(tierOf(delver, 10)).toBe(3);
    expect(tierOf(delver, 0)).toBe(1);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((f) => isBossFloor(delver, f))).toEqual([3, 6, 9]);
  });

  it('a tier without a Boss has no Boss Floor', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((f) => isBossFloor(without(2), f))).toEqual([3, 6]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((f) => isBossFloor(without(0), f))).toEqual([6, 9]);
  });
});

describe('floorTuningOf', () => {
  it('gives each tier its tierRooms (issue #135: a third, a half, then full), the rest of delver.floor as it is', () => {
    expect(delver.tierRooms).toEqual([7, 10, 20]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((f) => floorTuningOf(delver, f).rooms)).toEqual([7, 7, 7, 10, 10, 10, 20, 20, 20]);
    expect({ ...floorTuningOf(delver, 2), rooms: delver.floor.rooms }).toEqual(delver.floor);
    expect(floorTuningOf(delver, 3)).toBe(floorTuningOf(delver, 1));
    expect(floorTuningOf(delver, 8)).toBe(delver.floor);
    const { tierRooms: _, restEvery: __, ...plain } = delver;
    expect(floorTuningOf(plain, 1)).toBe(plain.floor);
  });

  it('puts one campfire on each even Floor and none on an odd one', { timeout: 120_000 }, () => {
    for (const floor of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const f = delverFloor(tuning, 5, floor);
      expect(f.plan.markers.fires.length, `Floor ${floor}`).toBe(floor % 2 === 0 ? 1 : 0);
      expect(f.judgement.ok, `Floor ${floor}`).toBe(true);
    }
  });

  it('deals each Floor its tier\'s Halls, judged', () => {
    for (const floor of [1, 4, 7]) {
      const f = delverFloor(tuning, 5, floor);
      expect(f.plan.halls.length).toBe(delver.tierRooms![tierOf(delver, floor) - 1]);
      expect(f.judgement.ok).toBe(true);
    }
  });
});

describe('resolveTroop: a Delver Troop fought in a Duel (docs/plans/enemy-behaviours.md, Stage 0)', () => {
  const uruk = delver.troops.findIndex((p) => p.name === 'Ork Smasher');
  const revenant = delver.troops.findIndex((p) => p.name === 'Wraith');

  it('fields "Ork Smasher (Skilled)" as a Floor does: its Prefab Body and Weapon, its Variant difficulty and Style, Mods, HP at tier 2 and its Size', () => {
    const t = resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Ork Smasher (Skilled)' });
    const v = delver.troops[uruk]!.variants[t.variant]!;
    expect(t.prefab).toBe(uruk);
    expect(t.troop).toBe(floorTroops(delver).troops[floorTroops(delver).plain[uruk]![t.variant]!]);
    expect(t).toMatchObject({ body: 'uruk', weapon: 'Sledge Hammer', difficulty: 'Skilled', style: 'Reckless', quirks: ['Slow', 'NoThrow'], relics: [], tier: DUEL_TROOP_TIER });
    // Its own damage 0.53 and Wind-up (1.25, an uncommon's), then the Slow Quirk's walk and Wind-up.
    expect(t.mods).toEqual({ ...NO_MODS, damage: 0.53, walkSpeed: 0.7, windUp: 1.25 * 1.35 });
    expect(t.maxHp).toBe(v.hp * delver.tierHp[DUEL_TROOP_TIER - 1]!);
    expect(t.size).toEqual({ height: 1.05, thick: 1.15 });
  });

  it('scales a plain Variant HP by the Floor tier it names', () => {
    for (let tier = 1; tier <= delver.tiers; tier++) {
      const t = resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Ork Smasher (Skilled)', tier });
      expect(t.tier).toBe(tier);
      expect(t.maxHp).toBe(75 * delver.tierHp[tier - 1]!);
      expect(t.size).toEqual({ height: 1.05, thick: 1.15 });
    }
  });

  it('fields a Boss Variant ("Wraith Lord") with its Relics, its whole HP whatever the tier, and its Size', () => {
    const v = delver.troops[revenant]!.variants.find((x) => x.name === 'Wraith Lord')!;
    for (const tier of [undefined, 1, 3]) {
      const t = resolveTroop(tuning, { prefab: 'Wraith', variant: 'Wraith Lord', ...(tier === undefined ? {} : { tier }) });
      expect(t).toMatchObject({ body: 'wraith', weapon: 'Flail', special: 'Life Link', throwable: 'Grappling Hook', difficulty: 'Expert', style: 'Aggressive', relics: ['Heavy Gauntlet'] });
      expect(t.troop.boss).toBe(true);
      expect(t.mods).toEqual(foldMods([{ effects: v.mods }, relicOf(tuning, 'Heavy Gauntlet'), { effects: { poise: 5 } }]));
      expect(t.maxHp).toBe(v.hp * (1 + relicMods(tuning, v.relics).maxHp));
      expect(t.size).toEqual({ height: 1.4, thick: 1.25 });
    }
  });

  it('shares its HP and Mods with the Floor: the formula a Crowd deploys with, and the fold a promotion wears', () => {
    const elite = floorTroops(delver).troops.find((t) => t.relics?.length && !t.boss)!;
    const scale = 1.25;
    expect(soldierHp(tuning, elite, false, scale, delver.tierHp[2]!)).toBe(elite.hp * scale * delver.tierHp[2]! * (1 + relicMods(tuning, elite.relics!).maxHp));
    expect(troopMods(tuning, elite)).toEqual(foldMods([{ effects: elite.mods }, ...elite.relics!.map((r) => relicOf(tuning, r))]));
  });

  it("carries its Variant's Quirks (the roster pass's, Stage 6), and folds their body parts into its Mods after its Relics, as a Floor's promotion does", () => {
    expect(resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Ork Smasher (Skilled)' }).quirks).toEqual(['Slow', 'NoThrow']);
    expect(resolveTroop(tuning, { prefab: 'Warden', variant: 'Warden' }).quirks).toEqual(['Juggernaut', 'Watchful', 'Eager']);
    expect(resolveTroop(tuning, { prefab: 'Sellsword', variant: 'Sellsword (Skilled)' }).quirks).toEqual([]);
    // Every Variant of the Wraith Dumb and Heavy (a body part: more damage, more max HP), elites and the Boss too.
    const heavy = { damage: 1.5, maxHp: 0.25 };
    const quirky: TuningData = {
      ...tuning,
      ai: { ...tuning.ai, quirks: { ...tuning.ai.quirks, Heavy: { body: heavy } } },
      delver: { ...delver, troops: delver.troops.map((p) => (p.name !== 'Wraith' ? p : { ...p, variants: p.variants.map((v) => ({ ...v, quirks: ['Dumb', 'Heavy'] })) })) },
    };
    const lord = resolveTroop(quirky, { prefab: 'Wraith', variant: 'Wraith Lord' });
    expect(lord.quirks).toEqual(['Dumb', 'Heavy']);
    const v = delver.troops[revenant]!.variants.find((x) => x.name === 'Wraith Lord')!;
    expect(lord.mods).toEqual(foldMods([{ effects: v.mods }, relicOf(tuning, 'Heavy Gauntlet'), { effects: heavy }]));
    // The Floor's own Troops of it, elites included, carry them too, and their promotion's fold is the same.
    const revenants = floorTroops(quirky.delver).troops.filter((t) => t.prefab === revenant);
    expect(revenants.length).toBeGreaterThan(delver.troops[revenant]!.variants.length);
    for (const t of revenants) {
      expect(t.quirks).toEqual(['Dumb', 'Heavy']);
      expect(troopMods(quirky, t)).toEqual(foldMods([{ effects: t.mods }, ...(t.relics ?? []).map((r) => relicOf(tuning, r)), { effects: heavy }]));
    }
    // A Quirk Tuning Data lacks is refused, naming the known ones.
    expect(() => troopMods(tuning, { ...revenants[0]!, quirks: ['Heavy'] })).toThrow(/Unknown Quirk "Heavy" \(have: Dumb, Hopper, Slow, NoThrow, Armored, Juggernaut, Giant, Watchful, Quick, Thrower, Eager, Dabbler\)/);
  });

  it('refuses a Prefab, a Variant or a tier Tuning Data does not have, naming the known ones', () => {
    expect(() => resolveTroop(tuning, { prefab: 'Hobgoblin', variant: 'Hobgoblin (Beginner)' })).toThrow(/Unknown Troop Prefab "Hobgoblin" \(have: Goblin, .*Goblin Halberdier.*\)/);
    expect(() => resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Beginner' })).toThrow(/Unknown Variant "Beginner" of Troop Prefab "Ork Smasher" \(have: Ork Smasher \(Skilled\), Ogre\)/);
    // A Variant of another Prefab is not this one's.
    expect(() => resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Wraith Lord' })).toThrow(/Unknown Variant "Wraith Lord"/);
    for (const tier of [0, delver.tiers + 1, 1.5]) expect(() => resolveTroop(tuning, { prefab: 'Ork Smasher', variant: 'Ork Smasher (Skilled)', tier })).toThrow(/Floor tier is 1 to 3/);
  });

  it('names Variants for the Lobby: the difficulty for a plain one, the name and "(Boss)" for a Boss, "(Giant)" for a giant', () => {
    const p = delver.troops[uruk]!;
    expect(p.variants.map((v) => troopLabel(p, v))).toEqual(['Ork Smasher · Skilled', 'Ork Smasher · Ogre (Giant)']);
    const warden = delver.troops.find((x) => x.name === 'Warden')!;
    expect(warden.variants.map((v) => troopLabel(warden, v))).toEqual(['Warden · Warden (Boss)']);
    expect(troopLabel(p, { name: 'Ork Captain', difficulty: 'Expert' })).toBe('Ork Smasher · Ork Captain');
  });
});
