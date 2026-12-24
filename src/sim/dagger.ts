/**
 * A thrown Throwable in flight (ADR 0008; every kind flies alike, by its own numbers: docs/plans/throwables.md): launched from the thrower's left hand, it flies an arc under gravity, one
 * semi-implicit Euler step per Tick, turning a little toward an enemy ahead of it (Homing), bounces off a Wall or a Walk Surface its kind's `bounces` times and stops at
 * the next one or after its kind's `maxTicks`. Pure functions of
 * their inputs, so both peers (and a Rollback re-simulation) see the same dagger.
 */
import { groundBelow, surfaceHeight, surfacesAt, wallHit } from './ground';
import { projectileTuning, sizedTuning, throwableTuning, type ArenaGeometry, type CastShots, type ProjectileTuning, type TuningData } from '../tuning';
import { TICK_SECONDS } from './constants';
import type { Emit } from './events';
import { fighterPose } from './pose';
import { canBeStruck } from './duel';
import type { DaggerState, FighterState } from './state';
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
}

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
 * angles across `spread` about that aim, the leftmost first. A single one flies straight.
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
  const { position, velocity: v } = leaving(f, index, projectileTuning(tuning, shots.projectile), tuning, fighters, arena, soldiers);
  return Array.from({ length: shots.count }, (_, shot) => {
    // + yaw turns to the right (facing 0 looks along +z, +x on its right).
    const yaw = shots.count === 1 ? 0 : (shot / (shots.count - 1) - 0.5) * shots.spread * DEG;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    return { kind: shots.projectile, shot, owner: index, team: f.team, thrownAt: tick, position, velocity: { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }, ticks: 0 };
  });
}

/** A velocity of `speed` along yaw `facing`, raised by `elevation` (radians). */
function aimVelocity(facing: number, elevation: number, speed: number): Vec3 {
  const horizontal = Math.cos(elevation) * speed;
  return { x: Math.sin(facing) * horizontal, y: Math.sin(elevation) * speed, z: Math.cos(facing) * horizontal };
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
  const dir = length(sight.dir) > 0 ? normalize(sight.dir) : { x: 0, y: 0, z: 1 };
  const self = fighters[index];
  const start = self ? Math.max(0, dot(sub({ x: self.position.x, y: self.y, z: self.position.z }, sight.from), dir)) : 0;
  const at = (t: number): Vec3 => add(sight.from, scale(dir, t));
  const near = (b: SightBody) => Math.hypot(b.x - sight.from.x, b.z - sight.from.z) <= SIGHT_RANGE + start + b.radius;
  const bodies: SightBody[] = fighters.flatMap((f, j) => {
    if (j === index || !canBeStruck(f) || f.hp <= 0) return [];
    const { radius, height } = sizedTuning(tuning, f.size).fighter;
    return [{ x: f.position.x, z: f.position.z, y: f.y, radius, height }];
  });
  for (const b of soldiers) if (near(b)) bodies.push(b);
  const steps = Math.ceil(SIGHT_RANGE / SAMPLE_SPACING);
  let prev = at(start);
  for (let k = 1; k <= steps; k++) {
    const q = at(start + k * SAMPLE_SPACING);
    const met = wallHit(prev, q, arena)?.point ?? groundCrossing(prev, q, arena, tuning)?.point;
    if (met) return met;
    if (bodies.some((b) => Math.hypot(q.x - b.x, q.z - b.z) <= b.radius && q.y >= b.y && q.y <= b.y + b.height)) return q;
    prev = q;
  }
  return at(start + SIGHT_OPEN);
}

/**
 * The launch velocity, at its kind's `speed`, of a throwable leaving `from` that lands on `target` under its kind's `gravity`: the lower of
 * the two arcs that reach it. One out of reach flies at the target with its kind's `loft` on top, as an unaimed throw would.
 */
