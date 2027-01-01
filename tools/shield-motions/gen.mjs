/**
 * Generates the Sword and Shield's Motion overrides (data/motions/sword-and-shield/) from the Arming Sword's Motions (its own, or the defaults) and its guard
 * (docs/plans/sword-and-shield.md):
 *
 *   node tools/shield-motions/gen.mjs
 *
 * The shield hand is written in the torso's frame (the shield keys below): a place relative to the pelvis as the spine stands at the
 * guard, turned and leaned with the spine of whatever the Motion does. A default Motion's off hand is placed for an empty hand (flung
 * back for balance, braced on the thigh, tucked to the chest) and with a shield strapped to it would drive the shield into the body; and a
 * hand fixed in the Fighter's frame, as the first version had it, is run through by the chest whenever the torso leans or twists into a
 * swing. So every Motion a shield-bearer plays with the shield on its arm gets its off hand replaced by the shield keys, carried by the torso,
 * sampled every `STEP` seconds into Pose Keys of their own (the other channels and their keys are kept as they are).
 *
 * - Idle: the Arming Sword's Idle, the shield across the chest (`GUARD`), breathing with the pelvis.
 * - Overhead, Left, Right, Thrust: the Arming Sword's, the shield kept up in front through the wind-up and drawn aside on the release so the sword
 *   arm cuts past it, not through it (`ATTACK_SHIELD`).
 * - BlockOverhead, BlockLeft, BlockRight, BlockThrust: one pose for all four (a shield Blocks every Direction, so its Block shows none): the
 *   shield raised over the chest and chin, the sword drawn back beside it, upright and clear of the shield's rim (`BLOCK_*`).
 * - Every other Motion played with the shield on the arm (Kick, Stomp, the Rear Stab, Recoil, the Staggers, Jumps and falls, Knockdowns and rolls, the
 *   Whirlwind): the shield held at the guard in the torso's frame, out further over the knees as the body crouches over (`HELD`), with a
 *   few Motions given keys of their own (`CARRY_SHIELD`). DrawHip and SheatheHip carry it only on the side of their `swap` the shield is
 *   on the arm (it hangs on the back otherwise).
 *
 * The places were found by measuring, Tick by Tick, how far the shield's disc (`shieldFrame`) stays from the blade, the sword arm and the
 * body's Hit Zone capsules: every Motion here keeps it clear of them (src/sim/shieldMotions.test.ts).
 *   The two casts' and the holds' (tools/cast-motions/gen.mjs and tools/hold-motions/gen.mjs write their defaults first) are among them.
 * - Not overridden: Throw (a shield-bearer cannot Throw), what a Holder does in a Suplex (its shield is on its back, as its hands are bare), the Back-slot Draw and Sheathe (the sword hangs at the hip) and the Sheathed
 *   Motions (the shield is on the back).
 *
 * It overwrites those files: change this script and re-run rather than editing them by hand (or in the Editor).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const motions = (path) => resolve(ROOT, 'data/motions', path);
const read = (path) => JSON.parse(readFileSync(motions(path), 'utf8'));
/** A Motion as the Arming Sword plays it: its own, or the default. */
const sword = (file) => read(existsSync(motions(`arming-sword/${file}.json`)) ? `arming-sword/${file}.json` : `${file}.json`);
const OUT = 'sword-and-shield';
/** Seconds between the generated shield keys: fine enough that the shield never strays from the torso between them. */
const STEP = 1 / 30;

const v = (x, y, z) => ({ x, y, z });
const r3 = (n) => Math.round(n * 1000) / 1000;

/** Where the off hand holds the shield on guard: in front of the left of the chest, the forearm across the body (Fighter frame, at the guard). */
const GUARD = v(-0.08, 1.11, 0.3);
/** Where it holds it with the body crouched over (a landing, a stagger forward), out over the knees; and the lean (degrees) it goes from GUARD to it over. */
const CROUCHED = v(-0.22, 1.18, 0.42);
const HUNCH = [4, 26];
/** A shield key that holds the shield as `held` does: at the guard, or out over the knees as far as the body is crouched over. */
const HELD = 'held';
/** Where it holds it raised in a Block: higher, out in front and a little to the left, the face covering the chest and the chin. */
const RAISED = v(0.02, 1.32, 0.36);
/**
 * The sword hand in a Block: tucked in behind the shield near the centre line, the blade upright behind its right half. Held out to the
 * right instead, the blade is in a Left blow's path before the shield is, and the blow lands on the sword (block.test.ts).
 */
