/**
 * Body Sway: the weight a drawn body has on top of its Motions. The torso leans into a start and rocks back at a stop, tips into a strafe
 * or a turn, leaves its chest behind as the hips turn, breathes while it stands, guards or holds a Wind-up (which a heavy Weapon makes a
 * strain), and springs from a blow taken or Blocked. Drawn only, like the turning head (`headLook.ts`): the Simulation's Skeleton, and
 * so every Hit Zone and Blade Sweep, stays as it is, so the sway is kept to a few degrees and dies out in every committed Action.
 *
 * `BodySways` keeps each Fighter's springs from frame to frame, so it is not a function of the Tick: a replay may sway differently. Its
 * clock is the drawn Tick, not wall time, so it slows with slow-motion, stands still in a pause and for a Fighter frozen by Hit-stop
 * (the jolt of the blow comes out as it thaws), and is the same at any frame rate. A jump in Ticks (a scrub, a new Duel, a long frame)
 * settles it at once. `applySway` moves a pose: feet, bone lengths and, unless they are carried along, hands and Weapon stay as they are.
 */
import { clamp, wrapAngle } from '../math';
import { TICK_SECONDS, type Action, type BladeTransform, type FighterState, type JointName, type SimEvent, type SimState, type SkeletonPose, type Vec3 } from '../sim';
import { twoBoneIk } from '../sim/skeleton';
import { add, dot, length, scale, sub, vec3 } from '../sim/vec';
import { weaponByName, type SwayTuning, type TuningData } from '../tuning';

const DEG = Math.PI / 180;

/** How far a pose is swayed. */
export interface Sway {
  /** The torso tipped about the pelvis toward (x, z) in the world, by the vector's length (radians)... */
  readonly x: number;
  readonly z: number;
  /** ...the chest turned on the hips (radians, + as `facing` grows)... */
  readonly yaw: number;
  /** ...and the pelvis lowered (m, never raised, so no leg is pulled off the floor). */
  readonly drop: number;
}

/** The furthest it goes, whatever adds up: the tip and the turn (radians) and the drop (m, at the standard height). */
export const MAX_TILT = 9 * DEG;
export const MAX_YAW = 7 * DEG;
export const MAX_DROP = 0.035;
/** The share of the torso's tip the head goes along with: the neck keeps it the more upright. */
const HEAD_SHARE = 0.4;

// ---- The pose ----

/** `v` turned by `yaw` about the vertical, then tipped so that straight up leans toward (x, z), by its length. */
function turned(v: Vec3, x: number, z: number, yaw: number): Vec3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const vx = v.x * c + v.z * s;
  const vz = v.z * c - v.x * s;
  const angle = Math.hypot(x, z);
  if (angle < 1e-12) return vec3(vx, v.y, vz);
  const dx = x / angle;
  const dz = z / angle;
  // The part along the tip swings with the height; the part across it stays.
  const along = vx * dx + vz * dz;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const moved = along * ca + v.y * sa - along;
  return vec3(vx + dx * moved, v.y * ca - along * sa, vz + dz * moved);
}

const dist = (a: Vec3, b: Vec3): number => length(sub(a, b));

/**
 * A limb's middle joint with its ends moved to `root` and `end`, keeping both bones' lengths: bent the way it was, or, as it was
 * straighter than it was moved, `spare`'s way.
 */
function rebend(root0: Vec3, mid0: Vec3, end0: Vec3, root: Vec3, end: Vec3, spare: Vec3): Vec3 {
  const span = sub(end0, root0);
  const l2 = dot(span, span);
  const from = l2 < 1e-9 ? root0 : add(root0, scale(span, dot(sub(mid0, root0), span) / l2));
  const moved = dist(sub(root, root0), sub(end, end0));
  return twoBoneIk(root, end, dist(root0, mid0), dist(mid0, end0), add(sub(mid0, from), scale(spare, moved / 2)))[0];
}

