/**
 * A thrown Throwable in flight (ADR 0008; every kind flies alike, by its own numbers: docs/plans/throwables.md): launched from the thrower's left hand, it flies an arc under gravity, one
 * semi-implicit Euler step per Tick, turning a little toward an enemy ahead of it (Homing), bounces off a Wall or a Walk Surface its kind's `bounces` times and stops at
 * the next one or after its kind's `maxTicks`. Pure functions of
 * their inputs, so both peers (and a Rollback re-simulation) see the same dagger.
 */
import * as DMath from '../detMath';
import { pow } from '../math';
import { wallHit } from './ground';
import { groundCrossing } from './groundCrossing';
import { projectileTuning, sizedTuning, throwableTuning, type ArenaGeometry, type CastShots, type ProjectileTuning, type TuningData } from '../tuning';
import { TICK_SECONDS } from './constants';
import type { Emit } from './events';
import { fighterPose } from './pose';
import { castOf, castTimings } from './actions/cast';
import { canBeStruck } from './duel';
import type { DaggerState, FighterState } from './state';
import { hookCharge } from './hook';
import { flyWave } from './wave';
import { add, dot, length, normalize, scale, sub, type Vec3 } from './vec';

/** A dagger's path samples are at most this far apart (m), so a thin Wall or a Walk Surface edge is never stepped over. */
const SAMPLE_SPACING = 0.1;

const DEG = Math.PI / 180;

/** A dagger's path this Tick, from where it was to where it got to (the point it stopped at, if it did). */
export interface DaggerSweep {
  readonly from: Vec3;
  readonly to: Vec3;
  /** True when the dagger stops here (stuck in a Wall or Walk Surface, or out of Ticks), so it is not in the survivors. */
  readonly ended: boolean;
  /** The dagger as it was when this Tick began. */
  readonly dagger: DaggerState;
  /** A wave's (`wave.ts`): the way of each of its lines, all alongside `from`→`to`. Absent for what flies as a point. */
  readonly lines?: readonly SweptLine[];
  /** Where one with a `blast` that met a Wall or a Walk Surface blows up: just off it. */
  readonly bursts?: Vec3;
  /** Where one that sticks and goes off later (`blast.fuse`) met a Wall or a Walk Surface: just off it, and the way into it (unit). */
  readonly lodges?: { readonly at: Vec3; readonly into: Vec3 };
}

/** The way one line of a sweep covered. */
export type SweptLine = Pick<DaggerSweep, 'from' | 'to'>;

/** Every way `sweep` cuts along: a point's one, or each of a wave's. */
export const sweptLines = (sweep: DaggerSweep): readonly SweptLine[] => sweep.lines ?? [sweep];

/** The Tuning Data of a thrown one's kind: a Throwable's, or a `projectiles` one's. */
export const kindOf = (d: Pick<DaggerState, 'kind'>, tuning: TuningData): ProjectileTuning => projectileTuning(tuning, d.kind);

/**
 * The Throwable Fighter `index` throws now, on Tick `tick`, of its own kind, from its solved left hand. A Throw with a `sight` (a Player's)
 * flies on the arc that lands on what that sight meets (`sightTarget`), so it goes where the crosshair is; one without (an AI's) flies along
 * the Fighter's `facing` and `pitch` plus its kind's `loft`. The thrower's own velocity is not added.
 */
export function launchDagger(
  f: FighterState,
  index: number,
  tick: number,
  tuning: TuningData,
  fighters: readonly FighterState[] = [],
  arena?: ArenaGeometry,
  soldiers: () => readonly SightBody[] = () => [],
): DaggerState {
  return {
    ...(f.throwable === undefined ? {} : { kind: f.throwable }),
    owner: index,
    team: f.team,
    thrownAt: tick,
    ...leaving(f, index, throwableTuning(tuning, f.throwable), tuning, fighters, arena, soldiers),
    ticks: 0,
    ...(hookCharge(f, tuning) >= 1 && { unblockable: true as const }),
  };
}

/** Where one of `kind` leaves Fighter `index`'s off hand, and how fast: at its Action's `sight`, or along its facing and pitch (see `launchDagger`). */
function leaving(f: FighterState, index: number, kind: ProjectileTuning, tuning: TuningData, fighters: readonly FighterState[], arena: ArenaGeometry | undefined, soldiers: () => readonly SightBody[]): Pick<DaggerState, 'position' | 'velocity'> {
  const position = fighterPose(f, tuning).joints.leftHand;
  const sight = f.action.kind === 'Throw' || f.action.kind === 'Cast' ? f.action.sight : undefined;
  return { position, velocity: sight && arena ? throwVelocity(position, sightTarget(sight, index, fighters, arena, tuning, soldiers()), kind) : aimVelocity(f.facing, f.pitch + kind.loft * DEG, kind.speed) };
}

