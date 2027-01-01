import { describe, expect, it } from 'vitest';
import { FACE_STEPS, LOOK_RADIANS_PER_PX, LocalController, MAX_LOOK_PITCH } from './local';

/** The Intent for the next Tick (the Local Controller ignores the state it is shown). */
function next(local: LocalController) {
  return local.sample();
}

describe('Local Controller', () => {
  it('sends a chosen Troop (or -1) on the next Intent only', () => {
    const local = new LocalController();
    expect(local.sample().troop).toBeUndefined();
    local.askTroop(2);
    expect(local.sample().troop).toBe(2);
    expect(local.sample().troop).toBeUndefined();
    local.askTroop(-1);
    expect(local.sample().troop).toBe(-1);
  });

  it.each([
    [['KeyA'], true, false],
    [['KeyD'], true, false],
    [['KeyW', 'KeyA'], false, false],
    [['KeyS', 'KeyA'], false, true],
    [['KeyS'], false, true],
    [['KeyA', 'KeyD'], false, false],
    [[], false, false],
  ] as const)('Space with %j held asks for a Cartwheel: %s, a Backflip: %s', (keys, cartwheel, backflip) => {
    const local = new LocalController();
    for (const k of keys) local.keyDown(k);
    expect(local.sample()).not.toHaveProperty('cartwheel');
    local.keyDown('Space');
    const intent = local.sample();
    expect([intent.jump, intent.cartwheel ?? false, intent.backflip ?? false]).toEqual([true, cartwheel, backflip]);
    expect(local.sample()).not.toHaveProperty('cartwheel');
  });

  it.each([
    [['KeyA'], true],
    [['KeyD'], true],
    [['KeyS'], true],
    [['KeyW'], false],
    [['KeyW', 'KeyS'], false],
    [['KeyA', 'KeyD'], false],
    [[], false],
  ] as const)('%j held asks for a Recovery Roll: %s', (keys, roll) => {
    const local = new LocalController();
    for (const k of keys) local.keyDown(k);
    expect(local.sample().roll ?? false).toBe(roll);
  });

  it('defaults to an Overhead Attack when the mouse has never moved', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    expect(next(local)).toMatchObject({ attack: true, block: false, direction: 'Overhead' });
  });

  it.each([
    ['Left', -40, 0],
    ['Right', 40, 0],
    ['Overhead', 0, -40],
    ['Thrust', 0, 40],
  ] as const)('a mouse movement before the press chooses the %s Direction', (direction, dx, dy) => {
    const local = new LocalController();
    local.mouseMove(dx, dy);
    local.buttonDown('attack');
    expect(next(local)).toMatchObject({ attack: true, direction });
  });

  it('uses only the most recent mouse movement, along its dominant axis', () => {
    const local = new LocalController();
    local.mouseMove(-40, 0);
    local.mouseMove(10, 35);
    local.buttonDown('attack');
    expect(next(local).direction).toBe('Thrust');
  });

  it('ignores mouse jitter too small to be a gesture', () => {
    const local = new LocalController();
    local.mouseMove(-40, 0);
    local.mouseMove(1, 1);
    local.buttonDown('attack');
    expect(next(local).direction).toBe('Left');
  });

  it('builds a gesture from many small pointer-lock movements', () => {
    const local = new LocalController();
    for (let i = 0; i < 10; i++) local.mouseMove(2, 0);
    local.buttonDown('attack');
    expect(next(local).direction).toBe('Right');
  });

  it('keeps the last Direction when the mouse has not moved since the last Action', () => {
    const local = new LocalController();
    local.mouseMove(40, 0);
    local.buttonDown('attack');
    next(local);
    local.buttonUp('attack');
    next(local);
    local.buttonDown('attack');
    expect(next(local)).toMatchObject({ attack: true, direction: 'Right' });
  });

  it('keeps attack held for as long as the button is held (a held Wind-up), then lets go (Release)', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    for (let t = 0; t < 30; t++) expect(next(local).attack).toBe(true);
    local.buttonUp('attack');
    expect(next(local).attack).toBe(false);
  });

  it('does not lose a click that is pressed and released between two Ticks', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    local.buttonUp('attack');
    expect(next(local).attack).toBe(true);
    expect(next(local).attack).toBe(false);
  });

  it('locks the Direction while attack is held, so turning the camera mid-Wind-up is not a Feint', () => {
    const local = new LocalController();
    local.mouseMove(0, -40);
    local.buttonDown('attack');
    next(local);
    local.mouseMove(80, 0);
    expect(next(local)).toMatchObject({ attack: true, direction: 'Overhead' });
  });

  it('a mouse movement during a held Attack chooses the Direction of the next press', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    next(local);
    local.mouseMove(-40, 0);
    local.buttonUp('attack');
    next(local);
    local.buttonDown('attack');
    expect(next(local).direction).toBe('Left');
  });

  it('re-aiming a held Attack at the most recent gesture is an Attack Feint (what a touch swipe or gamepad flick does)', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    next(local);
    local.mouseMove(40, 0);
    local.feint();
    expect(next(local)).toMatchObject({ attack: true, direction: 'Right' });
  });

  it('right mouse blocks in the Direction of the most recent mouse gesture', () => {
    const local = new LocalController();
    local.mouseMove(0, 40);
    local.buttonDown('block');
    expect(next(local)).toMatchObject({ block: true, attack: false, direction: 'Thrust' });
    local.buttonUp('block');
    expect(next(local).block).toBe(false);
  });

  it('right mouse during a held Wind-up blocks in the newly gestured Direction (a Block Feint)', () => {
    const local = new LocalController();
    local.buttonDown('attack');
    next(local);
    local.mouseMove(-40, 0);
    local.buttonDown('block');
    expect(next(local)).toMatchObject({ attack: true, block: true, direction: 'Left' });
  });

  describe('movement and facing', () => {
    it('stands still and faces the camera yaw when nothing is pressed', () => {
      const local = new LocalController();
      expect(next(local)).toMatchObject({ move: { x: 0, z: 0 }, face: 0, attack: false, block: false });
    });

    it('walks with WASD relative to where the camera looks (yaw 0 looks along +z, right is -x)', () => {
      const local = new LocalController();
      local.keyDown('KeyW');
      expect(next(local).move).toEqual({ x: 0, z: 1 });
      local.keyUp('KeyW');
      local.keyDown('KeyD');
      expect(next(local).move.x).toBeCloseTo(-1);
      local.keyUp('KeyD');
      local.keyDown('KeyS');
      local.keyDown('KeyA');
      const back = next(local).move;
      expect(back.x).toBeCloseTo(Math.SQRT1_2);
      expect(back.z).toBeCloseTo(-Math.SQRT1_2);
    });

    it('turns the camera with horizontal mouse movement: moving right turns right', () => {
      const local = new LocalController();
      local.mouseMove(100, 0);
      local.keyDown('KeyW');
      const intent = next(local);
      expect(intent.face).toBeCloseTo(-100 * LOOK_RADIANS_PER_PX, 2);
      expect(intent.move.x).toBeLessThan(0);
    });

    it('vertical mouse movement chooses a Direction but does not turn', () => {
      const local = new LocalController();
      local.mouseMove(0, -200);
      expect(next(local).face).toBe(0);
    });

    it('vertical mouse movement tilts the camera: up looks up, down looks down, within MAX_LOOK_PITCH', () => {
      const local = new LocalController();
      local.mouseMove(0, -100);
      expect(next(local).pitch).toBeCloseTo(100 * LOOK_RADIANS_PER_PX, 2);
      local.mouseMove(0, 300);
      expect(next(local).pitch).toBeCloseTo(-200 * LOOK_RADIANS_PER_PX, 2);
      for (let i = 0; i < 100; i++) local.mouseMove(0, 300);
      expect(local.pitch).toBe(-MAX_LOOK_PITCH);
      local.setYaw(0);
      expect(next(local).pitch).toBe(0);
    });

    it('starts from a given yaw (the Fighter facing at the start of a Duel)', () => {
      const local = new LocalController();
      local.setYaw(Math.PI);
      local.keyDown('KeyW');
      const intent = next(local);
      expect(intent.face).toBeCloseTo(Math.PI, 3);
      expect(intent.move.z).toBeCloseTo(-1);
    });

    it('sends face on a fixed grid, so the same aim is always the exact same number', () => {
      const local = new LocalController();
      local.mouseMove(37.3, 0);
      const steps = (next(local).face! * FACE_STEPS) / (2 * Math.PI);
      expect(steps).toBe(Math.round(steps));
    });

    it('keeps the facing in (-pi, pi] however far the mouse turns', () => {
      const local = new LocalController();
      for (let i = 0; i < 100; i++) local.mouseMove(-300, 0);
      const face = next(local).face!;
      expect(face).toBeGreaterThan(-Math.PI);
      expect(face).toBeLessThanOrEqual(Math.PI);
    });

    it('the X key Feints a held Attack into the most recent mouse gesture', () => {
      const local = new LocalController();
      local.mouseMove(-40, 0);
      local.buttonDown('attack');
      expect(next(local).direction).toBe('Left');
      local.mouseMove(0, 40);
      local.keyDown('KeyX');
      expect(next(local)).toMatchObject({ attack: true, direction: 'Thrust' });
    });

    it('X with a gesture the same as the swing Feints into the opposite Direction, and pressed again back into the gesture', () => {
      for (const [from, to] of [['Left', 'Right'], ['Right', 'Left'], ['Overhead', 'Thrust'], ['Thrust', 'Overhead']] as const) {
        const local = new LocalController();
        local.aim(from);
        local.buttonDown('attack');
        next(local);
        local.keyDown('KeyX');
        expect(next(local).direction).toBe(to);
        local.keyDown('KeyX');
        expect(next(local).direction).toBe(from);
      }
    });

    it('X on a Flail (no Thrust) with no new gesture Feints its Overhead into a Left', () => {
      const flail = { action: { kind: 'Idle' }, weapon: 'Flail' } as const;
      // An Overhead, a Thrust asked for (swung as an Overhead), and an Overhead with Thrust gestured since: each the same swing.
      for (const [from, gesture] of [['Overhead', 'Overhead'], ['Thrust', 'Thrust'], ['Overhead', 'Thrust']] as const) {
        const local = new LocalController();
        local.watchWeapons((weapon) => (weapon === 'Flail' ? ['Overhead', 'Left', 'Right'] : undefined));
        local.aim(from);
        local.buttonDown('attack');
        local.sample(flail);
        local.aim(gesture);
        local.keyDown('KeyX');
        expect(local.sample(flail).direction).toBe('Left');
      }
    });

    it('X on a Flail still Feints into a gestured side', () => {
      const local = new LocalController();
      local.watchWeapons((weapon) => (weapon === 'Flail' ? ['Overhead', 'Left', 'Right'] : undefined));
      const flail = { action: { kind: 'Idle' }, weapon: 'Flail' } as const;
      local.aim('Overhead');
      local.buttonDown('attack');
      local.sample(flail);
      local.aim('Right');
      local.keyDown('KeyX');
      expect(local.sample(flail).direction).toBe('Right');
    });

    it('Q on a Weapon with every Direction swaps a repeated Overhead for a Thrust', () => {
      const local = new LocalController();
      local.watchWeapons(() => undefined);
      const sword = { action: { kind: 'Idle' }, weapon: 'Longsword' } as const;
      local.aim('Overhead');
      local.buttonDown('attack');
      local.sample(sword);
      local.keyDown('KeyX');
      expect(local.sample(sword).direction).toBe('Thrust');
    });

    it('Q does nothing without a held Attack, and leaves the gesture aim alone', () => {
      const local = new LocalController();
      local.mouseMove(40, 0);
      local.keyDown('KeyX');
      local.buttonDown('attack');
      expect(next(local).direction).toBe('Right');
    });

    it('lets go of everything when focus is lost', () => {
      const local = new LocalController();
      local.keyDown('KeyW');
      local.buttonDown('attack');
      next(local);
      local.releaseAll();
      expect(next(local)).toMatchObject({ move: { x: 0, z: 0 }, attack: false, block: false });
    });
  });

  describe('touch', () => {
    it('a touch swipe aims the next press without turning the camera', () => {
      const local = new LocalController();
      local.aim('Right');
      local.buttonDown('attack');
      expect(next(local)).toMatchObject({ attack: true, direction: 'Right', face: 0 });
    });

    it('a look drag turns the camera but is not a Direction gesture', () => {
      const local = new LocalController();
      local.look(400);
      local.buttonDown('attack');
      const intent = next(local);
      expect(intent.direction).toBe('Overhead');
      expect(intent.face).toBeLessThan(0);
    });

    it('re-aiming a held Attack and feinting changes its Direction', () => {
      const local = new LocalController();
      local.aim('Left');
      local.buttonDown('attack');
      next(local);
      local.aim('Thrust');
      local.feint();
      expect(next(local).direction).toBe('Thrust');
    });
  });
});