/** How far (m) out of reach still counts as within it: rounding, and what is left after the hands have been brought within both arms' reach by turns. */
const SLACK = 1e-7;
/**
 * How much more or less bent an arm may get, as the change of the square root (√m) of how far short of its full length it is: its elbow then
 * swings by some 2 cm at most, however straight it was (a straight arm bends by leaps: 2 mm off its length swings its elbow out by 2 cm).
 */
const ELBOW_GIVE = 0.04;
const ZERO: Vec3 = vec3(0, 0, 0);

/** The largest of 0..1 that `fits`, which 0 does and all below one that does do. */
function most(fits: (k: number) => boolean): number {
  if (fits(1)) return 1;
  let low = 0;
  let high = 1;
  for (let n = 0; n < 12; n++) {
    const k = (low + high) / 2;
    if (fits(k)) low = k;
    else high = k;
  }
  return low;
}

const UPPER = ['chest', 'head', 'leftShoulder', 'rightShoulder'] as const;

/**
 * `pose` (its Weapon in its hands) swayed, the hands and Weapon carried along with the chest by `carry` (0..1), and as far as they need
 * where an arm would not reach or its elbow would leap otherwise (a two-handed Weapon's off arm is often at full stretch), but never further than
 * `give` (m). Where that is not enough, the body sways less. No sway gives the very same pose.
 */
export function applySway<P extends SkeletonPose>(pose: P, sway: Sway, facing: number, carry = 0, give = 0): P {
  if (sway.x === 0 && sway.z === 0 && sway.yaw === 0 && sway.drop === 0) return pose;
  const j = pose.joints;
  const at = (k: number) => {
    const pelvis = vec3(j.pelvis.x, j.pelvis.y - sway.drop * k, j.pelvis.z);
    const [x, z, yaw] = [sway.x * k, sway.z * k, sway.yaw * k];
    const chest = add(pelvis, turned(sub(j.chest, j.pelvis), x, z, yaw));
    const shoulder = (s: Vec3) => add(chest, turned(sub(s, j.chest), x, z, yaw));
    return { drop: sway.drop * k, pelvis, chest, head: add(chest, turned(sub(j.head, j.chest), x * HEAD_SHARE, z * HEAD_SHARE, 0)), leftShoulder: shoulder(j.leftShoulder), rightShoulder: shoulder(j.rightShoulder) };
  };
  type Body = ReturnType<typeof at>;
  const arm = (root: 'leftShoulder' | 'rightShoulder', mid: 'leftElbow' | 'rightElbow', end: 'leftHand' | 'rightHand') => {
    const reach = dist(j[root], j[mid]) + dist(j[mid], j[end]);
    const bent = Math.sqrt(Math.max(0, reach - dist(j[root], j[end])));
    return { root, end, near: reach - (bent + ELBOW_GIVE) ** 2, far: reach - Math.max(0, bent - ELBOW_GIVE) ** 2 };
  };
  const arms = [arm('leftShoulder', 'leftElbow', 'leftHand'), arm('rightShoulder', 'rightElbow', 'rightHand')] as const;
  /** How far the hands go along with body `b`: their share of the chest's way, then as far as keeps each arm about as bent as it was. */
  const hands = (b: Body): Vec3 => {
    let d = scale(sub(b.chest, j.chest), carry);
    if (give === 0) return ZERO;
    for (let n = 0; n < 6; n++) {
      const { root, end, near, far } = arms[n % 2]!;
      const short = sub(b[root], add(j[end], d));
      const l = length(short);
      if (l > 1e-9) d = add(d, scale(short, (l - clamp(l, near, far)) / l));
    }
    const l = length(d);
    return l > give ? scale(d, give / l) : d;
  };
  const lower = (p: Vec3, drop: number) => vec3(p.x, p.y - drop, p.z);
  /** Whether every leg still reaches (one drawn stretched to its full length may stay so), and every arm is about as bent as it was. */
  const fits = (b: Body): boolean => {
    const d = hands(b);
    return (
      arms.every((a) => {
        const l = dist(b[a.root], add(j[a.end], d));
        return l >= a.near - SLACK && l <= a.far + SLACK;
      }) &&
      dist(lower(j.leftHip, b.drop), j.leftAnkle) <= dist(j.leftHip, j.leftKnee) + dist(j.leftKnee, j.leftAnkle) + SLACK &&
      dist(lower(j.rightHip, b.drop), j.rightAnkle) <= dist(j.rightHip, j.rightKnee) + dist(j.rightKnee, j.rightAnkle) + SLACK
    );
  };
  const body = at(most((k) => fits(at(k))));
  const d = hands(body);
  const forward = vec3(Math.sin(facing), 0, Math.cos(facing));
  const joints: Record<JointName, Vec3> = { ...j, pelvis: body.pelvis, leftHand: add(j.leftHand, d), rightHand: add(j.rightHand, d), leftHip: lower(j.leftHip, body.drop), rightHip: lower(j.rightHip, body.drop) };
  for (const n of UPPER) joints[n] = body[n];
  const down = vec3(0, -1, 0);
  joints.leftElbow = rebend(j.leftShoulder, j.leftElbow, j.leftHand, joints.leftShoulder, joints.leftHand, down);
  joints.rightElbow = rebend(j.rightShoulder, j.rightElbow, j.rightHand, joints.rightShoulder, joints.rightHand, down);
  if (body.drop !== 0) {
    joints.leftKnee = rebend(j.leftHip, j.leftKnee, j.leftAnkle, joints.leftHip, j.leftAnkle, forward);
    joints.rightKnee = rebend(j.rightHip, j.rightKnee, j.rightAnkle, joints.rightHip, j.rightAnkle, forward);
  }
  const blade = (b: BladeTransform): BladeTransform => (d === ZERO ? b : { ...b, hilt: add(b.hilt, d), tip: add(b.tip, d) });
  return { ...pose, joints, blade: blade(pose.blade), ...(pose.offBlade && { offBlade: blade(pose.offBlade) }) };
}

