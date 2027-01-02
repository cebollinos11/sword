/**
 * What sticks where it lands and goes off a while later (docs/plans/explosive-ace.md): a Throwable whose `blast` has a `fuse`. It lodges in the body it Hits, in the shield
 * that Blocks it, or in a Wall or the floor (`SimState.lodged`), goes wherever that body goes, and `fuse` Ticks later blows up there (`resolveBlasts`). One in a shield goes
 * off at once if its bearer puts the shield away, takes up another Weapon or is Disarmed. Pure functions of the state.
 */
import * as DMath from '../detMath';
import { hasShield, sizedTuning, throwableTuning, type ArenaGeometry, type TuningData } from '../tuning';
import type { Battlefield } from './battlefield';
import type { CrowdState } from './crowd';
import { kindOf, openWay } from './dagger';
import { soldierCylinder, strikable } from './daggerCrowd';
import { fighterPose } from './pose';
import { shieldFrame, type ShieldFrame } from './shield';
import type { JointName } from './skeleton';
import type { DaggerState, FighterState, LodgedOn, LodgedState } from './state';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from './vec';

type Joints = Readonly<Record<JointName, Vec3>>;

/** What a card may lodge in: it goes along with the nearest of these. */
const LODGES_AT: readonly JointName[] = ['pelvis', 'chest', 'head', 'leftHip', 'leftKnee', 'leftAnkle', 'rightHip', 'rightKnee', 'rightAnkle'];
/** ...no further (m) than this from it, so it sits in the body wherever along a limb's reach it struck. */
const LODGES_WITHIN = 0.24;

/** `v` turned from the world into the frame of one facing `facing` (x to its right, z ahead), and back. */
const inward = (v: Vec3, facing: number): Vec3 => ((c, s) => ({ x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c }))(DMath.cos(facing), DMath.sin(facing));
const outward = (v: Vec3, facing: number): Vec3 => ((c, s) => ({ x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }))(DMath.cos(facing), DMath.sin(facing));

/** How many Ticks after it lodged one of `kind` blows up; undefined for a kind that does not lodge. */
export const fuseOf = (kind: string | undefined, tuning: Pick<TuningData, 'throwables' | 'dagger'>): number | undefined => (kind !== undefined && Object.hasOwn(tuning.throwables, kind) ? throwableTuning(tuning, kind).blast?.fuse : undefined);

/** The shield of `f`, of its size, on `joints`; undefined without one. */
function shieldOn(f: Pick<FighterState, 'size' | 'weapon'>, joints: Joints, tuning: TuningData): ShieldFrame | undefined {
  const shield = hasShield(sizedTuning(tuning, f.size), f.weapon);
  return shield && shieldFrame(joints, shield);
}

/** `d`, which Hit Fighter `i` (`f`) at `point`, or was Blocked there by its `shield`, lodged in it on Tick `tick`. */
export function lodgeInFighter(d: DaggerState, i: number, f: FighterState, point: Vec3, shield: boolean, tick: number, tuning: TuningData): LodgedState {
  const { joints } = fighterPose(f, tuning);
  const at = { ...d, position: point };
  const bound = f.soldier && { soldier: f.soldier.index };
  const frame = shield ? shieldOn(f, joints, tuning) : undefined;
  if (frame) {
    // On its face, where it met it, well within the rim.
    const off = sub(point, frame.centre);
    const [u, s] = [dot(off, frame.up), dot(off, normalize(cross(frame.normal, frame.up)))];
    const k = Math.min(1, (frame.radius * 0.6) / Math.max(1e-6, DMath.hypot(u, s)));
    const on: LodgedOn = { fighter: i, ...bound, shield: f.weapon, offset: { x: s * k, y: u * k, z: frame.thickness / 2 } };
    return { dagger: { ...at, position: placeOn(on, f, joints, tuning) }, since: tick, on };
  }
  const near = (j: JointName) => length(sub(point, joints[j]));
  const joint = LODGES_AT.reduce((a, b) => (near(b) < near(a) ? b : a));
  const off = sub(point, joints[joint]);
  const on: LodgedOn = { fighter: i, ...bound, joint, offset: inward(scale(off, Math.min(1, LODGES_WITHIN / Math.max(1e-6, length(off)))), f.facing) };
  return { dagger: { ...at, position: placeOn(on, f, joints, tuning) }, since: tick, on };
}

/** Where what is lodged `on` Fighter `f` is, by its `joints` (the Simulation's, or as they are drawn). */
export function placeOn(on: LodgedOn, f: Pick<FighterState, 'position' | 'y' | 'facing' | 'size' | 'weapon'>, joints: Joints, tuning: TuningData): Vec3 {
  const { offset } = on;
  if (on.shield !== undefined) {
    const frame = shieldOn(f, joints, tuning);
    if (frame) return add(add(frame.centre, scale(normalize(cross(frame.normal, frame.up)), offset.x)), add(scale(frame.up, offset.y), scale(frame.normal, offset.z)));
  }
  return add(on.joint ? joints[on.joint] : { x: f.position.x, y: f.y, z: f.position.z }, on.joint ? outward(offset, f.facing) : offset);
}

