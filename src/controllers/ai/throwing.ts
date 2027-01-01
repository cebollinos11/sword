/**
 * Throwing its Throwable (docs/plans/throwables.md, Stage 4): kiting (`kites`), whether it throws (`toss`) and where it aims
 * (`throwAim`), each by its own kind's numbers and rules. A Throwing Spear (a Knockdown) it throws at a standing target too; a Spear or a
 * Fuma (only a shield Blocks them) never at a shield facing it; a Fuma (it cuts through everyone, allies too) only down a line clear of
 * allies, the readier the more enemies stand along it; a rocket (it explodes) at a shield too, but only where neither it nor an ally is caught, the readier the
 * more enemies are.
 */
import * as DMath from '../../detMath';
import { canThrow, type FighterState, type Intent, type SimState, throwTimings, TICK_SECONDS, type Vec2 } from '../../sim';
import { type ProjectileTuning, throwableTuning, type ProjectileLook, type ThrowableTuning } from '../../tuning';
import type { Ally, Enemy, Sighting } from './types';
import { AIM_HEIGHT, DEG, DISENGAGE_MARGIN } from './constants';
import { aimedAt, type AiContext, chance, random, swingReach } from './context';
import { clearLine } from './team';
import { shieldOf } from './shield';
import { answerTo } from './specialSeen';
import { carryIsSafe } from './safety';

/**
 * Where each look leaves the hand at Release (the left hand, as its Throw Motion poses it: docs/plans/throwables.md, Stage 2): this far (m)
 * left of the thrower's centreline, and this high (m) above its feet. Each flies parallel to its facing.
 */
const HAND: Readonly<Record<ProjectileLook, { readonly left: number; readonly height: number }>> = {
  dagger: { left: 0.12, height: 1.65 },
  spear: { left: 0.27, height: 1.55 },
  fuma: { left: 0.24, height: 1.87 },
  hook: { left: 0.23, height: 1.66 },
  rocket: { left: 0.27, height: 1.42 },
  boulder: { left: 0.38, height: 1.76 },
  // Flung as a dagger is, by a cast (`FanThrow`).
  card: { left: 0.12, height: 1.65 },
  // (A wave leaves the swing, before its Fighter: `ai/wave.ts`.)
  crescent: { left: 0, height: 1.5 },
};

/** A hook is thrown only from this far (m) within its rope, and only with no other enemy this near (m) to strike the thrower as it hauls. */
const HOOK_WITHIN = 1.5;
const HOOK_ALONE = 4;

/** A Throwable whose Hit knocks down (the Spear, the hook) it throws at a standing target too, at least at this share of its throws (`throwStanding`). */
const KNOCKDOWN_STANDING = 0.5;

/** One that keeps its place on its Warband's ground (`AiController.guard`) throws at a standing or coming target at least at this share of its throws. */
const POSTED_STANDING = 0.2;

/** A Fuma's line (it cuts through Fighters) is clear of an ally only this far (m) beyond the Fuma's own reach (`radius`): a body's half width and a step. */
const FUMA_CLEAR = 0.6;

/** How far (m) past its target it keeps a Fuma's line clear of allies: it flies on through the target. */
const FUMA_BEYOND = 6;

/** With a second enemy along a Fuma's line, it throws it this many times as readily. */
const FUMA_LINE_BONUS = 2;

/** How high (m) over its target's ground it aims a boulder. */
const BOULDER_AIM = 0.3;

/** What explodes it throws only so that its explosion (`blast.radius`) ends this far (m) short of itself once the target has come on through the Wind-up, and this far short of any ally. */
const BLAST_CLEAR = 1.5;
const BLAST_ALLY_CLEAR = 1;
/** The share of its walk speed it reckons a target not yet coming at it may come on at. */
const BLAST_COMING = 0.5;
/** With a second enemy near enough to be caught in its explosion, it throws it this many times as readily. */
const BLAST_BONUS = 2;

/** It only throws at a target walking away faster than this fraction of its walk speed. */
export const FLEEING = 0.25;

/** The widest error (radians) a throw's aim can have, at a mistake rate of 1. */
export const AIM_ERROR = 0.25;

/**
 * Whether it kites this tactic (`kite`): with daggers left and `target` within its own reach plus DISENGAGE_MARGIN, rolled
 * as it picks its tactic. Draws nothing without `kite`, daggers, or the target that close.
 */
