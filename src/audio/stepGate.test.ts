import { describe, expect, it } from 'vitest';
import { loadTuningData, type StepHearing } from '../tuning';
import { runDuel, walk } from '../sim';
import type { FootstepCue, SoundCue } from './cues';
import { SimAudio } from './listener';
import type { Ears } from './spatial';
import { StepGate, TokenBucket, type HeardStep } from './stepGate';

const tuning = loadTuningData();
/** Every audible step plays (no `every` thinning), so these tests see each one; the thinning is tested on its own. */
const steps: StepHearing = { ...tuning.audio.steps, every: 1 };
const ears: Ears = { position: { x: 0, y: 1.2, z: 0 }, right: { x: 1, z: 0 }, fighter: 0, team: 0 };
/** A Crowd Soldier's walk step `d` m ahead of the ears. */
const soldierStep = (soldier: number, d: number): FootstepCue => ({ sound: 'Footstep', soldier, team: 1, foot: 'left', pace: 'walk', stride: 0.6, at: { x: 0, y: 0, z: d } });

/** A gate in front of a recorder, on a clock the test moves, watched. */
function gated(hearing: StepHearing = steps) {
  const played: SoundCue[] = [];
  const heard: HeardStep[] = [];
  const clock = { now: 0 };
  const gate = new StepGate({ play: (c) => played.push(c) }, hearing, () => clock.now);
  gate.watchSteps((s) => heard.push(s));
  gate.setEars(ears);
  return { gate, played, heard, clock };
}

describe('the footsteps gate (dev view and budget)', () => {
  it('plays only every `every`th step of each stepper, the first of each', () => {
    const { gate, played } = gated({ ...steps, every: 2 });
    for (let i = 0; i < 4; i++) {
      gate.play({ ...soldierStep(0, 3), soldier: undefined, fighter: 1 });
      gate.play(soldierStep(7, 3));
    }
    const who = played.map((c) => (c.sound === 'Footstep' ? (c.soldier ?? `f${c.fighter}`) : null));
    expect(who).toEqual(['f1', 7, 'f1', 7]);
  });

  it('reports every footstep played once, with where it fell and how loud, and none from a re-simulated Tick', () => {
    const lone = [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }];
    const run = runDuel(tuning, { placements: lone, a: walk(90, { x: 0, z: 1 }), ticks: 90 });
    const stepEvents = run.states.flatMap((s) => s.events.filter((e) => e.type === 'Step'));
    expect(stepEvents.length).toBeGreaterThan(4);
    const { gate, played, heard } = gated();
    const audio = new SimAudio(gate, tuning);
    // Fighter 0's own ears are elsewhere: its steps are its own (quiet, centred) and still reported.
    for (const s of run.states) audio.onTick(s.tick, s.events, s);
    expect(heard).toHaveLength(stepEvents.length);
    expect(played.filter((c) => c.sound === 'Footstep')).toHaveLength(stepEvents.length);
    for (const h of heard) {
      expect(h.played).toBe(true);
      expect(h.crowd).toBe(false);
      expect(h.pace).toBe('walk');
      expect(h.gain).toBeGreaterThan(0);
    }
    const xz = (p: { x: number; z: number }) => [p.x, p.z];
    expect(heard.map((h) => xz(h.at))).toEqual(stepEvents.map((e) => (e.type === 'Step' ? xz(e.position) : null)));
    // Rollback re-simulates the last Ticks: nothing more is reported.
    for (const s of run.states.slice(-20)) audio.onTick(s.tick, s.events, s);
    expect(heard).toHaveLength(stepEvents.length);
  });

  it("drops a Crowd Soldier's steps past `perSecond` in a second, keeping the first (the nearest), and reports them dropped", () => {
    const { gate, played, heard, clock } = gated();
    const per = steps.crowd.perSecond;
    expect(per).toBeGreaterThan(2);
    // One Tick of steps, nearest first, more than a second's worth.
    for (let i = 0; i < per + 5; i++) gate.play(soldierStep(i, 3 + i * 0.5));
    expect(played).toHaveLength(per);
    expect(played.map((c) => (c.sound === 'Footstep' ? c.soldier : -1))).toEqual([...Array(per).keys()]);
    expect(heard.filter((h) => !h.played)).toHaveLength(5);
    expect(heard.every((h) => h.crowd)).toBe(true);
    // Half a second on, half a second's worth more.
    clock.now = 0.5;
    for (let i = 0; i < per; i++) gate.play(soldierStep(i, 3));
    expect(played).toHaveLength(per + Math.floor(per / 2));
    // A Fighter's steps are never budgeted.
    gate.play({ ...soldierStep(0, 3), soldier: undefined, fighter: 1 });
    expect(played).toHaveLength(per + Math.floor(per / 2) + 1);
  });

  it('neither plays nor reports a step too far off to hear, and passes every other sound straight on', () => {
    const { gate, played, heard } = gated();
    gate.play(soldierStep(0, steps.far * steps.reach.walk + 5));
    expect(played).toEqual([]);
    expect(heard).toEqual([]);
    gate.play({ sound: 'Kick' } as SoundCue);
    expect(played).toHaveLength(1);
    expect(heard).toEqual([]);
  });

  it('marks a scuff and a step heard past a Wall', () => {
    const { gate, heard } = gated();
    gate.play({ ...soldierStep(0, 4), stride: steps.scuff / 2, occluded: 'wall' });
    expect(heard[0]).toMatchObject({ scuff: true, occluded: 'wall' });
  });

  it('a token bucket holds at most a second of tokens and refills at its rate', () => {
    const b = new TokenBucket(() => 4);
    expect([0, 0, 0, 0, 0].map(() => b.take(0))).toEqual([true, true, true, true, false]);
    expect(b.take(0.2)).toBe(false);
    expect(b.take(0.3)).toBe(true);
    expect([0, 0, 0, 0, 0].map(() => b.take(100))).toEqual([true, true, true, true, false]);
  });
});
