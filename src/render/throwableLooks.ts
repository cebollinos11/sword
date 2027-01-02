/**
 * How the Throwables look (docs/plans/throwables.md, Stage 2): their low-poly models, and where the Throwing Spear and the Fuma Shuriken
 * (the dagger's places are in daggerView.ts) each sit in the off (left) hand through a Throw's Wind-up, in flight, stuck in a Wall or the
 * floor and embedded in a body. Pure functions of the Simulation's state and the drawn poses; render-only (ADR 0001).
 */
import * as THREE from 'three';
import { TICK_SECONDS, type SkeletonPose, type Vec3 } from '../sim';
import type { ThrowableLook } from '../tuning';
import { blade, merged, plain, pointingForward, turned } from './lowPoly';
import { IRON, LEATHER, WOOD } from './weaponModels';

/** Spear dimensions (m) along its length, from its centre of mass (where the Simulation's point is and the hand grips it): its tip ahead, its butt behind. */
export const SPEAR_TIP = 0.72;
export const SPEAR_BUTT = 0.88;
/** The steel head's length, back from the tip. */
const SPEAR_HEAD = 0.2;

/** The Fuma's reach (m): its blade tips from the centre of its ring (the Simulation's `radius`, the star's reach). */
export const FUMA_REACH = 0.7;
/** Its ring's radius (m), where the blades are rooted. */
const FUMA_RING = 0.15;

/** How fast (turns per second) a Fuma in flight spins flat about its ring. Render-only. */
export const FUMA_TURNS_PER_SECOND = 4;

/** How far (radians) a Fuma `ticks` (and `alpha` of one more) into its flight has spun about its ring: anticlockwise seen from above, as the left hand's side-arm whirl sends it. */
export const fumaSpin = (ticks: number, alpha = 0): number => 2 * Math.PI * FUMA_TURNS_PER_SECOND * (ticks + alpha) * TICK_SECONDS;

/** How long (s) a Fuma in the hand takes, from the start of the Wind-up, to spin up to its flight's speed (`FUMA_TURNS_PER_SECOND`). Render-only. */
export const FUMA_SPIN_UP_SECONDS = 0.35;

/**
 * How far (radians) a Fuma in the hand has spun about its ring `ticks` (and `alpha` of one more) into its Throw's Wind-up: speeding up evenly
 * from still to its flight's spin over `FUMA_SPIN_UP_SECONDS`, then whirling at it for as long as the Wind-up is held, the way it then flies.
 */
export function fumaWindUpSpin(ticks: number, alpha = 0): number {
  const t = Math.max(0, (ticks + alpha) * TICK_SECONDS);
  const w = 2 * Math.PI * FUMA_TURNS_PER_SECOND;
  return t < FUMA_SPIN_UP_SECONDS ? (w * t * t) / (2 * FUMA_SPIN_UP_SECONDS) : w * (t - FUMA_SPIN_UP_SECONDS / 2);
}

/** A dagger's dimensions (m): its blade from the origin to its tip, its handle behind. */
export const DAGGER_BLADE = 0.22;
export const DAGGER_HANDLE = 0.1;

/** A Throwable's model, pointing along +z: its steel, and everything else on it, each face with its own colour. */
interface ThrowableModel {
  readonly steel: THREE.BufferGeometry;
  readonly fittings: THREE.BufferGeometry;
}

/** The Throwing Knife: a flat leaf of a blade, broadest near its shoulders, on a bound handle with an iron end; its tip at z = DAGGER_BLADE, the origin where they meet. */
function daggerModel(): ThrowableModel {
  return {
    steel: pointingForward(blade([[-0.005, -0.016, 0.016, 0.022], [0.045, -0.034, 0.034, 0.022], [0.12, -0.028, 0.028, 0.021], [DAGGER_BLADE, 0, 0, 0]], 'double')),
    fittings: pointingForward(merged(turned([[-DAGGER_HANDLE + 0.02, 0.016], [0.002, 0.019]], 5, LEATHER), turned([[-DAGGER_HANDLE, 0.016], [-DAGGER_HANDLE + 0.016, 0.028], [-DAGGER_HANDLE + 0.034, 0.016]], 5, IRON))),
  };
}

