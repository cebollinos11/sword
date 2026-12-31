/**
 * The Dungeon as Tuning Data (data/dungeon.json, hashed): what a Run (docs/plans/delver.md) keeps across its Floors: how long the party
 * stands on the Stairs and fades to the next Floor, how fires heal and revive, the Inventory's sizes, and the loot's weights, counts and Grades. The Floors themselves are generated (`data/delver.json`, `src/sim/delver/`).
 */
import { parseGrade, type GradeTuning } from './grade';
import { nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

/** A Weapon or AI Style written `"random"` is picked by a pure hash of a seed and a slot. */
export const RANDOM_PICK = 'random';

/** The most items a wiped Warband drops, or a Treasure Hall puts on pedestals, for one Player. */
export const MAX_LOOT_SPOTS = 4;

/** What a Run's loot is (docs/plans/delver.md, Stage 4). */
export interface DungeonLoot {
  /**
   * Relative weights of what an item is: a Relic (the usual), a Weapon, a Consumable that is no potion, a Potion (a `heal` Consumable: docs/plans/potion-tiers.md) or a Throwable (docs/plans/throwables.md, Stage 5: the
   * Throwing Knives, a Throwing Spear and so on, each kind as likely). Consumable, Potion and Throwable are 0 when the file leaves them out. Not all 0.
   */
  readonly weights: { readonly Relic: number; readonly Weapon: number; readonly Consumable: number; readonly Potion: number; readonly Throwable: number };
  /** Items a wiped Warband of that rank drops for each Player (0 to MAX_LOOT_SPOTS). An elite Warband's carried Relics come on top of its count. */
  readonly drops: { readonly Fight: number; readonly Elite: number; readonly Boss: number };
  /** Pedestals each Player has in a Treasure Hall (1 to MAX_LOOT_SPOTS): they take one of them. */
  readonly pedestals: number;
  /** How good an item is (its Grade, docs/plans/item-grades.md): what its effects scale by, and how drops roll it. */
  readonly grade: GradeTuning;
  /** The chance (whole percent, 0 to 100), on every tier, that a Weapon found has another Special than its kind's, any of data/specials.json but the bare hands' evenly. 0 when the file leaves it out. */
  readonly otherSpecial: number;
  /**
   * The chance (whole percent, 0 to 100) by its rank that a wiped Warband's first drop is the Weapon a rare Soldier of it (a Boss Warband's: its Boss)
   * fought with, its Special and all (docs/plans/delver-troops.md). Absent in Tuning Data: 0.
   */
  readonly ownWeapon: { readonly Fight: number; readonly Elite: number; readonly Boss: number };
}

export interface DungeonTuning {
  /** Seconds every counted Fighter must stand in a Floor's Stairs zone to take them. */
  readonly stairsSeconds: number;
  /** Seconds of fade from taking the Stairs to the next Floor's start. */
  readonly fadeSeconds: number;
  /** A fallen Player's Fighter the Stairs (or a Resurrection Stone) brings back comes back with this share of its max HP. */
  readonly revive: number;
  /** A fallen Fighter a fire brings back comes back with this share of its max HP, and takes no heal at that fire. Left out: `revive`. */
  readonly restRevive: number;
  /** A Player's Fighter at a fire heals this share of its max HP (once a fire). */
  readonly restHeal: number;
  /** Inventory sizes: Weapons held, Relics held and how many of those are equipped. */
  /** Slot counts: the Weapon slots (main and secondary), the Relic slots, the belt's Consumable slots and the bag's. */
  readonly inventory: { readonly weapons: number; readonly relics: number; readonly belt: number; readonly bag: number };
  /** What wiped Warbands drop and Treasure Halls offer. */
  readonly loot: DungeonLoot;
}

function share(obj: Record<string, unknown>, key: string, where: string, min: 'zero' | 'positive'): number {
  const v = min === 'zero' ? nonNegativeNumber(obj, key, where) : positiveNumber(obj, key, where);
  if (v > 1) throw new TuningDataError(`${where}.${key} must be at most 1, got ${v}`);
  return v;
}

function wholeNumber(obj: Record<string, unknown>, key: string, where: string, lo: number, hi: number): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new TuningDataError(`${where}.${key} must be a whole number from ${lo} to ${hi}, got ${JSON.stringify(v)}`);
  return v;
}

