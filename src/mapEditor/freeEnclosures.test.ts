/**
 * Free Brushes, Stage 9 (docs/plans/free-brushes.md): polygon Enclosures. An outline on an Enclosure in the Map Source, its doorways going
 * with their edges; its floor, roof and Walls as the compiler lays them, alone and beside other rooms; its drawn Walls closing every corner;
 * and the test map, which passes the checks, the navmesh probe, Walk the AI and the camera check.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft, MapCompileError, type DraftMap } from '../map/compile';
import { brushesTwin, turnBrush } from '../map/mirror';
import { area2 } from '../map/pieces';
import { ceilingRoom, enclosureEdges, inEnclosure, isFree, parseMapSource, withOutline, type Brush, type Doors, type EnclosureBrush, type GroundPoint, type MapSource } from '../map/source';
import { CameraCollider } from '../render/cameraCollider';
import { cameraCheck } from '../render/cameraCheck';
import { cameraSolidsOf, mapModel } from '../render/mapModel';
import { checkMap } from './checks';
import { mapTargets, navIssues, probeRoutes } from './navProbe';
import { walkAll, walkIssues } from './navWalk';
import { blankSource, MapEditorSession, sourceFileText } from './session';
import { octagon, pool } from './freeFloors.testdata';
import { freeRamp } from './freeRamps.testdata';
import { freePlatform } from './freePlatforms.testdata';
import { freeEnclosuresSource, freeRoom, ring } from './freeEnclosures.testdata';
import { raisedEdges } from './raisedEdges.testdata';

const tuning = loadTuningData();
const battle = tuning.battle;
const field = (levels: number[], ...brushes: Brush[]): MapSource => ({ ...blankSource('free'), levels, brushes: [...blankSource('free').brushes, ...brushes] });
const areaAt = (d: DraftMap, id: string, y: number) => d.map.walk.reduce((a, w, i) => a + (d.surfaceBrush[i] === id && w.points[0]!.y === y ? area2(w.points) / 2 : 0), 0);
const sidesOf = (d: DraftMap, id: string) => d.map.walls.filter((w) => new RegExp(`^WALL_${id}_[neswf]d\\d+$`).test(w.id));
const enclosure = (s: MapSource, id: string) => s.brushes.find((b) => b.id === id) as EnclosureBrush;
/** Where Enclosure `b`'s doorways stand: each one's middle and width, in a fixed order. */
const doorways = (b: EnclosureBrush) =>
  enclosureEdges(b)
    .filter((e) => e.door !== undefined)
    .map((e) => ({ x: (e.a.x + e.b.x) / 2, z: (e.a.z + e.b.z) / 2, width: e.door! }))
    .sort((p, q) => p.x - q.x || p.z - q.z);

