/**
 * Motion evaluation: sample a Motion's Pose Keys at a time, giving one target
 * per Skeleton channel. Each channel interpolates independently between the
 * Pose Keys that set it, eased by the later key's easing curve. Before its
 * first key a channel holds that key; after its last key it holds the last;
 * the hands of a key whose path is `arc` arrive along an arc about the chest;
 * a channel no key sets stays at the rest pose. A channel a key links to the
 * guard ("idle") takes the guard's value there.
 */
import { guardKey, weaponByName, weaponMotion, type BodyTarget, type Ease, type FootPlant, type HandTarget, type HipTarget, type KickFootTarget, type Motion, type OffHandTarget, type PoseKey, type SkeletonTuning, type TorsoTarget, type TuningData, type WeaponTempo } from '../tuning';
import { secondsToTicks, TICK_RATE } from './constants';
import type { MotionPlayback } from './state';
import { authoredSeconds, motionTempo, unshiftedTick } from './tempo';
import { arcLerp, lerp, vec3, type Vec3 } from './vec';

/** Every channel resolved: the targets IK solves the Skeleton to reach. */
export interface PoseTargets {
  readonly rightHand: HandTarget;
  /** The off hand: its rotation only where the Motion or the guard sets one (a dual Weapon's off sword: see `OffHandTarget`). */
  readonly leftHand: OffHandTarget;
  readonly torso: TorsoTarget;
  /** The pelvis, and its turn where a Motion sets one (see `HipTarget`). */
  readonly hip: HipTarget;
  /** How far (degrees) the pelvis turns with the shoulders, + toward the right (see `PoseKey.hipTurn`); absent means not at all. */
  readonly hipTurn?: number;
  readonly leftFoot: FootPlant;
  readonly rightFoot: FootPlant;
  /** The right ankle (Fighter-local, y up) while the Motion owns that foot (a Kick); absent when the Gait has it. */
  readonly kickFoot?: KickFootTarget;
  /** The whole body tilted back and lowered (lying down); absent means upright. */
  readonly body?: BodyTarget;
}

/** The value of a channel that is set (never undefined). */
type Value<C extends keyof PoseTargets> = NonNullable<PoseTargets[C]>;

const NO_BODY: BodyTarget = { tilt: 0, drop: 0 };

export function restTargets(s: SkeletonTuning): PoseTargets {
  return {
    rightHand: { position: { x: 0.25, y: 0.9, z: 0.1 }, rotation: { x: 45, y: 0, z: 0 } },
    leftHand: { position: { x: -0.25, y: 0.9, z: 0.05 } },
    torso: { twist: 0, lean: 0 },
    hip: { x: 0, y: s.pelvisHeight, z: 0 },
    leftFoot: { x: -s.hipWidth / 2, z: 0 },
    rightFoot: { x: s.hipWidth / 2, z: 0 },
  };
}

export function ease(kind: Ease, u: number): number {
  switch (kind) {
    case 'linear':
      return u;
    case 'easeIn':
      return u * u;
    case 'easeOut':
      return 1 - (1 - u) * (1 - u);
    case 'easeInOut':
      return u * u * (3 - 2 * u);
    case 'step':
      return u < 1 ? 0 : 1;
  }
}

const num = (a: number, b: number, t: number) => a + (b - a) * t;

/** The flex (degrees, `KickFootTarget.flex`) of a foot standing flat on the floor in the guard. */
const PLANTED_FLEX = 98;

