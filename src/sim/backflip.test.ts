import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion } from '../tuning';
import { backflipFlightTicks } from './air';
import { BACKFLIP_LAND_MOTION, BACKFLIP_MOTION } from './actions';
import { secondsToTicks } from './constants';
import { createInitialState, IDLE_INTENT, step, type Intent, type SimState } from './index';
import type { FighterState } from './state';

const tuning = loadTuningData();
const { fall } = tuning;

/** A Backflip: Jump pressed with back held (the Player's Controller sends both). */
const FLIP: Partial<Intent> = { jump: true, backflip: true, move: { x: 0, z: -1 } };

const lone = (): SimState => createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }]);
const tick1 = (s: SimState, a: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...a }], tuning);
const me = (s: SimState): FighterState => s.fighters[0]!;

const GAP = 0.95;
const facing = (): SimState => createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: GAP }, facing: Math.PI }]);
const tick2 = (s: SimState, a: Partial<Intent> = {}, b: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...a }, { ...IDLE_INTENT, ...b }], tuning);

/** Run a lone Fighter's Backflip from its take-off until it is Idle again, sending `meanwhile` on every Tick after the first. */
function runFlip(meanwhile: Partial<Intent> = {}): { phases: string[]; states: SimState[] } {
  let s = tick1(lone(), FLIP);
  const phases: string[] = [];
  const states: SimState[] = [s];
  while (me(s).action.kind === 'Backflip') {
    const a = me(s).action;
    phases.push(a.kind === 'Backflip' ? a.phase : '');
    s = tick1(s, meanwhile);
    states.push(s);
    if (phases.length > 500) throw new Error('The Backflip never ended');
  }
  return { phases, states };
}