describe('an outline on an Enclosure', () => {
  const oct = octagon(0, 0, 10, 12, 3);

  it('parses and writes back without its rect, a doorway on a slanted edge by its index', () => {
    const s = parseMapSource(field([0, 4], freeRoom('r', oct, { n: 2, 1: 3 })));
    const r = enclosure(s, 'r');
    expect(r.rect).toEqual({ x0: 0, z0: 0, x1: 10, z1: 12 });
    expect(doorways(r)).toEqual([
      { x: 5, z: 12, width: 2 },
      { x: 8.5, z: 1.5, width: 3 },
    ]);
    const text = sourceFileText(s);
    expect(text).not.toContain('"id":"r","rect"');
    expect(parseMapSource(JSON.parse(text))).toEqual(s);
  });

  it('reads an index in the corners as they are written, and stores an axis edge under its side', () => {
    const raw = (outline: GroundPoint[], doors: Doors) => enclosure(parseMapSource(field([0, 4], { kind: 'enclosure', id: 'r', outline, y: 0, doors } as unknown as Brush)), 'r');
    // Written the other way round, from another corner: edge 0 is from (0, 9) to (3, 12).
    const back = [...oct].reverse();
    const from = back.findIndex((p) => p.x === 0 && p.z === 9);
    const written = [...back.slice(from), ...back.slice(0, from)];
    expect(doorways(raw(written, { 0: 2 }))).toEqual([{ x: 1.5, z: 10.5, width: 2 }]);
    expect(raw(oct, { 0: 2 }).doors).toEqual({ s: 2 });
    expect(() => raw(oct, { 0: 2, s: 3 })).toThrow(/twice/);
    expect(() => raw(oct, { 8: 2 })).toThrow(/0 to 7/);
    const diamond = [{ x: 5, z: 0 }, { x: 10, z: 5 }, { x: 5, z: 10 }, { x: 0, z: 5 }];
    expect(() => raw(diamond, { n: 2 })).toThrow(/no edge/);
  });

  it('keeps each doorway on its edge through a half turn, a quarter turn, a move and 15° steps', () => {
    const r = freeRoom('r', oct, { n: 2, 1: 3, 5: 1.5 });
    const turned = turnBrush(r);
    expect(doorways(turned)).toEqual(doorways(r).map((d) => ({ ...d, x: -d.x, z: -d.z })).sort((p, q) => p.x - q.x || p.z - q.z));
    expect(turnBrush(turned)).toEqual(r);
    expect(brushesTwin(r, turned)).toBe(true);
    const s = new MapEditorSession(field([0, 4], r));
    s.rotateBrush('r');
    // A quarter clockwise as drawn about (5, 6): (dx, dz) to (-dz, dx).
    expect(doorways(enclosure(s.source, 'r'))).toEqual(doorways(r).map((d) => ({ ...d, x: 5 - (d.z - 6), z: 6 + (d.x - 5) })).sort((p, q) => p.x - q.x || p.z - q.z));
    s.rotateBrush('r');
    s.rotateBrush('r');
    s.rotateBrush('r');
    expect(enclosure(s.source, 'r')).toEqual(parseMapSource(field([0, 4], r)).brushes[1]);
    s.turnFree('r', 15);
    const by15 = enclosure(s.source, 'r');
    expect(Object.keys(by15.doors).every((k) => /^\d+$/.test(k))).toBe(true);
    expect(Object.values(by15.doors).sort()).toEqual([1.5, 2, 3]);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
  });

  it('keeps a doorway on its edge when a corner is dragged, off the axes and renumbered', () => {
    const r = freeRoom('r', oct, { s: 2, 1: 3 });
    // Corner 0 (3, 0) to (3, 1): the south edge turns slanted, and the outline now starts from (7, 0).
    const moved = withOutline(r, r.outline!.map((p, k) => (k === 0 ? { x: 3, z: 1 } : p)));
    expect(moved.outline![0]).toEqual({ x: 7, z: 0 });
    expect(doorways(moved)).toEqual([
      { x: 5, z: 0.5, width: 2 },
      { x: 8.5, z: 1.5, width: 3 },
    ]);
    expect(moved.doors).toEqual({ 0: 3, 7: 2 });
  });
});