describe('Local Controller: Jump', () => {
  it('Space Jumps once per press, on one Tick, however long it is held', () => {
    const c = new LocalController();
    expect(c.sample().jump).toBeUndefined();
    c.keyDown('Space');
    expect(c.sample().jump).toBe(true);
    expect(c.sample().jump).toBeUndefined();
    c.keyUp('Space');
    expect(c.sample().jump).toBeUndefined();
    // A tap shorter than a Tick still Jumps.
    c.keyDown('Space');
    c.keyUp('Space');
    expect(c.sample().jump).toBe(true);
  });

  it('a Jump does not change the Direction the next Attack takes', () => {
    const c = new LocalController();
    c.mouseMove(-200, 0);
    c.keyDown('Space');
    c.sample();
    c.buttonDown('attack');
    expect(c.sample().direction).toBe('Left');
  });
});

describe('Local Controller: Crouch', () => {
  it('C or Left Ctrl crouches on every Tick it is held', () => {
    const c = new LocalController();
    expect(c.sample().crouch).toBeUndefined();
    c.keyDown('KeyC');
    expect(c.sample().crouch).toBe(true);
    expect(c.sample().crouch).toBe(true);
    c.keyUp('KeyC');
    expect(c.sample().crouch).toBeUndefined();
    c.keyDown('ControlLeft');
    expect(c.sample().crouch).toBe(true);
    c.keyUp('ControlLeft');
    expect(c.sample().crouch).toBeUndefined();
    c.keyDown('ControlRight');
    expect(c.sample().crouch).toBeUndefined();
  });

  it('losing focus lets go of the crouch', () => {
    const c = new LocalController();
    c.keyDown('KeyC');
    c.releaseAll();
    expect(c.sample().crouch).toBeUndefined();
  });

  it('crouching does not disturb the Direction an Attack is aimed in', () => {
    const c = new LocalController();
    c.keyDown('KeyC');
    c.buttonDown('attack');
    expect(c.sample().attack).toBe(true);
  });
});

