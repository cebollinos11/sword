import { describe, expect, it } from 'vitest';
import { arenaOf } from './arena';
import { arenaTuning, floorArenaName } from './delver';
import { floorBetween, groundBelow, onSurface, surfaceHeight, wallHit, withDoors } from './ground';
import { loadTuningData, parseArena, type ArenaGeometry, type TuningData } from '../tuning';
import { resolveBodies } from './collision';
import { createInitialState, hold, runScript, walk, type Placement, type SimState } from './index';

const repo = loadTuningData();

/**
 * A small test Arena (all heights in m):
 *   - floor:    x -10..10, z -10..10 at 0
 *   - ramp:     x 2..4, z 0..6, rising from 0 to 2 (slope 1/3)
 *   - platform: x 2..6, z 6..10 at 2, walled below on its sides (except where the ramp meets it); open ledge east (x = 6)
 *   - step:     x -4..-2, z -2..2 at 0.3 (within a step up)
 *   - block:    x -8..-6, z -2..2 at 1 (too high to step onto, and no Wall)
 *   - a Wall along z = -5, from 0 to 3
 */
const TEST_ARENA: ArenaGeometry = parseArena(
  {
    name: 'test',
    walk: [
      { id: 'WALK_floor', points: [[-10, 0, -10], [10, 0, -10], [10, 0, 10], [-10, 0, 10]] },
      { id: 'WALK_ramp', points: [[2, 0, 0], [4, 0, 0], [4, 2, 6], [2, 2, 6]] },
      { id: 'WALK_platform', points: [[2, 2, 6], [6, 2, 6], [6, 2, 10], [2, 2, 10]] },
      { id: 'WALK_step', points: [[-4, 0.3, -2], [-2, 0.3, -2], [-2, 0.3, 2], [-4, 0.3, 2]] },
      { id: 'WALK_block', points: [[-8, 1, -2], [-6, 1, -2], [-6, 1, 2], [-8, 1, 2]] },
    ],
    walls: [
      { id: 'WALL_south', a: [-10, -5], b: [10, -5], bottom: 0, top: 3 },
      { id: 'WALL_platformSouth', a: [4, 6], b: [6, 6], bottom: 0, top: 2 },
      { id: 'WALL_platformWest', a: [2, 6], b: [2, 10], bottom: 0, top: 2 },
      { id: 'WALL_platformEast', a: [6, 6], b: [6, 10], bottom: 0, top: 2 },
      { id: 'WALL_rampWest', a: [2, 0], b: [2, 6], bottom: 0, top: 2 },
      { id: 'WALL_rampEast', a: [4, 0], b: [4, 6], bottom: 0, top: 2 },
    ],
  },
  'test',
);

const tuning: TuningData = { ...repo, arenas: { ...repo.arenas, test: TEST_ARENA } };

function run(placement: Placement, track: Parameters<typeof runScript>[2][number], ticks: number): SimState[] {
  const initial = createInitialState(tuning, 1, [placement], [], [], 'test');
  return runScript(tuning, initial, [track], ticks).states as SimState[];
}

const rampHeight = (z: number) => Math.min(2, Math.max(0, z / 3));

