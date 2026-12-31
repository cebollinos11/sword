/**
 * A wave's charged swing (docs/plans/specials.md, kind `wave`): a Right Attack (even with a Weapon that has none of its own: the Rapier) wound up and held by the Special button instead of attack. Held for its
 * Special's `chargeSeconds` (and at least until the Wind-up is over) it is armed; let go armed, the swing Releases and its wave leaves with it (`src/sim/wave.ts`);
 * let go sooner, its Fighter is Idle again, nothing spent. It is committed as a Whirlwind's hold is: attack, block, kick, throw and Feints do nothing, but
 * its Fighter walks, turns, crouches and jumps as in any Wind-up, and any blow that breaks one off breaks it off.
 */
import type { TuningData, WaveSpecial } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { Intent } from '../intent';
import { hasRageFor } from '../rage';
import { specialOf } from '../special';
import type { AttackAction, FighterState, WaveCharge } from '../state';
import { attackTimings, startAttack, updateAttack } from './attack';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionContext, ActionStarter, ActionUpdate } from './types';

/** The Special `charge` is of. */
export function waveSpecialOf(charge: Pick<WaveCharge, 'name'>, tuning: Pick<TuningData, 'specials'>): WaveSpecial {
  const special = tuning.specials.specials[charge.name];
  if (special?.kind !== 'wave') throw new Error(`"${charge.name}" is not a wave`);
  return special;
}

/** How many Ticks after the press the charge of a Fighter wielding `weapon` is armed. */
export const waveArmTicks = (tuning: TuningData, weapon: string, charge: Pick<WaveCharge, 'name'>): number =>
  Math.max(secondsToTicks(waveSpecialOf(charge, tuning).chargeSeconds), attackTimings(tuning, weapon, 'Right').windUpEnd);

/** The Special button starts the charge of a Fighter whose Special is a wave, wherever it could start an Attack, with the Rage for it (spent as the wave leaves, `stepRage`). */
export const startWave: ActionStarter = (f, intent, ctx) => {
  if (intent.special !== true) return null;
  const special = specialOf(f, ctx.tuning);
  if (special?.kind !== 'wave' || !hasRageFor(f, ctx.tuning)) return null;
  const started = startAttack(f, { ...intent, attack: true, direction: 'Right' }, ctx, undefined, undefined, true);
  if (started?.action.kind !== 'Attack') return null;
  ctx.emit({ type: 'WaveCharge', fighter: ctx.fighter, phase: 'Charging' });
  return { ...started, action: { ...started.action, wave: { name: special.name, ticks: 0, ...(intent.sight && { sight: intent.sight }) } } };
};

/** One more Tick of `f`'s charge, held on or let go; null when its Attack is not one, or has let go already: from its Release on it is an Attack like any other. */
export function updateCharge(f: FighterState & { readonly action: AttackAction }, intent: Intent, ctx: ActionContext): ActionUpdate | null {
  const { wave: was, phase } = f.action;
  if (!was || phase !== 'Wind-up') return null;
  const arm = waveArmTicks(ctx.tuning, f.weapon, was);
  const held = intent.special === true;
  if (!held && was.ticks < arm) {
    ctx.emit({ type: 'WaveCharge', fighter: ctx.fighter, phase: 'Cancelled' });
    return { action: IDLE_ACTION, motion: IDLE_MOTION };
  }
  if (held && was.ticks === arm - 1) ctx.emit({ type: 'WaveCharge', fighter: ctx.fighter, phase: 'Armed' });
  // To the very Tick it leaves it follows the Player's sight, as a Throw does. The Special button stands in for attack.
  const wave: WaveCharge = { ...was, ...(held && { ticks: Math.min(arm, was.ticks + 1) }), ...(intent.sight && { sight: intent.sight }) };
  return updateAttack({ ...f, action: { ...f.action, wave } }, { ...intent, attack: held }, ctx);
}