describe('Local Controller: Kick', () => {
  it('F Kicks once per press, on one Tick, however long it is held', () => {
    const c = new LocalController();
    expect(c.sample().kick).toBeUndefined();
    c.keyDown('KeyF');
    expect(c.sample().kick).toBe(true);
    expect(c.sample().kick).toBeUndefined();
    c.keyUp('KeyF');
    expect(c.sample().kick).toBeUndefined();
    // A tap shorter than a Tick still Kicks.
    c.keyDown('KeyF');
    c.keyUp('KeyF');
    expect(c.sample().kick).toBe(true);
  });

  it('a Kick does not change the Direction the next Attack takes', () => {
    const c = new LocalController();
    c.mouseMove(-200, 0);
    c.keyDown('KeyF');
    c.sample();
    c.buttonDown('attack');
    expect(c.sample().direction).toBe('Left');
  });
});

describe('Local Controller: Whirlwind', () => {
  it('Q sends special on every Tick it is held, and nothing once let go', () => {
    const c = new LocalController();
    expect(c.sample().special).toBeUndefined();
    c.keyDown('KeyQ');
    expect(c.sample().special).toBe(true);
    expect(c.sample().special).toBe(true);
    c.keyUp('KeyQ');
    const idle = c.sample();
    expect(idle.special).toBeUndefined();
    expect('special' in idle).toBe(false);
  });

  it('a tap shorter than a Tick still reaches one sample', () => {
    const c = new LocalController();
    c.keyDown('KeyQ');
    c.keyUp('KeyQ');
    expect(c.sample().special).toBe(true);
    expect(c.sample().special).toBeUndefined();
  });

  it('coils to the side of the latest horizontal gesture, ignoring a later vertical one', () => {
    const c = new LocalController();
    c.mouseMove(-200, 0);
    c.mouseMove(0, -200);
    c.keyDown('KeyQ');
    expect(c.sample().direction).toBe('Left');
  });

  it('coils to the Right when the mouse never made a horizontal gesture', () => {
    const c = new LocalController();
    c.keyDown('KeyQ');
    expect(c.sample().direction).toBe('Right');
  });

  it('a swipe aimed Left or Right sets the side too', () => {
    const c = new LocalController();
    c.aim('Left');
    c.keyDown('KeyQ');
    expect(c.sample().direction).toBe('Left');
  });

  it('does not latch while attack is held, and leaves the next Attack gesture alone', () => {
    const c = new LocalController();
    c.mouseMove(0, -200);
    c.buttonDown('attack');
    c.mouseMove(-200, 0);
    c.keyDown('KeyQ');
    expect(c.sample().direction).toBe('Overhead');
    c.buttonUp('attack');
    c.keyUp('KeyQ');
    c.sample();
    c.buttonDown('attack');
    expect(c.sample().direction).toBe('Left');
  });

  it('releaseAll lets Q go', () => {
    const c = new LocalController();
    c.keyDown('KeyQ');
    c.sample();
    c.releaseAll();
    expect(c.sample().special).toBeUndefined();
  });
});

