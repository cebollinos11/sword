/** Two AIs on the two sides of a thin Wall walk round it to each other, and do not swing through it (`walledOff`). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData } from '../tuning';
import { createInitialState, type Placement } from '../sim';
import { createAiController, runControllers } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());

/** A 12 m square floor in four strips round a Wall 4 m long, `top` m high, along x in its middle. */
const floor = (top: number): TuningData => {
  const quad = (id: string, x0: number, z0: number, x1: number, z1: number) => ({ id, points: [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]] });
  const arena = parseArena(
    {
      name: 'walled',
      walk: [quad('WALK_s', -2, -6, 2, 0), quad('WALK_n', -2, 0, 2, 6), quad('WALK_w', -6, -6, -2, 6), quad('WALK_e', 2, -6, 6, 6)],
      walls: [{ id: 'WALL_mid', a: [-2, 0], b: [2, 0], bottom: 0, top }],
    },
    'walled',
  );
  return { ...repo, arenas: { ...repo.arenas, walled: arena } };
};
/** Either side of the Wall, 1.3 m apart, facing each other. */
const APART: readonly Placement[] = [{ position: { x: 0.3, z: -0.65 }, facing: 0 }, { position: { x: 0.3, z: 0.65 }, facing: Math.PI }];

function fight(difficulty: string, seed: number) {
  const tuning = floor(3);
  return runControllers(tuning, createInitialState(tuning, seed, APART, ['Arming Sword', 'Arming Sword'], [0, 1], 'walled'), [createAiController(tuning, difficulty), createAiController(tuning, difficulty)], 900);
}

describe('AI: an enemy behind a Wall', { timeout: 60_000 }, () => {
  it.each(['Normal', 'Hard', 'Skilled', 'Expert'])('%s walks round to it and fights it there', (difficulty) => {
    for (const seed of [1, 2, 3]) {
      const { states, events } = fight(difficulty, seed);
      const met = states.findIndex(({ fighters: [a, b] }) => a!.position.z * b!.position.z > 0 || Math.min(Math.abs(a!.position.x), Math.abs(b!.position.x)) > 2);
      expect(met, `seed ${seed}: they meet`).toBeGreaterThan(0);
      expect(met, `seed ${seed}: within 4 s`).toBeLessThan(240);
      expect(events.filter((e) => e.type === 'Hit' || e.type === 'Block').length, `seed ${seed}: blows`).toBeGreaterThan(0);
    }
  });
});
