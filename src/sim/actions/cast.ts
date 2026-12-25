/**
 * The Cast Action (docs/plans/specials.md, kind `cast`): Wind-up → Release → Recovery, driven by the Motion its Special names (`CastSpecial.motion`) and its
 * `windUpEnd` and `releaseEnd` markers, as a Kick is. Its moment is the first Tick of Recovery, as the playhead reaches `releaseEnd`: the ground is shaken
 * (`shock`, `src/sim/shock.ts`), its projectiles leave the off hand (`shots`, `launchShots`), or both. What a cast does is all in its data, so any Weapon can have any.
 *
 * It starts from where a Whirlwind does: Idle, or the Fall of a Jump (one with a shock only on the ground, for there is nothing to slam in the air). One
 * press is one cast (`specialHeld`), and a button already held starts it as soon as it can. It is committed: attack, block, kick, throw, sheathe, jump and
 * Feint do nothing until it is over, and letting go of the button does not cancel it. The Fighter walks on slowly (`walk`), and turns.
 *
 * Its Rage is paid as it starts (`stepRage`), or a part of it (`startCost`) and the rest at its moment; what is paid is gone if it is broken off: by a Stagger, a Knockdown, a Bind or a Disarm, or by walking off a ledge. What Staggers
 * nobody does not break it: a Shove, a Punch, a Hit that Poise soaks or an invulnerable effect takes.
 */
import { weaponMotion, type CastSpecial, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import { hasRageFor } from '../rage';
import { specialOf } from '../special';
import type { Action, AttackPhase, CastAction, FighterState } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionContext, ActionHandler, ActionStarter, ActionUpdate } from './types';

/** Phase boundaries of a cast, as Motion playhead Ticks. */
export interface CastTimings {
  /** Wind-up ends and Release starts here. */
  readonly windUpEnd: number;
  /** Release ends here: the moment. */
  readonly releaseEnd: number;
  /** Recovery ends and the Fighter is Idle again. */
  readonly end: number;
}

/** The cast `a` is of: the Special it began as, whatever its Fighter has by now. */
export function castOf(a: Pick<CastAction, 'name'>, tuning: Pick<TuningData, 'specials'>): CastSpecial {
  const special = tuning.specials.specials[a.name];
  if (special?.kind !== 'cast') throw new Error(`"${a.name}" is not a cast`);
  return special;
}

/** Phase boundaries of `special` as a Fighter wielding `weapon` casts it (its Motion override, if any, sets them). */
export function castTimings(tuning: TuningData, weapon: string, special: CastSpecial): CastTimings {
  const motion = weaponMotion(tuning, weapon, special.motion);
  if (!motion) throw new Error(`No Motion "${special.motion}" for the ${special.name}`);
  const { windUpEnd, releaseEnd } = motion.markers;
  if (windUpEnd === undefined || releaseEnd === undefined) throw new Error(`Cast Motion "${special.motion}" needs windUpEnd and releaseEnd markers`);
  return { windUpEnd: secondsToTicks(windUpEnd), releaseEnd: secondsToTicks(releaseEnd), end: secondsToTicks(motion.duration) };
}

/** Whether this Tick, which took a Fighter from Action `was` to `now`, is its cast's moment. */
export const castsNow = (was: Action, now: Action): now is CastAction => now.kind === 'Cast' && now.phase === 'Recovery' && was.kind === 'Cast' && was.phase === 'Release';

/** The Special button starts the cast of a Fighter whose Special is one: with its Weapon in hand (or, Sheathed, the bare hands' own), and the Rage for it. */
export const startCast: ActionStarter = (f, intent, ctx) => {
  if (intent.special !== true || f.specialHeld || (f.sheathed && ctx.tuning.specials.unarmed === undefined)) return null;
  const special = specialOf(f, ctx.tuning);
  if (special?.kind !== 'cast' || !hasRageFor(f, ctx.tuning) || (special.shock && f.air)) return null;
  const { name, motion } = special;
  ctx.emit({ type: 'CastPhase', fighter: ctx.fighter, name, phase: 'Wind-up' });
  return { action: { kind: 'Cast', phase: 'Wind-up', name, ...(special.shots && intent.sight && { sight: intent.sight }) }, motion: { name: motion, tick: 0 } };
};

function enter(a: CastAction, phase: AttackPhase, tick: number, f: FighterState, ctx: ActionContext): ActionUpdate {
  if (phase !== a.phase) ctx.emit({ type: 'CastPhase', fighter: ctx.fighter, name: a.name, phase });
  return { action: { ...a, phase }, motion: { name: f.motion.name, tick } };
}

export const updateCast: ActionHandler<CastAction> = (f, intent, ctx) => {
  const special = castOf(f.action, ctx.tuning);
  // Until its shots leave the hand they follow the Player's latest sight, as a Throw's does.
  const a = special.shots && intent.sight && f.action.phase !== 'Recovery' ? { ...f.action, sight: intent.sight } : f.action;
  const t = castTimings(ctx.tuning, f.weapon, special);
  const tick = f.motion.tick + 1;
  switch (a.phase) {
    case 'Wind-up':
      return enter(a, tick >= t.windUpEnd ? 'Release' : 'Wind-up', tick, f, ctx);
    case 'Release':
      return enter(a, tick >= t.releaseEnd ? 'Recovery' : 'Release', tick, f, ctx);
    case 'Recovery':
      return tick >= t.end ? { action: IDLE_ACTION, motion: IDLE_MOTION } : enter(a, 'Recovery', tick, f, ctx);
  }
};
