/**
 * The Floor plan's geometry (docs/plans/delver.md): the pure cuts the planner makes from rects and routes, with no picks and no state.
 * A set piece's frame and its Uphill, Spiral and drawn-room geometry, a Passage's pieces from its route, a Hall's floor seen from above,
 * and the walking distances the kinds and patrols are chosen by. `plan.ts` re-exports the public ones.
 */
import { edgeSide, isFree, isFreeRamp, shiftBrush, type Brush, type GroundPoint, type Rect, type Side } from '../../map/source';
import { framedRoom, type DrawnRoom } from '../../tuning/delverRooms';
import { doorSpan, LAVA_DEPTH, LEDGE_WIDE, LEVEL_RISE, MAX_SLOPE, SPIRAL_FOOT, SPIRAL_HALF, UPHILL_FOOT, UPHILL_TOP } from './dims';
import { DIRS, opposite, SIDES } from './lattice';
import type { DelverRoom, DelverStep, DelverTier, PassagePiece, PassageShape } from './plan';

/**
 * A set piece's frame (Stage 7f): its geometry is written for base wall s with the turn counter-clockwise (the walls in turn s, e, n, w), in a frame
 * whose rects are the world's mirrored (x negated, for `turn` 1) and then turned a quarter counter-clockwise `k` times (base e 1, n 2, w 3). Negating and
 * swapping keep whole and odd metres, so a rect cut in the frame is the rect the world would cut.
 */
interface Frame {
  /** The Hall's rect in the frame. */
  readonly r: Rect;
  /** A frame rect, and a frame side, in the world. */
  rect(q: Rect): Rect;
  side(d: Side): Side;
}
function frameOf(world: Rect, base: number, turn: 0 | 1): Frame {
  // The quarter turns from s to `base` counter-clockwise: s 0, e 1, n 2, w 3.
  const k = [2, 1, 0, 3][base]!;
  const ccw = (q: Rect): Rect => ({ x0: -q.z1, z0: q.x0, x1: -q.z0, z1: q.x1 });
  const cw = (q: Rect): Rect => ({ x0: q.z0, z0: -q.x1, x1: q.z1, z1: -q.x0 });
  const mirror = (q: Rect): Rect => ({ x0: -q.x1, z0: q.z0, x1: -q.x0, z1: q.z1 });
  let r = world;
  for (let i = 0; i < k; i++) r = cw(r);
  if (turn === 1) r = mirror(r);
  // Sides as indices n 0, e 1, s 2, w 3: a counter-clockwise quarter turn takes n to w (d + 3), a mirror swaps e and w.
  return {
    r,
    rect: (q) => {
      let o = turn === 1 ? mirror(q) : q;
      for (let i = 0; i < k; i++) o = ccw(o);
      return o;
    },
    side: (d) => {
      let i = SIDES.indexOf(d);
      if (turn === 1 && i % 2 === 1) i = opposite(i);
      return SIDES[(i + 3 * k) % 4]!;
    },
  };
}

/** A Spiral's four walls in climbing order (Stage 7f): its base wall (the well's door), then each wall in its turn (counter-clockwise seen from above for turn 0). */
export function spiralOrder(base: Side, turn: 0 | 1): Side[] {
  const b = SIDES.indexOf(base);
  return [0, 1, 2, 3].map((j) => SIDES[(b + j * (turn === 0 ? 3 : 1)) % 4]!);
}

/**
 * An Uphill's geometry in Hall rect `world` (Stage 7f) with its high end on side `up` (an index), `rise` levels, its high landing at `y`: the low landing, the
 * Ramp and the high landing, and the high landing's middle (the Hall's centre); null when the Ramp would be steeper than `MAX_SLOPE`.
 */
export function uphillGeometry(world: Rect, up: number, rise: 1 | 2, y: number): { low: Rect; high: Rect; step: DelverStep; cx: number; cz: number } | null {
  const fr = frameOf(world, opposite(up), 0);
  const { x0, z0, x1, z1 } = fr.r;
  if (z1 - UPHILL_TOP - (z0 + UPHILL_FOOT) < (rise * LEVEL_RISE) / MAX_SLOPE) return null;
  const centre = fr.rect({ x0: (x0 + x1) / 2, z0: z1 - UPHILL_TOP / 2, x1: (x0 + x1) / 2, z1: z1 - UPHILL_TOP / 2 });
  return {
    low: fr.rect({ x0, z0, x1, z1: z0 + UPHILL_FOOT }),
    high: fr.rect({ x0, z0: z1 - UPHILL_TOP, x1, z1 }),
    step: { rect: fr.rect({ x0, z0: z0 + UPHILL_FOOT, x1, z1: z1 - UPHILL_TOP }), lo: y - rise * LEVEL_RISE, hi: y, up: SIDES[up]! },
    cx: centre.x0,
    cz: centre.z0,
  };
}

/**
 * A Spiral's ledge in Hall rect `world` (Stage 7f) from base wall `base` (an index) in turn `turn`, its well at `y`: the five landings and the five Ramps in
 * climbing order; null when a half is under `SPIRAL_HALF` or a Ramp would be steeper than `MAX_SLOPE`. Written for base s, turn 0 (the ledge up the east
 * wall, along the north and down the west), then put in the world by `frameOf`.
 */
