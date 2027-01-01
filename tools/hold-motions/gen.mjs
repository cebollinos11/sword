/**
 * Generates the holds' Motions (docs/plans/specials.md, Stage 4): what the Holder and its victim do through Hook and Fling (`Hook...`), the Suplex (`Suplex...`) and the Hurl (`Hurl...`).
 *
 *   node tools/hold-motions/gen.mjs
 *
 * One set for every Weapon. The Simulation puts the victim's belly in the middle of the Holder's two hands, or at its Weapon's Head, or in its left hand, every Tick
 * (`src/sim/hold.ts`), so the two never come apart, whatever the Weapon and Sizes: a Holder's Motion says where the victim goes, and the victim's only how it is
 * turned (its `body`) and how its limbs hang. It faces its Holder. The pairs are as long as each other: `Lift` with `HeldLift`, `Throw` with `HeldThrow`.
 *
 * It overwrites those files: change this script and re-run rather than editing them by hand (or in the Editor).
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MOTIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/motions');

const at = (x, y, z) => ({ x, y, z });
const right = (x, y, z, pitch = 0, yaw = 0, roll = 0) => ({ position: at(x, y, z), rotation: { x: pitch, y: yaw, z: roll } });
/** Both hands alike, `x` out from the middle (a Weapon still in the sword hand points on, `pitch` down). */
const both = (x, y, z, pitch = 0) => ({ rightHand: right(x, y, z, pitch, 12), leftHand: { position: at(-x, y, z) } });
const arms = (rx, ry, rz, lx, ly, lz, pitch = 40) => ({ rightHand: right(rx, ry, rz, pitch), leftHand: { position: at(lx, ly, lz) } });
const torso = (lean, twist = 0) => ({ torso: { twist, lean } });
const hip = (y, z = 0) => ({ hip: at(0, y, z) });
const feet = (lz, rz, x = 0.13) => ({ leftFoot: { x: -x, z: lz }, rightFoot: { x, z: rz } });
const key = (time, ease, ...parts) => Object.assign({ time, ease }, ...parts);
const guard = (...channels) => Object.fromEntries(channels.map((c) => [c, 'idle']));
const motions = [];
const motion = (name, duration, poseKeys, markers, loop = false) => motions.push({ name, duration, loop, ...(markers && { markers }), poseKeys });

