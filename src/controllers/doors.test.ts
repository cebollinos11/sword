/**
 * The Doors of a Delver Floor (docs/plans/doors.md, ADR 0037): where they stand, a Player pushing one open by walking, what a shut one stops
 * (bodies, blades, Throwables, a Warband's eyes), when it shuts, and Warbands walking their rounds through them.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { CHASE, IDLE_INTENT, PATROL, RETURN, secondsToTicks, stepMatch, type Intent, type MatchState } from '../sim';
import { delverFloor, doorBetween, floorDoors, floorOf, SHUT_DOOR, shutDoors, stepDoors, type DoorState, type FloorDoor } from '../sim/delver';
import { arenaOf } from '../sim/arena';
import { wallHit, withDoors } from '../sim/ground';
import { arenaTuning } from '../sim/delver/world';
import { stepMatchWith } from './controller';
import { gauntlet, gauntletControllers, partyLineup } from './testFixtures';
import { createDelverPilot } from './delverPilot';

const shipped = loadTuningData();
const rules = shipped.delver.doors!;
/** A Door on every Passage that can hold one. */
const every: TuningData = { ...shipped, delver: { ...shipped.delver, doors: { ...rules, percent: { boss: 100, prize: 100, rest: 100, plain: 100 } } } };
const empty: TuningData = { ...every, delver: { ...every.delver, postFill: 0, patrolFill: 0 } };
const LINEUP = partyLineup([]);
const run = (t: TuningData): MatchState => gauntlet(t, 'gen:greybox:4242', LINEUP);
const doorsOf = (t: TuningData, m: MatchState) => floorDoors(floorOf(t, m.arena)!.plan, t.delver.doors);
/** `m` with the Player `off` m from the middle of `d`, on the side it swings to (off > 0) or its Hall's. */
const standAt = (m: MatchState, d: FloorDoor, off: number): MatchState => {
  const position = { x: (d.wall.a.x + d.wall.b.x) / 2 + d.swing.x * off, z: (d.wall.a.z + d.wall.b.z) / 2 + d.swing.z * off };
  return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, position, y: d.wall.bottom } : f)) } };
};
const step = (m: MatchState, t: TuningData, move: Partial<Intent> = {}): MatchState => stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, ...move } : IDLE_INTENT)), t);
const past = (m: MatchState, d: FloorDoor): number => (m.duel.fighters[0]!.position.x - d.wall.a.x) * d.swing.x + (m.duel.fighters[0]!.position.z - d.wall.a.z) * d.swing.z;

describe('where the Doors stand', () => {
  it('span a flat 3 m Passage from wall to wall, never into the Entrance, and always guard a Treasure Hall that can have one', () => {
    let some = 0;
    for (const [seed, floor] of [[1, 1], [2, 2], [3, 3], [4, 4]] as const) {
      const { plan } = delverFloor(shipped, seed, floor);
      const all = floorDoors(plan, every.delver.doors);
      const shippedDoors = floorDoors(plan, rules);
      expect(new Set(all.map((d) => d.passage)).size).toBe(all.length);
      for (const d of all) {
        some++;
        const p = plan.passages[d.passage]!;
        const kinds = [plan.halls[p.a]!.kind, plan.halls[p.b]!.kind];
        expect(kinds).not.toContain('Entrance');
        if (!kinds.includes('Boss')) expect(p.ya).toBe(p.yb);
        expect(Math.hypot(d.wall.b.x - d.wall.a.x, d.wall.b.z - d.wall.a.z)).toBe(3);
        // In its Passage, half a metre off its Hall.
        const [x, z] = [(d.wall.a.x + d.wall.b.x) / 2, (d.wall.a.z + d.wall.b.z) / 2];
        expect(p.pieces.some(({ rect: r }) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)).toBe(true);
        const [hx, hz] = [x - d.swing.x, z - d.swing.z];
        expect([p.a, p.b].some((h) => plan.halls[h]!.rects.some((r) => hx >= r.x0 && hx <= r.x1 && hz >= r.z0 && hz <= r.z1))).toBe(true);
        if (kinds.some((k) => k === 'Treasure' || k === 'Prisoner')) expect(shippedDoors.some((s) => s.passage === d.passage)).toBe(true);
      }
      expect(shippedDoors.length).toBeLessThanOrEqual(all.length);
    }
    expect(some).toBeGreaterThan(5);
  });
});

