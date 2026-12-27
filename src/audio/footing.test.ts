import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allFootingClips, footingOf, loadTuningData, MAX_SIZE, MIN_SIZE } from '../tuning';
import { parseFooting } from '../tuning/footing';
import { runDuel, walk, type CrowdState } from '../sim';
import { BODY_MODELS } from '../render/bodyModel';
import { soundCues, type FootstepCue, type SoundCue } from './cues';
import { crowdSteps } from './crowdSteps';
import { DUCKS_STEPS, stepSound } from './footsteps';
import { SimAudio } from './listener';

const tuning = loadTuningData();
const steps = tuning.audio.steps;
const footing = steps.footing;
const publicFile = (file: string) => resolve(__dirname, '../../public', file);
const step = (over: Partial<FootstepCue> = {}): FootstepCue => ({ sound: 'Footstep', fighter: 1, foot: 'right', pace: 'walk', stride: 0.6, ...over });
const sound = (over: Partial<FootstepCue> = {}) => stepSound(step(over), steps)!;

describe('Footing (Tuning Data audio.steps.footing)', () => {
  it('each Body steps with its own pack; an unknown Body, the Skeleton and the wraith with the default', () => {
    for (const [body, f] of Object.entries(footing.bodies)) expect(sound({ body }).clips, body).toBe(footing.packs[f.pack]);
    const plain = footing.packs[footing.default.pack];
    for (const body of [undefined, 'skeleton', 'wraith', 'nobody']) expect(sound({ body }).clips, String(body)).toBe(plain);
  });

  it('a goblin, an Uruk and a templar each sound different underfoot', () => {
    const packs = ['goblin', 'uruk', 'templar'].map((body) => footingOf(footing, body).pack);
    expect(new Set(packs).size).toBe(3);
    expect(sound({ body: 'goblin' }).rate).toBeGreaterThan(sound({ body: 'uruk' }).rate);
    expect(sound({ body: 'uruk' }).level).toBeGreaterThan(sound({ body: 'goblin' }).level);
  });

  it('names only real Bodies', () => {
    for (const body of Object.keys(footing.bodies)) expect(BODY_MODELS as readonly string[], body).toContain(body);
  });

  it('every clip a footfall plays is in public/sfx/ and credited', () => {
    const credits = readFileSync(publicFile('sfx/CREDITS.md'), 'utf8');
    for (const name of allFootingClips(footing)) {
      expect(existsSync(publicFile(`sfx/${name}.mp3`)), name).toBe(true);
      expect(credits, name).toContain(`\`${name.replace(/-\d+$/, '')}-`);
    }
  });

  it('refuses an unknown pack, footing setting or bad clip name, and an out-of-range jitter or Size', () => {
    const raw = JSON.parse(JSON.stringify(footing)) as Record<string, unknown>;
    expect(() => parseFooting(raw)).not.toThrow();
    expect(() => parseFooting({ ...raw, bodies: { goblin: { pack: 'gravel' } } })).toThrow(/pack/);
    expect(() => parseFooting({ ...raw, bodies: { goblin: { pack: 'rubber', silent: true } } })).toThrow(/silent/);
    expect(() => parseFooting({ ...raw, bodies: { goblin: { pack: 'rubber', armour: 'yes' } } })).toThrow(/armour/);
    expect(() => parseFooting({ ...raw, default: { pack: 'gravel' } })).toThrow(/default/);
    expect(() => parseFooting({ ...raw, packs: { rubber: ['step-rubber-0.mp3'] } })).toThrow(/clip names/);
    expect(() => parseFooting({ ...raw, jitter: 0.6 })).toThrow(/jitter/);
    expect(() => parseFooting({ ...raw, size: { pitch: 2, level: 0 } })).toThrow(/size/);
  });
});

