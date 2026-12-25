/**
 * Grade as Tuning Data (`dungeon.loot.grade`, docs/plans/item-grades.md): how good a found Weapon, Relic or Throwable is, a whole number from 1 with no
 * upper bound (a Consumable and a Key are always Grade 1). Power grows linearly with it: the multiplier a Relic's or Weapon's effects scale by
 * (`scaleEffects`, `src/sim/mods.ts`) and the damage a Weapon's Grade adds to its own Hit; Grades 1 to 3 are the old Common, Rare and Legendary.
 * Combining two Items of the same name makes one at the higher Grade + 1, if the Player lands every hammer strike in the forge,
 * in a window that shrinks with that Grade (`strike`). A drop rolls a base Grade by
 * its tier plus a weighted bonus (`drop`), with no upper bound: past the tier table the base keeps climbing.
 */
import { pow } from '../math';
import { array, record, TuningDataError } from './validate';

/** A Grade: a whole number from 1, with no upper bound (docs/plans/item-grades.md). */
export type Grade = number;

/** The highest Grade a message may carry (docs/plans/item-grades.md, Stage 2): a sanity cap on the wire only, far above any Grade a Run reaches. */
export const MAX_WIRE_GRADE = 999;

/** Whether `g` is a Grade an Item may have: a whole number from 1. */
export const isGrade = (g: unknown): g is Grade => typeof g === 'number' && Number.isInteger(g) && g >= 1;

/** How hard the forge's hammer strikes are to time (docs/plans/item-grades.md, "Hammer strikes"): a window of `window × shrink ^ (g - 1)` ms (`strikeWindow`). */
export interface StrikeTuning {
  /** The whole window (early and late halves together) at Grade 1, in ms (above 0, at most `MAX_STRIKE_WINDOW`). */
  readonly window: number;
  /** What each Grade multiplies the window by (above 0, at most 1). */
  readonly shrink: number;
}

/** The widest strike window Tuning Data may ask for, in ms: a wider one would open before the forge's quickest ring shows (`STRIKES`, `src/play/forgeShow.ts`). */
export const MAX_STRIKE_WINDOW = 400;

/**
 * How a drop's Grade rolls (docs/plans/item-grades.md, "Drops"): the base Grade of its tier plus a bonus drawn by the tier's weights. Each table is per
 * Dungeon tier (`delver.tiers` long, tier 1 first); past its end (an Elite's tier step past the last tier, say) the base grows by `perTierPast` a tier
 * and the last bonus row is reused, so a deeper drop keeps climbing (`dropBase`, `bonusRow`).
 */
export interface DropTuning {
  /** Per tier: the lowest Grade a plain drop rolls to (a Grade each). */
  readonly base: readonly Grade[];
  /** How much the base grows per tier past the table (whole, >= 0). */
  readonly perTierPast: number;
  /** Per tier: the weights (whole, >= 0, a row not all 0, any length from 1) of +0, +1, +2, … on top of the base. */
  readonly bonus: readonly (readonly number[])[];
}

export interface GradeTuning {
  /** How much a Relic's or a Weapon's effects grow per Grade above 1 (finite, >= 0): they scale by `1 + effectStep × (g - 1)` (`effectMultiplier`). */
  readonly effectStep: number;
  /**
   * How much a Weapon's (or Throwable's) own Hit's damage grows per Grade above 1 (finite, >= 0): `mods.damage` (or `daggerDamage`) is multiplied by
   * `1 + damageStep × (g - 1)` (`damageMultiplier`), never a Kick's.
   */
  readonly damageStep: number;
  /** How a drop's Grade rolls: a base by tier plus a weighted bonus. */
  readonly drop: DropTuning;
  /** How many tiers deeper an Elite's drops roll (whole, >= 0), past the table by its extension rule (`dropTier`). */
  readonly eliteTierStep: number;
  /** A Boss's drop is at least its tier's base + this (whole, >= 0). */
  readonly bossMinBonus: number;
  /** A Treasure Hall's pedestal is at least its tier's base + this (whole, >= 0). */
  readonly pedestalMinBonus: number;
  /** Per tier (`delver.tiers` of them): the Grade of the Relic an Elite carries (and drops); past the table it grows by `drop.perTierPast` a tier. */
  readonly carried: readonly Grade[];
  /** How many Grades higher a Boss's carried Relic drops than its tier's `carried` (whole, >= 0, no cap). */
  readonly bossCarriedStep: number;
  /**
   * How hard the forge's hammer strikes are to time (`strikeWindow`): by the resulting Grade when combining two Items of the same name, by the
   * Weapon's Grade when enchanting one. A strike missed loses both (`combineItems`, `src/sim/inventory.ts`).
   */
  readonly strike: StrikeTuning;
  /**
   * Per tier (`delver.tiers` of them, the last row reused past them): the chance, in whole percent (0 to 100), that a dropped Weapon comes enchanted with one
   * Relic (`pickItemAt`); a Boss's or a Treasure pedestal's Weapon has twice the chance (at most 100). Absent in the file: none, never.
   */
  readonly enchanted: readonly number[];
}