// Hook and Fling. The shaft's axis: pitch 0 straight ahead, -90 straight up, -180 straight back over the head.
const shaft = (x, y, z, pitch, roll = -90) => ({ rightHand: right(x, y, z, pitch, 0, roll), leftHand: { position: at(-0.15, y - 0.15, z) } });
/** Wound up for a swing from the right (the Right Attack's, that a Crescent Wave is charged in). */
const WOUND = { rightHand: right(0.45, 1.45, -0.1, -35, 110, -90), leftHand: { position: at(-0.22, 1.28, 0.42) } };
motion(
  'HookReach',
  1.4,
  [
    key(0, 'linear', guard('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot')),
    // The tell (`chargeSeconds`, 0.2 s): snapped back to its right as a Crescent Wave is charged, and held there.
    key(0.1, 'easeOut', WOUND, torso(-5, 35), hip(0.9, -0.04)),
    key(0.2, 'linear', WOUND, torso(-6, 38), hip(0.89, -0.05)),
    // Drawn back high, the Head up: it is about to reach over and drag back, not to thrust.
    key(0.5, 'easeOut', shaft(0.05, 1.5, 0.02, -22), torso(-6, -34), hip(0.88, -0.06)),
    key(0.6, 'easeInOut', shaft(0.05, 1.54, -0.02, -26), torso(-9, -36), hip(0.88, -0.08)),
    key(0.7, 'easeIn', shaft(0.03, 1.22, 0.86, 2), torso(22, -14), hip(0.84, 0.2)),
    key(0.82, 'easeOut', shaft(0.03, 1.2, 0.84, 5), torso(24, -14), hip(0.82, 0.2)),
    // A miss drags the Head down and leaves its wielder bent over it.
    key(1.05, 'easeOut', shaft(0.04, 1.02, 0.6, 22), torso(26, -18), hip(0.8, 0.12)),
    key(1.4, 'easeInOut', guard('rightHand', 'leftHand', 'torso', 'hip')),
  ],
  { windUpEnd: 0.67, releaseEnd: 0.8 },
);
motion('HookLift', 0.5, [
  key(0, 'linear', shaft(0.03, 1.24, 0.84, 2), torso(22, -14), hip(0.84, 0.18), feet(0.24, -0.2)),
  // Hauled in low, the legs under it...
  key(0.18, 'easeIn', shaft(0.05, 1.1, 0.36, 0), torso(10, -24), hip(0.76, -0.04), feet(0.24, -0.2)),
  // ...and up.
  key(0.36, 'easeInOut', shaft(0.05, 1.32, 0.3, -46), torso(-2, -14), hip(0.88, -0.02)),
  key(0.5, 'easeIn', shaft(0.05, 1.55, 0.2, -76), torso(-10, -4), hip(0.94, 0)),
]);
motion(
  'HookThrow',
  0.85,
  [
    key(0, 'linear', shaft(0.05, 1.55, 0.2, -76), torso(-10, -4), hip(0.94, 0), feet(0.24, -0.2)),
    key(0.14, 'linear', shaft(0.05, 1.68, 0.05, -112), torso(-15, 0), hip(0.95, 0.04)),
    key(0.26, 'linear', shaft(0.05, 1.7, -0.02, -148), torso(-20, 0), hip(0.93, 0.08)),
    // It swings on down behind after it has let go.
    key(0.4, 'easeOut', shaft(0.08, 1.68, -0.02, -172), torso(-18, 2), hip(0.92, 0.06)),
    key(0.52, 'easeInOut', shaft(0.08, 1.64, 0, -165), torso(-12, 2), hip(0.92, 0.03)),
    key(0.85, 'easeInOut', guard('rightHand', 'leftHand', 'torso', 'hip')),
  ],
  { releaseEnd: 0.26 },
);
motion('HookHeldLift', 0.5, [
  key(0, 'linear', arms(0.32, 1.15, 0.3, -0.34, 1.12, 0.3), torso(8), hip(0.92), feet(0.1, -0.1), { body: { tilt: 0, drop: 0, pivot: 0.95 } }),
  // Folded over the hook as it is dragged off its feet: arms and legs left behind the belly.
  key(0.18, 'easeOut', arms(0.3, 1.3, 0.62, -0.32, 1.22, 0.66), torso(44), hip(0.92, -0.1), feet(0.3, 0.16), { body: { tilt: -8, drop: 0, pivot: 0.95 } }),
  key(0.36, 'easeInOut', arms(0.34, 0.98, 0.62, -0.38, 1.02, 0.58), torso(62), hip(0.95), feet(0.12, -0.12), { body: { tilt: -22, drop: 0, pivot: 0.95 } }),
  key(0.5, 'easeIn', arms(0.36, 0.9, 0.6, -0.42, 0.98, 0.52), torso(60), hip(0.95), feet(-0.1, 0.16), { body: { tilt: -50, drop: 0, pivot: 0.95 } }),
]);
motion('HookHeldThrow', 0.26, [
  key(0, 'linear', arms(0.36, 0.9, 0.6, -0.42, 0.98, 0.52), torso(60), hip(0.95), feet(-0.1, 0.16), { body: { tilt: -50, drop: 0, pivot: 0.95 } }),
  key(0.14, 'linear', arms(0.42, 1.15, 0.62, -0.48, 1.2, 0.55), torso(40), hip(0.95), feet(-0.22, 0.05), { body: { tilt: -98, drop: 0, pivot: 0.95 } }),
  key(0.26, 'linear', arms(0.5, 1.5, 0.45, -0.52, 1.45, 0.4), torso(16), hip(0.95), feet(-0.2, 0.14), { body: { tilt: -158, drop: 0, pivot: 0.95 } }),
]);

