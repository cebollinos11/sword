import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, throwableTuning, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, setMods, step, throwTimings, withThrowable, type Intent, type Placement, type SimState } from './index';
import type { SimEvent } from './events';
import { secondsToTicks } from './constants';
import { NO_MODS } from './mods';

/** The Grappling Hook (docs/plans/hook.md): its flight, the catch, the drag and all that ends it. */

const base = loadTuningData();
const HOOK = 'Grappling Hook';
const floor = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0, more = {}) => ({ id, points: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], ...more });
const arenas = {
  flat: { walk: [floor('WALK_floor', -30, -30, 30, 30)] },
  /** Lava 1.5 m down from z 2 to 5, floor either side. */
  moat: { walk: [floor('WALK_near', -30, -30, 30, 2), floor('WALK_far', -30, 5, 30, 30), floor('WALK_lava', -30, 2, 30, 5, -1.5, { lava: true })] },
  /** The thrower's own floor ends just before it. */
  brink: { walk: [floor('WALK_near', -30, -30, 30, 0.3), floor('WALK_far', -30, 5, 30, 30), floor('WALK_lava', -30, 0.3, 30, 5, -1.5, { lava: true })] },
  /** The far floor 2 m lower, a sheer rise at z 3. */
  ledge: { walk: [floor('WALK_near', -30, -30, 30, 3, 2), floor('WALK_far', -30, 3, 30, 30)] },
};
const tuning: TuningData = { ...base, arenas: { ...base.arenas, ...Object.fromEntries(Object.entries(arenas).map(([name, a]) => [name, parseArena({ name, walls: [], ...a }, name)])) } };
const hook = throwableTuning(tuning, HOOK);
const tether = hook.tether!;
const { windUpEnd } = throwTimings(tuning, { weapon: Object.keys(tuning.weapons)[0]!, throwable: HOOK });

/** Fighter 0, with the hook, at the origin facing +z; the others at `at`, facing it. */
function lineup(at: { x?: number; z: number }[], teams: number[] = [0, 1], arena = 'flat', weapons: string[] = []): SimState {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0, y: arena === 'ledge' ? 2 : 0 }, ...at.map(({ x = 0, z }) => ({ position: { x, z }, facing: Math.PI, y: 0 }))];
  const s = createInitialState(tuning, 1, placements, weapons, teams, arena);
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, HOOK, tuning) : f)) };
}

type Per = Record<number, Partial<Intent>>;
const tick = (s: SimState, per: Per = {}): SimState => step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...per[i] })), tuning);
const roped = (s: SimState) => s.fighters[0]!.action.kind === 'Throw' && s.fighters[0]!.action.rope !== undefined;

/** Throw with Fighter 0 and run until `done` (or 600 Ticks). */
function run(s: SimState, done: (s: SimState) => boolean, per: (n: number, s: SimState) => Per = () => ({})): { at: SimState; events: SimEvent[]; states: SimState[] } {
  const events: SimEvent[] = [];
  const states: SimState[] = [];
  for (let n = 0; n < 600; n++) {
    const more = per(n, s);
    s = tick(s, { ...more, 0: { throw: n === 0, pitch: 0, ...more[0] } });
    events.push(...s.events);
    states.push(s);
    if (n > windUpEnd + 2 && done(s)) return { at: s, events, states };
  }
  throw new Error('never done');
}
const free = (s: SimState) => !roped(s);
const caught = (s: SimState) => s.fighters[1]!.hookedBy === 0;
const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const gap = (s: SimState) => Math.hypot(s.fighters[1]!.position.x - s.fighters[0]!.position.x, s.fighters[1]!.position.z - s.fighters[0]!.position.z);

