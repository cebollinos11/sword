/**
 * Generates the Sword and Shield's Motion overrides (data/motions/sword-and-shield/) from the default Motions and the Arming Sword's guard
 * (docs/plans/sword-and-shield.md, Stage 1):
 *
 *   node tools/shield-motions/gen.mjs
 *
 * - Idle: the Arming Sword's Idle, its off hand holding the shield across the chest (`GUARD`) on every Pose Key.
 * - Overhead, Left, Right, Thrust: the defaults, their off hand linked to the guard ("idle") on every Pose Key, so the shield stays in
 *   front through the swing instead of swinging back as an empty off hand does.
 * - BlockOverhead, BlockLeft, BlockRight, BlockThrust: one raised-shield pose for all four (a shield Blocks every Direction, so its
 *   Block shows none): the default Block's timing, the sword hand, torso, hip and feet staying on the guard, the shield raised (`RAISED`).
 *
 * It overwrites those files: change this script and re-run rather than editing them by hand (or in the Editor).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const motions = (path) => resolve(ROOT, 'data/motions', path);
const read = (path) => JSON.parse(readFileSync(motions(path), 'utf8'));
const OUT = 'sword-and-shield';

/** Where the off hand holds the shield on guard: in front of the left of the chest, the forearm across the body. */
const GUARD = { position: { x: -0.04, y: 1.12, z: 0.3 } };
/** Where it holds it raised in a Block: higher and further out, the face covering the chest and the chin. */
const RAISED = { position: { x: 0.02, y: 1.3, z: 0.36 } };

const ATTACKS = { Overhead: 'overhead', Left: 'left', Right: 'right', Thrust: 'thrust' };
const BLOCKS = { BlockOverhead: 'blockoverhead', BlockLeft: 'blockleft', BlockRight: 'blockright', BlockThrust: 'blockthrust' };

const write = (file, motion) => writeFileSync(motions(`${OUT}/${file}.json`), `${JSON.stringify(motion, null, 2)}\n`);
mkdirSync(motions(OUT), { recursive: true });

const idle = read('arming-sword/idle.json');
write('idle', { ...idle, poseKeys: idle.poseKeys.map((k) => ({ ...k, leftHand: GUARD })) });

for (const [, file] of Object.entries(ATTACKS)) {
  const m = read(`${file}.json`);
  write(file, { ...m, poseKeys: m.poseKeys.map((k) => ({ ...k, leftHand: 'idle' })) });
}

const block = read('blockleft.json');
const [from, to] = [block.poseKeys[0], block.poseKeys.at(-1)];
for (const [name, file] of Object.entries(BLOCKS)) {
  write(file, {
    ...block,
    name,
    poseKeys: [from, { time: to.time, ease: to.ease, rightHand: 'idle', leftHand: RAISED, torso: 'idle', hip: 'idle', leftFoot: 'idle', rightFoot: 'idle' }],
  });
}
console.log(`wrote data/motions/${OUT}/`);
