import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData } from '../tuning';
import { jumpArc } from './jumpArc';
import { surfaceHeight, surfacesAt } from './ground';
import { corners, findPath, navMesh, navPolygon, steer, type NavPoint } from './nav';

const tuning = loadTuningData();
const library = tuning.arenas.library!;
const id = (name: string) => library.walk.findIndex((s) => s.id === `WALK_${name}`);
const surfaces = (path: readonly number[]) => path.map((l) => library.walk[navMesh(library, tuning).links[l]!.to]!.id.slice(5));

describe('Navmesh', () => {
  it('joins Walk Surfaces that share an edge both ways, through their shared stretch', () => {
    const { links } = navMesh(library, tuning);
    const between = (a: string, b: string) => links.filter((l) => l.from === id(a) && l.to === id(b) && l.drop === 0);
    expect(between('bridge', 'ramp_grand')).toHaveLength(1);
    expect(between('ramp_grand', 'bridge')).toHaveLength(1);
    const up = between('ramp_grand', 'gallery')[0]!;
    // The grand ramp's head (x -1.5..1.5 at z 8), kept clear of its ends.
    for (const p of [up.left, up.right]) {
      expect(p.z).toBeCloseTo(8, 9);
      expect(Math.abs(p.x)).toBeLessThan(1.5 - tuning.fighter.radius);
    }
    // A ramp's side is not a way onto the floor beside it (heights differ, and a Wall stands there).
    expect(links.some((l) => l.from === id('ramp_west') && l.to === id('floor_centre'))).toBe(false);
  });

  it('drops off open ledges onto the floor below, but not where railed or too deep', () => {
    const { links } = navMesh(library, tuning);
    const drops = links.filter((l) => l.drop > 0);
    expect(drops.some((l) => l.from === id('bridge') && l.to === id('floor_centre'))).toBe(true);
    expect(drops.some((l) => l.from === id('mezz_south') && l.to === id('floor_alcove'))).toBe(true);
    // The gallery's 6 m drop is never taken; every drop is off a 3 m level, or off a reading table (0.8 m).
    const tables = [id('table0_top'), id('table1_top')];
    for (const l of drops) expect(l.drop).toBeCloseTo(tables.includes(l.from) ? 0.8 : 3, 6);
    for (const t of tables) expect(drops.some((l) => l.from === t)).toBe(true);
    expect(links.some((l) => tables.includes(l.to) && l.kind !== 'jump')).toBe(false); // the AI only gets onto a table by jumping
    expect(drops.some((l) => l.from === id('gallery'))).toBe(false);
    // The bridge's drops are only at its two gaps in the rail (x -6..-4.5 south, 4.5..6 north).
    for (const l of drops.filter((d) => d.from === id('bridge'))) {
      const x = (l.left.x + l.right.x) / 2;
      expect(Math.abs(x)).toBeGreaterThan(4.5);
      expect(Math.abs(x)).toBeLessThan(6);
    }
  });

  it('finds the way from the ground floor up to the gallery: a ramp, the mezzanine, the bridge, the grand ramp', () => {
    const from: NavPoint = { x: 0, y: 0, z: -4 };
    const to: NavPoint = { x: 6, y: 6, z: 10 };
    const path = findPath(library, tuning, from, to, { jumps: false })!;
    const names = surfaces(path);
    expect(names.at(-1)).toBe('gallery');
    expect(names.slice(-3)).toEqual(['bridge', 'ramp_grand', 'gallery']);
    expect(names).toContain('floor_alcove');
    expect(names.some((n) => n === 'ramp_west' || n === 'ramp_east')).toBe(true);
    // The first corner to walk to is the alcove's mouth, not straight at the gallery.
    const next = steer(library, tuning, path, from, to);
    expect(next.z).toBeLessThan(-6);
  });

  it('jumps up from the ground floor onto the bridge, a shortcut past the ramps, when it may jump', () => {
    const path = findPath(library, tuning, { x: 0, y: 0, z: -4 }, { x: 6, y: 6, z: 10 })!;
    const first = navMesh(library, tuning).links[path[0]!]!;
    expect(first.kind).toBe('jump');
    expect(first.kind === 'jump' && first.shortcut).toBe(true);
    expect(surfaces(path)).toEqual(['bridge', 'ramp_grand', 'gallery']);
  });

  it('takes a drop down when it is the short way, and walks within one surface straight', () => {
    const path = findPath(library, tuning, { x: -5, y: 3, z: 0 }, { x: -5, y: 0, z: -4 })!;
    expect(surfaces(path)).toEqual(['floor_centre']);
    expect(findPath(library, tuning, { x: -5, y: 0, z: 0 }, { x: 5, y: 0, z: 5 })).toEqual([]);
    expect(findPath(library, tuning, { x: 50, y: 0, z: 0 }, { x: 5, y: 0, z: 5 })).toBeNull();
  });

  it('breaks ties the same way every time (the twin ramps cost the same)', () => {
    const from: NavPoint = { x: 0, y: 0, z: -7.5 };
    const to: NavPoint = { x: 0, y: 3, z: 0 };
    const a = findPath(library, tuning, from, to, { jumps: false })!;
    expect(findPath(library, tuning, from, to, { jumps: false })).toEqual(a);
    expect(surfaces(a)[0]).toBe('ramp_east'); // the lower id of the two
  });

  it('pulls the string around a corner', () => {
    // An L of two squares: (0..4, 0..4) and (4..8, 0..2) at the same height.
    const ell: TuningData = {
      ...tuning,
      arenas: {
        ...tuning.arenas,
        ell: parseArena(
          {
            name: 'ell',
            walk: [
              { id: 'a', points: [[0, 0, 0], [4, 0, 0], [4, 0, 4], [0, 0, 4]] },
              { id: 'b', points: [[4, 0, 0], [8, 0, 0], [8, 0, 2], [4, 0, 2]] },
            ],
          },
          'ell',
        ),
      },
    };
    const arena = ell.arenas.ell!;
    expect(navPolygon(arena, ell, { x: 1, y: 0, z: 3.5 })).toBe(0);
    const path = findPath(arena, ell, { x: 1, y: 0, z: 3.5 }, { x: 7, y: 0, z: 1 })!;
    expect(path).toHaveLength(1);
    const cs = corners(arena, ell, path, { x: 1, z: 3.5 }, { x: 7, z: 1 });
    // Round the portal's upper end (z 2, kept clear), crossing it square, then straight to the goal.
    expect(cs.at(-1)).toEqual({ x: 7, z: 1 });
    expect(cs.length).toBeGreaterThan(1);
    for (const c of cs.slice(0, -1)) {
      expect(c.z).toBeLessThan(2);
      expect(Math.abs(c.x - 4)).toBeLessThanOrEqual(ell.fighter.radius + 0.15 + 1e-9);
    }
  });

  it('takes the string through every Link of its path, also where the path turns back on itself', () => {
    // The library's galleries and stairs hold such turns: two of these routes left a portal out, and cut across what lies between.
    const arena = library;
    const points = arena.walk.flatMap((w) => w.points);
    const [x0, x1] = [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x))];
    const [z0, z1] = [Math.min(...points.map((p) => p.z)), Math.max(...points.map((p) => p.z))];
    let seed = 12345;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const place = (): NavPoint => {
      for (;;) {
        const [x, z] = [x0 + random() * (x1 - x0), z0 + random() * (z1 - z0)];
        const on = surfacesAt(arena, x, z).filter((s) => !arena.walk[s]!.roof && !arena.walk[s]!.lava);
        if (on.length > 0) return { x, z, y: surfaceHeight(arena, on[Math.floor(random() * on.length)]!, x, z) };
      }
    };
    type At = { readonly x: number; readonly z: number };
    const side = (o: At, a: At, b: At) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
    const { links } = navMesh(arena, tuning);
    let through = 0;
    for (let n = 0; n < 1500; n++) {
      const [from, to] = [place(), place()];
      const path = findPath(arena, tuning, from, to, { jumps: false });
      if (!path) continue;
      const line: At[] = [from, ...corners(arena, tuning, path, from, to)];
      let k = 0;
      for (const id of path) {
        // A hair past its ends: the string bends exactly on them.
        const { left, right } = links[id]!;
        const l = { x: left.x + (left.x - right.x) * 0.02, z: left.z + (left.z - right.z) * 0.02 };
        const r = { x: right.x + (right.x - left.x) * 0.02, z: right.z + (right.z - left.z) * 0.02 };
        while (k + 1 < line.length && !(side(line[k]!, line[k + 1]!, l) * side(line[k]!, line[k + 1]!, r) <= 1e-9 && side(l, r, line[k]!) * side(l, r, line[k + 1]!) <= 1e-9)) k++;
        expect(k + 1, `(${from.x}, ${from.z}) to (${to.x}, ${to.z}): Link ${id}`).toBeLessThan(line.length);
        through++;
      }
    }
    expect(through).toBeGreaterThan(1000);
  });

  it('walks across a shared edge on either side of a Wall that stands across its middle, but not through the Wall', () => {
    // Two floors sharing x = 0 (z 0..8), and a 1 m crate straddling the edge at z 3.5..4.5.
    const arena = parseArena(
      {
        name: 'crate',
        walk: [
          { id: 'WALK_a', points: [[-4, 0, 0], [0, 0, 0], [0, 0, 8], [-4, 0, 8]] },
          { id: 'WALK_b', points: [[0, 0, 0], [4, 0, 0], [4, 0, 8], [0, 0, 8]] },
        ],
        walls: [
          { id: 'WALL_s', a: [-0.5, 3.5], b: [0.5, 3.5], bottom: 0, top: 1 },
          { id: 'WALL_e', a: [0.5, 3.5], b: [0.5, 4.5], bottom: 0, top: 1 },
          { id: 'WALL_n', a: [0.5, 4.5], b: [-0.5, 4.5], bottom: 0, top: 1 },
          { id: 'WALL_w', a: [-0.5, 4.5], b: [-0.5, 3.5], bottom: 0, top: 1 },
        ],
      },
      'crate',
    );
    const t: TuningData = { ...tuning, arenas: { ...tuning.arenas, crate: arena } };
    const across = navMesh(arena, t).links.filter((l) => l.kind === 'walk' && l.from === 0 && l.to === 1);
    // One portal on each side of the crate, neither reaching into it.
    expect(across).toHaveLength(2);
    const [south, north] = [...across].sort((a, b) => a.left.z + a.right.z - b.left.z - b.right.z);
    expect(Math.max(south!.left.z, south!.right.z)).toBeLessThan(3.5);
    expect(Math.min(north!.left.z, north!.right.z)).toBeGreaterThan(4.5);
    expect(findPath(arena, t, { x: -2, y: 0, z: 6 }, { x: 2, y: 0, z: 6 })).toHaveLength(1);
  });

  it('joins the train\'s flatcar deck to its left bevel, past the waste drums standing on the edge', () => {
    const train = tuning.arenas.train!;
    const at = (name: string) => train.walk.findIndex((s) => s.id === `WALK_${name}`);
    const { links } = navMesh(train, tuning);
    expect(links.some((l) => l.kind === 'walk' && l.from === at('flat_deck') && l.to === at('flat_deck_bevel_l'))).toBe(true);
    expect(links.some((l) => l.kind === 'walk' && l.from === at('flat_deck_bevel_l') && l.to === at('flat_deck'))).toBe(true);
  });
});

