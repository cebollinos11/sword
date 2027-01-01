/**
 * Which Special a Fighter has (docs/plans/specials.md): the one question (`specialOf`) the Special button, Rage, the Rage bar and the AI all ask, so
 * none asks for a Weapon by name. And the Special it has switched on (`FighterState.special`), by name.
 */
import { specialByName, weaponByName, type EffectSpecial, type PrimedSpecial, type SpecialKind, type SpecialTuning, type TuningData } from '../tuning';
import { formOn } from './form';
import { specialPowerOf } from './mods';
import type { FighterState } from './state';

export type SpecialsData = Pick<TuningData, 'weapons' | 'specials' | 'forms'>;

/** The Special of `f`'s Weapon, in its hand or not: its own (`FighterState.weaponSpecial`), else its kind's; null when it has none. */
export function weaponSpecial(f: Pick<FighterState, 'weapon' | 'weaponSpecial'>, tuning: SpecialsData): SpecialTuning | null {
  const special = f.weaponSpecial ?? weaponByName(tuning, f.weapon).special;
  return special === undefined ? null : specialByName(tuning, special);
}

/**
 * The Special `f` has now, or null for none: its Form's (`form.ts`), when that has one; else its Weapon's, or with no Weapon in hand (Sheathed, which a Weaponless or Disarmed Fighter always is)
 * the bare hands' (`specials.unarmed`). While the Tuning Data names none for bare hands, its Weapon's counts on: the Fighter cannot start one that
 * needs the Weapon, but its Rage is saved for it and shown by it.
 */
export function specialOf(f: Pick<FighterState, 'weapon' | 'weaponSpecial' | 'sheathed' | 'form'>, tuning: SpecialsData): SpecialTuning | null {
  const { unarmed } = tuning.specials;
  const formed = formOn(f, tuning)?.special;
  if (formed !== undefined) return specialByName(tuning, formed);
  return f.sheathed && unarmed !== undefined ? specialByName(tuning, unarmed) : weaponSpecial(f, tuning);
}

/** `f` whose Weapon has the Special `name` in place of its kind's; undefined, or its kind's own: as any Weapon of its kind. */
export function withWeaponSpecial(f: FighterState, name: string | undefined, tuning: SpecialsData): FighterState {
  const own = name === weaponByName(tuning, f.weapon).special ? undefined : name;
  if (own === f.weaponSpecial) return f;
  const { weaponSpecial: _old, ...rest } = f;
  return own === undefined ? rest : { ...rest, weaponSpecial: specialByName(tuning, own).name };
}

/** Whether `f` has a Special of `kind` switched on (`FighterState.special`). */
export const specialOn = (f: Pick<FighterState, 'special'>, kind: SpecialKind, tuning: Pick<TuningData, 'specials'>): boolean =>
  f.special !== undefined && tuning.specials.specials[f.special.name]?.kind === kind;

/**
 * Whether `f` has a Primed Blade on that catches the next enemy blade it meets either way, Blocked by hand or not, and also one that Blocks its own Attack:
 * a Player's (one with a Rage meter). An AI's catches only what it Blocks itself (docs/plans/primed-blade.md).
 */
export const primesEitherWay = (f: Pick<FighterState, 'special' | 'rage'>, tuning: Pick<TuningData, 'specials'>): boolean => f.rage !== undefined && specialOn(f, 'primed', tuning);

/** Whether a Special of `kind` is a switch, that the button turns on and off and that waits, free, for what it is about (`primed.ts`). */
export const isSwitch = (kind: SpecialKind): kind is 'primed' => kind === 'primed';

/** The switch `f` has on (null: none). */
export function switchedOn(f: Pick<FighterState, 'special'>, tuning: Pick<TuningData, 'specials'>): PrimedSpecial | null {
  const special = f.special && tuning.specials.specials[f.special.name];
  return special?.kind === 'primed' ? special : null;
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

/** The share of its damage a Special of `f`'s does: all of a Player's, `specials.aiDamage` of an AI's (one without a Rage meter), a party's AI too; times its `specialPower` Mod. */
export const specialShare = (f: Pick<FighterState, 'rage' | 'mods'>, tuning: Pick<TuningData, 'specials'>): number => (f.rage === undefined ? (tuning.specials.aiDamage ?? 1) : 1) * specialPowerOf(f);

/** How long `effect` lasts on `f`: its `seconds` on a Player, `specials.aiSeconds` of them on an AI (one without a Rage meter); times its `specialPower` Mod. */
export const effectSeconds = (f: Pick<FighterState, 'rage' | 'mods'>, effect: Pick<EffectSpecial, 'seconds'>, tuning: Pick<TuningData, 'specials'>): number => effect.seconds * (f.rage === undefined ? (tuning.specials.aiSeconds ?? 1) : 1) * specialPowerOf(f);
