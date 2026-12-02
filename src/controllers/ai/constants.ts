/**
 * The AI's distances, timings and rates that more than one part of it reads. One part's own sit beside it.
 */
import type { Direction, Vec2 } from '../../sim';

/** It fights (attacks, backs off) only an enemy whose feet are within this height of its own (m). */
export const LEVEL = 0.5;

/** It defends against an Attack from an enemy whose feet are within this height of its own (m): a blade reaches up or down a stair. */
export const DEFEND_LEVEL = 1.0;

/** Its own Wind-up Releasing at least this many Ticks before an attacker's is clearly ahead (`pressAhead`): it swings on. */
export const PRESS_AHEAD_LEAD = 10;

/** A Thrust reaches this much (m) further than a swing. */
export const THRUST_REACH = 0.15;

/** From this far (m) beyond its reach it may step in and swing into an Attack, holding the Wind-up while it closes. */
export const SWING_IN = 0.7;

/** It holds a Wind-up for at most this many Ticks while it closes in. */
export const SWING_IN_HOLD = 22;

/** Hovering, it stands this far (m) beyond the longer reach. */
export const HOVER_MARGIN = 0.25;

/** Disengaging, it backs off to this far (m) beyond the longer reach. */
export const DISENGAGE_MARGIN = 1.0;

/** A Chamber is pressed this many Ticks into the incoming Release (1 = its first Tick). */
export const CHAMBER_AT = 2;

/**
 * The Chamber timing error, part of the human feel (only with `humanMistakes`, so Easy, Normal and Hard play as they did): a
 * planned Chamber's press moves by up to this many Ticks × `mistakeRate`, either way (rounded to whole Ticks; never onto the
 * Tick it is planned on or before). Rolled once per Chamber planned, and only when the error can round to a Tick
 * (`CHAMBER_SLOP × mistakeRate` above 0.5), so an Expert, or an AI that never Chambers, draws nothing for it.
 */
export const CHAMBER_SLOP = 4;

/** It aims (pitch) at this height (m) up a standing Fighter: the chest. */
export const AIM_HEIGHT = 1.3;

export const DEG = Math.PI / 180;

/** A Wind-up held this many Ticks past its held pose is one it may break (`holdBreak`). */
export const HOLD_BREAK_TICKS = 15;

/** Breaking a hold, it backs out for this many Ticks, then baits: this many Ticks stepping in under its Block, as many back out. */
export const BAIT_FIRST = 30;

export const BAIT_HALF = 30;

/** Baiting, it steps this far (m) inside the attacker's reach. */
export const BAIT_INSIDE = 0.15;

/** An enemy closing on it faster than this fraction of walk speed is walking after it. */
export const WALKING_AFTER = 0.3;

/** It steers away from an ally closer than this (m). */
export const CROWD = 1.0;

/**
 * Human mistakes: at LATE_SHARE a mistake is a Block raised LATE_MIN Ticks late (plus up to LATE_SPREAD more), else one in a
 * Direction BESIDE the right one (never its opposite); for LAPSE_TICKS after its own Attack or being hit they are LAPSE times as likely.
 */
export const LATE_SHARE = 0.6;

export const LATE_MIN = 3;

export const LATE_SPREAD = 6;

export const LAPSE = 1.5;

export const BESIDE: Readonly<Record<Direction, readonly Direction[]>> = { Overhead: ['Left', 'Right'], Thrust: ['Left', 'Right'], Left: ['Overhead', 'Thrust'], Right: ['Overhead', 'Thrust'] };

/** Reading a spin, it keeps its Block up until this far (m, × the spinner's Size) beyond where the spinner's ball lands, and backs out to twice that. */
export const SPIN_OUT = 0.15;

/** Beginning a Whirlwind, an enemy this far (m) beyond its own reach (flat) still counts for the spin. */
export const WHIRL_NEAR = 1.5;

/** An ally this far (m) beyond its own reach (flat) forbids a Whirlwind: the spin would catch it. */
export const WHIRL_ALLY = 1.0;

/** Spinning, it steers by the enemies and allies within this far (m). */
export const SPIN_LOOK = 5;

/** Spinning, a steer is kept only if the ground this far (m) ahead along it is safe. */
export const SPIN_AHEAD = 2;

/** Held armed with no safe way to spin, it lets go anyway after this many Ticks. */
export const SPIN_WAIT = 60;

/** Seeing a Whirlwind hold it cannot hit first, it backs out this far (m) beyond the spinner's reach. */
export const WHIRL_CLEAR = 1.5;

/** Seeing a Spin it cannot interrupt, it Blocks once the spinner's blade is within this far (m) beyond the spinner's reach. */
export const WHIRL_BLOCK = 1.0;

/** It answers a Spin only within this far (m) beyond the spinner's reach (a hold, within WHIRL_CLEAR + 1). */
export const WHIRL_WATCH = 2.5;

/** Besides its focus's, the AI defends against any enemy Attack from within this many times `ai.attackRange`. */
export const THREAT_REACH = 2;

export const ZERO: Vec2 = Object.freeze({ x: 0, z: 0 });