/** `raw` as a Grade at `where`. */
export function gradeAt(raw: unknown, where: string): Grade {
  if (!isGrade(raw)) throw new TuningDataError(`${where} must be a Grade, a whole number from 1, got ${JSON.stringify(raw)}`);
  return raw;
}

/** `raw` as a finite number >= 0 at `where`. */
function gradeStep(raw: unknown, where: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) throw new TuningDataError(`${where} must be a finite number, 0 or more, got ${JSON.stringify(raw)}`);
  return raw;
}

/** `raw` as a whole number >= 0 at `where`. */
function step(raw: unknown, where: string): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) throw new TuningDataError(`${where} must be a whole number, 0 or more, got ${JSON.stringify(raw)}`);
  return raw;
}

/** `raw` as a whole percentage (0 to 100) at `where`. */
function percent(raw: unknown, where: string): number {
  const v = step(raw, where);
  if (v > 100) throw new TuningDataError(`${where} must be at most 100 (a percentage), got ${v}`);
  return v;
}

/** `raw` as one bonus row at `where`: at least one whole weight >= 0 (+0 first), not all 0 (`runPick` draws from their whole sum). */
function bonusRow(raw: unknown, where: string): number[] {
  const row = array(raw, where);
  if (row.length === 0) throw new TuningDataError(`${where} must hold at least one weight (+0 first), got []`);
  const weights = row.map((w, i) => step(w, `${where}[${i}]`));
  if (weights.every((w) => w === 0)) throw new TuningDataError(`${where} must have a weight above 0, got ${JSON.stringify(raw)}`);
  return weights;
}

/** The hammer strikes' tuning at `where`. */
function parseStrike(raw: unknown, where: string): StrikeTuning {
  const r = record(raw, where);
  const { window, shrink } = r;
  if (typeof window !== 'number' || !(window > 0 && window <= MAX_STRIKE_WINDOW)) throw new TuningDataError(`${where}.window must be a number of ms above 0, at most ${MAX_STRIKE_WINDOW}, got ${JSON.stringify(window)}`);
  if (typeof shrink !== 'number' || !(shrink > 0 && shrink <= 1)) throw new TuningDataError(`${where}.shrink must be a number above 0, at most 1, got ${JSON.stringify(shrink)}`);
  return { window, shrink };
}

/** Keys of the Grade tuning that Stage 2 of docs/plans/item-grades.md replaced, and what replaced each. */
const RETIRED: Readonly<Record<string, string>> = {
  multipliers: 'effectStep',
  weaponDamage: 'damageStep',
};

/** Keys of the Grade tuning that the hammer strikes replaced (docs/plans/item-grades.md, "Hammer strikes"): a combine no longer rolls to fail. */
const RETIRED_FAILS = ['combineFail', 'enchantFail', 'failBase', 'failPerGrade', 'failCap', 'enchantFailBase', 'enchantFailPerGrade', 'enchantFailCap'] as const;

/** Keys of the Grade tuning that Stage 4 of docs/plans/item-grades.md replaced, and what replaced each. */
const RETIRED_DROPS: Readonly<Record<string, string>> = {
  odds: 'drop.base and drop.bonus',
  bossMin: 'bossMinBonus',
  pedestalMin: 'pedestalMinBonus',
};

/** The drop table at `where`. */
function parseDrop(raw: unknown, where: string): DropTuning {
  const r = record(raw, where);
  const base = array(r.base, `${where}.base`).map((g, i) => gradeAt(g, `${where}.base[${i}]`));
  const bonus = array(r.bonus, `${where}.bonus`).map((row, i) => bonusRow(row, `${where}.bonus[${i}]`));
  if (base.length === 0) throw new TuningDataError(`${where}.base must hold at least one Grade (one per tier)`);
  if (bonus.length === 0) throw new TuningDataError(`${where}.bonus must hold at least one row (one per tier)`);
  return { base, perTierPast: step(r.perTierPast, `${where}.perTierPast`), bonus };
}

