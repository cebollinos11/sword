import { describe, expect, it } from 'vitest';
import { loadTuningData, throwableNames, throwableTuning, THROWING_KNIVES, type ArenaGeometry } from '../tuning';
import { createInitialState, daggerCapacity, hashState, IDLE_INTENT, step, throwTimings, withThrowable, type Intent, type Placement, type SimState } from './index';
import type { SimEvent } from './events';

/** The Throwing Spear and the Fuma Shuriken (docs/plans/throwables.md, Stage 1): their flight, Blocks and Hits. */

const base = loadTuningData();
const corner = (x: number, z: number) => ({ x, y: 0, z });
const flat: ArenaGeometry = {
  name: 'contact',
  walk: [{ id: 'floor', points: [corner(-60, -60), corner(-60, 60), corner(60, 60), corner(60, -60)] }],
  walls: [],
  spawns: [],
};
const tuning = { ...base, arenas: { ...base.arenas, contact: flat } };
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const spear = throwableTuning(tuning, SPEAR);
const fuma = throwableTuning(tuning, FUMA);

/** Thrower (Fighter 0, carrying `kind`) at the origin facing +z; the rest on the +z axis, each facing `facing`, wielding `weapons[i]`. */
function lineup(kind: string, zs: number[], teams: number[], facing = Math.PI, weapons: string[] = []): SimState {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, ...zs.map((z) => ({ position: { x: 0, z }, facing }))];
  const s = createInitialState(tuning, 1, placements, weapons, teams, 'contact');
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, tuning) : f)) };
}

const intents = (n: number, per: Record<number, Partial<Intent>>): Intent[] => Array.from({ length: n }, (_, i) => ({ ...IDLE_INTENT, ...per[i] }));
const tick = (s: SimState, per: Record<number, Partial<Intent>> = {}): SimState => step(s, intents(s.fighters.length, per), tuning);

/** Press throw with Fighter 0, then run until the throw is spent (or `ticks` run out): every event on the way, and the last state. */
function throwAndWatch(s: SimState, others: (n: number) => Record<number, Partial<Intent>> = () => ({}), ticks = 400): { at: SimState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let launched = false;
  for (let n = 0; n < ticks; n++) {
    s = tick(s, { ...others(n), 0: { throw: n === 0 } });
    events.push(...s.events);
    launched ||= s.daggers.length > 0;
    if (launched && s.daggers.length === 0) break;
  }
  return { at: s, events };
}

const hits = (events: SimEvent[]) => events.filter((e): e is Extract<SimEvent, { type: 'DaggerHit' }> => e.type === 'DaggerHit');

describe('Throwables in Tuning Data', () => {
  it('lists the Throwing Knives first, then the Spear, the Fuma, the hook, the cannon and the ace', () => {
    expect(throwableNames(tuning)).toEqual([THROWING_KNIVES, SPEAR, FUMA, 'Grappling Hook', 'Fireworks Cannon', 'Explosive Ace', 'Boulder']);
    expect(throwableTuning(tuning)).toBe(tuning.dagger);
    expect(() => throwableTuning(tuning, 'Boomerang')).toThrow(/Unknown Throwable/);
  });

  it('gives a Fighter a full count of its kind, and leaves a dagger-carrier as it always was', () => {
    const s = createInitialState(tuning, 1);
    const f = s.fighters[0]!;
    expect(f.throwable).toBeUndefined();
    expect(withThrowable(f, THROWING_KNIVES, tuning)).toEqual(f);
    const armed = withThrowable(f, SPEAR, tuning);
    expect(armed.throwable).toBe(SPEAR);
    expect(armed.daggers).toBe(spear.count);
    expect(daggerCapacity(tuning, withThrowable(f, FUMA, tuning))).toBe(fuma.count);
    expect(daggerCapacity(tuning, { ...armed, mods: { ...armed.mods, daggers: 1 } as never })).toBe(spear.count + 1);
  });

  it('winds a Spear or a Fuma up more slowly than a dagger', () => {
    const weapon = Object.keys(tuning.weapons)[0]!;
    const dagger = throwTimings(tuning, { weapon });
    expect(throwTimings(tuning, { weapon, throwable: SPEAR }).windUpEnd).toBeGreaterThan(dagger.windUpEnd);
    expect(throwTimings(tuning, { weapon, throwable: FUMA }).windUpEnd).toBeGreaterThan(dagger.windUpEnd);
  });
});

