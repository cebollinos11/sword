/**
 * Keeping enemies in view (`keepInView`, docs/plans/ai-behaviour.md): a Skilled or Expert AI with a second enemy wide of its focus
 * steps out of the pincer until both are in front of it, where one without the knob circles whichever way it rolled; and against
 * two enemies fighting it, it keeps both in sight far more of the time, still fighting.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createInitialState, hold, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';
import { immortal } from './testFixtures';

const repo = loadTuningData();
const tough = immortal(repo);
const DEG = Math.PI / 180;
const TICKS = 120;
/** How long (Ticks) it fights two enemies who fight back (`pincered`). */
const FIGHT_TICKS = 1800;

/** The angle (radians) between Fighters `a` and `b` as Fighter 0 sees them. */
function spread(s: SimState, a: number, b: number): number {
  const at = s.fighters[0]!.position;
  const bearing = (i: number) => Math.atan2(s.fighters[i]!.position.x - at.x, s.fighters[i]!.position.z - at.z);
  const d = Math.abs(bearing(a) - bearing(b)) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/**
 * An AI (Fighter 0) facing its focus (Fighter 1, 2 m ahead) with a second enemy (Fighter 2) 2.3 m to its left, both standing
 * still facing it, for TICKS Ticks: the angle between the two as it sees them at the start, the widest on the way, and at the end.
 */
function flanked(difficulty: AiDifficulty, seed: number): { start: number; widest: number; end: number } {
  const placements = [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: 2 }, facing: Math.PI },
    { position: { x: -2.3, z: 0 }, facing: Math.PI / 2 },
  ];
  const initial = createInitialState(tough, seed, placements, [], [0, 1, 1]);
  const ai = createAiController(tough, difficulty);
  const run = runControllers(tough, initial, [ai, scriptedController(hold(TICKS, { face: Math.PI })), scriptedController(hold(TICKS, { face: Math.PI / 2 }))], TICKS);
  const spreads = run.states.map((s) => spread(s, 1, 2));
  return { start: spreads[0]!, widest: Math.max(...spreads), end: spreads[spreads.length - 1]! };
}

/** How far (radians) Fighter `i` is seen off the way Fighter 0 faces. */
function offFacing(s: SimState, i: number): number {
  const me = s.fighters[0]!;
  const o = s.fighters[i]!;
  const b = Math.atan2(o.position.x - me.position.x, o.position.z - me.position.z) - me.facing;
  return Math.abs(Math.atan2(Math.sin(b), Math.cos(b)));
}

/**
 * An Expert AI (Fighter 0) with `keepInView` as given, against two Skilled AIs (Fighters 1 and 2) that fight it for FIGHT_TICKS Ticks:
 * of the Ticks both stand within 4 m of it, how many it has one of them out of its sight (`ai.sight` off its facing), and how many
 * Attacks it starts. No Cartwheel Attacks: they take it past an enemy's side, out of the pincer, with the knob or without. Nor a Primed Blade: a Bind holds two of the three where they are.
 */
function pincered(keepInView: number, seed: number): { near: number; unseen: number; attacks: number } {
  const placements = [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: 3 }, facing: Math.PI },
    { position: { x: 2.5, z: 1.5 }, facing: -Math.PI / 2 },
  ];
  const initial = createInitialState(tough, seed, placements, [], [0, 1, 1]);
  const ai = createAiController(tough, { ...aiDifficulty(repo, 'Expert'), cartwheelAttackRate: 0, primeRate: 0, keepInView });
  const foe = { ...aiDifficulty(repo, 'Skilled'), primeRate: 0 };
  const run = runControllers(tough, initial, [ai, createAiController(tough, foe), createAiController(tough, foe)], FIGHT_TICKS);
  const sight = (tough.ai.sight ?? 180) * DEG;
  let near = 0;
  let unseen = 0;
  let attacks = 0;
  let before = run.states[0]!;
  for (const s of run.states) {
    const a = s.fighters[0]!.action;
    const was = before.fighters[0]!.action;
    if (a.kind === 'Attack' && a.phase === 'Wind-up' && !(was.kind === 'Attack' && was.phase === 'Wind-up')) attacks++;
    before = s;
    const me = s.fighters[0]!.position;
    if ([1, 2].some((i) => Math.hypot(s.fighters[i]!.position.x - me.x, s.fighters[i]!.position.z - me.z) > 4)) continue;
    near++;
    if (Math.max(offFacing(s, 1), offFacing(s, 2)) > sight) unseen++;
  }
  return { near, unseen, attacks };
}

/** An Expert that circles and never swings, leaps, Kicks, throws, hops or idles, with `keepInView` as given. */
const calm = (keepInView: number): AiDifficulty => ({
  ...aiDifficulty(repo, 'Expert'),
  keepInView,
  aggression: 0,
  kickRate: 0,
  throwRate: 0,
  whirlwindRate: 0,
  whirlwindAlone: 0,
  kite: 0,
  jumpStep: 0,
  idleLife: 0,
  rhythm: 0,
  jumpAttackRate: 0,
  pressure: 0,
  caution: 0,
});

describe('AI keepInView: a skilled fighter is hard to flank', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

  it('Skilled and Expert keep enemies in view at 0.6 and 0.9; Beginner, Easy, Normal and Hard never', () => {
    expect(aiDifficulty(repo, 'Skilled').keepInView).toBe(0.6);
    expect(aiDifficulty(repo, 'Expert').keepInView).toBe(0.9);
    for (const tier of ['Beginner', 'Easy', 'Normal', 'Hard']) expect(aiDifficulty(repo, tier).keepInView ?? 0, tier).toBe(0);
  });

  it('with a second enemy at its side, it circles until both are in front of it', () => {
    for (const seed of seeds) {
      const { start, widest, end } = flanked(calm(1), seed);
      expect(start).toBeCloseTo(90 * DEG, 5);
      // It never lets the second enemy round behind it, and ends with both well inside its view.
      expect(widest, `seed ${seed}`).toBeLessThan(start + 1 * DEG);
      expect(end, `seed ${seed}`).toBeLessThan(30 * DEG);
    }
  });

  it('fighting two enemies who fight back, it has one out of its sight far less often, and still fights', () => {
    const sum = (keepInView: number) =>
      // Twice the seeds: over eight, the share swings by a tenth.
      [...seeds, ...seeds.map((seed) => seed + 8)].map((seed) => pincered(keepInView, seed)).reduce((a, b) => ({ near: a.near + b.near, unseen: a.unseen + b.unseen, attacks: a.attacks + b.attacks }));
    const off = sum(0);
    const on = sum(aiDifficulty(repo, 'Expert').keepInView ?? 0);
    // Without it, one of the two is out of its sight about 40% of the time; with it, about half as often. (Over 96 seeds 0.40 and 0.22, and
    // 0.36 to 0.45 and 0.16 to 0.26 for sixteen at a time, before the Blocks settled as after.)
    expect(off.unseen / off.near).toBeGreaterThan(0.33);
    expect(on.unseen / on.near).toBeLessThan(0.32);
    expect(on.unseen / on.near).toBeLessThan((off.unseen / off.near) * 0.75);
    // It still presses its focus as often.
    expect(on.attacks).toBeGreaterThan(off.attacks * 0.8);
  }, 60_000);

  it('without it, it circles whichever way it rolled: on some seeds the second enemy drifts round behind it', () => {
    const widest = seeds.map((seed) => flanked(calm(0), seed).widest);
    expect(widest.some((w) => w > 130 * DEG)).toBe(true);
  });
});
