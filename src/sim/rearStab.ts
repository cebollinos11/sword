/**
 * The Rear Stab's trigger: whether an enemy stands behind a Fighter, close enough that an Attack pressed with back held drives the blade
 * straight back at it (`AttackAction.rear`). Decided here, from the Fighters' positions alone, so every peer agrees; the Controller only
 * says back is held (Intent `back`).
 */
import { weaponByName, type TuningData } from '../tuning';
import { inDuel } from './duel';
import type { FighterState } from './state';

/**
 * Whether a Fighter of another Team, still in the Duel, stands behind `fighters[index]`: within `fighter.rearStab.cone` degrees of straight
 * behind its facing, the near side of its body within the Weapon's length plus `fighter.rearStab.reach` of the Fighter's centre, and not
 * a whole body height above or below it. Only full Fighters count, never Crowd Soldiers. `tuning` is the Fighter's own (`fighterTuning`),
 * so its Weapon's length is its Size's. False without `fighter.rearStab`.
 */
export function rearEnemy(fighters: readonly FighterState[], index: number, tuning: TuningData): boolean {
  const rear = tuning.fighter.rearStab;
  const f = fighters[index]!;
  if (!rear) return false;
  const reach = weaponByName(tuning, f.weapon).length + rear.reach;
  // Straight behind the facing (0 faces +z).
  const bx = -Math.sin(f.facing);
  const bz = -Math.cos(f.facing);
  const minCos = Math.cos((rear.cone * Math.PI) / 180);
  return fighters.some((o, j) => {
    if (j === index || o.team === f.team || !inDuel(o) || Math.abs(o.y - f.y) > tuning.fighter.height) return false;
    const dx = o.position.x - f.position.x;
    const dz = o.position.z - f.position.z;
    const d = Math.hypot(dx, dz);
    if (d - tuning.fighter.radius > reach) return false;
    return d > 1e-9 && (dx * bx + dz * bz) / d >= minCos;
  });
}
