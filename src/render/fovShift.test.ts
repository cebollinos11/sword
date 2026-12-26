import { describe, expect, it } from 'vitest';
import { createMatch, type Action, type FighterState } from '../sim';
import { loadTuningData } from '../tuning';
import { fovCue, FovShift } from './fovShift';

const tuning = loadTuningData();
const setup = tuning.camera;
const idle = createMatch(tuning, { bestOf: 3, arena: 'circle' }).duel.fighters[0]!;
const doing = (action: Action): FighterState => ({ ...idle, action });
const throwing = (phase: 'Wind-up' | 'Release') => doing({ kind: 'Throw', phase, startTick: 0 });
const swing = { kind: 'Attack', direction: 'Right', landed: false } as const;

describe('the FOV Shift', () => {
  it('narrows for what is aimed, until it is let go', () => {
    const wave = { name: 'Crescent Wave', ticks: 3 };
    expect(fovCue(throwing('Wind-up'), tuning)).toBe('aim');
    expect(fovCue(throwing('Release'), tuning)).toBeNull();
    expect(fovCue(doing({ ...swing, phase: 'Wind-up', wave }), tuning)).toBe('aim');
    expect(fovCue(doing({ ...swing, phase: 'Release', wave }), tuning)).toBeNull();
    expect(fovCue(doing({ kind: 'Cast', phase: 'Wind-up', name: 'Fan of Knives' }), tuning)).toBe('aim');
    expect(fovCue(doing({ kind: 'Hold', role: 'Holder', name: 'Suplex', phase: 'Carry', with: 1 }), tuning)).toBe('aim');
  });

  it('widens for a burst of power, and narrows on a Bind until the Weapon is torn away', () => {
    const whirl = { kind: 'Whirlwind', direction: 'Left', ticks: 0, armed: true, turn: 0 } as const;
    expect(fovCue(doing({ ...whirl, phase: 'Wind-up' }), tuning)).toBe('aim');
    expect(fovCue(doing({ ...whirl, phase: 'Spin' }), tuning)).toBe('power');
    expect(fovCue(doing({ kind: 'Cast', phase: 'Wind-up', name: 'Earthshaker' }), tuning)).toBe('power');
    const bind = { kind: 'Bind', role: 'Wrench', with: 1, direction: 'Left' } as const;
    expect(fovCue(doing(bind), tuning)).toBe('bind');
    expect(fovCue(doing({ ...bind, torn: true }), tuning)).toBeNull();
  });

  it('leaves an ordinary fight alone', () => {
    expect(fovCue(undefined, tuning)).toBeNull();
    expect(fovCue(idle, tuning)).toBeNull();
    expect(fovCue(doing({ ...swing, phase: 'Wind-up' }), tuning)).toBeNull();
  });

  it('eases in and back, with no jump, and holds still while frozen', () => {
    const fov = new FovShift();
    const run = (f: FighterState, frames: number) => {
      for (let k = 0; k < frames; k++) {
        const was = fov.degrees;
        expect(Math.abs(fov.update(1 / 60, f, tuning, setup) - was)).toBeLessThan(setup.fovAim * 0.25);
      }
      return fov.degrees;
    };
    const half = run(throwing('Wind-up'), 6);
    expect(half).toBeLessThan(0);
    expect(half).toBeGreaterThan(-setup.fovAim);
    expect(fov.update(0, throwing('Wind-up'), tuning, setup)).toBe(half);
    expect(run(throwing('Wind-up'), 90)).toBe(-setup.fovAim);
    expect(run(idle, 60)).toBe(0);
  });
});
