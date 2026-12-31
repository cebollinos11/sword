import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData, type WallSegment } from '../tuning';
import { bindChambered } from './bind';
import { recoverWeapons } from './disarm';
import { gradeOneItem, holdInventory, startingInventory, useCombine, useInventory, type Inventory, type Item } from './inventory';
import { floorDuel } from './delverRun';
import { takePickups } from './pickups';
import { promotedFighter } from './bubble';
import { arenaTuning } from './delver/world';
import type { Contact } from './combat';
import {
  arenaOf,
  attack,
  attackTimings,
  bindTicks,
  canBeDisarmed,
  createInitialState,
  createMatch,
  disarmFighter,
  disarmTicks,
  hashState,
  IDLE_INTENT,
  lostWeaponAt,
  MAX_TEAM_SIZE,
  mirrorDirection,
  restore,
  runDuel,
  secondsToTicks,
  snapshot,
  standingFighter,
  step,
  stepBubbles,
  stepMatch,
  wait,
  weaponless,
  type Direction,
  type DisarmedEvent,
  type FighterState,
  type Intent,
  type MatchState,
  type ScriptRun,
  type SimEvent,
  type SimState,
} from './index';

const repo = loadTuningData();
const PRIMED = { name: 'Primed Blade' };
const floor = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0, extra: object = {}) => ({ id, points: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], ...extra });
const arena = (name: string, walk: object[], walls: Omit<WallSegment, 'id'>[] = []) => parseArena({ name, walk, walls: walls.map((w, i) => ({ id: `WALL_${i}`, a: [w.a.x, w.a.z], b: [w.b.x, w.b.z], bottom: w.bottom, top: w.top })), spawns: [] }, name);
const tuning: TuningData = {
  ...repo,
  arenas: {
    ...repo.arenas,
    flat: arena('flat', [floor('WALK_floor', -20, -20, 20, 20)]),
    // Solid rock all round from z = -2 on: a high floor nothing steps up to.
    rock: arena('rock', [floor('WALK_floor', -20, -2, 20, 0.35), floor('WALK_rock', -20, -20, 20, -2, 1.5)]),
    lava: arena('lava', [floor('WALK_floor', -20, -2, 20, 0.35), floor('WALK_lava', -20, -20, 20, -2, 0, { lava: true })]),
    ledge: arena('ledge', [floor('WALK_floor', -20, -2, 20, 0.35), floor('WALK_below', -20, -20, 20, -2, -4)]),
    islet: arena('islet', [floor('WALK_floor', -0.2, -0.2, 0.2, 0.2), floor('WALK_lava', -20, -20, 20, -0.2, -0.5, { lava: true })]),
    gap: arena('gap', [floor('WALK_lava', -20, -1, 20, 20, 0, { lava: true }), floor('WALK_floor', -20, -20, 20, -1)]),
  },
};
/** `tuning`, its `flat` Arena with one Wall across the way at z = `z`. */
const walled = (z: number): TuningData => withWall({ x: -5, z }, { x: 5, z });
/** The Arena with one Wall behind Fighter 0 at z = `z`, and too little ground behind Fighter 1 for a Weapon flung over its shoulder. */
const behind = (z: number): TuningData => withWall({ x: -5, z }, { x: 5, z }, arena('flat', [floor('WALK_floor', -20, -20, 20, 0.35)]));
const withWall = (a: { x: number; z: number }, b: { x: number; z: number }, on = tuning.arenas.flat!): TuningData => ({ ...tuning, arenas: { ...tuning.arenas, flat: { ...on, walls: [{ id: 'w', a, b, bottom: 0, top: 3 }] } } });

const T = tuning.disarm;
const FLIGHT = secondsToTicks(T.flightSeconds);
const BACK = secondsToTicks(T.returnSeconds);

/** Fighter 0 at the origin facing +z, Fighter 1 `gap` in front of it, facing back. */
const duel = ({ weapon = 'Arming Sword', in: name = 'flat', gap = 1.3, y = 0 }: { weapon?: string; in?: string; gap?: number; y?: number } = {}, t = tuning): SimState =>
  createInitialState(t, 1, [{ position: { x: 0, z: 0 }, facing: 0, y }, { position: { x: 0, z: gap }, facing: Math.PI, y }], [weapon, 'Longsword'], undefined, name);
