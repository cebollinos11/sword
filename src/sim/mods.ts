/**
 * A Fighter's Mods: its equipped Relics, and a Player's wielded Weapon's effects (docs/plans/loot-rarity.md), folded into one record (docs/plans/dungeon.md). Every place that reads one of
 * these numbers (a Hit, a Throwing Knife, a Kick, a Block Impact, max HP, heals) reads the Fighter's own `mods`.
 */
import * as DMath from '../detMath';
import { pow } from '../math';
import { isGiant, sizedTuning, throwableTuning, THROWING_KNIVES, type TuningData } from '../tuning';
import { PACE_MODS, RELIC_ADDITIONS, RELIC_COUNTS, RELIC_EFFECTS, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, SCALED_LIMITS, SPARSE_MODS, type RelicEffect, type RelicEffects } from '../tuning/relics';
import type { FighterState } from './state';
import { paceTuning, windUpTuning } from './tempo';

/*
 * Rounding rule, for every place that reads a Mod: none. HP and damage are real numbers already (a Hit's damage is a product of
 * floats, and the HUD rounds only to display: `hpText`), so a Mod multiplies or adds straight through and nothing is rounded,
 * floored or ceiled on the way. The order is fixed, left to right, so every peer gets the same bits: a blade Hit is
 * `hitDamage × attacker.damage × (Heavy Blows: attacker.heavyDamage) × defender.damageTaken`, a dagger Hit
 * `dagger.damage × zone × thrower.daggerDamage × defender.damageTaken`, a Kick's Knockdown `knockdownDamage × kicker.kickDamage ×
 * defender.damageTaken`, max HP `base × (1 + maxHp)`, the Rage a Tick's deeds earn `earned × rageGain` (`stepRage`), a Special's own
 * damage and an effect's seconds `× specialPower` (`specialShare`, `effectSeconds`). Counts
 * (`daggers`) are whole because the Relic parser only lets a whole number in. Fall damage, Lava and Water are not Hits: no Mod
 * touches them. A blow that would knock a Fighter down does so only with its `knockdownTaken` chance (`knockdownTakenOf`, rolled in `combat.ts`). A Shove's damage is `shoveDamage × kicker.kickDamage × defender.damageTaken`. A Kick's push (its Slide's length, Shove or
 * Knockdown, over the same Ticks) is `kick.*Slide × kicker.kickPush`; a Chain Knockdown's is not.
 */

/** One number per Relic effect: a multiplier is 1 when unchanged, an addition 0. */
export type Mods = Readonly<Record<RelicEffect, number>>;

/** A pace Mod (`PACE_MODS`): `walkSpeed` or `windUp`. */
export type PaceMod = (typeof PACE_MODS)[number];

/** A sparse Mod (`SPARSE_MODS`): a pace Mod, `kickPush`, `knockdownTaken`, `rageGain`, `specialPower` or `poise`. */
export type SparseMod = (typeof SPARSE_MODS)[number];

/**
 * Mods as a Fighter, a Duel Troop and the wire store them: every Mod but the sparse Mods, and each sparse Mod only while it is not its
 * `NO_MODS` value (a pace Mod, `kickPush`, `knockdownTaken`, `rageGain` and `specialPower` 1, `poise` 0: `storedMods`). So a Fighter with Relics (or a Troop with `damage` 0.6) stores, hashes
 * and sends exactly the record it did before the sparse Mods existed. Read a pace Mod with `walkSpeedOf` or `windUpOf`, `kickPush` with
 * `kickPushOf`, `rageGain` with `rageGainOf`, `specialPower` with `specialPowerOf`, `poise` with `poiseOf`.
 */
export type StoredMods = Readonly<Omit<Mods, SparseMod> & Partial<Pick<Mods, SparseMod>>>;

