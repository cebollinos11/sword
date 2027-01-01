/**
 * The Consumables as Tuning Data (data/consumables.json, hashed; docs/plans/delver.md, Stage 10): items a Player picks up into a Relic slot and
 * uses from the inventory screen or a belt key. Each is a name, an icon id and one effect from a fixed vocabulary the Simulation
 * implements (`useConsumables`, `src/sim/delverRun.ts`), so a new Consumable of a known effect is data, not code. A Consumable has a Grade
 * like any other Item (docs/plans/potion-tiers.md).
 */
import { array, nonEmptyString, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

/**
 * What a Consumable does when used: `heal` gives its user the HP it is missing, up to `hpPerGrade` × its Grade (the rest stays in the slot), `revealFloor`
 * reveals every Hall and Passage of the Floor (for the party), `reviveFallen` brings every fallen ally back round its user, as a fire does, `transform`
 * turns its user into `form` for `seconds` (`src/sim/form.ts`).
 */
export const CONSUMABLE_EFFECTS = ['heal', 'revealFloor', 'reviveFallen', 'transform'] as const;
export type ConsumableEffect = (typeof CONSUMABLE_EFFECTS)[number];

export interface ConsumableTuning {
  /** Its name, unique among the Consumables and the Relics (a Relic slot holds names of either). */
  readonly name: string;
  /** An icon id the presentation draws it with. Render-only, never read by the Simulation. */
  readonly icon: string;
  readonly effect: ConsumableEffect;
  /** A `heal` Consumable's HP per Grade: a Grade `g` one holds `hpPerGrade × g` HP when full. Absent for every other effect. */
  readonly hpPerGrade?: number;
  /** A `transform` Consumable's Form (data/forms.json), how long a Grade 1 one lasts, and how much longer each Grade over it does. Absent for every other effect. */
  readonly form?: string;
  readonly seconds?: number;
  readonly secondsPerGrade?: number;
  /** How often loot is this one, against the others of its kind of loot (1 when absent). */
  readonly lootWeight?: number;
}

/** The fields only one effect has: anywhere else they are refused. */
const ONLY: readonly (readonly [keyof ConsumableTuning, ConsumableEffect])[] = [
  ['hpPerGrade', 'heal'],
  ['form', 'transform'],
  ['seconds', 'transform'],
  ['secondsPerGrade', 'transform'],
];

/** Validate the raw Consumables against the Relics' and the Forms' names. Accepts its own output. */
export function parseConsumables(raw: unknown, relics: readonly string[] = [], forms: readonly string[] = []): readonly ConsumableTuning[] {
  const names = new Set<string>();
  return array(raw, 'consumables').map((rawItem, n): ConsumableTuning => {
    const where = `consumables[${n}]`;
    const c = record(rawItem, where);
    const name = nonEmptyString(c, 'name', where);
    if (names.has(name)) throw new TuningDataError(`${where}.name: duplicate Consumable "${name}"`);
    if (relics.includes(name)) throw new TuningDataError(`${where}.name: "${name}" is a Relic's name too`);
    names.add(name);
    const icon = nonEmptyString(c, 'icon', where);
    const effect = c.effect;
    if (typeof effect !== 'string' || !(CONSUMABLE_EFFECTS as readonly string[]).includes(effect))
      throw new TuningDataError(`${where}.effect must be one of ${CONSUMABLE_EFFECTS.join(', ')}, got ${JSON.stringify(effect)}`);
    for (const [key, of] of ONLY) if (effect !== of && c[key] !== undefined) throw new TuningDataError(`${where}.${key} is only for a "${of}" effect`);
    const base = { name, icon, effect: effect as ConsumableEffect, ...(c.lootWeight !== undefined && { lootWeight: positiveNumber(c, 'lootWeight', where) }) };
    if (effect === 'transform') {
      const form = nonEmptyString(c, 'form', where);
      if (!forms.includes(form)) throw new TuningDataError(`${where}.form: unknown Form "${form}" (have: ${forms.join(', ')})`);
      return { ...base, form, seconds: positiveNumber(c, 'seconds', where), secondsPerGrade: nonNegativeNumber(c, 'secondsPerGrade', where) };
    }
    if (effect !== 'heal') return base;
    const hpPerGrade = c.hpPerGrade;
    if (typeof hpPerGrade !== 'number' || !Number.isInteger(hpPerGrade) || hpPerGrade < 1)
      throw new TuningDataError(`${where}.hpPerGrade must be a whole number of HP above 0 for a "heal" effect, got ${JSON.stringify(hpPerGrade)}`);
    return { ...base, hpPerGrade };
  });
}
