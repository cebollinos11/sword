/**
 * `planFloor`'s angled Passages (free Brushes, Stage 12, docs/plans/free-brushes.md). An L joins two Halls in diagonally neighbouring lattice cells through a corner cell
 * held empty for it; by the tier's `angledPercent` it turns angled, after every Hall has its final rect and shape. Either it runs end to end at 45 degrees from a slanted
 * side of one octagonal Hall to the facing one of the other (`diagonalPieces`), or its legs stop short of the corner and a 45 degree stretch joins them (`bentPieces`).
 * S and Z Passages stay square: their first leg spans too little for a 45 degree leg.
 *
 * Every wall off the axes has `x + z` or `x - z` odd, so it keeps 0.71 m off the fields' dots, and every corner lies on the 0.5 m grid.
 */
import type { GroundPoint, Side } from '../../../map/source';
import { ANGLED_HALF, ANGLED_MIN, DIAG_SIDE, MAX_SLOPE, MIN_LEG, PASSAGE_CLEAR } from '../dims';
import { anticlockwise, boundsOf, polygonsApart, rectCorners } from '../geometry';
import { DIRS, SIDES } from '../lattice';
import type { DelverPassage, PassagePiece } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

const even = (v: number): boolean => (((v % 2) + 2) % 2) === 0;
const boundsOfPoints = (o: readonly GroundPoint[]) => ({ x0: Math.min(...o.map((c) => c.x)), z0: Math.min(...o.map((c) => c.z)), x1: Math.max(...o.map((c) => c.x)), z1: Math.max(...o.map((c) => c.z)) });

/** Whether angled floor `o` keeps `PASSAGE_CLEAR` from every Hall (but those of `ends`, which it need only not overlap) and every Passage but `n`. */
export function clearOfAll(b: FloorBuilder, n: number, o: readonly GroundPoint[], ends: readonly number[]): boolean {
  const halls = b.halls.every((h, k) => polygonsApart(o, b.hallOutline[k] ?? rectCorners(h.rect), ends.includes(k) ? 0 : PASSAGE_CLEAR));
  return halls && b.plannedPassages.every((p, m) => m === n || p.pieces.every((q) => polygonsApart(o, q.outline ?? rectCorners(q.rect), PASSAGE_CLEAR)));
}

/**
 * The side of outline `o` that faces the diagonal (`sx`, `sz`): its line (`s` = sx x + sz z) and its extent across (`lo` to `hi` in t = sx x - sz z); undefined when the
 * outline reaches farthest that way at one corner only, or its far side there is not at 45 degrees.
 */
function slantedSide(o: readonly GroundPoint[], sx: number, sz: number): { s: number; lo: number; hi: number } | undefined {
  const s = Math.max(...o.map((c) => sx * c.x + sz * c.z));
  const on = o.filter((c) => sx * c.x + sz * c.z === s).map((c) => sx * c.x - sz * c.z);
  return on.length < 2 ? undefined : { s, lo: Math.min(...on), hi: Math.max(...on) };
}

/**
 * A diagonal Passage's one piece, from a slanted side of `p`'s Hall `a` to the facing one of Hall `b`, heading (`sx`, `sz`): level, `2 * ANGLED_HALF` across in x +- z, its
 * centre line on the even value nearest the middle of both sides, each side holding it with `DIAG_SIDE` to spare. Undefined when it does not fit.
 */
function diagonalPieces(b: FloorBuilder, n: number, p: DelverPassage, sx: number, sz: number): PassagePiece[] | undefined {
  const [oa, ob] = [b.hallOutline[p.a], b.hallOutline[p.b]];
  if (!oa || !ob || p.ya !== p.yb) return undefined;
  const from = slantedSide(oa, sx, sz);
  const back = slantedSide(ob, -sx, -sz);
  if (!from || !back) return undefined;
  // Hall b's side in the same frame: its line s is the negation, and across (-sx x - (-sz) z) the negation too.
  const to = { s: -back.s, lo: -back.hi, hi: -back.lo };
  const lo = Math.max(from.lo, to.lo) + ANGLED_HALF + DIAG_SIDE;
  const hi = Math.min(from.hi, to.hi) - ANGLED_HALF - DIAG_SIDE;
  const mid = (from.lo + from.hi + to.lo + to.hi) / 4;
  const first = 2 * Math.ceil(lo / 2);
  let t: number | undefined;
  for (let v = first; v <= hi; v += 2) if (t === undefined || Math.abs(v - mid) < Math.abs(t - mid)) t = v;
  if (t === undefined || to.s <= from.s) return undefined;
  const at = (s: number, across: number): GroundPoint => ({ x: (sx * (s + across)) / 2, z: (sz * (s - across)) / 2 });
  const outline = anticlockwise([at(from.s, t - ANGLED_HALF), at(to.s, t - ANGLED_HALF), at(to.s, t + ANGLED_HALF), at(from.s, t + ANGLED_HALF)]);
  if (!clearOfAll(b, n, outline, [p.a, p.b])) return undefined;
  return [{ rect: boundsOfPoints(outline), corner: false, axis: 'x', from: p.sideA, to: p.sideB, y0: p.ya, y1: p.yb, outline, line: [at(from.s, t), at(to.s, t)] }];
}

