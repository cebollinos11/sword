/**
 * The Consumables as Tuning Data (data/consumables.json, hashed; docs/plans/delver.md, Stage 10): items a Player picks up into a Relic slot and
 * uses from the inventory screen or a belt key. Each is a name, an icon id and one effect from a fixed vocabulary the Simulation
 * implements (`useConsumables`, `src/sim/delverRun.ts`), so a new Consumable of a known effect is data, not code. A Consumable has a Grade
 * like any other Item (docs/plans/potion-tiers.md).
 */
import { array, nonEmptyString, record, TuningDataError } from './validate';

/**
 * What a Consumable does when used: `heal` gives its user the HP it is missing, up to `hpPerGrade` × its Grade (the rest stays in the slot), `revealFloor`
 * reveals every Hall and Passage of the Floor (for the party), `reviveFallen` brings every fallen ally back round its user, as a fire does.
 */
export const CONSUMABLE_EFFECTS = ['heal', 'revealFloor', 'reviveFallen'] as const;
export type ConsumableEffect = (typeof CONSUMABLE_EFFECTS)[number];

export interface ConsumableTuning {
  /** Its name, unique among the Consumables and the Relics (a Relic slot holds names of either). */
  readonly name: string;
  /** An icon id the presentation draws it with. Render-only, never read by the Simulation. */
  readonly icon: string;
  readonly effect: ConsumableEffect;
  /** A `heal` Consumable's HP per Grade: a Grade `g` one holds `hpPerGrade × g` HP when full. Absent for every other effect. */
  readonly hpPerGrade?: number;
}

/** Validate the raw Consumables against the Relics' names. Accepts its own output. */
export function parseConsumables(raw: unknown, relics: readonly string[] = []): readonly ConsumableTuning[] {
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
    if (effect !== 'heal') {
      if (c.hpPerGrade !== undefined) throw new TuningDataError(`${where}.hpPerGrade is only for a "heal" effect`);
      return { name, icon, effect: effect as ConsumableEffect };
    }
    const hpPerGrade = c.hpPerGrade;
    if (typeof hpPerGrade !== 'number' || !Number.isInteger(hpPerGrade) || hpPerGrade < 1)
      throw new TuningDataError(`${where}.hpPerGrade must be a whole number of HP above 0 for a "heal" effect, got ${JSON.stringify(hpPerGrade)}`);
    return { name, icon, effect: 'heal', hpPerGrade };
  });
}
