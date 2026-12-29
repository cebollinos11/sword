/** An AI ally drinks a potion it holds once hurt (docs/plans/ally-inventory.md), in a Run while Exploring, and changes nothing else it holds. */
import { describe, expect, it } from 'vitest';
import { holdInventory, stepMatch, IDLE_INTENT, type Inventory, type MatchState } from '../sim';
import { flatFloors } from '../sim/delver/flat.testdata';
import { loadTuningData } from '../tuning';
import { DRINK_AT, potionAsked } from './allyAi';
import { lineupAis } from './lineup';
import { gauntlet, partyLineup } from './testFixtures';

const tuning = flatFloors(loadTuningData());
const LINEUP = partyLineup(['Hard']);
const potion = { name: 'Health Potion', grade: 1 };
const map = { name: tuning.consumables.find((c) => c.effect === 'revealFloor')!.name, grade: 1 };

/** The Run with ally 1 at `hp`, holding `more`. */
const run = (hp: number, more: Partial<Inventory>): MatchState => {
  const m = gauntlet(tuning, 'gen:greybox:1', LINEUP, {});
  return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 1 ? { ...holdInventory(f, { ...f.inventory!, ...more }, tuning), hp } : f)) } };
};
const ask = (m: MatchState) => potionAsked(tuning, m.duel.fighters[1]!);

describe("an AI ally's potion", () => {
  it('is asked for at half HP or less: the belt\'s first, then the bag\'s, and no other Consumable', () => {
    expect(ask(run(100 * DRINK_AT + 1, { belt: [potion] }))).toBeNull();
    expect(ask(run(50, { belt: [map, potion], bag: [potion] }))).toEqual({ kind: 'belt', slot: 1 });
    expect(ask(run(50, { belt: [map], bag: [null, potion] }))).toEqual({ kind: 'bag', slot: 1 });
    expect(ask(run(50, { belt: [map] }))).toBeNull();
    expect(ask(run(0, { belt: [potion] }))).toBeNull();
  });

  it('is drunk by its Controller, once, and the rest it holds left as it was', () => {
    let m = run(30, { belt: [map, potion], bag: [{ name: 'Longsword', grade: 5 }] });
    const ai = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 })[1]!;
    for (let t = 0; t < 60; t++) m = stepMatch(m, m.duel.fighters.map((_, i) => (i === 1 ? ai.intent(m.duel, 1) : IDLE_INTENT)), tuning);
    const f = m.duel.fighters[1]!;
    expect(f.hp).toBe(100);
    expect(f.inventory!.belt).toEqual([map, { ...potion, hp: 30 }]);
    expect(f.inventory!.bag).toEqual([{ name: 'Longsword', grade: 5 }]);
  });
});