const BLOCK_SWORD = { position: v(0.1, 1.18, 0.15), rotation: v(-58, -48, 20) };

/** The body in a Block, braced behind the shield, and how far past it all goes as the shield comes up (over the Block's own time) before it settles. */
const BRACED = { torso: { twist: 0, lean: 2.5 }, hip: v(0, 0.905, -0.025) };
const OVERSHOT = { sword: { position: v(0.1, 1.185, 0.155), rotation: v(-60, -48, 20) }, shield: v(0.02, 1.335, 0.385), torso: { twist: 0, lean: 4.5 }, hip: v(0, 0.885, -0.04) };

/** The sword hand partway into a Block: drawn straight back from the guard first, so the blade is out of the rising shield's way. */
const BLOCK_DRAWN = { time: 0.05, position: v(0.2, 1.04, 0.1) };

/** The sword hand through a FanThrow, `[time, place]`: drawn back out of the way before the turning body brings the shield across, and forward again behind it. */
const FAN_SWORD = [[0.1, v(0.27, 1.05, 0.12)], [0.42, v(0.29, 1.05, 0.08)], [1.217, v(0.29, 1.05, 0.08)]];

/**
 * The shield's keys for each Attack, `[time, place]`, place in the torso's frame (as `GUARD`), eased in and out between keys. Each keeps the
 * shield in front where it can and draws it aside, to the left, wherever the sword arm crosses the chest, so the arm and the blade pass it
 * rather than through it. Times are the Motion's own (authored) seconds; the Weapon's tempo plays them faster or slower.
 */
const ATTACK_SHIELD = {
  // Sword raised high, then brought straight down the middle: the shield lifts to cover the opened chest, then swings out left.
  Overhead: [[0, GUARD], [0.35, v(-0.08, 1.16, 0.32)], [0.5, v(-0.18, 1.12, 0.3)], [0.6, v(-0.23, 1.13, 0.28)], [0.72, v(-0.23, 1.13, 0.28)], [1.1, GUARD]],
  // Sword wound up over the left shoulder, cut across to the right: the shield swings out wide and low on the left, a counterweight clear of
  // the sword arm crossing the chest, and whips back in front as the sword sweeps past it to the right.
  Left: [[0, GUARD], [0.055, v(-0.2, 1.1, 0.32)], [0.075, v(-0.36, 0.98, 0.35)], [0.35, v(-0.44, 0.98, 0.37)], [0.4, v(-0.45, 1.01, 0.39)], [0.42, v(-0.47, 1.06, 0.42)], [0.45, v(-0.42, 1.09, 0.44)], [0.467, v(-0.28, 1.24, 0.32)], [0.49, v(-0.17, 1.24, 0.38)], [0.53, v(-0.12, 1.21, 0.37)], [0.6, v(-0.06, 1.2, 0.33)], [0.72, v(-0.05, 1.18, 0.31)], [1.1, GUARD]],
  // Sword drawn back on the right, cut across to the left: the shield leads with the left shoulder, then opens out left and down like a door.
  Right: [[0, GUARD], [0.35, v(-0.06, 1.12, 0.32)], [0.48, v(-0.16, 1.07, 0.3)], [0.5, v(-0.18, 1.08, 0.3)], [0.517, v(-0.32, 0.96, 0.34)], [0.55, v(-0.38, 0.96, 0.31)], [0.65, v(-0.5, 1.0, 0.28)], [0.72, v(-0.56, 1.02, 0.25)], [0.86, v(-0.54, 1.0, 0.26)], [0.92, v(-0.48, 0.98, 0.28)], [0.97, v(-0.38, 0.97, 0.33)], [0.99, v(-0.24, 1.12, 0.28)], [1.1, GUARD]],
  // Sword cocked back at the ribs, driven straight ahead: the shield slips left of the blade as it levels, then steps further aside so the
  // arm drives past its rim.
  Thrust: [[0, GUARD], [0.063, v(-0.251, 1.15, 0.333)], [0.35, v(-0.154, 1.158, 0.298)], [0.45, v(-0.23, 1.13, 0.28)], [0.57, v(-0.24, 1.14, 0.28)], [1, GUARD]],
};

