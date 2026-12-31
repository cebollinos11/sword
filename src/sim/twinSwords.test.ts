/**
 * The Twin Swords (docs/plans/twin-swords.md): a sword in each hand, one swinging at a time. A Right is always the sword hand's and a
 * Left always the off hand's (the Right, mirrored); an Overhead or a Thrust takes the other hand from the last Attack's, and a Feint
 * keeps the hand it winds up with. The swinging sword is the Fighter's `blade`, the other its `offBlade`, which a Block meets too. A
 * Whirlwind to the Left spins the off sword. The off hand holds a sword, so it never Throws.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, MIRROR_SUFFIX, weaponByName, weaponMotion, withWeapon } from '../tuning';
import { secondsToTicks } from './constants';
import { carryShare } from './motion';
import { fighterPose } from './pose';
import { attack, attackTimings, blockMotionName, createInitialState, hashState, hold, motionPose, restore, runDuel, runScript, scriptIntents, snapshot, step, wait, whirlwindHoldMotion, type AttackAction, type FighterState, type ScriptRun, type Track } from './index';

const tuning = loadTuningData();
const TWIN = 'Twin Swords';
const t = attackTimings(tuning, TWIN, 'Overhead');
const solo = (a: Track) => runDuel(tuning, { placements: [{ position: { x: 0, z: 0 }, facing: 0 }], weapons: [TWIN], a });
const fighter = (run: ScriptRun, i: number): FighterState => run.states[i]!.fighters[0]!;
const swing = (run: ScriptRun, i: number) => fighter(run, i).action as AttackAction;
/** A tapped Attack in `direction`, played out to Idle. */
const tap = (direction: 'Overhead' | 'Left' | 'Right' | 'Thrust'): Track => [...attack(direction), ...wait(attackTimings(tuning, TWIN, direction).end + 2)];
const ORIGIN = { position: { x: 0, z: 0 }, facing: 0 };
const trackLengthOf = (track: Track) => track.reduce((n, s) => n + s.ticks, 0);

