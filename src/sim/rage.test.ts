import { describe, expect, it } from 'vitest';
import { lineupMatch } from '../controllers';
import { rageGauge } from '../play/rageBar';
import { loadTuningData } from '../tuning';
import { secondsToTicks } from './constants';
import type { SimEvent } from './events';
import { IDLE_INTENT, type Intent } from './intent';
import { createMatch, stepMatch, takeOverFighter, type MatchState } from './match';
import { stepRage } from './rage';
import type { FighterState, RageState } from './state';

const tuning = loadTuningData();
const { rage } = tuning;
const COST = tuning.specials.specials.Whirlwind!.cost;
const G: Intent = { ...IDLE_INTENT, special: true };
const ARM = secondsToTicks(tuning.whirlwind.armSeconds);

const start = (weapon = 'Longsword', bestOf = 3): MatchState => createMatch(tuning, { bestOf, distance: 9, weapons: [weapon, weapon], metered: [0] });
const mine = (m: MatchState): FighterState => m.duel.fighters[0]!;
const withFighter = (m: MatchState, i: number, set: Partial<FighterState>): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, ...set } : f)) } });
const withRage = (m: MatchState, points: number, idle = 0): MatchState => withFighter(m, 0, { rage: { points, idle } });
function run(m: MatchState, ticks: number, intent: Intent, seen: SimEvent[] = []): MatchState {
  for (let t = 0; t < ticks; t++) {
    m = stepMatch(m, [intent, IDLE_INTENT], tuning);
    seen.push(...m.duel.events);
  }
  return m;
}
/** Fighter 0's Rage after one Tick of `events` from 10 points. */
function after(events: SimEvent[], set: Partial<FighterState> = {}): RageState {
  const fs = withFighter(withRage(start(), 10), 0, set).duel.fighters;
  return stepRage(fs, fs, [], events, tuning, () => undefined)[0]!.rage!;
}
const at = { x: 0, y: 1, z: 0 };
const hit = (attacker: number, defender: number, damage: number, more = {}): SimEvent => ({ type: 'Hit', attacker, defender, direction: 'Left', zone: 'torso', point: at, bladeSpeed: 20, head: true, heavy: false, damage, ...more });

