import * as DMath from '../detMath';
import { defaultWeaponName, hasShield, holdMotions, slamsDown, weaponByName, type TuningData, type WeaponTuning } from '../tuning';
import { applyBlockImpact, applyGuard, castOf, castTimings, holdOf, holdTimings, isDual, offHandFree, SHEATHED_IDLE_MOTION, whirlwindLastTick, whirlwindLowMotion } from './actions';
import { footPitch, footPose, hipShift, toLocal } from './gait';
import { carryShare, lerpTargets, motionBlendTicks, motionTargets, playbackTargets, type PoseTargets } from './motion';
import { kickLegOf, NO_GAIT, solveSkeleton, type HipShift, type Placement, type SkeletonPose } from './skeleton';
import type { FighterState, MotionPlayback } from './state';
import { fighterTuning } from './mods';

/** What a Fighter records of its solved Skeleton each Tick: the blade and the kicking leg, whose last-Tick values bound the next Tick's sweeps. */
export const bladeAndLeg = (pose: SkeletonPose, f?: FighterState): Pick<FighterState, 'blade' | 'offBlade' | 'kickLeg'> => {
  if (!pose.offBlade) return { blade: pose.blade, kickLeg: kickLegOf(pose) };
  // A dual Weapon records the sword that swings as its blade, the other beside it.
  const off = f !== undefined && swingsOffHand(f, true);
  return { blade: off ? pose.offBlade : pose.blade, offBlade: off ? pose.blade : pose.offBlade, kickLeg: kickLegOf(pose) };
};

/**
 * Whether a Fighter swings its off (left) hand's sword: a dual Weapon's (the Twin Swords') Attack swung by the off hand
 * (`AttackAction.offHand`), or caught in a Bind (`BindAction.offHand`), or its Whirlwind to the Left. Never for any other Weapon.
 */
export function swingsOffHand(f: FighterState, dual: boolean): boolean {
  const a = f.action;
  if (a.kind === 'Attack' || a.kind === 'Bind') return a.offHand === true;
  return dual && a.kind === 'Whirlwind' && a.direction === 'Left';
}

/** The sword `pose` swings for `f` (see `swingsOffHand`): the off sword, or the sword hand's. */
export const swingingBlade = (pose: SkeletonPose, f: FighterState): SkeletonPose['blade'] => (pose.offBlade && swingsOffHand(f, true) ? pose.offBlade : pose.blade);

/**
 * The solved Skeleton of a Fighter wielding `weapon` (default: the default Weapon) at `placement`,
 * `tick` Ticks into the named Motion as that Weapon plays it, a two-handed Weapon's off hand let go by `offHandFree` (0..1, as `offHandFree`
 * gives in play). Pure and deterministic: the same inputs always give the same pose.
 */
export function motionPose(tuning: TuningData, motionName: string, tick: number, placement: Placement, weapon = defaultWeaponName(tuning), offHandFree = 0): SkeletonPose {
  return solveSkeleton(motionTargets(tuning, weapon, motionName, tick), tuning.skeleton, weaponByName(tuning, weapon), placement, offHandFree === 0 ? NO_GAIT : { ...NO_GAIT, offHandFree });
}

/** The solved Skeleton of a playback (with any Motion Blend) at `placement`, Gait aside: a Fighter wielding `weapon` standing still. */
export function playbackPose(tuning: TuningData, playback: MotionPlayback, placement: Placement, weapon = defaultWeaponName(tuning)): SkeletonPose {
  return solveSkeleton(playbackTargets(tuning, weapon, playback), tuning.skeleton, weaponByName(tuning, weapon), placement);
}

/**
 * The Motion's targets with the torso leaned by where the Fighter looks: `fighter.lookLean`
 * of its pitch (back when looking up, forward when looking down), the hips moving the
 * other way (`fighter.lookHipShift`) to keep it balanced. The hands and Weapon swing up or down with it in the solve (`GaitOffsets.aim`).
 */
export function applyLook(targets: PoseTargets, pitch: number, tuning: TuningData): PoseTargets {
  if (pitch === 0) return targets;
  const lean = -pitch * tuning.fighter.lookLean;
  const hip = { ...targets.hip, z: targets.hip.z - DMath.sin(lean) * tuning.fighter.lookHipShift };
  return { ...targets, hip, torso: { ...targets.torso, lean: targets.torso.lean + (lean * 180) / Math.PI } };
}

/**
 * The targets with the Fighter crouched by `crouch` (0 to 1): the hips and both hands drop by `fighter.crouchDepth` times it, so the
 * feet stay planted and the knees bend, and the Weapon, and so every blow, comes from lower down.
 */
export function applyCrouch(targets: PoseTargets, crouch: number, tuning: TuningData): PoseTargets {
  if (crouch === 0) return targets;
  const drop = crouch * tuning.fighter.crouchDepth;
  const lower = <T extends { readonly y: number }>(v: T): T => ({ ...v, y: v.y - drop });
  return {
    ...targets,
    hip: lower(targets.hip),
    rightHand: { ...targets.rightHand, position: lower(targets.rightHand.position) },
    leftHand: { ...targets.leftHand, position: lower(targets.leftHand.position) },
  };
}