/** Validate the raw Dungeon. Accepts its own output. */
export function parseDungeon(raw: unknown): DungeonTuning {
  const d = record(raw, 'dungeon');
  if (d.leftOutWeapons !== undefined) throw new TuningDataError('dungeon.leftOutWeapons is retired: every Weapon is loot (docs/plans/loot-rarity.md)');
  const inv = record(d.inventory, 'dungeon.inventory');
  const loot = record(d.loot, 'dungeon.loot');
  const lootWeights = record(loot.weights, 'dungeon.loot.weights');
  const lootDrops = record(loot.drops, 'dungeon.loot.drops');
  const own = loot.ownWeapon === undefined ? { Fight: 0, Elite: 0, Boss: 0 } : record(loot.ownWeapon, 'dungeon.loot.ownWeapon');
  const weights = {
    Relic: nonNegativeNumber(lootWeights, 'Relic', 'dungeon.loot.weights'),
    Weapon: nonNegativeNumber(lootWeights, 'Weapon', 'dungeon.loot.weights'),
    Consumable: lootWeights.Consumable === undefined ? 0 : nonNegativeNumber(lootWeights, 'Consumable', 'dungeon.loot.weights'),
    Potion: lootWeights.Potion === undefined ? 0 : nonNegativeNumber(lootWeights, 'Potion', 'dungeon.loot.weights'),
    Throwable: lootWeights.Throwable === undefined ? 0 : nonNegativeNumber(lootWeights, 'Throwable', 'dungeon.loot.weights'),
  };
  if (weights.Relic + weights.Weapon + weights.Consumable + weights.Potion + weights.Throwable <= 0) throw new TuningDataError('dungeon.loot.weights must give Relic, Weapon, Consumable, Potion or Throwable a weight above 0');

  return {
    stairsSeconds: positiveNumber(d, 'stairsSeconds', 'dungeon'),
    fadeSeconds: nonNegativeNumber(d, 'fadeSeconds', 'dungeon'),
    revive: share(d, 'revive', 'dungeon', 'positive'),
    restRevive: d.restRevive === undefined ? share(d, 'revive', 'dungeon', 'positive') : share(d, 'restRevive', 'dungeon', 'positive'),
    restHeal: share(d, 'restHeal', 'dungeon', 'zero'),
    inventory: {
      weapons: wholeNumber(inv, 'weapons', 'dungeon.inventory', 1, 99),
      relics: wholeNumber(inv, 'relics', 'dungeon.inventory', 0, 99),
      belt: wholeNumber(inv, 'belt', 'dungeon.inventory', 0, 99),
      bag: wholeNumber(inv, 'bag', 'dungeon.inventory', 0, 99),
    },
    loot: {
      weights,
      drops: {
        Fight: wholeNumber(lootDrops, 'Fight', 'dungeon.loot.drops', 0, MAX_LOOT_SPOTS),
        Elite: wholeNumber(lootDrops, 'Elite', 'dungeon.loot.drops', 0, MAX_LOOT_SPOTS),
        Boss: wholeNumber(lootDrops, 'Boss', 'dungeon.loot.drops', 0, MAX_LOOT_SPOTS),
      },
      pedestals: wholeNumber(loot, 'pedestals', 'dungeon.loot', 1, MAX_LOOT_SPOTS),
      grade: parseGrade(loot.grade, 'dungeon.loot.grade'),
      otherSpecial: loot.otherSpecial === undefined ? 0 : wholeNumber(loot, 'otherSpecial', 'dungeon.loot', 0, 100),
      ownWeapon: {
        Fight: wholeNumber(own, 'Fight', 'dungeon.loot.ownWeapon', 0, 100),
        Elite: wholeNumber(own, 'Elite', 'dungeon.loot.ownWeapon', 0, 100),
        Boss: wholeNumber(own, 'Boss', 'dungeon.loot.ownWeapon', 0, 100),
      },
    },
  };
}
