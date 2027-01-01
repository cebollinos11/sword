/**
 * Two-handed choreography, turned into Motion override files by gen.mjs (see there). Fighter-local: x right, y up, z forward.
 *
 * A Weapon lists `motions` (written whole: its guard, Attacks and Blocks, each its own), `patches` (a default Motion with only its hands
 * replaced, keyed by the times of its Pose Keys that set them) and `copies` (another Weapon's override written as it is, by Motion name).
 *
 * A Pose Key of `motions`: t (s), ease, path, idle (channels linked to the guard), and
 *   rear: the off (rear) hand, or c: grip centre, midway between the hands
 *   aim: [yaw, pitch, roll] of the Weapon, hands to tip: yaw + to the right, pitch + up (past 90: over the head and down behind it), roll
 *        -90 for an edge leading to the left (a cut from the right), 90 to the right, 0 down. These are the Euler angles the game blends one by
 *        one, so neighbouring Pose Keys (and the guard, which every other Motion blends with) keep to nearby numbers
 *   torso: [twist, lean]    hip: [x, y, z]    lf / rf: foot plants [x, z]    hipTurn: degrees
 * One of `patches` gives `c` and, for `aim`, d: Weapon direction (any length), e: where the edge should face ('guard': as on guard).
 *
 * The long Weapons' butts reach 0.35 m behind the off hand, so the shaft cannot point straight where the chest faces: the butt would be in the
 * belly. It lies across the chest, held out before it, or the butt passes beside a flank. A Wind-up holds it low and out to the side its cut
 * comes from (within about 30 degrees of level, so no side swing reads as an Overhead), and the torso leads every swing round.
 */
const FEET = { lf: [-0.12, 0.12], rf: [0.14, -0.12] };
/** What a special's last Pose Key gives back to the guard. */
const HELD = ['rightHand', 'leftHand', 'torso', 'hip'];
const ALL = ['rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot'];

/** A breathing guard: `key` on guard, sinking by `sink` and back. */
const guard = ({ rear, c, hip, ...key }, sink = 0.018) => {
  const down = (p) => p && [p[0], p[1] - sink, p[2]];
  return {
    name: 'Idle', duration: 2, loop: true,
    keys: [{ t: 0, rear, c, hip, ...key, ...FEET }, { t: 1, rear: down(rear), c: down(c), aim: key.aim, hip: down(hip) }, { t: 2, rear, c, aim: key.aim, hip }],
  };
};

/**
 * What the hips and lead foot do under an Attack (docs/plans/animation-polish.md, Stage 7): coil by `coil` degrees with the torso, come
 * through before it, and step in and back.
 */
const body = (coil, { end = 1.1, step = 0.35, through = -0.65, by = 0.5 } = {}) => [
  { t: 0, ease: 'linear', idle: ALL, hipTurn: 0 },
  { t: 0.05, ease: 'linear', lf: [-0.13, step] },
  { t: 0.25, ease: 'easeOut', hipTurn: coil },
  { t: 0.35, ease: 'linear', hipTurn: coil },
  { t: by, ease: by < 0.5 ? 'easeOut' : 'easeInOut', hipTurn: coil * through },
  { t: 0.67, ease: 'easeOut', hipTurn: coil * through * 1.35 },
  { t: end - 0.38, ease: 'linear', lf: [-0.13, step] },
  { t: end - 0.28, ease: 'linear', idle: ['leftFoot'] },
  { t: end - 0.14, hipTurn: 0 },
  { t: end - 0.12, idle: ['hip'] },
  { t: end - 0.05, idle: ['torso'] },
  { t: end, idle: ['rightHand', 'leftHand'] },
];
const SWING = { duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 } };
const THRUST = { duration: 1, markers: { windUpEnd: 0.35, releaseEnd: 0.45 } };
/** A Thrust's hips come square fast and stay there: they drive the point out, and the torso follows. */
const DRIVE = { through: 0.2, by: 0.45 };
const attack = (name, coil, keys, options) => ({ name, ...(name === 'Thrust' ? THRUST : SWING), keys: [...keys, ...body(coil, { end: name === 'Thrust' ? 1 : 1.1, ...options })].sort((a, b) => a.t - b.t) });

/** A Block: up past where it guards by a couple of centimetres, the hips dipping under it, then settled on `rest` (blockSettle.test.ts). */
const block = (direction, rest, lift = [0, 0.012, 0.028]) => {
  const past = (p) => p && p.map((v, i) => v + lift[i]);
  const hip = rest.hip ?? [0, 0.865, -0.025];
  return {
    name: `Block${direction}`, duration: 0.35,
    keys: [
      { t: 0, ease: 'linear', idle: ALL },
      { t: 0.15, ease: 'easeOut', ...rest, rear: past(rest.rear), c: past(rest.c), torso: [rest.torso[0] * 1.15, rest.torso[1] + 2], hip: [hip[0], hip[1] - 0.022, hip[2] - 0.012] },
      { t: 0.35, ease: 'easeInOut', ...rest, hip },
    ],
  };
};