/** The Throwing Spear: a long leaf head on an iron socket; its tip at z = SPEAR_TIP, its butt at z = -SPEAR_BUTT, its centre of mass at the origin. */
function spearModel(): ThrowableModel {
  const neck = SPEAR_TIP - SPEAR_HEAD;
  return {
    steel: pointingForward(blade([[neck, -0.018, 0.018, 0.03], [neck + 0.05, -0.052, 0.052, 0.034], [neck + 0.11, -0.042, 0.042, 0.03], [SPEAR_TIP, 0, 0, 0]], 'double')),
    fittings: pointingForward(
      merged(
        turned([[-SPEAR_BUTT + 0.085, 0.0205], [0, 0.0235], [neck - 0.05, 0.0205]], 6, WOOD),
        turned([[neck - 0.1, 0.025], [neck - 0.075, 0.034], [neck + 0.015, 0.02]], 6, IRON),
        turned([[-0.09, 0.0265], [0.09, 0.0265]], 6, LEATHER),
        turned([[-SPEAR_BUTT, 0.006], [-SPEAR_BUTT + 0.09, 0.029]], 6, IRON),
      ),
    ),
  };
}

/** The Fuma: four broad hooked blades round an iron ring at the origin, one pointing along +z, lying flat in the x-z plane, each swept back from the spin. */
function fumaModel(): ThrowableModel {
  // Its point `FUMA_REACH` from the middle, back from the spin.
  const back = -0.13;
  const tip = Math.sqrt(FUMA_REACH ** 2 - back ** 2);
  const blades = [0, 1, 2, 3].map((k) =>
    pointingForward(blade([[FUMA_RING, -0.1, 0.1, 0.046], [0.25, -0.135, 0.12, 0.046], [0.48, -0.17, 0.045, 0.038], [tip, back, back, 0]], 'double')).rotateY((k * Math.PI) / 2),
  );
  return { steel: merged(...blades), fittings: plain(new THREE.TorusGeometry(FUMA_RING, 0.045, 4, 8).rotateX(Math.PI / 2), IRON) };
}

/** The Grappling Hook (m): the crown of its three claws ahead of its middle, the ring the rope is tied to behind. */
const HOOK_TIP = 0.24;
export const HOOK_RING = 0.17;

/** The Grappling Hook: three claws curling back from the end of an iron shank, a ring and a whipping of rope behind. */
function hookModel(): ThrowableModel {
  const r = 0.085;
  const z = HOOK_TIP - r - 0.016;
  const claws = [0, 1, 2].flatMap((k) => {
    const turn = (g: THREE.BufferGeometry) => g.rotateZ((k * 2 * Math.PI) / 3);
    return [
      turn(plain(new THREE.TorusGeometry(r, 0.016, 4, 6, Math.PI).rotateX(Math.PI / 2).translate(r, 0, z), 0xffffff)),
      turn(plain(new THREE.ConeGeometry(0.026, 0.08, 4).rotateX(-Math.PI / 2).translate(2 * r, 0, z - 0.035), 0xffffff)),
    ];
  });
  return {
    steel: merged(...claws),
    fittings: merged(
      pointingForward(merged(turned([[-HOOK_RING + 0.05, 0.02], [z, 0.022], [z + 0.03, 0.03]], 6, IRON), turned([[-HOOK_RING + 0.05, 0.03], [-HOOK_RING + 0.1, 0.03]], 6, LEATHER))),
      plain(new THREE.TorusGeometry(0.035, 0.011, 4, 8).translate(0, 0, -HOOK_RING + 0.02), IRON),
    ),
  };
}

/** How fast (turns per second) a hook is whirled at its thrower's side, on how much rope (m). Render-only. */
const HOOK_WHIRL_TURNS = 2.2;
const HOOK_WHIRL_ROPE = 0.42;

/**
 * A hook whirled on a short rope from the left hand of `pose`, `ticks` (and `alpha` of one more) into the Wind-up, in the upright plane its thrower faces along (`facing`):
 * where it is, and which way it points (out along the rope). It gathers way as a Fuma does.
 */
export function whirledHook(pose: SkeletonPose, facing: number, ticks: number, alpha = 0): { centre: Vec3; way: Vec3 } {
  const { leftHand: h } = pose.joints;
  const a = -Math.PI / 2 - (fumaWindUpSpin(ticks, alpha) * HOOK_WHIRL_TURNS) / FUMA_TURNS_PER_SECOND;
  // From hanging straight down, back, up and over.
  const [along, up] = [Math.cos(a), Math.sin(a)];
  const way = { x: Math.sin(facing) * along, y: up, z: Math.cos(facing) * along };
  const reach = HOOK_WHIRL_ROPE;
  return { centre: { x: h.x + way.x * reach, y: h.y + way.y * reach, z: h.z + way.z * reach }, way };
}

