/**
 * Throwables against the Crowd (docs/plans/throwables.md, "A Battle's Crowd"): a thrown one Hits a Soldier still in the Crowd (an impostor, not
 * promoted) by rule. The Soldier is an upright cylinder of its Size (`fighter.radius` and `fighter.height` sized to it) standing on its Walk Surface,
 * padded by the kind's `radius`; the Hit Zone is the share of its height the path meets it at. A Hit takes HP only (a Soldier in the Crowd has no
 * Actions, so no Stagger, Knockdown or Slow), and one that takes its last HP kills it in the Crowd, a kill like any other (`SoldierHit.killed`):
 * its thrower's reward (`rewardKill`), and outside the Simulation step its XP, Run stats, a Battle Player's kill count and its Team's Ticket. On a
 * Delver Floor a Hit on a Soldier of an unaware Warband alerts it, chasing the thrower. Pure.
 */
import * as DMath from '../detMath';
import { MAX_GIANT, sizedTuning, type HitZone, type TuningData } from '../tuning';
import { soldierHeight, type Battlefield } from './battlefield';
import { flightDamage, rewardKill } from './combat';
import { soldierSize, troopOf, type CrowdState } from './crowd';
import { kindOf, sweptLines, type DaggerSweep } from './dagger';
import { troopMods } from './delver/troops';
import type { Emit } from './events';
import { modsOf } from './mods';
import type { FighterState } from './state';
import { alertWarband, warbandStands, warbandUnaware } from './warband';
import type { Vec3 } from './vec';

/** Above this share of a Soldier's height the path meets its head; below `LEGS_SHARE`, its legs; between, its torso. */
const HEAD_SHARE = 0.85;
const LEGS_SHARE = 0.45;

/** An upright cylinder: a Soldier's body as a thrown one meets it. */
export interface Cylinder {
  readonly x: number;
  readonly z: number;
  /** Its feet's height. */
  readonly y: number;
  readonly radius: number;
  readonly height: number;
}

/** Soldier `i`'s body: its Size's radius and height, on the Walk Surface it stands on. */
export function soldierCylinder(crowd: CrowdState, i: number, field: Battlefield, tuning: TuningData): Cylinder {
  const { radius, height } = sizedTuning(tuning, soldierSize(crowd, i)).fighter;
  const x = crowd.x[i]!;
  const z = crowd.z[i]!;
  return { x, z, y: soldierHeight(field, crowd.surface[i]!, x, z), radius, height };
}

/** Whether Soldier `i` is in the Crowd and alive: one a thrown one can Hit. */
export const strikable = (crowd: CrowdState, i: number): boolean => crowd.alive[i] === 1 && crowd.slot[i]! < 0;

/**
 * The earliest share s (0 to 1) of segment a→b inside cylinder `c` padded by `pad` (sideways and at both ends), or -1 if it never is. The segment's
 * height is linear in s, so the answer is the start of the overlap of the s where it is near enough the axis and the s where it is in the band.
 */
export function enterCylinder(a: Vec3, b: Vec3, c: Cylinder, pad: number): number {
  const r = c.radius + pad;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ox = a.x - c.x;
  const oz = a.z - c.z;
  let lo = 0;
  let hi = 1;
  // Near the axis: |o + s d|² ≤ r².
  const qa = dx * dx + dz * dz;
  const qc = ox * ox + oz * oz - r * r;
  if (qa < 1e-12) {
    if (qc > 0) return -1;
  } else {
    const qb = 2 * (ox * dx + oz * dz);
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0) return -1;
    const root = Math.sqrt(disc);
    lo = Math.max(lo, (-qb - root) / (2 * qa));
    hi = Math.min(hi, (-qb + root) / (2 * qa));
  }
  // In the band: bottom ≤ a.y + s dy ≤ top.
  const bottom = c.y - pad;
  const top = c.y + c.height + pad;
  const dy = b.y - a.y;
  if (Math.abs(dy) < 1e-12) {
    if (a.y < bottom || a.y > top) return -1;
  } else {
    const s0 = (bottom - a.y) / dy;
    const s1 = (top - a.y) / dy;
    lo = Math.max(lo, Math.min(s0, s1));
    hi = Math.min(hi, Math.max(s0, s1));
  }
  return lo <= hi ? lo : -1;
}

