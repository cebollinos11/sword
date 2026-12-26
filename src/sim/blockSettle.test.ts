/**
 * The guard's settle (docs/plans/animation-polish.md, Stage 6): a raised Block goes a little past where it guards, braces and settles there,
 * and is carried a little by the steps, while everything a Block does by rule stays as it was.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponByName, type TuningData } from '../tuning';
import { DIRECTIONS, fighterPose, hold, motionPose, runDuel, secondsToTicks, TICK_SECONDS, wait, type Direction, type FighterState, type ScriptRun, type Track } from './index';
import { carryShare } from './motion';
import { offHandSpot } from './skeleton';
import { length, normalize, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const WEAPONS = Object.keys(tuning.weapons);
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const START = 5;
/** Ticks from the press until the guard gets where it goes furthest (the Block's own time and the Motion Blend), and until it has settled. */
const UP = secondsToTicks(0.15);
const SETTLED = secondsToTicks(0.35);

const dist = (a: Vec3, b: Vec3) => length(sub(a, b));
const solo = (weapon: string, track: Track, t: TuningData = tuning): ScriptRun => runDuel(t, { placements: [ORIGIN], weapons: [weapon], a: track });
const me = (run: ScriptRun, i: number): FighterState => run.states[i]!.fighters[0]!;
const firstBlock = (run: ScriptRun) => run.states.findIndex((s) => s.fighters[0]!.action.kind === 'Block');
const block = (direction: Direction, ticks: number, more: object = {}): Track => hold(ticks, { block: true, direction, ...more });
const eachGuard = (check: (weapon: string, direction: Direction) => void) => {
  for (const weapon of WEAPONS) for (const direction of DIRECTIONS) check(weapon, direction);
};

describe('The guard settles', () => {
  it('goes past where it guards as it comes up, then comes to rest there, for every Weapon and Direction', () => {
    eachGuard((weapon, direction) => {
      const run = solo(weapon, [...wait(START), ...block(direction, 60)]);
      const first = firstBlock(run);
      const pose = (k: number) => fighterPose(me(run, first + k), tuning);
      const rest = pose(SETTLED).joints;
      const at = `${weapon} ${direction}`;
      // Its guarding hand (a shield's bearer's off hand) goes past by some centimetres at most...
      const hand = weaponByName(tuning, weapon).shield ? 'leftHand' : 'rightHand';
      const past = dist(pose(UP).joints[hand], rest[hand]);
      expect(past, at).toBeGreaterThan(0.01);
      expect(past, at).toBeLessThan(0.06);
      // ...the hips dip under where they brace, which is no higher than on guard...
      expect(pose(UP).joints.pelvis.y, at).toBeLessThan(rest.pelvis.y - 0.01);
      expect(rest.pelvis.y, at).toBeLessThan(motionPose(tuning, 'Idle', 0, ORIGIN, weapon).joints.pelvis.y);
      // ...and once settled nothing moves.
      for (const k of [SETTLED + 1, SETTLED + 10, SETTLED + 30]) expect(pose(k), at).toEqual(pose(SETTLED));
    });
  });

  it('never jumps: from one Tick to the next of the settle the hands go no further than a few millimetres', () => {
    eachGuard((weapon, direction) => {
      const run = solo(weapon, [...wait(START), ...block(direction, 60)]);
      const first = firstBlock(run);
      for (let k = UP; k < SETTLED + 3; k++) {
        const [a, b] = [fighterPose(me(run, first + k), tuning), fighterPose(me(run, first + k + 1), tuning)];
        for (const joint of ['leftHand', 'rightHand', 'pelvis', 'head'] as const) expect(dist(a.joints[joint], b.joints[joint]), `${weapon} ${direction} ${joint} Tick ${k}`).toBeLessThan(0.01);
      }
    });
  });

  it('keeps the off hand on a two-handed grip throughout, standing or walking', () => {
    for (const weapon of WEAPONS) {
      const w = weaponByName(tuning, weapon);
      if (w.grip !== 'twoHanded' || !w.offHandGrip) continue;
      for (const direction of DIRECTIONS) for (const move of [{ x: 0, z: 0 }, { x: 0, z: 1 }, { x: 1, z: 0 }]) {
        const run = solo(weapon, [...hold(20, { move }), ...block(direction, 60, { move })]);
        for (let i = firstBlock(run); i < run.states.length; i++) {
          const { joints, blade } = fighterPose(me(run, i), tuning);
          const spot = offHandSpot(blade.hilt, normalize(sub(blade.tip, blade.hilt)), blade.edge, w.offHandGrip);
          expect(dist(joints.leftHand, spot), `${weapon} ${direction} Tick ${i}`).toBeLessThan(0.005);
        }
      }
    }
  });
});

