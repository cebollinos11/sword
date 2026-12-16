/**
 * Throwables (docs/plans/throwables.md): the kind of thrown weapon a Fighter carries. Throwing Daggers are the default and live in
 * data/dagger.json (`dagger`, with the Throw's own settings: the hold, the walk, the Slow); every other kind lives in
 * data/throwables.json (`throwables`, keyed by name). Each kind flies and strikes by its own rules: what a Hit does (`onHit`),
 * whether only a shield Blocks it (`shieldOnly`), whether it cuts on through the Fighters it hits (`pierces`) and whether it
 * wounds the thrower's teammates (`friendlyFire`). Distances in metres, speeds in m/s, times in Ticks, angles in degrees.
 */
import { finiteNumber, nonEmptyString, positiveNumber, record, TuningDataError } from './validate';

/** The default Throwable, every Fighter's unless it is given another: the Throwing Daggers (data/dagger.json). */
export const THROWING_DAGGERS = 'Throwing Daggers';

/** What a Throwable's Hit does beside its damage. */
export const THROWABLE_ON_HIT = ['slow', 'knockdown', 'stagger'] as const;
export type ThrowableOnHit = (typeof THROWABLE_ON_HIT)[number];

/** How a Throwable is drawn and heard (render-only): a small blade spinning end over end, a long shaft flying point first, a big star spinning flat. */
export const THROWABLE_LOOKS = ['dagger', 'spear', 'fuma'] as const;
export type ThrowableLook = (typeof THROWABLE_LOOKS)[number];

/** One kind of Throwable: its ammo, its flight and what it does when it reaches a Fighter. */
export interface ThrowableTuning {
  /** How many a Fighter carries per Duel (a kill gives one back, never above this plus its `daggers` Mod; in a Delve, every `delveKills` kills). */
  readonly count: number;
  /** In a Delve, how many kills give one back (a whole number, 1 or more; absent: 1). Elsewhere every kill gives one back. */
  readonly delveKills: number;
  /** Launch speed (m/s). */
  readonly speed: number;
  /** Gravity on it in flight (m/s²). */
  readonly gravity: number;
  /** Upward loft (degrees) added to the thrower's aim. */
  readonly loft: number;
  /** Homing: it only turns toward an enemy within this angle (degrees) of its heading... */
  readonly homingCone: number;
  /** ...and this distance (m) of it... */
  readonly homingRange: number;
  /** ...and by at most this many degrees a second. 0 = it never homes. */
  readonly homingTurn: number;
  /** Padding (m) around its path when it is swept against Hit Zones: how far from its centre it still cuts. */
  readonly radius: number;
  /** Ticks in flight before it drops out of the Simulation. */
  readonly maxTicks: number;
  /** Damage of a Hit, before the Hit Zone multiplier. */
  readonly damage: number;
  /** How hard a Blocked one shakes the defender's sword hand, as a share of a full Block Impact. */
  readonly blockImpact: number;
  /** The Throw Motion it is thrown with (its Wind-up, Release and Recovery). */
  readonly motion: string;
  /** What a Hit does beside its damage: `slow` a Stagger and the Slow, `knockdown` a Knockdown (wherever its victim is), `stagger` a Stagger. In the air any Hit knocks down. */
  readonly onHit: ThrowableOnHit;
  /** `onHit` knockdown: how far (m) and over how many Ticks it pushes its victim along its flight. */
  readonly knockdownSlide: number;
  readonly knockdownSlideTicks: number;
  /** Only a shield Blocks it: every other Block lets it through. */
  readonly shieldOnly: boolean;
  /** It cuts on through every Fighter it hits (each once), stopping only at a Wall, a Walk Surface (past its `bounces`), a shield's Block or the end of its Ticks. */
  readonly pierces: boolean;
  /** It wounds the thrower's teammates too (never the thrower). */
  readonly friendlyFire: boolean;
  /** How many times it bounces off a Wall or a Walk Surface (mirrored off it, at the same speed) before the next one stops it. 0 = it sticks in the first. */
  readonly bounces: number;
  /** How it is drawn, in the hand and in flight, and how it sounds. */
  readonly look: ThrowableLook;
}