/** What a rocket and its cannon are painted: red lacquer, gold, and the black of a bore. */
const LACQUER = 0xc4161c;
const DARK_LACQUER = 0x8a0e14;
const GILT = 0xf0b030;
const BORE = 0x18100c;

/** The Fireworks Cannon's rocket: a fat paper tube banded red and gold, with a gold nose and a long bamboo stick behind; its middle at the origin. */
function rocketModel(): ThrowableModel {
  return {
    steel: pointingForward(turned([[-0.2, 0.045], [-0.165, 0.045]], 8, 0xffffff)),
    fittings: pointingForward(
      merged(
        turned([[-0.17, 0.066], [-0.08, 0.066], [-0.04, 0.066], [0.06, 0.066], [0.1, 0.066], [0.15, 0.066]], 8, (_, y) => ((y > -0.08 && y < -0.04) || (y > 0.06 && y < 0.1) ? GILT : LACQUER)),
        turned([[0.15, 0.084], [0.3, 0.006]], 8, GILT),
        turned([[-0.62, 0.01], [0.05, 0.012, 0.072]], 5, WOOD),
      ),
    ),
  };
}

/** The Fireworks Cannon (m): its muzzle ahead of the hand on its grip and its breech behind, its bore this high over the hand. */
export const CANNON_MUZZLE = 0.46;
const CANNON_BREECH = 0.66;
export const CANNON_LIFT = 0.1;
const CANNON_RADIUS = 0.1;
/** Where its fuse burns, in the mesh's own frame. */
export const CANNON_FUSE: Vec3 = { x: 0, y: CANNON_LIFT + CANNON_RADIUS + 0.09, z: -0.4 };

/** The cannon: a red lacquered tube with gold bands, a flared gold muzzle and breech, a grip under it, and a fuse standing out of its top. */
function cannonModel(): ThrowableModel {
  const r = CANNON_RADIUS;
  const band = (y: number, w: number) => turned([[y - w, r + 0.004], [y - w * 0.6, r + 0.018], [y + w * 0.6, r + 0.018], [y + w, r + 0.004]], 10, GILT);
  const tube = pointingForward(
    merged(
      turned([[-CANNON_BREECH + 0.08, r], [-0.3, r], [-0.05, r], [CANNON_MUZZLE - 0.1, r]], 10, (_, y) => (y > -0.3 && y < -0.05 ? DARK_LACQUER : LACQUER)),
      turned([[CANNON_MUZZLE - 0.12, r + 0.006], [CANNON_MUZZLE - 0.05, r + 0.02], [CANNON_MUZZLE, r + 0.045]], 10, GILT),
      turned([[CANNON_MUZZLE, r + 0.012], [CANNON_MUZZLE + 0.003, r + 0.012]], 10, BORE),
      turned([[-CANNON_BREECH, 0.05], [-CANNON_BREECH + 0.03, r + 0.02], [-CANNON_BREECH + 0.1, r + 0.02], [-CANNON_BREECH + 0.12, r]], 10, GILT),
      band(-0.3, 0.03),
      band(-0.05, 0.03),
      band(0.2, 0.02),
    ),
  ).translate(0, CANNON_LIFT, 0);
  return {
    steel: turned([[-0.05, 0.02], [CANNON_LIFT - r + 0.01, 0.024]], 6, 0xffffff),
    fittings: merged(
      tube,
      turned([[-0.07, 0.03], [0.02, 0.03]], 6, LEATHER),
      turned([[CANNON_LIFT + r - 0.01, 0.026], [CANNON_LIFT + r + 0.025, 0.018]], 6, GILT).translate(0, 0, CANNON_FUSE.z),
      turned([[CANNON_LIFT + r + 0.02, 0.008], [CANNON_FUSE.y, 0.006]], 4, 0xd8c8a0).translate(0, 0, CANNON_FUSE.z),
    ),
  };
}

/** A boulder's rough size (m), its middle at the origin: drawn well over the Simulation's `radius` (0.45), so it looks as heavy as it lands. */
export const BOULDER_RADIUS = 0.72;
/** The greys of its faces, and of what it breaks into. */
export const BOULDER_GREYS = [0x8d8a84, 0x7a766f, 0x9b978f, 0x6c6963] as const;

