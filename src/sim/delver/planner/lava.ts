/**
 * `planFloor`'s lava (docs/plans/delver.md, Stages 7d, 7f and 7g): a drawn room's lava pools, the Lava Bridges and the lava pits, rivers and troughs.
 */
import type { GroundPoint, Rect } from '../../../map/source';
import { APRON_DEEP, ARM_WIDE, CROSS_HALF, RIVER_BEND, doorSpan, ISLAND_HALF, ISLAND_STAIRS_HALF, DOOR_LANE, DOOR_SIDE, GALLERY_DEPTH, LAVA_BAND, LAVA_LANE, LAVA_MIN, oddDown, oddUp, PIT_MIN, RIVER_BANK, TROUGH_MIN } from '../dims';
import { centreDry, lavaDepth, lavaWidths } from '../edges';
import { anticlockwise, floorRects, octagonOutline, roundOutline } from '../geometry';
import { opposite, SIDES } from '../lattice';
import type { DelverLava, LavaShape } from '../plan';
import type { FloorBuilder, WorkHall } from './builder';
import { SALT } from './salt';

/**
 * 7d'. Lava (docs/plans/delver.md, Stage 7d), after the kinds, the Boss Hall's growth and the daises, so the rects are final, and before the shapes and pillars (7c): a lava Hall is
 * neither shaped nor pillared. In order: the drawn rooms' pools (`roomLava`), the Lava Bridges (`lavaBridges`), then the rolled lava (`rolledLava`).
 */
export function placeLava(b: FloorBuilder): void {
  b.lavaOf = new Array<DelverLava | undefined>(b.halls.length).fill(undefined);
  roomLava(b);
  lavaBridges(b);
  rolledLava(b);
}

/** Rects by `z0`, then `x0`. */
const byZX = (p: Rect, q: Rect): number => p.z0 - q.z0 || p.x0 - q.x0;

/** A drawn room's lava pools are its Hall's lava (kind `room`, docs/plans/delver.md, Stage 7g), so drops, revives, the render and the AI read them as the rolled lava's. */
function roomLava(b: FloorBuilder): void {
  const { t, featureOf, hy, lavaOf } = b;
  featureOf.forEach((f, h) => {
    if (f?.kind === 'room' && f.lava.length > 0) lavaOf[h] = { kind: 'room', walls: [], rects: [...f.lava].sort(byZX), y: hy(h) - lavaDepth(t), bridges: [] };
  });
}

/**
 * 7d''. Lava Bridges (docs/plans/delver.md, Stage 7f): each reserved Hall, in index order, takes one when it fits; else it stays plain (no lava is tried for
 * it, but shapes and pillars may be).
 */
function lavaBridges(b: FloorBuilder): void {
  b.crossRes.forEach((res, h) => {
    if (res) lavaBridge(b, h);
  });
}

/**
 * Hall `h`'s Lava Bridge, or a count in `drops` when it does not fit. It fits a Fight, Empty, Boss or Stairs Hall with no gallery and no feature, both
 * halves at least `CROSS_HALF`. Since 2026-12-07 (the user's call: much more lava than floor) its floor is a small dry island round the centre
 * (`ISLAND_HALF`, or `ISLAND_STAIRS_HALF` in the Hall that holds the Stairs zone or the Entrance's spawns, odd-snapped), an apron `APRON_DEEP` deep inside each held doorway (its
 * door span wide) and an arm `ARM_WIDE` wide from each doorway's wall to the island, on the even metre nearest the doorway's line (toward the centre
 * on a tie), so its one row of field dots runs down its middle. The island grows along an axis to take in every arm that reaches it across that
 * axis. The rest is lava, but a piece thinner than `LAVA_MIN` on either axis, which stays floor.
 */
