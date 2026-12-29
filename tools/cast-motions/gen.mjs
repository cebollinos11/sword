/**
 * Generates the casts' Motions (docs/plans/specials.md, Stage 3; docs/plans/rapier.md): `Earthshaker` for every Weapon, from that Weapon's own Overhead, and
 * `Fleche`, from its own Thrust.
 *
 *   node tools/cast-motions/gen.mjs && node tools/shield-motions/gen.mjs
 *
 * A slam is an Overhead raised higher, held a moment and brought down until the Weapon's tip meets the ground, the body sinking after it. What is up and
 * what is down differs with every Weapon (its hands, its length), so each gets a file of its own, `data/motions/<Weapon>/earthshaker.json`, and the default is
 * made from the default Overhead at the sword's length (the Arming Sword's own from its own): the raised pose is the Overhead's at the end of its Wind-up, the slam's is worked out from the Weapon's `length`. Both Twin Swords come down.
 * The Sword and Shield's is written by tools/shield-motions/gen.mjs, from the default. `FanThrow` is one Motion for every Weapon, authored by hand (data/motions/fanthrow.json).
 *
 * A Flèche is a Thrust cocked for longer, the body coiled lower, let go into the dash and held out through it (its Release), then recovered from. A Weapon with no
 * Thrust Motion of its own plays the default, the sword's. The Rapier's Overhead is a high thrust, no swing to slam from, so its Earthshaker is the sword's.
 *
 * It overwrites those files: change this script and re-run rather than editing them by hand (or in the Editor).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '../../data');
const read = (path) => JSON.parse(readFileSync(resolve(DATA, path), 'utf8'));
const r3 = (n) => Math.round(n * 1000) / 1000;
const DEG = Math.PI / 180;

/** The beats (s): raised, still raised as the slam begins (`windUpEnd`), on the ground (`releaseEnd`, the moment), still on it, back at the guard. */
const RAISED = 0.42;
const SLAM = 0.55;
const MOMENT = 0.7;
const HELD = 0.92;
const END = 1.3;

/** How far (m) from the ground a Weapon's axis stops, by the thickness of what meets it. */
const TIP_CLEARANCE = { hammer: 0.08, flail: 0.08 };

const idle = (...channels) => Object.fromEntries(channels.map((c) => [c, 'idle']));
const lift = (hand, dy, dz) => ({ ...hand, position: { x: hand.position.x, y: r3(hand.position.y + dy), z: r3(hand.position.z + dz) } });

/** The Earthshaker of a Weapon `length` long that has `overhead` and looks as `look`. */
function earthshaker(overhead, length, look, dual) {
  const up = overhead.poseKeys.find((k) => k.time === overhead.markers.windUpEnd && k.rightHand);
  // The hand comes down further with a short Weapon, so the tip still reaches the ground in front of the feet.
  const y = 0.3 + 0.34 * length;
  const pitch = Math.asin(Math.min(1, (y - (TIP_CLEARANCE[look] ?? 0.02)) / length)) / DEG;
  const down = { position: { x: dual ? 0.16 : 0.02, y: r3(y), z: 0.62 }, rotation: { x: r3(pitch), y: 0, z: 0 } };
  const raised = lift(up.rightHand, 0.04, -0.02);
  // The off sword does as the sword hand's, mirrored (a Motion writes the off hand's rotation as the mirror image's: `OffHandTarget`).
  const mirror = (hand) => ({ position: { ...hand.position, x: -hand.position.x }, rotation: hand.rotation });
  const offUp = dual ? mirror(raised) : up.leftHand;
  const offDown = dual ? mirror(down) : { position: { x: -0.34, y: 0.78, z: 0.02 } };
  const bent = { torso: { twist: -6, lean: 36 }, hip: { x: 0, y: 0.68, z: 0.1 } };
  return {
    name: 'Earthshaker',
    duration: END,
    markers: { windUpEnd: SLAM, releaseEnd: MOMENT },
    poseKeys: [
      { time: 0, ease: 'linear', ...idle('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot') },
      { time: RAISED, ease: 'easeOut', rightHand: up.rightHand, leftHand: dual ? mirror(up.rightHand) : up.leftHand, torso: { twist: dual ? 0 : up.torso.twist, lean: r3(up.torso.lean - 3) }, hip: { x: 0, y: 0.92, z: -0.05 } },
      { time: SLAM, ease: 'easeInOut', rightHand: raised, leftHand: offUp, torso: { twist: dual ? 0 : up.torso.twist, lean: r3(up.torso.lean - 7) }, hip: { x: 0, y: 0.945, z: -0.07 } },
      { time: MOMENT, ease: 'easeIn', path: 'arc', rightHand: down, leftHand: offDown, ...bent },
      { time: HELD, ease: 'easeOut', rightHand: down, leftHand: offDown, torso: { twist: -6, lean: 38 }, hip: { x: 0, y: 0.66, z: 0.1 } },
      { time: END, ease: 'easeInOut', ...idle('rightHand', 'leftHand', 'torso', 'hip') },
    ],
  };
}