/** The Throwing Daggers' fixed rules (data/dagger.json holds only their numbers). */
export const DAGGER_RULES = {
  motion: 'Throw',
  onHit: 'slow',
  knockdownSlide: 0,
  knockdownSlideTicks: 0,
  shieldOnly: false,
  pierces: false,
  friendlyFire: false,
  bounces: 0,
  look: 'dagger',
} as const satisfies Partial<ThrowableTuning>;

function wholeCount(obj: Record<string, unknown>, key: string, where: string): number {
  const v = positiveNumber(obj, key, where);
  if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number, got ${v}`);
  return v;
}

function bool(obj: Record<string, unknown>, key: string, where: string): boolean {
  const v = obj[key];
  if (typeof v !== 'boolean') throw new TuningDataError(`${where}.${key} must be true or false, got ${JSON.stringify(v)}`);
  return v;
}

/** `bounces`: a whole number, 0 or more; absent, 0. */
function bounceCount(obj: Record<string, unknown>, where: string): number {
  if (obj.bounces === undefined) return 0;
  const v = finiteNumber(obj, 'bounces', where);
  if (!Number.isInteger(v) || v < 0) throw new TuningDataError(`${where}.bounces must be a whole number, 0 or more, got ${v}`);
  return v;
}

/** `delveKills`: a whole number, 1 or more; absent, 1. */
export function delveKillCount(obj: Record<string, unknown>, where: string): number {
  return obj.delveKills === undefined ? 1 : wholeCount(obj, 'delveKills', where);
}

/** One Throwable of data/throwables.json. `motions` are the default Motions' names: its Throw Motion must be one of them. */
function parseThrowable(raw: unknown, where: string, motions: readonly string[]): ThrowableTuning {
  const t = record(raw, where);
  const onHit = t.onHit;
  if (typeof onHit !== 'string' || !(THROWABLE_ON_HIT as readonly string[]).includes(onHit)) throw new TuningDataError(`${where}.onHit must be one of ${THROWABLE_ON_HIT.join(', ')}, got ${JSON.stringify(onHit)}`);
  const motion = nonEmptyString(t, 'motion', where);
  if (!motions.includes(motion)) throw new TuningDataError(`${where}.motion: no Motion "${motion}" in data/motions/`);
  const look = t.look;
  if (typeof look !== 'string' || !(THROWABLE_LOOKS as readonly string[]).includes(look)) throw new TuningDataError(`${where}.look must be one of ${THROWABLE_LOOKS.join(', ')}, got ${JSON.stringify(look)}`);
  const knockdown = onHit === 'knockdown';
  return {
    count: wholeCount(t, 'count', where),
    delveKills: delveKillCount(t, where),
    speed: positiveNumber(t, 'speed', where),
    gravity: finiteNumber(t, 'gravity', where),
    loft: finiteNumber(t, 'loft', where),
    homingCone: finiteNumber(t, 'homingCone', where),
    homingRange: finiteNumber(t, 'homingRange', where),
    homingTurn: finiteNumber(t, 'homingTurn', where),
    radius: positiveNumber(t, 'radius', where),
    maxTicks: wholeCount(t, 'maxTicks', where),
    damage: finiteNumber(t, 'damage', where),
    blockImpact: finiteNumber(t, 'blockImpact', where),
    motion,
    onHit: onHit as ThrowableOnHit,
    knockdownSlide: knockdown ? positiveNumber(t, 'knockdownSlide', where) : 0,
    knockdownSlideTicks: knockdown ? wholeCount(t, 'knockdownSlideTicks', where) : 0,
    shieldOnly: bool(t, 'shieldOnly', where),
    pierces: bool(t, 'pierces', where),
    friendlyFire: bool(t, 'friendlyFire', where),
    bounces: bounceCount(t, where),
    look: look as ThrowableLook,
  };
}

/** data/throwables.json: every Throwable but the Throwing Daggers, keyed by name, in file order. Absent: none. */
export function parseThrowables(raw: unknown, motions: readonly string[]): Readonly<Record<string, ThrowableTuning>> {
  if (raw === undefined) return {};
  const all = record(raw, 'throwables');
  if (THROWING_DAGGERS in all) throw new TuningDataError(`throwables: "${THROWING_DAGGERS}" live in data/dagger.json`);
  return Object.fromEntries(Object.entries(all).map(([name, t]) => [name, parseThrowable(t, `throwables.${name}`, motions)]));
}
