/**
 * Which Special a Fighter has (docs/plans/specials.md): the one question (`specialOf`) the Special button, Rage, the Rage bar and the AI all ask, so
 * none asks for a Weapon by name. And the Special it has switched on (`FighterState.special`), by name.
 */
import { specialByName, weaponByName, type EffectSpecial, type PrimedSpecial, type SpecialKind, type SpecialTuning, type TuningData, type WaveSpecial } from '../tuning';
import type { FighterState } from './state';

type SpecialsData = Pick<TuningData, 'weapons' | 'specials'>;

/** The Special of `f`'s Weapon, in its hand or not; null when it has none. */
export function weaponSpecial(f: Pick<FighterState, 'weapon'>, tuning: SpecialsData): SpecialTuning | null {
  const { special } = weaponByName(tuning, f.weapon);
  return special === undefined ? null : specialByName(tuning, special);
}

/**
 * The Special `f` has now, or null for none: its Weapon's, or with no Weapon in hand (Sheathed, which a Weaponless or Disarmed Fighter always is)
 * the bare hands' (`specials.unarmed`). While the Tuning Data names none for bare hands, its Weapon's counts on: the Fighter cannot start one that
 * needs the Weapon, but its Rage is saved for it and shown by it.
 */
export function specialOf(f: Pick<FighterState, 'weapon' | 'sheathed'>, tuning: SpecialsData): SpecialTuning | null {
  const { unarmed } = tuning.specials;
  return f.sheathed && unarmed !== undefined ? specialByName(tuning, unarmed) : weaponSpecial(f, tuning);
}

/** Whether `f` has a Special of `kind` switched on (`FighterState.special`). */
export const specialOn = (f: Pick<FighterState, 'special'>, kind: SpecialKind, tuning: Pick<TuningData, 'specials'>): boolean =>
  f.special !== undefined && tuning.specials.specials[f.special.name]?.kind === kind;

/** Whether a Special of `kind` is a switch, that the button turns on and off and that waits, free, for what it is about (`primed.ts`). */
export const isSwitch = (kind: SpecialKind): kind is 'primed' | 'wave' => kind === 'primed' || kind === 'wave';

/** The switch `f` has on (null: none). */
export function switchedOn(f: Pick<FighterState, 'special'>, tuning: Pick<TuningData, 'specials'>): PrimedSpecial | WaveSpecial | null {
  const special = f.special && tuning.specials.specials[f.special.name];
  return special && isSwitch(special.kind) ? (special as PrimedSpecial | WaveSpecial) : null;
}

/** The effect `f` has running, whose flags the rules read (null: none). */
export function effectOn(f: Pick<FighterState, 'special'>, tuning: Pick<TuningData, 'specials'>): EffectSpecial | null {
  const special = f.special && tuning.specials.specials[f.special.name];
  return special?.kind === 'effect' ? special : null;
}

/** `f` with its Special switched off. */
export function withoutSpecial(f: FighterState): FighterState {
  if (f.special === undefined) return f;
  const { special: _off, ...rest } = f;
  return rest;
}