describe('Throwing Spear', () => {
  it('flies faster than a dagger and knocks its victim down, with no Slow', () => {
    const { at, events } = throwAndWatch(lineup(SPEAR, [8], [0, 1]), () => ({ 1: { move: { x: 0, z: 1 }, face: 0 } }));
    const thrown = events.find((e) => e.type === 'DaggerThrown');
    expect(thrown).toMatchObject({ kind: SPEAR });
    const [hit] = hits(events);
    expect(hit).toMatchObject({ kind: SPEAR, thrower: 0, defender: 1 });
    expect(hit!.damage).toBeCloseTo(spear.damage * tuning.hitZones[hit!.zone].multiplier, 9);
    expect(at.fighters[1]!.action.kind).toBe('Knockdown');
    expect(at.fighters[1]!.slow).toBeUndefined();
    expect(at.fighters[0]!.daggers).toBe(spear.count - 1);
    expect(spear.speed).toBeGreaterThan(tuning.dagger.speed);
  });

  it('pushes a standing victim its knockdownSlide along its flight, not by its speed', () => {
    const { at } = throwAndWatch(lineup(SPEAR, [8], [0, 1]));
    let s = at;
    for (let n = 0; n < spear.knockdownSlideTicks + 10; n++) s = tick(s);
    const moved = s.fighters[1]!.position;
    expect(Math.abs(moved.x)).toBeLessThan(0.15);
    expect(moved.z - 8).toBeGreaterThan(spear.knockdownSlide * 0.8);
    expect(moved.z - 8).toBeLessThan(spear.knockdownSlide * 1.2);
  });

  it('goes through a sword Block raised in time', () => {
    const release = throwTimings(tuning, { weapon: Object.keys(tuning.weapons)[0]!, throwable: SPEAR }).windUpEnd + 1;
    const { at, events } = throwAndWatch(lineup(SPEAR, [6], [0, 1]), (n) => ({ 1: { block: n >= release, face: Math.PI } }));
    expect(events.some((e) => e.type === 'DaggerBlocked')).toBe(false);
    expect(hits(events)).toHaveLength(1);
    expect(at.fighters[1]!.action.kind).toBe('Knockdown');
  });

  it('is Blocked cleanly by a shield raised in time: no damage, no Knockdown, a strong Block Impact', () => {
    const release = throwTimings(tuning, { weapon: Object.keys(tuning.weapons)[0]!, throwable: SPEAR }).windUpEnd + 1;
    const { at, events } = throwAndWatch(lineup(SPEAR, [6], [0, 1], Math.PI, ['Arming Sword', 'Sword and Shield']), (n) => ({ 1: { block: n >= release, face: Math.PI } }));
    expect(events.some((e) => e.type === 'DaggerBlocked' && e.defender === 1 && e.kind === SPEAR)).toBe(true);
    expect(hits(events)).toHaveLength(0);
    expect(at.fighters[1]!.hp).toBe(at.fighters[1]!.maxHp);
    expect(at.fighters[1]!.action.kind).toBe('Block');
    expect(at.fighters[1]!.blockImpact).toBeDefined();
  });

  it('passes through a teammate and hits the enemy behind', () => {
    const { events } = throwAndWatch(lineup(SPEAR, [3, 7], [0, 0, 1]));
    expect(hits(events).map((h) => h.defender)).toEqual([2]);
  });
});