const patch = (s: SimState, i: number, p: Partial<FighterState>): SimState => ({ ...s, fighters: s.fighters.map((f, k) => (k === i ? { ...f, ...p } : f)) });
/** `s` with Fighter 0 Disarmed by Fighter 1 on its Tick. */
function struck(s: SimState, t = tuning, direction?: Direction): { s: SimState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  const f = disarmFighter(s.fighters, 0, 1, s.tick, arenaOf(t, s.arena), t, (e) => events.push(e), direction && { direction });
  return { s: { ...s, fighters: [f, ...s.fighters.slice(1)] }, events };
}
const me = (s: SimState) => s.fighters[0]!;
function play(s: SimState, n: number, a: Partial<Intent> | ((s: SimState) => Partial<Intent>) = {}, t = tuning): { s: SimState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  for (let k = 0; k < n; k++) {
    s = step(s, [{ ...IDLE_INTENT, ...(typeof a === 'function' ? a(s) : a) }], t);
    events.push(...s.events);
  }
  return { s, events };
}
const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) => events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
/** Walks Fighter 0 to its lying Weapon. */
const fetch = (s: SimState): Partial<Intent> => {
  const { at } = me(s).lost ?? { at: undefined };
  return at ? { move: { x: at.x - me(s).position.x, z: at.z - me(s).position.z } } : {};
};
const lyingAt = (s: SimState, t = tuning, direction?: Direction) => me(struck(s, t, direction).s).lost!.at;

