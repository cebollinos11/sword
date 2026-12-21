/**
 * Grade as Tuning Data (`dungeon.loot.grade`, docs/plans/item-grades.md): how good a found Weapon, Relic or Throwable is, a whole number from 1
 * (a Consumable and a Key are always Grade 1). For now (Stage 1 of that plan) Grades run 1 to `MAX_GRADE`, as the three Rarities did before them
 * (Common 1, Rare 2, Legendary 3): the multipliers a Relic's or Weapon's effects scale by (`scaleEffects`, `src/sim/mods.ts`), the damage a Weapon's
 * Grade adds to its own Hit, the odds a drop rolls by depth and source, and the Grade a carried Relic drops at.
 */
import { array, record, TuningDataError } from './validate';

/** A Grade: a whole number from 1 (docs/plans/item-grades.md). */
export type Grade = number;

/** The highest Grade an Item reaches for now (Stage 1 of docs/plans/item-grades.md: the old Legendary). Every per-Grade table holds this many. */
export const MAX_GRADE = 3;

/** Whether `g` is a Grade an Item may have: a whole number from 1 to `MAX_GRADE`. */
export const isGrade = (g: unknown): g is Grade => typeof g === 'number' && Number.isInteger(g) && g >= 1 && g <= MAX_GRADE;

export interface GradeTuning {
  /** What a Relic's effects scale by at each Grade (index Grade - 1, `MAX_GRADE` of them): Grade 1's 1 or more, never falling as the Grade rises. */
  readonly multipliers: readonly number[];
  /**
   * What a Weapon's Grade multiplies its own Hit's damage by (`mods.damage`, never a Throwing Dagger's or a Kick's), at each Grade (index Grade - 1):
   * Grade 1's 1 or more, never falling.
   */
  readonly weaponDamage: readonly number[];
  /** Per tier (one row each, `delver.tiers` of them): the weights (whole, >= 0, a row not all 0) of each Grade (1 first, `MAX_GRADE` of them) a drop rolls by. */
  readonly odds: readonly (readonly number[])[];
  /** How many tiers deeper an Elite's drops roll (whole, >= 0): its odds row is the next tier's (the last tier's at most). */
  readonly eliteTierStep: number;
  /** The lowest Grade a Boss's drops roll to. */
  readonly bossMin: Grade;
  /** The lowest Grade a Treasure Hall's pedestal rolls to. */
  readonly pedestalMin: Grade;
  /** Per tier (`delver.tiers` of them): the Grade of the Relic an Elite carries (and drops). */
  readonly carried: readonly Grade[];
  /** How many Grades higher a Boss's carried Relic drops than its tier's `carried` (whole, >= 0, capped at `MAX_GRADE`). */
  readonly bossCarriedStep: number;
  /**
   * The chance, in whole percent (0 to 100), that combining two identical Items into one a Grade higher fails and loses both
   * (`combineItems`, `src/sim/inventory.ts`). Absent in the file: 0, never failing.
   */
  readonly combineFail: number;
  /**
   * The chance, in whole percent (0 to 100), that enchanting a Weapon with a Relic fails and loses both (docs/plans/delver.md, "Enchanting Weapons";
   * `combineItems`). Absent in the file: 0, never failing.
   */
  readonly enchantFail: number;
  /**
   * Per tier (`delver.tiers` of them, the last row reused past them): the chance, in whole percent (0 to 100), that a dropped Weapon comes enchanted with one
   * Relic (`pickItemAt`); a Boss's or a Treasure pedestal's Weapon has twice the chance (at most 100). Absent in the file: none, never.
   */
  readonly enchanted: readonly number[];
}

