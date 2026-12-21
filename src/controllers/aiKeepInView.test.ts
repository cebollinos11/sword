/**
 * Keeping enemies in view (`keepInView`, docs/plans/ai-behaviour.md): a Skilled or Expert AI with a second enemy wide of its focus
 * circles away from it until both are in front of it, where one without the knob circles whichever way it rolled.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, hold, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';
import { immortal } from './testFixtures';

const repo = loadTuningData();
const tough = immortal(repo);
const DEG = Math.PI / 180;
const TICKS = 120;

/** The angle (radians) between Fighters `a` and `b` as Fighter 0 sees them. */
function spread(s: SimState, a: number, b: number): number {
  const at = s.fighters[0]!.position;
  const bearing = (i: number) => Math.atan2(s.fighters[i]!.position.x - at.x, s.fighters[i]!.position.z - at.z);
  const d = Math.abs(bearing(a) - bearing(b)) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/**
 * An AI (Fighter 0) facing its focus (Fighter 1, 2 m ahead) with a second enemy (Fighter 2) 2.3 m to its left, both standing
 * still facing it, for TICKS Ticks: the angle between the two as it sees them at the start, the widest on the way, and at the end.
 */
function flanked(difficulty: AiDifficulty, seed: number): { start: number; widest: number; end: number } {
  const placements = [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: 2 }, facing: Math.PI },
    { position: { x: -2.3, z: 0 }, facing: Math.PI / 2 },
  ];
  const initial = createInitialState(tough, seed, placements, [], [0, 1, 1]);
  const ai = createAiController(tough, difficulty);
  const run = runControllers(tough, initial, [ai, scriptedController(hold(TICKS, { face: Math.PI })), scriptedController(hold(TICKS, { face: Math.PI / 2 }))], TICKS);
  const spreads = run.states.map((s) => spread(s, 1, 2));
  return { start: spreads[0]!, widest: Math.max(...spreads), end: spreads[spreads.length - 1]! };
}

/** An Expert that circles and never swings, leaps, Kicks, throws, hops or idles, with `keepInView` as given. */
const calm = (keepInView: number): AiDifficulty => ({
  ...aiDifficulty(repo, 'Expert'),
  keepInView,
  aggression: 0,
  kickRate: 0,
  throwRate: 0,
  whirlwindRate: 0,
  whirlwindAlone: 0,
  kite: 0,
  jumpStep: 0,
  idleLife: 0,
  rhythm: 0,
  jumpAttackRate: 0,
  pressure: 0,
  caution: 0,
});

describe('AI keepInView: a skilled fighter is hard to flank', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

  it('Skilled and Expert keep enemies in view at 0.6 and 0.9; Beginner, Easy, Normal and Hard never', () => {
    expect(aiDifficulty(repo, 'Skilled').keepInView).toBe(0.6);
    expect(aiDifficulty(repo, 'Expert').keepInView).toBe(0.9);
    for (const tier of ['Beginner', 'Easy', 'Normal', 'Hard']) expect(aiDifficulty(repo, tier).keepInView ?? 0, tier).toBe(0);
  });

  it('with a second enemy at its side, it circles until both are in front of it', () => {
    for (const seed of seeds) {
      const { start, widest, end } = flanked(calm(1), seed);
      expect(start).toBeCloseTo(90 * DEG, 5);
      // It never lets the second enemy round behind it, and ends with both well inside its view.
      expect(widest, `seed ${seed}`).toBeLessThan(start + 1 * DEG);
      expect(end, `seed ${seed}`).toBeLessThan(30 * DEG);
    }
  });

  it('without it, it circles whichever way it rolled: on some seeds the second enemy drifts round behind it', () => {
    const widest = seeds.map((seed) => flanked(calm(0), seed).widest);
    expect(widest.some((w) => w > 130 * DEG)).toBe(true);
  });
});
