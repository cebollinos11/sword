import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon } from '../tuning';
import { createInitialState, type SimState } from '../sim';
import { aiDifficulty, aiStyle, createAiController, runControllers, type Controller } from './index';

const tuning = loadTuningData();

/** AIs neither use a timed effect nor answer one yet (docs/plans/specials.md, Stage 5): until then they fight on as if there were none. */
describe('an AI and the timed effects', () => {
  const OWN = { Flurry: 'Twin Swords', 'Life Link': 'Dagger', Aegis: 'Sword and Shield', Hellfire: 'Flail' } as const;
  it.each((Object.keys(OWN) as (keyof typeof OWN)[]).flatMap((name) => (['Beginner', 'Expert'] as const).map((level) => [name, level] as const)))('fights on under and against %s (%s), and never starts one', (name, level) => {
    const start = createInitialState(tuning, 7, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 3 }, facing: Math.PI }], [OWN[name], 'Longsword']);
    // One that lasts the whole fight.
    const from: SimState = { ...start, fighters: start.fighters.map((f, i) => ({ ...f, hp: 1000, maxHp: 1000, ...(i === 0 && { special: { name, until: 1e6, weapon: f.weapon } }) })) };
    const ais = [0, 1].map(() => createAiController(tuning, aiDifficulty(tuning, level), aiStyle(tuning, 'Showoff')));
    const run = runControllers(tuning, from, ais, 1500);
    for (const i of [0, 1]) {
      expect(run.events.some((e) => e.type === 'AttackPhase' && e.fighter === i && e.phase === 'Release'), `Fighter ${i} swings`).toBe(true);
      // Never stuck: right to the end it goes from one thing to another.
      for (const from_ of [300, 900]) expect(new Set(run.states.slice(from_, from_ + 600).map((s) => s.fighters[i]!.action.kind)).size, `Fighter ${i} from ${from_}`).toBeGreaterThan(2);
    }
    // Its own press does nothing while the effect runs; without one, it never presses for it.
    const plain = runControllers(tuning, start, [0, 1].map(() => createAiController(tuning, aiDifficulty(tuning, level), aiStyle(tuning, 'Showoff'))), 1500);
    expect([...run.events, ...plain.events].filter((e) => e.type === 'Effect' && e.on)).toEqual([]);
  });
});

/** Nor do they cast, or answer a cast: one that is felled or Slowed by one fights on, and so does the caster. */
describe('an AI and the casts', () => {
  it.each(['Earthshaker', 'Fan of Knives'].flatMap((special) => (['Beginner', 'Expert'] as const).map((level) => [special, level] as const)))('fights on with %s in hand and against it (%s), and never casts', (special, level) => {
    const t = withWeapon(tuning, { special }, 'Sledge Hammer');
    const start = createInitialState(t, 7, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 3 }, facing: Math.PI }], ['Sledge Hammer', 'Longsword']);
    const from: SimState = { ...start, fighters: start.fighters.map((f) => ({ ...f, hp: 5000, maxHp: 5000 })) };
    const ais = () => [0, 1].map(() => createAiController(t, aiDifficulty(t, level), aiStyle(t, 'Showoff')));
    const alone = runControllers(t, from, ais(), 1500);
    expect(alone.events.filter((e) => e.type === 'CastPhase')).toEqual([]);
    // The same two, with the Special pressed for the first every four seconds.
    const [first, second] = ais();
    const pressed: Controller = { intent: (s, i) => ({ ...first!.intent(s, i), ...(s.tick % 240 < 40 && { special: true, attack: false, block: false, move: { x: 0, z: 0 } }) }) };
    const run = runControllers(t, from, [pressed, second!], 1500);
    expect(run.events.filter((e) => e.type === 'CastPhase' && e.phase === 'Recovery').length).toBeGreaterThan(0);
    expect(run.events.some((e) => e.type === 'ShockHit' || e.type === 'DaggerHit' || e.type === 'DaggerBlocked')).toBe(true);
    for (const r of [alone, run])
      for (const i of [0, 1]) {
        expect(r.events.some((e) => e.type === 'AttackPhase' && e.fighter === i && e.phase === 'Release'), `Fighter ${i} swings`).toBe(true);
        for (const from_ of [300, 900]) expect(new Set(r.states.slice(from_, from_ + 600).map((s) => s.fighters[i]!.action.kind)).size, `Fighter ${i} from ${from_}`).toBeGreaterThan(2);
      }
  });
});