/** Motions whose carried shield is bent from the guard: `[time, place]` in the torso's frame. Any other carried Motion holds it as `HELD`. */
const CARRY_SHIELD = {
  // Thrown down: the knees come up as the body lies back, so the shield stays out over them until the Fighter is up again.
  Knockdown: [[0, HELD], [0.3, HELD], [0.36, CROUCHED]],
  KnockdownWall: [[0, HELD], [0.2, CROUCHED]],
  GetUp: [[0, CROUCHED], [0.3, HELD]],
  GetUpWall: [[0, CROUCHED], [0.18, CROUCHED], [0.3, HELD]],
  RecoveryRollLeft: [[0, CROUCHED], [0.3, HELD]],
  RecoveryRollBack: [[0, CROUCHED], [0.3, HELD]],
  RecoveryRollRight: [[0, CROUCHED], [0.3, HELD]],
  // Coiling for a Whirlwind to the Left, the sword wound round behind the left hip: the shield rides up out of its way, then swings
  // out low on the left as the sword comes round under it; spinning, it is held out low in front, below the sword arm.
  WhirlwindHoldLeft: [[0, GUARD], [0.04, v(-0.15, 1.15, 0.25)], [0.1, v(-0.2, 1.18, 0.22)], [0.25, v(-0.3, 1.26, 0.2)], [0.29, v(-0.38, 1.3, 0.18)], [0.317, v(-0.5, 1.27, 0.18)], [0.35, v(-0.58, 1.22, 0.21)], [0.367, v(-0.57, 1.06, 0.27)], [0.4, v(-0.52, 0.99, 0.28)]],
  WhirlwindSpinLeft: [[0, v(-0.26, 0.96, 0.38)]],
  // Stabbing back at an enemy behind (a Rear Stab): held up higher against the chest as the body turns and crouches over it.
  RearStab: [[0, GUARD], [0.32, v(-0.12, 1.15, 0.33)], [0.43, v(-0.17, 1.33, 0.36)], [0.6, v(-0.17, 1.33, 0.36)], [1.05, GUARD]],
  // Reaching across to the hip to draw or sheathe: the shield lifts and comes out a little over the sword arm.
  DrawHip: [[0, v(-0.14, 1.16, 0.34)], [0.5, v(-0.14, 1.16, 0.34)], [0.62, HELD]],
  SheatheHip: [[0, HELD], [0.12, v(-0.14, 1.16, 0.34)]],
  // Airborne, the legs gathering up under the body: the shield lifts a little off the knees.
  Fall: [[0, GUARD], [0.3, v(-0.13, 1.14, 0.32)]],
  // In a Bind it is held out to the left, clear of the sword arm that is dragged round across the chest.
  BindWrench: [[0, v(-0.2, 1.16, 0.32)], [0.15, v(-0.22, 1.14, 0.32)], [0.3, v(-0.32, 1.17, 0.31)], [0.65, v(-0.32, 1.17, 0.31)]],
  BindCaught: [[0, v(-0.2, 1.16, 0.32)], [0.15, v(-0.22, 1.14, 0.32)], [0.4, v(-0.32, 1.17, 0.31)], [0.45, v(-0.32, 1.17, 0.31)]],
  // Slamming the sword into the ground (an Earthshaker): lifted over the opened chest as the sword goes up, then swung out left as it comes down.
  Earthshaker: [[0, GUARD], [0.42, v(-0.08, 1.16, 0.32)], [0.55, v(-0.1, 1.16, 0.32)], [0.64, v(-0.24, 1.13, 0.3)], [0.7, v(-0.3, 1.16, 0.34)], [0.92, v(-0.3, 1.16, 0.34)], [1.3, GUARD]],
  // Flinging a Royal Flush from the hand behind the shield: drawn in across the chest, then the whole shield arm swings open to the left, three times.
  FanThrow: [[0, GUARD], [0.08, v(-0.14, 1.13, 0.28)], [0.34, v(-0.20, 1.11, 0.28)], [0.45, v(-0.31, 1.22, 0.36)], [0.52, v(-0.36, 1.23, 0.3)], [0.723, v(-0.22, 1.13, 0.28)], [0.833, v(-0.31, 1.22, 0.36)], [0.903, v(-0.36, 1.23, 0.3)], [1.107, v(-0.22, 1.13, 0.28)], [1.217, v(-0.31, 1.22, 0.36)], [1.327, v(-0.38, 1.24, 0.26)], [1.717, GUARD]],
  // Running someone through (a Flèche): the shield leads as the sword is cocked, then steps aside left so the arm drives past its rim, as in a Thrust.
  Fleche: [[0, GUARD], [0.045, v(-0.157, 1.093, 0.254)], [0.4, v(-0.146, 1.145, 0.326)], [0.55, v(-0.146, 1.145, 0.326)], [0.63, v(-0.24, 1.13, 0.28)], [1.15, v(-0.24, 1.14, 0.28)], [1.55, GUARD]],
  // Hooking and flinging: out to the left of the sword arm, which works before the chest and then over the head.
  HookReach: [[0, GUARD], [0.1, v(-0.3, 1.16, 0.32)], [1.1, v(-0.3, 1.16, 0.32)], [1.4, GUARD]],
  HookLift: [[0, v(-0.3, 1.16, 0.32)]],
  HookThrow: [[0, v(-0.3, 1.16, 0.32)], [0.6, v(-0.3, 1.16, 0.32)], [0.85, GUARD]],
  // Leaning back on the kick: the shield comes up and out to the left, off the raised thigh.
  Kick: [[0, GUARD], [0.1, v(-0.2, 1.2, 0.27)], [0.2, v(-0.29, 1.27, 0.27)], [0.33, v(-0.3, 1.28, 0.27)], [0.55, v(-0.28, 1.27, 0.26)], [0.7, v(-0.26, 1.24, 0.28)], [0.82, v(-0.16, 1.15, 0.29)], [1, GUARD]],
  // The knee comes higher still on a Stomp, and the body hunches over the foot as it comes down.
  Stomp: [[0, GUARD], [0.1, v(-0.2, 1.2, 0.27)], [0.2, v(-0.29, 1.27, 0.27)], [0.36, v(-0.3, 1.28, 0.27)], [0.46, v(-0.28, 1.24, 0.32)], [0.6, v(-0.28, 1.24, 0.32)], [0.8, v(-0.2, 1.2, 0.29)], [1.05, GUARD]],
};