function lavaBridge(b: FloorBuilder, h: number): void {
  const { t, halls, kind, galleryOf, featureOf, drops, hy, lavaOf } = b;
  const hall = halls[h]!;
  const hk = kind[h];
  if ((hk !== 'Fight' && hk !== 'Empty' && hk !== 'Boss' && hk !== 'Stairs') || galleryOf[h] || featureOf[h]) {
    drops.kind++;
    return;
  }
  const r = hall.rect;
  if (r.x1 - r.x0 < 2 * CROSS_HALF || r.z1 - r.z0 < 2 * CROSS_HALF) {
    drops.size++;
    return;
  }
  const half = h === b.stairs || h === b.entrance ? ISLAND_STAIRS_HALF : ISLAND_HALF;
  const island = { x0: oddDown(hall.cx - half), z0: oddDown(hall.cz - half), x1: oddUp(hall.cx + half), z1: oddUp(hall.cz + half) };
  // Each held doorway: its apron and its arm's span across (an even metre +- ARM_WIDE / 2).
  const held = hall.slots.filter((sl) => sl.p !== -1).map((sl) => {
    const [a, c] = doorSpan(sl.line);
    const centre = sl.d % 2 === 0 ? hall.cx : hall.cz;
    const even = sl.line % 2 === 0 ? sl.line : sl.line + (sl.line < centre ? 1 : -1);
    return { d: sl.d, a, c, u0: even - ARM_WIDE / 2, u1: even + ARM_WIDE / 2 };
  });
  for (const e of held) {
    if (e.d % 2 === 0) [island.x0, island.x1] = [Math.min(island.x0, e.u0), Math.max(island.x1, e.u1)];
    else [island.z0, island.z1] = [Math.min(island.z0, e.u0), Math.max(island.z1, e.u1)];
  }
  const plaza: Rect = island;
  const arms = held.map(({ d, a, c, u0, u1 }) => ({
    d,
    rect:
      d === 0 ? { x0: u0, z0: plaza.z1, x1: u1, z1: r.z1 }
      : d === 2 ? { x0: u0, z0: r.z0, x1: u1, z1: plaza.z0 }
      : d === 1 ? { x0: plaza.x1, z0: u0, x1: r.x1, z1: u1 }
      : { x0: r.x0, z0: u0, x1: plaza.x0, z1: u1 },
    apron:
      d === 0 ? { x0: a, z0: r.z1 - APRON_DEEP, x1: c, z1: r.z1 }
      : d === 2 ? { x0: a, z0: r.z0, x1: c, z1: r.z0 + APRON_DEEP }
      : d === 1 ? { x0: r.x1 - APRON_DEEP, z0: a, x1: r.x1, z1: c }
      : { x0: r.x0, z0: a, x1: r.x0 + APRON_DEEP, z1: c },
  }));
  const rects = floorRects(r, [plaza, ...arms.flatMap((a) => [a.rect, a.apron])])
    .filter((q) => q.x1 - q.x0 >= LAVA_MIN && q.z1 - q.z0 >= LAVA_MIN)
    .sort(byZX);
  if (rects.length === 0) {
    drops.size++;
    return;
  }
  const walls = [0, 1, 2, 3].filter((d) => arms.some((a) => a.d === d)).map((d) => SIDES[d]!);
  const sorted = [...arms].sort((p, q) => byZX(p.rect, q.rect));
  lavaOf[h] = { kind: 'cross', walls, rects, y: hy(h) - lavaDepth(t), bridges: sorted.map((a) => a.rect), plaza, aprons: sorted.map((a) => a.apron) };
}

/**
 * The rolled lava: a Fight, Empty, Boss or Stairs Hall with no gallery, no feature (a dais included) and no Lava Bridge reserved may hold lava; it is
 * picked with the tier's `lava.percent` (with 0, no pick at all is made). The kind is a weighted pick; a kind that does not fit leaves the Hall plain (no
 * other is tried).
 */
function rolledLava(b: FloorBuilder): void {
  const { t, tier, halls, kind, galleryOf, featureOf, crossRes, pick } = b;
  const lavaP = t.lava.percent[Math.min(tier, t.lava.percent.length) - 1]!;
  if (!(lavaP > 0)) return;
  halls.forEach((hall, h) => {
    const hk = kind[h];
    if ((hk !== 'Fight' && hk !== 'Empty' && hk !== 'Boss' && hk !== 'Stairs') || featureOf[h] || crossRes[h]) return;
    if (galleryOf[h]) return galleryLava(b, hall, h);
    if (pick(h, SALT.lava, 100) >= lavaP) return;
    hallLava(b, hall, h);
  });
}

/**
 * docs/plans/delver-heights.md: lava in a Hall with a gallery, by the tier's `pairs.galleryLava`: a trough along the foot of the Deck's open front (so what falls off it burns), or a
 * river across the far side of the Hall, whichever is picked first and fits. Only a straight gallery on one wall: a wrapped or spiral one leaves no side free.
 */
