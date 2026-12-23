import { describe, expect, it } from 'vitest';
import { fieldedIn, loadTuningData, rarityPrefabs, regularPrefab, type TuningData } from '../../tuning';
import { delverBattle } from './build';
import { DUEL_TROOP_TIER, floorLooks, floorPrefabs, floorTroops, floorTuningOf, isBossFloor, resolveTroop, soldierHp, tierOf, troopLabel, troopMods } from './troops';
import { relicMods, relicOf } from '../inventory';
import { foldMods, NO_MODS } from '../mods';
import { delverFloor } from './generate';

const tuning = loadTuningData();
const { battle, delver } = tuning;
const without = (tier: number) => ({ ...delver, warbands: delver.warbands.map((t, i) => (i === tier ? { guard: t.guard, patrol: t.patrol, elite: t.elite } : t)) });
const variants = delver.troops.reduce((n, p) => n + p.variants.length, 0);
const plainVariants = delver.troops.reduce((n, p) => n + p.variants.filter((v) => !v.boss).length, 0);

describe('floorTroops', () => {
  const ft = floorTroops(delver);

  it('lists every Variant, Prefab by Prefab, then each non-Boss Variant again per elite Relic set', () => {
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
    expect(ft.eliteSet).toEqual([[0], [0, 1], [1]]);
    for (const set of ft.elite)
      delver.troops.forEach((p, i) =>
        p.variants.forEach((v, k) => {
          if (v.boss) expect(set[i]![k]).toBe(-1);
          else expect(ft.troops[set[i]![k]!]!.name).toBe(`${v.name} (elite)`);
        }),
      );
  });

  it('a Troop is its Prefab\'s look and its Variant\'s stats, tinted by its skill', () => {
    const p = delver.troops[2]!;
    const v = p.variants[2]!;
    expect(ft.troops[ft.plain[2]![2]!]).toEqual({
      name: v.name,
      weight: 1,
      bodies: [p.body],
      weapon: p.weapon,
      difficulty: 'Expert',
      size: { height: 1, thick: 1 },
      style: v.style,
      relics: v.relics,
      // The Cutthroat's Fuma Shuriken (docs/plans/throwables.md, Stage 5).
      throwable: 'Fuma Shuriken',
      hp: v.hp,
      damage: v.damage,
      hitChance: v.hitChance,
      engageReach: v.engageReach,
      mods: v.mods,
      prefab: 2,
      tint: 0x1c1c1c,
    });
    expect(ft.troops[ft.plain[0]![0]!]!.tint).toBe(0x8e8e8e);
    expect(ft.troops[ft.plain[0]![1]!]!.tint).toBe(0xb3261e);
  });

  it('an elite Troop wears its Variant\'s Relics and then its set\'s', () => {
    const e = ft.troops[ft.elite[1]![2]![2]!]!;
    expect(e.relics).toEqual(['Throwable Bandolier', 'Honed Daggers', 'Heavy Gauntlet', 'Glass Cannon']);
    expect(e.boss).toBeUndefined();
    expect(ft.troops[ft.elite[0]![0]![0]!]!.relics).toEqual(['Whetstone']);
  });

  it('each tier\'s Boss is its Boss Variant\'s Troop, flagged', () => {
    expect(ft.boss.map((b) => ft.troops[b]!.name)).toEqual(['Warden', 'Duelist', 'Wraith Lord']);
    for (const b of ft.boss) expect(ft.troops[b]!.boss).toBe(true);
    expect(ft.troops[ft.boss[2]!]!).toMatchObject({ bodies: ['wraith'], weapon: 'Longsword', relics: ['Heavy Gauntlet'], mods: {} });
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
    expect(floorPrefabs({ ...delver, prefabsPerFloor: 99 }, 3, last)).toEqual(delver.troops.flatMap((p, i) => (fieldedIn(p, delver.tiers) ? [i] : [])));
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
    expect(mix).toEqual({ common: 3, uncommon: 3, rare: 2 });
    const rarityOf = (i: number) => delver.troops[i]!.rarity ?? 'common';
    for (let seed = 1; seed < 40; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const tier = tierOf(delver, floor);
        const picked = floorPrefabs(delver, seed, floor);
        expect(picked).toHaveLength(delver.prefabsPerFloor);
        expect(new Set(picked).size).toBe(picked.length);
        for (const rarity of ['common', 'uncommon', 'rare'] as const) {
          const fielded = delver.troops.filter((p) => fieldedIn(p, tier) && (p.rarity ?? 'common') === rarity).length;
          // Each rarity gets its count, or every one its tier fields when there are fewer.
          expect(picked.filter((i) => rarityOf(i) === rarity).length).toBeGreaterThanOrEqual(Math.min(mix[rarity], fielded));
        }
      }
    // Without a mix, the draw is as before: the first prefabsPerFloor in the seeded order whatever their rarity.
    const counts = { common: 0, uncommon: 0, rare: 0 };
    for (let seed = 1; seed < 40; seed++) for (const i of floorPrefabs(unmixed, seed, 7)) counts[rarityOf(i)]++;
    expect(counts.uncommon).toBeGreaterThan(counts.common);
    // A mix of all zeros fills every slot from the seeded order, as no mix does.
    expect(floorPrefabs({ ...delver, rarityMix: { common: 0, uncommon: 0, rare: 0 } }, 5, 4)).toEqual(floorPrefabs(unmixed, 5, 4));
  });

  it('fields a Prefab only up to its maxTier', () => {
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
    // Every Prefab may be fielded once its tier has come.
    expect(floorPrefabs({ ...delver, prefabsPerFloor: 99 }, 3, 1)).toEqual(delver.troops.flatMap((p, i) => (regularPrefab(p) && (p.minTier ?? 1) <= 1 ? [i] : [])));
  });

  it('adds the Boss\'s Prefab on a Boss Floor only', () => {
    for (let seed = 1; seed < 30; seed++)
      for (let floor = 1; floor <= 9; floor++) {
        const looks = floorLooks(delver, seed, floor);
        const prefabs = floorPrefabs(delver, seed, floor);
        const boss = delver.warbands[tierOf(delver, floor) - 1]!.boss!.prefab;
        const expected = isBossFloor(delver, floor) && !prefabs.includes(boss) ? [...prefabs, boss].sort((a, b) => a - b) : prefabs;
        expect(looks).toEqual(expected);
      }
  });
});

