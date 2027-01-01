/**
 * The Kick Action: Wind-up → Release → Recovery, driven by the Kick Motion
 * (`kickFoot` owns the right foot). Phase boundaries come from the Motion's
 * `windUpEnd` and `releaseEnd` markers, as for an Attack, but a Kick never
 * holds its Wind-up and cannot be cancelled. A Kick that reaches Recovery
 * without having landed takes `kick.whiffRecovery` more Ticks to recover, its Motion playing slower.
 *
 * Started at an enemy lying in a Knockdown (`stompSpot`), it is a Stomp: the same Action with the Stomp Motion, which lifts the knee high,
 * steps in and brings the foot down on the body. A giant's (`isGiant`) is always one, with a Motion of its own (`GiantStomp`), slower: its leg sweeps nobody, and what
 * its foot does where it comes down is `src/sim/giantStomp.ts`'s.
 */
import { isGiant, weaponMotion, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { Action, AttackPhase, FighterState, KickAction } from '../state';
import { stompSpot } from './stomp';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionContext, ActionHandler, ActionStarter, ActionUpdate } from './types';

/** The Motion that animates (and times) a Kick. */
export const KICK_MOTION = 'Kick';
/** The Motion that animates (and times) a Stomp. */
export const STOMP_MOTION = 'Stomp';
/** The Motion that animates (and times) a giant's: its `impact` marker is the moment the foot lands. */
export const GIANT_STOMP_MOTION = 'GiantStomp';

/** What tells one Kick's Motion from another's. */
export type KickForm = Pick<KickAction, 'stomp' | 'giant'>;

const motionOf = ({ stomp, giant }: KickForm): string => (giant ? GIANT_STOMP_MOTION : stomp ? STOMP_MOTION : KICK_MOTION);

/** The Kick Fighter `f` makes, Stomping or not. */
export const kickForm = (f: Pick<FighterState, 'size'>, stomp = false): KickForm => (isGiant(f.size) ? { stomp: true, giant: true } : stomp ? { stomp: true } : {});

/** Crouched deeper than this, a Fighter cannot start a Kick. */
export const KICK_MAX_CROUCH = 0.5;

/** Phase boundaries of a Kick, as Motion playhead Ticks. */
export interface KickTimings {
  /** Wind-up ends and Release starts here. */
  readonly windUpEnd: number;
  /** Release ends (the leg sweep stops being live) here. */
  readonly releaseEnd: number;
  /** Recovery ends and the Fighter is Idle again (not counting any whiff). */
  readonly end: number;
}

/** Phase boundaries of the Kick (or Stomp: `form`) of a Fighter wielding `weapon` (its Motion override, if any, sets them). */
export function kickTimings(tuning: TuningData, weapon: string, form: KickForm = {}): KickTimings {
  const name = motionOf(form);
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the Kick`);
  const { windUpEnd, releaseEnd } = motion.markers;
  if (windUpEnd === undefined || releaseEnd === undefined) throw new Error(`Kick Motion "${name}" needs windUpEnd and releaseEnd markers`);
  return { windUpEnd: secondsToTicks(windUpEnd), releaseEnd: secondsToTicks(releaseEnd), end: secondsToTicks(motion.duration) };
}

/** The playhead Tick a giant's foot lands on. */
export function giantImpact(tuning: TuningData, weapon: string): number {
  const impact = weaponMotion(tuning, weapon, GIANT_STOMP_MOTION)?.markers.impact;
  if (impact === undefined) throw new Error(`Motion "${GIANT_STOMP_MOTION}" needs an impact marker`);
  return secondsToTicks(impact);
}

const play = (action: KickAction, tick: number): ActionUpdate => ({ action, motion: { name: motionOf(action), tick } });

/**
 * Pressing kick starts a Kick: not while crouched. (`startAction` already refuses anything in the air
 * unless the Fighter jumped there, so a Kick can start in a Jump but not after walking off a ledge.)
 */
export const startKick: ActionStarter = (f, intent, ctx) => {
  if (intent.kick !== true || f.crouch > KICK_MAX_CROUCH) return null;
  ctx.emit({ type: 'KickPhase', fighter: ctx.fighter, phase: 'Wind-up' });
  return play({ kind: 'Kick', phase: 'Wind-up', landed: false, ...kickForm(f, stompSpot(f, intent.face ?? f.facing, ctx.others, ctx.tuning, true) !== null) }, 0);
};

function enter(a: KickAction, phase: AttackPhase, tick: number, ctx: ActionContext): ActionUpdate {
  if (phase !== a.phase) ctx.emit({ type: 'KickPhase', fighter: ctx.fighter, phase });
  return play({ ...a, phase }, tick);
}

export const updateKick: ActionHandler<KickAction> = (f, _intent, ctx) => {
  const a = f.action;
  const t = kickTimings(ctx.tuning, f.weapon, a);
  const tick = f.motion.tick;
  switch (a.phase) {
    case 'Wind-up':
      return enter(a, tick + 1 >= t.windUpEnd ? 'Release' : 'Wind-up', tick + 1, ctx);
    case 'Release':
      return enter(a, tick + 1 >= t.releaseEnd ? 'Recovery' : 'Release', tick + 1, ctx);
    case 'Recovery': {
      // A Kick that landed nothing is open for longer: its Recovery plays slower, `whiff` running down along with it, rather than freeze.
      // Checked here, not on the Tick Recovery began, so a Kick that lands on its last Release Tick is not punished.
      const extra = ctx.tuning.kick.whiffRecovery;
      if (!a.landed && extra > 0) {
        const recovery = t.end - t.releaseEnd;
        const left = Math.round(t.end - tick + (a.whiff ?? extra)) - 1;
        if (left <= 0) return { action: IDLE_ACTION, motion: IDLE_MOTION };
        return play({ ...a, whiff: (left * extra) / (recovery + extra) }, t.end - (left * recovery) / (recovery + extra));
      }
      if (tick + 1 >= t.end) return { action: IDLE_ACTION, motion: IDLE_MOTION };
      return play(a, tick + 1);
    }
  }
};

/**
 * Whether the leg sweep between a Fighter's previous and next Tick is live: the segment lies in the
 * Release span of one Kick (entering Release, during it, or leaving it into Recovery) that has not landed. A giant's never is.
 */
export function kickSweepLive(prev: Action, next: Action): next is KickAction {
  if (next.kind !== 'Kick' || next.landed || next.giant) return false;
  return next.phase === 'Release' || (prev.kind === 'Kick' && prev.phase === 'Release');
}
