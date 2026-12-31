/** An AI ally uses a Resurrection Stone it holds once a Player has lain fallen for `STONE_WAIT_SECONDS` (docs/plans/ally-inventory.md). */
import { describe, expect, it } from 'vitest';
import { holdInventory, IDLE_INTENT, secondsToTicks, stepMatch, type Inventory, type MatchState } from '../sim';
import { flatFloors } from '../sim/delver/flat.testdata';
import { loadTuningData } from '../tuning';
import { STONE_WAIT_SECONDS, stoneAsked } from './allyAi';
import { lineupAis } from './lineup';
import { editFighter, gauntlet, partyLineup } from './testFixtures';

const tuning = flatFloors(loadTuningData());
const LINEUP = partyLineup(['Hard', 'Hard']);
const named = (effect: string) => ({ name: tuning.consumables.find((c) => c.effect === effect)!.name, grade: 1 });
const stone = named('reviveFallen');
const map = named('revealFloor');
const WAIT = secondsToTicks(STONE_WAIT_SECONDS);

const start = (): MatchState => gauntlet(tuning, 'gen:greybox:1', LINEUP);
const give = (m: MatchState, i: number, more: Partial<Inventory>) => editFighter(m, i, (f) => holdInventory(f, { ...f.inventory!, ...more }, tuning));
const fell = (m: MatchState, i: number) => editFighter(m, i, (f) => ({ ...f, hp: 0, death: { tick: m.duel.tick, cause: 'Fall', blow: null } }));
const later = (m: MatchState, ticks: number): MatchState => ({ ...m, duel: { ...m.duel, tick: m.duel.tick + ticks } });
const ask = (m: MatchState, i = 1) => stoneAsked(tuning, m.duel, i, [0]);

/** `m` played for `ticks` by its AIs, the Player idle; each revive with its Ticks from the start. */
const play = (m: MatchState, ticks: number) => {
  const ais = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 });
  const revived: { fighter: number; fire: number; at: number }[] = [];
  let used = 0;
  for (let t = 1; t <= ticks; t++) {
    m = stepMatch(m, m.duel.fighters.map((_, i) => ais[i]?.intent(m.duel, i) ?? IDLE_INTENT), tuning);
    for (const e of m.events) {
      if (e.type === 'Revived') revived.push({ fighter: e.fighter, fire: e.fire, at: t });
      if (e.type === 'ItemUsed') used++;
    }
  }
  return { m, revived, used };
};

describe("an AI ally's Resurrection Stone", () => {
  it('is asked for only once a Player has lain fallen for the wait, from the belt first, then the bag', () => {
    const m = fell(give(start(), 1, { belt: [map, stone], bag: [stone] }), 0);
    expect(ask(later(m, WAIT - 1))).toBeNull();
    expect(ask(later(m, WAIT))).toEqual({ kind: 'belt', slot: 1 });
    expect(ask(later(give(m, 1, { belt: [map], bag: [null, stone] }), WAIT))).toEqual({ kind: 'bag', slot: 1 });
    expect(ask(later(give(m, 1, { belt: [map], bag: [] }), WAIT))).toBeNull();
  });

  it('is not asked for with only an AI ally fallen, by a fallen ally, or for a Player who left', () => {
    const m = give(start(), 1, { belt: [stone] });
    expect(ask(later(fell(m, 2), WAIT))).toBeNull();
    expect(ask(later(fell(fell(m, 0), 1), WAIT))).toBeNull();
    const down = later(fell(m, 0), WAIT);
    expect(ask({ ...down, duel: { ...down.duel, delver: { ...down.duel.delver!, away: [0] } } })).toBeNull();
  });

  it('is used by its Controller after the wait: all the fallen rise, and of two allies with one, one is spent', () => {
    const m = fell(give(give(start(), 1, { belt: [stone] }), 2, { belt: [stone] }), 0);
    const { m: after, revived, used } = play(m, WAIT + 30);
    expect(revived).toEqual([{ fighter: 0, fire: -2, at: WAIT + 1 }]);
    expect(used).toBe(1);
    expect(after.duel.fighters[0]!.death).toBeUndefined();
    expect(after.duel.fighters[1]!.inventory!.belt).not.toContainEqual(stone);
    expect(after.duel.fighters[2]!.inventory!.belt).toContainEqual(stone);
  });
});