describe('an early Chamber Disarms', () => {
  const placements = [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: 1.3 }, facing: Math.PI },
  ];
  /** Fighter 0's `direction` Attack, Chambered by Fighter 1 pressing on Tick `n` of its Release (1 = the first). */
  const chamber = (n: number, { t = tuning, direction = 'Overhead' as Direction, weapon = 'Arming Sword' } = {}): ScriptRun => {
    const release = attackTimings(t, weapon, direction).windUpEnd + 2;
    return runDuel(t, { placements, weapons: [weapon, 'Arming Sword'], a: attack(direction), b: [...wait(release + n - 2), ...attack(mirrorDirection(direction))] });
  };
  const events = (run: ScriptRun, type: SimEvent['type']) => run.events.filter((e) => e.type === type);

  it('pressed on any of the first `disarmSeconds` of the Release, the blades lock in a Bind that wrenches the Weapon away', () => {
    expect(disarmTicks(tuning)).toBe(3);
    const { lock, wrench } = bindTicks(tuning);
    for (const n of [1, 2, 3]) {
      const run = chamber(n);
      const [met] = events(run, 'Chamber');
      expect(events(run, 'Bind')).toEqual([expect.objectContaining({ fighter: 1, caught: 0, tick: met!.tick })]);
      const [lost, ...more] = events(run, 'Disarmed') as (DisarmedEvent & { tick: number })[];
      expect(more).toEqual([]);
      // The very timing of a Primed Blade's.
      expect(lost).toMatchObject({ fighter: 0, by: 1, wrenched: true, tick: met!.tick + tuning.fighter.hitStop!.block + lock + wrench });
      expect(lost).not.toHaveProperty('primed');
      const f = run.states[lost!.tick]!.fighters[0]!;
      expect(f).toMatchObject({ action: { kind: 'Stagger', cause: 'Disarmed' }, sheathed: true, weapon: 'Arming Sword', lost: { at: lost!.at, tick: lost!.tick, wrenched: true } });
      // Over the shoulder of the chamberer, who stands at +z.
      expect(lost!.at.z).toBeGreaterThan(1.3 + 2);
      // The chamberer's own Attack ended in the Bind: nobody was hit.
      expect(events(run, 'Hit')).toEqual([]);
    }
  });

  it('spends no Primed Blade', () => {
    let s = patch(duel(), 1, { special: PRIMED, weapon: 'Arming Sword', action: { kind: 'Attack', direction: 'Overhead', phase: 'Wind-up', landed: false } });
    s = patch(s, 0, { action: { kind: 'Attack', direction: 'Overhead', phase: 'Release', landed: false, chamberedBy: [1], chamberedEarly: [1] } });
    const now = patch(s, 0, { action: { kind: 'Stagger', cause: 'Chambered' } });
    const at = { x: 0, y: 1, z: 0.6 };
    const contact: Contact = { attacker: 0, defender: 1, direction: 'Overhead', point: at, bladeSpeed: 5, onHead: true, blade: { hilt: at, tip: at }, travel: at, blocked: false, chambered: true };
    s = { ...now, fighters: bindChambered(s.fighters, now.fighters, [contact], 1, arenaOf(tuning, 'flat'), tuning, () => undefined) };
    for (let t = 0; t < 45; t++) s = step(s, [], tuning);
    expect(s.fighters[0]!.lost).toMatchObject({ wrenched: true });
    expect(s.fighters[1]!.special).toEqual(PRIMED);
  });

  it('pressed later in the window it is a Chamber and no more, its Attack carrying no record', () => {
    for (const n of [4, 9]) {
      const run = chamber(n);
      expect(events(run, 'Chamber')).toHaveLength(1);
      expect(events(run, 'Disarmed')).toEqual([]);
      for (const s of run.states) {
        expect(s.fighters[0]).not.toHaveProperty('lost');
        expect(s.fighters[0]!.action).not.toHaveProperty('chamberedEarly');
      }
    }
  });

  it('disarmSeconds 0 turns it off', () => {
    const off = { ...tuning, chamber: { ...tuning.chamber, disarmSeconds: 0 } };
    const run = chamber(1, { t: off });
    expect(events(run, 'Chamber')).toHaveLength(1);
    expect(events(run, 'Disarmed')).toEqual([]);
  });

  it('an early press whose Attack never meets the blades Disarms nobody', () => {
    const release = attackTimings(tuning, 'Arming Sword', 'Overhead').windUpEnd + 2;
    const run = runDuel(tuning, { distance: 5, a: attack('Overhead'), b: [...wait(release - 1), ...attack('Overhead')] });
    expect(run.events.filter((e) => e.type === 'Chamber' || e.type === 'Disarmed')).toEqual([]);
  });

  it('takes both Twin Swords, and the sword with its shield', () => {
    for (const weapon of ['Twin Swords', 'Sword and Shield']) {
      const run = chamber(1, { weapon });
      expect(events(run, 'Disarmed'), weapon).toHaveLength(1);
      const f = run.states[events(run, 'Disarmed')[0]!.tick + 5]!.fighters[0]!;
      expect(f).toMatchObject({ weapon, sheathed: true });
      expect(weaponless(f)).toBe(true);
    }
  });

  describe('resolved after the Tick\'s contacts', () => {
    const at = { x: 0, y: 1, z: 1 };
    const contact = (defender: number): Contact => ({ attacker: 0, defender, direction: 'Overhead', point: at, bladeSpeed: 5, onHead: true, blade: { hilt: at, tip: at }, travel: at, blocked: false, chambered: true });
    const chambering = { action: { kind: 'Attack', direction: 'Overhead', phase: 'Wind-up', landed: false } } as const;
    const swinging = (early: number[]): SimState => patch(patch(patch(createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0.5, z: 1.3 }, facing: Math.PI }, { position: { x: -0.5, z: 1.3 }, facing: Math.PI }], [], [0, 1, 1], 'flat'), 1, chambering), 2, chambering), 0, {
      action: { kind: 'Attack', direction: 'Overhead', phase: 'Release', landed: false, chamberedBy: [1, 2], ...(early.length > 0 ? { chamberedEarly: early } : {}) },
    });
    const resolve = (before: SimState, now = patch(before, 0, { action: { kind: 'Stagger', cause: 'Chambered' } })) => {
      const events: SimEvent[] = [];
      return { out: bindChambered(before.fighters, now.fighters, [contact(1), contact(2)], 7, arenaOf(tuning, 'flat'), tuning, (e) => events.push(e)), events: ofType(events, 'Disarmed'), binds: ofType(events, 'Bind') };
    };

    it('of several chamberers, the first early one catches it, alone', () => {
      expect(resolve(swinging([1, 2])).binds).toEqual([expect.objectContaining({ fighter: 1, caught: 0 })]);
      expect(resolve(swinging([1, 2])).events).toEqual([]);
      expect(resolve(swinging([2])).binds).toEqual([expect.objectContaining({ fighter: 2 })]);
      expect(resolve(swinging([])).binds).toEqual([]);
    });

    it('a chamberer struck on that very Tick holds nothing', () => {
      const before = swinging([1]);
      const now = patch(patch(before, 0, { action: { kind: 'Stagger', cause: 'Chambered' } }), 1, { action: { kind: 'Stagger', cause: 'Hit' } });
      expect(resolve(before, now)).toMatchObject({ events: [], binds: [] });
    });

    it('a Trade that Staggered the attacker already leaves that Stagger and Disarms it; one that felled it does not', () => {
      const before = swinging([1]);
      const hurt = patch(before, 0, { hp: 40, action: { kind: 'Stagger', cause: 'Hit' }, motion: { name: 'Stagger', tick: 0 } });
      expect(resolve(before, hurt).out[0]).toMatchObject({ hp: 40, action: { kind: 'Stagger', cause: 'Hit' }, lost: { tick: 7 } });
      const dead = resolve(before, patch(hurt, 0, { hp: 0 }));
      expect(dead.events).toEqual([]);
      expect(dead.out[0]).not.toHaveProperty('lost');
    });
  });
});

