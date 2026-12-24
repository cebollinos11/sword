import type { FighterState, SkeletonPose, Vec3 } from '../sim';

/**
 * The camera this close (m, at the standard Size) to the nearest joint of the player's own Fighter or closer: its body is not
 * drawn at all (its Weapon still is). The joints are bone centres, so this is a little over a body's thickness: any closer and the camera would be in it.
 */
export const CLOSE_CAMERA_HIDDEN = 0.3;
/** The camera this far (m, at the standard Size) from every joint or further: the body is drawn whole. Between, it is dithered. */
export const CLOSE_CAMERA_WHOLE = 0.75;

/**
 * How much of the player's own Fighter's body to draw (0 to 1, dithered between, `dither.ts`) with the camera at `eye`: less the closer the
 * camera comes to its body, as it does where the Camera Collider pulls it in (a Delver Floor's narrow Passages), so the view never
 * shows the model's inside. `height`: the Fighter's Size (1 = standard); a bigger body fades from further off.
 */
export function closeCameraFade(eye: Vec3, pose: SkeletonPose, height = 1): number {
  let nearest = Infinity;
  for (const j of Object.values(pose.joints)) {
    const d = (j.x - eye.x) ** 2 + (j.y - eye.y) ** 2 + (j.z - eye.z) ** 2;
    if (d < nearest) nearest = d;
  }
  const hidden = CLOSE_CAMERA_HIDDEN * height;
  const whole = CLOSE_CAMERA_WHOLE * height;
  const t = (Math.sqrt(nearest) - hidden) / (whole - hidden);
  return Math.min(1, Math.max(0, t));
}

/** One in a hold with the player fades from this many times as far off: it goes by the camera belly first, not joint by joint. */
export const PARTNER_FADE = 1.6;

/** Whether Fighter `i` is held by, holds, or was just thrown by Fighter `me`: a hold swings its body over the head, and so past the camera behind. */
export function inHoldWith(fighters: readonly FighterState[], i: number, me: number | undefined): boolean {
  const f = fighters[i]!;
  if (me === undefined || i === me) return false;
  return (f.action.kind === 'Hold' && f.action.with === me) || f.thrown?.by === me;
}
