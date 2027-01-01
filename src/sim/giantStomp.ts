/**
 * A giant's Stomp (docs/plans/delver-giants.md): what its Kick always is (`KickAction.giant`). The foot comes down where the Motion `GiantStomp` brings it, at its
 * `impact` marker. Whoever is under it, standing or lying, takes the foot's damage; whoever stands on the ground around it is felled by the shock it sends out, as by a
 * cast's (`shock.ts`): no Block helps, a Jump over it does, and it passes over those already lying. Both throw their enemy away from the giant.
 */
import { sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { GIANT_STOMP_MOTION, giantImpact } from './actions/kick';
import { lyingSpot } from './actions/stomp';
import { felledByShock } from './combat';
import { canBeStruck, inDuel } from './duel';
import type { Emit } from './events';
import { shockGround, shockReaches } from './shock';
import type { FighterState, Vec2 } from './state';
import type { Vec3 } from './vec';

/** Where the foot of giant `f`, Stomping from where it stands and faces, comes down. */
export function footfall(f: Pick<FighterState, 'position' | 'facing' | 'size'>, tuning: TuningData): Vec2 {
  const reach = tuning.giant.stomp.reach * (f.size?.height ?? 1);
  return { x: f.position.x + Math.sin(f.facing) * reach, z: f.position.z + Math.cos(f.facing) * reach };
}

/** How far (m) from where its foot lands a Stomp of giant `f` reaches: under the foot, and with its shock. */
export function stompReaches(f: Pick<FighterState, 'size'>, tuning: TuningData): { readonly foot: number; readonly shock: number } {
  const tall = f.size?.height ?? 1;
  const { footRadius, shockRadius } = tuning.giant.stomp;
  return { foot: footRadius * tall, shock: shockRadius * tall };
}

/** Whether the foot of a giant's Stomp lands between its last Tick `before` and this one, `f`. */
const landsNow = (before: FighterState, f: FighterState, tuning: TuningData): boolean => {
  if (f.action.kind !== 'Kick' || !f.action.giant || f.action.landed || before.action.kind !== 'Kick') return false;
  const impact = giantImpact(tuning, f.weapon);
  return before.motion.tick < impact && f.motion.tick >= impact;
};

/** Every giant's foot that lands this Tick, done to `fighters` as `resolveShocks` does a cast's shock (its arguments are the same). */
export function resolveGiantStomps(before: readonly FighterState[], met: readonly FighterState[], fighters: FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit, delve: boolean, seed: number): FighterState[] {
  let out = fighters;
  met.forEach((giant, i) => {
    if (!inDuel(giant) || giant.air || !landsNow(before[i]!, giant, tuning)) return;
    if (out === fighters) out = fighters.slice();
    const { stomp, slideTicks } = tuning.giant;
    const tall = giant.size?.height ?? 1;
    const reaches = stompReaches(giant, tuning);
    const spot = footfall(giant, tuning);
    const stands: Vec3 = { x: giant.position.x, y: giant.y, z: giant.position.z };
    // Over an edge, or through a wall: it shakes nothing there, but still comes down on whoever is under it.
    const ground = shockGround(arena, stands, spot.x, spot.z, tuning);
    const from: Vec3 = ground === null ? stands : { x: spot.x, y: ground, z: spot.z };
    emit({ type: 'Shockwave', fighter: i, name: GIANT_STOMP_MOTION, from, radius: reaches.shock });
    const stomped = out[i]!;
    if (stomped.action.kind === 'Kick') out[i] = { ...stomped, action: { ...stomped.action, landed: true } };
    const slide = stomp.slide * tall;
    const shock = { radius: reaches.shock, damage: stomp.shockDamage, height: stomp.shockHeight, slide, slideTicks };
    met.forEach((f, j) => {
      if (j === i || f.team === giant.team || !canBeStruck(f) || f.hp <= 0) return;
      const down = f.action.kind === 'Knockdown';
      const off = down ? lyingSpot(spot, f).distance : Math.hypot(f.position.x - spot.x, f.position.z - spot.z);
      const under = off <= reaches.foot + sizedTuning(tuning, f.size).fighter.radius && Math.abs(f.y - from.y) < stomp.footHeight;
      if (under) felledByShock(met, out, i, j, { damage: stomp.footDamage, slide, slideTicks }, tuning, emit, delve, seed, 1);
      else if (!down && shockReaches(shock, from, f, arena, tuning)) felledByShock(met, out, i, j, shock, tuning, emit, delve, seed, 1);
    });
  });
  return out;
}
