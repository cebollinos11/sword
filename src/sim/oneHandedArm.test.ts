/**
 * The one-handed Weapons that share the Arming Sword's swings are swung by an arm that could swing them
 * (docs/plans/animation-polish.md, Stage 8): the arm opens into the cut, and the blade never runs ahead of the forearm, which would
 * fold the hand back over the wrist.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { armRaise, attackTimings, DIRECTIONS, motionPose, type Direction } from './index';
import { dot, normalize, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const WEAPONS = ['Arming Sword', 'Sword and Shield', 'Twin Swords', 'Dagger'];
/** The Twin Swords' Left is their Right mirrored, in the other hand. */
const swings = (weapon: string) => DIRECTIONS.filter((d) => !(weapon === 'Twin Swords' && d === 'Left'));
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const degrees = (a: Vec3, b: Vec3) => (Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) * 180) / Math.PI;
const poseAt = (weapon: string, direction: Direction, tick: number) => motionPose(tuning, direction, tick, ORIGIN, weapon);

describe.each(WEAPONS)("The %s's sword arm", (weapon) => {
  for (const direction of swings(weapon)) {
    const { windUpEnd, releaseEnd } = attackTimings(tuning, weapon, direction);

    it(`${direction}: is opened out by the end of the Release`, () => {
      const { rightShoulder, rightElbow, rightHand } = poseAt(weapon, direction, releaseEnd).joints;
      // The Dagger's Thrust is held a little shorter, and opens right out only in its follow-through.
      const least = weapon === 'Dagger' && direction === 'Thrust' ? 80 : 95;
      expect(degrees(sub(rightShoulder, rightElbow), sub(rightHand, rightElbow))).toBeGreaterThan(least);
    });

    it(`${direction}: the blade does not run ahead of the forearm in the Release`, () => {
      for (let tick = windUpEnd; tick <= releaseEnd; tick++) {
        const { joints, blade } = poseAt(weapon, direction, tick);
        const forearm = sub(joints.rightHand, joints.rightElbow);
        // The edge leads the cut: with the forearm turned away from it, the blade is ahead.
        if (dot(forearm, blade.edge) < 0) expect(degrees(forearm, sub(blade.tip, blade.hilt)), `Tick ${tick}`).toBeLessThan(35);
      }
    });
  }

  it('Overhead: is cocked with the elbow in front of the shoulder, the hand behind it', () => {
    const { rightShoulder, rightElbow, rightHand } = poseAt(weapon, 'Overhead', attackTimings(tuning, weapon, 'Overhead').windUpEnd).joints;
    expect(rightElbow.z).toBeGreaterThan(rightShoulder.z + 0.05);
    expect(rightHand.z).toBeLessThan(rightElbow.z - 0.05);
  });
});

describe('armRaise', () => {
  it('counts as raised only with the hand well above the shoulder', () => {
    expect(armRaise(-0.3, 0.4)).toBe(0);
    expect(armRaise(0.1, 0.4)).toBe(0);
    expect(armRaise(0.4, 0.4)).toBe(1);
    expect(armRaise(0, 0)).toBe(0);
  });
});
