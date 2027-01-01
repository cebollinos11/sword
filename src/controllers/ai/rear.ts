/**
 * Its own Rear Stab (`rearStabRate`): stabbing back at an enemy behind it, rather than turning round to face it (`stabBack`).
 */
import * as DMath from '../../detMath';
import type { FighterState, Intent, Vec2 } from '../../sim';
import { weaponByName } from '../../tuning';
import type { Ally, Enemy } from './types';
import { type AiContext, attacksOf, chance, guardOf, unit } from './context';
import { answerTo } from './specialSeen';
import { flankOpen, shieldBlock, shieldOf } from './shield';

/** It stabs at one seen this far (m) inside the reach that makes a Rear Stab, and this many degrees inside its cone: what it sees is a Reaction Time old. */
const REAR_IN = 0.1;
const CONE_IN = 10;

/** A mate within this far (m) of the blade's line, on the way, would be stabbed too. */
const MATE_WIDE = 0.6;

/**
 * Attack with back held, facing as `base` does, when an enemy stands behind it near enough for a Rear Stab (`fighter.rearStab`), on its level and
 * on its feet, with no Thrust Block or shield raised at it, and no mate in the blade's way: at `rearStabRate` per Tick. Null when it does not.
 * From its shield's Block the plan holds the press while the shield comes down (`pendingSwing`). It draws only when it could, and only that
 * roll: the Simulation turns its back onto the enemy.
 */
export function stabBack(ctx: AiContext, self: FighterState, enemies: readonly Enemy[], mates: readonly Ally[], base: Intent): Intent | null {
  const rear = ctx.tuning.fighter.rearStab;
  const own = self.action.kind;
  // Its shield raised, or still coming down: the press is refused until it is down.
  const guarding = shieldOf(ctx, self) !== undefined && (own === 'Block' || self.shieldLoweredAt !== undefined);
  if (ctx.skill.rearStabRate <= 0 || ctx.skill.aggression <= 0 || !rear || self.air || self.sheathed || (own !== 'Idle' && !guarding)) return null;
  const reach = weaponByName(ctx.tuning, self.weapon).length * (self.size?.height ?? 1) + rear.reach + ctx.tuning.fighter.radius - REAR_IN;
  const minCos = DMath.cos((Math.max(0, rear.cone - CONE_IN) * Math.PI) / 180);
  const back: Vec2 = { x: -DMath.sin(self.facing), z: -DMath.cos(self.facing) };
  const at = enemies.find(({ o, flat, level }) => {
    if (!level || flat > reach || flat < 1e-6 || o.airborne || o.action.kind === 'Knockdown' || answerTo(ctx, o)?.spare) return false;
    // It aims at the nearest behind it, so a guard there it leaves be, whoever else stands further back.
    return ((o.position.x - self.position.x) * back.x + (o.position.z - self.position.z) * back.z) / flat >= minCos;
  });
  if (!at || guardOf(at.o.action) === 'Thrust' || (shieldBlock(ctx, at.o) && !flankOpen(ctx, self, at.o))) return null;
  const way = unit({ x: at.o.position.x - self.position.x, z: at.o.position.z - self.position.z });
  const inTheWay = mates.some(({ o }) => {
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    const along = x * way.x + z * way.z;
    return along > 0 && along <= reach && Math.abs(x * way.z - z * way.x) <= MATE_WIDE;
  });
  if (inTheWay || !chance(ctx, ctx.skill.rearStabRate)) return null;
  const direction = attacksOf(ctx, self).includes('Thrust') ? 'Thrust' : attacksOf(ctx, self)[0]!;
  ctx.memory.feintPlan = null;
  ctx.memory.attackPlan = guarding ? { direction, holdUntil: -1, reFeintRolled: true, chainRolled: true, chain: null, chainHeld: false, holdJumpUntil: -1, whiff: false, team: false, lowering: true, rear: true } : null;
  return { ...base, attack: true, back: true, direction };
}