const LERP: { readonly [C in keyof PoseTargets]-?: (a: Value<C>, b: Value<C>, t: number) => Value<C> } = {
  rightHand: (a: HandTarget, b: HandTarget, t: number): HandTarget => ({
    position: lerp(a.position, b.position, t),
    rotation: lerp(a.rotation, b.rotation, t),
    ...((a.reverse !== undefined || b.reverse !== undefined) && { reverse: num(a.reverse ?? 0, b.reverse ?? 0, t) }),
  }),
  leftHand: (a: OffHandTarget, b: OffHandTarget, t: number): OffHandTarget => {
    const rotation = a.rotation && b.rotation ? lerp(a.rotation, b.rotation, t) : (b.rotation ?? a.rotation);
    return rotation ? { position: lerp(a.position, b.position, t), rotation } : { position: lerp(a.position, b.position, t) };
  },
  torso: (a: TorsoTarget, b: TorsoTarget, t: number): TorsoTarget => ({ twist: num(a.twist, b.twist, t), lean: num(a.lean, b.lean, t) }),
  hip: (a: HipTarget, b: HipTarget, t: number): HipTarget => {
    const at = lerp(a, b, t);
    return a.twist === undefined && b.twist === undefined ? at : { ...at, twist: num(a.twist ?? 0, b.twist ?? 0, t) };
  },
  hipTurn: num,
  leftFoot: (a: FootPlant, b: FootPlant, t: number): FootPlant => ({ x: num(a.x, b.x, t), z: num(a.z, b.z, t) }),
  rightFoot: (a: FootPlant, b: FootPlant, t: number): FootPlant => ({ x: num(a.x, b.x, t), z: num(a.z, b.z, t) }),
  kickFoot: (a: KickFootTarget, b: KickFootTarget, t: number): KickFootTarget => {
    const at = lerp(a, b, t);
    // Beside a flexed foot, one with no flex of its own is a planted one: flat on the floor.
    return a.flex === undefined && b.flex === undefined ? at : { ...at, flex: num(a.flex ?? PLANTED_FLEX, b.flex ?? PLANTED_FLEX, t) };
  },
  body: (a: BodyTarget, b: BodyTarget, t: number): BodyTarget => ({
    tilt: num(a.tilt, b.tilt, t),
    drop: num(a.drop, b.drop, t),
    ...((a.pivot !== undefined || b.pivot !== undefined) && { pivot: num(a.pivot ?? 0, b.pivot ?? 0, t) }),
    ...((a.roll !== undefined || b.roll !== undefined) && { roll: num(a.roll ?? 0, b.roll ?? 0, t) }),
    ...((a.side !== undefined || b.side !== undefined) && { side: num(a.side ?? 0, b.side ?? 0, t) }),
  }),
};

/** The hand channels, which a Pose Key's `path` bends. */
const HANDS: readonly (keyof PoseTargets)[] = ['rightHand', 'leftHand'];

/** The chest at rest: what an `arc` path swings the hands round (the point `solveSkeleton` aims about, too). */
const chest = (s: SkeletonTuning): Vec3 => vec3(0, s.pelvisHeight + s.spine, 0);

/** The value Pose Key `k` gives `channel`: its own, the guard's where it links the channel to it, or undefined if it sets neither. */
function keyValue<C extends keyof PoseTargets>(k: PoseKey, channel: C, guard: PoseKey | undefined): PoseTargets[C] | undefined {
  const own = k.idle?.includes(channel) ? guard : k;
  const v = own?.[channel] as PoseTargets[C] | undefined;
  // An off hand with no rotation of its own holds its sword as the guard does, where the guard holds one (a dual Weapon's).
  if (channel === 'leftHand' && v) return withGuardRotation(v as OffHandTarget, guard) as PoseTargets[C];
  return v;
}

/** The off hand `h`, with the guard's off-hand rotation if it has none and the guard has one. */
function withGuardRotation(h: OffHandTarget, guard: PoseKey | undefined): OffHandTarget {
  const rotation = guard?.leftHand?.rotation;
  return h.rotation || !rotation ? h : { position: h.position, rotation };
}

function sampleChannel<C extends keyof PoseTargets>(
  keys: readonly PoseKey[],
  channel: C,
  time: number,
  rest: PoseTargets[C],
  guard: PoseKey | undefined,
  skeleton: SkeletonTuning,
): PoseTargets[C] {
  let prev: PoseTargets[C] | undefined;
  let prevTime = 0;
  for (const k of keys) {
    const v = keyValue(k, channel, guard);
    if (v === undefined) continue;
    if (k.time >= time) {
      if (prev === undefined || k.time === prevTime) return v;
      const u = (time - prevTime) / (k.time - prevTime);
      const lerpFn = LERP[channel] as unknown as (a: PoseTargets[C], b: PoseTargets[C], t: number) => PoseTargets[C];
      const t = ease(k.ease, u);
      const value = lerpFn(prev, v, t);
      if (k.path !== 'arc' || !HANDS.includes(channel)) return value;
      const [a, b] = [prev, v] as unknown as [{ position: Vec3 }, { position: Vec3 }];
      return { ...(value as object), position: arcLerp(a.position, b.position, chest(skeleton), t) } as PoseTargets[C];
    }
    prev = v;
    prevTime = k.time;
  }
  return prev ?? rest;
}

/** Authored seconds into the Motion at a Tick of playback (played at `tempo`, if any): looping Motions wrap, others hold their end. */
export function motionTime(motion: Motion, tick: number, tempo?: WeaponTempo): number {
  const t = (tempo ? unshiftedTick(motion, tempo, tick) : tick) / TICK_RATE;
  if (motion.loop) return t % motion.duration;
  return Math.min(tempo ? authoredSeconds(motion, tempo, t) : t, motion.duration);
}

