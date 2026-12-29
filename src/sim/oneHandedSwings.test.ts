/**
 * The off hand of a one-handed Attack (the Arming Sword's own, and the Dagger's, which plays the default Motions) leads or counterbalances the
 * cut: it is never sent beyond its arm's reach, and never drawn through the body.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { attackTimings, DIRECTIONS, motionPose } from './index';
import { motionTargets } from './motion';
import { add, dot, length, scale, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
/** How near (m) the off hand may come to the line of the spine. */
const CLEAR = 0.2;

const segmentDistance = (p: Vec3, a: Vec3, b: Vec3): number => {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return length(sub(p, add(a, scale(ab, t))));
};

describe("A one-handed Attack's off hand", () => {
  for (const weapon of ['Arming Sword', 'Dagger'])
    for (const direction of DIRECTIONS)
      it(`${weapon} ${direction}: is within reach and clear of the body on every Tick`, () => {
        for (let tick = 0; tick <= attackTimings(tuning, weapon, direction).end; tick++) {
          const target = motionTargets(tuning, weapon, direction, tick).leftHand.position;
          const { leftHand, pelvis, chest } = motionPose(tuning, direction, tick, ORIGIN, weapon).joints;
          // Fighter-local x is the Fighter's right: world -x at the origin facing +z.
          expect(Math.hypot(leftHand.x + target.x, leftHand.y - target.y, leftHand.z - target.z), `reach, tick ${tick}`).toBeLessThan(0.02);
          expect(segmentDistance(leftHand, pelvis, chest), `spine, tick ${tick}`).toBeGreaterThan(CLEAR);
        }
      });
});
