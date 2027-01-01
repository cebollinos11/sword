/**
 * A Special ducked (event `Ducked`): it went over a crouched enemy that it would have met standing. Three can be: a hold's reach (`src/sim/hold.ts`), a Whirlwind's
 * high blade, turn by turn, and what a Special sends flying (a high Crescent Wave, a Royal Flush's card). It changes nothing in the fight: both sides are shown it.
 *
 * It is said once it is over, never while the same Special may still catch its Fighter: whom it is passing over is kept on it meanwhile (`ducking`), and dropped
 * without a word if it meets them after all, or is broken off.
 */
import { sizedTuning, type TuningData } from '../tuning';
import { standsInSweep, standsInWhirl } from './combat';
import type { DaggerSweep } from './dagger';
import { canBeStruck } from './duel';
import type { Emit } from './events';
import { CROUCHED } from './gait';
import type { FighterState } from './state';

/** Crouched past half on its own feet, and able to be struck. */
export const ducks = (f: FighterState): boolean => f.crouch >= CROUCHED && f.air === undefined && f.action.kind !== 'Knockdown' && canBeStruck(f) && f.hp > 0;

/** `f` as it would be standing. */
export const stoodUp = (f: FighterState): FighterState => ({ ...f, crouch: 0 });

/** `o` with `ducking` on it: absent when nobody is. */
export function withDucking<T extends { readonly ducking?: readonly number[] }>(o: T, ducking: readonly number[]): T {
  if (ducking.length === 0 && o.ducking === undefined) return o;
  const { ducking: _old, ...rest } = o;
  return (ducking.length > 0 ? { ...rest, ducking } : rest) as T;
}

/** Fighter `i` ducked a Special of Fighter `by`'s; nothing for one that something else has felled since. */
export function emitDucked(fighters: readonly FighterState[], i: number, by: number, tuning: TuningData, emit: Emit): void {
  const f = fighters[i]!;
  if (!canBeStruck(f) || f.hp <= 0 || f.action.kind === 'Knockdown') return;
  emit({ type: 'Ducked', fighter: i, by, point: { x: f.position.x, y: f.y + sizedTuning(tuning, f.size).fighter.height * 0.7, z: f.position.z } });
}

/** Whirlwinds going over the crouched this Tick (`before`: last Tick's Fighters; `met`: this Tick's as its blades met them), noted on `fighters`, what its blows left. */
export function duckWhirlwinds(before: readonly FighterState[], met: readonly FighterState[], fighters: readonly FighterState[], tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  fighters.forEach((f, i) => {
    const a = f.action;
    if (a.kind !== 'Whirlwind') return;
    const was = before[i]!.action;
    const turn = was.kind === 'Whirlwind' ? was.turn : 0;
    const struck = a.met?.turn === turn ? a.met.fighters : [];
    const over = met.flatMap((o, j) => (j !== i && o.team !== f.team && !struck.includes(j) && ducks(o) && standsInWhirl(before[i]!, met[i]!, stoodUp(o), tuning) ? [j] : []));
    for (const j of a.ducking ?? []) if (!over.includes(j) && !struck.includes(j)) emitDucked(fighters, j, i, tuning, emit);
    const action = withDucking(a, over);
    if (action === a) return;
    if (out === fighters) out = fighters.slice();
    (out as FighterState[])[i] = { ...f, action };
  });
  return out;
}

/**
 * Whom what a Special sent is going over, its `sweep` this Tick having `struck` whom it did; whoever it has gone past has Ducked it. Empty for anything a hand
 * threw, and (`ended`) for one that flies no further.
 */
export function duckSweep(sweep: DaggerSweep, struck: readonly number[], ended: boolean, fighters: readonly FighterState[], tuning: TuningData, emit: Emit): readonly number[] {
  const d = sweep.dagger;
  if (d.kind === undefined || !(d.kind in tuning.projectiles)) return [];
  const met = [...struck, ...(d.struck ?? [])];
  const over = fighters.flatMap((f, j) => (j !== d.owner && f.team !== d.team && !met.includes(j) && ducks(f) && standsInSweep(sweep, stoodUp(f), tuning) ? [j] : []));
  for (const j of d.ducking ?? []) if ((ended || !over.includes(j)) && !met.includes(j)) emitDucked(fighters, j, d.owner, tuning, emit);
  return ended ? [] : over;
}
