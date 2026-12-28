import { describe, expect, it } from 'vitest';
import { createInitialState, hold, runScript, wait, type SkeletonPose } from '../sim';
import { loadTuningData } from '../tuning';
import { followHeight } from './thirdPersonCamera';
import { CLOSE_CAMERA_HIDDEN, CLOSE_CAMERA_WHOLE, closeCameraFade, inHoldWith } from './closeCamera';

// Two joints stand in for a body: a head at 1.7 m and a pelvis at 1 m.
const pose = { joints: { head: { x: 0, y: 1.7, z: 0 }, pelvis: { x: 0, y: 1, z: 0 } } } as unknown as SkeletonPose;

describe('closeCameraFade', () => {
  it('draws the Fighter whole with the camera at its usual distance', () => {
    expect(closeCameraFade({ x: 0, y: 2.4, z: -1.8 }, pose)).toBe(1);
    expect(closeCameraFade({ x: 0, y: 1.7, z: -CLOSE_CAMERA_WHOLE }, pose)).toBe(1);
  });

  it('hides it with the camera in (or at) its body', () => {
    expect(closeCameraFade({ x: 0, y: 1.7, z: 0 }, pose)).toBe(0);
    expect(closeCameraFade({ x: 0, y: 1, z: -CLOSE_CAMERA_HIDDEN }, pose)).toBe(0);
  });

  it('dithers it between, by the nearest joint', () => {
    const mid = (CLOSE_CAMERA_HIDDEN + CLOSE_CAMERA_WHOLE) / 2;
    expect(closeCameraFade({ x: 0, y: 1, z: -mid }, pose)).toBeCloseTo(0.5);
  });

  it('fades a bigger Fighter from further off', () => {
    const eye = { x: 0, y: 1.7, z: -CLOSE_CAMERA_WHOLE };
    expect(closeCameraFade(eye, pose, 2)).toBeLessThan(1);
  });
});

describe('inHoldWith', () => {
  it('is whoever the player holds, is held by or has just flung, until it lies on the ground', () => {
    const tuning = loadTuningData();
    const start = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1 }, facing: Math.PI }, { position: { x: 3, z: 0 }, facing: 0 }], ['Halberd', 'Longsword', 'Longsword'], [0, 1, 1], 'circle');
    const { states, events } = runScript(tuning, start, [hold(13, { special: true }), wait(1), wait(1)], 200);
    const [grab, slam] = ['Grab', 'Slam'].map((type) => events.find((e) => e.type === type)!.tick) as [number, number];
    states.forEach((s, tick) => {
      const linked = tick >= grab && tick < slam;
      expect(inHoldWith(s.fighters, 1, 0), `Tick ${tick}`).toBe(linked);
      for (const [i, me] of [[2, 0], [0, 0], [1, 2], [1, undefined]] as const) expect(inHoldWith(s.fighters, i, me)).toBe(false);
    });
    expect(inHoldWith(states[grab]!.fighters, 0, 1)).toBe(true);
  });
});

describe('followHeight', () => {
  it('stays on the ground with the Holder while its Fighter is lifted, carried and flung, and never jumps', () => {
    const tuning = loadTuningData();
    for (const sheathed of [false, true]) {
      const start = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1 }, facing: Math.PI }], ['Halberd', 'Longsword'], [0, 1], 'circle');
      const { states } = runScript(tuning, { ...start, fighters: start.fighters.map((f, i) => (i === 0 ? { ...f, sheathed } : f)) }, [hold(sheathed ? 1 : 13, { special: true })], 420);
      expect(Math.max(...states.map((s) => s.fighters[1]!.y))).toBeGreaterThan(1);
      for (const s of states) for (const i of [0, 1]) expect(followHeight(s.fighters, i)).toBeCloseTo(0, 3);
    }
    // Off a height it follows it down.
    const f = createInitialState(tuning, 1, [0, 3].map((z) => ({ position: { x: 0, z }, facing: 0 }))).fighters;
    expect(followHeight([f[0]!, { ...f[1]!, y: -2, thrown: { by: 0, damage: 1, from: 3 } }], 1)).toBe(-2);
  });
});
