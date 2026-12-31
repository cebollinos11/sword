/**
 * Free Brushes, Stage 2 (docs/plans/free-brushes.md): polygon floors. Outlines in the Map Source; the compiler's vector pass (the cut, the
 * Walls' cut, the faces from the pieces, the warnings), checked against the raster on every drawn room; and the test map, which passes the
 * checks, the navmesh probe and Walk the AI.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type BattleTuning } from '../tuning';
import { compileDraft, MapCompileError, vectorNeeded, type DraftMap } from '../map/compile';
import { turnBrush } from '../map/mirror';
import { area2 } from '../map/pieces';
import { roomStub } from '../map/room';
import { isFree, isFreeRamp, parseMapSource, withOutline, type Brush, type MapSource } from '../map/source';
import { delverFloor } from '../sim/delver';
import { noRooms } from '../sim/delver/flat.testdata';
import { checkMap } from './checks';
import { mapTargets, navIssues, probeRoutes } from './navProbe';
import { walkAll, walkIssues } from './navWalk';
import { blankSource, handlesOf, MapEditorSession, octagonCorners, sourceFileText } from './session';
import { TuningDataError } from '../tuning/validate';
import { free, freeFloorsSource, octagon, polygon } from './freeFloors.testdata';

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

describe('an outline in the Map Source', () => {
  it('parses an outline, fills rect with its bounds, and writes the outline back without the rect', () => {
    const s = parseMapSource(field([0, 2], free('deck', 'd', 2, [{ x: 0, z: 0 }, { x: 4, z: 4.0625 }, { x: -2, z: 3 }])));
    const d = s.brushes[1]!;
    expect(isFree(d)).toBe(true);
    expect(d).toEqual({ kind: 'deck', id: 'd', rect: { x0: -2, z0: 0, x1: 4, z1: 4.0625 }, outline: [{ x: 0, z: 0 }, { x: 4, z: 4.0625 }, { x: -2, z: 3 }], y: 2 });
    const text = sourceFileText(s);
    expect(text).toContain('{"kind":"deck","id":"d","outline":[{"x":0,"z":0},{"x":4,"z":4.0625},{"x":-2,"z":3}],"y":2}');
    expect(parseMapSource(JSON.parse(text))).toEqual(s);
  });

  it('stores it anticlockwise from its least corner, whatever way it was drawn', () => {
    const raw = { kind: 'floor', id: 'f', outline: [{ x: 4, z: 4 }, { x: 4, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 4 }], y: 0 };
    const s = parseMapSource({ ...blankSource(), brushes: [raw] });
    expect((s.brushes[0] as Extract<Brush, { kind: 'floor' }>).outline).toEqual([{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }]);
  });

  it('refuses a concave or crossed outline, three corners in a line, a corner off the vertex step, and a rect of its own', () => {
    const with_ = (outline: unknown, extra: object = {}) => () => parseMapSource({ ...blankSource(), brushes: [{ kind: 'floor', id: 'f', outline, y: 0, ...extra }] });
    expect(with_([{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 1, z: 1 }, { x: 0, z: 4 }])).toThrow(/must be convex/);
    expect(with_([{ x: 0, z: 0 }, { x: 4, z: 4 }, { x: 4, z: 0 }, { x: 0, z: 4 }])).toThrow(/must be convex/);
    expect(with_([{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 4, z: 0 }, { x: 0, z: 4 }])).toThrow(/must be convex/);
    expect(with_([{ x: 0, z: 0 }, { x: 4, z: 0.03 }, { x: 0, z: 4 }])).toThrow(/0.0625 m grid/);
    expect(with_([{ x: 0, z: 0 }, { x: 4, z: 0 }])).toThrow(/at least 3 corners/);
    expect(with_([{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 0, z: 4 }], { rect: { x0: 0, z0: 0, x1: 2, z1: 2 } })).toThrow(/no rect of its own/);
  });

  it('turns half round with its twin, still anticlockwise from its least corner', () => {
    const b = free('floor', 'f', 0, [{ x: 1, z: 1 }, { x: 5, z: 1 }, { x: 3, z: 4 }]);
    const t = turnBrush(b) as Extract<Brush, { kind: 'floor' }>;
    expect(t.outline).toEqual([{ x: -3, z: -4 }, { x: -1, z: -1 }, { x: -5, z: -1 }]);
    expect(t.rect).toEqual({ x0: -5, z0: -4, x1: -1, z1: -1 });
  });
});

describe('the vector pass', () => {
  it('is not entered by any source with no free Brush: every rect drawn room and Floor compiles to the same bytes', () => {
    // Stage 5: a drawn room with free Brushes (a slanted Wall is one) enters it; every other room does not.
    const free = (b: Brush) => isFree(b) || isFreeRamp(b) || ((b.kind === 'rail' || b.kind === 'wall') && (b.via !== undefined || (b.a.x !== b.b.x && b.a.z !== b.b.z)));
    for (const room of tuning.delver.floor.drawnRooms) expect(vectorNeeded(roomStub(room, 0, tuning.delver.floor.passage, battle.field.size).source.brushes), room.name).toBe(room.brushes.some(free));
    expect(tuning.delver.floor.drawnRooms.filter((r) => r.brushes.some(free)).map((r) => r.name)).toEqual(['amphitheatre', 'bathhouse', 'brokenseal', 'cauldrons', 'chainbridge', 'councilring', 'crescent', 'delta', 'fault', 'floes', 'gauntlet', 'geode', 'helix', 'hourglass', 'labyrinth', 'oubliettes', 'pinwheel', 'prow', 'rampart', 'rotunda', 'ruin', 'splithall', 'sunken', 'tablets', 'terraces', 'throne', 'wardstones', 'watchwheel']);
    expect(vectorNeeded(delverFloor(noRooms(tuning), 1, 1).source.brushes)).toBe(false);
    expect(vectorNeeded(blankSource().brushes)).toBe(false);
  });

  /** `s` with a free Hole that takes nothing away (in a corner of the field at its top level): the vector pass, and nothing else changed. */
  const forced = (s: MapSource): MapSource => {
    const h = s.size / 2;
    const hole = withOutline({ kind: 'hole', id: 'zzforce', rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, y: s.levels[s.levels.length - 1]! }, [{ x: h - 3, z: h - 3 }, { x: h - 1, z: h - 3 }, { x: h - 1, z: h - 1 }]);
    return { ...s, brushes: [...s.brushes, hole] };
  };
  /** Each Brush's floor area by level and look, its Walls' length by heights, and the warnings (but the forcing Hole's). */
  const sums = (d: DraftMap) => {
    const walk: Record<string, number> = {};
    d.map.walk.forEach((w, i) => {
      const k = `${d.surfaceBrush[i]}@${w.points[0]!.y}${w.lava ? ' lava' : ''}${w.roof ? ' roof' : ''}`;
      walk[k] = +((walk[k] ?? 0) + area2(w.points) / 2).toFixed(6);
    });
    const walls: Record<string, number> = {};
    d.map.walls.forEach((w, i) => {
      const k = `${d.wallBrush[i]} ${w.bottom.toFixed(4)} to ${w.top.toFixed(4)}`;
      walls[k] = +((walls[k] ?? 0) + Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z)).toFixed(6);
    });
    return { walk, walls, warnings: d.warnings.map((w) => w.message).filter((m) => !m.includes('zzforce')).sort() };
  };
  const same = (s: MapSource, b: BattleTuning) => expect(sums(compileDraft(forced(s), b))).toEqual(sums(compileDraft(s, b)));

  it('gives the raster’s floors, faces and Ramp sides on every drawn room and a Floor', () => {
    for (const room of tuning.delver.floor.drawnRooms) same(roomStub(room, 0, tuning.delver.floor.passage, battle.field.size).source, battle);
    const f = delverFloor(tuning, 2, 5);
    same(f.source, f.battle);
  });

  it('cuts a pool out of the ground and lays its lava as its outline', () => {
    const d = compileDraft(field([-1, 0], free('hole', 'h', 0, octagon(-4, -4, 4, 4, 2)), free('hazard', 'l', -1, octagon(-4, -4, 4, 4, 2))), battle);
    const lava = d.map.walk.filter((w) => w.lava);
    expect(lava).toHaveLength(1);
    expect(lava[0]!.points).toHaveLength(8);
    const ground = d.map.walk.filter((_, i) => d.surfaceBrush[i] === 'ground');
    // The field less the pool, in pieces that never reach into it.
    expect(ground.reduce((a, w) => a + area2(w.points) / 2, 0)).toBeCloseTo(200 * 200 - (64 - 4 * 2), 6);
    expect(d.warnings).toEqual([]);
  });

  it('stands a face on every edge of a sunken polygon pit, slanted ones `f`', () => {
    const d = compileDraft(field([-1, 0], free('hole', 'h', 0, octagon(-4, -4, 4, 4, 2)), free('floor', 'pit', -1, octagon(-4, -4, 4, 4, 2))), battle);
    const faces = d.map.walls.filter((w) => w.id.startsWith('WALL_ground_'));
    expect(faces.map((w) => w.id).sort()).toEqual(['WALL_ground_e0', 'WALL_ground_f0', 'WALL_ground_f1', 'WALL_ground_f2', 'WALL_ground_f3', 'WALL_ground_n0', 'WALL_ground_s0', 'WALL_ground_w0']);
    for (const w of faces) expect([w.bottom, w.top]).toEqual([-2, 0]);
  });

  it('warns of a sliver and of a floor met only across short edges', () => {
    const sliver = compileDraft(field([0, 2], free('deck', 'd', 2, octagon(0, 0, 10, 10, 1)), free('hole', 'h', 2, [{ x: 0.125, z: -1 }, { x: 11, z: -1 }, { x: 11, z: 11 }, { x: 0.125, z: 11 }])), battle);
    expect(sliver.warnings.map((w) => w.message).join('\n')).toMatch(/d leaves a sliver under 0.25 m across/);
    const pinch = compileDraft(field([0, 2], free('deck', 'a', 2, [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }]), free('deck', 'b', 2, [{ x: 4, z: 3.5 }, { x: 8, z: 3.5 }, { x: 8, z: 7.5 }, { x: 4, z: 7.5 }])), battle);
    expect(pinch.warnings.filter((w) => /only across edges under 0.7 m/.test(w.message)).map((w) => w.brush)).toEqual(['a', 'b']);
  });

  it('refuses a free floor in a Ramp’s way', () => {
    const ramp: Brush = { kind: 'ramp', id: 'r', rect: { x0: 0, z0: 0, x1: 4, z1: 8 }, lo: 0, hi: 2, up: 'n', rails: [] };
    expect(refusal(field([0, 2], ramp, free('deck', 'd', 2, polygon(2, 4, 2, 6)))).brushes).toEqual(['r', 'd']);
  });

  it('cuts and refuses as the raster does: a Ramp standing on a free floor, a doorway in a Platform over one, a Block under a free Deck', () => {
    const f = free('floor', 'f', 0, octagon(-10, -10, 10, 10, 2));
    const area = (d: DraftMap, id: string) => d.map.walk.reduce((a, w, i) => a + (d.surfaceBrush[i] === id ? area2(w.points) / 2 : 0), 0);
    const ramp: Brush = { kind: 'ramp', id: 'r', rect: { x0: -2, z0: -4, x1: 2, z1: 4 }, lo: 0, hi: 2, up: 'n', rails: [] };
    expect(area(compileDraft(field([0, 2], f, ramp), battle), 'f')).toBeCloseTo(392 - 32, 6);
    const platform: Brush = { kind: 'platform', id: 'p', rect: { x0: -4, z0: -4, x1: 4, z1: 4 }, top: 2 };
    const door: Brush = { kind: 'hole', id: 'door', rect: { x0: -1, z0: -1, x1: 1, z1: 1 }, y: 2 };
    expect(area(compileDraft(field([0, 2], f, platform, door), battle), 'f')).toBeCloseTo(392 - 60, 6);
    const block: Brush = { kind: 'block', id: 'b', rect: { x0: -2, z0: -2, x1: 2, z1: 2 }, top: 2 };
    expect(refusal(field([0, 4], free('deck', 'd', 4, octagon(-6, -6, 6, 6, 2)), block)).message).toMatch(/Block b stands under d \(at 4\): nothing may stand over a Block/);
  });
});

