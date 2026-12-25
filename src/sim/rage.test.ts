import { describe, expect, it } from 'vitest';
import { lineupMatch } from '../controllers';
import { rageGauge } from '../play/rageBar';
import { loadTuningData, withWeapon } from '../tuning';
import { secondsToTicks } from './constants';
import type { SimEvent } from './events';
import { IDLE_INTENT, type Intent } from './intent';
import { createMatch, stepMatch, takeOverFighter, type MatchState } from './match';
import { hashValue, restore, snapshot } from './index';
import { NO_MODS, storedMods } from './mods';
import { stepRage } from './rage';
import type { FighterState, RageState } from './state';
import { swordWhirls } from './whirlwindWeapons.testdata';

const tuning = swordWhirls(loadTuningData(), 'Longsword');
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

  it("earns `rageGain` times as much from every deed, still up to the max, and nothing from nothing (the Wreath of Wrath)", () => {
    const g = rage.gains;
    const mods = storedMods({ ...NO_MODS, rageGain: 1.4 });
    expect(after([hit(0, 1, 20)], { mods }).points).toBeCloseTo(10 + 1.4 * g.hit);
    expect(after([hit(1, 0, 20)], { mods }).points).toBeCloseTo(10 + 1.4 * 20 * g.damageTaken);
    expect(after([hit(0, 1, 20), { type: 'Death', fighter: 1, cause: 'Hit' }], { mods }).points).toBeCloseTo(10 + 1.4 * (g.hit + g.kill));
    expect(after([hit(1, 0, 20)], { mods, rage: { points: 99, idle: 0 } }).points).toBe(rage.max);
    expect(after([hit(0, 1, 20, { whirlwind: true })], { mods }).points).toBe(10);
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

describe('a Special with a start cost (`startCost`)', () => {
  const SLAM = tuning.specials.specials.Earthshaker!;
  const START = 'startCost' in SLAM ? SLAM.startCost! : NaN;
  const REST = SLAM.cost - START;
  const points = (m: MatchState) => mine(m).rage!.points;
  const drained = secondsToTicks(rage.drainAfterSeconds);
  /** Fighter 0 with `weapon` at `rage` Rage, `idle` Ticks since it earned any, 9 m from the other unless said. */
  const armed = (weapon: string, rage: number, idle = 0, distance = 9): MatchState => withRage(createMatch(tuning, { bestOf: 3, arena: 'circle', distance, weapons: [weapon, 'Longsword'], metered: [0] }), rage, idle);
  /** Every Tick's Match from a press on the first, for `ticks`; `change` alters the Match before a Tick. */
  const press = (m: MatchState, ticks: number, change: (m: MatchState, t: number) => MatchState = (x) => x, t = tuning): MatchState[] =>
    Array.from({ length: ticks }, (_, k) => (m = stepMatch(change(m, k), [k === 0 ? G : IDLE_INTENT, IDLE_INTENT], t)));
  const tickOf = (ms: MatchState[], is: (e: SimEvent) => boolean) => ms.findIndex((m) => m.duel.events.some(is));

  it('is the user\'s: 10 to start an Earthshaker, a Hook and Fling or a Suplex, 40 more as it comes off; the Fan of Knives costs all of its 50 at once', () => {
    for (const name of ['Earthshaker', 'Hook and Fling', 'Suplex']) expect(tuning.specials.specials[name]).toMatchObject({ cost: 50, startCost: 10 });
    expect(tuning.specials.specials['Fan of Knives']).not.toHaveProperty('startCost');
    const fan = withWeapon(tuning, { special: 'Fan of Knives' }, 'Longsword');
    expect(points(press(armed('Longsword', 60), 1, undefined, fan)[0]!)).toBe(10);
  });

  it('a slam pays the rest as it lands, though it fells nobody', () => {
    const ms = press(armed('Sledge Hammer', SLAM.cost), 60);
    const slam = tickOf(ms, (e) => e.type === 'Shockwave');
    expect(slam).toBeGreaterThan(5);
    expect(ms.slice(0, slam).every((m) => points(m) === REST)).toBe(true);
    expect(points(ms[slam]!)).toBe(0);
  });

  it('a hold pays the rest as it catches, and a miss leaves it', () => {
    const caught = press(armed('Halberd', SLAM.cost, 0, 1.8), 60);
    const grab = tickOf(caught, (e) => e.type === 'Grab');
    expect(points(caught[grab - 1]!)).toBe(REST);
    expect(points(caught[grab]!)).toBe(0);
    const missed = press(armed('Halberd', SLAM.cost), 100);
    expect(mine(missed[99]!).action.kind).toBe('Idle');
    expect(points(missed[99]!)).toBe(REST);
  });

  it.each([['Sledge Hammer', 9], ['Halberd', 1.8]] as const)('the drain takes nothing of what is owed: %s, started at exactly the cost after a long while idle', (weapon, distance) => {
    const ms = press(armed(weapon, SLAM.cost, drained, distance), 80);
    const off = tickOf(ms, (e) => e.type === 'Shockwave' || e.type === 'Grab');
    expect(ms.slice(0, off).every((m) => points(m) === REST)).toBe(true);
    expect(points(ms[off]!)).toBe(0);
  });

  it.each(['Sledge Hammer', 'Halberd'])('broken off, or its wielder dead, it has cost the start alone: %s', (weapon) => {
    // A Stagger as a blow leaves it, and a Death by a fall's end: neither earns it any Rage.
    const reel = (m: MatchState, k: number) => (k === 5 ? withFighter(m, 0, { action: { kind: 'Stagger', cause: 'Hit', from: 'Left' }, motion: { name: 'StaggerLeft', tick: 0 } } as Partial<FighterState>) : m);
    const stopped = press(armed(weapon, SLAM.cost, drained), 60, reel);
    expect(tickOf(stopped, (e) => e.type === 'Shockwave' || e.type === 'Grab')).toBe(-1);
    expect(points(stopped[59]!)).toBe(REST);
    const dead = press(armed(weapon, SLAM.cost), 60, (m, k) => (k === 5 ? withFighter(m, 0, { hp: 0 }) : m));
    expect(mine(dead[59]!).death).toBeDefined();
    expect(points(dead[59]!)).toBe(REST);
  });

  it('dead on the very Tick the slam lands, it still pays for it', () => {
    const slam = tickOf(press(armed('Sledge Hammer', SLAM.cost), 60), (e) => e.type === 'Shockwave');
    const ms = press(armed('Sledge Hammer', SLAM.cost), slam + 1, (m, k) => (k === slam ? withFighter(m, 0, { hp: 0 }) : m));
    if (ms[slam]!.duel.events.some((e) => e.type === 'Shockwave')) expect(points(ms[slam]!)).toBe(0);
    else expect(points(ms[slam]!)).toBe(REST);
  });

  it('what is owed is no charge: the bar says so, and no charge is announced until it is free', () => {
    const ms = press(armed('Sledge Hammer', 95), 60);
    const slam = tickOf(ms, (e) => e.type === 'Shockwave');
    // 85 in the meter, 40 of it owed.
    expect(rageGauge(mine(ms[3]!), tuning)).toMatchObject({ fill: 0.85, ready: false, charges: 0, denied: false });
    expect(rageGauge(mine(ms[slam]!), tuning)).toMatchObject({ fill: 0.45, ready: false, charges: 0 });
    expect(ms.some((m) => m.duel.events.some((e) => e.type === 'RageReady'))).toBe(false);
    // Broken off by a blow at 85 and a little it earns, the 40 are its own again: one charge.
    const freed: SimEvent[] = [];
    let m = armed('Sledge Hammer', 95, 0, 1.5);
    for (let k = 0; k < 45; k++) {
      m = stepMatch(m, [k === 3 ? G : IDLE_INTENT, k === 0 ? { ...IDLE_INTENT, attack: true, direction: 'Left' } : IDLE_INTENT], tuning);
      freed.push(...m.duel.events);
    }
    expect(freed.some((e) => e.type === 'Hit' && e.defender === 0)).toBe(true);
    expect(freed.some((e) => e.type === 'Shockwave')).toBe(false);
    expect(freed.filter((e) => e.type === 'RageReady')).toEqual([{ type: 'RageReady', fighter: 0, charges: 1 }]);
  });

  it('comes out the same from a snapshot taken between the start and the rest', () => {
    for (const weapon of ['Sledge Hammer', 'Halberd']) {
      const ms = press(armed(weapon, SLAM.cost, drained, 1.8), 70);
      let m = restore(snapshot(ms[8]!));
      for (let k = 9; k < 70; k++) m = stepMatch(m, [IDLE_INTENT, IDLE_INTENT], tuning);
      expect(hashValue(m), weapon).toBe(hashValue(ms[69]!));
      expect(points(m), weapon).toBe(0);
    }
  });
});