describe('Local Controller: Sheathe', () => {
  it('Left Shift Sheathes (or Draws) once per press, on one Tick, however long it is held', () => {
    const c = new LocalController();
    expect(c.sample().sheathe).toBeUndefined();
    c.keyDown('ShiftLeft');
    expect(c.sample().sheathe).toBe(true);
    expect(c.sample().sheathe).toBeUndefined();
    c.keyUp('ShiftLeft');
    expect(c.sample().sheathe).toBeUndefined();
    // A tap shorter than a Tick still Sheathes.
    c.keyDown('ShiftLeft');
    c.keyUp('ShiftLeft');
    expect(c.sample().sheathe).toBe(true);
  });

  it('a Sheathe does not change the Direction the next Attack takes', () => {
    const c = new LocalController();
    c.mouseMove(-200, 0);
    c.keyDown('ShiftLeft');
    c.sample();
    c.buttonDown('attack');
    expect(c.sample().direction).toBe('Left');
  });
});

describe('Local Controller: Throw', () => {
  it('E throws once per press, on one Tick, however long it is held', () => {
    const c = new LocalController();
    expect(c.sample().throw).toBeUndefined();
    c.keyDown('KeyE');
    expect(c.sample().throw).toBe(true);
    expect(c.sample().throw).toBeUndefined();
    c.keyUp('KeyE');
    expect(c.sample().throw).toBeUndefined();
    // A tap shorter than a Tick still throws.
    c.keyDown('KeyE');
    c.keyUp('KeyE');
    expect(c.sample().throw).toBe(true);
  });

  it('E held is sent as throwHeld on every Tick it is held, and not after it is let go', () => {
    const c = new LocalController();
    expect(c.sample().throwHeld).toBeUndefined();
    c.keyDown('KeyE');
    expect(c.sample()).toMatchObject({ throw: true, throwHeld: true });
    expect(c.sample().throwHeld).toBe(true);
    c.keyUp('KeyE');
    expect(c.sample().throwHeld).toBeUndefined();
    // A tap shorter than a Tick throws without holding.
    c.keyDown('KeyE');
    c.keyUp('KeyE');
    const tap = c.sample();
    expect(tap.throw).toBe(true);
    expect(tap.throwHeld).toBeUndefined();
  });

  it('sends the view it watches as sight while a Throw is pressed, held or winding up, and only then', () => {
    const c = new LocalController();
    c.watchSight(() => ({ from: { x: 0.12345, y: 2.4, z: -1.8 }, dir: { x: 0, y: -0.25, z: 0.968245 } }));
    expect(c.sample().sight).toBeUndefined();
    c.keyDown('KeyE');
    expect(c.sample().sight).toEqual({ from: { x: 0.123, y: 2.4, z: -1.8 }, dir: { x: 0, y: -0.25, z: 0.9682 } });
    expect(c.sample().sight).toBeDefined();
    c.keyUp('KeyE');
    expect(c.sample().sight).toBeUndefined();
    // A tap: the Wind-up that plays on after it still sends the sight, so the throw goes where the crosshair is as it leaves the hand.
    const windingUp = { action: { kind: 'Throw', phase: 'Wind-up', startTick: 0 } } as const;
    expect(c.sample(windingUp).sight).toBeDefined();
    expect(c.sample({ action: { ...windingUp.action, phase: 'Recovery' } }).sight).toBeUndefined();
  });

  it('losing focus lets go of E, and a throw does not change the Direction the next Attack takes', () => {
    const c = new LocalController();
    c.mouseMove(-200, 0);
    c.keyDown('KeyE');
    c.sample();
    c.releaseAll();
    c.buttonDown('attack');
    expect(c.sample().direction).toBe('Left');
    expect(c.sample().throw).toBeUndefined();
  });
});
