import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { hold, runDuel, walk } from '../sim';
import type { FootstepCue } from './cues';
import { soundCues } from './cues';
import { footstepHearing } from './footsteps';
import { placement, type Ears } from './spatial';

const tuning = loadTuningData();
const steps = tuning.audio.steps;
/** The listener: Fighter 0 of Team 0 at the origin, its right along +x. */
const ears: Ears = { position: { x: 0, y: 1.2, z: 0 }, right: { x: 1, z: 0 }, fighter: 0, team: 0 };
const step = (over: Partial<FootstepCue> = {}): FootstepCue => ({
  sound: 'Footstep',
  fighter: 1,
  team: 1,
  foot: 'left',
  pace: 'walk',
  stride: 0.6,
  at: { x: 0, y: 0, z: 5 },
  ...over,
});
const gain = (over: Partial<FootstepCue> = {}, e: Ears | null = ears) => footstepHearing(step(over), e, steps).gain;
const ahead = (m: number) => ({ x: 0, y: 0, z: m });

describe('Footsteps: how a step is heard', () => {
  it('a run is louder than a walk, and a walk than a crouch, at the same place', () => {
    expect(gain({ pace: 'run' })).toBeGreaterThan(gain({ pace: 'walk' }));
    expect(gain({ pace: 'walk' })).toBeGreaterThan(gain({ pace: 'crouch' }));
  });

  it('each pace carries as far as its reach: a crouch dies out first, then a walk, then a run', () => {
    const silentFrom = (pace: FootstepCue['pace']) => steps.far * steps.reach[pace];
    for (const pace of ['crouch', 'walk', 'run'] as const) {
      expect(gain({ pace, at: ahead(silentFrom(pace) - 0.5) }), pace).toBeGreaterThan(0);
      expect(gain({ pace, at: ahead(silentFrom(pace) + 0.5) }), pace).toBe(0);
    }
    expect(gain({ pace: 'crouch', at: ahead(10) })).toBe(0);
    expect(gain({ pace: 'walk', at: ahead(10) })).toBeGreaterThan(0);
  });

  it("an enemy's walk is heard further off than a Warband sees, so the ear warns before the eyes are on you", () => {
    expect(steps.far * steps.reach.walk).toBeGreaterThanOrEqual(tuning.delver.sight + 4);
    expect(gain({ at: ahead(tuning.delver.sight) })).toBeGreaterThan(0);
  });

  it("the listener's own steps play quietly, centred and dry, wherever the foot lands", () => {
    const own = footstepHearing(step({ fighter: 0, team: 0, at: { x: 0.4, y: 0, z: 0.2 } }), ears, steps);
    expect(own).toEqual({ gain: steps.levels.walk * steps.own, pan: 0, cutoff: null, wet: 0 });
  });

  it("an ally's steps play under an enemy's at the same place", () => {
    expect(gain({ team: 0 })).toBeCloseTo(gain({ team: 1 }) * steps.ally, 9);
  });

  it('a step heard from a distance is placed like any sound: panned to its side, muffled', () => {
    const left = footstepHearing(step({ at: { x: -6, y: 0, z: 2 } }), ears, steps);
    const plain = placement({ x: -6, y: 0, z: 2 }, ears, steps);
    expect(left.pan).toBeLessThan(0);
    expect(left.pan).toBeCloseTo(plain.pan, 9);
    expect(left.cutoff).not.toBeNull();
  });

  it('a scuff (a foot barely moved) is quieter than a stride', () => {
    expect(gain({ stride: steps.scuff / 2 })).toBeCloseTo(gain() * steps.scuffLevel, 9);
  });

  it('with no ears, a step plays at its pace level, as if at the ears', () => {
    expect(gain({ pace: 'run' }, null)).toBe(steps.levels.run);
  });
});

describe('Footsteps from a Duel', () => {
  const lone = [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }];
  const footsteps = (run: ReturnType<typeof runDuel>) =>
    run.states.flatMap((s) => soundCues(s.events, s)).filter((c): c is FootstepCue => c.sound === 'Footstep');

  it('a Fighter walking plays walk steps, left and right in turn', () => {
    const run = runDuel(tuning, { placements: lone, a: walk(90, { x: 0, z: 1 }), ticks: 90 });
    const heard = footsteps(run).filter((c) => c.fighter === 0);
    expect(heard.length).toBeGreaterThan(4);
    expect(new Set(heard.map((c) => c.pace))).toEqual(new Set(['walk']));
    for (let i = 1; i < heard.length; i++) expect(heard[i]!.foot).not.toBe(heard[i - 1]!.foot);
  });

  it('a Fighter creeping crouched plays crouch steps once it is down', () => {
    const run = runDuel(tuning, { placements: lone, a: hold(120, { move: { x: 0, z: 1 }, crouch: true }), ticks: 120 });
    const late = footsteps(run).filter((c) => c.fighter === 0).slice(2);
    expect(late.length).toBeGreaterThan(2);
    for (const c of late) expect(c.pace).toBe('crouch');
  });

  it('a Fighter standing still makes no steps', () => {
    const run = runDuel(tuning, { placements: lone, a: hold(60, {}), ticks: 60 });
    expect(footsteps(run)).toEqual([]);
  });
});