it('every way into a Boss Hall has a Door at that Hall, by `percent.boss` alone', () => {
  const none = { ...rules, percent: { boss: 0, prize: 100, rest: 100, plain: 100 } };
  // Floors whose Boss Passage is straight, slopes farther on (3/2, 9/3), or ends short in an S (3/5, 6/5).
  for (const [floor, seed] of [[3, 1], [3, 2], [3, 5], [6, 5], [9, 3]] as const) {
    const { plan } = delverFloor(shipped, seed, floor);
    const boss = plan.halls.findIndex((h) => h.kind === 'Boss');
    const ways = plan.passages.flatMap((p, k) => (p.a === boss || p.b === boss ? [k] : []));
    expect(ways.length).toBeGreaterThan(0);
    const doors = floorDoors(plan, rules).filter((d) => ways.includes(d.passage));
    expect(doors.map((d) => d.passage)).toEqual(ways);
    const { x0, x1, z0, z1 } = plan.halls[boss]!.rect;
    for (const { wall: { a, b, bottom } } of doors) {
      const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
      expect(Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))).toBe(0.5);
      expect(bottom).toBe(plan.passages[doors[0]!.passage]![plan.passages[doors[0]!.passage]!.a === boss ? 'ya' : 'yb']);
    }
    expect(floorDoors(plan, none).some((d) => ways.includes(d.passage))).toBe(false);
  }
});

describe('a Player at a Door', () => {
  it('is stopped until it has opened, walks on through, and it stands open behind them for good; standing or walking by it does nothing', () => {
    let m = run(empty);
    const doors = doorsOf(empty, m);
    expect(m.delver!.doors).toEqual(doors.map(() => SHUT_DOOR));
    const d = doors[0]!;
    m = standAt(m, d, -0.6);
    for (let k = 0; k < 30; k++) m = step(m, empty);
    // Along it, and away from it.
    for (let k = 0; k < 5; k++) m = step(m, empty, { move: { x: d.swing.z, z: d.swing.x } });
    expect(m.delver!.doors![0]).toBe(SHUT_DOOR);
    let opened = 0;
    let shut = 0;
    let through = -1;
    for (let k = 0; k < secondsToTicks(9); k++) {
      const solid = m.delver!.doors![0]!.ticks <= 0;
      m = step(m, empty, k < secondsToTicks(3) ? { move: d.swing } : {});
      for (const e of m.events) if (e.type === 'DoorMoved') {
        if (e.opens) opened++;
        else shut++;
      }
      if (solid && through < 0) expect(past(m, d)).toBeLessThan(0);
      if (through < 0 && past(m, d) > 0) through = k;
      expect(m.duel.delver!.doors).toBe(m.delver!.doors);
    }
    expect(through).toBeGreaterThanOrEqual(secondsToTicks(rules.openSeconds));
    expect(past(m, d)).toBeGreaterThan(rules.near);
    expect([opened, shut]).toEqual([1, 0]);
    expect(m.delver!.doors![0]).toEqual({ ticks: secondsToTicks(rules.holdSeconds), way: 1, party: true });
  });

  it('swings it away from them, whichever side they push from', () => {
    for (const side of [-1, 1] as const) {
      let m = run(empty);
      const d = doorsOf(empty, m)[0]!;
      m = standAt(m, d, side * 0.6);
      for (let k = 0; k < 40; k++) m = step(m, empty, { move: { x: -side * d.swing.x, z: -side * d.swing.z } });
      expect(m.delver!.doors![0]).toMatchObject({ way: -side, party: true });
      expect(m.delver!.doors![0]!.ticks).toBeGreaterThan(0);
    }
  });

  it('keeps one an enemy opened open as long as they stand in it', () => {
    let m = run(empty);
    const d = doorsOf(empty, m)[0]!;
    m = standAt(m, d, 0);
    m = { ...m, delver: { ...m.delver!, doors: m.delver!.doors!.map((_, k) => (k === 0 ? { ticks: 1, way: 1 as const } : SHUT_DOOR)) } };
    m = { ...m, duel: { ...m.duel, delver: { ...m.duel.delver!, doors: m.delver!.doors! } } };
    for (let k = 0; k < secondsToTicks(rules.holdSeconds + 2); k++) m = step(m, empty);
    expect(m.delver!.doors![0]!.ticks).toBeGreaterThan(0);
  });
});