describe('a free Enclosure as compiled', () => {
  const oct = octagon(0, 0, 10, 10, 3);

  it('lays its outline as its floor and its roof, and stands a Wall on each edge', () => {
    const d = compileDraft(field([0, 4], freeRoom('r', oct, { e: 2, 1: 3 })), battle);
    expect(d.warnings).toEqual([]);
    expect(areaAt(d, 'r', 0)).toBeCloseTo(82, 6);
    expect(areaAt(d, 'r', 4)).toBeCloseTo(82, 6);
    expect(d.map.walk.filter((w) => w.roof).every((w) => w.points[0]!.y === 4)).toBe(true);
    // The ground around it, and none of it under its floor.
    expect(areaAt(d, 'ground', 0)).toBeCloseTo(200 * 200 - 82, 6);
    // Six whole sides, and two of three pieces: jambs from under the floor, a lintel over the doorway.
    const walls = sidesOf(d, 'r');
    expect(walls).toHaveLength(12);
    expect(walls.filter((w) => w.bottom === 3)).toHaveLength(2);
    const solid = walls.filter((w) => w.bottom === -1).reduce((t, w) => t + Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z), 0);
    expect(solid).toBeCloseTo(4 * 4 + 4 * 3 * Math.SQRT2 - 5, 6);
  });

  it('cuts nothing at other heights: a floor under it at another level stays', () => {
    const d = compileDraft(field([0, 4, 8], { ...freeRoom('r', oct, { e: 2 }), y: 4 }), battle);
    expect(areaAt(d, 'ground', 0)).toBeCloseTo(200 * 200, 6);
    expect(areaAt(d, 'r', 4)).toBeCloseTo(82, 6);
    expect(areaAt(d, 'r', 8)).toBeCloseTo(82, 6);
  });

  it('given a rect’s four corners, stands and draws the rect’s Walls', () => {
    const rect = { x0: -5, z0: -5, x1: 5, z1: 7 };
    const doors = { n: 2, e: 12 };
    // A Passage at the east side, as wide as it, and one at the north doorway.
    const ways: Brush[] = [
      { kind: 'enclosure', id: 'east', rect: { x0: 5, z0: -5, x1: 12, z1: 7 }, y: 0, doors: { w: 12 } },
      { kind: 'enclosure', id: 'north', rect: { x0: -1, z0: 7, x1: 1, z1: 14 }, y: 0, doors: { s: 2 } },
    ];
    const asRect = field([0, 4], { kind: 'enclosure', id: 'r', rect, y: 0, doors }, ...ways);
    const asOutline = field([0, 4], freeRoom('r', [{ x: -5, z: -5 }, { x: 5, z: -5 }, { x: 5, z: 7 }, { x: -5, z: 7 }], doors), ...ways);
    const [a, b] = [compileDraft(asRect, battle), compileDraft(asOutline, battle)];
    expect(sidesOf(b, 'r')).toEqual(sidesOf(a, 'r'));
    expect(b.map.walls.filter((w) => /_[nesw]d/.test(w.id))).toEqual(a.map.walls.filter((w) => /_[nesw]d/.test(w.id)));
    const wallsDrawn = (s: MapSource, d: DraftMap) => {
      const m = mapModel(s, d).children.find((o) => o.name === 'Map_Stone' || o instanceof THREE.Mesh)!;
      return new THREE.Box3().setFromObject(m);
    };
    expect(wallsDrawn(asOutline, b)).toEqual(wallsDrawn(asRect, a));
    const solids = (s: MapSource, d: DraftMap) => {
      const p = cameraSolidsOf(mapModel(s, d))!;
      // Upright faces only (the floors may be pieced differently), each as its corners.
      const out: string[] = [];
      for (let i = 0; i < p.length; i += 9) {
        const v = [...p.slice(i, i + 9)].map((n) => (Math.round(n * 1e3) / 1e3 + 0).toFixed(3));
        const flat = v[1] === v[4] && v[4] === v[7];
        if (!flat) out.push([v.slice(0, 3).join(), v.slice(3, 6).join(), v.slice(6, 9).join()].sort().join(' '));
      }
      return [...new Set(out)].sort();
    };
    expect(solids(asOutline, b)).toEqual(solids(asRect, a));
  });

  it('shares one Wall with a rect Passage at an axis edge, opened from either side', () => {
    for (const [mine, theirs] of [[{ e: 3 }, {}], [{}, { w: 3 }]] as [Doors, Doors][]) {
      const d = compileDraft(field([0, 4], freeRoom('r', oct, mine), { kind: 'enclosure', id: 'way', rect: { x0: 10, z0: 3.5, x1: 16, z1: 6.5 }, y: 0, doors: theirs }), battle);
      expect(d.warnings).toEqual([]);
      const line = d.map.walls.filter((w) => w.a.x === 10 && w.b.x === 10 && w.bottom < 0 && /d\d+$/.test(w.id)).map((w) => [w.a.z, w.b.z]);
      expect(line).toEqual([[3, 3.5], [6.5, 7]]);
    }
  });

  it('shares one Wall along a slanted edge with another octagon, a doorway in either opening it', () => {
    // `b` meets `a` along the whole of a's north-east edge, (10, 7) to (7, 10).
    const b = freeRoom('b', octagon(7, 7, 17, 17, 3), {});
    const d = compileDraft(field([0, 4], freeRoom('a', oct, {}), { ...b, doors: { [enclosureEdges(b).find((e) => e.a.x === 7 && e.a.z === 10)!.key]: 2 } }), battle);
    expect(d.warnings).toEqual([]);
    const on = d.map.walls.filter((w) => Math.abs(w.a.x + w.a.z - 17) < 1e-9 && Math.abs(w.b.x + w.b.z - 17) < 1e-9 && /d\d+$/.test(w.id));
    expect(on.every((w) => w.id.startsWith('WALL_a_f'))).toBe(true);
    expect(on.map((w) => w.bottom)).toEqual([-1, 3, -1]);
  });

  it('refuses two 16-sided rooms on one slanted edge on open ground, not with nothing to stand on beside them', () => {
    const c = ring(0, 0, 10, 16);
    // The one across its first slanted edge north of east: its half turn about that edge's middle.
    const e = enclosureEdges(freeRoom('a', c, {})).find((v) => v.a.x === 10 && v.a.z < 0) as { b: GroundPoint };
    const k = enclosureEdges(freeRoom('a', c, {})).find((v) => v.a.x === e.b.x && v.a.z === e.b.z)!;
    const other = c.map((p) => ({ x: k.a.x + k.b.x - p.x, z: k.a.z + k.b.z - p.z }));
    const pair = [freeRoom('a', c, {}), freeRoom('b', other, {})];
    expect(() => compileDraft(field([0, 4], ...pair), battle)).toThrow(MapCompileError);
    expect(() => compileDraft(field([-10, 0, 4], { kind: 'hole', id: 'none', rect: { x0: -50, z0: -50, x1: 50, z1: 50 }, y: 0 }, { kind: 'hazard', id: 'abyss', rect: { x0: -50, z0: -50, x1: 50, z1: 50 }, y: -10, hazard: 'abyss' }, ...pair), battle)).not.toThrow();
  });

  it('refuses a Passage that stops a sixteenth of a metre short of a doorway', () => {
    const short = octagon(0, 0, 10, 10, 3).map((p) => (p.x === 10 ? { ...p, x: 9.9375 } : p));
    const way: Brush = { kind: 'enclosure', id: 'way', rect: { x0: 10, z0: 3.5, x1: 16, z1: 6.5 }, y: 0, doors: { w: 3 } };
    expect(() => compileDraft(field([0, 4], freeRoom('r', short, { e: 3 }), way), battle)).toThrow(/r's doorway at \(9.94, 5\) stops 0.063 m off way's side/);
  });

  it('takes no room on another storey over a doorway for the one it opens on', () => {
    // The Hall is 8 m high, its doorway open to 3 m; the Passage it opens on lies on its line.
    const hall: Brush = { ...freeRoom('r', oct, { e: 3 }), top: 8 };
    const way: Brush = { kind: 'enclosure', id: 'way', rect: { x0: 10, z0: 3.5, x1: 16, z1: 6.5 }, y: 0, doors: { w: 3 } };
    const over = (y: number): Brush => ({ kind: 'enclosure', id: 'over', rect: { x0: 10.5, z0: 3.5, x1: 16, z1: 6.5 }, y, doors: {} });
    expect(() => compileDraft(field([0, 4, 8], hall, way, over(4)), battle)).not.toThrow();
    // Nothing on the line: still only a room at the doorway's own height counts.
    expect(() => compileDraft(field([0, 4, 8], hall, over(4)), battle)).not.toThrow();
    expect(() => compileDraft(field([0, 4, 8], hall, over(0)), battle)).toThrow(/r's doorway at \(10, 5\) stops 0.5 m off over's side/);
  });

  it('stands its roof’s face the whole way along a free Ramp beside a slanted side, and none along one inside it', () => {
    const r: Brush = { ...freeRoom('r', octagon(0, 0, 20, 20, 8), { 1: 3 }), top: 4 };
    // Up 2 m along the south-east side, (12, 0) to (20, 8): outside it, in the corner of its bounds; then inside.
    const outside = freeRamp('up', 0, 2, [{ x: 13, z: 1 }, { x: 19, z: 7 }], [{ x: 15, z: -1 }, { x: 21, z: 5 }]);
    const within = freeRamp('up', 0, 2, [{ x: 11, z: 3 }, { x: 17, z: 9 }], [{ x: 13, z: 1 }, { x: 19, z: 7 }]);
    const faces = (ramp: Brush) => compileDraft(field([0, 2, 4], r, ramp), battle).map.walls.filter((w) => /^WALL_r_f\d+$/.test(w.id));
    const beside = faces(outside);
    expect(beside.map((w) => [w.bottom, w.top])).toEqual([[-1, 4]]);
    expect([beside[0]!.a, beside[0]!.b]).toEqual([{ x: 13, z: 1 }, { x: 19, z: 7 }]);
    expect(faces(within)).toEqual([]);
  });

  it('is the room of a pillar inside its outline, not of one in its bounds beyond a cut corner', () => {
    const r = freeRoom('r', octagon(0, 0, 20, 20, 8), {});
    const levels = [0, 4];
    const inside = freePlatform('in', 4, octagon(8, 8, 11, 11, 1)) as Extract<Brush, { kind: 'platform' }>;
    const beyond = freePlatform('out', 4, octagon(1, 1, 3, 3, 0.5)) as Extract<Brush, { kind: 'platform' }>;
    expect(ceilingRoom([r], levels, inside)?.id).toBe('r');
    expect(ceilingRoom([r], levels, beyond)).toBeUndefined();
    const d = compileDraft(field(levels, r, inside, beyond), battle);
    // The one inside lays no top (the room's roof is over it); the one beyond is a Platform on the ground.
    expect(areaAt(d, 'in', 4)).toBe(0);
    expect(areaAt(d, 'out', 4)).toBeCloseTo(3.5, 6);
    expect(raisedEdges(d, battle)).toEqual([]);
  });

  it('holds a Block to its ceiling, and refuses one laid under it', () => {
    const r = freeRoom('r', oct, {});
    expect(() => compileDraft(field([0, 4], r, { kind: 'block', id: 'b', rect: { x0: 4, z0: 4, x1: 6, z1: 6 }, top: 4 }), battle)).not.toThrow();
    expect(() => compileDraft(field([0, 4], r, { kind: 'block', id: 'b', rect: { x0: 4, z0: 4, x1: 6, z1: 6 }, top: 3 }), battle)).toThrow(/nothing may stand over a Block/);
  });
});

