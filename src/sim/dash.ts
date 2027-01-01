/**
 * A cast's dash (docs/plans/rapier.md, the Flèche): through the cast's Release its wielder runs straight ahead (`dashOf`; `drive`, `step.ts`), past whoever is in
 * the way, and runs through every enemy its point or its body meets, once each (`CastAction.struck`). No Block stops it: the answer is to be off its line, which a
 * Cartwheel is quick enough for, or to strike first. One lying down it passes over.
 */
import * as DMath from '../detMath';
import type { ArenaGeometry, TuningData } from '../tuning';
import { dashOf } from './actions/cast';
import { runThrough } from './combat';
import { TICK_SECONDS } from './constants';
import { canBeStruck, inDuel } from './duel';
import type { Emit } from './events';
import { wallHit } from './ground';
import type { FighterState } from './state';

/** One whose feet are at least this much (m) above or below the wielder's is over or under the point. */
export const DASH_HEIGHT = 1.2;
/** How high (m) above the feet the point is held. */
const POINT_HEIGHT = 1.2;

/**
 * Every dash under way this Tick (`before`: last Tick's Fighters; `met`: this Tick's, moved, as every blow of the Tick meets them), done to `fighters` (what the
 * Tick's other blows have left of them), so a dash and the blow that breaks it off Trade.
 */
export function resolveDashes(before: readonly FighterState[], met: readonly FighterState[], fighters: FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit, delve: boolean, seed: number): FighterState[] {
  let out = fighters;
  met.forEach((f, i) => {
    const under = inDuel(f) ? dashOf(f.action, f.weapon, tuning) : null;
    if (!under || f.action.kind !== 'Cast') return;
    const { dash, step } = under;
    const from = before[i]!.position;
    const [sx, sz] = [DMath.sin(f.facing), DMath.cos(f.facing)];
    const gone = Math.max(0, (f.position.x - from.x) * sx + (f.position.z - from.z) * sz);
    const old = f.action.struck ?? [];
    const struck: number[] = [];
    met.forEach((o, j) => {
      if (j === i || o.team === f.team || old.includes(j) || !canBeStruck(o) || o.hp <= 0 || o.action.kind === 'Knockdown' || Math.abs(o.y - f.y) >= DASH_HEIGHT) return;
      const [dx, dz] = [o.position.x - from.x, o.position.z - from.z];
      const along = dx * sx + dz * sz;
      if (along < 0 || along > gone + dash.reach || Math.abs(dx * sz - dz * sx) > dash.halfWidth) return;
      const chest = (p: FighterState) => ({ x: p.position.x, y: p.y + POINT_HEIGHT, z: p.position.z });
      if (wallHit(chest(f), chest(o), arena)) return;
      if (out === fighters) out = fighters.slice();
      const { radius } = tuning.fighter;
      runThrough(met, out, i, j, dash, step / TICK_SECONDS, { x: o.position.x - sx * radius, y: o.y + POINT_HEIGHT, z: o.position.z - sz * radius }, tuning, emit, delve, seed);
      struck.push(j);
    });
    // A Trade may have broken it off already this Tick: then there is no dash left to note them in.
    const wielder = out[i]!;
    if (struck.length > 0 && wielder.action.kind === 'Cast') out[i] = { ...wielder, action: { ...wielder.action, struck: [...old, ...struck] } };
  });
  return out;
}
