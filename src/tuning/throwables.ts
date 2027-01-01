/**
 * Throwables (docs/plans/throwables.md): the kind of thrown weapon a Fighter carries. Throwing Knives are the default and live in
 * data/dagger.json (`dagger`, with the Throw's own settings: the hold, the walk, the Slow); every other kind lives in
 * data/throwables.json (`throwables`, keyed by name). Each kind flies and strikes by its own rules: what a Hit does (`onHit`),
 * whether only a shield Blocks it (`shieldOnly`), whether it cuts on through the Fighters it hits (`pierces`) and whether it
 * wounds the thrower's teammates (`friendlyFire`). What is thrown but never carried (a cast's cards) flies by the same rules and lives in
 * data/projectiles.json (`projectiles`): no Throwable, so nobody carries, picks up, swaps or is offered one. Distances in metres, speeds in m/s, times in Ticks, angles in degrees.
 */
import { finiteNumber, nonEmptyString, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

/** The default Throwable, every Fighter's unless it is given another: the Throwing Knives (data/dagger.json). */
export const THROWING_KNIVES = 'Throwing Knives';

/** What a Throwable's Hit does beside its damage. */
export const THROWABLE_ON_HIT = ['slow', 'knockdown', 'stagger', 'hook'] as const;
export type ThrowableOnHit = (typeof THROWABLE_ON_HIT)[number];

/** How a Throwable is drawn and heard (render-only): a small blade spinning end over end, a long shaft flying point first, a big star spinning flat, an iron hook on a rope, a firework rocket shot from a shouldered cannon, a playing card spinning flat (`src/render/cards.ts`), a boulder heaved by a giant. */
export const THROWABLE_LOOKS = ['dagger', 'spear', 'fuma', 'hook', 'rocket', 'card', 'boulder'] as const;
export type ThrowableLook = (typeof THROWABLE_LOOKS)[number];

/** What is never carried may also be a crescent of light: one with an `arc`, and only that (`src/render/waveView.ts`). */
const PROJECTILE_LOOKS = [...THROWABLE_LOOKS, 'crescent'] as const;
export type ProjectileLook = (typeof PROJECTILE_LOOKS)[number];

/**
 * What makes one in flight a wave (`src/sim/wave.ts`): not a point but a line across its way, bowed like a crescent, that flies straight
 * the way it was aimed. Its thrower's Size does not change it: one sent level is to be Ducked if high, Jumped if low.
 */
export interface ArcTuning {
  /** How wide (m) it is across its flight, from end to end: all of it cuts. */
  readonly width: number;
  /** How far (m) its ends trail behind its middle. */
  readonly bow: number;
  /** How far (degrees) it leans, the end its swing began at the higher. */
  readonly tilt: number;
  /** How high (m) over its Fighter's feet its middle leaves, sent by a swing made standing, and by a crouched one. */
  readonly high: number;
  readonly low: number;
  /** Its victim is Staggered for this many times shorter than by a blade: it is struck from too far off for anyone to follow it up. */
  readonly staggerPace: number;
}

/**
 * The rope of an `onHit` hook Throwable (`src/sim/hook.ts`): its thrower holds the other end, and can do nothing but turn and walk slowly while it is out. Whom it
 * catches is dragged to the thrower's feet.
 */
export interface TetherTuning {
  /** How far (m) from its thrower it flies before the rope is out and it drops. */
  readonly reach: number;
  /** The share of its walk speed the thrower keeps while it is out. */
  readonly walkFactor: number;
  /** How fast (m/s) it drags its victim in. */
  readonly haulSpeed: number;
  /** How far (m) beyond touching bodies the victim is brought to a stop. */
  readonly gap: number;
  /** Its Wind-up held this long (s) at its held pose, it is charged: thrown, no Block stops it, not even a shield's. At most `dagger.maxHoldTicks`, or it never is. */
  readonly chargeSeconds: number;
}

/**
 * The explosion of a Throwable that blows up wherever it stops (`src/sim/blast.ts`): on a Fighter, a shield, a Wall, the ground, or in mid-air as its Ticks run out.
 * Everyone it reaches is knocked down away from it (by the kind's `knockdownSlide`), its thrower and the thrower's teammates too.
 */
export interface BlastTuning {
  /** How far (m) from its middle to the near side of a body it still reaches. */
  readonly radius: number;
  /** What it does to each it reaches, but the one struck directly (which takes the kind's `damage` instead). */
  readonly damage: number;
  /**
   * It does not go off as it lands: it sticks there (in a body, a shield that Blocked it, a Wall or the floor) and goes off this many Ticks later (`src/sim/lodged.ts`). The one it
   * strikes takes the kind's `damage` then, and stays on its feet; the explosion spares nobody. A Block without a shield turns it aside for good. Absent: it explodes at once.
   */
  readonly fuse?: number;
}

/** The kickback of a Throwable that throws its thrower back as it leaves (the Fireworks Cannon): a Slide on the ground; in the air, as much speed added to its flight. */
export interface KickbackTuning {
  /** How far (m) it drives its thrower back, straight away from where it faces, and over how many Ticks. */
  readonly distance: number;
  readonly ticks: number;
}

/**
 * One kind of thing in flight: how it flies and what it does when it reaches a Fighter. Every Throwable is one (`ThrowableTuning`); what is thrown but
 * never carried, a cast's (docs/plans/specials.md), is one of data/projectiles.json's (`projectiles`), which may set the optional rules too.
 */
export interface ProjectileTuning {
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
  /** What a Hit does beside its damage: `slow` a Stagger and the Slow, `knockdown` a Knockdown (wherever its victim is), `stagger` a Stagger, `hook` a Knockdown dragged to the thrower's feet (`tether`). In the air any Hit knocks down. */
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
  readonly look: ProjectileLook;
  /** `onHit` slow: the Slow of its own it leaves, the share of its speed its victim keeps (0 to 1) and for how many Ticks. Absent: the Throwing Knives'. */
  readonly slow?: { readonly factor: number; readonly ticks: number };
  /** Thrown several at once: how many of one throw one Fighter may be Hit by, or Block. The rest that reach it stop at its body and do nothing. Absent: every one. */
  readonly perVictim?: number;
  /** Absent: a point in flight. A wave has no Hit Zones to aim at: its Hits do its `damage` wherever they land, and a shield held up Blocks it whenever it was raised. */
  readonly arc?: ArcTuning;
  /** It explodes where it stops, rather than sticking there (a Throwable's only). */
  readonly blast?: BlastTuning;
}

/** One kind of Throwable: its ammo, the Motion it is thrown with, its flight and what it does when it reaches a Fighter. */
export interface ThrowableTuning extends ProjectileTuning {
  /** How many a Fighter carries per Duel (a kill gives one back, never above this plus its `daggers` Mod; in a Delve, every `delveKills` kills). */
  readonly count: number;
  /** In a Delve, how many kills give one back (a whole number, 1 or more; absent: 1). Elsewhere every kill gives one back. */
  readonly delveKills: number;
  /** The Throw Motion it is thrown with (its Wind-up, Release and Recovery). With a `tether`, what follows its `releaseEnd` marker is the haul, played round and round. */
  readonly motion: string;
  readonly look: ThrowableLook;
  /** Only a giant carries it (a Delver Variant): nobody else finds, picks or is offered it. */
  readonly giantOnly?: true;
  /** `onHit` hook, and only that: the rope it is thrown on. */
  readonly tether?: TetherTuning;
  /** Absent: throwing it does not move its thrower. */
  readonly kickback?: KickbackTuning;
}

/** The Throwing Knives' fixed rules (data/dagger.json holds only their numbers). */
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

/** What every kind in flight has, read from its record `t` at `where`. */
function parseFlight<L extends ProjectileLook>(t: Record<string, unknown>, where: string, looks: readonly L[]): { readonly look: L } & Omit<ProjectileTuning, 'look' | 'homingCone' | 'homingRange' | 'homingTurn' | 'slow' | 'perVictim' | 'arc' | 'blast'> {
  const onHit = t.onHit;
  if (typeof onHit !== 'string' || !(THROWABLE_ON_HIT as readonly string[]).includes(onHit)) throw new TuningDataError(`${where}.onHit must be one of ${THROWABLE_ON_HIT.join(', ')}, got ${JSON.stringify(onHit)}`);
  const look = t.look;
  if (typeof look !== 'string' || !(looks as readonly string[]).includes(look)) throw new TuningDataError(`${where}.look must be one of ${looks.join(', ')}, got ${JSON.stringify(look)}`);
  const knockdown = onHit === 'knockdown';
  return {
    speed: positiveNumber(t, 'speed', where),
    gravity: finiteNumber(t, 'gravity', where),
    loft: finiteNumber(t, 'loft', where),
    radius: positiveNumber(t, 'radius', where),
    maxTicks: wholeCount(t, 'maxTicks', where),
    damage: finiteNumber(t, 'damage', where),
    blockImpact: finiteNumber(t, 'blockImpact', where),
    onHit: onHit as ThrowableOnHit,
    knockdownSlide: knockdown ? positiveNumber(t, 'knockdownSlide', where) : 0,
    knockdownSlideTicks: knockdown ? wholeCount(t, 'knockdownSlideTicks', where) : 0,
    shieldOnly: bool(t, 'shieldOnly', where),
    pierces: bool(t, 'pierces', where),
    friendlyFire: bool(t, 'friendlyFire', where),
    bounces: bounceCount(t, where),
    look: look as L,
  };
}

/** The `tether` of the Throwable at `where`, whose `flight` must be a hook's: it stops at the first body or Wall. */
function parseTether(raw: unknown, where: string, { pierces, bounces, friendlyFire }: Pick<ProjectileTuning, 'pierces' | 'bounces' | 'friendlyFire'>): TetherTuning {
  if (pierces || bounces !== 0 || friendlyFire) throw new TuningDataError(`${where} needs pierces and friendlyFire false, and bounces 0`);
  const t = record(raw, where);
  const walkFactor = nonNegativeNumber(t, 'walkFactor', where);
  if (walkFactor > 1) throw new TuningDataError(`${where}.walkFactor must be at most 1, got ${walkFactor}`);
  return { reach: positiveNumber(t, 'reach', where), walkFactor, haulSpeed: positiveNumber(t, 'haulSpeed', where), gap: nonNegativeNumber(t, 'gap', where), chargeSeconds: positiveNumber(t, 'chargeSeconds', where) };
}

/** The `blast` of the Throwable at `where`, whose `flight` must stop at the first thing it meets, and knock down whoever it reaches, friend or foe (one with a `fuse` flies past friends: only its explosion spares none). */
function parseBlast(raw: unknown, where: string, { onHit, pierces, bounces, friendlyFire }: Pick<ProjectileTuning, 'onHit' | 'pierces' | 'bounces' | 'friendlyFire'>): BlastTuning {
  const b = record(raw, where);
  if (onHit !== 'knockdown' || pierces || bounces !== 0 || !(friendlyFire || b.fuse !== undefined)) throw new TuningDataError(`${where} needs onHit "knockdown", pierces false, bounces 0 and friendlyFire true`);
  return { radius: positiveNumber(b, 'radius', where), damage: nonNegativeNumber(b, 'damage', where), ...(b.fuse === undefined ? {} : { fuse: wholeCount(b, 'fuse', where) }) };
}

function parseKickback(raw: unknown, where: string): KickbackTuning {
  const k = record(raw, where);
  return { distance: positiveNumber(k, 'distance', where), ticks: wholeCount(k, 'ticks', where) };
}

/** One Throwable of data/throwables.json. `motions` are the default Motions' names: its Throw Motion must be one of them. */
function parseThrowable(raw: unknown, where: string, motions: readonly string[]): ThrowableTuning {
  const t = record(raw, where);
  const flight = parseFlight(t, where, THROWABLE_LOOKS);
  const motion = nonEmptyString(t, 'motion', where);
  if (!motions.includes(motion)) throw new TuningDataError(`${where}.motion: no Motion "${motion}" in data/motions/`);
  if ((flight.onHit === 'hook') !== (t.tether !== undefined)) throw new TuningDataError(`${where}: onHit "hook" and a tether go together`);
  if (t.giantOnly !== undefined && t.giantOnly !== true) throw new TuningDataError(`${where}.giantOnly must be true, or absent, got ${JSON.stringify(t.giantOnly)}`);
  return {
    count: wholeCount(t, 'count', where),
    ...(t.giantOnly === true && { giantOnly: true as const }),
    delveKills: delveKillCount(t, where),
    ...flight,
    homingCone: finiteNumber(t, 'homingCone', where),
    homingRange: finiteNumber(t, 'homingRange', where),
    homingTurn: finiteNumber(t, 'homingTurn', where),
    motion,
    ...(t.tether === undefined ? {} : { tether: parseTether(t.tether, `${where}.tether`, flight) }),
    ...(t.blast === undefined ? {} : { blast: parseBlast(t.blast, `${where}.blast`, flight) }),
    ...(t.kickback === undefined ? {} : { kickback: parseKickback(t.kickback, `${where}.kickback`) }),
  };
}

/** The `arc` of the projectile at `where`, whose `flight` must be a wave's: it cuts on through all, and nothing pulls it down or bounces it. */
function parseArc(raw: unknown, where: string, { gravity, loft, bounces, pierces }: Pick<ProjectileTuning, 'gravity' | 'loft' | 'bounces' | 'pierces'>): ArcTuning {
  if (!pierces || gravity !== 0 || loft !== 0 || bounces !== 0) throw new TuningDataError(`${where} needs pierces true, and gravity, loft and bounces 0`);
  const a = record(raw, where);
  const tilt = finiteNumber(a, 'tilt', where);
  if (Math.abs(tilt) >= 90) throw new TuningDataError(`${where}.tilt must be under 90 either way, got ${tilt}`);
  return { width: positiveNumber(a, 'width', where), bow: nonNegativeNumber(a, 'bow', where), tilt, high: positiveNumber(a, 'high', where), low: positiveNumber(a, 'low', where), staggerPace: positiveNumber(a, 'staggerPace', where) };
}

/** One projectile of data/projectiles.json: it may home (all three `homing` numbers, or none; never a wave), and have a Slow of its own, a limit on how many of a throw one Fighter takes, and be a wave (`arc`). */
function parseProjectile(raw: unknown, where: string): ProjectileTuning {
  const t = record(raw, where);
  const flight = parseFlight(t, where, PROJECTILE_LOOKS);
  let slow: ProjectileTuning['slow'];
  if (t.slow !== undefined) {
    const s = record(t.slow, `${where}.slow`);
    const factor = positiveNumber(s, 'factor', `${where}.slow`);
    if (factor > 1) throw new TuningDataError(`${where}.slow.factor must be at most 1, got ${factor}`);
    if (flight.onHit !== 'slow') throw new TuningDataError(`${where}.slow needs onHit "slow", got ${JSON.stringify(flight.onHit)}`);
    slow = { factor, ticks: wholeCount(s, 'ticks', `${where}.slow`) };
  }
  if (flight.onHit === 'hook') throw new TuningDataError(`${where}.onHit: only a Throwable is thrown on a rope`);
  if (t.blast !== undefined) throw new TuningDataError(`${where}.blast: only a Throwable explodes`);
  if (t.perVictim !== undefined && flight.pierces) throw new TuningDataError(`${where}.perVictim: one that pierces cuts each Fighter once already`);
  if ((flight.look === 'crescent') !== (t.arc !== undefined)) throw new TuningDataError(`${where}: the look "crescent" and an arc go together`);
  const arc = t.arc === undefined ? undefined : parseArc(t.arc, `${where}.arc`, flight);
  const homes = ['homingCone', 'homingRange', 'homingTurn'].some((key) => t[key] !== undefined && t[key] !== 0);
  if (homes && arc) throw new TuningDataError(`${where}: a wave (arc) does not home`);
  const homing = (key: string) => (homes ? positiveNumber(t, key, where) : 0);
  return { ...flight, homingCone: homing('homingCone'), homingRange: homing('homingRange'), homingTurn: homing('homingTurn'), ...(slow && { slow }), ...(t.perVictim === undefined ? {} : { perVictim: wholeCount(t, 'perVictim', where) }), ...(arc && { arc }) };
}

/** data/projectiles.json: what is thrown but never carried, keyed by name (none a Throwable's of `throwables`), in file order. Absent: none. */
export function parseProjectiles(raw: unknown, throwables: readonly string[]): Readonly<Record<string, ProjectileTuning>> {
  if (raw === undefined) return {};
  const all = record(raw, 'projectiles');
  return Object.fromEntries(
    Object.entries(all).map(([name, t]) => {
      if (throwables.includes(name)) throw new TuningDataError(`projectiles: "${name}" is a Throwable already`);
      return [name, parseProjectile(t, `projectiles.${name}`)];
    }),
  );
}

/** data/throwables.json: every Throwable but the Throwing Knives, keyed by name, in file order. Absent: none. */
export function parseThrowables(raw: unknown, motions: readonly string[]): Readonly<Record<string, ThrowableTuning>> {
  if (raw === undefined) return {};
  const all = record(raw, 'throwables');
  if (THROWING_KNIVES in all) throw new TuningDataError(`throwables: "${THROWING_KNIVES}" live in data/dagger.json`);
  return Object.fromEntries(Object.entries(all).map(([name, t]) => [name, parseThrowable(t, `throwables.${name}`, motions)]));
}
