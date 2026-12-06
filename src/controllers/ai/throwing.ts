/**
 * Throwing daggers: kiting (`kites`), whether it throws (`toss`) and where it aims (`throwAim`).
 */
import { canThrow, type FighterState, type Intent, type SimState, throwTimings, TICK_SECONDS, type Vec2 } from '../../sim';
import type { Sighting } from './types';
import { AIM_HEIGHT, DEG, DISENGAGE_MARGIN } from './constants';
import { type AiContext, chance, random, swingReach } from './context';
import { clearLine } from './team';

/** The dagger leaves the left hand, this far (m) off the thrower's centreline, and flies parallel to its facing. */
const LEFT_HAND = 0.12;

/** The height (m) of the throwing hand above the feet at Release. */
const HAND_HEIGHT = 1.65;

/** It only throws at a target walking away faster than this fraction of its walk speed. */
const FLEEING = 0.25;

/** The widest error (radians) a throw's aim can have, at a mistake rate of 1. */
const AIM_ERROR = 0.25;

/**
 * Whether it kites this tactic (`kite`): with daggers left and `target` within its own reach plus DISENGAGE_MARGIN, rolled
 * as it picks its tactic. Draws nothing without `kite`, daggers, or the target that close.
 */
export function kites(ctx: AiContext, self: FighterState, target: Sighting): boolean {
  if (ctx.skill.kite <= 0 || !canThrow(self, ctx.tuning)) return false;
  const flat = Math.hypot(target.position.x - self.position.x, target.position.z - self.position.z);
  return flat <= swingReach(ctx, target) + DISENGAGE_MARGIN && chance(ctx, ctx.skill.kite);
}

/**
 * Whether to throw a dagger at `target` this Tick: it has daggers left, the target is beyond its reach and
 * within `throwRange`, in line of sight, and was last seen walking away (or, at `throwStanding`, not). At `throwRate`
 * per Tick, lost at `mistakeRate`. Rolls the aim error for the throw. Draws from the generator only when a throw is possible.
 */
export function toss(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2): boolean {
  const { throwRange } = ctx.tuning.ai;
  const { throwRate, mistakeRate } = ctx.skill;
  if (throwRate <= 0 || !canThrow(self, ctx.tuning) || dist <= swingReach(ctx, self) || dist > throwRange) return false;
  // Kiting, it backs off before it throws: from at least half the Disengage margin beyond the target's reach.
  if (ctx.memory.tactic.kite && dist < swingReach(ctx, target) + DISENGAGE_MARGIN / 2) return false;
  const walkingAway = (target.velocity.x * toward.x + target.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  // A target not walking away: only at `throwStanding` (a Skirmisher), rolled once the throw is.
  const standing = walkingAway < FLEEING;
  if ((standing && ctx.skill.throwStanding <= 0) || !clearLine(ctx, state, self, target)) return false;
  if (!chance(ctx, throwRate * (1 - mistakeRate))) return false;
  if (standing && !chance(ctx, ctx.skill.throwStanding)) return false;
  ctx.memory.aimError = mistakeRate > 0 ? (random(ctx) * 2 - 1) * AIM_ERROR * mistakeRate : 0;
  return true;
}

/**
 * The facing and pitch that put a dagger on `target`: aimed at where it will be when the dagger gets there (its
 * last seen walk over Reaction Time, the Wind-up still to run and the flight), from the left hand, with the
 * arc's drop made up and the loft taken off, plus the error rolled for this throw.
 */
export function throwAim(ctx: AiContext, self: FighterState, target: Sighting, dist: number): Pick<Intent, 'face' | 'pitch'> {
  const { speed, gravity, loft } = ctx.tuning.dagger;
  const windUpEnd = throwTimings(ctx.tuning, self.weapon).windUpEnd;
  const windUp = self.action.kind === 'Throw' ? Math.max(0, windUpEnd - self.motion.tick) : windUpEnd;
  const ticks = ctx.reactionTicks + windUp + dist / speed / TICK_SECONDS;
  const x = target.position.x + target.velocity.x * ticks;
  const z = target.position.z + target.velocity.z * ticks;
  // Aim from the left hand (it sits left of the facing, which is (cos, -sin)); one pass settles the heading.
  const rough = Math.atan2(x - self.position.x, z - self.position.z);
  const hx = self.position.x + Math.cos(rough) * LEFT_HAND;
  const hz = self.position.z - Math.sin(rough) * LEFT_HAND;
  const flat = Math.max(Math.hypot(x - hx, z - hz), 0.5);
  const flight = flat / speed;
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  const rise = target.y + AIM_HEIGHT * (target.size?.height ?? 1) * (1 - crouchDrop * target.crouch) - (self.y + HAND_HEIGHT * (self.size?.height ?? 1)) + 0.5 * gravity * flight * flight;
  return { face: Math.atan2(x - hx, z - hz) + ctx.memory.aimError, pitch: Math.atan2(rise, flat) - loft * DEG };
}