export function spiralGeometry(world: Rect, base: number, turn: 0 | 1, y: number): { landings: DelverTier[]; steps: DelverStep[] } | null {
  const fr = frameOf(world, base, turn);
  const { x0, z0, x1, z1 } = fr.r;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  if ((x1 - x0) / 2 < SPIRAL_HALF || (z1 - z0) / 2 < SPIRAL_HALF) return null;
  const L = LEDGE_WIDE;
  const [a1, b1] = doorSpan(cz);
  const [a3, b3] = doorSpan(cx);
  const full = LEVEL_RISE / MAX_SLOPE;
  const halfRun = LEVEL_RISE / 2 / MAX_SLOPE;
  if (a1 - (z0 + SPIRAL_FOOT) < full || z1 - L - b1 < halfRun || x1 - L - b3 < halfRun || a3 - (x0 + L) < halfRun) return null;
  const R = LEVEL_RISE;
  const H = LEVEL_RISE / 2;
  const tier = (q: Rect, dy: number): DelverTier => ({ rect: fr.rect(q), level: (y + dy) / LEVEL_RISE, y: y + dy });
  const ramp = (q: Rect, lo: number, hi: number, up: Side): DelverStep => ({ rect: fr.rect(q), lo: y + lo, hi: y + hi, up: fr.side(up) });
  const landings = [
    tier({ x0: x1 - L, z0: a1, x1, z1: b1 }, R),
    tier({ x0: x1 - L, z0: z1 - L, x1, z1 }, R + H),
    tier({ x0: a3, z0: z1 - L, x1: b3, z1 }, 2 * R),
    tier({ x0, z0: z1 - L, x1: x0 + L, z1 }, 2 * R + H),
    tier({ x0, z0: a1, x1: x0 + L, z1: b1 }, 3 * R),
  ];
  const steps = [
    ramp({ x0: x1 - L, z0: z0 + SPIRAL_FOOT, x1, z1: a1 }, 0, R, 'n'),
    ramp({ x0: x1 - L, z0: b1, x1, z1: z1 - L }, R, R + H, 'n'),
    ramp({ x0: b3, z0: z1 - L, x1: x1 - L, z1 }, R + H, 2 * R, 'w'),
    ramp({ x0: x0 + L, z0: z1 - L, x1: a3, z1 }, 2 * R, 2 * R + H, 'w'),
    ramp({ x0, z0: b1, x1: x0 + L, z1: z1 - L }, 2 * R + H, 3 * R, 's'),
  ];
  return { landings, steps };
}

/**
 * A drawn room placed in Hall `id` (Stage 7g): `room` in frame `frame`, moved to `rect`'s centre (the frame's half is the rect's) and up to floor height `y`.
 * Its Brushes keep their order, their ids become `<hall>-<brush id>`, every height is raised by `y` and every Block stands to the Hall's ceiling.
 */
export function roomFeature(id: string, room: DrawnRoom, frame: number, rect: Rect, y: number, depth = LAVA_DEPTH): DelverRoom {
  const fr = framedRoom(room, frame);
  const ox = (rect.x0 + rect.x1) / 2;
  const oz = (rect.z0 + rect.z1) / 2;
  const top = y + room.top;
  const mv = (q: Rect): Rect => ({ x0: q.x0 + ox, z0: q.z0 + oz, x1: q.x1 + ox, z1: q.z1 + oz });
  const brushes: Brush[] = fr.brushes.map((q): Brush => {
    // A room file's lava lies at `LAVA_DEPTH`; on a Floor it lies at the Floor's own depth.
    const b: Brush = q.kind === 'hazard' && q.hazard === 'lava' ? { ...q, y: q.y + LAVA_DEPTH - depth } : q;
    const bid = `${id}-${b.id}`;
    // A free Brush (free Brushes, Stage 5) moved corner by corner, then raised as a rect one is.
    if (isFree(b) || isFreeRamp(b)) {
      const moved = shiftBrush({ ...b, id: bid }, ox, oz);
      switch (moved.kind) {
        case 'platform':
          return { ...moved, top: moved.top + y };
        case 'ramp':
          return { ...moved, lo: moved.lo + y, hi: moved.hi + y };
        case 'hole':
        case 'hazard':
        case 'floor':
        case 'deck':
          return { ...moved, y: moved.y + y };
        default:
          return moved;
      }
    }
    switch (b.kind) {
      case 'platform':
        return { ...b, id: bid, rect: mv(b.rect), top: b.top + y };
      case 'block':
        return { ...b, id: bid, rect: mv(b.rect), top };
      case 'ramp':
        return { ...b, id: bid, rect: mv(b.rect), lo: b.lo + y, hi: b.hi + y };
      case 'rail':
        return { ...shiftBrush(b, ox, oz), id: bid, y: b.y + y } as Brush;
      case 'wall':
        return { ...shiftBrush(b, ox, oz), id: bid, bottom: b.bottom + y, top: b.top + y } as Brush;
      case 'hole':
      case 'hazard':
      case 'floor':
      case 'deck':
        return { ...b, id: bid, rect: mv(b.rect), y: b.y + y };
      case 'enclosure':
        return { ...b, id: bid, rect: mv(b.rect), y: b.y + y };
    }
  });
  const steps: DelverStep[] = brushes.flatMap((b) => (b.kind === 'ramp' && !isFreeRamp(b) ? [{ rect: b.rect, lo: b.lo, hi: b.hi, up: b.up }] : []));
  const lava = brushes.flatMap((b) => (b.kind === 'hazard' && b.hazard === 'lava' ? [b.rect] : []));
  return { kind: 'room', name: room.name, frame, half: fr.half, doorways: fr.doorways, steps, lava, brushes, top: room.top, centre: [ox + fr.centre[0], oz + fr.centre[1]], shift: [0, 0], ...(room.island !== undefined ? { island: room.island } : {}), ...(room.material !== undefined ? { material: room.material } : {}) };
}

export interface Edge {
  readonly to: number;
  readonly w: number;
}

/**
 * Walking distances from `sources` over `adj` by an O(n^2) Dijkstra: the unvisited node of least distance is taken next,
 * ties by the lower index, and a node's predecessor is the first one that reached its final distance.
 */
