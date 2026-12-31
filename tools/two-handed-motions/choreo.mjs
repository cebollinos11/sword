/**
 * Two-handed choreography, turned into Motion override files by gen.mjs (see there). Fighter-local: x right, y up, z forward.
 *
 * A Weapon lists `motions` (written whole), `patches` (a default Motion with only its hands replaced, keyed by the
 * times of its Pose Keys that set them) and `copies` (another Weapon's override written as it is, by Motion name). A Pose Key: t (s), ease, path, idle (channels linked to the guard), and
 *   c: grip centre, midway between the hands    d: Weapon direction, hands → tip (any length)
 *   rear: the off (rear) hand instead of c, for a Weapon levered about it
 *   e: where the edge should face (squared to the Weapon; default down)
 *   near: Euler components to stay near, e.g. { y: 150 } to bring a cut round the right rather than the left
 *   torso: [twist, lean]    hip: [x, y, z]    lf / rf: foot plants [x, z]
 */
const FEET = { lf: [-0.12, 0.12], rf: [0.14, -0.12] };
const ALL = ['rightHand', 'leftHand', 'torso', 'hip', 'leftFoot', 'rightFoot'];
const UPPER = ['rightHand', 'leftHand', 'torso', 'hip'];

const longsword = {
  motions: [
    {
      name: 'Idle', duration: 2, loop: true,
      keys: [
        { t: 0, c: [0.06, 1.04, 0.28], d: [-0.1, 0.55, 0.83], torso: [10, 2], hip: [0, 0.9, 0], ...FEET },
        { t: 1, c: [0.06, 1.025, 0.275], d: [-0.1, 0.53, 0.84], hip: [0, 0.885, 0] },
        { t: 2, c: [0.06, 1.04, 0.28], d: [-0.1, 0.55, 0.83], hip: [0, 0.9, 0] },
      ],
    },
    {
      name: 'Overhead', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.35, ease: 'easeOut', c: [0.03, 1.78, 0.02], d: [0, 0.5, -0.87], e: [0, 1, 0.5], torso: [5, -8], hip: [0, 0.92, -0.05] },
        { t: 0.48, ease: 'easeIn', path: 'arc', c: [0.03, 1.48, 0.48], d: [0, 0.1, 1], torso: [-3, 12], hip: [0, 0.88, 0.06] },
        { t: 0.6, ease: 'easeOut', path: 'arc', c: [0.02, 1.12, 0.5], d: [0, -0.55, 0.83], torso: [-5, 22], hip: [0, 0.84, 0.1] },
        { t: 0.75, ease: 'easeOut', path: 'arc', c: [0.0, 0.98, 0.38], d: [-0.25, -0.8, 0.5], torso: [-10, 24], hip: [0, 0.83, 0.08] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'Right', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.17, ease: 'easeIn', c: [0.16, 1.3, 0.26], d: [0.15, 0.95, 0.1], e: [0.6, 0, -0.8], torso: [25, 0] },
        { t: 0.35, ease: 'easeOut', c: [0.3, 1.5, -0.02], d: [0.35, 0.5, -0.8], e: [0.8, -0.3, 0.3], near: { x: -30, y: 150 }, torso: [40, -5], hip: [0.03, 0.91, -0.05] },
        { t: 0.42, ease: 'easeIn', path: 'arc', c: [0.28, 1.45, 0.22], d: [0.95, 0.15, 0.2], e: [0.3, 0, 1], torso: [25, 4], hip: [0.02, 0.9, 0] },
        { t: 0.5, ease: 'linear', path: 'arc', c: [0.1, 1.32, 0.45], d: [0, -0.1, 1], e: [-1, -0.2, 0], torso: [0, 10], hip: [0, 0.88, 0.06] },
        { t: 0.6, ease: 'easeOut', path: 'arc', c: [-0.12, 1.15, 0.42], d: [-0.85, -0.3, 0.45], e: [-0.4, -0.3, -0.9], torso: [-30, 14], hip: [-0.02, 0.86, 0.07] },
        { t: 0.75, ease: 'easeOut', path: 'arc', c: [-0.22, 1.0, 0.25], d: [-0.75, -0.45, -0.2], e: [-0.2, -0.3, -1], torso: [-40, 16], hip: [-0.03, 0.85, 0.05] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'Left', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.17, ease: 'easeIn', c: [-0.12, 1.32, 0.18], d: [-0.15, 0.95, 0.1], e: [-0.6, 0, -0.8], torso: [-25, 0] },
        { t: 0.35, ease: 'easeOut', c: [-0.24, 1.5, 0.0], d: [-0.35, 0.5, -0.8], e: [-0.8, -0.3, 0.3], near: { x: -30, y: -150 }, torso: [-40, -5], hip: [-0.03, 0.91, -0.05] },
        { t: 0.42, ease: 'easeIn', path: 'arc', c: [-0.2, 1.45, 0.25], d: [-0.95, 0.15, 0.2], e: [-0.3, 0, 1], torso: [-25, 4], hip: [-0.02, 0.9, 0] },
        { t: 0.5, ease: 'linear', path: 'arc', c: [0.0, 1.32, 0.45], d: [0.05, -0.1, 1], e: [1, -0.2, 0], torso: [0, 10], hip: [0, 0.88, 0.06] },
        { t: 0.6, ease: 'easeOut', path: 'arc', c: [0.2, 1.15, 0.42], d: [0.85, -0.3, 0.45], e: [0.4, -0.3, -0.9], torso: [30, 14], hip: [0.02, 0.86, 0.07] },
        { t: 0.75, ease: 'easeOut', path: 'arc', c: [0.28, 1.0, 0.22], d: [0.75, -0.45, -0.25], e: [0.2, -0.3, -1], torso: [40, 16], hip: [0.03, 0.85, 0.05] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'Thrust', duration: 1, markers: { windUpEnd: 0.35, releaseEnd: 0.45 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.35, ease: 'easeOut', c: [0.22, 1.25, 0.05], d: [-0.12, 0.08, 1], torso: [30, -6], hip: [0, 0.87, -0.06] },
        { t: 0.45, ease: 'easeIn', c: [0.06, 1.3, 0.7], d: [-0.03, 0, 1], torso: [-12, 14], hip: [0, 0.86, 0.18] },
        { t: 0.57, ease: 'easeOut', c: [0.05, 1.28, 0.74], d: [-0.03, -0.02, 1], torso: [-15, 18], hip: [0, 0.84, 0.2] },
        { t: 1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'BlockOverhead', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', c: [0.04, 1.72, 0.3], d: [1, 0.15, 0.12], e: [0, 1, 0], torso: [0, -5], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockRight', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', c: [0.26, 1.2, 0.35], d: [0.15, 0.95, 0.2], e: [1, 0, 0], torso: [20, 0], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockLeft', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', c: [-0.2, 1.2, 0.35], d: [-0.15, 0.95, 0.2], e: [-1, 0, 0], torso: [-20, 0], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockThrust', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', c: [0.05, 1.15, 0.4], d: [-0.35, 0.75, 0.55], e: [-1, 0, 0], torso: [5, 5], hip: [0, 0.88, 0] },
      ],
    },
  ],
};


