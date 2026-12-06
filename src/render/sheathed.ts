/**
 * Where a Sheathed Fighter's Weapon is drawn: in its slot on the body (Weapon `sheathe`), not in the hand. Render-only (ADR 0017): the
 * Simulation never reads it. The slot rides the pelvis (hip) or the chest (back), turning with the hips or the shoulders.
 */
import { rotateEuler, type BladeTransform, type ShieldFrame, type SkeletonPose, type Vec3 } from '../sim';
import type { WeaponShield, WeaponTuning } from '../tuning';

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/**
 * The Weapon in its slot on `pose`: the slot joint (the pelvis for the hip, the chest for the back) plus `sheathe.offset`, turned by
 * `sheathe.rotation`, both in that joint's frame (x right, y up, z forward, as a Pose Key: the hip's frame lies across the hips, the
 * back's across the shoulders, both standing up along the spine).
 */
export function sheathedBlade(pose: SkeletonPose, weapon: WeaponTuning, mirror = false): BladeTransform {
  const j = pose.joints;
  const { slot, rotation } = weapon.sheathe;
  // `mirror`: a dual Weapon's off sword, in the slot's mirror image (the other hip).
  const flip = (v: Vec3): Vec3 => (mirror ? { x: -v.x, y: v.y, z: v.z } : v);
  const offset = flip(weapon.sheathe.offset);
  const across = unit(slot === 'hip' ? sub(j.rightHip, j.leftHip) : sub(j.rightShoulder, j.leftShoulder));
  const spine = sub(j.chest, j.pelvis);
  const along = spine.x * across.x + spine.y * across.y + spine.z * across.z;
  const up = unit({ x: spine.x - across.x * along, y: spine.y - across.y * along, z: spine.z - across.z * along });
  // The world is right-handed and the Fighter's frame mirrored into it (src/sim/skeleton.ts), so forward is up × right.
  const forward = { x: up.y * across.z - up.z * across.y, y: up.z * across.x - up.x * across.z, z: up.x * across.y - up.y * across.x };
  const toWorld = (v: Vec3): Vec3 => ({
    x: across.x * v.x + up.x * v.y + forward.x * v.z,
    y: across.y * v.x + up.y * v.y + forward.y * v.z,
    z: across.z * v.x + up.z * v.y + forward.z * v.z,
  });
  const origin = slot === 'hip' ? j.pelvis : j.chest;
  const o = toWorld(offset);
  const hilt = { x: origin.x + o.x, y: origin.y + o.y, z: origin.z + o.z };
  const axis = toWorld(flip(rotateEuler({ x: 0, y: 0, z: 1 }, rotation)));
  const tip = { x: hilt.x + axis.x * weapon.length, y: hilt.y + axis.y * weapon.length, z: hilt.z + axis.z * weapon.length };
  return { hilt, tip, edge: toWorld(flip(rotateEuler({ x: 0, y: -1, z: 0 }, rotation))) };
}

/**
 * `pose` with its Weapon in its slot: a dual Weapon's (the Twin Swords') off sword too, in the mirrored slot (the right hip for the left
 * hip's), so one rides on each side; a shield (the Sword and Shield's) on the back (`sheathedShield`).
 */
export function sheathedPose<P extends SkeletonPose>(pose: P, weapon: WeaponTuning): P {
  const blade = sheathedBlade(pose, weapon);
  const shield = weapon.shield ? { shield: sheathedShield(pose, weapon.shield) } : {};
  return weapon.grip === 'dual' ? { ...pose, blade, offBlade: sheathedBlade(pose, weapon, true), ...shield } : { ...pose, blade, ...shield };
}

/**
 * A dual Weapon's off sword as `later` holds it, the left hand never letting go: where it lay in `held` against the left forearm
 * (elbow to hand) and upper arm, carried with them. Render-only (a Death Ragdoll's, which falls with only the sword hand's Weapon).
 */
export function offSwordIn(held: SkeletonPose, later: SkeletonPose): BladeTransform | undefined {
  const b = held.offBlade;
  if (!b) return undefined;
  const frameOf = (p: SkeletonPose) => {
    const j = p.joints;
    const x = unit(sub(j.leftHand, j.leftElbow));
    const arm = sub(j.leftElbow, j.leftShoulder);
    const zRaw = { x: x.y * arm.z - x.z * arm.y, y: x.z * arm.x - x.x * arm.z, z: x.x * arm.y - x.y * arm.x };
    const z = Math.hypot(zRaw.x, zRaw.y, zRaw.z) < 1e-6 ? unit({ x: -x.z, y: 0, z: x.x }) : unit(zRaw);
    const y = { x: z.y * x.z - z.z * x.y, y: z.z * x.x - z.x * x.z, z: z.x * x.y - z.y * x.x };
    return { o: j.leftHand, x, y, z };
  };
  const a = frameOf(held);
  const c = frameOf(later);
  const dot = (u: Vec3, v: Vec3) => u.x * v.x + u.y * v.y + u.z * v.z;
  const local = (v: Vec3) => ({ x: dot(v, a.x), y: dot(v, a.y), z: dot(v, a.z) });
  const world = (v: Vec3) => ({ x: c.x.x * v.x + c.y.x * v.y + c.z.x * v.z, y: c.x.y * v.x + c.y.y * v.y + c.z.y * v.z, z: c.x.z * v.x + c.y.z * v.y + c.z.z * v.z });
  const at = (p: Vec3) => {
    const w = world(local(sub(p, a.o)));
    return { x: c.o.x + w.x, y: c.o.y + w.y, z: c.o.z + w.z };
  };
  return { hilt: at(b.hilt), tip: at(b.tip), edge: world(local(b.edge)) };
}

/** How far (m) behind the chest joint a Sheathed shield's back lies: on the shoulder blades. */
const SHIELD_ON_BACK = 0.14;

/** A Sheathed Fighter's shield, slung across its back between the shoulders, facing backward. Render-only, like the Weapon in its slot. */
export function sheathedShield(pose: SkeletonPose, shield: WeaponShield): ShieldFrame {
  const j = pose.joints;
  const across = sub(j.rightShoulder, j.leftShoulder);
  const spine = sub(j.chest, j.pelvis);
  const up = unit(spine);
  const back = unit({ x: across.y * spine.z - across.z * spine.y, y: across.z * spine.x - across.x * spine.z, z: across.x * spine.y - across.y * spine.x });
  const out = SHIELD_ON_BACK + shield.thickness / 2;
  // A little below the chest joint, so the rim clears the head.
  const centre = { x: j.chest.x + back.x * out - up.x * 0.12, y: j.chest.y + back.y * out - up.y * 0.12, z: j.chest.z + back.z * out - up.z * 0.12 };
  return { centre, normal: back, up, radius: shield.radius, thickness: shield.thickness };
}