// The Longsword: a swordsman's. The hilt at the right hip, the point at the opponent's face (the plough); cuts that swing wide round
// from either shoulder with the arms opening into them, a wrath cut from behind the head, and a Thrust drawn back to the right hip.
const longsword = {
  motions: [
    guard({ c: [0.12, 1.08, 0.35], aim: [-10, 38, 0], torso: [14, 3], hip: [0, 0.9, 0] }),
    attack('Overhead', 20, [
      { t: 0.35, ease: 'easeOut', c: [0.13, 1.7, 0.03], aim: [-12, 148, 0], torso: [45, -8], hip: [0, 0.93, -0.03] },
      { t: 0.57, ease: 'easeIn', path: 'arc', c: [-0.02, 1.3, 0.48], aim: [4, -4, 4], torso: [-22, 12], hip: [0, 0.87, 0.06] },
      { t: 0.6, ease: 'linear', path: 'arc', c: [-0.1, 1.06, 0.42], aim: [12, -32, 8], torso: [-36, 18], hip: [0, 0.85, 0.08] },
      { t: 0.7, ease: 'easeOut', path: 'arc', c: [-0.15, 1.0, 0.38], aim: [14, -48, 9], torso: [-34, 22], hip: [0, 0.835, 0.08] },
    ]),
    attack('Right', 24, [
      { t: 0.35, ease: 'easeOut', c: [0.33, 1.46, 0.02], aim: [122, 35, -90], torso: [42, -5], hip: [0.03, 0.92, -0.03] },
      { t: 0.48, ease: 'easeIn', path: 'arc', c: [0.12, 1.36, 0.46], aim: [8, 4, -90], torso: [0, 9], hip: [0, 0.9, 0.03] },
      { t: 0.6, ease: 'linear', path: 'arc', c: [-0.22, 1.28, 0.38], aim: [-80, 0, -90], torso: [-38, 12], hip: [-0.02, 0.88, 0.05] },
      { t: 0.72, ease: 'easeOut', path: 'arc', c: [-0.3, 1.18, 0.24], aim: [-104, -6, -80], torso: [-50, 15], hip: [-0.03, 0.85, 0.04] },
      { t: 0.9, c: [-0.06, 1.1, 0.36], aim: [-50, 25, -40], torso: [-18, 9] },
    ]),
    attack('Left', -24, [
      { t: 0.16, ease: 'easeIn', c: [-0.12, 1.24, 0.34], aim: [-58, 42, 50], torso: [-28, 0] },
      { t: 0.35, ease: 'easeOut', c: [-0.3, 1.38, 0.12], aim: [-128, 20, 90], torso: [-56, -4], hip: [-0.03, 0.92, -0.03] },
      { t: 0.47, ease: 'easeIn', path: 'arc', c: [-0.02, 1.36, 0.46], aim: [-10, 5, 90], torso: [12, 9], hip: [0, 0.9, 0.03] },
      { t: 0.6, ease: 'linear', path: 'arc', c: [0.32, 1.27, 0.33], aim: [74, 0, 90], torso: [34, 11], hip: [0.02, 0.88, 0.05] },
      { t: 0.72, ease: 'easeOut', path: 'arc', c: [0.38, 1.18, 0.22], aim: [96, -5, 80], torso: [42, 14], hip: [0.03, 0.85, 0.04] },
    ]),
    attack('Thrust', 20, [
      { t: 0.35, ease: 'easeOut', rear: [0.298, 1.175, -0.218], aim: [-1.6, 12.6, -90], torso: [52.6, -10], hip: [0, 0.86, -0.13] },
      { t: 0.43, ease: 'easeOut', rear: [0.013, 1.386, 0.767], aim: [-1.4, -0.5, -90], torso: [-13.5, 16.6], hip: [0, 0.83, 0.2] },
      { t: 0.74, rear: [0.065, 1.112, 0.374], aim: [-3, 22.1, -40], torso: [15.1, 13.4] },
    ], { ...DRIVE }),
  ],
};

