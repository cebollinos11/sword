import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { arenaOf } from '../sim/arena';
import { floorArenaName, floorDoors, floorOf } from '../sim/delver';
import { arenaTuning } from '../sim/delver/world';
import { wallHit } from '../sim/ground';
import { sconcesOf } from './delverTorches';
import { leafSwing } from './doorView';

describe('leafSwing', () => {
  const swing = (open: number, ticks: number, way: 1 | -1, seconds: number) => leafSwing(open, { ticks, way }, seconds);
  it('swings the way its Door opens, falls shut from either side, and never past the ends', () => {
    expect(swing(0, 5, 1, 10)).toBe(1);
    expect(swing(0, 5, -1, 10)).toBe(-1);
    expect(swing(0, -5, -1, 0.1)).toBeLessThan(0);
    for (const at of [1, -1]) {
      expect(Math.abs(swing(at, 0, 1, 0.1))).toBeLessThan(1);
      expect(Math.sign(swing(at, 0, 1, 0.1))).toBe(at);
      expect(Math.abs(swing(at, 0, 1, 10))).toBe(0);
    }
    // Pushed from the other side while it still falls shut: through shut and on.
    expect(swing(0.5, 5, -1, 0.1)).toBeLessThan(0.5);
    expect(swing(0.5, 5, -1, 10)).toBe(-1);
  });
});

it('a leaf standing open either way meets no wall and no torch', { timeout: 60_000 }, () => {
  const shipped = loadTuningData();
  const tuning: TuningData = { ...shipped, delver: { ...shipped.delver, doors: { ...shipped.delver.doors!, percent: { boss: 100, prize: 100, rest: 100, plain: 100 } } } };
  /** How far (m) an open leaf reaches from its Door, and the outermost of it from the middle of the doorway. */
  const [LONG, OUT] = [1.4, 1.4];
  let some = 0;
  for (const [seed, floor] of [[1, 1], [2, 3], [3, 5], [4, 8]] as const) {
    const name = floorArenaName(seed, floor);
    const { plan } = floorOf(tuning, name)!;
    const arena = arenaOf(arenaTuning(tuning, name), name);
    const doors = floorDoors(plan, tuning.delver.doors);
    const torches = sconcesOf(plan, arena, doors);
    expect(torches).toHaveLength(sconcesOf(plan, arena).length);
    for (const { wall: { a, b, bottom }, swing } of doors) {
      some++;
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const [ux, uz] = [(b.x - a.x) / 3, (b.z - a.z) / 3];
      for (const way of [1, -1]) {
        for (const across of [-OUT, -1, 1, OUT]) {
          const from = { x: mid.x + ux * across, y: bottom + 1.5, z: mid.z + uz * across };
          expect(wallHit(from, { x: from.x + swing.x * way * LONG, y: from.y, z: from.z + swing.z * way * LONG }, arena)).toBeNull();
        }
        for (const t of torches) {
          const along = ((t.x - mid.x) * swing.x + (t.z - mid.z) * swing.z) * way;
          const near = Math.abs((t.x - mid.x) * ux + (t.z - mid.z) * uz) < OUT + 0.15 && Math.abs(t.y - bottom - 1.5) < 2;
          expect(near && along > -0.15 && along < LONG + 0.15, `a torch at (${t.x}, ${t.z})`).toBe(false);
        }
      }
    }
  }
  expect(some).toBeGreaterThan(15);
});