describe('troop sizes', () => {
  it("gives each Floor Troop its Variant's Size, set in the data whatever its HP; the standard body where none is set", () => {
    const size = (variant: string) => floorTroops(delver).troops.find((t) => t.name === variant)!.size;
    expect(size('Goblin (Beginner)')).toEqual({ height: 0.7, thick: 0.7 });
    expect(size('Goblin Halberdier (Expert)')).toEqual({ height: 0.7, thick: 0.7 });
    expect(size('Hamster (Expert)')).toEqual({ height: 0.7, thick: 0.7 });
    expect(size('Ork (Skilled)')).toEqual({ height: 0.9, thick: 0.9 });
    expect(size('Crusader (Beginner)')).toEqual({ height: 0.9, thick: 0.9 });
    expect(size('Uruk (Expert)')).toEqual({ height: 1.1, thick: 1.1 });
    expect(size('Tin Man (Beginner)')).toEqual({ height: 1.1, thick: 1.1 });
    for (const boss of ['Warden', 'Duelist', 'Wraith Lord']) expect(size(boss)).toEqual({ height: 1.2, thick: 1.2 });
    expect(size('Fencer (Expert)')).toEqual({ height: 1, thick: 1 });
    expect(size('Flagellant (Expert)')).toEqual({ height: 1, thick: 1 });
    // An elite Troop is its Variant's Size too.
    expect(size('Goblin (Expert) (elite)')).toEqual({ height: 0.7, thick: 0.7 });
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
  const uruk = delver.troops.findIndex((p) => p.name === 'Uruk');
  const revenant = delver.troops.findIndex((p) => p.name === 'Revenant');

  it('fields "Uruk (Beginner)" as a Floor does: its Prefab Body and Weapon, its Variant difficulty and Style, Mods, HP at tier 2 and its Size', () => {
    const t = resolveTroop(tuning, { prefab: 'Uruk', variant: 'Uruk (Beginner)' });
    const v = delver.troops[uruk]!.variants[t.variant]!;
    expect(t.prefab).toBe(uruk);
    expect(t.troop).toBe(floorTroops(delver).troops[floorTroops(delver).plain[uruk]![t.variant]!]);
    expect(t).toMatchObject({ body: 'uruk', weapon: 'Sledge Hammer', difficulty: 'Beginner', style: 'Reckless', quirks: ['Slow'], relics: ['Throwable Bandolier'], tier: DUEL_TROOP_TIER });
    // Its own damage 0.53, its Throwable Bandolier's one more Spear, then the Slow Quirk's walk and Wind-up (the roster pass, Stage 6).
    expect(t.mods).toEqual({ ...NO_MODS, damage: 0.53, daggers: 1, walkSpeed: 0.7, windUp: 1.35 });
    expect(t.maxHp).toBe(v.hp * delver.tierHp[DUEL_TROOP_TIER - 1]!);
    expect(t.size).toEqual({ height: 1.1, thick: 1.1 });
  });

  it('scales a plain Variant HP by the Floor tier it names', () => {
    for (let tier = 1; tier <= delver.tiers; tier++) {
      const t = resolveTroop(tuning, { prefab: 'Uruk', variant: 'Uruk (Beginner)', tier });
      expect(t.tier).toBe(tier);
      expect(t.maxHp).toBe(80 * delver.tierHp[tier - 1]!);
      expect(t.size).toEqual({ height: 1.1, thick: 1.1 });
    }
  });

  it('fields a Boss Variant ("Wraith Lord") with its Relics, its whole HP whatever the tier, and its Size', () => {
    const v = delver.troops[revenant]!.variants.find((x) => x.name === 'Wraith Lord')!;
    for (const tier of [undefined, 1, 3]) {
      const t = resolveTroop(tuning, { prefab: 'Revenant', variant: 'Wraith Lord', ...(tier === undefined ? {} : { tier }) });
      expect(t).toMatchObject({ body: 'wraith', weapon: 'Longsword', difficulty: 'Expert', style: 'Aggressive', relics: ['Heavy Gauntlet'] });
      expect(t.troop.boss).toBe(true);
      expect(t.mods).toEqual(foldMods([{ effects: v.mods }, relicOf(tuning, 'Heavy Gauntlet'), { effects: { poise: 5 } }]));
      expect(t.maxHp).toBe(v.hp * (1 + relicMods(tuning, v.relics).maxHp));
      expect(t.size).toEqual({ height: 1.2, thick: 1.2 });
    }
  });

  it('shares its HP and Mods with the Floor: the formula a Crowd deploys with, and the fold a promotion wears', () => {
    const elite = floorTroops(delver).troops.find((t) => t.relics?.length && !t.boss)!;
    const scale = 1.25;
    expect(soldierHp(tuning, elite, false, scale, delver.tierHp[2]!)).toBe(elite.hp * scale * delver.tierHp[2]! * (1 + relicMods(tuning, elite.relics!).maxHp));
    expect(troopMods(tuning, elite)).toEqual(foldMods([{ effects: elite.mods }, ...elite.relics!.map((r) => relicOf(tuning, r))]));
  });

  it("carries its Variant's Quirks (the roster pass's, Stage 6), and folds their body parts into its Mods after its Relics, as a Floor's promotion does", () => {
    expect(resolveTroop(tuning, { prefab: 'Uruk', variant: 'Uruk (Beginner)' }).quirks).toEqual(['Slow']);
    expect(resolveTroop(tuning, { prefab: 'Warden', variant: 'Warden' }).quirks).toEqual(['Juggernaut', 'Watchful']);
    expect(resolveTroop(tuning, { prefab: 'Revenant', variant: 'Revenant (Expert)' }).quirks).toEqual([]);
    // Only the roster pass's Variants (and the common Goblin's, Ork's and Crusader's and the unarmed Pugilist's NoThrow, the armoured Flagellant's and Tin Man's Armored) carry Quirks, their elites too; every Boss is a Juggernaut, and Watchful as the Dancing Swords are.
    expect([...new Set(floorTroops(delver).troops.filter((t) => 'quirks' in t).map((t) => `${t.name.replace(/ \(elite\)$/, '')}: ${t.quirks!.join(' + ')}`))]).toEqual(['Bruiser (Beginner): Dumb', 'Duelist: Juggernaut + Watchful', 'Flagellant (Beginner): Armored', 'Flagellant (Skilled): Armored', 'Flagellant (Expert): Armored', 'Squire (Skilled): Hopper', 'Squire (Expert): Hopper', 'Wraith Lord: Juggernaut + Watchful', 'Uruk (Beginner): Slow', 'Uruk (Skilled): Slow', 'Uruk (Expert): Slow', 'Warden: Juggernaut + Watchful', 'Goblin (Beginner): Dumb + NoThrow', 'Goblin (Skilled): NoThrow', 'Goblin (Expert): NoThrow', 'Ork (Beginner): Dumb + NoThrow', 'Ork (Skilled): NoThrow', 'Ork (Expert): NoThrow', 'Tin Man (Beginner): Slow + Armored', 'Tin Man (Skilled): Slow + Armored', 'Tin Man (Expert): Slow + Armored', 'Goblin Halberdier (Beginner): Dumb + NoThrow', 'Goblin Halberdier (Skilled): NoThrow', 'Goblin Halberdier (Expert): NoThrow', 'Dancing Swords (Beginner): Watchful', 'Dancing Swords (Skilled): Watchful', 'Dancing Swords (Expert): Watchful', 'Crusader (Beginner): Dumb + NoThrow', 'Crusader (Skilled): NoThrow', 'Crusader (Expert): NoThrow', 'Pugilist (Beginner): NoThrow', 'Pugilist (Skilled): NoThrow', 'Pugilist (Expert): NoThrow']);
    // Every Variant of the Revenant Dumb and Heavy (a body part: more damage, more max HP), elites and the Boss too.
    const heavy = { damage: 1.5, maxHp: 0.25 };
    const quirky: TuningData = {
      ...tuning,
      ai: { ...tuning.ai, quirks: { ...tuning.ai.quirks, Heavy: { body: heavy } } },
      delver: { ...delver, troops: delver.troops.map((p) => (p.name !== 'Revenant' ? p : { ...p, variants: p.variants.map((v) => ({ ...v, quirks: ['Dumb', 'Heavy'] })) })) },
    };
    const lord = resolveTroop(quirky, { prefab: 'Revenant', variant: 'Wraith Lord' });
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
    expect(() => troopMods(tuning, { ...revenants[0]!, quirks: ['Heavy'] })).toThrow(/Unknown Quirk "Heavy" \(have: Dumb, Hopper, Slow, NoThrow, Armored, Juggernaut, Watchful\)/);
  });

  it('refuses a Prefab, a Variant or a tier Tuning Data does not have, naming the known ones', () => {
    expect(() => resolveTroop(tuning, { prefab: 'Hobgoblin', variant: 'Hobgoblin (Beginner)' })).toThrow(/Unknown Troop Prefab "Hobgoblin" \(have: Sellsword, .*Goblin Halberdier.*\)/);
    expect(() => resolveTroop(tuning, { prefab: 'Uruk', variant: 'Beginner' })).toThrow(/Unknown Variant "Beginner" of Troop Prefab "Uruk" \(have: Uruk \(Beginner\), Uruk \(Skilled\), Uruk \(Expert\)\)/);
    // A Variant of another Prefab is not this one's.
    expect(() => resolveTroop(tuning, { prefab: 'Uruk', variant: 'Wraith Lord' })).toThrow(/Unknown Variant "Wraith Lord"/);
    for (const tier of [0, delver.tiers + 1, 1.5]) expect(() => resolveTroop(tuning, { prefab: 'Uruk', variant: 'Uruk (Beginner)', tier })).toThrow(/Floor tier is 1 to 3/);
  });

  it('names Variants for the Lobby: the difficulty for a plain one, the name and "(Boss)" for a Boss', () => {
    const p = delver.troops[uruk]!;
    expect(p.variants.map((v) => troopLabel(p, v))).toEqual(['Uruk · Beginner', 'Uruk · Skilled', 'Uruk · Expert']);
    const warden = delver.troops.find((x) => x.name === 'Warden')!;
    expect(warden.variants.map((v) => troopLabel(warden, v))).toEqual(['Warden · Warden (Boss)']);
    expect(troopLabel(p, { name: 'Uruk Captain', difficulty: 'Expert' })).toBe('Uruk · Uruk Captain');
  });
});