// The Halberd: a soldier's. Low and bladed behind the couched shaft, the butt at the left hip and the head at the opponent; hews levered
// about the rear hand with the whole back in them, and a long low lunge.
const halberd = {
  motions: [
    guard({ rear: [-0.23, 0.99, 0.13], aim: [14, 34, 0], torso: [-28, 9], hip: [0, 0.865, 0.02] }),
    attack('Overhead', 20, [
      { t: 0.14, ease: 'easeIn', rear: [-0.2, 1.16, 0.34], aim: [4, 76, 0], torso: [-6, 2] },
      { t: 0.35, ease: 'easeOut', rear: [-0.1, 1.34, 0.33], aim: [-35, 122, 0], torso: [32, -8], hip: [0, 0.93, -0.04] },
      { t: 0.49, ease: 'easeIn', rear: [-0.18, 1.3, 0.34], aim: [-14, 72, 0] },
      { t: 0.57, ease: 'linear', path: 'arc', rear: [-0.15, 1.24, 0.24], aim: [10, -16, 0], torso: [-28, 10], hip: [0, 0.88, 0.06] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.16, 1.12, 0.28], aim: [11, -30, 0], torso: [-34, 20], hip: [0, 0.83, 0.1] },
      { t: 0.7, ease: 'easeOut', path: 'arc', rear: [-0.17, 1.12, 0.26], aim: [12, -38, 0], torso: [-36, 23], hip: [0, 0.82, 0.1] },
      { t: 0.9, rear: [-0.24, 1.05, 0.18], aim: [12, 8, 0], torso: [-32, 15] },
    ]),
    attack('Right', 24, [
      { t: 0.35, ease: 'easeOut', rear: [0.0, 1.2, 0.35], aim: [128, 26, -90], torso: [46, -5], hip: [0.03, 0.9, -0.04] },
      { t: 0.49, ease: 'easeIn', path: 'arc', rear: [-0.24, 1.22, 0.1], aim: [-8, 8, -90], torso: [-34, 9], hip: [0, 0.88, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.1, 1.22, 0.16], aim: [-30, -14, -90], torso: [-62, 14], hip: [-0.02, 0.85, 0.08] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.09, 1.2, 0.14], aim: [-38, -22, -80], torso: [-68, 16], hip: [-0.02, 0.84, 0.08] },
      { t: 0.9, rear: [-0.2, 1.1, 0.16], aim: [-8, 12, -40], torso: [-44, 12] },
    ]),
    attack('Left', -24, [
      { t: 0.17, ease: 'easeIn', rear: [-0.378, 1.071, 0.317], aim: [-35, 64, 45], torso: [-52.5, 18] },
      { t: 0.35, ease: 'easeOut', rear: [-0.1, 1.29, 0.34], aim: [-118, 22, 90], torso: [-42, 12], hip: [-0.03, 0.9, -0.04] },
      { t: 0.42, torso: [-58, 0] },
      { t: 0.44, ease: 'easeIn', rear: [-0.03, 1.65, 0.27], aim: [-84, -4, 90] },
      { t: 0.48, ease: 'linear', path: 'arc', rear: [-0.53, 1.02, 0.17], aim: [23, 15, 90], torso: [-63, 9.7], hip: [0, 0.88, 0.05] },
      { t: 0.54, ease: 'linear', path: 'arc', rear: [-0.32, 1.28, 0.2], aim: [45, 34, 90], torso: [-4, 12.7] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.19, 1.1, 0.26], aim: [89, 4, 90], torso: [21, 14.6], hip: [0.02, 0.85, 0.06] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.067, 1.106, 0.364], aim: [97.9, -10.3, 80], torso: [44, 15.2], hip: [0.03, 0.84, 0.05] },
    ]),
    attack('Thrust', -20, [
      { t: 0.35, ease: 'easeOut', rear: [-0.43, 1.141, -0.579], aim: [12.6, 6.3, -30], torso: [-66.7, -2.4], hip: [0, 0.85, -0.13] },
      { t: 0.43, ease: 'easeOut', rear: [-0.216, 1.272, 0.429], aim: [6.4, 6.5, -30], torso: [-62.6, 9.8], hip: [0, 0.81, 0.22] },
    ], { ...DRIVE, step: 0.45 }),
    // Its own special, the Hook and Fling: couched and driven out as the Thrust is, drawn in, and the catch heaved up on the shaft and over the head.
    {
      name: 'HookReach', duration: 1.4, markers: { windUpEnd: 0.67, releaseEnd: 0.8 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.1, ease: 'easeOut', rear: [0, 1.2, 0.35], aim: [100, 30, -60], torso: [35, -4], hip: [0, 0.9, -0.04] },
        { t: 0.2, ease: 'linear', rear: [0, 1.2, 0.35], aim: [102, 30, -60], torso: [38, -5], hip: [0, 0.89, -0.05] },
        { t: 0.5, ease: 'easeOut', rear: [-0.28, 1.16, 0], aim: [8, 8, -90], torso: [-54, -3], hip: [0, 0.88, -0.06] },
        { t: 0.6, rear: [-0.29, 1.17, -0.03], aim: [8, 10, -90], torso: [-57, -5], hip: [0, 0.88, -0.08] },
        { t: 0.7, ease: 'easeIn', rear: [-0.2, 1.2, 0.46], aim: [6, 0, -90], torso: [-42, 22], hip: [0, 0.84, 0.2] },
        { t: 0.82, ease: 'easeOut', rear: [-0.2, 1.2, 0.44], aim: [6, -3, -90], torso: [-42, 23], hip: [0, 0.82, 0.2] },
        { t: 1.05, ease: 'easeOut', rear: [-0.24, 1.1, 0.24], aim: [10, -8, -70], torso: [-44, 20], hip: [0, 0.8, 0.12] },
        { t: 1.4, idle: HELD },
      ],
    },
    {
      name: 'HookLift', duration: 0.5,
      keys: [
        { t: 0, ease: 'linear', rear: [-0.2, 1.2, 0.46], aim: [6, 0, -90], torso: [-42, 22], hip: [0, 0.84, 0.18], lf: [-0.13, 0.24], rf: [0.13, -0.2] },
        { t: 0.18, ease: 'easeIn', rear: [-0.25, 1.08, 0.04], aim: [8, 2, -90], torso: [-50, 10], hip: [0, 0.76, -0.04] },
        { t: 0.36, rear: [-0.2, 1.08, 0.3], aim: [8, 46, -90], torso: [-26, -2], hip: [0, 0.88, -0.02] },
        { t: 0.5, ease: 'easeIn', rear: [-0.1, 1.2, 0.34], aim: [6, 76, -90], torso: [0, -8], hip: [0, 0.94, 0] },
      ],
    },
    {
      name: 'HookThrow', duration: 0.85, markers: { releaseEnd: 0.26 },
      keys: [
        { t: 0, ease: 'linear', rear: [-0.1, 1.2, 0.34], aim: [6, 76, -90], torso: [0, -8], hip: [0, 0.94, 0], lf: [-0.13, 0.24], rf: [0.13, -0.2] },
        { t: 0.14, ease: 'linear', rear: [-0.06, 1.42, 0.38], aim: [2, 112, -90], torso: [6, -13], hip: [0, 0.95, 0.04] },
        { t: 0.26, ease: 'linear', rear: [-0.02, 1.56, 0.34], aim: [0, 148, -90], torso: [12, -17], hip: [0, 0.93, 0.08] },
        { t: 0.4, ease: 'easeOut', rear: [0, 1.58, 0.33], aim: [0, 160, -90], torso: [14, -15], hip: [0, 0.92, 0.06] },
        { t: 0.52, rear: [-0.02, 1.54, 0.34], aim: [2, 150, -80], torso: [12, -11], hip: [0, 0.92, 0.03] },
        { t: 0.85, idle: HELD },
      ],
    },
    block('Overhead', { rear: [-0.24, 1.72, 0.24], aim: [84, 4, 0], torso: [0, 2], hip: [0, 0.855, -0.02] }),
    block('Right', { rear: [0.05, 1.02, 0.4], aim: [70, 64, 90], torso: [26, 3], hip: [0, 0.85, -0.03] }),
    block('Left', { rear: [-0.28, 1.0, 0.3], aim: [-14, 74, -90], torso: [-34, 3], hip: [0, 0.85, -0.03] }),
    block('Thrust', { rear: [-0.2, 1.06, 0.37], aim: [52, 40, 0], torso: [-4, 7], hip: [0, 0.85, -0.03] }),
  ],
};