// ---- The springs ----

/** A damped spring on the floor's two axes, and how quickly it swings (rad/s) and settles (1 = without swinging past). */
class Spring {
  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;
  constructor(
    private readonly rate: number,
    private readonly damping: number,
  ) {}

  /** Struck: a push that, from rest, swings it out by (x, z) at the most. */
  strike(x: number, z = 0): void {
    const d = this.damping;
    const k = this.rate / Math.exp((-d / Math.sqrt(1 - d * d)) * Math.acos(d));
    this.vx += x * k;
    this.vz += z * k;
  }

  settle(x = 0, z = 0): void {
    this.x = x;
    this.z = z;
    this.vx = this.vz = 0;
  }

  /** `dt` seconds on, pulled toward (x, z). Exact, so it is the same however the time is cut up. */
  step(dt: number, x = 0, z = 0): void {
    const a = this.rate * this.damping;
    const w = this.rate * Math.sqrt(1 - this.damping * this.damping);
    const fade = Math.exp(-a * dt);
    const c = Math.cos(w * dt);
    const s = Math.sin(w * dt) / w;
    const ox = this.x - x;
    const oz = this.z - z;
    this.x = x + fade * (ox * (c + a * s) + this.vx * s);
    this.z = z + fade * (oz * (c + a * s) + this.vz * s);
    this.vx = fade * (this.vx * (c - a * s) - ox * this.rate * this.rate * s);
    this.vz = fade * (this.vz * (c - a * s) - oz * this.rate * this.rate * s);
  }
}

