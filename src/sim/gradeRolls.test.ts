/**
 * Grade rolls (docs/plans/loot-rarity.md, Stage 3; docs/plans/item-grades.md): every Weapon and Relic drop gets a seeded Grade by depth (tier) and source, the same on every peer.
 */
import { describe, expect, it } from 'vitest';
import { atLeast, carriedGrade, DROP_MAX_GRADE, loadTuningData, raiseDropGrade, type Grade, type TuningData } from '../tuning';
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

/** The Grades (as the first letters of the old Rarities: C 1, R 2, L 3) of slots 0 to 23 of Floor 2 under seed 7, per tier and rank: pinned, so a change to the draw shows. */
const PINNED: Record<string, string> = {
  '1 Boss': 'RRRRRRRRRRRRRRRRRRRRRRRR',
  '1 Elite': 'RCRCCLCCCCRLLRCCCLLRCCCL',
  '1 Fight': 'RCCCCRCCCCCRRRCCCRRCCCCR',
  '1 Pedestal': 'RRRRRRRRRRRRRRRRRRRRRRRR',
  '2 Boss': 'RRRRRLRRRRRLLRRRRLLRRRRL',
  '2 Elite': 'LRRCCLRCRCRLLLRRRLLRRCCL',
  '2 Fight': 'RCRCCLCCCCRLLRCCCLLRCCCL',
  '2 Pedestal': 'RRRRRLRRRRRLLRRRRLLRRRRL',
  '3 Boss': 'LRRRRLRRRRRLLLRRRLLRRRRL',
  '3 Elite': 'LRRCCLRCRCRLLLRRRLLRRCCL',
  '3 Fight': 'LRRCCLRCRCRLLLRRRLLRRCCL',
  '3 Pedestal': 'LRRRRLRRRRRLLLRRRLLRRRRL',
};

describe('raiseDropGrade and atLeast', () => {
  it('raises by steps, capped at DROP_MAX_GRADE, and lifts to a minimum', () => {
    expect(raiseDropGrade(1, 0)).toBe(1);
    expect(raiseDropGrade(1, 1)).toBe(2);
    expect(raiseDropGrade(1, 2)).toBe(3);
    expect(raiseDropGrade(2, 1)).toBe(3);
    expect(raiseDropGrade(3, 1)).toBe(3);
    expect(raiseDropGrade(1, 9)).toBe(3);
    expect(atLeast(1, 2)).toBe(2);
    expect(atLeast(2, 2)).toBe(2);
    expect(atLeast(3, 2)).toBe(3);
    expect(atLeast(1, 1)).toBe(1);
  });
});

describe('carriedGrade', () => {
  it("is the tier's Grade, a Boss's one step higher", () => {
    expect(TIERS.map((t) => carriedGrade(grade, t, false))).toEqual([1, 2, 3]);
    expect(TIERS.map((t) => carriedGrade(grade, t, true))).toEqual([2, 3, 3]);
  });
});

describe('rollGrade', () => {
  it('rolls the same Grade twice, and the pinned ones for one seed, Floor and slots', () => {
    const letter = (g: Grade) => 'CRL'[g - 1]!;
    const table: Record<string, string> = {};
    for (const tier of TIERS)
      for (const rank of RANKS) {
        const roll = () => Array.from({ length: 24 }, (_, slot) => letter(rollGrade(grade, 7, 2, slot, { tier, rank }))).join('');
        expect(roll()).toBe(roll());
        table[`${tier} ${rank}`] = roll();
      }
    expect(table).toEqual(PINNED);
  });

  /** Each Grade's share over 6000 (seed, slot) pairs at `source` must be within 3 points of odds row `row` (1-based). */
  const expectSplit = (source: LootSource, row: number): void => {
    const counts: number[] = new Array<number>(DROP_MAX_GRADE).fill(0);
    const n = 6000;
    for (let i = 0; i < n; i++) counts[rollGrade(grade, 1 + (i % 50), 1 + (i % 7), i, source) - 1]!++;
    const weights = grade.odds[row - 1]!;
    const total = weights.reduce((a, b) => a + b, 0);
    counts.forEach((c, i) => expect(Math.abs(c / n - weights[i]! / total), `${source.rank} tier ${source.tier} Grade ${i + 1}`).toBeLessThanOrEqual(0.03));
  };

  it('splits each tier by its odds row at a Fight, within 3 points over 6000 draws', () => {
    for (const tier of TIERS) expectSplit({ tier, rank: 'Fight' }, tier);
  });

  it("rolls an Elite of tier t by tier t + 1's odds, tier 3's at most", () => {
    for (const tier of TIERS) expectSplit({ tier, rank: 'Elite' }, Math.min(3, tier + 1));
  });

  it('never rolls a Boss or a Pedestal Grade 1, and rolls them to each Grade above it', () => {
    for (const tier of TIERS)
      for (const rank of ['Boss', 'Pedestal'] as const) {
        const seen = new Set<Grade>();
        for (let slot = 0; slot < 3000; slot++) seen.add(rollGrade(grade, 11, 1, slot, { tier, rank }));
        expect(sorted(seen)).toEqual([2, 3]);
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

  it('keeps Consumables Grade 1, rolls Weapons and Relics to every Grade, and moves no kind or name', () => {
    const seen: Record<string, Set<Grade>> = { weapon: new Set(), relic: new Set(), consumable: new Set(), throwable: new Set() };
    for (let slot = 0; slot < 4000; slot++) {
      const d = pickItemAt(tuning, 3, 1, slot, [], { tier: 3, rank: 'Fight' });
      seen[d.kind]!.add(d.item.grade);
      // The kind and name are those of the Grade 1 pick: the Grade draw has its own salt.
      const plain = pickItemAt({ ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, grade: { ...grade, odds: [[1, 0, 0], [1, 0, 0], [1, 0, 0]] } } } }, 3, 1, slot, [], { tier: 3, rank: 'Fight' });
      expect([plain.kind, plain.item.name]).toEqual([d.kind, d.item.name]);
      expect(plain.item.grade).toBe(1);
    }
    expect([...seen.consumable!]).toEqual([1]);
    expect(sorted(seen.weapon!)).toEqual([1, 2, 3]);
    expect(sorted(seen.relic!)).toEqual([1, 2, 3]);
    // A Throwable (docs/plans/throwables.md, Stage 5) rolls as a Weapon does.
    expect(sorted(seen.throwable!)).toEqual([1, 2, 3]);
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

  it("gives the first Item of an elite and of a Boss its tier's Grade", () => {
    const one = floor(1);
    const elite = one.crowd.warbands!.rank.indexOf(ELITE);
    expect(warbandLoot(one.t, one.crowd, elite, SEED, 1)[0]!.item.grade).toBe(1);
    const two = floor(2);
    const elite2 = two.crowd.warbands!.rank.indexOf(ELITE);
    if (elite2 >= 0) expect(warbandLoot(two.t, two.crowd, elite2, SEED, 2)[0]!.item.grade).toBe(2);
    const three = floor(3);
    const boss = three.crowd.warbands!.rank.indexOf(BOSS);
    expect(boss).toBeGreaterThanOrEqual(0);
    expect(warbandLoot(three.t, three.crowd, boss, SEED, 3)[0]!.item.grade).toBe(3);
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

