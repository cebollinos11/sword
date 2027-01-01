import type { LocalController } from '../controllers';

/**
 * Wheel events closer together than this (ms) belong to one scroll: only its first event, or one turning the other
 * way, is a notch. A trackpad or a free-spinning wheel sends a stream of events for one flick, and that is one Wheel Attack.
 */
export const WHEEL_SCROLL_GAP_MS = 150;

export interface LocalInputBinding {
  /** Feed events to the Controller only while true (the menu is closed). */
  enabled: boolean;
  dispose(): void;
}

export interface LocalInputOptions {
  /** Whether mouse movement turns the camera and gestures now (default always): false while a panel with a cursor of its own is open. Keys still count. */
  readonly mouseLook?: () => boolean;
}

/**
 * Feeds browser mouse/key events to a Local Controller. Left mouse = attack,
 * right mouse = block, mouse movement = gesture + camera turn (pointer lock is
 * requested on the first click so the mouse never leaves the window), mouse wheel up / down
 * = queue a quick Overhead / Thrust Attack, WASD walk (knocked down, A, D or S = Recovery Roll), X = Attack Feint (into the last gesture, or the opposite Direction if that is the swing's), Space = Jump (with S held: Backflip; with A or D alone held: Cartwheel), F = Kick, E = throw a dagger (held: hold it back, let go to throw), C or Left Ctrl = crouch (held), Q = held coils a Whirlwind to the side of the last horizontal gesture (sent on every Tick it is held), letting go once armed Spins, sooner cancels (with another Weapon, the press is its own Special). Losing focus lets go of everything.
 */
export function bindLocalInput(local: LocalController, canvas: HTMLCanvasElement, { mouseLook = () => true }: LocalInputOptions = {}): LocalInputBinding {
  const binding: LocalInputBinding = { enabled: false, dispose };
  const button = (b: number) => (b === 0 ? 'attack' : b === 2 ? 'block' : null);

  const onMouseDown = (e: MouseEvent) => {
    if (!binding.enabled) return;
    if (document.pointerLockElement !== canvas) {
      // Some browsers refuse (or have no) pointer lock; play on with plain mouse movement then.
      try {
        void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      } catch {
        /* no pointer lock */
      }
    }
    // Keyboard Lock (which keeps Ctrl+W from closing the tab) only works in fullscreen, and only where it exists.
    if ('keyboard' in navigator && !document.fullscreenElement) {
      try {
        void Promise.resolve(document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => undefined);
      } catch {
        /* no fullscreen */
      }
    }
    const b = button(e.button);
    if (b) local.buttonDown(b);
    e.preventDefault();
  };
  const onMouseUp = (e: MouseEvent) => {
    const b = button(e.button);
    if (b) local.buttonUp(b);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (binding.enabled && mouseLook()) local.mouseMove(e.movementX, e.movementY);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!binding.enabled || e.repeat) return;
    // Space would scroll the page (or press a focused button).
    if (e.code === 'Space') e.preventDefault();
    local.keyDown(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => local.keyUp(e.code);
  const onBlur = () => local.releaseAll();
  // Ctrl+W (closing the tab) cannot be cancelled from a key handler. In fullscreen Chromium lets the page take the
  // keys with Keyboard Lock (the first click goes fullscreen for it); elsewhere, closing mid-Match at least asks first.
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!binding.enabled) return;
    e.preventDefault();
    e.returnValue = '';
  };
  const syncKeyboardLock = () => {
    const keyboard = (navigator as Navigator & { keyboard?: { lock(codes?: string[]): Promise<void>; unlock(): void } }).keyboard;
    if (!keyboard) return;
    // Every key: with Ctrl held, A S D F E R Q X would also be browser shortcuts (Ctrl+F finds, Ctrl+R reloads).
    if (document.fullscreenElement) void keyboard.lock().catch(() => undefined);
    else keyboard.unlock();
  };
  const onContextMenu = (e: Event) => e.preventDefault();
  let lastWheel = { at: -Infinity, sign: 0 };
  const onWheel = (e: WheelEvent) => {
    if (!binding.enabled) return;
    // Never scroll or zoom the page while playing.
    e.preventDefault();
    const sign = Math.sign(e.deltaY);
    if (sign === 0) return;
    const scroll = { at: e.timeStamp, sign };
    const sameScroll = scroll.at - lastWheel.at < WHEEL_SCROLL_GAP_MS && sign === lastWheel.sign;
    lastWheel = scroll;
    if (!sameScroll) local.wheel(sign < 0 ? 'Overhead' : 'Thrust');
  };

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('fullscreenchange', syncKeyboardLock);
  syncKeyboardLock();

  function dispose(): void {
    canvas.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('fullscreenchange', syncKeyboardLock);
  }

  return binding;
}
