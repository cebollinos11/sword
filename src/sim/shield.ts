/**
 * Where a shield is (docs/plans/sword-and-shield.md): strapped to the off forearm, its face turned forward as far as the forearm lets it. A pure function of
 * the solved Skeleton, so the Renderer draws it where the Simulation will have it once the shield Blocks (Stage 2).
 */
import type { JointName } from './skeleton';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from './vec';
import type { WeaponShield } from '../tuning';

/** A shield in the world: a disc `radius` across and `thickness` deep, centred on `centre`, its face toward `normal`, `up` along the forearm. */
export interface ShieldFrame {
  readonly centre: Vec3;
  /** Unit vector the face looks along (away from the body). */
  readonly normal: Vec3;
  /** Unit vector in the face's plane, from the elbow toward the hand. */
  readonly up: Vec3;
  readonly radius: number;
  readonly thickness: number;
}

/** Below this (m, per m of forearm), the forearm points along the torso's forward and the shield faces out from the chest instead. */
const DEGENERATE = 1e-3;

/** `v` with its component along the unit vector `axis` taken out. */
const across = (v: Vec3, axis: Vec3): Vec3 => sub(v, scale(axis, dot(v, axis)));

/**
 * The shield on `joints`: its centre `shield.along` back from the off hand along the forearm, pushed out from the forearm by `standoff`
 * plus half its thickness, facing as near the torso's forward (up the spine × across the shoulders) as the forearm lets it. Held across
 * the chest it faces forward; with the forearm pointing forward, out from the chest.
 */
export function shieldFrame(joints: Readonly<Record<JointName, Vec3>>, shield: WeaponShield): ShieldFrame {
  const up = normalize(sub(joints.leftHand, joints.leftElbow));
  const strap = sub(joints.leftHand, scale(up, shield.along));
  // The world is right-handed and the Fighter's frame mirrored into it (src/sim/skeleton.ts), so forward is up × right.
  const forward = normalize(cross(sub(joints.chest, joints.pelvis), sub(joints.rightShoulder, joints.leftShoulder)));
  const facing = across(forward, up);
  const normal = normalize(length(facing) > DEGENERATE ? facing : across(sub(strap, joints.chest), up), forward);
  return { centre: add(strap, scale(normal, shield.standoff + shield.thickness / 2)), normal, up, radius: shield.radius, thickness: shield.thickness };
}
