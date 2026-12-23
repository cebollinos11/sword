import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { noRoomCount } from './flat.testdata';
import { planFloor, type FloorPlan } from './plan';
import { floorTuningOf, isBossFloor, tierOf } from './troops';

/** The drawn rooms a Floor places by count (`setPieces.rooms`, docs/plans/delver.md, "A number of drawn rooms a Floor"). */
const shipped = loadTuningData();
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const roomsOf = (p: FloorPlan) => p.halls.flatMap((h) => (h.feature?.kind === 'room' ? [{ name: h.feature.name, h }] : []));
const boss = new Set(shipped.delver.floor.drawnRooms.filter((r) => r.boss).map((r) => r.name));
const SEEDS = Array.from({ length: 15 }, (_, k) => k + 1);
const RUNS = SEEDS.map((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((f) => planOf(shipped, s, f)));
const mean = (n: readonly number[]) => n.reduce((a, b) => a + b, 0) / n.length;

describe('drawn rooms by count', () => {
  it('gives a Floor its tier\'s number, or a few fewer, never more, and none twice', () => {
    [2, 3, 5].forEach((want, tier) => {
      const counts = RUNS.flatMap((run) => run.slice(tier * 3, tier * 3 + 3)).map((p) => {
        const plain = roomsOf(p).filter((r) => !boss.has(r.name)).map((r) => r.name);
        expect(new Set(plain).size).toBe(plain.length);
        return plain.length;
      });
      expect(Math.max(...counts)).toBe(want);
      expect(mean(counts)).toBeGreaterThan(want * 0.9);
    });
  });

  it('keeps the Boss-preferred rooms to Boss Halls', () => {
    for (const run of RUNS) for (const p of run) for (const { name, h } of roomsOf(p)) if (boss.has(name)) expect(h.kind).toBe('Boss');
  });

  it('shows about twice as many different rooms a Run as the roll did', () => {
    const different = (runs: FloorPlan[][]) => mean(runs.map((run) => new Set(run.flatMap((p) => roomsOf(p).map((r) => r.name))).size));
    const before = SEEDS.map((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((f) => planOf(noRoomCount(shipped), s, f)));
    expect(different(RUNS)).toBeGreaterThan(different(before) * 1.8);
  });

  it('plans the same Floor for the same seed', () => {
    expect(JSON.stringify(planOf(shipped, 3, 8))).toBe(JSON.stringify(RUNS[2]![7]));
  });
});
