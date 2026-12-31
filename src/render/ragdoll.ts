/**
 * The Death Ragdoll: a fallen Fighter's Skeleton goes limp and drops under
 * gravity, knocked away by the blow that felled it, and its hand lets go of
 * the Weapon, which falls on its own. Like impact effects it lives outside the
 * Simulation (ADR 0001) and never changes an outcome; but it is a pure function
 * of the pose the Fighter fell in, its Death and the time since, so scrubbing,
 * replays and Rollback all draw the same fall.
 *
 * Verlet particles, one per joint plus three on the Weapon, held together by
 * distance constraints: the torso and head are rigid, the knees and elbows bend
 * only the way they bend in life (never backwards, sideways or flat), and everything lands on the Arena's Walk Surfaces: each particle on
 * the highest one under it, so a body that falls off a ledge drops to the floor below. The Arena's Walls stop each particle
 * (`keepOutOfWall`), so a body knocked against one slides down it. A Sheathed Weapon stays in its slot: its
 * particles are held rigidly to the torso and fall with it.
 *
 * A Death whose cut severed bones (Dismemberment, src/render/dismember.ts) falls in pieces: each severed bone gets two
 * more particles, one stump end per side, and nothing holds one piece to another. A piece with the pelvis or the chest
 * stays a limp body; any other (a head, an arm, a leg) is one rigid body.
 */
import { groundBelow, JOINT_NAMES, lowestGround, surfaceHeight, surfacesAt, wallsAround, WALLS_AROUND, type Death, type JointName, type SkeletonPose, type Vec3 } from '../sim';
import type { ArenaGeometry, TuningData, WallSegment, WeaponTuning } from '../tuning';
import { piecesOf, type Severed } from './dismember';
import { sheathedBlade } from './sheathed';

/** Simulation step and how long the fall is simulated before it is left lying still (seconds). */
const STEP = 1 / 120;
const SETTLE_SECONDS = 3;
/**
 * From this long after the Death the fall winds down: each step moves everything less, down to nothing at
 * SETTLE_SECONDS, so it comes to rest smoothly instead of a knee creeping against the floor until it stops dead.
 */
const CALM_SECONDS = 2;
const ITERATIONS = 6;
const GRAVITY = 9.81;
/** Velocity kept per step in the air, and the share of sliding speed lost per step on the floor. */
const AIR_DRAG = 0.998;
const FLOOR_FRICTION = 0.25;
/** How hard the felling blow knocks the body: speed per m/s of Blade Speed, capped (m/s). */
const BLOW_PUSH = 0.22;
const MAX_PUSH = 3.2;
/** How far from the contact point the blow still pushes (m). */
const BLOW_REACH = 0.5;
/**
 * A body the blow was still pushing along the ground (a Kick, a Chain Knockdown, a Heavy Blow: `DeathBlow.push`, m) is carried
 * along this fast per metre of that push, capped (m/s), about as far as the living body would have slid: its feet at `CARRY_FEET` of it,
 * rising to all of it at the head (`CARRY_TOP` m up from the feet), so it topples back as it goes; and it is lifted this fast per
 * metre (capped), so it is thrown back rather than dropping where it stood.
 */
const CARRY = 2.2;
const MAX_CARRY = 3.2;
const CARRY_FEET = 0.45;
const CARRY_TOP = 1.6;
const CARRY_LIFT = 0.6;
const MAX_CARRY_LIFT = 0.9;
/** Without a known blow, the body still tips backwards this fast (m/s). */
const SLUMP = 0.6;
/** The knees buckle forward this fast as the legs give way (m/s). */
const BUCKLE = 0.8;
/** How the hand flings the Weapon away as it lets go: along the blow, up, and spinning (m/s). */
const TOSS_ALONG = 0.6;
const TOSS_UP = 1.2;
const TOSS_SPIN = 2.5;
/**
 * How a severed piece comes away from the body. A head, arm or leg is sent flying: along the blade's travel and out from
 * the body (level), at this speed per m/s of Blade Speed between the least and the most (m/s), tossed up as far as the
 * blade was going up (`SEVER_POP` m/s for a level cut, none for one going straight down, more for a rising one), and
 * tumbling about the cut it came off at (rad/s). Half a torso is heavier: it is only carried a little along the travel
 * and turns slowly.
 */
const SEVER_FLING = 0.2;
const SEVER_FLING_MIN = 2.5;
const SEVER_FLING_MAX = 5.5;
const SEVER_OUT = 0.6;
const SEVER_POP = 2.2;
const SEVER_RISE = 1.3;
const SEVER_SPIN = 6;
const TORSO_FLING = 1.2;
const TORSO_SPIN = 3;
/**
 * How much of a body each joint carries (shares of the whole), so a light piece flies faster than a heavy one: its
 * speed is scaled by the square root of a head's weight over its own, within these bounds.
 */
const WEIGHT: Partial<Record<JointName, number>> = {
  head: 0.08,
  leftElbow: 0.03,
  rightElbow: 0.03,
  leftHand: 0.02,
  rightHand: 0.02,
  leftKnee: 0.1,
  rightKnee: 0.1,
  leftAnkle: 0.05,
  rightAnkle: 0.05,
  leftToe: 0.015,
  rightToe: 0.015,
};
const LIGHTEST = 1.1;
const HEAVIEST = 0.65;
/** A piece standing on the floor (a foot cut off at the shin) only topples: it keeps this share of its fling and is not tossed up. */
const PLANTED = 0.15;
/** How near the lowest joint of the pose a joint is still standing on the floor (m). */
const STANDING = 0.03;
/**
 * A severed head, arm or leg on the floor loses this share of its sliding speed per step (instead of FLOOR_FRICTION),
 * so it tumbles and rolls on a little before it stops, and comes off the floor with this share of the speed it hit it at.
 */
const LOOSE_FRICTION = 0.1;
const LOOSE_BOUNCE = 0.3;
/** Landing slower than this (m/s) does not bounce. */
const BOUNCE_FROM = 1;

/** Weapon particles after the joints: butt (pommel end), tip, and one off the edge to keep it from rolling freely. */
const BUTT = JOINT_NAMES.length;
const TIP = BUTT + 1;
const EDGE = BUTT + 2;
/** After the Weapon, two stump particles per severed bone: the cut end on the side of the bone's first joint, then of its second. */
const STUMP = EDGE + 1;
const EDGE_OFFSET = 0.08;

const J = Object.fromEntries(JOINT_NAMES.map((n, i) => [n, i])) as Record<JointName, number>;