// The Sledge Hammer: a labourer's. Shouldered: the head resting behind the right shoulder, the handle across the chest. It is dropped
// right down the back and brought over into a deep squat, and swung flat like an axe at a tree, the whole weight going with it.
const hammer = {
  motions: [
    guard({ rear: [0.03, 1.06, 0.34], aim: [118, 50, 0], torso: [16, 2], hip: [0, 0.895, 0] }, 0.022),
    attack('Overhead', 22, [
      { t: 0.17, ease: 'easeIn', rear: [-0.04, 1.3, 0.38], aim: [45, 92, 0], torso: [20, -3] },
      { t: 0.35, ease: 'easeOut', rear: [0.0, 1.66, 0.3], aim: [-20, 176, 0], torso: [28, -14], hip: [0, 0.94, -0.07] },
      { t: 0.57, ease: 'easeIn', path: 'arc', rear: [-0.22, 1.24, 0.2], aim: [4, -4, 0], torso: [-30, 8], hip: [0, 0.88, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.2, 1.06, 0.3], aim: [8, -36, 0], torso: [-30, 28], hip: [0, 0.76, 0.1] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.2, 1.02, 0.28], aim: [9, -44, 0], torso: [-32, 32], hip: [0, 0.73, 0.1] },
      { t: 0.92, rear: [-0.14, 1.05, 0.38], aim: [60, 32, 0], torso: [-4, 14] },
    ]),
    attack('Right', 26, [
      { t: 0.35, ease: 'easeOut', rear: [0.1, 1.24, 0.34], aim: [146, 22, -90], torso: [56, -4], hip: [0.05, 0.88, -0.06] },
      { t: 0.49, ease: 'easeIn', path: 'arc', rear: [-0.29, 1.25, 0.09], aim: [-7, 8, -90], torso: [-32, 8], hip: [0.01, 0.86, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.19, 1.12, 0.1], aim: [-29, -5, -90], torso: [-66, 12], hip: [-0.04, 0.82, 0.09] },
      { t: 0.74, ease: 'easeOut', path: 'arc', rear: [-0.15, 1.18, 0.12], aim: [-38, -6, -80], torso: [-72, 13], hip: [-0.05, 0.81, 0.08] },
      { t: 0.84, rear: [-0.16, 1.2, 0.26], aim: [-6, 28, -60], torso: [-44, 10] },
      { t: 0.95, rear: [-0.1, 1.14, 0.36], aim: [50, 52, -30], torso: [-12, 7] },
    ]),
    attack('Left', -26, [
      { t: 0.18, ease: 'easeIn', rear: [-0.141, 1.243, 0.389], aim: [-25.9, 50.2, 45], torso: [-39, 18] },
      { t: 0.35, ease: 'easeOut', rear: [-0.095, 1.31, 0.25], aim: [-117, 26, 90], torso: [-40.8, 0.2], hip: [-0.05, 0.88, -0.06] },
      { t: 0.42, torso: [-58, 0] },
      { t: 0.44, ease: 'easeIn', rear: [-0.37, 1.27, 0.41], aim: [-127, 54, 90] },
      { t: 0.48, ease: 'linear', path: 'arc', rear: [-0.41, 1.11, 0.18], aim: [17, 13, 90], torso: [-56, 3.1], hip: [-0.01, 0.86, 0.05] },
      { t: 0.54, ease: 'linear', path: 'arc', rear: [-0.2, 1.22, 0.39], aim: [53, 31, 90], torso: [-24, 10.4] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.11, 1.09, 0.32], aim: [124, 14, 90], torso: [20, 12], hip: [0.04, 0.82, 0.07] },
      { t: 0.74, ease: 'easeOut', path: 'arc', rear: [0.02, 1.14, 0.36], aim: [112, 4, 70], torso: [56, 12], hip: [0.05, 0.81, 0.05] },
    ]),
    // The Thrust: the head driven straight out like a ram.
    attack('Thrust', -20, [
      { t: 0.17, ease: 'easeIn', rear: [-0.267, 1.161, 0.107], aim: [-12.9, 5.5, 0], torso: [-52.1, 17.4] },
      { t: 0.35, ease: 'easeOut', rear: [-0.317, 1.185, -0.551], aim: [8.9, 8.9, 0], torso: [-64.1, 7.8], hip: [0, 0.85, -0.13] },
      { t: 0.43, ease: 'easeOut', rear: [-0.164, 1.243, 0.418], aim: [13.8, 5.5, 0], torso: [-55.9, 3.2], hip: [0, 0.82, 0.2] },
      { t: 0.78, rear: [-0.14, 1.12, 0.38], aim: [56, 32, 0], torso: [-12, 9] },
    ], { ...DRIVE }),
    // Its own special: the Overhead taken up higher on the toes, hung there, and slammed into the ground before the knees.
    {
      name: 'Earthshaker', duration: 1.3, markers: { windUpEnd: 0.55, releaseEnd: 0.7 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.18, ease: 'easeIn', rear: [-0.04, 1.3, 0.38], aim: [45, 92, 0], torso: [20, -3] },
        { t: 0.42, ease: 'easeOut', rear: [0, 1.66, 0.3], aim: [-10, 160, 0], torso: [24, -11], hip: [0, 0.92, -0.05] },
        { t: 0.55, rear: [0, 1.7, 0.28], aim: [-12, 172, 0], torso: [24, -15], hip: [0, 0.945, -0.07] },
        { t: 0.7, ease: 'easeIn', path: 'arc', rear: [-0.33, 0.85, 0.28], aim: [14, -41, 0], torso: [-30, 40], hip: [0, 0.68, 0.1] },
        { t: 0.92, ease: 'easeOut', rear: [-0.33, 0.84, 0.28], aim: [14, -41, 0], torso: [-30, 42], hip: [0, 0.66, 0.1] },
        { t: 1.12, rear: [-0.1, 1.05, 0.4], aim: [60, 32, 0], torso: [-2, 15] },
        { t: 1.3, idle: HELD },
      ],
    },
    block('Overhead', { rear: [-0.22, 1.7, 0.27], aim: [88, 2, 0], torso: [0, 2], hip: [0, 0.86, -0.02] }),
    block('Right', { rear: [0.1, 1.02, 0.4], aim: [72, 66, 90], torso: [28, 3] }),
    block('Left', { rear: [-0.26, 1.02, 0.32], aim: [-12, 76, -90], torso: [-34, 3] }),
    block('Thrust', { rear: [-0.2, 1.08, 0.38], aim: [68, 34, 0], torso: [0, 7] }),
  ],
};

