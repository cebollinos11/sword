/**
 * A Fighter's head turning slowly toward the enemy it faces, as drawn only: the Simulation's head (and its Hit Zone) stays where the
 * Skeleton has it. The turn is kept from the chest's own forward, eased from frame to frame, and let go while the body
 * is `committed` (kicking, hurt, thrown about): the head then goes with the torso, and settles back on the enemy after. Through a swing
 * and the recoil off a Block it stays on the enemy, however far the torso has turned into the blow.
 *
 * Holding state, it is not a function of the Tick (as `FlailSwing` is not). A jump in Ticks (scrubbing, a new Duel) or in wall time
 * (a hidden tab) puts the head where it would have settled.
 */
import * as THREE from 'three';
import { inDuel, wallHit, type FighterState, type JointName, type SimState, type Vec3 } from '../sim';
import type { ArenaGeometry } from '../tuning';
import { angleBetween, clamp } from '../math';
import { firstPersonBlocked } from './firstPerson';

/** How far (radians) the head is turned from the chest's forward: `yaw` toward its left, `pitch` up. */
export interface HeadTurn {
  readonly yaw: number;
  readonly pitch: number;
}

type Joints = Readonly<Record<JointName, Vec3>>;

const DEG = Math.PI / 180;
/** The furthest a neck turns, to the side and up or down. */
export const MAX_HEAD_YAW = 65 * DEG;
export const MAX_HEAD_PITCH = 20 * DEG;
/** How fast it settles on where it looks (1/s): most of the way there in about half a second. */
export const HEAD_TURN_RATE = 4;
/** How fast (1/s) it lets go, back in line with the chest, once its body is `committed`. */
export const HEAD_RELEASE_RATE = 14;
/** How fast (1/s) it snaps round to look back over its shoulder in a Rear Stab. */
export const HEAD_GLANCE_RATE = 20;
/** How fast (1/s) it makes up for the torso turning under it through a swing, and held turned where a Block stopped it. */
export const HEAD_SWING_RATE = 30;
/** An enemy within this far (m) and this angle either side of its facing is one it looks at. */
export const LOOK_RANGE = 12;
export const LOOK_CONE = 75 * DEG;
/** A frame longer than this (s), or a jump of more Ticks than `MAX_TICK_JUMP`, settles the head at once. */
const MAX_FRAME = 0.25;
const MAX_TICK_JUMP = 6;

const AHEAD: HeadTurn = { yaw: 0, pitch: 0 };

/** Whether `f` is making a Rear Stab. */
const rearStabs = (f: FighterState): boolean => f.action.kind === 'Attack' && f.action.rear === true;

/**
 * Whether its body carries its head along, so it looks at no one: fallen or thrown about (a Knockdown, a whole Whirlwind, a flip), reeling
 * from a blow (a Stagger, but not one from its own blow being met: `met`), or striking without a swing (the Release of a Kick, a Punch or a Throw). It looks all
 * through an Attack; a Rear Stab looks back at whom it stabs, and faces front again in its Recovery.
 */
export function committed(f: FighterState): boolean {
  const a = f.action;
  if (rearStabs(f)) return 'phase' in a && a.phase === 'Recovery';
  return firstPersonBlocked(f) || (a.kind === 'Stagger' && !met(f)) || ('phase' in a && a.phase === 'Release' && a.kind !== 'Attack');
}

/** Whether it recoils from its own blow being Blocked or Chambered: its torso is held turned into the swing, but nothing struck it. */
const met = ({ action: a }: FighterState): boolean => a.kind === 'Stagger' && (a.cause === 'Blocked' || a.cause === 'Chambered');

/**
 * The enemy Fighter `i` looks at (its index), or -1: the nearest one standing that it faces (or, making a Rear Stab, has behind it) and no Wall hides. None while it is
 * `committed`, or while its Warband has not spotted the party.
 */
export function lookTarget(state: Pick<SimState, 'fighters'>, i: number, heads: readonly (Vec3 | undefined)[], arena: ArenaGeometry): number {
  const f = state.fighters[i];
  const eye = heads[i];
  if (!f || !eye || committed(f) || f.soldier?.role === 'Unaware') return -1;
  const facing = rearStabs(f) ? f.facing + Math.PI : f.facing;
  let best = -1;
  let nearest = LOOK_RANGE;
  state.fighters.forEach((o: FighterState, j) => {
    const head = heads[j];
    if (o.team === f.team || !head || !inDuel(o)) return;
    const dx = o.position.x - f.position.x;
    const dz = o.position.z - f.position.z;
    const far = Math.hypot(dx, dz);
    if (far >= nearest || far < 1e-6 || angleBetween(Math.atan2(dx, dz), facing) > LOOK_CONE || wallHit(eye, head, arena)) return;
    best = j;
    nearest = far;
  });
  return best;
}

