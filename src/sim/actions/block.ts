/**
 * The Block Action: hold the block button to Block in the Intent's Direction (chosen on
 * press); let go to return to Idle. Whether a Block stops an Attack is decided
 * by rule, never by blade geometry (ADR 0002): see `blocksAttack`. The geometry only
 * decides when it lands: at the blade, the shield or the body, whichever the Blade Sweep reaches first.
 * A shield-bearer's Block (the Shield Block, ADR 0031) guards every Direction once it has been held `shield.raiseSeconds`.
 */
import * as DMath from '../../detMath';
import { hasShield, mirrorName, weaponByName, weaponMotion, type TuningData, type WeaponTuning } from '../../tuning';
import { secondsToTicks, TICK_SECONDS } from '../constants';
import { mirrorDirection, type Direction } from '../intent';
import { modsOf } from '../mods';
import { motionTargets, type PoseTargets } from '../motion';
import { effectOn, primesEitherWay } from '../special';
import type { BlockAction, BlockImpact, FighterState } from '../state';
import type { Vec3 } from '../vec';
import { absorbs } from '../wound';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionHandler, ActionStarter } from './types';

/**
 * The Motion that animates a Block in `direction` (one Motion file per Direction; where it holds the blade is where Blocks land). A dual
 * Weapon (the Twin Swords) Blocks on its left with its off sword: the Right Block, mirrored.
 */
export function blockMotionName(direction: Direction, weapon?: WeaponTuning): string {
  return weapon?.grip === 'dual' && direction === 'Left' ? mirrorName('BlockRight', true) : `Block${direction}`;
}

/** Pressing block (from Idle) raises a Block in the Intent's Direction. */
export const startBlock: ActionStarter = (f, intent, ctx) => {
  if (!intent.block || f.sheathed) return null;
  const action: BlockAction = { kind: 'Block', direction: intent.direction, age: 0 };
  return { action, motion: { name: blockMotionName(action.direction, weaponByName(ctx.tuning, f.weapon)), tick: 0 } };
};

/**
 * The Block lasts while the block button is held; the playhead stops at the end of the (non-looping) Block Motion.
 * For `block.correctionWindow` after it was raised, a changed Intent Direction re-aims it: the new Direction's
 * Motion starts from the top and the Motion Blend carries the blade across from where it was. A Shield Block is
 * never re-aimed: it guards every Direction already, and every Direction's Motion holds the shield in the same place.
 */
export const updateBlock: ActionHandler<BlockAction> = (f, intent, ctx) => {
  if (!intent.block) return { action: IDLE_ACTION, motion: IDLE_MOTION };
  const a = f.action;
  const age = a.age + 1;
  if (intent.direction !== a.direction && age <= secondsToTicks(ctx.tuning.block.correctionWindow) && !hasShield(ctx.tuning, f.weapon)) {
    return { action: { ...a, direction: intent.direction, age }, motion: { name: blockMotionName(intent.direction, weaponByName(ctx.tuning, f.weapon)), tick: 0 } };
  }
  const motion = weaponMotion(ctx.tuning, f.weapon, f.motion.name);
  const end = motion ? secondsToTicks(motion.duration) : 0;
  return { action: { ...a, age }, motion: { name: f.motion.name, tick: Math.min(f.motion.tick + 1, end) } };
};

/**
 * The Block rule: `defender` stops an Attack in `direction` from `attacker`
 * when its guard covers that Direction (`guardsAgainst`) and it roughly faces the attacker. Never a blade made `unblockable` by the attacker's effect.
 */
export function blocksAttack(defender: FighterState, attacker: FighterState, direction: Direction, tuning: TuningData): boolean {
  return !effectOn(attacker, tuning)?.unblockable && guardsAgainst(defender, direction, tuning) && roughlyFaces(defender, attacker, tuning);
}

/** What a Fighter may be doing as its Primed Blade parries by itself: whatever has its Weapon free to meet another. */
const PARRIES_FROM: readonly FighterState['action']['kind'][] = ['Idle', 'Block', 'Attack'];