// The Quarterstaff: a monk's. Upright and square behind the staff held slantwise across the body, tip high; the staff wheels flat and wide
// round him at chest height, comes straight down from overhead, and is driven level from the hip.
const quarterstaff = {
  motions: [
    guard({ rear: [-0.23, 1.0, 0.34], aim: [72, 48, 0], torso: [-4, 1], hip: [0, 0.91, 0] }, 0.015),
    attack('Overhead', 20, [
      { t: 0.14, ease: 'easeIn', rear: [-0.2, 1.16, 0.34], aim: [30, 76, 0], torso: [-6, 2] },
      { t: 0.35, ease: 'easeOut', rear: [-0.06, 1.5, 0.34], aim: [-22, 138, 0], torso: [26, -7], hip: [0, 0.94, -0.03] },
      { t: 0.57, ease: 'easeIn', path: 'arc', rear: [-0.22, 1.24, 0.2], aim: [4, -4, 0], torso: [-30, 7], hip: [0, 0.9, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.22, 1.16, 0.26], aim: [8, -22, 0], torso: [-36, 14], hip: [0, 0.87, 0.08] },
      { t: 0.7, ease: 'easeOut', path: 'arc', rear: [-0.22, 1.14, 0.25], aim: [10, -28, 0], torso: [-36, 16], hip: [0, 0.86, 0.08] },
    ]),
    attack('Right', 22, [
      { t: 0.35, ease: 'easeOut', rear: [-0.02, 1.26, 0.38], aim: [122, 6, -90], torso: [44, -2], hip: [0.02, 0.92, -0.03] },
      { t: 0.49, ease: 'easeIn', path: 'arc', rear: [-0.21, 1.2, 0.14], aim: [2, 14, -90], torso: [-23, 6], hip: [0, 0.9, 0.04] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.06, 1.15, 0.26], aim: [-16, 7, -90], torso: [-52, 8], hip: [-0.02, 0.89, 0.06] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.1, 1.2, 0.17], aim: [-34, 8, -80], torso: [-64, 8], hip: [-0.02, 0.88, 0.05] },
      { t: 0.9, rear: [-0.2, 1.08, 0.28], aim: [22, 40, -40], torso: [-26, 4] },
    ]),
    attack('Left', -22, [
      { t: 0.17, ease: 'easeIn', rear: [-0.303, 1.115, 0.327], aim: [-41.1, 52.3, 45], torso: [-58.8, 18] },
      { t: 0.35, ease: 'easeOut', rear: [-0.079, 1.313, 0.343], aim: [-119.3, 18.9, 90], torso: [-37.7, 14], hip: [-0.02, 0.92, -0.03] },
      { t: 0.42, torso: [-58, 0] },
      { t: 0.44, ease: 'easeIn', rear: [0.03, 1.61, 0.21], aim: [-71, -2, 90] },
      { t: 0.48, ease: 'linear', path: 'arc', rear: [-0.45, 1.13, 0.26], aim: [7, 7, 90], torso: [-72, 9.7], hip: [0, 0.9, 0.04] },
      { t: 0.54, ease: 'linear', path: 'arc', rear: [-0.36, 1.3, 0.22], aim: [45, 40, 90], torso: [3, 12.7] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.13, 1.11, 0.18], aim: [87, 5, 90], torso: [19, 14.6], hip: [0.02, 0.89, 0.05] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.06, 1.16, 0.38], aim: [100, 6, 80], torso: [44, 8], hip: [0.02, 0.88, 0.04] },
    ]),
    attack('Thrust', -20, [
      { t: 0.17, ease: 'easeIn', rear: [-0.392, 1.109, -0.475], aim: [21.1, 3.4, 0], torso: [-28.8, -5.2] },
      { t: 0.35, ease: 'easeOut', rear: [-0.41, 1.067, -0.568], aim: [14.9, 8.3, 0], torso: [-54.3, 6.4], hip: [0, 0.87, -0.13] },
      { t: 0.43, ease: 'easeOut', rear: [-0.191, 1.235, 0.44], aim: [5.2, 7.7, 0], torso: [-77.4, 2.7], hip: [0, 0.86, 0.19] },
      { t: 0.78, rear: [-0.221, 1.082, 0.279], aim: [41.9, 26, 0], torso: [-11.8, 12.8] },
    ], { ...DRIVE }),
    block('Overhead', { rear: [-0.23, 1.78, 0.25], aim: [90, -3, 0], torso: [0, 1], hip: [0, 0.885, -0.02] }),
    block('Right', { rear: [0.14, 0.99, 0.41], aim: [62, 76, 90], torso: [26, 2], hip: [0, 0.88, -0.025] }),
    block('Left', { rear: [-0.27, 1.0, 0.34], aim: [10, 80, -90], torso: [-26, 2], hip: [0, 0.88, -0.025] }),
    block('Thrust', { rear: [-0.23, 1.14, 0.4], aim: [80, 24, 0], torso: [2, 4], hip: [0, 0.88, -0.025] }),
  ],
};

