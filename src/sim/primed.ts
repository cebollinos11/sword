/**
 * The Primed Blade (docs/plans/primed-blade.md): the Arming Sword's Special, a switch rather than a move. A press of the Special button turns it
 * on or off, whatever the Fighter is doing (but not in a Bind); while it is on (`FighterState.primed`), the next enemy blade it Blocks is caught in
 * a Bind (`bind.ts`) and wrenched from its wielder's hand, further off than an early Chamber sends it, and it turns off. Only that Disarm costs a Player its Rage (`stepRage`),
 * so turning it on needs the cost in hand, and switching costs nothing. It guards nothing by itself: the Block must be the right one.
 */
import { weaponByName, type ArenaGeometry, type TuningData } from '../tuning';
import { weaponless } from './actions';
import { startBind } from './bind';
import { canBeDisarmed, disarmFighter } from './disarm';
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
 * The Binds this Tick's Blocks begin (`events`): the first blade, an Attack's or a Whirlwind's, that a Fighter with its Primed Blade on Blocked
 * (`before`: as the blows met it; not a teammate's, nor a Block that broke) is caught by it (`startBind`), and wrenched away unless someone breaks
 * the Bind. An attacker another blow already sent reeling this Tick cannot be held: its Weapon is struck away there and then, and the Primed Blade
 * spent. A Blocker struck by another this Tick, or a blade already gone, begins nothing: it stays on.
 */
export function bindBlocked(before: readonly FighterState[], fighters: readonly FighterState[], events: readonly SimEvent[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  for (const e of events.slice()) {
    if (e.type !== 'Block' || e.broken || !before[e.defender]!.primed || !out[e.defender]!.primed || before[e.attacker]!.team === before[e.defender]!.team) continue;
    const [attacker, defender] = [out[e.attacker]!, out[e.defender]!];
    if (defender.action.kind !== 'Block' || defender.hp <= 0 || !canBeDisarmed(attacker)) continue;
    // The Block's Direction is the mirror of the Attack's: the Weapon flies off the way the guard throws it.
    const direction = mirrorDirection(e.direction);
    if (attacker.action.kind === 'Whirlwind' || (attacker.action.kind === 'Stagger' && attacker.action.cause === 'Blocked')) {
      out = startBind(out, e.attacker, e.defender, before[e.attacker]!, direction, e.point, tuning, emit);
      continue;
    }
    const struck = disarmFighter(out, e.attacker, e.defender, tick, arena, tuning, emit, { point: e.point, direction, distance: tuning.disarm.primedDistance, primed: true });
    out = out.map((f, i) => (i === e.attacker ? struck : i === e.defender ? unprimed(f) : f));
  }
  return out;
}

/**
 * Every Fighter's Primed Blade after a fighting Tick, by its Intent: each press of the Special button (`specialHeld` keeps a held one from
 * repeating) turns it on, with the Rage for it (`hasRageFor`; without, `stepRage` says so), or off. It goes off with the Weapon: lost, put down
 * or changed for one without it. Sheathed it stays as it was. Event `Primed`. A press counts from the next Tick's blows, and does nothing in a Bind.
 */
export function stepPrimed(fighters: readonly FighterState[], intents: readonly Intent[], tuning: TuningData, emit: Emit): readonly FighterState[] {
  return fighters.map((f, i) => {
    if (!inDuel(f)) return f;
    const able = canPrime(f, tuning) && !weaponless(f);
    const pressed = able && intents[i]?.whirlwind === true;
    if (!pressed && !f.specialHeld && (able || !f.primed)) return f;
    const { specialHeld, primed, ...rest } = f;
    const toggled = pressed && !specialHeld && f.action.kind !== 'Bind' && (primed || hasRageFor(f, tuning));
    const on = able && (toggled ? !primed : primed === true);
    if (on !== (primed === true)) emit({ type: 'Primed', fighter: i, on });
    return { ...rest, ...(on ? { primed: true as const } : {}), ...(pressed ? { specialHeld: true as const } : {}) };
  });
}
