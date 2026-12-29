/**
 * The Arming Sword's Attacks are swung by an arm that could swing them (docs/plans/animation-polish.md, Stage 8): the arm opens into the cut,
 * and the blade never runs ahead of the forearm, which would fold the hand back over the wrist.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { armRaise, attackTimings, DIRECTIONS, motionPose } from './index';
import { dot, normalize, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const WEAPON = 'Arming Sword';
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const degrees = (a: Vec3, b: Vec3) => (Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) * 180) / Math.PI;
const poseAt = (direction: (typeof DIRECTIONS)[number], tick: number) => motionPose(tuning, direction, tick, ORIGIN, WEAPON);

describe("The Arming Sword's sword arm", () => {
  for (const direction of DIRECTIONS) {
    const { windUpEnd, releaseEnd } = attackTimings(tuning, WEAPON, direction);

    it(`${direction}: is opened out by the end of the Release`, () => {
      const { rightShoulder, rightElbow, rightHand } = poseAt(direction, releaseEnd).joints;
      expect(degrees(sub(rightShoulder, rightElbow), sub(rightHand, rightElbow))).toBeGreaterThan(95);
    });

    it(`${direction}: the blade does not run ahead of the forearm in the Release`, () => {
      for (let tick = windUpEnd; tick <= releaseEnd; tick++) {
        const { joints, blade } = poseAt(direction, tick);
        const forearm = sub(joints.rightHand, joints.rightElbow);
        // The edge leads the cut: with the forearm turned away from it, the blade is ahead.
        if (dot(forearm, blade.edge) < 0) expect(degrees(forearm, sub(blade.tip, blade.hilt)), `Tick ${tick}`).toBeLessThan(35);
      }
    });
  }

  it('Overhead: is cocked with the elbow in front of the shoulder, the hand behind it', () => {
    const { rightShoulder, rightElbow, rightHand } = poseAt('Overhead', attackTimings(tuning, WEAPON, 'Overhead').windUpEnd).joints;
    expect(rightElbow.z).toBeGreaterThan(rightShoulder.z + 0.05);
    expect(rightHand.z).toBeLessThan(rightElbow.z - 0.05);
  });

  it('counts as raised only with the hand well above the shoulder', () => {
    expect(armRaise(-0.3, 0.4)).toBe(0);
    expect(armRaise(0.1, 0.4)).toBe(0);
    expect(armRaise(0.4, 0.4)).toBe(1);
    expect(armRaise(0, 0)).toBe(0);
  });
});