function galleryLava(b: FloorBuilder, hall: WorkHall, h: number): void {
  const { t, tier, half, kind, pick, hy, lavaOf } = b;
  const g = b.galleryOf[h]!;
  const list = t.pairs?.galleryLava;
  if (!list || g.wrap || g.spiral || pick(h, SALT.pairLava, 100) >= list[Math.min(tier, list.length) - 1]!) return;
  const r = hall.rect;
  const d = SIDES.indexOf(g.side);
  const y = hy(h) - lavaDepth(t);
  const widths = lavaWidths(t, kind[h], (count) => pick(h, SALT.lavaWide, count));
  const wide = widths[0]!;
  const two = pick(h, SALT.lavaTwo, 100) < t.lava.twoPercent;
  const lh: LavaHall = { hall, r, lanes: lanesOf(hall, half), wide, two, half, slant: 1, dry: centreDry(t, kind[h]) };
  const front = (): boolean => {
    // Along the Deck, `DECK_FOOT` short of its Ramp, whose side is open too.
    const [a0, a1] = along(g.deck, d);
    const span: [number, number] = g.end === 0 ? [a0, a1 - DECK_FOOT] : [a0 + DECK_FOOT, a1];
    const under = [...widths, 2].map((w) => troughs(lh, d, w, GALLERY_DEPTH, span)).find((q) => q.length > 0);
    if (!under) return false;
    const far = two ? troughs(lh, opposite(d), wide) : [];
    lavaOf[h] = { kind: 'trough', walls: far.length > 0 ? [g.side, SIDES[opposite(d)]!] : [g.side], rects: [...under, ...far].sort(byZX), y, bridges: [] };
    return true;
  };
  const across = (): boolean => {
    const rv = widths.map((w) => river({ ...lh, wide: w }, opposite(d))).find((q) => q !== null) ?? null;
    if (rv) lavaOf[h] = { kind: 'river', walls: [SIDES[opposite(d)]!], rects: rv.rects, y, bridges: rv.bridges };
    return rv !== null;
  };
  if (pick(h, SALT.lavaKind, 2) === 0) front() || across();
  else across() || front();
}

/** How far (m) short of a gallery's Ramp the lava along its Deck's front ends. */
const DECK_FOOT = 2;

/** A held doorway's lane: the strip (`DOOR_LANE` deep) in from its wall `d` that the walk from the doorway needs clear. */
interface Lane {
  readonly d: number;
  readonly line: number;
  readonly rect: Rect;
}

/** What the lava kinds of one Hall share: the Hall and its rect, its held doorways' lanes, the band's width, whether two are wanted, the Passage's half width. */
interface LavaHall {
  readonly hall: WorkHall;
  readonly r: Rect;
  readonly lanes: readonly Lane[];
  readonly wide: number;
  readonly two: boolean;
  readonly half: number;
  /** Free Brushes, Stage 7: a diagonal river's slant sign (1 or -1). */
  readonly slant: number;
  /** Half the dry square round the Hall's centre (`centreDry`). */
  readonly dry: number;
}

/**
 * Hall `h`'s rolled lava, of the kind picked by weight. Sides (the pit's centre band, the river's bank wall, the trough's wall) are tried in turn from a
 * picked one (n, e, s, w, wrapping), the first that fits taken. Every lava edge is on an odd metre. The walk is never cut: a trough lies beyond the centre
 * square and leaves each lane (`LAVA_LANE`) clear; a river lies beyond it too, so the centre and every wall across it are on the centre's side, every lane
 * off the bank wall keeps clear of the band and every lane on the bank wall crosses its door bridge, the bank behind it being at least `RIVER_BANK` and
 * reached by every bridge; a pit's bands are wider than a lane, and the centre moves into the centre band, as a ring's does.
 */
