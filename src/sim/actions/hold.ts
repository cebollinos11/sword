/**
 * The Hold Action's clocks (docs/plans/specials.md, kind `hold`; `src/sim/hold.ts` has the rest: who is caught, where the victim is, and how the link ends).
 *
 * The Holder plays three Motions of its Special (`holdMotions`). The first reaches out, by its `windUpEnd` and `releaseEnd` markers as an Attack does: it
 * catches in the Release, and a miss stands through the Recovery. With a victim caught it plays the second (Lift), holds its last pose for as long as it
 * carries (Carry), and lets go at the `releaseEnd` marker of the third (Throw), whose rest is its Recovery. A press of the Special button, or attack, while it
 * carries throws at once. Nothing else it asks for does anything, and there is no letting go. But one with `chargeSeconds` (the Hook and Fling) is charged first, as a
 * Whirlwind is coiled: the button held through the start of the first Motion (Charge), whose pose it keeps for as long as it is
 * held on; let go once charged it reaches out, let go sooner it is off, for no Rage.
 *
 * It starts where a cast does, but only on the ground: Idle, one press one hold (`specialHeld`). Its Rage is spent when it catches (`stepRage`).
 */
import { holdMotions, weaponMotion, type HoldSpecial, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import { hasRageFor } from '../rage';
import { specialOf } from '../special';
import type { Action, HoldAction, HolderAction, HoldPhase } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { advance, type ActionHandler, type ActionStarter } from './types';

/** The hold's points in time, as playhead Ticks of the Motion each is in. */
export interface HoldTimings {
  /** Its button must be held until here (0: a press is enough). */
  readonly chargeEnd: number;
  /** Reaching out: from here on it catches... */
  readonly windUpEnd: number;
  /** ...until here, and is Idle again here if it caught no one. */
  readonly releaseEnd: number;
  readonly missEnd: number;
  /** The Lift is done. */
  readonly liftEnd: number;
  /** Ticks it carries, unless it throws sooner (0: it does not carry). */
  readonly carry: number;
  /** The Throw lets go here, and is over here. */
  readonly letGo: number;
  readonly throwEnd: number;
}

/** The hold `a` is of: the Special it began as, whatever its Fighter has by now. */
export function holdOf(a: Pick<HoldAction, 'name'>, tuning: Pick<TuningData, 'specials'>): HoldSpecial {
  const special = tuning.specials.specials[a.name];
  if (special?.kind !== 'hold') throw new Error(`"${a.name}" is not a hold`);
  return special;
}

/** The points in time of `special` as a Fighter wielding `weapon` does it (its Motion overrides, if any, set them). */
export function holdTimings(tuning: TuningData, weapon: string, special: HoldSpecial): HoldTimings {
  const names = holdMotions(special);
  const motion = (name: string) => {
    const m = weaponMotion(tuning, weapon, name);
    if (!m) throw new Error(`No Motion "${name}" for the ${special.name}`);
    return m;
  };
  const marker = (name: string, key: 'windUpEnd' | 'releaseEnd') => {
    const at = motion(name).markers[key];
    if (at === undefined) throw new Error(`Hold Motion "${name}" needs a ${key} marker`);
    return secondsToTicks(at);
  };
  return {
    chargeEnd: secondsToTicks(special.chargeSeconds ?? 0),
    windUpEnd: marker(names.reach, 'windUpEnd'),
    releaseEnd: marker(names.reach, 'releaseEnd'),
    missEnd: secondsToTicks(motion(names.reach).duration),
    liftEnd: secondsToTicks(motion(names.lift).duration),
    carry: secondsToTicks(special.carrySeconds),
    letGo: marker(names.throw, 'releaseEnd'),
    throwEnd: secondsToTicks(motion(names.throw).duration),
  };
}

/** Whether this Tick, which took a Fighter from Action `was` to `now`, is the one it lets go of whom it throws. */
export const throwsNow = (was: Action, now: Action): boolean => was.kind === 'Hold' && was.role === 'Holder' && was.phase === 'Throw' && now.kind === 'Hold' && now.role === 'Holder' && now.phase === 'Recovery';

/** Whether this Tick begins the Release of a hold: its Holder steps in (`HoldSpecial.lunge`). */
export const atRelease = (was: Action, now: Action): now is HolderAction => now.kind === 'Hold' && now.role === 'Holder' && now.phase === 'Release' && !(was.kind === 'Hold' && was.role === 'Holder' && was.phase === 'Release');

/** The Special button starts the hold of a Fighter whose Special is one: on the ground, with its Weapon in hand (or, Sheathed, the bare hands' own), and the Rage for it. */
export const startHold: ActionStarter = (f, intent, ctx) => {
  if (intent.special !== true || f.specialHeld || f.air || (f.sheathed && ctx.tuning.specials.unarmed === undefined)) return null;
  const special = specialOf(f, ctx.tuning);
  if (special?.kind !== 'hold' || !hasRageFor(f, ctx.tuning)) return null;
  const { name } = special;
  const phase = special.chargeSeconds === undefined ? 'Wind-up' : 'Charge';
  ctx.emit({ type: 'HoldPhase', fighter: ctx.fighter, name, phase });
  return { action: { kind: 'Hold', role: 'Holder', name, phase }, motion: { name: holdMotions(special).reach, tick: 0 } };
};

export const updateHold: ActionHandler<HoldAction> = (f, intent, ctx) => {
  const a = f.action;
  // Its Holder's clock is its own (`placeHeld`).
  if (a.role === 'Held') return { action: a, motion: f.motion };
  const special = holdOf(a, ctx.tuning);
  const names = holdMotions(special);
  const t = holdTimings(ctx.tuning, f.weapon, special);
  const motion = advance(f.motion);
  const { tick } = motion;
  const to = (phase: HoldPhase, name = f.motion.name, at = tick) => {
    if (phase !== a.phase) ctx.emit({ type: 'HoldPhase', fighter: ctx.fighter, name: a.name, phase });
    const { carried, charged: _charged, with: held, ...rest } = a;
    return {
      action: { ...rest, phase, ...(held !== undefined && phase !== 'Recovery' && { with: held }), ...(phase === 'Carry' && { carried: a.phase === 'Carry' ? (carried ?? 0) + 1 : 0 }) },
      motion: { name, tick: at },
    };
  };
  switch (a.phase) {
    case 'Charge':
      if (intent.special !== true) return a.charged === undefined ? { action: IDLE_ACTION, motion: IDLE_MOTION } : to('Wind-up');
      if (tick < t.chargeEnd) return to('Charge');
      return { action: { ...a, charged: a.charged === undefined ? 0 : a.charged + 1 }, motion: { name: f.motion.name, tick: t.chargeEnd } };
    case 'Wind-up':
      return to(tick >= t.windUpEnd ? 'Release' : 'Wind-up');
    case 'Release':
      return to(tick >= t.releaseEnd ? 'Recovery' : 'Release');
    case 'Lift':
      if (tick < t.liftEnd) return to('Lift');
      return t.carry > 0 ? to('Carry', names.lift, t.liftEnd) : to('Throw', names.throw, 0);
    case 'Carry': {
      const now = (intent.special === true && !f.specialHeld) || intent.attack;
      return now || (a.carried ?? 0) + 1 >= t.carry ? to('Throw', names.throw, 0) : to('Carry', names.lift, t.liftEnd);
    }
    case 'Throw':
      return to(tick >= t.letGo ? 'Recovery' : 'Throw');
    case 'Recovery':
      return tick >= (f.motion.name === names.throw ? t.throwEnd : t.missEnd) ? { action: IDLE_ACTION, motion: IDLE_MOTION } : to('Recovery');
  }
};
