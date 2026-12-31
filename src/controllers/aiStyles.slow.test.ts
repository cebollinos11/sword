/**
 * The data-only Styles (docs/plans/enemy-behaviours.md, Stage 2): Duels of each against a Balanced AI of the same tier, on
 * the Editor's flat Arena, counting its signature move. Counts over a fixed set of seeds, not exact sequences.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty, type TuningData } from '../tuning';
import { createInitialState, duelPlacements, step, TICK_RATE, type Action, type SimState } from '../sim';
import { aiDifficulty, createAiController, type AiController } from './index';
import { controllerIntents } from './controller';
import { immortal } from './testFixtures';

const repo = loadTuningData();
/** Nobody dies, so every Duel runs its whole length and the counts are over the same time. */
const endless: TuningData = immortal(repo);
const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
const TICKS = TICK_RATE * 60;

interface Counts {
  /** Chambers it planned (one per enemy Attack it chose to Chamber). */
  readonly planned: number;
  /** Of those, the ones that landed (a Chamber event of its own while that plan stood). */
  readonly landed: number;
  /** Chambers of its own, planned or not. */
  readonly chambers: number;
  /** Chains it started (attack held through a Recovery, or a Whiff Chain). */
  readonly chains: number;
  /** Recoveries it went into: each is a chance to Chain. */
  readonly recoveries: number;
}

const chaining = (a: Action): boolean => a.kind === 'Attack' && (a.chain !== undefined || a.whiffChain !== undefined);

/** Fighter 0 plays `style`, Fighter 1 a Balanced AI of the same tier (both with `knobs` changed); Fighter 0's counts over every seed. */
function duel(tier: string, style: string, seeds = SEEDS, knobs: Partial<AiDifficulty> = {}): Counts {
  const skill = { ...aiDifficulty(endless, tier), ...knobs };
  let planned = 0;
  let landed = 0;
  let chambers = 0;
  let chains = 0;
  let recoveries = 0;
  for (const seed of seeds) {
    const ais: AiController[] = [createAiController(endless, skill, style), createAiController(endless, skill, 'Balanced')];
    const plans = new Set<string>();
    const hits = new Set<string>();
    let s: SimState = createInitialState(endless, seed, duelPlacements(2.5));
    for (let t = 0; t < TICKS; t++) {
      const before = s.fighters[0]!.action;
      s = step(s, controllerIntents(s, ais), endless);
      const plan = (ais[0]!.save() as { defencePlan: { kind: string; attacker: number; attackStart: number } | null }).defencePlan;
      const key = plan?.kind === 'Chamber' ? `${plan.attacker}:${plan.attackStart}` : null;
      if (key !== null) plans.add(key);
      for (const e of s.events) {
        if (e.type !== 'Chamber' || e.chamberer !== 0) continue;
        chambers++;
        if (key !== null) hits.add(key);
      }
      const now = s.fighters[0]!.action;
      if (chaining(now) && !chaining(before)) chains++;
      if (now.kind === 'Attack' && now.phase === 'Recovery' && !(before.kind === 'Attack' && before.phase === 'Recovery')) recoveries++;
    }
    planned += plans.size;
    landed += hits.size;
  }
  return { planned, landed, chambers, chains, recoveries };
}

describe('the data-only Styles, against a Balanced AI of the same tier', () => {
  const balanced = { Beginner: duel('Beginner', 'Balanced'), Skilled: duel('Skilled', 'Balanced'), Expert: duel('Expert', 'Balanced') };

  it('a Chambermaster Chambers at least twice as often as Balanced at Skilled and Expert', () => {
    // Over 16 seeds a Skilled one's Chambers are a handful (5 against 6 once the Arming Sword's swings were reshaped), so over 64: 42 against 16 at
    // Skilled and 88 against 27 at Expert with those swings (48 against 19 and 90 against 34 over the next 64).
    const many = Array.from({ length: 64 }, (_, i) => i + 1);
    for (const tier of ['Skilled', 'Expert'] as const) {
      const plain = duel(tier, 'Balanced', many);
      const cm = duel(tier, 'Chambermaster', many);
      expect(cm.chambers, `${tier} ${JSON.stringify(cm)} vs ${JSON.stringify(plain)}`).toBeGreaterThanOrEqual(2 * plain.chambers);
    }
  }, 600_000);

  it('a Beginner Chambermaster plans no Chamber: its Reaction Time outlasts every Wind-up (settled with the user)', () => {
    expect(duel('Beginner', 'Chambermaster', SEEDS.slice(0, 4)).planned).toBe(0);
  });

  it('an Expert Chambermaster lands most of its Chambers, and a Skilled one (the Chamber timing error) no more of them', () => {
    // A Skilled AI's timing error is small (CHAMBER_SLOP × mistakeRate = 0.72: one Tick off on about 3 in 10 Chambers), too small to
    // show as fewer landed in Duels: over 256 seeds both landed 0.86, before the walk carry for every Weapon (289 of 336, 374 of 435) and
    // after it (297 of 346, 375 of 437); over 64 seeds the Skilled rate came out 0.07 above the Expert's. So over 256 seeds (a rate
    // moves by about 0.025 with the draw), the Skilled rate is held to the Expert's, plus noise.
    // No Primed Blade, which is not what this measures: with it an Expert lands 308 of 431 (0.71), without it 294 of 384 (0.77). No flaw of the AI's: until its
    // first Block the two fight the same (28 of 53 either way). But an enemy's swing straight off an exchange is the easy one to Chamber (106 of 114), a fresh
    // one, often a Feint, the hard one; and the Block that would begin an exchange ends it with a Primed Blade on, in a Bind. That leaves 55 easy ones where there were 114.
    const many = Array.from({ length: 256 }, (_, i) => i + 1);
    const skilled = duel('Skilled', 'Chambermaster', many, { primeRate: 0 });
    const expert = duel('Expert', 'Chambermaster', many, { primeRate: 0 });
    const rate = (c: Counts) => c.landed / c.planned;
    expect(rate(expert), JSON.stringify(expert)).toBeGreaterThan(0.75);
    expect(rate(skilled), `${JSON.stringify(skilled)} vs ${JSON.stringify(expert)}`).toBeLessThan(rate(expert) + 0.06);
  }, 900_000);

  it('a Reckless AI Chains half as often again as Balanced at Beginner and Skilled, and on nearly every Recovery at Expert', () => {
    // Reckless scales `chainRate` by 1.8, so it does not quite double the Chains, and the counts over 16 seeds are a few dozen at
    // most: noise enough to land either side of 2×. Over 64 seeds a Reckless AI Chains about 1.7× (Beginner) to 2× (Skilled) as often.
    const many = Array.from({ length: 64 }, (_, i) => i + 1);
    for (const tier of ['Beginner', 'Skilled'] as const) {
      const r = duel(tier, 'Reckless', many);
      const b = duel(tier, 'Balanced', many);
      expect(r.chains, `${tier} ${JSON.stringify(r)} vs ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(1.5 * b.chains);
    }
    const e = duel('Expert', 'Reckless');
    const b = balanced.Expert;
    expect(e.chains / e.recoveries, `${JSON.stringify(e)} vs ${JSON.stringify(b)}`).toBeGreaterThan(0.85);
    expect(e.chains / e.recoveries).toBeGreaterThan(1.4 * (b.chains / b.recoveries));
  }, 300_000);
});