/** Resting height of each particle's centre above the floor: how thick that part of the body is drawn (m). */
function radii(tuning: TuningData, severed: readonly Severed[]): Float64Array {
  const r = new Float64Array(STUMP + 2 * severed.length).fill(0.05);
  r[J.pelvis] = r[J.chest] = 0.12;
  r[J.head] = tuning.skeleton.headRadius;
  r[J.leftToe] = r[J.rightToe] = 0.04;
  r[BUTT] = r[TIP] = r[EDGE] = 0.015;
  // A torso cut in two lies on its cut ends as it does on the pelvis and chest.
  severed.forEach((s, k) => s.bone[0] === 'pelvis' && r.fill(0.12, STUMP + 2 * k, STUMP + 2 * k + 2));
  return r;
}

interface Constraint {
  readonly a: number;
  readonly b: number;
  /** Rest length, or the shortest it may get for a `min` constraint. */
  readonly length: number;
  /** Only pushes apart (stops a limb folding flat), never pulls together. */
  readonly min: boolean;
}

const TORSO: JointName[] = ['pelvis', 'chest', 'leftShoulder', 'rightShoulder', 'leftHip', 'rightHip'];
/** The joints that keep their places on the torso: a stump on one of them is held as rigidly. */
const RIGID: JointName[] = [...TORSO, 'head'];
const LIMBS: [JointName, JointName][] = [
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftHand'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightHand'],
  ['leftHip', 'leftKnee'],
  ['leftKnee', 'leftAnkle'],
  ['rightHip', 'rightKnee'],
  ['rightKnee', 'rightAnkle'],
  // The feet stay rigid.
  ['leftAnkle', 'leftToe'],
  ['leftKnee', 'leftToe'],
  ['rightAnkle', 'rightToe'],
  ['rightKnee', 'rightToe'],
  // The head sits rigidly on the shoulders.
  ['head', 'chest'],
  ['head', 'leftShoulder'],
  ['head', 'rightShoulder'],
];
/** Each limb's ends keep at least this share of their starting distance, so elbows and knees bend but never fold flat. */
const FOLDS: [JointName, JointName, number][] = [
  ['leftShoulder', 'leftHand', 0.35],
  ['rightShoulder', 'rightHand', 0.35],
  ['leftHip', 'leftAnkle', 0.45],
  ['rightHip', 'rightAnkle', 0.45],
];

/** Which way a hinge bends, given the torso as it lies now. */
type Bend = (body: Torso, chain: Vec3) => Vec3;
/**
 * The particles a torso's frame is read from: `left` from the first to the second (right hip to left hip), `up` from the
 * third to the fourth (pelvis to chest). A torso cut in two has one per half: the chest's lies across the shoulders, and
 * each half's cut end stands in for the half it lost.
 */
type Frame = readonly [number, number, number, number];
interface Torso {
  /** Right hip to left hip, pelvis to chest, and the chest's front, as unit vectors. */
  readonly left: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
}
/** Knees and feet bend in the leg's own plane: forward of the line from hip to ankle (or along the shin), as when standing. */
const LEG: Bend = (t, c) => cross(c, t.left);
/** Elbows bend toward the arm poles of src/sim/skeleton.ts: out, down and back. */
const arm =
  (out: number): Bend =>
  (t) => ({ x: t.left.x * 0.6 * out - t.up.x - t.forward.x * 0.4, y: t.left.y * 0.6 * out - t.up.y - t.forward.y * 0.4, z: t.left.z * 0.6 * out - t.up.z - t.forward.z * 0.4 });
/**
 * Hinges: each joint stays off the line between its two neighbours on the side
 * the living pose bends it, turned at most `swing` radians round that line from
 * it, and at least `least` metres off it. So knees and elbows never bend
 * backwards or sideways and the feet never spin round the shins; the Body
 * model rolls each limb by that same side (src/render/bodyRig.ts), so it never twists.
 */
const HINGES: [joint: JointName, from: JointName, to: JointName, bend: Bend, swing: number, least: number][] = [
  ['leftKnee', 'leftHip', 'leftAnkle', LEG, 0.35, 0.03],
  ['rightKnee', 'rightHip', 'rightAnkle', LEG, 0.35, 0.03],
  ['leftToe', 'leftKnee', 'leftAnkle', LEG, 0.5, 0],
  ['rightToe', 'rightKnee', 'rightAnkle', LEG, 0.5, 0],
  ['leftElbow', 'leftShoulder', 'leftHand', arm(1), 0.8, 0.02],
  ['rightElbow', 'rightShoulder', 'rightHand', arm(-1), 0.8, 0.02],
];
/** How far behind the hip (backwards) and across the body (inwards) a knee may swing, as a share of the thigh. */
const HIP_BACK = 0.45;
const HIP_IN = 0.3;
const HIP_LIMITS: [hip: JointName, knee: JointName, out: number][] = [
  ['leftHip', 'leftKnee', 1],
  ['rightHip', 'rightKnee', -1],
];

function dist(p: Float64Array, a: number, b: number): number {
  return Math.hypot(p[3 * a]! - p[3 * b]!, p[3 * a + 1]! - p[3 * b + 1]!, p[3 * a + 2]! - p[3 * b + 2]!);
}

/** What holds a falling body together: its rods, and the hinges and hip limits of each piece that still has a torso to bend by. */
interface Rig {
  readonly cs: Constraint[];
  readonly frames: Frame[];
  /** Each with the particles of its joint and the two it bends between, and the index of its piece's frame. */
  readonly hinges: [j: number, a: number, b: number, bend: Bend, swing: number, least: number, frame: number][];
  readonly limits: [hip: number, knee: number, out: number, frame: number][];
}

/**
 * The Rig of the particles at `p`. With `severed` bones the body is in pieces (`pieceOf`): a constraint between two
 * pieces is dropped, unless one end is just across a cut, where that side's stump stands in for it (so a bone's rod
 * becomes a rod to each stump, and an elbow whose forearm is cut still hinges, on what is left of it).
 */
