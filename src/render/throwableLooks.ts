/**
 * How the Throwing Spear and the Fuma Shuriken look (docs/plans/throwables.md, Stage 2), beside the dagger's (daggerView.ts): their
 * meshes, built from primitives, and where each sits in the off (left) hand through a Throw's Wind-up, in flight, stuck in a Wall or the
 * floor and embedded in a body. Pure functions of the Simulation's state and the drawn poses; render-only (ADR 0001).
 */
import * as THREE from 'three';
import { TICK_SECONDS, type SkeletonPose, type Vec3 } from '../sim';
import type { ThrowableLook } from '../tuning';

/** Spear dimensions (m) along its length, from its centre of mass (where the Simulation's point is and the hand grips it): its tip ahead, its butt behind. */
export const SPEAR_TIP = 0.72;
export const SPEAR_BUTT = 0.88;
/** The iron head's length, back from the tip, and its socket's. */
const SPEAR_HEAD = 0.2;
const SPEAR_SOCKET = 0.06;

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

/** The materials and geometry every Throwable mesh shares. */
export interface ThrowableParts {
  readonly steel: THREE.Material;
  readonly iron: THREE.Material;
  readonly wood: THREE.Material;
  readonly shaft: THREE.BufferGeometry;
  readonly head: THREE.BufferGeometry;
  readonly socket: THREE.BufferGeometry;
  readonly ring: THREE.BufferGeometry;
  readonly blade: THREE.BufferGeometry;
}

export function throwableParts(steel: THREE.Material, wood: THREE.Material): ThrowableParts {
  return {
    steel,
    wood,
    iron: new THREE.MeshLambertMaterial({ color: 0x55575c, flatShading: true }),
    // Cylinders and cones stand along +y; the meshes are turned onto +z.
    shaft: new THREE.CylinderGeometry(0.014, 0.017, SPEAR_TIP - SPEAR_HEAD + SPEAR_BUTT, 6),
    head: new THREE.ConeGeometry(0.03, SPEAR_HEAD, 4),
    socket: new THREE.CylinderGeometry(0.02, 0.018, SPEAR_SOCKET, 6),
    ring: new THREE.TorusGeometry(FUMA_RING, 0.032, 5, 14),
    // A blade: a four-sided cone, flattened into a leaf, from the ring out to the tip.
    blade: new THREE.ConeGeometry(0.15, FUMA_REACH - FUMA_RING + 0.04, 4),
  };
}

/** A Spear mesh pointing along +z: its tip at z = SPEAR_TIP, its butt at z = -SPEAR_BUTT, its centre of mass at the origin. */
export function spearMesh(p: ThrowableParts): THREE.Group {
  const g = new THREE.Group();
  const along = (mesh: THREE.Mesh, from: number, to: number): THREE.Mesh => {
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = (from + to) / 2;
    g.add(mesh);
    return mesh;
  };
  along(new THREE.Mesh(p.shaft, p.wood), -SPEAR_BUTT, SPEAR_TIP - SPEAR_HEAD);
  along(new THREE.Mesh(p.head, p.steel), SPEAR_TIP - SPEAR_HEAD, SPEAR_TIP).scale.set(1, 1, 0.45);
  along(new THREE.Mesh(p.socket, p.iron), SPEAR_TIP - SPEAR_HEAD - SPEAR_SOCKET, SPEAR_TIP - SPEAR_HEAD + 0.01);
  return g;
}

/**
 * A Fuma mesh lying flat in its x-z plane around its ring at the origin, one blade pointing along +z: four leaf blades swept a little
 * back from the spin (a pinwheel's), each flattened, so it reads as a star seen from above and as a thin blade edge on.
 */
export function fumaMesh(p: ThrowableParts): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(p.ring, p.iron);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const length = FUMA_REACH - FUMA_RING + 0.04;
  for (let k = 0; k < 4; k++) {
    const arm = new THREE.Group();
    arm.rotation.y = (k * Math.PI) / 2;
    const blade = new THREE.Mesh(p.blade, p.steel);
    // The cone's point along +z, flat in the plane, swept back a little.
    blade.rotation.set(Math.PI / 2, 0, 0);
    blade.scale.set(1, 1, 0.16);
    blade.position.set(-0.036, 0, FUMA_RING - 0.04 + length / 2);
    const sweep = new THREE.Group();
    sweep.rotation.y = -0.18;
    sweep.add(blade);
    arm.add(sweep);
    g.add(arm);
  }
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

/** How deep (m) a stuck Throwable is driven into the Wall or floor at its `DaggerStuck` point, along its flight. */
export const STUCK_DEPTH: Readonly<Record<Exclude<ThrowableLook, 'dagger'>, number>> = { spear: SPEAR_HEAD * 0.8, fuma: (FUMA_REACH - FUMA_RING) * 0.55 };

/** Where a stuck Spear's or Fuma's centre sits, its leading point `STUCK_DEPTH` into the surface at `point` along `direction` (unit). */
export function stuckCentre(look: 'spear' | 'fuma', point: Vec3, direction: Vec3): Vec3 {
  const back = (look === 'spear' ? SPEAR_TIP : FUMA_REACH) - STUCK_DEPTH[look];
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
