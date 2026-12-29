/**
 * Weapon Tuning Data: one file per Weapon in the Weapon roster,
 * `data/weapons/<weaponFileName(name)>`. The first Weapon (in file order) is
 * the default.
 *
 * Every Weapon is drawn and solved in its own frame: the main (sword) hand
 * grips it, its axis runs from that hand to the tip, and its edge is
 * perpendicular to the axis. A two-handed Weapon's off hand holds the
 * Off-hand Grip, a spot on the grip or shaft behind the main hand.
 */
import { secondsToTicks, TICK_SECONDS } from '../sim/constants';
import { DIRECTIONS, type Direction } from '../sim/intent';
import type { Vec3 } from '../sim/vec';
import type { HitZone } from './index';
import { parseRelicEffects, type RelicEffects } from './relics';
import { finiteNumber, nonEmptyString, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';


export const WEAPON_GRIPS = ['oneHanded', 'twoHanded', 'dual'] as const;
/**
 * One-handed: the off hand follows its Pose Keys. Two-handed: it holds the Off-hand Grip. Dual: a blade in each hand (the Twin Swords),
 * the off hand following its Pose Keys with a second blade, the off sword, the same as the first; one swings at a time (`AttackAction.hand`).
 */
export type WeaponGrip = (typeof WEAPON_GRIPS)[number];

export const WEAPON_LOOKS = ['sword', 'polearm', 'hammer', 'flail', 'staff', 'dagger', 'scimitar', 'rapier'] as const;
/** How the Renderer draws the Weapon. */
export type WeaponLook = (typeof WEAPON_LOOKS)[number];

/** Where a two-handed Weapon's off hand holds it, in the Weapon's own frame. */
export interface OffHandGrip {
  /** Distance (m) from the main hand toward the pommel or butt, within `gripLength`. */
  readonly along: number;
  /** Angle (degrees) about the Weapon's axis, measured from the edge direction. */
  readonly around: number;
  /** Distance (m) from the axis, so the off hand can sit on the side of the grip. */
  readonly radial: number;
}

/** Multipliers on the Block Impact a Weapon deals (when its Attack is Blocked) and takes (when it Blocks). */
export interface WeaponBlockImpact {
  readonly dealt: number;
  readonly taken: number;
  /**
   * The Block Break: a Blocked blow whose Block Impact strength on this Weapon reaches `breakAt` knocks its wielder down
   * (a Slide of `breakSlide` over `breakSlideTicks`). 0: it never breaks (every Weapon but the Dagger).
   */
  readonly breakAt: number;
  readonly breakSlide: number;
  readonly breakSlideTicks: number;
}

/**
 * A Weapon's Heavy Blow: a Head contact at or above `speed` × its reference Blade Speed. A Heavy Hit knocks the
 * victim down and pushes it away (a Slide of `knockdownSlide` over `knockdownSlideTicks`); a Blocked Heavy Blow
 * pushes the defender back (`blockSlide` over `blockSlideTicks`), its Block holding. `speed` 0: the Weapon has none.
 * With `legSweep` (only the Quarterstaff's) a Hit is a Heavy Blow only from a Left or Right swing that lands on the legs; a Block is not limited.
 */
export interface WeaponHeavyBlow {
  readonly speed: number;
  readonly knockdownSlide: number;
  readonly knockdownSlideTicks: number;
  readonly blockSlide: number;
  readonly blockSlideTicks: number;
  /** Left out when false. */
  readonly legSweep?: boolean;
}

/**
 * A Weapon's Tempo: how much slower (> 1) or faster (< 1) than authored its Attacks play each phase. The Attack
 * Motions are authored once; each phase (Wind-up, Release, Recovery, split at the `windUpEnd` and `releaseEnd`
 * markers) is stretched by its multiplier, its Pose Keys untouched (ADR 0016).
 */
export interface WeaponTempo {
  readonly windUp: number;
  readonly release: number;
  readonly recovery: number;
  /**
   * A Fighter's `windUp` Mod (the Slow Quirk's) on top of `windUp`: its Wind-up lasts this many times its Ticks, rounded to whole Ticks, and its
   * Release and Recovery are played as ever, just later (`windUpShift`, `src/sim/tempo.ts`). Never in Tuning Data: set only on a Fighter's own
   * copy (`windUpTuning`), so it is absent everywhere else.
   */
  readonly fighterWindUp?: number;
}

/**
 * A Weapon's Spin-up (the Flail's): holding the Wind-up builds a charge, one per Wind-up Tick, up to full in `seconds`,
 * which multiplies its Blade Speed at contact from `from` (no charge) to `to` (full). Damage and the Heavy Blow follow
 * from that speed through the usual rules (ADR 0026).
 */
export interface WeaponSpinUp {
  readonly seconds: number;
  readonly from: number;
  readonly to: number;
}

/**
 * A Weapon's lunge (the Rapier's; docs/plans/rapier.md): its Thrust, on the ground, carries its wielder forward along its facing as its Release begins,
 * a Slide of `distance` metres over `ticks` Ticks, however long the Wind-up was held. It ends on whoever it meets, Hit or Blocked.
 */
export interface WeaponLunge {
  readonly distance: number;
  readonly ticks: number;
}

/**
 * A Weapon's Riposte (the Rapier's): for `seconds` after its Block stops a blade, the next Attack begun has a Wind-up `windUp` times as long
 * (`FighterState.riposte`, `AttackAction.riposte`).
 */
export interface WeaponRiposte {
  readonly seconds: number;
  readonly windUp: number;
}

export const SHEATHE_SLOTS = ['hip', 'back'] as const;
/** Where a Weapon rides while Sheathed: on the left hip, or across the back. It also picks the Sheathe and Draw Motions. */
export type SheatheSlot = (typeof SHEATHE_SLOTS)[number];

/**
 * Where a Weapon rides while Sheathed: its slot, and the Weapon's place and turn relative to that slot's joint (the pelvis for the hip,
 * the chest for the back) in the Fighter-local frame. The slot is gameplay (it picks the Sheathe and Draw Motions, and so their timing);
 * the offset and rotation are render-only (ADR 0017).
 */
export interface WeaponSheathe {
  readonly slot: SheatheSlot;
  /** Metres from the slot's joint to the sword hand's grip point. */
  readonly offset: Vec3;
  /** Euler degrees, as a Pose Key's hand rotation. */
  readonly rotation: Vec3;
}

/**
 * A Weapon's shield (the Sword and Shield's; docs/plans/sword-and-shield.md): a round shield strapped to the off forearm, its face
 * turned forward as far as the forearm lets it; its off arm's elbow bends down and out, as a two-handed Weapon's does. Its place is a pure function of the solved Skeleton (`shieldFrame`, src/sim/shield.ts).
 */
export interface WeaponShield {
  /** Metres from the rim to the centre of the face. */
  readonly radius: number;
  /** Metres front to back. */
  readonly thickness: number;
  /** Metres from the off hand back along the forearm (toward the elbow) to the shield's centre. */
  readonly along: number;
  /** Metres from the forearm out to the back of the shield, along the direction it faces. */
  readonly standoff: number;
  /** Seconds a Block must have been held before the shield counts (Shield Block, ADR 0031): it Blocks every Direction once raised, nothing before. */
  readonly raiseSeconds: number;
  /** Seconds after a Block ends before an Attack can start (the shield is lowered first). Kick, Jump and the rest are not delayed. */
  readonly lowerSeconds: number;
  /** Share of its walk speed a Fighter keeps while its Action is a Block (from the Block's first Tick, raised or not). */
  readonly blockWalkFactor: number;
  /** Multiplies an attacker's `heavyBlow.blockSlide` when its Heavy Blow is Blocked by this shield: a shield is pushed back further. */
  readonly heavyBlockSlide: number;
}

/**
 * How a Weapon's hands move with the Gait's steps while the Fighter plays Idle, and less in a Block (`block.walkCarry`; `walkCarry`, `carriedTargets`): they ride the pelvis's bob
 * and sway, and swing forward and back against the stride, each blade rocking as its hand swings.
 */
export interface WeaponWalkCarry {
  /** Share (0..1) of the pelvis's bob and sideways sway the hands follow. */
  readonly bob: number;
  /** Metres each hand swings forward (and the other back) at a full stride, the hand opposite the leading foot forward. */
  readonly swing: number;
  /** Degrees each blade's point dips as its hand swings forward (and rises as it swings back), at a full stride. */
  readonly tilt: number;
}

/** Play the Attacks as authored (the default for a Weapon file without a Tempo). */
export const UNIT_TEMPO: WeaponTempo = { windUp: 1, release: 1, recovery: 1 };

/** No Heavy Blow (the default for a Weapon file without one). */
export const NO_HEAVY_BLOW: WeaponHeavyBlow = { speed: 0, knockdownSlide: 0, knockdownSlideTicks: 1, blockSlide: 0, blockSlideTicks: 1 };

/** What a Weapon gives its wielder in a Run (docs/plans/loot-rarity.md): Relic effects that count only while a Player wields it, scaled by its Grade. */
export interface WeaponLoot {
  readonly effects: RelicEffects;
}

/** A held Weapon: one entry in the Weapon roster. */
export interface WeaponTuning {
  readonly name: string;
  readonly grip: WeaponGrip;
  /** Main hand to tip, metres. */
  readonly length: number;
  /** Damage of a Head Hit at the reference Blade Speed (`speed`) on a Hit Zone with multiplier 1. */
  readonly damage: number;
  /**
   * Reference Blade Speed, m/s. Damage = damage × (Blade Speed at contact / speed) × Hit Zone multiplier
   * (× `shaftDamage` behind the Head), so a Head moving at `speed` into the torso deals exactly `damage`.
   */
  readonly speed: number;
  /** How far (m) the grip or shaft extends behind the main hand, ending in the pommel or butt. */
  readonly gripLength: number;
  /** Two-handed only: where the off hand holds the grip or shaft. */
  readonly offHandGrip?: OffHandGrip;
  /** Length (m) of the striking part, measured back from the tip. A sword is all Head. */
  readonly head: number;
  /** Damage multiplier (0..1) for Hits behind the Head (the shaft). */
  readonly shaftDamage: number;
  /** Whether its Head cuts: a killing Overhead, Left or Right with it records the cut in the Death (Dismemberment). False for a blunt Head (the Sledge Hammer). */
  readonly cuts: boolean;
  readonly blockImpact: WeaponBlockImpact;
  readonly heavyBlow: WeaponHeavyBlow;
  readonly tempo: WeaponTempo;
  /** Its Spin-up, if it has one (only the Flail): absent, an Attack carries no charge and its Blade Speed is as swung. */
  readonly spinUp?: WeaponSpinUp;
  /** How far its Thrust carries its wielder, if it does (only the Rapier's). */
  readonly lunge?: WeaponLunge;
  /** What a Block with it earns its next Attack, if anything (only the Rapier's). */
  readonly riposte?: WeaponRiposte;
  /** Where it rides while Sheathed. */
  readonly sheathe: WeaponSheathe;
  /** Its shield, if it has one (only the Sword and Shield; one-handed only): the off hand carries it instead of following an empty guard. */
  readonly shield?: WeaponShield;
  /** How its hands move with the Gait's steps while the Fighter plays Idle, if they do (every Weapon in the roster): absent, they stay where Idle puts them. */
  readonly walkCarry?: WeaponWalkCarry;
  /**
   * The Directions it Attacks in, Overhead always among them (absent: all four). An Attack asked for in another
   * Direction is an Overhead (`attackDirection`), so no press is dead; it still Blocks in all four.
   */
  readonly attacks?: readonly Direction[];
  /** Its Special by name (data/specials.json), what the Special button does with it. Absent: it has none. */
  readonly special?: string;
  readonly look: WeaponLook;
  /** Metres of chain between the shaft's end and the ball (the Head), drawn by the flail look only. Render-only: the Simulation's Weapon is rigid. */
  readonly chain?: number;
  /** Its effects while a Player wields it: absent when the file lists none. An enemy's Weapon gives it none. */
  readonly loot?: WeaponLoot;
}

/** The Direction an Attack asked for in `direction` has with `weapon`: `direction` if the Weapon Attacks in it, else Overhead. */
export function attackDirection(weapon: Pick<WeaponTuning, 'attacks'>, direction: Direction): Direction {
  return !weapon.attacks || weapon.attacks.includes(direction) ? direction : 'Overhead';
}

/** The Ticks of Wind-up a Weapon's Spin-up takes to reach full charge (0 without one). */
export function spinUpChargeTicks(weapon: Pick<WeaponTuning, 'spinUp'>): number {
  return weapon.spinUp ? Math.max(1, secondsToTicks(weapon.spinUp.seconds)) : 0;
}

/**
 * The Blade Speed multiplier of an Attack with `charge` Ticks of Spin-up: 1 for a Weapon without a Spin-up, else from
 * `spinUp.from` at no charge rising evenly to `spinUp.to` at full charge, and holding there.
 */
export function spinUpSpeed(weapon: Pick<WeaponTuning, 'spinUp'>, charge: number): number {
  const s = weapon.spinUp;
  if (!s) return 1;
  return s.from + (s.to - s.from) * Math.min(1, charge / spinUpChargeTicks(weapon));
}

/**
 * How fast a Spin-up's drawn whirl turns (turns a second): `from` as the Wind-up starts, rising evenly with the charge to `to` at full,
 * and holding there for as long as the Wind-up is held. Render and sound only (docs/plans/flail.md, Stage 3): the Simulation never
 * reads it, so it is a code constant to tune, not Tuning Data.
 */
export const WHIRL_TURNS_PER_SECOND = { from: 0.8, to: 2.6 } as const;

/**
 * The turn (in whole turns) a Spin-up's drawn ball is at on state Tick `tick` (`SimState.tick`), its Attack at `charge`: the top rate
 * times the Tick plus, over the charge so far, how much slower than the top rate it turned, `to·tick + ∫₀^charge (rate(c) − to) dc`, the
 * rate rising evenly from `from` to `to` over the charge. As each Wind-up Tick adds one to both the Tick and the charge, the ball turns
 * at the rate for its charge; held at full, only the Tick moves and it turns on at the top rate. A closed form of what the state holds
 * (no count of its own in the Simulation, ADR 0026), continuous through an Attack Feint (which carries the charge on), so scrubbing,
 * Rollback and the Final Blow Shot draw and sound the same whirl on the same Tick, and drawing between Ticks (fractional Tick and
 * charge) lies between them. Where the circle starts depends on the Tick; the ball is carried out of the hang into it. A Weapon without
 * a Spin-up turns at `from` throughout. The Renderer draws the ball at this angle and the audio sounds a whoosh as it passes each whole turn.
 */
export function whirlTurns(weapon: Pick<WeaponTuning, 'spinUp'>, tick: number, charge: number): number {
  const a = WHIRL_TURNS_PER_SECOND.from * TICK_SECONDS;
  const full = spinUpChargeTicks(weapon);
  if (full === 0) return a * tick;
  const b = WHIRL_TURNS_PER_SECOND.to * TICK_SECONDS;
  const c = Math.min(Math.max(0, charge), full);
  return b * tick + (a - b) * c + ((b - a) * c * c) / (2 * full);
}

/** Whether a Head contact at `bladeSpeed` is a Heavy Blow of `weapon` (never for a Weapon without one, or a shaft contact). */
export function isHeavyBlow(weapon: WeaponTuning, bladeSpeed: number, head: boolean): boolean {
  return head && weapon.heavyBlow.speed > 0 && bladeSpeed >= weapon.heavyBlow.speed * weapon.speed;
}

/** Whether a Hit in `direction` on `zone` is a Heavy Blow (`isHeavyBlow`), and so knocks down: with `heavyBlow.legSweep`, only a side swing on the legs. */
export function isHeavyHit(weapon: WeaponTuning, bladeSpeed: number, head: boolean, direction: Direction, zone: HitZone): boolean {
  if (weapon.heavyBlow.legSweep && !(zone === 'legs' && (direction === 'Left' || direction === 'Right'))) return false;
  return isHeavyBlow(weapon, bladeSpeed, head);
}

/** The repo file a Weapon lives in, under `data/weapons/` (its stem also names its Motion override folder). */
export function weaponFileName(name: string): string {
  return `${name.toLowerCase().trim().replace(/\s+/g, '-')}.json`;
}

function oneOf<T extends string>(o: Record<string, unknown>, key: string, where: string, options: readonly T[], fallback?: T): T {
  const v = o[key] ?? fallback;
  if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) {
    throw new TuningDataError(`${where}.${key} must be one of ${options.join(', ')}, got ${JSON.stringify(o[key])}`);
  }
  return v as T;
}

