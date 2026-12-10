/**
 * Free Brushes, Stage 3 (docs/plans/free-brushes.md): polygon Platforms. An outline on a Platform in the Map Source; the vector pass's
 * Platform (its solid, a Hole at its top bringing the ground back, a rect one made free by a free Hole); no raised edge without a Wall on
 * every pairing of free and rect floors; and the test map, which passes the checks, the navmesh probe and Walk the AI.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft, MapCompileError, type DraftMap } from '../map/compile';
import { area2 } from '../map/pieces';
import { isFree, parseMapSource, type Brush, type MapSource } from '../map/source';
import { surfaceHeight, surfacesAt } from '../sim/ground';
import { checkMap } from './checks';
import { mapTargets, navIssues, probeRoutes } from './navProbe';
import { walkAll, walkIssues } from './navWalk';
import { blankSource, MapEditorSession, sourceFileText } from './session';
import { free, octagon, polygon } from './freeFloors.testdata';
import { freePlatform, freePlatformsSource } from './freePlatforms.testdata';

const tuning = loadTuningData();
const battle = tuning.battle;

/** The blank field at levels `levels` with `brushes` added. */
const field = (levels: number[], ...brushes: Brush[]): MapSource => {
  const s = blankSource('free');
  return { ...s, levels, brushes: [...s.brushes, ...brushes] };
};

function refusal(s: MapSource): MapCompileError {
  try {
    compileDraft(s, battle);
  } catch (e) {
    if (e instanceof MapCompileError) return e;
    throw e;
  }
  throw new Error('it compiled');
}

/**
 * Where a body walks under a raised edge: every edge of every flat, safe Walk Surface, every 0.25 m, looked across 1 cm beyond it. Where
 * no floor there is within a step and one is higher by more than a step but less than a body's height, a Wall must stand on the edge that
 * a body there meets (push-out's test: its bottom under the body's head, its top over a step). Each miss as `<surface> at (x, z)`.
 */
