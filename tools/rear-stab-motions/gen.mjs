/**
 * Generates each Weapon's Rear Stab (data/motions/<Weapon file>/rearstab.json), the blade driven back at an enemy behind:
 *
 *   npm run motions:rear-stab
 *
 * then the Sword and Shield's, whose shield tools/shield-motions/gen.mjs carries on the Arming Sword's. It overwrites those files:
 * change this script and re-run rather than editing them by hand (or in the Editor).
 *
 * A Pose Key gives where the sword hand is and which way the Weapon points (pitch and yaw: 180 is straight back); the off hand is put
 * on the Weapon `along` behind it, unless the key places it itself. The Release's lines were found by measuring where it hits an
 * enemy behind, square on or side on, at every distance it reaches (src/sim/rearStab.test.ts): small changes make it clip an arm or slip past.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DEG = Math.PI / 180;
const r3 = (n) => Math.round(n * 1000) / 1000;
const v = ([x, y, z]) => ({ x: r3(x), y: r3(y), z: r3(z) });
const foot = ([x, z]) => ({ x, z });
const IDLE = { rightHand: 'idle', leftHand: 'idle', torso: 'idle', hip: 'idle', leftFoot: 'idle', rightFoot: 'idle' };

/**
 * A Pose Key: `t` seconds, `ease`; `at` the sword hand, `rot` its rotation, `rev` how far the Weapon is turned over in the hand; `off` the off
 * hand (a place, or metres `along` the Weapon behind the sword hand), `offRot` a dual Weapon's off sword; `body` [twist, lean, hip x, y, z, hipTurn]; `rf` / `lf` the feet.
 */
function key({ t, ease = 'easeOut', idle, at, rot, rev = 1, off, offRot, body, rf, lf }) {
  if (idle) return { time: t, ease, ...IDLE, hipTurn: 0 };
  const k = { time: t, ease, rightHand: { position: v(at), rotation: v(rot), reverse: rev } };
  const [a, b] = [rot[0] * DEG, rot[1] * DEG];
  const dir = [Math.cos(a) * Math.sin(b), -Math.sin(a), Math.cos(a) * Math.cos(b)];
  const place = typeof off === 'number' ? at.map((n, i) => n - dir[i] * off) : off;
  if (place) k.leftHand = { position: v(place), ...(offRot && { rotation: v(offRot) }) };
  if (body) Object.assign(k, { torso: { twist: body[0], lean: body[1] }, hip: v(body.slice(2, 5)), hipTurn: body[5] });
  if (rf) k.rightFoot = foot(rf);
  if (lf) k.leftFoot = foot(lf);
  return k;
}

/**
 * A sword's: turned over in the fist point-down in front of the shoulder, the off hand taking the pommel (`along`), the shoulders coiling
 * away; then the whole trunk swings round behind the blade as the Fighter steps back and drops. `cock`: the blade's pitch and yaw as the
 * Release starts; `yaw`, `x` and `y`: its yaw and where the hand is as it lands.
 */
const sword = (along, { cock: [pitch, wind], yaw, x, y = 0.98 }) => ({
  duration: 1.05,
  markers: { windUpEnd: 0.32, releaseEnd: 0.43 },
  keys: [
    { t: 0, ease: 'linear', idle: true },
    { t: 0.13, at: [0.18, 1.25, 0.32], rot: [45, 20, -10], rev: 0.5, off: [0.02, 1.2, 0.36], body: [-16, 4, 0, 0.92, 0.03, -6] },
    { t: 0.23, ease: 'easeInOut', at: [0.24, 1.3, 0.24], rot: [122, 0, 0], off: along, body: [-26, 2, 0, 0.92, 0.04, -8], rf: [0.16, -0.14] },
    { t: 0.32, at: [0.27, 1.24, 0.18], rot: [pitch, wind, 0], off: along, body: [-22, 2, 0, 0.88, 0.03, 6], rf: [0.18, -0.32] },
    { t: 0.43, ease: 'easeIn', at: [x, y, -0.6], rot: [181, yaw, 0], off: along, body: [80, 12, 0.02, 0.72, -0.24, 45], rf: [0.2, -0.58], lf: [-0.12, 0.2] },
    { t: 0.55, at: [x, y - 0.01, -0.65], rot: [181, yaw, 0], off: along, body: [88, 15, 0.02, 0.69, -0.27, 50], rf: [0.2, -0.58], lf: [-0.12, 0.2] },
    { t: 0.76, ease: 'easeInOut', at: [0.3, 1.1, 0], rot: [135, 6, 0], off: along, body: [24, 8, 0, 0.83, -0.08, 14], rf: [0.16, -0.24] },
    { t: 0.9, ease: 'linear', at: [0.25, 1.14, 0.28], rot: [35, 30, -25], rev: 0.5, off: [-0.1, 1.08, 0.28] },
    { t: 1.05, idle: true },
  ],
});