/** A giant's Boulder: a lump of rock, each of its faces a grey of its own, its corners knocked in and out. */
function boulderModel(): ThrowableModel {
  const rock = new THREE.IcosahedronGeometry(BOULDER_RADIUS, 1).toNonIndexed();
  const at = rock.getAttribute('position') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const colour = new THREE.Color();
  const colours = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i);
    // (By where the corner is, so the faces that share it stay joined.)
    const n = Math.sin((p.x * 23.1 + p.y * 41.7 + p.z * 17.3) / BOULDER_RADIUS) * 43758.5;
    p.multiplyScalar(0.88 + 0.26 * (n - Math.floor(n)));
    at.setXYZ(i, p.x, p.y * 0.9, p.z);
    colour.setHex(BOULDER_GREYS[(Math.floor(i / 3) * 7) % BOULDER_GREYS.length]!).toArray(colours, i * 3);
  }
  rock.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  rock.computeVertexNormals();
  return { steel: new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)).setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3)), fittings: rock };
}

/** How fast (radians a second) a boulder tumbles in flight, and how long (s) into the Throw it is wrenched out of the ground, over how long it grows into the hand. */
const BOULDER_TUMBLE = 5;
const BOULDER_FROM = 0.35;
const BOULDER_GROWS = 0.25;

/** How a boulder `seconds` into its flight is turned. */
export const boulderTurn = (seconds: number): THREE.Euler => new THREE.Euler(seconds * BOULDER_TUMBLE, 0.6, 0.3);

/** How far (m) over the hand a full-grown boulder's middle is drawn, so it rests on the hand and clears a man-sized head. */
const BOULDER_LIFT = 0.58;
/** How long (s) into its flight it takes to come down to the Simulation's point, which leaves from the hand. */
const BOULDER_SETTLES = 0.35;

/** How far (m) over the Simulation's point a boulder is drawn `seconds` into its flight; 0 is as it leaves the hand. */
export const boulderLift = (seconds: number): number => BOULDER_LIFT * Math.max(0, 1 - Math.max(0, seconds) / BOULDER_SETTLES);

/** At what size (0 to 1) a boulder is drawn in the hand `seconds` into its Throw. */
export const boulderHeld = (seconds: number): number => Math.max(0, Math.min(1, (seconds - BOULDER_FROM) / BOULDER_GROWS));

let cannon: ThrowableModel | null = null;

/** A Fireworks Cannon's mesh, its muzzle toward +z and its grip at the origin, and the rocket showing in its muzzle. */
export function cannonMesh(materials: ThrowableMaterials): { mesh: THREE.Group; loaded: THREE.Group } {
  cannon ??= cannonModel();
  const mesh = new THREE.Group();
  const loaded = throwableMesh('rocket', materials);
  loaded.position.set(0, CANNON_LIFT, CANNON_MUZZLE - 0.18);
  mesh.add(new THREE.Mesh(cannon.steel, materials.steel), new THREE.Mesh(cannon.fittings, materials.fittings), loaded);
  return { mesh, loaded };
}

/** How long (s) after a Throw begins the cannon has grown into the hand, and between when and when it swings down from upright onto the shoulder. */
const CANNON_DRAWN = 0.18;
const CANNON_SHOULDER = [0.15, 0.6] as const;
/** From when (s) its fuse burns. */
export const CANNON_LIT = 0.5;
/** Its recoil: how far (radians) its muzzle is thrown up, and how fast (a second) it settles. Over the last this much (s) of the Throw it is put away. */
const CANNON_KICK = 0.75;
const CANNON_SETTLE = 5;
const CANNON_AWAY = 0.3;

/**
 * How a cannon is held `seconds` into its Throw, `fired` seconds after it went off (negative before) and `left` before the Throw ends, aimed up by `pitch`: how far up
 * (radians) its muzzle points, and at what size it is drawn (it grows into the hand as it is swung up, and is gone by the end).
 */
