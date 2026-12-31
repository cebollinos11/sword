import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData, throwableTuning, type ArenaGeometry } from '../tuning';
import { arenaOf } from './arena';
import { groundOf } from './battlefield';
import { blastReaches } from './blast';
import type { CrowdState } from './crowd';
import { soldierCylinder } from './daggerCrowd';
import { arenaTuning, deployWarbands, floorArenaName, floorOf } from './delver';
import { flatFloors } from './delver/flat.testdata';
import { battleMapOf } from './destinations';
import { unboundSlot } from './bubble';
import type { SimEvent } from './events';
import { createInitialState, IDLE_INTENT, step, throwTimings, withThrowable, type DaggerState, type Intent, type Placement, type SimState } from './index';
import { standingFighter } from './step';

/** The Fireworks Cannon (docs/plans/fireworks-cannon.md): a rocket that flies straight, blows up on whatever it meets, and knocks everyone near down, outwards. */

const base = loadTuningData();
const corner = (x: number, z: number) => ({ x, y: 0, z });
const wallOf = (id: string, a: { x: number; z: number }, b: { x: number; z: number }) => ({ id, a, b, bottom: 0, top: 3 });
const field = (walls: ArenaGeometry['walls'] = []): ArenaGeometry => ({ name: 'contact', walk: [{ id: 'floor', points: [corner(-60, -60), corner(-60, 60), corner(60, 60), corner(60, -60)] }], walls, spawns: [] });
const on = (arena: ArenaGeometry) => ({ ...base, arenas: { ...base.arenas, contact: arena } });
const tuning = on(field());
const CANNON = 'Fireworks Cannon';
const kind = throwableTuning(tuning, CANNON);
const blast = kind.blast!;
const WIND_UP = throwTimings(tuning, { weapon: defaultWeaponName(tuning), throwable: CANNON }).windUpEnd;

interface At {
  readonly x: number;
  readonly z: number;
  readonly team: number;
  readonly weapon?: string;
  readonly facing?: number;
}

/** The cannoneer (Fighter 0, team 0) at the origin facing +z, and the `others`. */
function lineup(others: readonly At[], t = tuning): SimState {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, ...others.map(({ x, z, facing = Math.PI }) => ({ position: { x, z }, facing }))];
  const s = createInitialState(t, 1, placements, ['Arming Sword', ...others.map((o) => o.weapon ?? 'Arming Sword')], [0, ...others.map((o) => o.team)], 'contact');
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, CANNON, t) : f)) };
}

/** Fire, and run until the rocket has blown up (or `ticks` run out): every event, the rocket's places, and the state it blew up in. */
function fire(s: SimState, per: (n: number) => Record<number, Partial<Intent>> = () => ({}), t = tuning, ticks = 400) {
  const events: SimEvent[] = [];
  const path: DaggerState[] = [];
  for (let n = 0; n < ticks; n++) {
    const extra = per(n);
    s = step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...(i === 0 && { throw: n === 0 }), ...extra[i] })), t);
    events.push(...s.events);
    path.push(...s.daggers);
    if (s.events.some((e) => e.type === 'Blast')) break;
  }
  return { at: s, events, path };
}

const idle = (s: SimState, ticks: number, t = tuning): SimState => {
  for (let n = 0; n < ticks; n++) s = step(s, s.fighters.map(() => IDLE_INTENT), t);
  return s;
};
const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe("the Fireworks Cannon's kickback", () => {
  const { distance, ticks } = kind.kickback!;
  /** The state as the cannon has just gone off. */
  const shot = (s: SimState, t = tuning, jumpAt = -1): SimState => {
    for (let n = 0; n < 200; n++) {
      s = step(s, s.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, throw: n === 0, jump: n === jumpAt } : IDLE_INTENT)), t);
      if (of(s.events, 'DaggerThrown').length) return s;
    }
    throw new Error('it never fired');
  };

  it('throws its shooter back, still on its feet, and leaves the rocket its way', () => {
    const fired = shot(lineup([{ x: 40, z: 0, team: 1 }]));
    expect(of(fired.events, 'DaggerThrown')[0]).toMatchObject({ thrower: 0, kickback: true });
    const after = idle(fired, ticks);
    expect(after.fighters[0]!.position.z).toBeCloseTo(fired.fighters[0]!.position.z - distance, 6);
    expect(after.fighters[0]!.position.x).toBeCloseTo(0, 6);
    expect(after.fighters[0]!.action.kind).toBe('Throw');
    expect(after.fighters[0]!.slide).toBeUndefined();
  });

  it('stops at a Wall behind it', () => {
    const walled = on(field([wallOf('back', { x: -5, z: -0.8 }, { x: 5, z: -0.8 })]));
    const after = idle(shot(lineup([{ x: 40, z: 0, team: 1 }], walled), walled), ticks, walled);
    expect(after.fighters[0]!.position.z).toBeGreaterThan(-0.8);
    expect(after.fighters[0]!.position.z).toBeLessThan(0);
  });

  it('adds to its flight in the air', () => {
    const fired = shot(lineup([{ x: 40, z: 0, team: 1 }]), tuning, WIND_UP - 10);
    expect(fired.fighters[0]!.air?.vz).toBeCloseTo((-distance * 60) / ticks, 6);
  });
});

