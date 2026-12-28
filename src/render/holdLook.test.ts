/** What a hold looks and sounds like (docs/plans/specials.md, Stage 4), from the states and events alone: the shakes, dust, strikes, sounds and numbers of it, and that first person steps back. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { soundCues } from '../audio/cues';
import { damageNumbersFor } from '../play/damageNumbers';
import { rageGauge } from '../play/rageBar';
import { attack, createInitialState, hold, holdTimings, runScript, secondsToTicks, wait, type SimEvent, type SimState, type Track } from '../sim';
import { loadTuningData, type HoldSpecial } from '../tuning';
import { shakeFor } from './cameraShake';
import { CastViews, MARK_TICKS } from './castView';
import { firstPersonBlocked } from './firstPerson';
import { dustPuffs } from './impacts';
import { strikesOf } from './strike';
import { ARMED_GLOW, FLASH_TICKS, tellGlint } from './whirlwindView';

const tuning = loadTuningData();
const HOOK = tuning.specials.specials['Hook and Fling'] as HoldSpecial;
/** Fighter 0 on Fighter 1, a third looking on from the side. */
function play(sheathed: boolean, third: Track = wait(1)) {
  const start = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1 }, facing: Math.PI }, { position: { x: 1.2, z: 0 }, facing: -Math.PI / 2 }], ['Halberd', 'Longsword', 'Longsword'], [0, 1, 1], 'circle');
  return runScript(tuning, { ...start, fighters: start.fighters.map((f, i) => (i === 0 ? { ...f, sheathed } : f)) }, [hold(sheathed ? 1 : 13, { special: true }), wait(1), third], 420);
}
const hook = play(false);
const suplex = play(true);
const tickOf = (run: typeof hook, type: SimEvent['type']) => run.events.find((e) => e.type === type)!.tick;
const sounds = (run: typeof hook) => run.states.flatMap((s) => soundCues(s.events, s, tuning));