// The Flail: a headsman's. The handle upright before the right shoulder, the ball hanging from it; every Wind-up goes up over the head,
// where the ball wheels clear (a held one spins: `spinUp`), and comes down and round wide, fast through the middle. No Thrust (it Attacks
// Overhead instead). The ball is at chest height through a side swing's Release: low enough to hit and high enough for a Crouch to duck.
const flail = {
  motions: [
    guard({ rear: [-0.04, 0.98, 0.36], aim: [48, 66, 0], torso: [6, 4], hip: [0, 0.885, 0] }),
    attack('Overhead', 20, [
      { t: 0.35, ease: 'easeOut', rear: [-0.02, 1.58, 0.32], aim: [-24, 150, 0], torso: [30, -10], hip: [0, 0.94, -0.04] },
      { t: 0.57, ease: 'easeIn', path: 'arc', rear: [-0.22, 1.24, 0.2], aim: [4, -14, 0], torso: [-32, 8], hip: [0, 0.89, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.2, 1.14, 0.27], aim: [8, -28, 0], torso: [-34, 20], hip: [0, 0.83, 0.09] },
      { t: 0.7, ease: 'easeOut', path: 'arc', rear: [-0.2, 1.12, 0.26], aim: [9, -36, 0], torso: [-36, 23], hip: [0, 0.82, 0.09] },
    ]),
    attack('Right', 24, [
      { t: 0.35, ease: 'easeOut', rear: [0.02, 1.46, 0.34], aim: [132, 38, -90], torso: [44, -7], hip: [0.03, 0.92, -0.04] },
      { t: 0.49, ease: 'easeIn', path: 'arc', rear: [-0.24, 1.17, 0.1], aim: [-12, 1, -90], torso: [-38, 8], hip: [0, 0.89, 0.05] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.08, 1.24, 0.18], aim: [-30, -8, -90], torso: [-62, 13], hip: [-0.02, 0.86, 0.07] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.07, 1.2, 0.16], aim: [-40, -12, -80], torso: [-68, 15], hip: [-0.02, 0.85, 0.07] },
      { t: 0.9, rear: [-0.14, 1.08, 0.32], aim: [10, 40, -40], torso: [-26, 8] },
    ]),
    attack('Left', -24, [
      { t: 0.17, ease: 'easeIn', rear: [-0.143, 1.086, 0.314], aim: [-58.7, 34.6, 45], torso: [-47.7, 18] },
      { t: 0.35, ease: 'easeOut', rear: [0.006, 1.415, 0.288], aim: [-112, 24.1, 90], torso: [-39.5, -0.3], hip: [-0.03, 0.92, -0.04] },
      { t: 0.42, torso: [-58, 0] },
      { t: 0.44, ease: 'easeIn', rear: [-0.27, 1.09, 0.37], aim: [-62, 51, 90] },
      { t: 0.48, ease: 'linear', path: 'arc', rear: [-0.21, 1.25, 0.27], aim: [11, 7, 90], torso: [-60, 12.8], hip: [0, 0.89, 0.05] },
      { t: 0.54, ease: 'linear', path: 'arc', rear: [-0.28, 1.29, 0.35], aim: [46, 18, 90], torso: [-11, 10.4] },
      { t: 0.6, ease: 'linear', path: 'arc', rear: [-0.16, 1.05, 0.29], aim: [81, 7, 90], torso: [21, 12], hip: [0.02, 0.86, 0.06] },
      { t: 0.72, ease: 'easeOut', path: 'arc', rear: [-0.02, 1.16, 0.36], aim: [102, -6, 80], torso: [46, 14], hip: [0.03, 0.85, 0.05] },
    ]),
    block('Overhead', { rear: [-0.23, 1.74, 0.25], aim: [88, 3, 0], torso: [0, 2], hip: [0, 0.865, -0.02] }),
    block('Right', { rear: [0.08, 1.0, 0.41], aim: [66, 70, 90], torso: [26, 3], hip: [0, 0.86, -0.025] }),
    block('Left', { rear: [-0.27, 1.0, 0.32], aim: [0, 78, -90], torso: [-30, 3], hip: [0, 0.86, -0.025] }),
    block('Thrust', { rear: [-0.2, 1.06, 0.38], aim: [60, 46, 0], torso: [0, 6], hip: [0, 0.86, -0.025] }),
  ],
};

export const CHOREO = { Longsword: longsword, Halberd: halberd, 'Sledge Hammer': hammer, Flail: flail, Quarterstaff: quarterstaff };