describe('disarmFighter', () => {
  it('does nothing to a Fighter without its Weapon in hand', () => {
    const s = duel();
    for (const p of [{ sheathed: true }, { sheathed: true, noWeapon: true as const }, { hp: 0 }, { benched: true as const }]) {
      const gone = patch(s, 0, p);
      const { s: after, events } = struck(gone);
      expect(me(after)).toBe(me(gone));
      expect(events).toEqual([]);
      expect(canBeDisarmed(me(gone))).toBe(false);
    }
    const lost = struck(s).s;
    expect(me(struck(lost).s)).toBe(me(lost));
  });

  it('leaves the state it was given as it was, and ends an Action that needs the Weapon in Idle', () => {
    for (const intent of [{ attack: true }, { block: true }, { sheathe: true }] as Partial<Intent>[]) {
      const busy = play(duel({ gap: 5 }), 6, intent).s;
      expect(me(busy).action.kind).not.toBe('Idle');
      const before = hashState(busy);
      expect(me(struck(busy).s)).toMatchObject({ action: { kind: 'Idle' }, sheathed: true, motion: { name: 'SheathedIdle' } });
      expect(hashState(busy)).toBe(before);
      expect(() => play(struck(busy).s, 60, intent)).not.toThrow();
    }
  });

  it('a Fighter lying down stays down, its guard dropped', () => {
    const down = patch(duel(), 0, { action: { kind: 'Knockdown', phase: 'Rising', ticks: 0, guard: 'Left' }, motion: { name: 'GetUp', tick: 20 } });
    expect(me(struck(down).s).action).toMatchObject({ kind: 'Knockdown', phase: 'Rising', guard: null });
  });

  it('struck away by itself (the dev key), it flies the way it faces', () => {
    const s = duel({ gap: 10 });
    expect(disarmFighter(s.fighters, 0, 0, 0, arenaOf(tuning, 'flat'), tuning, () => {}).lost!.at).toEqual({ x: 0, y: 0, z: T.distance });
  });
});

describe('the Disarmed', () => {
  it('is Weaponless: attack Punches, block and sheathe do nothing, and it runs', () => {
    const s = struck(duel({ gap: 10 })).s;
    expect(weaponless(me(s))).toBe(true);
    expect(play(s, 1, { attack: true }).events).toContainEqual({ type: 'PunchPhase', fighter: 0, hand: 'right', phase: 'Wind-up' });
    for (const intent of [{ block: true }, { sheathe: true }] as Partial<Intent>[]) {
      const after = play(s, 30, intent);
      expect(me(after.s)).toMatchObject({ action: { kind: 'Idle' }, sheathed: true, motion: { name: 'SheathedIdle' } });
    }
    // Held into a Punch's Wind-up, block pulls it back into no Draw.
    const punching = play(s, 20, { attack: true }).s;
    expect(me(play(punching, 1, { attack: true, block: true }).s).action.kind).toBe('Punch');
    const run = play(s, 10, { move: { x: 1, z: 0 } }).s;
    const armed = play(duel({ gap: 10 }), 10, { move: { x: 1, z: 0 } }).s;
    expect(me(run).position.x).toBeGreaterThan(me(armed).position.x * 1.2);
  });

  it('a Disarmed shield-bearer bears no shield against a Kick: standing still it is only Shoved', () => {
    const kick = (s: SimState) => {
      const events: SimEvent[] = [];
      for (let k = 0; k < 40; k++) {
        s = step(s, [IDLE_INTENT, { ...IDLE_INTENT, kick: k === 0 }], tuning);
        events.push(...s.events);
      }
      return ofType(events, 'KickLanded').map((e) => e.outcome);
    };
    const s = duel({ weapon: 'Sword and Shield', gap: 0.9 });
    expect(kick(s)).toEqual(['Knockdown']);
    expect(kick(struck(s).s)).toEqual(['Shove']);
  });
});