describe('a free Enclosure as drawn', () => {
  /** Rays from inside room `b` to just outside all round it: each stops at the room's own line (within the 2 cm a Passage's Wall stands proud at its mouth), but through a doorway, where none stops. */
  const seal = (s: MapSource, b: EnclosureBrush) => {
    const model = mapModel(s, compileDraft(s, battle));
    const solids = new CameraCollider({ solids: cameraSolidsOf(model)! });
    const misses: string[] = [];
    const edges = enclosureEdges(b);
    const n = edges.length;
    const c = edges.reduce((t, e) => ({ x: t.x + e.a.x / n, z: t.z + e.a.z / n }), { x: 0, z: 0 });
    // Eyes at the middle and near each corner, 1.5 m up.
    const eyes = [c, ...edges.map((e) => ({ x: c.x + (e.a.x - c.x) * 0.8, z: c.z + (e.a.z - c.z) * 0.8 }))];
    const hit = new THREE.Vector3();
    for (const e of edges) {
      const len = Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z);
      const [ux, uz] = [(e.b.x - e.a.x) / len, (e.b.z - e.a.z) / len];
      const half = Math.min(e.door ?? 0, len) / 2;
      for (let t = 0.001; t < len; t += 0.1) {
        const offJamb = Math.abs(t - len / 2) - half;
        if (Math.abs(offJamb) < 0.15) continue;
        const p = { x: e.a.x + ux * t, z: e.a.z + uz * t };
        for (const eye of eyes) {
          const from = new THREE.Vector3(eye.x, 1.5, eye.z);
          const d = Math.hypot(p.x - eye.x, p.z - eye.z);
          const to = new THREE.Vector3(p.x + ((p.x - eye.x) / d) * 0.05, 1.5, p.z + ((p.z - eye.z) / d) * 0.05);
          const h = solids.firstHit(from, to);
          const where = `${b.id} (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`;
          if (offJamb < 0) {
            if (h) misses.push(`${where}: a stub in the doorway`);
            continue;
          }
          if (!h) misses.push(`${where}: open`);
          else {
            hit.copy(from).lerp(to, h.t);
            if (!inEnclosure(b, hit.x, hit.z, 1e-3) || Math.hypot(hit.x - p.x, hit.z - p.z) > 0.025) misses.push(`${where}: stopped ${Math.hypot(hit.x - p.x, hit.z - p.z).toFixed(2)} m short`);
          }
        }
      }
    }
    return misses;
  };

  it('closes every corner, stands no Wall in the room and leaves every doorway open', () => {
    const oct = freeRoom('r', octagon(0, 0, 10, 10, 3), { e: 2, 1: 2 });
    expect(seal(field([0, 4], oct), oct)).toEqual([]);
    const round = freeRoom('r', ring(0, 0, 8, 16), { n: 3, s: 2 });
    expect(seal(field([0, 4], round), round)).toEqual([]);
  });

  it('carries each side on to meet its neighbour outside, so no notch shows at a corner', () => {
    const r = freeRoom('r', octagon(0, 0, 10, 10, 3), { e: 2 });
    const s = field([0, 4], r);
    const solids = new CameraCollider({ solids: cameraSolidsOf(mapModel(s, compileDraft(s, battle)))! });
    for (const p of r.outline!) {
      const d = Math.hypot(p.x - 5, p.z - 5);
      const [ux, uz] = [(p.x - 5) / d, (p.z - 5) / d];
      const h = solids.firstHit(new THREE.Vector3(p.x + ux * 3, 1.5, p.z + uz * 3), new THREE.Vector3(p.x, 1.5, p.z));
      // The Walls are 0.6 m thick: their outer faces meet a little further out than that.
      expect(h && 3 * (1 - h.t)).toBeGreaterThan(0.6);
    }
  });

  it('closes them beside a Passage as wide as the edge it meets', () => {
    const r = freeRoom('r', octagon(0, 0, 10, 10, 3), { e: 4 });
    const way: EnclosureBrush = { kind: 'enclosure', id: 'way', rect: { x0: 10, z0: 3, x1: 18, z1: 7 }, y: 0, doors: { w: 4, e: 2 } };
    const s = field([0, 4], r, way);
    expect(seal(s, r)).toEqual([]);
    expect(seal(s, way)).toEqual([]);
  });
});

