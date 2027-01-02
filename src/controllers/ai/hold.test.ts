import { describe, expect, it } from 'vitest';
import { createMatch, type FighterState, type Vec2 } from '../../sim';
import { arenaOf } from '../../sim/arena';
import { arenaTuning, floorArenaName } from '../../sim/delver';
import { groundBelow } from '../../sim/ground';
import { atan2Angle } from '../../math';
import { loadTuningData, type HoldSpecial } from '../../tuning';
import type { AiContext } from './context';
import type { Ally } from './types';
import { bestThrow, landingOf } from './hold';
import { hasLava, lavaMayBeNear, pathIsSafe, safePath } from './safety';
import { throwScore } from './specialTable';

const tuning = loadTuningData();
const holds = Object.values(tuning.specials.specials).filter((s): s is HoldSpecial => s.kind === 'hold');

/** A generator of numbers in 0..1, the same ones every run. */
function randomFrom(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Floors with Lava and without. */
describe.each([floorArenaName(1, 1), floorArenaName(2, 2), floorArenaName(1, 7)])('on %s', (name) => {
  const own = arenaTuning(tuning, name);
  const arena = arenaOf(own, name);
  const lava = arena.walk.filter((w) => w.lava);
  const random = randomFrom(5);
  /** A place to stand about a corner of a Walk Surface, every other one of Lava's where there is some. */
  const spot = (k: number): { position: Vec2; y: number } => {
    for (;;) {
      const from = k % 2 && lava.length ? lava : arena.walk;
      const s = from[Math.floor(random() * from.length)]!;
      const p = s.points[Math.floor(random() * s.points.length)]!;
      const position = { x: p.x + (random() - 0.5) * 6, z: p.z + (random() - 0.5) * 6 };
      const g = groundBelow(arena, position.x, position.z, p.y + 1);
      if (g) return { position, y: g.y };
    }
  };

  it('finds the throw a full look at each would', () => {
    expect(holds.length).toBeGreaterThan(0);
    const state = { ...createMatch(tuning, { bestOf: 1, seed: 1 }).duel, arena: name };
    const ctx = { tuning } as AiContext;
    let walked = 0;
    for (let k = 0; k < 120; k++) {
      const self = { ...state.fighters[0]!, ...spot(k), facing: random() * 6 - 3 } as FighterState;
      const about = (n: number): Ally[] => Array.from({ length: n }, () => ({ o: { position: { x: self.position.x + (random() - 0.5) * 8, z: self.position.z + (random() - 0.5) * 8 }, y: self.y } }) as unknown as Ally);
      const [foes, mates] = [about(k % 4), about(k % 3)];
      const special = holds[k % holds.length]!;
      const walkable = k % 5 === 0 ? 0 : random() * 5;
      let best = { yaw: self.facing, walk: 0, score: -Infinity };
      let most = -Infinity;
      for (let w = 0; w < 24; w++) {
        const yaw = self.facing + (w / 24) * 2 * Math.PI;
        const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
        for (let walk = 0; walk <= walkable; walk += 0.6) {
          if (walk > 0 && !pathIsSafe(arena, own, self.position, self.y, dir, walk + tuning.fighter.radius)) break;
          const score = throwScore(landingOf(ctx, state, self, special, dir, walk, foes, mates));
          const worth = score - walk * 0.8 - Math.abs(atan2Angle(yaw - self.facing)) * 0.4;
          if (worth > most) [most, best] = [worth, { yaw, walk, score }];
        }
      }
      if (best.walk > 0) walked++;
      expect(bestThrow(ctx, state, self, special, foes, mates, walkable)).toEqual(best);
    }
    if (lava.length) expect(walked).toBeGreaterThan(0);
  });

  it('finds a path asked about at several lengths as safe as it is at each', () => {
    let unsafe = 0;
    for (let k = 0; k < 200; k++) {
      const { position, y } = spot(k);
      const yaw = random() * 2 * Math.PI;
      const dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const path = safePath(arena, own, position, y, dir);
      for (let n = 0; n < 8; n++) {
        const length = random() * 6;
        const safe = pathIsSafe(arena, own, position, y, dir, length);
        if (!safe) unsafe++;
        expect(path(length)).toBe(safe);
      }
    }
    expect(unsafe).toBeGreaterThan(0);
  });

  it('never misses Lava that is near', () => {
    expect(hasLava(arena)).toBe(lava.length > 0);
    let near = 0;
    for (let k = 0; k < 2000; k++) {
      const { position, y } = spot(k);
      const r = random() * 3;
      const yaw = random() * 2 * Math.PI;
      const g = groundBelow(arena, position.x + Math.sin(yaw) * r, position.z + Math.cos(yaw) * r, y + 1);
      if (!g || !arena.walk[g.surface]!.lava) continue;
      near++;
      expect(lavaMayBeNear(arena, position, r)).toBe(true);
    }
    if (lava.length) expect(near).toBeGreaterThan(50);
  });
});