it('a shut Door is a Wall to what flies and swings, and hides what is behind it; an open one is nothing', () => {
  const m = run(empty);
  const doors = doorsOf(empty, m);
  const d = doors[0]!;
  const arena = arenaOf(arenaTuning(empty, m.arena), m.arena);
  const mid = { x: (d.wall.a.x + d.wall.b.x) / 2, z: (d.wall.a.z + d.wall.b.z) / 2 };
  const y = d.wall.bottom + 1.2;
  const [from, to] = [-1, 1].map((s) => ({ x: mid.x + d.swing.x * s, y, z: mid.z + d.swing.z * s }));
  const shut = shutDoors(doors, doors.map(() => SHUT_DOOR));
  const open = shutDoors(doors, doors.map((_, k) => (k === 0 ? { ticks: 5, way: 1 as const } : SHUT_DOOR)));
  expect(wallHit(from!, to!, withDoors(arena, shut))?.wall).toBe(d.wall);
  expect(wallHit(from!, to!, withDoors(arena, open))).toBeNull();
  expect(wallHit(from!, to!, arena)).toBeNull();
  const eyes = (w: typeof shut) => doorBetween(w, from!.x, from!.z, d.wall.bottom, to!.x, to!.z, d.wall.bottom);
  expect([eyes(shut), eyes(open)]).toEqual([true, false]);
  // Over it on another level, nothing.
  expect(doorBetween(shut, from!.x, from!.z, d.wall.top + 2, to!.x, to!.z, d.wall.top + 2)).toBe(false);
});

it("an aware enemy opens a Door between it and the party, an Unaware one standing there does not, and it stays open while they fight", () => {
  const m = run(empty);
  const doors = doorsOf(empty, m).slice(0, 1);
  const d = doors[0]!;
  const at = standAt(m, d, -0.8).duel.fighters[0]!;
  const facing = (role: 'Attack' | 'Unaware', off: number) => ({ ...standAt(m, d, off).duel.fighters[0]!, team: 1, soldier: { index: 0, since: 0, role } });
  const tick = (role: 'Attack' | 'Unaware', state: number, off = 1.2, me = at) =>
    stepDoors(doors, [{ ticks: state, way: 1 }], rules, { fighters: [me, facing(role, off)], intents: [], people: [0], crowd: { ...m.duel.crowd!, x: [], z: [] }, radius: 0.35, level: 2, soldierY: () => 0 })[0]!.ticks;
  expect(tick('Attack', 0)).toBeLessThan(0);
  expect(tick('Unaware', 0)).toBe(0);
  const far = standAt(m, d, -8).duel.fighters[0]!;
  expect(tick('Attack', 5, 5, far)).toBe(secondsToTicks(rules.holdSeconds));
  expect(tick('Unaware', 5, 5, far)).toBe(4);
});