/** `raw` as a Grade at `where`. */
export function gradeAt(raw: unknown, where: string): Grade {
  if (!isGrade(raw)) throw new TuningDataError(`${where} must be a Grade, a whole number from 1 to ${MAX_GRADE}, got ${JSON.stringify(raw)}`);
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

/** `raw` as one odds row at `where`: `MAX_GRADE` whole weights >= 0 (Grade 1 first), not all 0 (`runPick` draws from their whole sum). */
function oddsRow(raw: unknown, where: string): number[] {
  const row = array(raw, where);
  if (row.length !== MAX_GRADE) throw new TuningDataError(`${where} must be ${MAX_GRADE} weights (one per Grade, 1 first), got ${JSON.stringify(raw)}`);
  const weights = row.map((w, i) => step(w, `${where}[${i}]`));
  if (weights.every((w) => w === 0)) throw new TuningDataError(`${where} must have a weight above 0, got ${JSON.stringify(raw)}`);
  return weights;
}

/** A table of one number per Grade at `where`.`key` (Grade 1 first, `MAX_GRADE` of them): each at least 1, never falling as the Grade rises. */
function risingTable(r: Record<string, unknown>, key: string, where: string): readonly number[] {
  const m = array(r[key], `${where}.${key}`);
  if (m.length !== MAX_GRADE) throw new TuningDataError(`${where}.${key} must be ${MAX_GRADE} numbers (one per Grade, 1 first), got ${JSON.stringify(r[key])}`);
  let previous = 1;
  return m.map((v, i) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TuningDataError(`${where}.${key}[${i}] must be a finite number, got ${JSON.stringify(v)}`);
    if (v < 1) throw new TuningDataError(`${where}.${key}[${i}] (Grade ${i + 1}) must be at least 1, got ${v}`);
    if (v < previous) throw new TuningDataError(`${where}.${key} must not fall as the Grade rises: Grade ${i + 1}'s ${v} is below the Grade before it, ${previous}`);
    return (previous = v);
  });
}

/** Validate the raw Grade tuning at `where`. Accepts its own output. */
export function parseGrade(raw: unknown, where: string): GradeTuning {
  const r = record(raw, where);
  return {
    multipliers: risingTable(r, 'multipliers', where),
    weaponDamage: risingTable(r, 'weaponDamage', where),
    odds: array(r.odds, `${where}.odds`).map((row, i) => oddsRow(row, `${where}.odds[${i}]`)),
    eliteTierStep: step(r.eliteTierStep, `${where}.eliteTierStep`),
    bossMin: gradeAt(r.bossMin, `${where}.bossMin`),
    pedestalMin: gradeAt(r.pedestalMin, `${where}.pedestalMin`),
    carried: array(r.carried, `${where}.carried`).map((c, i) => gradeAt(c, `${where}.carried[${i}]`)),
    bossCarriedStep: step(r.bossCarriedStep, `${where}.bossCarriedStep`),
    combineFail: percent(r.combineFail ?? 0, `${where}.combineFail`),
    enchantFail: percent(r.enchantFail ?? 0, `${where}.enchantFail`),
    enchanted: r.enchanted === undefined ? [] : array(r.enchanted, `${where}.enchanted`).map((c, i) => percent(c, `${where}.enchanted[${i}]`)),
  };
}

/** What the effects of an Item of Grade `g` scale by (`multipliers`). */
export const effectMultiplier = (grade: GradeTuning, g: Grade): number => grade.multipliers[g - 1]!;

/** What a Weapon (or Throwable) of Grade `g` multiplies its own Hit's damage by (`weaponDamage`). */
export const damageMultiplier = (grade: GradeTuning, g: Grade): number => grade.weaponDamage[g - 1]!;

/** How many Relics a Weapon of Grade `g` may hold as enchantments: one per Grade. */
export const enchantCap = (g: Grade): number => g;

/** `g` raised `steps` Grades, capped at `MAX_GRADE`. */
export const raiseGrade = (g: Grade, steps: number): Grade => Math.min(MAX_GRADE, g + steps);

/** `g`, or `min` when `g` is below it. */
export const atLeast = (g: Grade, min: Grade): Grade => Math.max(g, min);

/** The Grade of the Relic an Elite (or, with `boss`, a Boss) of `tier` (1-based) carries and drops. */
export function carriedGrade(grade: GradeTuning, tier: number, boss: boolean): Grade {
  return raiseGrade(grade.carried[tier - 1]!, boss ? grade.bossCarriedStep : 0);
}