/** Whether the shield what is lodged sits in is no longer on `f`'s arm, or is on its way off it. */
const shieldGone = (on: LodgedOn, f: FighterState): boolean => on.shield !== undefined && (f.sheathed || f.lost !== undefined || f.weapon !== on.shield || f.action.kind === 'Sheathe');

/**
 * What is lodged, a Tick on: each moved along with the body it is in, and those whose time is up, or whose shield is put away, apart (`off`), to blow up now. One in a Soldier
 * goes with it from the Crowd to its Fighter and back; one whose bearer is gone stays where it last was.
 */
export function stepLodged(lodged: readonly LodgedState[], fighters: readonly FighterState[], crowd: CrowdState | undefined, field: Battlefield | undefined, arena: ArenaGeometry, tick: number, tuning: TuningData): { lodged: LodgedState[]; off: DaggerState[] } {
  const still: LodgedState[] = [];
  const off: DaggerState[] = [];
  for (const l of lodged) {
    const moved = follow(l, fighters, crowd, field, tuning);
    const bearer = moved.on?.fighter === undefined ? undefined : fighters[moved.on.fighter];
    if (moved.on && bearer && shieldGone(moved.on, bearer)) off.push(l.dagger);
    else if (tick - l.since >= (fuseOf(l.dagger.kind, tuning) ?? 0)) {
      // In a body pressed to a Wall it may stand out on the far side of it: it goes off on the body's.
      const { position: p } = moved.dagger;
      const axis = bearer && { x: bearer.position.x, y: p.y, z: bearer.position.z };
      off.push(axis && !openWay(axis, p, arena, tuning) ? { ...moved.dagger, position: axis } : moved.dagger);
    } else still.push(moved);
  }
  return { lodged: still, off };
}

function follow(l: LodgedState, fighters: readonly FighterState[], crowd: CrowdState | undefined, field: Battlefield | undefined, tuning: TuningData): LodgedState {
  const { on, dagger } = l;
  if (!on) return l;
  const { soldier } = on;
  // (A Soldier's Fighter may give up its slot, or come by one.)
  const i = soldier === undefined ? on.fighter! : fighters.findIndex((f) => f.soldier?.index === soldier);
  const f = fighters[i];
  if (f && !f.benched) {
    if (on.fighter === i) return { ...l, dagger: { ...dagger, position: placeOn(on, f, fighterPose(f, tuning).joints, tuning) } };
    return { ...l, on: { fighter: i, soldier: soldier!, offset: sub(dagger.position, { x: f.position.x, y: f.y, z: f.position.z }) } };
  }
  if (soldier !== undefined && crowd && field && strikable(crowd, soldier)) {
    const feet = soldierCylinder(crowd, soldier, field, tuning);
    if (on.fighter === undefined) return { ...l, dagger: { ...dagger, position: add(feet, on.offset) } };
    return { ...l, on: { soldier, offset: sub(dagger.position, { x: feet.x, y: feet.y, z: feet.z }) } };
  }
  return { dagger, since: l.since };
}

/** `d`, which Hit Soldier `soldier` still in the Crowd at `point`, lodged in it on Tick `tick`. */
export function lodgeInSoldier(d: DaggerState, soldier: number, crowd: CrowdState, field: Battlefield, point: Vec3, tick: number, tuning: TuningData): LodgedState {
  const feet = soldierCylinder(crowd, soldier, field, tuning);
  return { dagger: { ...d, position: point }, since: tick, on: { soldier, offset: sub(point, { x: feet.x, y: feet.y, z: feet.z }) } };
}

/** `d`, which struck a Wall or the floor and stops at `at`, just off it, lodged there on Tick `tick`, leaning in along `into` (unit) by at least half a right angle. */
export function lodgeInGround(d: DaggerState, at: Vec3, into: Vec3, tick: number, tuning: TuningData): LodgedState {
  const way = normalize(add(normalize(d.velocity), into), into);
  return { dagger: { ...d, position: at, velocity: scale(way, kindOf(d, tuning).speed) }, since: tick };
}

/** The countdown's beats: with more than `over` Ticks left, one every `every`. They quicken as it runs out. */
const BEATS = [
  { over: 60, every: 30 },
  { over: 24, every: 12 },
  { over: 0, every: 6 },
] as const;

/** How many Ticks ago its countdown last beat, `left` Ticks from going off (it need not be whole): 0 on a beat. It beeps and flashes by it. */
export function sinceBeat(left: number): number {
  const { over, every } = BEATS.find((b) => left > b.over) ?? BEATS[BEATS.length - 1]!;
  return (every - ((left - over) % every)) % every;
}