/** `mods` as stored: each sparse Mod at its `NO_MODS` value left out (a new object). */
export function storedMods(mods: StoredMods): StoredMods {
  const out: Record<string, number> = { ...mods };
  for (const key of SPARSE_MODS) if (out[key] === undefined || out[key] === NO_MODS[key]) delete out[key];
  return out as unknown as StoredMods;
}

/** The identity: no Relics. */
export const NO_MODS: Mods = Object.freeze({
  damage: 1,
  heavyDamage: 1,
  damageTaken: 1,
  blockImpactTaken: 1,
  knockdownTaken: 1,
  daggerDamage: 1,
  kickDamage: 1,
  kickPush: 1,
  walkSpeed: 1,
  windUp: 1,
  rageGain: 1,
  specialPower: 1,
  maxHp: 0,
  daggers: 0,
  healOnKill: 0,
  poise: 0,
});

/** Fold Relics into Mods: multipliers multiply, additions add; a Relic listed twice counts twice. Pure. */
export function foldMods(relics: readonly { readonly effects: RelicEffects }[]): Mods {
  const mods: Record<RelicEffect, number> = { ...NO_MODS };
  for (const relic of relics) {
    for (const key of RELIC_MULTIPLIERS) mods[key] *= relic.effects[key] ?? 1;
    for (const key of RELIC_ADDITIONS) mods[key] += relic.effects[key] ?? 0;
  }
  return mods;
}

/**
 * `effects` scaled by a Grade's multiplier `m` (`effectMultiplier`, `m >= 1`), a new object with the same keys. A multiplier good above 1 (`f > 1`)
 * becomes `1 + (f - 1) × m`; one good below 1 (`RELIC_GOOD_LOW`, `f < 1`, a chance among them) `f^m`, geometric, so it falls toward 0 but never
 * reaches it however high the Grade (docs/plans/item-grades.md, Stage 2); a share (`a > 0`) `a × m`; a count (`RELIC_COUNTS`, `a > 0`)
 * `Math.round(a × m)`, so it stays whole (a half rounds up). Then each is held within its `SCALED_LIMITS` (never past the data's own value), or past a `knee` grows only logarithmically. A downside
 * (a multiplier on the wrong side of 1) and a factor of 1 stay. At `m = 1` the values come back bit-for-bit, so a Grade 1 item folds exactly as an
 * unscaled Relic. Pure.
 */
export function scaleEffects(effects: RelicEffects, m: number): RelicEffects {
  if (m === 1) return { ...effects };
  const scaled: Partial<Record<RelicEffect, number>> = {};
  for (const key of RELIC_EFFECTS) {
    const v = effects[key];
    if (v === undefined) continue;
    let s: number;
    if ((RELIC_MULTIPLIERS as readonly string[]).includes(key)) {
      const low = (RELIC_GOOD_LOW as readonly string[]).includes(key);
      s = low ? (v < 1 ? pow(v, m) : v) : v > 1 ? 1 + (v - 1) * m : v;
    } else if ((RELIC_COUNTS as readonly string[]).includes(key)) s = v > 0 ? Math.round(v * m) : v;
    else s = v > 0 ? v * m : v;
    const limit = SCALED_LIMITS[key];
    if (limit?.knee !== undefined) {
      const knee = Math.max(v, limit.knee);
      if (s > knee) s = knee + DMath.log1p(s - knee);
    }
    if (limit?.max !== undefined) s = Math.min(s, Math.max(v, limit.max));
    if (limit?.min !== undefined) s = Math.max(s, Math.min(v, limit.min));
    scaled[key] = s;
  }
  return scaled;
}

/** Every Mods key (the Relic vocabulary), for a hash or a message validator. */
export const MODS_KEYS: readonly RelicEffect[] = RELIC_EFFECTS;

/** A Fighter's Mods: its own `mods`, which is absent (never stored) while they are `NO_MODS`, so a Fighter without Relics hashes as it always did. Its pace Mods are read with `walkSpeedOf` and `windUpOf`. */
export const modsOf = (f: Pick<FighterState, 'mods'>): StoredMods => f.mods ?? NO_MODS;