export function dijkstra(adj: readonly (readonly Edge[])[], sources: readonly number[]): { dist: number[]; pred: number[] } {
  const n = adj.length;
  const dist = new Array<number>(n).fill(Infinity);
  const pred = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  for (const s of sources) dist[s] = 0;
  for (;;) {
    let u = -1;
    for (let v = 0; v < n; v++) if (!done[v] && dist[v]! < Infinity && (u < 0 || dist[v]! < dist[u]!)) u = v;
    if (u < 0) break;
    done[u] = true;
    for (const e of adj[u]!) {
      if (!done[e.to] && dist[u]! + e.w < dist[e.to]!) {
        dist[e.to] = dist[u]! + e.w;
        pred[e.to] = u;
      }
    }
  }
  return { dist, pred };
}

/** A point on a Floor (m). */
export interface Pt {
  readonly x: number;
  readonly z: number;
}

/**
 * The route a Passage takes: the side of `a` it leaves by and the centre line it runs on there (an x for n or s, a z for e or w), the same at
 * `b`, and its corners' centres from `a`'s end to `b`'s (none: straight).
 */
export interface PassageRoute {
  readonly sideA: Side;
  readonly lineA: number;
  readonly sideB: Side;
  readonly lineB: number;
  readonly corners: readonly Pt[];
}

export const sidePoint = (r: Rect, side: Side, line: number): Pt =>
  side === 'e' ? { x: r.x1, z: line } : side === 'w' ? { x: r.x0, z: line } : side === 'n' ? { x: line, z: r.z1 } : { x: line, z: r.z0 };
/** The direction (0 n, 1 e, 2 s, 3 w) from `p` to `q`, which differ on one axis only; `fallback` when they are the same point. */
const dirOf = (p: Pt, q: Pt, fallback: number): number => (q.z === p.z ? (q.x > p.x ? 1 : q.x < p.x ? 3 : fallback) : q.z > p.z ? 0 : 2);
const stepBy = (p: Pt, d: number, m: number): Pt => ({ x: p.x + DIRS[d]!.di * m, z: p.z + DIRS[d]!.dj * m });

/**
 * A Passage's pieces, from `a`'s end to `b`'s (docs/plans/delver.md, Stage 7a): the legs run between consecutive route points (a's side, the
 * corners, b's side), a leg stopping at a Hall's side or at a corner square's edge, and a corner is a `w` x `w` square on its point. A flat
 * Passage (`ya` = `yb`) is flat throughout; a sloped one has exactly one sloped leg (the only leg of a straight one, the leg at the lower end of an
 * L, the middle leg of an S or Z): the pieces before it stand at `ya`, those after at `yb`, and every corner is level.
 */
export function passagePieces(a: Rect, b: Rect, route: PassageRoute, w: number, ya: number, yb: number): PassagePiece[] {
  const half = w / 2;
  const pts: Pt[] = [sidePoint(a, route.sideA, route.lineA), ...route.corners, sidePoint(b, route.sideB, route.lineB)];
  const dirs: number[] = [];
  for (let k = 0; k + 1 < pts.length; k++) dirs.push(dirOf(pts[k]!, pts[k + 1]!, SIDES.indexOf(route.sideA)));
  const legs = dirs.length;
  const sloped = ya === yb ? -1 : legs === 1 ? 0 : legs === 2 ? (ya < yb ? 0 : 1) : 1;
  const level = (l: number) => (sloped < 0 || l < sloped ? ya : yb);
  const out: PassagePiece[] = [];
  for (let l = 0; l < legs; l++) {
    const d = dirs[l]!;
    const start = l === 0 ? pts[0]! : stepBy(pts[l]!, d, half);
    const end = l === legs - 1 ? pts[legs]! : stepBy(pts[l + 1]!, d, -half);
    const rect: Rect =
      d % 2 === 1
        ? { x0: Math.min(start.x, end.x), z0: start.z - half, x1: Math.max(start.x, end.x), z1: start.z + half }
        : { x0: start.x - half, z0: Math.min(start.z, end.z), x1: start.x + half, z1: Math.max(start.z, end.z) };
    out.push({ rect, corner: false, axis: d % 2 === 1 ? 'x' : 'z', from: SIDES[opposite(d)]!, to: SIDES[d]!, y0: l === sloped ? ya : level(l), y1: level(l) });
    if (l < legs - 1) {
      const c = pts[l + 1]!;
      const y = level(l);
      out.push({ rect: { x0: c.x - half, z0: c.z - half, x1: c.x + half, z1: c.z + half }, corner: true, axis: d % 2 === 1 ? 'x' : 'z', from: SIDES[opposite(d)]!, to: SIDES[dirs[l + 1]!]!, y0: y, y1: y });
    }
  }
  return out;
}

/** The shape of a route's pieces: the corners' count, and for two a Z when the first turn, walking from `a`, is clockwise, else an S. */
export function shapeOf(pieces: readonly PassagePiece[]): PassageShape {
  const legs = pieces.filter((q) => !q.corner);
  if (legs.length === 1) return 'straight';
  if (legs.length === 2) return 'L';
  const d0 = SIDES.indexOf(legs[0]!.to);
  const d1 = SIDES.indexOf(legs[1]!.to);
  return d1 === (d0 + 1) % 4 ? 'Z' : 'S';
}

export const boundsOf = (pieces: readonly { readonly rect: Rect }[]): Rect => ({
  x0: Math.min(...pieces.map((q) => q.rect.x0)),
  z0: Math.min(...pieces.map((q) => q.rect.z0)),
  x1: Math.max(...pieces.map((q) => q.rect.x1)),
  z1: Math.max(...pieces.map((q) => q.rect.z1)),
});