/** Validate one raw (parsed JSON) Weapon. Throws TuningDataError naming the full path, e.g. `weapons/Halberd.head`. */
export function parseWeapon(raw: unknown, where = 'weapon'): WeaponTuning {
  const o = record(raw, where);
  const name = nonEmptyString(o, 'name', where);
  const at = `weapons/${name}`;
  const grip = oneOf(o, 'grip', at, WEAPON_GRIPS);
  const length = positiveNumber(o, 'length', at);
  const gripLength = positiveNumber(o, 'gripLength', at);

  let offHandGrip: OffHandGrip | undefined;
  if (grip === 'twoHanded') {
    if (o.offHandGrip === undefined) throw new TuningDataError(`${at}.offHandGrip is required for a two-handed Weapon`);
    const g = record(o.offHandGrip, `${at}.offHandGrip`);
    const along = finiteNumber(g, 'along', `${at}.offHandGrip`);
    if (along < 0 || along > gripLength) {
      throw new TuningDataError(`${at}.offHandGrip.along must be within 0..gripLength (${gripLength}), got ${along}`);
    }
    const radial = finiteNumber(g, 'radial', `${at}.offHandGrip`);
    if (radial < 0) throw new TuningDataError(`${at}.offHandGrip.radial must be >= 0, got ${radial}`);
    offHandGrip = { along, around: finiteNumber(g, 'around', `${at}.offHandGrip`), radial };
  } else if (o.offHandGrip !== undefined) {
    throw new TuningDataError(`${at}.offHandGrip is only for a two-handed Weapon (grip is ${grip})`);
  }

  const head = o.head === undefined ? length : positiveNumber(o, 'head', at);
  if (head > length) throw new TuningDataError(`${at}.head must be at most length (${length}), got ${head}`);
  const shaftDamage = o.shaftDamage === undefined ? 1 : finiteNumber(o, 'shaftDamage', at);
  if (shaftDamage < 0 || shaftDamage > 1) throw new TuningDataError(`${at}.shaftDamage must be between 0 and 1, got ${shaftDamage}`);
  if (o.cuts !== undefined && typeof o.cuts !== 'boolean') throw new TuningDataError(`${at}.cuts must be true or false, got ${JSON.stringify(o.cuts)}`);
  const cuts = o.cuts ?? true;
  let blockImpact: WeaponBlockImpact = { dealt: 1, taken: 1, breakAt: 0, breakSlide: 0, breakSlideTicks: 1 };
  if (o.blockImpact !== undefined) {
    const where = `${at}.blockImpact`;
    const b = record(o.blockImpact, where);
    const nonNegative = (key: string, fallback: number) => {
      if (b[key] === undefined) return fallback;
      const v = finiteNumber(b, key, where);
      if (v < 0) throw new TuningDataError(`${where}.${key} must be >= 0, got ${v}`);
      return v;
    };
    const breakAt = nonNegative('breakAt', 0);
    const breakSlide = nonNegative('breakSlide', 0);
    const breakSlideTicks = nonNegative('breakSlideTicks', 1);
    if (breakAt > 0 && (!Number.isInteger(breakSlideTicks) || breakSlideTicks < 1)) {
      throw new TuningDataError(`${where}.breakSlideTicks must be an integer >= 1, got ${breakSlideTicks}`);
    }
    blockImpact = { dealt: positiveNumber(b, 'dealt', where), taken: positiveNumber(b, 'taken', where), breakAt, breakSlide, breakSlideTicks };
  }
  let heavyBlow = NO_HEAVY_BLOW;
  if (o.heavyBlow !== undefined) {
    const where = `${at}.heavyBlow`;
    const h = record(o.heavyBlow, where);
    const atLeast = (key: string, min: number) => {
      const v = finiteNumber(h, key, where);
      if (v < min) throw new TuningDataError(`${where}.${key} must be >= ${min}, got ${v}`);
      return v;
    };
    const ticks = (key: string) => {
      const v = atLeast(key, 1);
      if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number of Ticks, got ${v}`);
      return v;
    };
    if (h.legSweep !== undefined && typeof h.legSweep !== 'boolean') throw new TuningDataError(`${where}.legSweep must be true or false, got ${JSON.stringify(h.legSweep)}`);
    heavyBlow = {
      speed: atLeast('speed', 0),
      knockdownSlide: atLeast('knockdownSlide', 0),
      knockdownSlideTicks: ticks('knockdownSlideTicks'),
      blockSlide: atLeast('blockSlide', 0),
      blockSlideTicks: ticks('blockSlideTicks'),
      ...(h.legSweep === true ? { legSweep: true } : {}),
    };
  }

  let tempo = UNIT_TEMPO;
  if (o.tempo !== undefined) {
    const where = `${at}.tempo`;
    const t = record(o.tempo, where);
    tempo = { windUp: positiveNumber(t, 'windUp', where), release: positiveNumber(t, 'release', where), recovery: positiveNumber(t, 'recovery', where) };
  }

  let spinUp: WeaponSpinUp | undefined;
  if (o.spinUp !== undefined) {
    const where = `${at}.spinUp`;
    const sp = record(o.spinUp, where);
    const from = positiveNumber(sp, 'from', where);
    const to = positiveNumber(sp, 'to', where);
    if (to < from) throw new TuningDataError(`${where}.to must be >= from (${from}), got ${to}`);
    spinUp = { seconds: positiveNumber(sp, 'seconds', where), from, to };
  }

  let lunge: WeaponLunge | undefined;
  if (o.lunge !== undefined) {
    const where = `${at}.lunge`;
    const l = record(o.lunge, where);
    const ticks = positiveNumber(l, 'ticks', where);
    if (!Number.isInteger(ticks)) throw new TuningDataError(`${where}.ticks must be a whole number of Ticks, got ${ticks}`);
    lunge = { distance: positiveNumber(l, 'distance', where), ticks };
  }
  let riposte: WeaponRiposte | undefined;
  if (o.riposte !== undefined) {
    const where = `${at}.riposte`;
    const r = record(o.riposte, where);
    riposte = { seconds: positiveNumber(r, 'seconds', where), windUp: positiveNumber(r, 'windUp', where) };
  }

  const sheatheAt = `${at}.sheathe`;
  if (o.sheathe === undefined) throw new TuningDataError(`${sheatheAt} is required`);
  const sh = record(o.sheathe, sheatheAt);
  const vec3 = (key: string): Vec3 => {
    const v = record(sh[key], `${sheatheAt}.${key}`);
    return { x: finiteNumber(v, 'x', `${sheatheAt}.${key}`), y: finiteNumber(v, 'y', `${sheatheAt}.${key}`), z: finiteNumber(v, 'z', `${sheatheAt}.${key}`) };
  };
  const sheathe: WeaponSheathe = { slot: oneOf(sh, 'slot', sheatheAt, SHEATHE_SLOTS), offset: vec3('offset'), rotation: vec3('rotation') };

  let shield: WeaponShield | undefined;
  if (o.shield !== undefined) {
    const where = `${at}.shield`;
    if (grip !== 'oneHanded') throw new TuningDataError(`${where} is only for a one-handed Weapon (grip is ${grip}): the off hand carries it`);
    const sd = record(o.shield, where);
    shield = {
      radius: positiveNumber(sd, 'radius', where),
      thickness: positiveNumber(sd, 'thickness', where),
      along: nonNegativeNumber(sd, 'along', where),
      standoff: nonNegativeNumber(sd, 'standoff', where),
      raiseSeconds: nonNegativeNumber(sd, 'raiseSeconds', where),
      lowerSeconds: nonNegativeNumber(sd, 'lowerSeconds', where),
      blockWalkFactor: positiveNumber(sd, 'blockWalkFactor', where),
      heavyBlockSlide: positiveNumber(sd, 'heavyBlockSlide', where),
    };
  }

  let attacks: Direction[] | undefined;
  if (o.attacks !== undefined) {
    const list = o.attacks;
    if (!Array.isArray(list) || list.some((d) => !(DIRECTIONS as readonly unknown[]).includes(d)) || new Set(list).size !== list.length) {
      throw new TuningDataError(`${at}.attacks must list distinct Directions (${DIRECTIONS.join(', ')}), got ${JSON.stringify(list)}`);
    }
    if (!list.includes('Overhead')) throw new TuningDataError(`${at}.attacks must include Overhead (an Attack it lacks falls back to it)`);
    // In the roster's Direction order, and absent when it is all four, so a file listing them all reads as one that lists none.
    attacks = list.length === DIRECTIONS.length ? undefined : DIRECTIONS.filter((d) => list.includes(d));
  }
  const special = o.special === undefined ? undefined : nonEmptyString(o, 'special', at);
  const look = oneOf(o, 'look', at, WEAPON_LOOKS, 'sword');
  let chain: number | undefined;
  if (o.chain !== undefined) {
    chain = nonNegativeNumber(o, 'chain', at);
    if (chain + head >= length) throw new TuningDataError(`${at}.chain plus head must be shorter than length (${length}), got ${chain} + ${head}`);
  }

  let walkCarry: WeaponWalkCarry | undefined;
  if (o.walkCarry !== undefined) {
    const where = `${at}.walkCarry`;
    const wc = record(o.walkCarry, where);
    walkCarry = { bob: nonNegativeNumber(wc, 'bob', where), swing: nonNegativeNumber(wc, 'swing', where), tilt: finiteNumber(wc, 'tilt', where) };
  }

  let loot: WeaponLoot | undefined;
  if (o.loot !== undefined) {
    const where = `${at}.loot`;
    const l = record(o.loot, where);
    for (const key of Object.keys(l)) if (key !== 'effects') throw new TuningDataError(`${where}: unknown key "${key}" (have: effects)`);
    const effects = l.effects === undefined ? {} : parseRelicEffects(l.effects, `${where}.effects`);
    if (Object.keys(effects).length > 0) loot = { effects };
  }

  return {
    name,
    grip,
    length,
    damage: positiveNumber(o, 'damage', at),
    speed: positiveNumber(o, 'speed', at),
    gripLength,
    ...(offHandGrip ? { offHandGrip } : {}),
    head,
    shaftDamage,
    cuts,
    blockImpact,
    heavyBlow,
    tempo,
    ...(spinUp ? { spinUp } : {}),
    ...(lunge ? { lunge } : {}),
    ...(riposte ? { riposte } : {}),
    sheathe,
    ...(shield ? { shield } : {}),
    ...(attacks ? { attacks } : {}),
    ...(special ? { special } : {}),
    look,
    ...(chain === undefined ? {} : { chain }),
    ...(walkCarry ? { walkCarry } : {}),
    ...(loot ? { loot } : {}),
  };
}

/** Stable, diff-friendly JSON for a Weapon file (every field, 2-space indent, trailing newline). */
export function serializeWeapon(w: WeaponTuning): string {
  const out: Record<string, unknown> = {
    name: w.name,
    grip: w.grip,
    length: w.length,
    damage: w.damage,
    speed: w.speed,
    gripLength: w.gripLength,
  };
  if (w.offHandGrip) out.offHandGrip = { along: w.offHandGrip.along, around: w.offHandGrip.around, radial: w.offHandGrip.radial };
  Object.assign(out, { head: w.head, shaftDamage: w.shaftDamage });
  // Written only for a Weapon that does not cut, like a missing `heavyBlow`: the cutting default stays out of the file.
  if (!w.cuts) out.cuts = false;
  // The Block Break fields are written only for a Weapon that has one (the Dagger), so the other Weapon files stay as they are.
  const { breakAt, breakSlide, breakSlideTicks } = w.blockImpact;
  out.blockImpact = { dealt: w.blockImpact.dealt, taken: w.blockImpact.taken, ...(breakAt > 0 ? { breakAt, breakSlide, breakSlideTicks } : {}) };
  if (w.heavyBlow.speed > 0) out.heavyBlow = { ...w.heavyBlow };
  out.tempo = { windUp: w.tempo.windUp, release: w.tempo.release, recovery: w.tempo.recovery };
  // Written only for a Weapon that has one (the Flail), so the other Weapon files stay as they are.
  if (w.spinUp) out.spinUp = { seconds: w.spinUp.seconds, from: w.spinUp.from, to: w.spinUp.to };
  // Written only for a Weapon that has them (the Rapier), so the other Weapon files stay as they are.
  if (w.lunge) out.lunge = { distance: w.lunge.distance, ticks: w.lunge.ticks };
  if (w.riposte) out.riposte = { seconds: w.riposte.seconds, windUp: w.riposte.windUp };
  out.sheathe = { slot: w.sheathe.slot, offset: { ...w.sheathe.offset }, rotation: { ...w.sheathe.rotation } };
  // Written only for a Weapon that has one (the Sword and Shield), so the other Weapon files stay as they are.
  if (w.shield) out.shield = { radius: w.shield.radius, thickness: w.shield.thickness, along: w.shield.along, standoff: w.shield.standoff, raiseSeconds: w.shield.raiseSeconds, lowerSeconds: w.shield.lowerSeconds, blockWalkFactor: w.shield.blockWalkFactor, heavyBlockSlide: w.shield.heavyBlockSlide };
  // Written only for a Weapon that lacks a Direction, so the other Weapon files stay as they are.
  if (w.attacks && w.attacks.length < DIRECTIONS.length) out.attacks = [...w.attacks];
  // Written only for a Weapon that has one (all but the Flail).
  if (w.special) out.special = w.special;
  out.look = w.look;
  if (w.chain !== undefined) out.chain = w.chain;
  // Written only for a Weapon that has one (the Twin Swords), so the other Weapon files stay as they are.
  if (w.walkCarry) out.walkCarry = { bob: w.walkCarry.bob, swing: w.walkCarry.swing, tilt: w.walkCarry.tilt };
  // Written last, and only for a Weapon with an effect, so a Weapon file without one keeps its bytes.
  if (w.loot && Object.keys(w.loot.effects).length > 0) out.loot = { effects: { ...w.loot.effects } };
  return `${JSON.stringify(out, null, 2)}\n`;
}