/**
 * The full solved Skeleton of a Fighter (what the Renderer draws and Hit Zones are built on):
 * its Motion playback (crossfading out of the last Motion, if one just ended) at its position and facing, with the feet where the Gait has them
 * and the hips bobbing and swaying with each step, the torso leaning and the hands and Weapon aimed with where it looks, the sword hand shaken by any Block Impact, and its Weapon held as its grip says.
 */
export function fighterPose(f: FighterState, standard: TuningData): SkeletonPose {
  const known = solvedPoses.get(f);
  if (known && known.tuning === standard) return known.pose;
  const pose = solveFighter(f, standard);
  solvedPoses.set(f, { tuning: standard, pose });
  return pose;
}

/**
 * `f` with its blade and kicking leg set from its solved Skeleton (what each Tick records), the pose remembered for the
 * Fighter it returns, so a later `fighterPose` of it (the Blade Sweep's Hit Zones, the Renderer) does not solve it again.
 */
export function withPose(f: FighterState, tuning: TuningData): FighterState {
  // `f` is usually this Tick's Fighter on its way to the one returned: its pose is remembered for that one only.
  const known = solvedPoses.get(f);
  const pose = known && known.tuning === tuning ? known.pose : solveFighter(f, tuning);
  // A Fighter that no longer wields a dual Weapon (it equipped another) drops the off sword it recorded.
  const { offBlade: _offBlade, ...held } = f;
  const posed = { ...held, ...bladeAndLeg(pose, f) };
  solvedPoses.set(posed, { tuning, pose });
  return posed;
}

/** `f` with no Weapon at all (`FighterState.noWeapon`): Sheathed for good, so it Punches, its hands empty from its first pose. */
export const disarmed = (f: FighterState, tuning: TuningData): FighterState => withPose({ ...f, sheathed: true, noWeapon: true, motion: { name: SHEATHED_IDLE_MOTION, tick: 0 } }, tuning);

/**
 * Each Fighter's solved Skeleton, by the very state object it was solved from (and the Tuning Data it was solved with).
 * A FighterState is never changed in place, so the pose stays its own; a cache, not state: a miss (a restored snapshot,
 * another Tick's Fighter) just solves again, to the same pose. Solved once a Tick instead of once for every Hit Zone
 * test of every Attack, dagger and Kick against it, and every rendered frame.
 */
const solvedPoses = new WeakMap<FighterState, { readonly tuning: TuningData; readonly pose: SkeletonPose }>();

/** `targets` of a Stomp that landed: while the foot is out ahead, on the body, its ankle stays at least `rest` high, so it stands on it rather than goes through. */
function stompedOn(targets: PoseTargets, rest: number): PoseTargets {
  const foot = targets.kickFoot;
  if (!foot) return targets;
  // Let go of as the foot comes back in under the Fighter.
  const floor = rest * Math.min(1, Math.max(0, (foot.z - 0.1) / 0.25));
  return foot.y >= floor ? targets : { ...targets, kickFoot: { ...foot, y: floor } };
}

/**
 * The Motion targets a Fighter plays: its playback, and for a Whirlwind Spin blended toward the low Spin Motion's pose (its last Tick) by
 * the Fighter's `crouch`, so the blade sweeps high standing and low crouched, and rises and falls as Crouch is let go or held. The low
 * pose fades in over one Motion Blend from the Spin's first Tick and back out over one from Recovery's first Tick (where the Idle blend
 * starts from the plain high pose), so a crouched spinner's hands never jump.
 */
function playedTargets(f: FighterState, tuning: TuningData): PoseTargets {
  const targets = playbackTargets(tuning, f.weapon, f.motion);
  const a = f.action;
  if (a.kind === 'Kick' && a.stomp && a.landed && !a.giant) return stompedOn(targets, tuning.kick.stompRest);
  if (a.kind !== 'Whirlwind' || f.crouch === 0) return targets;
  const blend = motionBlendTicks(tuning);
  const ramp = a.phase === 'Spin' ? Math.min(1, (a.ticks + 1) / blend) : a.phase === 'Recovery' ? Math.max(0, 1 - (a.ticks + 1) / blend) : 0;
  if (ramp === 0) return targets;
  const low = whirlwindLowMotion(a.direction, isDual(tuning, f.weapon));
  return lerpTargets(targets, motionTargets(tuning, f.weapon, low, whirlwindLastTick(tuning, f.weapon, low)), f.crouch * ramp, tuning.skeleton.ankleHeight);
}

/**
 * The bearing the aim swings in: straight ahead (0), except in a Whirlwind, where it is the way the sword hand reaches from the hips, so the
 * pitch lifts or drops the blade's sweep (a Spin's blade points out to the side, where a swing about the body's own axis would do nothing).
 */
function aimAzimuth(f: FighterState, targets: PoseTargets, tuning: TuningData): number {
  if (f.action.kind !== 'Whirlwind') return 0;
  const hand = isDual(tuning, f.weapon) && f.action.direction === 'Left' ? targets.leftHand : targets.rightHand;
  const dx = hand.position.x - targets.hip.x;
  const dz = hand.position.z - targets.hip.z;
  return dx * dx + dz * dz < 1e-4 ? 0 : DMath.atan2(dx, dz);
}