/** Whether `p` and `q` are at least `c` apart on an axis (x-gap or z-gap at least `c`); c 0: they touch or are apart, but do not overlap. */
export const apartBy = (p: Rect, q: Rect, c: number): boolean => Math.max(p.x0 - q.x1, q.x0 - p.x1) >= c || Math.max(p.z0 - q.z1, q.z0 - p.z1) >= c;

/** The even metre nearest `v`, the lower on a tie: a pillar is centred on one, so its edges are on odd metres, off the fields' 2 m dots. */
export const ev = (v: number): number => 2 * Math.ceil((v - 1) / 2);

/**
 * A Hall's floor seen from above (docs/plans/delver.md, Stage 7b): `rect` cut into z-bands at every solid's z-edges, ascending; in each band the x-runs a
 * solid does not cover, ascending; a band merges into the one before when their runs are the same. So a rect gives [rect], an L, T or cross its bands
 * south first, and a ring its south, west, east and north rects.
 */
export function floorRects(rect: Rect, solids: readonly Rect[]): Rect[] {
  const edges = [rect.z0, rect.z1];
  for (const q of solids) for (const z of [q.z0, q.z1]) if (z > rect.z0 && z < rect.z1) edges.push(z);
  edges.sort((a, b) => a - b);
  const cuts = edges.filter((z, k) => k === 0 || z !== edges[k - 1]);
  const bands: { z0: number; z1: number; runs: [number, number][] }[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const z0 = cuts[k]!;
    const z1 = cuts[k + 1]!;
    const covering = solids.filter((q) => q.z0 <= z0 && q.z1 >= z1).sort((a, b) => a.x0 - b.x0);
    const runs: [number, number][] = [];
    let at = rect.x0;
    for (const q of covering) {
      if (q.x0 > at) runs.push([at, Math.min(q.x0, rect.x1)]);
      at = Math.max(at, q.x1);
    }
    if (at < rect.x1) runs.push([at, rect.x1]);
    const prev = bands[bands.length - 1];
    if (prev && prev.runs.length === runs.length && prev.runs.every((r, m) => r[0] === runs[m]![0] && r[1] === runs[m]![1])) prev.z1 = z1;
    else bands.push({ z0, z1, runs });
  }
  return bands.flatMap((b) => b.runs.map(([x0, x1]) => ({ x0, z0: b.z0, x1, z1: b.z1 })));
}

/**
 * Free Brushes, Stage 7: a 12-sided polygon's corners on the unit circle (every 30°, from east, anticlockwise), as exact numbers: the planner may not use trig (every peer plans
 * a Floor from the seed), so a round feature's corners are these scaled by whole or half metres and snapped to the vertex step (1/16 m).
 */
const UNIT_12: readonly (readonly [number, number])[] = [
  [1, 0], [0.8660254, 0.5], [0.5, 0.8660254], [0, 1], [-0.5, 0.8660254], [-0.8660254, 0.5],
  [-1, 0], [-0.8660254, -0.5], [-0.5, -0.8660254], [0, -1], [0.5, -0.8660254], [0.8660254, -0.5],
];

/** `v` on the vertex step (1/16 m). */
export const onStep = (v: number): number => Math.round(v * 16) / 16;

/** The 12-sided polygon inscribed in `r` (an ellipse's corners; a circle in a square), on the vertex step, touching the middle of each side of `r`. Anticlockwise. */
export function roundOutline(r: Rect): { x: number; z: number }[] {
  const [cx, cz, rx, rz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, (r.z1 - r.z0) / 2];
  return UNIT_12.map(([ux, uz]) => ({ x: onStep(cx + ux * rx), z: onStep(cz + uz * rz) }));
}

/** The octagon in `r`: its corners cut `cut` m along both sides (whole metres keep every corner on the metre grid). Anticlockwise from the south. A lava pit's (Stage 7) and an octagonal Hall's (Stage 11a). */
export function octagonOutline(r: Rect, cut: number): { x: number; z: number }[] {
  const c = cut;
  return [
    { x: r.x0 + c, z: r.z0 }, { x: r.x1 - c, z: r.z0 }, { x: r.x1, z: r.z0 + c }, { x: r.x1, z: r.z1 - c },
    { x: r.x1 - c, z: r.z1 }, { x: r.x0 + c, z: r.z1 }, { x: r.x0, z: r.z1 - c }, { x: r.x0, z: r.z0 + c },
  ];
}

/**
 * Free Brushes, Stage 11b: the radii (m) a round Hall's corners may take, each with what its two middle corners are nudged from `UNIT_12`'s (sixteenths of a metre: along the
 * wall a corner lies on, then in from it), found by search so that no side passes within 0.5 m of one of the fields' 2 m dots. A Hall's walls are on odd metres, so every
 * corner of every such Hall lies the same way to the dots. Over 8 m (and at 7) no small nudge does it.
 */
export const ROUND_NUDGE: ReadonlyMap<number, readonly [number, number]> = new Map([[4, [2, 1]], [4.5, [0, 0]], [5, [0, -2]], [5.5, [-2, -3]], [6, [-4, -5]], [8, [2, -7]]]);

/**
 * Free Brushes, Stage 11b: a round Hall's corner of radius `radius` (one of `ROUND_NUDGE`'s), its four corners as (metres from the one wall, metres from the other): from the
 * end of the flat on the second wall round to the end of the flat on the first.
 */