/** Validate the raw Grade tuning at `where`. Accepts its own output. */
export function parseGrade(raw: unknown, where: string): GradeTuning {
  const r = record(raw, where);
  for (const [key, now] of Object.entries(RETIRED)) {
    if (r[key] !== undefined) throw new TuningDataError(`${where}.${key} is retired: Grades are unbounded, use ${now} (docs/plans/item-grades.md, Stage 2)`);
  }
  for (const key of RETIRED_FAILS) {
    if (r[key] !== undefined) throw new TuningDataError(`${where}.${key} is retired: a combine is won by timing, not rolled, use strike (docs/plans/item-grades.md, "Hammer strikes")`);
  }
  for (const [key, now] of Object.entries(RETIRED_DROPS)) {
    if (r[key] !== undefined) throw new TuningDataError(`${where}.${key} is retired: a drop rolls a base Grade by tier plus a bonus, use ${now} (docs/plans/item-grades.md, Stage 4, "Drops")`);
  }
  return {
    effectStep: gradeStep(r.effectStep, `${where}.effectStep`),
    damageStep: gradeStep(r.damageStep, `${where}.damageStep`),
    drop: parseDrop(r.drop, `${where}.drop`),
    eliteTierStep: step(r.eliteTierStep, `${where}.eliteTierStep`),
    bossMinBonus: step(r.bossMinBonus, `${where}.bossMinBonus`),
    pedestalMinBonus: step(r.pedestalMinBonus, `${where}.pedestalMinBonus`),
    carried: array(r.carried, `${where}.carried`).map((c, i) => gradeAt(c, `${where}.carried[${i}]`)),
    bossCarriedStep: step(r.bossCarriedStep, `${where}.bossCarriedStep`),
    strike: parseStrike(r.strike, `${where}.strike`),
    enchanted: r.enchanted === undefined ? [] : array(r.enchanted, `${where}.enchanted`).map((c, i) => percent(c, `${where}.enchanted[${i}]`)),
  };
}

/** What the effects of an Item of Grade `g` scale by: `1 + effectStep × (g - 1)`, exactly 1 at Grade 1. */
export const effectMultiplier = (grade: Pick<GradeTuning, 'effectStep'>, g: Grade): number => 1 + grade.effectStep * (g - 1);

/** What a Weapon (or Throwable) of Grade `g` multiplies its own Hit's damage by: `1 + damageStep × (g - 1)`, exactly 1 at Grade 1. */
export const damageMultiplier = (grade: Pick<GradeTuning, 'damageStep'>, g: Grade): number => 1 + grade.damageStep * (g - 1);

/** The whole window of a hammer strike at Grade `g`, in whole ms: `window × shrink ^ (g - 1)`, with no lower limit but 1. */
export const strikeWindow = (strike: StrikeTuning, g: Grade): number => Math.max(1, Math.round(strike.window * pow(strike.shrink, g - 1)));

/** How many Relics a Weapon of Grade `g` may hold as enchantments: one per Grade, with no cap. */
export const enchantCap = (g: Grade): number => g;

/** The Grade two Items of the same name at Grades `a` and `b` combine into: the higher one plus 1, with no cap. */
export const combinedGrade = (a: Grade, b: Grade): Grade => Math.max(a, b) + 1;

/** `g`, or `min` when `g` is below it. */
export const atLeast = (g: Grade, min: Grade): Grade => Math.max(g, min);

/** Per-tier Grade table `table` at `tier` (1-based): its entry, or past its end the last entry + `perTierPast` per tier beyond it. */
export function pastTable(table: readonly Grade[], perTierPast: number, tier: number): Grade {
  const last = table.length;
  return tier <= last ? table[tier - 1]! : table[last - 1]! + perTierPast * (tier - last);
}

/** The base Grade of a plain drop at `tier` (1-based): `drop.base`, past the table growing by `drop.perTierPast` a tier. */
export const dropBase = (grade: Pick<GradeTuning, 'drop'>, tier: number): Grade => pastTable(grade.drop.base, grade.drop.perTierPast, tier);

/** The bonus weights (+0 first) of a drop at `tier` (1-based): `drop.bonus`'s row, the last past the table. */
export const dropBonusRow = (grade: Pick<GradeTuning, 'drop'>, tier: number): readonly number[] => grade.drop.bonus[Math.min(grade.drop.bonus.length, tier) - 1]!;

/** The Grade of the Relic an Elite (or, with `boss`, a Boss) of `tier` (1-based) carries and drops: `carried` (past the table by `drop.perTierPast`), a Boss's `bossCarriedStep` higher. */
export function carriedGrade(grade: GradeTuning, tier: number, boss: boolean): Grade {
  return pastTable(grade.carried, grade.drop.perTierPast, tier) + (boss ? grade.bossCarriedStep : 0);
}