export function kites(ctx: AiContext, self: FighterState, target: Sighting): boolean {
  if (ctx.skill.kite <= 0 || !canThrow(self, ctx.tuning)) return false;
  const flat = DMath.hypot(target.position.x - self.position.x, target.position.z - self.position.z);
  return flat <= swingReach(ctx, target) + DISENGAGE_MARGIN && chance(ctx, ctx.skill.kite);
}

/** The Throwable `f` carries (the Throwing Knives unless it carries another). */
export const ownThrowable = (ctx: AiContext, f: Pick<FighterState, 'throwable'>): ThrowableTuning => throwableTuning(ctx.tuning, f.throwable);

/**
 * Whether to throw its Throwable at `target` this Tick: it has one left, the target is beyond its reach and
 * within `throwRange`, in line of sight, and was last seen walking away (or, at `throwStanding`, not; a Throwable that knocks down at
 * least at KNOCKDOWN_STANDING). Not a Spear or a Fuma at a shield raised or not that faces it (`shieldOnly`: the shield Blocks it); a Fuma
 * only down a line no ally stands near (`fumaLine`; a hook too, and only with no other enemy near: it hauls defenceless), FUMA_LINE_BONUS times as readily with another enemy along it. At `throwRate`
 * per Tick, lost at `mistakeRate`. Rolls the aim error for the throw. Draws from the generator only when a throw is possible.
 * What explodes: only where `blastSafe`, BLAST_BONUS times as readily with another enemy near the target; a shield facing it does not put it off (it takes the blow, not the explosion).
 * One with a `kickback`: only with safe ground behind it to be thrown back over.
 * `posted`: it keeps its place on its Warband's ground, and throws at a coming target too (POSTED_STANDING).
 * `enemies` and `mates` (as seen) matter only to a Throwable that cuts on through Fighters (`pierces`).
 */
export function toss(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, enemies: readonly Enemy[] = [], mates: readonly Ally[] = [], posted = false): boolean {
  const { throwRange } = ctx.tuning.ai;
  const { throwRate, mistakeRate } = ctx.skill;
  if (throwRate <= 0 || !canThrow(self, ctx.tuning) || dist <= swingReach(ctx, self) || dist > throwRange || answerTo(ctx, target)?.spare) return false;
  // Kiting, it backs off before it throws: from at least half the Disengage margin beyond the target's reach.
  if (ctx.memory.tactic.kite && dist < swingReach(ctx, target) + DISENGAGE_MARGIN / 2) return false;
  const kind = ownThrowable(ctx, self);
  // Only a shield Blocks it: never into a shield (raised or not) that faces it, unless it explodes there.
  if (kind.shieldOnly && !kind.blast && shieldOf(ctx, target) !== undefined && !target.sheathed && aimedAt(target, self)) return false;
  const walkingAway = (target.velocity.x * toward.x + target.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  // A target not walking away: only at `throwStanding` (a Skirmisher; a Throwable that knocks down, at least KNOCKDOWN_STANDING), rolled once the throw is.
  const standing = walkingAway < FLEEING;
  const throwStanding = Math.max(ctx.skill.throwStanding, kind.onHit === 'knockdown' || kind.onHit === 'hook' ? KNOCKDOWN_STANDING : 0, posted ? POSTED_STANDING : 0);
  if ((standing && throwStanding <= 0) || !clearLine(ctx, state, self, target)) return false;
  let rate = throwRate;
  if (kind.tether) {
    if (dist > kind.tether.reach - HOOK_WITHIN) return false;
    if (enemies.some(({ o }) => o !== target && !o.fallen && DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z) < HOOK_ALONE)) return false;
    // Whom it drags in bowls over anyone on the way, its mates too.
    if (!fumaLine(ctx, self, kind, target, dist, enemies, mates).clear) return false;
  }
  if (kind.blast) {
    if (!blastSafe(ctx, self, kind, target, dist, mates)) return false;
    const { radius } = kind.blast;
    if (enemies.some(({ o }) => o !== target && !o.fallen && DMath.hypot(o.position.x - target.position.x, o.position.z - target.position.z) <= radius)) rate = Math.min(1, rate * BLAST_BONUS);
  }
  // One that kicks back (a cannon) it never fires with a drop, Lava or Water within its kickback behind it.
  if (kind.kickback && !carryIsSafe(ctx, state, self, { x: -toward.x, z: -toward.z }, kind.kickback.distance)) return false;
  if (kind.pierces) {
    const line = fumaLine(ctx, self, kind, target, dist, enemies, mates);
    if (!line.clear) return false;
    if (line.enemies > 1) rate = Math.min(1, rate * FUMA_LINE_BONUS);
  }
  if (!chance(ctx, rate * (1 - mistakeRate))) return false;
  if (standing && !chance(ctx, throwStanding)) return false;
  ctx.memory.aimError = mistakeRate > 0 ? (random(ctx) * 2 - 1) * AIM_ERROR * mistakeRate : 0;
  return true;
}