/**
 * What Fighter `index`'s cast throws at its moment, on Tick `tick` (`CastShots`): `count` of its projectile from the off hand at once, aimed as a Throw is, at even
 * angles across `spread` about that aim, the leftmost first. A single one flies straight. A fan whose sight is on no enemy is levelled (`fanVelocity`).
 */
export function launchShots(
  shots: CastShots,
  f: FighterState,
  index: number,
  tick: number,
  tuning: TuningData,
  fighters: readonly FighterState[] = [],
  arena?: ArenaGeometry,
  soldiers: () => readonly SightBody[] = () => [],
): DaggerState[] {
  const kind = projectileTuning(tuning, shots.projectile);
  const { sight } = f.action.kind === 'Cast' ? f.action : {};
  const { position, velocity: v } =
    sight && arena && shots.spread > 0
      ? (() => {
          const hand = fighterPose(f, tuning).joints.leftHand;
          return { position: hand, velocity: fanVelocity(hand, shots.spread, sight, index, fighters, arena, tuning, soldiers(), kind) };
        })()
      : leaving(f, index, kind, tuning, fighters, arena, soldiers);
  // A later round knows when the first left.
  const since = f.action.kind === 'Cast' ? f.motion.tick - castTimings(tuning, f.weapon, castOf(f.action, tuning)).releaseEnd : 0;
  return Array.from({ length: shots.count }, (_, shot) => {
    // + yaw turns to the right (facing 0 looks along +z, +x on its right).
    const yaw = shots.count === 1 ? 0 : (shot / (shots.count - 1) - 0.5) * shots.spread * DEG;
    const [c, s] = [DMath.cos(yaw), DMath.sin(yaw)];
    return { kind: shots.projectile, shot, owner: index, team: f.team, thrownAt: tick, ...(since > 0 && { castAt: tick - since }), position, velocity: { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }, ticks: 0 };
  });
}

/** A velocity of `speed` along yaw `facing`, raised by `elevation` (radians). */
function aimVelocity(facing: number, elevation: number, speed: number): Vec3 {
  const horizontal = DMath.cos(elevation) * speed;
  return { x: DMath.sin(facing) * horizontal, y: DMath.sin(elevation) * speed, z: DMath.cos(facing) * horizontal };
}

/** How far (m) a sight is followed before it is taken to meet nothing. */
const SIGHT_RANGE = 60;
/** Where a sight that meets nothing within SIGHT_RANGE is aimed: this far (m) along it from the thrower. */
const SIGHT_OPEN = 20;

/** An upright cylinder a sight meets: a body standing at (x, z) with its feet at `y`. */
export interface SightBody {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly radius: number;
  readonly height: number;
  /** Its team. */
  readonly team?: number;
}

/**
 * The point a Player's `sight` meets first: a Wall, a Walk Surface, another living Fighter (an upright cylinder of its size) or one of `soldiers` (the
 * Soldiers still in a Crowd, as `soldierCylinder` has them), searched from
 * level with thrower `index`'s chest (whatever lies between the camera behind it and itself is passed over), for SIGHT_RANGE; meeting
 * nothing, the point SIGHT_OPEN along it from there.
 */
export function sightTarget(
  sight: { readonly from: Vec3; readonly dir: Vec3 },
  index: number,
  fighters: readonly FighterState[],
  arena: ArenaGeometry,
  tuning: TuningData,
  soldiers: readonly SightBody[] = [],
): Vec3 {
  return sightMeets(sight, index, fighters, arena, tuning, soldiers).at;
}

/** The living bodies a thrower `index` may meet: every other Fighter's, then the `soldiers`'. */
function bodiesBut(index: number, fighters: readonly FighterState[], tuning: TuningData, soldiers: readonly SightBody[]): SightBody[] {
  const bodies: SightBody[] = fighters.flatMap((f, j) => {
    if (j === index || !canBeStruck(f) || f.hp <= 0) return [];
    const { radius, height } = sizedTuning(tuning, f.size).fighter;
    return [{ x: f.position.x, z: f.position.z, y: f.y, radius, height, team: f.team }];
  });
  bodies.push(...soldiers);
  return bodies;
}

