/**
 * A body off the ground, Tick by Tick: taking off on a Jump, flying (gravity, a held Jump's boost, air steering),
 * bumping its head under a Walk Surface, settling on the ground and the drop a Landing counts. The Simulation's
 * Tick (`step.ts`) runs a Fighter through these, and `jumpArc` runs a predicted Jump through the very same ones,
 * so a prediction cannot drift from what the Simulation does. Pure functions of Tuning Data and their arguments.
 */
import * as DMath from '../detMath';
import { blockedAt, ceilingAbove, groundBelow, sweepOutOfWalls, type Ground } from './ground';
import type { ArenaGeometry, TuningData } from '../tuning';
import { secondsToTicks, TICK_SECONDS } from './constants';
import type { Airborne, RollSide, Vec2 } from './state';

/** What these steps need of a body: where it stands, the height of its feet, and its flight while off the ground. */
export interface AirBody {
  readonly position: Vec2;
  readonly y: number;
  readonly air?: Airborne;
}

/**
 * The flight a Jump starts with, from feet at `y`: up at `fall.jumpSpeed`, carrying the walk it had this Tick
 * (from `from` to `to`), with the Jump's boost to come while Jump is held.
 */
export function takeOff(from: Vec2, to: Vec2, y: number, tuning: TuningData): Airborne {
  const air: Airborne = { vx: (to.x - from.x) / TICK_SECONDS, vz: (to.z - from.z) / TICK_SECONDS, vy: tuning.fall.jumpSpeed, peakY: y, ticks: 0, jumped: true, launchY: y };
  const boost = secondsToTicks(tuning.fall.jumpBoostTime);
  return boost > 0 && tuning.fall.jumpBoost > 0 ? { ...air, boost } : air;
}

/**
 * The flight a Backflip starts with, from feet at `y` facing `facing`: straight back at `fall.backflipBackSpeed` and up at
 * `fall.backflipUpSpeed`, with no boost. It counts as a Jump (it lands unhurt).
 */
export function flipOff(facing: number, y: number, tuning: TuningData): Airborne {
  const back = tuning.fall.backflipBackSpeed;
  return { vx: -DMath.sin(facing) * back, vz: -DMath.cos(facing) * back, vy: tuning.fall.backflipUpSpeed, peakY: y, ticks: 0, jumped: true, launchY: y };
}

/**
 * The flight a Cartwheel to `side` starts with, from feet at `y` facing `facing`: straight to that side at `fall.cartwheelSideSpeed` and up
 * at `fall.cartwheelUpSpeed`, with no boost. It counts as a Jump (it lands unhurt).
 */
export function wheelOff(facing: number, side: RollSide, y: number, tuning: TuningData): Airborne {
  const speed = tuning.fall.cartwheelSideSpeed * (side === 'Right' ? 1 : -1);
  return { vx: -DMath.cos(facing) * speed, vz: DMath.sin(facing) * speed, vy: tuning.fall.cartwheelUpSpeed, peakY: y, ticks: 0, jumped: true, launchY: y, wheel: side };
}

/** The Ticks a Cartwheel flies on level ground, from its take-off to the Tick it lands: what the Cartwheel Motion is played over. */
export const cartwheelFlightTicks = (tuning: TuningData): number => Math.max(1, secondsToTicks((2 * tuning.fall.cartwheelUpSpeed) / tuning.fall.gravity));

/** The Ticks a Backflip flies on level ground, from its take-off to the Tick it lands: what the Backflip Motion is played over. */
export const backflipFlightTicks = (tuning: TuningData): number => Math.max(1, secondsToTicks((2 * tuning.fall.backflipUpSpeed) / tuning.fall.gravity));

/**
 * An airborne body's flight this Tick: gravity pulls it down (a held Jump's boost pushes back up), and it steers its
 * horizontal velocity toward `move` (its walk, at most unit length) at `topSpeed` (m/s), changing it by no more than `control` (m/s², default `fall.airControl`).
 */