describe('Fuma Shuriken', () => {
  it('cuts through every Fighter in its path, teammates too, each once, and Staggers each without a Slow', () => {
    // Fighter 1 a teammate, 2 and 3 enemies, all on its line.
    const { at, events } = throwAndWatch(lineup(FUMA, [3, 6, 9], [0, 0, 1, 1]));
    const cut = hits(events);
    expect(cut.map((h) => h.defender)).toEqual([1, 2, 3]);
    for (const h of cut) {
      expect(h.kind).toBe(FUMA);
      expect(at.fighters[h.defender]!.hp).toBeCloseTo(at.fighters[h.defender]!.maxHp - h.damage, 9);
      expect(at.fighters[h.defender]!.slow).toBeUndefined();
    }
    expect(events.filter((e) => e.type === 'Stagger' && e.cause === 'Hit').map((e) => (e as { fighter: number }).fighter).sort()).toEqual([1, 2, 3]);
    // Never its thrower.
    expect(at.fighters[0]!.hp).toBe(at.fighters[0]!.maxHp);
  });

  it('flies on past them until the ground or its Ticks stop it', () => {
    let s = lineup(FUMA, [3], [0, 1]);
    let seenAfterHit = false;
    let hit = false;
    for (let n = 0; n < 600; n++) {
      s = tick(s, { 0: { throw: n === 0 } });
      if (s.events.some((e) => e.type === 'DaggerHit')) hit = true;
      else if (hit && s.daggers.length > 0) seenAfterHit = true;
      if (hit && s.daggers.length === 0) break;
    }
    expect(hit).toBe(true);
    expect(seenAfterHit).toBe(true);
    expect(s.daggers).toHaveLength(0);
  });

  it('goes through a sword Block, but a shield stops it there', () => {
    const release = throwTimings(tuning, { weapon: Object.keys(tuning.weapons)[0]!, throwable: FUMA }).windUpEnd + 1;
    const guard = (n: number) => ({ 1: { block: n >= release, face: Math.PI }, 2: { block: n >= release, face: Math.PI } });
    // A sword Block: both behind are cut.
    const sword = throwAndWatch(lineup(FUMA, [4, 8], [0, 1, 1]), guard);
    expect(hits(sword.events).map((h) => h.defender)).toEqual([1, 2]);
    // A shield in front: Blocked, and the one behind it is never reached.
    const shield = throwAndWatch(lineup(FUMA, [4, 8], [0, 1, 1], Math.PI, ['Arming Sword', 'Sword and Shield', 'Arming Sword']), guard);
    expect(shield.events.some((e) => e.type === 'DaggerBlocked' && e.defender === 1)).toBe(true);
    expect(hits(shield.events)).toHaveLength(0);
  });

  it('bounces off the environment its `bounces` times, then sticks in the next', () => {
    expect(fuma.bounces).toBe(3);
    // A corridor: Walls 3 m ahead of and behind the thrower, so it bounces back and forth between them.
    const box = { ...tuning, arenas: { ...tuning.arenas, contact: { ...flat, walls: [-3, 3].map((z, k) => ({ id: `w${k}`, a: { x: -10, z }, b: { x: 10, z }, bottom: 0, top: 4 })) } } };
    let s = createInitialState(box, 1, [{ position: { x: 0, z: 0 }, facing: 0 }], [], [0], 'contact');
    s = { ...s, fighters: s.fighters.map((f) => withThrowable(f, FUMA, box)) };
    const events: SimEvent[] = [];
    let launched = false;
    for (let n = 0; n < 400; n++) {
      s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }], box);
      events.push(...s.events);
      launched ||= s.daggers.length > 0;
      if (launched && s.daggers.length === 0) break;
    }
    const bounces = events.filter((e): e is Extract<SimEvent, { type: 'DaggerBounced' }> => e.type === 'DaggerBounced');
    expect(bounces).toHaveLength(3);
    // Off the Wall ahead first, flying back toward the thrower.
    expect(bounces[0]!.point.z).toBeCloseTo(3, 6);
    expect(bounces[0]!.direction.z).toBeLessThan(0);
    expect(bounces[1]!.direction.z).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === 'DaggerStuck')).toHaveLength(1);
    // It never cuts its own thrower on the way back.
    expect(s.fighters[0]!.hp).toBe(s.fighters[0]!.maxHp);
  });

  it('a Spear or a dagger never bounces', () => {
    expect(spear.bounces).toBe(0);
    expect(throwableTuning(tuning, THROWING_KNIVES).bounces).toBe(0);
  });

  it('rewards no kill of a teammate', () => {
    let s = lineup(FUMA, [3], [0, 0]);
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? { ...f, hp: 1 } : f)) };
    const { at } = throwAndWatch(s);
    expect(at.fighters[1]!.hp).toBe(0);
    expect(at.fighters[0]!.daggers).toBe(fuma.count - 1);
  });

  it('is deterministic: the same throw gives the same hash every Tick', () => {
    const run = () => {
      let s = lineup(FUMA, [3, 6], [0, 1, 1]);
      const out: string[] = [];
      for (let n = 0; n < 160; n++) {
        s = tick(s, { 0: { throw: n === 0 } });
        out.push(hashState(s));
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
