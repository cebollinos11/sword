import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon } from '../tuning';
import { soundCues } from '../audio/cues';
import { rageGauge } from '../play/rageBar';
import { attack, createInitialState, runScript, type FighterState, type SimState, type Track } from '../sim';
import { drained, DRAIN_TICKS, effectShown, effectSteel, effectTrail, ENDING_TICKS, FLARE_TICKS, flames, seep, wind } from './effectView';
import { drawnPose } from './fighterView';
import { impactBursts } from './impacts';
import { shakeFor } from './cameraShake';
import { SWING_STYLE } from './swingTrail';

const loaded = loadTuningData();
// (These Fighters have no Rage meter: an AI's effects at a Player's length.)
const tuning = { ...loaded, specials: { ...loaded.specials, aiSeconds: 1 } };
const OWN = { Flurry: 'Twin Swords', 'Life Link': 'Dagger', Aegis: 'Sword and Shield', Hellfire: 'Flail' } as const;
const NAMES = Object.keys(OWN) as (keyof typeof OWN)[];

/** Fighter `who` of two with `name` running since Tick 0. */
function under(name: keyof typeof OWN, who = 0, tracks: Track[] = [[], []], ticks = 60, distance = 1.3): SimState[] {
  const weapons = who === 0 ? [OWN[name], 'Longsword'] : ['Longsword', OWN[name]];
  const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: distance }, facing: Math.PI }], weapons);
  const until = tuning.specials.specials[name]!.kind === 'effect' ? 60 * (tuning.specials.specials[name] as { seconds: number }).seconds : 0;
  return [...runScript(tuning, { ...s, fighters: s.fighters.map((f, i) => (i === who ? { ...f, special: { name, until, weapon: f.weapon } } : f)) }, tracks, ticks).states];
}

describe('how an effect looks', () => {
  it('is itself in the steel, the trail and the bar, apart from every other and from none', () => {
    const f = (name: keyof typeof OWN) => under(name, 0, [[], []], 2)[1]!.fighters[0]!;
    const effects = NAMES.map((n) => effectShown(f(n), 30, tuning)!.effect);
    expect(new Set(effects.map(effectSteel)).size).toBe(4);
    expect(new Set(NAMES.map((n) => rageGauge({ ...f(n), rage: { points: 0 } }, tuning, 30)!.running!.colour)).size).toBe(4);
    expect(new Set(NAMES.filter((n) => n !== 'Aegis').map((n) => effectTrail({ fighters: [f(n)], daggers: [] }, 0, tuning))).size).toBe(3);
    const { special: _s, ...plain } = f('Flurry');
    expect(effectShown(plain, 30, tuning)).toBeNull();
    expect(effectTrail({ fighters: [plain], daggers: [] }, 0, tuning)).toBe(SWING_STYLE);
  });

  it('flares as it starts, holds steady, and flickers through its last second', () => {
    const f: FighterState = under('Flurry')[1]!.fighters[0]!;
    const until = f.special!.until!;
    expect(effectShown(f, 0, tuning)!.flare).toBe(1);
    expect(effectShown(f, FLARE_TICKS, tuning)!.flare).toBe(0);
    const strengths = (from: number, to: number) => new Set(Array.from({ length: to - from }, (_, k) => effectShown(f, from + k, tuning)!.strength));
    expect(strengths(0, until - ENDING_TICKS)).toEqual(new Set([1]));
    expect(strengths(until - ENDING_TICKS + 1, until)).toEqual(new Set([1, 0.25]));
  });

  it('lights the steel of a Weapon in the hand only', () => {
    const [a, b] = under('Hellfire', 0, [[], []], 2) as [SimState, SimState];
    expect(drawnPose(a, b, 0, 0.5, tuning).steelLight).toBeDefined();
    expect(drawnPose(a, b, 1, 0.5, tuning).steelLight).toBeUndefined();
    const sheathed = { ...b, fighters: b.fighters.map((f) => ({ ...f, sheathed: true })) };
    expect(drawnPose(sheathed, sheathed, 0, 0.5, tuning).steelLight).toBeUndefined();
  });

  it('is a pure function of the moment, all of it in finite places', () => {
    const [p, q] = [{ x: 0, y: 1, z: 0 }, { x: 1, y: 1.5, z: 0 }];
    const make = (s: number) => [...flames([p, q], 0.1, s, 1), ...wind(p, q, s, 1, 0.5), ...seep([p, q, p], s, 1, 0), ...drained(p, q, 9, 12)];
    expect(make(3.21)).toEqual(make(3.21));
    for (const m of make(7.7)) for (const n of [m.at.x, m.at.y, m.at.z, m.size, m.alpha, ...m.colour]) expect(Number.isFinite(n) && Math.abs(n) < 5).toBe(true);
    expect([...drained(p, q, 9, 0), ...drained(p, q, 9, DRAIN_TICKS)]).toEqual([]);
  });
});

describe('a blow an invulnerable Fighter absorbs', () => {
  const states = under('Aegis', 1, [attack('Left'), []], 90);
  const at = states.find((s) => s.events.some((e) => e.type === 'Hit'))!;

  it('rings gold: a Ward burst round the body, a bell and no cry, and no jolt of a Hit', () => {
    expect(at.events.find((e) => e.type === 'Hit')).toMatchObject({ absorbed: true, damage: 0 });
    const f = at.fighters[1]!;
    expect(impactBursts(at, tuning)).toEqual([expect.objectContaining({ kind: 'Ward', ring: { x: f.position.x, y: expect.any(Number), z: f.position.z } })]);
    expect(soundCues(at.events, at, tuning).map((c) => c.sound)).toContain('Absorb');
    expect(soundCues(at.events, at, tuning).map((c) => c.sound)).not.toContain('Hit');
    const hit = states.length > 0 && at.events.map((e) => (e.type === 'Hit' ? { ...e, absorbed: undefined, damage: 20 } : e));
    expect(shakeFor(at.events, 1)[0]).toBeLessThan(shakeFor(hit as typeof at.events, 1)[0]!);
  });
});

describe('how an effect sounds', () => {
  it('starts each in its own voice, ends in one, and a heal draws', () => {
    const voices = NAMES.map((name) => soundCues([{ type: 'Effect', fighter: 0, name, on: true }], undefined, tuning)[0]);
    expect(voices.map((c) => c?.sound === 'Effect' && c.of)).toEqual(['quick', 'drain', 'ward', 'fire']);
    expect(soundCues([{ type: 'Effect', fighter: 0, name: 'Flurry', on: false }], undefined, tuning)).toMatchObject([{ sound: 'Effect', on: false }]);
    expect(soundCues([{ type: 'LifeSteal', fighter: 0, from: 1, amount: 4, point: { x: 0, y: 1, z: 0 } }])).toMatchObject([{ sound: 'Drain', fighter: 0 }]);
  });
});

describe('the Rage bar', () => {
  it('shows the time an effect has left, and no denied press while it runs', () => {
    const f = { ...under('Flurry')[1]!.fighters[0]!, rage: { points: 10, held: true as const } };
    expect(rageGauge(f, tuning, 300)).toMatchObject({ denied: false, running: { name: 'Flurry', seconds: 5, left: 0.5 } });
    // Any Weapon, any effect.
    expect(rageGauge({ ...f, special: undefined }, withWeapon(tuning, { special: 'Flurry' }, 'Halberd'), 150)!.running).toBeUndefined();
  });
});