export function roundQuarter(radius: number): [number, number][] {
  const [du, dv] = ROUND_NUDGE.get(radius)!;
  // The second corner: how far along the wall the quarter starts on from the Hall's corner, and how far in. The third is its mirror across the corner's diagonal.
  const along = onStep(radius * (1 - UNIT_12[1]![1])) + du / 16;
  const inward = onStep(radius * (1 - UNIT_12[1]![0])) + dv / 16;
  return [[radius, 0], [along, inward], [inward, along], [0, radius]];
}

/**
 * Free Brushes, Stage 11b: the round Hall in `r`: each corner a quarter of radius `radius` (one of `ROUND_NUDGE`'s) in three sides, the four sides left of `r` straight: 16 in
 * all. Anticlockwise from the south, as `octagonOutline`.
 */
export function roundHallOutline(r: Rect, radius: number): { x: number; z: number }[] {
  const quarter = roundQuarter(radius);
  const back = [...quarter].reverse();
  return [
    ...quarter.map(([u, v]) => ({ x: r.x1 - u, z: r.z0 + v })),
    ...back.map(([u, v]) => ({ x: r.x1 - u, z: r.z1 - v })),
    ...quarter.map(([u, v]) => ({ x: r.x0 + u, z: r.z1 - v })),
    ...back.map(([u, v]) => ({ x: r.x0 + u, z: r.z0 + v })),
  ];
}

/** One corner of a cavern Hall (free Brushes, Stage 11c), in metres from the corner of its rect, (along the wall north or south of it, along the one east or west of it). */
export interface CavernCorner {
  /** How far along each wall the corner takes: where that wall's flat ends. */
  readonly a: number;
  readonly b: number;
  /** Its two corners between the flats, from the first wall's: a rock that juts in and a nook, or a nook and a rock. */
  readonly via: readonly [readonly [number, number], readonly [number, number]];
}
/**
 * Free Brushes, Stage 11c: the corners a cavern Hall is walked from, as [a, b, the rock, the nook], and each the other way round. Found by search on half metres, stored as exact
 * numbers: no side comes within 0.5 m of one of the fields' 2 m dots (a Hall's walls are on odd metres, so a corner of every Hall lies the same way to them), no side is
 * under 1.8 m or on an axis, and the angles inside are 103 to 242 degrees: none is under 90 (the compiler's sharp-corner rule), and the rock's alone is over 180.
 */
export const CAVERN_CORNERS: readonly CavernCorner[] = (
  [
    [4.5, 3.5, 3.5, 1.5, 1, 2], [4.5, 4.5, 3.5, 2, 0.5, 2.5], [5, 3.5, 3, 2, 1, 1.5], [5, 4.5, 3.5, 2, 0.5, 2.5], [6.5, 3.5, 5, 2, 1, 1.5],
    [6.5, 4, 5, 2, 1, 1.5], [7, 3.5, 5.5, 2, 1, 1.5], [4.5, 6.5, 3.5, 3.5, 0.5, 4.5], [6.5, 5.5, 5.5, 2, 2, 2.5], [6.5, 6, 4, 3.5, 0.5, 4],
    [7, 5.5, 4.5, 2.5, 2.5, 2], [8.5, 4, 7, 2, 1, 1.5], [6.5, 7.5, 5.5, 3.5, 2, 4.5], [8.5, 5.5, 6.5, 2.5, 2.5, 2], [9, 5.5, 7, 2.5, 2.5, 2],
    [8.5, 6, 5.5, 4, 1, 3.5], [10.5, 4, 8.5, 2.5, 1, 1.5], [8.5, 7.5, 6, 3.5, 2.5, 4], [10.5, 5.5, 8.5, 2.5, 2.5, 2], [9, 7.5, 4.5, 4.5, 2.5, 4],
    [10.5, 6, 7.5, 4, 1, 3.5], [8.5, 8.5, 3.5, 6, 0.5, 6.5], [10.5, 7.5, 7, 4.5, 2.5, 4], [10.5, 8, 5.5, 6, 1, 5.5], [10.5, 9.5, 5.5, 6, 2, 6.5],
  ] as const
).flatMap(([a, b, ru, rv, nu, nv]): CavernCorner[] => [
  { a, b, via: [[ru, rv], [nu, nv]] },
  { a: b, b: a, via: [[nv, nu], [rv, ru]] },
]);

/**
 * Free Brushes, Stage 11c: the cavern Hall in `r` with these corners, in order SE, NE, NW, SW: 16 sides, a straight one left on each side of `r`. Anticlockwise from the
 * south, as `roundHallOutline`.
 */
export function cavernOutline(r: Rect, corners: readonly CavernCorner[]): { x: number; z: number }[] {
  return corners.flatMap((c, k) => {
    const path = [[c.a, 0] as const, ...c.via, [0, c.b] as const].map(([u, v]) => ({ x: k < 2 ? r.x1 - u : r.x0 + u, z: k === 0 || k === 3 ? r.z0 + v : r.z1 - v }));
    // From the south and the north flat a corner is walked from its first wall, from the east and the west one from its second.
    return k % 2 === 0 ? path : path.reverse();
  });
}

/** Whether the anticlockwise polygon `o` turns left at every corner. */
export const isConvex = (o: readonly GroundPoint[]): boolean => o.every((_, i) => turnsLeft(o, i));
/** Whether the anticlockwise polygon `o` turns left at its corner `i` (into a nook; a rock's corner turns right). */
export function turnsLeft(o: readonly GroundPoint[], i: number): boolean {
  const [p, q, r] = [o[(i + o.length - 1) % o.length]!, o[i]!, o[(i + 1) % o.length]!];
  return (q.x - p.x) * (r.z - q.z) - (q.z - p.z) * (r.x - q.x) > 0;
}

