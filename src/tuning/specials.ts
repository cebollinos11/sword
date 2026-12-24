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

export type SpecialTuning = WhirlwindSpecial | PrimedSpecial;
export type SpecialKind = SpecialTuning['kind'];

export interface SpecialsTuning {
  /** The Special of a Fighter with no Weapon in hand (Sheathed, Disarmed or Weaponless). Absent: it has its Weapon's still (`specialOf`). */
  readonly unarmed?: string;
  /** Every Special, keyed by name, in file order. */
  readonly specials: Readonly<Record<string, SpecialTuning>>;
}

/** The numbers of its own each kind has, read from its entry at `where`. */
const KINDS: { readonly [K in SpecialKind]: (s: Record<string, unknown>, where: string) => Omit<Extract<SpecialTuning, { kind: K }>, keyof SpecialBase> } = {
  whirlwind: () => ({ kind: 'whirlwind' }),
  primed: () => ({ kind: 'primed' }),
};

/** The Motions a wielder plays for a Special of each kind: the loader refuses a Weapon that lacks one (`checkSpecials`). */
export const SPECIAL_MOTIONS: Readonly<Record<SpecialKind, readonly string[]>> = {
  whirlwind: ['WhirlwindHoldLeft', 'WhirlwindHoldRight', 'WhirlwindSpinLeft', 'WhirlwindSpinRight', 'WhirlwindLowLeft', 'WhirlwindLowRight'],
  primed: ['BindWrench'],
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
