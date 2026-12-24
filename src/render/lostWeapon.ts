/**
 * Where a Lost Weapon (docs/plans/disarm.md, ADR 0037) is drawn: struck from the hand it tumbles end over end along the closed form of its
 * flight (`lostWeaponAt`), then lies flat on the ground, the balance of its length on the spot its owner takes it up from (a Halberd held in the
 * middle does not reach off to one side). The same meshes are drawn there as in the hand (`FighterView.update`), so it keeps its look, its
 * Grade, its enchantments and its blood; both Twin Swords go, side by side, and a sword's shield beside it.
 *
 * Pure: a function of `FighterState.lost`, the Tick and the Arena, holding nothing between frames, so a Rollback, a scrub or a replay
 * draws the same. Render-only: the Simulation knows the spot, not how the Weapon lies on it.
 */
import { groundBelow, lostWeaponAt, wallCrossing, type BladeTransform, type LostWeapon, type ShieldFrame, type Vec3 } from '../sim';
import type { ArenaGeometry, TuningData, WeaponTuning } from '../tuning';
import { FLAIL_LINKS, flailBallRadius, shaftLength, type FlailChain } from './flailChain';

/** A Lost Weapon as drawn at one moment: its parts where they would be in the hand of whoever held it so. */
export interface LostWeaponFrame {
  readonly blade: BladeTransform;
  /** A dual Weapon's off sword. */
  readonly offBlade?: BladeTransform;
  readonly shield?: ShieldFrame;
  readonly flail?: FlailChain;
  /** The spot its owner takes it up from, on the ground, and the way up there. */
  readonly at: Vec3;
  readonly normal: Vec3;
  readonly landed: boolean;
}

/** How far (radians) up from the way it will lie a struck Weapon points as it leaves the hand: about as a guard holds it. */
const HELD_TILT = 1;
/** The way a Weapon lies is turned up to this far (radians) either way from the way it flew. */
const LIE_SPREAD = 1.1;
/** The other ways tried, in this many steps round, when it would lie into a Wall or over an edge. */
const LIE_TRIES = 12;
/** How far (m) either side of its spot a dual Weapon's two swords lie, and how far apart (radians) they point. */
const PAIR_GAP = 0.16;
const PAIR_SPLAY = 0.22;
/** The gap (m) between a sword and the shield lying by it. */
const SHIELD_GAP = 0.1;
/** A shield's rim, as a share of its radius: what it lies on (`placeShield`). */
const SHIELD_RIM = 0.06;
/** How far (radians) a flail's chain lies curled away from its shaft, and what share of its reach it lies out. */
const CHAIN_CURL = 0.95;
const CHAIN_SLACK = 0.86;
/** A lying Weapon is this far (m) clear of the ground, so its flat does not fight with it. */
const CLEAR = 0.004;
/** The ground under a lying Weapon's end is looked for up to this far (m) over the spot, and may be off the line through it by this much. */
const GROUND_UP = 0.6;
const GROUND_BUMP = 0.05;

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
/** `a` turned by `angle` toward `b` (both unit, square to each other). */
const turned = (a: Vec3, b: Vec3, angle: number): Vec3 => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return { x: a.x * c + b.x * s, y: a.y * c + b.y * s, z: a.z * c + b.z * s };
};

/** The rigid length of a Weapon that lies on the ground, from the hand: its butt behind it, its far end before it, and how thick it is (m) at each. */
interface Extent {
  readonly back: number;
  readonly front: number;
  readonly backRest: number;
  readonly frontRest: number;
}