/**
 * Free Brushes, Stage 11c: the convex pieces a free Hall's Enclosures are: a convex outline itself, or a cavern's cut from each rock (a corner that turns right) to the next:
 * the middle, the rocks its corners, and then the pieces round it, each from one rock to the next. The outline of a cavern the planner walks gives convex ones (it asks).
 */
export function outlinePieces(o: readonly GroundPoint[]): GroundPoint[][] {
  const rocks = o.flatMap((_, i) => (turnsLeft(o, i) ? [] : [i]));
  if (rocks.length < 3) return [[...o]];
  const round = rocks.map((i, k) => {
    const end = rocks[(k + 1) % rocks.length]!;
    return Array.from({ length: ((end - i + o.length) % o.length) + 1 }, (_, m) => o[(i + m) % o.length]!);
  });
  return [rocks.map((i) => o[i]!), ...round];
}

/**
 * Whether rect `q` is at least `d` m from every seam between two pieces of outline `o` (`outlinePieces`): the sides of its middle. The floor is cut along them, and cut again round
 * whatever stands in the Hall, so a pillar's corner beside one leaves a sliver no Soldier is led over. True of a convex outline, which has none.
 */
export function offSeams(o: readonly GroundPoint[], q: Rect, d: number): boolean {
  const pieces = outlinePieces(o);
  if (pieces.length < 2) return true;
  const middle = pieces[0]!;
  return middle.every((a, i) => {
    const b = middle[(i + 1) % middle.length]!;
    if (runsThrough(q, a, b)) return false;
    const [dx, dz] = [Math.max(q.x0 - a.x, 0, a.x - q.x1), Math.max(q.z0 - a.z, 0, a.z - q.z1)];
    return dx * dx + dz * dz >= d * d && [q.x0, q.x1].every((x) => [q.z0, q.z1].every((z) => apart2(nearestOn(a, b, x, z), x, z) >= d * d));
  });
}

/** `pts` wound anticlockwise (x east, z north; as `normalOutline` winds a Brush's outline): reversed when their signed area is negative. */
export function anticlockwise<P extends { x: number; z: number }>(pts: readonly P[]): P[] {
  const twice = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]!; return a + p.x * q.z - q.x * p.z; }, 0);
  return twice < 0 ? [...pts].reverse() : [...pts];
}

/**
 * Free Brushes, Stage 8: a 16-sided polygon's corners on the unit circle (every 22.5°, from east, anticlockwise), as exact numbers, as `UNIT_12`'s: a curved Ramp's slices
 * (16 to a full turn, the slice cap) are cut on them.
 */
const UNIT_16: readonly (readonly [number, number])[] = [
  [1, 0], [0.9238795, 0.3826834], [0.7071068, 0.7071068], [0.3826834, 0.9238795], [0, 1], [-0.3826834, 0.9238795], [-0.7071068, 0.7071068], [-0.9238795, 0.3826834],
  [-1, 0], [-0.9238795, -0.3826834], [-0.7071068, -0.7071068], [-0.3826834, -0.9238795], [0, -1], [0.3826834, -0.9238795], [0.7071068, -0.7071068], [0.9238795, -0.3826834],
];

/**
 * Free Brushes, Stage 8: a Hall's frame against its wall `d` (0 n, 1 e, 2 s, 3 w): the world point `u` along the wall (x for n and s, z for e and w) and `v` in from it.
 * Negating and swapping only, so a point on the vertex step stays on it.
 */
export function wallFrame(r: Rect, d: number): (u: number, v: number) => { x: number; z: number } {
  return (u, v) => (d === 0 ? { x: u, z: r.z1 - v } : d === 2 ? { x: u, z: r.z0 + v } : d === 1 ? { x: r.x1 - v, z: u } : { x: r.x0 + v, z: u });
}

/**
 * Free Brushes, Stage 8: the half of a 12-sided polygon of radius `rad` that stands into a Hall from its wall `d` (frame `at`), centred on the wall's line `m` along
 * it: its 7 corners from `UNIT_12` (two on the wall's line), on the vertex step, anticlockwise. A round dais's top or ring.
 */
export function halfRound(at: (u: number, v: number) => { x: number; z: number }, m: number, rad: number): { x: number; z: number }[] {
  return anticlockwise(UNIT_12.slice(0, 7).map(([ux, uz]) => at(onStep(m + ux * rad), onStep(uz * rad))));
}

/**
 * Free Brushes, Stage 8: the corners of a half turn round (`cu`, `cv`) in a wall frame `at` at radius `rad`, from `u` + `rad` (`flip` 1: `u` - `rad`) round through the
 * Hall's side (`v` up) to the other side, every 22.5° (`UNIT_16`), on the vertex step: 9 corners, a curved Ramp's side or its core's arc.
 */
export function halfTurn(at: (u: number, v: number) => { x: number; z: number }, cu: number, cv: number, rad: number, flip: boolean): { x: number; z: number }[] {
  return UNIT_16.slice(0, 9).map(([ux, uz]) => at(onStep(cu + (flip ? -ux : ux) * rad), onStep(cv + uz * rad)));
}

/**
 * Free Brushes, Stage 8 (the remainder): the 16-sided polygon inscribed in an ellipse of half extents `a` (x) and `b` (z) round (`cx`, `cz`), its corners from `UNIT_16`
 * (from east, anticlockwise, one on the middle of each side of its box), on the vertex step. A round pit's wall, or the inner side of its curved step at `a` and `b` less
 * the step's width.
 */
export function round16(cx: number, cz: number, a: number, b: number): { x: number; z: number }[] {
  return UNIT_16.map(([ux, uz]) => ({ x: onStep(cx + ux * a), z: onStep(cz + uz * b) }));
}