describe("the Fireworks Cannon's rocket", () => {
  it('flies dead straight at one speed, and blows up in mid-air when its Ticks run out', () => {
    const { events, path } = fire(lineup([{ x: 40, z: 0, team: 1 }]));
    const [first] = path;
    expect(path.length).toBeGreaterThan(kind.maxTicks - 3);
    for (const d of path) {
      expect(d.velocity).toEqual(first!.velocity);
      expect(d.position.y).toBeCloseTo(first!.position.y + (d.velocity.y * (d.ticks - first!.ticks)) / 60, 6);
    }
    expect(Math.hypot(first!.velocity.x, first!.velocity.y, first!.velocity.z)).toBeCloseTo(kind.speed, 6);
    expect(of(events, 'Blast')).toHaveLength(1);
    expect(of(events, 'Blast')[0]).toMatchObject({ kind: CANNON, thrower: 0 });
    expect(of(events, 'DaggerStuck')).toHaveLength(0);
  });

  it('hurts whom it strikes most, those near less, each once, and leaves those further off alone', () => {
    const { events, at } = fire(lineup([{ x: 0, z: 8, team: 1 }, { x: 1.8, z: 8, team: 1 }, { x: -1, z: 9.8, team: 1 }, { x: 6, z: 8, team: 1 }]));
    const hits = of(events, 'DaggerHit');
    expect(hits.map((h) => h.defender).sort()).toEqual([1, 2, 3]);
    const direct = hits.find((h) => h.defender === 1)!;
    expect(direct.splash).toBeUndefined();
    expect(direct.damage).toBeCloseTo(kind.damage * tuning.hitZones[direct.zone].multiplier, 9);
    for (const h of hits.filter((o) => o.defender !== 1)) {
      expect(h).toMatchObject({ splash: true, damage: blast.damage });
      expect(h.damage).toBeLessThan(direct.damage);
    }
    expect(at.fighters.map((f) => f.action.kind === 'Knockdown')).toEqual([false, true, true, true, false]);
    expect(at.fighters[4]!.hp).toBe(at.fighters[4]!.maxHp);
  });

  it('throws everyone caught outwards from where it went off', () => {
    const { events, at } = fire(lineup([{ x: 0, z: 8, team: 1 }, { x: 1.6, z: 8, team: 1 }, { x: -1.6, z: 8, team: 1 }]));
    const { point } = of(events, 'Blast')[0]!;
    const later = idle(at, kind.knockdownSlideTicks + 10);
    for (const i of [1, 2, 3]) {
      const [a, b] = [at.fighters[i]!.position, later.fighters[i]!.position];
      const out = { x: a.x - point.x, z: a.z - point.z };
      const moved = { x: b.x - a.x, z: b.z - a.z };
      const far = Math.hypot(moved.x, moved.z);
      expect(far).toBeGreaterThan(kind.knockdownSlide * 0.6);
      // Whom it struck on along its flight; the others within a few degrees of straight out.
      if (i === 1) expect(moved.z / far).toBeGreaterThan(0.8);
      else expect((out.x * moved.x + out.z * moved.z) / (Math.hypot(out.x, out.z) * far)).toBeGreaterThan(0.98);
    }
  });

  it('catches the cannoneer and its teammates too', () => {
    const { events, at } = fire(lineup([{ x: 0, z: 1.8, team: 1 }, { x: 1.4, z: 2.2, team: 0 }]));
    expect(of(events, 'DaggerHit').map((h) => [h.defender, h.splash ?? false])).toEqual(expect.arrayContaining([[0, true], [1, false], [2, true]]));
    expect(at.fighters.every((f) => f.action.kind === 'Knockdown')).toBe(true);
    expect(at.fighters[0]!.maxHp - at.fighters[0]!.hp).toBeCloseTo(blast.damage, 9);
  });

  it('strikes a teammate in its way', () => {
    const { events } = fire(lineup([{ x: 0, z: 5, team: 0 }, { x: 0, z: 12, team: 1 }]));
    expect(of(events, 'DaggerHit').map((h) => h.defender)).toEqual([1]);
  });

  it('a shield up takes the blow, not the blast: its holder is still knocked down, for the lesser damage', () => {
    const { events, at } = fire(lineup([{ x: 0, z: 7, team: 1, weapon: 'Sword and Shield' }]), (n) => ({ 1: { block: n > WIND_UP, face: Math.PI } }));
    expect(of(events, 'DaggerBlocked')).toHaveLength(1);
    expect(of(events, 'Blast')).toHaveLength(1);
    expect(of(events, 'DaggerHit')).toEqual([expect.objectContaining({ defender: 1, splash: true, damage: blast.damage })]);
    expect(at.fighters[1]!.action.kind).toBe('Knockdown');
  });

  it("a sword's Block does nothing", () => {
    const { events } = fire(lineup([{ x: 0, z: 7, team: 1 }]), (n) => ({ 1: { block: n > WIND_UP, face: Math.PI } }));
    expect(of(events, 'DaggerBlocked')).toHaveLength(0);
    expect(of(events, 'DaggerHit')[0]!.splash).toBeUndefined();
  });

  it('blows up on a Wall, and on the ground, catching whoever is near', () => {
    const walled = on(field([wallOf('w', { x: -5, z: 8 }, { x: 5, z: 8 })]));
    const wall = fire(lineup([{ x: 1.5, z: 7, team: 1 }], walled), undefined, walled);
    expect(of(wall.events, 'Blast')[0]!.point.z).toBeLessThan(8);
    expect(of(wall.events, 'Blast')[0]!.point.z).toBeGreaterThan(7.7);
    expect(of(wall.events, 'DaggerHit').map((h) => h.defender)).toEqual([1]);
    expect(of(wall.events, 'DaggerStuck')).toHaveLength(0);
    const ground = fire(lineup([{ x: 1.6, z: 6, team: 1 }]), () => ({ 0: { pitch: -0.25 } }));
    expect(of(ground.events, 'Blast')[0]!.point.y).toBeLessThan(0.2);
  });

  it('does not reach through a Wall', () => {
    const thin = on(field([wallOf('w', { x: 0.8, z: 6 }, { x: 0.8, z: 10 })]));
    const { events } = fire(lineup([{ x: 0, z: 8, team: 1 }, { x: 1.6, z: 8, team: 1 }], thin), undefined, thin);
    expect(of(events, 'DaggerHit').map((h) => h.defender)).toEqual([1]);
    const c = { x: 1.6, z: 8, y: 0, radius: 0.3, height: 1.8 };
    expect(blastReaches({ x: 0, y: 1.4, z: 8 }, 2.5, c, thin.arenas.contact!, thin)).toBeNull();
    expect(blastReaches({ x: 0, y: 1.4, z: 8 }, 2.5, c, field(), tuning)).not.toBeNull();
  });

  it('a kill gives one back; its own death and a teammate killed do not', () => {
    const weak = (s: SimState, i: number): SimState => ({ ...s, fighters: s.fighters.map((f, k) => (k === i ? { ...f, hp: 1 } : f)) });
    expect(fire(weak(lineup([{ x: 0, z: 8, team: 1 }, { x: 5, z: 20, team: 1 }]), 1)).at.fighters[0]!.daggers).toBe(1);
    expect(fire(weak(lineup([{ x: 0, z: 8, team: 0 }, { x: 5, z: 20, team: 1 }]), 1)).at.fighters[0]!.daggers).toBe(0);
    const own = fire(weak(lineup([{ x: 0, z: 1.8, team: 1 }]), 0)).at.fighters[0]!;
    expect([own.hp, own.daggers, own.death !== undefined]).toEqual([0, 0, true]);
  });

  it('comes back in a Run as the Fuma does', () => {
    expect([kind.count, kind.delveKills]).toEqual([base.throwables['Fuma Shuriken']!.count, base.throwables['Fuma Shuriken']!.delveKills]);
  });
});

