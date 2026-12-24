/**
 * The Primed Blade (docs/plans/primed-blade.md), a Special (kind `primed`) that is a switch rather than a move. A press of the Special button turns it
 * on or off, whatever the Fighter is doing (but not in a Bind); while it is on (`FighterState.special`), the next enemy blade it Blocks is caught in
 * a Bind (`bind.ts`) and wrenched from its wielder's hand, further off than an early Chamber sends it, and it turns off. Only that Disarm costs a Player its Rage (`stepRage`),
 * so turning it on needs the cost in hand, and switching costs nothing. It guards nothing by itself: the Block must be the right one.
 */
import type { ArenaGeometry, TuningData } from '../tuning';
import { weaponless } from './actions';
import { catchBlade } from './bind';
import { inDuel } from './duel';
import type { Emit, SimEvent } from './events';
import { mirrorDirection, type Intent } from './intent';
import { hasRageFor } from './rage';
import { specialOf, specialOn, weaponSpecial, withoutSpecial } from './special';
import type { FighterState } from './state';

/**
 * The Binds this Tick's Blocks begin (`events`): the first blade, an Attack's or a Whirlwind's, that a Fighter with its Primed Blade on Blocked
 * (`before`: as the blows met it; not a teammate's, nor a Block that broke) is caught by it (`catchBlade`), and wrenched away unless someone breaks
 * the Bind. An attacker another blow already sent reeling this Tick cannot be held: its Weapon is struck away there and then, and the Primed Blade
 * spent. A Blocker struck by another this Tick, or a blade already gone, begins nothing: it stays on.
 */
export function bindBlocked(before: readonly FighterState[], fighters: readonly FighterState[], events: readonly SimEvent[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  for (const e of events.slice()) {
    if (e.type !== 'Block' || e.broken || !specialOn(before[e.defender]!, 'primed', tuning) || !specialOn(out[e.defender]!, 'primed', tuning) || before[e.attacker]!.team === before[e.defender]!.team) continue;
    const defender = out[e.defender]!;
    if (defender.action.kind !== 'Block' || defender.hp <= 0) continue;
    // The Block's Direction is the mirror of the Attack's: the Weapon flies off the way the guard throws it.
    const caught = catchBlade(out, { attacker: e.attacker, defender: e.defender, swung: before[e.attacker]!, direction: mirrorDirection(e.direction), point: e.point }, tick, arena, tuning, emit);
    // Struck away at once (the attacker was reeling already), it is spent at once.
    const atOnce = caught !== out && caught[e.attacker]!.lost !== undefined;
    out = atOnce ? caught.map((f, i) => (i === e.defender ? withoutSpecial(f) : f)) : caught;
  }
  return out;
}

/**
 * Every Fighter's Primed Blade after a fighting Tick, by its Intent: each press of the Special button (`specialHeld` keeps a held one from
 * repeating) turns it on, with the Rage for it (`hasRageFor`; without, `stepRage` says so), or off. It goes off with the Weapon: lost, put down
 * or changed for one without it. Sheathed it stays as it was, and can be switched still unless bare hands have a Special of their own. Event `Primed`. A press counts from the next Tick's blows, and does nothing in a Bind.
 */
export function stepPrimed(fighters: readonly FighterState[], intents: readonly Intent[], tuning: TuningData, emit: Emit): readonly FighterState[] {
  return fighters.map((f, i) => {
    if (!inDuel(f)) return f;
    // Its Weapon's, in the hand or the slot, so Sheathing leaves it on; but a press goes to the Special it has now.
    const own = weaponless(f) ? null : weaponSpecial(f, tuning);
    const name = own?.kind === 'primed' ? own.name : null;
    const was = specialOn(f, 'primed', tuning);
    const pressed = name !== null && specialOf(f, tuning)?.name === name && intents[i]?.special === true;
    if (!pressed && !f.specialHeld && (name !== null || !was)) return f;
    const { specialHeld, ...rest } = f;
    const toggled = pressed && !specialHeld && f.action.kind !== 'Bind' && (was || hasRageFor(f, tuning));
    const on = name !== null && toggled !== was;
    if (on !== was) emit({ type: 'Primed', fighter: i, on });
    return { ...(on ? { ...rest, special: { name } } : withoutSpecial(rest)), ...(pressed ? { specialHeld: true as const } : {}) };
  });
}
