/**
 * Explosions: a Throwable with a `blast` (the Fireworks Cannon's rocket, docs/plans/fireworks-cannon.md) blows up wherever it stops: on a Fighter, on a shield that
 * Blocks it, on a Soldier in the Crowd, on a Wall or the ground, or in mid-air as its Ticks run out. Whoever it struck takes the kind's `damage` (`resolveDaggers`); everyone
 * else within `blast.radius` with an open way to it takes `blast.damage`, its thrower and the thrower's teammates too, and every Fighter caught is knocked down away from
 * its middle (`caughtInBlast`). A shield that Blocked it holds off the blow, not the blast. A Soldier still in the Crowd takes the damage only, as of any Hit.
 */
import * as DMath from '../detMath';
import { sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';
import type { Battlefield } from './battlefield';
import { caughtInBlast } from './combat';
import type { CrowdState } from './crowd';
import { kindOf, openWay, type DaggerSweep } from './dagger';
import { cylinderZone, resolveSoldierHits, soldierCylinder, strikable, type Cylinder, type SoldierContact } from './daggerCrowd';
import { canBeStruck } from './duel';
import type { Emit } from './events';
import type { FighterState } from './state';
import type { Vec3 } from './vec';

/** Where on a body (shares of its height) an explosion may reach it: one open way to any of them is enough. */
const REACHED_AT = [0.6, 0.95, 0.15];

/** One Throwable blowing up this Tick: which sweep's, where, and whom it struck directly (that one is not caught again). */
export interface Burst {
  readonly sweep: number;
  readonly at: Vec3;
  readonly fighter?: number;
  readonly soldier?: number;
}

/** The point of the upright body `c` nearest `p`, and how far it is; `p` itself if it is inside. */
function nearestOn(c: Cylinder, p: Vec3): { point: Vec3; distance: number } {
  const y = Math.min(c.y + c.height, Math.max(c.y, p.y));
  const [dx, dz] = [p.x - c.x, p.z - c.z];
  const flat = DMath.hypot(dx, dz);
  const share = flat > c.radius ? c.radius / flat : 1;
  const point = { x: c.x + dx * share, y, z: c.z + dz * share };
  return { point, distance: DMath.hypot3(p.x - point.x, p.y - point.y, p.z - point.z) };
}

/** Where an explosion at `centre` that carries `radius` metres reaches the body `c`; null where it does not, or a Wall or a floor stands between. */
export function blastReaches(centre: Vec3, radius: number, c: Cylinder, arena: ArenaGeometry, tuning: TuningData): Vec3 | null {
  const { point, distance } = nearestOn(c, centre);
  if (distance > radius) return null;
  return REACHED_AT.some((share) => openWay(centre, { x: c.x, y: c.y + c.height * share, z: c.z }, arena, tuning)) ? point : null;
}

/**
 * Blow up each of `bursts`, in order, among `fighters` and the Crowd (both as this Tick's Throwables have left them). Not while the Duel is over (`fighting` false):
 * then it only goes off (`Blast`).
 */
export function resolveBlasts(
  bursts: readonly Burst[],
  sweeps: readonly DaggerSweep[],
  fighters: readonly FighterState[],
  crowd: CrowdState | undefined,
  field: Battlefield | undefined,
  arena: ArenaGeometry,
  tick: number,
  fighting: boolean,
  tuning: TuningData,
  emit: Emit,
  delve: boolean,
  seed: number,
): { fighters: readonly FighterState[]; crowd: CrowdState | undefined } {
  let [now, soldiers] = [fighters, crowd];
  for (const { sweep, at, fighter, soldier } of bursts) {
    const { dagger: d } = sweeps[sweep]!;
    const kind = kindOf(d, tuning);
    if (!kind.blast || d.kind === undefined) continue;
    const { radius } = kind.blast;
    emit({ type: 'Blast', kind: d.kind, thrower: d.owner, point: at });
    if (!fighting) continue;
    const met = now;
    const out = met.slice();
    met.forEach((f, i) => {
      if (i === fighter || !canBeStruck(f) || f.hp <= 0) return;
      const own = sizedTuning(tuning, f.size).fighter;
      const point = blastReaches(at, radius, { x: f.position.x, z: f.position.z, y: f.y, radius: own.radius, height: own.height }, arena, tuning);
      if (point) caughtInBlast(met, out, d, i, at, point, null, tuning, emit, delve, seed);
    });
    now = out;
    if (!soldiers || !field) continue;
    const caught: SoldierContact[] = [];
    // (No body is so wide that one with its middle this far off could be reached.)
    const far = radius + 1;
    for (let i = 0; i < soldiers.x.length; i++) {
      const [dx, dz] = [soldiers.x[i]! - at.x, soldiers.z[i]! - at.z];
      if (i === soldier || Math.abs(dx) > far || Math.abs(dz) > far || !strikable(soldiers, i)) continue;
      const c = soldierCylinder(soldiers, i, field, tuning);
      const point = blastReaches(at, radius, c, arena, tuning);
      if (!point) continue;
      const flat = DMath.hypot(dx, dz) || 1;
      caught.push({ sweep, soldier: i, s: 1, zone: cylinderZone(c, point.y), point, ground: c.y, blown: { x: (dx / flat) * kind.speed, y: 0, z: (dz / flat) * kind.speed } });
    }
    if (caught.length === 0) continue;
    const hit = resolveSoldierHits(soldiers, now, caught, sweeps, tick, tuning, emit, delve);
    [now, soldiers] = [hit.fighters, hit.crowd];
  }
  return { fighters: now, crowd: soldiers };
}