export function flyBody(body: AirBody, air: Airborne, move: Vec2, jumpHeld: boolean, topSpeed: number, tuning: TuningData, control: number = tuning.fall.airControl): { position: Vec2; y: number; air: Airborne } {
  let { x: mx, z: mz } = move;
  const len = DMath.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  let dvx = mx * topSpeed - air.vx;
  let dvz = mz * topSpeed - air.vz;
  const dv = DMath.hypot(dvx, dvz);
  const maxDv = control * TICK_SECONDS;
  if (dv > maxDv) {
    dvx *= maxDv / dv;
    dvz *= maxDv / dv;
  }
  const vx = air.vx + dvx;
  const vz = air.vz + dvz;
  // A Jump held past `fall.jumpBoostDelay` keeps pushing up while its boost lasts (so a tap stays a hop); letting go ends it for good.
  const held = air.boost !== undefined && jumpHeld;
  const pushing = held && air.ticks >= secondsToTicks(tuning.fall.jumpBoostDelay);
  const vy = air.vy + ((pushing ? tuning.fall.jumpBoost : 0) - tuning.fall.gravity) * TICK_SECONDS;
  const y = body.y + vy * TICK_SECONDS;
  const boost = pushing ? air.boost! - 1 : held ? air.boost! : 0;
  // Built field by field (no spread: this runs every airborne Tick, and many times over in `jumpArc`), keeping `launchY` only if it has one.
  const next: { -readonly [K in keyof Airborne]: Airborne[K] } = { vx, vz, vy, peakY: Math.max(air.peakY, y), ticks: air.ticks + 1, jumped: air.jumped };
  if (air.launchY !== undefined) next.launchY = air.launchY;
  if (boost > 0) next.boost = boost;
  if (air.wheel !== undefined) next.wheel = air.wheel;
  return { position: { x: body.position.x + vx * TICK_SECONDS, z: body.position.z + vz * TICK_SECONDS }, y, air: next };
}

/** How many Ticks a body with feet at `y`, rising at `vy` (m/s), takes to come down on ground at height `ground`, by gravity alone (`flyBody` without a boost): at least 1. */
export function ticksToLand(y: number, vy: number, ground: number, tuning: Pick<TuningData, 'fall'>): number {
  // After n Ticks its feet are at y + n * vy * dt - a * n * (n + 1).
  const a = (tuning.fall.gravity * TICK_SECONDS * TICK_SECONDS) / 2;
  const b = vy * TICK_SECONDS - a;
  return Math.max(1, Math.ceil((b + Math.sqrt(b * b + 4 * a * Math.max(0, y - ground))) / (2 * a) - 1e-9));
}

/**
 * A rising body whose head reaches a Walk Surface overhead (`ceilingAbove`) stops under it: its feet are held
 * `fighter.height` below, it stops rising (keeping its drift) and any Jump boost left is lost.
 */
export function bumpHead<T extends AirBody>(prev: AirBody, f: T, arena: ArenaGeometry, tuning: TuningData): T {
  if (!f.air || f.y <= prev.y) return f;
  const h = ceilingAbove(arena, f.position.x, f.position.z, prev.y, f.y, tuning);
  if (h === null) return f;
  const { boost: _boost, ...air } = f.air;
  const y = h - tuning.fighter.height;
  return { ...f, y, air: { ...air, vy: 0, peakY: Math.max(prev.air?.peakY ?? prev.y, y) } };
}

/**
 * Whether a body falling over Lava or Water (last Tick `prev`) would pass its edge to come over `g`, an Abyss under it: a pool's
 * sides are solid, though no Wall is drawn there, so nobody drifts out of a pit under the floor around it.
 */
function leavesPool(prev: AirBody, g: Ground, arena: ArenaGeometry): boolean {
  if (!arena.walk[g.surface]!.abyss) return false;
  const pool = groundBelow(arena, prev.position.x, prev.position.z, prev.y);
  if (!pool || pool.y <= g.y) return false;
  const { lava, water } = arena.walk[pool.surface]!;
  return lava === true || water === true;
}

/**
 * Put a body that has settled (`rising`; last Tick `prev`) on the ground, or in the air:
 *   - Standing, it follows the Walk Surface under it up a step (`fall.stepUp`) or down one
 *     (`fall.snapDown`), so ramps walk both ways. Where there is no ground within a step, or
 *     ground higher than a step blocks the body (`blockedAt`), or it is off the Arena, it slides along whichever axis has ground,
 *     or stays put. Deeper ground below is a ledge: it goes airborne at the speed it walked off at, measured to `own` (where it moved
 *     itself this Tick, before the bodies pushed each other apart; default its position). A push from another body never tips it over a
 *     ledge (kicks, slides and knockback move it before the push, so they still do): where `own` still stands on the ground within a
 *     step, it stays there, and the other body takes the push.
 *   - Airborne, it lands once its feet reach the ground under them; rising, its head stops under a Walk Surface overhead (`bumpHead`).
 *     Falling over Lava or Water, it stays over it (`leavesPool`).
 */