/**
 * Whether `defender`'s Primed Blade, a Player's (`primesEitherWay`), stops a blade of `attacker`'s by itself: an enemy's, from any Direction, that it
 * roughly faces. Never one that is `unblockable`, nor an invulnerable enemy's, whose Weapon it could not wrench away.
 */
export function parries(defender: FighterState, attacker: FighterState, tuning: TuningData): boolean {
  return (
    primesEitherWay(defender, tuning) &&
    !defender.sheathed &&
    PARRIES_FROM.includes(defender.action.kind) &&
    defender.team !== attacker.team &&
    !effectOn(attacker, tuning)?.unblockable &&
    !absorbs(attacker, tuning) &&
    roughlyFaces(defender, attacker, tuning)
  );
}

/**
 * Whether `f`'s guard covers an Attack in `direction`: a Block (or a Knockdown's guard) in the mirrored Direction (a Right Attack
 * arrives on the defender's left, so it needs a Left Block). A shield-bearer's guard covers every Direction (the Shield Block,
 * ADR 0031), a Block only once it has been held `shield.raiseSeconds`; a Knockdown's guard, which is up only from halfway through the Get-up, at once.
 */
export function guardsAgainst(f: FighterState, direction: Direction, tuning: TuningData): boolean {
  const guard = guardDirection(f);
  if (guard === null) return false;
  if (!hasShield(tuning, f.weapon)) return guard === mirrorDirection(direction);
  return f.action.kind !== 'Block' || shieldRaised(f, tuning);
}

/** Whether `f` is a shield-bearer whose Block has been held `shield.raiseSeconds`: its shield is raised (guards every Direction). */
export function shieldRaised(f: FighterState, tuning: TuningData): boolean {
  const shield = hasShield(tuning, f.weapon);
  return !!shield && f.action.kind === 'Block' && f.action.age >= secondsToTicks(shield.raiseSeconds);
}

/**
 * The Direction a Blocked blow in `direction` knocks `defender`'s guard: its guard's, or for a shield, which guards whatever Direction it is
 * held in, the mirror of the blow's (the Block a directional guard would have needed), so the shield is knocked back along the blow that arrived. So
 * too with no guard up: a Player's Primed Blade that caught the blow by itself (`parries`).
 */
export function impactDirection(defender: FighterState, direction: Direction, tuning: TuningData): Direction {
  return (hasShield(tuning, defender.weapon) ? null : guardDirection(defender)) ?? mirrorDirection(direction);
}

/** The Direction a Fighter guards in: its Block's, or the guard a Knockdown holds; null when it guards nothing. */
export function guardDirection(f: FighterState): Direction | null {
  if (f.action.kind === 'Block') return f.action.direction;
  return f.action.kind === 'Knockdown' ? f.action.guard : null;
}

/**
 * `targets` with both hands (and so the Weapon) held as a Block in `direction` holds them, over whatever
 * the rest of the body is doing: a Fighter lying down guards from the floor. The body channels stay as they were.
 */
export function applyGuard(targets: PoseTargets, direction: Direction, tuning: TuningData, weapon: string): PoseTargets {
  const name = blockMotionName(direction, weaponByName(tuning, weapon));
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" to guard with`);
  const { rightHand, leftHand } = motionTargets(tuning, weapon, motion.name, secondsToTicks(motion.duration));
  return { ...targets, rightHand, leftHand };
}

/** Whether `other` lies within `block.facingHalfAngle` (Tuning Data) of `f`'s facing (used by Blocks and Chambers). */
export function roughlyFaces(f: FighterState, other: FighterState, tuning: TuningData): boolean {
  const dx = other.position.x - f.position.x;
  const dz = other.position.z - f.position.z;
  const dist = DMath.hypot(dx, dz);
  if (dist === 0) return true;
  // Facing f looks along (sin f, cos f) on the ground plane.
  const cos = (DMath.sin(f.facing) * dx + DMath.cos(f.facing) * dz) / dist;
  return cos >= DMath.cos((tuning.block.facingHalfAngle * Math.PI) / 180);
}

/** How hard a Blocked blow can shake the hand, as multiples of a blow at the Weapon's reference Blade Speed. */
const IMPACT_STRENGTH_MIN = 0.5;
const IMPACT_STRENGTH_MAX = 1.5;

