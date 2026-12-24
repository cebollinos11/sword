/**
 * The Primed Blade (docs/plans/primed-blade.md): the Arming Sword's Special, a switch rather than a move. A press of the Special button turns it
 * on or off, whatever the Fighter is doing; while it is on (`FighterState.primed`), the next enemy blade it Blocks is struck from its wielder's
 * hand (`disarmFighter`), further off than an early Chamber sends it, and it turns off. Only that Disarm costs a Player its Rage (`stepRage`),
 * so turning it on needs the cost in hand, and switching costs nothing. It guards nothing by itself: the Block must be the right one.
 */
import { weaponByName, type ArenaGeometry, type TuningData } from '../tuning';
import { weaponless } from './actions';
import { disarmFighter } from './disarm';
import { inDuel } from './duel';
import type { Emit, SimEvent } from './events';
import { mirrorDirection, type Intent } from './intent';
import { hasRageFor } from './rage';
import type { FighterState } from './state';

/** Whether `f`'s Weapon has the Primed Blade for its Special. */
export const canPrime = (f: Pick<FighterState, 'weapon'>, tuning: Pick<TuningData, 'weapons'>): boolean => weaponByName(tuning, f.weapon).special === 'Primed Blade';

/** `f` with its Primed Blade off. */
export function unprimed(f: FighterState): FighterState {
  if (f.primed === undefined) return f;
  const { primed: _off, ...rest } = f;
  return rest;
}

/**
 * The Disarms of this Tick's Blocks (`events`): the first blade, an Attack's or a Whirlwind's, that a Fighter with its Primed Blade on Blocked
 * (`before`: as the blows met it; not a teammate's, nor a Block that broke) loses its wielder its Weapon, `disarm.primedDistance` away, and turns
 * the Primed Blade off. The event `Disarmed` says so (`primed`), which is what `stepRage` charges for. Nothing to strike away: it stays on.
 */
export function disarmBlocked(before: readonly FighterState[], fighters: readonly FighterState[], events: readonly SimEvent[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  for (const e of events.slice()) {
    if (e.type !== 'Block' || e.broken || !before[e.defender]!.primed || !out[e.defender]!.primed || before[e.attacker]!.team === before[e.defender]!.team) continue;
    // The Block's Direction is the mirror of the Attack's: the Weapon flies off the way the guard threw it.
    const struck = disarmFighter(out, e.attacker, e.defender, tick, arena, tuning, emit, { point: e.point, direction: mirrorDirection(e.direction), distance: tuning.disarm.primedDistance, primed: true });
    if (struck === out[e.attacker]) continue;
    out = out.map((f, i) => (i === e.attacker ? struck : i === e.defender ? unprimed(f) : f));
  }
  return out;
}

/**
 * Every Fighter's Primed Blade after a fighting Tick, by its Intent: each press of the Special button (`specialHeld` keeps a held one from
 * repeating) turns it on, with the Rage for it (`hasRageFor`; without, `stepRage` says so), or off. It goes off with the Weapon: lost, put down
 * or changed for one without it. Sheathed it stays as it was. Event `Primed`. A press counts from the next Tick's blows.
 */
export function stepPrimed(fighters: readonly FighterState[], intents: readonly Intent[], tuning: TuningData, emit: Emit): readonly FighterState[] {
  return fighters.map((f, i) => {
    if (!inDuel(f)) return f;
    const able = canPrime(f, tuning) && !weaponless(f);
    const pressed = able && intents[i]?.whirlwind === true;
    if (!pressed && !f.specialHeld && (able || !f.primed)) return f;
    const { specialHeld, primed, ...rest } = f;
    const toggled = pressed && !specialHeld && (primed || hasRageFor(f, tuning));
    const on = able && (toggled ? !primed : primed === true);
    if (on !== (primed === true)) emit({ type: 'Primed', fighter: i, on });
    return { ...rest, ...(on ? { primed: true as const } : {}), ...(pressed ? { specialHeld: true as const } : {}) };
  });
}
