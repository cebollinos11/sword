/**
 * Free Brushes, Stage 1 (docs/plans/free-brushes.md): free Walls and Rails. Polylines in the Map Source, compiled one Wall a leg; the
 * sharp-corner rule; the session's corner edits, arcs and turns; and the test map, which passes the checks and Walk the AI.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft, compileMap, MapCompileError } from '../map/compile';
import { brushesTwin, turnBrush } from '../map/mirror';
import { parseMapSource, reversedSegment, segmentCorners, type Brush, type MapSource } from '../map/source';
import { TuningDataError } from '../tuning/validate';
import { checkMap } from './checks';
import { mapTargets, navIssues, probeRoutes } from './navProbe';
import { walkAll, walkIssues } from './navWalk';
import { blankSource, handlesOf, MapEditorSession, sourceFileText } from './session';
import { arc, freeWallsSource, polyWall } from './freeWalls.testdata';
import { arcCorners } from './ui/arc';

const tuning = loadTuningData();
const battle = tuning.battle;

/** The blank field with `brushes` added. */
const field = (...brushes: Brush[]): MapSource => {
  const s = blankSource('free');
  return { ...s, brushes: [...s.brushes, ...brushes] };
};

/** The error compiling `s` throws. */
function refusal(s: MapSource): MapCompileError {
  try {
    compileDraft(s, battle);
  } catch (e) {
    if (e instanceof MapCompileError) return e;
    throw e;
  }
  throw new Error('it compiled');
}

describe('a polyline Wall or Rail in the Map Source', () => {
  it('parses `via` and writes it back, a plain segment as before', () => {
    const s = parseMapSource(field(polyWall('w', [{ x: 0, z: 0 }, { x: 4, z: 3.0625 }, { x: 8, z: 0 }])));
    const w = s.brushes[1]!;
    expect(w).toEqual({ kind: 'wall', id: 'w', a: { x: 0, z: 0 }, b: { x: 8, z: 0 }, via: [{ x: 4, z: 3.0625 }], bottom: -1, top: 3 });
    expect(parseMapSource(JSON.parse(sourceFileText(s)))).toEqual(s);
    const plain = parseMapSource(field({ kind: 'rail', id: 'r', a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, y: 0, height: 1 }));
    expect(sourceFileText(plain)).toContain('{"kind":"rail","id":"r","a":{"x":0,"z":0},"b":{"x":4,"z":0},"y":0,"height":1}');
  });

  it('refuses a corner off the vertex step, an empty via, and two corners in a row on one point', () => {
    expect(() => parseMapSource(field(polyWall('w', [{ x: 0, z: 0 }, { x: 4, z: 3.03 }, { x: 8, z: 0 }])))).toThrow(/must lie on the 0.0625 m grid/);
    expect(() => parseMapSource(field({ kind: 'wall', id: 'w', a: { x: 0, z: 0 }, b: { x: 8, z: 0 }, via: [], bottom: -1, top: 3 }))).toThrow(/at least one corner/);
    expect(() => parseMapSource(field(polyWall('w', [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 8, z: 0 }])))).toThrow(/corners 0 and 1 are the same point/);
  });

  it('compiles one Wall a leg, WALL_<brush>_<n>; a plain segment stays WALL_<brush>', () => {
    const { map } = compileMap(field(polyWall('w', [{ x: 0, z: 0 }, { x: 4, z: 3 }, { x: 8, z: 0 }]), { kind: 'wall', id: 'p', a: { x: 20, z: 0 }, b: { x: 24, z: 3 }, bottom: -1, top: 3 }), battle);
    const own = map.walls.filter((w) => w.id.startsWith('WALL_w') || w.id.startsWith('WALL_p'));
    expect(own).toEqual([
      { id: 'WALL_w_0', a: { x: 0, z: 0 }, b: { x: 4, z: 3 }, bottom: -1, top: 3 },
      { id: 'WALL_w_1', a: { x: 4, z: 3 }, b: { x: 8, z: 0 }, bottom: -1, top: 3 },
      { id: 'WALL_p', a: { x: 20, z: 0 }, b: { x: 24, z: 3 }, bottom: -1, top: 3 },
    ]);
  });

  it('turns half round with its twin, and is its twin either way round', () => {
    const w = polyWall('w', [{ x: 0, z: 1 }, { x: 4, z: 3 }, { x: 8, z: 1 }]) as Extract<Brush, { kind: 'wall' }>;
    const t = turnBrush(w) as typeof w;
    expect(segmentCorners(t)).toEqual([{ x: 0, z: -1 }, { x: -4, z: -3 }, { x: -8, z: -1 }]);
    expect(brushesTwin(w, t)).toBe(true);
    expect(brushesTwin(w, reversedSegment(t))).toBe(true);
    expect(brushesTwin(w, { ...t, via: [{ x: -4, z: -2 }] })).toBe(false);
  });
});

