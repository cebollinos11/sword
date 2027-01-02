/**
 * A two-handed Weapon stays outside the body of the Fighter holding it: through its guard, Attacks and Blocks, no Tick runs the Weapon (butt to
 * tip) through the chest or the head. Its Motions are made that way by tools/two-handed-motions (`refine.mjs`).
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { DIRECTIONS, motionPose, TICK_RATE } from './index';
import { add, dot, length, normalize, scale, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const PLACED = { position: { x: 0, z: 0 }, facing: 0 };
/** As near (m) as the middle of the Weapon may come to the spine and to the middle of the head: about the body's half depth. */
const SPINE = 0.1;
const HEAD = 0.11;
const SAMPLES = 60;

/** The nearest `p` comes to the segment from `a` to `b`. */
const toSegment = (p: Vec3, a: Vec3, b: Vec3): number => {
  const d = sub(b, a);
  const u = Math.max(0, Math.min(1, dot(sub(p, a), d) / dot(d, d)));
  return length(sub(p, add(a, scale(d, u))));
};
const middle = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

describe('a two-handed Weapon stays out of its own Fighter', () => {
  for (const [weapon, { offHandGrip, gripLength, attacks = DIRECTIONS }] of Object.entries(tuning.weapons)) {
    if (!offHandGrip) continue;
    for (const motion of ['Idle', ...attacks, ...DIRECTIONS.map((d) => `Block${d}`)])
      it(`${weapon}: ${motion}`, () => {
        const ticks = Math.round(tuning.motions[motion]!.duration * TICK_RATE);
        for (let tick = 0; tick <= ticks; tick++) {
          const { joints, blade } = motionPose(tuning, motion, tick, PLACED, weapon);
          const axis = normalize(sub(blade.tip, blade.hilt));
          const butt = sub(blade.hilt, scale(axis, gripLength));
          const [pelvis, chest] = [middle(joints.leftHip, joints.rightHip), middle(joints.leftShoulder, joints.rightShoulder)];
          let [spine, head] = [Infinity, Infinity];
          for (let i = 0; i <= SAMPLES; i++) {
            const p = add(butt, scale(sub(blade.tip, butt), i / SAMPLES));
            spine = Math.min(spine, toSegment(p, pelvis, chest));
            head = Math.min(head, length(sub(p, joints.head)));
          }
          expect(spine, `spine at Tick ${tick}`).toBeGreaterThan(SPINE);
          expect(head, `head at Tick ${tick}`).toBeGreaterThan(HEAD);
        }
      });
  }
});

describe('a two-handed Wind-up can be read', () => {
  for (const [weapon, { offHandGrip, attacks = DIRECTIONS }] of Object.entries(tuning.weapons)) {
    if (!offHandGrip) continue;
    const windUp = (direction: 'Left' | 'Thrust') => motionPose(tuning, direction, Math.round(tuning.motions[direction]!.markers.windUpEnd! * TICK_RATE), PLACED, weapon);
    it(`${weapon}: a Left is held out on the left, nowhere near upright as an Overhead is`, () => {
      const { blade, joints } = windUp('Left');
      const axis = normalize(sub(blade.tip, blade.hilt));
      const left = normalize(sub(motionPose(tuning, 'Idle', 0, PLACED).joints.leftHip, motionPose(tuning, 'Idle', 0, PLACED).joints.rightHip));
      expect(Math.asin(axis.y) * (180 / Math.PI)).toBeLessThan(36);
      expect(dot(axis, left)).toBeGreaterThan(0.6);
      expect(dot(sub(blade.tip, joints.head), left)).toBeGreaterThan(0.5);
    });
    if (attacks.includes('Thrust'))
      it(`${weapon}: a Thrust draws the sword hand back behind the middle of the body`, () => {
        expect(windUp('Thrust').blade.hilt.z).toBeLessThan(0);
      });
  }
});
