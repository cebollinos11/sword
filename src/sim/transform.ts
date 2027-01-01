/**
 * Giving a Fighter a Form, stepping it and taking it away (`form.ts` says what a Form is). It is no Action: it may begin and end in the middle of any, and a swing under way
 * keeps the Wind-up it began with (`AttackAction.windUp`), so its playhead never jumps.
 *
 * A Form lasts to its Tick (`FormState.until`), counted by the clock: Hit-stop does not stretch it. Then its rules are over at once, and its Fighter changes
 * back to the Size it was born with. Its Size waits while it is frozen by Hit-stop, and while there is no room over its head to grow into (under a doorway's lintel). Another
 * of the same Form begins its time again and never adds to it; another Form takes the place of the one it has, from the Size it has by then. A new body (a new Floor, a revive) has none.
 */
import { secondsToTicks } from './constants';
import { inDuel } from './duel';
import type { Emit } from './events';
import { bornSize, formByName, formedMods, formSize } from './form';
import { headroom } from './ground';
import { holdInventory } from './inventory';
import { isNoMods, NO_MODS, storedMods, swingWindUpOf, type StoredMods } from './mods';
import { switchedOn, withoutSpecial } from './special';
import type { FighterState, FormState } from './state';
import { sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';

/** Whether `f` may take a Form now: not lying down, caught in a Bind or a hold, nor on a hook's rope. */
export const canTransform = (f: Pick<FighterState, 'action' | 'hookedBy'>): boolean => f.hookedBy === undefined && f.action.kind !== 'Knockdown' && f.action.kind !== 'Bind' && f.action.kind !== 'Hold';

/** `f`, which has no inventory, with its own Mods `own` and its Form's (if it has one) folded on top, `own` kept in the Form's state to go back to. */
function remodded(f: FighterState, own: StoredMods | undefined, tuning: TuningData): FighterState {
  const { mods: _was, ...bare } = f;
  const mods = formedMods(own ?? NO_MODS, f, tuning);
  return { ...bare, ...(isNoMods(mods) ? {} : { mods: storedMods(mods) }), ...(f.form && own ? { form: { ...f.form, mods: own } } : {}) };
}

/** `f` with Form state `form` (undefined: none), its Mods folded anew for it, and the swing it is making kept at the Wind-up it began with. */
function withForm(f: FighterState, form: FormState | undefined, tuning: TuningData): FighterState {
  const { form: had, ...rest } = f;
  const changed: FighterState = form ? { ...rest, form } : rest;
  // Its Mods without the Form are its inventory's, folded again, or those it had as it took one (`FormState.mods`).
  const next = f.inventory ? holdInventory(changed, f.inventory, tuning) : remodded(changed, had ? had.mods : f.mods, tuning);
  const windUp = swingWindUpOf(f);
  return next.action.kind === 'Attack' && swingWindUpOf(next) !== windUp ? { ...next, action: { ...next.action, windUp } } : next;
}

/** `f` taking Form `name` for `seconds` on Tick `tick`: it starts to change on the next. Its Poise is whole again. */
export function takeForm(f: FighterState, name: string, seconds: number, tick: number, tuning: TuningData): FighterState {
  formByName(tuning, name);
  const until = tick + secondsToTicks(seconds);
  const had = f.form;
  const { poise: _spent, ...rest } = f;
  if (had && had.name === name && !had.over) return { ...rest, form: { ...had, until } };
  const base = bornSize(f);
  const form: FormState = { name, until, since: tick, ...(base && { base }), ...(f.size && { from: f.size }) };
  const next = withForm(rest, form, tuning);
  // A switch turned on was its own Special's.
  return formByName(tuning, name).special !== undefined && switchedOn(next, tuning) ? withoutSpecial(next) : next;
}

/** One Fighter's Form on Tick `tick`. */
function stepForm(f: FighterState, i: number, tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): FighterState {
  if (!f.form || !inDuel(f) || f.hp <= 0) return f;
  let next = f;
  if (!f.form.over && tick >= f.form.until) {
    const { from: _from, ...form } = f.form;
    next = withForm(f, { ...form, since: tick - 1, ...(f.size && { from: f.size }), over: true }, tuning);
    emit({ type: 'Form', fighter: i, name: form.name, on: false });
  }
  const form = next.form!;
  const { size, done } = formSize(form, tick, tuning);
  const { size: was, ...rest } = next;
  const waits = f.hitStop !== undefined || ((size?.height ?? 1) > (was?.height ?? 1) && !headroom(arena, f.position, f.y, sizedTuning(tuning, size)));
  // Its clock waits with it, unless it is there already (`formSize` would give the same again).
  if (waits) return size?.height === was?.height && size?.thick === was?.thick ? next : { ...next, form: { ...form, since: form.since + 1 } };
  const sized: FighterState = size ? { ...rest, size } : rest;
  if (!form.over || !done) return sized;
  const { form: _over, ...back } = sized;
  return back;
}

/** Every Fighter's Form as Tick `tick` begins: the Size it has this Tick, and those that are over ended (event `Form`). The same Fighters when none has one. */
export const stepForms = (fighters: readonly FighterState[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] =>
  fighters.some((f) => f.form) ? fighters.map((f, i) => stepForm(f, i, tick, arena, tuning, emit)) : fighters;