const left = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();
const to = new THREE.Vector3();
const pitched = new THREE.Quaternion();

/** The chest's axes for the head to turn in, into `left`, `up` (along the neck) and `forward`. */
function neckAxes(j: Joints): void {
  up.set(j.head.x - j.chest.x, j.head.y - j.chest.y, j.head.z - j.chest.z).normalize();
  left.set(j.leftShoulder.x - j.rightShoulder.x, j.leftShoulder.y - j.rightShoulder.y, j.leftShoulder.z - j.rightShoulder.z);
  left.addScaledVector(up, -left.dot(up)).normalize();
  forward.crossVectors(left, up);
}

/** The turn that has the head of a body posed as `j` look at `at`, as far as its neck goes; `overRight`: always over its right shoulder (a Rear Stab's, the way its body turns). */
export function turnToward(j: Joints, at: Vec3, overRight = false): HeadTurn {
  neckAxes(j);
  to.set(at.x - j.head.x, at.y - j.head.y, at.z - j.head.z);
  if (to.lengthSq() < 1e-9) return AHEAD;
  to.normalize();
  const yaw = Math.atan2(to.dot(left), to.dot(forward));
  return {
    yaw: clamp(overRight && yaw > 0 ? yaw - 2 * Math.PI : yaw, -MAX_HEAD_YAW, MAX_HEAD_YAW),
    pitch: clamp(Math.asin(clamp(to.dot(up), -1, 1)), -MAX_HEAD_PITCH, MAX_HEAD_PITCH),
  };
}

/** `turn` as a rotation in the world, for the head of a body posed as `j`. Writes `out`. */
export function headRotation(j: Joints, turn: HeadTurn, out: THREE.Quaternion): THREE.Quaternion {
  neckAxes(j);
  // Tipped about its left (a positive turn tips the face down), then turned about the neck.
  return out.setFromAxisAngle(up, turn.yaw).multiply(pitched.setFromAxisAngle(left, -turn.pitch));
}

/** One Fighter's head. */
export class HeadLook {
  private turn: HeadTurn | undefined;
  private tick = 0;

  /** Forget the turn: the next frame starts it straight ahead. */
  reset(): void {
    this.turn = undefined;
  }

  /** The turn to draw this frame, `seconds` of Duel time after the last, at Tick `tick` (fractional), looking at `at` (absent: straight ahead; `overRight`: see `turnToward`), at `rate`. */
  step(joints: Joints, at: Vec3 | undefined, seconds: number, tick: number, rate = HEAD_TURN_RATE, overRight = false): HeadTurn {
    const wanted = at ? turnToward(joints, at, overRight) : AHEAD;
    const jumped = Math.abs(tick - this.tick) > MAX_TICK_JUMP || seconds > MAX_FRAME || seconds < 0;
    this.tick = tick;
    if (!this.turn) this.turn = AHEAD;
    else if (jumped) this.turn = wanted;
    else {
      const k = 1 - Math.exp(-rate * seconds);
      this.turn = { yaw: this.turn.yaw + (wanted.yaw - this.turn.yaw) * k, pitch: this.turn.pitch + (wanted.pitch - this.turn.pitch) * k };
    }
    return this.turn;
  }
}

/** How fast `f`'s head goes where it looks. */
function lookRate(f: FighterState): number {
  if (committed(f)) return HEAD_RELEASE_RATE;
  if (rearStabs(f)) return HEAD_GLANCE_RATE;
  return met(f) || (f.action.kind === 'Attack' && f.action.phase === 'Release') ? HEAD_SWING_RATE : HEAD_TURN_RATE;
}

/** Every Fighter's head: the turns to draw this frame, by Fighter, for the `poses` drawn (absent: not drawn). */
export class HeadLooks {
  private readonly looks: (HeadLook | undefined)[] = [];

  /** Forget every turn (a new Match). */
  reset(): void {
    this.looks.length = 0;
  }

  step(state: Pick<SimState, 'fighters'>, poses: readonly ({ readonly joints: Joints } | undefined)[], arena: ArenaGeometry, seconds: number, tick: number): (HeadTurn | undefined)[] {
    const heads = poses.map((p) => p?.joints.head);
    return poses.map((pose, i) => {
      if (!pose) {
        this.looks[i]?.reset();
        return undefined;
      }
      const target = lookTarget(state, i, heads, arena);
      return (this.looks[i] ??= new HeadLook()).step(pose.joints, target < 0 ? undefined : heads[target], seconds, tick, lookRate(state.fighters[i]!), rearStabs(state.fighters[i]!));
    });
  }
}
