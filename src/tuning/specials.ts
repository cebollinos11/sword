/**
 * The Specials (data/specials.json; docs/plans/specials.md): what the Special button (Q) does, by name. A Weapon names its own (`special`), and
 * `unarmed` the one of a Fighter with no Weapon in hand. Its `kind` is the mechanism that plays it, and says which numbers it has: a new Special
 * of a known kind is data, a new kind a member of `SpecialTuning` with its parser here and its rule in the Simulation.
 */
import { finiteNumber, nonEmptyString, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

interface SpecialBase {
  /** Its name, the key it stands under: what a Weapon names, and what the Player reads on the Rage bar. */
  readonly name: string;
  /** What it costs a Player in Rage, above 0 and at most `rage.max` (docs/plans/rage.md). */
  readonly cost: number;
  /**
   * How long (s) an AI rests from the end of one use to the next. It pays no Rage, so this is what spaces its uses out; it begins each Duel partly rested
   * (`src/controllers/ai/special.ts`). A Player's uses are spaced by `cost` alone.
   */
  readonly aiRestSeconds: number;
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
 * A charged swing: the button winds up a Right Attack and holds it; let go once it has been held for `chargeSeconds`, the swing sends `projectile`
 * (data/projectiles.json, one with an `arc`) flying where its Fighter aims, as its Release begins; let go sooner, nothing comes of it
 * (`src/sim/wave.ts`). How wide, high, far and hard it cuts is all the projectile's.
 */
export interface WaveSpecial extends SpecialBase {
  readonly kind: 'wave';
  readonly chargeSeconds: number;
  readonly projectile: string;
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

/** A cast's shock (`src/sim/shock.ts`): it knocks down every enemy standing within reach over the ground, away from the wielder. */
export interface CastShock {
  /** How far it reaches (m), along the ground from the wielder to a Fighter's middle. */
  readonly radius: number;
  readonly damage: number;
  /** It passes under feet at least this high (m) above the ground: a jump over it is safe. */
  readonly height: number;
  /** How far (m) and over how many Ticks it throws whom it fells. */
  readonly slide: number;
  readonly slideTicks: number;
}

/**
 * A cast's Stomp (`src/sim/groundStomp.ts`), which is what a giant's Kick is too (`giant.stomp`): its wielder steps in at the nearest enemy in front, standing or lying, and brings a foot down. Whoever
 * is under it is crushed, and whoever stands round it felled by the shock it sends out. Lengths in metres are for the standard body, and grow with its wielder's height; the two heights do not.
 */
export interface CastStomp {
  /** How far away (along the ground) an enemy, standing or lying, is stepped at. */
  readonly range: number;
  /** The furthest it steps in as the knee rises. */
  readonly step: number;
  /** How far ahead of it the foot comes down (where its Motion puts it). */
  readonly reach: number;
  /** An enemy whose body comes within this of where the foot lands is under it... */
  readonly footRadius: number;
  readonly footDamage: number;
  /** ...unless its feet are this high off the ground. */
  readonly footHeight: number;
  /** The shock the foot sends out, from where it lands: how far, its damage, and how high a Jump must be to clear it. */
  readonly shockRadius: number;
  readonly shockDamage: number;
  readonly shockHeight: number;
  /** How far, and over how many Ticks, either throws whom it fells. */
  readonly slide: number;
  readonly slideTicks: number;
}

/**
 * A cast's shots: `count` of `projectile` (data/projectiles.json) at once, at even angles across `spread` degrees about its wielder's aim; and with `rounds`, as many
 * again every `roundTicks` Ticks until that many rounds have left, each where its wielder aims by then.
 */
export interface CastShots {
  readonly projectile: string;
  readonly count: number;
  readonly spread: number;
  /** How many times it throws them, the first at its moment, and the Ticks from each to the next. Absent: once. */
  readonly rounds?: number;
  readonly roundTicks?: number;
}

/**
 * A cast's dash (`src/sim/dash.ts`; docs/plans/rapier.md, the Flèche): through its Release it carries its wielder `distance` metres straight ahead, over the ground, past
 * whoever is in the way, and runs through each enemy on its line once: `damage` and a Stagger. No Block stops it; stepping off its line does.
 */
export interface CastDash {
  readonly distance: number;
  readonly damage: number;
  /** How far (m) to either side of its line a Fighter's middle is still struck. */
  readonly halfWidth: number;
  /** How far (m) ahead of the wielder's middle the point strikes. */
  readonly reach: number;
}

/**
 * A cast (`src/sim/actions/cast.ts`): an Action of its own that plays `motion`, whose `releaseEnd` marker is the moment its `shock`, `shots` or `stomp` happen (any
 * of them); one with a `dash` has it on the way there, through the Release. It costs its Rage as it starts, or a part of it (`startCost`) and the rest at that moment (a dash: as it sets off).
 */
export interface CastSpecial extends SpecialBase {
  readonly kind: 'cast';
  /** What of its `cost` it takes as it starts, gone if it is broken off; the rest at its moment. Absent: all of it. */
  readonly startCost?: number;
  readonly motion: string;
  /** The share of its walking speed its wielder keeps while it casts (0: it stands). */
  readonly walk: number;
  readonly shock?: CastShock;
  readonly shots?: CastShots;
  readonly dash?: CastDash;
  readonly stomp?: CastStomp;
}

/** A cast that is a Stomp. */
export type StompSpecial = CastSpecial & { readonly stomp: CastStomp };

/**
 * A hold (`src/sim/hold.ts`): its wielder reaches out, and the enemy it catches (by one rule for every hold: `grabbable`) is lifted, carried or not, and thrown. It costs its Rage as it catches someone,
 * so a miss costs only its Recovery, and what it took as it started (`startCost`).
 */
export interface HoldSpecial extends SpecialBase {
  readonly kind: 'hold';
  /** What of its `cost` it takes as it starts, gone if it misses or is broken off; the rest as it catches someone. Absent: none. */
  readonly startCost?: number;
  /** What its Motions' names start with (`holdMotions`). */
  readonly motion: string;
  /** What the victim is held by: the wielder's two hands; its Weapon's Head (with none in hand, the hands after all); or its left hand alone, its Weapon kept in the other. */
  readonly by: 'hands' | 'weapon' | 'offHand';
  /**
   * Its tell: for this long, as its Wind-up begins, its wielder stands wound up as for a swing from its right, its Weapon lighting up with a sound of its own,
   * before it reaches. Its `Reach` Motion holds that pose as long, within its Wind-up. Absent: none.
   */
  readonly chargeSeconds?: number;
  /** How far (m) it catches, from the wielder's middle to the victim's. One held by the Weapon catches no further than that Weapon reaches; one by the left hand, that far per unit of its wielder's height. */
  readonly reach: number;
  /** How far (degrees) off its facing, to either side, it catches. */
  readonly arc: number;
  /** How far (m) the wielder steps in as it reaches out (0: not at all). */
  readonly lunge: number;
  /** The share of its walking speed its wielder keeps while it reaches out, and while it carries. */
  readonly walk: number;
  /** How long it carries its victim, unless it throws it sooner (0: it throws it at once). */
  readonly carrySeconds: number;
  /** How fast (m/s) it throws: the way it faces (below 0: over its head, behind it), and up. */
  readonly throwForward: number;
  readonly throwUp: number;
  /** What the victim's Landing costs it, on top of the fall's own damage. */
  readonly landDamage: number;
}

export type SpecialTuning = WhirlwindSpecial | PrimedSpecial | WaveSpecial | EffectSpecial | CastSpecial | HoldSpecial;
export type SpecialKind = SpecialTuning['kind'];

export interface SpecialsTuning {
  /** The Special of a Fighter with no Weapon in hand (Sheathed, Disarmed or Weaponless). Absent: it has its Weapon's still (`specialOf`). */
  readonly unarmed?: string;
  /** The share of its damage a Special does from a Fighter without Rage, an AI's, whose Specials are free (`specialShare`). Absent: all of it. */
  readonly aiDamage?: number;
  /** The share of its `seconds` an effect lasts on such a Fighter, above 0 (`effectSeconds`). Absent: all of them. */
  readonly aiSeconds?: number;
  /** Every Special, keyed by name, in file order. */
  readonly specials: Readonly<Record<string, SpecialTuning>>;
}

/** Whether `special` comes down on the ground, by its shock or its foot: begun in a Jump, its moment is the landing. */
export const slamsDown = (special: Pick<CastSpecial, 'shock' | 'stomp'>): boolean => special.shock !== undefined || special.stomp !== undefined;

/** The Specials a Weapon may have, in file order: every one but the bare hands' (`unarmed`), which is theirs alone. */
export const weaponSpecialNames = ({ unarmed, specials }: SpecialsTuning): string[] => Object.keys(specials).filter((name) => name !== unarmed);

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

/** `key` of `obj`, a whole number above 0. */
function wholeNumber(obj: Record<string, unknown>, key: string, where: string): number {
  const v = positiveNumber(obj, key, where);
  if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number, got ${v}`);
  return v;
}

/** `key` of `obj`, a share from 0 to 1. */
function share(obj: Record<string, unknown>, key: string, where: string): number {
  const v = nonNegativeNumber(obj, key, where);
  if (v > 1) throw new TuningDataError(`${where}.${key} must be at most 1, got ${v}`);
  return v;
}

/** What the cast at `where` does: at its moment a shock, shots, a Stomp or several, and on the way to it a dash. */
function castMoment(s: Record<string, unknown>, where: string): Pick<CastSpecial, 'shock' | 'shots' | 'dash' | 'stomp'> {
  if (s.shock === undefined && s.shots === undefined && s.dash === undefined && s.stomp === undefined) throw new TuningDataError(`${where} must do something: a shock, shots, a stomp or a dash`);
  const parts: { shock?: CastShock; shots?: CastShots; dash?: CastDash; stomp?: CastStomp } = {};
  if (s.dash !== undefined) {
    const at = `${where}.dash`;
    const k = record(s.dash, at);
    parts.dash = { distance: positiveNumber(k, 'distance', at), damage: nonNegativeNumber(k, 'damage', at), halfWidth: positiveNumber(k, 'halfWidth', at), reach: nonNegativeNumber(k, 'reach', at) };
  }
  if (s.shock !== undefined) {
    const at = `${where}.shock`;
    const k = record(s.shock, at);
    parts.shock = { radius: positiveNumber(k, 'radius', at), damage: nonNegativeNumber(k, 'damage', at), height: positiveNumber(k, 'height', at), slide: positiveNumber(k, 'slide', at), slideTicks: wholeNumber(k, 'slideTicks', at) };
  }
  if (s.stomp !== undefined) {
    const at = `${where}.stomp`;
    const k = record(s.stomp, at);
    parts.stomp = {
      range: positiveNumber(k, 'range', at),
      step: nonNegativeNumber(k, 'step', at),
      reach: positiveNumber(k, 'reach', at),
      footRadius: positiveNumber(k, 'footRadius', at),
      footDamage: nonNegativeNumber(k, 'footDamage', at),
      footHeight: positiveNumber(k, 'footHeight', at),
      shockRadius: positiveNumber(k, 'shockRadius', at),
      shockDamage: nonNegativeNumber(k, 'shockDamage', at),
      shockHeight: positiveNumber(k, 'shockHeight', at),
      slide: positiveNumber(k, 'slide', at),
      slideTicks: wholeNumber(k, 'slideTicks', at),
    };
  }
  if (s.shots !== undefined) {
    const at = `${where}.shots`;
    const k = record(s.shots, at);
    const spread = nonNegativeNumber(k, 'spread', at);
    if (spread > 360) throw new TuningDataError(`${at}.spread must be at most 360, got ${spread}`);
    parts.shots = { projectile: nonEmptyString(k, 'projectile', at), count: wholeNumber(k, 'count', at), spread, ...(k.rounds !== undefined && { rounds: wholeNumber(k, 'rounds', at), roundTicks: wholeNumber(k, 'roundTicks', at) }) };
  }
  return parts;
}

/** The `startCost` of the cast or hold at `where`, from 0 to its `cost`; left out when it has none. */
function startCost(s: Record<string, unknown>, where: string): { readonly startCost?: number } {
  if (s.startCost === undefined) return {};
  const v = nonNegativeNumber(s, 'startCost', where);
  if (v > (s.cost as number)) throw new TuningDataError(`${where}.startCost must be at most its cost (${s.cost}), got ${v}`);
  return { startCost: v };
}

/** The numbers of its own each kind has, read from its entry at `where`. */
const KINDS: { readonly [K in SpecialKind]: (s: Record<string, unknown>, where: string) => Omit<Extract<SpecialTuning, { kind: K }>, keyof SpecialBase> } = {
  whirlwind: () => ({ kind: 'whirlwind' }),
  primed: () => ({ kind: 'primed' }),
  wave: (s, where) => ({ kind: 'wave', chargeSeconds: positiveNumber(s, 'chargeSeconds', where), projectile: nonEmptyString(s, 'projectile', where) }),
  effect: (s, where) => ({ kind: 'effect', seconds: positiveNumber(s, 'seconds', where), ...effectFlags(s, where) }),
  cast: (s, where) => ({ kind: 'cast', ...startCost(s, where), motion: nonEmptyString(s, 'motion', where), walk: share(s, 'walk', where), ...castMoment(s, where) }),
  hold: (s, where) => {
    if (s.by !== 'hands' && s.by !== 'weapon' && s.by !== 'offHand') throw new TuningDataError(`${where}.by must be "hands", "weapon" or "offHand", got ${JSON.stringify(s.by)}`);
    const arc = positiveNumber(s, 'arc', where);
    if (arc > 180) throw new TuningDataError(`${where}.arc must be at most 180, got ${arc}`);
    return {
      kind: 'hold',
      ...startCost(s, where),
      motion: nonEmptyString(s, 'motion', where),
      by: s.by,
      ...(s.chargeSeconds !== undefined && { chargeSeconds: positiveNumber(s, 'chargeSeconds', where) }),
      reach: positiveNumber(s, 'reach', where),
      arc,
      lunge: nonNegativeNumber(s, 'lunge', where),
      walk: share(s, 'walk', where),
      carrySeconds: nonNegativeNumber(s, 'carrySeconds', where),
      throwForward: finiteNumber(s, 'throwForward', where),
      throwUp: nonNegativeNumber(s, 'throwUp', where),
      landDamage: nonNegativeNumber(s, 'landDamage', where),
    };
  },
};

/** The Motions of a hold: its wielder's `reach`, `lift` and `throw`, and what the victim does through the rest of it. */
export interface HoldMotions {
  readonly reach: string;
  readonly lift: string;
  readonly throw: string;
  readonly heldLift: string;
  /** What it does while it is carried, over and over: only for a hold that carries. */
  readonly heldCarry?: string;
  readonly heldThrow: string;
}

export const holdMotions = ({ motion, carrySeconds }: Pick<HoldSpecial, 'motion' | 'carrySeconds'>): HoldMotions => ({ reach: `${motion}Reach`, lift: `${motion}Lift`, throw: `${motion}Throw`, heldLift: `${motion}HeldLift`, ...(carrySeconds > 0 && { heldCarry: `${motion}HeldCarry` }), heldThrow: `${motion}HeldThrow` });

/** The Motions every Special of a kind plays, whatever its name. A cast and a hold name their own (`CastSpecial.motion`, `holdMotions`). */
const KIND_MOTIONS: Readonly<Record<SpecialKind, readonly string[]>> = {
  whirlwind: ['WhirlwindHoldLeft', 'WhirlwindHoldRight', 'WhirlwindSpinLeft', 'WhirlwindSpinRight', 'WhirlwindLowLeft', 'WhirlwindLowRight'],
  primed: ['BindWrench'],
  wave: [],
  effect: [],
  cast: [],
  hold: [],
};

/** The Motions a wielder plays for `special`: the loader refuses a Weapon that lacks one (`checkSpecials`). */
export const specialMotions = (special: SpecialTuning): readonly string[] => (special.kind === 'cast' ? [special.motion] : special.kind === 'hold' ? Object.values(holdMotions(special)) : KIND_MOTIONS[special.kind]);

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
      if (s.startCost !== undefined && kind !== 'cast' && kind !== 'hold') throw new TuningDataError(`${where}.startCost is only for a cast or a hold`);
      return [name, { name, cost, aiRestSeconds: nonNegativeNumber(s, 'aiRestSeconds', where), ...KINDS[kind as SpecialKind](s, where) }];
    }),
  );
  return { ...(r.unarmed === undefined ? {} : { unarmed: nonEmptyString(r, 'unarmed', 'specials') }), ...(r.aiDamage === undefined ? {} : { aiDamage: nonNegativeNumber(r, 'aiDamage', 'specials') }), ...(r.aiSeconds === undefined ? {} : { aiSeconds: positiveNumber(r, 'aiSeconds', 'specials') }), specials };
}
