/**
 * The camera of every Match's screen (`duelScreen`, `battleScreen`), render only: behind the local Player's own Fighter (`behind`: swung round to
 * the side in a Bind), an orbit round something it watches, or the Fall Shot as it falls; then, once a frame and wherever the screen placed it,
 * the first-person view and the shakes (`finish`). What it watches, and the flights between, are each screen's own.
 */
import type { FighterState, SimState } from '../sim';
import type { CameraTuning, TuningData } from '../tuning';
import { BindCamera } from '../render/bindCamera';
import { FallShot } from '../render/fallShot';
import { firstPersonBlocked } from '../render/firstPerson';
import { FovShift } from '../render/fovShift';
import { cameraForHeight, placeOrbitCamera, placeThirdPersonCamera, type CameraTarget } from '../render/thirdPersonCamera';
import { lerpPosition } from './framing';
import type { Shell } from './screen';

/** The last two Duel states a frame is drawn between (`alpha` of the way), and the local Player's Fighter in them. */
export interface CameraFrame {
  readonly before: SimState;
  readonly duel: SimState;
  readonly me: number;
  readonly alpha: number;
  /** Seconds since the last frame, 0 while paused. */
  readonly seconds: number;
}

export class FollowCamera {
  /** The camera's stay with the local Player's body as it falls: the screen says when (`update`) and where it goes on to (`settle`). */
  readonly fall = new FallShot();
  private readonly bind = new BindCamera();
  private readonly fov = new FovShift();
  /** `behind` placed the camera this frame. */
  private own = false;

  constructor(private readonly shell: Pick<Shell, 'renderer' | 'local' | 'tuning' | 'firstPerson' | 'shake'>) {}

  /** The view's width for the local Player's Fighter `f` (its Specials widen it), or the plain one for undefined. Before the camera is placed: its collider keeps the near plane, as wide as the view, out of the walls. */
  lens(seconds: number, f: FighterState | undefined, tuning: TuningData): void {
    this.shell.renderer.shiftFov(f ? this.fov.update(seconds, f, tuning, this.shell.tuning.camera) : this.fov.reset());
  }

  /** Behind the local Player's own Fighter, turned with the mouse, and in a Bind swung round to the side of the two. */
  behind({ before, duel, me, alpha, seconds }: CameraFrame): void {
    this.behindAt(duel.fighters[me], lerpPosition(before, duel, me, alpha), this.shell.local.yaw, this.shell.local.pitch);
    this.own = true;
    this.bind.update(seconds, before, duel, me, alpha);
    this.bind.apply(this.shell.renderer.camera, this.shell.tuning.camera, this.shell.renderer.collider);
  }

  /** Where `behind` sits for Fighter `f` standing at `at`, looking along `yaw` and `pitch`: its place alone. */
  behindAt(f: FighterState | undefined, at: CameraTarget, yaw: number, pitch: number): void {
    const { renderer, tuning } = this.shell;
    placeThirdPersonCamera(renderer.camera, cameraForHeight(tuning.camera, f?.size?.height ?? 1), at, yaw, pitch, renderer.collider);
  }

  /** Round `at`, turned with the mouse, with `setup`'s distances (default the tuned ones). */
  orbit(at: CameraTarget, setup: CameraTuning = this.shell.tuning.camera): void {
    const { renderer, local } = this.shell;
    placeOrbitCamera(renderer.camera, setup, at, local.yaw, renderer.collider);
  }

  /** The Fall Shot, while it is on, round the local Player's body. */
  body({ before, duel, me, alpha }: CameraFrame): void {
    const { renderer, tuning, local } = this.shell;
    this.fall.place(renderer.camera, tuning.camera, duel.fighters[me]!, lerpPosition(before, duel, me, alpha), local.yaw, renderer.collider);
  }

  /**
   * Once the camera is placed: into the local Player's eyes in first person (P), if it is their `own` Fighter's view (out of it again while the Fighter
   * Whirlwinds, is knocked down or falls, `firstPersonBlocked`), then the jolts of the Hits.
   */
  finish({ before, duel, me, alpha, seconds }: CameraFrame, own: boolean): void {
    const { renderer, local, tuning, firstPerson, shake } = this.shell;
    if (!this.own) this.bind.reset();
    this.own = false;
    const f = duel.fighters[me];
    firstPerson.update(seconds, !own || firstPersonBlocked(f));
    firstPerson.apply(renderer.camera, own ? renderer.headOf(before, duel, me, alpha) : null, lerpPosition(before, duel, me, alpha), local.yaw, local.pitch, f?.size?.height ?? 1);
    renderer.setFirstPerson(own && firstPerson.hidesBody ? me : -1);
    shake.update(seconds);
    shake.apply(renderer.camera, tuning.camera.shake);
  }

  /** Something else has the camera (the Final Blow Shot, looking at `at`): nothing left over from before. */
  release(at: CameraTarget): void {
    const { renderer, firstPerson } = this.shell;
    this.bind.reset();
    this.fall.update(0, null, renderer.camera, 0);
    renderer.shiftFov(this.fov.reset());
    firstPerson.reset();
    firstPerson.apply(renderer.camera, null, at, 0, 0);
    renderer.setFirstPerson(-1);
  }
}
