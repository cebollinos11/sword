import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { arenaOf, attack, createInitialState, duelPlacements, fighterPose, hold, runDuel, wait, type FighterState } from '../sim';
import { loadTuningData } from '../tuning';
import { restJoints } from './bodyRig';
import { HEAD_TURN_RATE, HeadLook, HeadLooks, headRotation, lookTarget, MAX_HEAD_PITCH, MAX_HEAD_YAW, turnToward } from './headLook';

const tuning = loadTuningData();
const rest = restJoints(tuning.skeleton);
const from = (x: number, y: number, z: number) => ({ x: rest.head.x + x, y: rest.head.y + y, z: rest.head.z + z });

describe('a head looking at an enemy', () => {
  it('turns its face onto it, whatever way the chest is turned', () => {
    // At rest it faces +z, its left on +x.
    for (const at of [from(1, 0.2, 3), from(-1.5, -0.3, 2), from(0, 0.5, 2)]) {
      const face = new THREE.Vector3(0, 0, 1).applyQuaternion(headRotation(rest, turnToward(rest, at), new THREE.Quaternion()));
      const to = new THREE.Vector3(at.x - rest.head.x, at.y - rest.head.y, at.z - rest.head.z).normalize();
      expect(face.angleTo(to)).toBeLessThan(1e-6);
    }
  });

  it('turns no further than a neck does', () => {
    expect(turnToward(rest, from(3, 0, -1)).yaw).toBeCloseTo(MAX_HEAD_YAW, 9);
    expect(turnToward(rest, from(-3, 0, -1)).yaw).toBeCloseTo(-MAX_HEAD_YAW, 9);
    expect(turnToward(rest, from(0, 5, 1)).pitch).toBeCloseTo(MAX_HEAD_PITCH, 9);
  });

  it('gets there slowly, the same at any frame rate, and back once there is no one', () => {
    const at = from(2, 0, 2);
    const run = (fps: number, seconds: number) => {
      const look = new HeadLook();
      let turn = look.step(rest, at, 0, 0);
      expect(turn.yaw).toBe(0);
      for (let k = 1; k <= fps * seconds; k++) turn = look.step(rest, at, 1 / fps, (k * 60) / fps);
      return { look, yaw: turn.yaw };
    };
    const wanted = Math.PI / 4;
    expect(run(60, 0.1).yaw).toBeLessThan(wanted / 2);
    expect(run(30, 0.5).yaw).toBeCloseTo(run(120, 0.5).yaw, 9);
    expect(run(60, 0.5).yaw).toBeCloseTo(wanted * (1 - Math.exp(-HEAD_TURN_RATE / 2)), 9);
    const { look, yaw } = run(60, 2);
    expect(yaw).toBeCloseTo(wanted, 3);
    expect(look.step(rest, undefined, 1 / 60, 121).yaw).toBeLessThan(yaw);
    // A jump in Ticks (a scrub) settles at once.
    expect(look.step(rest, at, 0, 500).yaw).toBeCloseTo(wanted, 9);
  });
});

describe('who a Fighter looks at', () => {
  const duel = createInitialState(tuning, 1, duelPlacements(1.5));
  const arena = arenaOf(tuning, duel.arena);
  const look = (a: Partial<FighterState>, b: Partial<FighterState>) => {
    const fighters = [{ ...duel.fighters[0]!, ...a }, { ...duel.fighters[1]!, ...b }];
    return lookTarget({ fighters }, 0, fighters.map((f) => fighterPose(f, tuning).joints.head), arena);
  };

  it('is the enemy it faces, not one behind it, a teammate, or one its Warband has not spotted', () => {
    expect(look({}, {})).toBe(1);
    expect(look({ facing: duel.fighters[0]!.facing + Math.PI }, {})).toBe(-1);
    expect(look({}, { team: duel.fighters[0]!.team })).toBe(-1);
    expect(look({}, { benched: true })).toBe(-1);
    expect(look({ soldier: { index: 0, since: 0, role: 'Unaware' } }, {})).toBe(-1);
  });

  it('is the enemy behind it while it makes a Rear Stab, over its right shoulder', () => {
    const rear = (phase: 'Wind-up' | 'Release' | 'Recovery') => ({ facing: duel.fighters[0]!.facing + Math.PI, action: { kind: 'Attack' as const, direction: 'Thrust' as const, phase, landed: false, rear: true as const } });
    expect(look(rear('Wind-up'), {})).toBe(1);
    expect(look(rear('Release'), {})).toBe(1);
    expect(look(rear('Recovery'), {})).toBe(-1);
    for (const x of [-0.5, 0.5]) expect(turnToward(rest, from(x, 0, -2), true).yaw).toBeCloseTo(-MAX_HEAD_YAW, 9);
  });

  it('is no one while its body carries its head: kicking, hurt, spinning or knocked down', () => {
    const doing = (kind: string, phase?: string) => look({ action: { ...duel.fighters[0]!.action, kind, phase, direction: 'Left', cause: 'Hit' } as unknown as FighterState['action'] }, {});
    expect(doing('Attack', 'Wind-up')).toBe(1);
    expect(doing('Kick', 'Release')).toBe(-1);
    expect(doing('Attack', 'Recovery')).toBe(1);
    for (const phase of ['Wind-up', 'Spin', 'Recovery']) expect(doing('Whirlwind', phase)).toBe(-1);
    expect(doing('Knockdown', 'Fall')).toBe(-1);
    expect(doing('Stagger')).toBe(-1);
  });

  it('is its enemy all through a swing, and while it recoils from a Block or a Chamber', () => {
    for (const phase of ['Wind-up', 'Release', 'Recovery'] as const) expect(look({ action: { kind: 'Attack', direction: 'Left', phase, landed: false } }, {})).toBe(1);
    for (const cause of ['Blocked', 'Chambered']) expect(look({ action: { ...duel.fighters[0]!.action, kind: 'Stagger', cause } as unknown as FighterState['action'] }, {})).toBe(1);
  });

  it('is its enemy when a Block stops a two-handed Left, the torso turned far into it', () => {
    const run = runDuel(tuning, { distance: 1.7, weapons: ['Halberd', 'Arming Sword'], a: [...attack('Left'), ...wait(60)], b: hold(90, { block: true, direction: 'Right' }) });
    const at = run.events.find((e) => e.type === 'Block')!.tick;
    const looks = new HeadLooks();
    for (let k = 1; k <= at + 15; k++) {
      const state = run.states[k]!;
      const poses = state.fighters.map((f) => fighterPose(f, tuning));
      const turn = looks.step(state, poses, arenaOf(tuning, state.arena), 1 / 60, k)[0]!;
      if (k <= at) continue;
      const wanted = turnToward(poses[0]!.joints, poses[1]!.joints.head);
      expect(Math.abs(wanted.yaw), `Tick ${k - at} after the Block: as far as a neck turns`).toBeLessThanOrEqual(MAX_HEAD_YAW);
      expect(Math.abs(wanted.yaw)).toBeGreaterThan(MAX_HEAD_YAW / 2);
      expect(Math.abs(turn.yaw - wanted.yaw), `Tick ${k - at} after the Block`).toBeLessThan((5 * Math.PI) / 180);
    }
  });
});
