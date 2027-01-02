/** The AI's Embiggening Potion (docs/plans/forms.md): an ally's and a Reflection's, kept for a fight worth it, and the Wizard's own. */
import { describe, expect, it } from 'vitest';
import { parseNetMessage } from '../net/messages';
import { bornSize, holdInventory, IDLE_INTENT, modsOf, secondsToTicks, specialOf, stepMatch, type FighterState, type MatchState } from '../sim';
import { promotedFighter } from '../sim/bubble';
import { arenaTuning, floorTroops } from '../sim/delver';
import { companionInventory } from '../sim/delverPrisoner';
import { flatFloors } from '../sim/delver/flat.testdata';
import { isGiant, loadTuningData, parseTuningData } from '../tuning';
import { growthAsked } from './growth';
import { lineupAis } from './lineup';
import { createPoolAi } from './poolAi';
import { gauntlet, partyLineup } from './testFixtures';

const tuning = flatFloors(loadTuningData());
const LINEUP = partyLineup(['Hard']);
const GROW = { name: 'Embiggening Potion', grade: 1 };
const SHRINK = { name: 'Shrinking Potion', grade: 1 };
const WIZARD = floorTroops(tuning.delver).troops.findIndex((t) => t.name === 'Wizard (Expert)');
/** The Pool slot the enemy takes: the last. */
const start = gauntlet(tuning, 'gen:greybox:1', LINEUP, {});
const SLOT = start.duel.fighters.length - 1;
const T = arenaTuning(tuning, start.duel.arena);

/** The Run with ally 1 at `hp` with `belt`, and a Soldier that is a Wizard in the last slot, `dist` m from the ally; the Player stands far off it. */
function run({ hp = 100, belt = [] as { name: string; grade: number }[], dist = 3, foeHp = 100 } = {}): MatchState {
  const crowd = { ...start.duel.crowd!, troop: start.duel.crowd!.troop.map((t, s) => (s === 0 ? WIZARD : t)), slot: start.duel.crowd!.slot.map((k, s) => (s === 0 ? SLOT : k)) };
  const ally = start.duel.fighters[1]!;
  const at = { x: ally.position.x, z: ally.position.z + dist };
  const wizard: FighterState = { ...promotedFighter(T, start.duel.arena, crowd, 0), position: at, y: ally.y, facing: Math.PI, hp: foeHp, maxHp: foeHp, soldier: { index: 0, since: 0, role: 'Attack' } };
  const fighters = start.duel.fighters.map((f, i) => (i === SLOT ? wizard : i === 1 ? { ...holdInventory(f, { ...f.inventory!, belt }, tuning), hp } : f));
  return { ...start, duel: { ...start.duel, crowd, fighters } };
}
const ask = (m: MatchState, i = 1) => growthAsked(tuning, m.duel, i);
const without = (m: MatchState, i: number): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => { if (k !== i) return f; const { potion: _, ...rest } = f; return rest; }) } });

describe('an AI ally\'s growing potion', () => {
  it('is drunk for a fight worth it, near, and no Shrinking Potion ever', () => {
    expect(ask(run({ belt: [SHRINK, GROW] }))).toBeNull();
    expect(ask(run({ belt: [SHRINK, GROW], hp: 50 }))).toEqual({ kind: 'belt', slot: 1 });
    expect(ask(run({ belt: [SHRINK, GROW], foeHp: 150 }))).toEqual({ kind: 'belt', slot: 1 });
    expect(ask(run({ belt: [SHRINK], hp: 50 }))).toBeNull();
    expect(ask(run({ belt: [GROW], hp: 50, dist: 5.5 }))).toBeNull();
  });

  it('is drunk by its own Controller, once, and it fights on as a giant', () => {
    let m = without(run({ belt: [GROW, GROW], foeHp: 150 }), SLOT);
    const ai = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 })[1]!;
    for (let k = 0; k < 90; k++) m = stepMatch(m, m.duel.fighters.map((_, i) => (i === 1 ? ai.intent(m.duel, 1) : IDLE_INTENT)), tuning);
    const f = m.duel.fighters[1]!;
    expect(isGiant(f.size)).toBe(true);
    expect(f.inventory!.belt.filter(Boolean)).toEqual([GROW]);
  });
});

