/**
 * Generates the Motions that came with the giants (docs/plans/delver-giants.md), which anyone may play: the Throw of a Boulder (`ThrowBoulder`), and the Stomp that shakes the ground (`GroundStomp`), for every Weapon, out of
 * the one a Kick is at an enemy lying down (`Stomp`): the same poses, played slower, and the knee a little higher. Its moment (`releaseEnd`) is the foot's landing.
 *
 *   node tools/giant-motions/gen.mjs
 *
 * Its Wind-up is the slowest part, as it is what there is to see it coming by; the foot still comes down hard. It overwrites those files: change this script (or the
 * Stomp's) and re-run rather than editing them by hand.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MOTIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/motions');

/** How many times longer than the Stomp's each part of it lasts: up to where its foot starts down, until it has landed (`IMPACT`), and the rest. */
const RISE = 2.3;
const FALL = 1.6;
const REST = 1.8;
/** When (s) the Stomp's foot starts down, and when it lands. */
const DOWN = 0.34;
const IMPACT = 0.44;
/** How much higher (m, for the standard body) its foot is lifted at the top. */
const LIFT = 0.1;

const round = (v) => Math.round(v * 1000) / 1000;
const slowed = (t) => round(Math.min(t, DOWN) * RISE + Math.max(0, Math.min(t, IMPACT) - DOWN) * FALL + Math.max(0, t - IMPACT) * REST);

const stomps = [MOTIONS, ...readdirSync(MOTIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => resolve(MOTIONS, d.name))].filter((dir) => existsSync(resolve(dir, 'stomp.json')));
for (const dir of stomps) {
  const stomp = JSON.parse(readFileSync(resolve(dir, 'stomp.json'), 'utf8'));
  const { windUpEnd } = stomp.markers;
  const ground = {
    name: 'GroundStomp',
    duration: slowed(stomp.duration),
    loop: false,
    markers: { windUpEnd: slowed(windUpEnd), releaseEnd: slowed(IMPACT) },
    poseKeys: stomp.poseKeys.map((k) => ({ ...k, time: slowed(k.time), ...(k.kickFoot && k.time > 0.2 && k.time <= DOWN && { kickFoot: { ...k.kickFoot, y: round(k.kickFoot.y + LIFT) } }) })),
  };
  writeFileSync(resolve(dir, 'groundstomp.json'), `${JSON.stringify(ground, null, 2)}\n`);
}

// The Boulder's Throw: stooped to wrench it out of the ground with the left hand, heaved up overhead and held there, then hurled. The Weapon stays in the right.
const off = (x, y, z) => ({ leftHand: { position: { x, y, z } } });
const body = (lean, twist, y, z) => ({ torso: { twist, lean }, hip: { x: 0, y, z } });
const feet = (lz, rz, x = 0.16) => ({ leftFoot: { x: -x, z: lz }, rightFoot: { x, z: rz } });
const key = (time, ease, ...parts) => Object.assign({ time, ease }, ...parts);
const idle = (...channels) => Object.fromEntries(channels.map((c) => [c, 'idle']));
const boulder = {
  name: 'ThrowBoulder',
  duration: 2.1,
  loop: false,
  markers: { windUpEnd: 1.35, releaseEnd: 1.47 },
  poseKeys: [
    key(0, 'easeInOut', idle('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot')),
    key(0.35, 'easeInOut', off(-0.34, 0.5, 0.5), body(48, 8, 0.66, -0.04), feet(0.18, -0.16)),
    key(0.5, 'linear', off(-0.34, 0.48, 0.48), body(48, 6, 0.64, -0.05)),
    key(0.95, 'easeInOut', off(-0.36, 1.84, 0.06), body(-6, -12, 0.94, 0), feet(0.2, -0.18)),
    key(1.35, 'easeInOut', off(-0.38, 1.76, -0.22), body(-14, -34, 0.88, -0.1), feet(0.26, -0.26)),
    key(1.47, 'easeIn', off(-0.2, 1.7, 0.46), body(20, 16, 0.88, 0.1)),
    key(1.62, 'easeOut', off(0.06, 1.05, 0.58), body(36, 32, 0.82, 0.16)),
    key(2.1, 'easeInOut', idle('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot')),
  ],
};
writeFileSync(resolve(MOTIONS, 'throwboulder.json'), `${JSON.stringify(boulder, null, 2)}\n`);
console.log(`ThrowBoulder written, and GroundStomp written for ${stomps.length} Weapon sets`);