describe('A Block walked with', () => {
  const uncarried: TuningData = { ...tuning, block: { ...tuning.block, walkCarry: 0 } };
  const WALK = { move: { x: 0, z: 1 } };
  /** What the carry adds to the sword hand's place in state `f`. */
  const added = (f: FighterState): Vec3 => sub(fighterPose(f, tuning).joints.rightHand, fighterPose(f, uncarried).joints.rightHand);

  it('carries the hands with the steps, less than Idle does, and not at all standing still', () => {
    for (const weapon of WEAPONS) {
      const run = solo(weapon, [...wait(START), ...block('Right', 120, WALK)]);
      const most = Math.max(...run.states.slice(START + SETTLED).map((s) => length(added(s.fighters[0]!))));
      expect(most, weapon).toBeGreaterThan(0.003);
      expect(most, weapon).toBeLessThan(0.05);
      expect(carryShare(me(run, START + 100).motion, tuning)).toBe(tuning.block.walkCarry);
      const still = solo(weapon, [...wait(START), ...block('Right', 60)]);
      expect(length(added(me(still, START + 50))), weapon).toBeLessThan(1e-9);
    }
    expect(tuning.block.walkCarry).toBeLessThan(1);
  });

  it('comes in, passes to a re-aimed Block and goes out without a jump', () => {
    for (let start = 30; start < 46; start += 2) {
      const run = solo('Arming Sword', [...hold(start, WALK), ...block('Right', 6, WALK), ...block('Left', 30, WALK), ...hold(30, WALK)]);
      const first = firstBlock(run);
      expect(run.states.some((s) => s.fighters[0]!.motion.name === 'BlockLeft')).toBe(true);
      for (let i = first - 2; i < run.states.length - 1; i++) {
        // The share itself eases (a Motion Blend's steepest Tick is a sixth of the way)...
        expect(Math.abs(carryShare(me(run, i + 1).motion, tuning) - carryShare(me(run, i).motion, tuning)), `Tick ${i}`).toBeLessThan(0.1);
        // ...and never falls short of a Block's between two Blocks.
        if (i > first + UP && me(run, i).action.kind === 'Block') expect(carryShare(me(run, i).motion, tuning)).toBeGreaterThanOrEqual(tuning.block.walkCarry - 1e-9);
      }
    }
  });
});

describe('What a Block does by rule is as it was', () => {
  it('guards from its first Tick, and stops guarding and frees the Fighter on the Tick it is let go, settled or not', () => {
    for (const ticks of [1, 4, UP, 14, SETTLED, 40]) {
      const run = solo('Longsword', [...wait(START), ...block('Left', ticks), ...hold(5, { attack: true, direction: 'Overhead' })]);
      const first = firstBlock(run);
      const blocking = run.states.filter((s) => s.fighters[0]!.action.kind === 'Block').length;
      expect(blocking).toBe(ticks);
      expect(me(run, first + ticks).action.kind).toBe('Idle');
      expect(me(run, first + ticks + 1).action).toMatchObject({ kind: 'Attack', phase: 'Wind-up' });
    }
  });

  it('is re-aimed only within the correction window, though the guard is still settling after it', () => {
    const window = secondsToTicks(tuning.block.correctionWindow);
    expect(window * TICK_SECONDS).toBeLessThan(0.35);
    const re = (held: number) => solo('Arming Sword', [...wait(START), ...block('Right', held), ...block('Left', 20)]).states[START + held + 10]!.fighters[0]!.action;
    expect(re(window)).toMatchObject({ kind: 'Block', direction: 'Left' });
    expect(re(window + 1)).toMatchObject({ kind: 'Block', direction: 'Right' });
  });

  it('a shield is held in the same place for every Direction', () => {
    const shielded = WEAPONS.filter((w) => weaponByName(tuning, w).shield);
    expect(shielded.length).toBeGreaterThan(0);
    for (const weapon of shielded) {
      const poses = DIRECTIONS.map((d) => solo(weapon, [...wait(START), ...block(d, 40)]).states.map((s) => fighterPose(s.fighters[0]!, tuning)));
      for (const p of poses) expect(p).toEqual(poses[0]);
    }
  });
});