/** How Weapon `w` rests on its flat, by its look (the sizes are those `FighterView` draws it with). */
function extentOf(w: WeaponTuning): Extent {
  const back = w.gripLength;
  switch (w.look) {
    case 'polearm':
      return { back, front: w.length, backRest: 0.018, frontRest: 0.018 };
    case 'staff':
      return { back, front: w.length, backRest: 0.027, frontRest: 0.027 };
    case 'hammer':
      // On the flat of its head, the butt of the shaft down.
      return { back, front: w.length - w.head / 2, backRest: 0.02, frontRest: w.head * 0.47 };
    case 'flail':
      return { back, front: shaftLength(w, w.length), backRest: 0.02, frontRest: 0.026 };
    case 'dagger':
      return { back, front: w.length, backRest: 0.026, frontRest: 0.006 };
    default:
      // A sword lies on its pommel and its point.
      return { back, front: w.length, backRest: 0.028, frontRest: 0.006 };
  }
}

/** How one rigid piece lies: its hand and axis, its edge (level with the ground) and the way up from its flat. */
interface Lie {
  readonly hilt: Vec3;
  readonly axis: Vec3;
  readonly edge: Vec3;
  readonly normal: Vec3;
  /** The way up from the ground under it: a hair off its flat's, which rests on ends of unlike thickness. */
  readonly ground: Vec3;
}

/** A number in [0, 1) that is always the same for `lost`, and has nothing to do with another's. */
function seedOf({ at, from, tick }: LostWeapon): number {
  const s = Math.sin(at.x * 12.9898 + at.z * 78.233 + from.x * 37.719 + tick * 0.618) * 43758.5453;
  return s - Math.floor(s);
}

/** The ground at (x, z) about the height of `at`, or null where there is none (an edge). */
const groundNear = (arena: ArenaGeometry, at: Vec3, x: number, z: number): number | null => {
  const y = groundBelow(arena, x, z, at.y + GROUND_UP)?.y;
  return y === undefined || y < at.y - GROUND_UP ? null : y;
};

/**
 * How a piece of `extent` lies with the middle of its length at `spot`, pointing along `heading` (radians, 0 along +z): on the ground under its two
 * ends, whatever its slope. `fits`: there is even ground all along it and no Wall across it.
 */
function lieAt(spot: Vec3, heading: number, extent: Extent, arena: ArenaGeometry): Lie & { readonly fits: boolean } {
  const dx = Math.sin(heading);
  const dz = Math.cos(heading);
  const half = (extent.back + extent.front) / 2;
  const ground = (along: number, side = 0) => groundNear(arena, spot, spot.x + dx * along + dz * side, spot.z + dz * along - dx * side);
  const [low, high] = [ground(-half), ground(half)];
  const even = low !== null && high !== null && [-0.5, 0, 0.5].every((k) => {
    const y = ground(k * half);
    return y !== null && Math.abs(y - (low + high) / 2 - (k * (high - low)) / 2) <= GROUND_BUMP;
  });
  const over = (y: number, along: number): Vec3 => ({ x: spot.x + dx * along, y: y + 0.12, z: spot.z + dz * along });
  const clear = even && wallCrossing(over(low, -half), over(high, half), arena) === null;
  // Where the ground does not carry both its ends, it lies level at its spot.
  const [a, b] = even ? [low, high] : [spot.y, spot.y];
  const butt: Vec3 = { x: spot.x - dx * half, y: a + extent.backRest + CLEAR, z: spot.z - dz * half };
  const end: Vec3 = { x: spot.x + dx * half, y: b + extent.frontRest + CLEAR, z: spot.z + dz * half };
  const axis = unit(add(end, butt, -1));
  // Its flat follows the ground across it too.
  const [l, r] = [ground(0, -0.1), ground(0, 0.1)];
  const tilt = l !== null && r !== null && Math.abs(r - l) <= 0.2 ? (r - l) / 0.2 : 0;
  const side = unit({ x: dz, y: tilt, z: -dx });
  const upFrom = (along: Vec3): Vec3 => {
    const n = unit(cross(along, side));
    return n.y < 0 ? { x: -n.x, y: -n.y, z: -n.z } : n;
  };
  const under = unit({ x: dx * 2 * half, y: b - a, z: dz * 2 * half });
  return { hilt: add(butt, axis, extent.back), axis, edge: unit(add(side, axis, -dot(side, axis))), normal: upFrom(axis), ground: upFrom(under), fits: clear };
}

