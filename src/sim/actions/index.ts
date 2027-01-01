/**
 * The Action state machine. Each Action kind has one handler that advances it
 * by a Tick; Idle tries the starters in order. To add an Action (Block,
 * Stagger, ...): add it to the `Action` union in state.ts, write a handler in
 * its own file, register it in HANDLERS, and (if Idle can start it) add a
 * starter to STARTERS.
 */
import { weaponMotion, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { Intent } from '../intent';
import type { Action, ActionKind, FighterState, MotionPlayback } from '../state';
import { updateAttack } from './attack';
import { updateBackflip } from './backflip';
import { updateCartwheel } from './cartwheel';
import { updateBind } from './bind';
import { updateBlock } from './block';
import { updateCast } from './cast';
import { updateFall } from './fall';
import { feint } from './feint';
import { updateHold } from './hold';
import { updateKick } from './kick';
import { updatePunch } from './punch';
import { IDLE_ACTION, IDLE_MOTION, isIdleMotion, LAND_SOFT_MOTION } from './idleAction';
import { updateKnockdown } from './knockdown';
import { updateSheathe } from './sheathe';
import { startAction } from './start';
import { updateStagger } from './stagger';
import { updateThrow } from './throw';
import { updateWhirlwind } from './whirlwind';
import { advance, type ActionContext, type ActionHandler, type ActionUpdate } from './types';

export { startAction } from './start';

// A Chain reaches Idle still showing the next Attack's Motion: if that Attack doesn't start after all, Idle takes over. A Sheathed Fighter's
// Idle plays on as the Sheathed Idle (stepFighter swaps it in for IDLE_MOTION).
const updateIdle: ActionHandler<Extract<Action, { kind: 'Idle' }>> = (f, intent, ctx) =>
  startAction(f, intent, ctx) ?? { action: IDLE_ACTION, motion: idleMotion(f, ctx.tuning) };

/**
 * Idle's Motion next Tick. A soft Landing's `LandSoft` plays out first, then hands over to Idle at the Tick Idle would have
 * reached had it started on the Landing, so its sway carries on in step; any other Motion gives way to Idle at once.
 */
function idleMotion(f: FighterState, tuning: TuningData): MotionPlayback {
  if (isIdleMotion(f, f.motion.name)) return advance(f.motion);
  if (f.motion.name !== LAND_SOFT_MOTION) return IDLE_MOTION;
  const next = advance(f.motion);
  return next.tick < secondsToTicks(weaponMotion(tuning, f.weapon, LAND_SOFT_MOTION)!.duration) ? next : { ...IDLE_MOTION, tick: next.tick };
}

const HANDLERS: { readonly [K in ActionKind]: ActionHandler<Extract<Action, { kind: K }>> } = {
  Idle: updateIdle,
  // A Wind-up can be cancelled by a Feint before the Attack advances.
  Attack: (f, intent, ctx) => updateCharge(f, intent, ctx) ?? feint(f, intent, ctx) ?? updateAttack(f, intent, ctx),
  Block: updateBlock,
  // Committed: its Intent is ignored until the Motion ends.
  Kick: updateKick,
  // The bare fist's Attack: its Wind-up holds, and Block pulls it back into a Draw.
  Punch: updatePunch,
  // Committed except for walking (slowly in the Wind-up, not in the Spin) and turning: its Intent is ignored except the held Whirlwind button.
  Whirlwind: updateWhirlwind,
  // Committed except for walking slowly and turning: its Intent is ignored until the Motion ends.
  Cast: updateCast,
  // Committed except for walking and turning: its Intent is ignored until the Motion ends.
  Throw: updateThrow,
  // Committed except for walking, turning and crouching: its Intent is ignored until the Motion ends.
  Sheathe: updateSheathe,
  Draw: updateSheathe,
  // Forced: its Intent only steers the guard (and the turn, in step.ts) and asks for a Recovery Roll until the Get-up ends.
  Knockdown: updateKnockdown,
  Stagger: updateStagger,
  Fall: updateFall,
  // Committed: its Intent is ignored until the Recovery after its Landing ends.
  Backflip: updateBackflip,
  Cartwheel: updateCartwheel,
  // Committed, both sides of it: `src/sim/bind.ts` ends it.
  Bind: updateBind,
  // Committed, both sides of it: `src/sim/hold.ts` begins and breaks the link between them.
  Hold: updateHold,
};

/** Advance a Fighter's Action and Motion playhead by one Tick. */
export function updateAction(f: FighterState, intent: Intent, ctx: ActionContext): ActionUpdate {
  const handler = HANDLERS[f.action.kind] as ActionHandler<Action>;
  return handler(f, intent, ctx);
}

export { attackSweepLive, attackTimings, attackMotionName, shieldLowering, type AttackTimings } from './attack';
export { advanceBlockImpact, applyBlockImpact, applyGuard, blockMotionName, blocksAttack, guardDirection, guardsAgainst, impactDirection, parries, roughlyFaces, shieldRaised, startBlockImpact } from './block';
export { IDLE_ACTION, IDLE_MOTION, idleMotionFor, isIdleMotion, LAND_SOFT_MOTION, SHEATHED_IDLE_MOTION, SHEATHED_RUN_MOTION } from './idleAction';
export { KICK_MAX_CROUCH, KICK_MOTION, STOMP_MOTION, GIANT_STOMP_MOTION, giantImpact, kickForm, kickSweepLive, kickTimings, type KickTimings } from './kick';
export { lyingSpot, stompMeasures, stompsOver, stompSpot } from './stomp';
export { advancePunchSlow, PUNCH_MOTION, punchHand, punchMotionName, punchSlowed, punchSweepLive, punchTimings, unarmed, type PunchTimings } from './punch';
import { updateCharge } from './wave';
export { waveArmTicks, waveSpecialOf } from './wave';
export { isDual, spinFacing, spinSign, startWhirlwind, steerHeading, updateWhirlwind, whirlwindDirection, lastTick as whirlwindLastTick, whirlwindHoldMotion, whirlwindLowMotion, whirlwindSpinMotion, whirlwindSweepLive, whirlwindTimings, WHIRLWIND_HOLD_MOTIONS, WHIRLWIND_LOW_MOTIONS, WHIRLWIND_SPIN_MOTIONS, type WhirlwindTimings } from './whirlwind';
export { castOf, castsNow, castTimings, dashOf, nextRound, roundIn, slamWaits, type CastTimings } from './cast';
export { canThrow, ropeOut, THROW_MOTION, throwMotionName, throwTimings, type ThrowTimings } from './throw';
export { offHandFree, sheatheMotionName, sheatheTimings, weaponless, type SheatheKind, type SheatheTimings } from './sheathe';
export { atRelease, holdOf, holdTimings, throwsNow, type HoldTimings } from './hold';
export { BIND_MOTIONS, bindTicks } from './bind';
export { BACKFLIP_LAND_MOTION, BACKFLIP_MAX_CROUCH, BACKFLIP_MOTION, backflip } from './backflip';
export { cartwheel, cartwheelPlayback, cartwheelSide, CARTWHEEL_LAND_MOTION, CARTWHEEL_MOTIONS } from './cartwheel';
export { fall, FALL_ACTION, FALL_MOTION } from './fall';
export { GET_UP_MOTION, GUARD_FROM_GET_UP, knockdown, KNOCKDOWN_MOTION, lyingTick, rightOf, ROLL_MIN_LEAN, ROLL_MOTIONS, rollSide, rollSlideTo } from './knockdown';
export { LAND_MOTION, RECOIL_MOTION, STAGGER_MOTION, stagger, staggerMotionName, staggerTicks } from './stagger';
export type { ActionContext, ActionHandler, ActionStarter, ActionUpdate } from './types';
