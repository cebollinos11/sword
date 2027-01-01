/**
 * The Cast Action (docs/plans/specials.md, kind `cast`): Wind-up → Release → Recovery, driven by the Motion its Special names (`CastSpecial.motion`) and its
 * `windUpEnd` and `releaseEnd` markers, as a Kick is. Its moment is the first Tick of Recovery, as the playhead reaches `releaseEnd`: the ground is shaken
 * (`shock`, `src/sim/shock.ts`), its projectiles leave the off hand (`shots`, `launchShots`), or its foot comes down (`stomp`, `src/sim/groundStomp.ts`). Shots in several `rounds` go on leaving through the Recovery, and
 * what breaks the cast off stops those still to come. What a cast does is all in its data, so any Weapon can have any.
 *
 * One with a `dash` (the Flèche) spends its Release running its wielder straight ahead, its facing held (`dashOf`, `src/sim/dash.ts`): on the ground, or falling as it goes in a Jump (`fly`, `step.ts`).
 *
 * It starts from where a Whirlwind does: Idle, or the Fall of a Jump. One with a shock, or a Stomp, slams as
 * its Fighter lands (`slamTick`): in the air the Weapon stays raised until the ground is near, and it comes down on it; landing sooner than it is raised, the Wind-up just
 * goes on, so it always gives its whole warning. One
 * press is one cast (`specialHeld`), and a button already held starts it as soon as it can. It is committed: attack, block, kick, throw, sheathe, jump and
 * Feint do nothing until it is over, and letting go of the button does not cancel it. The Fighter walks on slowly (`walk`), and turns.
 *
 * Its Rage is paid as it starts (`stepRage`), or a part of it (`startCost`) and the rest at its moment; what is paid is gone if it is broken off: by a Stagger, a Knockdown, a Bind or a Disarm, or by walking off a ledge. What Staggers
 * nobody does not break it: a Shove, a Punch, a Hit that Poise soaks or an invulnerable effect takes.
 */
import { slamsDown, weaponMotion, type CastDash, type CastSpecial, type TuningData } from '../../tuning';
import { ticksToLand } from '../air';
import { secondsToTicks } from '../constants';
import { groundBelow } from '../ground';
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

/** The dash `f` is in the middle of as its Action is `a`, and how far (m) it carries it a Tick; null when it is in none. */
export function dashOf(a: Action, weapon: string, tuning: TuningData): { readonly dash: CastDash; readonly step: number } | null {
  if (a.kind !== 'Cast' || a.phase !== 'Release') return null;
  const special = castOf(a, tuning);
  if (!special.dash) return null;
  const { windUpEnd, releaseEnd } = castTimings(tuning, weapon, special);
  return { dash: special.dash, step: special.dash.distance / Math.max(1, releaseEnd - windUpEnd) };
}

/** The Ticks from playhead `tick` of a cast to the next round of its shots, 0 as one leaves; null when none is left (or it has no shots). */
export function nextRound({ shots }: CastSpecial, { releaseEnd }: CastTimings, tick: number): number | null {
  if (!shots) return null;
  if (tick <= releaseEnd) return releaseEnd - tick;
  const { rounds = 1, roundTicks = 0 } = shots;
  for (let k = 1; k < rounds; k++) if (tick <= releaseEnd + k * roundTicks) return releaseEnd + k * roundTicks - tick;
  return null;
}

/** ...of the cast Fighter `f` is in; null too when it is in none. */
export function roundIn(f: Pick<FighterState, 'action' | 'motion' | 'weapon'>, tuning: TuningData): number | null {
  if (f.action.kind !== 'Cast') return null;
  const special = castOf(f.action, tuning);
  return nextRound(special, castTimings(tuning, f.weapon, special), f.motion.tick);
}

/** The Special button starts the cast of a Fighter whose Special is one: with its Weapon in hand (or, Sheathed, the bare hands' own), and the Rage for it. */
export const startCast: ActionStarter = (f, intent, ctx) => {
  if (intent.special !== true || f.specialHeld || (f.sheathed && ctx.tuning.specials.unarmed === undefined)) return null;
  const special = specialOf(f, ctx.tuning);
  if (special?.kind !== 'cast' || !hasRageFor(f, ctx.tuning)) return null;
  const { name, motion } = special;
  ctx.emit({ type: 'CastPhase', fighter: ctx.fighter, name, phase: 'Wind-up' });
  return { action: { kind: 'Cast', phase: 'Wind-up', name, ...(special.shots && intent.sight && { sight: intent.sight }) }, motion: { name: motion, tick: 0 } };
};

function enter(a: CastAction, phase: AttackPhase, tick: number, f: FighterState, ctx: ActionContext): ActionUpdate {
  if (phase !== a.phase) ctx.emit({ type: 'CastPhase', fighter: ctx.fighter, name: a.name, phase });
  return { action: { ...a, phase }, motion: { name: f.motion.name, tick } };
}

/**
 * The playhead of a slam that would be at `tick` now, in a Fighter that jumped: it waits at the end of the Wind-up until the time left to fall is the Release's, and at the
 * end of the Release for the ground itself (the ground may drop away under it), so its moment is the first Tick on the ground. On the ground, `tick`.
 */
function slamTick(f: FighterState, tick: number, t: CastTimings, ctx: ActionContext): number {
  if (!f.air?.jumped || tick < t.windUpEnd) return tick;
  if (tick > t.windUpEnd) return Math.min(tick, t.releaseEnd - 1);
  const ground = groundBelow(ctx.arena, f.position.x, f.position.z, f.y + ctx.tuning.fall.stepUp);
  return ground && ticksToLand(f.y, f.air.vy, ground.y, ctx.tuning) <= t.releaseEnd - t.windUpEnd ? tick : t.windUpEnd - 1;
}

/** Whether the slam of `f`, in the air, is waiting for the ground (`slamTick`): its playhead stands still. */
export function slamWaits(f: Pick<FighterState, 'action' | 'air' | 'motion' | 'weapon'>, tuning: TuningData): boolean {
  if (f.action.kind !== 'Cast' || !f.air?.jumped) return false;
  const special = castOf(f.action, tuning);
  const { windUpEnd, releaseEnd } = castTimings(tuning, f.weapon, special);
  return slamsDown(special) && (f.motion.tick === windUpEnd - 1 || f.motion.tick === releaseEnd - 1);
}

export const updateCast: ActionHandler<CastAction> = (f, intent, ctx) => {
  const special = castOf(f.action, ctx.tuning);
  const t = castTimings(ctx.tuning, f.weapon, special);
  // Until the last of its shots leave the hand they follow the Player's latest sight, as a Throw's does.
  const a = intent.sight && nextRound(special, t, f.motion.tick + 1) !== null ? { ...f.action, sight: intent.sight } : f.action;
  const tick = slamsDown(special) ? slamTick(f, f.motion.tick + 1, t, ctx) : f.motion.tick + 1;
  switch (a.phase) {
    case 'Wind-up':
      return enter(a, tick >= t.windUpEnd ? 'Release' : 'Wind-up', tick, f, ctx);
    case 'Release':
      return enter(a, tick >= t.releaseEnd ? 'Recovery' : 'Release', tick, f, ctx);
    case 'Recovery':
      return tick >= t.end ? { action: IDLE_ACTION, motion: IDLE_MOTION } : enter(a, 'Recovery', tick, f, ctx);
  }
};
