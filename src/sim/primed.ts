/**
 * The Primed Blade (docs/plans/primed-blade.md), a Special (kind `primed`) that is a switch rather than a move. A press of the Special button turns it
 * on or off, whatever the Fighter is doing (but not in a Bind); while it is on (`FighterState.special`), the next enemy blade it Blocks is caught in
 * a Bind (`bind.ts`) and wrenched from its wielder's hand, further off than an early Chamber sends it, and it turns off. Only that Disarm costs a Player its Rage (`stepRage`),
 * so turning it on needs the cost in hand, and switching costs nothing. A Player's needs no Block: it parries the next blade by itself, from any Direction in front
 * (`parries`, `actions/block.ts`), and catches the guard that Blocks its own Attack too (`primesEitherWay`). An AI's Block must be the right one.
 */
import type { ArenaGeometry, TuningData } from '../tuning';
import { ropeOut, weaponless } from './actions';
import { catchBlade, type Catch } from './bind';
import type { Emit, SimEvent } from './events';
import { mirrorDirection } from './intent';
import { hasRageFor } from './rage';
import { isSwitch, primesEitherWay, specialOn, switchedOn, weaponSpecial, withoutSpecial } from './special';
import type { FighterState } from './state';

/**
 * The Binds this Tick's Blocks begin (`events`): the first blade, an Attack's or a Whirlwind's, that a Fighter with its Primed Blade on Blocked
 * (`before`: as the blows met it; not a teammate's, nor a Block that broke) is caught by it (`catchBlade`), and wrenched away unless someone breaks
 * the Bind. A Player's also catches the blade that Blocked its own Attack; of two Primed Blades that meet, the Blocker's catches the other. One that
 * another blow already sent reeling this Tick cannot be held: its Weapon is struck away there and then, and the Primed Blade spent. A Fighter struck
 * by another this Tick, or a blade already gone, begins nothing: it stays on.
 */
export function bindBlocked(before: readonly FighterState[], fighters: readonly FighterState[], events: readonly SimEvent[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  const ready = (i: number) => specialOn(before[i]!, 'primed', tuning) && specialOn(out[i]!, 'primed', tuning) && out[i]!.hp > 0;
  const catches = (by: number, c: Omit<Catch, 'defender'>) => {
    const caught = catchBlade(out, { ...c, defender: by }, tick, arena, tuning, emit);
    // Struck away at once (its wielder was reeling already), the Primed Blade is spent at once.
    const atOnce = caught !== out && caught[c.attacker]!.lost !== undefined;
    out = atOnce ? caught.map((f, i) => (i === by ? withoutSpecial(f) : f)) : caught;
  };
  for (const e of events.slice()) {
    if (e.type !== 'Block' || e.broken || before[e.attacker]!.team === before[e.defender]!.team) continue;
    const { attacker: a, defender: d, direction, point } = e;
    const [swinger, blocker] = [before[a]!, before[d]!];
    // Still Blocking, or doing what its Primed Blade parried from (`parries`): a blow, or a Bind begun, has it do something else.
    const kind = out[d]!.action.kind;
    // The Block's Direction is the mirror of the Attack's: the Weapon flies off the way the guard throws it.
    if (ready(d) && (kind === 'Block' || (primesEitherWay(blocker, tuning) && (kind === 'Idle' || kind === 'Attack')))) catches(d, { attacker: a, swung: swinger, direction: mirrorDirection(direction), point });
    // The other way round: its Attack Blocked, and nothing worse, it catches the guard. (One held lying down is out of its reach.)
    const recoil = out[a]!.action;
    if (ready(a) && primesEitherWay(swinger, tuning) && blocker.action.kind === 'Block' && recoil.kind === 'Stagger' && recoil.cause === 'Blocked') catches(a, { attacker: d, swung: blocker, direction, point, guard: true });
  }
  return out;
}

/**
 * Fighter `i`'s switch, a Primed Blade, at the end of a fighting Tick (`stepSwitches`, `effect.ts`): a press of the Special button (`pressed`) turns it on, with the
 * Rage for it (`hasRageFor`; without, `stepRage` says so), or off. It goes off with the Weapon: lost, put down or changed for one without it. Sheathed it
 * stays as it was, and can be switched still unless bare hands have a Special of their own. Event `Primed`. A press counts from the next Tick's blows, and does nothing in a Bind.
 */
export function switchPrimed(f: FighterState, i: number, pressed: boolean, tuning: TuningData, emit: Emit): FighterState {
  // Its Weapon's, in the hand or the slot, so Sheathing leaves it on.
  const own = weaponless(f) ? null : weaponSpecial(f, tuning);
  const mine = own && isSwitch(own.kind) ? own : null;
  const current = switchedOn(f, tuning);
  const was = current !== null;
  const toggled = pressed && f.action.kind !== 'Bind' && f.action.kind !== 'Hold' && !ropeOut(f) && (was || hasRageFor(f, tuning));
  // (Another Weapon's switch does not carry on the last one's.)
  const on = mine !== null && toggled !== was && (!was || current.name === mine.name);
  if (on === was) return f;
  emit({ type: 'Primed', fighter: i, on });
  return on ? { ...f, special: { name: mine!.name } } : withoutSpecial(f);
}