/** The Pose targets of `motion` at `time`, its channels linked to the guard taking `guard`'s values (see `guardKey`; without one they count as unset). */
export function sampleMotion(motion: Motion, time: number, skeleton: SkeletonTuning, guard?: PoseKey): PoseTargets {
  const rest = restTargets(skeleton);
  const k = motion.poseKeys;
  return {
    rightHand: sampleChannel(k, 'rightHand', time, rest.rightHand, guard, skeleton),
    leftHand: sampleChannel(k, 'leftHand', time, withGuardRotation(rest.leftHand, guard), guard, skeleton),
    torso: sampleChannel(k, 'torso', time, rest.torso, guard, skeleton),
    hip: sampleChannel(k, 'hip', time, rest.hip, guard, skeleton),
    leftFoot: sampleChannel(k, 'leftFoot', time, rest.leftFoot, guard, skeleton),
    rightFoot: sampleChannel(k, 'rightFoot', time, rest.rightFoot, guard, skeleton),
    ...optionalChannels(
      sampleChannel(k, 'kickFoot', time, undefined, guard, skeleton),
      sampleChannel(k, 'body', time, undefined, guard, skeleton),
      sampleChannel(k, 'hipTurn', time, undefined, guard, skeleton),
    ),
  };
}

/** The optional channels as an object holding only those that are set, so a Motion without them yields the same targets as before. */
function optionalChannels(kickFoot: KickFootTarget | undefined, body: BodyTarget | undefined, hipTurn: number | undefined): Pick<PoseTargets, 'kickFoot' | 'body' | 'hipTurn'> {
  return { ...(kickFoot && { kickFoot }), ...(body && { body }), ...(hipTurn !== undefined && { hipTurn }) };
}

/** The ankle of a planted right foot at `foot`: what `kickFoot` holds when the Motion lets the foot stand. */
const plantedAnkle = (foot: FootPlant, ankleHeight: number): Vec3 => ({ x: foot.x, y: ankleHeight, z: foot.z });

/** The value of `channel` in `targets`, or what an unset one stands for (the planted right ankle for `kickFoot`, upright for `body`, no turn for `hipTurn`). */
export function channelValue<C extends keyof PoseTargets>(targets: PoseTargets, channel: C, s: SkeletonTuning): Value<C> {
  const v = targets[channel];
  if (v !== undefined) return v as Value<C>;
  if (channel === 'hipTurn') return 0 as Value<C>;
  return (channel === 'kickFoot' ? plantedAnkle(targets.rightFoot, s.ankleHeight) : NO_BODY) as Value<C>;
}

/**
 * The Pose targets of the named Motion, as `weapon` plays it (at its Tempo, from its guard), `tick` Ticks in
 * (looping or holding its end as the Motion says).
 */
export function motionTargets(tuning: TuningData, weapon: string, name: string, tick: number): PoseTargets {
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`Unknown Motion "${name}"`);
  const { size } = tuning;
  // Motions are authored for the standard body: sample them on it, then fit the targets to a Fighter of another Size.
  const targets = sampleMotion(motion, motionTime(motion, tick, motionTempo(tuning, weapon, name)), size ? size.skeleton : tuning.skeleton, guardKey(tuning, weapon));
  return size ? scaleTargets(targets, size.height, size.thick) : targets;
}

/** `targets` fitted to a body `height` times as tall and `thick` times as wide: heights and depths scale with the height, sideways reach with the thickness. */
export function scaleTargets(targets: PoseTargets, height: number, thick: number): PoseTargets {
  const at = (v: Vec3): Vec3 => vec3(v.x * thick, v.y * height, v.z * height);
  const foot = (f: FootPlant): FootPlant => ({ x: f.x * thick, z: f.z * height });
  const { kickFoot, body, hipTurn } = targets;
  return {
    rightHand: { ...targets.rightHand, position: at(targets.rightHand.position) },
    leftHand: { ...targets.leftHand, position: at(targets.leftHand.position) },
    torso: targets.torso,
    hip: { ...targets.hip, ...at(targets.hip) },
    leftFoot: foot(targets.leftFoot),
    rightFoot: foot(targets.rightFoot),
    ...(hipTurn !== undefined && { hipTurn }),
    ...(kickFoot && { kickFoot: { ...kickFoot, ...at(kickFoot) } }),
    ...(body && { body: { ...body, drop: body.drop * height, ...(body.pivot !== undefined && { pivot: body.pivot * height }) } }),
  };
}

