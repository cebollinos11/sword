/**
 * Poise (docs/plans/poise.md): an armoured Fighter's armour soaks Hits that would Stagger it. A Fighter with a `poise` Mod of N has N points;
 * a blade or Throwable Hit that wounds it spends 1 (a Heavy Blow, or a Throwable that knocks down, `fighter.poise.heavyCost`). While the Hit leaves points, it is soaked:
 * the Fighter takes the damage but carries on with its Action, and a Heavy Blow does not knock it down. The Hit that spends the last point
 * breaks the Poise: it Staggers (or, a Heavy Blow, knocks down) as any Hit does, and the Poise stays empty (every Hit Staggers as ever)
 * until `fighter.poise.resetSeconds` pass from the break. Spent but not broken, it is full again once `resetSeconds` pass with no Hit on it.
 * Only these Hits read it: a Kick, a Block Break, a Chamber, a Recoil, a Hit in the air, a Whirlwind's Knockdown and a Landing are what they
 * always were, and a teammate's blade (no damage) never Staggers an armoured Fighter and spends nothing.
 *
 * Simulated as a count and a Tick (`FighterState.poise`): whether it has come back is a closed form of the Tick, so nothing steps it.
 */
import type { TuningData } from '../tuning';
import { secondsToTicks } from './constants';
import type { Emit } from './events';
import { poiseOf } from './mods';
import type { FighterState } from './state';
import type { Vec3 } from './vec';

/** Poise points `f` has left on Tick `tick`: its `poise` Mod less what it has spent, or all of it once its reset time has passed. 0 for a Fighter without armour. */
export function poiseLeft(f: Pick<FighterState, 'mods' | 'poise'>, tick: number, tuning: Pick<TuningData, 'fighter'>): number {
  const max = poiseOf(f);
  const rule = tuning.fighter.poise;
  if (max === 0 || !rule) return 0;
  const spent = f.poise && tick - f.poise.tick < secondsToTicks(rule.resetSeconds) ? f.poise.spent : 0;
  return Math.max(0, max - spent);
}

/** What a wounding Hit did to a Fighter's Poise: `soaked`, it does not Stagger (nor a Heavy Blow knock it down); otherwise the Hit lands as ever. */
export interface PoiseHit {
  readonly fighter: FighterState;
  readonly soaked: boolean;
}

/**
 * Fighter `index` (`f`, already wounded) takes a Hit at `point` on Tick `tick`, a Heavy Blow when `heavy`: it spends Poise if it has any, and the
 * Hit is soaked while that leaves some. Emits `Poise` whenever it had Poise to spend. A Fighter without armour is handed back as it is, not soaked.
 */
export function spendPoise(f: FighterState, index: number, heavy: boolean, point: Vec3, tick: number, tuning: TuningData, emit: Emit): PoiseHit {
  const left = poiseLeft(f, tick, tuning);
  if (left === 0) return { fighter: f, soaked: false };
  const cost = heavy ? tuning.fighter.poise!.heavyCost : 1;
  const max = poiseOf(f);
  if (cost >= left) {
    // Broken: the Hit Staggers (or knocks down), and the Poise stays empty until its reset time has passed from this Hit. Hits on it
    // meanwhile find no Poise (`left` 0 above), so they Stagger as ever and do not restart the timer.
    emit({ type: 'Poise', fighter: index, point, left: 0, max, broken: true });
    return { fighter: { ...f, poise: { spent: max, tick } }, soaked: false };
  }
  emit({ type: 'Poise', fighter: index, point, left: left - cost, max, broken: false });
  return { fighter: { ...f, poise: { spent: max - left + cost, tick } }, soaked: true };
}

/** Whether `f` is armoured (a `poise` Mod, with the Poise rule in Tuning Data): a teammate's blade never Staggers it. */
export const armoured = (f: Pick<FighterState, 'mods'>, tuning: Pick<TuningData, 'fighter'>): boolean => poiseOf(f) > 0 && tuning.fighter.poise !== undefined;