/** A whole Weapon lying: its main piece, a dual Weapon's off sword, a shield's centre. */
interface Lying {
  readonly main: Lie;
  readonly off?: Lie;
  readonly shield?: Vec3;
}

/** How Lost Weapon `lost` lies for Weapon `w`: turned a little from the way it flew, or the first other way it has room to. */
function layDown(lost: LostWeapon, w: WeaponTuning, arena: ArenaGeometry): Lying {
  const { from, at } = lost;
  const extent = extentOf(w);
  const seed = seedOf(lost);
  const flew = Math.hypot(at.x - from.x, at.z - from.z) > 1e-3 ? Math.atan2(at.x - from.x, at.z - from.z) : seed * 2 * Math.PI;
  const first = flew + (seed * 2 - 1) * LIE_SPREAD;
  const pair = w.grip === 'dual';
  let level: Lying | null = null;
  for (let k = 0; k < LIE_TRIES; k++) {
    // The nearest ways first, to one side and the other.
    const heading = first + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * ((2 * Math.PI) / LIE_TRIES);
    // Beside the spot, to the edge's side.
    const beside = (d: number): Vec3 => {
      const [x, z] = [at.x + Math.cos(heading) * d, at.z - Math.sin(heading) * d];
      return { x, y: groundNear(arena, at, x, z) ?? at.y, z };
    };
    const main = lieAt(pair ? beside(-PAIR_GAP) : at, pair ? heading - PAIR_SPLAY / 2 : heading, extent, arena);
    const off = pair ? lieAt(beside(PAIR_GAP), heading + PAIR_SPLAY / 2, extent, arena) : undefined;
    let shield: Vec3 | undefined;
    let room = true;
    if (w.shield) {
      const d = w.shield.radius + SHIELD_GAP;
      const spot = beside(d);
      const far = beside(d + w.shield.radius);
      const lift = SHIELD_RIM * w.shield.radius + CLEAR;
      shield = add(spot, main.ground, lift);
      room = groundNear(arena, at, far.x, far.z) !== null && wallCrossing({ ...at, y: at.y + 0.12 }, { ...far, y: far.y + 0.12 }, arena) === null;
    }
    const lying: Lying = { main, ...(off && { off }), ...(shield && { shield }) };
    if (main.fits && (off?.fits ?? true) && room) return lying;
    level ??= lying;
  }
  return level!;
}

/** Each Lost Weapon's lie, found once: the state keeps the same `lost` for as long as it lies there. A cache of a pure function. */
const lies = new WeakMap<LostWeapon, { readonly weapon: WeaponTuning; readonly arena: ArenaGeometry; readonly lying: Lying }>();

function lyingOf(lost: LostWeapon, weapon: WeaponTuning, arena: ArenaGeometry): Lying {
  const known = lies.get(lost);
  if (known && known.weapon === weapon && known.arena === arena) return known.lying;
  const lying = layDown(lost, weapon, arena);
  lies.set(lost, { weapon, arena, lying });
  return lying;
}

/**
 * Lost Weapon `lost` at `tick` (a fraction of one between two), for its owner's `weapon` (at its Size) on `arena`: in flight it leaves the hand
 * pointing up with its edge down, turning end over end and rolling onto its flat, its hand on the flight's path to begin with and its middle by
 * the end, never through the ground; from then on it lies still.
 */