/** Radians the torso swings, at the most, for each m/s its speed ahead changes, and sideways; and leans for good for each m/s it goes. */
const LEAN_KICK = 2.1 * DEG;
const BANK_KICK = 1.7 * DEG;
const LEAN_HOLD = 0.4 * DEG;
const BANK_HOLD = 1.1 * DEG;
/** Radians the chest is left behind, at the most, for each rad/s its turning changes, and for good for each rad/s it turns. */
const TRAIL_KICK = 0.4 * DEG;
const TRAIL_HOLD = 0.8 * DEG;
/** Seconds the speed and turning it feels take to catch up with the body's: a Tick's jitter (a Rollback's correction) hardly shows. */
const FEEL = 0.04;
/** Faster than this (m/s) is no walk, push or fall but a body put elsewhere (a respawn, a Rollback): not felt. */
const MAX_SPEED = 12;
/** Breath: how far it tips the torso (radians) and lowers the hips (m), and how fast (rad/s), at ease and on guard. */
const BREATH_TILT = 1.1 * DEG;
const BREATH_DROP = 0.007;
const EASY_BREATH = (2 * Math.PI) / 3.4;
const HARD_BREATH = (2 * Math.PI) / 2.3;
/** Breathing starts and stops this fast (1/s). */
const BREATH_EASE = 5;
/** The strain of holding up the heaviest Weapon: how far the torso trembles (radians). */
const STRAIN_TILT = 0.35 * DEG;
/** Seconds the whole sway takes to die out as a committed Action starts, and to come back after it. */
const FADE_OUT = 0.08;
const FADE_IN = 0.25;
/** The furthest the hands go along with the chest (m): where the Weapon is not about to strike, and holding a Wind-up (so little that a Release, which has them exactly in place, never shows it). */
const LOOSE_GIVE = 0.12;
const HELD_GIVE = 0.008;
/** Seconds the hands take to let go of the chest's sway, or go along with it. */
const CARRY_FADE = 0.12;
/** The longest step taken at once (s), and the jump in Ticks that settles it. */
const SUBSTEP = 1 / 240;
const MAX_TICK_JUMP = 6;

/** Whether the body moves as its Action has it and nothing else: striking, thrown about, or off the ground. */
export function stilled(f: FighterState): boolean {
  const a = f.action;
  if (f.death || f.benched || f.thrown || f.motion.wheel) return true;
  switch (a.kind) {
    case 'Idle':
    case 'Block':
    case 'Sheathe':
    case 'Draw':
    case 'Stagger':
      return false;
    case 'Attack':
    case 'Punch':
    case 'Throw':
      return a.phase === 'Release';
    default:
      return true;
  }
}

/** Whether its Weapon (or fist) is striking: its hands are then drawn exactly where the Simulation has them. */
const striking = (f: FighterState | undefined): boolean => f !== undefined && 'phase' in f.action && (f.action.phase === 'Release' || f.action.phase === 'Spin');

/** Whether its hands go along with the chest: only where the Weapon neither strikes nor is about to. */
const handsLoose = (a: Action): boolean => a.kind === 'Idle' || a.kind === 'Block' || a.kind === 'Stagger' || (a.kind === 'Attack' && a.phase === 'Recovery');

/** How heavy (0..1) `f`'s Weapon is to hold up, from how hard it hits a Block. */
const heft = (f: FighterState, tuning: TuningData): number => clamp((weaponByName(tuning, f.weapon).blockImpact.dealt - 1) / 0.8, 0, 1);

const toward = (v: number, to: number, most: number): number => (v < to ? Math.min(to, v + most) : Math.max(to, v - most));
/** `v` held softly within `max`. */
const soft = (v: number, max: number): number => max * Math.tanh(v / max);

/** A blow's knock on a torso: the way it goes (radians, world x and z) and how far the hips give (m). */
export interface Jolt {
  readonly x: number;
  readonly z: number;
  readonly drop: number;
}

