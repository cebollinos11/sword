import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData } from '../../tuning';
import { IDLE_INTENT, type Direction, type FighterState } from '../../sim';
import type { AiContext } from './context';
import { keepClear } from './footwork';
import { ownTimings } from './sight';
import { allyInLine } from './team';
import type { TeamView } from './types';

/** An ally in the swing line (`allyInLine`), and the Wind-up held for one (`keepClear`). It stands at the origin, its target 1.6 m off along +z. */
const tuning = loadTuningData();
const AHEAD = { x: 0, z: 1 };
const DIST = 1.6;
const REACH = 2.2;

const team = (...at: { x: number; z: number }[]): TeamView =>
  ({ allies: at.map((position, k) => ({ i: k + 2, o: { position, velocity: { x: 0, z: 0 }, action: { kind: 'Idle' } } })), on: [], rank: 0, slot: null, attacking: false, exposed: false }) as unknown as TeamView;

const winding = (direction: Direction, tick: number): FighterState =>
  ({ position: { x: 0, z: 0 }, y: 0, weapon: defaultWeaponName(tuning), action: { kind: 'Attack', phase: 'Wind-up', direction }, motion: { kind: 'Attack', tick } }) as unknown as FighterState;

const context = (view: TeamView): AiContext =>
  ({ tuning, reactionTicks: 12, view: { team: view, toward: AHEAD, dist: DIST }, memory: { lineHold: -1, attackPlan: { team: true }, turn: true } }) as unknown as AiContext;

describe('an ally in the swing line', () => {
  const inLine = (x: number, z: number, direction?: Direction) => allyInLine(context(team()), winding('Left', 0), team({ x, z }), AHEAD, DIST, REACH, direction);

  it('is one beside the target, beside itself or before the target', () => {
    for (const d of ['Left', 'Right'] as const) for (const [x, z] of [[1.2, 1.5], [-1.2, 1.5], [0.9, 0.2], [0.1, 1]] as const) expect(inLine(x, z, d), `${d} ${x} ${z}`).toBe(true);
    expect(inLine(0.1, 1, 'Overhead')).toBe(true);
  });

  it('is not one right behind the target: its body stops the blade', () => {
    for (const d of ['Left', 'Right', 'Overhead', 'Thrust', undefined] as const) expect(inLine(0.2, 2.3, d), `${d}`).toBe(false);
    // Past its shoulder a Left or Right still sweeps on into one.
    expect(inLine(1, 2.1, 'Right')).toBe(true);
  });
});

describe('a Wind-up held for an ally in the swing line', () => {
  const beside = team({ x: 1.2, z: 1.2 });

  it('is held only once the blow is about to Release, and the patience counted from there', () => {
    const ctx = context(beside);
    const { windUpEnd } = ownTimings(ctx, winding('Left', 0), 'Left');
    for (let t = 0; t < windUpEnd - 1; t++) {
      expect(keepClear(ctx, 100 + t, winding('Left', t), IDLE_INTENT)).toBe(IDLE_INTENT);
      expect(ctx.memory.lineHold).toBe(-1);
    }
    const from = 100 + windUpEnd - 1;
    for (let k = 0; k < 30; k++) expect(keepClear(ctx, from + k, winding('Left', windUpEnd - 1), IDLE_INTENT), `held ${k}`).toMatchObject({ attack: true, direction: 'Left' });
    expect(keepClear(ctx, from + 30, winding('Left', windUpEnd - 1), IDLE_INTENT)).toMatchObject({ attack: false, block: true });
  });

  it('lets the blow go when the ally has left the line by the end of the Wind-up', () => {
    const ctx = context(beside);
    const { windUpEnd } = ownTimings(ctx, winding('Left', 0), 'Left');
    for (let t = 0; t < windUpEnd - 1; t++) keepClear(ctx, 100 + t, winding('Left', t), IDLE_INTENT);
    ctx.view = { team: team({ x: 0, z: -3 }), toward: AHEAD, dist: DIST };
    expect(keepClear(ctx, 100 + windUpEnd, winding('Left', windUpEnd - 1), IDLE_INTENT)).toBe(IDLE_INTENT);
  });
});