/** `sightTarget`, and the body met there, if it is one. */
function sightMeets(
  sight: { readonly from: Vec3; readonly dir: Vec3 },
  index: number,
  fighters: readonly FighterState[],
  arena: ArenaGeometry,
  tuning: TuningData,
  soldiers: readonly SightBody[],
): { readonly at: Vec3; readonly body?: SightBody } {
  const dir = length(sight.dir) > 0 ? normalize(sight.dir) : { x: 0, y: 0, z: 1 };
  const self = fighters[index];
  const start = self ? Math.max(0, dot(sub({ x: self.position.x, y: self.y, z: self.position.z }, sight.from), dir)) : 0;
  const at = (t: number): Vec3 => add(sight.from, scale(dir, t));
  const near = (b: SightBody) => DMath.hypot(b.x - sight.from.x, b.z - sight.from.z) <= SIGHT_RANGE + start + b.radius;
  const bodies = bodiesBut(index, fighters, tuning, soldiers.filter(near));
  const steps = Math.ceil(SIGHT_RANGE / SAMPLE_SPACING);
  let prev = at(start);
  for (let k = 1; k <= steps; k++) {
    const q = at(start + k * SAMPLE_SPACING);
    const met = wallHit(prev, q, arena)?.point ?? groundCrossing(prev, q, arena, tuning)?.point;
    if (met) return { at: met };
    const body = bodies.find((b) => DMath.hypot(q.x - b.x, q.z - b.z) <= b.radius && q.y >= b.y && q.y <= b.y + b.height);
    if (body) return { at: q, body };
    prev = q;
  }
  return { at: at(start + SIGHT_OPEN) };
}

/** A fan levels itself on an enemy no further off than this (m), nor steeper above or below the hand than this (degrees). */
const FAN_REACH = 15;
const FAN_STEEP = 45;

/**
 * What a fan of shots `spread` degrees wide from `from` is thrown at by Fighter `index`'s `sight`. On an enemy, that. Else it still flies the way the sight looks, but
 * at the chest height of the nearest enemy within the fan that no Wall or floor hides, or level if there is none: on the arc to whatever lies behind
 * them (`sightTarget`) it would pass over the heads of everyone nearer.
 */
function fanVelocity(from: Vec3, spread: number, sight: { readonly from: Vec3; readonly dir: Vec3 }, index: number, fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, soldiers: readonly SightBody[], kind: ProjectileTuning): Vec3 {
  const { team } = fighters[index]!;
  const { at, body } = sightMeets(sight, index, fighters, arena, tuning, soldiers);
  if (body && body.team !== team) return throwVelocity(from, at, kind);
  const flat = DMath.hypot(at.x - from.x, at.z - from.z);
  // Looking straight up or down there is no way to level it along but the thrower's own.
  const yaw = flat < 0.1 ? fighters[index]!.facing : DMath.atan2(at.x - from.x, at.z - from.z);
  let best: { readonly d: number; readonly y: number } | undefined;
  for (const b of bodiesBut(index, fighters, tuning, soldiers)) {
    const d = DMath.hypot(b.x - from.x, b.z - from.z);
    if (b.team === team || d > FAN_REACH || d >= (best?.d ?? Infinity)) continue;
    // Within the fan, by its near edge.
    const cos = d < 1e-6 ? 1 : (DMath.sin(yaw) * (b.x - from.x) + DMath.cos(yaw) * (b.z - from.z)) / d;
    if (cos < DMath.cos(Math.min(180, spread / 2) * DEG + DMath.atan2(b.radius, d))) continue;
    const chest = { x: b.x, y: b.y + b.height * AIM_HEIGHT, z: b.z };
    if (Math.abs(chest.y - from.y) > Math.max(1, d * DMath.tan(FAN_STEEP * DEG)) || !openWay(from, chest, arena, tuning)) continue;
    best = { d, y: chest.y };
  }
  return best ? throwVelocity(from, { x: from.x + DMath.sin(yaw) * Math.max(best.d, 0.5), y: best.y, z: from.z + DMath.cos(yaw) * Math.max(best.d, 0.5) }, kind) : aimVelocity(yaw, kind.loft * DEG, kind.speed);
}

/** Whether no Wall or Walk Surface lies between `a` and `b`. */
export function openWay(a: Vec3, b: Vec3, arena: ArenaGeometry, tuning: TuningData): boolean {
  if (wallHit(a, b, arena)) return false;
  const steps = Math.max(1, Math.ceil(length(sub(b, a)) / SAMPLE_SPACING));
  let prev = a;
  for (let k = 1; k <= steps; k++) {
    const q = add(a, scale(sub(b, a), k / steps));
    if (groundCrossing(prev, q, arena, tuning)) return false;
    prev = q;
  }
  return true;
}