describe('Grappling Hook', () => {
  it('knocks its victim down for 5 (times the Hit Zone), and drags it to the thrower\'s feet, where it still lies', () => {
    for (const z of [5, 9, 13]) {
      const { at, events } = run(lineup([{ z }]), free);
      const [hit] = of(events, 'DaggerHit');
      expect(hit).toMatchObject({ kind: HOOK, defender: 1 });
      expect(hit!.damage).toBeCloseTo(5 * tuning.hitZones[hit!.zone].multiplier);
      expect(of(events, 'Hooked')).toHaveLength(1);
      expect(of(events, 'HookEnd')).toMatchObject([{ fighter: 0, released: 1, dropped: false }]);
      expect(gap(at)).toBeCloseTo(2 * tuning.fighter.radius + tether.gap, 1);
      expect(at.fighters[0]!.action.kind).toBe('Idle');
      expect(at.fighters[1]!.action).toMatchObject({ kind: 'Knockdown' });
      expect(at.fighters[1]!.hookedBy).toBeUndefined();
      expect(at.fighters[0]!.daggers).toBe(0);
      // It lies there its whole time, then gets up.
      let s = at;
      for (let n = 0; n < tuning.kick.knockdownTicks - 2; n++) s = tick(s);
      expect(s.fighters[1]!.action.kind).toBe('Knockdown');
      for (let n = 0; n < 120; n++) s = tick(s);
      expect(s.fighters[1]!.action.kind).toBe('Idle');
    }
  });

  it('reaches as far as its rope, then drops, and its thrower is free at once', () => {
    const { at, events, states } = run(lineup([{ z: 18 }]), free);
    expect(of(events, 'DaggerHit')).toHaveLength(0);
    expect(at.daggers).toHaveLength(0);
    expect(at.fighters[0]!.action.kind).toBe('Idle');
    const flown = states.flatMap((s) => s.daggers.map((d) => d.position.z));
    expect(Math.max(...flown)).toBeLessThanOrEqual(tether.reach);
  });

  it('is Blocked by any Weapon raised after it left the hand, not by a Block up before', () => {
    const late = run(lineup([{ z: 10 }]), free, (n) => ({ 1: { block: n > windUpEnd + 4, direction: 'Overhead' } }));
    expect(of(late.events, 'DaggerBlocked')).toHaveLength(1);
    expect(of(late.events, 'Hooked')).toHaveLength(0);
    expect(late.at.fighters[0]!.action.kind).toBe('Idle');
    const early = run(lineup([{ z: 10 }]), free, () => ({ 1: { block: true, direction: 'Overhead' } }));
    expect(of(early.events, 'Hooked')).toHaveLength(1);
  });

  it('held back for `chargeSeconds` flies unblockable: no Block stops it, nor a shield; let go a Tick sooner it is Blocked', () => {
    const full = secondsToTicks(tether.chargeSeconds);
    expect(full).toBeLessThan(tuning.dagger.maxHoldTicks);
    const held = (ticks: number, weapon = 'Arming Sword') => {
      const out = windUpEnd + ticks;
      const { states, events } = run(lineup([{ z: 10 }], [0, 1], 'flat', ['Arming Sword', weapon]), (s) => free(s) && s.fighters[0]!.action.kind === 'Idle', (n) => ({ 0: { throwHeld: n <= out }, 1: { block: n > out + 4, direction: 'Overhead' } }));
      return { events, flown: states.flatMap((s) => s.daggers) };
    };
    for (const weapon of ['Arming Sword', 'Sword and Shield']) {
      const charged = held(full, weapon);
      expect(charged.flown.length).toBeGreaterThan(0);
      expect(charged.flown.every((d) => d.unblockable)).toBe(true);
      expect([of(charged.events, 'DaggerBlocked').length, of(charged.events, 'Hooked').length], weapon).toEqual([0, 1]);
      const short = held(full - 1, weapon);
      expect(short.flown.some((d) => 'unblockable' in d)).toBe(false);
      expect([of(short.events, 'DaggerBlocked').length, of(short.events, 'Hooked').length], weapon).toEqual([1, 0]);
    }
  });

  it('leaves its thrower no Action but a slow walk and a turn', () => {
    const press: Partial<Intent> = { attack: true, block: true, kick: true, jump: true, throw: true, special: true, sheathe: true, move: { x: 1, z: 0 }, face: 0.2 };
    const { states } = run(lineup([{ z: 12 }]), free, (_, s): Per => (roped(s) ? { 0: press } : {}));
    const out = states.filter(roped);
    expect(out.length).toBeGreaterThan(40);
    for (const s of out) expect([s.fighters[0]!.action.kind, s.fighters[0]!.air]).toEqual(['Throw', undefined]);
    const moved = out[out.length - 1]!.fighters[0]!.position.x - out[0]!.fighters[0]!.position.x;
    expect(moved).toBeGreaterThan(0.1);
    expect(moved).toBeLessThanOrEqual((tuning.fighter.walkSpeed * tether.walkFactor * out.length) / 60 + 1e-9);
    expect(out[out.length - 1]!.fighters[0]!.facing).toBeCloseTo(0.2);
  });

  it('is lost to any blow on its thrower: in flight it drops, and a victim is left lying where it is', () => {
    // A third Fighter stands behind the thrower and swings, timed so its blow lands with the hook out.
    const strike = (from: number) => run(lineup([{ z: 14 }, { x: 0, z: -1.3 }], [0, 1, 1]), free, (n) => ({ 2: { face: 0, attack: n === from, direction: 'Left' } }));
    const results = Array.from({ length: 12 }, (_, k) => strike(windUpEnd - 50 + k * 8));
    const cut = results.filter(({ events }) => of(events, 'Hit').some((e) => e.defender === 0) && of(events, 'DaggerThrown').length > 0);
    const dropped = cut.filter(({ events }) => of(events, 'HookEnd').some((e) => e.dropped));
    const lost = cut.filter(({ events }) => of(events, 'Hooked').length === 0);
    expect(dropped.length).toBeGreaterThan(0);
    expect(lost.length).toBeGreaterThan(0);
    for (const { at } of dropped) {
      expect(gap(at)).toBeGreaterThan(1);
      expect(at.fighters[1]!.action.kind).toBe('Knockdown');
      expect(at.fighters[1]!.hookedBy).toBeUndefined();
    }
    for (const { at } of lost) expect(at.daggers).toHaveLength(0);
  });

  it('carries its victim over lava on the way', () => {
    const { at, events } = run(lineup([{ z: 9 }], [0, 1], 'moat'), free);
    expect(of(events, 'HookEnd')).toMatchObject([{ dropped: false }]);
    let s = at;
    for (let n = 0; n < 60; n++) s = tick(s);
    expect(s.fighters[1]!.death).toBeUndefined();
    expect(s.fighters[1]!.y).toBe(0);
  });

  it('drops it into the lava at its thrower\'s feet, or under it when the rope is lost: its thrower\'s kill', () => {
    const dies = (s: SimState) => s.fighters[1]!.death !== undefined;
    const feet = run(lineup([{ z: 9 }], [0, 1], 'brink'), dies);
    expect(feet.at.fighters[1]!.death!.cause).toBe('Lava');
    expect(of(feet.events, 'Slam')).toMatchObject([{ attacker: 0, defender: 1 }]);
    expect(feet.at.fighters[0]!.daggers).toBe(1);
    // Lost over the moat: its thrower knocked out of it as the victim hangs there.
    const cut = run(lineup([{ z: 9 }], [0, 1], 'moat'), (s) => caught(s) && s.fighters[1]!.position.z < 3.5).at;
    let s: SimState = { ...cut, fighters: cut.fighters.map((f, i) => (i === 0 ? { ...f, action: { kind: 'Stagger', cause: 'Hit' } } : f)) };
    for (let n = 0; n < 60; n++) s = tick(s);
    expect(s.fighters[1]!.death!.cause).toBe('Lava');
  });

  it('lifts its victim up a ledge to a thrower above it', () => {
    const { at, events } = run(lineup([{ z: 8 }], [0, 1], 'ledge'), free, () => ({ 0: { pitch: -0.2 } }));
    expect(of(events, 'HookEnd')).toMatchObject([{ dropped: false }]);
    expect(at.fighters[1]!.y).toBeCloseTo(2);
  });

  it('stops at a Wall: the victim is let go there', () => {
    let s = run(lineup([{ z: 9 }]), caught).at;
    const door = { a: { x: -5, z: 4 }, b: { x: 5, z: 4 }, bottom: 0, top: 3 };
    const events: SimEvent[] = [];
    for (let n = 0; n < 200 && roped(s); n++) {
      s = step(s, s.fighters.map(() => IDLE_INTENT), tuning, [door as never]);
      events.push(...s.events);
    }
    expect(of(events, 'HookEnd')).toMatchObject([{ dropped: true }]);
    expect(s.fighters[1]!.position.z).toBeGreaterThan(4);
    // Slammed into it as it goes: once.
    expect(of(events, 'WallSlam')).toMatchObject([{ attacker: 0, defender: 1, damage: tuning.kick.wallSlamDamage }]);
  });

  it('bowls over whoever its victim is dragged into, its thrower\'s teammates unhurt, never its thrower', () => {
    // Fighters 2 and 3 stand in the way once it has caught Fighter 1.
    const start = run(lineup([{ z: 11 }, { x: 8, z: 5 }, { x: 8, z: 3 }], [0, 1, 1, 0]), caught).at;
    const met: SimState = { ...start, fighters: start.fighters.map((f, i) => (i > 1 ? { ...f, position: { x: 0.2, z: f.position.z } } : f)) };
    const events: SimEvent[] = [];
    let at = met;
    for (let n = 0; n < 200 && roped(at); n++) {
      at = tick(at);
      events.push(...at.events);
    }
    const chain = of(events, 'ChainKnockdown');
    expect(chain.map((e) => e.fighter).sort()).toEqual([2, 3]);
    expect(chain.find((e) => e.fighter === 2)!.damage).toBeGreaterThan(0);
    expect(chain.find((e) => e.fighter === 3)!.damage).toBe(0);
    expect(of(events, 'HookEnd')).toMatchObject([{ dropped: false }]);
    expect(at.fighters[0]!.action.kind).toBe('Idle');
  });

  it('is resisted by armour while its Poise lasts: hurt, but not caught', () => {
    const s = lineup([{ z: 8 }]);
    const armoured = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? setMods(f, { ...NO_MODS, poise: 3 }, tuning.fighter.maxHp) : f)) };
    const { at, events } = run(armoured, free);
    expect(of(events, 'DaggerHit')[0]!.damage).toBeGreaterThan(0);
    expect(of(events, 'Poise')).toMatchObject([{ left: 1, max: 3, broken: false }]);
    expect(of(events, 'Hooked')).toHaveLength(0);
    expect(at.fighters[1]!.action.kind).toBe('Idle');
  });

  it('two that hook each other at once each lose their rope to the other\'s Hit, and neither is dragged', () => {
    const s = lineup([{ z: 9 }]);
    const both = { ...s, fighters: s.fighters.map((f) => withThrowable(f, HOOK, tuning)) };
    const { at, events } = run(both, (n) => n.fighters.every((f) => f.hookedBy === undefined && f.action.kind !== 'Throw'), (n) => ({ 1: { throw: n === 0 } }));
    expect(of(events, 'DaggerHit')).toHaveLength(2);
    expect(gap(at)).toBeGreaterThan(8);
  });

  it('passes through a teammate in its way', () => {
    const { events } = run(lineup([{ z: 9 }, { z: 5 }], [0, 1, 0]), free);
    expect(of(events, 'DaggerHit').map((e) => e.defender)).toEqual([1]);
  });

  it('takes four kills to get back in a Delve', () => {
    expect(hook.delveKills).toBe(4);
    expect(hook.count).toBe(1);
  });
});
