/**
 * Swings that use the whole body (docs/plans/animation-polish.md, Stage 7): the hips lead the torso and the torso the arm, the lead foot steps in
 * and back, and none of that moves the blade.
 */
import { describe, expect, it } from 'vitest';
import { guardKey, loadTuningData, mirroredMotion, parseMotion, weaponByName, type Motion, type PoseKey, type TuningData } from '../tuning';
import { attack, attackTimings, DIRECTIONS, fighterPose, hold, runDuel, wait, type Direction, type FighterState } from './index';
import { motionTargets } from './motion';
import { length, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const START = 20;
const WEAPONS = Object.keys(tuning.weapons);
const dist = (a: Vec3, b: Vec3) => length(sub(a, b));
const eachSwing = (check: (weapon: string, direction: Direction) => void) => {
  for (const weapon of WEAPONS) for (const direction of weaponByName(tuning, weapon).attacks ?? DIRECTIONS) check(weapon, direction);
};

/** The shipped Tuning Data with the turn of the hips and the step taken out of every Motion. */
const still: TuningData = (() => {
  const strip = (motions: Readonly<Record<string, Motion>>): Record<string, Motion> =>
    Object.fromEntries(
      Object.entries(motions).map(([name, m]) => [
        name,
        { ...m, poseKeys: m.poseKeys.map(({ hipTurn: _turn, leftFoot, rightFoot, ...k }, i): PoseKey => (i === 0 ? { ...k, ...(leftFoot && { leftFoot }), ...(rightFoot && { rightFoot }) } : k)) },
      ]),
    );
  return { ...tuning, motions: strip(tuning.motions), motionOverrides: Object.fromEntries(Object.entries(tuning.motionOverrides).map(([w, m]) => [w, strip(m)])) };
})();

/** How far (m) from where it stands each Weapon's tip came in a Release (Left, Right, Overhead, Thrust) before its swings took the body along. */
const REACH: Record<string, readonly number[]> = {
  'Arming Sword': [1.39, 1.40, 1.48, 1.55],
  Dagger: [0.95, 0.95, 1.03, 1.01],
  Flail: [1.80, 1.78, 1.88],
  Halberd: [2.01, 1.99, 2.08, 2.26],
  Longsword: [1.51, 1.50, 1.59, 1.77],
  Quarterstaff: [2.01, 1.99, 2.08, 2.26],
  'Sledge Hammer': [1.33, 1.31, 1.41, 1.58],
  'Sword and Shield': [1.30, 1.30, 1.38, 1.45],
  'Twin Swords': [1.17, 1.40, 1.48, 1.55],
};

const me = (s: { readonly fighters: readonly (FighterState | null | undefined)[] }) => s.fighters[0]!;

describe('A swing of the whole body', () => {
  it('leaves the blade exactly where the hands take it on every Release Tick (and within 5 cm before and after, where an arm is at its reach), standing, aiming, crouching, walking or sized', () => {
    const stances: Record<string, object> = { standing: {}, up: { pitch: 0.5 }, down: { pitch: -0.5 }, crouching: { crouch: true }, walking: { move: { x: 0, z: 1 } }, strafing: { move: { x: 1, z: 0 } } };
    eachSwing((weapon, direction) => {
      for (const [name, held] of Object.entries(stances)) for (const size of [undefined, { height: 1.25, thick: 1.3 }]) {
        const script = { placements: [ORIGIN], weapons: [weapon], ...(size && { sizes: [size] }), a: [...hold(START, held), ...hold(1, { ...held, attack: true, direction }), ...hold(80, held)] };
        const [run, plain] = [runDuel(tuning, script), runDuel(still, script)];
        let turned = 0;
        for (let i = START; i < run.states.length; i++) {
          const [a, b] = [fighterPose(me(run.states[i]!), tuning), fighterPose(me(plain.states[i]!), still)];
          const { action } = me(run.states[i - 1]!);
          const live = action.kind === 'Attack' && action.phase === 'Release';
          for (const point of ['hilt', 'tip', 'edge'] as const) expect(dist(a.blade[point], b.blade[point]), `${weapon} ${direction} ${name} Tick ${i} ${point}`).toBeLessThan(live ? 1e-9 : 0.05);
          turned = Math.max(turned, dist(a.joints.leftHip, b.joints.leftHip));
        }
        expect(turned, `${weapon} ${direction} ${name}`).toBeGreaterThan(0.01);
      }
    });
  });

  it('is led by the hips: they coil with the torso, and are on their way through before it', () => {
    eachSwing((weapon, direction) => {
      const { windUpEnd, releaseEnd } = attackTimings(tuning, weapon, direction);
      const at = (tick: number) => motionTargets(tuning, weapon, direction, tick);
      const label = `${weapon} ${direction}`;
      const coil = at(windUpEnd);
      const side = Math.sign(coil.torso.twist);
      expect((coil.hipTurn ?? 0) * side, label).toBeGreaterThan(10);
      // How far each has come out of its coil by a Tick in the first half of the Release, as a share of what it unwinds by the end of it.
      const share = (tick: number, of: (t: ReturnType<typeof at>) => number) => (of(coil) - of(at(tick))) / (of(coil) - of(at(releaseEnd)));
      const early = windUpEnd + Math.round((releaseEnd - windUpEnd) * 0.4);
      expect(share(early, (t) => t.hipTurn ?? 0), label).toBeGreaterThan(share(early, (t) => t.torso.twist));
      expect(((at(releaseEnd).hipTurn ?? 0) * side) / Math.abs(coil.hipTurn!), label).toBeLessThan(0.5);
    });
  });

  it('reaches as far as it did, to 3 cm: the arms give what the hips bring', () => {
    eachSwing((weapon, direction) => {
      const run = runDuel(tuning, { placements: [ORIGIN], weapons: [weapon], a: [...wait(START), ...hold(1, { attack: true, direction }), ...wait(80)] });
      const live = run.states.flatMap((s, i) => (me(s).action.kind === 'Attack' && (me(s).action as { phase: string }).phase === 'Release' ? [i] : []));
      // The Blade Sweep runs from the Tick before the Release's first state to the one after its last.
      const tips = run.states.slice(live[0]! - 1, live.at(-1)! + 2).map((s) => fighterPose(me(s), tuning).blade.tip.z);
      expect(Math.abs(Math.max(...tips) - REACH[weapon]![(['Left', 'Right', 'Overhead', 'Thrust'] as const).indexOf(direction)]!), `${weapon} ${direction}`).toBeLessThan(0.03);
    });
  });

  it('keeps its lead foot planted through the Wind-up, however long it is held, so a Feint and a blow look the same', () => {
    eachSwing((weapon, direction) => {
      const run = runDuel(tuning, { placements: [ORIGIN], weapons: [weapon], a: [...wait(START), ...hold(60, { attack: true, direction }), ...wait(60)] });
      const guard = fighterPose(me(run.states[START]!), tuning).joints.leftAnkle;
      const wound = run.states.map(me).filter((f) => f.action.kind === 'Attack' && f.action.phase === 'Wind-up');
      expect(wound.length).toBeGreaterThan(20);
      for (const f of wound) expect(dist(fighterPose(f, tuning).joints.leftAnkle, guard), `${weapon} ${direction}`).toBeLessThan(0.02);
    });
  });

  it('steps in with the lead foot and is back on guard at its end, hips, feet and all', () => {
    eachSwing((weapon, direction) => {
      const run = runDuel(tuning, { placements: [ORIGIN], weapons: [weapon], a: [...wait(START), ...attack(direction), ...wait(120)] });
      const swing = run.states.filter((s) => me(s).action.kind === 'Attack');
      const guard = fighterPose(me(run.states[START]!), tuning).joints;
      const step = Math.max(...swing.map((s) => fighterPose(me(s), tuning).joints.leftAnkle.z - guard.leftAnkle.z));
      expect(step, `${weapon} ${direction}`).toBeGreaterThan(0.15);
      const end = fighterPose(me(run.states.at(-1)!), tuning).joints;
      for (const joint of ['leftAnkle', 'rightAnkle'] as const) expect(dist(end[joint], guard[joint]), `${weapon} ${direction} ${joint}`).toBeLessThan(0.01);
      // The Idle breathes by up to 2 cm.
      for (const joint of ['leftHip', 'rightHip', 'head'] as const) expect(dist(end[joint], guard[joint]), `${weapon} ${direction} ${joint}`).toBeLessThan(0.03);
    });
  });
});

describe('The hipTurn channel', () => {
  it('is read from a Motion file, and refused when it is no number', () => {
    const file = (hipTurn: unknown) => ({ name: 'X', duration: 1, poseKeys: [{ time: 0, ease: 'linear', hipTurn }] });
    expect(parseMotion(file(-12)).poseKeys[0]!.hipTurn).toBe(-12);
    expect(() => parseMotion(file('left'))).toThrow();
  });

  it('turns the other way in a mirrored Motion', () => {
    const right = tuning.motionOverrides['Twin Swords']!.Right!;
    const left = mirroredMotion(right, guardKey(tuning, 'Twin Swords'));
    const turns = (m: Motion) => m.poseKeys.flatMap((k) => (k.hipTurn === undefined ? [] : [k.hipTurn]));
    expect(turns(right).some((t) => t !== 0)).toBe(true);
    expect(turns(left)).toEqual(turns(right).map((t) => 0 - t));
  });
});