describe('a hold', () => {
  it('is heard: the snatch, the catch, the heave and the Landing, no small one a cast\'s', () => {
    for (const [run, by] of [[hook, 'weapon'], [suplex, 'hands']] as const) {
      const heard = sounds(run).filter((c) => ['Kick', 'Grab', 'Heave', 'Quake', 'Hit', 'Absorb'].includes(c.sound));
      expect(heard.map((c) => c.sound)).toEqual(['Kick', 'Grab', 'Heave', 'Hit', 'Quake']);
      expect(heard).toMatchObject([{ fighter: 0 }, { fighter: 0, by }, { fighter: 0 }, { defender: 1 }, { small: true }]);
    }
    const miss = runScript(tuning, createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }], ['Halberd', 'Longsword'], [0, 1], 'circle'), [hold(13, { special: true })], 120);
    expect(sounds(miss).filter((c) => c.sound !== 'Footstep').map((c) => c.sound)).toEqual(['Cast', 'Cast', 'Kick']);
  });

  it('by the hook warns first: a sound as it is pressed, another as it is charged, and a glint on its Weapon until it reaches; by the hands has none of it', () => {
    const cast = (run: typeof hook) => run.states.flatMap((s) => soundCues(s.events, s, tuning).flatMap((c) => (c.sound === 'Cast' ? [[s.tick, c.fighter, c.of]] : [])));
    expect(cast(hook)).toEqual([[1, 0, 'hook'], [1 + secondsToTicks(HOOK.chargeSeconds!), 0, 'hooked']]);
    expect(cast(suplex)).toEqual([]);
    const glints = hook.states.map((_, k) => tellGlint(hook.states[k]!, 0, 0, tuning));
    const lit = glints.flatMap((g, k) => (g ? [k] : []));
    const from = 1 + secondsToTicks(HOOK.chargeSeconds!);
    expect([lit[0], lit.at(-1)]).toEqual([from, holdTimings(tuning, 'Halberd', HOOK).windUpEnd]);
    expect(glints[from]).toEqual({ flash: 1, glow: ARMED_GLOW });
    expect(glints[from + FLASH_TICKS]).toEqual({ flash: 0, glow: ARMED_GLOW });
    expect(suplex.states.some((s) => tellGlint(s, 0, 0, tuning))).toBe(false);
  });

  it('is felt by both as it catches, and its Landing by whoever is near', () => {
    const at = (run: typeof hook, type: SimEvent['type']): SimState => run.states[tickOf(run, type)]!;
    for (const run of [hook, suplex]) {
      for (const me of [0, 1]) expect(shakeFor(at(run, 'Grab').events, me)).toHaveLength(1);
      expect(shakeFor(at(run, 'Grab').events, 2)).toEqual([]);
      const { events, fighters } = at(run, 'Slam');
      const [victim, thrower] = [1, 0].map((me) => shakeFor(events, me, fighters[me]!.position));
      expect(victim![0]).toBeGreaterThan(thrower![0]!);
      expect(thrower![0]).toBeGreaterThan(0);
      expect(shakeFor(events, 2, { x: 80, z: 80 })).toEqual([]);
      expect(strikesOf(tickOf(run, 'Slam'), events, tuning.fighter.hitStop).get(1)).toBeDefined();
      expect(dustPuffs(1, { events, fighters }).some((p) => p.kind === 'Shove' && p.strength === 1)).toBe(true);
      expect(damageNumbersFor(events, fighters, 1)).toMatchObject([{ mine: true, amount: expect.any(Number) as number }]);
    }
  });

  it('cracks the ground where the body lands, for as long as a cast\'s marks last, and the same after a scrub', () => {
    const t = tickOf(hook, 'Slam') + 4;
    const drawn = (upTo: number, from = 0) => {
      const root = new THREE.Group();
      const views = new CastViews(root);
      for (let k = from; k <= upTo; k++) views.onTick(hook.states[k]!);
      const motes = views.update(hook.states[upTo - 1]!, hook.states[upTo]!, 1, [], tuning, undefined);
      const grounds = root.children.filter((c) => c.visible && !(c instanceof THREE.InstancedMesh)).length;
      views.dispose();
      return { motes, grounds };
    };
    expect(drawn(t).grounds).toBe(1);
    expect(drawn(t).motes.length).toBeGreaterThan(20);
    expect(drawn(t, t - 6)).toEqual(drawn(t));
    expect(drawn(t - 5).grounds).toBe(0);
    expect(drawn(t + MARK_TICKS).grounds).toBe(0);
  });

  it('takes both out of first person while they are linked, and only then', () => {
    for (const run of [hook, suplex])
      run.states.forEach((s) => {
        const [h, f] = [s.fighters[0]!, s.fighters[1]!];
        const linked = h.action.kind === 'Hold' && h.action.with !== undefined;
        if (linked) expect(firstPersonBlocked(h) && firstPersonBlocked(f)).toBe(true);
        else expect(firstPersonBlocked(h)).toBe(false);
      });
  });

  it('shows the Suplex on the Rage bar with nothing in hand, and no refusal while one goes on', () => {
    const drawn = { ...hook.states[0]!.fighters[0]!, rage: { points: 50 } };
    expect(rageGauge(drawn, tuning)).toMatchObject({ special: 'Hook and Fling', ready: true });
    const bare = { ...drawn, sheathed: true };
    expect(rageGauge(bare, tuning)).toMatchObject({ special: 'Suplex', ready: true });
    const carrying = suplex.states.find((s) => s.fighters[0]!.action.kind === 'Hold' && s.fighters[0]!.action.role === 'Holder' && s.fighters[0]!.action.phase === 'Carry')!.fighters[0]!;
    expect(rageGauge({ ...carrying, rage: { points: 0, held: true } }, tuning)).toMatchObject({ denied: false });
    expect(rageGauge({ ...bare, rage: { points: 0, held: true } }, tuning)).toMatchObject({ denied: true });
  });

  it('dropped, the victim falls with no crash', () => {
    const run = play(true, [...wait(50), ...attack('Left')]);
    expect(run.events.filter((e) => e.type === 'HoldEnd')).toMatchObject([{ dropped: true }]);
    expect(sounds(run).some((c) => c.sound === 'Quake')).toBe(false);
    expect(HOOK.carrySeconds).toBe(0);
  });
});