function hallLava(b: FloorBuilder, hall: WorkHall, h: number): void {
  const { t, tier, half, kind, pick, byWeight, hy, lavaOf } = b;
  const want = (['pit', 'river', 'trough'] as const)[byWeight(h, SALT.lavaKind, [t.lava.weights.pit, t.lava.weights.river, t.lava.weights.trough])]!;
  const r = hall.rect;
  const widths = lavaWidths(t, kind[h], (count) => pick(h, SALT.lavaWide, count));
  const wide = widths[0]!;
  const two = pick(h, SALT.lavaTwo, 100) < t.lava.twoPercent;
  const y = hy(h) - lavaDepth(t);
  // Free Brushes, Stage 7: the chance (per tier) that this Hall's lava takes a free shape; with none (or 0) no pick is made, so a Floor is the one before byte for byte.
  const fr = t.lava.free;
  const freeP = fr ? fr.percent[Math.min(tier, fr.percent.length) - 1]! : 0;
  const freed = freeP > 0 && pick(h, SALT.lavaFree, 100) < freeP;
  const free: LavaShape | undefined = !freed
    ? undefined
    : want === 'pit' ? (pick(h, SALT.lavaRound, 100) < fr!.roundPercent ? 'round' : 'octagon')
    : want === 'river' ? (pick(h, SALT.lavaDiagonal, 100) < fr!.diagonalPercent ? 'diagonal' : 'bend')
    : 'curved';
  const slant = pick(h, SALT.lavaSlant, 2) === 0 ? 1 : -1;
  const dry = centreDry(t, kind[h]);
  const plain: LavaHall = { hall, r, lanes: lanesOf(hall, half), wide, two, half, slant, dry };

  const k0 = pick(h, SALT.lavaSide, 4);
  // Every side at the picked width, then at each narrower one (`lavaWidths`; a pit has none).
  const tries = (want === 'pit' ? [wide] : widths).flatMap((w) => [0, 1, 2, 3].map((i) => ({ d: (k0 + i) % 4, lh: { ...plain, wide: w } })));
  for (const { d, lh } of tries) {
    if (want === 'trough') {
      const first = troughs(lh, d, lh.wide);
      if (first.length === 0) continue;
      const second = two ? troughs(lh, opposite(d), lh.wide) : [];
      const walls = second.length > 0 ? [SIDES[d]!, SIDES[opposite(d)]!] : [SIDES[d]!];
      if (free) {
        const pieces = [
          ...first.map((q) => ({ q, d })),
          ...second.map((q) => ({ q, d: opposite(d) })),
        ]
          .map(({ q, d: dd }) => ({ q, o: chamfered(q, dd) }))
          .sort((p, o) => byZX(p.q, o.q));
        if (pieces.some((p) => p.o.length > 0)) {
          lavaOf[h] = { kind: 'trough', walls, rects: pieces.map((p) => p.q), y, bridges: [], shape: 'curved', outlines: pieces.map((p) => p.o) };
          break;
        }
      }
      lavaOf[h] = { kind: 'trough', walls, rects: [...first, ...second].sort(byZX), y, bridges: [] };
    } else if (want === 'river') {
      const rv = (free ? river(lh, d, free as 'bend' | 'diagonal') : null) ?? river(lh, d);
      if (!rv) continue;
      lavaOf[h] = { kind: 'river', walls: [SIDES[d]!], rects: rv.rects, y, bridges: rv.bridges, ...(rv.shape ? { shape: rv.shape, outlines: rv.outlines!, ...(rv.slants ? { slants: rv.slants } : {}) } : {}) };
    } else {
      const p = pit(r, d, dry);
      if (!p) continue;
      const o = free === 'round' || free === 'octagon' ? pitOutline(p, free) : [];
      lavaOf[h] = { kind: 'pit', walls: [SIDES[d]!], rects: [p], y, bridges: [], ...(o.length > 0 ? { shape: free!, outlines: [o] } : {}) };
      // The centre moves into the centre band's middle, as a ring's does.
      if (d === 0) hall.cz = r.z1 - dry;
      else if (d === 2) hall.cz = r.z0 + dry;
      else if (d === 1) hall.cx = r.x1 - dry;
      else hall.cx = r.x0 + dry;
    }
    break;
  }
}

/** A free pit's corners (free Brushes, Stage 7): the octagon (corners cut 30% of the shorter side, whole metres) or the 12-sided round in `p`; [] (a rect) when `p` is under 6 m across. */
function pitOutline(p: Rect, shape: 'octagon' | 'round'): GroundPoint[] {
  const short = Math.min(p.x1 - p.x0, p.z1 - p.z0);
  if (short < 6) return [];
  return shape === 'round' ? roundOutline(p) : octagonOutline(p, Math.round(short * 0.3));
}