/**
 * How many Throwables a Fighter holds at most, and starts a Duel with: its Throwable's `count` (the Throwing Knives' `dagger.count`) and its
 * `mods.daggers` (Bandolier: one more of whatever it carries); a giant, `giant.moreThrowables` more (not one only made a giant by its Form). A shield-bearer carries them too, though it Throws only while Sheathed (`canThrow`).
 */
export const daggerCapacity = (tuning: Pick<TuningData, 'dagger' | 'throwables' | 'giant'>, f: Pick<FighterState, 'mods' | 'throwable' | 'size' | 'form'>): number =>
  throwableTuning(tuning, f.throwable).count + modsOf(f).daggers + (isGiant(f.size) && !f.form ? tuning.giant.moreThrowables : 0);

/**
 * `f` carrying Throwable `kind` (a name of Tuning Data's; the Throwing Knives leave `throwable` absent), with a full count of it
 * (`daggerCapacity`). For a Fighter made for a Duel or a Floor; a Run's swap keeps the count left instead (docs/plans/throwables.md).
 */
export function withThrowable(f: FighterState, kind: string, tuning: Pick<TuningData, 'dagger' | 'throwables' | 'giant'>): FighterState {
  const { throwable: _old, noThrowable: _none, ...rest } = f;
  const carried: FighterState = kind === THROWING_KNIVES ? rest : { ...rest, throwable: throwableTuning(tuning, kind) && kind };
  return { ...carried, daggers: daggerCapacity(tuning, carried) };
}

/** `f` carrying no Throwable at all (`FighterState.noThrowable`): it cannot Throw. Its count is kept for one it may equip later. */
export function withoutThrowable(f: FighterState): FighterState {
  const { throwable: _old, ...rest } = f;
  return { ...rest, noThrowable: true };
}

/** The factor a Fighter's ground walk is multiplied by (its `walkSpeed` Mod; 1 without one). */
export const walkSpeedOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.walkSpeed ?? 1;

/** The factor a Fighter's Attack Wind-up lasts (its `windUp` Mod, and the Attack's own if it is a Riposte: `AttackAction.riposte`; 1 without either), on top of its Weapon's own `tempo.windUp`. */
export const windUpOf = (f: Pick<FighterState, 'mods' | 'action'>): number => swingWindUpOf(f) * riposteOf(f);

/** The `windUp` Mod the Attack `f` is making goes by (`AttackAction.windUp`), else its Fighter's: what its next one will. */
export const swingWindUpOf = (f: Pick<FighterState, 'mods' | 'action'>): number => (f.action.kind === 'Attack' ? f.action.windUp : undefined) ?? f.mods?.windUp ?? 1;

/** How long the Wind-up of the Attack `f` is making lasts for being a Riposte (`AttackAction.riposte`; 1 for any other Attack or Action). */
export const riposteOf = (f: Pick<FighterState, 'action'>): number => (f.action.kind === 'Attack' ? (f.action.riposte ?? 1) : 1);

/** The factor a Fighter's Kicks push by (its `kickPush` Mod; 1 without one): a Shove's and a Knockdown's Slide, over the same Ticks. */
export const kickPushOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.kickPush ?? 1;

/**
 * The chance a blow that would knock a Fighter down does so (its `knockdownTaken` Mod, Buckler Rim's; 1 without one): 0.5 keeps its feet half the
 * time, 0 always. Stacked Rims multiply (`foldMods`), so two at 0.5 are 0.25.
 */
export const knockdownTakenOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.knockdownTaken ?? 1;

/** The factor on all the Rage a Fighter earns (its `rageGain` Mod, the Wreath of Wrath's; 1 without one). A Fighter without a meter (every AI's) earns none. */
export const rageGainOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.rageGain ?? 1;