describe('the sharp-corner rule', () => {
  /** Two Walls from (0, 0): one east, one at the corner given by its far end. */
  const corner = (bx: number, bz: number) => field(polyWall('w', [{ x: 10, z: 0 }, { x: 0, z: 0 }, { x: bx, z: bz }]));

  it('refuses two Walls that meet at under 90° with floor between them', () => {
    // 45° (10, 10) and 60° (5, 8.6875: about 60°).
    for (const [x, z] of [
      [10, 10],
      [5, 8.6875],
    ] as const) {
      const e = refusal(corner(x, z));
      expect(e.message).toMatch(/Walls WALL_w_[01] and WALL_w_[01] meet at under 90°/);
      expect(e.brushes).toEqual(['w']);
    }
    // A slanted Wall ending on a plain Wall at 45°: a T with a sharp side.
    const t = refusal(field({ kind: 'wall', id: 'flat', a: { x: -10, z: 0 }, b: { x: 10, z: 0 }, bottom: -1, top: 3 }, { kind: 'wall', id: 'slant', a: { x: 0, z: 0 }, b: { x: 6, z: 6 }, bottom: -1, top: 3 }));
    expect(t.brushes).toEqual(['flat', 'slant']);
  });

  it('passes 90° and wider, and Walls at different heights', () => {
    expect(() => compileDraft(corner(-5, 5), battle)).not.toThrow(); // 135°
    expect(() => compileDraft(corner(0, 10), battle)).not.toThrow(); // 90°, on the axes
    expect(() => compileDraft(field(polyWall('w', [{ x: 10, z: 10 }, { x: 0, z: 0 }, { x: 10, z: -10 }])), battle)).not.toThrow(); // 90°, slanted
    // A Rail 1 m high under a Wall from 2 m: a body touches only the Rail.
    expect(() => compileDraft(field({ kind: 'rail', id: 'r', a: { x: 10, z: 0 }, b: { x: 0, z: 0 }, y: 0, height: 1 }, { kind: 'wall', id: 'hi', a: { x: 0, z: 0 }, b: { x: 10, z: 10 }, bottom: 2, top: 5 }), battle)).not.toThrow();
  });

  it('passes a sharp wedge filled by a Block', () => {
    const s = corner(10, 10);
    // The Block holds the whole wedge, so no floor lies in it (a smaller one leaves a sharp wedge where the slant leaves its side).
    const filled = { ...s, brushes: [...s.brushes, { kind: 'block', id: 'fill', rect: { x0: 0, z0: 0, x1: 12, z1: 12 }, top: 3 } as Brush] };
    expect(() => compileDraft(filled, battle)).not.toThrow();
  });

  it('refuses two Walls within a body’s width of each other at under 90°, and passes them farther apart', () => {
    const flat: Brush = { kind: 'wall', id: 'flat', a: { x: -10, z: 0 }, b: { x: 10, z: 0 }, bottom: -1, top: 3 };
    const near = refusal(field(flat, { kind: 'wall', id: 'slant', a: { x: 0, z: 0.5 }, b: { x: 6, z: 6.5 }, bottom: -1, top: 3 }));
    expect(near.message).toMatch(/come within 0.7 m at under 90°/);
    expect(() => compileDraft(field(flat, { kind: 'wall', id: 'slant', a: { x: 0, z: 1 }, b: { x: 6, z: 7 }, bottom: -1, top: 3 }), battle)).not.toThrow();
  });

  it('passes two Walls within a body’s width whose gap a third Wall closes (free Brushes, Stage 8: a small round solid’s faces), and still refuses the gap left open', () => {
    // A bent Wall: legs 0 and 2 come within 0.6 m of each other at 45°, and leg 1 runs along the gap between them.
    const bent: Brush = { kind: 'wall', id: 'bent', a: { x: 0, z: 0 }, via: [{ x: 0.5, z: 0 }, { x: 0.5, z: 0.6 }], b: { x: 2.5, z: 2.6 }, bottom: -1, top: 3 } as Brush;
    expect(() => compileDraft(field(bent), battle)).not.toThrow();
    const open = refusal(field({ kind: 'wall', id: 'a', a: { x: 0, z: 0 }, b: { x: 0.5, z: 0 }, bottom: -1, top: 3 }, { kind: 'wall', id: 'b', a: { x: 0.5, z: 0.6 }, b: { x: 2.5, z: 2.6 }, bottom: -1, top: 3 }));
    expect(open.message).toMatch(/come within 0.7 m at under 90°/);
    // A Wall that only meets the gap's end (the next leg of a polyline), a kerb a body steps over and a Wall overhead close nothing.
    const flat: Brush = { kind: 'wall', id: 'flat', a: { x: -10, z: 0 }, b: { x: 10, z: 0 }, bottom: -1, top: 3 } as Brush;
    const slant: Brush = { kind: 'wall', id: 'slant', a: { x: 0, z: 0.5 }, b: { x: 6, z: 6.5 }, bottom: -1, top: 3 } as Brush;
    expect(refusal(field(flat, slant)).message).toMatch(/come within 0.7 m at under 90°/);
    const leg: Brush = { kind: 'wall', id: 'leg', a: { x: -3, z: 3 }, via: [{ x: 0, z: 0.5 }], b: { x: 6, z: 6.5 }, bottom: -1, top: 3 } as Brush;
    expect(refusal(field(flat, leg)).message).toMatch(/come within 0.7 m at under 90°/);
    const kerb: Brush = { kind: 'wall', id: 'kerb', a: { x: -1, z: 0.25 }, b: { x: 1, z: 0.25 }, bottom: -1, top: 0.25 } as Brush;
    expect(refusal(field(flat, slant, kerb)).message).toMatch(/come within 0.7 m at under 90°/);
    const overhead: Brush = { kind: 'wall', id: 'overhead', a: { x: -1, z: 0.25 }, b: { x: 1, z: 0.25 }, bottom: 2.9, top: 5 } as Brush;
    expect(refusal(field(flat, slant, overhead)).message).toMatch(/come within 0.7 m at under 90°/);
  });
});