describe('Backflip', () => {
  it('Jump with back held from Idle leaps straight back and up, with no boost, as a Jump', () => {
    const s = tick1(lone(), FLIP);
    const f = me(s);
    expect(f.action).toEqual({ kind: 'Backflip', phase: 'Flip' });
    expect(f.motion.name).toBe(BACKFLIP_MOTION);
    expect(f.air).toMatchObject({ jumped: true, vz: -fall.backflipBackSpeed, vy: fall.backflipUpSpeed - fall.gravity / 60 });
    expect(f.air!.vx).toBeCloseTo(0);
    expect(f.air?.boost).toBeUndefined();
    expect(s.events).toContainEqual({ type: 'Jump', fighter: 0 });
  });

  it('flips back the way the Fighter faces, whatever the walk', () => {
    const turned = { ...lone(), fighters: [{ ...me(lone()), facing: Math.PI / 2 }] };
    const f = me(tick1(turned, { ...FLIP, move: { x: -0.7, z: 0.7 } }));
    expect(f.air!.vx).toBeCloseTo(-fall.backflipBackSpeed);
    expect(f.air!.vz).toBeCloseTo(0);
  });

  it('flies for its flight, lands, Recovers for BackflipLand, then is Idle, never steering', () => {
    const { phases, states } = runFlip({ move: { x: 1, z: 0 }, jumpHeld: true });
    const flight = phases.filter((p) => p === 'Flip').length;
    const recovery = phases.filter((p) => p === 'Recovery').length;
    expect(Math.abs(flight - backflipFlightTicks(tuning))).toBeLessThanOrEqual(1);
    expect(recovery).toBe(secondsToTicks(weaponMotion(tuning, me(lone()).weapon, BACKFLIP_LAND_MOTION)!.duration));
    const end = me(states[states.length - 1]!);
    expect(end.action.kind).toBe('Idle');
    // Straight back (no sideways drift from the held walk), as far as its flight carries it.
    expect(Math.abs(end.position.x)).toBeLessThan(1e-9);
    expect(end.position.z).toBeCloseTo(-fall.backflipBackSpeed * flight * (1 / 60), 0);
    // No boost: it rises no higher than its take-off speed carries it.
    const top = Math.max(...states.map((s) => me(s).y));
    expect(top).toBeLessThanOrEqual((fall.backflipUpSpeed * fall.backflipUpSpeed) / (2 * fall.gravity) + 1e-6);
  });

  it('lands unhurt, upright: the Motion has turned its whole somersault by the Landing', () => {
    const { states } = runFlip();
    const landed = states.find((s) => s.events.some((e) => e.type === 'Land'))!;
    expect(landed.events.find((e) => e.type === 'Land')).toMatchObject({ damage: 0 });
    const motion = weaponMotion(tuning, me(landed).weapon, BACKFLIP_MOTION)!;
    expect(me(landed).motion).toMatchObject({ name: BACKFLIP_MOTION, tick: secondsToTicks(motion.duration) });
  });

  it('cannot do anything else: no Attack, Block, Kick, Throw, Sheathe, Whirlwind, Jump, turn or crouch until it is over', () => {
    for (const meanwhile of [{ attack: true }, { block: true }, { kick: true }, { throw: true }, { sheathe: true }, { whirlwind: true }, { jump: true }, { crouch: true }, { face: 2 }] as Partial<Intent>[]) {
      const { states } = runFlip(meanwhile);
      for (const s of states.slice(0, -1)) {
        expect(me(s).action.kind).toBe('Backflip');
        expect(me(s).facing).toBe(0);
        expect(me(s).crouch).toBe(0);
        expect(me(s).daggers).toBe(tuning.dagger.count);
        expect(me(s).sheathed).toBe(false);
      }
    }
  });

  it('Jump without back held is the usual Jump', () => {
    const f = me(tick1(lone(), { jump: true, move: { x: 0, z: -1 } }));
    expect(f.action.kind).toBe('Fall');
    expect(f.air?.vy).toBeCloseTo(fall.jumpSpeed - fall.gravity / 60);
  });

  it('from a Block, Jump with back held is a plain Jump that keeps the Block', () => {
    let s = tick1(lone(), { block: true });
    expect(me(s).action.kind).toBe('Block');
    s = tick1(s, { ...FLIP, block: true });
    expect(me(s).action.kind).toBe('Block');
    expect(me(s).air?.vy).toBeCloseTo(fall.jumpSpeed - fall.gravity / 60);
  });

  it('crouched deeper than half, Jump with back held is a plain Jump', () => {
    let s = lone();
    for (let n = 0; n < 60; n++) s = tick1(s, { crouch: true });
    expect(me(s).air).toBeUndefined();
    s = tick1(s, { ...FLIP, crouch: true });
    expect(me(s).action.kind).toBe('Fall');
  });

  /** Fighter 1 kept in a Backflip (flight or Recovery) while Fighter 0 thrusts at it, until the Hit lands. */
  function hitWhileFlipping(phase: 'Flip' | 'Recovery'): FighterState {
    const keep = (s: SimState): SimState => ({
      ...s,
      fighters: s.fighters.map((f, i): FighterState => {
        if (i !== 1) return f;
        const { air: _air, ...ground } = f;
        return phase === 'Flip'
          ? { ...f, position: { x: 0, z: GAP }, action: { kind: 'Backflip', phase }, motion: { name: BACKFLIP_MOTION, tick: 0 }, y: 0.05, air: { vx: 0, vz: 0, vy: 1, peakY: 0.05, ticks: 1, jumped: true, launchY: 0 } }
          : { ...ground, position: { x: 0, z: GAP }, y: 0, action: { kind: 'Backflip', phase }, motion: { name: BACKFLIP_LAND_MOTION, tick: 0 } };
      }),
    });
    let s = keep(facing());
    for (let n = 0; n < 200; n++) {
      s = tick2(s, n === 0 ? { attack: true, direction: 'Thrust' } : {});
      if (s.events.some((e) => e.type === 'Hit')) return s.fighters[1]!;
      s = keep(s);
    }
    throw new Error('Nothing ever hit the backflipping Fighter');
  }

  it('hit in the flight, it is knocked down', () => {
    expect(hitWhileFlipping('Flip').action.kind).toBe('Knockdown');
  });

  it('hit in the Recovery, it Staggers as usual', () => {
    expect(hitWhileFlipping('Recovery').action.kind).toBe('Stagger');
  });
});