// The Halberd: hands 0.6 m apart, the sword (front) hand nearer the head. The rear (off) hand stays near the belly as the
// pivot and the shaft levers about it; the body turns the front hand round.
const halberd = {
  motions: [
    {
      name: 'Idle', duration: 2, loop: true,
      keys: [
        // The rear hand rests at the front of the left hip; from there, in reach of the front hand, the shaft points
        // forward and a little right, the head at chest height.
        { t: 0, rear: [-0.18, 1.0, 0.16], d: [0.4, 0.35, 0.85], e: [0, -1, 0], torso: [-25, 8], hip: [0, 0.88, 0.04], ...FEET },
        { t: 1, rear: [-0.18, 0.99, 0.155], d: [0.4, 0.33, 0.86], hip: [0, 0.865, 0.04] },
        { t: 2, rear: [-0.18, 1.0, 0.16], d: [0.4, 0.35, 0.85], hip: [0, 0.88, 0.04] },
      ],
    },
    {
      name: 'Overhead', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        // Raised past the right side of the head, the rear hand at the front of the left chest, then chopped down the middle.
        { t: 0.35, ease: 'easeOut', rear: [-0.15, 1.15, 0.3], d: [0.45, 0.85, -0.3], e: [0, 1, 0.5], torso: [10, -8], hip: [0, 0.91, -0.04] },
        { t: 0.48, ease: 'easeIn', path: 'arc', rear: [-0.1, 1.1, 0.27], d: [0.2, 0.2, 0.96], torso: [-12, 15], hip: [0, 0.86, 0.08] },
        { t: 0.6, ease: 'easeOut', path: 'arc', rear: [-0.06, 1.15, 0.27], d: [0.05, -0.4, 0.92], torso: [-15, 22], hip: [0, 0.83, 0.1] },
        { t: 0.75, ease: 'easeOut', rear: [-0.04, 1.15, 0.25], d: [0, -0.55, 0.84], torso: [-18, 24], hip: [0, 0.82, 0.1] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      // From the right: the rear hand stays at the front of the left hip as the pivot; the front hand lifts the head over
      // the right shoulder, swings it out to the right and through the middle, finishing forward and low. (Swinging on round
      // to the left would cross the arms: the front hand cannot reach past the middle with the rear hand on the left.)
      name: 'Right', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.17, ease: 'easeIn', rear: [-0.12, 1.08, 0.22], d: [0.45, 0.85, 0.2], e: [0.6, 0, -0.8], torso: [10, 2] },
        { t: 0.35, ease: 'easeOut', rear: [0.0, 1.12, 0.33], d: [0.5, 0.55, -0.67], e: [0.8, -0.3, 0.3], near: { x: -30, y: 150 }, torso: [40, -5], hip: [0.03, 0.9, -0.04] },
        { t: 0.42, ease: 'easeIn', path: 'arc', rear: [-0.05, 1.12, 0.3], d: [0.95, 0.25, 0.2], e: [0.3, 0, 1], torso: [25, 5], hip: [0.02, 0.89, 0.02] },
        { t: 0.5, ease: 'linear', path: 'arc', rear: [-0.12, 1.06, 0.27], d: [0.35, 0.05, 0.94], e: [-1, -0.2, 0], torso: [-5, 15], hip: [0, 0.87, 0.08] },
        { t: 0.6, ease: 'easeOut', path: 'arc', rear: [-0.06, 1.13, 0.26], d: [-0.1, -0.45, 0.89], e: [-0.4, -0.6, -0.6], torso: [-30, 18], hip: [-0.02, 0.85, 0.1] },
        { t: 0.75, ease: 'easeOut', rear: [-0.03, 1.14, 0.25], d: [-0.15, -0.55, 0.82], e: [-0.4, -0.6, -0.6], torso: [-30, 20], hip: [-0.02, 0.84, 0.1] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      // From the left, a backhand: the right arm comes across the chest to the left shoulder, the left hand below it on the
      // same side, then the front hand sweeps through the middle to finish on the right, the rear hand following across.
      name: 'Left', duration: 1.1, markers: { windUpEnd: 0.35, releaseEnd: 0.6 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.17, ease: 'easeIn', rear: [-0.16, 1.05, 0.28], d: [-0.1, 0.95, 0.1], e: [-0.6, 0, -0.8], torso: [-25, 2] },
        { t: 0.35, ease: 'easeOut', rear: [-0.15, 1.05, 0.3], d: [-0.2, 0.85, -0.45], e: [-0.8, -0.3, 0.3], near: { x: -30, y: -150 }, torso: [-45, -5], hip: [-0.03, 0.9, -0.04] },
        { t: 0.42, ease: 'easeIn', path: 'arc', rear: [-0.1, 1.08, 0.3], d: [-0.25, 0.6, 0.76], e: [-0.3, 0, 1], torso: [-35, 8], hip: [-0.02, 0.89, 0.02] },
        { t: 0.5, ease: 'linear', path: 'arc', rear: [-0.1, 1.05, 0.28], d: [0.25, 0.05, 0.97], e: [1, -0.2, 0], torso: [-5, 15], hip: [0, 0.87, 0.08] },
        { t: 0.6, ease: 'easeOut', path: 'arc', rear: [-0.05, 1.05, 0.25], d: [0.55, -0.25, 0.8], e: [0.4, -0.3, -0.9], torso: [20, 15], hip: [0.02, 0.85, 0.07] },
        { t: 0.75, ease: 'easeOut', path: 'arc', rear: [0.0, 1.05, 0.22], d: [0.75, -0.35, 0.55], e: [0.2, -0.3, -1], torso: [30, 16], hip: [0.03, 0.84, 0.05] },
        { t: 1.1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'Thrust', duration: 1, markers: { windUpEnd: 0.35, releaseEnd: 0.45 },
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.35, ease: 'easeOut', c: [0.05, 1.12, 0.42], d: [0.12, 0.45, 0.88], torso: [-15, -6], hip: [0, 0.87, -0.08] },
        { t: 0.45, ease: 'easeIn', c: [0.04, 1.16, 0.55], d: [0.02, 0.12, 0.99], torso: [-30, 16], hip: [0, 0.85, 0.18] },
        { t: 0.57, ease: 'easeOut', c: [0.03, 1.15, 0.58], d: [0.02, 0.1, 0.99], torso: [-32, 18], hip: [0, 0.83, 0.2] },
        { t: 1, ease: 'easeInOut', idle: UPPER },
      ],
    },
    {
      name: 'BlockOverhead', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', c: [0.02, 1.68, 0.3], d: [1, 0.2, 0.1], e: [0, 1, 0], torso: [-5, -5], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockRight', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', rear: [-0.1, 1.0, 0.3], d: [0.45, 0.85, 0.2], e: [1, 0, 0], torso: [15, 0], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockLeft', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', rear: [-0.12, 1.02, 0.32], d: [-0.25, 0.9, 0.3], e: [-1, 0, 0], torso: [-20, 0], hip: [0, 0.88, 0] },
      ],
    },
    {
      name: 'BlockThrust', duration: 0.15,
      keys: [
        { t: 0, ease: 'linear', idle: ALL },
        { t: 0.15, ease: 'easeOut', rear: [-0.15, 1.02, 0.32], d: [0.35, 0.6, 0.72], e: [-1, 0, 0], torso: [-10, 5], hip: [0, 0.88, 0] },
      ],
    },
  ],
};


