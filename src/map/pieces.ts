/**
 * Free Brushes, Stage 0 prototype (docs/plans/free-brushes.md): the Map Compiler's vector pass on **pieces**, convex polygons seen from
 * above, as the raster's rectangles become once a free Brush touches them. Nothing calls it yet; Stage 2 builds on it.
 *
 * A cut uses half-planes only: a convex piece minus a convex cutter is at most one piece per cutter edge (the part outside that edge and
 * inside every edge before it). Only `+ − × ÷` on doubles, so every peer cuts alike. Each new edge lies on the cutter's edge line.
 * Every polygon here winds counter-clockwise seen from above in (x, z): its signed area (Σ x·z' − x'·z) / 2 is positive, its inside on
 * the left of each edge.
 */

export interface Pt {
  readonly x: number;
  readonly z: number;
}
export type Poly = readonly Pt[];

/** Points this close (m) are one; a piece thinner than AREA_EPS (m²) is nothing. */
const EPS = 1e-9;
const AREA_EPS = 1e-6;

/** Twice the signed area: positive for counter-clockwise. */
export function area2(p: Poly): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]!;
    a += p[i]!.x * q.z - q.x * p[i]!.z;
  }
  return a;
}

/** `p` wound counter-clockwise. */
export const ccw = (p: Poly): Poly => (area2(p) < 0 ? [...p].reverse() : p);

/** Which side of the line a → b `p` lies: positive on the left. */
const side = (a: Pt, b: Pt, p: Pt): number => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);

/** `p` with repeated corners and corners on a straight run dropped. */
function tidy(p: Pt[]): Pt[] {
  let out = p.filter((v, i) => {
    const w = p[(i + 1) % p.length]!;
    return Math.abs(v.x - w.x) > EPS || Math.abs(v.z - w.z) > EPS;
  });
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length]!;
      const b = out[i]!;
      const c = out[(i + 1) % out.length]!;
      const len = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      if (Math.abs(side(a, c, b)) / len < EPS) {
        out = out.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/** The part of convex `p` on the left of the line a → b (`left` false: on the right), or null when none of it is. */
export function clip(p: Poly, a: Pt, b: Pt, left = true): Pt[] | null {
  const out: Pt[] = [];
  const s = (v: Pt) => (left ? side(a, b, v) : -side(a, b, v));
  for (let i = 0; i < p.length; i++) {
    const u = p[i]!;
    const v = p[(i + 1) % p.length]!;
    const su = s(u);
    const sv = s(v);
    if (su >= 0) out.push(u);
    if ((su > 0 && sv < 0) || (su < 0 && sv > 0)) {
      const t = su / (su - sv);
      out.push({ x: u.x + (v.x - u.x) * t, z: u.z + (v.z - u.z) * t });
    }
  }
  const t = tidy(out);
  return t.length >= 3 && area2(t) > AREA_EPS ? t : null;
}

/** Bounds from above: min x, max x, min z, max z. */
const bounds = (p: Poly): [number, number, number, number] => [Math.min(...p.map((v) => v.x)), Math.max(...p.map((v) => v.x)), Math.min(...p.map((v) => v.z)), Math.max(...p.map((v) => v.z))];

/** Convex `piece` minus convex `cutter`: at most one piece per cutter edge, in cutter edge order. */
export function subtract(piece: Poly, cutter: Poly): Pt[][] {
  const [ax0, ax1, az0, az1] = bounds(piece);
  const [bx0, bx1, bz0, bz1] = bounds(cutter);
  if (ax1 <= bx0 + EPS || bx1 <= ax0 + EPS || az1 <= bz0 + EPS || bz1 <= az0 + EPS) return [[...piece]];
  const out: Pt[][] = [];
  let rest: Pt[] | null = [...piece];
  for (let i = 0; i < cutter.length && rest; i++) {
    const a = cutter[i]!;
    const b = cutter[(i + 1) % cutter.length]!;
    const outside = clip(rest, a, b, false);
    if (outside) out.push(outside);
    rest = clip(rest, a, b, true);
  }
  // What is left lies inside every cutter edge: under the cutter, so gone. Untouched (no part outside any edge): the piece is whole.
  return out;
}

/** Every piece of `pieces` minus `cutter`. */
export const cutAll = (pieces: readonly Poly[], cutter: Poly): Pt[][] => pieces.flatMap((p) => subtract(p, cutter));

/**
 * Convex `piece` minus convex `cutter`, radially: one piece per cutter edge, the part of `piece` outside that edge and between the two rays
 * from the cutter's middle (the mean of its corners) through the edge's ends. Each is convex (three half-planes and `piece`), and two
 * neighbours share the whole of the ray between them, so no piece is a long thin wedge running round the cutter, as `subtract`'s fan can be.
 */
export function subtractRadial(piece: Poly, cutter: Poly): Pt[][] {
  const [ax0, ax1, az0, az1] = bounds(piece);
  const [bx0, bx1, bz0, bz1] = bounds(cutter);
  if (ax1 <= bx0 + EPS || bx1 <= ax0 + EPS || az1 <= bz0 + EPS || bz1 <= az0 + EPS) return [[...piece]];
  const c = { x: cutter.reduce((s, p) => s + p.x, 0) / cutter.length, z: cutter.reduce((s, p) => s + p.z, 0) / cutter.length };
  const out: Pt[][] = [];
  for (let i = 0; i < cutter.length; i++) {
    const a = cutter[i]!;
    const b = cutter[(i + 1) % cutter.length]!;
    let p: Pt[] | null = clip(piece, c, a, true);
    if (p) p = clip(p, c, b, false);
    if (p) p = clip(p, a, b, false);
    if (p) out.push(p);
  }
  return out;
}

/** Every piece of `pieces` minus `cutter`, radially (`subtractRadial`). */
export const cutAllRadial = (pieces: readonly Poly[], cutter: Poly): Pt[][] => pieces.flatMap((p) => subtractRadial(p, cutter));

/** The convex hull of `pts`, counter-clockwise, from the lowest-then-leftmost corner (Andrew's monotone chain). */
export function hull(pts: readonly Pt[]): Pt[] {
  const s = [...pts].sort((p, q) => p.x - q.x || p.z - q.z);
  const half = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const p of list) {
      while (h.length >= 2 && side(h[h.length - 2]!, h[h.length - 1]!, p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(s), ...half([...s].reverse())];
}

/** The least width of convex `p`: across it square to its edge where it is thinnest (the least, over edges, of the farthest corner from that edge's line). */
export function width(p: Poly): number {
  let least = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < EPS) continue;
    let far = 0;
    for (const v of p) far = Math.max(far, side(a, b, v) / len);
    least = Math.min(least, far);
  }
  return least;
}