// The Suplex.
const RELAXED = both(0.25, 0.88, 0.06, 80);
motion(
  'SuplexReach',
  1.1,
  [
    key(0, 'linear', both(0.3, 1.05, 0.2), torso(4), hip(0.93), guard('leftFoot', 'rightFoot')),
    // Low, arms thrown wide.
    key(0.22, 'easeOut', both(0.56, 1.24, 0.2), torso(14), hip(0.8, -0.06)),
    key(0.3, 'linear', both(0.58, 1.26, 0.16), torso(14), hip(0.78, -0.08)),
    key(0.38, 'easeIn', both(0.24, 1.1, 0.72), torso(26), hip(0.82, 0.16)),
    key(0.5, 'easeOut', both(0.1, 1.04, 0.66), torso(30), hip(0.8, 0.16)),
    // A miss closes on nothing and stumbles on, arms round itself.
    key(0.72, 'easeOut', both(0.12, 0.9, 0.52), torso(40), hip(0.78, 0.12)),
    key(1.1, 'easeInOut', RELAXED, torso(2), hip(0.94)),
  ],
  { windUpEnd: 0.35, releaseEnd: 0.5 },
);
const SHOULDERS = both(0.38, 1.5, -0.13, -60);
motion('SuplexLift', 0.6, [
  key(0, 'linear', both(0.24, 1.08, 0.66), torso(26), hip(0.82, 0.14), feet(0.16, -0.14)),
  key(0.18, 'easeOut', both(0.24, 1.02, 0.42), torso(20), hip(0.7, -0.06), feet(0.18, -0.16, 0.17)),
  key(0.4, 'easeInOut', both(0.34, 1.5, 0.34, -40), torso(-4), hip(0.86), feet(0.18, -0.16, 0.17)),
  key(0.6, 'easeInOut', SHOULDERS, torso(18), hip(0.88), feet(0.14, -0.12, 0.16)),
]);
motion(
  'SuplexThrow',
  0.85,
  [
    key(0, 'linear', SHOULDERS, torso(18), hip(0.88), feet(0.14, -0.12, 0.16)),
    key(0.16, 'easeOut', both(0.38, 1.44, -0.16, -60), torso(12), hip(0.76, -0.06), feet(0.2, -0.2, 0.17)),
    key(0.36, 'easeIn', both(0.32, 1.95, 0.3, -30), torso(8), hip(0.95, 0.08), feet(0.24, -0.22, 0.17)),
    key(0.5, 'easeOut', both(0.3, 1.5, 0.62), torso(28), hip(0.86, 0.16), feet(0.24, -0.22, 0.17)),
    key(0.85, 'easeInOut', RELAXED, torso(2), hip(0.94)),
  ],
  { releaseEnd: 0.36 },
);
const across = (tilt = 0) => ({ body: { tilt, drop: 0, pivot: 0.95, roll: 90, side: 90 } });
const DRAPED = [arms(0.3, 1.45, 0.52, -0.26, 1.5, 0.5), torso(26), hip(0.95), feet(0.3, 0.16)];
motion('SuplexHeldLift', 0.6, [
  key(0, 'linear', arms(0.3, 1.2, 0.26, -0.32, 1.16, 0.26), torso(6), hip(0.92), feet(0.1, -0.1), { body: { tilt: 0, drop: 0, pivot: 0.95, roll: 0, side: 0 } }),
  key(0.18, 'easeOut', arms(0.42, 1.36, 0.36, -0.44, 1.3, 0.36), torso(20), hip(0.92), feet(0.06, -0.16), { body: { tilt: 0, drop: 0, pivot: 0.95, roll: 0, side: 6 } }),
  key(0.4, 'easeInOut', arms(0.5, 1.4, 0.4, -0.5, 1.5, 0.3), torso(12), hip(0.95), feet(0.22, -0.1), { body: { tilt: 0, drop: 0, pivot: 0.95, roll: 40, side: 58 } }),
  key(0.6, 'easeInOut', ...DRAPED, across()),
]);
// Kicking and beating at nothing for as long as it is carried.
motion(
  'SuplexHeldCarry',
  0.7,
  [
    key(0, 'linear', ...DRAPED, across()),
    key(0.18, 'easeInOut', arms(0.34, 1.62, 0.42, -0.3, 1.36, 0.56), torso(16), hip(0.95), feet(-0.06, 0.36), across()),
    key(0.36, 'easeInOut', arms(0.26, 1.4, 0.56, -0.34, 1.66, 0.4), torso(30), hip(0.95), feet(0.38, -0.02), across()),
    key(0.54, 'easeInOut', arms(0.36, 1.56, 0.44, -0.28, 1.42, 0.54), torso(18), hip(0.95), feet(0.02, 0.34), across()),
    key(0.7, 'easeInOut', ...DRAPED, across()),
  ],
  undefined,
  true,
);
motion('SuplexHeldThrow', 0.36, [
  key(0, 'linear', ...DRAPED, across()),
  key(0.16, 'easeOut', arms(0.36, 1.4, 0.5, -0.34, 1.44, 0.5), torso(30), hip(0.95), feet(0.32, 0.2), across()),
  key(0.36, 'easeIn', arms(0.55, 1.5, 0.3, -0.55, 1.45, 0.3), torso(4), hip(0.95), feet(-0.14, 0.2, 0.2), { body: { tilt: 20, drop: 0, pivot: 0.95, roll: 70, side: 80 } }),
]);

