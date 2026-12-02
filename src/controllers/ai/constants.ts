/**
 * The AI's distances, timings and rates that more than one part of it reads. One part's own sit beside it.
 */
import { type Direction, secondsToTicks, type Vec2 } from '../../sim';
import type { Strafe, Tactic, Turn } from './types';

/** A route is re-planned at least this often (Ticks), as its target moves about. */
export const REPATH_TICKS = 30;

/** It fights (attacks, backs off) only an enemy whose feet are within this height of its own (m). */
export const LEVEL = 0.5;

/** It defends against an Attack from an enemy whose feet are within this height of its own (m): a blade reaches up or down a stair. */
export const DEFEND_LEVEL = 1.0;

/** Moving while it fights, it looks this far (m) ahead of its step for a ledge, Lava or Water. */
export const SAFETY_PROBE = 0.8;

/** ...and this far (m) to either side of where it looks. */
export const SAFETY_MARGIN = 0.1;

/**
 * On a Delver Floor with Lava (`edgeKeep`) it walks no closer than this (m) to Lava: the outward part of
 * its move is dropped (a walk may still slide along the edge)...
 */
export const EDGE_KEEP = 0.5;

/** ...and standing closer than this (m) it steps inboard at EDGE_NUDGE of a walk, so a body push (a Fighter's capsule shoved by the others) never carries it over. */
export const EDGE_NEAR = 0.42;

export const EDGE_NUDGE = 0.6;

/** Within this far (m) of the edge of the drop Link its route takes next, a walk holds while a Fighter is settling below (`holdForLanding`). */
export const DROP_HOLD_AT = 1.2;

/** A Fighter in the air or Staggered below a drop Link, this near (m) its edge, is where a Fighter dropping would land on it. */
export const LANDING_CLEAR = 1.6;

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

/** A Fighter lying in a Knockdown is aimed at this high (m). */
export const LYING_AIM = 0.3;

/** A jump Link is run up to from this far (m) behind its takeoff, along its heading. */
export const RUNUP = 0.6;

/** Lining up for a jump Link, it is at the run-up point once this close (m) to it. */
export const LINED_UP = 0.12;

/**
 * Running in, it presses Jump once it is no more than this far (m) short of the takeoff along the heading. It is lined
 * up within LINED_UP across it, and a Tick's walk takes it less than this past it: well inside the error check's JITTER_POS.
 */
export const TAKEOFF_SHORT = 0.1;

/** Disengaging, it takes a jump Link away from its enemy whose takeoff is within this far (m). */
export const ESCAPE_NEAR = 2.5;

/** Meeting a Landing, it stands this much (m) inside its reach of where the enemy comes down. */
export const LANDING_INSIDE = 0.1;

/** It gives up on a jump Link it is still not airborne on this many Ticks after it could have walked to the run-up point. */
export const JUMP_PATIENCE = 120;

/** A jump Link it gave up on is left out of its routes for this many Ticks. */
export const JUMP_RETRY = 60;

/** The dagger leaves the left hand, this far (m) off the thrower's centreline, and flies parallel to its facing. */
export const LEFT_HAND = 0.12;

/** The height (m) of the throwing hand above the feet at Release. */
export const HAND_HEIGHT = 1.65;

/** It only throws at a target walking away faster than this fraction of its walk speed. */
export const FLEEING = 0.25;

/** Line of sight is checked at this spacing (m). */
export const SIGHT_SPACING = 0.5;

/** The widest error (radians) a throw's aim can have, at a mistake rate of 1. */
export const AIM_ERROR = 0.25;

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

/** A target backing off faster than this fraction of walk speed is backing out (`whiffCheck`). */
export const BACKING_OUT = 0.1;

/** Flank slots (radians, around the target from the mean bearing of the team on it), by how many share it, in Fighter-index order. */
export const FLANKS: Readonly<Record<number, readonly number[]>> = { 2: [-70 * DEG, 70 * DEG], 3: [0, -115 * DEG, 115 * DEG], 4: [-45 * DEG, 45 * DEG, -135 * DEG, 135 * DEG] };

/** It steers away from an ally closer than this (m). */
export const CROWD = 1.0;

/**
 * An ally is in its swing line within this much (m) beyond its reach, and this far (radians) either side of the line to its
 * target: a Left or Right sweeps wide, an Overhead or a Thrust cuts close along the line.
 */
export const LINE_MARGIN = 0.4;

export const LINE_WIDE = 90 * DEG;

export const LINE_NARROW = 30 * DEG;

/** ...but a Left or Right sweeps round the body: an ally within CROWD is in its line up to this far (radians) round. */
export const LINE_CLOSE = 135 * DEG;

/** It holds a Wind-up for an ally in its swing line for at most this many Ticks, then Feints into a Block. */
export const LINE_HOLD = 30;

/** Once it holds for an ally, the ally must stand this much (m) further out before it lets go. */
export const LINE_SLACK = 0.4;

/**
 * Taking turns: the Duel's Ticks run in windows of TURN_TICKS, one for each of the team on a target in Fighter-index
 * order; it starts an Attack from its spacing only in the first TURN_OPEN Ticks of its own. The rest (longer than any
 * Reaction Time) lets the next one see a late Wind-up before its own window opens.
 */
export const TURN_TICKS = 60;

export const TURN_OPEN = 30;

/** Spreading out, it may take an enemy up to this much (m) further than its nearest. */
export const SPREAD_RANGE = 3;

/** Ganging up, an ally is counted on the enemy it faces: the one nearest its facing, if within this angle (radians) of it. */
export const GANG_FACING = Math.PI / 4;