const ATTACKS = { Overhead: 'overhead', Left: 'left', Right: 'right', Thrust: 'thrust' };
const BLOCKS = { BlockOverhead: 'blockoverhead', BlockLeft: 'blockleft', BlockRight: 'blockright', BlockThrust: 'blockthrust' };
/** Motions carried whole. */
const CARRIED = {
  BindWrench: 'bindwrench', BindCaught: 'bindcaught',
  Earthshaker: 'earthshaker', Fleche: 'fleche',
  HookReach: 'hookreach', HookLift: 'hooklift', HookThrow: 'hookthrow', HookHeldLift: 'hookheldlift', HookHeldThrow: 'hookheldthrow',
  HurlHeldLift: 'hurlheldlift', HurlHeldCarry: 'hurlheldcarry', HurlHeldThrow: 'hurlheldthrow',
  SuplexHeldLift: 'suplexheldlift', SuplexHeldCarry: 'suplexheldcarry', SuplexHeldThrow: 'suplexheldthrow',
  Kick: 'kick', Stomp: 'stomp', Recoil: 'recoil', Stagger: 'stagger', StaggerLeft: 'staggerleft', StaggerRight: 'staggerright', StaggerOverhead: 'staggeroverhead',
  StaggerThrust: 'staggerthrust', Fall: 'fall', Land: 'land', LandSoft: 'landsoft', Backflip: 'backflip', BackflipLand: 'backflipland',
  CartwheelLeft: 'cartwheelleft', CartwheelRight: 'cartwheelright', CartwheelLand: 'cartwheelland',
  Knockdown: 'knockdown', KnockdownWall: 'knockdownwall', GetUp: 'getup', GetUpWall: 'getupwall', RecoveryRollLeft: 'recoveryrollleft',
  RecoveryRollRight: 'recoveryrollright', RecoveryRollBack: 'recoveryrollback', WhirlwindHoldLeft: 'whirlwindholdleft', WhirlwindHoldRight: 'whirlwindholdright',
  WhirlwindSpinLeft: 'whirlwindspinleft', WhirlwindSpinRight: 'whirlwindspinright', WhirlwindLowLeft: 'whirlwindlowleft', WhirlwindLowRight: 'whirlwindlowright',
  // The Rear Stab (the Arming Sword's, written by tools/rear-stab-motions/gen.mjs first) drives the sword back past the right hip: the shield stays up in front, carried round with the torso's twist.
  RearStab: 'rearstab',
};

