/**
 * The Rear Stab's trigger: whether an enemy stands behind a Fighter, close enough that an Attack pressed with back held drives the blade
 * straight back at it (`AttackAction.rear`). Decided here, from the Fighters' positions alone, so every peer agrees; the Controller only
 * says back is held (Intent `back`). Its aim, too: the Fighter turns its back square onto that enemy through the Wind-up (`rearAim`).
 */
import * as DMath from '../detMath';
import { weaponByName, type TuningData } from '../tuning';
import { inDuel } from './duel';
import type { FighterState } from './state';

/**
 * The nearest Fighter of another Team, still in the Duel, that stands behind `fighters[index]`: within `fighter.rearStab.cone` degrees of straight
 * behind its facing, the near side of its body within the Weapon's length plus `fighter.rearStab.reach` of the Fighter's centre, and not
 * a whole body height above or below it. Only full Fighters count, never Crowd Soldiers. `tuning` is the Fighter's own (`fighterTuning`),
 * so its Weapon's length is its Size's. Undefined if there is none, or without `fighter.rearStab`.
 */
export function rearEnemy(fighters: readonly FighterState[], index: number, tuning: TuningData): FighterState | undefined {
  const rear = tuning.fighter.rearStab;
  const f = fighters[index]!;
  if (!rear) return undefined;
  const reach = weaponByName(tuning, f.weapon).length + rear.reach;
  // Straight behind the facing (0 faces +z).
  const bx = -DMath.sin(f.facing);
  const bz = -DMath.cos(f.facing);
  const minCos = DMath.cos((rear.cone * Math.PI) / 180);
  let nearest = Infinity;
  let found: FighterState | undefined;
  fighters.forEach((o, j) => {
    if (j === index || o.team === f.team || !inDuel(o) || Math.abs(o.y - f.y) > tuning.fighter.height) return;
    const dx = o.position.x - f.position.x;
    const dz = o.position.z - f.position.z;
    const d = DMath.hypot(dx, dz);
    if (d - tuning.fighter.radius > reach || d >= nearest || d <= 1e-9 || (dx * bx + dz * bz) / d < minCos) return;
    nearest = d;
    found = o;
  });
  return found;
}

/**
 * The yaw a Fighter winding up a Rear Stab turns to: its back square onto the enemy behind it (`rearEnemy`), wherever its Controller looks,
 * so the blade, which goes straight back, goes at it. Its own facing with none there any more. It holds still from the Release on, so an
 * enemy that steps aside in time is missed.
 */
export function rearAim(fighters: readonly FighterState[], index: number, tuning: TuningData): number {
  const f = fighters[index]!;
  const at = rearEnemy(fighters, index, tuning);
  return at ? DMath.atan2(f.position.x - at.position.x, f.position.z - at.position.z) : f.facing;
}