/** A trough rect `q` along wall `d` with its two inner corners chamfered (free Brushes, Stage 7): half its depth (2 m at most), or 1 m when its run is too short for a flat inner edge; [] when it has no room. */
function chamfered(q: Rect, d: number): GroundPoint[] {
  const [len, depth] = d % 2 === 0 ? [q.x1 - q.x0, q.z1 - q.z0] : [q.z1 - q.z0, q.x1 - q.x0];
  // At most 2 m: a longer one leaves a sliver of floor by the wall that the navmesh cannot reach.
  let ch = Math.min(2, depth / 2);
  if (len - 2 * ch < 1) ch = 1;
  if (len - 2 * ch < 1 || depth - ch < 1) return [];
  const { x0, z0, x1, z1 } = q;
  const P = (x: number, z: number): GroundPoint => ({ x, z });
  return anticlockwise(d === 0 ? [P(x0, z1), P(x0, z0 + ch), P(x0 + ch, z0), P(x1 - ch, z0), P(x1, z0 + ch), P(x1, z1)]
    : d === 2 ? [P(x0, z0), P(x1, z0), P(x1, z1 - ch), P(x1 - ch, z1), P(x0 + ch, z1), P(x0, z1 - ch)]
    : d === 1 ? [P(x1, z0), P(x1, z1), P(x0 + ch, z1), P(x0, z1 - ch), P(x0, z0 + ch), P(x0 + ch, z0)]
    : [P(x0, z0), P(x1 - ch, z0), P(x1, z0 + ch), P(x1, z1 - ch), P(x1 - ch, z1), P(x0, z1)]);
}

/** The lanes of `hall`'s held doorways. */
function lanesOf(hall: WorkHall, half: number): Lane[] {
  const r = hall.rect;
  return hall.slots
    .filter((sl) => sl.p !== -1)
    .map((sl) => {
      const lo = sl.line - half - DOOR_SIDE;
      const hi = sl.line + half + DOOR_SIDE;
      const rect: Rect =
        sl.d === 0 ? { x0: lo, z0: r.z1 - DOOR_LANE, x1: hi, z1: r.z1 }
        : sl.d === 2 ? { x0: lo, z0: r.z0, x1: hi, z1: r.z0 + DOOR_LANE }
        : sl.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: lo, x1: r.x1, z1: hi }
        : { x0: r.x0, z0: lo, x1: r.x0 + DOOR_LANE, z1: hi };
      return { d: sl.d, line: sl.line, rect };
    });
}

/** Written for wall `d` of `r`: a span along the wall (`a0` to `a1`) and a span across it (`c0` to `c1`, metres in from the wall) as a rect. */
const toRect = (r: Rect, d: number, a0: number, a1: number, c0: number, c1: number): Rect =>
  d === 0 ? { x0: a0, z0: r.z1 - c1, x1: a1, z1: r.z1 - c0 }
  : d === 2 ? { x0: a0, z0: r.z0 + c0, x1: a1, z1: r.z0 + c1 }
  : d === 1 ? { x0: r.x1 - c1, z0: a0, x1: r.x1 - c0, z1: a1 }
  : { x0: r.x0 + c0, z0: a0, x1: r.x0 + c1, z1: a1 };
/** Wall `d`'s extent along it. */
const along = (r: Rect, d: number): [number, number] => (d % 2 === 0 ? [r.x0, r.x1] : [r.z0, r.z1]);
/** How far (m) the Hall's centre stands in from wall `d`. */
const centreIn = (hall: WorkHall, r: Rect, d: number): number => (d === 0 ? r.z1 - hall.cz : d === 2 ? hall.cz - r.z0 : d === 1 ? r.x1 - hall.cx : hall.cx - r.x0);
const overlaps = (p: Rect, q: Rect): boolean => p.x0 < q.x1 && q.x0 < p.x1 && p.z0 < q.z1 && q.z0 < p.z1;
const grow1 = (q: Rect): Rect => ({ x0: q.x0 - LAVA_LANE, z0: q.z0 - LAVA_LANE, x1: q.x1 + LAVA_LANE, z1: q.z1 + LAVA_LANE });

/** Sorted, merged spans `[a, b]` (touching ones join). */
function merged(spans: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  for (const sp of [...spans].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else out.push([sp[0], sp[1]]);
  }
  return out;
}