const write = (file, motion) => writeFileSync(motions(`${OUT}/${file}.json`), `${JSON.stringify(motion, null, 2)}\n`);
mkdirSync(motions(OUT), { recursive: true });

// --- The guard and the spine, as src/sim/motion.ts samples them and src/sim/skeleton.ts turns the spine ---

const idle = read('arming-sword/idle.json');
const guard = idle.poseKeys[0];
/** The pelvis the guard stands on: the torso's frame is measured from it. */
const GUARD_HIP = guard.hip;

const EASE = {
  linear: (u) => u,
  easeIn: (u) => u * u,
  easeOut: (u) => 1 - (1 - u) * (1 - u),
  easeInOut: (u) => u * u * (3 - 2 * u),
  step: (u) => (u < 1 ? 0 : 1),
};
const lerp = (a, b, t) => a + (b - a) * t;
const LERP = {
  torso: (a, b, t) => ({ twist: lerp(a.twist, b.twist, t), lean: lerp(a.lean, b.lean, t) }),
  hip: (a, b, t) => v(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t)),
};
const REST = { torso: { twist: 0, lean: 0 }, hip: v(0, 0.95, 0) };

/** The torso or hip channel of `keys` at `time`, as `sampleChannel` gives it. */
function channel(keys, name, time) {
  let prev;
  let prevTime = 0;
  for (const k of keys) {
    const value = k[name] === 'idle' ? guard[name] : k[name];
    if (value === undefined) continue;
    if (k.time >= time) {
      if (prev === undefined || k.time === prevTime) return value;
      return LERP[name](prev, value, EASE[k.ease]((time - prevTime) / (k.time - prevTime)));
    }
    prev = value;
    prevTime = k.time;
  }
  return prev ?? REST[name];
}

/** `p` (torso frame, as `GUARD`) where the spine of `keys` at `time` puts it, in the Fighter's frame. */
function carried(keys, time, p) {
  const { twist, lean } = channel(keys, 'torso', time);
  const hip = channel(keys, 'hip', time);
  const [x, y, z] = [p.x - GUARD_HIP.x, p.y - GUARD_HIP.y, p.z - GUARD_HIP.z];
  const [cl, sl, ct, st] = [Math.cos((lean * Math.PI) / 180), Math.sin((lean * Math.PI) / 180), Math.cos((twist * Math.PI) / 180), Math.sin((twist * Math.PI) / 180)];
  const y1 = y * cl - z * sl;
  const z1 = y * sl + z * cl;
  return v(r3(hip.x + x * ct + z1 * st), r3(hip.y + y1), r3(hip.z - x * st + z1 * ct));
}

/**
 * Where a Motion with no shield keys of its own holds the shield, for the spine's `lean` (degrees forward): at the guard upright, and
 * out further and to the left as the body crouches over (`CROUCHED` from `HUNCH` on), so the knees coming up do not meet it.
 */
function held(lean) {
  const u = EASE.easeInOut(Math.min(Math.max((lean - HUNCH[0]) / (HUNCH[1] - HUNCH[0]), 0), 1));
  return v(lerp(GUARD.x, CROUCHED.x, u), lerp(GUARD.y, CROUCHED.y, u), lerp(GUARD.z, CROUCHED.z, u));
}

/** The shield keys `track` at `time` (a `HELD` key: `held` for the spine's `lean` then), eased in and out between keys. */
function shieldAt(track, time, lean) {
  const at = (p) => (p === HELD ? held(lean) : p);
  if (time <= track[0][0]) return at(track[0][1]);
  for (let i = 1; i < track.length; i++) {
    const [t1, b] = track[i];
    if (time <= t1) {
      const [t0, a] = track[i - 1];
      const u = EASE.easeInOut((time - t0) / (t1 - t0));
      const [pa, pb] = [at(a), at(b)];
      return v(lerp(pa.x, pb.x, u), lerp(pa.y, pb.y, u), lerp(pa.z, pb.z, u));
    }
  }
  return at(track.at(-1)[1]);
}

