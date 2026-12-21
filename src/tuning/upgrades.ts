/**
 * XP and the Upgrades as Tuning Data (data/upgrades.json, hashed; docs/plans/delver-xp.md). `xp` is what a kill earns the party: its rank's
 * `kill` times its Floor tier's `tier` factor. Each Upgrade raises an Inventory slot size (`slot`) or adds a Relic effect (`effect`) per rank,
 * one rank per entry of `costs` (its XP price), so a new Upgrade of a known effect is data, not code.
 */
import { PACE_MODS, RELIC_COUNTS, RELIC_EFFECTS, RELIC_GOOD_LOW, type RelicEffect } from './relics';
import { array, nonEmptyString, record, TuningDataError } from './validate';

/** The ranks a kill earns by (docs/plans/delver-xp.md, How it works 2): a plain Warband's Soldier, an elite's (or a Boss escort's), the Boss. */
export const XP_RANKS = ['Plain', 'Elite', 'Boss'] as const;
export type XpRank = (typeof XP_RANKS)[number];

/** The Inventory slot sizes an Upgrade may raise (never `weapons`). */
export const UPGRADE_SLOTS = ['relics', 'bag'] as const;
export type UpgradeSlot = (typeof UPGRADE_SLOTS)[number];

export interface XpTuning {
  /** XP a kill of each rank earns the party, on a tier-1 Floor (whole, >= 0). */
  readonly kill: Readonly<Record<XpRank, number>>;
  /** Per tier (`delver.tiers` entries, above 0): the factor a kill's XP is multiplied by on that tier's Floors. */
  readonly tier: readonly number[];
  /**
   * XP a Player gets back for destroying an item of each Grade (index Grade - 1, at least one; whole, >= 0). Grades are unbounded: past the table, the
   * last value is reused (`destroyXp`), so a combine never makes XP out of nothing.
   */
  readonly destroy: readonly number[];
}

/** The XP destroying an item of Grade `g` gives back: `destroy[g - 1]`, the last entry past the table's end. */
export const destroyXp = (xp: Pick<XpTuning, 'destroy'>, g: number): number => xp.destroy[Math.min(g, xp.destroy.length) - 1]!;

/** One Upgrade: exactly one of `slot` and `effect`. Its max rank is `costs.length`. */
export interface UpgradeTuning {
  /** Its name, unique among the Upgrades. */
  readonly name: string;
  readonly slot?: UpgradeSlot;
  readonly effect?: RelicEffect;
  /** What one rank adds: slots, or the effect's amount (a multiplier's share: 0.1 is +10%, or -10% for a good-below-1 factor). */
  readonly perRank: number;
  /** Each rank's XP price, whole, above 0 and strictly rising. */
  readonly costs: readonly number[];
}

export interface UpgradesTuning {
  readonly xp: XpTuning;
  /** In file order: an Inventory's `upgrades` ranks are by this index. */
  readonly upgrades: readonly UpgradeTuning[];
}