/** What `lo` to `hi` has left after taking `spans` (merged) away: the runs, ascending, of positive length. */
function gaps(spans: readonly (readonly [number, number])[], lo: number, hi: number): [number, number][] {
  const out: [number, number][] = [];
  let at = lo;
  for (const sp of spans) {
    if (sp[0] > at) out.push([at, Math.min(sp[0], hi)]);
    at = Math.max(at, sp[1]);
  }
  if (at < hi) out.push([at, hi]);
  return out;
}

/** The troughs along wall `d`, depth `tt` (from `from` m in, along `span` of the wall: a gallery's Deck's front, else the wall itself): the strip cut round every lane that comes within `LAVA_LANE` of it, the runs of at least `TROUGH_MIN`. */
function troughs({ hall, r, lanes, dry }: LavaHall, d: number, tt: number, from = 0, span: [number, number] = along(r, d)): Rect[] {
  if (centreIn(hall, r, d) - from - tt < dry) return [];
  const [lo, hi] = span;
  const strip = toRect(r, d, lo, hi, from, from + tt);
  const cuts = lanes
    .filter((ln) => overlaps(grow1(ln.rect), strip))
    .map((ln): [number, number] => (d % 2 === 0 ? [oddDown(ln.rect.x0 - 1), oddUp(ln.rect.x1 + 1)] : [oddDown(ln.rect.z0 - 1), oddUp(ln.rect.z1 + 1)]));
  return gaps(merged(cuts), lo, hi)
    .filter(([a, b]) => b - a >= TROUGH_MIN)
    .map(([a, b]) => toRect(r, d, a, b, from, from + tt));
}

/** A river's plan: its lava rects (bounds, when free) and bridges, and (free Brushes, Stage 7) its shape, each rect's corners and each bridge's slant. */
interface RiverPlan {
  readonly rects: Rect[];
  readonly bridges: Rect[];
  readonly shape?: LavaShape;
  readonly outlines?: GroundPoint[][];
  readonly slants?: number[];
}

/** A river with bank wall `d`: its lava rects and bridges, or null when it does not fit. With `free`, its free form, or null when it does not fit (the caller then lays the plain river). */
function river({ hall, r, lanes, wide, two, half, slant, dry }: LavaHall, d: number, free?: 'bend' | 'diagonal'): RiverPlan | null {
  const [lo, hi] = along(r, d);
  const wallAt = d === 0 ? r.z1 : d === 2 ? r.z0 : d === 1 ? r.x1 : r.x0;
  const c = d % 2 === 0 ? hall.cz : hall.cx;
  let b0: number;
  let b1: number;
  if (d === 0 || d === 1) {
    b0 = oddUp(c + dry);
    b1 = b0 + wide;
    if (wallAt - b1 < RIVER_BANK) return null;
  } else {
    b1 = oddDown(c - dry);
    b0 = b1 - wide;
    if (b0 - wallAt < RIVER_BANK) return null;
  }
  const band: Rect = d % 2 === 0 ? { x0: r.x0, z0: b0, x1: r.x1, z1: b1 } : { x0: b0, z0: r.z0, x1: b1, z1: r.z1 };
  // Free Brushes, Stage 7: a bending river's band is shifted `RIVER_BEND` more away from the centre along some runs, so its bounds, the lanes' keep-away and the bank are read at that width.
  const bend = free === 'bend' ? RIVER_BEND : 0;
  const sgn = d === 0 || d === 1 ? 1 : -1;
  const bound: Rect = free === 'bend' ? (d % 2 === 0 ? { ...band, z0: sgn < 0 ? band.z0 - bend : band.z0, z1: sgn > 0 ? band.z1 + bend : band.z1 } : { ...band, x0: sgn < 0 ? band.x0 - bend : band.x0, x1: sgn > 0 ? band.x1 + bend : band.x1 }) : band;
  if (free === 'bend' && (sgn > 0 ? wallAt - (b1 + bend) : b0 - bend - wallAt) < RIVER_BANK) return null;
  if (lanes.some((ln) => ln.d !== d && overlaps(grow1(ln.rect), bound))) return null;
  // The bridges along the river: a door bridge for each held slot on the bank wall, then free ones up to the wanted count.
  let floor = merged(lanes.filter((ln) => ln.d === d).map((ln): [number, number] => [Math.max(lo, oddDown(ln.line - 2)), Math.min(hi, oddUp(ln.line + 2))]));
  // A floor gap against a wall's end is a bridge only when it holds a bank-wall doorway (a wall-end door bridge); else it is floor.
  const doorways = lanes.filter((ln) => ln.d === d).map((ln): [number, number] => [ln.line - half, ln.line + half]);
  const wanted = two ? 2 : 1;
  while (floor.length < wanted) {
    const runs = gaps(floor, lo, hi);
    let best = -1;
    for (let k = 0; k < runs.length; k++) if (best < 0 || runs[k]![1] - runs[k]![0] > runs[best]![1] - runs[best]![0]) best = k;
    if (best < 0) break;
    const [r0, r1] = runs[best]!;
    const m = oddDown((r0 + r1) / 2);
    if (m - 2 - r0 < LAVA_MIN || r1 - (m + 2) < LAVA_MIN) break;
    floor = merged([...floor, [m - 2, m + 2]]);
  }
  // A lava run shorter than `LAVA_MIN` becomes floor.
  floor = merged([...floor, ...gaps(floor, lo, hi).filter(([a, b]) => b - a < LAVA_MIN)]);
  const runs = gaps(floor, lo, hi);
  if (runs.length === 0) return null;
  const across = (a: number, b: number): Rect => (d % 2 === 0 ? { x0: a, z0: b0, x1: b, z1: b1 } : { x0: b0, z0: a, x1: b1, z1: b });
  const isBridge = ([a, b]: [number, number]) => (a > lo && b < hi) || doorways.some(([d0, d1]) => a <= d0 && b >= d1);
  const bridges = floor.filter(isBridge).map(([a, b]) => across(a, b)).sort(byZX);
  // Every river has a crossing: with none the Hall stays plain.
  if (bridges.length === 0) return null;
  if (free) {
    return freeRiver({ d, lo, hi, b0, b1, floor, runs, isBridge, doorways, bend, sgn, slant, free });
  }
  return { rects: runs.map(([a, b]) => across(a, b)).sort(byZX), bridges };
}