describe('a mirrored map with free Brushes', () => {
  it('pieces its Walk Surfaces and faces as their own half turn', () => {
    const s = blankSource('m');
    const brushes: Brush[] = s.brushes.map((b) => ({ ...b, twin: b.id }));
    for (const b of [free('hole', 'h', 0, octagon(10, 6, 22, 18, 3)), free('hazard', 'l', -1, octagon(10, 6, 22, 18, 3)), free('deck', 'd', 2, polygon(-30, 30, 6, 12))])
      brushes.push({ ...b, twin: `${b.id}t` }, { ...turnBrush(b), id: `${b.id}t`, twin: b.id });
    const d = compileDraft({ ...s, mirror: true, levels: [-1, 0, 2], brushes }, battle);
    const at = (ps: readonly { x: number; z: number }[], g: number) => ps.map((p) => `${(g * p.x).toFixed(4)},${(g * p.z).toFixed(4)}`).sort().join(' ');
    const walk = new Set(d.map.walk.map((w) => at(w.points, 1)));
    expect(d.map.walk.filter((w) => !walk.has(at(w.points, -1)))).toEqual([]);
    const walls = new Set(d.map.walls.map((w) => `${w.bottom} ${w.top} ${at([w.a, w.b], 1)}`));
    expect(d.map.walls.filter((w) => !walls.has(`${w.bottom} ${w.top} ${at([w.a, w.b], -1)}`))).toEqual([]);
  });
});