/** The Hit Zone of a Soldier `c` met at height `y`. */
export function cylinderZone(c: Cylinder, y: number): HitZone {
  const share = c.height > 0 ? (y - c.y) / c.height : 0.5;
  return share >= HEAD_SHARE ? 'head' : share < LEGS_SHARE ? 'legs' : 'torso';
}

/** A thrown one's path this Tick reaching a Soldier in the Crowd: `sweep` indexes `advanceDaggers`' sweeps, `s` the share of it travelled. */
export interface SoldierContact {
  readonly sweep: number;
  readonly soldier: number;
  readonly s: number;
  readonly zone: HitZone;
  readonly point: Vec3;
  /** The height of the ground the Soldier stands on. */
  readonly ground: number;
  /** Present for one caught in an explosion (`src/sim/blast.ts`), not struck: the way it is blown. */
  readonly blown?: Vec3;
}

/**
 * Where each thrown one's path reaches a living Soldier in the Crowd this Tick, in order along each path (a tie keeps Crowd order): every one
 * reached, for the caller to cut to the first for a kind that does not pierce. It passes through the thrower's Team unless its kind has
 * `friendlyFire`, and through a Soldier it has cut before (`DaggerState.cut`).
 */
export function findSoldierContacts(sweeps: readonly DaggerSweep[], crowd: CrowdState, field: Battlefield, tuning: TuningData): SoldierContact[] {
  if (sweeps.length === 0) return [];
  const out: SoldierContact[] = [];
  // A Soldier's padded reach is never wider than the biggest body's: a cheap box round each path first.
  const widest = sizedTuning(tuning, { height: MAX_GIANT, thick: MAX_GIANT }).fighter.radius;
  sweeps.forEach((sweep, k) => {
    const d = sweep.dagger;
    const kind = kindOf(d, tuning);
    const pad = kind.radius;
    const reach = widest + pad + (kind.arc ? DMath.hypot(kind.arc.width / 2, kind.arc.bow) : 0);
    const lines = sweptLines(sweep);
    const x0 = Math.min(sweep.from.x, sweep.to.x) - reach;
    const x1 = Math.max(sweep.from.x, sweep.to.x) + reach;
    const z0 = Math.min(sweep.from.z, sweep.to.z) - reach;
    const z1 = Math.max(sweep.from.z, sweep.to.z) + reach;
    const found: SoldierContact[] = [];
    for (let i = 0; i < crowd.x.length; i++) {
      const x = crowd.x[i]!;
      const z = crowd.z[i]!;
      if (x < x0 || x > x1 || z < z0 || z > z1 || !strikable(crowd, i)) continue;
      if ((crowd.team[i] === d.team && !kind.friendlyFire) || d.cut?.includes(i)) continue;
      const c = soldierCylinder(crowd, i, field, tuning);
      // The first of a wave's lines to reach it (of several at once, the one nearest its thrower's left).
      let s = -1;
      let line = lines[0]!;
      for (const l of lines) {
        const enters = enterCylinder(l.from, l.to, c, pad);
        if (enters < 0 || (s >= 0 && enters >= s)) continue;
        s = enters;
        line = l;
      }
      if (s < 0) continue;
      const { from: a, to: b } = line;
      const point = { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, z: a.z + (b.z - a.z) * s };
      found.push({ sweep: k, soldier: i, s, zone: cylinderZone(c, point.y), point, ground: c.y });
    }
    found.sort((p, q) => p.s - q.s);
    out.push(...found);
  });
  return out;
}

/** Where along `sweep` (its share, 0 to 1) the point `p` on it lies. */
export function shareAlong(sweep: Pick<DaggerSweep, 'from' | 'to'>, p: Vec3): number {
  const dx = sweep.to.x - sweep.from.x;
  const dy = sweep.to.y - sweep.from.y;
  const dz = sweep.to.z - sweep.from.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  return len2 > 0 ? ((p.x - sweep.from.x) * dx + (p.y - sweep.from.y) * dy + (p.z - sweep.from.z) * dz) / len2 : 0;
}