describe('free Walls in the session', () => {
  const session = () => {
    const s = new MapEditorSession(blankSource());
    s.addBrush('wall', { x: 0, z: 0 }, { x: 10, z: 0 });
    return s;
  };

  it('extends a Wall from either end, adds and takes away corners, each one undo step', () => {
    const s = session();
    s.extendSegment('wall1', 'b', { x: 10, z: 10 });
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)).toEqual([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }]);
    s.extendSegment('wall1', 'a', { x: -5, z: 5 });
    expect(handlesOf(s.selection!).map((h) => h.handle)).toEqual(['a', 'c0', 'c1', 'b']);
    s.addCorner('wall1', { x: 5, z: 0.2 });
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)).toEqual([{ x: -5, z: 5 }, { x: 0, z: 0 }, { x: 5, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }]);
    s.removeCorner('wall1', 'c1');
    s.removeCorner('wall1', 'c0');
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)).toEqual([{ x: -5, z: 5 }, { x: 10, z: 0 }, { x: 10, z: 10 }]);
    expect(() => s.removeCorner('wall1', 'a')).toThrow(TuningDataError);
    s.undo();
    s.undo();
    s.undo();
    s.undo();
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)).toEqual([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }]);
  });

  it('drags a middle corner, and moves a polyline whole', () => {
    const s = session();
    s.extendSegment('wall1', 'b', { x: 10, z: 10 });
    s.resizeBrush('wall1', 'c0', 12, -2);
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)[1]).toEqual({ x: 12, z: -2 });
    s.moveBrush('wall1', 1, 1);
    expect(segmentCorners(s.selection as Extract<Brush, { kind: 'wall' }>)).toEqual([{ x: 1, z: 1 }, { x: 13, z: -1 }, { x: 11, z: 11 }]);
  });

  it('turns a Wall by 15° steps onto the vertex step, and back again', () => {
    const s = session();
    s.turnFree('wall1', 45);
    const turned = s.selection as Extract<Brush, { kind: 'wall' }>;
    // About its middle (5, 0): the ends 5 m away at 45°, on the vertex step (3.5355 → 3.5625).
    expect(turned.a).toEqual({ x: 1.4375, z: -3.5625 });
    expect(turned.b).toEqual({ x: 8.5625, z: 3.5625 });
    s.turnFree('wall1', -45);
    expect((s.selection as Extract<Brush, { kind: 'wall' }>).a.z).toBeCloseTo(0, 1);
    expect(() => s.turnFree('wall1', 10)).toThrow(/whole number of 15°/);
    s.rotateBrush('wall1');
  });

  it('lays an arc through the Arc tool’s corners, on the vertex step, and in mirror mode with its twin', () => {
    const s = new MapEditorSession(blankSource());
    const w = s.addPolyline('wall', arcCorners({ x: 10, z: 10 }, { x: 18, z: 10 }, 90, 4)) as Extract<Brush, { kind: 'wall' }>;
    const c = segmentCorners(w);
    expect(c).toHaveLength(5);
    expect(c[0]).toEqual({ x: 18, z: 10 });
    expect(c[4]).toEqual({ x: 10, z: 18 });
    for (const p of c) {
      expect(Number.isInteger(p.x * 16) && Number.isInteger(p.z * 16)).toBe(true);
      expect(Math.hypot(p.x - 10, p.z - 10)).toBeCloseTo(8, 1);
    }
    s.setMirror(true);
    s.addPolyline('rail', arcCorners({ x: 10, z: 30 }, { x: 18, z: 30 }, 180, 8));
    const rails = s.source.brushes.filter((b) => b.kind === 'rail');
    expect(rails).toHaveLength(2);
    expect(brushesTwin(rails[0]!, rails[1]!)).toBe(true);
    // A full turn closes on its start.
    const ring = arcCorners({ x: 0, z: 0 }, { x: 5, z: 0 }, 360, 16);
    expect(ring.at(-1)).toEqual(ring[0]);
  });
});