export function throwVelocity(from: Vec3, target: Vec3, kind: Pick<ProjectileTuning, 'speed' | 'gravity' | 'loft'>): Vec3 {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const dy = target.y - from.y;
  const d = Math.hypot(dx, dz);
  const v = kind.speed;
  const g = kind.gravity;
  if (d < 1e-6) return { x: 0, y: dy >= 0 ? v : -v, z: 0 };
  const facing = Math.atan2(dx, dz);
  const direct = Math.atan2(dy, d);
  if (g <= 0) return aimVelocity(facing, direct, v);
  const disc = v ** 4 - g * (g * d * d + 2 * dy * v * v);
  const elevation = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * d)) : direct + kind.loft * DEG;
  return aimVelocity(facing, elevation, v);
}

/**
 * Where the segment a→b first meets a Walk Surface (the point), and the way back out of it (a unit normal, toward `a`), or null. It meets
 * one by passing down through its plane inside its outline (out: up from the plane), or by running into raised ground sideways that a body
 * could not walk onto (higher than `fall.stepUp`, lower than `fighter.height`, as `blockedAt` counts it; out: back the way it came, level);
 * taller ground has its own Walls.
 */
function groundCrossing(a: Vec3, b: Vec3, arena: ArenaGeometry, tuning: TuningData): { point: Vec3; normal: Vec3 } | null {
  for (const i of surfacesAt(arena, b.x, b.z)) {
    const h = surfaceHeight(arena, i, b.x, b.z);
    if (b.y >= h) continue;
    const ha = surfaceHeight(arena, i, a.x, a.z);
    if (a.y >= ha) {
      // Passed down through the plane: the point on it, and the plane's upward normal (from its slope along the step).
      const da = a.y - ha;
      const t = da / (da + (h - b.y));
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const e = 0.05;
      const sx = (surfaceHeight(arena, i, x + e, z) - surfaceHeight(arena, i, x - e, z)) / (2 * e);
      const sz = (surfaceHeight(arena, i, x, z + e) - surfaceHeight(arena, i, x, z - e)) / (2 * e);
      return { point: { x, y: surfaceHeight(arena, i, x, z), z }, normal: normalize({ x: -sx, y: 1, z: -sz }) };
    }
    const under = groundBelow(arena, a.x, a.z, a.y);
    if (under && h > under.y + tuning.fall.stepUp && h < under.y + tuning.fighter.height) {
      const back = { x: a.x - b.x, y: 0, z: a.z - b.z };
      return { point: a, normal: length(back) > 0 ? normalize(back) : { x: 0, y: 1, z: 0 } };
    }
  }
  return null;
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
  const cosCone = Math.cos(homingCone * DEG);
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
  const angle = Math.acos(cos);
  const turn = homingTurn * DEG * TICK_SECONDS;
  if (angle <= turn) return scale(found.toward, speed);
  // Rotate the heading toward the target by `turn`, in the plane the two share.
  const side = normalize(sub(found.toward, scale(heading, cos)));
  return scale(add(scale(heading, Math.cos(turn)), scale(side, Math.sin(turn))), speed);
}

/**
 * Fly the dagger one Tick: Homing, gravity, then a move, swept in short samples; the result is the sweep, and `ended` with it if it stuck or
 * ran out. One with a bounce left (its kind's `bounces`) does not stick: it stops this Tick's move where it met the Wall or Walk Surface,
 * mirrored off it at the same speed, and flies on from there next Tick.
 */
function fly(d: DaggerState, fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): { next: DaggerState; sweep: DaggerSweep } {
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
      emit({ type: 'DaggerStuck', ...(d.kind === undefined ? {} : { kind: d.kind }), point: hit, direction: normalize(velocity) });
      return { next: d, sweep: { from: d.position, to: hit, ended: true, dagger: d } };
    }
    prev = q;
  }
  const next: DaggerState = { ...d, position: target, velocity, ticks: d.ticks + 1 };
  return { next, sweep: { from: d.position, to: target, ended: next.ticks >= kindOf(d, tuning).maxTicks, dagger: d } };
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