/**
 * Free Brushes, Stage 8 (the remainder): rect `r` less the convex polygon `o` inscribed in it (anticlockwise from east, a corner on the middle of each side of `r`, as
 * `round16`'s), as convex pieces: in each corner of `r`, the triangles fanned from that corner to each side of `o` that faces it. A round pit's corners at its rim.
 */
export function cornerFills(r: Rect, o: readonly { x: number; z: number }[]): { x: number; z: number }[][] {
  const q = o.length / 4;
  const corners = [{ x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }, { x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }];
  return corners.flatMap((k, c) => Array.from({ length: q }, (_, i) => anticlockwise([k, o[c * q + i]!, o[(c * q + i + 1) % o.length]!])));
}

/**
 * Free Brushes, Stage 8 (the remainder): a ring gallery's fill in a corner of its Hall where two Decks meet, its Decks' inner corner at (`px`, `pz`), `sx` and `sz` (each 1 or -1)
 * the way into the Hall from it: the floor's corner rounded by a quarter of a 12-gon of radius `rad` (`UNIT_12`), centred `rad` further into the Hall
 * on both axes, as the three triangles fanned from (`px`, `pz`) to it, on the vertex step, each anticlockwise.
 */
export function ringFill(px: number, pz: number, sx: number, sz: number, rad: number): { x: number; z: number }[][] {
  const arc = UNIT_12.slice(0, 4).map(([ux, uz]) => ({ x: onStep(px - sx * rad * (ux - 1)), z: onStep(pz - sz * rad * (uz - 1)) }));
  // ux - 1 and uz - 1: at 0° the arc's end on the corner's z line (x = px), at 90° its end on its x line (z = pz).
  return [0, 1, 2].map((k) => anticlockwise([{ x: px, z: pz }, { x: arc[k]!.x, z: arc[k]!.z }, arc[k + 1]!]));
}

/** Whether (x, z) stands at least `d` m inside the edge a → b's line of an anticlockwise outline (compared squared: no root). */
function insideEdge(a: GroundPoint, b: GroundPoint, x: number, z: number, d: number): boolean {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const cr = ex * (z - a.z) - ez * (x - a.x);
  return cr >= 0 && cr * cr >= d * d * (ex * ex + ez * ez);
}

/** The point of the segment a → b nearest (x, z). */
function nearestOn(a: GroundPoint, b: GroundPoint, x: number, z: number): GroundPoint {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
  return { x: a.x + ex * t, z: a.z + ez * t };
}
const apart2 = (p: GroundPoint, x: number, z: number): number => (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);

/** Whether (x, z) lies in polygon `o`, of any shape (a point on a side may count either way). */
export function inPolygon(o: readonly GroundPoint[], x: number, z: number): boolean {
  let within = false;
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length]!;
    if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) within = !within;
  });
  return within;
}

/** Whether (x, z) stands at least `d` m inside the anticlockwise outline `o`: off the line of each of its edges, or, in a concave one (a cavern's), off each edge itself. */
export function insetBy(o: readonly GroundPoint[], x: number, z: number, d: number): boolean {
  if (o.every((a, i) => insideEdge(a, o[(i + 1) % o.length]!, x, z, d))) return true;
  if (isConvex(o)) return false;
  return o.every((a, i) => apart2(nearestOn(a, o[(i + 1) % o.length]!, x, z), x, z) >= d * d) && (inPolygon(o, x, z) || (d <= 0 && o.some((a, i) => apart2(nearestOn(a, o[(i + 1) % o.length]!, x, z), x, z) === 0)));
}

/** Whether the segment a → b runs through the inside of rect `q`. */
function runsThrough(q: Rect, a: GroundPoint, b: GroundPoint): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, e, lo, hi] of [[a.x, b.x - a.x, q.x0, q.x1], [a.z, b.z - a.z, q.z0, q.z1]] as const) {
    if (e === 0) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const [u, v] = e > 0 ? [(lo - p) / e, (hi - p) / e] : [(hi - p) / e, (lo - p) / e];
    [t0, t1] = [Math.max(t0, u), Math.min(t1, v)];
  }
  return t0 < t1;
}

/**
 * Free Brushes, Stage 11a: whether rect `q` lies in the anticlockwise outline `o` and at least `d` m from each of its edges off the axes; an edge on the axes it
 * may touch, as it may a rect Hall's wall. (Inside a convex outline a rect is nearest an edge's line at one of its corners; in a concave one a rock may point at its side.)
 */
export function keepsOff(o: readonly GroundPoint[], q: Rect, d: number): boolean {
  const corners = [q.x0, q.x1].flatMap((x) => [q.z0, q.z1].map((z) => ({ x, z })));
  const clear = o.every((a, i) => {
    const b = o[(i + 1) % o.length]!;
    const keep = edgeSide(a, b) === null ? d : 0;
    return corners.every((c) => insideEdge(a, b, c.x, c.z, keep));
  });
  if (clear || isConvex(o)) return clear;
  return (
    inPolygon(o, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2) &&
    o.every((a, i) => {
      const b = o[(i + 1) % o.length]!;
      if (runsThrough(q, a, b)) return false;
      if (edgeSide(a, b) !== null) return true;
      const [dx, dz] = [Math.max(q.x0 - a.x, 0, a.x - q.x1), Math.max(q.z0 - a.z, 0, a.z - q.z1)];
      return dx * dx + dz * dz >= d * d && corners.every((c) => apart2(nearestOn(a, b, c.x, c.z), c.x, c.z) >= d * d);
    })
  );
}