/**
 * Which way (Fighter-local: +x right, +y up, +z forward) a blow knocks the
 * guarding hand of a Block in each Direction: always back towards the body, and
 * along the swing it stopped (a Left Block meets a blade coming from the left).
 */
const IMPACT_PUSH: Record<Direction, Vec3> = {
  Left: { x: 0.6, y: 0, z: -0.8 },
  Right: { x: -0.6, y: 0, z: -0.8 },
  Overhead: { x: 0, y: -0.7, z: -0.7 },
  Thrust: { x: 0, y: 0, z: -1 },
};

/**
 * The Block Impact of a blow at `bladeSpeed` from `attacker` stopped by `defender`'s Block: the
 * Blade Speed over the attacker's Weapon's reference speed (clamped), scaled by the attacker's
 * Weapon's `blockImpact.dealt` and the defender's Weapon's `blockImpact.taken`, then by the defender's `mods.blockImpactTaken`.
 */
export function startBlockImpact(attacker: FighterState, defender: FighterState, direction: Direction, bladeSpeed: number, tuning: TuningData): BlockImpact {
  const dealt = weaponByName(tuning, attacker.weapon);
  const taken = weaponByName(tuning, defender.weapon);
  const clamped = Math.min(IMPACT_STRENGTH_MAX, Math.max(IMPACT_STRENGTH_MIN, bladeSpeed / dealt.speed));
  return { direction, strength: clamped * dealt.blockImpact.dealt * taken.blockImpact.taken * modsOf(defender).blockImpactTaken, tick: 0 };
}

/** The Block Impact one Tick on, or undefined once it has settled (`block.impactDuration`). */
export function advanceBlockImpact(impact: BlockImpact, tuning: TuningData): BlockImpact | undefined {
  const tick = impact.tick + 1;
  return tick >= secondsToTicks(tuning.block.impactDuration) ? undefined : { ...impact, tick };
}

/**
 * The Block Impact's displacement at its Tick, as a fraction of the full give:
 * a damped spring struck from rest, so the hand is knocked back, overshoots
 * forward, and rings down to nothing by `block.impactDuration`.
 */
export function blockImpactShake(impact: BlockImpact, tuning: TuningData): number {
  const { impactFrequency, impactDuration } = tuning.block;
  const t = impact.tick * TICK_SECONDS;
  return impact.strength * DMath.exp((-3 * t) / impactDuration) * DMath.sin(2 * Math.PI * impactFrequency * t);
}

/**
 * `targets` with the guarding hand knocked back and the torso rocked by a Block Impact. The guarding hand is the sword hand, its blade tipped
 * too; with a dual Weapon (`guard` 'dual', the Twin Swords) both hands; for a shield-bearer (`guard` 'shield') the off hand: the shield,
 * which goes with the forearm, takes the blow and the sword stays on guard.
 */
export function applyBlockImpact(targets: PoseTargets, impact: BlockImpact, tuning: TuningData, guard: 'sword' | 'shield' | 'dual' = 'sword'): PoseTargets {
  const shake = blockImpactShake(impact, tuning);
  const { impactDistance, impactTilt, impactLean } = tuning.block;
  const push = IMPACT_PUSH[impact.direction];
  const d = impactDistance * shake;
  const knocked = <H extends { readonly position: Vec3; readonly rotation?: Vec3 }>({ position, rotation }: H): H =>
    ({
      position: { x: position.x + push.x * d, y: position.y + push.y * d, z: position.z + push.z * d },
      ...(rotation && { rotation: { ...rotation, x: rotation.x - impactTilt * shake } }),
    }) as H;
  const torso = { ...targets.torso, lean: targets.torso.lean - impactLean * shake };
  // A shield goes with the forearm (its hand has no rotation to tip); the sword stays on guard.
  if (guard === 'shield') return { ...targets, leftHand: { ...targets.leftHand, position: knocked(targets.leftHand).position }, torso };
  return {
    ...targets,
    rightHand: knocked(targets.rightHand),
    // A dual Weapon's (the Twin Swords') swords are both knocked back: they Block together, or one beside the other.
    ...(guard === 'dual' && { leftHand: knocked(targets.leftHand) }),
    torso,
  };
}