/** Both of a pair turned over and driven back together, past either hip, the Fighter crouching back between them. */
const pair = () => {
  const both = (p, r) => ({ at: p, rot: r, off: [-p[0], p[1], p[2]], offRot: r });
  return {
    duration: 1.05,
    markers: { windUpEnd: 0.32, releaseEnd: 0.43 },
    keys: [
      { t: 0, ease: 'linear', idle: true },
      { t: 0.13, ...both([0.24, 1.26, 0.34], [45, 10, -10]), rev: 0.5, body: [0, -2, 0, 0.93, 0.03, 0] },
      { t: 0.23, ease: 'easeInOut', ...both([0.27, 1.32, 0.3], [122, 0, 0]), body: [-4, -6, 0, 0.94, 0.05, 0], rf: [0.16, -0.14] },
      { t: 0.32, ...both([0.3, 1.26, 0.24], [152, 8, 0]), body: [-4, -4, 0, 0.9, 0.04, 0], rf: [0.18, -0.32] },
      { t: 0.43, ease: 'easeIn', ...both([0.18, 0.98, -0.5], [181, 8, 0]), body: [16, 24, 0, 0.72, -0.26, 14], rf: [0.2, -0.58], lf: [-0.14, 0.2] },
      { t: 0.55, ...both([0.18, 0.97, -0.54], [181, 8, 0]), body: [18, 28, 0, 0.69, -0.29, 16], rf: [0.2, -0.58], lf: [-0.14, 0.2] },
      { t: 0.76, ease: 'easeInOut', ...both([0.31, 1.1, 0.05], [135, 6, 0]), body: [8, 10, 0, 0.83, -0.08, 5], rf: [0.16, -0.24] },
      { t: 0.9, ease: 'linear', ...both([0.28, 1.14, 0.3], [35, 20, -20]), rev: 0.5 },
      { t: 1.05, idle: true },
    ],
  };
};

/**
 * A long haft's: too long to turn over in front of the body, it goes up and over the right shoulder, its head cocked high and out to the
 * right, clear of the enemy (level, it would already be in it, and hit before the body has moved); then the turning trunk whips it in and down
 * to lie along the hip and both hands haul it back, at `yaw`. `cock`: its pitch and yaw as the Release starts; `x`, `y`: where
 * the sword hand ends up.
 */
const haft = ({ cock: [pitch, wind], yaw, x, y }) => ({
  duration: 1.15,
  markers: { windUpEnd: 0.37, releaseEnd: 0.49 },
  keys: [
    { t: 0, ease: 'linear', idle: true },
    { t: 0.13, at: [0.24, 1.42, 0.26], rot: [-88, 20, 0], rev: 0.4, off: [0.1, 1.02, 0.28], body: [-14, 2, 0, 0.93, 0.03, -6] },
    { t: 0.24, ease: 'linear', at: [0.3, 1.42, 0.12], rot: [-128, wind / 2, 0], off: [0.24, 1.15, 0.48], body: [-22, -2, 0, 0.92, 0.04, -4], rf: [0.17, -0.2] },
    { t: 0.37, at: [0.3, 1.5, 0.1], rot: [pitch, wind, 0], off: [0.2, 1.2, 0.4], body: [-20, 0, 0, 0.88, 0.04, 4], rf: [0.18, -0.32] },
    { t: 0.49, ease: 'easeIn', at: [x, y, -0.56], rot: [-180, yaw, 0], off: [0.12, 0.98, 0], body: [66, 10, 0.02, 0.73, -0.25, 42], rf: [0.2, -0.58], lf: [-0.12, 0.2] },
    { t: 0.61, at: [x, y - 0.01, -0.6], rot: [-180, yaw, 0], off: [0.12, 0.98, -0.05], body: [72, 13, 0.02, 0.7, -0.28, 47], rf: [0.2, -0.58], lf: [-0.12, 0.2] },
    { t: 0.86, ease: 'easeInOut', at: [0.28, 1.4, 0.12], rot: [-125, 10, 0], off: [0.2, 1.1, 0.4], body: [10, 2, 0, 0.86, -0.06, 10], rf: [0.16, -0.24] },
    { t: 1.15, ease: 'easeInOut', idle: true },
  ],
});

const WEAPONS = {
  'arming-sword': sword(0.11, { cock: [156, 8], yaw: 4, x: 0.16 }),
  dagger: sword(0.09, { cock: [152, 14], yaw: 4, x: 0.14, y: 0.84 }),
  rapier: sword(0.11, { cock: [157, 2], yaw: 4, x: 0.16 }),
  longsword: sword(0.14, { cock: [157, 2], yaw: 8, x: 0.16 }),
  'twin-swords': pair(),
  halberd: haft({ cock: [-150, -36], yaw: 10, x: 0.11, y: 1.14 }),
  quarterstaff: haft({ cock: [-150, -36], yaw: 10, x: 0.11, y: 1.14 }),
  'sledge-hammer': haft({ cock: [-158, -8], yaw: 16, x: 0.22, y: 1.08 }),
  flail: haft({ cock: [-150, -36], yaw: 10, x: 0.11, y: 1.14 }),
};

for (const [weapon, { keys, ...motion }] of Object.entries(WEAPONS)) {
  const file = resolve(ROOT, 'data/motions', weapon, 'rearstab.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ name: 'RearStab', duration: motion.duration, loop: false, markers: motion.markers, poseKeys: keys.map(key) }, null, 2)}\n`);
  const back = JSON.parse(readFileSync(file, 'utf8'));
  console.log(`wrote ${weapon}: ${back.poseKeys.length} Pose Keys`);
}
