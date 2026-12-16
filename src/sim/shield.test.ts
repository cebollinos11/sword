import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createInitialState, fighterPose, IDLE_INTENT, shieldFrame, step, type Intent, type SimState, type SkeletonPose } from './index';
import { cross, dot, normalize, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const WEAPON = 'Sword and Shield';
const shield = tuning.weapons[WEAPON]!.shield!;

const fresh = (): SimState => createInitialState(tuning, 1, undefined, [WEAPON]);
const run = (s: SimState, n: number, intent: Partial<Intent> = {}): SimState => {
  for (let i = 0; i < n; i++) s = step(s, [{ ...IDLE_INTENT, ...intent }], tuning);
  return s;
};
const poseOf = (s: SimState): SkeletonPose => fighterPose(s.fighters[0]!, tuning);
/** The way the torso faces: up the spine × across the shoulders (left to right), as `shieldFrame` falls back to. */
const forwardOf = (p: SkeletonPose): Vec3 => normalize(cross(sub(p.joints.chest, p.joints.pelvis), sub(p.joints.rightShoulder, p.joints.leftShoulder)));
/** How far (m) in front of the chest the shield's centre is. */
const ahead = (p: SkeletonPose): number => dot(sub(shieldFrame(p.joints, shield).centre, p.joints.chest), forwardOf(p));

describe('the shield on the off forearm (docs/plans/sword-and-shield.md, Stage 1)', () => {
  it('on guard it is held in front of the chest, facing forward', () => {
    const p = poseOf(run(fresh(), 5));
    const frame = shieldFrame(p.joints, shield);
    expect(ahead(p)).toBeGreaterThan(0.15);
    expect(dot(frame.normal, forwardOf(p))).toBeGreaterThan(0.6);
    expect(frame.radius).toBe(shield.radius);
  });

  it('every Block raises it to the same place, higher than the guard and still in front', () => {
    const guard = shieldFrame(poseOf(run(fresh(), 5)).joints, shield).centre;
    const raised = (['Overhead', 'Left', 'Right', 'Thrust'] as const).map((direction) => {
      const p = poseOf(run(fresh(), 20, { block: true, direction }));
      expect(ahead(p), direction).toBeGreaterThan(0.15);
      return shieldFrame(p.joints, shield).centre;
    });
    expect(raised[0]!.y - guard.y).toBeGreaterThan(0.1);
    for (const c of raised) {
      expect(c.x).toBeCloseTo(raised[0]!.x, 6);
      expect(c.y).toBeCloseTo(raised[0]!.y, 6);
      expect(c.z).toBeCloseTo(raised[0]!.z, 6);
    }
  });

  it('stays in front of the chest through every Attack, rather than swinging back with an empty off hand', () => {
    for (const direction of ['Overhead', 'Left', 'Right', 'Thrust'] as const) {
      let s = run(fresh(), 2, { attack: true, direction });
      for (let t = 0; t < 70; t++) {
        expect(ahead(poseOf(s)), `${direction} at Tick ${t}`).toBeGreaterThan(0.05);
        s = run(s, 1);
      }
    }
  });

  it('faces out from the chest when the forearm points straight forward', () => {
    const p = poseOf(run(fresh(), 5));
    const { chest, leftShoulder } = p.joints;
    const forward = forwardOf(p);
    const at = (along: number): Vec3 => ({ x: leftShoulder.x + forward.x * along, y: leftShoulder.y, z: leftShoulder.z + forward.z * along });
    const frame = shieldFrame({ ...p.joints, leftElbow: at(0.1), leftHand: at(0.4) }, shield);
    expect(dot(frame.normal, normalize(sub(leftShoulder, chest)))).toBeCloseTo(1, 6);
  });
});