/** The upper body: the channels a held Motion can freeze (the torso and both hands). */
export type UpperBody = Pick<PoseTargets, 'rightHand' | 'leftHand' | 'torso'>;

/** The upper body of `targets`, as they are. */
export const upperBody = (targets: PoseTargets): UpperBody => ({ rightHand: targets.rightHand, leftHand: targets.leftHand, torso: targets.torso });

/** `targets` with its upper body replaced by `hold`, where a hold is set; the rest (hips, feet) stays as the Motion has it. */
export function holdUpperBody(targets: PoseTargets, hold: UpperBody | undefined): PoseTargets {
  return hold ? { ...targets, ...hold } : targets;
}

/** Every channel of `a` interpolated toward `b` by `t` (0 = a, 1 = b). */
export function lerpTargets(a: PoseTargets, b: PoseTargets, t: number, ankleHeight: number): PoseTargets {
  // A foot the Motion owns on one side only is blended from/to the planted foot, and stays owned until the blend is done.
  const kickFoot =
    (t < 1 && a.kickFoot) || (t > 0 && b.kickFoot)
      ? LERP.kickFoot(a.kickFoot ?? plantedAnkle(a.rightFoot, ankleHeight), b.kickFoot ?? plantedAnkle(b.rightFoot, ankleHeight), t)
      : undefined;
  const body = a.body || b.body ? LERP.body(a.body ?? NO_BODY, b.body ?? NO_BODY, t) : undefined;
  const hipTurn = a.hipTurn === undefined && b.hipTurn === undefined ? undefined : num(a.hipTurn ?? 0, b.hipTurn ?? 0, t);
  return {
    rightHand: LERP.rightHand(a.rightHand, b.rightHand, t),
    leftHand: LERP.leftHand(a.leftHand, b.leftHand, t),
    torso: LERP.torso(a.torso, b.torso, t),
    hip: LERP.hip(a.hip, b.hip, t),
    leftFoot: LERP.leftFoot(a.leftFoot, b.leftFoot, t),
    rightFoot: LERP.rightFoot(a.rightFoot, b.rightFoot, t),
    ...optionalChannels(kickFoot, body, hipTurn),
  };
}

/** The Motion Blend in Ticks (Tuning Data `fighter.motionBlend`, seconds), at least one. */
export const motionBlendTicks = (tuning: TuningData): number => Math.max(1, secondsToTicks(tuning.fighter.motionBlend));

/**
 * The Pose targets of a playback (of `weapon`'s Motions), crossfading out of the pose it blends from:
 * a Motion that just took over eases in from where the last one left off.
 */
export function playbackTargets(tuning: TuningData, weapon: string, playback: MotionPlayback): PoseTargets {
  const known = sampledPlaybacks.get(playback);
  if (known && known.tuning === tuning && known.weapon === weapon) return known.targets;
  const targets = samplePlayback(tuning, weapon, playback);
  sampledPlaybacks.set(playback, { tuning, weapon, targets });
  return targets;
}

/**
 * Each playback's Pose targets, by the very playback object they were sampled from (and the Tuning Data and Weapon they were
 * sampled with). A playback is never changed in place and Tuning Data is treated as immutable, so the targets stay its own; a
 * cache, not state: a miss (a restored snapshot, another Weapon) just samples again, to the same targets. A Tick asks for one
 * Fighter's targets many times over (the Gait's homes and leads, the pose, the next Motion's blend). An entry holds only the
 * targets, never another playback, so it keeps no other Tick alive.
 */
const sampledPlaybacks = new WeakMap<MotionPlayback, { readonly tuning: TuningData; readonly weapon: string; readonly targets: PoseTargets }>();

function samplePlayback(tuning: TuningData, weapon: string, playback: MotionPlayback): PoseTargets {
  const targets = holdUpperBody(proppedTargets(tuning, weapon, playback), playback.hold);
  const blend = playback.blend;
  const blended = blend ? lerpTargets(blend.from, targets, ease('easeInOut', blend.tick / (blend.ticks ?? motionBlendTicks(tuning))), tuning.skeleton.ankleHeight) : targets;
  return playback.wheel ? wheeled(tuning, weapon, blended, playback.wheel) : blended;
}

/** How long (Ticks of the Cartwheel Motion) the hips and feet of a Cartwheel take to come in under another Motion, and to go out again. */
const WHEEL_FADE = 5;