/** An enemy below this fraction of its max HP may be piled onto. */
export const LOW_HP = 0.35;

/**
 * Rhythm: a beat needs a sum of BEAT_ROLLS uniforms of pace; at BEAT_PAUSE it pauses one to two beats more first, and at
 * BEAT_DOUBLE it is a double threat. With the pauses, a beat needs 1 on average: the coin flip's own mean wait, whatever
 * its tactic or range does to the pace on the way.
 */
export const BEAT_ROLLS = 3;

export const BEAT_PAUSE = 0.15;

export const BEAT_DOUBLE = 0.2;

export const BEAT = 1 / (1 + BEAT_PAUSE * 1.5);

/**
 * Idle life: its spacing varies from SPACING_IN (m) inside its own to SPACING_OUT beyond; at LIFE_STILL it stops circling
 * for the while, and at LIFE_PAUSE it stands still first for PAUSE_TICKS, plus up to as many more.
 */
export const SPACING_IN = 0.15;

export const SPACING_OUT = 0.35;

export const LIFE_STILL = 0.3;

export const LIFE_PAUSE = 0.3;

export const PAUSE_TICKS = 15;

/**
 * Human mistakes: at LATE_SHARE a mistake is a Block raised LATE_MIN Ticks late (plus up to LATE_SPREAD more), else one in a
 * Direction BESIDE the right one (never its opposite); for LAPSE_TICKS after its own Attack or being hit they are LAPSE times as likely.
 */
export const LATE_SHARE = 0.6;

export const LATE_MIN = 3;

export const LATE_SPREAD = 6;

export const LAPSE = 1.5;

export const BESIDE: Readonly<Record<Direction, readonly Direction[]>> = { Overhead: ['Left', 'Right'], Thrust: ['Left', 'Right'], Left: ['Overhead', 'Thrust'], Right: ['Overhead', 'Thrust'] };

/**
 * Jump steps: it hops out from between two enemies in reach seen more than PINCER apart (radians, from it), or round to a
 * flank slot more than HOP_SLOT off its bearing when the walk round is blocked: unsafe, or an ally in the way (within
 * ALLY_AHEAD (m) along it and ALLY_ASIDE across). Its arc stays HOP_CLEAR beyond every enemy's reach and ALLY_CLEAR from
 * every ally, and it takes off with no enemy Attack or Kick seen coming within reach and HOP_THREAT more.
 */
export const PINCER = 120 * DEG;

/** How near (m) its spot on a Battle's waiting ring a Waiting Fighter stands still (`waitAtRing`). */
export const RING_ARRIVE = 0.3;

export const HOP_SLOT = 20 * DEG;

export const ALLY_AHEAD = 1.5;

export const ALLY_ASIDE = 0.8;

export const HOP_CLEAR = 0.1;

export const ALLY_CLEAR = 0.6;

export const HOP_THREAT = 0.5;

/** ...a pincer is two enemies within this much (m) beyond their reach. */
export const PINCER_NEAR = 0.3;

/**
 * With a Spin-up (the Flail), where the ball lands on a body, per Direction: from `lo` to `hi` (m, × Size) beyond its reach
 * (`reach`; negative: inside it), as `src/sim/flail.test.ts` measures its swings standing (Overhead 2.1 to 2.2 m, Left 1.7 to
 * 2.1 m, Right 1.9 to 2.1 m at standard Size). Closer only the shaft lands, and a spin pays nothing; further it whiffs.
 */
export const SPIN_BALL: Readonly<Record<Direction, { readonly lo: number; readonly hi: number }>> = {
  Overhead: { lo: 0.08, hi: 0.22 },
  Left: { lo: -0.3, hi: 0.1 },
  Right: { lo: -0.1, hi: 0.1 },
  Thrust: { lo: -0.3, hi: 0.1 },
};

/** Spun up as far as it aims, it walks in to Release for at most this many Ticks more, then lets the spin go into a Block. */
export const SPIN_PATIENCE = 60;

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

/** A Feint switches Direction this many Ticks after the press, plus up to FEINT_DELAY_SPREAD more (rolled). */
export const FEINT_DELAY_MIN = 4;

export const FEINT_DELAY_SPREAD = 10;

/** Besides its focus's, the AI defends against any enemy Attack from within this many times `ai.attackRange`. */
export const THREAT_REACH = 2;

/** An enemy that swings or Kicks at it stays its focus for this many Ticks (3 s), however near the others. */
export const AGGRO_TICKS = secondsToTicks(3);

/** It leaves its focus for another enemy only once that one is this much (m) nearer. */
export const SWITCH_MARGIN = 1.5;

export const ZERO: Vec2 = Object.freeze({ x: 0, z: 0 });

export const NEUTRAL: Tactic = Object.freeze({ mode: 'Neutral', until: -1 });

export const NO_STRAFE: Strafe = Object.freeze({ sign: 1, until: -1, flank: false, spacing: 0, still: false, pause: -1, hop: false });

export const FREE: Turn = Object.freeze({ wait: false, line: false, back: false });

/** How far (m) past touching a Fighter ahead stands in its way, walking to a spot (`sidestep`). */
export const WAY_AHEAD = 0.6;

/** How much room (m) it leaves passing a Fighter, walking to a spot (`sidestep`). */
export const WAY_CLEAR = 0.15;

/** The eight compass directions (unit vectors) `edgeKeep` looks along. */
export const EDGE_DIRS: readonly (readonly [number, number])[] = (() => {
  const d = Math.SQRT1_2;
  return [
    [1, 0],
    [d, d],
    [0, 1],
    [-d, d],
    [-1, 0],
    [-d, -d],
    [0, -1],
    [d, -d],
  ] as const;
})();