describe('Stage 2’s test map', () => {
  const testMap = () => {
    const checks = checkMap(freeFloorsSource(), tuning);
    const d = checks.draft!;
    const { start, targets } = mapTargets(d.map, d.arena);
    const all = [
      ...targets,
      { label: 'on the bridge', x: 24, z: 31, y: 2 },
      { label: 'on the west Platform', x: 14, z: 24, y: 2 },
      { label: 'at the foot of the L', x: 55, z: -12.5, y: 0 },
      { label: 'between the pools', x: -30, z: 0, y: 0 },
    ];
    return { checks, d, start, all };
  };

  it('compiles with no warning, passes the checks (but lava’s drop), and the navmesh routes every target', () => {
    const { checks, d, start, all } = testMap();
    // Lava 1 m down is within a Soldier's drop: the Battle check's warning, as a rect pool on the blank field gets it (a Floor's Crowd walks round it).
    expect(checks.issues.filter((i) => i.severity !== 'note' && i.kind !== 'deadly')).toEqual([]);
    expect(checks.ok).toBe(true);
    expect(d.warnings).toEqual([]);
    expect(navIssues(d.arena, tuning, probeRoutes(d.arena, tuning, start, all))).toEqual([]);
  });

  it('warns where a diagonal causeway is too narrow for the Warbands’ dots, and not where it is wide or on the map’s own', () => {
    // An island in a lava lake, reached only by a causeway at 45° from the lake's corner, `a` m each side of its line along z.
    const island = (a: number) =>
      field(
        [-1, 0],
        { kind: 'hole', id: 'lake', rect: { x0: 50, z0: 40, x1: 90, z1: 80 }, y: 0 },
        { kind: 'hazard', id: 'lava', rect: { x0: 50, z0: 40, x1: 90, z1: 80 }, y: -1, hazard: 'lava' },
        { kind: 'floor', id: 'isle', rect: { x0: 74, z0: 64, x1: 86, z1: 76 }, y: 0 },
        free('floor', 'causeway', 0, [{ x: 50, z: 40 - a }, { x: 74, z: 64 - a }, { x: 74, z: 64 + a }, { x: 50, z: 40 + a }]),
      );
    const warbands = (s: MapSource) => checkMap(s, tuning).issues.filter((i) => i.kind === 'warbands');
    const w = warbands(island(1.5));
    expect(w).toHaveLength(1);
    expect(w[0]!.message).toMatch(/Warbands cannot walk from \d+ of the destination fields' dots \(the 4 m grid\) about \(8\d/);
    expect(warbands(island(6))).toEqual([]);
    expect(warbands(freeFloorsSource())).toEqual([]);
  });

  it('Walk the AI goes to every target, over the bridge and onto the L', () => {
    const { d, start, all } = testMap();
    expect(walkIssues(walkAll(tuning, d.arena, start, all))).toEqual([]);
  });
});

describe('outlines in the session', () => {
  it('draws an octagon on the grid, too small a box none', () => {
    const c = octagonCorners({ x: 0, z: 0 }, { x: 10, z: 6 }, 0.5)!;
    expect(c).toHaveLength(8);
    expect(c.every((p) => p.x * 2 === Math.round(p.x * 2) && p.z * 2 === Math.round(p.z * 2))).toBe(true);
    expect(octagonCorners({ x: 0, z: 0 }, { x: 1, z: 1 }, 0.5)).toBeNull();
  });

  it('adds an outline, a lava pool as a Hole and lava a level down, each one undo step', () => {
    const s = new MapEditorSession(blankSource());
    const hole = s.addOutline('lava', octagon(-4, -4, 4, 4, 1));
    expect(hole.kind).toBe('hole');
    const lava = s.source.brushes.find((b) => b.kind === 'hazard')!;
    if (!isFree(lava) || !isFree(hole) || lava.kind !== 'hazard' || hole.kind !== 'hole') throw new Error('not outlines');
    expect(lava.outline).toEqual(hole.outline);
    expect(lava.y).toBeLessThan(hole.y);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
    s.undo();
    expect(s.source.brushes.some((b) => isFree(b))).toBe(false);
    expect(() => s.addOutline('floor', [{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 4, z: 0 }])).toThrow(TuningDataError);
  });

  it('turns a rectangle into an outline, drags a corner, refuses a corner that makes it concave', () => {
    const s = new MapEditorSession(blankSource());
    const f = s.addOutline('floor', [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }]);
    expect(handlesOf(s.selection!).map((h) => h.handle)).toEqual(['c0', 'c1', 'c2', 'c3']);
    s.turnFree(f.id, 45);
    const turned = s.selection!;
    expect(isFree(turned) && turned.outline.length).toBe(4);
    // Corners go to the grid; one that would make the outline concave leaves it as it was.
    s.resizeBrush(f.id, 'c0', 2, -2);
    const dragged = s.selection!;
    expect(isFree(dragged) && dragged.outline.some((p) => p.x === 2 && p.z === -2)).toBe(true);
    s.resizeBrush(f.id, 'c0', 2, 2);
    expect(s.selection).toEqual(dragged);
  });
});
