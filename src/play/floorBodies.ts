import { soldierBody, type CrowdState, type SimState } from '../sim';
import { arenaTuning, floorTroops } from '../sim/delver';
import type { TuningData } from '../tuning';

/**
 * The Body each Fighter slot of a Delver Run's Floor wears (docs/plans/delver.md, Stage 3): the party's slots (the first `party`) keep
 * the Lineup's choice in `chosen` (none for an AI), and a Pool slot a Soldier is bound to wears that Soldier's Body (`bodyOf`, as a Battle's
 * `battleBodies` does), so a promoted enemy is drawn as the Troop it was. The Companion's slot (`companion.slot`, `companionSlot`) wears
 * `companion.body`, its Troop's Body (`companionBody`). An unbound Pool slot is not drawn and needs none. Pure.
 */
export function floorBodies(duel: SimState, party: number, chosen: readonly (string | undefined)[], bodyOf: (soldier: number) => string, companion?: { readonly slot: number; readonly body: string | undefined }): (string | undefined)[] {
  // A traitor's slot (docs/plans/delver.md, Stage 8a) wears the Soldier it took over, as any promoted Soldier: Team 0 cannot tell it apart.
  const traitors = duel.delver?.traitors;
  const bodies = duel.fighters.map((f, k) => {
    if (k < party) return chosen[k];
    if (f.soldier) return bodyOf(f.soldier.index);
    // The Companion's slot (docs/plans/prisoner.md) wears its Troop's Body while it holds one.
    if (companion && k === companion.slot && f.team === 0 && !f.benched) return companion.body;
    const held = traitors?.[k - party]?.soldier ?? -1;
    return held >= 0 ? bodyOf(held) : undefined;
  });
  // A Reflection (docs/plans/mirror.md) wears its original's.
  for (const { slot, of } of duel.delver?.mirror?.reflections ?? []) bodies[slot] = bodies[of];
  return bodies;
}

/**
 * The Body of each Soldier of a Delver Floor's Crowd (`soldierBody`), read from the Floor's own Troops (`arenaTuning(...).battle.troops`: the Battle's, then
 * each tier's Boss and the elites), since a Boss's or elite's Troop index lies past the Battle's. So a promoted Boss wears its Boss Troop's Body. Pure.
 */
export function floorBodyOf(tuning: TuningData, arena: string, crowd: Pick<CrowdState, 'troop' | 'look' | 'team'> | undefined): (soldier: number) => string {
  const { battle } = arenaTuning(tuning, arena);
  return (i) => (crowd ? soldierBody(battle, crowd, i) : battle.soldier.body);
}

/** The Body of the Run's Companion in `duel` (docs/plans/prisoner.md): its Troop's (`SimDelver.companion.troop`, a Floor Troop), or undefined with none. Pure. */
export function companionBody(tuning: TuningData, duel: SimState): string | undefined {
  const c = duel.delver?.companion;
  return c ? floorTroops(tuning.delver).troops[c.troop]?.bodies[0] : undefined;
}
