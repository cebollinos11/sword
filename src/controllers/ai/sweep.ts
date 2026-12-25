/**
 * Leg sweeps (`legSweepRate`): when a Left or Right at the legs suits the Quarterstaff (`sweepOdds`).
 */
import { type FighterState, weaponless } from '../../sim';
import { weaponByName } from '../../tuning';
import type { Sighting } from './types';
import { type AiContext, swingReach } from './context';
import { openingLeft, ownTimings } from './sight';

/** It sweeps from up to this far (m) beyond its reach: it steps in through the Wind-up. */
const SWEEP_IN = 0.3;

/** Whether it means to sweep legs (`legSweepRate`): its Weapon in hand knocks down only with a side swing on them (`heavyBlow.legSweep`). */
const sweepsLegs = (ctx: AiContext, self: FighterState): boolean =>
  ctx.skill.legSweepRate > 0 && !weaponless(self) && weaponByName(ctx.tuning, self.weapon).heavyBlow.legSweep === true;

/**
 * The chance that it sweeps `target`'s legs with the Attack it starts now: `legSweepRate` when a sweep suits, else 0. It suits one near
 * enough, on its feet and on the ground, that stands free (Idle, or in a Block it swings round), or is committed (a missed swing or Kick, a
 * cast) for as long as a side swing takes to land. A recoil off a Block is always too short, and so is most Weapons' Recovery: the sweep
 * would land as it ends, on a Block.
 */
export function sweepOdds(ctx: AiContext, self: FighterState, target: Sighting, dist: number): number {
  if (!sweepsLegs(ctx, self) || target.airborne || dist > swingReach(ctx, self) + SWEEP_IN) return 0;
  const { kind } = target.action;
  if (kind === 'Knockdown') return 0;
  if (kind === 'Idle' || kind === 'Block') return ctx.skill.legSweepRate;
  // A side swing lands about halfway through its Release; the opening it saw Reaction Time ago has that much less left.
  const { windUpEnd, releaseEnd } = ownTimings(ctx, self, 'Left');
  const left = openingLeft(ctx, target);
  return Number.isFinite(left) && left - ctx.reactionTicks >= windUpEnd + Math.ceil((releaseEnd - windUpEnd) / 2) ? ctx.skill.legSweepRate : 0;
}
