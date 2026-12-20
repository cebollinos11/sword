import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { attackTimings } from './actions';
import { REAR_STAB_MOTION } from './actions/attack';
import { createInitialState, hold, runDuel, runScript, wait, type AttackAction, type Intent, type ScriptRun, type Track } from './index';

const tuning = loadTuningData();
const SWORD = 'Arming Sword';

/** Fighter 0 at the origin facing +z; Fighter 1 `d` metres behind it, facing its back. */
const behind = (d: number) => [
  { position: { x: 0, z: 0 }, facing: 0 },
  { position: { x: 0, z: -d }, facing: 0 },
];
/** Fighter 1 `d` metres in front of Fighter 0, facing it. */
const ahead = (d: number) => [
  { position: { x: 0, z: 0 }, facing: 0 },
  { position: { x: 0, z: d }, facing: Math.PI },
];

const STAB: Partial<Intent> = { attack: true, back: true };
const duel = (placements: ReturnType<typeof behind>, a: Track, b: Track = wait(1), t: TuningData = tuning): ScriptRun =>
  runDuel(t, { placements, weapons: [SWORD, SWORD], a, b });
const actionAt = (run: ScriptRun, tick: number, fighter = 0) => run.states[tick]!.fighters[fighter]!.action as AttackAction;
const eventsOf = (run: ScriptRun, type: string) => run.events.filter((e) => e.type === type);
const rear = attackTimings(tuning, SWORD, 'Thrust', true);

describe('Rear Stab', () => {
  it('attack with back held and an enemy behind is a Rear Stab: a Thrust playing the RearStab Motion, that lands on the enemy behind', () => {
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(60)]);
    expect(actionAt(run, 1)).toEqual({ kind: 'Attack', direction: 'Thrust', phase: 'Wind-up', landed: false, rear: true });
    expect(run.states[1]!.fighters[0]!.motion).toMatchObject({ name: REAR_STAB_MOTION, tick: 0 });
    const hits = eventsOf(run, 'Hit');
    expect(hits).toEqual([expect.objectContaining({ attacker: 0, defender: 1, direction: 'Thrust' })]);
    expect((hits[0] as { damage: number }).damage).toBeGreaterThan(5);
    // It never turned round: it still faces forward.
    expect(run.states.at(-1)!.fighters[0]!.facing).toBe(0);
  });

  it('with no enemy behind, attack with back held is an ordinary Attack in the held Direction', () => {
    const run = duel(ahead(1.3), [...hold(1, { ...STAB, direction: 'Left' }), ...wait(5)]);
    expect(actionAt(run, 1)).toEqual({ kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false });
  });

  it('an enemy behind but out of reach gives an ordinary Attack', () => {
    const run = duel(behind(3), [...hold(1, STAB), ...wait(5)]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('without back held, an enemy behind gives an ordinary Attack', () => {
    const run = duel(behind(1.3), [...hold(1, { attack: true }), ...wait(5)]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('an ally behind is no reason for a Rear Stab', () => {
    const initial = createInitialState(tuning, 1, [...behind(1.3), { position: { x: 5, z: 5 }, facing: 0 }], [SWORD, SWORD, SWORD], [0, 0, 1]);
    const run = runScript(tuning, initial, [[...hold(1, STAB), ...wait(5)], [], []]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('is quick: its Wind-up Releases as it reaches its held pose, however long attack is held', () => {
    // State N plays Motion Tick N - 1: the Wind-up reaches its held pose on state windUpEnd + 1, and Releases on the next.
    const held = duel(behind(1.3), [...hold(60, STAB)]);
    expect(actionAt(held, rear.windUpEnd + 1)).toMatchObject({ rear: true, phase: 'Wind-up' });
    expect(actionAt(held, rear.windUpEnd + 2)).toMatchObject({ rear: true, phase: 'Release' });
  });

  it('is committed: changing Direction or pressing block during its Wind-up does not Feint it', () => {
    const run = duel(behind(1.3), [...hold(1, STAB), ...hold(3, { attack: true, direction: 'Left' }), ...hold(3, { attack: true, block: true })]);
    expect(eventsOf(run, 'Feint')).toEqual([]);
    expect(actionAt(run, 7)).toMatchObject({ kind: 'Attack', rear: true });
  });

  it('a Feint of an ordinary Attack never turns into a Rear Stab', () => {
    const run = duel(behind(1.3), [...hold(1, { attack: true, direction: 'Overhead' }), ...hold(3, { ...STAB, direction: 'Left' })]);
    expect(actionAt(run, 2)).toMatchObject({ kind: 'Attack', direction: 'Left' });
    expect(actionAt(run, 2).rear).toBeUndefined();
  });

  it('is committed: it never Whiff Chains or Chains, its Recovery plays out to Idle', () => {
    // Nobody behind once it starts: the enemy steps away, so it whiffs; attack pressed in Release and held throughout.
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(rear.windUpEnd), ...hold(rear.end, { attack: true })], [...wait(1), ...hold(40, { move: { x: 0, z: -1 } })]);
    for (let t = 1; t <= rear.end; t++) {
      const a = actionAt(run, t);
      expect(a).toMatchObject({ kind: 'Attack', rear: true });
      expect(a.whiffChain).toBeUndefined();
      expect(a.chain).toBeUndefined();
    }
    expect(run.states[rear.end + 1]!.fighters[0]!.action.kind).toBe('Idle');
  });

  it('a Thrust Block by the enemy behind stops it', () => {
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], hold(80, { block: true, direction: 'Thrust' }));
    expect(eventsOf(run, 'Hit')).toEqual([]);
    expect(eventsOf(run, 'Block')).toEqual([expect.objectContaining({ attacker: 0, defender: 1, direction: 'Thrust' })]);
  });

  it('a Block in another Direction does not stop it', () => {
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], hold(80, { block: true, direction: 'Overhead' }));
    expect(eventsOf(run, 'Hit')).toEqual([expect.objectContaining({ attacker: 0, defender: 1 })]);
  });

  it('a Thrust early in its Release Chambers it', () => {
    // The enemy behind starts a Thrust on the Rear Stab's first Release Tick.
    const release = 5 + rear.windUpEnd + 1;
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], [...wait(release), ...hold(1, { attack: true, direction: 'Thrust' }), ...wait(60)]);
    expect(eventsOf(run, 'Chamber')).toEqual([expect.objectContaining({ chamberer: 1, attacker: 0, direction: 'Thrust' })]);
  });

  it('without fighter.rearStab there is no Rear Stab', () => {
    const { rearStab: _, ...fighter } = tuning.fighter;
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(5)], wait(1), { ...tuning, fighter });
    expect(actionAt(run, 1).rear).toBeUndefined();
  });
});
