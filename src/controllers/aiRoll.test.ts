import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion, type AiDifficulty } from '../tuning';
import { createInitialState, KNOCKDOWN_MOTION, secondsToTicks, wait, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';
import { rollRateTick } from './ai';

const tuning = loadTuningData();

/**
 * An AI (Fighter 1) lying knocked down on the ground at the origin, facing -z (its right is +x), its push over; a still enemy
 * (Fighter 0) standing `side` m to its right of its feet.
 */
function lyingAi(side: number, seed = 7): SimState {
  const s = createInitialState(tuning, seed, [{ position: { x: side, z: -1.2 }, facing: 0 }, { position: { x: 0, z: 0 }, facing: Math.PI }]);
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
    const sure = { ...aiDifficulty(tuning, 'Expert'), rollRate: 1 };
    expect(rolls(sure, lyingAi(1))).toBe('Left');
    expect(rolls(sure, lyingAi(-1))).toBe('Right');
  });

  it('with its enemy straight ahead it rolls back about half the time, else to either side', () => {
    const sure = { ...aiDifficulty(tuning, 'Expert'), rollRate: 1 };
    const went: Record<string, number> = { Left: 0, Right: 0, Back: 0 };
    for (let seed = 1; seed <= 60; seed++) went[rolls(sure, lyingAi(0, seed), 20)!]!++;
    expect(went.Back).toBeGreaterThan(18);
    expect(went.Back).toBeLessThan(42);
    expect(Math.min(went.Left!, went.Right!)).toBeGreaterThan(5);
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

  it('rolls in about rollRate of its Knockdowns: Beginner almost never, Skilled half the time, Expert nine in ten', () => {
    expect(aiDifficulty(tuning, 'Beginner').rollRate).toBeLessThanOrEqual(0.05);
    expect(aiDifficulty(tuning, 'Skilled').rollRate).toBe(0.5);
    expect(aiDifficulty(tuning, 'Expert').rollRate).toBe(0.9);
    // The per-Tick chance compounds over the time lying back to the chance per Knockdown.
    for (const p of [0.05, 0.5, 0.9]) expect(1 - Math.pow(1 - rollRateTick(p, tuning.kick.knockdownTicks), tuning.kick.knockdownTicks)).toBeCloseTo(p, 10);
    expect([rollRateTick(0, 60), rollRateTick(1, 60)]).toEqual([0, 1]);
    // Played out: many Knockdowns, each from its own seed.
    const share = (d: string): number => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) if (rolls(aiDifficulty(tuning, d), lyingAi(1, seed), tuning.kick.knockdownTicks + 15)) n++;
      return n / 40;
    };
    expect(share('Expert')).toBeGreaterThan(0.75);
    expect(share('Skilled')).toBeGreaterThan(0.25);
    expect(share('Skilled')).toBeLessThan(0.75);
    expect(share('Beginner')).toBeLessThan(0.2);
  });

  it('never rolls with rollRate 0, and always picks a side with rollRate 1', () => {
    const expert = aiDifficulty(tuning, 'Expert');
    expect(rolls({ ...expert, rollRate: 0 }, lyingAi(1), tuning.kick.knockdownTicks)).toBeNull();
    // Its enemy straight off its feet: back or either side is away.
    expect(['Left', 'Right', 'Back']).toContain(rolls({ ...expert, rollRate: 1 }, lyingAi(0), 20));
  });
});
