/**
 * The Stomp that shakes the ground (docs/plans/delver-giants.md): a cast with a `stomp` (`CastStomp`), anyone's Special, and what a giant's Kick always is (`KickAction.giant`, `giant.stomp`). Its
 * wielder steps in once, turns no more once its foot starts down, and the foot lands at the first Tick of Recovery, as a cast's moment comes. Whoever is under it, standing or lying, takes the
 * foot's damage; whoever stands on the ground around it is felled by the shock it sends out, as by a cast's (`shock.ts`): no Block helps, a Jump over it does, and it passes over those already
 * lying. Both throw their enemy away from its wielder. Every length of it grows with its wielder's height.
 */
import * as DMath from '../detMath';
import { type CastStomp, sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { groundStompOf, lyingSpot } from './actions/stomp';
import { felledByShock } from './combat';
import { canBeStruck, inDuel } from './duel';
import type { Emit } from './events';
import { shockGround, shockReaches } from './shock';
import { specialShare } from './special';
import type { Action, FighterState, Vec2 } from './state';
import type { Vec3 } from './vec';

/** Where the foot of `f`, making `stomp` from where it stands and faces, comes down. */
export function footfall(f: Pick<FighterState, 'position' | 'facing' | 'size'>, stomp: CastStomp): Vec2 {
  const reach = stomp.reach * (f.size?.height ?? 1);
  return { x: f.position.x + DMath.sin(f.facing) * reach, z: f.position.z + DMath.cos(f.facing) * reach };
}

/** How far (m) from where its foot lands `stomp` reaches, made by `f`: under the foot, and with its shock. */
export function stompReaches(f: Pick<FighterState, 'size'>, { footRadius, shockRadius }: CastStomp): { readonly foot: number; readonly shock: number } {
  const tall = f.size?.height ?? 1;
  return { foot: footRadius * tall, shock: shockRadius * tall };
}

/** Whether the foot lands on the Tick that took a Fighter from Action `was` to `now`. */
const landsNow = (was: Action, now: Action): boolean => (now.kind === 'Kick' || now.kind === 'Cast') && now.phase === 'Recovery' && was.kind === now.kind && was.phase === 'Release';

/** Every such foot that lands this Tick, done to `fighters` as `resolveShocks` does a cast's shock (its arguments are the same). */
export function resolveGroundStomps(before: readonly FighterState[], met: readonly FighterState[], fighters: FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit, delve: boolean, seed: number): FighterState[] {
  let out = fighters;
  met.forEach((wielder, i) => {
    if (!inDuel(wielder) || wielder.air || !landsNow(before[i]!.action, wielder.action)) return;
    const special = groundStompOf(wielder.action, tuning);
    if (!special) return;
    if (out === fighters) out = fighters.slice();
    const { stomp } = special;
    const { slideTicks } = stomp;
    // A Kick's is its wielder's own, whole; a Special's is the share its wielder's Specials do.
    const share = wielder.action.kind === 'Cast' ? specialShare(wielder, tuning) : 1;
    const reaches = stompReaches(wielder, stomp);
    const spot = footfall(wielder, stomp);
    const stands: Vec3 = { x: wielder.position.x, y: wielder.y, z: wielder.position.z };
    // Over an edge, or through a wall: it shakes nothing there, but still comes down on whoever is under it.
    const ground = shockGround(arena, stands, spot.x, spot.z, tuning);
    const from: Vec3 = ground === null ? stands : { x: spot.x, y: ground, z: spot.z };
    emit({ type: 'Shockwave', fighter: i, name: special.name, from, radius: reaches.shock });
    const stomped = out[i]!;
    if (stomped.action.kind === 'Kick') out[i] = { ...stomped, action: { ...stomped.action, landed: true } };
    const slide = stomp.slide * (wielder.size?.height ?? 1);
    const shock = { radius: reaches.shock, damage: stomp.shockDamage, height: stomp.shockHeight, slide, slideTicks };
    met.forEach((f, j) => {
      if (j === i || f.team === wielder.team || !canBeStruck(f) || f.hp <= 0) return;
      const down = f.action.kind === 'Knockdown';
      const off = down ? lyingSpot(spot, f).distance : DMath.hypot(f.position.x - spot.x, f.position.z - spot.z);
      const under = off <= reaches.foot + sizedTuning(tuning, f.size).fighter.radius && Math.abs(f.y - from.y) < stomp.footHeight;
      if (under) felledByShock(met, out, i, j, { damage: stomp.footDamage, slide, slideTicks }, tuning, emit, delve, seed, share);
      else if (!down && shockReaches(shock, from, f, arena, tuning)) felledByShock(met, out, i, j, shock, tuning, emit, delve, seed, share);
    });
  });
  return out;
}