export function cannonHold(seconds: number, fired: number, left: number, pitch: number): { pitch: number; scale: number } {
  const ease = (u: number): number => ((c) => c * c * (3 - 2 * c))(Math.max(0, Math.min(1, u)));
  const [from, to] = CANNON_SHOULDER;
  const down = ease((seconds - from) / (to - from));
  // Thrown up at once, then sinking back.
  const kick = fired > 0 ? CANNON_KICK * Math.min(1, fired / 0.05) * Math.exp(-CANNON_SETTLE * fired) : 0;
  return { pitch: 1.3 + (pitch - 1.3) * down + kick, scale: Math.max(0.01, ease(seconds / CANNON_DRAWN) * ease(left / CANNON_AWAY)) };
}

/** The looks modelled here (a card's: `cards.ts`). */
export type ModelledLook = Exclude<ThrowableLook, 'card'>;

const BUILD: Readonly<Record<ModelledLook, () => ThrowableModel>> = { dagger: daggerModel, spear: spearModel, fuma: fumaModel, hook: hookModel, rocket: rocketModel, boulder: boulderModel };

/** Each Throwable's model, built once and shared by every mesh of it (nobody frees them). */
const built = new Map<ModelledLook, ThrowableModel>();

/** The model of a Throwable that looks like `look`. */
export function throwableModel(look: ModelledLook): ThrowableModel {
  let m = built.get(look);
  if (!m) built.set(look, (m = BUILD[look]()));
  return m;
}

/** What every Throwable's mesh is drawn with. */
export interface ThrowableMaterials {
  readonly steel: THREE.Material;
  /** Reads its geometry's colours. */
  readonly fittings: THREE.Material;
}

/** A Throwable's mesh pointing along +z, as its model has it. */
export function throwableMesh(look: ModelledLook, { steel, fittings }: ThrowableMaterials): THREE.Group {
  const m = throwableModel(look);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(m.steel, steel), new THREE.Mesh(m.fittings, fittings));
  return g;
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** The unit direction of a facing (yaw, 0 faces +z) raised by `pitch` (radians, up positive), as a Throw aims. */
export function aimDirection(facing: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: Math.sin(facing) * c, y: Math.sin(pitch), z: Math.cos(facing) * c };
}

/** How far (radians) above the aim a Spear in the hand points: its tip a little up, as a javelin is carried back. */
const SPEAR_CARRY = 0.08;

/**
 * A Spear held in the left hand of `pose`, gripped at its centre of mass and pointing where the Fighter aims (`facing`, `pitch`), its tip
 * a little up: `centre` is the grip, `tip` the way its point faces.
 */
export function heldSpear(pose: SkeletonPose, facing: number, pitch: number): { centre: Vec3; tip: Vec3 } {
  return { centre: pose.joints.leftHand, tip: aimDirection(facing, pitch + SPEAR_CARRY) };
}

/**
 * How far (radians) a Fuma held up by the head is banked: its face turned out away from the head, so it stands almost on edge behind
 * it, the arm raised and the hand gripping its ring, the star spread behind the head and down the back.
 */
export const FUMA_HELD_BANK = 1.2;
/** How far (m) the hand rises over the shoulder from where the held Fuma starts to bank to where it is fully banked. */
const FUMA_BANK_FROM = -0.05;
const FUMA_BANK_FULL = 0.25;
/** How long (s) a thrown Fuma takes to level out from the bank it left the hand with (`fumaFlightBank`). Render-only. */
export const FUMA_BANK_SETTLE_SECONDS = 0.3;

/**
 * A Fuma held in the left hand of `pose`, gripped by its ring (where the Simulation launches it from, so it leaves the hand without a
 * jump), a blade pointing back toward the body (from the hand to the chest's upright line, level) and the star spread out past the
 * hand. `centre` is the ring's centre, `toward` that blade's way (level), and `normal` the way its face looks: straight up while the hand
 * is low, tipped out away from the head (`FUMA_HELD_BANK`) as the hand rises over the shoulder, so it clears the head held up beside it.
 */