describe('Arena ground', () => {
  it('finds the highest Walk Surface at or below a height', () => {
    expect(groundBelow(TEST_ARENA, 3, 3, 10)!.y).toBeCloseTo(1, 9);
    expect(groundBelow(TEST_ARENA, 3, 3, 0.5)!.y).toBe(0); // under the ramp, below its surface
    expect(groundBelow(TEST_ARENA, 5, 8, 10)!.y).toBe(2);
    expect(groundBelow(TEST_ARENA, 20, 0, 10)).toBeNull();
  });

  it('a Fighter walks up the ramp onto the platform, its feet on the ramp all the way, and never leaves the ground', () => {
    const states = run({ position: { x: 3, z: 0.5 }, facing: 0 }, walk(240, { x: 0, z: 1 }), 240);
    for (const s of states) {
      const f = s.fighters[0]!;
      expect(f.air, `Tick ${s.tick}`).toBeUndefined();
      expect(f.y).toBeCloseTo(rampHeight(f.position.z), 6);
    }
    const end = states.at(-1)!.fighters[0]!;
    expect(end.position.z).toBeGreaterThan(7);
    expect(end.y).toBe(2);
    for (const foot of ['left', 'right'] as const) expect(end.gait[foot].y).toBe(2);
  });

  it('walks back down the ramp without going airborne', () => {
    const states = run({ position: { x: 3, z: 8 }, facing: Math.PI, y: 2 }, walk(240, { x: 0, z: -1 }), 240);
    for (const s of states) expect(s.fighters[0]!.air, `Tick ${s.tick}`).toBeUndefined();
    expect(states.at(-1)!.fighters[0]!.y).toBe(0);
  });

  it('steps up onto ground within a step, and is stopped by higher ground, sliding along it', () => {
    const up = run({ position: { x: -1, z: 0 }, facing: 0 }, walk(60, { x: -1, z: 0 }), 60).at(-1)!.fighters[0]!;
    expect(up.y).toBeCloseTo(0.3, 9);
    expect(up.position.x).toBeLessThan(-2);
    // Into the 1 m block, slanted: held at its edge, sliding along z.
    const blocked = run({ position: { x: -5, z: -1 }, facing: 0 }, walk(120, { x: -1, z: 0.5 }), 120);
    for (const s of blocked) expect(s.fighters[0]!.position.x).toBeGreaterThanOrEqual(-6 - 1e-9);
    const end = blocked.at(-1)!.fighters[0]!;
    expect(end.y).toBe(0);
    expect(end.position.z).toBeGreaterThan(1);
  });

  it('a Wall stops the body and turns a slanted walk into a slide along it', () => {
    const states = run({ position: { x: 0, z: -3 }, facing: 0 }, walk(120, { x: 1, z: -1 }), 120);
    for (const s of states) expect(s.fighters[0]!.position.z).toBeGreaterThanOrEqual(-5 + repo.fighter.radius - 1e-9);
    expect(states.at(-1)!.fighters[0]!.position.x).toBeGreaterThan(2);
  });

  it('walking off a ledge goes airborne with the walk, and lands on the floor below', () => {
    const states = run({ position: { x: 5, z: 8 }, facing: Math.PI / 2, y: 2 }, walk(120, { x: 1, z: 0 }), 120);
    const off = states.findIndex((s) => s.fighters[0]!.air);
    expect(off).toBeGreaterThan(0);
    expect(states[off]!.fighters[0]!.position.x).toBeGreaterThan(6 - 0.05);
    expect(states[off]!.fighters[0]!.air!.vx).toBeCloseTo(repo.fighter.walkSpeed, 6);
    const landed = states.findIndex((s, t) => t > off && !s.fighters[0]!.air);
    expect(landed).toBeGreaterThan(off);
    expect(states[landed]!.fighters[0]!.y).toBe(0);
    for (let t = off; t < landed; t++) expect(states[t + 1]!.fighters[0]!.y).toBeLessThanOrEqual(states[t]!.fighters[0]!.y);
  });

  it('Fighters at different heights pass over each other; at the same height they push apart', () => {
    const noWalls: ArenaGeometry = { ...TEST_ARENA, walls: [] };
    const apart = resolveBodies([{ position: { x: 4, z: 8 }, y: 0 }, { position: { x: 4, z: 8 }, y: 2 }], noWalls, tuning);
    expect(apart[0]).toEqual(apart[1]);
    const pushed = resolveBodies([{ position: { x: 4, z: 8 }, y: 2 }, { position: { x: 4.1, z: 8 }, y: 2 }], noWalls, tuning);
    expect(pushed[1]!.x - pushed[0]!.x).toBeCloseTo(2 * repo.fighter.radius, 9);
  });

  it('stays still standing on the ramp (no sliding down it)', () => {
    const states = run({ position: { x: 3, z: 3 }, facing: 0, y: 1 }, hold(60), 60);
    const f = states.at(-1)!.fighters[0]!;
    expect(f.position).toEqual({ x: 3, z: 3 });
    expect(f.y).toBeCloseTo(1, 9);
  });
});

