import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty, type AiStyle } from '../tuning';
import { createInitialState, step, wait, type Intent, type SimEvent, type SimState } from '../sim';
import { aiDifficulty, aiStyle, createAiController, scriptedController, type Controller } from './index';
import { skillOf } from './ai';

/** The AI's Cartwheel Attacks (`cartwheelAttackRate`): in past its target's side, swinging in the flight. Its Cartwheels off a throw's path are in aiThrowables.test.ts. */

const repo = loadTuningData();
/** Nobody falls, so a long fight counts. */
const tough = { ...repo, fighter: { ...repo.fighter, maxHp: 1e9 } };
/** Only Cartwheel Attacks, as often as it can. */
const wheeler = (extra: Partial<AiDifficulty> = {}): AiDifficulty => ({
  ...aiDifficulty(repo, 'Expert'), mistakeRate: 0, aggression: 0, kickRate: 0, throwRate: 0, preempt: 0, jumpAttackRate: 0, jumpStep: 0, whirlwindRate: 0, cartwheelAttackRate: 1, ...extra,
});

interface Fight { wheels: number; attacks: number; airborne: number; hits: number }

/** `ai` (Fighter 0) against `foe` (Fighter 1, 3 m off) and `others`, in `weapon`, for `ticks`. */
function fight(ai: Controller, foe: Controller, seed: number, ticks: number, opts: { weapon?: string; others?: readonly { x: number; z: number }[] } = {}): Fight {
  const { weapon = 'Arming Sword', others = [] } = opts;
  const at = [{ x: 0, z: 0 }, { x: 0, z: 3 }, ...others];
  let s: SimState = createInitialState(tough, seed, at.map((position, i) => ({ position, facing: i === 1 ? Math.PI : 0 })), at.map(() => weapon), at.map((_, i) => (i === 1 ? 1 : 0)));
  const out: Fight = { wheels: 0, attacks: 0, airborne: 0, hits: 0 };
  const idle = scriptedController(wait(1));
  for (let t = 0; t < ticks; t++) {
    const before = s.fighters[0]!;
    const intents: Intent[] = [ai.intent(s, 0), foe.intent(s, 1), ...others.map((_, i) => idle.intent(s, i + 2))];
    s = step(s, intents, tough);
    const now = s.fighters[0]!;
    if (now.action.kind === 'Cartwheel' && before.action.kind !== 'Cartwheel') out.wheels++;
    if (now.action.kind === 'Attack' && before.action.kind === 'Cartwheel') out.attacks++;
    const flying = now.air?.wheel !== undefined;
    if (flying && now.action.kind === 'Attack' && now.action.phase === 'Release' && !(before.action.kind === 'Attack' && before.action.phase === 'Release')) out.airborne++;
    if (flying) out.hits += s.events.filter((e: SimEvent) => e.type === 'Hit' && e.attacker === 0 && e.defender === 1).length;
  }
  return out;
}
const sum = (runs: readonly Fight[]): Fight => runs.reduce((a, b) => ({ wheels: a.wheels + b.wheels, attacks: a.attacks + b.attacks, airborne: a.airborne + b.airborne, hits: a.hits + b.hits }));
const seeds = (n: number, run: (seed: number) => Fight): Fight => sum(Array.from({ length: n }, (_, i) => run(i + 1)));
const still = () => scriptedController(wait(1));

describe('AI: attacking out of a Cartwheel', () => {
  for (const weapon of ['Arming Sword', 'Longsword', 'Twin Swords']) {
    it(`with the ${weapon} it swings out of every one, Releases in the air, and mostly hits a target standing still`, () => {
      const r = seeds(6, (seed) => fight(createAiController(tough, wheeler()), still(), seed, 600, { weapon }));
      expect(r.wheels).toBeGreaterThanOrEqual(6);
      expect(r.attacks).toBe(r.wheels);
      expect(r.airborne).toBeGreaterThanOrEqual(r.wheels * 0.9);
      expect(r.hits).toBeGreaterThanOrEqual(r.wheels * 0.6);
    });
  }

  it('sparingly by default; a Tricky AI more, a Showoff the most, at every tier', { timeout: 120_000 }, () => {
    /** Cartwheel Attacks begun by `tier` playing `style` over `n` whole Duels, from 6 m, against a Skilled AI. */
    const count = (tier: string, style: string, n: number): number => {
      let begun = 0;
      for (let seed = 1; seed <= n; seed++) {
        const ais = [createAiController(repo, tier, style), createAiController(repo, 'Skilled')];
        let s = createInitialState(repo, seed, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }], [], [0, 1]);
        for (let t = 0; t < 3600 && s.fighters.every((f) => f.hp > 0); t++) {
          const was: string = s.fighters[0]!.action.kind;
          s = step(s, ais.map((ai, i) => ai.intent(s, i)), repo);
          if (was === 'Cartwheel' && s.fighters[0]!.action.kind === 'Attack') begun++;
        }
      }
      return begun;
    };
    const n = 40;
    const [plain, tricky, showoff] = [count('Expert', 'Balanced', n), count('Expert', 'Tricky', n), count('Expert', 'Showoff', n)];
    expect(plain).toBeGreaterThan(0);
    expect(plain).toBeLessThanOrEqual(n / 4);
    expect(tricky).toBeGreaterThan(plain);
    expect(showoff).toBeGreaterThan(tricky);
    expect(count('Beginner', 'Balanced', 20)).toBe(0);
    expect(count('Beginner', 'Showoff', 20)).toBeGreaterThan(0);
  });

  it('the Styles order its rates: Showoff above Tricky above the rest', () => {
    for (const tier of ['Skilled', 'Expert']) {
      const rate = (style: AiStyle) => skillOf(repo, aiDifficulty(repo, tier), style);
      const [plain, tricky, showoff] = ['Balanced', 'Tricky', 'Showoff'].map((s) => rate(aiStyle(repo, s)));
      expect(tricky!.cartwheelAttackRate, tier).toBeGreaterThan(plain!.cartwheelAttackRate);
      expect(showoff!.cartwheelAttackRate, tier).toBeGreaterThan(tricky!.cartwheelAttackRate);
      expect(showoff!.cartwheelRate, tier).toBeGreaterThan(plain!.cartwheelRate);
    }
  });

  it('never into somebody standing in its way', () => {
    // Allies either side of the way in: every line past the target's side is taken.
    const r = seeds(4, (seed) => fight(createAiController(tough, wheeler({ footwork: 0.01, teamwork: 0 })), still(), seed, 60, { others: [{ x: 0.9, z: 1.3 }, { x: -0.9, z: 1.3 }] }));
    expect(r.wheels).toBe(0);
  });

  it('a memory saved at any point and loaded into a fresh Controller plays the same Intents', () => {
    const [a, b] = [createAiController(tough, wheeler()), createAiController(tough, wheeler())];
    let planned = 0;
    const both: Controller = {
      intent: (s, i) => {
        b.load(JSON.parse(JSON.stringify(a.save())));
        const it = a.intent(s, i);
        expect(b.intent(s, i)).toEqual(it);
        if ((a.save() as { wheelPlan?: unknown }).wheelPlan) planned++;
        return it;
      },
    };
    expect(fight(both, still(), 1, 400).wheels).toBeGreaterThan(0);
    expect(planned).toBeGreaterThan(0);
  });
});