/** One Fighter's sway. */
export class BodySway {
  private readonly lean = new Spring(9, 0.5);
  private readonly bank = new Spring(9, 0.5);
  private readonly trail = new Spring(11, 0.55);
  private readonly knock = new Spring(16, 0.35);
  private readonly give = new Spring(16, 0.6);
  private tick: number | undefined;
  /** The body's speed (m/s, world) and turning (rad/s) as it feels them, and as last read. */
  private felt = { x: 0, z: 0, yaw: 0 };
  private read = { x: 0, z: 0, yaw: 0 };
  private next = this.read;
  private facing = 0;
  /** Breath's and strain's strength (0..1), and where they are in their cycles. */
  private breath = 0;
  private strain = 0;
  private breathPhase: number;
  private strainClock = 0;
  /** How much of the sway shows, how much the hands go along (0..1), and how far into a Wind-up's little give they are (0..1). */
  private shown = 0;
  private loose = 0;
  private drawn = 0;
  private height = 1;

  /** `phase`: where its breath starts (radians), so a line of Fighters does not breathe as one. */
  constructor(phase = 0) {
    this.breathPhase = phase;
  }

  /** Forget everything: the next frame starts it settled. */
  reset(): void {
    this.tick = undefined;
  }

  strike(j: Jolt): void {
    this.knock.strike(j.x, j.z);
    this.give.strike(j.drop);
  }

  /** On to Tick `tick` (fractional), between the states `from` (of Tick `at`) and `to` (`ticks` later) of the same Fighter. */
  step(from: FighterState, to: FighterState, at: number, ticks: number, tick: number, tuning: TuningData): void {
    const passed = this.tick === undefined ? Infinity : tick - this.tick;
    this.tick = tick;
    this.facing = to.facing;
    this.height = to.size?.height ?? 1;
    // Frozen by Hit-stop: it neither moves nor feels its body stopped.
    const frozen = to.hitStop !== undefined;
    if (ticks > 0 && !frozen) {
      const s = ticks * TICK_SECONDS;
      const v = { x: (to.position.x - from.position.x) / s, z: (to.position.z - from.position.z) / s, yaw: wrapAngle(to.facing - from.facing) / s };
      if (Math.hypot(v.x, v.z) <= MAX_SPEED) this.next = v;
    }
    const still = stilled(to);
    const held = to.action.kind === 'Attack' && to.action.phase === 'Wind-up' && ticks > 0 && to.motion.tick === from.motion.tick;
    const breath = to.action.kind === 'Idle' || to.action.kind === 'Block' || held ? 1 : 0;
    const strain = held ? heft(to, tuning) : 0;
    const loose = handsLoose(to.action) ? 1 : 0;
    const drawn = to.action.kind === 'Attack' && to.action.phase === 'Wind-up' ? 1 : 0;
    if (!(Math.abs(passed) <= MAX_TICK_JUMP)) {
      this.felt = this.read = this.next;
      this.lean.settle(...this.held(LEAN_HOLD, true));
      this.bank.settle(...this.held(BANK_HOLD, false));
      this.trail.settle(-this.felt.yaw * TRAIL_HOLD);
      this.knock.settle();
      this.give.settle();
      this.breath = breath;
      this.strain = strain;
      this.shown = still ? 0 : 1;
      this.loose = loose;
      this.drawn = drawn;
      return;
    }
    // (A drawn Tick a little behind the last one, as an online clock is corrected, just waits.)
    if (passed <= 0 || frozen) return;
    const seconds = passed * TICK_SECONDS;
    const steps = Math.ceil(seconds / SUBSTEP - 1e-9);
    // It moves as it did last frame until Tick `from`, and on from there as it does to `to`.
    const before = Math.round(steps * clamp((passed - (tick - at)) / passed, 0, 1));
    const dt = seconds / steps;
    const feel = 1 - Math.exp(-dt / FEEL);
    for (let k = 0; k < steps; k++) {
      if (k === before) this.read = this.next;
      const d = { x: (this.read.x - this.felt.x) * feel, z: (this.read.z - this.felt.z) * feel, yaw: (this.read.yaw - this.felt.yaw) * feel };
      this.felt = { x: this.felt.x + d.x, z: this.felt.z + d.z, yaw: this.felt.yaw + d.yaw };
      const [sin, cos] = [Math.sin(this.facing), Math.cos(this.facing)];
      const ahead = d.x * sin + d.z * cos;
      this.lean.strike(ahead * sin * LEAN_KICK, ahead * cos * LEAN_KICK);
      this.bank.strike((d.x - ahead * sin) * BANK_KICK, (d.z - ahead * cos) * BANK_KICK);
      this.trail.strike(-d.yaw * TRAIL_KICK);
      this.lean.step(dt, ...this.held(LEAN_HOLD, true));
      this.bank.step(dt, ...this.held(BANK_HOLD, false));
      this.trail.step(dt, -this.felt.yaw * TRAIL_HOLD);
      this.knock.step(dt);
      this.give.step(dt);
    }
    this.read = this.next;
    const ease = 1 - Math.exp(-BREATH_EASE * seconds);
    this.breath += (breath - this.breath) * ease;
    this.strain += (strain - this.strain) * ease;
    this.breathPhase += seconds * (to.action.kind === 'Idle' ? EASY_BREATH : HARD_BREATH);
    this.strainClock += seconds;
    this.shown = toward(this.shown, still ? 0 : 1, seconds / (still ? FADE_OUT : FADE_IN));
    this.loose = toward(this.loose, loose, seconds / CARRY_FADE);
    this.drawn = toward(this.drawn, drawn, seconds / CARRY_FADE);
  }