/**
 * Apply this Tick's Crowd contacts, in order: each a Hit of the kind's damage × the Hit Zone's multiplier × the thrower's `daggerDamage` × the
 * Soldier's Troop's `damageTaken`, `SoldierHit`. One that takes its last HP kills the Soldier where it stands (`alive` 0, out of its fight)
 * and rewards its thrower (`rewardKill`; a kill of a teammate, by a `friendlyFire` kind, rewards nothing). One that does not pierce is spent
 * by its Hit; one that pierces flies on and remembers the Soldier (`cut`). A Hit on a Soldier of a Floor's unaware Warband alerts it, chasing
 * the thrower. Returns the Crowd and Fighters (the same objects when nothing landed), the spent sweeps, and each piercing one's Soldiers cut.
 */
export function resolveSoldierHits(
  crowd: CrowdState,
  fighters: readonly FighterState[],
  contacts: readonly SoldierContact[],
  sweeps: readonly DaggerSweep[],
  tick: number,
  tuning: TuningData,
  emit: Emit,
  delve: boolean,
): { crowd: CrowdState; fighters: readonly FighterState[]; spent: Set<number>; cut: Map<number, number[]> } {
  const spent = new Set<number>();
  const cut = new Map<number, number[]>();
  if (contacts.length === 0) return { crowd, fighters, spent, cut };
  const hp = crowd.hp.slice();
  const alive = crowd.alive.slice();
  const target = crowd.target.slice();
  const engage = crowd.engage.slice();
  const vx = crowd.vx.slice();
  const vz = crowd.vz.slice();
  let warbands = crowd.warbands;
  const out = fighters.slice();
  for (const c of contacts) {
    if (spent.has(c.sweep) || alive[c.soldier] !== 1) continue;
    const { dagger: d } = sweeps[c.sweep]!;
    const kind = kindOf(d, tuning);
    const thrower = fighters[d.owner]!;
    const i = c.soldier;
    if (c.blown) {
      // (Its rocket is spent already.)
    } else if (kind.pierces) cut.set(c.sweep, [...(cut.get(c.sweep) ?? []), i]);
    else spent.add(c.sweep);
    const taken = troopMods(tuning, troopOf(tuning.battle, crowd, i)).damageTaken;
    const damage = (c.blown ? (kind.blast?.damage ?? 0) * modsOf(thrower).daggerDamage : flightDamage(d.kind, c.zone, thrower, tuning)) * taken;
    const before = hp[i]!;
    hp[i] = Math.max(0, before - damage);
    const killed = before > 0 && hp[i] === 0;
    emit({
      type: 'SoldierHit',
      ...(d.kind === undefined ? {} : { kind: d.kind }),
      thrower: d.owner,
      soldier: i,
      zone: c.zone,
      point: c.point,
      damage,
      travel: c.blown ?? d.velocity,
      ground: c.ground,
      ...(killed ? { killed: true as const } : {}),
      ...(c.blown && { splash: true as const }),
    });
    // A Floor's unaware Warband hears it: it chases the thrower (as when one of its promoted Soldiers is hurt).
    // Hurt by its own side it is as alert, but after nobody yet (-1): a Warband only ever chases the party.
    const q = crowd.squad[i] ?? -1;
    if (warbands && (warbandUnaware({ ...crowd, warbands }, tuning.battle, q) || warbandStands({ warbands }, q, tick))) warbands = alertWarband(warbands, q, thrower.team === crowd.team[i] ? -1 : d.owner, tick);
    if (!killed) continue;
    alive[i] = 0;
    target[i] = -1;
    engage[i] = 0;
    vx[i] = 0;
    vz[i] = 0;
    // `rewardKill` reads a Fighter's HP: the Soldier's, as a stand-in, from above 0 to 0.
    if (crowd.team[i] !== thrower.team) rewardKill(out, d.owner, before, 0, tuning, delve);
  }
  const next: CrowdState = { ...crowd, hp, alive, target, engage, vx, vz, ...(warbands === undefined ? {} : { warbands }) };
  return { crowd: next, fighters: out, spent, cut };
}