/**
 * The launch velocity, at its kind's `speed`, of a throwable leaving `from` that lands on `target` under its kind's `gravity`: the lower of
 * the two arcs that reach it. One out of reach flies at the target with its kind's `loft` on top, as an unaimed throw would.
 */
export function throwVelocity(from: Vec3, target: Vec3, kind: Pick<ProjectileTuning, 'speed' | 'gravity' | 'loft'>): Vec3 {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const dy = target.y - from.y;
  const d = DMath.hypot(dx, dz);
  const v = kind.speed;
  const g = kind.gravity;
  if (d < 1e-6) return { x: 0, y: dy >= 0 ? v : -v, z: 0 };
  const facing = DMath.atan2(dx, dz);
  const direct = DMath.atan2(dy, d);
  if (g <= 0) return aimVelocity(facing, direct, v);
  const disc = pow(v, 4) - g * (g * d * d + 2 * dy * v * v);
  const elevation = disc >= 0 ? DMath.atan((v * v - Math.sqrt(disc)) / (g * d)) : direct + kind.loft * DEG;
  return aimVelocity(facing, elevation, v);
}

/** Where the segment a→b first meets a Wall (the point), and the Wall's level normal on `a`'s side, or null. */
function wallCrossingNormal(a: Vec3, b: Vec3, arena: ArenaGeometry): { point: Vec3; normal: Vec3 } | null {
  const hit = wallHit(a, b, arena);
  if (!hit) return null;
  const ex = hit.wall.b.x - hit.wall.a.x;
  const ez = hit.wall.b.z - hit.wall.a.z;
  let normal = normalize({ x: -ez, y: 0, z: ex });
  if ((a.x - hit.point.x) * normal.x + (a.z - hit.point.z) * normal.z < 0) normal = scale(normal, -1);
  return { point: hit.point, normal };
}

/** How far (m) off a Wall or a Walk Surface a bounced one is set, along the surface's normal, so its next sweep starts clear of it. */
const BOUNCE_CLEARANCE = 0.02;

/** ...and how far off it one that explodes blows up, so the surface it struck does not shield everyone from it. */
const BLAST_CLEARANCE = 0.1;

/** Where a Homing dagger aims on a Fighter: its chest, this share of its standing height above its feet. */
const AIM_HEIGHT = 0.6;

/**
 * Homing: the velocity turned toward the nearest living enemy that lies within `dagger.homingCone` of the dagger's
 * heading and `dagger.homingRange` of it, by at most `dagger.homingTurn` degrees a second, at the same speed. A dagger
 * with no such enemy flies on unchanged, so it never turns hard onto a Fighter beside or behind it.
 */
function home(d: DaggerState, velocity: Vec3, fighters: readonly FighterState[], tuning: TuningData): Vec3 {
  const { homingCone, homingRange, homingTurn } = kindOf(d, tuning);
  const speed = length(velocity);
  if (homingTurn <= 0 || speed === 0) return velocity;
  const heading = scale(velocity, 1 / speed);
  const cosCone = DMath.cos(homingCone * DEG);
  let best: { distance: number; toward: Vec3 } | null = null;
  fighters.forEach((f, j) => {
    if (!canBeStruck(f) || f.hp <= 0 || f.team === d.team || j === d.owner) return;
    const offset = sub({ x: f.position.x, y: f.y + sizedTuning(tuning, f.size).fighter.height * AIM_HEIGHT, z: f.position.z }, d.position);
    const distance = length(offset);
    if (distance === 0 || distance > homingRange) return;
    const toward = scale(offset, 1 / distance);
    if (dot(heading, toward) < cosCone) return;
    if (!best || distance < best.distance) best = { distance, toward };
  });
  const found = best as { toward: Vec3 } | null;
  if (!found) return velocity;
  const cos = Math.min(1, dot(heading, found.toward));
  const angle = DMath.acos(cos);
  const turn = homingTurn * DEG * TICK_SECONDS;
  if (angle <= turn) return scale(found.toward, speed);
  // Rotate the heading toward the target by `turn`, in the plane the two share.
  const side = normalize(sub(found.toward, scale(heading, cos)));
  return scale(add(scale(heading, DMath.cos(turn)), scale(side, DMath.sin(turn))), speed);
}

