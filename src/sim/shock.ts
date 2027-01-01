/**
 * A cast's shock (docs/plans/specials.md, the Earthshaker): at the cast's moment (`castsNow`) it runs out along the ground from its wielder, `shock.radius`
 * metres every way, and knocks down every enemy standing on that ground, away from the wielder. A jump over it is the answer to it (`shock.height`), and no Block is.
 *
 * It follows the ground (`shockGround`): up and down slopes and steps, but a Wall, a shut Door, a rise or drop of more than a step, or a gap stops it, so
 * nobody behind one, up on a ledge or on another storey is felled. The Renderer draws its ring by the same function, so what is seen shaken is what fells.
 */
import * as DMath from '../detMath';
import type { ArenaGeometry, CastShock, TuningData } from '../tuning';
import { castOf, castsNow } from './actions/cast';
import { felledByShock } from './combat';
import { canBeStruck, inDuel } from './duel';
import type { Emit } from './events';
import { groundBelow, wallHit } from './ground';
import type { FighterState } from './state';
import type { Vec3 } from './vec';

/** The ground is followed in steps this long (m) at most. */
const STEP = 0.25;

/**
 * The height of the ground at (x, z) as a shock that starts at `from` (on the ground) reaches it, running straight there along the ground; null where it does
 * not get (see above). It does not ask how far that is.
 */
export function shockGround(arena: ArenaGeometry, from: Vec3, x: number, z: number, tuning: Pick<TuningData, 'fall'>): number | null {
  const n = Math.max(1, Math.ceil(DMath.hypot(x - from.x, z - from.z) / STEP));
  const heights = shockRay(arena, from, x, z, n, tuning);
  return heights.length === n ? heights[n - 1]! : null;
}

/** The height of the ground at each of the `n` even steps of a shock's way from `from` to (x, z), nearest first, as far as it gets (`shockGround`): fewer where something stops it. */
export function shockRay(arena: ArenaGeometry, from: Vec3, x: number, z: number, n: number, tuning: Pick<TuningData, 'fall'>): number[] {
  const { stepUp } = tuning.fall;
  const dx = x - from.x;
  const dz = z - from.z;
  const heights: number[] = [];
  let at = from;
  for (let k = 1; k <= n; k++) {
    const [nx, nz] = [from.x + (dx * k) / n, from.z + (dz * k) / n];
    const ground = groundBelow(arena, nx, nz, at.y + stepUp);
    if (!ground || ground.y < at.y - stepUp) break;
    const next = { x: nx, y: ground.y, z: nz };
    // Walls lower than a step are walked over, by it as by a body.
    if (wallHit({ ...at, y: at.y + stepUp }, { ...next, y: next.y + stepUp }, arena)) break;
    heights.push(next.y);
    at = next;
  }
  return heights;
}

/** Whether `shock`, begun at `from`, fells `f` where it is: within its radius, on (or less than its `height` above) the ground it reaches there. */
export function shockReaches(shock: Pick<CastShock, 'radius' | 'height'>, from: Vec3, f: Pick<FighterState, 'position' | 'y'>, arena: ArenaGeometry, tuning: Pick<TuningData, 'fall'>): boolean {
  const { x, z } = f.position;
  if (DMath.hypot(x - from.x, z - from.z) > shock.radius) return false;
  const ground = shockGround(arena, from, x, z, tuning);
  return ground !== null && Math.abs(f.y - ground) < shock.height;
}

/**
 * Every shock whose moment is this Tick (`before`: last Tick's Fighters; `met`: this Tick's, as every blow of the Tick meets them), done to `fighters` (what the
 * Tick's blades and Kicks have left of them), so two casts, or a cast and the blow that breaks its wielder off, Trade. A Fighter already lying down has
 * nothing to be felled from: it is passed over. One whose wielder has left the ground (off a ledge) shakes nothing; one begun in a Jump has its moment as it lands (`cast.ts`).
 */
export function resolveShocks(before: readonly FighterState[], met: readonly FighterState[], fighters: FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit, delve: boolean, seed: number): FighterState[] {
  let out = fighters;
  met.forEach((caster, i) => {
    if (!inDuel(caster) || !castsNow(before[i]!.action, caster.action) || caster.air) return;
    const { shock } = castOf(caster.action, tuning);
    if (!shock) return;
    const from = { x: caster.position.x, y: caster.y, z: caster.position.z };
    emit({ type: 'Shockwave', fighter: i, name: caster.action.name, from });
    if (out === fighters) out = fighters.slice();
    met.forEach((f, j) => {
      if (j === i || f.team === caster.team || !canBeStruck(f) || f.hp <= 0 || f.action.kind === 'Knockdown' || !shockReaches(shock, from, f, arena, tuning)) return;
      felledByShock(met, out, i, j, shock, tuning, emit, delve, seed);
    });
  });
  return out;
}