function rig(p: Float64Array, sheathed: boolean, weapon: WeaponTuning, severed: readonly Severed[]): Rig {
  const cs: Constraint[] = [];
  const rodded = new Set<number>();
  const count = p.length / 3;
  const rod = (a: number, b: number, min = false, share = 1) => {
    const pair = Math.min(a, b) * count + Math.max(a, b);
    if (a === b || rodded.has(pair)) return;
    rodded.add(pair);
    cs.push({ a, b, length: dist(p, a, b) * share, min });
  };
  const { piece, pieces } = piecesOf(severed, STUMP);
  /** The particle that stands for joint `j` in piece `q`: itself there, the stump on `q`'s side when `j` is just across a cut, else none (-1). */
  const seen = (j: JointName, q: number): number => {
    if (piece[j] === q) return J[j];
    const k = severed.findIndex(({ bone }) => (bone[0] === j && piece[bone[1]] === q) || (bone[1] === j && piece[bone[0]] === q));
    return k < 0 ? -1 : STUMP + 2 * k + (severed[k]!.bone[0] === j ? 1 : 0);
  };
  /** A rod (or fold) between joints `a` and `b`, once in each piece either lies in. */
  const link = (a: JointName, b: JointName, min = false, share = 1) => {
    for (const q of piece[a] === piece[b] ? [piece[a]] : [piece[a], piece[b]]) {
      const x = seen(a, q);
      const y = seen(b, q);
      if (x >= 0 && y >= 0) rod(x, y, min, share);
    }
  };
  // The frame of each piece with a pelvis or a chest.
  const frames: Frame[] = [];
  const frameOf = pieces.map((_, q) => {
    const pelvis = piece.pelvis === q;
    const chest = piece.chest === q;
    if (!pelvis && !chest) return -1;
    return frames.push(pelvis ? [J.rightHip, J.leftHip, J.pelvis, seen('chest', q)] : [J.rightShoulder, J.leftShoulder, seen('pelvis', q), J.chest]) - 1;
  });
  /** The stump particles that ride on joint `j`. */
  const stumpsOn = (j: JointName): number[] => severed.flatMap(({ bone }, k) => (bone[0] === j ? [STUMP + 2 * k] : bone[1] === j ? [STUMP + 2 * k + 1] : []));

  for (let i = 0; i < TORSO.length; i++) for (let k = i + 1; k < TORSO.length; k++) link(TORSO[i]!, TORSO[k]!);
  // A Sheathed Weapon is part of the torso: of the half its slot is on, when that is cut in two.
  const slot = piece[weapon.sheathe.slot === 'hip' ? 'pelvis' : 'chest'];
  if (sheathed) for (const w of [BUTT, TIP, EDGE]) for (const t of TORSO) if (piece[t] === slot) rod(w, J[t]);
  for (const [a, b] of LIMBS) link(a, b);
  pieces.forEach((own, q) => {
    if (frameOf[q]! < 0) {
      // No torso to bend by: the piece keeps its shape.
      for (let i = 0; i < own.length; i++) for (let k = i + 1; k < own.length; k++) rod(own[i]!, own[k]!);
      return;
    }
    // A stump on the torso is as rigid as the torso.
    const held = RIGID.filter((n) => piece[n] === q);
    const stumps = held.flatMap(stumpsOn);
    for (const s of stumps) {
      for (const n of held) rod(s, J[n]);
      for (const other of stumps) rod(s, other);
      if (sheathed && q === slot) for (const w of [BUTT, TIP, EDGE]) rod(w, s);
    }
  });
  for (const [a, b, share] of FOLDS) link(a, b, true, share);
  rod(BUTT, TIP);
  rod(BUTT, EDGE);
  rod(TIP, EDGE);

  const hinges: Rig['hinges'] = [];
  for (const [joint, from, to, bend, swing, least] of HINGES) {
    const q = piece[joint];
    const a = seen(from, q);
    const b = seen(to, q);
    if (frameOf[q]! < 0 || a < 0 || b < 0) continue;
    // What is left of a cut bone is shorter, and need stay less far off the line in proportion.
    const left = Math.min(dist(p, J[joint], a) / dist(p, J[joint], J[from]), dist(p, J[joint], b) / dist(p, J[joint], J[to]));
    hinges.push([J[joint], a, b, bend, swing, least * left, frameOf[q]!]);
  }
  const limits: Rig['limits'] = [];
  // The hips' half of a torso cut in two has too little above the hips to hold a thigh against: its thighs swing freely.
  for (const [hip, knee, out] of HIP_LIMITS) if (piece[hip] === piece[knee] && piece[hip] === piece.chest) limits.push([J[hip], J[knee], out, frameOf[piece[hip]]!]);
  return { cs, frames, hinges, limits };
}