export function settleGround<T extends AirBody>(prev: AirBody, rising: T, arena: ArenaGeometry, tuning: TuningData, own: Vec2 = rising.position): T {
  const { stepUp, snapDown } = tuning.fall;
  const f = bumpHead(prev, rising, arena, tuning);
  const reach = Math.max(prev.y, f.y) + stepUp;
  const under = (p: Vec2): Ground | null => {
    const g = groundBelow(arena, p.x, p.z, reach);
    // Ground it fell past this Tick catches it, however fast it falls: it is not inside that ground, it lands on it.
    const feet = g && f.air && g.y <= prev.y ? Math.max(f.y, g.y) : f.y;
    if (!g || blockedAt(arena, p.x, p.z, feet, tuning)) return null;
    return f.air && p !== prev.position && leavesPool(prev, g, arena) ? null : g;
  };
  let position = f.position;
  let g = under(position);
  if (!g) {
    // Nothing to stand on within a step: blocked, so slide along whichever axis still has ground, each way stopped at the first Wall
    // on it from where it stood (a long push's axis could otherwise reach past a Wall: ADR 0035).
    const along = (p: Vec2): Vec2 => sweepOutOfWalls(prev.position, prev.y, p, f.y, arena, tuning);
    const tries: Vec2[] = [along({ x: position.x, z: prev.position.z }), along({ x: prev.position.x, z: position.z }), prev.position];
    for (const p of tries) {
      g = under(p);
      if (g) {
        position = p;
        break;
      }
    }
    if (!g) return { ...f, position: prev.position };
  }
  const { air, ...rest } = f;
  if (air) {
    if (f.y > g.y) return position === f.position ? f : { ...f, position, air: { ...air, vx: 0, vz: 0 } };
    return { ...rest, position, y: g.y } as T;
  }
  if (g.y >= f.y - snapDown) return { ...rest, position, y: g.y } as T;
  if (position === f.position && own !== position) {
    const mine = under(own);
    if (mine && mine.y >= f.y - snapDown) return { ...rest, position: own, y: mine.y } as T;
  }
  const walked = position === f.position ? own : position;
  const vx = (walked.x - prev.position.x) / TICK_SECONDS;
  const vz = (walked.z - prev.position.z) / TICK_SECONDS;
  return { ...rest, position, air: { vx, vz, vy: 0, peakY: f.y, ticks: 0, jumped: false } } as T;
}

/** The height a Landing at feet `y` counts as dropped, after the flight `air`: from the top of its arc, but for a Jump from no higher than a plain Jump's top above where it left, so a boosted Jump lands softly on level ground. */
export function landingDrop(air: Airborne, y: number, tuning: TuningData): number {
  const { peakY, launchY } = air;
  const { jumpSpeed, gravity } = tuning.fall;
  const top = launchY === undefined ? peakY : Math.min(peakY, launchY + (jumpSpeed * jumpSpeed) / (2 * gravity));
  return Math.max(0, top - y);
}

/** The fall damage of a Landing that dropped `height` (m): `fall.damagePerMetre` per metre beyond `fall.safeHeight`, while the Duel is being fought. */
export const landingDamage = (height: number, tuning: TuningData): number => (height > tuning.fall.safeHeight ? (height - tuning.fall.safeHeight) * tuning.fall.damagePerMetre : 0);

/** The most fall damage one Landing deals, however deep the drop. */
export const MAX_FALL_DAMAGE = 10;

/** How a Landing at feet `y` after the flight `air` counts: the drop (m), its fall damage, and whether it is hard (it Staggers). */
export interface Landing {
  readonly drop: number;
  readonly damage: number;
  readonly hard: boolean;
}

/**
 * A Landing at feet `y` after the flight `air`, the Fighter in Knockdown (`knockedDown`) or not:
 *   - In Knockdown (knocked down in the air, or knocked off a ledge): the drop from the real top of the arc, Jump or not,
 *     dealing `fall.knockdownDamageFactor` times the fall damage, at most `MAX_FALL_DAMAGE`. It stays down, so it is never hard.
 *   - After a Jump: no fall damage and never hard, however deep the drop (only deadly ground kills).
 *   - Otherwise (walked, slid or was pushed off a ledge): no fall damage either, but the drop from the top of its arc is hard beyond `fall.safeHeight`.
 * Only a Knockdown Landing deals fall damage.
 */
export function landing(air: Airborne, y: number, knockedDown: boolean, tuning: TuningData): Landing {
  if (knockedDown) {
    const drop = Math.max(0, air.peakY - y);
    return { drop, damage: Math.min(MAX_FALL_DAMAGE, landingDamage(drop, tuning) * tuning.fall.knockdownDamageFactor), hard: false };
  }
  if (air.jumped) return { drop: landingDrop(air, y, tuning), damage: 0, hard: false };
  const drop = Math.max(0, air.peakY - y);
  return { drop, damage: 0, hard: drop > tuning.fall.safeHeight };
}