// The Flail: the Halberd's grip (the same length, the hands as far apart), and its Attacks. No Thrust (it Attacks Overhead
// instead). Its Overhead, Left, Overhead Block, Sheathe and Draw are the Halberd's as tuned in the Editor (`copies`; its
// Right, like the Halberd's, the default): wide and round, fast through the middle, the ball at chest height through a side
// swing's Release, low enough to hit and high enough for a Crouch to duck (ai.duckMaxPitch), and each held Wind-up high and
// clear of the body in its own line (behind the head, over one shoulder, over the other). Its guard is its own.
const flail = {
  motions: [
    {
      name: 'Idle', duration: 2, loop: true,
      keys: [
        { t: 0, rear: [-0.18, 1.0, 0.16], d: [0.4, 0.35, 0.85], e: [0, -1, 0], torso: [-25, 8], hip: [0, 0.88, 0.04], ...FEET },
        { t: 1, rear: [-0.18, 0.99, 0.155], d: [0.4, 0.33, 0.86], hip: [0, 0.865, 0.04] },
        { t: 2, rear: [-0.18, 1.0, 0.16], d: [0.4, 0.35, 0.85], hip: [0, 0.88, 0.04] },
      ],
    },
  ],
  // On the back as the Halberd is (the same slot, offset and rotation), so its Sheathe and Draw too.
  copies: { Overhead: 'Halberd', Left: 'Halberd', BlockOverhead: 'Halberd', DrawBack: 'Halberd', SheatheBack: 'Halberd' },
};