/** What `freeRiver` reads of the river `river` has laid out: the bank wall `d`, the wall-to-wall extent, the band's base across span, the floor spans and lava runs along it. */
interface RiverLayout {
  readonly d: number;
  readonly lo: number;
  readonly hi: number;
  readonly b0: number;
  readonly b1: number;
  readonly floor: readonly [number, number][];
  readonly runs: readonly [number, number][];
  readonly isBridge: (sp: [number, number]) => boolean;
  readonly doorways: readonly [number, number][];
  readonly bend: number;
  readonly sgn: number;
  readonly slant: number;
  readonly free: 'bend' | 'diagonal';
}

/**
 * A river's free form (free Brushes, Stage 7), in the river's own frame (u along it, v across, the bank wall at the far end of v when `sgn` is 1):
 * - `bend`: the floor spans (bridges, and any gap at a wall's end) and each wall a run touches are stations, alternately at offset 0 and `RIVER_BEND`; each run is the band
 *   between two stations, its edges sloped from the one's offset to the next's (a parallelogram). The band moves away from the Hall's centre only, and bridges stay straight.
 * - `diagonal`: each free bridge (4 m wide, not holding a doorway) slants by half the band's width over it, all the same way (`slant`), so its runs are trapezoids; a bridge
 *   whose neighbours would be left a run under `LAVA_MIN` along their far edge stays straight. A bridge so slanted crosses at least `DIAGONAL_PATH` wide.
 * Null when no run bends or no bridge slants. Every outline is convex and has its bounds as its rect; the rects' bounds are kept clear of each other (the judge's overlap rule).
 */
