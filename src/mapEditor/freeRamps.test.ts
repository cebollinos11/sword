/**
 * Free Brushes, Stage 4 (docs/plans/free-brushes.md): free Ramps. A strip in the Map Source (parse, write back, the half turn, the
 * refusals); the vector pass's Ramp (its slices as Walk Surfaces and their treads, its wedge cut by its hull, its sides, the overlap
 * rules); the test map, a spiral round a pillar and a diagonal Ramp up an octagon's side, which passes the checks, the navmesh probe, Walk
 * the AI and the camera check; and the session's Curved Ramp, turn, handles and moves.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, stairHeight } from '../tuning';
import { compileDraft, MapCompileError } from '../map/compile';
import { turnBrush } from '../map/mirror';
import { isFreeRamp, parseMapSource, rampHeight, rampSlices, type Brush, type FreeRamp, type MapSource } from '../map/source';
import { surfaceHeight, surfacesAt } from '../sim/ground';
import { checkMap } from './checks';
import { mapTargets, navIssues, probeRoutes } from './navProbe';
import { walkAll, walkIssues } from './navWalk';
import { blankSource, MapEditorSession, sourceFileText } from './session';
import { octagon } from './freeFloors.testdata';
import { freePlatform } from './freePlatforms.testdata';
import { freeRamp, freeRampsSource, spiral } from './freeRamps.testdata';
import { raisedEdges } from './raisedEdges.testdata';
import { curvedRampCorners } from './ui/arc';
import { cameraCheck } from '../render/cameraCheck';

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

/** A straight Ramp at 45° from (0, 0) north-east, 4 m across, from 0 to 2 m, `n` slices. */
const diagonal = (id = 'r', n = 1): Brush => {
  const left = Array.from({ length: n + 1 }, (_, k) => ({ x: -2 + (6 * k) / n, z: 2 + (6 * k) / n }));
  const right = Array.from({ length: n + 1 }, (_, k) => ({ x: 2 + (6 * k) / n, z: -2 + (6 * k) / n }));
  return freeRamp(id, 0, 2, left, right);
};

const parse = (s: MapSource) => parseMapSource(JSON.parse(sourceFileText(s)));

describe('a free Ramp in the Map Source', () => {
  it('parses, writes back without rect, up or rails, and parses again', () => {
    const s = freeRampsSource();
    const text = sourceFileText(s);
    expect(text).not.toMatch(/"kind":"ramp","id":"spiral","rect"/);
    const back = parseMapSource(JSON.parse(text));
    expect(sourceFileText(back)).toBe(text);
    const r = back.brushes.find((b) => b.id === 'spiral')!;
    expect(isFreeRamp(r) && r.left.length).toBe(13);
    expect((r as FreeRamp).rect).toEqual({ x0: -28, z0: 12, x1: -16, z1: 24 });
  });

  it('turns a strip drawn the other way round (its sides swapped)', () => {
    const r = diagonal() as FreeRamp;
    const raw = JSON.parse(sourceFileText(field([0, 2], r)));
    const b = raw.brushes[1];
    [b.left, b.right] = [b.right, b.left];
    const back = parseMapSource(raw).brushes[1] as FreeRamp;
    expect(back.left).toEqual(r.left);
    expect(back.right).toEqual(r.right);
  });

  it('refuses rails, up, a concave or twisted-and-steep slice, slices that overlap, and corners off the vertex step', () => {
    const raw = () => JSON.parse(sourceFileText(field([0, 2, 4], diagonal())));
    const bad = (edit: (b: Record<string, unknown>) => void) => {
      const s = raw();
      edit(s.brushes[1]);
      return () => parseMapSource(s);
    };
    expect(bad((b) => (b.rails = ['n']))).toThrow(/no rails/);
    expect(bad((b) => (b.up = 'n'))).toThrow(/no up/);
    expect(bad((b) => (b.left = [{ x: -2, z: 2 }]))).toThrow(/as many corners/);
    expect(bad((b) => ((b.left as unknown[])[1] = { x: 2.03, z: 8 }))).toThrow(/0.0625 m grid/);
    // The head turned off parallel: a slice of 2 m is two steps' rise and more.
    expect(bad((b) => ((b.left as unknown[])[1] = { x: 3, z: 8 }))).toThrow(/not parallel.*at most 0.25 m/);
    // A full turn and more stands over itself.
    const over = spiral('s', 0, 0, 3, 6, 0, 400, 16, 0, 4).find((b) => b.kind === 'ramp') as FreeRamp;
    expect(() => parse(field([0, 4], over))).toThrow(/overlap/);
    // A full turn exactly: its head on its foot, which nothing at its foot reaches.
    const full = spiral('s', 0, 0, 3, 6, 0, 360, 16, 0, 4).find((b) => b.kind === 'ramp') as FreeRamp;
    expect(() => parse(field([0, 4], full))).toThrow(/meet along an edge/);
  });

  it('turns half round (left stays left) and compiles as its twin', () => {
    const r = diagonal() as FreeRamp;
    const t = turnBrush(r);
    expect(t.left).toEqual(r.left.map((p) => ({ x: -p.x || 0, z: -p.z || 0 })));
    expect(() => compileDraft(field([0, 2], r, { ...t, id: 't' }), battle)).not.toThrow();
  });
});

