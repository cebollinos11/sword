import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { arenaOf, findPath, gradeOneItem, IDLE_INTENT, EXIT_KEY, type Intent, type MatchState, type Pickup, roundWalls, secondsToTicks } from '../sim';
import { arenaTuning, floorOf, onlyPrisoner } from '../sim/delver';
import { DROP_MARGIN, dropSpots } from '../sim/delverLoot';
import { createAiController } from './ai';
import { createAllyAi, keyFetcher } from './allyAi';
import { editFighter, gauntlet, immortalStep, partyLineup } from './testFixtures';

/**
 * An AI walking to a spot goes round a Wall that stands on a Walk Surface in its way (`roundWalls`). The navmesh links Walk Surfaces and knows no Wall
 * inside one, so the leg to a spot behind the drawn room `greathall`'s waist-high table (`hall0-table-w`: x 67, z 81 to 85, on the floor at y 2) was
 * a straight line into it, and the Delver pilot stood there for 55 minutes (2026-12-29).
 */
const tuning = onlyPrisoner(loadTuningData());
const LINEUP = partyLineup(['Hard']);
const TABLE = { x: 67, z0: 81, z1: 85, y: 2 };
const FROM = { x: 65.6, z: 82.29 };
const FLAIL = { x: 67.4, y: 2, z: 82.2895 };
const SECONDS = 8;

/** Floor 3 with every Crowd Soldier dead and Fighter `i` standing west of the table. */
function beside(i: number): MatchState {
  const m = gauntlet(tuning, 'gen:greybox:5', LINEUP, { delverStart: 3 });
  const crowd = m.duel.crowd!;
  const still = { ...m, duel: { ...m.duel, crowd: { ...crowd, alive: crowd.alive.map(() => 0) } } };
  return editFighter(still, i, (f) => ({ ...f, position: { ...FROM }, y: TABLE.y }));
}

/** How long (Ticks) Fighter `i`, played by `intent`, takes to come within 0.25 m of `to`; Infinity past SECONDS. */
function ticksTo(start: MatchState, i: number, to: { x: number; z: number }, intent: (m: MatchState) => Intent): number {
  let m = start;
  for (let t = 1; t <= secondsToTicks(SECONDS); t++) {
    m = immortalStep(m, m.duel.fighters.map((_, k) => (k === i ? intent(m) : IDLE_INTENT)), tuning);
    const p = m.duel.fighters[i]!.position;
    if (Math.hypot(p.x - to.x, p.z - to.z) <= 0.25) return t;
  }
  return Infinity;
}

describe('walking round a Wall on the floor', () => {
  it('stands on one Walk Surface with a spot across the table, so its route there is a straight line', () => {
    const m = beside(0);
    const tn = arenaTuning(tuning, m.duel.arena);
    const arena = arenaOf(tn, m.duel.arena);
    expect(arena.walls.some((w) => w.a.x === TABLE.x && w.b.x === TABLE.x && Math.min(w.a.z, w.b.z) === TABLE.z0 && Math.max(w.a.z, w.b.z) === TABLE.z1)).toBe(true);
    expect(findPath(arena, tn, { ...FROM, y: TABLE.y }, FLAIL)).toEqual([]);
    // Past its nearer end, and straight on with nothing between.
    const corner = roundWalls(arena, tn, FROM, TABLE.y, FLAIL);
    expect(corner.z).toBeLessThan(TABLE.z0);
    expect(roundWalls(arena, tn, FROM, TABLE.y, { x: FROM.x, z: 88 })).toEqual({ x: FROM.x, z: 88 });
  });

  it('gets to a Flail lying across the table (the Delver pilot)', () => {
    const ai = createAiController(tuning, 'Hard');
    expect(ticksTo(beside(0), 0, FLAIL, (m) => ai.walkTo(m.duel, 0, FLAIL, 0.2))).toBeLessThan(Infinity);
  });

  it('gets to the Exit Key lying across the table with no Player left (an Ally AI)', () => {
    const m = beside(1);
    const key: Pickup = { id: 99, owner: null, kind: 'key', item: gradeOneItem(EXIT_KEY), at: FLAIL, taken: false };
    const left: MatchState = { ...m, delver: { ...m.delver!, away: [0], pickups: [key] }, duel: { ...m.duel, delver: { ...m.duel.delver!, away: [0], pickups: [key] } } };
    expect(keyFetcher(tuning, left.duel, [0])?.fighter).toBe(1);
    const ally = createAllyAi(tuning, 'Hard', 'Balanced', [0]);
    // It takes the Key from up to `PICKUP_RADIUS` off, so by then it is round the table or beside it; the Key in its hands is what counts.
    let at: MatchState = left;
    let took = false;
    for (let t = 0; t < secondsToTicks(SECONDS) && !took; t++) {
      at = immortalStep(at, at.duel.fighters.map((_, k) => (k === 1 ? ally.intent(at.duel, 1) : IDLE_INTENT)), tuning);
      took = at.delver!.pickups.every((p) => p.id !== key.id || p.taken);
    }
    expect(took).toBe(true);
  });

  it('a Warband wiped beside the table drops nothing against it', () => {
    const m = beside(0);
    const { plan } = floorOf(tuning, m.duel.arena)!;
    const tn = arenaTuning(tuning, m.duel.arena);
    for (const x of [66.2, 66.8, 67, 67.4]) {
      const spots = dropSpots(plan, arenaOf(tn, m.duel.arena), tn.battle.levels, x, 82.29, TABLE.y, 4);
      expect(spots).toHaveLength(4);
      for (const s of spots) expect(Math.hypot(s.x - TABLE.x, Math.max(TABLE.z0 - s.z, 0, s.z - TABLE.z1))).toBeGreaterThanOrEqual(DROP_MARGIN);
    }
  });
});
