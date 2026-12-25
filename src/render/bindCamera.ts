import * as THREE from 'three';
import { wrapAngle } from '../math';
import type { SimState, Vec3 } from '../sim';
import type { CameraTuning } from '../tuning';
import type { CameraCollider } from './cameraCollider';

/** How long (s) the camera takes to swing out to the shot: there by the time the circle is under way. */
export const BIND_SHOT_IN = 0.28;
/** How long (s) it takes to swing back once the Weapon is torn away: home before the winner, the first of the two, can act again. */
export const BIND_SHOT_BACK = 0.3;
/** The same when the player's Fighter is free at once (the Bind was broken): it needs its view back. */
export const BIND_SHOT_BROKEN = 0.12;
/** The shot looks at this height (m) over the feet: the chests, where the blades cross. */
const LOOK_HEIGHT = 1.25;
/** From this share of the way out on, the camera is held clear of the Arena in full. */
const CLEAR_FROM = 0.4;
/** The other side is taken when a solid lets the camera go this much (m) farther there. */
const ROOMIER = 0.3;

const eye = new THREE.Vector3();
const clear = new THREE.Vector3();
const middle = new THREE.Vector3();
const shotTurn = new THREE.Quaternion();
const looking = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * The Bind Shot (docs/plans/disarm.md): while the player's own Fighter is in a Bind, which it can neither walk nor turn in, its third-person camera
 * swings round to a low view from the side of both, and is back behind it by the time either can act. Render only, read from the state every
 * frame, in real time (nothing is slowed or cut), so a Rollback that takes the Bind back just swings it home. The player's aim is left alone, so
 * the view comes back to where the mouse points by then.
 */
export class BindCamera {
  /** 0: behind the Fighter, 1: at the shot, between: on the way. */
  private t = 0;
  /** What is shot: the middle of the two (at their feet), and the yaw from the player's Fighter to the other. */
  private centre: Vec3 | null = null;
  private line = 0;
  /** Which side it swings to: +1 leaves the camera to the right of the line; null before it is chosen. */
  private side: 1 | -1 | null = null;

  /** How far toward the shot the camera is (0 to 1), eased. */
  get blend(): number {
    return smooth(this.t);
  }

  /** Straight back behind the Fighter, with no swing (a cut to another camera). */
  reset(): void {
    this.t = 0;
    this.centre = this.side = null;
  }

  /** `seconds` on: toward the shot while Fighter `me` is in a Bind whose Weapon is not torn away yet, else back. */
  update(seconds: number, before: SimState, now: SimState, me: number, alpha: number): void {
    const f = now.fighters[me];
    const a = f?.action;
    const other = a?.kind === 'Bind' && !a.torn ? now.fighters[a.with] : undefined;
    if (f && a?.kind === 'Bind' && other) {
      const [p, q] = [at(before, now, me, alpha), at(before, now, a.with, alpha)];
      this.centre = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
      this.line = Math.hypot(q.x - p.x, q.z - p.z) > 1e-6 ? Math.atan2(q.x - p.x, q.z - p.z) : f.facing;
      this.t = Math.min(1, this.t + seconds / BIND_SHOT_IN);
    } else if (this.t > 0) this.t = Math.max(0, this.t - seconds / (a?.kind === 'Idle' ? BIND_SHOT_BROKEN : BIND_SHOT_BACK));
    if (this.t === 0 && !other) this.reset();
  }

  /**
   * With the third-person camera already placed on `camera`: move it the blend's share of the way round the two to the shot, `setup.bindAngle` degrees
   * round from behind the player's Fighter, to the side with more room (`collider`), else the one it is on already.
   */
  apply(camera: THREE.PerspectiveCamera, setup: CameraTuning, collider?: CameraCollider): void {
    const { centre } = this;
    const b = this.blend;
    if (!centre || b <= 0 || setup.bindDistance <= 0) return;
    middle.set(centre.x, centre.y + LOOK_HEIGHT, centre.z);
    const dx = camera.position.x - centre.x;
    const dz = camera.position.z - centre.z;
    // Where it is, as an angle round from straight behind the player's Fighter (+ to the right of the line) and a distance.
    const home = Math.hypot(dx, dz);
    const from = wrapAngle(Math.atan2(dx, dz) - (this.line + Math.PI));
    const angle = (setup.bindAngle * Math.PI) / 180;
    const place = (round: number, distance: number, height: number, out: THREE.Vector3): THREE.Vector3 => {
      const yaw = this.line + Math.PI + round;
      return out.set(centre.x + Math.sin(yaw) * distance, height, centre.z + Math.cos(yaw) * distance);
    };
    const shot = (side: 1 | -1): THREE.Vector3 => {
      const p = place(side * angle, setup.bindDistance, centre.y + setup.bindHeight, new THREE.Vector3());
      collider?.pull(middle, p);
      return p;
    };
    if (this.side === null) {
      const near = from < 0 ? -1 : 1;
      const far = near === 1 ? -1 : 1;
      this.side = shot(far).distanceTo(middle) > shot(near).distanceTo(middle) + ROOMIER ? far : near;
    }
    // Round the two, not straight through them.
    const l = (u: number, v: number): number => u + (v - u) * b;
    place(l(from, this.side * angle), l(home, setup.bindDistance), l(camera.position.y, centre.y + setup.bindHeight), eye);
    if (collider) {
      collider.pull(middle, clear.copy(eye));
      eye.lerp(clear, Math.min(1, b / CLEAR_FROM));
    }
    camera.position.copy(eye);
    // It keeps the two in view all the way round: turned toward them from where it is, the more the nearer the shot.
    shotTurn.setFromRotationMatrix(looking.lookAt(eye, middle, UP));
    camera.quaternion.slerp(shotTurn, b);
  }
}

/** Fighter `i`'s feet between two Ticks. */
function at(before: SimState, now: SimState, i: number, alpha: number): Vec3 {
  const f = now.fighters[i]!;
  const g = before.fighters[i] ?? f;
  const l = (a: number, b: number): number => a + (b - a) * alpha;
  return { x: l(g.position.x, f.position.x), y: l(g.y, f.y), z: l(g.position.z, f.position.z) };
}
