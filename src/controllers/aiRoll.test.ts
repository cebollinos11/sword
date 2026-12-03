import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion, type AiDifficulty } from '../tuning';
import { createInitialState, KNOCKDOWN_MOTION, secondsToTicks, wait, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';

const tuning = loadTuningData();

/**
 * An AI (Fighter 1) lying knocked down on the ground at the origin, facing -z (its right is +x), its push over; a still enemy
 * (Fighter 0) standing `side` m to its right of its feet.
 */
function lyingAi(side: number): SimState {
  const s = createInitialState(tuning, 7, [{ position: { x: side, z: -1.2 }, facing: 0 }, { position: { x: 0, z: 0 }, facing: Math.PI }]);
  const end = secondsToTicks(weaponMotion(tuning, s.fighters[1]!.weapon, KNOCKDOWN_MOTION)!.duration);
  const down = { ...s.fighters[1]!, action: { kind: 'Knockdown', phase: 'Down', ticks: 0, guard: null } as const, motion: { name: KNOCKDOWN_MOTION, tick: end } };
  return { ...s, fighters: [s.fighters[0]!, down] };
}

/** The side of the first Recovery Roll the AI makes within `ticks`, or null. */
function rolls(difficulty: AiDifficulty, start: SimState, ticks = 60): string | null {
  const run = runControllers(tuning, start, [scriptedController(wait(ticks)), createAiController(tuning, difficulty)], ticks);
  for (const s of run.states) {
    const a = s.fighters[1]!.action;
    if (a.kind === 'Knockdown' && a.phase === 'Roll') return a.side ?? null;
  }
  return null;
}

describe('AI Controller: Recovery Roll', () => {
  it('an Expert rolls away from the side its enemy stands on', () => {
    expect(rolls(aiDifficulty(tuning, 'Expert'), lyingAi(1))).toBe('Left');
    expect(rolls(aiDifficulty(tuning, 'Expert'), lyingAi(-1))).toBe('Right');
  });

  it('rolls more readily up the ladder, and the legacy tiers never do', () => {
    const rate = (d: string) => aiDifficulty(tuning, d).rollRate ?? 0;
    expect(rate('Beginner')).toBeGreaterThan(0);
    expect(rate('Skilled')).toBeGreaterThan(rate('Beginner'));
    expect(rate('Expert')).toBeGreaterThan(rate('Skilled'));
    for (const d of ['Easy', 'Normal', 'Hard']) {
      expect(rate(d)).toBe(0);
      expect(rolls(aiDifficulty(tuning, d), lyingAi(1), tuning.kick.knockdownTicks)).toBeNull();
    }
  });

  it('never rolls with rollRate 0, and always picks a side with rollRate 1', () => {
    const expert = aiDifficulty(tuning, 'Expert');
    expect(rolls({ ...expert, rollRate: 0 }, lyingAi(1), tuning.kick.knockdownTicks)).toBeNull();
    // Its enemy straight off its feet: either side is away.
    expect(['Left', 'Right']).toContain(rolls({ ...expert, rollRate: 1 }, lyingAi(0), 20));
  });
});