it('a Door the party left open is shut behind them by a patrol or a Warband going home that walks through, not by one that chases', () => {
  const m = run(every);
  const doors = doorsOf(every, m).slice(0, 1);
  const d = doors[0]!;
  const left: DoorState = { ticks: 5, way: -1, party: true };
  const crowd = m.duel.crowd!;
  /** The first Soldier alone, `off` m from the Door, its Warband in `mode`; in the Crowd, or promoted. */
  const after = (mode: number, off: number, promoted = false): DoorState => {
    const f = standAt(m, d, off).duel.fighters[0]!;
    const one = (list: readonly number[], v: number) => list.map((_, i) => (i === 0 ? v : 0));
    const c = { ...crowd, alive: one(crowd.alive, 1), slot: one(crowd.slot, promoted ? 1 : -1), x: one(crowd.x, f.position.x), z: one(crowd.z, f.position.z), warbands: { ...crowd.warbands!, mode: crowd.warbands!.mode.map(() => mode) } };
    const fighters = promoted ? [{ ...f, team: 1, soldier: { index: 0, since: 0, role: 'Unaware' as const } }] : [];
    return stepDoors(doors, [left], rules, { fighters, intents: [], people: [], crowd: c, radius: 0.35, level: 2, soldierY: () => d.wall.bottom })[0]!;
  };
  const taken = { ticks: secondsToTicks(rules.holdSeconds), way: -1 };
  for (const promoted of [false, true]) {
    expect(after(PATROL, 0.2, promoted)).toEqual(taken);
    expect(after(RETURN, 0.2, promoted)).toEqual(taken);
    expect(after(CHASE, 0.2, promoted)).toBe(left);
    expect(after(PATROL, 1.5, promoted)).toBe(left);
  }
});

/** Plays `seconds` of `m`, holding that nobody's middle crosses a Door standing shut; counts the Doors opened and those a Soldier of the Crowd walked through. */
function play(t: TuningData, m: MatchState, seconds: number, cs: ReturnType<typeof gauntletControllers>): { m: MatchState; opened: number; walked: number } {
  const doors = doorsOf(t, m);
  let [opened, walked] = [0, 0];
  for (let k = 0; k < secondsToTicks(seconds) && m.delver!.floor === 1 && m.status.status === 'InProgress'; k++) {
    const before = m;
    m = stepMatchWith(m, cs, t);
    if (m.arena !== before.arena) break;
    opened += m.events.filter((e) => e.type === 'DoorMoved' && e.opens).length;
    const shut = shutDoors(doors, before.delver!.doors);
    const [b, a] = [before.duel.crowd!, m.duel.crowd!];
    b.x.forEach((x, i) => {
      if (!a.alive[i] || b.slot[i]! >= 0 || a.slot[i]! >= 0) return;
      const y = doors[0]!.wall.bottom;
      const cross = (w: typeof shut) => doorBetween(w, x, b.z[i]!, NaN, a.x[i]!, a.z[i]!, y);
      if (x === a.x[i] && b.z[i] === a.z[i]) return;
      expect(cross(shut), `Soldier ${i} through a shut Door on Tick ${k}`).toBe(false);
      if (cross(doors.map((d) => d.wall))) walked++;
    });
    before.duel.fighters.forEach((f, i) => {
      const g = m.duel.fighters[i]!;
      if (f.death || g.death || f.soldier?.index !== g.soldier?.index || Math.hypot(f.position.x - g.position.x, f.position.z - g.position.z) > 1) return;
      expect(doorBetween(shut, f.position.x, f.position.z, f.y, g.position.x, g.position.z, g.y), `Fighter ${i} through a shut Door on Tick ${k}`).toBe(false);
    });
  }
  return { m, opened, walked };
}

describe('Warbands and Doors', { timeout: 120_000 }, () => {
  it('patrols walk their rounds through them, opening each before they reach it', () => {
    const { opened, walked } = play(every, run(every), 90, gauntletControllers(every, LINEUP, { intent: () => IDLE_INTENT }));
    expect(opened).toBeGreaterThan(2);
    expect(walked).toBeGreaterThan(2);
  });

  it('a Run plays on through them: the dev pilot opens Doors, fights the Warbands and gets down the Stairs or falls to them', () => {
    // The Troops' blows are weak, so how the first fight goes (which any change to their Attacks moves) does not decide how many Doors it gets to.
    const troops = every.delver.troops.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, mods: { ...v.mods, damage: 0.2 } })) }));
    const weak: TuningData = { ...every, delver: { ...every.delver, troops } };
    const m0 = run(weak);
    const cs = gauntletControllers(weak, LINEUP, createDelverPilot(weak));
    // (Alone it takes up to about 160 s to reach the Stairs here, when it lives to.)
    const { opened, m } = play(weak, m0, 200, cs);
    expect(opened).toBeGreaterThan(2);
    expect(m.delver!.floor > 1 || m.status.status === 'Over').toBe(true);
  });
});
