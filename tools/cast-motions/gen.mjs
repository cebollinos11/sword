/**
 * Generates the casts' Motions (docs/plans/specials.md, Stage 3; docs/plans/rapier.md): `Earthshaker` for every Weapon, from that Weapon's own Overhead, and
 * `Fleche`, from its own Thrust.
 *
 *   node tools/cast-motions/gen.mjs && node tools/shield-motions/gen.mjs
 *
 * A slam is an Overhead raised higher, held a moment and brought down until the Weapon's tip meets the ground, the body sinking after it. What is up and
 * what is down differs with every Weapon (its hands, its length), so each gets a file of its own, `data/motions/<Weapon>/earthshaker.json`, and the default is
 * made from the default Overhead at the sword's length (the Arming Sword's own from its own): the raised pose is the Overhead's at the end of its Wind-up, the slam's is worked out from the Weapon's `length`. Both Twin Swords come down.
 * The Sword and Shield's is written by tools/shield-motions/gen.mjs, from the Arming Sword's. `FanThrow` is one Motion for every Weapon, authored by hand (data/motions/fanthrow.json).
 *
 * A Flèche is a Thrust cocked for longer, the body coiled lower, let go into the dash and held out through it (its Release), then recovered from. A Weapon with no
 * Thrust Motion of its own plays the default, the sword's. The Rapier's Overhead is a high thrust, no swing to slam from, so its Earthshaker is the sword's.
 *
 * A two-handed Weapon's are then kept clear of the body it is swung by (tools/two-handed-motions/refine.mjs, which prints what it could not clear); one with an
 * Earthshaker choreographed there (the Sledge Hammer) has it written by that script instead.
 *
 * It overwrites those files: change this script and re-run rather than editing them by hand (or in the Editor).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHOREO } from '../two-handed-motions/choreo.mjs';
import { refine } from '../two-handed-motions/refine.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '../../data');
const read = (path) => JSON.parse(readFileSync(resolve(DATA, path), 'utf8'));
const r3 = (n) => Math.round(n * 1000) / 1000;
const r1 = (n) => Math.round(n * 10) / 10;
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

/** Both hands on a Weapon they hold `along` apart, the off hand at `rear`, pointing `yaw` to the right and `pitch` down. */
function held(rear, yaw, pitch, along) {
  const out = along * Math.cos(pitch * DEG);
  const hand = { x: r3(rear.x + out * Math.sin(yaw * DEG)), y: r3(rear.y - along * Math.sin(pitch * DEG)), z: r3(rear.z + out * Math.cos(yaw * DEG)) };
  return { rightHand: { position: hand, rotation: { x: r1(pitch), y: yaw, z: 0 } }, leftHand: { position: rear } };
}

/**
 * A two-handed Weapon's `slam`, made from its `overhead`: the chest turns away from the shaft as it comes down, so the butt passes beside the body, its rear hand
 * low before the left hip and its tip on the ground; on the way up it goes by the Overhead's own way, and it is drawn up off to the right on the way back to the guard.
 */
function twoHanded(slam, overhead, weapon) {
  const { along } = weapon.offHandGrip;
  const low = { x: -0.33, y: 0.85, z: 0.28 };
  const pitch = Math.asin((low.y - (TIP_CLEARANCE[weapon.look] ?? 0.02)) / (along + weapon.length)) / DEG;
  const down = held(low, 14, pitch, along);
  const way = overhead.poseKeys.find((k) => k.time > 0 && k.time < overhead.markers.windUpEnd && k.rightHand);
  const keys = slam.poseKeys.map((k) => (k.time === MOMENT || k.time === HELD ? { ...k, ...down, torso: { twist: -30, lean: k.torso.lean + 4 } } : k));
  if (way) keys.push({ time: 0.18, ease: 'easeIn', rightHand: way.rightHand, leftHand: way.leftHand, torso: way.torso });
  keys.push({ time: 1.12, ease: 'easeInOut', ...held({ x: -0.12, y: 1.05, z: 0.4 }, 40, -25, along), torso: { twist: -8, lean: 15 } });
  return { ...slam, poseKeys: keys.sort((a, b) => a.time - b.time) };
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
  /** A two-handed Weapon's `motion`, with its shaft and both arms out of the body. */
  const clear = (motion) => {
    if (!weapon.offHandGrip) return motion;
    const guard = read(has('idle') ? `motions/${stem}/idle.json` : 'motions/idle.json').poseKeys[0];
    return refine(`${stem}/${motion.name}`, motion, guard, { along: weapon.offHandGrip.along, length: weapon.length, gripLength: weapon.gripLength }, { fixed: (k) => motion.name === 'Earthshaker' && k.time === MOMENT });
  };
  const choreographed = CHOREO[weapon.name]?.motions.some((m) => m.name === 'Earthshaker');
  const own = weapon.look !== 'rapier' && has('overhead');
  const shake = (from) => {
    const slam = earthshaker(read(from), weapon.length, weapon.look, weapon.grip === 'dual');
    return weapon.offHandGrip ? twoHanded(slam, read(from), weapon) : slam;
  };
  // The defaults come from the default Attacks, at the default Weapon's length; the Arming Sword's own casts from its own Attacks, as
  // every other Weapon's do.
  if (stem === DEFAULT) {
    put('earthshaker.json', shake('motions/overhead.json'));
    put('fleche.json', fleche(read('motions/thrust.json')));
  }
  if ((own || stem !== DEFAULT) && !choreographed) put(`${stem}/earthshaker.json`, clear(shake(own ? `motions/${stem}/overhead.json` : 'motions/overhead.json')));
  if (has('thrust')) put(`${stem}/fleche.json`, clear(fleche(read(`motions/${stem}/thrust.json`))));
}