  /** The lean the felt speed holds the torso in: along its facing, or across it. */
  private held(by: number, along: boolean): [number, number] {
    const [sin, cos] = [Math.sin(this.facing), Math.cos(this.facing)];
    const ahead = this.felt.x * sin + this.felt.z * cos;
    return along ? [ahead * sin * by, ahead * cos * by] : [(this.felt.x - ahead * sin) * by, (this.felt.z - ahead * cos) * by];
  }

  /** The sway to draw now, at `s`'s strengths. */
  sway(s: SwayTuning): Sway {
    const k = s.strength * this.shown;
    if (k === 0) return NO_SWAY;
    const t = 2 * Math.PI * this.strainClock;
    const tip =
      this.breath * s.breath * BREATH_TILT * Math.sin(this.breathPhase) + this.strain * s.strain * STRAIN_TILT * (0.6 * Math.sin(t * 3.3) + 0.4 * Math.sin(t * 5.1 + 1));
    const x = this.lean.x * s.lean + this.bank.x * s.bank + this.knock.x * s.jolt + tip * Math.sin(this.facing);
    const z = this.lean.z * s.lean + this.bank.z * s.bank + this.knock.z * s.jolt + tip * Math.cos(this.facing);
    const angle = Math.hypot(x, z) * k;
    const held = angle < 1e-9 ? 0 : (soft(angle, MAX_TILT) / angle) * k;
    const drop = Math.max(0, this.give.x * s.jolt + (this.breath * s.breath * BREATH_DROP * (1 - Math.cos(this.breathPhase))) / 2);
    return { x: x * held, z: z * held, yaw: soft(this.trail.x * s.trail * k, MAX_YAW), drop: soft(drop * k, MAX_DROP) * this.height };
  }

  /** `pose` as it sways now (its Weapon still in its hands: a Sheathed one goes to its slot after). `struck` (it strikes): its hands stay exactly where they are. */
  apply<P extends SkeletonPose>(pose: P, s: SwayTuning, struck = false): P {
    const give = struck ? 0 : (LOOSE_GIVE * this.loose + HELD_GIVE * this.drawn) * this.height;
    return applySway(pose, this.sway(s), this.facing, struck ? 0 : s.carry * this.loose, give);
  }
}

const NO_SWAY: Sway = Object.freeze({ x: 0, z: 0, yaw: 0, drop: 0 });

// ---- The blows ----

/** The push on a floor from one Fighter to another, as a unit vector (`kickPush`). */
type Push = (from: number, to: number) => { readonly x: number; readonly z: number };