export function heldFuma(pose: SkeletonPose): { centre: Vec3; toward: Vec3; normal: Vec3 } {
  const { leftHand: h, chest: c, leftShoulder: s, head } = pose.joints;
  let ox = h.x - c.x;
  let oz = h.z - c.z;
  let len = Math.hypot(ox, oz);
  // A hand right over the chest: out the left shoulder's side instead.
  if (len < 1e-3) {
    ox = s.x - c.x;
    oz = s.z - c.z;
    len = Math.hypot(ox, oz) || 1;
  }
  const toward = { x: -ox / len, y: 0, z: -oz / len };
  const u = Math.max(0, Math.min(1, (h.y - s.y - FUMA_BANK_FROM) / (FUMA_BANK_FULL - FUMA_BANK_FROM)));
  const bank = FUMA_HELD_BANK * u * u * (3 - 2 * u);
  // Out from the head, level (the hand's own side when it is right over the head).
  let wx = h.x - head.x;
  let wz = h.z - head.z;
  const wl = Math.hypot(wx, wz);
  if (wl < 1e-3) {
    wx = -toward.x;
    wz = -toward.z;
  } else {
    wx /= wl;
    wz /= wl;
  }
  return { centre: h, toward, normal: { x: wx * Math.sin(bank), y: Math.cos(bank), z: wz * Math.sin(bank) } };
}

/**
 * How a Fuma left the hand banked, as seen along its flight: how far (radians) its face was tipped from straight up, and which way, level
 * (`side` toward the flight's left, `back` against it; a unit pair).
 */
export interface FumaTilt {
  readonly bank: number;
  readonly side: number;
  readonly back: number;
}

/** The tilt of a Fuma whose face looked along `normal` in the hand, now flying along `velocity`. */
export function fumaTilt(normal: Vec3, velocity: Vec3): FumaTilt {
  const flat = Math.hypot(velocity.x, velocity.z);
  const out = Math.hypot(normal.x, normal.z);
  if (flat < 1e-6 || out < 1e-6) return { bank: 0, side: 1, back: 0 };
  const fx = velocity.x / flat;
  const fz = velocity.z / flat;
  // Left of the flight, level: up x forward.
  const side = (normal.x * fz - normal.z * fx) / out;
  const back = -(normal.x * fx + normal.z * fz) / out;
  return { bank: Math.atan2(out, normal.y), side, back };
}

/** How far (radians) a Fuma `seconds` into its flight is still banked, from the `bank` it left the hand with, levelling out over `FUMA_BANK_SETTLE_SECONDS`. */
export function fumaFlightBank(seconds: number, bank: number): number {
  const u = Math.max(0, Math.min(1, seconds / FUMA_BANK_SETTLE_SECONDS));
  return bank * (1 - u) * (1 - u);
}

/** The face of a Fuma flying along `velocity`, tipped `bank` radians the way it left the hand (`tilt`). */
export function fumaFlightNormal(velocity: Vec3, bank: number, tilt: Pick<FumaTilt, 'side' | 'back'>): Vec3 {
  const flat = Math.hypot(velocity.x, velocity.z);
  if (bank === 0 || flat < 1e-6) return { x: 0, y: 1, z: 0 };
  const fx = velocity.x / flat;
  const fz = velocity.z / flat;
  // Left (fz, -fx) and back (-fx, -fz) of the flight, level.
  const dx = fz * tilt.side - fx * tilt.back;
  const dz = -fx * tilt.side - fz * tilt.back;
  return { x: dx * Math.sin(bank), y: Math.cos(bank), z: dz * Math.sin(bank) };
}

/**
 * Turn a Fuma mesh to fly along `velocity`: flat, its plane level but for the pitch of its flight (so its leading edge leads), spun
 * `spin` radians about its ring from a blade pointing along the flight; with `normal`, then tipped so its face looks that way (a bank).
 */
export function orientFuma(mesh: THREE.Object3D, velocity: Vec3, spin: number, normal?: Vec3): void {
  const flat = Math.hypot(velocity.x, velocity.z);
  const yaw = flat > 1e-6 ? Math.atan2(velocity.x, velocity.z) : 0;
  const pitch = Math.atan2(velocity.y, Math.max(flat, 1e-6));
  mesh.quaternion.setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ'));
  mesh.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
  // Banked: its face turned from straight up to `normal`.
  if (normal && normal.y < 1 - 1e-9) mesh.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(normal.x, normal.y, normal.z).normalize()));
}

/** Turn a Spear (or any mesh pointing along +z) to point along `direction`. */
export function orientAlong(mesh: THREE.Object3D, direction: Vec3): void {
  const d = new THREE.Vector3(direction.x, direction.y, direction.z);
  if (d.lengthSq() < 1e-12) return;
  mesh.quaternion.setFromUnitVectors(FORWARD, d.normalize());
}

/** What sticks where it strikes, but for a dagger (daggerView.ts): a rocket blows up, a boulder shatters. */
type StickingLook = Exclude<ModelledLook, 'dagger' | 'rocket' | 'boulder'>;

