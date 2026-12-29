/**
 * Timed effects (docs/plans/specials.md, kind `effect`): a Special that starts on the press, whatever its Fighter is doing, mid-swing too, and holds its
 * flags (`EffectFlags`) for `seconds`. It is no Action. It runs on `FighterState.special`, and every rule asks that for the flag it is about (`effectOn`), so
 * any mix of flags works with any Weapon:
 *
 * - `swingSpeed`, `noRecovery` and `fullSpinUp`: `src/sim/actions/attack.ts` (and `paceTuning`, `src/sim/tempo.ts`);
 * - `unblockable`: `blocksAttack`;
 * - `invulnerable`: `absorbs` (`src/sim/wound.ts`), read by every blow in `combat.ts`, a Landing and a Bind;
 * - `lifeSteal`: `resolveContacts`.
 *
 * A press does nothing while an effect runs, in a Bind or a hold, or while its Fighter is Staggered or knocked down: it is a thing done, not a way out of a
 * blow already taken. A Player pays its cost as it starts, and earns no Rage while it runs (`stepRage`). It is counted by the Tick, so Hit-stop does not
 * stretch it, and lasts while Sheathed. It ends at its Tick (`until`), with its Fighter, or with the Weapon it came from (lost or changed for another); a new
 * Duel or Floor starts without it.
 */
import type { TuningData } from '../tuning';
import { ropeOut, weaponless } from './actions';
import { secondsToTicks } from './constants';
import type { Emit } from './events';
import type { Intent } from './intent';
import { inDuel } from './duel';
import { switchPrimed } from './primed';
import { hasRageFor } from './rage';
import { effectOn, effectSeconds, isSwitch, specialOf, switchedOn, weaponSpecial, withoutSpecial } from './special';
import type { FighterState } from './state';

/** Whether `f`'s running effect still has its Fighter and its Weapon (for one with an inventory to change it from, another of the kind with another Special is not it), and Ticks left after Tick `tick`. */
function lasts(f: FighterState, tick: number, tuning: TuningData): boolean {
  const { name, until, weapon } = f.special!;
  return inDuel(f) && f.hp > 0 && until !== undefined && tick < until && (weapon === undefined || (weapon === f.weapon && !weaponless(f) && (!f.inventory || weaponSpecial(f, tuning)?.name === name)));
}

/** The effects that are over by the end of Tick `tick`, ended (event `Effect`). The same Fighters when none is. */
export function endEffects(fighters: readonly FighterState[], tick: number, tuning: TuningData, emit: Emit): readonly FighterState[] {
  if (!fighters.some((f) => f.special && effectOn(f, tuning) && !lasts(f, tick, tuning))) return fighters;
  return fighters.map((f, i) => {
    if (!effectOn(f, tuning) || lasts(f, tick, tuning)) return f;
    emit({ type: 'Effect', fighter: i, name: f.special!.name, on: false });
    return withoutSpecial(f);
  });
}

/** `f` (Fighter `i`) with the effect it has starting on Tick `tick`, paid for: it runs from the next Tick. A Slow does not outlast an invulnerable one's start. */
function startEffect(f: FighterState, i: number, tick: number, tuning: TuningData, emit: Emit): FighterState {
  const special = specialOf(f, tuning);
  if (special?.kind !== 'effect' || f.action.kind === 'Bind' || f.action.kind === 'Hold' || f.action.kind === 'Stagger' || f.action.kind === 'Knockdown' || ropeOut(f) || !hasRageFor(f, tuning)) return f;
  const { name, cost, invulnerable } = special;
  const was = switchedOn(f, tuning);
  if (was) emit({ type: 'Primed', fighter: i, on: false });
  emit({ type: 'Effect', fighter: i, name, on: true });
  const { slow, ...rest } = f;
  return {
    ...rest,
    ...(slow && !invulnerable && { slow }),
    ...(f.rage && { rage: { ...f.rage, points: f.rage.points - cost } }),
    special: { name, until: tick + secondsToTicks(effectSeconds(f, special, tuning)), ...(tuning.specials.unarmed !== undefined && f.sheathed ? {} : { weapon: f.weapon }) },
  };
}

/**
 * Every Fighter's switched Special (`FighterState.special`) at the end of fighting Tick `tick`, after its Rage: the effects that are over end, then each
 * press of the Special button (`specialHeld` keeps a held one from repeating) turns a switch (a Primed Blade) on or off or starts an effect, on the Rage that is left. It counts
 * from the next Tick on. The other kinds are Actions, started from the Intent by `updateAction`.
 */
export function stepSwitches(fighters: readonly FighterState[], intents: readonly Intent[], tick: number, tuning: TuningData, emit: Emit): readonly FighterState[] {
  return endEffects(fighters, tick, tuning, emit).map((f, i) => {
    if (!inDuel(f)) return f;
    const special = specialOf(f, tuning);
    // While bare hands have no Special of their own, the Weapon's needs the Weapon, in hand or in its slot.
    const has = special !== null && !(weaponless(f) && special === weaponSpecial(f, tuning));
    // A cast or a hold starts from the Intent, but a held button must not start the next: it counts as held from its start on (before, it still waits to start).
    const once = (special !== null && isSwitch(special.kind)) || special?.kind === 'effect' || ((special?.kind === 'cast' || special?.kind === 'hold') && (f.specialHeld === true || f.action.kind === 'Cast' || f.action.kind === 'Hold'));
    const held = has && once && intents[i]?.special === true;
    const pressed = held && !f.specialHeld && !effectOn(f, tuning);
    const switched = switchPrimed(f, i, pressed && isSwitch(special.kind), tuning, emit);
    const next = pressed && special.kind === 'effect' ? startEffect(switched, i, tick, tuning, emit) : switched;
    if (held === (f.specialHeld === true)) return next;
    const { specialHeld: _held, ...rest } = next;
    return held ? { ...rest, specialHeld: true } : rest;
  });
}
