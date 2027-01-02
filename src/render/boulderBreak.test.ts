import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import type { SimEvent } from '../sim';
import { breakDust, breakUp, chunkAt, ChunkMesh, CHUNKS, CHUNKS_GONE } from './boulderBreak';
import { shakeFor } from './cameraShake';
import { BOULDER_RADIUS, boulderLift } from './throwableLooks';

const tuning = loadTuningData();
const arena = Object.values(tuning.arenas)[0]!;
const at = (c: Parameters<typeof chunkAt>[0], age: number) => {
  const out = { x: 0, y: 0, z: 0, tumbled: 0 };
  chunkAt(c, age, out);
  return out;
};

describe('a boulder breaking up', () => {
  const chest = { x: 0, y: 1.2, z: 0 };

  it('flings chunks that fall to the ground, never under it, and lie still; the same every time', () => {
    const chunks = breakUp(chest, arena);
    expect(chunks).toHaveLength(CHUNKS);
    expect(breakUp(chest, arena)).toEqual(chunks);
    for (const c of chunks.filter((c) => Number.isFinite(c.ground))) {
      for (let t = 0; t < 3; t += 0.02) expect(at(c, t).y).toBeGreaterThanOrEqual(c.ground - 1e-9);
      expect(at(c, 4).y).toBeCloseTo(c.ground, 9);
      expect(at(c, 4)).toEqual(at(c, 5));
      // No jump as it lands.
      expect(Math.abs(at(c, c.down - 1e-6).y - at(c, c.down + 1e-6).y)).toBeLessThan(1e-3);
    }
    for (const c of chunks) expect(Number.isNaN(at(c, 1).y)).toBe(false);
  });

  it('keeps its chunks in one mesh of a fixed size, however many break, and draws none once they are gone', () => {
    const m = new ChunkMesh();
    const size = m.mesh.instanceMatrix.count;
    const drawn = (boulders: number, age: number) => {
      m.begin();
      for (let k = 0; k < boulders; k++) m.add(breakUp(chest, arena), age);
      m.end();
      return m.mesh.count;
    };
    expect(drawn(1, 0.2)).toBe(CHUNKS);
    expect(drawn(20, 0.2)).toBe(size);
    const sent = m.mesh.instanceMatrix.version;
    expect(drawn(1, CHUNKS_GONE)).toBe(0);
    expect(m.mesh.instanceMatrix.version).toBe(sent);
    m.dispose();
  });

  it('raises a little dust, soon gone', () => {
    expect(breakDust(chest, 0.1).length).toBeGreaterThan(0);
    expect(breakDust(chest, 0.1).length).toBeLessThan(50);
    expect(breakDust(chest, 1)).toEqual([]);
  });

  it('shakes the camera harder and farther than a rocket, less with distance', () => {
    const felt = (kind: string, x: number) => shakeFor([{ type: 'Blast', kind, thrower: 0, point: chest } as SimEvent], 0, { x, z: 0 }, [], tuning)[0] ?? 0;
    expect(felt('Boulder', 0)).toBe(1);
    expect(felt('Boulder', 9)).toBeGreaterThan(felt('Fireworks Cannon', 9));
    expect(felt('Boulder', 9)).toBeLessThan(felt('Boulder', 3));
    expect(felt('Boulder', 25)).toBe(0);
  });
});

describe('a boulder as drawn', () => {
  it('is 1.6 times the size it strikes at, and comes down from over the hand to where the Simulation has it', () => {
    expect(BOULDER_RADIUS).toBeCloseTo(1.6 * tuning.throwables.Boulder!.radius, 9);
    expect(boulderLift(0)).toBeGreaterThan(0);
    expect(boulderLift(1)).toBe(0);
  });
});
