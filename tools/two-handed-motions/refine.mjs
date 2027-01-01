/**
 * Keeps a two-handed Weapon and the arms out of the body through a whole Motion (gen.mjs runs every Motion it writes through this).
 *
 * It plays the Motion Tick by Tick as the game does (the Pose Keys' eases and arcs, the spine, the turn of the hips, arms by two-bone IK
 * with the two-handed elbows) with the body wrapped in capsules about as thick as the Body models, and searches for the smallest
 * change of the Pose Keys' grips, Weapon directions and torsos that leaves every Tick clear: of the torso, head and thighs, of the
 * other forearm, and with both hands a little inside their reach (so the game never pulls the Weapon in, ADR 0004, and the turn of the
 * hips never moves the blade). Judging the Ticks, not the Pose Keys, is the point: a swing whose Pose Keys are clear can still cut
 * through the chest on the way from one to the next.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SK = JSON.parse(readFileSync(resolve(ROOT, 'data/skeleton.json'), 'utf8'));
const DEG = Math.PI / 180;
const REACH = SK.upperArm + SK.forearm;
const TICK = 1 / 60;
/** The share of `hipTurn` the shoulders turn with the pelvis: HIP_TURN_SHOULDERS in src/sim/skeleton.ts. */
const HIP_TURN_SHOULDERS = 0.4;
/** Which way the sword arm's elbow bends (TWO_HANDED_POLE), and while it trails (TRAILING_POLE), in src/sim/skeleton.ts. */
const POLE = [1, -0.5, 0.3];
const TRAILING = [0.6, 0, -1];
/** How thick each part is drawn, about (m), the torso two capsules side by side. */
const THICK = { torso: 0.115, shoulders: 0.095, head: 0.13, thigh: 0.09, arm: 0.045, shaft: 0.025 };
const TORSO_HALF_WIDTH = 0.06;
/** How far inside its reach each hand is kept (m). */
const SLACK = 0.045;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const at = (a, d, s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const xyz = (p) => [p.x, p.y, p.z];

/** `v` leaned, then twisted, as `spine` in src/sim/skeleton.ts. */
function turned(v, twist, lean) {
  const cl = Math.cos(lean * DEG), sl = Math.sin(lean * DEG), ct = Math.cos(twist * DEG), st = Math.sin(twist * DEG);
  const y = v[1] * cl - v[2] * sl, z = v[1] * sl + v[2] * cl;
  return [v[0] * ct + z * st, y, -v[0] * st + z * ct];
}
/** The Weapon's axis, hands to tip, for the sword hand's Euler rotation. */
const axisOf = (r) => [Math.cos(r.x * DEG) * Math.sin(r.y * DEG), -Math.sin(r.x * DEG), Math.cos(r.x * DEG) * Math.cos(r.y * DEG)];

/** The elbow of an arm from `root` to `hand` (`side` 1 for the sword arm), as `armPole` and `ik` bend it. */
function elbow(root, hand, side, twist, lean) {
  const to = sub(hand, root), d = Math.max(len(to), 0.021);
  // How far it trails behind the torso (`armTrail`), by the reach along the torso's own axes.
  const ct = Math.cos(twist * DEG), st = Math.sin(twist * DEG), cl = Math.cos(lean * DEG), sl = Math.sin(lean * DEG);
  const z1 = to[0] * st + to[2] * ct, up = to[1] * cl + z1 * sl, ahead = z1 * cl - to[1] * sl;
  const trail = clamp((-ahead / d - 0.3) / 0.2) * clamp(-up / d / 0.2);
  const p = POLE.map((v, i) => v + (TRAILING[i] - v) * trail);
  return ikMid(root, hand, SK.upperArm, SK.forearm, turned([side * p[0], p[1], p[2]], twist, lean));
}
function ikMid(root, target, l1, l2, pole) {
  const to = sub(target, root), reach = Math.max(len(to), 1e-9), dir = to.map((v) => v / reach);
  const d = clamp(reach, Math.abs(l1 - l2) + 1e-6, l1 + l2);
  const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const bend = at(pole, dir, -dot(pole, dir)), b = Math.max(len(bend), 1e-9);
  return at(at(root, dir, l1 * cos), bend, (l1 * Math.sqrt(1 - cos * cos)) / b);
}

/** Distance between segments p0→p1 and q0→q1. */
function apart(p0, p1, q0, q1) {
  const d1 = sub(p1, p0), d2 = sub(q1, q0), r = sub(p0, q0);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
  let s, t;
  if (e < 1e-12) [s, t] = [clamp(-c / a), 0];
  else {
    const den = a * e - b * b;
    s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
    t = (b * s + f) / e;
    if (t < 0) [s, t] = [clamp(-c / a), 0];
    else if (t > 1) [s, t] = [clamp((b - c) / a), 1];
  }
  return len(sub(at(p0, d1, s), at(q0, d2, t)));
}

/** What is wrong with a pose ({ hand, torso, hip, lf, rf, kick, hipTurn }): how deep (m) it goes into the body, where, and how far the hands are past their reach. */
function trouble(p, weapon) {
  const axis = axisOf(p.hand.rotation), right = xyz(p.hand.position), left = at(right, axis, -weapon.along);
  const pelvis = xyz(p.hip), hipTurn = p.hipTurn ?? 0, { lean } = p.torso;
  const joints = (twist) => {
    const chest = at(pelvis, turned([0, SK.spine, 0], twist, lean), 1);
    const across = turned([1, 0, 0], twist, lean);
    return { chest, across, rs: at(chest, across, SK.shoulderWidth / 2), ls: at(chest, across, -SK.shoulderWidth / 2), head: at(chest, turned([0, SK.neck + SK.headRadius, 0], twist, lean), 1) };
  };
  const solved = joints(p.torso.twist), drawn = hipTurn ? joints(p.torso.twist + hipTurn * HIP_TURN_SHOULDERS) : solved;
  const over = [solved, drawn].reduce((sum, j) => sum + Math.max(0, len(sub(right, j.rs)) - REACH + SLACK) + Math.max(0, len(sub(left, j.ls)) - REACH + SLACK), 0);
  const re = elbow(drawn.rs, right, 1, p.torso.twist, lean), le = elbow(drawn.ls, left, -1, p.torso.twist, lean);
  const hipAcross = turned([1, 0, 0], hipTurn, 0);
  const leg = (side, foot, raised) => {
    const hip = at(pelvis, hipAcross, (side * SK.hipWidth) / 2);
    return [hip, ikMid(hip, raised ?? [foot.x, SK.ankleHeight, foot.z], SK.thigh, SK.shin, [0, 0, 1])];
  };
  const body = [
    ...[-1, 1].map((s) => ['torso', at(pelvis, drawn.across, s * TORSO_HALF_WIDTH), at(drawn.chest, drawn.across, s * TORSO_HALF_WIDTH), THICK.torso]),
    ['shoulders', drawn.ls, drawn.rs, THICK.shoulders],
    ['head', drawn.head, drawn.head, THICK.head],
    ['left thigh', ...leg(-1, p.lf), THICK.thigh],
    ['right thigh', ...leg(1, p.rf, p.kick && xyz(p.kick)), THICK.thigh],
  ];
  const tip = at(right, axis, weapon.length);
  const parts = [
    ['Weapon', at(right, axis, -weapon.gripLength), tip, THICK.shaft],
    ['left forearm', le, left, THICK.arm],
    ['right forearm', re, right, THICK.arm],
  ];
  let sum = 0, worst = 0, what = null;
  const count = (d, label) => {
    if (d <= 0) return;
    sum += d * d;
    if (d > worst) [worst, what] = [d, label];
  };
  for (const [part, a, b, r] of parts) for (const [name, c, d, q] of body) count(r + q - apart(a, b, c, d), `${part} in ${name}`);
  // The arms past each other (short of the hands, which meet on a short grip), and the Weapon past each arm.
  const short = (e, h) => at(e, sub(h, e), 0.7);
  count(0.075 - apart(le, short(le, left), re, short(re, right)), 'forearms crossed');
  count(0.06 - apart(at(right, axis, 0.15), tip, le, short(le, left)), 'Weapon in left forearm');
  count(0.06 - apart(at(left, axis, -0.1), at(left, axis, -weapon.gripLength + weapon.along), re, short(re, right)), 'butt in right forearm');
  // Not into the floor.
  count(0.03 - tip[1], 'tip in the floor');
  return { sum, worst, what, over };
}

// --- Playing a Motion, as src/sim/motion.ts does ------------------------------------------------------------------------
const EASE = { linear: (u) => u, easeIn: (u) => u * u, easeOut: (u) => 1 - (1 - u) * (1 - u), easeInOut: (u) => u * u * (3 - 2 * u), step: (u) => (u < 1 ? 0 : 1) };
const CHEST = [0, SK.pelvisHeight + SK.spine, 0];
const mix = (a, b, t) => (typeof a === 'number' ? a + (b - a) * t : Object.fromEntries(Object.keys(a).map((k) => [k, mix(a[k], b[k] ?? a[k], t)])));
function arc(a, b, t) {
  const da = sub(xyz(a), CHEST), db = sub(xyz(b), CHEST), la = len(da), lb = len(db);
  const angle = Math.acos(clamp(dot(da, db) / (la * lb), -1, 1)), sin = Math.sin(angle);
  if (sin < 1e-6) return mix(a, b, t);
  const v = at(da.map((x) => (x * Math.sin((1 - t) * angle)) / sin / la), db, Math.sin(t * angle) / sin / lb);
  const p = at(CHEST, v, la + (lb - la) * t);
  return { x: p[0], y: p[1], z: p[2] };
}
function sample(keys, channel, time, guard) {
  let prev, prevTime = 0;
  for (const k of keys) {
    const v = k[channel] === 'idle' ? guard[channel] : k[channel];
    if (v === undefined) continue;
    if (k.time >= time) {
      if (prev === undefined || k.time === prevTime) return v;
      const t = EASE[k.ease]((time - prevTime) / (k.time - prevTime));
      const out = mix(prev, v, t);
      return k.path === 'arc' && channel === 'rightHand' ? { ...out, position: arc(prev.position, v.position, t) } : out;
    }
    [prev, prevTime] = [v, k.time];
  }
  return prev;
}
const CHANNELS = { hand: 'rightHand', torso: 'torso', hip: 'hip', lf: 'leftFoot', rf: 'rightFoot', kick: 'kickFoot', hipTurn: 'hipTurn' };
const poseAt = (keys, time, guard) => Object.fromEntries(Object.entries(CHANNELS).map(([name, channel]) => [name, sample(keys, channel, time, guard)]));

/** What a refined Motion still does wrong: its deepest Tick and furthest reach. */
function report(motion, guard, weapon) {
  let worst = { worst: 0 }, over = 0;
  for (let i = 0; i <= Math.round(motion.duration / TICK); i++) {
    const t = trouble(poseAt(motion.poseKeys, Math.min(i * TICK, motion.duration), guard), weapon);
    if (t.worst > worst.worst) worst = { ...t, tick: i };
    over = Math.max(over, t.over);
  }
  return { ...worst, over };
}

/** How many times it starts again when a Motion is not clear. */
const SHAKES = 24;
/** How far a Pose Key may be moved from the choreography (m, degrees), and what a move costs against a clear body. */
const LIMIT = { grip: 0.25, aim: 30, torso: 16 };
const COST = { clear: 4000, over: 60, grip: 0.25, aim: 0.25 / 1200, torso: 0.25 / 700, uneven: 0.35 };

/**
 * Move `motion`'s Pose Keys (in place) clear of the body, `guard` being the Pose Key its `idle` channels take. Keys for which `fixed`
 * says so stay put. `together`: every Pose Key moves as one (a breathing Idle). Prints what is left.
 */
export function refine(label, motion, guard, weapon, { fixed = () => false, together = false } = {}) {
  const keys = motion.poseKeys, free = keys.filter((k) => typeof k.rightHand === 'object' && !fixed(k));
  const ticks = Math.round(motion.duration / TICK), times = Array.from({ length: ticks + 1 }, (_, i) => Math.min(i * TICK, motion.duration));
  const groups = together ? [free] : free.map((k) => [k]);
  // Each group's change: the grip's x, y, z (at the middle of the hands), the Weapon's pitch and yaw, the torso's twist and lean.
  const start = new Map(free.map((k) => [k, { hand: structuredClone(k.rightHand), torso: typeof k.torso === 'object' ? { ...k.torso } : null }]));
  const change = groups.map(() => [0, 0, 0, 0, 0, 0, 0]);
  const self = (i) => (together && !motion.poseKeys.some((k) => k.rightHand === 'idle') ? keys[0] : guard);
  const apply = (g) => {
    const c = change[g];
    for (const k of groups[g]) {
      const s = start.get(k), middle = at(xyz(s.hand.position), axisOf(s.hand.rotation), -weapon.along / 2);
      const rotation = { x: s.hand.rotation.x - c[3], y: s.hand.rotation.y + c[4], z: s.hand.rotation.z };
      const p = at([middle[0] + c[0], middle[1] + c[1], middle[2] + c[2]], axisOf(rotation), weapon.along / 2);
      k.rightHand = { position: { x: p[0], y: p[1], z: p[2] }, rotation };
      if (s.torso) k.torso = { twist: s.torso.twist + c[5], lean: s.torso.lean + c[6] };
    }
  };
  const costs = times.map(() => 0);
  const tickCost = (i) => {
    const t = trouble(poseAt(keys, times[i], self()), weapon);
    return COST.clear * t.sum + COST.over * t.over * (1 + 20 * t.over);
  };
  const spans = groups.map((group) => {
    if (together) return [0, ticks];
    const hands = keys.filter((k) => k.rightHand !== undefined), i = hands.indexOf(group[0]);
    const torsos = keys.filter((k) => k.torso !== undefined), j = torsos.indexOf(group[0]);
    const from = Math.min(hands[i - 1]?.time ?? 0, j > 0 ? torsos[j - 1].time : Infinity), to = Math.max(hands[i + 1]?.time ?? motion.duration, j >= 0 ? (torsos[j + 1]?.time ?? motion.duration) : 0);
    return [Math.floor(from / TICK), Math.min(ticks, Math.ceil(to / TICK))];
  });
  // Where the Weapon points through the Release is what hits, and how fast: it gives way last.
  const { windUpEnd = 1, releaseEnd = 0 } = motion.markers ?? {};
  const aimCost = groups.map(([k]) => COST.aim * (k.time > windUpEnd && k.time <= releaseEnd ? 60 : 1));
  const moveCost = (g) => {
    const c = change[g];
    let sum = COST.grip * (c[0] ** 2 + c[1] ** 2 + c[2] ** 2) * 10 + aimCost[g] * (c[3] ** 2 + c[4] ** 2) + COST.torso * (c[5] ** 2 + c[6] ** 2);
    for (const n of [g - 1, g + 1]) if (change[n]) for (let i = 0; i < 3; i++) sum += COST.uneven * 5 * (c[i] - change[n][i]) ** 2;
    return sum;
  };
  const limits = [LIMIT.grip, LIMIT.grip, LIMIT.grip, LIMIT.aim, LIMIT.aim, LIMIT.torso, LIMIT.torso / 2];
  /** Coordinate by coordinate downhill from where the Pose Keys are, in ever finer steps; the cost it ends at. */
  const descend = () => {
    for (let i = 0; i <= ticks; i++) costs[i] = tickCost(i);
    for (const scale of [1, 1, 0.5, 0.5, 0.25, 0.12]) {
      const steps = [0.05, 0.05, 0.05, 10, 10, 6, 4].map((s) => s * scale);
      for (let pass = 0; pass < 12; pass++) {
        let better = false;
        for (let g = 0; g < groups.length; g++) {
          const [from, to] = spans[g];
          let now = moveCost(g);
          for (let i = from; i <= to; i++) now += costs[i];
          for (let v = 0; v < 7; v++) for (const sign of [1, -1]) {
            const was = change[g][v], next = was + sign * steps[v];
            if (Math.abs(next) > limits[v] || (v >= 5 && !start.get(groups[g][0]).torso)) continue;
            change[g][v] = next;
            apply(g);
            const fresh = [];
            let cost = moveCost(g);
            for (let i = from; i <= to && cost < now; i++) cost += fresh[i - from] = tickCost(i);
            if (cost < now - 1e-9) {
              fresh.forEach((c, i) => (costs[from + i] = c));
              now = cost;
              better = true;
            } else change[g][v] = was;
          }
          apply(g);
        }
        if (!better) break;
      }
    }
    return costs.reduce((sum, c) => sum + c, 0) + groups.reduce((sum, _, g) => sum + moveCost(g), 0);
  };
  let best = { cost: descend(), change: structuredClone(change) };
  // Still in the body: the way round may be on the far side of it, so start again from Pose Keys shaken about the best found (the same ones every run).
  let seed = 1;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  for (let n = 0; n < SHAKES && report(motion, self(), weapon).worst > 0.005; n++) {
    best.change.forEach((c, g) => c.forEach((v, i) => (change[g][i] = clamp(v + random() * limits[i] * 0.5, -limits[i], limits[i]) * (i >= 5 && !start.get(groups[g][0]).torso ? 0 : 1))));
    groups.forEach((_, g) => apply(g));
    const cost = descend();
    if (cost < best.cost) best = { cost, change: structuredClone(change) };
    best.change.forEach((c, g) => c.forEach((v, i) => (change[g][i] = v)));
    groups.forEach((_, g) => apply(g));
  }
  const round = (o, by) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * by) / by]));
  for (const k of free) {
    k.rightHand = { position: round(k.rightHand.position, 1000), rotation: round(k.rightHand.rotation, 10) };
    k.leftHand = { position: round(Object.fromEntries(at(xyz(k.rightHand.position), axisOf(k.rightHand.rotation), -weapon.along).map((v, i) => ['xyz'[i], v])), 1000) };
    if (typeof k.torso === 'object') k.torso = round(k.torso, 10);
  }
  const left = report(motion, self(), weapon);
  const far = Math.max(0, ...change.map((c) => Math.hypot(c[0], c[1], c[2])));
  console.log(`${label}: moved up to ${(far * 100).toFixed(0)} cm${left.worst > 0.005 ? `; Tick ${left.tick}: ${left.what}, ${(left.worst * 100).toFixed(1)} cm` : ''}${left.over > 0.005 ? `; hands ${(left.over * 100).toFixed(1)} cm too far` : ''}`);
  return motion;
}