/** The fall's particles in their starting places (`pos`) and one step back (`prev`, so `pos - prev` is the starting velocity per step). */
function start(pose: SkeletonPose, death: Death, weapon: WeaponTuning, sheathed: boolean, severed: readonly Severed[]): { pos: Float64Array; prev: Float64Array } {
  const count = STUMP + 2 * severed.length;
  const pos = new Float64Array(3 * count);
  const set = (i: number, v: Vec3) => pos.set([v.x, v.y, v.z], 3 * i);
  JOINT_NAMES.forEach((n, i) => set(i, pose.joints[n]));
  // Both ends of a cut start where the bone is cut.
  severed.forEach((s, k) => [0, 1].forEach((side) => set(STUMP + 2 * k + side, s.at)));
  const { hilt, tip, edge } = sheathed ? sheathedBlade(pose, weapon) : pose.blade;
  const axis = norm({ x: tip.x - hilt.x, y: tip.y - hilt.y, z: tip.z - hilt.z });
  const butt = { x: hilt.x - axis.x * weapon.gripLength, y: hilt.y - axis.y * weapon.gripLength, z: hilt.z - axis.z * weapon.gripLength };
  set(BUTT, butt);
  set(TIP, tip);
  const mid = { x: (butt.x + tip.x) / 2, y: (butt.y + tip.y) / 2, z: (butt.z + tip.z) / 2 };
  set(EDGE, { x: mid.x + edge.x * EDGE_OFFSET, y: mid.y + edge.y * EDGE_OFFSET, z: mid.z + edge.z * EDGE_OFFSET });

  const pelvis = pose.joints.pelvis;
  // Forward is where the feet point; the blow drives the body away from the attacker (backwards if no blow is known).
  const forward = flat(
    pose.joints.leftToe.x - pose.joints.leftAnkle.x + pose.joints.rightToe.x - pose.joints.rightAnkle.x,
    pose.joints.leftToe.z - pose.joints.leftAnkle.z + pose.joints.rightToe.z - pose.joints.rightAnkle.z,
  );
  const blow = death.blow;
  const away = blow ? flat(pelvis.x - blow.from.x, pelvis.z - blow.from.z, { x: -forward.x, y: 0, z: -forward.z }) : { x: -forward.x, y: 0, z: -forward.z };
  // The blade sweeps across the body for a Left or Right swing (a Right swing travels toward the attacker's left) and down for an Overhead.
  const across = blow?.direction === 'Right' ? 1 : blow?.direction === 'Left' ? -1 : 0;
  const push = norm({ x: away.x - across * away.z * 0.6, y: blow?.direction === 'Overhead' ? -0.4 : 0.1, z: away.z + across * away.x * 0.6 });
  const strength = blow ? Math.min(MAX_PUSH, blow.bladeSpeed * BLOW_PUSH) : SLUMP;
  const at = blow?.point ?? pose.joints.chest;

  const vel = new Float64Array(3 * count);
  for (let i = 0; i < count; i++) {
    if (i >= BUTT && i < STUMP) continue;
    const d = Math.hypot(pos[3 * i]! - at.x, pos[3 * i + 1]! - at.y, pos[3 * i + 2]! - at.z);
    // The blow carries the whole body a little and the struck part most.
    const k = strength * (0.25 + 0.75 * Math.exp(-d / BLOW_REACH));
    vel[3 * i] = push.x * k;
    vel[3 * i + 1] = push.y * k;
    vel[3 * i + 2] = push.z * k;
  }
  if (blow?.push) {
    const far = Math.hypot(blow.push.x, blow.push.z);
    const carry = Math.min(MAX_CARRY, far * CARRY) / far;
    const lift = Math.min(MAX_CARRY_LIFT, far * CARRY_LIFT);
    const floor = Math.min(pose.joints.leftToe.y, pose.joints.rightToe.y);
    for (let i = 0; i < count; i++) {
      if (i >= BUTT && i < STUMP) continue;
      const up = Math.min(1, Math.max(0, (pos[3 * i + 1]! - floor) / CARRY_TOP));
      const k = carry * (CARRY_FEET + (1 - CARRY_FEET) * up);
      vel[3 * i] = vel[3 * i]! + blow.push.x * k;
      vel[3 * i + 1] = vel[3 * i + 1]! + lift;
      vel[3 * i + 2] = vel[3 * i + 2]! + blow.push.z * k;
    }
  }
  for (const knee of [J.leftKnee, J.rightKnee]) {
    vel[3 * knee] = vel[3 * knee]! + forward.x * BUCKLE;
    vel[3 * knee + 2] = vel[3 * knee + 2]! + forward.z * BUCKLE;
  }
  const { piece, pieces } = piecesOf(severed, STUMP);
  comeAway(pos, vel, pieces, severed, death);
  if (sheathed) {
    // It falls with the chest it rides on (or the pelvis, for a hip slot on a torso cut in two).
    const rides = piece.pelvis !== piece.chest && weapon.sheathe.slot === 'hip' ? J.pelvis : J.chest;
    for (const i of [BUTT, TIP, EDGE]) for (let c = 0; c < 3; c++) vel[3 * i + c] = vel[3 * rides + c]!;
    const prev = pos.map((v, i) => v - vel[i]! * STEP);
    return { pos, prev };
  }
  // The hand lets go: the Weapon flies off with the hand's push, up, and turning end over end.
  const hand = J.rightHand;
  for (const [i, spin] of [
    [BUTT, -1],
    [TIP, 1],
    [EDGE, 0],
  ] as const) {
    vel[3 * i] = vel[3 * hand]! + push.x * TOSS_ALONG + edge.x * spin * TOSS_SPIN;
    vel[3 * i + 1] = vel[3 * hand + 1]! + TOSS_UP + edge.y * spin * TOSS_SPIN;
    vel[3 * i + 2] = vel[3 * hand + 2]! + push.z * TOSS_ALONG + edge.z * spin * TOSS_SPIN;
  }
  const prev = pos.map((v, i) => v - vel[i]! * STEP);
  return { pos, prev };
}

/**
 * Every severed piece but the one with the pelvis comes away from the body, turning about its own middle in the plane of
 * the cut it came off at: a head or limb flies off along the blade's travel, out from the body and up as far as the blade
 * rose, the lighter the faster (a piece standing on the floor only topples); the chest's half of a torso is only carried
 * on along the travel.
 */
