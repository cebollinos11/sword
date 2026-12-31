/** `rearStabRate`: an AI stabs back at an enemy behind it (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, IDLE_INTENT, type Intent, type SimState, step } from '../sim';
import { isAiMemory } from '../net/messages';
import { skillOf } from './ai';
import { aiDifficulty, aiStyle, createAiController } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const always = { ...aiDifficulty(repo, 'Expert'), rearStabRate: 1 };

interface Setup {
  weapon?: string;
  /** Where the others stand: [x, z, team]; Fighter 0, the AI, is at the origin facing +z. */
  others?: readonly (readonly [number, number, number])[];
  intents?: Intent;
  seeds?: number;
  ticks?: number;
  /** Ticks it only watches first. */
  watch?: number;
}

/** An AI with an enemy 1.2 m in front of it and one 1.1 m behind, over `seeds` fights: how many had a Rear Stab, how many of those struck an enemy, or a mate, and its memories. */
function fights(ai: AiDifficulty, { weapon = 'Arming Sword', others = [[0, 2.6, 1], [0, -1.1, 1]], intents = IDLE_INTENT, seeds = 20, ticks = 60, watch = 0 }: Setup = {}) {
  let stabbed = 0;
  let hit = 0;
  let mates = 0;
  const memories: unknown[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const me = createAiController(repo, ai);
    const places = [{ position: { x: 0, z: 0 }, facing: 0 }, ...others.map(([x, z]) => ({ position: { x, z }, facing: 0 }))];
    let s: SimState = createInitialState(repo, seed, places, places.map((_, k) => (k === 0 ? weapon : 'Arming Sword')), [0, ...others.map((o) => o[2])]);
    let did = false;
    let struck = false;
    for (let k = 0; k < ticks + 60; k++) {
      const means = me.intent(s, 0);
      s = step(s, [k >= watch && (k < ticks || did) ? means : IDLE_INTENT, ...others.map(() => intents)], repo);
      const a = s.fighters[0]!.action;
      const rear = a.kind === 'Attack' && a.rear === true;
      if (rear) {
        did = true;
        memories.push(me.save());
        for (const e of s.events) if (e.type === 'Hit' && e.attacker === 0) s.fighters[e.defender]!.team === 0 ? mates++ : (struck = true);
      } else {
        memories.push(me.save());
        if (did) break;
      }
    }
    stabbed += did ? 1 : 0;
    hit += struck ? 1 : 0;
  }
  return { stabbed, hit, mates, memories };
}

describe('AI: a Rear Stab at an enemy behind it (rearStabRate)', () => {
  it.each(['Arming Sword', 'Halberd', 'Flail', 'Sword and Shield', 'Twin Swords'])('always meaning to, with the %s, it stabs back and hits', (weapon) => {
    const { stabbed, hit } = fights(always, { weapon });
    expect(stabbed).toBeGreaterThanOrEqual(18);
    expect(hit).toBeGreaterThanOrEqual(stabbed - 1);
  });

  it('as shipped, an Expert does it more than a Skilled one, and a Beginner, Easy, Normal and Hard never', () => {
    const [skilled, expert] = ['Skilled', 'Expert'].map((t) => fights(aiDifficulty(repo, t), { seeds: 100, ticks: 25 }).stabbed / 100);
    expect(skilled).toBeGreaterThan(0.1);
    expect(expert).toBeGreaterThan(skilled!);
    for (const t of ['Beginner', 'Easy', 'Normal', 'Hard']) {
      expect(fights(aiDifficulty(repo, t), { seeds: 20 }).stabbed, t).toBe(0);
      for (const style of Object.keys(repo.ai.styles)) expect(skillOf(repo, aiDifficulty(repo, t), aiStyle(repo, style)).rearStabRate, `${t} ${style}`).toBe(0);
    }
  });

  it('never without an enemy behind it, near enough', () => {
    expect(fights(always, { others: [[0, 2.6, 1]] }).stabbed).toBe(0);
    expect(fights(always, { others: [[0, 1.5, 1], [0, -4, 1]], ticks: 20 }).stabbed).toBe(0);
  });

  it('never into a Thrust Block', () => {
    expect(fights(always, { intents: { ...IDLE_INTENT, block: true, direction: 'Thrust' }, watch: 20, ticks: 50 }).stabbed).toBe(0);
  });

  it('never through a teammate', () => {
    const { stabbed, mates } = fights(always, { weapon: 'Halberd', others: [[0, 2.6, 1], [0, -1.6, 1], [0.1, -0.8, 0]], ticks: 15 });
    expect(stabbed).toBe(0);
    expect(mates).toBe(0);
  });

  it('from behind its shield the plan is part of its memory, which goes over the wire', () => {
    const { memories } = fights(always, { weapon: 'Sword and Shield', seeds: 8, others: [[0, 1.5, 1], [0, -1.1, 1]] });
    expect(memories.every(isAiMemory)).toBe(true);
  });
});
