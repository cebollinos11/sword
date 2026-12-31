/** `kickBrace`: an AI stops moving before a Kick arrives, so the Kick only Shoves it (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, duelPlacements, IDLE_INTENT, step } from '../sim';
import { isAiMemory } from '../net/messages';
import { aiDifficulty, createAiController } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const TIERS = ['Beginner', 'Skilled', 'Expert'] as const;

/** A Player-like kicker walks in at the AI and Kicks it from `from` (m), again and again: the shares of its Kicks that knocked it down and that Shoved it. */
function kicked(difficulty: AiDifficulty, from: number, seeds = 6): { down: number; shoved: number; kicks: number; memories: unknown[] } {
  let kicks = 0;
  let down = 0;
  let shoved = 0;
  const memories: unknown[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const ai = createAiController(repo, difficulty);
    let s = createInitialState(repo, seed, duelPlacements(4), ['Arming Sword', 'Arming Sword']);
    let rest = 60;
    for (let k = 0; k < 1200; k++) {
      const [a, b] = s.fighters;
      const dx = b!.position.x - a!.position.x;
      const dz = b!.position.z - a!.position.z;
      const dist = Math.hypot(dx, dz);
      rest--;
      const kick = rest <= 0 && a!.action.kind === 'Idle' && dist <= from && b!.action.kind !== 'Knockdown';
      if (kick) {
        kicks++;
        rest = 100;
      }
      const its = ai.intent(s, 1);
      if (a!.action.kind === 'Kick') memories.push(ai.save!());
      s = step(s, [{ ...IDLE_INTENT, face: Math.atan2(dx, dz), kick, move: dist > from - 0.1 ? { x: dx / dist, z: dz / dist } : { x: 0, z: 0 } }, its], repo);
      for (const e of s.events) {
        if (e.type !== 'KickLanded' || e.attacker !== 0) continue;
        if (e.outcome === 'Knockdown') down++;
        else shoved++;
      }
    }
  }
  return { down: down / kicks, shoved: shoved / kicks, kicks, memories };
}

describe('AI: bracing for a Kick (kickBrace)', () => {
  it('always bracing, it is all but never knocked down at any tier, from near or as far as a Kick reaches', () => {
    for (const tier of TIERS) {
      for (const from of [1.1, 2]) {
        const { down, shoved, kicks } = kicked({ ...aiDifficulty(repo, tier), kickBrace: 1 }, from);
        expect(kicks, tier).toBeGreaterThan(30);
        expect(down, `${tier} from ${from} m`).toBeLessThan(0.15);
        expect(shoved, `${tier} from ${from} m`).toBeGreaterThan(0.5);
      }
    }
  });

  it('as shipped, each tier is knocked down less than without it, a better one less often, and none never', () => {
    const shares = TIERS.map((tier) => {
      const d = aiDifficulty(repo, tier);
      const shipped = kicked(d, 2, 12).down;
      expect(shipped, tier).toBeLessThan(kicked({ ...d, kickBrace: 0 }, 2).down * 0.8);
      expect(shipped, tier).toBeGreaterThan(0);
      return shipped;
    });
    expect(shares[1]).toBeLessThan(shares[0]!);
    expect(shares[2]).toBeLessThan(shares[1]!);
  });

  it('never with the Dumb Quirk\'s defendRate 0, and Easy, Normal and Hard keep no roll', () => {
    const rolls = (d: AiDifficulty) => kicked(d, 1.5, 1).memories.filter((m) => 'kickBrace' in (m as object));
    expect(rolls({ ...aiDifficulty(repo, 'Expert'), kickBrace: 1, defendRate: 0 })).toEqual([]);
    for (const tier of ['Easy', 'Normal', 'Hard']) expect(rolls(aiDifficulty(repo, tier)), tier).toEqual([]);
  });

  it('the roll is kept in its memory, which passes the resync validator', () => {
    const rolled = kicked(aiDifficulty(repo, 'Skilled'), 1.5, 1).memories.filter((m) => 'kickBrace' in (m as object));
    expect(rolled.length).toBeGreaterThan(0);
    const memory = rolled[0] as object;
    expect(isAiMemory(memory)).toBe(true);
    expect(isAiMemory({ ...memory, kickBrace: { kicker: 0, brace: 1 } })).toBe(false);
  });
});
