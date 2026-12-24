/**
 * The Specials (data/specials.json; docs/plans/specials.md): what the Special button (G) does, by name. A Weapon names its own (`special`), and
 * `unarmed` the one of a Fighter with no Weapon in hand. Its `kind` is the mechanism that plays it, and says which numbers it has: a new Special
 * of a known kind is data, a new kind a member of `SpecialTuning` with its parser here and its rule in the Simulation.
 */
import { nonEmptyString, positiveNumber, record, TuningDataError } from './validate';

interface SpecialBase {
  /** Its name, the key it stands under: what a Weapon names, and what the Player reads on the Rage bar. */
  readonly name: string;
  /** What it costs a Player in Rage, above 0 and at most `rage.max` (docs/plans/rage.md). */
  readonly cost: number;
}

/** The Whirlwind, an Action of its own (`src/sim/actions/whirlwind.ts`); its numbers are data/whirlwind.json's. */
export interface WhirlwindSpecial extends SpecialBase {
  readonly kind: 'whirlwind';
}

/** A switch: on, the next enemy blade Blocked is wrenched away (`src/sim/primed.ts`); its numbers are data/disarm.json's. */
export interface PrimedSpecial extends SpecialBase {
  readonly kind: 'primed';
}

/**
 * What an effect does while it runs (`src/sim/effect.ts`). Any of them mix, with any Weapon, and every rule asks for the one it is about (`effectOn`),
 * never for a Special or a Weapon by name. One that means nothing to a Weapon does nothing (`fullSpinUp` without a Spin-up).
 */
export interface EffectFlags {
  /** Its Attacks play this many times as fast, each at the pace it started with (`AttackAction.pace`). */
  readonly swingSpeed?: number;
  /** Its Attacks have no Recovery while attack is held: the next starts as the Release ends, Hit or miss, and no Wind-up is held. */
  readonly noRecovery?: true;
  /** Its Weapon's Hits heal it by this share of the HP they really took from enemies. */
  readonly lifeSteal?: number;
  /** No blow or fall harms it, Staggers it, knocks it down, Slows it or Disarms it. A Kick still pushes it, and lava, water and an Abyss still kill. */
  readonly invulnerable?: true;
  /** No Block stops its blade, a shield's included. A Chamber does. */
  readonly unblockable?: true;
  /** Its Attacks are at full Spin-up from their first Tick. */
  readonly fullSpinUp?: true;
}

/** A timed effect: it starts on the press, whatever its wielder is doing, and its flags hold for `seconds`. */
export interface EffectSpecial extends SpecialBase, EffectFlags {
  readonly kind: 'effect';
  readonly seconds: number;
}

export type SpecialTuning = WhirlwindSpecial | PrimedSpecial | EffectSpecial;
export type SpecialKind = SpecialTuning['kind'];

export interface SpecialsTuning {
  /** The Special of a Fighter with no Weapon in hand (Sheathed, Disarmed or Weaponless). Absent: it has its Weapon's still (`specialOf`). */
  readonly unarmed?: string;
  /** Every Special, keyed by name, in file order. */
  readonly specials: Readonly<Record<string, SpecialTuning>>;
}

/** The flags of the effect at `where`, at least one; a switch that is off is left out. */
function effectFlags(s: Record<string, unknown>, where: string): EffectFlags {
  const numbers = (['swingSpeed', 'lifeSteal'] as const).flatMap((key) => (s[key] === undefined ? [] : [[key, positiveNumber(s, key, where)]]));
  const switches = (['noRecovery', 'invulnerable', 'unblockable', 'fullSpinUp'] as const).flatMap((key) => {
    if (s[key] !== undefined && typeof s[key] !== 'boolean') throw new TuningDataError(`${where}.${key} must be true or false, got ${JSON.stringify(s[key])}`);
    return s[key] === true ? [[key, true]] : [];
  });
  const flags = [...numbers, ...switches];
  if (flags.length === 0) throw new TuningDataError(`${where} must do something: any of swingSpeed, noRecovery, lifeSteal, invulnerable, unblockable, fullSpinUp`);
  return Object.fromEntries(flags) as EffectFlags;
}

/** The numbers of its own each kind has, read from its entry at `where`. */
const KINDS: { readonly [K in SpecialKind]: (s: Record<string, unknown>, where: string) => Omit<Extract<SpecialTuning, { kind: K }>, keyof SpecialBase> } = {
  whirlwind: () => ({ kind: 'whirlwind' }),
  primed: () => ({ kind: 'primed' }),
  effect: (s, where) => ({ kind: 'effect', seconds: positiveNumber(s, 'seconds', where), ...effectFlags(s, where) }),
};

/** The Motions a wielder plays for a Special of each kind: the loader refuses a Weapon that lacks one (`checkSpecials`). */
export const SPECIAL_MOTIONS: Readonly<Record<SpecialKind, readonly string[]>> = {
  whirlwind: ['WhirlwindHoldLeft', 'WhirlwindHoldRight', 'WhirlwindSpinLeft', 'WhirlwindSpinRight', 'WhirlwindLowLeft', 'WhirlwindLowRight'],
  primed: ['BindWrench'],
  effect: [],
};

/** The Specials of data/specials.json, none costing more than a full meter (`maxRage`). Who names them is checked apart (`checkSpecials`). */
export function parseSpecials(raw: unknown, maxRage: number): SpecialsTuning {
  const r = record(raw, 'specials');
  const list = record(r.specials, 'specials.specials');
  const specials = Object.fromEntries(
    Object.keys(list).map((name): [string, SpecialTuning] => {
      const where = `specials.specials.${name}`;
      const s = record(list[name], where);
      const kind = nonEmptyString(s, 'kind', where);
      if (!Object.hasOwn(KINDS, kind)) throw new TuningDataError(`${where}.kind must be one of ${Object.keys(KINDS).join(', ')}, got ${JSON.stringify(kind)}`);
      const cost = positiveNumber(s, 'cost', where);
      if (cost > maxRage) throw new TuningDataError(`${where}.cost must be at most rage.max (${maxRage}), got ${cost}`);
      return [name, { name, cost, ...KINDS[kind as SpecialKind](s, where) }];
    }),
  );
  return { ...(r.unarmed === undefined ? {} : { unarmed: nonEmptyString(r, 'unarmed', 'specials') }), specials };
}
