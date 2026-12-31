/**
 * Grade rolls (docs/plans/loot-rarity.md, Stage 3; docs/plans/item-grades.md): every Weapon and Relic drop gets a seeded Grade by depth (tier) and source, the same on every peer.
 */
import { describe, expect, it } from 'vitest';
import { atLeast, carriedGrade, dropBase, dropBonusRow, enchantCap, loadTuningData, parseGrade, type Grade, type GradeTuning, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { arenaOf } from './arena';
import { arenaTuning, floorArenaName, floorOf } from './delver/world';
import { lootSlot, treasurePickups, warbandDrops, warbandLoot } from './delverLoot';
import { floorDuel } from './delverRun';
import { runSeed } from './dungeon';
import { createMatch } from './match';
import { pickItemAt, rollGrade, type LootSource } from './pickups';
import { createRng } from './rng';
import { BOSS, ELITE } from './warband';

const base = flatFloors(loadTuningData());
/** Three tiers of one Floor each, as delverLoot.test.ts. */
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 3, floorsPerTier: 1 } };
const grade = tuning.dungeon.loot.grade;
/** Numbers sorted as numbers. */
const sorted = (gs: Iterable<number>): number[] => [...gs].sort((a, b) => a - b);
const RANKS = ['Fight', 'Elite', 'Boss', 'Pedestal'] as const;
const TIERS = [1, 2, 3] as const;

/**
 * The Grades (one digit each) of slots 0 to 23 of Floor 2 under seed 7, per tier and rank: pinned, so a change to the draw shows. Stage 4 of
 * docs/plans/item-grades.md kept every one but tier 3's Elite, which now rolls past the table as tier 4 (base 2, tier 3's bonus row): each one Grade higher.
 */
const PINNED: Record<string, string> = {
  '1 Boss': '222222222222222222222222',
  '1 Elite': '212113111123321113321113',
  '1 Fight': '211112111112221112211112',
  '1 Pedestal': '222222222222222222222222',
  '2 Boss': '222223222223322223322223',
  '2 Elite': '322113212123332223322113',
  '2 Fight': '212113111123321113321113',
  '2 Pedestal': '222223222223322223322223',
  '3 Boss': '322223222223332223322223',
  '3 Elite': '433224323234443334433224',
  '3 Fight': '322113212123332223322113',
  '3 Pedestal': '322223222223332223322223',
};

describe('atLeast', () => {
  it('lifts to a minimum', () => {
    expect(atLeast(1, 2)).toBe(2);
    expect(atLeast(2, 2)).toBe(2);
    expect(atLeast(3, 2)).toBe(3);
    expect(atLeast(1, 1)).toBe(1);
  });
});

/** The repo's Grade tuning with `patch` over it, parsed. */
const gradeWith = (patch: object): GradeTuning => parseGrade({ ...grade, ...patch }, 'grade');

describe('dropBase and dropBonusRow', () => {
  it("reads the tier's base and bonus row, and past the table grows the base by perTierPast and reuses the last row", () => {
    expect([1, 2, 3, 4, 5, 6].map((t) => dropBase(grade, t))).toEqual([1, 1, 1, 2, 3, 4]);
    expect([1, 2, 3, 4, 9].map((t) => dropBonusRow(grade, t))).toEqual([[80, 18, 2], [60, 32, 8], [40, 45, 15], [40, 45, 15], [40, 45, 15]]);
    const steep = gradeWith({ drop: { base: [1, 2, 3], perTierPast: 2, bonus: [[70, 22, 8]] } });
    expect([1, 2, 3, 4, 5].map((t) => dropBase(steep, t))).toEqual([1, 2, 3, 5, 7]);
    expect(dropBonusRow(steep, 3)).toEqual([70, 22, 8]);
    const flat = gradeWith({ drop: { base: [2], perTierPast: 0, bonus: [[1]] } });
    expect([1, 5, 50].map((t) => dropBase(flat, t))).toEqual([2, 2, 2]);
  });
});

describe('carriedGrade', () => {
  it("is the tier's Grade, a Boss's bossCarriedStep higher, with no cap", () => {
    expect(TIERS.map((t) => carriedGrade(grade, t, false))).toEqual([1, 2, 3]);
    expect(TIERS.map((t) => carriedGrade(grade, t, true))).toEqual([2, 3, 4]);
  });

  it('grows by drop.perTierPast a tier past the table', () => {
    expect([4, 5, 6].map((t) => carriedGrade(grade, t, false))).toEqual([4, 5, 6]);
    expect([4, 5, 6].map((t) => carriedGrade(grade, t, true))).toEqual([5, 6, 7]);
    const steep = gradeWith({ drop: { ...grade.drop, perTierPast: 3 }, bossCarriedStep: 2 });
    expect([3, 4, 5].map((t) => carriedGrade(steep, t, true))).toEqual([5, 8, 11]);
  });
});