function raisedEdges(d: DraftMap): string[] {
  const { stepUp, height } = battle.levels;
  const { arena } = d;
  const half = battle.field.size / 2;
  const misses: string[] = [];
  arena.walk.forEach((w, i) => {
    if (w.lava || w.water || w.abyss || w.points.some((p) => p.y !== w.points[0]!.y)) return;
    const y = w.points[0]!.y;
    const cx = w.points.reduce((t, p) => t + p.x, 0) / w.points.length;
    const cz = w.points.reduce((t, p) => t + p.z, 0) / w.points.length;
    w.points.forEach((p, k) => {
      const q = w.points[(k + 1) % w.points.length]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      let [nx, nz] = [(q.z - p.z) / len, -(q.x - p.x) / len];
      if (nx * ((p.x + q.x) / 2 - cx) + nz * ((p.z + q.z) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      for (let s = 0.05; s < len - 0.05; s += 0.25) {
        const m = { x: p.x + ((q.x - p.x) * s) / len, z: p.z + ((q.z - p.z) * s) / len };
        const at = { x: m.x + nx * 0.01, z: m.z + nz * 0.01 };
        if (Math.abs(at.x) >= half || Math.abs(at.z) >= half) continue;
        const beyond = surfacesAt(arena, at.x, at.z).filter((j) => j !== i).map((j) => surfaceHeight(arena, j, at.x, at.z));
        if (beyond.some((h) => Math.abs(h - y) <= stepUp + 1e-9)) continue;
        if (!beyond.some((h) => h > y + stepUp && h < y + height)) continue;
        const walled = arena.walls.some((v) => {
          const [dx, dz] = [v.b.x - v.a.x, v.b.z - v.a.z];
          const t = Math.max(0, Math.min(1, ((m.x - v.a.x) * dx + (m.z - v.a.z) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(v.a.x + dx * t - m.x, v.a.z + dz * t - m.z) < 1e-3 && v.bottom < y + height && v.top > y + stepUp;
        });
        if (!walled) misses.push(`${w.id} at (${m.x.toFixed(2)}, ${m.z.toFixed(2)})`);
      }
    });
  });
  return misses;
}

/** The area of Brush `id`'s Walk Surfaces at height `y`. */
const areaAt = (d: DraftMap, id: string, y: number) => d.map.walk.reduce((a, w, i) => a + (d.surfaceBrush[i] === id && w.points[0]!.y === y ? area2(w.points) / 2 : 0), 0);

describe('an outline on a Platform', () => {
  it('parses, writes back without its rect, and lays its top as its outline', () => {
    const s = parseMapSource(field([0, 2], freePlatform('p', 2, octagon(0, 0, 10, 10, 3))));
    const p = s.brushes[1]!;
    expect(isFree(p) && p.kind === 'platform' && p.top === 2).toBe(true);
    expect((p as Extract<Brush, { kind: 'platform' }>).rect).toEqual({ x0: 0, z0: 0, x1: 10, z1: 10 });
    const text = sourceFileText(s);
    expect(text).toContain('{"kind":"platform","id":"p","outline":[{"x":3,"z":0},');
    expect(parseMapSource(JSON.parse(text))).toEqual(s);
    const d = compileDraft(s, battle);
    expect(areaAt(d, 'p', 2)).toBeCloseTo(100 - 18, 6);
    // The ground under it is taken away.
    expect(areaAt(d, 'ground', 0)).toBeCloseTo(200 * 200 - 82, 6);
    expect(d.map.walls.filter((w) => w.id.startsWith('WALL_p_')).map((w) => w.id).sort()).toEqual(['WALL_p_e0', 'WALL_p_f0', 'WALL_p_f1', 'WALL_p_f2', 'WALL_p_f3', 'WALL_p_n0', 'WALL_p_s0', 'WALL_p_w0']);
    expect(d.warnings).toEqual([]);
  });

  it('takes away every floor before it under its top, not one after it', () => {
    const deck = free('deck', 'd', 1, octagon(-2, -2, 12, 12, 3));
    const d = compileDraft(field([0, 1, 2], deck, freePlatform('p', 2, octagon(0, 0, 10, 10, 3))), battle);
    expect(areaAt(d, 'd', 1)).toBeCloseTo(196 - 18 - 82, 6);
    const after = compileDraft(field([0, 1, 2], freePlatform('p', 2, octagon(0, 0, 10, 10, 3)), { kind: 'floor', id: 'f', rect: { x0: 2, z0: 2, x1: 4, z1: 4 }, y: 2 }), battle);
    expect(areaAt(after, 'p', 2)).toBeCloseTo(82 - 4, 6);
  });

  it('brings the ground back under a later Hole at its top, rect or free, and a rect Platform under a free one', () => {
    const p = freePlatform('p', 2, octagon(0, 0, 10, 10, 3));
    const rect = compileDraft(field([0, 2], p, { kind: 'hole', id: 'h', rect: { x0: 4, z0: 4, x1: 6, z1: 6 }, y: 2 }), battle);
    expect(areaAt(rect, 'p', 2)).toBeCloseTo(82 - 4, 6);
    expect(areaAt(rect, 'ground', 0)).toBeCloseTo(200 * 200 - 82 + 4, 6);
    expect(rect.warnings).toEqual([]);
    const pit = octagon(3, 3, 7, 7, 1);
    const holed = compileDraft(field([0, 2], p, free('hole', 'h', 2, pit)), battle);
    expect(areaAt(holed, 'p', 2)).toBeCloseTo(82 - 14, 6);
    expect(areaAt(holed, 'ground', 0)).toBeCloseTo(200 * 200 - 82 + 14, 6);
    expect(holed.warnings).toEqual([]);
    // Stage 2 refused this: a rect Platform with a free Hole at its top is made free, so the Hole brings its ground back.
    const tower: Brush = { kind: 'platform', id: 't', rect: { x0: 0, z0: 0, x1: 10, z1: 10 }, top: 2 };
    const bitten = compileDraft(field([0, 2], tower, free('hole', 'h', 2, pit)), battle);
    expect(areaAt(bitten, 't', 2)).toBeCloseTo(100 - 14, 6);
    expect(areaAt(bitten, 'ground', 0)).toBeCloseTo(200 * 200 - 100 + 14, 6);
    expect(bitten.warnings).toEqual([]);
    // Two Holes that overlap put the ground back once.
    const two = compileDraft(field([0, 2], p, free('hole', 'h', 2, pit), { kind: 'hole', id: 'h2', rect: { x0: 5, z0: 3, x1: 8, z1: 7 }, y: 2 }), battle);
    expect(areaAt(two, 'ground', 0)).toBeCloseTo(200 * 200 - areaAt(two, 'p', 2), 6);
  });

  it('refuses a free Platform through a Ramp by its outline, not its bounds', () => {
    const ramp: Brush = { kind: 'ramp', id: 'r', rect: { x0: 0, z0: 0, x1: 1, z1: 4 }, lo: 0, hi: 2, up: 'n', rails: [] };
    // The octagon's bounds hold the Ramp's corner, its outline does not.
    expect(() => compileDraft(field([0, 2], freePlatform('p', 2, octagon(0, 0, 10, 10, 3)), { ...ramp, rect: { x0: 0, z0: 0, x1: 1, z1: 1 } }), battle)).not.toThrow(MapCompileError);
    expect(refusal(field([0, 2], freePlatform('p', 2, octagon(0, 0, 10, 10, 3)), { ...ramp, rect: { x0: 4, z0: 0, x1: 6, z1: 4 } })).message).toMatch(/Platform p \(top 2\) stands through Ramp r/);
  });

  it('stands a Block on a free Platform’s top, and refuses one under it', () => {
    const p = freePlatform('p', 2, octagon(0, 0, 10, 10, 3));
    const block: Brush = { kind: 'block', id: 'b', rect: { x0: 4, z0: 4, x1: 6, z1: 6 }, top: 4 };
    expect(() => compileDraft(field([0, 2], p, block), battle)).not.toThrow();
    expect(refusal(field([0, 2], p, { ...block, rect: { x0: 8, z0: 4, x1: 12, z1: 6 } })).message).toMatch(/Block b stands under p \(at 2\)/);
    // A free floor the Platform takes away under it is not under the Block (an island's floor under a dais), free Platform or rect.
    const isle = free('floor', 'f', 0, octagon(-4, -4, 14, 14, 3));
    expect(() => compileDraft(field([0, 2], isle, p, block), battle)).not.toThrow();
    expect(() => compileDraft(field([0, 1, 2], free('deck', 'd', 1, octagon(-4, -4, 14, 14, 3)), p, block), battle)).not.toThrow();
    expect(() => compileDraft(field([0, 2], isle, { kind: 'platform', id: 'r', rect: { x0: 2, z0: 2, x1: 8, z1: 8 }, top: 2 }, block), battle)).not.toThrow();
  });
});

describe('no body walks under a raised edge', () => {
  const ok = (s: MapSource) => {
    const d = compileDraft(s, battle);
    expect(raisedEdges(d)).toEqual([]);
    return d;
  };
  /** An island in a rect lava lake: a free Floor at 0. */
  const lake: Brush[] = [
    { kind: 'hole', id: 'lake', rect: { x0: -20, z0: -20, x1: 20, z1: 20 }, y: 0 },
    { kind: 'hazard', id: 'lava', rect: { x0: -20, z0: -20, x1: 20, z1: 20 }, y: -1, hazard: 'lava' },
    free('floor', 'isle', 0, octagon(-12, -12, 12, 12, 5)),
  ];

  it('finds the miss it is meant to find', () => {
    // A Platform whose faces are taken away: a body walks under its edge.
    const d = compileDraft(field([0, 1], freePlatform('p', 1, octagon(0, 0, 10, 10, 3))), battle);
    expect(raisedEdges({ ...d, arena: { ...d.arena, walls: d.arena.walls.filter((w) => !w.id.startsWith('WALL_p_')) } }).length).toBeGreaterThan(0);
  });

  it('a free Platform on a rect Floor', () => {
    const d = ok(field([0, 1], freePlatform('p', 1, polygon(0, 0, 5, 12))));
    expect(d.map.walls.filter((w) => w.id.startsWith('WALL_p_'))).toHaveLength(12);
  });

  it('a rect Platform on a free Floor, and across its slanted edge over lava', () => {
    ok(field([-1, 0, 1], ...lake, { kind: 'platform', id: 'p', rect: { x0: -4, z0: -4, x1: 4, z1: 4 }, top: 1 }));
    ok(field([-1, 0, 1], ...lake, { kind: 'platform', id: 'p', rect: { x0: 4, z0: 4, x1: 14, z1: 10 }, top: 1 }));
  });

  it('a free Platform on a free Floor', () => {
    ok(field([-1, 0, 1], ...lake, freePlatform('p', 1, polygon(0, 0, 5, 12))));
    ok(field([-1, 0, 1], ...lake, freePlatform('p', 1, polygon(10, 0, 5, 12))));
  });

  it('a free Platform over a rect one, and a rect one over a free one', () => {
    const rect: Brush = { kind: 'platform', id: 'r', rect: { x0: 0, z0: 0, x1: 10, z1: 10 }, top: 1 };
    ok(field([0, 1, 2], rect, freePlatform('p', 2, polygon(8, 5, 4, 12))));
    ok(field([0, 1, 2], freePlatform('p', 1, polygon(8, 5, 4, 12)), { ...rect, top: 2 }));
    // Lower than the one under it: a later Platform cuts only what is under its top.
    ok(field([0, 1, 2], { ...rect, top: 2 }, freePlatform('p', 1, polygon(8, 5, 4, 12))));
  });

  it('a free Deck beside a free Platform, and a free Platform under a free Deck’s edge', () => {
    ok(field([0, 1, 3], freePlatform('p', 1, octagon(0, 0, 10, 10, 3)), free('deck', 'd', 3, [{ x: 10, z: 2 }, { x: 16, z: 4 }, { x: 16, z: 10 }, { x: 10, z: 8 }])));
    ok(field([0, 1, 2], free('deck', 'd', 2, polygon(0, 0, 6, 12)), freePlatform('p', 1, polygon(6, 0, 3, 8))));
  });

  it('the test map: a stepped dais, a causeway, notches in a free and a rect Platform', () => {
    ok(freePlatformsSource());
  });
});

describe('Stage 3’s test map', () => {
  const testMap = () => {
    const checks = checkMap(freePlatformsSource(), tuning);
    const d = checks.draft!;
    const { start, targets } = mapTargets(d.map, d.arena);
    const all = [
      ...targets,
      { label: 'on the octagon', x: -24, z: -24, y: 2 },
      { label: 'on the causeway', x: 24, z: -20, y: 1 },
      { label: 'on the far Platform', x: 32.5, z: -14, y: 1 },
      { label: 'on the dais', x: 20, z: 20, y: 0.75 },
      { label: 'on the mesa', x: -30, z: 21, y: 1 },
      { label: 'in the mesa’s notch', x: -21, z: 21, y: 0 },
      { label: 'on the tower', x: 40, z: 40, y: 1 },
      { label: 'in the tower’s bite', x: 32, z: 38, y: 0 },
    ];
    return { checks, d, start, all };
  };

  it('compiles with no warning, passes the checks, and the navmesh routes every target', () => {
    const { checks, d, start, all } = testMap();
    expect(checks.issues.filter((i) => i.severity !== 'note')).toEqual([]);
    expect(checks.ok).toBe(true);
    expect(d.warnings).toEqual([]);
    expect(navIssues(d.arena, tuning, probeRoutes(d.arena, tuning, start, all))).toEqual([]);
  });

  it('Walk the AI goes to every target: up the octagon, over the causeway, up the dais, into each notch', () => {
    const { d, start, all } = testMap();
    expect(walkIssues(walkAll(tuning, d.arena, start, all))).toEqual([]);
  });
});

describe('a Platform in the session', () => {
  it('lays a free Platform from the Shape tools, a level added over a map of one', () => {
    const s = new MapEditorSession(blankSource());
    const p = s.addOutline('platform', octagon(-4, -4, 4, 4, 1));
    expect(p.kind === 'platform' && isFree(p)).toBe(true);
    expect(s.source.levels).toHaveLength(2);
    expect((p as Extract<Brush, { kind: 'platform' }>).top).toBe(s.source.levels[1]);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
  });

  it('turns a rect Platform by 15°, which makes it an outline', () => {
    const s = new MapEditorSession({ ...blankSource(), levels: [0, 2], brushes: [...blankSource().brushes, { kind: 'platform', id: 'p', rect: { x0: 0, z0: 0, x1: 8, z1: 4 }, top: 2 }] });
    s.turnFree('p', 15);
    const p = s.source.brushes.find((b) => b.id === 'p')!;
    expect(isFree(p) && p.outline.length).toBe(4);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
  });
});
