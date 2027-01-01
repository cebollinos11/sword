/**
 * Stomps (`stompRate`): bringing its foot down on its focus while that lies in a Knockdown (`stompDowned`). A giant's at one on its feet is `attack.ts`'s (`kicks`).
 */
import * as DMath from '../../detMath';
import { type FighterState, IDLE_INTENT, type Intent, kickForm, kickTimings, lyingTick, lyingSpot, stompMeasures, type SimState, TICK_SECONDS, type Vec2 } from '../../sim';
import { isGiant } from '../../tuning';
import type { Enemy, Sighting } from './types';
import { type AiContext, chance, swingReach, unit, world } from './context';
import { answerTo } from './specialSeen';
import { pathIsSafe } from './safety';

/** It presses the Kick from this far (m) inside `kick.stompRange`: what it sees is a Reaction Time old. */
const STOMP_IN = 0.2;

/** It Stomps no one with another enemy on its feet within this far (m) beyond that one's reach (nor within a Stomp's own, where the Kick would go to that one instead): a Stomp is long and it cannot defend. */
const STOMP_CLEAR = 0.5;

/** Ticks `o`, as it was seen, still lay before it got up of itself; 0 when it was getting up, rolling away or in the air. */
export function liesFor(ctx: AiContext, o: Sighting): number {
  const a = o.action;
  if (a.kind !== 'Knockdown' || o.airborne) return 0;
  const { knockdownTicks } = ctx.tuning.kick;
  if (a.phase === 'Falling') return lyingTick(ctx.tuning, o.weapon) - o.motionTick + knockdownTicks;
  return a.phase === 'Down' ? knockdownTicks - a.ticks : 0;
}

/**
 * Its Stomp on `target`, seen lying on its level at Tick `seenTick`: it walks up to the body, faces it and Kicks, if the foot lands before
 * the target gets up, the way there is safe ground and no other enemy stands near enough to punish it. Rolled at `stompRate` once per
 * Knockdown it has such a chance at, and kept (`Memory.stomp`). Null when it does not. Draws only when it could.
 */
export function stompDowned(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, fighter: number, seenTick: number, enemies: readonly Enemy[]): Intent | null {
  if (ctx.skill.stompRate <= 0 || answerTo(ctx, target)?.spare) return null;
  const lies = seenTick + liesFor(ctx, target) - state.tick;
  if (lies <= 0) return null;
  const spot = lyingSpot(self.position, target);
  const measures = stompMeasures(self, ctx.tuning);
  const walk = Math.max(0, spot.distance - (measures.range - STOMP_IN));
  const { windUpEnd } = kickTimings(ctx.tuning, self.weapon, kickForm(self, true));
  if (Math.ceil(walk / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS)) + windUpEnd > lies) return null;
  // (A giant's shakes off whoever stands near.)
  if (!isGiant(self.size) && enemies.some(({ o, i, flat, level }) => i !== fighter && level && o.action.kind !== 'Knockdown' && flat <= Math.max(measures.range, swingReach(ctx, o) + STOMP_CLEAR))) return null;
  const toward: Vec2 = unit({ x: DMath.sin(spot.bearing), z: DMath.cos(spot.bearing) });
  const { tuning, arena } = world(ctx, state);
  if (!pathIsSafe(arena, tuning, self.position, self.y, toward, Math.max(0, spot.distance - measures.reach))) return null;

  const rolled = ctx.memory.stomp;
  if (!rolled || rolled.fighter !== fighter || state.tick > rolled.until) ctx.memory.stomp = { fighter, until: state.tick + lies, go: chance(ctx, ctx.skill.stompRate) };
  if (!ctx.memory.stomp!.go) return null;
  const there = { ...IDLE_INTENT, face: spot.bearing };
  return walk > 0 ? { ...there, move: toward } : { ...there, kick: true };
}
