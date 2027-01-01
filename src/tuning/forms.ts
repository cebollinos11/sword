/**
 * The Forms as Tuning Data (data/forms.json, hashed; docs/plans/forms.md): what a Fighter may be turned into for a while (`src/sim/form.ts`), by name. A
 * Form is a Size and what goes with it, so a new one (a small and quick one, say) is data, and a Consumable that gives it one line more
 * (`transform`, data/consumables.json).
 */
import { parseRelicEffects, type RelicEffects } from './relics';
import { MAX_GIANT, MIN_BODY } from './size';
import { nonEmptyString, positiveNumber, record, TuningDataError } from './validate';

export interface FormTuning {
  /** How many times its own height and thickness its Fighter has (below 1: smaller), held within any body's (`MIN_BODY` to `MAX_GIANT`). */
  readonly scale: number;
  /** The least height it gives, however short its Fighter was: over `MAX_DOOR_SIZE`, it always makes a giant (`isGiant`). Absent: none. */
  readonly minHeight?: number;
  /** How long it takes to grow or shrink into it, and back out again. */
  readonly changeSeconds: number;
  /** What its Fighter's Mods gain while it lasts, in a Relic's vocabulary (`RELIC_EFFECTS`), folded in after everything it holds. */
  readonly effects: RelicEffects;
  /** The Special (data/specials.json) its Fighter has in place of its own while it lasts, Sheathed or not. Absent: it keeps its own. */
  readonly special?: string;
  /** Whether its Fighter may roll, Cartwheel and Backflip (it always may Jump and Duck). */
  readonly evades: boolean;
}

export type FormsTuning = Readonly<Record<string, FormTuning>>;

/** Validate the raw Forms against the Specials' names. Accepts its own output. */
export function parseForms(raw: unknown, specials: readonly string[]): FormsTuning {
  return Object.fromEntries(
    Object.entries(record(raw, 'forms')).map(([name, rawForm]) => {
      const where = `forms.${name}`;
      const f = record(rawForm, where);
      const body = (key: 'scale' | 'minHeight') => {
        const v = positiveNumber(f, key, where);
        if (v < MIN_BODY || v > MAX_GIANT) throw new TuningDataError(`${where}.${key} must be from ${MIN_BODY} to ${MAX_GIANT}, got ${v}`);
        return v;
      };
      const special = f.special === undefined ? undefined : nonEmptyString(f, 'special', where);
      if (special !== undefined && !specials.includes(special)) throw new TuningDataError(`${where}.special: unknown Special "${special}" (have: ${specials.join(', ')})`);
      if (typeof f.evades !== 'boolean') throw new TuningDataError(`${where}.evades must be true or false, got ${JSON.stringify(f.evades)}`);
      const form: FormTuning = {
        scale: body('scale'),
        ...(f.minHeight !== undefined && { minHeight: body('minHeight') }),
        changeSeconds: positiveNumber(f, 'changeSeconds', where),
        effects: parseRelicEffects(f.effects, `${where}.effects`),
        ...(special !== undefined && { special }),
        evades: f.evades,
      };
      return [name, form];
    }),
  );
}