/** How deep (m) a stuck Throwable is driven into the Wall or floor at its `DaggerStuck` point, along its flight. */
export const STUCK_DEPTH: Readonly<Record<StickingLook, number>> = { spear: SPEAR_HEAD * 0.8, fuma: (FUMA_REACH - FUMA_RING) * 0.55, hook: 0.08 };

/** Where a stuck Spear's, Fuma's or hook's centre sits, its leading point `STUCK_DEPTH` into the surface at `point` along `direction` (unit). */
export function stuckCentre(look: StickingLook, point: Vec3, direction: Vec3): Vec3 {
  const back = (look === 'spear' ? SPEAR_TIP : look === 'hook' ? HOOK_TIP : FUMA_REACH) - STUCK_DEPTH[look];
  return { x: point.x - direction.x * back, y: point.y - direction.y * back, z: point.z - direction.z * back };
}

/** A Fighter's chest frame in a drawn pose: its origin at the pelvis, `up` to the chest, `right` across the shoulders, `forward` out of the chest. */
export interface BodyFrame {
  readonly origin: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (v: Vec3, fallback: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l, z: v.z / l } : fallback;
};
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** The chest frame of `pose`: it turns and lies down with the body, as a Knockdown lays it on the floor. */
export function bodyFrame(pose: SkeletonPose): BodyFrame {
  const { pelvis, chest, leftShoulder, rightShoulder } = pose.joints;
  const up = unit(sub(chest, pelvis), { x: 0, y: 1, z: 0 });
  const across = sub(rightShoulder, leftShoulder);
  const right = unit(sub(across, { x: up.x * dot(across, up), y: up.y * dot(across, up), z: up.z * dot(across, up) }), { x: 1, y: 0, z: 0 });
  // Facing +z, a Fighter's right is toward -x (the Fighter-local frame), so forward is up x right.
  return { origin: pelvis, right, up, forward: cross(up, right) };
}

/** A point (or, `direction`, a direction) in the world as coordinates in `frame`. */
export function toFrame(frame: BodyFrame, p: Vec3, direction = false): Vec3 {
  const d = direction ? p : sub(p, frame.origin);
  return { x: dot(d, frame.right), y: dot(d, frame.up), z: dot(d, frame.forward) };
}

/** Coordinates in `frame` (a point, or with `direction` a direction) back in the world. */
export function fromFrame(frame: BodyFrame, local: Vec3, direction = false): Vec3 {
  const o = direction ? { x: 0, y: 0, z: 0 } : frame.origin;
  const { right: r, up: u, forward: f } = frame;
  return {
    x: o.x + r.x * local.x + u.x * local.y + f.x * local.z,
    y: o.y + r.y * local.x + u.y * local.y + f.y * local.z,
    z: o.z + r.z * local.x + u.z * local.y + f.z * local.z,
  };
}

/** How deep (m) past the `DaggerHit` point a Spear's tip sinks into the body. */
export const SPEAR_EMBED_DEPTH = 0.22;

/** A Spear that Hit a Fighter, in its chest frame (`bodyFrame`), so it lies down and turns with the body: its point of entry and its way in (unit). */
export interface SpearEmbed {
  readonly defender: number;
  readonly point: Vec3;
  readonly direction: Vec3;
}

/** A Spear that Hit `defender` at `point`, flying `velocity`, as it sits in the body posed as `frame`. */
export function spearEmbed(defender: number, point: Vec3, velocity: Vec3, frame: BodyFrame): SpearEmbed {
  const way = unit(velocity, frame.forward);
  return { defender, point: toFrame(frame, point), direction: toFrame(frame, way, true) };
}

/** Where an embedded Spear is drawn in the body posed as `pose`: its centre (its tip `SPEAR_EMBED_DEPTH` past where it went in) and its way. */
export function spearInBody(embed: SpearEmbed, pose: SkeletonPose): { centre: Vec3; way: Vec3 } {
  const frame = bodyFrame(pose);
  const way = fromFrame(frame, embed.direction, true);
  const at = fromFrame(frame, embed.point);
  const back = SPEAR_TIP - SPEAR_EMBED_DEPTH;
  return { centre: { x: at.x - way.x * back, y: at.y - way.y * back, z: at.z - way.z * back }, way };
}