describe('where it lands', () => {
  it("over the striker's shoulder, well past it: its right for a Left, its left for a Right, its right for any other", () => {
    const a = (T.shoulderAngle * Math.PI) / 180;
    // The striker stands at +z facing -z, so its right is +x.
    const right = { x: expect.closeTo(T.distance * Math.sin(a), 9), y: 0, z: expect.closeTo(-T.distance * Math.cos(a), 9) };
    for (const direction of [undefined, 'Overhead', 'Thrust', 'Left'] as const) expect(lyingAt(duel(), tuning, direction)).toEqual(right);
    expect(lyingAt(duel(), tuning, 'Right')).toEqual({ ...right, x: expect.closeTo(-T.distance * Math.sin(a), 9) });
    expect(lyingAt(duel()).z).toBeGreaterThan(1.3 + 2);
  });

  it('its way there passes beside the striker, not through it', () => {
    const at = lyingAt(duel());
    // How far the striker (0, 1.3) stands off the line from the owner (0, 0).
    expect((1.3 * at.x) / Math.hypot(at.x, at.z)).toBeGreaterThan(tuning.fighter.radius);
  });

  it('over the other shoulder where a Wall cuts its own short', () => {
    const t = withWall({ x: 1, z: -5 }, { x: 1, z: 10 });
    const open = lyingAt(duel(), tuning, 'Right');
    for (const direction of ['Left', 'Overhead', 'Right'] as const) expect(lyingAt(duel({}, t), t, direction)).toEqual(open);
  });

  it('straight away from a striker with its back to a Wall', () => {
    const t = walled(1.8);
    for (const direction of ['Left', 'Right', 'Overhead'] as const) expect(lyingAt(duel({}, t), t, direction)).toEqual({ x: expect.closeTo(0, 9), y: 0, z: expect.closeTo(-T.distance, 9) });
  });

  it('stops short of a Wall on its way, where a body can reach it', () => {
    // Behind the striker, but room enough to land past it.
    const past = lyingAt(duel({}, walled(3)), walled(3));
    expect(past.z).toBeGreaterThan(2.4);
    expect(past.z).toBeLessThan(2.9);
    // No room behind it: straight away, up to the Wall there.
    for (const z of [-0.6, -1.3, -2.05]) {
      const at = lyingAt(duel({}, behind(z)), behind(z));
      expect(at.z).toBeGreaterThan(z + 0.1);
      expect(at.z).toBeLessThan(z + 0.6);
    }
    expect(lyingAt(duel({ in: 'rock' })).z).toBeCloseTo(-2, 0);
    expect(lyingAt(duel({ in: 'rock' }))).toMatchObject({ y: 0 });
  });

  it('never in lava nor over a ledge, but a little back from it', () => {
    for (const name of ['lava', 'ledge']) {
      const at = lyingAt(duel({ in: name }));
      expect(at.y, name).toBe(0);
      expect(at.z, name).toBeGreaterThan(-1.9);
      expect(at.z, name).toBeLessThan(-1.4);
    }
  });

  it("at its owner's feet with nowhere to go, and picked up there once it has landed", () => {
    const s = struck(duel({ in: 'islet' })).s;
    expect(me(s).lost!.at).toEqual({ x: 0, y: 0, z: 0 });
    expect(me(play(s, FLIGHT - 1).s).lost).toBeDefined();
    const { s: after, events } = play(s, FLIGHT);
    expect(ofType(events, 'WeaponRecovered')).toEqual([{ type: 'WeaponRecovered', fighter: 0, returned: false }]);
    expect(me(after)).toMatchObject({ sheathed: false, action: { kind: 'Idle' } });
  });

  it('for an owner in the air, on the ground below it, or over lava on the first safe ground along the way', () => {
    const air = { vx: 0, vz: 0, vy: 0, peakY: 2, ticks: 5, jumped: true };
    expect(lyingAt(patch(duel(), 0, { y: 2, air }))).toEqual(lyingAt(duel()));
    expect(lyingAt(patch(duel({ in: 'gap' }), 0, { y: 2, air })).z).toBeLessThan(-1);
  });
});

