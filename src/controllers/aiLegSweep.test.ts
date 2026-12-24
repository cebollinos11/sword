/** `legSweepRate`: with the Quarterstaff an AI often swings at the legs from the side, to knock its enemy down (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, duelPlacements, hashValue, type HitEvent } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const SEEDS = [1, 2, 3, 4];

const play = (weapon: string, difficulty: AiDifficulty, seed: number) =>
  runControllers(repo, createInitialState(repo, seed, duelPlacements(2), [weapon, 'Arming Sword']), [createAiController(repo, difficulty), scriptedController([])], 1500);

/** The Hits an AI with a Quarterstaff lands on a Fighter standing still. */
const hits = (difficulty: AiDifficulty): HitEvent[] =>
  SEEDS.flatMap((seed) => play('Quarterstaff', difficulty, seed).events.filter((e): e is typeof e & HitEvent => e.type === 'Hit' && e.attacker === 0));

describe('AI: sweeping legs with the Quarterstaff (legSweepRate)', () => {
  it('Beginner, Skilled and Expert knock a standing Fighter down with a good share of their Hits, all of them side swings on the legs', () => {
    for (const tier of ['Beginner', 'Skilled', 'Expert']) {
      const all = hits(aiDifficulty(repo, tier));
      const heavy = all.filter((h) => h.heavy);
      expect(heavy.length / all.length, tier).toBeGreaterThan(0.2);
      expect(heavy.every((h) => h.zone === 'legs' && (h.direction === 'Left' || h.direction === 'Right')), tier).toBe(true);
    }
  });

  it('without the knob it swings at the chest, and all but never knocks down', () => {
    const all = hits({ ...aiDifficulty(repo, 'Expert'), legSweepRate: 0 });
    expect(all.filter((h) => h.heavy).length / all.length).toBeLessThan(0.05);
  });

  it('changes nothing with a Weapon that has no leg sweep', () => {
    const last = (legSweepRate: number) => hashValue(play('Longsword', { ...aiDifficulty(repo, 'Expert'), legSweepRate }, 1).final);
    expect(last(1)).toBe(last(0));
  });
});