describe('Rage', () => {
  it("is on Players' Fighters only, and starts empty", () => {
    const m = start();
    expect(mine(m).rage).toEqual({ points: 0, idle: 0 });
    expect(m.duel.fighters[1]!.rage).toBeUndefined();
    const lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, { team: 1, pilot: { kind: 'AI', difficulty: 'Normal' } }] as const;
    expect(lineupMatch(tuning, lineup, ['Longsword'], { bestOf: 1 }).metered).toEqual([0]);
  });

  it('refuses a Whirlwind it cannot pay for, saying so once per press; an AI needs none', () => {
    const seen: SimEvent[] = [];
    let m = run(withRage(start(), COST - 1), 10, G, seen);
    expect(mine(m).action.kind).toBe('Idle');
    expect(seen.filter((e) => e.type === 'RageDenied')).toHaveLength(1);
    m = run(run(m, 1, IDLE_INTENT), 3, G, seen);
    expect(seen.filter((e) => e.type === 'RageDenied')).toHaveLength(2);
    expect(stepMatch(start(), [IDLE_INTENT, G], tuning).duel.fighters[1]!.action.kind).toBe('Whirlwind');
  });

  it('spends the cost as the Spin begins, and nothing on a hold let go early', () => {
    let m = run(withRage(start(), COST), 20, G);
    expect(mine(m).action.kind).toBe('Whirlwind');
    m = run(m, 1, IDLE_INTENT);
    expect(mine(m).action.kind).toBe('Idle');
    expect(mine(m).rage!.points).toBe(COST);
    m = run(withRage(start(), 100), ARM + 2, G);
    expect(mine(m).rage!.points).toBe(100);
    m = run(m, 1, IDLE_INTENT);
    expect(mine(m).action).toMatchObject({ kind: 'Whirlwind', phase: 'Spin' });
    expect(mine(m).rage!.points).toBe(100 - COST);
  });

  it('fills by each deed against an enemy, up to the max', () => {
    const g = rage.gains;
    expect(after([hit(0, 1, 20)]).points).toBeCloseTo(10 + g.hit);
    expect(after([hit(1, 0, 20)]).points).toBeCloseTo(10 + 20 * g.damageTaken);
    expect(after([{ type: 'KickLanded', attacker: 0, defender: 1, outcome: 'Shove', zone: 'torso', point: at, damage: 1 }]).points).toBeCloseTo(10 + g.light);
    expect(after([{ type: 'Block', attacker: 1, defender: 0, direction: 'Left', point: at, bladeSpeed: 20, heavy: false }]).points).toBeCloseTo(10 + g.block);
    expect(after([{ type: 'Block', attacker: 1, defender: 0, direction: 'Left', point: at, bladeSpeed: 20, heavy: true, broken: true }]).points).toBe(10);
    expect(after([{ type: 'Chamber', chamberer: 0, attacker: 1, direction: 'Left', point: at }]).points).toBeCloseTo(10 + g.chamber);
    expect(after([hit(0, 1, 20), { type: 'Death', fighter: 1, cause: 'Hit' }]).points).toBeCloseTo(10 + g.hit + g.kill);
    expect(after([hit(1, 0, 20)], { rage: { points: 99, idle: 0 } }).points).toBe(rage.max);
  });

  it("gives nothing for the Whirlwind's own Hits and kills, nor for a teammate's blade", () => {
    const spin = { action: { kind: 'Whirlwind', phase: 'Spin', direction: 'Left', ticks: 5, armed: true, turn: 0, heading: 0 } } as Partial<FighterState>;
    expect(after([hit(0, 1, 20, { whirlwind: true }), { type: 'Death', fighter: 1, cause: 'Hit' }], spin).points).toBe(10);
    expect(after([hit(0, 1, 0)]).points).toBe(10);
  });

  it('says so when a gain earns the Special, once for each charge', () => {
    const from = (points: number) => {
      const fs = withRage(start(), points).duel.fighters;
      const out: SimEvent[] = [];
      stepRage(fs, fs, [], [hit(1, 0, 20)], tuning, (e) => void out.push(e));
      return out;
    };
    expect(from(COST - 1)).toEqual([{ type: 'RageReady', fighter: 0, charges: 1 }]);
    expect(from(COST)).toEqual([]);
    expect(from(99)).toEqual([{ type: 'RageReady', fighter: 0, charges: 2 }]);
    expect(from(100)).toEqual([]);
  });

  it('drains once idle for a while, but not while it holds the cost', () => {
    const idle = secondsToTicks(rage.drainAfterSeconds);
    expect(mine(run(withRage(start(), 40), idle - 1, IDLE_INTENT)).rage!.points).toBe(40);
    expect(mine(run(withRage(start(), 40, idle), secondsToTicks(3), IDLE_INTENT)).rage!.points).toBeCloseTo(30);
    expect(mine(run(withRage(start(), 1, idle), secondsToTicks(3), IDLE_INTENT)).rage!.points).toBe(0);
    expect(mine(run(withRage(start(), COST, idle), secondsToTicks(3), IDLE_INTENT)).rage!.points).toBe(COST);
  });

  it('stands still, hidden, with a Weapon that has no Special', () => {
    const { special: _special, ...plain } = tuning.weapons.Flail!;
    const none = { ...tuning, weapons: { ...tuning.weapons, Flail: plain } };
    let m = withRage(start('Flail'), 60);
    for (let t = 0; t < 3; t++) m = stepMatch(m, [G, IDLE_INTENT], none);
    expect(mine(m).action.kind).toBe('Idle');
    expect(mine(m).rage!.points).toBe(60);
    expect(rageGauge(mine(m), none)).toBeNull();
    expect(rageGauge(mine(withRage(start(), 60)), tuning)).toEqual({ special: 'Whirlwind', fill: 0.6, notch: 0.5, ready: true, charges: 1, held: false, denied: false });
    expect(rageGauge(mine(run(withRage(start(), 20), 1, G)), tuning)).toMatchObject({ ready: false, denied: true });
  });

  it('carries over to the next Duel, and is gone, for good, once an AI takes over', () => {
    const next = (m: MatchState): MatchState => {
      m = withFighter(m, 1, { hp: 0 });
      const n = m.duelNumber;
      for (let t = 0; m.duelNumber === n && t < 1000; t++) m = stepMatch(m, [], tuning);
      return m;
    };
    const m = withRage(start(), 60);
    expect(mine(next(m)).rage!.points).toBe(60);
    const taken = takeOverFighter(m, 0);
    expect(mine(taken).rage).toBeUndefined();
    expect(takeOverFighter(taken, 0)).toBe(taken);
    expect(mine(next(taken)).rage).toBeUndefined();
    expect(mine(stepMatch(taken, [G], tuning)).action.kind).toBe('Whirlwind');
  });

  it('starts empty again in a Rematch', () => {
    let m = withFighter(withRage(createMatch(tuning, { bestOf: 1, distance: 9, metered: [0], rematchTicks: 5 }), 60), 1, { hp: 0 });
    for (let t = 0; m.matchNumber === 1 && t < 100; t++) m = stepMatch(m, [], tuning);
    expect(m.matchNumber).toBe(2);
    expect(mine(m).rage!.points).toBe(0);
  });
});
