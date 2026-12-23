/**
 * The Punch Action: Wind-up → Release → Recovery with a bare fist, what a Fighter with no Weapon in hand (`unarmed`) Attacks with. Driven by
 * the `Punch` Motion (the right fist; the left plays its mirror image), its phases from the Motion's `windUpEnd` and `releaseEnd` markers.
 * Like an Attack, the Wind-up holds while attack is held, and the Fighter can walk, turn and Jump through it. A Punch has no Direction: no
 * Block stops it, no Chamber answers it, and it cannot Chamber (ADR 0036).
 */
import { mirrorName, weaponMotion, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { Direction } from '../intent';
import type { Action, AttackPhase, FighterState, Hand, PunchAction } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { startSheathe } from './sheathe';
import type { ActionContext, ActionHandler, ActionStarter, ActionUpdate } from './types';

/** The Motion that animates (and times) a Punch with the right fist. */
export const PUNCH_MOTION = 'Punch';

/** The Motion a Punch with `hand` plays: the left fist's is the mirror image. */
export const punchMotionName = (hand: Hand): string => mirrorName(PUNCH_MOTION, hand === 'left');

/** Whether a Fighter has no Weapon in hand, so it Punches rather than Attacks. Today that is a Sheathed one. */
export const unarmed = (f: Pick<FighterState, 'sheathed'>): boolean => f.sheathed;

/** Phase boundaries of a Punch, as Motion playhead Ticks. */
export interface PunchTimings {
  /** Wind-up reaches its held pose here; Release can start from here. */
  readonly windUpEnd: number;
  /** Release ends (the fist stops being live) here. */
  readonly releaseEnd: number;
  /** Recovery ends and the Fighter is Idle again. */
  readonly end: number;
}

/** Phase boundaries of the Punch of a Fighter wielding `weapon` (its Motion override, if any, sets them). Either fist's are the same. */
export function punchTimings(tuning: TuningData, weapon: string): PunchTimings {
  const motion = weaponMotion(tuning, weapon, PUNCH_MOTION);
  if (!motion) throw new Error(`No Motion "${PUNCH_MOTION}" for the Punch`);
  const { windUpEnd, releaseEnd } = motion.markers;
  if (windUpEnd === undefined || releaseEnd === undefined) throw new Error(`Punch Motion "${PUNCH_MOTION}" needs windUpEnd and releaseEnd markers`);
  return { windUpEnd: secondsToTicks(windUpEnd), releaseEnd: secondsToTicks(releaseEnd), end: secondsToTicks(motion.duration) };
}

/** The fist a Punch in `direction` is thrown with: a Left the left, a Right the right, an Overhead or a Thrust the other one from the last. */
export function punchHand(f: Pick<FighterState, 'lastHand'>, direction: Direction): Hand {
  if (direction === 'Left') return 'left';
  if (direction === 'Right') return 'right';
  return f.lastHand === 'right' ? 'left' : 'right';
}

/** How far (0..1) a Punch has slowed a running Fighter to its drawn speed: evenly over `punch.slowSeconds`. */
export const punchSlowed = (a: PunchAction, tuning: TuningData): number => Math.min(1, a.slowed / secondsToTicks(tuning.punch.slowSeconds));

function enter(a: PunchAction, phase: AttackPhase, tick: number, ctx: ActionContext): ActionUpdate {
  if (phase !== a.phase) ctx.emit({ type: 'PunchPhase', fighter: ctx.fighter, hand: a.hand, phase });
  // Counted no further than the slowing takes.
  const slowed = Math.min(a.slowed + 1, secondsToTicks(ctx.tuning.punch.slowSeconds));
  return { action: { ...a, phase, slowed }, motion: { name: punchMotionName(a.hand), tick } };
}

function punch(f: FighterState, direction: Direction, slowed: number, ctx: ActionContext): ActionUpdate {
  const hand = punchHand(f, direction);
  ctx.emit({ type: 'PunchPhase', fighter: ctx.fighter, hand, phase: 'Wind-up' });
  return { action: { kind: 'Punch', hand, phase: 'Wind-up', landed: false, slowed }, motion: { name: punchMotionName(hand), tick: 0 } };
}

/** Pressing attack with no Weapon in hand starts a Punch. */
export const startPunch: ActionStarter = (f, intent, ctx) => (intent.attack && unarmed(f) ? punch(f, intent.direction, 0, ctx) : null);

export const updatePunch: ActionHandler<PunchAction> = (f, intent, ctx) => {
  const a = f.action;
  const t = punchTimings(ctx.tuning, f.weapon);
  const tick = f.motion.tick;
  switch (a.phase) {
    case 'Wind-up': {
      // Block (or sheathe) pulls the Punch back into a Draw, as Block Feints out of an Attack's Wind-up.
      const draw = intent.block || intent.sheathe === true ? startSheathe(f, intent, ctx) : null;
      if (draw) return draw;
      if (tick < t.windUpEnd) return enter(a, 'Wind-up', tick + 1, ctx);
      return intent.attack ? enter(a, 'Wind-up', tick, ctx) : enter(a, 'Release', tick + 1, ctx);
    }
    case 'Release':
      return enter(a, tick + 1 >= t.releaseEnd ? 'Recovery' : 'Release', tick + 1, ctx);
    case 'Recovery':
      if (tick + 1 < t.end) return enter(a, 'Recovery', tick + 1, ctx);
      // Attack held: straight into the next one, as slowed as this one left it, so a flurry never gets back up to a run.
      return intent.attack && unarmed(f) ? punch(f, intent.direction, a.slowed, ctx) : { action: IDLE_ACTION, motion: IDLE_MOTION };
  }
};

/** Whether the fist's sweep between a Fighter's previous and next Tick is live: in the Release span of one Punch that has not landed. */
export function punchSweepLive(prev: Action, next: Action): next is PunchAction {
  if (next.kind !== 'Punch' || next.landed) return false;
  return next.phase === 'Release' || (prev.kind === 'Punch' && prev.phase === 'Release');
}
