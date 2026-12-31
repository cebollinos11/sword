/** The AI allies on the inventory screen (docs/plans/ally-inventory.md): who is listed, their slots, and which drags the Simulation would take. */
import { describe, expect, it } from 'vitest';
import { createMatch, gradeOneItem, holdInventory, IDLE_INTENT, stepMatch, type FighterState, type InventoryPlace, type InventoryRef, type MatchState } from '../sim';
import { flatFloors } from '../sim/delver/flat.testdata';
import { loadTuningData } from '../tuning';
import { alliesOf, canPlaceFor, numbered, placeForRefusal, waitsToPlace, type Holders } from './allyView';
import { characterSheet } from './characterSheet';
import { delverContextOf, inventoryView, upgradesView } from './inventoryView';

const tuning = flatFloors(loadTuningData());
const edit = (m: MatchState, i: number, f: (g: FighterState) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((g, k) => (k === i ? f(g) : g)) } });
/** A Player with a Relic and a Weapon in the bag, and two Hard AI allies, the first with a potion on its belt. */
const run = (): MatchState => {
  const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:1', teams: [0, 0, 0], humans: 1, players: [0] });
  const mine = edit(m, 0, (f) => holdInventory(f, { ...f.inventory!, bag: [gradeOneItem('Whetstone'), gradeOneItem('Longsword')] }, tuning));
  return edit(mine, 1, (f) => holdInventory(f, { ...f.inventory!, belt: [gradeOneItem('Health Potion')] }, tuning));
};
const holders = (m: MatchState): Holders => {
  const delver = delverContextOf(m, tuning, 0);
  return { fighter: m.duel.fighters[0], delver, allies: alliesOf(m, tuning, 0, delver, () => 'Hard AI') };
};
const slot = (kind: InventoryRef['kind'], k: number, of?: number): InventoryRef => ({ kind, slot: k, ...(of !== undefined && { of }) });

describe('the allies on the inventory screen', () => {
  it('lists the AI allies in Fighter order, same names numbered; none for one who is no Player, or outside a Run', () => {
    const m = run();
    expect(holders(m).allies.map((a) => [a.fighter, a.name])).toEqual([[1, 'Hard AI 1'], [2, 'Hard AI 2']]);
    expect(alliesOf(m, tuning, 1, delverContextOf(m, tuning, 1), () => 'x')).toEqual([]);
    const duel = createMatch(tuning, { bestOf: 1, seed: 7, teams: [0, 0, 1] });
    expect(alliesOf(duel, tuning, 0, undefined, () => 'x')).toEqual([]);
    expect(numbered(['Hard AI', 'Expert AI', 'Hard AI'])).toEqual(['Hard AI 1', 'Expert AI', 'Hard AI 2']);
  });

  it("names an ally's slots as its, with no keys, and says it drinks by itself", () => {
    const [a] = holders(run()).allies;
    const v = inventoryView(a!.state, tuning, a!.delver, a!.fighter)!;
    expect(v.weapons.map((s) => [s.ref.of, s.caption])).toEqual([[1, 'Main'], [1, 'Secondary']]);
    expect(v.belt[0]!.item!.lines.at(-1)).toBe('Cannot use now: Already at full HP');
    const hurt = inventoryView({ ...a!.state, hp: 60 }, tuning, a!.delver, a!.fighter)!;
    expect(hurt.belt[0]!.item!.lines.at(-1)).toBe('Drinks it when hurt · right-click: drink now');
    expect(characterSheet(a!.state, tuning).length).toBeGreaterThan(0);
  });

  it('allows just the drags the Simulation acts on, and says why not', () => {
    const cases: [MatchState, InventoryPlace, string | null][] = [
      [run(), { from: slot('bag', 0), to: slot('relic', 0, 1) }, null],
      [run(), { from: slot('bag', 1), to: slot('weapon', 1, 2) }, null],
      [run(), { from: slot('belt', 0, 1), to: slot('belt', 1) }, null],
      [run(), { from: slot('belt', 0, 1), to: slot('bag', 3, 1) }, null],
      [run(), { from: slot('belt', 0, 1), to: 'drop' }, null],
      [run(), { from: slot('bag', 0), to: slot('relic', 1) }, null],
      [run(), { from: slot('bag', 0), to: slot('weapon', 0, 1) }, "A Relic doesn't fit the Weapon slot"],
      [edit(run(), 1, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } })), { from: slot('bag', 0), to: slot('bag', 0, 1) }, "It has fallen: can't change equipment now"],
      [edit(run(), 0, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } })), { from: slot('bag', 0, 1), to: slot('bag', 0) }, 'You have fallen'],
      [edit(run(), 1, (f) => ({ ...f, air: { vy: 0, peak: 0 } as unknown as FighterState['air'] })), { from: slot('bag', 0), to: slot('relic', 0, 1) }, "It is in the air: can't change equipment now"],
      [run(), { from: slot('bag', 0), to: slot('bag', 0, 9) }, 'That ally is gone'],
    ];
    for (const [m, place, why] of cases) {
      const said = JSON.stringify(place);
      expect(placeForRefusal(holders(m), tuning, place), said).toBe(why);
      expect(canPlaceFor(holders(m), tuning, place), said).toBe(why === null);
      if (m.duel.fighters.some((f) => f.air)) continue;
      const after = stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, place } : IDLE_INTENT)), tuning);
      const held = (s: MatchState) => JSON.stringify(s.duel.fighters.slice(0, 3).map((f) => f.inventory));
      expect(held(after) !== held(m), said).toBe(why === null);
    }
  });

  it('waits for a move to end before an equipped slot changes, but not for what would never do', () => {
    const busy = edit(run(), 1, (f) => ({ ...f, action: { kind: 'Sheathe', elapsed: 0 } as unknown as FighterState['action'] }));
    const waits = (m: MatchState, place: InventoryPlace) => waitsToPlace(holders(m), tuning, place);
    const relic = { from: slot('bag', 0), to: slot('relic', 0, 1) };
    expect([waits(busy, relic), waits(run(), relic)]).toEqual([true, false]);
    expect(waits(busy, { from: slot('bag', 0), to: slot('weapon', 0, 1) })).toBe(false);
    expect(waits(edit(busy, 1, (f) => ({ ...f, hp: 0 })), relic)).toBe(false);
    // One's own slots alone never wait: the Player knows what they are doing.
    expect(waits(edit(run(), 0, (f) => ({ ...f, action: busy.duel.fighters[1]!.action })), { from: slot('bag', 0), to: slot('relic', 1) })).toBe(false);
  });

  it("shows an ally's ranks against the Player's own balance, each Buy greyed by the Simulation's rule", () => {
    const m = run();
    const rich: MatchState = { ...m, delver: { ...m.delver!, xp: 500 } };
    const h = holders(rich);
    const v = upgradesView(h.allies[0]!.state, tuning, h.allies[0]!.delver, h.fighter)!;
    expect([v.balance, v.lock]).toEqual([500, 'Rest at a fire to spend XP']);
  });
});
