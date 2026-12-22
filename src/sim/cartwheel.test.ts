import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion } from '../tuning';
import { CARTWHEEL_LAND_MOTION, CARTWHEEL_MOTIONS, cartwheelPlayback, rightOf } from './actions';
import { cartwheelFlightTicks } from './air';
import { secondsToTicks, TICK_SECONDS } from './constants';
import { createInitialState, IDLE_INTENT, motionPose, playbackPose, step, type Intent, type SimState } from './index';
import type { FighterState, RollSide } from './state';

const tuning = loadTuningData();
const { fall } = tuning;

const lone = (facing = 0): SimState => createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing }]);
const tick = (s: SimState, a: Partial<Intent> = {}, b: Partial<Intent> = {}): SimState => step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...(i === 0 ? a : b) })), tuning);
const me = (s: SimState): FighterState => s.fighters[0]!;

/** A Cartwheel to `side` as a Player facing `facing` asks for it: Jump pressed with that side held. */
function wheel(side: RollSide, facing = 0): Partial<Intent> {
  const r = rightOf(facing);
  const k = side === 'Right' ? 1 : -1;
  return { jump: true, cartwheel: true, move: { x: r.x * k, z: r.z * k } };
}

describe('Cartwheel', () => {
  for (const side of ['Left', 'Right'] as const) {
    it(`${side}: flies straight to that side of its facing, lands, Recovers, then is Idle, ignoring its Intent but for an Attack`, () => {
      const facing = 0.7;
      let s = tick(lone(facing), wheel(side, facing));
      expect(me(s).action).toEqual({ kind: 'Cartwheel', phase: 'Wheel', side });
      expect(me(s).motion.name).toBe(CARTWHEEL_MOTIONS[side]);
      const phases: string[] = [];
      for (let n = 0; me(s).action.kind === 'Cartwheel'; n++) {
        const a = me(s).action;
        phases.push(a.kind === 'Cartwheel' ? a.phase : '');
        s = tick(s, { block: true, kick: true, crouch: true, move: { x: 0, z: 1 }, face: 2, jumpHeld: true });
        if (me(s).action.kind === 'Cartwheel') expect(me(s)).toMatchObject({ facing, crouch: 0 });
        expect(n).toBeLessThan(200);
      }
      const flight = phases.filter((p) => p === 'Wheel').length;
      expect(Math.abs(flight - cartwheelFlightTicks(tuning))).toBeLessThanOrEqual(1);
      expect(phases.length - flight).toBe(secondsToTicks(weaponMotion(tuning, me(s).weapon, CARTWHEEL_LAND_MOTION)!.duration));
      const { x, z } = me(s).position;
      const r = rightOf(facing);
      const across = (x * r.x + z * r.z) * (side === 'Right' ? 1 : -1);
      expect(across).toBeCloseTo(fall.cartwheelSideSpeed * flight * TICK_SECONDS, 0);
      // Nothing forward or back but the last Tick's walk.
      expect(Math.abs(x * Math.sin(facing) + z * Math.cos(facing))).toBeLessThan(0.1);
      expect(me(s).hp).toBe(tuning.fighter.maxHp);
    });
  }

  it('turns the head over the side it goes to, with every Weapon, and none of them far into the ground', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      for (const side of ['Left', 'Right'] as const) {
        const flight = cartwheelFlightTicks(tuning);
        for (let t = 0; t <= flight; t++) {
          const at = t * TICK_SECONDS;
          const y = fall.cartwheelUpSpeed * at - (fall.gravity * at * at) / 2;
          const { joints, blade } = motionPose(tuning, CARTWHEEL_MOTIONS[side], cartwheelPlayback(tuning, weapon, side, t).tick, { position: { x: 0, z: 0 }, facing: 0, y }, weapon);
          const where = `${weapon} ${side} Tick ${t}`;
          expect(blade.tip.y, where).toBeGreaterThan(-0.1);
          expect(joints.head.y, where).toBeGreaterThan(tuning.skeleton.headRadius);
          // Facing 0, the right is -x: a quarter of the way the head leads.
          if (t === Math.round(flight / 4)) expect(joints.head.x * (side === 'Right' ? -1 : 1), where).toBeGreaterThan(0.4);
          if (t === Math.round(flight / 2)) expect(joints.head.y, where).toBeLessThan(joints.pelvis.y);
        }
      }
    }
  });

  it('Attacked out of in the flight, it swings, flies on unsteered and turns on under the swing until it lands', () => {
    let s = tick(lone(), wheel('Right'));
    const { vx, vz } = me(s).air!;
    for (let n = 0; n < 5; n++) s = tick(s);
    s = tick(s, { attack: true, direction: 'Left' });
    expect(me(s).action).toMatchObject({ kind: 'Attack', direction: 'Left', phase: 'Wind-up' });
    let turned = 0;
    for (; me(s).air; s = tick(s, { move: { x: 0, z: 1 } })) {
      expect(me(s).air).toMatchObject({ vx, vz, wheel: 'Right' });
      expect(me(s).motion.wheel!.tick).toBeGreaterThanOrEqual(turned);
      turned = me(s).motion.wheel!.tick;
    }
    expect(turned).toBeGreaterThan(0);
    expect(me(s).action.kind).toBe('Attack');
    // The turn is over on the ground.
    expect(me(tick(s)).motion.wheel).toBeUndefined();
  });

  for (const side of ['Left', 'Right'] as const) {
    it(`${side}, made winding up or holding a swing: the Wind-up carries on through the flight and Releases when let go`, () => {
      const swing = { attack: true, direction: 'Overhead' } as const;
      // Three Ticks into the Wind-up, and long held.
      for (const before of [3, 60]) {
        let s = lone();
        for (let n = 0; n < before; n++) s = tick(s, swing);
        const from = me(s).motion.tick;
        s = tick(s, { ...swing, ...wheel(side) });
        expect(me(s).action).toMatchObject({ kind: 'Attack', direction: 'Overhead', phase: 'Wind-up' });
        expect(me(s).air).toMatchObject({ wheel: side });
        expect(s.events.some((e) => e.type === 'Jump')).toBe(true);
        expect(me(s).motion.tick).toBeGreaterThanOrEqual(from);
        const { vx, vz } = me(s).air!;
        let flight = 0;
        for (; flight < 30; flight++) {
          s = tick(s, { ...swing, move: { x: 0, z: 1 } });
          expect(me(s).action).toMatchObject({ kind: 'Attack', phase: 'Wind-up' });
          expect(me(s).air).toMatchObject({ vx, vz, wheel: side });
          expect(me(s).motion.wheel?.name).toBe(CARTWHEEL_MOTIONS[side]);
        }
        s = tick(s, { direction: 'Overhead' });
        expect(me(s).air).toBeDefined();
        expect(me(s).action).toMatchObject({ kind: 'Attack', phase: 'Release' });
        expect(me(s).position.x * (side === 'Right' ? -1 : 1)).toBeGreaterThan(1.5);
      }
    });
  }

  it('taking off and landing in a held swing, no joint jumps: with every Weapon', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      let s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }], [weapon]);
      const swing = { attack: true, direction: 'Left' } as const;
      const pose = (f: FighterState) => playbackPose(tuning, f.motion, { position: f.position, facing: f.facing, y: f.y }, f.weapon).joints;
      for (let n = 0; n < 60; n++) s = tick(s, swing);
      let was = pose(me(s));
      for (let n = 0; n < 70; n++) {
        s = tick(s, { ...swing, ...(n === 0 && wheel('Left')) });
        const now = pose(me(s));
        for (const k of ['pelvis', 'head', 'leftAnkle', 'rightAnkle'] as const) {
          const moved = Math.hypot(now[k].x - was[k].x, now[k].y - was[k].y, now[k].z - was[k].z);
          expect(moved, `${weapon} ${k} Tick ${n}`).toBeLessThan(0.45);
        }
        was = now;
      }
    }
  });

  it('is a plain Jump in a swing already let go', () => {
    let s = tick(lone(), { attack: true, direction: 'Left' });
    for (let n = 0; n < 100 && !(me(s).action.kind === 'Attack' && (me(s).action as { phase: string }).phase === 'Release'); n++) s = tick(s);
    s = tick(s, wheel('Left'));
    expect(me(s).air).toBeDefined();
    expect(me(s).air!.wheel).toBeUndefined();
  });

  it('is a plain Jump without a side, crouched deep, or from a Block', () => {
    expect(me(tick(lone(), { ...wheel('Left'), move: { x: 0, z: 1 } })).action.kind).toBe('Fall');
    let s = lone();
    for (let n = 0; n < 60; n++) s = tick(s, { crouch: true });
    expect(me(tick(s, { ...wheel('Left'), crouch: true })).action.kind).toBe('Fall');
    s = tick(tick(lone(), { block: true }), { ...wheel('Left'), block: true });
    expect(me(s).action.kind).toBe('Block');
    expect(me(s).air?.vy).toBeCloseTo(fall.jumpSpeed - fall.gravity * TICK_SECONDS);
  });

  it('hit in the flight it is knocked down; hit in the Recovery it Staggers', () => {
    const hit = (phase: 'Wheel' | 'Recovery'): string => {
      const keep = (s: SimState): SimState => ({
        ...s,
        fighters: s.fighters.map((f, i): FighterState => {
          if (i !== 1) return f;
          const { air: _air, ...ground } = f;
          const held = { ...ground, position: { x: 0, z: 0.95 }, action: { kind: 'Cartwheel', phase, side: 'Left' } as const };
          return phase === 'Wheel'
            ? { ...held, motion: { name: CARTWHEEL_MOTIONS.Left, tick: 0 }, y: 0.05, air: { vx: 0, vz: 0, vy: 1, peakY: 0.05, ticks: 1, jumped: true, launchY: 0 } }
            : { ...held, motion: { name: CARTWHEEL_LAND_MOTION, tick: 0 }, y: 0 };
        }),
      });
      let s = keep(createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 0.95 }, facing: Math.PI }]));
      for (let n = 0; n < 200; n++) {
        s = tick(s, n === 0 ? { attack: true, direction: 'Thrust' } : {});
        if (s.events.some((e) => e.type === 'Hit')) return s.fighters[1]!.action.kind;
        s = keep(s);
      }
      return 'never hit';
    };
    expect(hit('Wheel')).toBe('Knockdown');
    expect(hit('Recovery')).toBe('Stagger');
  });
});
