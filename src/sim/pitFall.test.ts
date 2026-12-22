import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, step, type SimState } from './index';
import { VOID_DEPTH } from './ground';

const repo = loadTuningData();

/** A floor at `y` over x, z -10..10 with a pit in it (x -1..1, lava 4 m down), as a Delver Hall has it: no Wall on the pit's sides, and an Abyss at -8 under it all. */
const pit = (y: number, abyss: boolean) => ({
  name: 'pit',
  walk: [
    { id: 'WALK_west', points: [[-10, y, -10], [-1, y, -10], [-1, y, 10], [-10, y, 10]] },
    { id: 'WALK_east', points: [[1, y, -10], [10, y, -10], [10, y, 10], [1, y, 10]] },
    { id: 'WALK_lava', lava: true, points: [[-1, y - 4, -10], [1, y - 4, -10], [1, y - 4, 10], [-1, y - 4, 10]] },
    ...(abyss ? [{ id: 'WALK_abyss', abyss: true, points: [[-20, -8, -20], [20, -8, -20], [20, -8, 20], [-20, -8, 20]] }] : []),
  ],
  walls: [],
});
const tuningOf = (raw: { name: string }): TuningData => ({ ...repo, arenas: { ...repo.arenas, [raw.name]: parseArena(raw, raw.name) } });

/** Fighter 0 in the air at (x, y), flying along +x at `vx` and falling at `fallSpeed`, until it dies (or 10 s). */
function fallFrom(tuning: TuningData, arena: string, x: number, y: number, vx: number, fallSpeed = 0): SimState {
  let s = createInitialState(tuning, 1, [{ position: { x, z: 0 }, facing: 0 }], [], [], arena);
  s = { ...s, fighters: s.fighters.map((f) => ({ ...f, y, air: { vx, vz: 0, vy: -fallSpeed, peakY: y, ticks: 0, jumped: false } })) };
  for (let t = 0; t < 600 && !s.fighters[0]!.death; t++) s = step(s, [{ ...IDLE_INTENT, move: { x: Math.sign(vx), z: 0 } }], tuning);
  return s;
}

describe('Falling into a lava pit with no Walls on its sides', () => {
  const tuning = tuningOf(pit(20, true));

  it('dies in the lava, never drifting out under the floor around it', () => {
    // Over the pit's middle with its head just under the rim: nothing but the pit's side is in its way.
    for (const vx of [-6, -2.5, 2.5, 6]) {
      const f = fallFrom(tuning, 'pit', 0, 18, vx).fighters[0]!;
      expect(f.death?.cause).toBe('Lava');
      expect(f.y).toBe(16);
      expect(Math.abs(f.position.x)).toBeLessThan(1.001);
    }
  });

  it('a body falling faster than a step a Tick still lands on the ground it reaches', () => {
    const f = fallFrom(tuning, 'pit', 15, 20, 0, 40).fighters[0]!;
    expect(f.death?.cause).toBe('Fall');
    expect(f.y).toBe(-8);
  });
});

describe('Falling out of the Arena', () => {
  it('kills a Fighter with no ground left below it, a Death by Fall just under the Arena', () => {
    const s = fallFrom(tuningOf(pit(0, false)), 'pit', 0, -5, 0);
    const f = s.fighters[0]!;
    expect(f.death?.cause).toBe('Fall');
    expect(f.hp).toBe(0);
    expect(f.y).toBeLessThan(-4 - VOID_DEPTH);
    expect(f.y).toBeGreaterThan(-4 - VOID_DEPTH - 1);
    expect(s.events).toContainEqual({ type: 'Death', fighter: 0, cause: 'Fall' });
  });
});