function freeRiver(rv: RiverLayout): RiverPlan | null {
  const { d, lo, hi, b0, b1, floor, runs, isBridge, doorways, bend, sgn, slant, free } = rv;
  const w = b1 - b0;
  const toXZ = (u: number, v: number): GroundPoint => (d % 2 === 0 ? { x: u, z: v } : { x: v, z: u });
  const box = (pts: readonly GroundPoint[]): Rect => ({ x0: Math.min(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), x1: Math.max(...pts.map((p) => p.x)), z1: Math.max(...pts.map((p) => p.z)) });
  const pieces: { rect: Rect; outline: GroundPoint[] }[] = [];
  // Every station along the river: its offset and slant, and the u of the run's end on its left side (`out`) and of the one on its right (`inn`).
  interface Station { a: number; b: number; o: number; s: number }
  const stations: Station[] = [];
  const first = runs[0];
  const last = runs[runs.length - 1];
  if (!first || !last) return null;
  if (first[0] <= lo + 1e-9) stations.push({ a: lo, b: lo, o: 0, s: 0 });
  for (const [a, b] of floor) stations.push({ a, b, o: 0, s: 0 });
  if (last[1] >= hi - 1e-9) stations.push({ a: hi, b: hi, o: 0, s: 0 });
  if (stations.length !== runs.length + 1) return null;
  const slants: number[] = [];
  if (free === 'bend') {
    stations.forEach((st, i) => {
      st.o = (i % 2) * bend;
    });
  } else {
    // Slant the free bridges one by one, left to right: a bridge keeps its slant only if the run before it keeps `LAVA_MIN` along its far edge.
    const sl = (w / 2) * slant;
    stations.forEach((st, i) => {
      if (st.a === st.b || st.a <= lo || st.b >= hi || st.b - st.a !== 4 || doorways.some(([d0, d1]) => d0 < st.b && d1 > st.a)) return;
      const prev = stations[i - 1]!;
      const next = stations[i + 1]!;
      const before = st.a - prev.b + sl - prev.s;
      const after = next.a + next.s - st.b - sl;
      if (before < LAVA_MIN || after < LAVA_MIN) return;
      st.s = sl;
    });
    if (stations.every((st) => st.s === 0)) return null;
  }
  runs.forEach(([a, b], k) => {
    const l = stations[k]!;
    const rr = stations[k + 1]!;
    const lo0 = b0 + sgn * l.o;
    const lo1 = b0 + sgn * rr.o;
    const pts = [toXZ(a, lo0), toXZ(b, lo1), toXZ(b + rr.s, lo1 + w), toXZ(a + l.s, lo0 + w)];
    // The far (upper) edge runs from the left station's slanted edge to the right's; the lower edge from the run's own ends.
    pieces.push({ rect: box(pts), outline: anticlockwise(pts) });
  });
  // The bridges (floor spans that cross the band): their bounds hold the slanted floor, and the slant is each one's.
  const bridgeList = floor
    .map((sp, i) => ({ sp, st: stations[i + (first[0] <= lo + 1e-9 ? 1 : 0)]! }))
    .filter(({ sp }) => isBridge(sp))
    .map(({ sp: [a, b], st }) => {
      const across = free === 'bend' ? [Math.min(b0, b0 + sgn * bend), Math.max(b1, b1 + sgn * bend)] : [b0, b1];
      const [v0, v1] = [across[0]!, across[1]!];
      const [u0, u1] = [a + Math.min(0, st.s), b + Math.max(0, st.s)];
      return { rect: d % 2 === 0 ? { x0: u0, z0: v0, x1: u1, z1: v1 } : { x0: v0, z0: u0, x1: v1, z1: u1 }, slant: st.s };
    });
  const sortedPieces = [...pieces].sort((p, q) => byZX(p.rect, q.rect));
  const sortedBridges = [...bridgeList].sort((p, q) => byZX(p.rect, q.rect));
  slants.push(...sortedBridges.map((x) => x.slant));
  return {
    rects: sortedPieces.map((p) => p.rect),
    bridges: sortedBridges.map((x) => x.rect),
    shape: free,
    outlines: sortedPieces.map((p) => p.outline),
    ...(free === 'diagonal' ? { slants } : {}),
  };
}

/** A pit in `r` with its centre band on side `d`: one rect, the bands `LAVA_BAND` but the centre side's `2 * dry`; null when an extent is under `PIT_MIN`. */
function pit(r: Rect, d: number, dry: number): Rect | null {
  const p: Rect = {
    x0: r.x0 + (d === 3 ? 2 * dry : LAVA_BAND),
    z0: r.z0 + (d === 2 ? 2 * dry : LAVA_BAND),
    x1: r.x1 - (d === 1 ? 2 * dry : LAVA_BAND),
    z1: r.z1 - (d === 0 ? 2 * dry : LAVA_BAND),
  };
  return p.x1 - p.x0 >= PIT_MIN && p.z1 - p.z0 >= PIT_MIN ? p : null;
}
