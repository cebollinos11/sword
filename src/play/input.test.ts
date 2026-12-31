import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalController } from '../controllers';
import { bindLocalInput } from './input';

/** Enough of a page for `bindLocalInput`: event targets, and mouse and key events with only what it reads. */
const mouse = (movementX: number, movementY = 0) => Object.assign(new Event('mousemove'), { movementX, movementY });
const key = (code: string) => Object.assign(new Event('keydown'), { code, repeat: false });

describe('bindLocalInput', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', new EventTarget());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leaves the Fighter alone while a panel has the mouse, but not its keys, and turns it again after', () => {
    const local = new LocalController();
    let panel = false;
    const input = bindLocalInput(local, new EventTarget() as HTMLCanvasElement, { mouseLook: () => !panel });
    input.enabled = true;
    window.dispatchEvent(mouse(-40));
    const { yaw, pitch } = local;
    expect(yaw).not.toBe(0);

    panel = true;
    window.dispatchEvent(mouse(200, 90));
    window.dispatchEvent(key('KeyW'));
    expect([local.yaw, local.pitch]).toEqual([yaw, pitch]);
    // The last gesture before the panel opened is still the Attack's Direction.
    local.buttonDown('attack');
    const intent = local.sample();
    expect(intent.direction).toBe('Left');
    expect(Math.hypot(intent.move.x, intent.move.z)).toBeCloseTo(1);

    panel = false;
    window.dispatchEvent(mouse(30));
    expect(local.yaw).not.toBe(yaw);
    input.dispose();
  });
});