describe('an explosion in the Crowd', () => {
  it('wounds the Soldier it strikes and those near it, and none far off', { timeout: 120_000 }, () => {
    const delver = flatFloors(loadTuningData());
    const name = floorArenaName(1, 1);
    const built = floorOf(delver, name)!;
    const t = arenaTuning(delver, name);
    const map = battleMapOf(t.battle, name);
    let crowd: CrowdState = deployWarbands(t, built.plan, built.field, 1, 1, 1);
    const [x, z] = [crowd.x[0]!, crowd.z[0]!];
    const put = (i: number, px: number, pz: number) => {
      const w = (a: readonly number[], v: number) => a.map((o, k) => (k === i ? v : o));
      crowd = { ...crowd, x: w(crowd.x, px), z: w(crowd.z, pz), surface: w(crowd.surface, groundOf(t.battle, map.field, px, pz, 0)) };
    };
    put(1, x, z + 0.9);
    const spawn = built.plan.markers.spawns[0]!;
    const thrower = { ...standingFighter(t, arenaOf(t, name), { position: { x: spawn.x, z: spawn.z }, y: spawn.y, facing: 0 }, defaultWeaponName(t), 0), daggers: 0 };
    const c = soldierCylinder(crowd, 0, map.field, t);
    const rocket: DaggerState = { kind: CANNON, owner: 0, team: 0, thrownAt: 1, position: { x: c.x + 0.6, y: c.y + 0.6 * c.height, z: c.z }, velocity: { x: -20, y: 0, z: 0 }, ticks: 1 };
    let s: SimState = { tick: 10, arena: name, rng: crowd.rng, fighters: [thrower, ...Array.from({ length: t.battle.bubble.poolSize - 1 }, () => unboundSlot(t, name))], daggers: [rocket], duel: { status: 'Fighting' }, crowd, events: [] };
    const events: SimEvent[] = [];
    for (let k = 0; k < 4; k++) {
      s = step(s, s.fighters.map(() => IDLE_INTENT), t);
      events.push(...s.events);
    }
    const hits = of(events, 'SoldierHit');
    expect(hits.find((h) => h.soldier === 0)?.splash).toBeUndefined();
    expect(hits.find((h) => h.soldier === 1)).toMatchObject({ splash: true, damage: blast.damage });
    expect(new Set(hits.map((h) => h.soldier)).size).toBe(hits.length);
    for (const h of hits) expect(Math.hypot(crowd.x[h.soldier]! - x, crowd.z[h.soldier]! - z)).toBeLessThan(blast.radius + 1);
    expect(of(events, 'Blast')).toHaveLength(1);
  });

  it('of an Explosive Ace comes later: it stays in the Soldier, goes along with it, on as it is made a Fighter, and catches it and all near', { timeout: 120_000 }, () => {
    const ACE = 'Explosive Ace';
    const delver = flatFloors(loadTuningData());
    const name = floorArenaName(1, 1);
    const built = floorOf(delver, name)!;
    const t = arenaTuning(delver, name);
    const { field: ground } = battleMapOf(t.battle, name);
    const crowd: CrowdState = deployWarbands(t, built.plan, built.field, 1, 1, 1);
    const spawn = built.plan.markers.spawns[0]!;
    const thrower = standingFighter(t, arenaOf(t, name), { position: { x: spawn.x, z: spawn.z }, y: spawn.y, facing: 0 }, defaultWeaponName(t), 0);
    const c = soldierCylinder(crowd, 0, ground, t);
    const card: DaggerState = { kind: ACE, owner: 0, team: 0, thrownAt: 1, position: { x: c.x + 0.5, y: c.y + 0.6 * c.height, z: c.z }, velocity: { x: -9, y: 0, z: 0 }, ticks: 1 };
    const idleAll = (s: SimState) => step(s, s.fighters.map(() => IDLE_INTENT), t);
    let s: SimState = { tick: 10, arena: name, rng: crowd.rng, fighters: [thrower, ...Array.from({ length: t.battle.bubble.poolSize - 1 }, () => unboundSlot(t, name))], daggers: [card], duel: { status: 'Fighting' }, crowd, events: [] };
    for (let k = 0; k < 6 && !s.lodged; k++) s = idleAll(s);
    expect(s.lodged![0]!.on).toMatchObject({ soldier: 0 });
    const before = s.lodged![0]!.dagger.position;
    s = idleAll({ ...s, crowd: { ...s.crowd!, x: s.crowd!.x.map((x, i) => (i === 0 ? x + 0.2 : x)) } });
    expect(s.lodged![0]!.dagger.position.x).toBeCloseTo(before.x + 0.2, 6);
    // Made a Fighter, it still bears it.
    const body = { ...standingFighter(t, arenaOf(t, name), { position: { x: c.x + 0.2, z: c.z }, y: c.y, facing: 0 }, defaultWeaponName(t), 1), soldier: { index: 0, since: s.tick, role: 'Attack' as const } };
    let made = idleAll({ ...s, fighters: s.fighters.map((f, i) => (i === 1 ? body : f)) });
    expect(made.lodged![0]!.on).toMatchObject({ fighter: 1, soldier: 0 });
    for (let k = 0; k < 200 && made.lodged; k++) made = idleAll(made);
    expect(of(made.events, 'DaggerHit')).toMatchObject([{ defender: 1, splash: true }]);
    // Left in the Crowd, it is caught there.
    for (let k = 0; k < 200 && s.lodged; k++) s = idleAll(s);
    expect(of(s.events, 'SoldierHit').find((h) => h.soldier === 0)).toMatchObject({ splash: true, damage: base.throwables[ACE]!.blast!.damage });
  });
});