/** Free Brushes, Stage 11a: the stretch (low, high) along its wall of the edge of the anticlockwise outline `o` that faces `side` (a cavern has one a side too); null when none does. */
export function flatOf(o: readonly GroundPoint[], side: Side): [number, number] | null {
  for (let i = 0; i < o.length; i++) {
    const [a, b] = [o[i]!, o[(i + 1) % o.length]!];
    if (edgeSide(a, b) !== side) continue;
    const [u, v] = side === 'n' || side === 's' ? [a.x, b.x] : [a.z, b.z];
    return [Math.min(u, v), Math.max(u, v)];
  }
  return null;
}

/** How many times `pullIn` goes round an outline's edges before it settles for a point on the way to the middle. */
const PULLS = 8;
/** What `pullIn`'s rounding may leave a point short by (m). */
const PULL_SLACK = 1e-6;

/**
 * Free Brushes, Stage 11a: (x, z) moved to stand at least `d` m inside the anticlockwise outline `o`: straight in off each edge it is too near, round and round (at
 * obtuse corners this settles at once), else, in a sharp corner, half way and half way again to the middle of `o`. A point far enough in already is given back as it is. Only
 * `+ - * /` and a square root, so every peer moves it to the same place. In a concave outline (a cavern, Stage 11c) it is moved off the nearest edge itself each time, and
 * the middle is the rocks'.
 */
export function pullIn(o: readonly GroundPoint[], x: number, z: number, d: number): GroundPoint {
  if (insetBy(o, x, z, d)) return { x, z };
  let p = { x, z };
  if (!isConvex(o)) {
    for (let n = 0; n < 4 * PULLS; n++) {
      let [near, gap2, edge] = [p, Infinity, 0];
      o.forEach((a, i) => {
        const q = nearestOn(a, o[(i + 1) % o.length]!, p.x, p.z);
        if (apart2(q, p.x, p.z) < gap2) [near, gap2, edge] = [q, apart2(q, p.x, p.z), i];
      });
      const within = inPolygon(o, p.x, p.z);
      const gap = Math.sqrt(gap2);
      if (within && gap >= d - PULL_SLACK) return p;
      const [a, b] = [o[edge]!, o[(edge + 1) % o.length]!];
      const len = Math.sqrt(apart2(a, b.x, b.z));
      // Away from the nearest point on that side, on through it from outside; square to the edge when on it.
      const [ux, uz] = gap < 1e-9 ? [-(b.z - a.z) / len, (b.x - a.x) / len] : within ? [(p.x - near.x) / gap, (p.z - near.z) / gap] : [(near.x - p.x) / gap, (near.z - p.z) / gap];
      p = { x: near.x + ux * d, z: near.z + uz * d };
    }
    const rocks = outlinePieces(o)[0]!;
    const mid = { x: rocks.reduce((s, c) => s + c.x, 0) / rocks.length, z: rocks.reduce((s, c) => s + c.z, 0) / rocks.length };
    for (let n = 0; n < 2 * PULLS && !insetBy(o, p.x, p.z, d - PULL_SLACK); n++) p = { x: (p.x + mid.x) / 2, z: (p.z + mid.z) / 2 };
    return p;
  }
  for (let n = 0; n < PULLS; n++) {
    o.forEach((a, i) => {
      const b = o[(i + 1) % o.length]!;
      const [ex, ez] = [b.x - a.x, b.z - a.z];
      const len = Math.sqrt(ex * ex + ez * ez);
      const short = d - (ex * (p.z - a.z) - ez * (p.x - a.x)) / len;
      if (short > 0) p = { x: p.x + (-ez / len) * short, z: p.z + (ex / len) * short };
    });
    if (insetBy(o, p.x, p.z, d - PULL_SLACK)) return p;
  }
  const mid = { x: o.reduce((s, c) => s + c.x, 0) / o.length, z: o.reduce((s, c) => s + c.z, 0) / o.length };
  for (let n = 0; n < 2 * PULLS && !insetBy(o, p.x, p.z, d - PULL_SLACK); n++) p = { x: (p.x + mid.x) / 2, z: (p.z + mid.z) / 2 };
  return p;
}

/**
 * Free Brushes, Stage 12: whether (x, z) lies on Passage piece `q` or within `pad` m of it, seen from above: its rect, or (an angled piece) its outline. Without a `pad`, an
 * angled piece's rim may count either way.
 */
export function onPiece(q: Pick<PassagePiece, 'rect' | 'outline'>, x: number, z: number, pad = 0): boolean {
  const o = q.outline;
  if (!o) return x >= q.rect.x0 - pad && x <= q.rect.x1 + pad && z >= q.rect.z0 - pad && z <= q.rect.z1 + pad;
  return inPolygon(o, x, z) || (pad > 0 && o.some((a, i) => apart2(nearestOn(a, o[(i + 1) % o.length]!, x, z), x, z) <= pad * pad));
}

/** The corners of rect `r`, anticlockwise from the south-west. */
export const rectCorners = (r: Rect): GroundPoint[] => [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];

/**
 * Free Brushes, Stage 12: whether the convex polygons `a` and `b` lie at least `d` m apart (`d` 0: they share no interior), tested along the normal of every side of both: a
 * gap on one of them is at most the true distance, so this errs on the near side. Compared squared: no root.
 */
export function polygonsApart(a: readonly GroundPoint[], b: readonly GroundPoint[], d: number): boolean {
  return [a, b].some((o) =>
    o.some((p, i) => {
      const q = o[(i + 1) % o.length]!;
      const [nx, nz] = [q.z - p.z, p.x - q.x];
      const along = (pts: readonly GroundPoint[]) => pts.map((c) => c.x * nx + c.z * nz);
      const [s, t] = [along(a), along(b)];
      const gap = Math.max(Math.min(...t) - Math.max(...s), Math.min(...s) - Math.max(...t));
      return gap >= 0 && gap * gap >= d * d * (nx * nx + nz * nz);
    }),
  );
}