const same = (u: Pt, v: Pt) => Math.abs(u.x - v.x) < 1e-7 && Math.abs(u.z - v.z) < 1e-7;

/** Whether `p` (counter-clockwise) is convex: no corner turns right. */
export function convex(p: Poly): boolean {
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const c = p[(i + 2) % p.length]!;
    if (side(a, b, c) < -1e-9) return false;
  }
  return true;
}

/** The union of convex `a` and `b` when they share a whole edge (a's u → v is b's v → u) and the union is convex; else null. */
export function join(a: Poly, b: Poly): Pt[] | null {
  for (let i = 0; i < a.length; i++) {
    const u = a[i]!;
    const v = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) {
      if (!same(b[j]!, v) || !same(b[(j + 1) % b.length]!, u)) continue;
      // a from v round to u, then b from after u round to before v.
      const out: Pt[] = [];
      for (let k = 0; k < a.length; k++) out.push(a[(i + 1 + k) % a.length]!);
      for (let k = 2; k < b.length; k++) out.push(b[(j + k) % b.length]!);
      const t = tidy(out);
      return convex(t) ? t : null;
    }
  }
  return null;
}

/**
 * Join pieces two at a time wherever they share a whole edge and the union is convex, thinnest first, until none joins: slivers go into a
 * neighbour, and the fan of pieces a cut leaves closes up where it can. Deterministic: ties go to the lower index.
 */
export function joinAll(pieces: readonly Poly[]): Pt[][] {
  const out = pieces.map((p) => [...p]);
  for (;;) {
    const order = out.map((p, i) => ({ i, w: width(p) })).sort((x, y) => x.w - y.w || x.i - y.i);
    let done = false;
    for (const { i } of order) {
      for (let j = 0; j < out.length && !done; j++) {
        if (j === i) continue;
        const u = join(out[i]!, out[j]!);
        if (!u) continue;
        out[Math.min(i, j)] = u;
        out.splice(Math.max(i, j), 1);
        done = true;
      }
      if (done) break;
    }
    if (!done) return out;
  }
}