/**
 * An L's pieces bent: its two legs stopped `k` m short of the corner point, and between them the 45 degree stretch with its two mitres, one convex six-cornered floor. The
 * longest `k` that leaves each leg its least length (`MIN_LEG`, the sloped one what `MAX_SLOPE` asks), has the walls on odd values of x +- z and keeps clear of everything, down
 * to `ANGLED_MIN`; undefined when none does.
 */
function bentPieces(b: FloorBuilder, n: number, p: DelverPassage): PassagePiece[] | undefined {
  const [first, corner, last] = p.pieces as [PassagePiece, PassagePiece, PassagePiece];
  const h = b.half;
  const c = { x: (corner.rect.x0 + corner.rect.x1) / 2, z: (corner.rect.z0 + corner.rect.z1) / 2 };
  const u = DIRS[SIDES.indexOf(first.to)]!;
  const v = DIRS[SIDES.indexOf(last.to)]!;
  const lengthOf = (q: PassagePiece) => (q.axis === 'x' ? q.rect.x1 - q.rect.x0 : q.rect.z1 - q.rect.z0);
  const spare = (q: PassagePiece) => lengthOf(q) + h - (q.y0 === q.y1 ? MIN_LEG : Math.abs(q.y1 - q.y0) / MAX_SLOPE);
  /** The point `along` m along the first leg's heading and `across` m along the second's from the corner point. */
  const at = (along: number, across: number): GroundPoint => ({ x: c.x + u.di * along + v.di * across, z: c.z + u.dj * along + v.dj * across });
  const most = Math.floor(Math.min(spare(first), spare(last)) - (ANGLED_HALF - h));
  let k = even(most - c.x - c.z) ? most : most - 1;
  for (; k >= ANGLED_MIN; k -= 2) {
    // The mitres: where the legs' walls meet the diagonal's, `ANGLED_HALF - h` either side of the bend.
    const near = k + ANGLED_HALF - h;
    const far = k - ANGLED_HALF + h;
    const outline = anticlockwise([at(-near, -h), at(-far, -h), at(h, far), at(h, near), at(-h, near), at(-near, h)]);
    if (!clearOfAll(b, n, outline, [])) continue;
    /** Leg `q` (of heading `d`) ending `near` m short of the corner point instead of at the corner square. */
    const cut = (q: PassagePiece, atStart: boolean): PassagePiece => {
      const d = atStart ? v : u;
      const end = d.di !== 0 ? c.x + (atStart ? 1 : -1) * d.di * near : c.z + (atStart ? 1 : -1) * d.dj * near;
      const low = atStart ? d.di + d.dj > 0 : d.di + d.dj < 0;
      const key = d.di !== 0 ? (low ? 'x0' : 'x1') : low ? 'z0' : 'z1';
      return { ...q, rect: { ...q.rect, [key]: end } };
    };
    const middle: PassagePiece = { ...corner, rect: boundsOfPoints(outline), outline, line: [at(-k, 0), at(0, k)] };
    return [cut(first, false), middle, cut(last, true)];
  }
  return undefined;
}

/** 7f'. Each L, by the tier's `angledPercent`, turns diagonal or bent where either fits. With no weight nothing is picked. */
export function anglePassages(b: FloorBuilder): void {
  const list = b.t.angledPercent;
  if (!list || list.length === 0) return;
  const percent = list[Math.min(b.tier, list.length) - 1]!;
  if (percent <= 0) return;
  b.plannedPassages.forEach((p, n) => {
    // (The Mirror Hall's Passage stays flat and square: its Door locks.)
    if (b.kind[p.a] === 'Mirror' || b.kind[p.b] === 'Mirror') return;
    if (p.shape !== 'L' || b.pick(n, SALT.angled, 100) >= percent) return;
    const u = DIRS[SIDES.indexOf(p.pieces[0]!.to)]!;
    const v = DIRS[SIDES.indexOf(p.pieces[2]!.to)]!;
    const straight = diagonalPieces(b, n, p, u.di + v.di, u.dj + v.dj);
    const pieces = straight ?? bentPieces(b, n, p);
    if (!pieces) return;
    b.plannedPassages[n] = { ...p, rect: boundsOf(pieces), pieces, shape: straight ? 'diagonal' : 'bent' };
    // A diagonal Passage opens its Halls' slanted sides itself: the flat doorways the L wanted go.
    if (straight) {
      for (const [hall, side] of [[p.a, p.sideA], [p.b, p.sideB]] as readonly (readonly [number, Side])[]) delete b.doors[hall]![side];
    }
  });
}