describe('Stage 1’s test map', { timeout: 120_000 }, () => {
  /** The test map's draft, and the AI's start and targets: the markers, inside the ring and in the V's mouth. */
  const testMap = () => {
    const checks = checkMap(freeWallsSource(), tuning);
    const d = checks.draft!;
    const { start, targets } = mapTargets(d.map, d.arena);
    const all = [...targets, { label: 'inside the ring', x: 25, z: 0, y: 0 }, { label: "in the V's mouth", x: -21, z: 0, y: 0 }];
    return { checks, d, start, all };
  };

  it('compiles with an angled and a round Wall, passes the checks, and the navmesh routes every target', () => {
    const { checks, d, start, all } = testMap();
    expect(checks.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(checks.ok).toBe(true);
    expect(d.map.walls.filter((w) => w.id.startsWith('WALL_ring_'))).toHaveLength(13);
    expect(navIssues(d.arena, tuning, probeRoutes(d.arena, tuning, start, all))).toEqual([]);
  });

  // Free-standing Walls cut the floor they stand on (Stage 2), so each lies on Walk Surface edges, where the navmesh's portals see it.
  it('Walk the AI goes round them to every target', () => {
    const { d, start, all } = testMap();
    expect(walkIssues(walkAll(tuning, d.arena, start, all))).toEqual([]);
  });

  it('the test data arc is on the vertex step', () => {
    for (const p of arc(25, 0, 8, 255, 300, 13)) expect(Number.isInteger(p.x * 16) && Number.isInteger(p.z * 16)).toBe(true);
  });
});
