/**
 * Forms (docs/plans/forms.md; data/forms.json): a Fighter turned into something else for a while, by a potion: a giant now, whatever a data entry says
 * next. This file only reads the one it has (`FighterState.form`); `transform.ts` gives it, steps it and takes it away.
 *
 * While a Form lasts its Fighter has the Form's Size, grown into over `changeSeconds` (a real `FighterState.size`, so all that asks for a giant's
 * size finds one), its `effects` folded into the Mods after everything it holds (`formedMods`), and its `special` in place of its own (`formOn`, read by
 * `specialOf`). The Size it was born with waits in `FormState.base`.
 */
import { clampBody, STANDARD_SIZE, storedSize, type FormTuning, type Size, type TuningData } from '../tuning';
import { secondsToTicks } from './constants';
import { foldMods, type StoredMods } from './mods';
import type { FighterState, FormState } from './state';

type Forms = Pick<TuningData, 'forms'>;

/** The Form of Tuning Data named `name`. Throws on one it lacks. */
export function formByName(tuning: Forms, name: string): FormTuning {
  const form = tuning.forms[name];
  if (!form) throw new Error(`Unknown Form "${name}"`);
  return form;
}

/** The Form `f` has, whose rules it goes by; null for none, and once it is over, while its Fighter still changes back. */
export const formOn = (f: Pick<FighterState, 'form'>, tuning: Forms): FormTuning | null => (f.form && !f.form.over ? formByName(tuning, f.form.name) : null);

/** The Size `f` has without a Form: what a new body of its is made with. */
export const bornSize = (f: Pick<FighterState, 'form' | 'size'>): Size | undefined => (f.form ? f.form.base : f.size);

/** Whether `f` may roll, Cartwheel and Backflip (`FormTuning.evades`). */
export const evades = (f: Pick<FighterState, 'form'>, tuning: Forms): boolean => formOn(f, tuning)?.evades !== false;

/** `mods`, what `f` holds folded, with its Form's effects on top; `mods` itself without one. */
export function formedMods<M extends StoredMods>(mods: M, f: Pick<FighterState, 'form'>, tuning: Forms): M | StoredMods {
  const form = formOn(f, tuning);
  return form ? foldMods([{ effects: mods }, form]) : mods;
}

/** The Size a Fighter born `base` has in `form`, fully grown. */
export function grownSize(base: Size | undefined, { scale, minHeight = 0 }: FormTuning): Size {
  const { height, thick } = base ?? STANDARD_SIZE;
  return clampBody({ height: Math.max(minHeight, height * scale), thick: thick * scale });
}

/** The Size of a Fighter in Form `s` on Tick `tick`, on its way into it, in it or on its way back, as stored; and whether it has got there. */
export function formSize(s: FormState, tick: number, tuning: Forms): { readonly size: Size | undefined; readonly done: boolean } {
  const form = formByName(tuning, s.name);
  const from = s.from ?? STANDARD_SIZE;
  const to = s.over ? (s.base ?? STANDARD_SIZE) : grownSize(s.base, form);
  const part = Math.min(1, Math.max(0, (tick - s.since) / Math.max(1, secondsToTicks(form.changeSeconds))));
  // Slow to begin and to end.
  const eased = part * part * (3 - 2 * part);
  const between = (a: number, b: number) => a + (b - a) * eased;
  return { size: storedSize({ height: between(from.height, to.height), thick: between(from.thick, to.thick) }), done: part === 1 };
}