/** Whether `d`, a hook on a rope (`tether`), has come to the end of it at `at`. */
function ropeIsOut(d: DaggerState, at: Vec3, fighters: readonly FighterState[], tuning: TuningData): boolean {
  const tether = d.kind !== undefined && d.kind in tuning.throwables ? throwableTuning(tuning, d.kind).tether : undefined;
  const by = fighters[d.owner];
  return tether !== undefined && by !== undefined && DMath.hypot(at.x - by.position.x, at.z - by.position.z) > tether.reach;
}

/**
 * Fly the dagger one Tick: Homing, gravity, then a move, swept in short samples; the result is the sweep, and `ended` with it if it stuck or
 * ran out. One with a bounce left (its kind's `bounces`) does not stick: it stops this Tick's move where it met the Wall or Walk Surface,
 * mirrored off it at the same speed, and flies on from there next Tick. A wave flies its own way (`flyWave`).
 */
function fly(d: DaggerState, fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): { next: DaggerState; sweep: DaggerSweep } {
  if (d.wave) return flyWave(d, arena, tuning, emit);
  const homed = home(d, d.velocity, fighters, tuning);
  const velocity = { x: homed.x, y: homed.y - kindOf(d, tuning).gravity * TICK_SECONDS, z: homed.z };
  const target = add(d.position, scale(velocity, TICK_SECONDS));
  const samples = Math.max(1, Math.ceil(length(sub(target, d.position)) / SAMPLE_SPACING));
  let prev = d.position;
  for (let k = 1; k <= samples; k++) {
    const t = k / samples;
    const q: Vec3 = { x: d.position.x + (target.x - d.position.x) * t, y: d.position.y + (target.y - d.position.y) * t, z: d.position.z + (target.z - d.position.z) * t };
    const met = wallCrossingNormal(prev, q, arena) ?? groundCrossing(prev, q, arena, tuning);
    if (met) {
      const bounced = d.bounced ?? 0;
      const ticks = d.ticks + 1;
      if (bounced < kindOf(d, tuning).bounces) {
        const { point, normal } = met;
        const off = Math.min(0, dot(velocity, normal));
        const away = sub(velocity, scale(normal, 2 * off));
        const at = add(point, scale(normal, BOUNCE_CLEARANCE));
        emit({ type: 'DaggerBounced', ...(d.kind === undefined ? {} : { kind: d.kind }), point, direction: normalize(away) });
        const next: DaggerState = { ...d, position: at, velocity: away, ticks, bounced: bounced + 1 };
        return { next, sweep: { from: d.position, to: point, ended: ticks >= kindOf(d, tuning).maxTicks, dagger: d } };
      }
      const hit = met.point;
      // (`resolveBlasts` blows it up there; nothing is left to stick.)
      const { blast } = kindOf(d, tuning);
      if (blast && blast.fuse === undefined) return { next: d, sweep: { from: d.position, to: hit, ended: true, dagger: d, bursts: add(hit, scale(met.normal, BLAST_CLEARANCE)) } };
      emit({ type: 'DaggerStuck', ...(d.kind === undefined ? {} : { kind: d.kind }), point: hit, direction: normalize(velocity) });
      return { next: d, sweep: { from: d.position, to: hit, ended: true, dagger: d, ...(blast && { lodges: { at: add(hit, scale(met.normal, BLAST_CLEARANCE)), into: scale(met.normal, -1) } }) } };
    }
    prev = q;
  }
  const next: DaggerState = { ...d, position: target, velocity, ticks: d.ticks + 1 };
  return { next, sweep: { from: d.position, to: target, ended: next.ticks >= kindOf(d, tuning).maxTicks || ropeIsOut(d, target, fighters, tuning), dagger: d } };
}

/**
 * Advance every dagger in flight by one Tick, in order, each Homing on `fighters`: the survivors, and every dagger's sweep (the segment it
 * covered, cut short where it stuck) for the Fighters' contacts. A dagger that stuck emits `DaggerStuck`; one
 * that ran out of Ticks just drops out.
 */
export function advanceDaggers(
  daggers: readonly DaggerState[],
  fighters: readonly FighterState[],
  arena: ArenaGeometry,
  tuning: TuningData,
  emit: Emit,
): { daggers: DaggerState[]; sweeps: DaggerSweep[] } {
  const flown = daggers.map((d) => fly(d, fighters, arena, tuning, emit));
  return { daggers: flown.filter((f) => !f.sweep.ended).map((f) => f.next), sweeps: flown.map((f) => f.sweep) };
}
