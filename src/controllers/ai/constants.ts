/**
 * The AI's distances, timings and rates that more than one part of it reads. One part's own sit beside it.
 */
import type { Vec2 } from '../../sim';

/** It fights (attacks, backs off) only an enemy whose feet are within this height of its own (m). */
export const LEVEL = 0.5;

/** It defends against an Attack from an enemy whose feet are within this height of its own (m): a blade reaches up or down a stair. */
export const DEFEND_LEVEL = 1.0;

/** A Thrust reaches this much (m) further than a swing. */
export const THRUST_REACH = 0.15;

/** ...and, with a Weapon that lunges (`WeaponTuning.lunge`), by this share of its lunge besides: how far that has carried it as the point arrives. */
export const LUNGE_SHARE = 0.7;

/** In a poke's reach, with a Weapon that lunges, the chance it picks an Attack that does not: the lunge's Recovery is long, and it is not needed to get there. */
export const LUNGE_POKE = 0.75;

/** Winding up a lunge it walks in no nearer than this far (m) inside its lunge's reach: the lunge does the rest. */
export const LUNGE_KEEP = 0.4;

/** From this far (m) beyond its reach it may step in and swing into an Attack, holding the Wind-up while it closes. */
export const SWING_IN = 0.7;

/** It holds a Wind-up for at most this many Ticks while it closes in. */
export const SWING_IN_HOLD = 22;

/** Hovering, it stands this far (m) beyond the longer reach. */
export const HOVER_MARGIN = 0.25;

/** Disengaging, it backs off to this far (m) beyond the longer reach. */
export const DISENGAGE_MARGIN = 1.0;

/** A Chamber meant to Disarm (`disarmRate`) is pressed this many Ticks into the incoming Release (1 = its first Tick); any other just after `chamber.disarmSeconds` of it. */
export const CHAMBER_AT = 2;

/** It aims (pitch) at this height (m) up a standing Fighter: the chest. */
export const AIM_HEIGHT = 1.3;

export const DEG = Math.PI / 180;

/** It steers away from an ally closer than this (m). */
export const CROWD = 1.0;

/** Besides its focus's, the AI defends against any enemy Attack from within this many times `ai.attackRange`. */
export const THREAT_REACH = 2;

export const ZERO: Vec2 = Object.freeze({ x: 0, z: 0 });
