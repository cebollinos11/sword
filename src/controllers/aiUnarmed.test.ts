import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createInitialState, disarmed, duelPlacements, IDLE_INTENT, inDuel, step, type SimState } from '../sim';
import { createAiController } from './ai';
import type { Controller } from './controller';

const tuning = loadTuningData();
const TICKS = 60 * 60;

/** Fighter 0 with no Weapon and Fighter 1 with `weapon` (null: none either), no Throwing Daggers. */
function bout(weapon: string | null, seed: number): SimState {
  const s = createInitialState(tuning, seed * 77, duelPlacements(5), ['Arming Sword', weapon ?? 'Arming Sword'], [0, 1]);
  return { ...s, fighters: s.fighters.map((f, i) => ({ ...(i === 0 || weapon === null ? disarmed(f, tuning) : f), daggers: 0 })) };
}

/** Fights `s` out: what Fighter 0 did, and whether it won. */
function fight(s: SimState, ais: readonly Controller[], watch: (s: SimState, i: ReturnType<Controller['intent']>) => void = () => {}) {
  const got = { punches: 0, hits: 0, won: false };
  for (let k = 0; k < TICKS && s.fighters.every(inDuel); k++) {
    const intents = ais.map((a, i) => a.intent(s, i));
    watch(s, intents[0]!);
    s = step(s, intents, tuning);
    for (const e of s.events) {
      if (e.type === 'PunchLanded' && e.attacker === 0) got.punches++;
      if (e.type === 'Hit' && e.attacker === 1) got.hits++;
    }
  }
  got.won = inDuel(s.fighters[0]!) && !inDuel(s.fighters[1]!);
  return got;
}

const tally = (difficulty: string, foe: string, weapon: string, seeds = 10) => {
  const all = Array.from({ length: seeds }, (_, k) => fight(bout(weapon, k + 1), [createAiController(tuning, difficulty), createAiController(tuning, foe)]));
  return { won: all.filter((r) => r.won).length, punches: all.reduce((n, r) => n + r.punches, 0), hits: all.reduce((n, r) => n + r.hits, 0) };
};

describe('the AI with no Weapon (ai/unarmed.ts)', { timeout: 120_000 }, () => {
  it('fights with its fists: it never asks for a Draw, a Block or a Whirlwind, and stays Sheathed', () => {
    let punched = false;
    fight(bout('Arming Sword', 3), [createAiController(tuning, 'Expert'), createAiController(tuning, 'Expert')], (s, i) => {
      expect([i.block, i.sheathe === true]).toEqual([false, false]);
      expect(s.fighters[0]!.sheathed).toBe(true);
      expect(['Attack', 'Block', 'Whirlwind', 'Draw']).not.toContain(s.fighters[0]!.action.kind);
      punched ||= s.fighters[0]!.action.kind === 'Punch';
    });
    expect(punched).toBe(true);
  });

  // Walking up and Punching without a break (what it did before) won about half of these at Skilled and one in ten at Expert.
  it.each(['Skilled', 'Expert'])('with its fists alone, holds its own against an armed AI of its own difficulty (%s)', (difficulty) => {
    expect(tally(difficulty, difficulty, 'Arming Sword').won).toBeGreaterThanOrEqual(5);
    expect(tally(difficulty, difficulty, 'Halberd').won).toBeGreaterThanOrEqual(8);
  });

  // It once Punched where it had last seen its target (its reaction time ago), so one that only kept walking was never hit.
  it.each(['Beginner', 'Skilled', 'Expert'])('hits a target that never stops walking, backward, sideways or both (%s)', (difficulty) => {
    for (const [back, side] of [[1, 0], [0, 1], [0, -1], [0.7, 0.7]] as const) {
      let thrown = 0;
      let landed = 0;
      for (let seed = 1; seed <= 6; seed++) {
        let s = bout('Arming Sword', seed);
        // The walker starts near one edge of the Arena and has it all behind it.
        const [a, b] = s.fighters as readonly [SimState['fighters'][number], SimState['fighters'][number]];
        const shift = back === 0 ? 0 : 6 * Math.sign(a.position.z - b.position.z);
        s = { ...s, fighters: s.fighters.map((f) => ({ ...f, hp: 1e6, maxHp: 1e6, position: { x: f.position.x, z: f.position.z + shift } })) };
        const ai = createAiController(tuning, difficulty, 'Aggressive', { quirks: ['NoThrow'] });
        for (let k = 0; k < 900 && s.fighters.every((f) => Math.hypot(f.position.x, f.position.z) < 9.5); k++) {
          const [me, foe] = s.fighters as readonly [SimState['fighters'][number], SimState['fighters'][number]];
          const dx = me.position.x - foe.position.x;
          const dz = me.position.z - foe.position.z;
          const l = Math.hypot(dx, dz);
          const walk = { ...IDLE_INTENT, face: Math.atan2(dx, dz), move: { x: (-dx * back + dz * side) / l, z: (-dz * back - dx * side) / l } };
          s = step(s, [ai.intent(s, 0), walk], tuning);
          for (const e of s.events) {
            if (e.type === 'PunchPhase' && e.fighter === 0 && e.phase === 'Release') thrown++;
            if (e.type === 'PunchLanded' && e.attacker === 0) landed++;
          }
        }
      }
      expect(thrown, `${back} back, ${side} aside`).toBeGreaterThan(10);
      expect(landed / thrown, `${back} back, ${side} aside: ${landed} of ${thrown}`).toBeGreaterThan(0.6);
    }
  });

  it('slips more of the swings the better it is', () => {
    const rate = (d: string) => { const r = tally(d, 'Expert', 'Arming Sword'); return r.punches / Math.max(1, r.hits); };
    expect(rate('Expert')).toBeGreaterThan(rate('Beginner'));
  });

  it('lets a Dumb one stand in the swing', () => {
    const dumb = createAiController(tuning, 'Expert', 'Balanced', { quirks: ['Dumb'] });
    const keen = createAiController(tuning, 'Expert');
    const hits = (ai: Controller) => Array.from({ length: 6 }, (_, k) => fight(bout('Arming Sword', k + 1), [ai, createAiController(tuning, 'Expert')])).reduce((n, r) => n + r.hits / Math.max(1, r.punches), 0);
    expect(hits(dumb)).toBeGreaterThan(hits(keen));
  });

  it('plays on the same from its saved memory', () => {
    const a = createAiController(tuning, 'Skilled');
    const foe = createAiController(tuning, 'Skilled');
    let s = bout('Arming Sword', 2);
    for (let k = 0; k < 200; k++) s = step(s, [a.intent(s, 0), foe.intent(s, 1)], tuning);
    const b = createAiController(tuning, 'Skilled');
    b.load(JSON.parse(JSON.stringify(a.save())));
    for (let k = 0; k < 200; k++) {
      const intent = a.intent(s, 0);
      expect(b.intent(s, 0)).toEqual(intent);
      s = step(s, [intent, foe.intent(s, 1)], tuning);
    }
  });
});