describe('wallHit', () => {
  /** What a look at every Wall finds: Walls under no index are all tried. */
  const everyWall = (arena: ArenaGeometry): Pick<ArenaGeometry, 'walls' | 'doors'> => ({ walls: arena.walls, ...(arena.doors && { doors: arena.doors }) });

  it.each(['chamber', floorArenaName(1234, 3)])('finds, by the Walls near a short segment, just what a look at every Wall finds (%s)', (name) => {
    const bare = arenaOf(arenaTuning(repo, name), name);
    groundBelow(bare, 0, 0, 0);
    // The last Walls again as shut Doors, a little aside: met after every Wall, as ever.
    const arena = withDoors(bare, bare.walls.slice(-5).map((w) => ({ ...w, a: { x: w.a.x + 0.05, z: w.a.z + 0.05 }, b: { x: w.b.x + 0.05, z: w.b.z + 0.05 } })));
    const all = everyWall(arena);
    let met = 0;
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    arena.walls.concat(arena.doors!).forEach((w) => {
      for (let k = 0; k < 60; k++) {
        const u = k % 6 === 0 ? 0 : random();
        const long = k % 10 === 0 ? 3 : 0.5;
        const y = w.bottom + (w.top - w.bottom) * random();
        const a = { x: w.a.x + (w.b.x - w.a.x) * u + (random() - 0.5) * long, y, z: w.a.z + (w.b.z - w.a.z) * u + (random() - 0.5) * long };
        const b = { x: a.x + (random() - 0.5) * 2 * long, y: y + (random() - 0.5) * 0.2, z: a.z + (random() - 0.5) * 2 * long };
        const hit = wallHit(a, b, arena);
        if (hit) met++;
        const want = wallHit(a, b, all);
        if (hit?.wall !== want?.wall || hit?.t !== want?.t) expect(hit).toEqual(want);
      }
    });
    expect(met).toBeGreaterThan(100);
  });

  it.each(['chamber', floorArenaName(1234, 3), floorArenaName(1, 7)])('passes over, along a long segment, only Walls a look at every Wall finds it does not cross (%s)', (name) => {
    const arena = arenaOf(arenaTuning(repo, name), name);
    groundBelow(arena, 0, 0, 0);
    const all = everyWall(arena);
    let met = 0;
    const random = randomFrom(2);
    for (let k = 0; k < 4000; k++) {
      // From beside one Wall: every third to another's end, and every seventh along the axes, as the Walls run.
      const w = arena.walls[Math.floor(random() * arena.walls.length)]!;
      const to = arena.walls[Math.floor(random() * arena.walls.length)]!;
      const a = { x: w.a.x + (random() - 0.5) * 2, y: w.bottom + 1, z: w.a.z + (random() - 0.5) * 2 };
      const r = 1 + random() * 15;
      const yaw = k % 7 === 0 ? (Math.floor(random() * 4) * Math.PI) / 2 : random() * 2 * Math.PI;
      const b = k % 3 === 0 ? { x: to.b.x, y: to.bottom + 1, z: to.b.z } : { x: a.x + Math.sin(yaw) * r, y: a.y, z: a.z + Math.cos(yaw) * r };
      const hit = wallHit(a, b, arena);
      const want = wallHit(a, b, all);
      if (hit) met++;
      if (hit?.wall !== want?.wall || hit?.t !== want?.t) expect(hit).toEqual(want);
    }
    expect(met).toBeGreaterThan(500);
  });
});

/** A generator of numbers in 0..1, the same ones every run. */
function randomFrom(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

describe('floorBetween', () => {
  it.each(['chamber', floorArenaName(1234, 3), floorArenaName(1, 7)])('finds, in the cells under a line, a floor wherever a look at every Walk Surface finds one (%s)', (name) => {
    const arena = arenaOf(arenaTuning(repo, name), name);
    const bounds = arena.walk.map(({ points }) => [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)), Math.min(...points.map((p) => p.z)), Math.max(...points.map((p) => p.z))] as const);
    const every = (x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean =>
      arena.walk.some((_, i) => {
        const [x0, x1, z0, z1] = bounds[i]!;
        if (Math.max(x, tx) < x0 || Math.min(x, tx) > x1 || Math.max(z, tz) < z0 || Math.min(z, tz) > z1) return false;
        const over = y - surfaceHeight(arena, i, x, z);
        const under = ty - surfaceHeight(arena, i, tx, tz);
        const t = over / (over - under);
        return over * under < 0 && onSurface(arena, i, x + (tx - x) * t, z + (tz - z) * t);
      });
    const random = randomFrom(3);
    let between = 0;
    let wrong = 0;
    for (let k = 0; k < 20000; k++) {
      const s = arena.walk[Math.floor(random() * arena.walk.length)]!;
      const p = s.points[Math.floor(random() * s.points.length)]!;
      // Lines of all lengths about the corners of the Walk Surfaces, some straight along an axis or straight down, some along an edge or from off the map.
      const long = k % 4 === 0 ? 0.4 : k % 4 === 1 ? 4 : 30;
      const on = k % 5 === 0 ? 0 : 1;
      const from = { x: p.x + on * (random() - 0.5) * 4, y: p.y + (random() - 0.3) * 4, z: p.z + on * (random() - 0.5) * 4 };
      const to = { x: k % 11 < 2 ? from.x : from.x + (random() - 0.5) * long, y: from.y + (random() - 0.5) * 6, z: k % 11 === 1 || k % 11 === 5 ? from.z : from.z + (random() - 0.5) * long };
      const want = every(from.x, from.y, from.z, to.x, to.y, to.z);
      if (want) between++;
      if (floorBetween(arena, from.x, from.y, from.z, to.x, to.y, to.z) !== want) wrong++;
    }
    expect(wrong).toBe(0);
    expect(between).toBeGreaterThan(1000);
  });
});
