/**
 * The Throw Action: Wind-up → Release → Recovery, driven by the Throw Motion (the off, left hand takes the dagger by its point, draws it
 * back behind the head and snaps it forward). Phase boundaries come from the Motion's `windUpEnd` and `releaseEnd` markers, as for an
 * Attack, and like an Attack's its Wind-up plays to its held pose and holds there while throw is held, for up to `dagger.maxHoldTicks`.
 * It cannot be cancelled. The dagger leaves the hand on the first Tick of Release (spent in `step.ts`). The Fighter can still walk (at
 * `dagger.throwWalkFactor`), turn and crouch.
 *
 * One on a rope (a `tether`: the Grappling Hook, `src/sim/hook.ts`) has no Recovery: it stays in Release, its arm out after the hook, and once the hook has caught
 * someone hauls hand over hand (the Motion past `releaseEnd`, round and round). `resolveHooks` ends it.
 */
import { hasShield, throwableTuning, weaponByName, weaponMotion, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { AttackPhase, FighterState, ThrowAction } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionHandler, ActionStarter, ActionUpdate } from './types';

/** The Motion that animates (and times) a Throwing Knife's Throw; every other Throwable names its own (`motion`). */
export const THROW_MOTION = 'Throw';

/** The Motion a Fighter's Throw plays: its Throwable's (`throwables.<kind>.motion`; the daggers' is `THROW_MOTION`). */
export const throwMotionName = (tuning: TuningData, f: Pick<FighterState, 'throwable'>): string => throwableTuning(tuning, f.throwable).motion;

/** Phase boundaries of a Throw, as Motion playhead Ticks. */
export interface ThrowTimings {
  /** Wind-up ends and Release starts here: the dagger leaves the hand. */
  readonly windUpEnd: number;
  /** Release ends and Recovery starts here. */
  readonly releaseEnd: number;
  /** Recovery ends and the Fighter is Idle again. */
  readonly end: number;
}

/** Phase boundaries of the Throw of Fighter `f`: its Throwable's Throw Motion, as its Weapon plays it (an override, if any, sets them). */
export function throwTimings(tuning: TuningData, f: Pick<FighterState, 'weapon' | 'throwable'>): ThrowTimings {
  const name = throwMotionName(tuning, f);
  const motion = weaponMotion(tuning, f.weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the Throw`);
  const { windUpEnd, releaseEnd } = motion.markers;
  if (windUpEnd === undefined || releaseEnd === undefined) throw new Error(`Throw Motion "${name}" needs windUpEnd and releaseEnd markers`);
  return { windUpEnd: secondsToTicks(windUpEnd), releaseEnd: secondsToTicks(releaseEnd), end: secondsToTicks(motion.duration) };
}

const play = (name: string, action: ThrowAction, tick: number): ActionUpdate => ({ action, motion: { name, tick } });

/**
 * Whether `f` can Throw its Throwable: it carries one (`noThrowable`), has one left, and a free off hand (a dual Weapon, the Twin Swords, fills it;
 * a shield-bearer's holds the shield), which every Fighter has while Sheathed (its Weapon rides its body).
 */
export const canThrow = (f: Pick<FighterState, 'daggers' | 'weapon' | 'sheathed' | 'noThrowable'>, tuning: TuningData): boolean =>
  !f.noThrowable && f.daggers > 0 && (f.sheathed || (weaponByName(tuning, f.weapon).grip !== 'dual' && !hasShield(tuning, f.weapon)));

/** Whether `f` has a hook out on its rope: it can do nothing else but turn and walk slowly. */
export const ropeOut = (f: Pick<FighterState, 'action'>): boolean => f.action.kind === 'Throw' && f.action.rope !== undefined;

/** Pressing throw starts a Throw if `canThrow` (`startAction` already refuses anything in the air unless the Fighter jumped there). Crouching is allowed. */
export const startThrow: ActionStarter = (f, intent, ctx) => {
  if (intent.throw !== true || !canThrow(f, ctx.tuning)) return null;
  return play(throwMotionName(ctx.tuning, f), { kind: 'Throw', phase: 'Wind-up', startTick: ctx.tick, ...(intent.sight && { sight: intent.sight }) }, 0);
};

export const updateThrow: ActionHandler<ThrowAction> = (f, intent, ctx) => {
  // Until the throwable leaves the hand, the Throw keeps the Player's latest sight: it is thrown at what the crosshair is on as it goes.
  const a = intent.sight && f.action.phase === 'Wind-up' ? { ...f.action, sight: intent.sight } : f.action;
  const t = throwTimings(ctx.tuning, f);
  const name = throwMotionName(ctx.tuning, f);
  const enter = (next: ThrowAction, phase: AttackPhase, at: number): ActionUpdate => play(name, { ...next, phase }, at);
  const tick = f.motion.tick;
  switch (a.phase) {
    case 'Wind-up': {
      // Wind-up always plays to its held pose; it then holds (playhead frozen) while throw is held, until the hold runs out.
      if (tick < t.windUpEnd) return enter(a, 'Wind-up', tick + 1);
      const held = a.held ?? 0;
      if (intent.throwHeld === true && held < ctx.tuning.dagger.maxHoldTicks) return enter({ ...a, held: held + 1 }, 'Wind-up', tick);
      return enter(throwableTuning(ctx.tuning, f.throwable).tether ? { ...a, rope: {} } : a, 'Release', tick + 1);
    }
    case 'Release':
      if (a.rope) return enter(a, 'Release', a.rope.with === undefined ? Math.min(tick + 1, t.releaseEnd) : tick + 1 > t.end ? t.releaseEnd + 1 : tick + 1);
      return enter(a, tick + 1 >= t.releaseEnd ? 'Recovery' : 'Release', tick + 1);
    case 'Recovery':
      if (tick + 1 >= t.end) return { action: IDLE_ACTION, motion: IDLE_MOTION };
      return play(name, a, tick + 1);
  }
};
