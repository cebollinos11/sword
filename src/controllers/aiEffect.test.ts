import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon } from '../tuning';
import { createInitialState, IDLE_INTENT, type SimState } from '../sim';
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

/** Nor do they hold, or escape a hold: whoever is held, thrown or holds fights on after it, and so does one with nothing in hand, whose Special is a hold. */
describe('an AI and the holds', () => {
  const levels = ['Beginner', 'Expert'] as const;
  it.each(levels.flatMap((level) => [[level, 'Halberd', false], [level, 'Longsword', true]] as const))('%s fights on against holds (%s, bare hands %s), and never holds', (level, weapon, bare) => {
    const at = (x: number, z: number, facing: number) => ({ position: { x, z }, facing });
    // Two on two: a hold takes one out of a fight that goes on round it.
    const start = createInitialState(tuning, 7, [at(0, 0, 0), at(0, 3, Math.PI), at(1.5, 0, 0), at(1.5, 3, Math.PI)], [weapon, 'Longsword', 'Halberd', 'Halberd'], [0, 1, 0, 1]);
    const from: SimState = { ...start, fighters: start.fighters.map((f, i) => ({ ...f, hp: 5000, maxHp: 5000, ...(i === 0 && bare && { sheathed: true }) })) };
    // (An Aegis on the bare-handed one, whom Experts would never let near enough.)
    const warded: SimState = bare ? { ...from, fighters: from.fighters.map((f, i) => (i === 0 ? { ...f, special: { name: 'Aegis', until: 1e6, weapon: f.weapon } } : f)) } : from;
    const ais = () => from.fighters.map(() => createAiController(tuning, aiDifficulty(tuning, level), aiStyle(tuning, 'Showoff')));
    const alone = runControllers(tuning, from, ais(), 1500);
    expect(alone.events.filter((e) => e.type === 'HoldPhase')).toEqual([]);
    const [first, ...others] = ais();
    const pressed: Controller = {
      intent: (s, i) => {
        const self = s.fighters[i]!;
        const foe = s.fighters.filter((f) => f.team === 1).map((f) => ({ x: f.position.x - self.position.x, z: f.position.z - self.position.z })).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]!;
        const away = Math.hypot(foe.x, foe.z) || 1;
        // The bare-handed one just walks at them.
        const own = bare ? { ...IDLE_INTENT, face: Math.atan2(foe.x, foe.z), move: { x: foe.x / away, z: foe.z / away } } : first!.intent(s, i);
        return { ...own, ...(away < (bare ? 1.3 : 2.4) && s.tick % 120 < 40 && { special: true, attack: false, block: false, sheathe: false, throw: false, kick: false, jump: false }) };
      },
    };
    const run = runControllers(tuning, warded, [pressed, ...others], 3600);
    expect(run.events.filter((e) => e.type === 'Grab').length).toBeGreaterThan(1);
    expect(run.events.filter((e) => e.type === 'Grab').every((e) => e.fighter === 0)).toBe(true);
    for (const i of [1, 2, 3]) {
      expect(run.events.some((e) => e.type === 'AttackPhase' && e.fighter === i && e.phase === 'Release'), `Fighter ${i} swings`).toBe(true);
      for (const from_ of [300, 1500, 3000]) expect(new Set(run.states.slice(from_, from_ + 600).map((s) => s.fighters[i]!.action.kind)).size, `Fighter ${i} from ${from_}`).toBeGreaterThan(1);
    }
  });
});
