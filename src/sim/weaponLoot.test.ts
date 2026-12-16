/**
 * A Run's Weapon loot (docs/plans/loot-rarity.md): every Weapon of the roster can drop, each at a rolled Rarity.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, RARITIES, type TuningData } from '../tuning';
import { pickItemAt } from './pickups';

const tuning = loadTuningData();

describe("a Run's Weapon loot", () => {
  it('drops every Weapon of the roster, the Flail, the Quarterstaff and the Dagger too, and each a Rarity', () => {
    const weaponsOnly: TuningData = { ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, weights: { Relic: 0, Weapon: 1, Consumable: 0, Throwable: 0 } } } };
    const names = new Set<string>();
    for (let seed = 1; seed <= 4; seed++)
      for (let floor = 1; floor <= 9; floor++)
        for (let slot = 0; slot < 64; slot++) {
          const drop = pickItemAt(weaponsOnly, seed, floor, slot, [], { tier: 1, rank: 'Fight' });
          expect(drop.kind).toBe('weapon');
          expect(RARITIES).toContain(drop.item.rarity);
          names.add(drop.item.name);
        }
    const roster = Object.keys(tuning.weapons);
    expect(roster).toHaveLength(9);
    expect([...names].sort()).toEqual([...roster].sort());
    for (const w of ['Flail', 'Quarterstaff', 'Dagger']) expect(names.has(w), w).toBe(true);
  });
});
