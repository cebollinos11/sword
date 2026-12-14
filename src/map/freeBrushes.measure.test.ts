import { it } from 'vitest';
import { loadTuningData, type ArenaGeometry, type BattleMapTuning, type TuningData, type WalkSurface, type WallSegment } from '../tuning';
import { navMesh } from '../sim/nav';
import { walkCheck } from '../sim/levels';
import { battlefieldOf } from '../sim/battlefield';
import { distanceTo, destinationFields } from '../sim/destinations';
import { delverBattle, delverFloor } from '../sim/delver';
import { navIssues, probeRoutes, type NavTarget } from '../mapEditor/navProbe';
import { area2, ccw, cutAll, cutAllRadial, joinAll, width, type Pt } from './pieces';
import { nextId, rect, ring, roundHall, surface, wallsOn, type RoundHall } from './freeShapes.testdata';

/**
 * Free Brushes, Stage 0 (docs/plans/free-brushes.md): the cut (`pieces.ts`) on a round lava pool and a 12-sided Hall, the navmesh's build
 * with a round Hall and a curved Ramp added to a generated Floor, and the Crowd's fields along diagonal paths. Skipped in the normal suite; run
 *   MEASURE_FREE=1 npx vitest run src/map/freeBrushes.measure.test.ts --silent=false
 */
const tuning = loadTuningData();
const lv = tuning.battle.levels;
const fmt = (n: number, d = 1) => n.toFixed(d);
const ms = (f: () => void, n = 3): number => {
  const ts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    f();
    ts.push(performance.now() - t0);
  }
  return ts.sort((a, b) => a - b)[Math.floor(n / 2)]!;
};
const edgeCount = (a: ArenaGeometry) => a.walk.reduce((n, w) => n + w.points.length, 0);
const arenaOf = (walk: WalkSurface[], walls: WallSegment[], name = 'spike'): ArenaGeometry => ({ name, walk, walls, spawns: [], jumpLinks: 'shortcuts' });
const withArena = (a: ArenaGeometry): TuningData => ({ ...tuning, arenas: { ...tuning.arenas, [a.name]: a } });