/** How far each kind of blow swings the torso at the most (radians) and lets the hips give (m). */
const JOLT = {
  hit: [5.5, 0.01],
  heavy: [8, 0.02],
  light: [3, 0.006],
  block: [4.5, 0.02],
  heavyBlock: [6, 0.028],
  broken: [7, 0.03],
  blocked: [4, 0],
} as const;

/** What one Tick's events knock each Fighter by, in event order. Pure. */
export function joltsOf(events: readonly SimEvent[], push: Push): { readonly fighter: number; readonly jolt: Jolt }[] {
  const out: { fighter: number; jolt: Jolt }[] = [];
  const knock = (fighter: number, kind: keyof typeof JOLT, way: { readonly x: number; readonly z: number }) => {
    const [degrees, drop] = JOLT[kind];
    out.push({ fighter, jolt: { x: way.x * degrees * DEG, z: way.z * degrees * DEG, drop } });
  };
  /** The way the blade or dagger went, or away from whoever struck. */
  const along = (travel: Vec3 | undefined, from: number, to: number) => {
    const l = travel ? Math.hypot(travel.x, travel.z) : 0;
    return travel && l > 1e-6 ? { x: travel.x / l, z: travel.z / l } : push(from, to);
  };
  for (const e of events) {
    if (e.type === 'Hit') {
      if (e.absorbed) knock(e.defender, 'light', along(e.travel, e.attacker, e.defender));
      else if (e.damage > 0) knock(e.defender, e.heavy ? 'heavy' : 'hit', along(e.travel, e.attacker, e.defender));
    } else if (e.type === 'DaggerHit') {
      if (e.damage > 0) knock(e.defender, 'light', along(e.travel, e.thrower, e.defender));
    } else if (e.type === 'PunchLanded') {
      if (e.damage > 0) knock(e.defender, 'light', push(e.attacker, e.defender));
    } else if (e.type === 'KickLanded') {
      if (e.outcome !== 'Knockdown') knock(e.defender, 'hit', push(e.attacker, e.defender));
    } else if (e.type === 'Block') {
      knock(e.defender, e.broken ? 'broken' : e.heavy ? 'heavyBlock' : 'block', push(e.attacker, e.defender));
      if (!e.whirlwind) knock(e.attacker, 'blocked', push(e.defender, e.attacker));
    }
  }
  return out;
}

/**
 * Every Fighter's sway. A loop calls `onTick` for each new Tick's events (through `ImpactEffects`, which lets each Tick through once, so
 * a Rollback's re-simulation does not jolt twice), `step` before each draw, and `apply` on each pose drawn.
 */
export class BodySways {
  private readonly sways: (BodySway | undefined)[] = [];

  private of(i: number): BodySway {
    // (The golden angle, so no two near each other breathe together.)
    return (this.sways[i] ??= new BodySway(i * 2.4));
  }

  /** Forget every sway (a new Match, a jump). */
  reset(): void {
    this.sways.length = 0;
  }

  onTick(events: readonly SimEvent[], push: Push): void {
    for (const { fighter, jolt } of joltsOf(events, push)) this.of(fighter).strike(jolt);
  }

  /** On to the frame a share `alpha` of the way from Tick `from` to Tick `to`. */
  step(from: SimState, to: SimState, alpha: number, tuning: TuningData): void {
    const ticks = to.tick - from.tick;
    to.fighters.forEach((f, i) => {
      if (f.death || f.benched) this.sways[i]?.reset();
      else this.of(i).step(from.fighters[i] ?? f, f, from.tick, ticks, from.tick + ticks * alpha, tuning);
    });
  }

  /** Fighter `i`'s pose between those Ticks, swayed at `s`'s strengths. */
  apply<P extends SkeletonPose>(i: number, from: SimState, to: SimState, pose: P, s: SwayTuning): P {
    if (s.strength === 0) return pose;
    return this.of(i).apply(pose, s, striking(from.fighters[i]) || striking(to.fighters[i]));
  }
}