// The Sledge Hammer: the Longsword's lines with the hands 0.41 m apart, a heavier, bigger wind-up and a lower finish.
const clone = (o) => JSON.parse(JSON.stringify(o));
const hammer = clone(longsword);
const hm = Object.fromEntries(hammer.motions.map((m) => [m.name, m]));
const key = (m, t) => hm[m].keys.find((k) => k.t === t);
Object.assign(key('Idle', 0), { c: [0.03, 1.06, 0.3], d: [-0.12, 0.62, 0.78], torso: [12, 4], hip: [0, 0.89, 0] });
Object.assign(key('Idle', 1), { c: [0.03, 1.045, 0.295], d: [-0.12, 0.61, 0.79], hip: [0, 0.875, 0] });
Object.assign(key('Idle', 2), { c: [0.03, 1.06, 0.3], d: [-0.12, 0.62, 0.78], hip: [0, 0.89, 0] });
// Overhead: the head dropped right down the back, then brought over to the ground in front.
Object.assign(key('Overhead', 0.35), { c: [0.04, 1.68, -0.02], d: [0, 0.1, -1], e: [0, 1, 0], torso: [5, -12], hip: [0, 0.92, -0.07] });
Object.assign(key('Overhead', 0.48), { c: [0.03, 1.52, 0.35], d: [0, 0.6, 0.8] });
Object.assign(key('Overhead', 0.6), { c: [0.02, 1.1, 0.48], d: [0, -0.35, 0.94], torso: [-5, 26], hip: [0, 0.82, 0.12] });
Object.assign(key('Overhead', 0.75), { c: [0.0, 0.92, 0.4], d: [-0.1, -0.75, 0.65], torso: [-8, 30], hip: [0, 0.8, 0.1] });
// Side swings: chambered further round, the head trailing low behind the shoulder.
Object.assign(key('Right', 0.35), { c: [0.26, 1.42, -0.02], d: [0.45, 0.3, -0.85], torso: [50, -5] });
// The backhand chamber: the left hand stays low on the left, the right comes across to take the head back over the left
// shoulder (with the hands this far apart, anything else crosses the forearms).
Object.assign(key('Left', 0.17), { c: undefined, rear: [-0.15, 1.05, 0.28], d: [-0.1, 0.95, 0.1] });
Object.assign(key('Left', 0.35), { c: undefined, rear: [-0.18, 1.1, 0.25], d: [-0.1, 0.85, -0.5], torso: [-50, -5] });
Object.assign(key('Right', 0.75), { c: [-0.12, 0.97, 0.28], d: [-0.7, -0.6, -0.1] });
Object.assign(key('BlockRight', 0.15), { c: [0.22, 1.2, 0.35] });
Object.assign(key('Right', 0.42), { c: [0.25, 1.38, 0.4], d: [0.45, 0.3, -0.84] });
Object.assign(key('Left', 0.42), { c: undefined, rear: [-0.15, 1.12, 0.35], d: [-0.3, 0.55, -0.75] });
// Through the middle of a swing or thrust the long handle runs across the body, its butt passing the side of the torso.
Object.assign(key('Right', 0.5), { c: [0.12, 1.2, 0.48], d: [-0.35, -0.1, 0.93] });
Object.assign(key('Left', 0.5), { c: [0.0, 1.2, 0.48], d: [0.35, -0.1, 0.93] });
Object.assign(key('Thrust', 0.45), { c: [0.1, 1.25, 0.64], d: [-0.25, 0, 0.97] });
Object.assign(key('Thrust', 0.57), { c: [0.09, 1.23, 0.68], d: [-0.25, -0.02, 0.97] });
// Recovering, the head is lifted in front so the long handle comes back round the body to the guard.
for (const side of ['Right', 'Left']) {
  const keys = hm[side].keys;
  keys.splice(keys.length - 1, 0, { t: 0.92, ease: 'easeInOut', c: [0.04, 1.2, 0.42], d: [side === 'Right' ? -0.25 : 0.25, 0.7, 0.67], e: [side === 'Right' ? -1 : 1, 0, 0] });
}
Object.assign(key('Left', 0.75), { c: [0.24, 0.95, 0.24], d: [0.7, -0.6, -0.1] });

// The Quarterstaff: the Halberd's length and hand spacing, and its overrides are the Halberd's (copied in the Editor). Only
// its Jump Motions are generated here.
const quarterstaff = { motions: [] };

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
];

longsword.patches.push(...jumps(), ...cartwheels(), ...downs(), ...whirlwind());
hammer.patches.push(...jumps(0.02, 0.04), ...cartwheels(0.02), ...downs(0.02), ...whirlwind());
halberd.patches.push(...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind());
flail.patches = [...longReactions(), ...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind(true)];
quarterstaff.patches = [...longReactions(), ...jumps(0.06), ...cartwheels(0.06), ...downs(0.06), ...whirlwind()];