// The Hurl (docs/plans/delver-giants.md), anyone's: all of it with the left hand, the Weapon kept in the right, the victim heaved up overhead on it. It reaches low, for a giant twice as tall:
// its hand, at 0.55 m for the standard body, closes round a standing man's waist.
const off = (x, y, z) => ({ leftHand: { position: at(x, y, z) } });
motion(
  'HurlReach',
  1.75,
  [
    key(0, 'linear', guard('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot')),
    // The tell: the free arm drawn back and out, open, the body wound up behind it and sinking.
    key(0.35, 'easeInOut', off(-0.62, 1.2, 0.02), torso(4, -26), hip(0.86, -0.05)),
    key(0.66, 'linear', off(-0.68, 1.12, -0.12), torso(8, -36), hip(0.8, -0.08)),
    // Swept down and through, low.
    key(0.8, 'easeIn', off(-0.12, 0.6, 0.66), torso(42, 8), hip(0.7, 0.14)),
    key(0.9, 'easeOut', off(0.06, 0.56, 0.62), torso(44, 20), hip(0.68, 0.16)),
    // A miss closes on nothing and hangs there, bent double.
    key(1.2, 'easeOut', off(0.02, 0.66, 0.5), torso(38, 14), hip(0.72, 0.1)),
    key(1.75, 'easeInOut', guard('rightHand', 'leftHand', 'torso', 'hip')),
  ],
  { windUpEnd: 0.74, releaseEnd: 0.9 },
);
const ALOFT = [off(-0.2, 2.02, 0.06), torso(-2, -8), hip(0.94, -0.02)];
motion('HurlLift', 0.7, [
  key(0, 'linear', off(-0.06, 0.58, 0.64), torso(42, 12), hip(0.69, 0.15), feet(0.2, -0.18, 0.16)),
  key(0.3, 'easeInOut', off(-0.24, 1.25, 0.56), torso(12, -6), hip(0.84, 0.04), feet(0.2, -0.18, 0.16)),
  key(0.7, 'easeInOut', ...ALOFT, feet(0.18, -0.16, 0.16)),
]);
motion(
  'HurlThrow',
  1.35,
  [
    key(0, 'linear', ...ALOFT, feet(0.18, -0.16, 0.16)),
    key(0.34, 'easeInOut', off(-0.24, 1.98, -0.14), torso(-10, -20), hip(0.86, -0.08), feet(0.26, -0.24, 0.17)),
    key(0.5, 'easeIn', off(-0.16, 1.92, 0.36), torso(14, 12), hip(0.9, 0.1), feet(0.28, -0.26, 0.17)),
    key(0.64, 'easeOut', off(0.08, 1.1, 0.58), torso(36, 34), hip(0.82, 0.16), feet(0.28, -0.26, 0.17)),
    key(1.35, 'easeInOut', guard('rightHand', 'leftHand', 'torso', 'hip')),
  ],
  { releaseEnd: 0.5 },
);
// Laid across the hand on its belly, arms and legs going: held upright, one no smaller than its Holder would hang in the Holder's own body.
const lifted = (roll, side) => ({ body: { tilt: 0, drop: 0, pivot: 0.95, roll, side } });
motion('HurlHeldLift', 0.7, [
  key(0, 'linear', arms(0.3, 1.2, 0.26, -0.32, 1.16, 0.26), torso(6), hip(0.92), feet(0.1, -0.1), lifted(0, 0)),
  key(0.3, 'easeInOut', arms(0.5, 1.55, 0.3, -0.5, 1.5, 0.34), torso(20), hip(0.95), feet(-0.16, 0.12), lifted(30, 50)),
  key(0.7, 'easeInOut', ...DRAPED, across()),
]);
motion(
  'HurlHeldCarry',
  0.64,
  [
    key(0, 'linear', ...DRAPED, across()),
    key(0.16, 'easeInOut', arms(0.34, 1.62, 0.42, -0.3, 1.36, 0.56), torso(16), hip(0.95), feet(-0.06, 0.36), across(4)),
    key(0.32, 'easeInOut', arms(0.26, 1.4, 0.56, -0.34, 1.66, 0.4), torso(30), hip(0.95), feet(0.38, -0.02), across(-3)),
    key(0.48, 'easeInOut', arms(0.36, 1.56, 0.44, -0.28, 1.42, 0.54), torso(18), hip(0.95), feet(0.02, 0.34), across(3)),
    key(0.64, 'easeInOut', ...DRAPED, across()),
  ],
  undefined,
  true,
);
motion('HurlHeldThrow', 0.5, [
  key(0, 'linear', ...DRAPED, across()),
  key(0.34, 'easeInOut', arms(0.44, 1.6, 0.4, -0.46, 1.6, 0.4), torso(28), hip(0.95), feet(0.26, 0.14), across()),
  key(0.5, 'easeIn', arms(0.55, 1.5, 0.3, -0.55, 1.45, 0.3), torso(4), hip(0.95), feet(-0.14, 0.2, 0.2), { body: { tilt: 20, drop: 0, pivot: 0.95, roll: 70, side: 80 } }),
]);

for (const m of motions) {
  writeFileSync(resolve(MOTIONS, `${m.name.toLowerCase()}.json`), `${JSON.stringify(m, null, 2)}\n`);
  console.log(`${m.name.toLowerCase()}.json`);
}