/** The probe's issues (errors and warnings) going from `start` to every target and back. */
function probe(a: ArenaGeometry, start: NavTarget, targets: NavTarget[]): string[] {
  const t = withArena(a);
  const p = probeRoutes(a, t, start, targets);
  return navIssues(a, t, p).filter((i) => i.severity !== 'note').map((i) => i.message);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The cut: a lava pool in a rect Hall floor.

interface CutCount {
  readonly label: string;
  readonly cut: number;
  readonly joined: number;
  readonly slivers: number;
  readonly thinnest: number;
  readonly walk: string | null;
  readonly nav: string[];
}

/** A Hall floor of `floor` rects at 0 with a pool `pool` cut out of it (a Hole), lava 1 m down under it, Walls round the Hall. */
function lavaPool(label: string, floor: Pt[][], pool: Pt[], radial = false): CutCount {
  const cut = radial ? cutAllRadial(floor, pool) : cutAll(floor, pool);
  const joined = joinAll(cut);
  const walk = [...joined.map((p) => surface(p, 0)), surface(pool, -1, { lava: true })];
  const hull = rect(-12, -10, 12, 10);
  const a = arenaOf(walk, wallsOn(hull, -1, 5));
  const at = (x: number, z: number): NavTarget => ({ label: `(${x}, ${z})`, x, z, y: 0 });
  const thinnest = Math.min(...joined.map(width));
  const totalArea = joined.reduce((s, p) => s + area2(p) / 2, 0) + area2(pool) / 2;
  if (Math.abs(totalArea - 24 * 20) > 1e-6) throw new Error(`${label}: the pieces and the pool cover ${totalArea} m², not 480`);
  return {
    label,
    cut: cut.length,
    joined: joined.length,
    slivers: joined.filter((p) => width(p) < 0.25).length,
    thinnest,
    walk: walkCheck(a, lv),
    nav: probe(a, at(-11, -9), [at(11, 9), at(11, -9), at(-11, 9), at(0, 9), at(0, -9), at(-11, 0), at(11, 0)]),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The Crowd's fields along a diagonal path.

/**
 * A straight path `w` m wide and 30 m long at `deg` degrees off the x axis, starting at (ox, oz), Walls along both sides and ends, its
 * first 2 m a step (0.25 m) up so the map has two levels (the fields of a map of one level ignore Walls). Whether the field from its
 * far end reaches its near end, and how many of its 2 m dots it holds.
 */
function diagonal(deg: number, w: number, ox: number, oz: number): { joined: boolean; dots: number; walk: string | null } {
  const a = (deg * Math.PI) / 180;
  const d = { x: Math.cos(a), z: Math.sin(a) };
  const n = { x: -d.z, z: d.x };
  const P = (u: number, v: number): Pt => ({ x: ox + d.x * u + n.x * v, z: oz + d.z * u + n.z * v });
  const L = 30;
  const step = ccw([P(0, -w / 2), P(2, -w / 2), P(2, w / 2), P(0, w / 2)]);
  const main = ccw([P(2, -w / 2), P(L, -w / 2), P(L, w / 2), P(2, w / 2)]);
  const walk = [surface(step, 0.25), surface(main, 0)];
  const outline = ccw([P(0, -w / 2), P(L, -w / 2), P(L, w / 2), P(0, w / 2)]);
  const walls = wallsOn(outline, -1, 4);
  const name = `diag${nextId()}`;
  const near = P(1, 0);
  const far = P(L - 1, 0);
  const map: BattleMapTuning = {
    name,
    walk,
    walls,
    blocks: [],
    objectives: [],
    bases: [near, far],
    front: 0,
    armySize: { standard: 10, max: 10 },
  };
  const battle = delverBattle(tuning, map);
  const field = battlefieldOf(battle, `battle:${name}`)!;
  if (!field.layered) throw new Error('the path is not layered');
  const f = destinationFields(battle, field);
  const L2 = f.levels!;
  // The path's dots by how far along it they stand: the field from the farthest must reach the nearest.
  const along = (k: number) => {
    const c = L2.cell[k]!;
    const x = ((c % f.side) - (f.side - 1) / 2) * f.cell;
    const z = (Math.floor(c / f.side) - (f.side - 1) / 2) * f.cell;
    return { x, z, u: (x - ox) * d.x + (z - oz) * d.z };
  };
  const nodes = Array.from({ length: L2.cell.length }, (_, k) => k);
  const dots = nodes.length;
  if (dots === 0) return { joined: false, dots, walk: walkCheck(field.arena, lv) };
  const first = nodes.reduce((m, k) => (along(k).u < along(m).u ? k : m));
  const last = nodes.reduce((m, k) => (along(k).u > along(m).u ? k : m));
  const end = along(last);
  const dist = distanceTo(f, end.x, end.z, L2.surface[last]!);
  const joined = dist[first]! >= 0 && along(last).u - along(first).u > L - 4;
  return { joined, dots, walk: walkCheck(field.arena, lv) };
}

it.skipIf(!process.env.MEASURE_FREE)('measure the cut', () => {
  const out: string[] = ['### The cut', '', '| Case | Pieces cut | After joining | Slivers (< 0.25 m) | Thinnest | walkCheck | navProbe |', '|---|---|---|---|---|---|---|'];
  const one = [rect(-12, -10, 12, 10)];
  // The raster's merge of a Hall floor that something else split: three strips.
  const strips = [rect(-12, -10, -2, 10), rect(-2, -10, 4, 10), rect(4, -10, 12, 10)];
  const grid = [rect(-12, -10, 0, 0), rect(0, -10, 12, 0), rect(-12, 0, 0, 10), rect(0, 0, 12, 10)];
  const cases: [string, Pt[][], Pt[]][] = [
    ['8-sided pool r 4, one floor rect', one, ring(8, 4, 1, 0.5, 22.5)],
    ['12-sided pool r 4, one floor rect', one, ring(12, 4, 1, 0.5, 15)],
    ['12-sided pool r 4, floor in 3 strips', strips, ring(12, 4, 1, 0.5, 15)],
    ['12-sided pool r 4, floor in 4 quarters (pool on the cross)', grid, ring(12, 4, 0, 0, 15)],
    ['12-sided pool r 4, 1/16 m off a strip edge', strips, ring(12, 4, -2 + 4 + 1 / 16, 0, 0)],
    ['16-sided pool r 5, floor in 3 strips', strips, ring(16, 5, 0.5, 0.25, 0)],
  ];
  for (const [label, floor, pool] of cases)
    for (const radial of [false, true]) {
      const c = lavaPool(label, floor, pool, radial);
      out.push(`| ${label}, ${radial ? 'radial' : 'fan'} | ${c.cut} | ${c.joined} | ${c.slivers} | ${fmt(c.thinnest, 3)} m | ${c.walk ?? 'ok'} | ${c.nav.length ? c.nav.join('; ') : 'ok'} |`);
    }

  // A 12-sided Hall (axis-aligned sides at 0°, 90°, ...) with a 3 m rect Passage at its +x side's doorway, a room beyond, a step up in it.
  const hall = ring(12, 10, 0, 0, 15);
  const ex = hall[0]!.x;
  const passage = rect(ex, -1.5, ex + 8, 1.5);
  const room = rect(ex + 8, -4, ex + 14, 4);
  const roomFloor = rect(ex + 8, -4, ex + 10, 4);
  const doorEdge = hall.findIndex((p, k) => p.x === ex && hall[(k + 1) % 12]!.x === ex);
  const walls = [
    ...wallsOn(hall, -1, 5, (k) => k === doorEdge),
    { id: 'door_s', a: hall[doorEdge]!, b: { x: ex, z: -1.5 }, bottom: -1, top: 5 },
    { id: 'door_n', a: { x: ex, z: 1.5 }, b: hall[(doorEdge + 1) % 12]!, bottom: -1, top: 5 },
    { id: 'pass_s', a: { x: ex, z: -1.5 }, b: { x: ex + 8, z: -1.5 }, bottom: -1, top: 5 },
    { id: 'pass_n', a: { x: ex + 8, z: 1.5 }, b: { x: ex, z: 1.5 }, bottom: -1, top: 5 },
    ...wallsOn(room, -1, 5, (k) => k === 3),
    { id: 'room_w_s', a: { x: ex + 8, z: -4 }, b: { x: ex + 8, z: -1.5 }, bottom: -1, top: 5 },
    { id: 'room_w_n', a: { x: ex + 8, z: 1.5 }, b: { x: ex + 8, z: 4 }, bottom: -1, top: 5 },
  ];
  const a = arenaOf([surface(hall, 0), surface(passage, 0), surface(roomFloor, 0), surface(rect(ex + 10, -4, ex + 14, 4), 0.25)], walls);
  const t = (label: string, x: number, z: number, y = 0): NavTarget => ({ label, x, z, y });
  const nav = probe(a, t('hall centre', 0, 0), [t('passage', ex + 4, 0), t('room', ex + 12, 0, 0.25), t('hall far side', -8, 0), t('hall north', 0, 8)]);
  out.push(`| 12-sided Hall + 3 m rect Passage at a doorway | 1 + 3 (no cut) | 4 | 0 | – | ${walkCheck(a, lv) ?? 'ok'} | ${nav.length ? nav.join('; ') : 'ok'} |`);
  console.log(out.join('\n'));
});

it.skipIf(!process.env.MEASURE_FREE)('measure the round Hall alone', () => {
  const out = ['### Round Halls (standalone)', '', '| Hall | Floor pieces cut | joined | slivers | Walk Surfaces | Walls | walkCheck | navProbe |', '|---|---|---|---|---|---|---|---|'];
  for (const [sides, slices, sweep, way] of [
    [16, 12, 270, 'fan'],
    [16, 12, 270, 'radial'],
    [16, 12, 270, 'hull'],
    [24, 32, 315, 'fan'],
    [24, 32, 315, 'radial'],
    [24, 32, 315, 'hull'],
  ] as const) {
    const h = roundHall(sides, slices, sweep, 0, 0, way);
    const a = arenaOf(h.walk, h.walls);
    const t = (label: string, x: number, z: number, y = 0): NavTarget => ({ label, x, z, y });
    const nav = probe(a, t('edge', -10, 0), [t('pillar top', 0, 0, slices * 0.125), t('landing', 4.5 * Math.cos(((sweep + 10) * Math.PI) / 180), 4.5 * Math.sin(((sweep + 10) * Math.PI) / 180), slices * 0.125), t('east', 10, 0), t('north', 0, 10), t('south', 0, -10), t('foot', 4.5, -1)]);
    out.push(`| ${sides} sides, ${slices}-slice Ramp over ${sweep}°, ${way} | ${h.floorCut} | ${h.floorJoined} | ${h.slivers} | ${a.walk.length} | ${a.walls.length} | ${walkCheck(a, lv) ?? 'ok'} | ${nav.length ? nav.join('; ') : 'ok'} |`);
  }
  console.log(out.join('\n'));
});

it.skipIf(!process.env.MEASURE_FREE)('measure the navmesh build', () => {
  const out = [
    '### Navmesh build',
    '',
    '| Floor | Walk Surfaces | Edges | Walls | navMesh (ms) | no jump Links (ms) | + 16-sided Hall, 12-slice Ramp | + 24-sided Hall, 32-slice Ramp | + four 24/32 Halls |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const [seed, floor] of [
    [1, 1],
    [5, 5],
    [9, 9],
    [3, 9],
  ] as const) {
    const f = delverFloor(tuning, seed, floor);
    const base = f.field.arena;
    const t = { ...tuning, battle: f.battle };
    const xs = base.walk.flatMap((w) => w.points.map((p) => p.x));
    const x0 = Math.max(...xs) + 20;
    const build = (a: ArenaGeometry) => ms(() => navMesh({ ...a }, t));
    const plus = (halls: RoundHall[]): ArenaGeometry => ({ ...base, walk: [...base.walk, ...halls.flatMap((h) => h.walk)], walls: [...base.walls, ...halls.flatMap((h) => h.walls)] });
    const small = plus([roundHall(16, 12, 270, x0, 0)]);
    const big = plus([roundHall(24, 32, 315, x0, 0)]);
    const four = plus([0, 1, 2, 3].map((k) => roundHall(24, 32, 315, x0 + 30 * k, 0)));
    const cell = (a: ArenaGeometry) => `${fmt(build(a))} ms, ${fmt(build({ ...a, jumpLinks: false }))} ms without jumps (${a.walk.length} / ${edgeCount(a)} / ${a.walls.length})`;
    out.push(`| seed ${seed}, Floor ${floor} | ${base.walk.length} | ${edgeCount(base)} | ${base.walls.length} | ${fmt(build(base))} | ${fmt(build({ ...base, jumpLinks: false }))} | ${cell(small)} | ${cell(big)} | ${cell(four)} |`);
  }
  out.push('', 'Each added cell: navMesh ms, and without jump Links (Walk Surfaces / edges / Walls). The Halls stand apart from the Floor, so they add their edges to every pairing but no Links to it.');
  console.log(out.join('\n'));
}, 600_000);

it.skipIf(!process.env.MEASURE_FREE)('measure the fields on diagonals', () => {
  const widths = [2, 2.4, 2.5, 2.6, 2.7, 2.75, 2.8, 2.83, 2.9, 3, 3.5];
  const angles = [0, 15, 30, 45];
  // Offsets of the path against the 2 m grid: 8 places in a cell.
  const offsets = Array.from({ length: 32 }, (_, k) => [(0.0625 * k + 0.03) % 2, (0.37 * k + 0.05) % 2] as const);
  const out = ['### Fields on diagonal paths (2 m cell)', '', `Joined end to end, of ${offsets.length} offsets of the path against the grid (walkCheck passes on every one).`, '', `| Width | ${angles.map((a) => `${a}°`).join(' | ')} |`, `|---|${angles.map(() => '---').join('|')}|`];
  for (const w of widths) {
    const row = angles.map((deg) => {
      let ok = 0;
      for (const [ox, oz] of offsets) {
        const r = diagonal(deg, w, ox, oz);
        if (r.walk) throw new Error(`walkCheck refused ${deg}° ${w} m: ${r.walk}`);
        if (r.joined) ok++;
      }
      return `${ok}/${offsets.length}`;
    });
    out.push(`| ${w} m | ${row.join(' | ')} |`);
  }
  console.log(out.join('\n'));
}, 600_000);