export function lostWeaponFrame(lost: LostWeapon, tick: number, weapon: WeaponTuning, tuning: TuningData, arena: ArenaGeometry): LostWeaponFrame {
  const { position, turn, flown, landed } = lostWeaponAt(lost, tick, tuning);
  const { at } = lost;
  const lying = lyingOf(lost, weapon, arena);
  const { main } = lying;
  const extent = extentOf(weapon);
  const left = 1 - flown;
  /** How far (m) `p`, `rest` thick, is short of clear over the ground at the landing spot (which the flight comes down to). */
  const sunk = (p: Vec3, rest: number): number => Math.max(0, (rest + CLEAR - dot(add(p, at, -1), main.ground)) / Math.max(main.ground.y, 0.5));
  /** One rigid piece on its way to `lie`, `apart` (m) to the side of the path as it leaves the hand, `lead` ahead in its turn. */
  const fly = (lie: Lie, apart: number, lead: number): BladeTransform => {
    if (landed) return { hilt: lie.hilt, tip: add(lie.hilt, lie.axis, weapon.length), edge: lie.edge };
    const angle = turn + (HELD_TILT + lead) * left;
    const axis = turned(lie.axis, lie.normal, angle);
    const under = turned({ x: -lie.normal.x, y: -lie.normal.y, z: -lie.normal.z }, lie.axis, angle);
    const edge = turned(lie.edge, under, (Math.PI / 2) * left);
    // Its hand is on the path as it leaves it, and where it will lie at the end: the middle of its length on the spot.
    const middle = (extent.front - extent.back) / 2;
    const off = add(add(lie.hilt, at, -1), lie.axis, middle);
    let hilt = add(add(add(position, axis, -middle * flown), off, flown), lie.edge, apart * left);
    const short = Math.max(sunk(add(hilt, axis, -extent.back), extent.backRest), sunk(add(hilt, axis, extent.front), extent.frontRest));
    if (short > 0) hilt = { ...hilt, y: hilt.y + short };
    return { hilt, tip: add(hilt, axis, weapon.length), edge };
  };
  const blade = fly(main, 0, 0);
  const offBlade = lying.off && fly(lying.off, 0.35, 0.9);
  let shield: ShieldFrame | undefined;
  if (weapon.shield && lying.shield) {
    const { radius, thickness } = weapon.shield;
    // It turns over once and a quarter, off to the side of the sword.
    const normal = landed ? main.ground : turned(main.ground, main.edge, left * 2.5 * Math.PI);
    let centre = landed ? lying.shield : add(add(position, add(lying.shield, at, -1), flown), main.edge, 0.35 * left);
    if (!landed) {
      const short = sunk(centre, radius * Math.sqrt(Math.max(0, 1 - dot(normal, main.ground) ** 2)) + SHIELD_RIM * radius);
      centre = { ...centre, y: centre.y + short };
    }
    shield = { centre, normal, up: main.axis, radius, thickness };
  }
  const flail = weapon.look === 'flail' ? { flail: trailing(blade, weapon, extent, flown, sunk) } : {};
  return { blade, ...(offBlade && { offBlade }), ...(shield && { shield }), ...flail, at, normal: main.ground, landed };
}

/** A lost flail's chain and ball: straight out from the shaft as it leaves the hand, curled on the ground beside it once it lies. */
function trailing(blade: BladeTransform, w: WeaponTuning, extent: Extent, flown: number, sunk: (p: Vec3, rest: number) => number): FlailChain {
  const axis = unit(add(blade.tip, blade.hilt, -1));
  const end = add(blade.hilt, axis, extent.front);
  const reach = (w.length - w.head / 2 - extent.front) * (1 - (1 - CHAIN_SLACK) * flown);
  const curl = CHAIN_CURL * flown;
  const ball = (() => {
    const p = add(end, turned(axis, blade.edge, curl), reach);
    // Lying, it rests on its own spikes, wherever the shaft is.
    return { ...p, y: p.y + sunk(p, flailBallRadius(w) * 0.8) };
  })();
  // The chain leaves the shaft along it and bends to the ball's near side.
  const near = add(ball, unit(add(ball, end, -1)), -flailBallRadius(w));
  const bend = add(end, axis, reach * 0.5);
  const links = Array.from({ length: FLAIL_LINKS }, (_, k): Vec3 => {
    const t = (k + 0.5) / FLAIL_LINKS;
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    const p: Vec3 = { x: end.x * a + bend.x * b + near.x * c, y: end.y * a + bend.y * b + near.y * c, z: end.z * a + bend.z * b + near.z * c };
    return { ...p, y: p.y + sunk(p, 0.01) };
  });
  return { ball, links };
}