describe('a free Ramp in the compiler', () => {
  it('a rotated Ramp is one quad; a curved one two triangles a slice, each with stairs', () => {
    const d = compileDraft(field([0, 2], diagonal()), battle);
    const mine = d.map.walk.filter((_, i) => d.surfaceBrush[i] === 'r');
    expect(mine.map((w) => w.points.length)).toEqual([4]);
    expect(mine[0]!.stairs).toBe(0.25);
    const s = compileDraft(freeRampsSource(), battle);
    const slices = s.map.walk.filter((_, i) => s.surfaceBrush[i] === 'spiral');
    expect(slices).toHaveLength(24);
    expect(slices.every((w) => w.points.length === 3 && w.stairs === 0.25)).toBe(true);
  });

  it('a foot stands on each slice’s one tread: its head’s height, the whole slice over', () => {
    const src = freeRampsSource();
    const r = src.brushes.find((b) => b.id === 'spiral') as FreeRamp;
    const d = compileDraft(src, battle);
    rampSlices(r).forEach((q, i) => {
      const at = { x: (q[0]!.x + q[1]!.x + q[2]!.x + q[3]!.x) / 4, z: (q[0]!.z + q[1]!.z + q[2]!.z + q[3]!.z) / 4 };
      const k = surfacesAt(d.arena, at.x, at.z).find((j) => d.surfaceBrush[j] === 'spiral')!;
      expect(stairHeight(d.arena.walk[k]!, surfaceHeight(d.arena, k, at.x, at.z))).toBeCloseTo(rampHeight(r, i + 1), 9);
    });
  });

  it('takes the floor away under its slices from its foot to under its head, and keeps it inside the hull where no slice is', () => {
    const d = compileDraft(freeRampsSource(), battle);
    const ground = (x: number, z: number) => surfacesAt(d.arena, x, z).filter((j) => d.surfaceBrush[j] === 'ground');
    // Under the middle of the spiral's slice 6, and under the diagonal Ramp.
    expect(ground(-22, 22.5)).toEqual([]);
    expect(ground(10.5, -30.5)).toEqual([]);
    // In the gap between the landing's end and the foot (inside the hull), and under the landing (a Deck).
    expect(ground(-18.5, 15)).toHaveLength(1);
    expect(ground(-21, 13.5)).toHaveLength(1);
  });

  it('stands skirts along its open sides and the higher floor’s faces where that floor beside is over the slope', () => {
    const d = compileDraft(freeRampsSource(), battle);
    const ids = d.map.walls.map((w) => w.id);
    expect(ids.filter((id) => /^WALL_spiral_k\d+$/.test(id))).toHaveLength(11);
    expect(ids.filter((id) => /^WALL_diag_k\d+$/.test(id))).toHaveLength(10);
    expect(ids.filter((id) => id.startsWith('WALL_spiral-pillar_f')).length).toBeGreaterThan(8);
    expect(raisedEdges(d, battle, true)).toEqual([]);
    // The skirts taken away: a body walks off the slope's side under nothing (the check finds it).
    expect(raisedEdges({ ...d, arena: { ...d.arena, walls: d.arena.walls.filter((w) => !w.id.startsWith('WALL_spiral-pillar_f')) } }, battle, true).length).toBeGreaterThan(0);
  });

  it('a half turn, its foot and head on one line, has the higher floor’s face at its head', () => {
    // 8 slices from 0 to 2 m over 180°: the foot east of the middle, the head west, on the ground at 0.
    const r = spiral('h', 0, 0, 3, 6, 0, 180, 8, 0, 2).find((b) => b.kind === 'ramp') as FreeRamp;
    const d = compileDraft(field([0, 2], r), battle);
    // Its head's face (on the z = 0 line, west), not a skirt: the foot, on that line too, no longer hides it.
    const head = d.map.walls.filter((w) => /^WALL_h_[a-z]\d+$/.test(w.id) && !/_k\d+$/.test(w.id) && w.a.z === 0 && w.b.z === 0);
    expect(head.map((w) => [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x), w.top].map((v) => Math.round(v * 1000) / 1000))).toEqual([[-6, -3, 2]]);
    expect(raisedEdges(d, battle, true)).toEqual([]);
  });

  it('refuses a Ramp, Block or Platform through its slices, and a floor in its way, but not beside it', () => {
    const r = diagonal();
    expect(refusal(field([0, 2], r, { kind: 'ramp', id: 'q', rect: { x0: 2, z0: 2, x1: 4, z1: 6 }, lo: 0, hi: 2, up: 'n', rails: [] })).message).toMatch(/Ramps r and q overlap/);
    expect(refusal(field([0, 2], r, { kind: 'block', id: 'b', rect: { x0: 2, z0: 2, x1: 4, z1: 4 }, top: 3 })).message).toMatch(/Block b overlaps Ramp r/);
    expect(refusal(field([0, 2], r, freePlatform('p', 2, octagon(1, 1, 7, 7, 2)))).message).toMatch(/Platform p .* stands through Ramp r/);
    expect(refusal(field([0, 2], r, { kind: 'deck', id: 'd', rect: { x0: 2, z0: 2, x1: 6, z1: 6 }, y: 2 })).message).toMatch(/d lays floor at 2 in the way of Ramp r/);
    // Its bounds overlap, its slices do not: the corner of the bounds south-east of the Ramp.
    expect(() => compileDraft(field([0, 2], r, { kind: 'platform', id: 'p', rect: { x0: 6, z0: -4, x1: 8, z1: -2 }, top: 2 }), battle)).not.toThrow();
  });
});

