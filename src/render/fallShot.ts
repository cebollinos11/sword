/**
 * The Fall Shot (render only): as the player's own Fighter falls while the fight goes on, the camera stays with it. It draws back,
 * without a cut, from wherever it was to an orbit round the body (and the killer, if near), turned with the mouse, so the player sees
 * what felled them; only then does it fly on to whatever its screen watches next (`settle`), again without a cut.
 */
import * as THREE from 'three';
import type { FighterState } from '../sim';
import type { CameraTuning } from '../tuning';
import type { CameraCollider } from './cameraCollider';
import { easeInOut, flightCamera } from './takeoverView';
import { placeOrbitCamera, type CameraTarget } from './thirdPersonCamera';

/** A killer standing further than this (m) from the body is left out of the framing. */
const FRAME_BOTH_WITHIN = 6;
/** How long (s) the camera takes to draw back to its orbit. */
const DRAW_BACK_SECONDS = 0.8;

interface Pose {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
}

const poseOf = (camera: THREE.PerspectiveCamera): Pose => ({ position: camera.position.clone(), quaternion: camera.quaternion.clone() });

/** What the shot's camera orbits: the body at `at`, or the middle of it and its killer (where the blow came from) if that is near. */
export function fallCentre(f: FighterState, at: CameraTarget): CameraTarget {
  const from = f.death?.blow?.from;
  if (!from) return at;
  const [dx, dz] = [from.x - f.position.x, from.z - f.position.z];
  return Math.hypot(dx, dz) < FRAME_BOTH_WITHIN ? { ...at, x: at.x + dx / 2, z: at.z + dz / 2 } : at;
}

export class FallShot {
  /** The Fighter was seen up in the fight, so its fall is news (not a body already lying as the screen opened). */
  private standing = false;
  /** The fall being shown: where the camera set off from, and the seconds since. */
  private fall: { readonly from: Pose; elapsed: number } | null = null;
  /** The flight on from the body: where the camera set off from, and the seconds since. */
  private flight: { readonly from: Pose; elapsed: number } | null = null;

  /**
   * Once a frame, before the camera is placed (it still stands where the last frame left it): the player's own Fighter `f` (null: the fight is over, or
   * another shot is on), and how long the camera stays with its body (`hold`, s). Returns whether the shot is on: then `place` places the camera.
   */
  update(seconds: number, f: FighterState | null, camera: THREE.PerspectiveCamera, hold: number): boolean {
    if (!f?.death) {
      // Up, back up (revived, a takeover, a fall a Rollback undid) or no fight: no shot, and none left over.
      this.reset();
      this.standing = f !== null && !f.benched;
      return false;
    }
    if (this.standing) {
      this.standing = false;
      this.fall = { from: poseOf(camera), elapsed: 0 };
    } else if (this.fall) this.fall.elapsed += seconds;
    if (this.fall && this.fall.elapsed >= hold) {
      this.fall = null;
      this.flight = { from: poseOf(camera), elapsed: 0 };
    } else if (this.flight) this.flight.elapsed += seconds;
    return this.fall !== null;
  }

  /** Whether the shot is on and less than `seconds` old: the screen keeps what would cover the body (a choice's cards) off it. */
  within(seconds: number): boolean {
    return this.fall !== null && this.fall.elapsed < seconds;
  }

  /** The shot is on: draw the camera back to its orbit round the body `f`, whose feet are drawn at `at`, along `yaw`. */
  place(camera: THREE.PerspectiveCamera, setup: CameraTuning, f: FighterState, at: CameraTarget, yaw: number, collider?: CameraCollider): void {
    placeOrbitCamera(camera, setup, fallCentre(f, at), yaw, collider);
    if (!this.fall) return;
    const t = easeInOut(this.fall.elapsed / DRAW_BACK_SECONDS);
    // From a copy: `slerpQuaternions` writes its first quaternion into the camera's before it reads the second.
    const to = poseOf(camera);
    camera.position.lerpVectors(this.fall.from.position, to.position, t);
    camera.quaternion.slerpQuaternions(this.fall.from.quaternion, to.quaternion, t);
  }

  /** The shot is over and the screen has placed the camera on what it watches next: fly there from the body. */
  settle(camera: THREE.PerspectiveCamera): void {
    if (!this.flight) return;
    const to = poseOf(camera);
    if (flightCamera(this.flight.from.position, this.flight.from.quaternion, to.position, to.quaternion, this.flight.elapsed, camera)) this.flight = null;
  }

  /** Drop the shot and its flight: something else has the camera. */
  reset(): void {
    this.fall = null;
    this.flight = null;
  }
}
