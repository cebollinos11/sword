/**
 * The Wall Slam: a body in a Knockdown whose push drives it into a Wall (or a shut Door) at `kick.wallSlamSpeed` or faster is hurt by it
 * (`kick.wallSlamDamage`), whatever pushed it: a Kick, a Heavy Blow, a Spear, a shock, a hold's throw, another body (a Chain Knockdown) or the
 * rope of a Grappling Hook. It is a blow of whoever started the push (`knockedBy`, `hookedBy`), and none to a teammate. The Wall takes the push: a Slide ends there and
 * a body in the air drops down its face. One Knockdown is slammed once (`KnockdownAction.slammed`), however often a Whirlwind pushes it back. Only the speed straight into the Wall counts: one that slides along it is not hurt.
 */
import * as DMath from '../detMath';
import { sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { rewardKill } from './combat';
import { TICK_SECONDS } from './constants';
import { inDuel } from './duel';
import type { Emit } from './events';
import { pushOutOfWalls } from './ground';
import { tetherOf } from './hook';
import { modsOf } from './mods';
import type { FighterState, Vec2 } from './state';
import { absorbs, wound } from './wound';

/** How far (m) on along its push a body is tried, to see whether a Wall stands in its way. (One on a rope stops up to a Tick's haul short of it: `hauled`.) */
const TOUCH = 1e-4;

interface Push {
  readonly by: number;
  readonly v: Vec2;
}

/** The push that moved `f` this Tick (`was`: last Tick's), and whose it is; undefined for none, or one it was given only now. */
function pushOn(was: FighterState, f: FighterState, fighters: readonly FighterState[], tuning: TuningData): Push | undefined {
  if (f.hookedBy !== undefined) {
    const h = fighters[f.hookedBy]!;
    // Drawn along by the rope, but up against something (`hauled` lifts it over whatever it can).
    if (was.hookedBy !== f.hookedBy || f.y !== was.y || f.position.x !== was.position.x || f.position.z !== was.position.z) return undefined;
    const [dx, dz] = [h.position.x - f.position.x, h.position.z - f.position.z];
    const d = DMath.hypot(dx, dz);
    const speed = tetherOf(h, tuning)?.haulSpeed ?? 0;
    return d > 0 ? { by: f.hookedBy, v: { x: (dx / d) * speed, z: (dz / d) * speed } } : undefined;
  }
  const v = was.slide ?? was.air;
  return v && f.knockedBy !== undefined && f.knockedBy === was.knockedBy ? { by: f.knockedBy, v: { x: v.vx, z: v.vz } } : undefined;
}

/** The Wall Slams of this Tick, once every body is where it ends (`before`: last Tick's Fighters). */
export function resolveWallSlams(before: readonly FighterState[], fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit, delve: boolean): readonly FighterState[] {
  const { wallSlamSpeed, wallSlamDamage } = tuning.kick;
  if (!fighters.some((f) => f.action.kind === 'Knockdown')) return fighters;
  const out = fighters.slice();
  fighters.forEach((f, i) => {
    const was = before[i]!;
    // (One frozen by Hit-stop has not moved yet.)
    if (f.action.kind !== 'Knockdown' || f.action.slammed || !inDuel(f) || f.hp <= 0 || was.hitStop) return;
    const push = pushOn(was, f, fighters, tuning);
    const speed = push ? DMath.hypot(push.v.x, push.v.z) : 0;
    if (!push || speed < wallSlamSpeed) return;
    const own = sizedTuning(tuning, f.size);
    const touch = f.hookedBy === undefined ? TOUCH : speed * TICK_SECONDS;
    const on = { x: f.position.x + (push.v.x / speed) * touch, z: f.position.z + (push.v.z / speed) * touch };
    const back = pushOutOfWalls(on, f.y, arena, own);
    const [nx, nz] = [back.x - on.x, back.z - on.z];
    const n = DMath.hypot(nx, nz);
    if (n < 1e-6 || -(push.v.x * nx + push.v.z * nz) / n < wallSlamSpeed) return;
    const normal = { x: nx / n, z: nz / n };
    const absorbed = absorbs(f, tuning);
    const enemy = fighters[push.by]!.team !== f.team;
    const damage = absorbed || !enemy ? 0 : wallSlamDamage * modsOf(f).damageTaken;
    const { radius, height } = own.fighter;
    const point = { x: f.position.x - normal.x * radius, y: f.y + height * 0.5, z: f.position.z - normal.z * radius };
    emit({ type: 'WallSlam', attacker: push.by, defender: i, point, normal, damage, ...(f.bowled && { thrown: true as const }), ...(absorbed && { absorbed }) });
    const { slide: _slide, ...stopped } = out[i]!;
    const wounded = wound({ ...stopped, action: { ...f.action, slammed: true } }, damage, tuning);
    out[i] = wounded.air ? { ...wounded, air: { ...wounded.air, vx: 0, vz: 0 } } : wounded;
    if (enemy) rewardKill(out, push.by, f.hp, wounded.hp, tuning, delve);
  });
  return out;
}