/**
 * `motion` with its off hand replaced by the shield keys `track` carried by its torso, from `from` to `to` seconds (the rest keeps the
 * Motion's own off hand): its own keys lose their off hand there, and off-hand-only keys every `STEP` seconds hold the shield.
 */
function carry(motion, track = undefined, from = 0, to = motion.duration) {
  const own = motion.poseKeys.map((k) => {
    if (k.leftHand === undefined || k.time < from || k.time > to) return k;
    const { leftHand: _, ...rest } = k;
    return rest;
  });
  const n = Math.max(1, Math.round((to - from) / STEP));
  // Every STEP, and on each of the track's own keys: a quick change between two close keys is kept, not smoothed over.
  const grid = Array.from({ length: n + 1 }, (_, i) => r3(from + ((to - from) * i) / n));
  const times = [...new Set([...grid, ...(track ?? []).map(([t]) => t).filter((t) => t > from && t < to)])].sort((a, b) => a - b);
  const place = (time) => shieldAt(track ?? [[0, HELD]], time, channel(motion.poseKeys, 'torso', time).lean);
  const shield = times.map((time) => ({ time, ease: 'linear', leftHand: { position: carried(motion.poseKeys, time, place(time)) } }));
  // A stable sort: each shield key stays after any of the Motion's own keys at the same time.
  const poseKeys = [...own, ...shield].sort((a, b) => a.time - b.time);
  return { ...motion, poseKeys: poseKeys.filter((k) => Object.keys(k).length > 2) };
}

// --- The overrides ---

// Idle: carried too, so the shield rises and settles with the pelvis's breathing rather than hanging still while the body moves under it.
// Its first key keeps the off hand at GUARD exactly: every Motion's "idle" link reads the guard there.
const idleCarried = carry({ ...idle, poseKeys: idle.poseKeys.map(({ leftHand: _, ...k }) => k) });
idleCarried.poseKeys[0] = { ...idleCarried.poseKeys[0], leftHand: { position: GUARD } };
write('idle', { ...idleCarried, poseKeys: idleCarried.poseKeys.filter((k, i) => !(i > 0 && k.time === 0)) });

for (const [name, file] of Object.entries(ATTACKS)) write(file, carry(sword(file), ATTACK_SHIELD[name]));

const block = read('blockleft.json');
const [from, up, settled] = block.poseKeys;
for (const [name, file] of Object.entries(BLOCKS)) {
  write(file, {
    ...block,
    name,
    poseKeys: [
      from,
      { time: BLOCK_DRAWN.time, ease: 'easeOut', rightHand: { position: BLOCK_DRAWN.position, rotation: guard.rightHand.rotation } },
      { time: up.time, ease: up.ease, rightHand: OVERSHOT.sword, leftHand: { position: OVERSHOT.shield }, torso: OVERSHOT.torso, hip: OVERSHOT.hip },
      { time: settled.time, ease: settled.ease, rightHand: BLOCK_SWORD, leftHand: { position: RAISED }, torso: BRACED.torso, hip: BRACED.hip, leftFoot: 'idle', rightFoot: 'idle' },
    ],
  });
}

const fan = read('fanthrow.json');
const swordKeys = FAN_SWORD.map(([time, position]) => ({ time, ease: 'easeInOut', rightHand: { position, rotation: guard.rightHand.rotation } }));
const fanLast = fan.poseKeys.at(-1);
write('fanthrow', carry({ ...fan, poseKeys: [...fan.poseKeys.slice(0, -1), ...swordKeys, { ...fanLast, rightHand: 'idle' }].sort((a, b) => a.time - b.time) }, CARRY_SHIELD.FanThrow));

for (const [name, file] of Object.entries(CARRIED)) write(file, carry(sword(file), CARRY_SHIELD[name]));

// The Draw puts the shield on the arm at its swap, the Sheathe takes it off at its swap: carried on the arm's side of it.
const drawHip = read('drawhip.json');
write('drawhip', carry(drawHip, CARRY_SHIELD.DrawHip, drawHip.markers.swap, drawHip.duration));
const sheatheHip = read('sheathehip.json');
write('sheathehip', carry(sheatheHip, CARRY_SHIELD.SheatheHip, 0, sheatheHip.markers.swap));

console.log(`wrote data/motions/${OUT}/`);
