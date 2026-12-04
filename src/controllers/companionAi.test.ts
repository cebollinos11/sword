/**
 * The Companion's Controller (docs/plans/prisoner.md, Stage 4): `lineupAis` gives a Run's Companion slot an Ally AI of the Companion's Troop
 * (`createCompanionAi`). It asks for nothing while there is no Companion, follows the party's Player once one stands in its slot, and its memory
 * is plain (the Troop and its AI's), so saved and loaded it decides as before.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { flatFloors } from '../sim/delver/flat.testdata';
import { arenaTuning, floorTroops, onlyPrisoner } from '../sim/delver';
import { companionFighter, companionSlot, IDLE_INTENT, prisonerTroop, runSeed, secondsToTicks, stepMatch, type FighterState, type MatchState } from '../sim';
import { createCompanionAi } from './allyAi';
import { lineupAis } from './lineup';
import { gauntlet, partyLineup } from './testFixtures';

const tuning: TuningData = onlyPrisoner(flatFloors(loadTuningData()));
const ARENA = 'gen:greybox:1';
const LINEUP = partyLineup(['Hard']);
const start = (): MatchState => gauntlet(tuning, ARENA, LINEUP, { delverStart: 2 });

/** `m` with a Companion of the Floor's Prisoner standing `away` m from the Player (+x), as the cage would free it. */
function withCompanion(m: MatchState, away = 8): MatchState {
  const slot = companionSlot(m.config);
  const t = arenaTuning(tuning, m.arena);
  const troop = prisonerTroop(t, runSeed(ARENA), m.delver!.floor);
  const p = m.duel.fighters[0]!;
  const f: FighterState = companionFighter(t, m.arena, troop, { position: { x: p.position.x + away, z: p.position.z }, y: p.y, facing: 0 });
  const companion = { troop };
  return { ...m, delver: { ...m.delver!, companion }, duel: { ...m.duel, delver: { ...m.duel.delver!, companion }, fighters: m.duel.fighters.map((g, i) => (i === slot ? f : g)) } };
}

describe("a Run's Companion slot's Controller", () => {
  it('is the Companion AI in the Companion slot (past the party and the traitors), and a Pool AI beside it', () => {
    const m = start();
    const slot = companionSlot(m.config);
    expect(slot).toBe(2);
    const ais = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 });
    // With no Companion it asks for nothing (a Pool AI does the same on an unbound slot); with one it moves.
    expect(ais[slot]!.intent(m.duel, slot)).toEqual(IDLE_INTENT);
    const w = withCompanion(m);
    expect(ais[slot]!.intent(w.duel, slot).move).not.toEqual({ x: 0, z: 0 });
    expect(ais[slot + 1]!.intent(w.duel, slot + 1)).toEqual(IDLE_INTENT);
    // A traitor's slot comes first: the Companion's is the one after it.
    const traitorLineup = [...LINEUP.slice(0, 2), { team: 1, pilot: { kind: 'Player' as const, player: 1 as const } }, ...LINEUP.slice(2, 5)];
    const withTraitor = lineupAis(tuning, traitorLineup, 'Gauntlet', { seed: 7 });
    expect(withTraitor[slot + 1]!.intent(w.duel, slot)).not.toEqual(IDLE_INTENT);
  });

  it("plays its Troop's AI: walks to the Player while no enemy is near", () => {
    let m = withCompanion(start(), 8);
    const slot = companionSlot(m.config);
    const ai = createCompanionAi(tuning, [0]);
    const gap = (s: MatchState) => Math.hypot(s.duel.fighters[slot]!.position.x - s.duel.fighters[0]!.position.x, s.duel.fighters[slot]!.position.z - s.duel.fighters[0]!.position.z);
    expect(gap(m)).toBeCloseTo(8);
    for (let t = 0; t < secondsToTicks(4); t++) m = stepMatch(m, m.duel.fighters.map((_, i) => (i === slot ? ai.intent(m.duel, i) : IDLE_INTENT)), tuning);
    expect(m.delver!.companion).toBeDefined();
    expect(gap(m)).toBeLessThan(3);
  });

  it('keeps plain memory: none without a Companion; its Troop and its AI with one, which loaded decides as before', () => {
    const w = withCompanion(start());
    const slot = companionSlot(w.config);
    const a = createCompanionAi(tuning, [0]);
    expect(a.save!()).toBeNull();
    a.intent(w.duel, slot);
    const saved = a.save!() as { troop: number };
    expect(saved.troop).toBe(w.delver!.companion!.troop);
    expect(floorTroops(tuning.delver).troops[saved.troop]).toBeDefined();
    expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
    const b = createCompanionAi(tuning, [0]);
    b.load!(structuredClone(saved));
    const next = { ...w.duel, tick: w.duel.tick + 1 };
    expect(b.intent(next, slot)).toEqual(a.intent(next, slot));
    // Loaded with none, it asks for nothing again.
    b.load!(null);
    expect(b.save!()).toBeNull();
  });
});