/**
 * The share (0..1) of its pitch a Fighter's hands, Weapon and torso follow: all of it, except in a cast that slams the ground, which comes straight down
 * wherever its wielder looks, and in a hold's Holder, whose hands go where its victim is. It gives way over one Motion Blend as either starts and comes back over one before it ends.
 */
function aimShare(f: FighterState, tuning: TuningData): number {
  const a = f.action;
  if (f.pitch === 0) return 1;
  if (a.kind === 'Hold' && a.role === 'Holder') {
    const { tick } = f.motion;
    const t = holdTimings(tuning, f.weapon, holdOf(a, tuning));
    const left = a.phase === 'Recovery' ? (f.motion.name === holdMotions(holdOf(a, tuning)).throw ? t.throwEnd : t.missEnd) - tick : Infinity;
    return Math.max(0, 1 - Math.min(a.phase === 'Wind-up' ? tick + 1 : Infinity, left) / motionBlendTicks(tuning));
  }
  if (a.kind !== 'Cast') return 1;
  const cast = castOf(a, tuning);
  if (!slamsDown(cast)) return 1;
  const blend = motionBlendTicks(tuning);
  const { tick } = f.motion;
  return Math.max(0, 1 - Math.min(tick + 1, castTimings(tuning, f.weapon, cast).end - tick) / blend);
}

function solveFighter(f: FighterState, standard: TuningData): SkeletonPose {
  const tuning = fighterTuning(standard, f);
  const pitch = f.pitch * aimShare(f, tuning);
  const moving = applyLook(applyCrouch(playedTargets(f, tuning), f.crouch, tuning), pitch, tuning);
  // A Knockdown holding a guard holds its hands as that Block does, on top of the lying body.
  const guard = f.action.kind === 'Knockdown' ? f.action.guard : null;
  const played = guard ? applyGuard(moving, guard, tuning, f.weapon) : moving;
  const holds = hasShield(tuning, f.weapon) ? 'shield' : isDual(tuning, f.weapon) ? 'dual' : 'sword';
  const targets = f.blockImpact ? applyBlockImpact(played, f.blockImpact, tuning, holds) : played;
  const left = footPose(f.gait.left, tuning);
  const right = footPose(f.gait.right, tuning);
  const shift = hipShift(f.gait, f, targets.hip, { left: targets.leftFoot, right: targets.kickFoot ?? targets.rightFoot }, tuning);
  const weapon = weaponByName(tuning, f.weapon);
  const carried = weapon.walkCarry ? carriedTargets(targets, shift, weapon.walkCarry, carryShare(f.motion, tuning), tuning.gait.hipTwist) : targets;
  // A foot the Motion owns (a Kick's right foot) comes from the Motion, not the Gait: solveSkeleton takes `kickFoot` as the ankle.
  return solveSkeleton(
    { ...carried, leftFoot: toLocal(left.ground, f), rightFoot: toLocal(right.ground, f) },
    tuning.skeleton,
    weapon,
    f,
    { lift: { left: left.lift, right: targets.kickFoot ? 0 : right.lift }, hipShift: shift, aim: pitch, aimAzimuth: aimAzimuth(f, targets, tuning), offHandFree: offHandFree(f, tuning), ground: { left: left.y - f.y, right: right.y - f.y }, pitch: { left: footPitch(f.gait.left, f, tuning), right: targets.kickFoot ? 0 : footPitch(f.gait.right, f, tuning) } },
  );
}


/**
 * `targets` with the hands carried by the Gait's step (a Weapon's `walkCarry`), by `share` (`carryShare`: how much the Fighter plays Idle or a Block): both ride
 * `carry.bob` of the pelvis's bob and sway, and they swing against the stride (the pelvis's twist, a full one at `hipTwist`), the hand
 * opposite the leading foot forward by `carry.swing` and its blade's point dipping by `carry.tilt`, the other hand back and its point rising.
 */
export function carriedTargets(targets: PoseTargets, shift: HipShift, carry: NonNullable<WeaponTuning['walkCarry']>, share: number, hipTwist: number): PoseTargets {
  if (share === 0) return targets;
  const stride = hipTwist > 0 ? Math.max(-1, Math.min(1, (shift.twist ?? 0) / hipTwist)) : 0;
  const dx = shift.sideways * carry.bob * share;
  const dy = -shift.drop * carry.bob * share;
  // A + twist has the right foot ahead: the left hand swings forward.
  const hand = <H extends PoseTargets['leftHand']>(h: H, side: 1 | -1): H => {
    const swing = -side * stride * share;
    return {
      ...h,
      position: { x: h.position.x + dx, y: h.position.y + dy, z: h.position.z + swing * carry.swing },
      ...(h.rotation && { rotation: { ...h.rotation, x: h.rotation.x + swing * carry.tilt } }),
    };
  };
  return { ...targets, rightHand: hand(targets.rightHand, 1), leftHand: hand(targets.leftHand, -1) };
}