/**
 * Whether `kind`, which explodes, may be shot at `target` without catching itself or an ally: the target stays far enough off even as it comes on through the
 * Wind-up at the pace it was seen to, or sets off at BLAST_COMING of a walk (BLAST_CLEAR), and no ally is near it (BLAST_ALLY_CLEAR), nor on the way there. Anything else is always safe.
 */
export function blastSafe(ctx: AiContext, self: FighterState, kind: ThrowableTuning, target: Sighting, dist: number, mates: readonly Ally[]): boolean {
  if (!kind.blast) return true;
  const { radius, fuse } = kind.blast;
  const [x, z] = [(self.position.x - target.position.x) / Math.max(dist, 1e-6), (self.position.z - target.position.z) / Math.max(dist, 1e-6)];
  // (A Sighting's velocity is a Tick's.)
  const pace = Math.max(target.velocity.x * x + target.velocity.z * z, BLAST_COMING * ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  const coming = pace * (throwTimings(ctx.tuning, self).windUpEnd + ctx.reactionTicks);
  // (One that sticks and goes off later gives everyone time to be elsewhere, and flies past its friends.)
  if (fuse === undefined && dist - (target.fallen ? 0 : coming) < radius + BLAST_CLEAR) return false;
  const caught = (x: number, z: number): boolean => DMath.hypot(x - target.position.x, z - target.position.z) < radius + BLAST_ALLY_CLEAR;
  if (mates.some(({ o }) => caught(o.position.x, o.position.z) || caught(o.position.x + o.velocity.x * ctx.reactionTicks, o.position.z + o.velocity.z * ctx.reactionTicks))) return false;
  return fuse !== undefined || fumaLine(ctx, self, kind, target, dist, [], mates).clear;
}

/** How far (m) beyond its explosion it keeps from what is stuck and about to go off, or keeps its own from its allies; and how long (Ticks) before it goes off it does. */
const LODGED_CLEAR = 0.6;
const LODGED_SOON = 100;

/**
 * Which way it steps for what is stuck and will soon explode (`src/sim/lodged.ts`), seen Reaction Time after it stuck: carrying one itself, away from its allies in reach of it;
 * else away from the nearest it stands in reach of. Null when there is none, or no ally to spare.
 */
export function shunLodged(ctx: AiContext, state: SimState, self: FighterState, mates: readonly Ally[]): Vec2 | null {
  if (!state.lodged) return null;
  const me = state.fighters.indexOf(self);
  let best: { readonly away: Vec2; readonly d: number } | null = null;
  const shun = (from: { readonly x: number; readonly z: number }, reach: number): void => {
    const [x, z] = [self.position.x - from.x, self.position.z - from.z];
    const d = DMath.hypot(x, z);
    if (d < reach && d > 1e-3 && (!best || d < best.d)) best = { away: { x: x / d, z: z / d }, d };
  };
  for (const { dagger, since, on } of state.lodged) {
    const { blast } = throwableTuning(ctx.tuning, dagger.kind);
    const gone = state.tick - since;
    if (!blast?.fuse || gone < ctx.reactionTicks || blast.fuse - gone > LODGED_SOON) continue;
    const reach = blast.radius + ctx.tuning.fighter.radius + LODGED_CLEAR;
    if (on?.fighter === me) for (const { o } of mates) !o.fallen && Math.abs(o.y - self.y) < reach && shun(o.position, reach);
    else if (Math.abs(dagger.position.y - self.y) < reach) shun(dagger.position, reach);
  }
  return (best as { away: Vec2 } | null)?.away ?? null;
}

/**
 * A line for a Throwable that cuts on through Fighters (a Fuma), from it to `target` and FUMA_BEYOND past it: `clear` when no ally (where it
 * is by now, carrying on as seen, or where it was seen) stands within the Throwable's `radius` and FUMA_CLEAR of it, nor behind it within
 * that much; `enemies`, how many enemies stand that near it (the target among them).
 */
export function fumaLine(ctx: AiContext, self: FighterState, kind: ThrowableTuning, target: Sighting, dist: number, enemies: readonly Enemy[], mates: readonly Ally[]): { clear: boolean; enemies: number } {
  if (dist < 1e-6) return { clear: true, enemies: 1 };
  const ux = (target.position.x - self.position.x) / dist;
  const uz = (target.position.z - self.position.z) / dist;
  const margin = kind.radius + FUMA_CLEAR;
  const length = dist + FUMA_BEYOND;
  const near = (x: number, z: number): boolean => {
    const dx = x - self.position.x;
    const dz = z - self.position.z;
    const along = dx * ux + dz * uz;
    return along > -margin && along < length + margin && Math.abs(dx * uz - dz * ux) <= margin;
  };
  const clear = !mates.some(({ o }) => near(o.position.x, o.position.z) || near(o.position.x + o.velocity.x * ctx.reactionTicks, o.position.z + o.velocity.z * ctx.reactionTicks));
  let count = 0;
  for (const { o } of enemies) if (o === target || near(o.position.x, o.position.z)) count++;
  return { clear, enemies: count };
}

/**
 * The facing and pitch that put its Throwable on `target`: aimed at where it will be when the Throwable gets there (its
 * last seen walk over Reaction Time, the Wind-up still to run and the flight, at its kind's speed), from the left hand (where its
 * look leaves it: HAND), with the arc's drop made up and the loft taken off, plus the error rolled for this throw.
 */
export function throwAim(ctx: AiContext, self: FighterState, target: Sighting, dist: number): Pick<Intent, 'face' | 'pitch'> {
  const windUpEnd = throwTimings(ctx.tuning, self).windUpEnd;
  return aimShots(ctx, self, target, dist, ownThrowable(ctx, self), self.action.kind === 'Throw' ? Math.max(0, windUpEnd - self.motion.tick) : windUpEnd);
}

/** ...of any projectile `kind` that leaves the left hand `windUp` Ticks from now: a cast's shots too, the middle one on the target (`ownCast`). */
export function aimShots(ctx: AiContext, self: FighterState, target: Sighting, dist: number, { speed, gravity, loft, look }: ProjectileTuning, windUp: number): Pick<Intent, 'face' | 'pitch'> {
  const hand = HAND[look];
  const ticks = ctx.reactionTicks + windUp + dist / speed / TICK_SECONDS;
  const x = target.position.x + target.velocity.x * ticks;
  const z = target.position.z + target.velocity.z * ticks;
  // Aim from the left hand (it sits left of the facing, which is (cos, -sin)); one pass settles the heading.
  const rough = DMath.atan2(x - self.position.x, z - self.position.z);
  const hx = self.position.x + DMath.cos(rough) * hand.left;
  const hz = self.position.z - DMath.sin(rough) * hand.left;
  const flat = Math.max(DMath.hypot(x - hx, z - hz), 0.5);
  const flight = flat / speed;
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  // (A boulder at its feet: one that steps aside is still in reach of where it breaks up.)
  const high = look === 'boulder' ? BOULDER_AIM : AIM_HEIGHT * (target.size?.height ?? 1) * (1 - crouchDrop * target.crouch);
  const rise = target.y + high - (self.y + hand.height * (self.size?.height ?? 1)) + 0.5 * gravity * flight * flight;
  return { face: DMath.atan2(x - hx, z - hz) + ctx.memory.aimError, pitch: DMath.atan2(rise, flat) - loft * DEG };
}

/** A wave's middle leaves a swing about this far (m) before the swinger. */
export const WAVE_LEAVES = 0.55;

/** The facing and pitch that put its wave of `speed` on `target`, `left` Ticks before it leaves: where the target will be, going on as it was seen to, as high over its ground as it leaves over its own. */
export function waveAim(ctx: AiContext, self: FighterState, target: Sighting, dist: number, speed: number, left: number): Pick<Intent, 'face' | 'pitch'> {
  const ticks = ctx.reactionTicks + Math.max(0, left) + Math.max(0, dist - WAVE_LEAVES) / speed / TICK_SECONDS;
  const x = target.position.x + target.velocity.x * ticks - self.position.x;
  const z = target.position.z + target.velocity.z * ticks - self.position.z;
  return { face: DMath.atan2(x, z), pitch: DMath.atan2(target.y - self.y, Math.max(1, DMath.hypot(x, z))) };
}
