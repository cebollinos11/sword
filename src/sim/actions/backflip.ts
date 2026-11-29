/**
 * The Backflip Action: a committed somersault backwards. Started by `stepFighter` (not by Idle's starters: it leaves the ground the
 * way a Jump does), it flies in the Flip phase, its Backflip Motion played over the flight a level-ground Backflip takes
 * (`backflipFlightTicks`) so the turn closes as it lands, and holding its last pose if the flight lasts longer. Once on the ground it
 * Recovers for the BackflipLand Motion, then is Idle. Its Intent is ignored throughout.
 */
import { weaponMotion, type TuningData } from '../../tuning';
import { backflipFlightTicks } from '../air';
import { secondsToTicks } from '../constants';
import type { BackflipAction } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { advance, type ActionHandler, type ActionUpdate } from './types';

/** The Motion that animates the flight: a whole turn back of the body (`body.tilt` 0 to 360). */
export const BACKFLIP_MOTION = 'Backflip';
/** The Motion that animates (and times) the Recovery after landing. Its first Pose Key is the Backflip Motion's last, upright. */
export const BACKFLIP_LAND_MOTION = 'BackflipLand';

/** Crouched deeper than this, a Fighter cannot start a Backflip (it Jumps instead). */
export const BACKFLIP_MAX_CROUCH = 0.5;

function motionTicks(tuning: TuningData, weapon: string, name: string): number {
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the Backflip Action`);
  return secondsToTicks(motion.duration);
}

/** A Backflip from its first Tick (the Tick it takes off). */
export const backflip = (): ActionUpdate => ({ action: { kind: 'Backflip', phase: 'Flip' }, motion: { name: BACKFLIP_MOTION, tick: 0 } });

export const updateBackflip: ActionHandler<BackflipAction> = (f, _intent, ctx) => {
  const { tuning } = ctx;
  if (f.action.phase === 'Flip') {
    if (f.air) {
      // The playhead follows the flight, so the turn is whole on the Tick a level-ground Backflip lands.
      const end = motionTicks(tuning, f.weapon, BACKFLIP_MOTION);
      const tick = Math.min(end, Math.round(((f.air.ticks + 1) * end) / backflipFlightTicks(tuning)));
      return { action: f.action, motion: { name: BACKFLIP_MOTION, tick: Math.max(tick, f.motion.tick) } };
    }
    // Landed: the Recovery's first pose is the flip's last one turned a whole turn back to upright, so it takes over without a blend
    // (a blend would unwind the turn).
    return { action: { kind: 'Backflip', phase: 'Recovery' }, motion: { name: BACKFLIP_LAND_MOTION, tick: 0 }, blendTicks: 1 };
  }
  if (f.motion.tick + 1 >= motionTicks(tuning, f.weapon, BACKFLIP_LAND_MOTION)) return { action: IDLE_ACTION, motion: IDLE_MOTION };
  return { action: f.action, motion: advance(f.motion) };
};