// Reactions: the default Motions with both hands kept on the Weapon. `fwd` pushes the grip forward for a longer Weapon.
const reactions = (fwd = 0, up = 0) => [
  { name: 'Stagger', hands: { 0.12: { c: [0.2, 1.3 + up, 0.12 + fwd], d: [0.2, 0.9, 0.3], e: [0, 0, 1] } } },
  { name: 'StaggerLeft', hands: {
    0.12: { c: [0.28, 1.22 + up, 0.1 + fwd], d: [0.55, 0.75, 0.35], e: [1, 0, 0] },
    0.26: { c: [0.22, 1.16 + up, 0.18 + fwd], d: [0.4, 0.75, 0.5], e: [1, 0, 0] },
  } },
  { name: 'StaggerRight', hands: {
    0.12: { c: [-0.05, 1.2 + up, 0.22 + fwd], d: [-0.5, 0.75, 0.4], e: [-1, 0, 0] },
    0.26: { c: [0.0, 1.14 + up, 0.26 + fwd], d: [-0.35, 0.75, 0.55], e: [-1, 0, 0] },
  } },
  { name: 'StaggerOverhead', hands: { 0.12: { c: [0.08, 0.98 + up, 0.32 + fwd], d: [0.1, 0.15, 1] } } },
  { name: 'StaggerThrust', hands: { 0.12: { c: [0.06, 0.95 + up, 0.26 + fwd], d: [0.1, -0.05, 1] } } },
  { name: 'Recoil', hands: { 0.07: { c: [0.16, 1.26 + up, 0.18 + fwd], d: [0.25, 0.85, 0.35], e: [0, 0, 1] } } },
  { name: 'Kick', hands: {
    0.24: { c: [0.06, 1.16 + up, 0.26 + fwd], d: [-0.05, 0.75, 0.65] },
    0.36: { c: [0.09, 1.16 + up, 0.2 + fwd], d: [-0.05, 0.85, 0.5] },
    0.64: { c: [0.06, 1.12 + up, 0.26 + fwd], d: [-0.05, 0.72, 0.68] },
  } },
  { name: 'Stomp', hands: {
    0.27: { c: [0.07, 1.28 + up, 0.24 + fwd], d: [0.1, 0.85, 0.5] },
    0.44: { c: [0.06, 1.12 + up, 0.42 + fwd], d: [-0.05, 0.8, 0.6] },
    0.55: { c: [0.06, 1.1 + up, 0.42 + fwd], d: [-0.05, 0.78, 0.62] },
  } },
];
/**
 * A long grip turned far about the hands swings its butt into the body, so the Sledge Hammer and the long-shafted Weapons stay
 * nearer their guard's angle (the Idle they play) when knocked about: each reaction's Weapon direction taken `k` of the way
 * back toward the guard's (`towardGuard`, worked out by gen.mjs).
 */
const towardGuard = (patches, k) => {
  for (const p of patches) for (const h of Object.values(p.hands)) h.towardGuard = k;
  return patches;
};
// The long shafts (Halberd, Flail, Quarterstaff) kick with the shaft held up across the body, clear of the rising knee.
const longReactions = () => {
  const patches = towardGuard(reactions(0.08), 0.5);
  Object.assign(patches.find((p) => p.name === 'Kick').hands, {
    0.24: { c: [0.06, 1.22, 0.36], d: [0.5, 0.6, 0.62] },
    0.36: { c: [0.06, 1.2, 0.32], d: [0.5, 0.65, 0.57] },
    0.64: { c: [0.06, 1.15, 0.38], d: [0.5, 0.58, 0.64] },
  });
  Object.assign(patches.find((p) => p.name === 'Stomp').hands, {
    0.27: { c: [0.06, 1.28, 0.34], d: [0.5, 0.7, 0.55] },
    0.44: { c: [0.06, 1.14, 0.5], d: [0.5, 0.6, 0.62] },
    0.55: { c: [0.06, 1.12, 0.5], d: [0.5, 0.58, 0.64] },
  });
  return patches;
};
longsword.patches = reactions();
hammer.patches = towardGuard(reactions(0.04, 0.08), 0.5);
halberd.patches = longReactions();

/**
 * The Jump: the default Fall and hard Land throw the sword hand out wide for balance, which with a long two-handed grip
 * puts the off hand's grip behind the body (the off forearm through the chest). Instead both hands stay on the Weapon,
 * lifted in front of the chest in the air and lowered in front of the knees on a hard Landing, its edge as on guard so
 * it does not roll on the way in and out. `fwd` and `up` push the grip forward and up for a longer Weapon.
 */
const jumps = (fwd = 0, up = 0) => [
  { name: 'Fall', hands: { 0.3: { c: [0.08, 1.0 + up, 0.36 + fwd], d: [0.5, 0.8, 0.3], e: 'guard' } } },
  { name: 'Land', hands: {
    0: { c: [0.07, 0.94 + up, 0.36 + fwd], d: [0.5, 0.75, 0.4], e: 'guard' },
    0.15: { c: [0.07, 0.76 + up, 0.46 + fwd], d: [0.5, 0.65, 0.55], e: 'guard' },
    0.45: { c: [0.07, 0.8 + up, 0.44 + fwd], d: [0.5, 0.68, 0.52], e: 'guard' },
  } },
];

/**
 * The Cartwheel: the body turns sideways in the plane it faces across, so a Weapon held upright would sweep through the ground. Both hands
 * level it ahead instead, out of that plane, for the middle of the turn. `fwd` pushes the grip forward for a longer Weapon.
 */
const cartwheels = (fwd = 0) => {
  const level = { c: [0.06, 1.12, 0.42 + fwd], d: [0.35, 0.3, 0.9], e: 'guard' };
  return ['CartwheelLeft', 'CartwheelRight'].map((name) => ({ name, hands: { 0.12: level, 0.38: level } }));
};

/**
 * A Knockdown and the Get-up from it: both hands keep the Weapon across the front of the body, pointing up and to the right
 * along it (so, lying on the back, it rests along the chest rather than being driven through it). A Get-up starts where
 * a Knockdown ends.
 */
