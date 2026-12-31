/** `stompRate`: an AI Stomps the enemy it sees lying knocked down (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, duelPlacements, IDLE_INTENT, type SimState, step } from '../sim';
import { isAiMemory } from '../net/messages';
import { skillOf } from './ai';
import { aiDifficulty, aiStyle, createAiController } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const TIERS = ['Beginner', 'Skilled', 'Expert'] as const;

/** `s` with Fighter `i` just knocked down, facing Fighter 0. */
const down = (s: SimState, i: number): SimState => ({
  ...s,
  fighters: s.fighters.map((f, k) => (k === i ? { ...f, action: { kind: 'Knockdown', phase: 'Falling', ticks: 0, guard: null }, motion: { name: 'Knockdown', tick: 0 } } : f)),
});

/** An AI beside an enemy knocked down `at` m ahead, over `seeds` Knockdowns: how many it Stomped, how many of those landed, and its memories. */
function stomps(ai: AiDifficulty, { at = 2, seeds = 40, style, weapon = 'Arming Sword', third }: { at?: number; seeds?: number; style?: string; weapon?: string; third?: number } = {}) {
  let begun = 0;
  let landed = 0;
  const memories: unknown[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const me = createAiController(repo, ai, style);
    const [a, b] = duelPlacements(at);
    const places = third === undefined ? [a!, b!] : [a!, b!, { ...b!, position: { x: b!.position.x + third, z: b!.position.z } }];
    let s = down(createInitialState(repo, seed, places, places.map((_, k) => (k === 0 ? weapon : 'Arming Sword')), places.map((_, k) => Math.min(k, 1))), 1);
    for (let k = 0; k < 130; k++) {
      const was = s.fighters[0]!.action.kind;
      s = step(s, [me.intent(s, 0), ...places.slice(1).map(() => IDLE_INTENT)], repo);
      const is = s.fighters[0]!.action;
      if (is.kind === 'Kick' && was !== 'Kick' && is.stomp) begun++;
      landed += s.events.filter((e) => e.type === 'KickLanded' && e.attacker === 0 && e.outcome === 'Stomp').length;
      memories.push(me.save!());
    }
  }
  return { begun, landed, memories };
}

describe('AI: Stomping an enemy lying down (stompRate)', () => {
  it('always meaning to, it walks up and lands it on nearly every Knockdown, near or a few steps off, with any grip', () => {
    for (const weapon of ['Arming Sword', 'Halberd', 'Sword and Shield']) {
      for (const at of [1, 2]) {
        const { begun, landed } = stomps({ ...aiDifficulty(repo, 'Expert'), stompRate: 1 }, { at, weapon, seeds: 10 });
        expect(begun, `${weapon} from ${at} m`).toBeGreaterThanOrEqual(9);
        expect(landed, `${weapon} from ${at} m`).toBeGreaterThanOrEqual(begun - 1);
      }
    }
  });

  it('as shipped, a Beginner never does, a Skilled one very rarely and an Expert sometimes', () => {
    const [beginner, skilled, expert] = TIERS.map((t) => stomps(aiDifficulty(repo, t), { seeds: 200 }).begun / 200);
    expect(beginner).toBe(0);
    expect(skilled).toBeGreaterThan(0);
    expect(skilled).toBeLessThan(0.1);
    expect(expert).toBeGreaterThan(0.15);
    expect(expert).toBeLessThan(0.35);
  });

  it('Aggressive, Tricky, Reckless and Showoff Stomp more, but a Beginner still never', () => {
    for (const style of ['Aggressive', 'Tricky', 'Reckless', 'Showoff']) {
      const [beginner, skilled, expert] = TIERS.map((t) => skillOf(repo, aiDifficulty(repo, t), aiStyle(repo, style)).stompRate);
      expect(beginner, style).toBe(0);
      expect(skilled, style).toBeGreaterThan(aiDifficulty(repo, 'Skilled').stompRate!);
      expect(expert, style).toBeGreaterThan(aiDifficulty(repo, 'Expert').stompRate!);
      expect(expert, style).toBeLessThan(1);
    }
    expect(stomps(aiDifficulty(repo, 'Beginner'), { style: 'Reckless' }).begun).toBe(0);
  });

  it('does not with another enemy on its feet beside the body', () => {
    const always = { ...aiDifficulty(repo, 'Expert'), stompRate: 1 };
    expect(stomps(always, { at: 1.5, third: 0.8, seeds: 10 }).begun).toBe(0);
  });

  it('its roll is part of its memory, which goes over the wire', () => {
    const { memories } = stomps({ ...aiDifficulty(repo, 'Expert'), stompRate: 1 }, { seeds: 1 });
    expect(memories.some((m) => (m as { stomp?: unknown }).stomp !== undefined)).toBe(true);
    expect(memories.every(isAiMemory)).toBe(true);
    expect(isAiMemory({ ...(memories[0] as object), stomp: { fighter: 1, until: 5, go: 'yes' } })).toBe(false);
  });
});
