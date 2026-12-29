/**
 * A Run's Weapon loot (docs/plans/loot-rarity.md): every Weapon of the roster can drop, each at a rolled Grade.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { pickItemAt } from './pickups';

const tuning = loadTuningData();

describe("a Run's Weapon loot", () => {
  it('drops every Weapon of the roster, the Flail, the Quarterstaff and the Dagger too, and each a Grade', () => {
    const weaponsOnly: TuningData = { ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, weights: { Relic: 0, Weapon: 1, Consumable: 0, Potion: 0, Throwable: 0 } } } };
    const names = new Set<string>();
    for (let seed = 1; seed <= 4; seed++)
      for (let floor = 1; floor <= 9; floor++)
        for (let slot = 0; slot < 64; slot++) {
          const drop = pickItemAt(weaponsOnly, seed, floor, slot, [], { tier: 1, rank: 'Fight' });
          expect(drop.kind).toBe('weapon');
          expect([1, 2, 3]).toContain(drop.item.grade);
          names.add(drop.item.name);
        }
    const roster = Object.keys(tuning.weapons);
    expect(roster).toHaveLength(10);
    expect([...names].sort()).toEqual([...roster].sort());
    for (const w of ['Flail', 'Quarterstaff', 'Dagger']) expect(names.has(w), w).toBe(true);
  });
});

describe('enchanted Weapon loot (docs/plans/delver.md, "Enchanting Weapons")', () => {
  const weaponsOnly: TuningData = { ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, weights: { Relic: 0, Weapon: 1, Consumable: 0, Potion: 0, Throwable: 0 } } } };
  /** The share of 2000 Weapon drops from `source` that come enchanted, and every enchanted one's enchantments. */
  const enchantedShare = (source: Parameters<typeof pickItemAt>[5]) => {
    const drops = Array.from({ length: 2000 }, (_, slot) => pickItemAt(weaponsOnly, 3, 2, slot, [], source).item);
    const enchanted = drops.filter((d) => d.enchants);
    return { share: enchanted.length / drops.length, enchants: enchanted.map((d) => d.enchants!) };
  };

  it('never on the first tier, about its row\'s percent deeper, twice that from a Boss or a pedestal', () => {
    const [t1, t2, t3] = tuning.dungeon.loot.grade.enchanted as [number, number, number];
    expect(enchantedShare({ tier: 1, rank: 'Fight' }).share).toBe(t1 / 100);
    expect(enchantedShare({ tier: 2, rank: 'Fight' }).share).toBeCloseTo(t2 / 100, 1);
    expect(enchantedShare({ tier: 3, rank: 'Fight' }).share).toBeCloseTo(t3 / 100, 1);
    expect(enchantedShare({ tier: 3, rank: 'Boss' }).share).toBeCloseTo((2 * t3) / 100, 1);
    expect(enchantedShare({ tier: 2, rank: 'Pedestal' }).share).toBeCloseTo((2 * t2) / 100, 1);
  });

  it('one Relic each, a real one at a Grade, the same on every peer', () => {
    const { enchants } = enchantedShare({ tier: 3, rank: 'Boss' });
    expect(enchants.length).toBeGreaterThan(0);
    for (const e of enchants) {
      expect(e).toHaveLength(1);
      expect(tuning.relics.map((r) => r.name)).toContain(e[0]!.name);
      expect([1, 2, 3]).toContain(e[0]!.grade);
    }
    expect(enchantedShare({ tier: 3, rank: 'Boss' })).toEqual(enchantedShare({ tier: 3, rank: 'Boss' }));
  });

  it('none when the table is empty', () => {
    const none: TuningData = { ...weaponsOnly, dungeon: { ...weaponsOnly.dungeon, loot: { ...weaponsOnly.dungeon.loot, grade: { ...weaponsOnly.dungeon.loot.grade, enchanted: [] } } } };
    for (let slot = 0; slot < 200; slot++) expect(pickItemAt(none, 3, 2, slot, [], { tier: 3, rank: 'Boss' }).item.enchants).toBeUndefined();
  });
});