describe('rollGrade', () => {
  it('rolls the same Grade twice, and the pinned ones for one seed, Floor and slots', () => {
    const letter = (g: Grade) => String(g);
    const table: Record<string, string> = {};
    for (const tier of TIERS)
      for (const rank of RANKS) {
        const roll = () => Array.from({ length: 24 }, (_, slot) => letter(rollGrade(grade, 7, 2, slot, { tier, rank }))).join('');
        expect(roll()).toBe(roll());
        table[`${tier} ${rank}`] = roll();
      }
    expect(table).toEqual(PINNED);
  });

  /** Each Grade's share over `n` (seed, slot) pairs at `source` under `g` must be within 3 points of base `base` plus the bonus row `weights`. */
  const expectSplit = (source: LootSource, base: Grade, weights: readonly number[], g: GradeTuning = grade, n = 6000): void => {
    const counts = new Map<Grade, number>();
    for (let i = 0; i < n; i++) {
      const got = rollGrade(g, 1 + (i % 50), 1 + (i % 7), i, source);
      counts.set(got, (counts.get(got) ?? 0) + 1);
    }
    const total = weights.reduce((a, b) => a + b, 0);
    expect(sorted(counts.keys()).every((got) => got >= base && got < base + weights.length), `${source.rank} tier ${source.tier}: ${sorted(counts.keys()).join(',')}`).toBe(true);
    weights.forEach((w, i) => expect(Math.abs((counts.get(base + i) ?? 0) / n - w / total), `${source.rank} tier ${source.tier} Grade ${base + i}`).toBeLessThanOrEqual(0.03));
  };

  it("splits each tier at a Fight by its base and bonus row, within 3 points over 6000 draws, past the table too", () => {
    for (const tier of [1, 2, 3, 4, 5, 6]) expectSplit({ tier, rank: 'Fight' }, dropBase(grade, tier), dropBonusRow(grade, tier));
  });

  it('splits any bonus row, of any length, by its weights', () => {
    const wide = gradeWith({ drop: { base: [1, 2, 3], perTierPast: 1, bonus: [[50, 0, 25, 15, 10]] } });
    for (const tier of [1, 3, 5]) expectSplit({ tier, rank: 'Fight' }, tier, [50, 0, 25, 15, 10], wide);
    const sure = gradeWith({ drop: { base: [4, 4, 4], perTierPast: 1, bonus: [[0, 0, 1]] } });
    expectSplit({ tier: 2, rank: 'Fight' }, 6, [1], sure, 500);
  });

  it("rolls an Elite of tier t as tier t + eliteTierStep, past the table by its extension rule", () => {
    for (const tier of TIERS) expectSplit({ tier, rank: 'Elite' }, dropBase(grade, tier + 1), dropBonusRow(grade, tier + 1));
    // Tier 3's Elite is tier 4: base 2, tier 3's row.
    expectSplit({ tier: 3, rank: 'Elite' }, 2, [40, 45, 15]);
    const two = gradeWith({ eliteTierStep: 2 });
    expectSplit({ tier: 3, rank: 'Elite' }, 3, [40, 45, 15], two);
    expectSplit({ tier: 1, rank: 'Elite' }, 1, [40, 45, 15], two);
  });

  it("never rolls a Boss or a Pedestal below its tier's base + its minimum bonus, and rolls them to each Grade above it", () => {
    for (const tier of [1, 2, 3, 4, 5])
      for (const rank of ['Boss', 'Pedestal'] as const) {
        const seen = new Set<Grade>();
        for (let slot = 0; slot < 3000; slot++) seen.add(rollGrade(grade, 11, 1, slot, { tier, rank }));
        const base = dropBase(grade, tier);
        expect(sorted(seen)).toEqual([base + 1, base + 2]);
      }
    const high = gradeWith({ bossMinBonus: 2, pedestalMinBonus: 0 });
    for (let slot = 0; slot < 500; slot++) {
      expect(rollGrade(high, 11, 1, slot, { tier: 2, rank: 'Boss' })).toBe(3);
      expect(rollGrade(high, 11, 1, slot, { tier: 2, rank: 'Pedestal' })).toBe(rollGrade(high, 11, 1, slot, { tier: 2, rank: 'Fight' }));
    }
  });
});

