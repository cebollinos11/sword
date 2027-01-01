/**
 * The Sword and Shield (docs/plans/sword-and-shield.md, section 6): playing with a shield (`shieldOf`, `guardUp`, `answerKickWithShield`)
 * and against one (`raisedShield`, `flankOpen`, `kicks` in `attack.ts`).
 *
 * A shield Blocks every Direction once it has been held `shield.raiseSeconds` (ADR 0031), so its bearer never reads a Direction: what it
 * has to get right is when. Seeing a Wind-up only a Reaction Time late, a slow AI would raise its shield too late to count, so it
 * keeps it raised while its focus stands near enough to swing at it (`guardUp`), lowering it to swing; its mistake is a shield lowered
 * or raised too late for the blow (`defence.ts`, `planDefence`). Against a raised shield it does not Feint (nothing to Feint around),
 * Kicks it, moving or not and more behind a raised shield (a Kick always knocks a shield-bearer down), and with `shieldFlank` circles at a full walk and swings
 * at once at a shield seen turned away.
 */
import * as DMath from '../../detMath';
import { type FighterState, type Intent, secondsToTicks, type Vec2, weaponless } from '../../sim';
import { hasShield, type WeaponShield } from '../../tuning';
import type { Sighting } from './types';
import { type AiContext, chance, guardOf, swingReach, thrustReach } from './context';

/**
 * It keeps its shield up while its focus stands within the focus's reach (a Thrust's) and this far (m) beyond: as near as a step in and
 * swing (SWING_IN) starts from, short of its hovering spacing beyond the longer reach (HOVER_MARGIN), so it walks its spacing at full speed.
 */
const GUARD_MARGIN = 0.2;

/** A raised shield in its Kick range is Kicked this many times as readily as a moving Fighter (`kicks`). */
export const SHIELD_KICK_RATE = 3;

/** With `shieldFlank`, the chance per Tick that it swings at once at a shield it sees turned away from it, in its reach. */
const FLANK_SWING = 0.5;

/** `f`'s Weapon's shield, or undefined for a Weapon without one, or no Weapon. */
export function shieldOf(ctx: AiContext, f: Pick<FighterState, 'weapon' | 'inventory' | 'noWeapon' | 'lost'>): WeaponShield | undefined {
  return weaponless(f) ? undefined : hasShield(ctx.tuning, f.weapon);
}

/** The Ticks a shield Block must be held before it counts. */
export function raiseTicks(shield: WeaponShield): number {
  return secondsToTicks(shield.raiseSeconds);
}

/** Whether `o` is seen holding a raised shield: a shield-bearer's Block held `shield.raiseSeconds` (as seen). */
export function raisedShield(ctx: AiContext, o: Sighting): boolean {
  const shield = shieldOf(ctx, o);
  return !!shield && o.action.kind === 'Block' && o.action.age >= raiseTicks(shield);
}

/**
 * Whether `o` bears a shield and is seen guarding with it: in a Block (raised yet or not), or holding a guard as it rises from a Knockdown.
 * Its guard covers every Direction, so there is nothing to Feint around.
 */
export function shieldBlock(ctx: AiContext, o: Sighting): boolean {
  return guardOf(o.action) !== null && !!shieldOf(ctx, o);
}

/**
 * Its shield guard (`guardUp`): with a shield, level with its focus (seen able to swing: not Sheathed, not in an opening), standing on the
 * ground and within the focus's reach + GUARD_MARGIN, it holds its shield raised (`intent` with block). Null when it does not.
 */
export function guardUp(ctx: AiContext, self: FighterState, target: Sighting, dist: number, open: boolean, intent: Intent): Intent | null {
  if (!shieldOf(ctx, self) || self.air || self.sheathed || open || target.airborne) return null;
  if (dist > swingReach(ctx, target) + thrustReach(ctx, target) + GUARD_MARGIN) return null;
  const own = self.action;
  return { ...intent, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
}

/**
 * A Kick coming at a shield-bearer: it is knocked down moving or not, so standing still does not help. It lowers its shield and backs
 * out of the Kick's reach (`back`: away from the kicker, unless that steps off a ledge). An Attack already pressed through the lowering
 * (`pendingSwing`) it presses on; its own Attack under way it plays on. Null: not a shield-bearer, or another Action is under way.
 */
export function answerKickWithShield(ctx: AiContext, self: FighterState, base: Intent, back: () => Intent): Intent | null {
  if (!shieldOf(ctx, self)) return null;
  const own = self.action;
  if (own.kind === 'Attack') return base;
  if (own.kind !== 'Idle' && own.kind !== 'Block') return null;
  return pendingSwing(ctx, self, base) ?? back();
}

/**
 * Its shield just stopped a blow (its own Block Impact, on the first Tick it can act after the hit-stop: it feels it, no Reaction Time), its focus in its reach: rolled at
 * `punish`, it counters at once, lowering its shield to swing (held through the lowering, `pendingSwing`), as the attacker recoils. Seeing
 * the recoil only a Reaction Time later, the lowering and its Wind-up would come too late. Null when it does not.
 */
export function counterSwing(ctx: AiContext, self: FighterState, dist: number, swing: () => Intent): Intent | null {
  if (!shieldOf(ctx, self) || self.hitStop || ctx.skill.aggression <= 0) return null;
  if (self.action.kind !== 'Block' || self.blockImpact?.tick !== 0) return null;
  if (dist > swingReach(ctx, self) || !chance(ctx, ctx.skill.punish)) return null;
  return swing();
}

/**
 * An Attack it pressed from its shield Block (`AttackPlan.lowering`), refused while it lowers the shield (`shield.lowerSeconds`): Idle, it
 * keeps attack held, so the Attack starts as the lowering ends. Once anything else is under way (the Attack, or a Stagger), the plan is
 * no longer `lowering`. Null when there is none.
 */
export function pendingSwing(ctx: AiContext, self: FighterState, base: Intent): Intent | null {
  const plan = ctx.memory.attackPlan;
  if (!plan?.lowering || self.action.kind === 'Block') return null;
  if (self.action.kind !== 'Idle') {
    const { lowering: _done, ...rest } = plan;
    ctx.memory.attackPlan = rest;
    return null;
  }
  return { ...base, attack: true, direction: plan.direction, ...(plan.rear && { back: true }) };
}

/**
 * Whether `o`, a shield-bearer seen in a Block, is seen facing away from `self` beyond the Block's arc (`block.facingHalfAngle`): its
 * shield guards nothing on this side.
 */
export function flankOpen(ctx: AiContext, self: { readonly position: Vec2 }, o: Sighting): boolean {
  if (!shieldBlock(ctx, o)) return false;
  const dx = self.position.x - o.position.x;
  const dz = self.position.z - o.position.z;
  const d = DMath.hypot(dx, dz);
  if (d < 1e-6) return false;
  const cos = (DMath.sin(o.facing) * dx + DMath.cos(o.facing) * dz) / d;
  return cos < DMath.cos((ctx.tuning.block.facingHalfAngle * Math.PI) / 180);
}

/** With `shieldFlank`: whether it swings now at `o`'s open flank in its reach (FLANK_SWING per Tick; draws only when the flank is open in reach). */
export function swingsAtFlank(ctx: AiContext, self: FighterState, o: Sighting, dist: number): boolean {
  if (ctx.skill.shieldFlank <= 0 || dist > swingReach(ctx, self) || !flankOpen(ctx, self, o)) return false;
  return chance(ctx, ctx.skill.shieldFlank * FLANK_SWING);
}
