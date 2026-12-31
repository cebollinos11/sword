/**
 * The Cartwheel Action: a committed cartwheel to one side, low and quick, to get off a Throwable's path or reposition. As a Backflip, it is
 * started by `stepFighter` (it leaves the ground the way a Jump does) and flies in the Wheel phase, its Motion played over the flight a
 * level-ground Cartwheel takes (`cartwheelFlightTicks`) so the turn closes as it lands, holding its last pose if the flight lasts longer.
 * Once on the ground it Recovers for the CartwheelLand Motion, then is Idle. Its Intent is ignored throughout, but for an Attack in the
 * flight: that takes over as one does in a Jump, the body turning on under it until it lands (`cartwheelPlayback`).
 */
import { weaponMotion, type TuningData } from '../../tuning';
import { cartwheelFlightTicks } from '../air';
import { secondsToTicks } from '../constants';
import { startAttack } from './attack';
import type { Intent } from '../intent';
import type { CartwheelAction, FighterState, RollSide } from '../state';
import { BACKFLIP_MAX_CROUCH } from './backflip';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { leanSide } from './knockdown';
import { advance, type ActionHandler, type ActionUpdate } from './types';

/** The Motions that animate the flight to each side: a whole turn sideways of the body (`body.side` 0 to 360, or -360). */
export const CARTWHEEL_MOTIONS: { readonly [S in RollSide]: string } = { Left: 'CartwheelLeft', Right: 'CartwheelRight' };
/** The Motion that animates (and times) the Recovery after landing. Its first Pose Key is the Cartwheel Motions' last, upright. */
export const CARTWHEEL_LAND_MOTION = 'CartwheelLand';

function motionTicks(tuning: TuningData, weapon: string, name: string): number {
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the Cartwheel Action`);
  return secondsToTicks(motion.duration);
}

/**
 * The side a Jump pressed this Tick Cartwheels to, or null when it is a plain Jump: it asks for one (Intent `cartwheel`), leans to a side,
 * and the Fighter is Idle or winding up an Attack (held or not: it keeps the Wind-up through the flight, as in a Jump), not crouched past
 * half (as for a Backflip).
 */
export const cartwheelSide = (f: Pick<FighterState, 'action' | 'crouch' | 'facing'>, intent: Intent): RollSide | null =>
  intent.cartwheel === true && (f.action.kind === 'Idle' || (f.action.kind === 'Attack' && f.action.phase === 'Wind-up')) && f.crouch <= BACKFLIP_MAX_CROUCH ? leanSide(f, intent) : null;

/** A Cartwheel to `side` from its first Tick (the Tick it takes off). */
export const cartwheel = (side: RollSide): ActionUpdate => ({ action: { kind: 'Cartwheel', phase: 'Wheel', side }, motion: { name: CARTWHEEL_MOTIONS[side], tick: 0 } });

/** The playhead of the Cartwheel to `side` after `airTicks` of flight: it follows the flight, so the turn is whole on the Tick a level-ground Cartwheel lands. */
export function cartwheelPlayback(tuning: TuningData, weapon: string, side: RollSide, airTicks: number): { readonly name: string; readonly tick: number } {
  const name = CARTWHEEL_MOTIONS[side];
  const end = motionTicks(tuning, weapon, name);
  return { name, tick: Math.min(end, Math.round((airTicks * end) / cartwheelFlightTicks(tuning))) };
}

export const updateCartwheel: ActionHandler<CartwheelAction> = (f, intent, ctx) => {
  const { tuning } = ctx;
  const { phase, side } = f.action;
  if (phase === 'Wheel') {
    if (f.air) {
      const attack = startAttack(f, intent, ctx);
      if (attack) return attack;
      const { name, tick } = cartwheelPlayback(tuning, f.weapon, side, f.air.ticks + 1);
      return { action: f.action, motion: { name, tick: Math.max(tick, f.motion.tick) } };
    }
    // Landed: upright again after a whole turn, so the Recovery takes over without a blend (a blend would unwind the turn).
    return { action: { kind: 'Cartwheel', phase: 'Recovery', side }, motion: { name: CARTWHEEL_LAND_MOTION, tick: 0 }, blendTicks: 1 };
  }
  if (f.motion.tick + 1 >= motionTicks(tuning, f.weapon, CARTWHEEL_LAND_MOTION)) return { action: IDLE_ACTION, motion: IDLE_MOTION };
  return { action: f.action, motion: advance(f.motion) };
};