describe('pickItemAt', () => {
  const sources = TIERS.flatMap((tier) => RANKS.map((rank): LootSource => ({ tier, rank })));

  it('gives the same Item twice, for every rank and tier', () => {
    for (let index = 0; index < 4; index++)
      for (const source of sources)
        for (let k = 0; k < 6; k++) {
          const slot = lootSlot(source.rank === 'Pedestal' ? 1 : 0, index, k);
          expect(pickItemAt(tuning, 5, 2, slot, [], source)).toEqual(pickItemAt(tuning, 5, 2, slot, [], source));
        }
  });

  it('rolls Consumables, Weapons and Relics to every Grade, and moves no kind or name (docs/plans/potion-tiers.md)', () => {
    const seen: Record<string, Set<Grade>> = { weapon: new Set(), relic: new Set(), consumable: new Set(), throwable: new Set() };
    for (let slot = 0; slot < 4000; slot++) {
      const d = pickItemAt(tuning, 3, 1, slot, [], { tier: 3, rank: 'Fight' });
      seen[d.kind]!.add(d.item.grade);
      // The kind and name are those of the Grade 1 pick: the Grade draw has its own salt.
      const plain = pickItemAt({ ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, grade: { ...grade, drop: { ...grade.drop, bonus: [[1, 0, 0], [1, 0, 0], [1, 0, 0]] } } } } }, 3, 1, slot, [], { tier: 3, rank: 'Fight' });
      expect([plain.kind, plain.item.name]).toEqual([d.kind, d.item.name]);
      expect(plain.item.grade).toBe(1);
    }
    expect(sorted(seen.consumable!)).toEqual([1, 2, 3]);
    expect(sorted(seen.weapon!)).toEqual([1, 2, 3]);
    expect(sorted(seen.relic!)).toEqual([1, 2, 3]);
    // A Throwable (docs/plans/throwables.md, Stage 5) rolls as a Weapon does.
    expect(sorted(seen.throwable!)).toEqual([1, 2, 3]);
  });
});

describe('enchanted drops', () => {
  it("hold one Relic, within the Weapon's enchantCap, rolled as a drop of the same source, at every tier and rank", () => {
    let enchanted = 0;
    for (const tier of [1, 2, 3, 4, 6])
      for (const rank of RANKS)
        for (let slot = 0; slot < 1500; slot++) {
          const d = pickItemAt(tuning, 9, 2, slot, [], { tier, rank });
          if (d.kind !== 'weapon' || d.item.enchants === undefined) continue;
          enchanted++;
          expect(d.item.enchants.length).toBe(1);
          expect(d.item.enchants.length).toBeLessThanOrEqual(enchantCap(d.item.grade));
          const relicTier = tier + (rank === 'Elite' ? grade.eliteTierStep : 0);
          const g = d.item.enchants[0]!.grade;
          expect(g).toBeGreaterThanOrEqual(dropBase(grade, relicTier));
          expect(g).toBeLessThan(dropBase(grade, relicTier) + dropBonusRow(grade, relicTier).length);
        }
    expect(enchanted).toBeGreaterThan(20);
  });
});

describe('Grade of real drops', () => {
  const SEED = runSeed('gen:greybox:4242');
  const ARENA = 'gen:greybox:4242';
  const { config } = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 1, 1, 1, 1], humans: 2, players: [0, 1] });
  const floor = (f: number) => {
    const name = floorArenaName(SEED, f);
    return { crowd: floorDuel(tuning, config, f, null, createRng(1)).crowd!, plan: floorOf(tuning, name)!.plan, t: arenaTuning(tuning, name), arena: arenaOf(arenaTuning(tuning, name), name) };
  };

  it("gives the first Item of an elite its tier's Grade, and of a Boss one higher", () => {
    const one = floor(1);
    const elite = one.crowd.warbands!.rank.indexOf(ELITE);
    expect(warbandLoot(one.t, one.crowd, elite, SEED, 1)[0]!.item.grade).toBe(1);
    const two = floor(2);
    const elite2 = two.crowd.warbands!.rank.indexOf(ELITE);
    if (elite2 >= 0) expect(warbandLoot(two.t, two.crowd, elite2, SEED, 2)[0]!.item.grade).toBe(2);
    const three = floor(3);
    const boss = three.crowd.warbands!.rank.indexOf(BOSS);
    expect(boss).toBeGreaterThanOrEqual(0);
    // The Boss's carried Relic is tier 3's (3) + bossCarriedStep, with no cap.
    expect(warbandLoot(three.t, three.crowd, boss, SEED, 3)[0]!.item.grade).toBe(4);
    // Every Boss pick is at least Grade 2.
    for (const item of warbandLoot(three.t, three.crowd, boss, SEED, 3).slice(1)) if (item.kind !== 'consumable') expect(item.item.grade).not.toBe(1);
  });

  it('lays the same drops and pedestals twice, and no Grade 1 Weapon or Relic on a pedestal', () => {
    for (const f of [1, 2, 3]) {
      const { crowd, plan, t, arena } = floor(f);
      const q = crowd.warbands!.rank.indexOf(BOSS) >= 0 ? crowd.warbands!.rank.indexOf(BOSS) : 0;
      const fall = { x: plan.halls[plan.entrance]!.cx, y: 0, z: plan.halls[plan.entrance]!.cz };
      expect(warbandDrops(t, config, { plan, arena, crowd, q, fall, seed: SEED, floor: f, firstId: 0 })).toEqual(warbandDrops(t, config, { plan, arena, crowd, q, fall, seed: SEED, floor: f, firstId: 0 }));
      const stands = treasurePickups(t, config, plan, SEED, f);
      expect(stands).toEqual(treasurePickups(t, config, plan, SEED, f));
      for (const p of stands) if (p.kind !== 'consumable' && !p.cache) expect(p.item.grade).not.toBe(1);
    }
  });
});