const wholeAbove0 = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** Validate the raw XP and Upgrades for a Run of `tiers` tiers. Accepts its own output. */
export function parseUpgrades(raw: unknown, tiers: number): UpgradesTuning {
  const root = record(raw, 'upgrades');
  const x = record(root.xp, 'upgrades.xp');
  const k = record(x.kill, 'upgrades.xp.kill');
  const kill = Object.fromEntries(
    XP_RANKS.map((rank) => {
      const v = k[rank];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new TuningDataError(`upgrades.xp.kill.${rank} must be a whole number >= 0, got ${JSON.stringify(v)}`);
      return [rank, v];
    }),
  ) as Record<XpRank, number>;
  const tier = array(x.tier, 'upgrades.xp.tier').map((v, n) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new TuningDataError(`upgrades.xp.tier[${n}] must be a number above 0, got ${JSON.stringify(v)}`);
    return v;
  });
  if (tier.length !== tiers) throw new TuningDataError(`upgrades.xp.tier must have one factor per tier (${tiers}), got ${tier.length}`);

  const destroy = array(x.destroy, 'upgrades.xp.destroy').map((v, n) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new TuningDataError(`upgrades.xp.destroy[${n}] must be a whole number >= 0, got ${JSON.stringify(v)}`);
    return v;
  });
  if (destroy.length === 0) throw new TuningDataError('upgrades.xp.destroy must have at least one value (Grade 1 first, the last reused past the end)');

  const names = new Set<string>();
  const upgrades = array(root.upgrades, 'upgrades.upgrades').map((rawUp, n): UpgradeTuning => {
    const where = `upgrades.upgrades[${n}]`;
    const u = record(rawUp, where);
    const name = nonEmptyString(u, 'name', where);
    if (names.has(name)) throw new TuningDataError(`${where}.name: duplicate Upgrade "${name}"`);
    names.add(name);
    const costs = array(u.costs, `${where}.costs`).map((c, r) => {
      if (!wholeAbove0(c)) throw new TuningDataError(`${where}.costs[${r}] must be a whole number above 0, got ${JSON.stringify(c)}`);
      return c;
    });
    if (costs.length === 0) throw new TuningDataError(`${where}.costs must list at least one rank`);
    costs.forEach((c, r) => {
      if (r > 0 && c <= costs[r - 1]!) throw new TuningDataError(`${where}.costs must strictly rise, got ${JSON.stringify(costs)}`);
    });
    const perRank = u.perRank;
    if (typeof perRank !== 'number' || !Number.isFinite(perRank) || perRank <= 0) throw new TuningDataError(`${where}.perRank must be a number above 0, got ${JSON.stringify(perRank)}`);
    if ((u.slot === undefined) === (u.effect === undefined)) throw new TuningDataError(`${where} must have exactly one of slot and effect`);
    if (u.slot !== undefined) {
      if (u.slot === 'weapons') throw new TuningDataError(`${where}.slot: no Upgrade changes the Weapon slots`);
      if (!(UPGRADE_SLOTS as readonly unknown[]).includes(u.slot)) throw new TuningDataError(`${where}.slot must be one of ${UPGRADE_SLOTS.join(', ')}, got ${JSON.stringify(u.slot)}`);
      if (!Number.isInteger(perRank)) throw new TuningDataError(`${where}.perRank must be a whole number of slots, got ${perRank}`);
      return { name, slot: u.slot as UpgradeSlot, perRank, costs };
    }
    const effect = u.effect;
    if (typeof effect !== 'string' || !(RELIC_EFFECTS as readonly string[]).includes(effect)) throw new TuningDataError(`${where}.effect must be one of ${RELIC_EFFECTS.join(', ')}, got ${JSON.stringify(effect)}`);
    if ((PACE_MODS as readonly string[]).includes(effect)) throw new TuningDataError(`${where}.effect: "${effect}" changes a Fighter's pace, which no Upgrade may`);
    if ((RELIC_COUNTS as readonly string[]).includes(effect) && !Number.isInteger(perRank)) throw new TuningDataError(`${where}.perRank must be a whole number for "${effect}", got ${perRank}`);
    if ((RELIC_GOOD_LOW as readonly string[]).includes(effect)) {
      let last = 1;
      for (let r = 0; r < costs.length; r++) last *= 1 - perRank;
      if (last <= 0) throw new TuningDataError(`${where}: "${effect}" at its last rank is ${last}, which must stay above 0`);
    }
    if (effect === 'healOnClear' && perRank * costs.length > 1) throw new TuningDataError(`${where}: "healOnClear" at its last rank must be at most 1`);
    return { name, effect: effect as RelicEffect, perRank, costs };
  });
  return { xp: { kill, tier, destroy }, upgrades };
}

/** XP and Upgrades when Tuning Data has none: kills earn nothing and nothing is for sale. */
export const noUpgrades = (tiers: number): UpgradesTuning => ({ xp: { kill: { Plain: 0, Elite: 0, Boss: 0 }, tier: new Array<number>(tiers).fill(1), destroy: [0] }, upgrades: [] });
