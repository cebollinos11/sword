/**
 * Whether a Warband (docs/plans/delver.md, Stage 3) knows of the party, and its modes. Apart from `warband.ts` so the Crowd step can ask
 * without loading the Warbands' brain, which loads the Crowd.
 */
import type { BattleTuning } from '../tuning';
import type { CrowdState } from './crowd';

/** A Warband's mode: holding its post, walking its loop, following a party Fighter it saw, or walking home. */
export const GUARD = 0;
export const PATROL = 1;
export const CHASE = 2;
export const RETURN = 3;

/**
 * Whether Warband q of a Floor's Crowd is unaware of the party (docs/plans/delver.md, Stage 3, "Stealth"): it GUARDS or PATROLS and has not
 * broken (`squad.moraleThreshold` of the Soldiers it deployed with). A chasing, returning or broken Warband is aware. Its promoted Soldiers
 * are `Unaware` (`SoldierRole`): they hold no Attack Slot and fight no one until it is alerted.
 */
export function warbandUnaware(crowd: Pick<CrowdState, 'warbands' | 'squads'>, battle: BattleTuning, q: number): boolean {
  const w = crowd.warbands;
  if (!w || q < 0 || q >= w.mode.length) return false;
  const mode = w.mode[q];
  return (mode === GUARD || mode === PATROL) && crowd.squads.living[q]! >= battle.squad.moraleThreshold * w.size[q]!;
}

/**
 * A guard that takes ground (`MarkerPoint.ground`) and has noticed the party stands on it first (`delver.floor.posts.hold`): it CHASES, `near` is the
 * Tick that stand or its short leash ends by at the latest, and `leg` which: STAND, on its ground until the party is close; LEASHED, fighting on a
 * short leash round it; BACK, on that leash with the party beyond it, on its ground again. `near` -1: an ordinary chase.
 */
export const STAND = 0;
export const LEASHED = 1;
export const BACK = 2;

/** Whether Warband q, aware of the party, stands on its ground on `tick` (STAND or BACK above): its Soldiers keep their places, facing the party. */
export function warbandStands(crowd: Pick<CrowdState, 'warbands'>, q: number, tick: number): boolean {
  const w = crowd.warbands;
  return w !== undefined && q >= 0 && q < w.mode.length && w.mode[q] === CHASE && w.near[q]! > tick && w.leg[q] !== LEASHED;
}

/** Whether Soldier i keeps its place in its Warband's Formation on `tick`: its Warband is unaware (`soldierUnaware`) or stands on its ground (`warbandStands`). Such a Soldier is promoted `Unaware`: it holds no Attack Slot. */
export function soldierPosted(crowd: Pick<CrowdState, 'warbands' | 'squads' | 'squad'>, battle: BattleTuning, i: number, tick: number): boolean {
  return soldierUnaware(crowd, battle, i) || warbandStands(crowd, crowd.squad[i] ?? -1, tick);
}

/** Whether Soldier i of a Crowd is unaware of the party: a Soldier of an unaware Warband (`warbandUnaware`). Never in a Battle, nor a Soldier of no Warband (a traitor's). */
export function soldierUnaware(crowd: Pick<CrowdState, 'warbands' | 'squads' | 'squad'>, battle: BattleTuning, i: number): boolean {
  return crowd.warbands !== undefined && warbandUnaware(crowd, battle, crowd.squad[i] ?? -1);
}