describe('Jump Links', () => {
  /** A floor (x -10..10, z -10..20) at 0 and whatever else is given, as a fresh Arena (never cached before). */
  function world(walk: unknown[], walls: unknown[] = []): { arena: ReturnType<typeof parseArena>; t: TuningData } {
    const arena = parseArena({ name: 'j', walk: [{ id: 'WALK_floor', points: [[-10, 0, -10], [10, 0, -10], [10, 0, 20], [-10, 0, 20]] }, ...walk], walls }, 'j');
    return { arena, t: { ...tuning, arenas: { ...tuning.arenas, j: arena } } };
  }
  /** A lid of height `h` over a 6 × 4 block (x -3..3, z 3..7), walled up to its top. */
  const block = (h: number) => ({
    walk: [{ id: 'WALK_lid', points: [[-3, h, 3], [3, h, 3], [3, h, 7], [-3, h, 7]] }],
    walls: [
      { id: 'WALL_s', a: [-3, 3], b: [3, 3], bottom: 0, top: h },
      { id: 'WALL_e', a: [3, 3], b: [3, 7], bottom: 0, top: h },
      { id: 'WALL_n', a: [3, 7], b: [-3, 7], bottom: 0, top: h },
      { id: 'WALL_w', a: [-3, 7], b: [-3, 3], bottom: 0, top: h },
    ],
  });
  const jumps = (arena: ReturnType<typeof parseArena>, t: TuningData, from: number, to: number) => navMesh(arena, t).links.filter((l) => l.kind === 'jump' && l.from === from && l.to === to);

  it('a 1 m block gets a jump Link up with a tap or a short hold', () => {
    const { walk, walls } = block(1);
    const { arena, t } = world(walk, walls);
    const up = jumps(arena, t, 0, 1);
    expect(up.length).toBeGreaterThan(0);
    for (const l of up) if (l.kind === 'jump') expect(l.holdTicks).toBeLessThanOrEqual(10);
    // The path from the floor onto the lid takes it.
    const path = findPath(arena, t, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 5 })!;
    expect(path.map((id) => navMesh(arena, t).links[id]!.kind)).toEqual(['jump']);
  });

  it('a 3.5 m block gets a jump Link up with a long hold', () => {
    const { walk, walls } = block(3.5);
    const { arena, t } = world(walk, walls);
    const up = jumps(arena, t, 0, 1);
    expect(up.length).toBeGreaterThan(0);
    for (const l of up) if (l.kind === 'jump') expect(l.holdTicks).toBeGreaterThanOrEqual(20);
  });

  it('a 4.6 m block is out of reach: no jump Link', () => {
    const { walk, walls } = block(4.6);
    const { arena, t } = world(walk, walls);
    expect(jumps(arena, t, 0, 1)).toEqual([]);
    expect(findPath(arena, t, { x: 0, y: 0, z: 0 }, { x: 0, y: 4.6, z: 5 })).toBeNull();
  });

  it('two floors with a 3 m gap get a jump Link across, both ways', () => {
    // The gap drops to ground far below (a Death by Fall): a body in the air only ever moves over ground.
    const arena = parseArena(
      {
        name: 'gap',
        walk: [
          { id: 'WALK_a', points: [[-5, 0, -10], [5, 0, -10], [5, 0, 0], [-5, 0, 0]] },
          { id: 'WALK_b', points: [[-5, 0, 3], [5, 0, 3], [5, 0, 13], [-5, 0, 13]] },
          { id: 'WALK_pit', points: [[-5, -10, 0], [5, -10, 0], [5, -10, 3], [-5, -10, 3]] },
        ],
      },
      'gap',
    );
    const t = { ...tuning, arenas: { ...tuning.arenas, gap: arena } };
    expect(jumps(arena, t, 0, 1).length).toBeGreaterThan(0);
    expect(jumps(arena, t, 1, 0).length).toBeGreaterThan(0);
    const path = findPath(arena, t, { x: 0, y: 0, z: -3 }, { x: 0, y: 0, z: 6 })!;
    expect(path).toHaveLength(1);
    const l = navMesh(arena, t).links[path[0]!]!;
    expect(l.kind).toBe('jump');
    if (l.kind !== 'jump') return;
    // The jump it takes lands across, and so does every slightly-off version of it.
    expect(jumpArc(arena, t, { at: l.takeoff, y: 0, heading: l.heading, holdTicks: l.holdTicks }).surface).toBe(1);
  });

  it('a gap over Lava that only the exact best Jump clears gets no jump Link', () => {
    const lava = parseArena(
      {
        name: 'lava',
        walk: [
          { id: 'WALK_a', points: [[-5, 0, -10], [5, 0, -10], [5, 0, 0], [-5, 0, 0]] },
          { id: 'WALK_b', points: [[-5, 0, 4.2], [5, 0, 4.2], [5, 0, 13], [-5, 0, 13]] },
          { id: 'WALK_lava', lava: true, points: [[-5, -1, 0], [5, -1, 0], [5, -1, 4.2], [-5, -1, 4.2]] },
        ],
      },
      'lava',
    );
    const t = { ...tuning, arenas: { ...tuning.arenas, lava } };
    // The best Jump (full, from the very edge) just makes it...
    expect(jumpArc(lava, t, { at: { x: 0, z: -0.02 }, y: 0, heading: { x: 0, z: 1 }, holdTicks: 30 }).surface).toBe(1);
    // ...but not from a little further back, so it is no Link.
    expect(jumps(lava, t, 0, 1)).toEqual([]);
    expect(findPath(lava, t, { x: 0, y: 0, z: -3 }, { x: 0, y: 0, z: 6 })).toBeNull();
  });

  it('a block under a ceiling too low to jump onto it gets no jump Link', () => {
    const { walk, walls } = block(1);
    const { arena, t } = world([...walk, { id: 'WALK_ceiling', points: [[-10, 2.3, -10], [10, 2.3, -10], [10, 2.3, 20], [-10, 2.3, 20]] }], walls);
    expect(jumps(arena, t, 0, 1)).toEqual([]);
    expect(jumps(arena, t, 0, 2)).toEqual([]);
  });

  /**
   * A 2 m lid (x -3..3, z 3..7) on the south floor (z ..3), with a ramp up onto its east side from a strip of floor beyond
   * (x 9..12): walking up from in front of the lid's west end goes all the way round by the ramp.
   */
  function terrace() {
    return cutWorld(
      [
        { id: 'WALK_lid', points: [[-3, 2, 3], [3, 2, 3], [3, 2, 7], [-3, 2, 7]] },
        { id: 'WALK_ramp', points: [[3, 2, 3], [9, 0, 3], [9, 0, 7], [3, 2, 7]] },
        { id: 'WALK_strip', points: [[9, 0, 3], [12, 0, 3], [12, 0, 7], [9, 0, 7]] },
      ],
      [
        { id: 'WALL_lid', a: [-3, 3], b: [3, 3], bottom: 0, top: 2 },
        { id: 'WALL_ramp', a: [3, 3], b: [9, 3], bottom: 0, top: 2 },
      ],
    );
  }
  /** A floor (x -10..12) up to z 3, where the terrace stands, and whatever else is given, as a fresh Arena. */
  function cutWorld(walk: unknown[], walls: unknown[]) {
    const arena = parseArena({ name: 't', walk: [{ id: 'WALK_floor', points: [[-10, 0, -10], [12, 0, -10], [12, 0, 3], [-10, 0, 3]] }, ...walk], walls }, 't');
    return { arena, t: { ...tuning, arenas: { ...tuning.arenas, t: arena } } };
  }

  it('a lid the stairs also reach gets a shortcut jump Link up, and a path from far round the stairs takes it', () => {
    const { arena, t } = terrace();
    const mesh = navMesh(arena, t);
    // Walking gets there: floor, strip, ramp, lid.
    expect(findPath(arena, t, { x: -2, y: 0, z: 1 }, { x: -2, y: 2, z: 5 }, { jumps: false })!.length).toBe(3);
    const path = findPath(arena, t, { x: -2, y: 0, z: 1 }, { x: -2, y: 2, z: 5 })!;
    expect(path).toHaveLength(1);
    const l = mesh.links[path[0]!]!;
    expect(l.kind === 'jump' && l.shortcut).toBe(true);
    // A shortcut is taken whatever its hold, by an AI held to short ones too.
    expect(findPath(arena, t, { x: -2, y: 0, z: 1 }, { x: -2, y: 2, z: 5 }, { maxJumpHold: 0 })).toEqual(path);
    expect(findPath(arena, t, { x: -2, y: 0, z: 1 }, { x: -2, y: 2, z: 5 }, { jumps: false })).not.toEqual(path);
  });

  it('walks up the stairs when they are about as short as the Jump', () => {
    const { arena, t } = terrace();
    const mesh = navMesh(arena, t);
    const path = findPath(arena, t, { x: 9.5, y: 0, z: 1 }, { x: 2.5, y: 2, z: 5 })!;
    expect(path.map((id) => mesh.links[id]!.kind)).toEqual(['walk', 'walk', 'walk']);
  });

  it('a Link up onto somewhere only a Jump gets to is no shortcut', () => {
    const { walk, walls } = block(3.5);
    const { arena, t } = world(walk, walls);
    const up = jumps(arena, t, 0, 1);
    expect(up.length).toBeGreaterThan(0);
    for (const l of up) expect(l.kind === 'jump' && l.shortcut).toBe(false);
  });

  it('builds the same Links in the same order every time', () => {
    const fresh = () => parseArena(JSON.parse(JSON.stringify(library)), 'library');
    const a = fresh();
    const b = fresh();
    const t = (arena: ReturnType<typeof parseArena>) => ({ ...tuning, arenas: { ...tuning.arenas, library: arena } });
    expect(navMesh(a, t(a)).links).toEqual(navMesh(b, t(b)).links);
  });

  it('can leave jump Links out of a path, or those held too long', () => {
    const { walk, walls } = block(3.5);
    const { arena, t } = world(walk, walls);
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 0, y: 3.5, z: 5 };
    expect(findPath(arena, t, from, to)).not.toBeNull();
    expect(findPath(arena, t, from, to, { jumps: false })).toBeNull();
    expect(findPath(arena, t, from, to, { maxJumpHold: 10 })).toBeNull();
  });
});
