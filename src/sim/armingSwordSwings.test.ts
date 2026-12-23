/**
 * The Arming Sword's Attack overrides (data/motions/arming-sword/) differ from the default Motions in the off hand only: it leads or
 * counterbalances the cut instead of hanging at the hip. The sword, the body and the timing stay the defaults', so no blow changes;
 * an edit to a default Attack must be carried over to them.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { attackTimings, DIRECTIONS, motionPose } from './index';
import { motionTargets } from './motion';

const SWORD = 'Arming Sword';
const tuning = loadTuningData();
const { Left: _l, Right: _r, Overhead: _o, Thrust: _t, ...others } = tuning.motionOverrides[SWORD]!;
/** The Arming Sword playing the default Attacks. */
const plain = { ...tuning, motionOverrides: { ...tuning.motionOverrides, [SWORD]: others } };
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const OFF_ARM = new Set(['leftElbow', 'leftHand']);

describe("The Arming Sword's own Attacks", () => {
  for (const direction of DIRECTIONS) {
    it(`${direction} keeps the default's timing, blade and body on every Tick, and moves only the off arm`, () => {
      const timings = attackTimings(tuning, SWORD, direction);
      expect(timings).toEqual(attackTimings(plain, SWORD, direction));
      for (let tick = 0; tick <= timings.end; tick++) {
        const [own, base] = [tuning, plain].map((t) => motionPose(t, direction, tick, ORIGIN, SWORD)) as [ReturnType<typeof motionPose>, ReturnType<typeof motionPose>];
        expect(own.blade, `tick ${tick}`).toEqual(base.blade);
        const body = (pose: typeof own) => Object.entries(pose.joints).filter(([name]) => !OFF_ARM.has(name));
        expect(body(own), `tick ${tick}`).toEqual(body(base));
      }
    });

    it(`${direction} never asks the off hand for a place its arm cannot reach`, () => {
      for (let tick = 0; tick <= attackTimings(tuning, SWORD, direction).end; tick++) {
        const target = motionTargets(tuning, SWORD, direction, tick).leftHand.position;
        const { leftHand } = motionPose(tuning, direction, tick, ORIGIN, SWORD).joints;
        // Fighter-local x is the Fighter's right: world -x at the origin facing +z.
        expect(Math.hypot(leftHand.x + target.x, leftHand.y - target.y, leftHand.z - target.z), `tick ${tick}`).toBeLessThan(0.02);
      }
    });
  }
});