/** The factor on what a Fighter's Specials do: their damage, and how long an effect lasts (its `specialPower` Mod, the Special Power Upgrade's; 1 without one). An AI's too. */
export const specialPowerOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.specialPower ?? 1;

/** How many Hits a Fighter's armour soaks before one Staggers it (its `poise` Mod; 0, every Hit Staggers, without one). See `src/sim/poise.ts`. */
export const poiseOf = (f: Pick<FighterState, 'mods'>): number => f.mods?.poise ?? 0;

/** Whether `mods` change nothing (a sparse Mod left out is its `NO_MODS` value). */
export const isNoMods = (mods: StoredMods): boolean => RELIC_EFFECTS.every((key) => (mods[key] ?? NO_MODS[key]) === NO_MODS[key]);

/** How many times as fast as its Weapon's own the Attack `f` is making plays (`AttackAction.pace`; 1 for any other Attack or Action). */
export const paceOf = (f: Pick<FighterState, 'action'>): number => (f.action.kind === 'Attack' ? (f.action.pace ?? 1) : 1);

/**
 * `tuning` with Attacks timed as a Fighter's own are: at their `pace` (`paceTuning`), the Wind-up stretched by its `windUp` Mod (`windUpTuning`). What
 * times an Attack without posing it (its Chamber window, an AI's reading of one it saw) reads this.
 */
export const swingTuning = (tuning: TuningData, pace: number, windUp: number): TuningData => windUpTuning(paceTuning(tuning, pace), windUp);

/**
 * The Tuning Data a Fighter's own Motions play by: its Size's (`sizedTuning`), with every Weapon's Attacks at the pace of the one it is making and their
 * Wind-up stretched by its `windUp` Mod (`swingTuning`). The standard Tuning Data itself for a standard Fighter without either, so it plays and poses as it always did.
 * Every place that times or poses a Fighter's own Motion (its Action this Tick, its pose, its Chamber window, the drawing) reads this one.
 */
export function fighterTuning(standard: TuningData, f: Pick<FighterState, 'mods' | 'size' | 'action'>): TuningData {
  // A Fighter's own Tuning Data handed on as the standard one (a Landing's Stagger, `staggerFighter`) is not stretched twice.
  if (stretchedTunings.has(standard)) return standard;
  const windUp = windUpOf(f);
  const pace = paceOf(f);
  const own = sizedTuning(swingTuning(standard, pace, windUp), f.size);
  if (windUp !== 1 || pace !== 1) stretchedTunings.add(own);
  return own;
}

/** Every Tuning Data `fighterTuning` gave a Fighter with a `windUp` Mod or an Attack with a `pace` (already stretched, or quickened). */
const stretchedTunings = new WeakSet<TuningData>();

/**
 * The one seam that gives a Fighter its Mods, called at a Hall's start (`hallDuel`) and by anything that changes the Relics
 * it wields mid-Hall (an equip): `f` with `mods` stored (absent when they are `NO_MODS`), max HP `baseMaxHp × (1 + mods.maxHp)`
 * (`baseMaxHp` is the Fighter's max HP before Mods: `fighter.maxHp`, or an enemy's scaled one), HP kept but never above the new
 * max HP (a Mod that raises max HP does not heal; the caller sets HP when it wants a full one), and its Throwing Knives moved by the change in
 * `mods.daggers` (a Fighter fresh from a Duel's start holds `dagger.count`, so it ends with `dagger.count + daggers`; one equipping mid-Hall
 * is not refilled). Pure.
 */
export function setMods(f: FighterState, mods: StoredMods, baseMaxHp: number): FighterState {
  const { mods: previous, ...rest } = f;
  const maxHp = baseMaxHp * (1 + mods.maxHp);
  return {
    ...rest,
    ...(isNoMods(mods) ? {} : { mods: storedMods(mods) }),
    maxHp,
    hp: Math.min(f.hp, maxHp),
    daggers: Math.max(0, f.daggers + mods.daggers - (previous ?? NO_MODS).daggers),
  };
}