describe('the Twin Swords', () => {
  it('are in the roster: a sword in each hand, at the Longsword’s Tempo', () => {
    const w = weaponByName(tuning, TWIN);
    expect(w.grip).toBe('dual');
    expect(w.tempo).toMatchObject({ windUp: 1, release: 1, recovery: 1 });
    expect(w.sheathe.slot).toBe('hip');
  });

  it('swing a Right with the sword hand and a Left with the off hand, the Right mirrored', () => {
    const right = solo(attack('Right'));
    expect(swing(right, 1).offHand).toBeUndefined();
    expect(fighter(right, 1).motion.name).toBe('Right');
    const left = solo(attack('Left'));
    expect(swing(left, 1).offHand).toBe(true);
    expect(fighter(left, 1).motion.name).toBe('Right' + MIRROR_SUFFIX);
  });

  it('alternate hands for an Overhead or a Thrust, and keep Right and Left to their own hands', () => {
    const a: Track = [...tap('Right'), ...tap('Overhead'), ...tap('Thrust'), ...tap('Left'), ...tap('Thrust'), ...tap('Right'), ...tap('Right'), ...tap('Overhead')];
    const run = solo(a);
    const hands: string[] = [];
    run.states.forEach((s, i) => {
      const f = s.fighters[0]!;
      const before = run.states[i - 1]?.fighters[0];
      if (f.action.kind === 'Attack' && before?.action.kind !== 'Attack') hands.push(`${f.action.direction}:${f.action.offHand ? 'L' : 'R'}`);
    });
    expect(hands).toEqual(['Right:R', 'Overhead:L', 'Thrust:R', 'Left:L', 'Thrust:R', 'Right:R', 'Right:R', 'Overhead:L']);
  });

  it('swing a fresh Fighter’s first Overhead or Thrust with the sword hand', () => {
    for (const direction of ['Overhead', 'Thrust'] as const) {
      const run = solo(attack(direction));
      expect(swing(run, 1).offHand, direction).toBeUndefined();
      expect(fighter(run, 1).motion.name, direction).toBe(direction);
    }
  });

  it('keeps the hand through a Feint into an Overhead or a Thrust, and switches for a Left or a Right', () => {
    // After a Right, an Overhead takes the off hand; Feinted into a Thrust it stays there, then into a Right it is the sword hand's.
    const run = solo([...tap('Right'), ...hold(8, { attack: true, direction: 'Overhead' }), ...hold(8, { attack: true, direction: 'Thrust' }), ...hold(8, { attack: true, direction: 'Right' })]);
    const k = trackLengthOf(tap('Right'));
    expect(swing(run, k + 4)).toMatchObject({ direction: 'Overhead', offHand: true });
    expect(swing(run, k + 12)).toMatchObject({ direction: 'Thrust', offHand: true });
    expect(fighter(run, k + 12).motion.name).toBe('Thrust' + MIRROR_SUFFIX);
    expect(swing(run, k + 20).direction).toBe('Right');
    expect(swing(run, k + 20).offHand).toBeUndefined();
  });

  it('a Chain takes the other hand, shown from the moment it is held', () => {
    // A tapped Right, then attack held in Overhead from inside its Recovery until the next Attack has started.
    const right = attackTimings(tuning, TWIN, 'Right');
    const run = solo([...attack('Right'), ...wait(right.releaseEnd + 2), ...hold(right.end, { attack: true, direction: 'Overhead' })]);
    const chained = run.states.find((s) => s.fighters[0]!.action.kind === 'Attack' && (s.fighters[0]!.action as AttackAction).chain)!.fighters[0]!;
    expect((chained.action as AttackAction).chain).toMatchObject({ direction: 'Overhead', offHand: true });
    expect(chained.motion.name).toBe('Overhead' + MIRROR_SUFFIX);
    const next = run.states.find((s) => s.fighters[0]!.action.kind === 'Attack' && (s.fighters[0]!.action as AttackAction).direction === 'Overhead')!;
    expect((next.fighters[0]!.action as AttackAction).offHand).toBe(true);
  });

  it('records the swinging sword as the blade and the other as the off blade', () => {
    const run = solo(hold(t.windUpEnd + 3, { attack: true, direction: 'Left' }));
    const f = fighter(run, t.windUpEnd);
    const pose = motionPose(tuning, f.motion.name, f.motion.tick, ORIGIN, TWIN);
    expect(f.offBlade).toBeDefined();
    // The left hand holds the swinging sword, the right the other.
    expect(Math.hypot(f.blade.hilt.x - pose.joints.leftHand.x, f.blade.hilt.y - pose.joints.leftHand.y, f.blade.hilt.z - pose.joints.leftHand.z)).toBeLessThan(0.05);
    expect(Math.hypot(f.offBlade!.hilt.x - pose.joints.rightHand.x, f.offBlade!.hilt.y - pose.joints.rightHand.y, f.offBlade!.hilt.z - pose.joints.rightHand.z)).toBeLessThan(0.05);
  });

  it('plays the off hand’s Attack as the mirror image of the sword hand’s', () => {
    // At its own keys: in between, a Motion moves to or from the Guard, which is not mirrored.
    for (const name of ['Right', 'Overhead', 'Thrust'] as const) {
      const own = attackTimings(tuning, TWIN, name);
      for (const tick of [own.windUpEnd, own.releaseEnd]) {
        const a = motionPose(tuning, name, tick, ORIGIN, TWIN);
        const b = motionPose(tuning, name + MIRROR_SUFFIX, tick, ORIGIN, TWIN);
        // Facing +z, mirroring the Fighter's x mirrors the world's x.
        for (const [p, q] of [
          [a.blade.tip, b.offBlade!.tip],
          [a.blade.hilt, b.offBlade!.hilt],
          [a.offBlade!.tip, b.blade.tip],
        ] as const) {
          expect(q.x).toBeCloseTo(-p.x, 6);
          expect(q.y).toBeCloseTo(p.y, 6);
          expect(q.z).toBeCloseTo(p.z, 6);
        }
      }
    }
  });

  it('starts and ends a mirrored Motion on the Guard itself, not its mirror image', () => {
    const guard = motionPose(tuning, 'Idle', 0, ORIGIN, TWIN);
    for (const name of ['Right', 'Overhead', 'Thrust', 'BlockRight']) {
      const end = secondsToTicks(weaponMotion(tuning, TWIN, name)!.duration) + 1;
      for (const tick of name.startsWith('Block') ? [0] : [0, end]) {
        const b = motionPose(tuning, name + MIRROR_SUFFIX, tick, ORIGIN, TWIN);
        for (const [p, q] of [
          [guard.blade.tip, b.blade.tip],
          [guard.offBlade!.tip, b.offBlade!.tip],
        ] as const) {
          expect(q.x).toBeCloseTo(p.x, 6);
          expect(q.y).toBeCloseTo(p.y, 6);
          expect(q.z).toBeCloseTo(p.z, 6);
        }
      }
    }
  });

  it('carries its hands with the steps while walking in Idle, swinging them against the stride', () => {
    const reach = (weapon: string, t = tuning) => {
      const run = runDuel(t, { placements: [ORIGIN], weapons: [weapon], a: [...wait(20), ...hold(120, { move: { x: 0, z: 1 } })] });
      const zs = run.states.slice(40, 140).map((s) => {
        const f = s.fighters[0]!;
        expect(f.action.kind).toBe('Idle');
        const hand = fighterPose(f, t).joints.rightHand;
        return hand.z - f.position.z;
      });
      return Math.max(...zs) - Math.min(...zs);
    };
    // The Twin Swords' hands swing with the stride; a Weapon without `walkCarry` keeps them where Idle puts them.
    expect(reach(TWIN)).toBeGreaterThan(0.06);
    expect(reach(TWIN, withWeapon(tuning, { walkCarry: undefined }, TWIN))).toBeLessThan(0.03);
  });

  const uncarried = withWeapon(tuning, { walkCarry: undefined }, TWIN);

  it('fades the walk carry out over the Motion Blend when an Action starts mid-stride, so the hands never jump', () => {
    for (const start of [30, 34, 38, 42, 46]) {
      const run = runDuel(tuning, { placements: [ORIGIN], weapons: [TWIN], a: [...wait(20), ...hold(start - 20, { move: { x: 0, z: 1 } }), ...hold(20, { move: { x: 0, z: 1 }, block: true, direction: 'Right' })] });
      const first = run.states.findIndex((s) => s.fighters[0]!.action.kind === 'Block');
      expect(first).toBeGreaterThan(0);
      // The pose it leaves was carried: the Block's blend carries it on and lets it go.
      expect(carryShare(fighter(run, first).motion, tuning)).toBeGreaterThan(0.9);
      // What the carry adds to the hand: the pose as solved, less the pose without a `walkCarry`.
      const added = (i: number) => {
        const f = fighter(run, i);
        const [a, b] = [fighterPose(f, tuning).joints.rightHand, fighterPose(f, uncarried).joints.rightHand];
        return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
      };
      let most = 0;
      for (let i = first - 3; i < first + 12; i++) {
        const [a, b] = [added(i), added(i + 1)];
        most = Math.max(most, Math.hypot(a.x, a.y, a.z));
        expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(0.025);
      }
      // ...and by the end of the blend it is down to a Block's own share.
      expect(carryShare(fighter(run, first + 12).motion, tuning)).toBe(tuning.block.walkCarry);
      if (start === 34) expect(most).toBeGreaterThan(0.02);
    }
  });

  it('lands a Left with the off sword', () => {
    const run = runDuel(tuning, { distance: 1.4, weapons: [TWIN, 'Arming Sword'], a: [...attack('Left'), ...wait(60)] });
    const hits = run.events.filter((e) => e.type === 'Hit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ attacker: 0, defender: 1, direction: 'Left' });
  });

  it('Blocks on the left with the off sword, the Right Block mirrored, and a Block meets either sword', () => {
    expect(blockMotionName('Left', weaponByName(tuning, TWIN))).toBe('BlockRight' + MIRROR_SUFFIX);
    expect(blockMotionName('Left', weaponByName(tuning, 'Arming Sword'))).toBe('BlockLeft');
    // An Arming Sword's Right swing arrives on the defender's left: the Twin Swords' Left Block stops it.
    const run = runDuel(tuning, { distance: 1.4, weapons: ['Arming Sword', TWIN], a: [...wait(10), ...attack('Right'), ...wait(60)], b: hold(80, { block: true, direction: 'Left' }) });
    expect(run.events.filter((e) => e.type === 'Hit')).toEqual([]);
    expect(run.events.filter((e) => e.type === 'Block').length).toBeGreaterThan(0);
  });

  it('spins a Whirlwind to the Left with the off sword', () => {
    const dual = true;
    expect(whirlwindHoldMotion('Left', dual)).toBe('WhirlwindHoldRight' + MIRROR_SUFFIX);
    const run = runDuel(withWeapon(tuning, { special: 'Whirlwind' }, TWIN), { placements: [{ position: { x: 0, z: 0 }, facing: 0 }], weapons: [TWIN], a: hold(20, { special: true, direction: 'Left' }) });
    const f = fighter(run, 19);
    expect(f.action.kind).toBe('Whirlwind');
    expect(f.motion.name).toBe('WhirlwindHoldRight' + MIRROR_SUFFIX);
    const pose = motionPose(tuning, f.motion.name, f.motion.tick, ORIGIN, TWIN);
    // The swinging blade is the left hand's.
    expect(Math.hypot(f.blade.hilt.x - pose.joints.leftHand.x, f.blade.hilt.z - pose.joints.leftHand.z)).toBeLessThan(0.1);
  });

  it('never Throws drawn: the off hand holds a sword', () => {
    const run = solo(hold(30, { throw: true }));
    expect(run.states.every((s) => s.fighters[0]!.action.kind !== 'Throw')).toBe(true);
    expect(fighter(run, 29).daggers).toBe(tuning.dagger.count);
  });

  it('Throws once Sheathed: both swords ride its hips', () => {
    const run = solo([...hold(1, { sheathe: true }), ...wait(80), ...hold(2, { throw: true })]);
    expect(run.states.some((s) => s.fighters[0]!.action.kind === 'Throw')).toBe(true);
  });

  it('a state saved mid-swing with the off hand restores and re-simulates to the same hash (Rollback)', () => {
    const tracks: Track[] = [
      [...tap('Right'), ...attack('Overhead', 12), ...wait(50), ...attack('Left'), ...wait(40)],
      [...wait(30), ...hold(70, { block: true, direction: 'Overhead' }), ...attack('Thrust'), ...wait(80)],
    ];
    const initial = createInitialState(tuning, 3, [ORIGIN, { position: { x: 0, z: 1.4 }, facing: Math.PI }], [TWIN, TWIN]);
    const straight = runScript(tuning, initial, tracks, 240);
    const at = straight.states.findIndex((s) => (s.fighters[0]!.action as AttackAction).offHand === true);
    expect(at).toBeGreaterThan(0);
    const mid = straight.states[at + 3]!;
    expect(mid.fighters[0]!.offBlade).toBeDefined();
    const replayed = scriptIntents(tracks, 240).slice(at + 3).reduce((s, i) => step(s, i, tuning), restore(snapshot(mid)));
    expect(hashState(replayed)).toBe(hashState(straight.final));
    expect(straight.events.some((e) => e.type === 'Block' || e.type === 'Hit')).toBe(true);
  });

  it('leaves every other Weapon’s Fighter as it was: no off blade, no hand', () => {
    const run = runDuel(tuning, { distance: 2, weapons: ['Arming Sword', 'Longsword'], a: [...tap('Overhead'), ...tap('Left')] });
    for (const s of run.states) for (const f of s.fighters) {
      expect(f.offBlade).toBeUndefined();
      expect(f.lastHand).toBeUndefined();
      if (f.action.kind === 'Attack') expect(f.action.offHand).toBeUndefined();
    }
  });
});