/**
 * `targets` turned by the Cartwheel `wheel`: its body, hips and feet, under the torso and hands of `targets`. The turn is kept within half
 * a turn either way, so a blend out of this pose takes the short way round instead of unwinding the Cartwheel. Its hips and feet come in over
 * the first WHEEL_FADE Ticks of the Cartwheel Motion and go out over its last, so the legs leave a Wind-up's stance, and land in the swing's, smoothly.
 */
function wheeled(tuning: TuningData, weapon: string, targets: PoseTargets, wheel: NonNullable<MotionPlayback['wheel']>): PoseTargets {
  const { body, hip, leftFoot, rightFoot } = motionTargets(tuning, weapon, wheel.name, wheel.tick);
  const side = body?.side ?? 0;
  const end = secondsToTicks(weaponMotion(tuning, weapon, wheel.name)!.duration);
  const share = Math.max(0, Math.min(1, wheel.tick / WHEEL_FADE, (end - wheel.tick) / WHEEL_FADE));
  return { ...lerpTargets(targets, { ...targets, hip, hipTurn: 0, leftFoot, rightFoot }, share, tuning.skeleton.ankleHeight), ...(body && { body: { ...body, side: side - 360 * Math.round(side / 360) } }) };
}

/** The suffix of a Motion's Wall variant: the pose it takes propped up by a Wall behind it (`MotionPlayback.wall`). */
export const WALL_VARIANT = 'Wall';

/** The Motion's targets at the playhead, blended toward its Wall variant by the playback's `wall`, if it has one. */
function proppedTargets(tuning: TuningData, weapon: string, playback: MotionPlayback): PoseTargets {
  const targets = motionTargets(tuning, weapon, playback.name, playback.tick);
  const wall = playback.wall ?? 0;
  const variant = playback.name + WALL_VARIANT;
  if (wall <= 0 || !weaponMotion(tuning, weapon, variant)) return targets;
  return lerpTargets(targets, motionTargets(tuning, weapon, variant, playback.tick), Math.min(1, wall), tuning.skeleton.ankleHeight);
}

/**
 * The playback `next` as it follows `prev` one Tick later. A Motion that carries
 * on (same name, playhead not rewound) keeps blending out of its old pose until
 * the Motion Blend ends; one that takes over starts a fresh blend from the pose
 * `prev` was showing, so the Skeleton never jumps between Motions. `freshTicks`
 * forces a fresh blend of that length even where the Motion carries on.
 */
export function followMotion(
  tuning: TuningData,
  weapon: string,
  prev: MotionPlayback,
  next: Omit<MotionPlayback, 'blend'>,
  freshTicks?: number,
): MotionPlayback {
  const playback = { name: next.name, tick: next.tick, ...(next.hold && { hold: next.hold }) };
  const carriesOn = freshTicks === undefined && next.name === prev.name && next.tick >= prev.tick;
  if (carriesOn && !prev.blend) return playback;
  const tick = carriesOn ? prev.blend!.tick + 1 : 1;
  const ticks = freshTicks ?? (carriesOn ? prev.blend!.ticks : undefined);
  if (tick >= (ticks ?? motionBlendTicks(tuning))) return playback;
  const from = carriesOn ? prev.blend!.from : playbackTargets(tuning, weapon, prev);
  // A Weapon whose hands the steps carry remembers how much `from` was carried, to fade it out with the blend.
  const carry = carriesOn ? (prev.blend!.carry ?? 0) : weaponByName(tuning, weapon).walkCarry ? carryShare(prev, tuning) : 0;
  return { ...playback, blend: { from, tick, ...(ticks !== undefined && { ticks }), ...(carry > 0 && { carry }) } };
}

/** The Block Motions (`blockMotionName`), a dual Weapon's mirrored one among them. */
const BLOCK_MOTION = /^Block(Overhead|Left|Right|Thrust)/;

/**
 * How much (0..1) a playback's hands are carried by the Gait's steps (for a Weapon with a `walkCarry`): fully in Idle, by
 * `block.walkCarry` in a Block, not at all in any other Motion, and across a Motion Blend from the pose it blends from to its own, eased as the blend is (`playbackTargets`), so the
 * hands never jump as the carry starts or stops.
 */
export function carryShare(playback: MotionPlayback, tuning: TuningData): number {
  const own = playback.name === 'Idle' ? 1 : BLOCK_MOTION.test(playback.name) ? tuning.block.walkCarry : 0;
  const blend = playback.blend;
  if (!blend) return own;
  const t = ease('easeInOut', Math.min(1, blend.tick / (blend.ticks ?? motionBlendTicks(tuning))));
  return (blend.carry ?? 0) * (1 - t) + own * t;
}