describe('lostWeaponAt', () => {
  it('flies from the hand to where it lies in an arc, turning whole turns, then lies there', () => {
    const lost = me(struck(duel()).s).lost!;
    const at = (tick: number) => lostWeaponAt(lost, tick, tuning);
    expect(at(0)).toEqual({ position: lost.from, turn: 0, flown: 0, landed: false });
    const half = at(FLIGHT / 2);
    expect(half.position.y).toBeCloseTo((lost.from.y + lost.at.y) / 2 + T.arcHeight, 9);
    expect(half.landed).toBe(false);
    expect(at(FLIGHT / 2 + 0.5).position.z).toBeGreaterThan(half.position.z);
    for (const tick of [FLIGHT, FLIGHT + 0.5, 500]) expect(at(tick)).toMatchObject({ position: lost.at, flown: 1, landed: true });
    expect((at(FLIGHT).turn / (2 * Math.PI)) % 1).toBeCloseTo(0, 9);
  });
});

describe('having it back', () => {
  it('walked to, it is in hand at once and Attacks; not from beyond reach, in a Punch or in the air', () => {
    for (const weapon of ['Arming Sword', 'Longsword', 'Twin Swords', 'Sword and Shield']) {
      const s = struck(duel({ weapon })).s;
      const { s: armed, events } = play(s, 200, fetch);
      expect(ofType(events, 'WeaponRecovered'), weapon).toEqual([{ type: 'WeaponRecovered', fighter: 0, returned: false }]);
      expect(me(armed)).not.toHaveProperty('lost');
      expect(me(armed)).toMatchObject({ weapon, sheathed: false });
      expect(weaponless(me(armed))).toBe(false);
      expect(me(play(armed, 1, { attack: true }).s).action.kind).toBe('Attack');
    }
    const landed = play(struck(duel()).s, FLIGHT + 5).s;
    const { at } = me(landed).lost!;
    const beside = (gap: number, p: Partial<FighterState> = {}) => recoverWeapons(patch(landed, 0, { position: { x: at.x + gap, z: at.z }, ...p }).fighters, landed.tick, tuning, () => {})[0]!;
    expect(beside(T.reach - 0.01).lost).toBeUndefined();
    expect(beside(T.reach + 0.01).lost).toBeDefined();
    expect(beside(0, { action: { kind: 'Punch', hand: 'left', phase: 'Wind-up', landed: false } }).lost).toBeDefined();
    expect(beside(0, { air: { vx: 0, vz: 0, vy: 1, peakY: 1, ticks: 1, jumped: true } }).lost).toBeDefined();
    expect(beside(0, { hitStop: { ticks: 2 } }).lost).toBeDefined();
    expect(beside(0, { hp: 0 }).lost).toBeDefined();
    expect(beside(0, { benched: true }).lost).toBeDefined();
  });

  it('takes nobody else: an enemy on it leaves it lying', () => {
    const landed = play(struck(duel()).s, FLIGHT + 5).s;
    const { at } = me(landed).lost!;
    const { s, events } = play(patch(landed, 1, { position: { x: at.x, z: at.z } }), 5);
    expect(events.some((e) => e.type === 'WeaponRecovered')).toBe(false);
    expect(me(s).lost).toBeDefined();
  });

  it('comes back by itself after `returnSeconds`, Sheathed, to be Drawn, frozen by Hit-stop or not', () => {
    const s = struck(duel({ gap: 10 })).s;
    const almost = play(s, BACK - 1).s;
    expect(me(almost).lost).toBeDefined();
    for (const from of [almost, patch(almost, 0, { hitStop: { ticks: 5 } })]) {
      const { s: back, events } = play(from, 1);
      expect(events).toContainEqual({ type: 'WeaponRecovered', fighter: 0, returned: true });
      expect(me(back)).not.toHaveProperty('lost');
      expect(me(back).sheathed).toBe(true);
      expect(me(play(back, 10, { block: true }).s).action.kind).toBe('Draw');
    }
  });

  it('never before it has landed, however short the return', () => {
    const quick = { ...tuning, disarm: { ...T, returnSeconds: 0.1 } };
    const s = struck(duel({}, quick), quick).s;
    expect(me(play(s, FLIGHT - 1, {}, quick).s).lost).toBeDefined();
    expect(me(play(s, FLIGHT, {}, quick).s).lost).toBeUndefined();
  });

  it('has no part once the Duel is over, and a new Duel starts armed', () => {
    let m = createMatch(tuning, { bestOf: 3, seed: 1, distance: 6, arena: 'flat' });
    const lost = struck(m.duel).s;
    m = { ...m, duel: patch(lost, 1, { hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }) };
    // The Duel's end is noted as a Fighter falls; here the state itself says so.
    m = { ...m, duel: { ...m.duel, duel: { status: 'Over', winner: 0, tick: 0 } }, nextDuelTick: m.tick + BACK + 10, score: [1, 0] };
    for (let k = 0; k < BACK + 5; k++) m = stepMatch(m, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(m.duelNumber).toBe(1);
    expect(me(m.duel).lost).toBeDefined();
    for (let k = 0; k < 10; k++) m = stepMatch(m, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(m.duelNumber).toBe(2);
    expect(me(m.duel)).toMatchObject({ sheathed: false });
    expect(me(m.duel)).not.toHaveProperty('lost');
  });
});

describe('determinism', () => {
  it('a state in which nobody was Disarmed has no trace of it, and one that had its Weapon back neither', () => {
    const s = play(duel(), 30, { attack: true }).s;
    for (const f of s.fighters) expect(Object.keys(f)).not.toContain('lost');
    const back = play(struck(duel()).s, 200, fetch).s;
    expect(Object.keys(me(back))).not.toContain('lost');
  });

  it('plays on the same from a snapshot taken in the flight, lying and as it is taken up', () => {
    const start = struck(duel()).s;
    const whole = play(start, 300, fetch).s;
    const taken = (() => {
      let n = 0;
      for (let s = start; me(s).lost; n++) s = play(s, 1, fetch).s;
      return n;
    })();
    for (const n of [10, FLIGHT, taken - 1, taken]) {
      const mid = restore(snapshot(play(start, n, fetch).s));
      expect(hashState(play(mid, 300 - n, fetch).s)).toBe(hashState(whole));
    }
  });
});

describe("a Run's inventory while the Weapon is lost", { timeout: 60_000 }, () => {
  const run = createMatch(repo, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
  const main = { kind: 'weapon', slot: 0 } as const;
  const second = { kind: 'weapon', slot: 1 } as const;
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const relic = { kind: 'relic', slot: 0 } as const;
  const inv = (p: Partial<Inventory> = {}): Inventory => ({ ...startingInventory('Longsword'), bag: ['Arming Sword', 'Whetstone', 'Whetstone', 'Longsword'].map(gradeOneItem), ...p });
  const armed = (p: Partial<Inventory> = {}): FighterState => holdInventory(run.duel.fighters[0]!, inv(p), repo);
  const lose = (f: FighterState): FighterState => disarmFighter([f], 0, 0, run.duel.tick, arenaOf(arenaTuning(repo, run.duel.arena), run.duel.arena), repo, () => {});

  it('refuses a wield, a place and a combine that touch a Weapon slot, and only while it is lost', () => {
    const two = { weapons: [gradeOneItem('Longsword'), gradeOneItem('Dagger')] };
    const acts: ((f: FighterState) => FighterState)[] = [
      (f) => useInventory(f, { wield: 1 }, repo).fighter,
      (f) => useInventory(f, { place: { from: main, to: 'drop' } }, repo).fighter,
      (f) => useInventory(f, { place: { from: second, to: bag(5) } }, repo).fighter,
      (f) => useInventory(f, { place: { from: bag(0), to: second } }, repo).fighter,
      (f) => useInventory(f, { place: { from: main, to: second } }, repo).fighter,
      (f) => useCombine(f, { a: bag(3), b: main }, repo).fighter,
      (f) => useCombine(f, { a: bag(1), b: main }, repo).fighter,
    ];
    acts.forEach((act, k) => {
      const f = armed(two);
      expect(act(f), `act ${k}, armed`).not.toBe(f);
      const g = lose(f);
      expect(g.lost).toBeDefined();
      expect(act(g), `act ${k}, Disarmed`).toBe(g);
    });
  });

  it('lets everything else change, still Sheathed with its Weapon in its slot', () => {
    const g = lose(armed());
    const relicOn = useInventory(g, { place: { from: bag(1), to: relic } }, repo).fighter;
    expect(relicOn.inventory!.relics).toEqual([gradeOneItem('Whetstone')]);
    expect(useInventory(g, { place: { from: bag(0), to: 'drop' } }, repo).dropped).toEqual({ kind: 'weapon', item: gradeOneItem('Arming Sword') });
    const { fighter: made, combined } = useCombine(g, { a: bag(1), b: bag(2) }, repo);
    expect(combined!.result).toEqual({ name: 'Whetstone', grade: 2 });
    for (const f of [relicOn, made]) expect(f).toMatchObject({ sheathed: true, weapon: 'Longsword', lost: g.lost, inventory: { weapons: [gradeOneItem('Longsword')], weapon: 0 } });
  });

  it('a Weapon picked up goes to an empty Weapon slot or the bag, and is not wielded', () => {
    const take = (f: FighterState, item: Item) => {
      const at = { x: f.position.x, y: f.y, z: f.position.z };
      return takePickups([{ id: 0, kind: 'weapon', item, at, owner: null, taken: false }], [f, ...run.duel.fighters.slice(1)], run.config, repo).fighters[0]!;
    };
    const free = take(lose(armed({ bag: [] })), gradeOneItem('Halberd'));
    expect(free).toMatchObject({ sheathed: true, weapon: 'Longsword', inventory: { weapons: [{ name: 'Longsword' }, { name: 'Halberd' }], weapon: 0, bag: [] } });
    expect(free.lost).toBeDefined();
    const full = take(lose(armed({ weapons: [gradeOneItem('Longsword'), gradeOneItem('Dagger')], bag: [] })), gradeOneItem('Halberd'));
    expect(full).toMatchObject({ weapon: 'Longsword', sheathed: true, inventory: { weapon: 0, bag: [{ name: 'Halberd' }] } });
  });

  it('a new Floor starts armed, with every Item it had', () => {
    const m: MatchState = { ...run, duel: { ...run.duel, fighters: run.duel.fighters.map((f, i) => (i === 0 ? lose(armed()) : f)) } };
    const next = floorDuel(repo, m.config, 2, m.duel, m.duel.rng).fighters[0]!;
    expect(next).toMatchObject({ sheathed: false, weapon: 'Longsword', inventory: inv() });
    expect(next).not.toHaveProperty('lost');
  });
});

describe('a Soldier', () => {
  it('Disarmed and demoted to the Crowd is armed again when it is next promoted', () => {
    const small: TuningData = { ...repo, battle: { ...repo.battle, armySize: 40, deploy: { ...repo.battle.deploy, front: 10, perRank: 10 } } };
    const m = createMatch(small, { format: 'Battle', bestOf: 1, seed: 1, teams: [0] });
    const s = small.battle.armySize;
    const crowd = { ...m.duel.crowd!, slot: m.duel.crowd!.slot.map((k, i) => (i === s ? 1 : k)) };
    const geometry = arenaOf(small, m.arena);
    const player = standingFighter(small, geometry, { position: { x: 90, z: -60 }, facing: 0 }, 'Longsword', 0);
    const soldier: FighterState = { ...promotedFighter(small, m.arena, crowd, s), soldier: { index: s, since: 0, role: 'Attack' } };
    const lost = disarmFighter([soldier], 0, 0, 0, geometry, small, () => {});
    expect(lost.lost).toBeDefined();
    const after = stepBubbles({ ...m.duel, crowd, fighters: m.duel.fighters.map((f, i) => (i === 0 ? player : i === 1 ? lost : f)) }, 1, 600, small);
    expect(after.fighters[1]).toMatchObject({ benched: true });
    expect(after.fighters[1]).not.toHaveProperty('lost');
    const again = promotedFighter(small, m.arena, after.crowd!, s);
    expect(again).toMatchObject({ sheathed: false });
    expect(again).not.toHaveProperty('lost');
  });
});