/** A room of several pieces (Stage 11c): one floor, one roof and one ring of Walls. */
describe('a room of several pieces (a group)', () => {
  /** Three convex pieces: two trapezia each side of a middle, the middle narrower: rocks at (-3, 3), (3, 3), (3, -3), (-3, -3). */
  const west = [{ x: -10, z: -4 }, { x: -7, z: -7 }, { x: -3, z: -3 }, { x: -3, z: 3 }, { x: -7, z: 7 }, { x: -10, z: 4 }];
  const middle = [{ x: -3, z: -3 }, { x: 3, z: -3 }, { x: 3, z: 3 }, { x: -3, z: 3 }];
  const east = west.map((p) => ({ x: -p.x, z: -p.z }));
  const room = (group: string | undefined, doors: Doors = {}): EnclosureBrush[] =>
    ([['a', west], ['b', middle], ['c', east]] as const).map(([id, o], n) => ({ ...freeRoom(id, o, n === 0 ? doors : {}), ...(group === undefined ? {} : { group }) }));
  const levels = [0, 4];

  it('parses and writes back, and keeps its group through a half turn', () => {
    const s = parseMapSource(field(levels, ...room('cave', { w: 2 })));
    expect(enclosure(s, 'a').group).toBe('cave');
    expect(parseMapSource(JSON.parse(sourceFileText(s)))).toEqual(s);
    expect((turnBrush(enclosure(s, 'a')) as EnclosureBrush).group).toBe('cave');
    expect(() => parseMapSource(field(levels, ...room('a cave')))).toThrow(/group/);
  });

  it('stands no Wall where two pieces meet, and every other as without a group', () => {
    const [d, apart] = [room('cave', { w: 2 }), room(undefined, { w: 2 })].map((r) => compileDraft(field(levels, ...r), battle));
    expect(d!.warnings).toEqual([]);
    const at = (m: DraftMap, line: number) => m.map.walls.filter((w) => w.a.x === line && w.b.x === line);
    expect([at(d!, -3), at(d!, 3)]).toEqual([[], []]);
    expect([at(apart!, -3).length, at(apart!, 3).length]).toEqual([1, 1]);
    const rest = (m: DraftMap) => m.map.walls.filter((w) => !(Math.abs(w.a.x) === 3 && w.a.x === w.b.x)).map(({ a, b, bottom, top }) => JSON.stringify({ a, b, bottom, top })).sort();
    expect(rest(d!)).toEqual(rest(apart!));
    expect(raisedEdges(d!, battle)).toEqual([]);
  });

  it('still stands one along what only one piece has, opens nothing by a doorway on a seam, and is two rooms where the groups differ', () => {
    // The east piece's flat seam is 6 m, a rect beside it 4 m: a metre of Wall each side.
    const beside: EnclosureBrush = { kind: 'enclosure', id: 'd', rect: { x0: 10, z0: -2, x1: 14, z1: 2 }, y: 0, doors: { w: 2 }, group: 'cave' };
    const on = (g: string | undefined) =>
      compileDraft(field(levels, ...room('cave'), { ...beside, ...(g === undefined ? { group: undefined } : { group: g }) } as Brush), battle)
        .map.walls.filter((w) => w.a.x === 10 && w.b.x === 10 && w.bottom < 0 && /d\d+$/.test(w.id))
        .map((w) => [Math.min(w.a.z, w.b.z), Math.max(w.a.z, w.b.z)]);
    expect(on('cave')).toEqual([[-4, -2], [2, 4]]);
    expect(on('other')).toEqual([[-4, -1], [1, 4]]);
    expect(on(undefined)).toEqual(on('other'));
  });

  it('refuses pieces whose floors or ceilings differ', () => {
    const [a, b, c] = room('cave');
    expect(() => compileDraft(field([0, 2, 4, 8], a!, { ...b!, y: 2 }, c!), battle)).toThrow(/pieces of one room \(group cave\) but their floors or ceilings differ/);
    expect(() => compileDraft(field([0, 4, 8], a!, { ...b!, top: 8 }, c!), battle)).toThrow(/floors or ceilings differ/);
  });

  it('is the room of a pillar across a seam, and of a Block, and none of one over a rock', () => {
    const r = room('cave');
    const across = freePlatform('in', 4, octagon(-4, -1, -2, 1, 0.5)) as Extract<Brush, { kind: 'platform' }>;
    const over = freePlatform('out', 4, octagon(-4, 2, -2, 5, 0.5)) as Extract<Brush, { kind: 'platform' }>;
    expect(ceilingRoom(r, levels, across)?.group).toBe('cave');
    expect(ceilingRoom(r, levels, over)).toBeUndefined();
    expect(ceilingRoom(room(undefined), levels, across)).toBeUndefined();
    const d = compileDraft(field(levels, ...r, across), battle);
    expect(areaAt(d, 'in', 4)).toBe(0);
    expect(raisedEdges(d, battle)).toEqual([]);
    expect(() => compileDraft(field(levels, ...r, { kind: 'block', id: 'x', rect: { x0: -4, z0: -1, x1: -2, z1: 1 }, top: 4 }), battle)).not.toThrow();
    expect(() => compileDraft(field(levels, ...room(undefined), { kind: 'block', id: 'x', rect: { x0: -4, z0: -1, x1: -2, z1: 1 }, top: 4 }), battle)).toThrow();
  });

  it('stands no Wall to its roof at a pool, a step or a Ramp that ends on a seam', () => {
    const seams = (d: DraftMap) => d.map.walls.filter((w) => w.a.x === w.b.x && Math.abs(w.a.x) === 3 && w.top > 0.5);
    const r = room('cave');
    const low = [-1, 0, 2, 4];
    const deep = r.map((b) => ({ ...b, top: 4 }));
    expect(seams(compileDraft(field(low, ...deep, ...pool('pool', octagon(-3, -1, -1, 1, 0.5))), battle))).toEqual([]);
    const ramp: Brush = { kind: 'ramp', id: 'up', rect: { x0: -3, z0: -1, x1: 3, z1: 1 }, lo: 0, hi: 2, up: 'e', rails: [] };
    const top: Brush = { kind: 'platform', id: 'top', rect: { x0: 3, z0: -1, x1: 5, z1: 1 }, top: 2 };
    expect(seams(compileDraft(field(low, ...deep, ramp, top), battle)).filter((w) => w.top > 2)).toEqual([]);
    expect(seams(compileDraft(field(low, ...deep, freeRamp('up', 0, 2, [{ x: -3, z: 1 }, { x: 3, z: 1 }], [{ x: -3, z: -1 }, { x: 3, z: -1 }]), top), battle)).filter((w) => w.top > 2)).toEqual([]);
  });

  it('is drawn closed: from every piece no gap in the ring of Walls, no slab in the room, at a rock as at a nook', () => {
    const r = room('cave', { w: 2 });
    const s = field(levels, ...r);
    const solids = new CameraCollider({ solids: cameraSolidsOf(mapModel(s, compileDraft(s, battle)))! });
    const inRoomAt = (x: number, z: number, slack: number) => r.some((b) => inEnclosure(b, x, z, slack));
    const wrong: string[] = [];
    // From points in each piece, all round: the first thing met is a Wall at the room's own line, seen across the seams.
    for (const eye of [{ x: -7, z: 0 }, { x: -7, z: 5 }, { x: 0, z: 0 }, { x: 2.5, z: 2.5 }, { x: 7, z: -5 }, { x: 9, z: 0 }])
      for (let n = 0; n < 720; n++) {
        const a = (n * Math.PI) / 360 + 0.001;
        const [dx, dz] = [Math.sin(a), Math.cos(a)];
        let out = 0;
        while (inRoomAt(eye.x + dx * out, eye.z + dz * out, 1e-9)) out += 0.005;
        const [px, pz] = [eye.x + dx * out, eye.z + dz * out];
        const doorway = Math.abs(px + 10) < 0.02 && Math.abs(pz) < 1.1;
        const h = solids.firstHit(new THREE.Vector3(eye.x, 1.5, eye.z), new THREE.Vector3(eye.x + dx * 40, 1.5, eye.z + dz * 40));
        // Nor a ray that grazes a rock's corner.
        const grazes = middle.some((c) => Math.abs((c.x - eye.x) * dz - (c.z - eye.z) * dx) < 0.02 && (c.x - eye.x) * dx + (c.z - eye.z) * dz > 0);
        if (doorway || grazes) continue;
        if (!h || Math.abs(h.t * 40 - out) > 0.03) wrong.push(`${eye.x},${eye.z} at ${n / 2} degrees: ${h ? (h.t * 40).toFixed(2) : 'open'}, the room ends at ${out.toFixed(2)}`);
      }
    expect(wrong).toEqual([]);
    // Nor an upright face on a seam, over the ceiling: its edge would show as a line across it.
    const t = cameraSolidsOf(mapModel(s, compileDraft(s, battle)))!;
    for (let i = 0; i < t.length; i += 9) expect([t[i]!, t[i + 3]!, t[i + 6]!].every((x, _, xs) => Math.abs(Math.abs(x) - 3) < 1e-6 && x === xs[0]) && [t[i + 2]!, t[i + 5]!, t[i + 8]!].every((z) => Math.abs(z) < 3 + 1e-6)).toBe(false);
    // Seen from outside, each nook's corner is closed out past the Walls' thickness.
    for (const p of [...west.slice(0, 2), ...west.slice(4), ...east.slice(0, 2), ...east.slice(4)]) {
      const d = Math.hypot(p.x, p.z);
      const h = solids.firstHit(new THREE.Vector3(p.x + (p.x / d) * 3, 1.5, p.z + (p.z / d) * 3), new THREE.Vector3(p.x, 1.5, p.z));
      expect(h && 3 * (1 - h.t), `${p.x},${p.z}`).toBeGreaterThan(0.55);
    }
  });
});

