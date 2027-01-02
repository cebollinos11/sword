/** `legSweepRate`: with the Quarterstaff an AI now and then swings at the legs from the side, to knock its enemy down (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, duelPlacements, hashValue, type HitEvent, IDLE_INTENT, step } from '../sim';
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
      // About a fifth over many seeds, for every tier; these few scatter about it.
      expect(heavy.length / all.length, tier).toBeGreaterThan(0.15);
      expect(heavy.every((h) => h.zone === 'legs' && (h.direction === 'Left' || h.direction === 'Right')), tier).toBe(true);
    }
  });

  /** Its swings with a Quarterstaff (against another AI of its tier, or a Fighter standing still), how many were sweeps, and what each sweep was begun at (as seen). */
  function swings(tier: string, foe: 'ai' | 'still') {
    let all = 0;
    const at: string[] = [];
    for (let seed = 11; seed < 19; seed++) {
      const d: AiDifficulty = { ...aiDifficulty(repo, tier), specialRate: 0, whirlwindRate: 0 };
      const [me, it] = [createAiController(repo, d), createAiController(repo, d)];
      let s = createInitialState(repo, seed, duelPlacements(2), ['Quarterstaff', 'Arming Sword']);
      for (let t = 0; t < 1800; t++) {
        const was = s.fighters[0]!.action;
        s = step(s, [me.intent(s, 0), foe === 'ai' ? it.intent(s, 1) : IDLE_INTENT], repo);
        const is = s.fighters[0]!.action;
        if (is.kind !== 'Attack' || is.phase !== 'Wind-up' || (was.kind === 'Attack' && was.phase === 'Wind-up')) continue;
        all++;
        const memory = me.save() as { attackPlan: { sweep?: true } | null; seen: { fighters: { action: { kind: string; cause?: string } }[] }[] };
        const seen = memory.seen[0]!.fighters[1]!.action;
        if (memory.attackPlan?.sweep) at.push(seen.kind === 'Stagger' ? `${seen.kind} ${seen.cause}` : seen.kind);
      }
    }
    return { all, at, share: at.length / all };
  }

  it('a sweep is a clear minority of its swings, at a Fighter standing still as at another AI, and still part of its play', () => {
    for (const tier of ['Beginner', 'Skilled', 'Expert']) {
      const still = swings(tier, 'still');
      expect(still.share, tier).toBeGreaterThan(0.1);
      expect(still.share, tier).toBeLessThan(0.35);
      const { share, at } = swings(tier, 'ai');
      expect(share, tier).toBeLessThan(0.25);
      expect(at.length, tier).toBeGreaterThan(0);
      // Never the punish for a Block: its blade would come as the recoil ends. Nor at one lying down.
      expect(at.filter((k) => k === 'Stagger Blocked' || k === 'Knockdown'), tier).toEqual([]);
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