describe('Stage 4’s test map', () => {
  const testMap = () => {
    const checks = checkMap(freeRampsSource(), tuning);
    const d = checks.draft!;
    const { start, targets } = mapTargets(d.map, d.arena);
    const all = [
      ...targets,
      { label: 'half up the spiral', x: -26.5, z: 18, y: 2 },
      { label: 'on the pillar', x: -22, z: 18, y: 3 },
      { label: 'on the landing', x: -21, z: 13.5, y: 3 },
      { label: 'half up the diagonal Ramp', x: 10.5, z: -30.5, y: 1 },
      { label: 'on the octagon', x: 18.5, z: -22.5, y: 2 },
    ];
    return { checks, d, start, all };
  };

  it('compiles with no warning, passes the checks (Warbands reach every destination), and the navmesh routes every target', () => {
    const { checks, d, start, all } = testMap();
    expect(checks.issues.filter((i) => i.severity !== 'note')).toEqual([]);
    expect(checks.ok).toBe(true);
    expect(d.warnings).toEqual([]);
    expect(navIssues(d.arena, tuning, probeRoutes(d.arena, tuning, start, all))).toEqual([]);
  });

  it('Walk the AI goes up and down the spiral and the diagonal Ramp', () => {
    const { d, start, all } = testMap();
    expect(walkIssues(walkAll(tuning, d.arena, start, all))).toEqual([]);
    // Down again, from the pillar's top and the octagon's.
    const top = all.find((t) => t.label === 'on the pillar')!;
    expect(walkIssues(walkAll(tuning, d.arena, top, [start, all.find((t) => t.label === 'on the octagon')!]))).toEqual([]);
  });

  it('the camera finds no clip along the routes, up the spiral and the diagonal Ramp', () => {
    const { d, start, all } = testMap();
    const report = cameraCheck(tuning, freeRampsSource(), d, start, all);
    expect(report.places).toBeGreaterThan(200);
    expect(report.clips).toEqual([]);
  });
});

describe('a free Ramp in the session', () => {
  it('draws a curved Ramp from the Curved Ramp tool’s corners, a level added over a map of one', () => {
    const s = new MapEditorSession(blankSource());
    // 16 slices up the new level's 4 m: a step each.
    const sides = curvedRampCorners({ x: 0, z: 0 }, { x: 8, z: 0 }, 3, 180, 16)!;
    const r = s.addFreeRamp(sides.inner, sides.outer);
    expect(isFreeRamp(r) && r.left.length).toBe(17);
    expect(s.source.levels).toHaveLength(2);
    expect(r.hi).toBe(s.source.levels[1]);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
    // Too few slices for its rise: each would rise over a step.
    const steep = curvedRampCorners({ x: 30, z: 0 }, { x: 38, z: 0 }, 3, 180, 2)!;
    expect(() => s.addFreeRamp(steep.inner, steep.outer)).toThrow(/not parallel/);
  });

  it('turns a rect Ramp by 15°, which makes it a strip of one slice, and turns, moves and reshapes a strip', () => {
    const base = blankSource();
    // A railed one is refused: a strip has no rails, and they would go unseen.
    const railed = new MapEditorSession({ ...base, levels: [0, 2], brushes: [...base.brushes, { kind: 'ramp', id: 'r', rect: { x0: 0, z0: 0, x1: 4, z1: 8 }, lo: 0, hi: 2, up: 'n', rails: ['e', 'w'] }] });
    expect(() => railed.turnFree('r', 30)).toThrow(/has rails/);
    const s = new MapEditorSession({ ...base, levels: [0, 2], brushes: [...base.brushes, { kind: 'ramp', id: 'r', rect: { x0: 0, z0: 0, x1: 4, z1: 8 }, lo: 0, hi: 2, up: 'n', rails: [] }] });
    s.turnFree('r', 30);
    const r = () => s.source.brushes.find((b) => b.id === 'r') as FreeRamp;
    expect(isFreeRamp(r()) && r().left.length).toBe(2);
    expect(r().rails).toEqual([]);
    expect(r().rect).not.toEqual({ x0: 0, z0: 0, x1: 4, z1: 8 });
    expect(() => compileDraft(s.source, battle)).not.toThrow();
    const was = r();
    s.rotateBrush('r');
    expect(r().left).not.toEqual(was.left);
    expect(() => parseMapSource(JSON.parse(sourceFileText(s.source)))).not.toThrow();
  });
});