describe('stepSound: how a footfall sounds', () => {
  it('a run plays quicker than a walk, a crouch slower and muffled', () => {
    expect(sound({ pace: 'run' }).rate).toBeGreaterThan(sound().rate);
    expect(sound({ pace: 'crouch' }).rate).toBeLessThan(sound().rate);
    expect(sound().muffle).toBeNull();
    expect(sound({ pace: 'crouch' }).muffle).toBe(footing.muffle.crouch);
  });

  it('a scuff is muffled, and quicker', () => {
    const scuff = sound({ stride: steps.scuff / 2 });
    expect(scuff.muffle).toBe(footing.scuffMuffle);
    expect(scuff.rate).toBeCloseTo(sound().rate * footing.scuffRate, 9);
  });

  it('the left foot comes down a shade higher than the right', () => {
    expect(sound({ foot: 'left' }).rate).toBeGreaterThan(sound({ foot: 'right' }).rate);
  });

  it('an armoured Body jingles on a walk and a run, never on a crouch or a scuff; others never', () => {
    expect(footingOf(footing, 'templar').armour).toBe(true);
    expect(sound({ body: 'templar' }).armour).not.toBeNull();
    expect(sound({ body: 'templar', pace: 'run' }).armour).not.toBeNull();
    expect(sound({ body: 'templar', pace: 'crouch' }).armour).toBeNull();
    expect(sound({ body: 'templar', stride: 0 }).armour).toBeNull();
    expect(sound({ body: 'goblin' }).armour).toBeNull();
  });

  it('a bigger body steps lower and louder, the standard one is neutral, and the whole Size range stays subtle', () => {
    expect(sound({ bulk: 1 })).toEqual(sound());
    expect(sound({ bulk: 1.5 }).rate).toBeLessThan(sound().rate);
    expect(sound({ bulk: 1.5 }).level).toBeGreaterThan(sound().level);
    const semitones = (r: number) => 12 * Math.log2(r);
    const db = (l: number) => 20 * Math.log10(l);
    const [small, big] = [sound({ bulk: MIN_SIZE ** 2 }), sound({ bulk: MAX_SIZE ** 2 })];
    expect(semitones(small.rate / big.rate)).toBeLessThan(6);
    expect(db(big.level / small.level)).toBeLessThan(6);
  });

  it('a pack with no clips stays synthesised', () => {
    const empty = { ...steps, footing: { ...footing, packs: { ...footing.packs, [footing.default.pack]: [] } } };
    expect(stepSound(step(), empty)).toBeNull();
  });

  it('the blows of the fight duck the steps; steps and swings do not', () => {
    for (const s of ['Hit', 'Block', 'Chamber'] as const) expect(DUCKS_STEPS.has(s)).toBe(true);
    for (const s of ['Footstep', 'Swing'] as const) expect(DUCKS_STEPS.has(s)).toBe(false);
  });

  it('the duck only quietens', () => {
    expect(steps.duck.gain).toBeGreaterThanOrEqual(0);
    expect(steps.duck.gain).toBeLessThanOrEqual(1);
  });
});

describe('Footsteps: whose Body and bulk', () => {
  it("SimAudio gives a Fighter's and a Soldier's footstep its Body", () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) });
    audio.setBodies({ fighter: (i) => (i === 1 ? 'uruk' : undefined), soldier: (i) => (i === 4 ? 'goblin' : undefined) });
    audio.playCue(step({ fighter: 1 }));
    audio.playCue(step({ fighter: 0 }));
    audio.playCue({ ...step(), fighter: undefined, soldier: 4 });
    expect(played.map((c) => (c as FootstepCue).body)).toEqual(['uruk', undefined, 'goblin']);
  });

  it("a Fighter's step carries its bulk (height × thickness); the standard body's none", () => {
    const lone = [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }];
    const run = runDuel(tuning, { placements: lone, a: walk(60, { x: 0, z: 1 }), ticks: 60 });
    const big = run.states.map((s) => ({ ...s, fighters: s.fighters.map((f) => ({ ...f, size: { height: 1.2, thick: 1.1 } })) }));
    const bulks = (states: typeof run.states) =>
      states.flatMap((s) => soundCues(s.events, s)).filter((c): c is FootstepCue => c.sound === 'Footstep').map((c) => c.bulk);
    expect(bulks(run.states).length).toBeGreaterThan(0);
    expect(new Set(bulks(run.states))).toEqual(new Set([undefined]));
    for (const b of bulks(big)) expect(b).toBeCloseTo(1.32, 9);
  });

  it("a Crowd Soldier's step carries its own bulk", () => {
    const crowd = (x: number) =>
      ({
        x: [x], z: [3], vx: [2.5], vz: [0], squad: [0], slot: [-1], alive: [1], team: [1], hp: [50], sizeHeight: [1.3], sizeThick: [0.8],
        warbands: { mode: [0] },
      }) as unknown as CrowdState;
    const ears = { position: { x: 0, y: 1.2, z: 0 }, right: { x: 1, z: 0 }, fighter: 0, team: 0 };
    let carry = null;
    const heard: FootstepCue[] = [];
    for (let t = 0; t < 60; t++) {
      const out = crowdSteps(crowd(t * 0.05), crowd((t + 1) * 0.05), carry, ears, steps);
      carry = out.carry;
      heard.push(...out.cues);
    }
    expect(heard.length).toBeGreaterThan(0);
    for (const c of heard) expect(c.bulk).toBeCloseTo(1.04, 9);
  });
});