describe('Stage 9’s test map', () => {
  const testMap = () => {
    const source = freeEnclosuresSource();
    const checks = checkMap(source, tuning);
    const d = checks.draft!;
    const { start, targets } = mapTargets(d.map, d.arena);
    const all = [...targets, { label: 'behind the pillar', x: -41, z: -4, y: 0 }, { label: 'beside the pool', x: -26, z: 4, y: 0 }, { label: 'in the octagon by its slanted doorway', x: 5, z: -7, y: 0 }, { label: 'outside the slanted doorway', x: 8, z: -10, y: 0 }];
    return { source, checks, d, start, all };
  };

  it('compiles with no warning, passes the checks, and the navmesh routes every target', () => {
    const { checks, d, start, all } = testMap();
    // But for the pool's own drop, as any 1 m lava pool's.
    expect(checks.issues.filter((i) => i.severity !== 'note' && i.kind !== 'deadly')).toEqual([]);
    expect(d.warnings).toEqual([]);
    expect(raisedEdges(d, battle)).toEqual([]);
    expect(navIssues(d.arena, tuning, probeRoutes(d.arena, tuning, start, all))).toEqual([]);
  });

  it('Walk the AI goes to every room, and from the round room through both Passages to the Hall', () => {
    const { d, start, all } = testMap();
    expect(walkIssues(walkAll(tuning, d.arena, start, all))).toEqual([]);
    const from = all.find((t) => t.label === 'Objective A')!;
    expect(walkIssues(walkAll(tuning, d.arena, from, all.filter((t) => t.label === 'Objective B' || t.label === 'Objective C')))).toEqual([]);
  });

  it('the camera clips into nothing deeper than 0.1 m along those routes', () => {
    const { source, d, all } = testMap();
    const at = (l: string) => all.find((t) => t.label === l)!;
    const report = cameraCheck(tuning, source, d, at('Objective A'), [at('Objective B'), at('Objective C'), at('beside the pool')]);
    expect(report.clips.filter((c) => c.depth > 0.1)).toEqual([]);
  });
});

describe('a room from the Shape tools', () => {
  it('is laid with a doorway in each side along the axes, a level added over the top one, and undone in one step', () => {
    const s = new MapEditorSession(blankSource());
    const r = s.addOutline('enclosure', ring(0, 0, 8, 16)) as EnclosureBrush;
    expect(isFree(r)).toBe(true);
    expect(r.rect).toEqual({ x0: -8, z0: -8, x1: 8, z1: 8 });
    expect(r.doors).toEqual({ n: 2, e: 2, s: 2, w: 2 });
    expect(s.source.levels).toHaveLength(2);
    expect(() => compileDraft(s.source, battle)).not.toThrow();
    s.undo();
    expect(s.source.brushes).toHaveLength(1);
  });
});