const downs = (fwd = 0) => {
  const lying = { c: [0.08, 1.05, 0.26 + fwd], d: [0.5, 0.8, 0.3], e: 'guard' };
  const crouched = { c: [0.08, 0.92, 0.45 + fwd], d: [0.45, 0.7, 0.55], e: 'guard' };
  const knockdown = { 0.12: { c: [0.08, 1.1, 0.38 + fwd], d: [0.45, 0.75, 0.5], e: 'guard' }, 0.3: crouched, 0.45: { ...lying, c: [0.08, 1.08, 0.28 + fwd] }, 0.6: lying };
  const getUp = { 0: lying, 0.3: crouched, 0.55: { c: [0.08, 0.95, 0.45 + fwd], d: [0.5, 0.7, 0.5], e: 'guard' } };
  // Against a wall the Fighter slumps down it to sit: the Weapon is laid across the lap, out over the right knee, its butt
  // beside the left hip.
  const sitting = { c: [0.1, 0.5, 0.35 + fwd], d: [0.75, 0.45, 0.5], e: 'guard' };
  const knockdownWall = { 0.12: knockdown[0.12], 0.3: { c: [0.08, 0.7, 0.42 + fwd], d: [0.45, 0.6, 0.65], e: 'guard' }, 0.45: sitting, 0.6: sitting };
  const getUpWall = { 0: sitting, 0.3: { c: [0.08, 0.75, 0.5 + fwd], d: [0.45, 0.6, 0.65], e: 'guard' }, 0.55: getUp[0.55] };
  return [
    { name: 'Knockdown', hands: knockdown }, { name: 'KnockdownWall', hands: knockdownWall },
    { name: 'GetUp', hands: getUp, from: 'Knockdown' }, { name: 'GetUpWall', hands: getUpWall, from: 'KnockdownWall' },
  ];
};

/**
 * The Whirlwind's wind-up to the Left: both hands first lift the Weapon upright in front of the turning chest, then lay it
 * back over the left side, rather than the sword hand sweeping low past the hip with the off hand reaching across the
 * belly for the grip (and a long shaft swinging through the body on the way). It ends on the default's own last Pose Key
 * (the Weapon held back over the left side), so the Spin starts where it always did.
 */
const whirlwind = (lift = false) => [
  { name: 'WhirlwindHoldLeft', hands: {
    // A guard held well forward (the Flail's) lifts the Weapon upright before taking it back.
    0.21: lift ? { c: [-0.18, 1.12, 0.28], d: [-0.1, 0.95, 0.2], e: 'guard' } : { c: [-0.22, 1.12, 0.18], d: [-0.3, 0.85, -0.4], e: 'guard' },
    0.5: 'default',
  } },
  // To the Right likewise: up past the right shoulder, then back.
  { name: 'WhirlwindHoldRight', hands: {
    0.24: lift ? { c: [0.14, 1.2, 0.3], d: [0.35, 0.9, 0.1], e: 'guard' } : { c: [0.26, 1.2, 0.2], d: [0.5, 0.8, -0.2], e: 'guard' },
    0.5: 'default',
  } },
];

/**
 * The tumbles: a Backflip with the Weapon held out before the tucked chest; a Recovery Roll over the back with it level across the shins,
 * along the axis the body turns about, and one to the side with it hugged along the body (both start lying, as a Knockdown ends).
 */
const tumbles = (fwd = 0) => {
  const lying = { c: [0.08, 1.05, 0.26 + fwd], d: [0.5, 0.8, 0.3], e: 'guard' };
  const hugged = { c: [0.03, 1.1, 0.28 + fwd], d: [0.35, 0.9, 0.2], e: 'guard' };
  const tucked = { c: [0.08, 0.5, 0.6 + fwd], d: [0.9, 0.25, 0.2], e: 'guard' };
  const rising = { c: [0.08, 0.85, 0.48 + fwd], d: [0.5, 0.7, 0.5], e: 'guard' };
  const side = { 0: lying, 0.1: hugged, 0.2: hugged, 0.3: hugged, 0.4: hugged, 0.6: rising };
  return [
    { name: 'Backflip', hands: { 0.1: { c: [0.08, 1.2, 0.2 + fwd], d: [0.5, 0.75, 0.3], e: 'guard' }, 0.3: { c: [0.08, 0.9, 0.52 + fwd], d: [0.6, 0.6, 0.5], e: 'guard' }, 0.5: { c: [0.08, 0.95, 0.5 + fwd], d: [0.6, 0.6, 0.5], e: 'guard' }, 0.65: 'idle' } },
    { name: 'RecoveryRollBack', hands: { 0: lying, 0.14: { c: [0.08, 0.72, 0.38 + fwd], d: [0.8, 0.5, 0.3], e: 'guard' }, 0.27: tucked, 0.38: tucked, 0.5: tucked, 0.64: { ...tucked, c: [0.08, 0.58, 0.58 + fwd] }, 0.85: rising }, from: 'Knockdown' },
    { name: 'RecoveryRollLeft', hands: side, from: 'Knockdown' }, { name: 'RecoveryRollRight', hands: side, from: 'Knockdown' },
  ];
};

longsword.patches.push(...jumps(), ...cartwheels(), ...downs(), ...whirlwind(), ...tumbles());
hammer.patches.push(...jumps(0.02, 0.04), ...cartwheels(0.02), ...downs(0.02), ...whirlwind(true), ...tumbles(0.02));
halberd.patches.push(...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind(true), ...tumbles(0.06));
// On the back as the Halberd is (the same slot, offset and rotation), so its Sheathe and Draw too; and, with no Thrust to make one from, its Flèche.
flail.copies = { DrawBack: 'Halberd', SheatheBack: 'Halberd', Fleche: 'Halberd' };
flail.patches = [...longReactions(), ...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind(true), ...tumbles(0.06)];
quarterstaff.patches = [...longReactions(), ...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind(true), ...tumbles(0.06)];