describe('the Wizard\'s potion', () => {
  const ai = () => createPoolAi(tuning);
  /** `m` for `ticks` Ticks with only the Wizard's AI at play, and the events of them all. */
  function play(m: MatchState, ticks: number) {
    const mind = ai();
    const used: unknown[] = [];
    for (let k = 0; k < ticks; k++) {
      m = stepMatch(m, m.duel.fighters.map((_, i) => (i === SLOT ? mind.intent(m.duel, SLOT) : IDLE_INTENT)), tuning);
      used.push(...m.events.filter((e) => e.type === 'ItemUsed'));
    }
    return { m, f: m.duel.fighters[SLOT]!, used };
  }

  it('is carried by it alone of the Troops, and by a freed one on its belt', () => {
    expect(floorTroops(tuning.delver).troops.filter((t) => t.potion).every((t) => t.name.startsWith('Wizard'))).toBe(true);
    expect(companionInventory(tuning, WIZARD).belt).toEqual([GROW]);
    expect(run().duel.fighters[SLOT]!.potion).toBe(GROW.name);
  });

  it('must be the potion of a Form', () => {
    const loaded = loadTuningData();
    const named = (potion: string) => {
      const troops = loaded.delver.troops.map((t) => ({ ...t, variants: t.variants.map((v) => (v.potion ? { ...v, potion } : v)) }));
      return { ...loaded, weapons: Object.values(loaded.weapons), motions: Object.values(loaded.motions), motionOverrides: {}, delver: { ...loaded.delver, troops } };
    };
    expect(() => parseTuningData(named('Shrinking Potion'))).not.toThrow();
    expect(() => parseTuningData(named('Health Potion'))).toThrow(/must be the potion of a Form/);
  });

  it('makes a giant of it as an enemy is near, its own Mods kept under the Form\'s and given back', () => {
    const before = run().duel.fighters[SLOT]!;
    const own = modsOf(before);
    const { m, f, used } = play(run(), 60);
    expect(used).toEqual([{ type: 'ItemUsed', fighter: SLOT, item: GROW, effect: 'transform' }]);
    expect(isGiant(f.size)).toBe(true);
    expect(f.potion).toBeUndefined();
    expect(modsOf(f).damage).toBeCloseTo(own.damage * 1.25);
    expect(modsOf(f).poise).toBe((own.poise ?? 0) + 5);
    expect(specialOf(f, tuning)!.name).toBe('Hurl');
    expect(m.duel.crowd!.drunk).toEqual([0]);
    const message = (state: MatchState) => parseNetMessage(JSON.parse(JSON.stringify({ type: 'resync', tick: state.tick, state, ai: [], streams: [] })));
    expect(message(m)).not.toBeNull();
    // Over, it is as it was, and a Fighter made of the same Soldier again has none to drink.
    let over: MatchState = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((g, i) => (i === SLOT ? { ...g, form: { ...g.form!, until: m.duel.tick + 1 } } : g)) } };
    // (Its swing lands meanwhile, and the freeze of a Hit holds it back.)
    for (let k = 0; k < secondsToTicks(0.9); k++) over = stepMatch(over, over.duel.fighters.map(() => IDLE_INTENT), tuning);
    const back = over.duel.fighters[SLOT]!;
    expect(modsOf(back)).toEqual(own);
    expect(back.size).toEqual(before.size);
    expect(back.form).toBeUndefined();
    expect(promotedFighter(T, over.duel.arena, over.duel.crowd!, 0).potion).toBeUndefined();
  });

  it('is never put back in the Crowd as a giant', () => {
    const { m } = play(run(), 60);
    const far = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i < 2 ? { ...f, position: { x: f.position.x, z: f.position.z } } : f)) } };
    expect(bornSize(far.duel.fighters[SLOT]!)).toEqual(run().duel.fighters[SLOT]!.size);
    const later = play(far, 300).f;
    expect(later.soldier?.index).toBe(0);
    expect(later.form).toBeDefined();
  });
});