/** The Flèche's beats (s): coiled, off (`windUpEnd`), at the end of the dash (`releaseEnd`), back at the guard. */
const COILED = 0.4;
const OFF = 0.55;
const ARRIVED = 0.9;
const RISEN = 1.55;

/** The Flèche of a Weapon that has `thrust`, whose point is driven out over the first `DRIVE` seconds of the dash. */
const DRIVE = 0.08;
function fleche(thrust) {
  const at = (time, channel) => thrust.poseKeys.filter((k) => k[channel] !== undefined && k[channel] !== 'idle').reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a))[channel];
  const pose = (time) => ({ rightHand: at(time, 'rightHand'), leftHand: at(time, 'leftHand') });
  const { windUpEnd, releaseEnd } = thrust.markers;
  const [cocked, out] = [pose(windUpEnd), pose(releaseEnd)];
  const { twist: back } = at(windUpEnd, 'torso');
  const { twist: fore } = at(releaseEnd, 'torso');
  const down = (hands) => Object.fromEntries(Object.entries(hands).map(([k, hand]) => [k, lift(hand, -0.07, 0)]));
  return {
    name: 'Fleche',
    duration: RISEN,
    markers: { windUpEnd: OFF, releaseEnd: ARRIVED },
    poseKeys: [
      { time: 0, ease: 'linear', ...idle('rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot') },
      { time: COILED, ease: 'easeOut', ...down(cocked), torso: { twist: back, lean: 12 }, hip: { x: 0, y: 0.75, z: -0.08 } },
      { time: OFF, ease: 'linear', ...down(cocked), torso: { twist: back, lean: 16 }, hip: { x: 0, y: 0.73, z: -0.09 } },
      { time: OFF + DRIVE, ease: 'easeOut', ...out, torso: { twist: fore, lean: 28 }, hip: { x: 0, y: 0.8, z: 0.16 } },
      { time: ARRIVED, ease: 'linear', ...out, torso: { twist: fore, lean: 30 }, hip: { x: 0, y: 0.8, z: 0.18 } },
      { time: 1.15, ease: 'easeOut', ...down(out), torso: { twist: fore, lean: 24 }, hip: { x: 0, y: 0.76, z: 0.14 } },
      { time: RISEN, ease: 'easeInOut', ...idle('rightHand', 'leftHand', 'torso', 'hip') },
    ],
  };
}

const write = (path, motion) => writeFileSync(resolve(DATA, 'motions', path), `${JSON.stringify(motion, null, 2)}\n`);
const DEFAULT = 'arming-sword';
const put = (path, motion) => {
  write(path, motion);
  console.log(path);
};
for (const file of readdirSync(resolve(DATA, 'weapons'))) {
  const stem = file.replace('.json', '');
  const weapon = read(`weapons/${file}`);
  if (weapon.shield) continue;
  const has = (name) => existsSync(resolve(DATA, `motions/${stem}/${name}.json`));
  const own = weapon.look !== 'rapier' && has('overhead');
  const shake = (from) => earthshaker(read(from), weapon.length, weapon.look, weapon.grip === 'dual');
  // The defaults (which the Dagger and the Sword and Shield build on) come from the default Attacks, at the default Weapon's length;
  // the Arming Sword's own casts from its own Attacks, as every other Weapon's do.
  if (stem === DEFAULT) {
    put('earthshaker.json', shake('motions/overhead.json'));
    put('fleche.json', fleche(read('motions/thrust.json')));
  }
  if (own || stem !== DEFAULT) put(`${stem}/earthshaker.json`, shake(own ? `motions/${stem}/overhead.json` : 'motions/overhead.json'));
  if (has('thrust')) put(`${stem}/fleche.json`, fleche(read(`motions/${stem}/thrust.json`)));
}
