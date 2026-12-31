/**
 * The Bind Action's clock (`src/sim/bind.ts` has the rest): its Intent is ignored and its playhead runs on, a Tick at a time. The caught Fighter is
 * let go when its Weapon is torn away; should nothing do it (the Duel ended), it goes Idle with the circle, and the Wrench after its follow-through.
 */
import type { TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { BindAction } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { advance, type ActionHandler } from './types';

/** The Motion each side of a Bind plays. */
export const BIND_MOTIONS = { Wrench: 'BindWrench', Caught: 'BindCaught' } as const;

/** A Bind's phases in Ticks (Tuning Data `disarm.bind`): the blades locked, the circle, and the Wrench's follow-through. */
export const bindTicks = (tuning: Pick<TuningData, 'disarm'>): { readonly lock: number; readonly wrench: number; readonly follow: number } => {
  const { lockSeconds, wrenchSeconds, followSeconds } = tuning.disarm.bind;
  return { lock: Math.max(1, secondsToTicks(lockSeconds)), wrench: Math.max(1, secondsToTicks(wrenchSeconds)), follow: Math.max(1, secondsToTicks(followSeconds)) };
};

export const updateBind: ActionHandler<BindAction> = (f, _intent, ctx) => {
  const { lock, wrench, follow } = bindTicks(ctx.tuning);
  const end = lock + wrench + (f.action.role === 'Wrench' ? follow : 1);
  if (f.motion.tick + 1 >= end) return { action: IDLE_ACTION, motion: IDLE_MOTION };
  return { action: f.action, motion: { ...advance(f.motion), ...(f.motion.hold && { hold: f.motion.hold }) } };
};