function comeAway(pos: Float64Array, vel: Float64Array, pieces: readonly number[][], severed: readonly Severed[], death: Death): void {
  const blow = death.blow;
  const travel = blow?.cut?.travel;
  if (!blow || !travel || severed.length === 0) return;
  const fling = Math.min(SEVER_FLING_MAX, Math.max(SEVER_FLING_MIN, blow.bladeSpeed * SEVER_FLING));
  const body = [0, 1, 2].map((c) => pos[3 * J.pelvis + c]!);
  const rise = norm(travel).y;
  let floor = Infinity;
  for (let i = 0; i < BUTT; i++) floor = Math.min(floor, pos[3 * i + 1]!);
  pieces.forEach((own, q) => {
    if (q === 0) return;
    const middle = [0, 1, 2].map((c) => own.reduce((sum, i) => sum + pos[3 * i + c]!, 0) / own.length);
    const torso = own.includes(J.chest);
    // It turns in the plane of the cut it came off at (of the first, if more than one).
    const cut = severed.find((_, k) => own.includes(STUMP + 2 * k) || own.includes(STUMP + 2 * k + 1)) ?? severed[0]!;
    const spin = scale(cut.normal, torso ? TORSO_SPIN : SEVER_SPIN);
    const out = flat(middle[0]! - body[0]!, middle[2]! - body[2]!, flat(travel.x, travel.z));
    // Flung level (a downward cut would only drive it into the floor), then tossed up as far as the blade was rising.
    const flies = flat(travel.x + out.x * SEVER_OUT, travel.z + out.z * SEVER_OUT, out);
    const weight = own.reduce((sum, i) => sum + (i < BUTT ? (WEIGHT[JOINT_NAMES[i]!] ?? 0) : 0), 0);
    const light = Math.min(LIGHTEST, Math.max(HEAVIEST, Math.sqrt((WEIGHT.head ?? 0) / Math.max(weight, 1e-3))));
    const planted = own.some((i) => i < BUTT && pos[3 * i + 1]! < floor + STANDING);
    const speed = fling * light * (planted ? PLANTED : 1);
    const up = planted ? 0 : SEVER_POP * Math.min(SEVER_RISE, Math.max(0, 1 + rise)) * light;
    const away = torso ? scale(travel, TORSO_FLING) : { x: flies.x * speed, y: up, z: flies.z * speed };
    const turning = planted ? 1 : light;
    for (const i of own) {
      const turn = cross(spin, { x: pos[3 * i]! - middle[0]!, y: pos[3 * i + 1]! - middle[1]!, z: pos[3 * i + 2]! - middle[2]! });
      vel[3 * i] = vel[3 * i]! + away.x + turn.x * turning;
      vel[3 * i + 1] = vel[3 * i + 1]! + away.y + turn.y * turning;
      vel[3 * i + 2] = vel[3 * i + 2]! + away.z + turn.z * turning;
    }
  });
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** A horizontal unit vector, or `fallback` when (x, z) is too short to have a direction. */
function flat(x: number, z: number, fallback: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
  const l = Math.hypot(x, z);
  return l < 1e-6 ? fallback : { x: x / l, y: 0, z: z / l };
}

/** How far above a particle's lowest point a Walk Surface still counts as under it (m): it may have sunk in a little. */
const FLOOR_REACH = 0.3;

/** Each particle's floor: the Walk Surface under it; the Arena's lowest ground where there is none (past a floor's edge, by a Wall); y 0 with no Arena. */
function floors(p: Float64Array, radius: Float64Array, arena: ArenaGeometry | undefined, out: Float64Array): void {
  const lowest = arena ? lowestGround(arena) : 0;
  for (let i = 0; i < radius.length; i++) {
    out[i] = arena ? (groundBelow(arena, p[3 * i]!, p[3 * i + 2]!, p[3 * i + 1]! - radius[i]! + FLOOR_REACH)?.y ?? lowest) : 0;
  }
}

/**
 * Whether a particle whose underside is at `bottom` at (x, z) is inside solid ground: a Walk Surface there is too high above
 * it to be its floor (`FLOOR_REACH`) but below `height` over it. As for a living Fighter (`blockedAt`), higher ground than
 * that is a wall even where no Wall was drawn (the side of a ledge), and ground well overhead (a gallery) is not.
 */
function inGround(arena: ArenaGeometry, x: number, z: number, bottom: number, height: number): boolean {
  for (const i of surfacesAt(arena, x, z)) {
    const h = surfaceHeight(arena, i, x, z);
    if (h > bottom + FLOOR_REACH && h < bottom + height) return true;
  }
  return false;
}

/** The ground a fall lands on: its Arena and how high above a particle ground is still a wall (`inGround`). */
interface Solid {
  readonly arena: ArenaGeometry;
  readonly height: number;
}

/** A particle's underside this little (m) under a Wall's top still rests on it (a ledge's edge, or a slope it slid down this step). */
const WALL_TOP_SLACK = 0.02;
/** How many times a particle is pushed out of the Walls round it: a corner's two Walls push it back into each other. */
const WALL_PASSES = 3;

/** Whether Wall `w` stands at the height of a particle `radius` thick at `y`. */
const wallAt = (w: WallSegment, y: number, radius: number): boolean => w.bottom < y + radius && w.top > y - radius + WALL_TOP_SLACK;

/** Whether the way from (ax, ay, az) to (bx, by, bz) goes through Wall `w`, for a particle `radius` thick. */
function throughWall(w: WallSegment, ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number): boolean {
  const ex = w.b.x - w.a.x;
  const ez = w.b.z - w.a.z;
  const dx = bx - ax;
  const dz = bz - az;
  const denom = dx * ez - dz * ex;
  if (Math.abs(denom) < 1e-12) return false;
  const t = ((w.a.x - ax) * ez - (w.a.z - az) * ex) / denom;
  const u = ((w.a.x - ax) * dz - (w.a.z - az) * dx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 && wallAt(w, ay + (by - ay) * t, radius);
}

/**
 * Keep particle `i` of `p`, `r` thick, on the side of every Wall that (ax, ay, az) is on, a place it is known to be free
 * at (where it was at the start of the step): one that went through a Wall is brought back to its face, one closer to it
 * than its thickness is pushed off it, and either still slides along it. If that leaves it through another Wall (a sharp
 * corner), it goes back across to that place. Returns whether it was moved.
 */
function keepOutOfWall(p: Float64Array, i: number, r: number, ax: number, ay: number, az: number, arena: ArenaGeometry): boolean {
  const o = 3 * i;
  const y = p[o + 1]!;
  // The Walls round where it was, unless it has gone too far for them to be all it can have met.
  const near = Math.hypot(p[o]! - ax, p[o + 2]! - az) < WALLS_AROUND - 2 * r ? wallsAround(arena, ax, az) : null;
  const count = near ? near.length : arena.walls.length;
  const wall = (k: number): WallSegment => arena.walls[near ? near[k]! : k]!;
  let moved = false;
  for (let pass = 0; pass < WALL_PASSES; pass++) {
    let pushed = false;
    for (let k = 0; k < count; k++) {
      const w = wall(k);
      const x = p[o]!;
      const z = p[o + 2]!;
      const ex = w.b.x - w.a.x;
      const ez = w.b.z - w.a.z;
      const len = Math.hypot(ex, ez);
      if (len < 1e-9) continue;
      // The Wall's normal, toward the side it was on.
      const side = (ax - w.a.x) * -ez + (az - w.a.z) * ex >= 0 ? 1 : -1;
      const nx = (-ez / len) * side;
      const nz = (ex / len) * side;
      const off = (x - w.a.x) * nx + (z - w.a.z) * nz;
      if (throughWall(w, ax, ay, az, x, y, z, r)) {
        p[o] = x + nx * (r - off);
        p[o + 2] = z + nz * (r - off);
        pushed = true;
        continue;
      }
      if (Math.abs(off) >= r || !wallAt(w, y, r)) continue;
      const t = Math.min(1, Math.max(0, ((x - w.a.x) * ex + (z - w.a.z) * ez) / (len * len)));
      const dx = x - w.a.x - ex * t;
      const dz = z - w.a.z - ez * t;
      const d = Math.hypot(dx, dz);
      if (d >= r - 1e-9) continue;
      p[o] = x + (d < 1e-9 ? nx : dx / d) * (r - d);
      p[o + 2] = z + (d < 1e-9 ? nz : dz / d) * (r - d);
      pushed = true;
    }
    if (!pushed) return moved;
    moved = true;
  }
  for (let k = 0; k < count; k++) {
    if (!throughWall(wall(k), ax, ay, az, p[o]!, y, p[o + 2]!, r)) continue;
    p[o] = ax;
    p[o + 2] = az;
    break;
  }
  return moved;
}

/**
 * Set the particles at `p` right: the constraints, then the ground and the Walls. Each lies on its floor, and one moved into the side
 * of higher ground (`inGround`) goes back across to where it was at the start of the step (`prev`), as against a wall;
 * and none goes through a Wall (`keepOutOfWall`).
 */
function satisfy(p: Float64Array, prev: Float64Array, { cs, frames, hinges, limits }: Rig, radius: Float64Array, floor: Float64Array, ground: Solid | null): void {
  const bodies: Torso[] = [];
  for (let it = 0; it < ITERATIONS; it++) {
    for (const { a, b, length, min } of cs) {
      const dx = p[3 * b]! - p[3 * a]!;
      const dy = p[3 * b + 1]! - p[3 * a + 1]!;
      const dz = p[3 * b + 2]! - p[3 * a + 2]!;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-9 || (min && d >= length)) continue;
      const f = (0.5 * (d - length)) / d;
      p[3 * a] = p[3 * a]! + dx * f;
      p[3 * a + 1] = p[3 * a + 1]! + dy * f;
      p[3 * a + 2] = p[3 * a + 2]! + dz * f;
      p[3 * b] = p[3 * b]! - dx * f;
      p[3 * b + 1] = p[3 * b + 1]! - dy * f;
      p[3 * b + 2] = p[3 * b + 2]! - dz * f;
    }
    for (let k = 0; k < frames.length; k++) bodies[k] = torso(p, frames[k]!);
    for (const [j, a, b, bend, swing, least, frame] of hinges) hinge(p, radius, floor, j, a, b, bend(bodies[frame]!, sub(p, a, b)), swing, least);
    for (const [hip, knee, out, frame] of limits) {
      const body = bodies[frame]!;
      const thigh = dist(p, hip, knee);
      limit(p, knee, hip, body.forward, -HIP_BACK * thigh);
      limit(p, knee, hip, scale(body.left, out), -HIP_IN * thigh);
    }
    for (let i = 0; i < radius.length; i++) {
      if (p[3 * i + 1]! < floor[i]! + radius[i]!) p[3 * i + 1] = floor[i]! + radius[i]!;
      if (ground && inGround(ground.arena, p[3 * i]!, p[3 * i + 2]!, p[3 * i + 1]! - radius[i]!, ground.height) && !inGround(ground.arena, prev[3 * i]!, prev[3 * i + 2]!, p[3 * i + 1]! - radius[i]!, ground.height)) {
        p[3 * i] = prev[3 * i]!;
        p[3 * i + 2] = prev[3 * i + 2]!;
      }
      if (ground) keepOutOfWall(p, i, radius[i]!, prev[3 * i]!, prev[3 * i + 1]!, prev[3 * i + 2]!, ground.arena);
    }
  }
}

/** From particle `a` to particle `b`. */
const sub = (p: Float64Array, a: number, b: number): Vec3 => ({ x: p[3 * b]! - p[3 * a]!, y: p[3 * b + 1]! - p[3 * a + 1]!, z: p[3 * b + 2]! - p[3 * a + 2]! });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const scale = (v: Vec3, k: number): Vec3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
const nudge = (p: Float64Array, i: number, v: Vec3, k: number) => {
  p[3 * i] = p[3 * i]! + v.x * k;
  p[3 * i + 1] = p[3 * i + 1]! + v.y * k;
  p[3 * i + 2] = p[3 * i + 2]! + v.z * k;
};

function torso(p: Float64Array, [right, leftmost, low, high]: Frame): Torso {
  const left = norm(sub(p, right, leftmost));
  const up = norm(sub(p, low, high));
  return { left, up, forward: norm(cross(left, up)) };
}

/** Keep joint `j` off the line from `a` to `b` toward `bend`, within `swing` radians of it and at least `least` off the line. */
function hinge(p: Float64Array, radius: Float64Array, floor: Float64Array, j: number, a: number, b: number, bend: Vec3, swing: number, least: number): void {
  const chain = sub(p, a, b);
  const length = Math.hypot(chain.x, chain.y, chain.z);
  if (length < 1e-9) return;
  const axis = scale(chain, 1 / length);
  const toJoint = sub(p, a, j);
  const off = { x: toJoint.x - axis.x * dot(toJoint, axis), y: toJoint.y - axis.y * dot(toJoint, axis), z: toJoint.z - axis.z * dot(toJoint, axis) };
  const along = dot(bend, axis);
  const f = { x: bend.x - axis.x * along, y: bend.y - axis.y * along, z: bend.z - axis.z * along };
  const fl = Math.hypot(f.x, f.y, f.z);
  if (fl < 1e-6) return;
  const front = scale(f, 1 / fl);
  const side = cross(axis, front);
  const r = Math.hypot(off.x, off.y, off.z);
  const angle = Math.atan2(dot(off, side), dot(off, front));
  if (r >= least && Math.abs(angle) <= swing) return;
  const turn = Math.max(-swing, Math.min(swing, angle));
  const reach = Math.max(r, least);
  const want = { x: (front.x * Math.cos(turn) + side.x * Math.sin(turn)) * reach, y: (front.y * Math.cos(turn) + side.y * Math.sin(turn)) * reach, z: (front.z * Math.cos(turn) + side.z * Math.sin(turn)) * reach };
  // The joint moves two thirds of the way and its neighbours the rest, so the limb as a whole keeps its momentum.
  const move = { x: want.x - off.x, y: want.y - off.y, z: want.z - off.z };
  const ids = [j, a, b];
  const share = [2 / 3, -1 / 3, -1 / 3];
  // Nothing is pushed down through its floor; and since the floor would push it straight back up, the rest give up
  // as much of their rise, so the limb never shoves itself off the ground (a knee bending toward the floor it lies on
  // would otherwise lever the hip and ankle up a little every step, and the body would float away).
  const dy = ids.map((i, n) => {
    const y = share[n]! * move.y;
    return y >= 0 ? y : Math.max(y, Math.min(0, floor[i]! + radius[i]! - p[3 * i + 1]!));
  });
  const net = dy.reduce((s, y) => s + y, 0);
  if (net > 0) {
    const rise = dy.reduce((s, y) => s + Math.max(0, y), 0);
    for (let n = 0; n < 3; n++) if (dy[n]! > 0) dy[n] = dy[n]! * (1 - net / rise);
  }
  ids.forEach((i, n) => {
    p[3 * i] = p[3 * i]! + move.x * share[n]!;
    p[3 * i + 1] = p[3 * i + 1]! + dy[n]!;
    p[3 * i + 2] = p[3 * i + 2]! + move.z * share[n]!;
  });
}

/** Keep joint `j` at least `least` from `root` along `dir` (a unit vector), splitting the correction between them. */
function limit(p: Float64Array, j: number, root: number, dir: Vec3, least: number): void {
  const short = least - dot(sub(p, root, j), dir);
  if (short <= 0) return;
  nudge(p, j, dir, short / 2);
  nudge(p, root, dir, -short / 2);
}

/**
 * The Skeleton (and Weapon) of a Fighter `seconds` after it fell in `pose` (its pose on the Tick of its Death),
 * wielding `weapon`, in `arena` (default: on a flat floor at y 0). Pure and deterministic; after a few seconds the body lies still.
 * `sheathed`: it fell Sheathed, so its Weapon starts (and stays) in its slot instead of leaving the hand.
 * `severed`: the bones its Death's cut severed (`severing`, of this `pose` and `death`), so it falls in pieces and the pose
 * has their `stumps` (from the Death on: a negative `seconds` is still the whole body). With none it is the whole body's fall, with no `stumps`.
 */
export function ragdollPose(
  pose: SkeletonPose,
  death: Death,
  seconds: number,
  weapon: WeaponTuning,
  tuning: TuningData,
  arena?: ArenaGeometry,
  sheathed = false,
  severed: readonly Severed[] = [],
): RagdollPose {
  const steps = Math.round(Math.min(Math.max(seconds, 0), SETTLE_SECONDS) / STEP);
  if (steps === 0) {
    const whole = sheathed ? { ...pose, blade: sheathedBlade(pose, weapon) } : pose;
    // Before the Death (drawn between the Tick before it and its own) the body is still whole.
    return severed.length > 0 && seconds >= 0 ? { ...whole, stumps: severed.map((s) => ({ bone: s.bone, ends: [s.at, s.at] })) } : whole;
  }
  const fall = fallFor(pose, death, weapon, tuning, arena, steps, sheathed, severed);
  if (fall.steps === steps && fall.drawn) return fall.drawn;
  advance(fall, steps, arena);
  fall.drawn = drawn(fall.pos, weapon, severed);
  return fall.drawn;
}

/** A severed bone's two cut ends as they lie: `ends[0]` rides with the piece of `bone[0]`, `ends[1]` with that of `bone[1]`. */
export interface Stump {
  readonly bone: readonly [JointName, JointName];
  readonly ends: readonly [Vec3, Vec3];
}

/**
 * A Death Ragdoll's pose. In pieces (Dismemberment) it has the `stumps` of its severed bones, in the order they were
 * given, and each joint lies with its own piece (`pieceOf`); a whole body has no `stumps`.
 */
export interface RagdollPose extends SkeletonPose {
  readonly stumps?: readonly Stump[];
}

/**
 * A fall in progress, so each frame only steps on from where the last one left off
 * (and a settled body costs nothing) instead of re-running the whole fall.
 */
interface Fall {
  readonly key: string;
  readonly weapon: WeaponTuning;
  readonly tuning: TuningData;
  readonly arena: ArenaGeometry | undefined;
  readonly pos: Float64Array;
  readonly prev: Float64Array;
  readonly rig: Rig;
  readonly radius: Float64Array;
  readonly floor: Float64Array;
  /** Which particles belong to a severed head, arm or leg: they roll on and bounce a little where they land. */
  readonly loose: Uint8Array;
  /** The particles that move together: the whole fall, or in pieces each piece (and a Weapon that left the hand) on its own. */
  readonly groups: readonly (readonly number[])[];
  /** Each group's least energy (kinetic and potential, per unit mass of each particle) so far: it may never have more. */
  readonly energy: Float64Array;
  steps: number;
  drawn: RagdollPose | null;
}

/** Falls in progress, by what they fell from; the oldest are dropped past MAX_FALLS. */
const falls = new Map<string, Fall>();
const MAX_FALLS = 64;

/** The cached fall for these inputs if it can step on to `steps`, else a fresh one from the start. */
function fallFor(pose: SkeletonPose, death: Death, weapon: WeaponTuning, tuning: TuningData, arena: ArenaGeometry | undefined, steps: number, sheathed: boolean, severed: readonly Severed[]): Fall {
  const { chest, rightHand } = pose.joints;
  const key = JSON.stringify([death, chest, rightHand, pose.blade.tip, sheathed, ...severed]);
  const cached = falls.get(key);
  if (cached && cached.weapon === weapon && cached.tuning === tuning && cached.arena === arena && cached.steps <= steps) return cached;
  const { pos, prev } = start(pose, death, weapon, sheathed, severed);
  const radius = radii(tuning, severed);
  rest(pos, prev, radius, arena);
  const held = rig(pos, sheathed, weapon, severed);
  if (arena) pullBack(pos, prev, held, radius, { arena, height: tuning.fighter.height });
  const groups = groupsOf(severed, sheathed, weapon, radius.length);
  const fall: Fall = { key, weapon, tuning, arena, pos, prev, rig: held, radius, floor: new Float64Array(radius.length), loose: looseOf(severed, radius.length), groups, energy: new Float64Array(groups.length).fill(Infinity), steps: 0, drawn: null };
  falls.delete(key);
  falls.set(key, fall);
  if (falls.size > MAX_FALLS) falls.delete(falls.keys().next().value!);
  return fall;
}

/**
 * Lift each particle that starts sunk into its floor (a standing Fighter's toes are on the floor, but the fall gives them
 * some thickness) up onto it, and its last place with it. Pushed up only by the first step's floor, the lift would be
 * kept as speed (4 cm in one step is nearly 5 m/s) and fling the feet into the air.
 */
function rest(pos: Float64Array, prev: Float64Array, radius: Float64Array, arena: ArenaGeometry | undefined): void {
  const floor = new Float64Array(radius.length);
  floors(pos, radius, arena, floor);
  for (let i = 0; i < radius.length; i++) {
    const sunk = floor[i]! + radius[i]! - pos[3 * i + 1]!;
    if (sunk <= 0) continue;
    pos[3 * i + 1] = pos[3 * i + 1]! + sunk;
    prev[3 * i + 1] = prev[3 * i + 1]! + sunk;
  }
}

/** How many times a body that fell reaching through a Wall is set right on its own side of it before it starts to fall. */
const PULL_BACK = 20;

/**
 * Bring whatever starts through a Wall (a hand or a blade held into it: only a living Fighter's middle is kept out) back to
 * the side its pelvis is on, and set the body right there, keeping the speeds it falls with. Left to the first step, the
 * pull would be kept as speed and fling the body off the Wall.
 */
function pullBack(pos: Float64Array, prev: Float64Array, rig: Rig, radius: Float64Array, ground: Solid): void {
  const speed = pos.map((v, i) => v - prev[i]!);
  const [x, y, z] = [pos[3 * J.pelvis]!, pos[3 * J.pelvis + 1]!, pos[3 * J.pelvis + 2]!];
  let moved = false;
  for (let i = 0; i < radius.length; i++) if (keepOutOfWall(pos, i, radius[i]!, x, y, z, ground.arena)) moved = true;
  if (!moved) return;
  const floor = new Float64Array(radius.length);
  const free = new Float64Array(pos.length);
  for (let k = 0; k < PULL_BACK; k++) {
    floors(pos, radius, ground.arena, floor);
    free.set(pos);
    satisfy(pos, free, rig, radius, floor, ground);
  }
  for (let i = 0; i < pos.length; i++) prev[i] = pos[i]! - speed[i]!;
}

/** Which particles belong to a severed piece with neither pelvis nor chest. */
function looseOf(severed: readonly Severed[], count: number): Uint8Array {
  const loose = new Uint8Array(count);
  if (severed.length === 0) return loose;
  for (const own of piecesOf(severed, STUMP).pieces) if (!own.includes(J.pelvis) && !own.includes(J.chest)) for (const i of own) loose[i] = 1;
  return loose;
}

/** Step `f` on until it has run `steps` steps. */
function advance(f: Fall, steps: number, arena: ArenaGeometry | undefined): void {
  const { pos, prev, rig, radius, floor, loose } = f;
  const falling = new Float64Array(radius.length);
  const fall = GRAVITY * STEP * STEP;
  const calm = Math.round(CALM_SECONDS / STEP);
  const settle = Math.round(SETTLE_SECONDS / STEP);
  for (; f.steps < steps; f.steps++) {
    floors(pos, radius, arena, floor);
    for (let i = 0; i < radius.length; i++) {
      const o = 3 * i;
      const onFloor = pos[o + 1]! <= floor[i]! + radius[i]! + 1e-4;
      const keep = onFloor ? 1 - (loose[i] ? LOOSE_FRICTION : FLOOR_FRICTION) : AIR_DRAG;
      // How fast it is coming down, if it is in the air: it may land this step.
      falling[i] = onFloor ? 0 : (prev[o + 1]! - pos[o + 1]!) / STEP;
      for (let c = 0; c < 3; c++) {
        const v = (pos[o + c]! - prev[o + c]!) * (c === 1 ? AIR_DRAG : keep);
        prev[o + c] = pos[o + c]!;
        pos[o + c] = pos[o + c]! + v - (c === 1 ? fall : 0);
      }
    }
    satisfy(pos, prev, rig, radius, floor, arena ? { arena, height: f.tuning.fighter.height } : null);
    // A severed piece that hits the floor hard bounces up a little (the floor alone would stop it dead).
    for (let i = 0; i < radius.length; i++) {
      if (!loose[i] || falling[i]! < BOUNCE_FROM || pos[3 * i + 1]! > floor[i]! + radius[i]! + 1e-4) continue;
      prev[3 * i + 1] = pos[3 * i + 1]! - falling[i]! * LOOSE_BOUNCE * STEP;
    }
    if (f.steps >= calm) {
      const k = (settle - f.steps - 1) / (settle - calm);
      for (let i = 0; i < pos.length; i++) pos[i] = prev[i]! + (pos[i]! - prev[i]!) * k;
    }
    f.groups.forEach((g, k) => (f.energy[k] = spend(pos, prev, g, f.energy[k]!)));
  }
}

/**
 * The particles whose energy is kept in check together (`spend`). A whole body is one group. In pieces, each piece is
 * its own (so a piece landing never stops another in the air), and so is a Weapon that left the hand; a Sheathed one
 * goes with the piece it rides on.
 */
function groupsOf(severed: readonly Severed[], sheathed: boolean, weapon: WeaponTuning, count: number): number[][] {
  if (severed.length === 0) return [Array.from({ length: count }, (_, i) => i)];
  const { piece, pieces } = piecesOf(severed, STUMP);
  const groups = pieces.map((own) => [...own]);
  const blade = [BUTT, TIP, EDGE];
  if (sheathed) groups[piece.pelvis !== piece.chest && weapon.sheathe.slot === 'hip' ? piece.pelvis : piece.chest]!.push(...blade);
  else groups.push(blade);
  return groups;
}

/**
 * Keep a group of the fall's particles (`groupsOf`) from gaining energy. The constraints set the body right by moving
 * its particles, and Verlet keeps every such move as speed; when they fight each other (a knee flipped to the wrong
 * side, a limb jammed against the floor) the body would pick up speed from nowhere and tumble or rise off the ground.
 * So whenever the group has more energy than it has had before, it is slowed down to that. Returns its new least energy.
 */
function spend(pos: Float64Array, prev: Float64Array, group: readonly number[], most: number): number {
  let kinetic = 0;
  let potential = 0;
  for (const i of group) {
    const o = 3 * i;
    kinetic += 0.5 * ((pos[o]! - prev[o]!) ** 2 + (pos[o + 1]! - prev[o + 1]!) ** 2 + (pos[o + 2]! - prev[o + 2]!) ** 2) / (STEP * STEP);
    potential += GRAVITY * pos[o + 1]!;
  }
  if (kinetic + potential <= most) return kinetic + potential;
  const keep = kinetic > 0 ? Math.sqrt(Math.max(0, most - potential) / kinetic) : 0;
  for (const i of group) for (let c = 3 * i; c < 3 * i + 3; c++) prev[c] = pos[c]! - (pos[c]! - prev[c]!) * keep;
  return most;
}

/** The Skeleton and Weapon the particles at `pos` make up, with the stumps of its `severed` bones. */
function drawn(pos: Float64Array, weapon: WeaponTuning, severed: readonly Severed[]): RagdollPose {
  const at = (i: number): Vec3 => ({ x: pos[3 * i]!, y: pos[3 * i + 1]!, z: pos[3 * i + 2]! });
  const joints = {} as Record<JointName, Vec3>;
  JOINT_NAMES.forEach((n, i) => (joints[n] = at(i)));
  const butt = at(BUTT);
  const tip = at(TIP);
  const axis = norm({ x: tip.x - butt.x, y: tip.y - butt.y, z: tip.z - butt.z });
  const hilt = { x: butt.x + axis.x * weapon.gripLength, y: butt.y + axis.y * weapon.gripLength, z: butt.z + axis.z * weapon.gripLength };
  // The edge: from the axis out to the edge particle, square to the axis.
  const e = at(EDGE);
  const out = { x: e.x - (butt.x + tip.x) / 2, y: e.y - (butt.y + tip.y) / 2, z: e.z - (butt.z + tip.z) / 2 };
  const along = out.x * axis.x + out.y * axis.y + out.z * axis.z;
  const edge = norm({ x: out.x - axis.x * along, y: out.y - axis.y * along, z: out.z - axis.z * along });
  const blade = { hilt, tip, edge };
  return severed.length > 0 ? { joints, blade, stumps: severed.map((s, k) => ({ bone: s.bone, ends: [at(STUMP + 2 * k), at(STUMP + 2 * k + 1)] })) } : { joints, blade };
}
