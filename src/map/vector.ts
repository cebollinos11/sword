/**
 * Free Brushes, Stage 2 (docs/plans/free-brushes.md): the Map Compiler's **vector pass**. `compileDraft` (`compile.ts`) hands it the
 * raster's rectangles once a source holds a free Brush (an `outline`) or a free Wall (a slanted leg, or `via`); a source with neither never
 * comes here, so it compiles to the same bytes as before.
 *
 *  1. Each raster rectangle becomes a **piece**: a convex polygon at a level, owned by its Brush.
 *  2. The free Brushes in paint order (an Enclosure once for its floor and once for its roof: Stage 9): one at place k at level y cuts radially (`subtractRadial`) every piece at y owned by a Brush before
 *     it (a Platform every piece at or under its top, but under a later Hole at its top: Stage 3), then lays its outline (a Hole lays
 *     nothing; a Platform its solid, `platformSolid`), itself cut by every later rect Brush that lays floor or a Hole at y or a Platform over
 *     y, and by every Ramp whose wedge holds y and every Block, whatever their order (the raster's `cutBelow`).
 *  2b. **A free Ramp's wedge** (Stage 4) cuts every piece at a level from its foot to under its head by the hull of its slices, radially, and
 *     the part inside the hull that no slice covers is put back; a floor left in its way is refused.
 *  3. **Free-standing Walls cut the floor**: each leg of a Wall or Rail splits along its line every piece at a level it stands over whose
 *     inside it crosses, so the leg lies on Walk Surface edges, where the navmesh's portal probe sees it.
 *  4. A Brush's pieces at a level join wherever they share a whole edge, the union is convex and no leg lies along that edge (thinnest first).
 *  5. **Faces** from the pieces, on `floorFaces`'s rules (see `pieceFaces`), and a free Ramp's sides (`freeRampSides`).
 *
 * Only `+ − × ÷` and comparisons on doubles, no trig, every tie broken by Brush order then piece order: deterministic on every peer.
 */
import * as DMath from '../detMath';
import { ceilingRoom, inRoom, isFree, isFreeRamp, rampHeight, rampSlices, SIDES, type Brush, type PlatformBrush, type RampBrush, type Rect, type Side } from './source';
import type { WallSegment } from '../tuning';
import { area2, crosses, hull, inside, intersect, joinAll, split, subtractRadial, width, type Pt } from './pieces';
import type { CompileWarning } from './compile';

/** Heights this close (m) are equal. */
const EPS = 1e-9;
/** Points this close (m) to a line lie on it. */
const ON_LINE = 1e-6;
/** How far (m) beyond an edge's middle a face looks across it. */
const LOOK = 1e-3;
/** A piece narrower than this (m) is a sliver (`levels.ts`'s trace step). */
export const SLIVER = 0.25;
/** The navmesh makes no walk Link across a shared edge shorter than this (m): 2 × `fighter.radius`. */
export const LINK_EDGE = 0.7;

/** A convex polygon at a level (index into `levels`), owned by a Brush (its index in the source). */
export interface Piece {
  readonly poly: Pt[];
  readonly l: number;
  readonly owner: number;
}

/** A face Wall found from the pieces: `a` to `b`, the side of its owner's floor it stands on (n, e, s or w on the axes, `f` off them). */
export interface VectorFace {
  readonly owner: number;
  readonly side: Side | 'f';
  readonly a: Pt;
  readonly b: Pt;
  readonly bottom: number;
  readonly top: number;
}

/** A Wall's or Rail's leg and its heights. */
export interface Leg {
  readonly a: Pt;
  readonly b: Pt;
  readonly bottom: number;
  readonly top: number;
}

export interface VectorInput {
  readonly brushes: readonly Brush[];
  readonly levels: readonly number[];
  readonly stepUp: number;
  /** A body's height. */
  readonly height: number;
  /** Half the field's side (m): nothing is looked at beyond the field's edge, as the raster looks at no cell beyond it. */
  readonly half: number;
  /** How far (m) a face reaches under the floor it rises from. */
  readonly below: number;
  /** The raster's rectangles, per Brush: each at level index `l`. */
  readonly rects: readonly (readonly { readonly l: number; readonly rect: Rect }[])[];
  readonly legs: readonly Leg[];
  /** The heights each Brush lays floor at (`floorLevels`). */
  readonly floorLevels: (b: Brush) => number[];
  /**
   * A mirrored source whose every Brush has its half turn as its twin: each Brush's twin's index. The pieces east of the centre line are kept
   * and turned for the west, so the Walk Surfaces are the map's own half turn as the raster's are (`mergeRuns`); cut in paint order, the two
   * halves would be pieced differently.
   */
  readonly twinOf?: readonly number[];
  /** Throw MapCompileError naming `brushes`. */
  readonly refuse: (message: string, brushes: string[]) => never;
}

export interface VectorResult {
  /** Each Brush's pieces, in order. */
  readonly byBrush: Piece[][];
  /** The face pieces found from the pieces (to merge with the Ramps' sides). */
  readonly faces: VectorFace[];
  /** Brushes (index + 1) with an open edge over nothing. */
  readonly overNothing: Set<number>;
  /** Each Brush's skirts along a free Ramp's open sides (Stage 4): none but a free Ramp's. */
  readonly skirts: WallSegment[][];
  /** The floors at (x, z) as [height, owner + 1], into `out`. */
  readonly floorsAt: (x: number, z: number, out: [number, number][]) => void;
}

export const rectPoly = (r: Rect): Pt[] => [
  { x: r.x0, z: r.z0 },
  { x: r.x1, z: r.z0 },
  { x: r.x1, z: r.z1 },
  { x: r.x0, z: r.z1 },
];

const polyOf = (b: Brush): Pt[] => (isFree(b) ? [...b.outline] : rectPoly((b as { rect: Rect }).rect));

/** The bounds of `p`: min x, max x, min z, max z. */
const boundsOf = (p: readonly Pt[]): [number, number, number, number] => {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const v of p) {
    if (v.x < x0) x0 = v.x;
    if (v.x > x1) x1 = v.x;
    if (v.z < z0) z0 = v.z;
    if (v.z > z1) z1 = v.z;
  }
  return [x0, x1, z0, z1];
};

/** Which side (m) of the line a → b `p` lies: positive on the left, as a distance. */
function offLine(a: Pt, b: Pt, p: Pt): number {
  const len = DMath.hypot(b.x - a.x, b.z - a.z) || 1;
  return ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / len;
}

/** How much of segment u → v the segment p → q covers, both on one line (0 when they are not on one line). */
function overlapOnLine(u: Pt, v: Pt, p: Pt, q: Pt): number {
  if (Math.abs(offLine(u, v, p)) > ON_LINE || Math.abs(offLine(u, v, q)) > ON_LINE) return 0;
  const len = DMath.hypot(v.x - u.x, v.z - u.z);
  if (len < EPS) return 0;
  const t = (w: Pt) => ((w.x - u.x) * (v.x - u.x) + (w.z - u.z) * (v.z - u.z)) / len;
  const [s0, s1] = [Math.min(t(p), t(q)), Math.max(t(p), t(q))];
  return Math.max(0, Math.min(len, s1) - Math.max(0, s0));
}

/** The shapes of the Holes after Brush k at its top (a Platform's), in order. */
const laterHoles = (brushes: readonly Brush[], k: number): Pt[][] => {
  const top = (brushes[k] as PlatformBrush).top;
  return brushes.flatMap((h, m) => (m > k && h.kind === 'hole' && h.y === top ? [polyOf(h)] : []));
};

/**
 * What Platform k stands as, seen from above: its shape less every later Hole at its top, which takes it away wholly there (the floors
 * under it stay, so a pit through it reaches them), as `paint`'s hole masks do for a rect one. Convex pieces.
 */
export function platformSolid(brushes: readonly Brush[], k: number): Pt[][] {
  let solid: Pt[][] = [polyOf(brushes[k]!)];
  for (const h of laterHoles(brushes, k)) solid = solid.flatMap((q) => subtractRadial(q, h));
  return solid;
}


export function vectorPass(inp: VectorInput, warnings: CompileWarning[]): VectorResult {
  const { brushes, levels, stepUp, height, legs, refuse } = inp;
  const levelOf = (y: number) => levels.indexOf(y);

  // 1. The raster's rectangles as pieces.
  let pieces: Piece[] = [];
  inp.rects.forEach((rs, k) => rs.forEach(({ l, rect }) => pieces.push({ poly: rectPoly(rect), l, owner: k })));

  // 2. The free Brushes in paint order.
  const layFree = (b: Extract<Brush, { outline?: unknown }> & { readonly outline: readonly Pt[] }, k: number, y: number) => {
    const platform = b.kind === 'platform';
    const l = levelOf(y);
    const out = b.outline;
    // A pillar (Stage 6: a Platform in an Enclosure to its ceiling) stands as a Block there does: it takes away the floors under its top and
    // leaves its room's roof whole, laying no top of its own. Its faces stand from the pieces round it (`pieceFaces`).
    const room = platform ? ceilingRoom(brushes, levels, b) : undefined;
    const pillar = room !== undefined;
    // As a Block in an Enclosure: under the Enclosure's floor only deadly ground (the abyss of a Delver Hall) may lie beneath it.
    if (room)
      for (const p of pieces) {
        const o = brushes[p.owner]!;
        const under = levels[p.l]! < room.y - EPS && o.kind !== 'hazard' ? intersect(p.poly, out) : null;
        if (under && Math.abs(area2(under)) > 1e-6)
          refuse(`Platform ${b.id} stands in Enclosure ${room.id} to its ceiling over ${o.id} (at ${levels[p.l]}): only deadly ground may lie under an Enclosure's floor beneath a pillar (move the floor or the Platform)`, [b.id, room.id, o.id]);
      }
    // A Platform takes away every floor before it at or under its top, but under a later Hole at its top (`platformSolid`): there the
    // piece's part inside it is put back, less the Holes before that one (so two Holes that overlap put it back once).
    const holes = platform && !pillar ? laterHoles(brushes, k) : [];
    let took = false;
    const next: Piece[] = [];
    for (const p of pieces) {
      // A pillar cuts whatever the order, as a Block does: the rect Brushes after it too (a free one after it, below).
      if ((platform ? levels[p.l]! > (pillar ? y - EPS : y + EPS) : p.l !== l) || (p.owner >= k && !pillar) || p.owner === k || !intersect(p.poly, out)) {
        next.push(p);
        continue;
      }
      took = true;
      for (const q of subtractRadial(p.poly, out)) next.push({ poly: q, l: p.l, owner: p.owner });
      const under = intersect(p.poly, out);
      holes.forEach((h, j) => {
        let back: Pt[][] = [];
        const first = under && intersect(under, h);
        if (first) back = [first];
        for (let i = 0; i < j; i++) back = back.flatMap((q) => subtractRadial(q, holes[i]!));
        for (const q of back) next.push({ poly: q, l: p.l, owner: p.owner });
      });
    }
    pieces = next;
    if (b.kind === 'hole') {
      // A Platform before it at this level was laid without it (its solid leaves it out): it took that Platform's top.
      took ||= brushes.some((o, m) => m < k && o.kind === 'platform' && o.top === y && !!intersect(polyOf(o), out));
      if (!took) warnings.push({ message: `Hole ${b.id} takes nothing away: no Brush before it lays floor at ${y} under it`, brush: b.id });
      return;
    }
    if (pillar) return;
    // Its outline (a Platform's solid), less what later rect Brushes and every Ramp, Block and free pillar (whatever its order, under its top) take from it.
    let own: Pt[][] = platform ? platformSolid(brushes, k) : [[...out]];
    brushes.forEach((c, m) => {
      if (m !== k && c.kind === 'platform' && isFree(c) && y < c.top - EPS && ceilingRoom(brushes, levels, c)) own = own.flatMap((o) => subtractRadial(o, c.outline));
    });
    brushes.forEach((c, m) => {
      // A free Ramp cuts after every free Brush is laid (2b).
      if (isFree(c) || isFreeRamp(c)) return;
      let cuts = false;
      if (c.kind === 'ramp') cuts = y >= c.lo - EPS && y < c.hi - EPS;
      else if (c.kind === 'block') {
        const room = ceilingRoom(brushes, levels, c);
        cuts = !room || y < c.top - EPS;
      } else if (m > k && c.kind === 'platform' && c.top > y - EPS) {
        // A Platform takes away what is under it but where a later Hole takes its top away (`paint` lays none of it there).
        for (const q of platformSolid(brushes, m)) own = own.flatMap((o) => subtractRadial(o, q));
        return;
      } else if (m > k) cuts = (c.kind === 'hole' && c.y === y) || inp.floorLevels(c).includes(y);
      if (cuts) own = own.flatMap((p) => subtractRadial(p, rectPoly((c as { rect: Rect }).rect)));
    });
    // What is left of it in a Ramp's way (`checkRampsClear`'s rule: the wedge has cut it from the Ramp's foot to its head).
    for (const r of brushes)
      if (r.kind === 'ramp' && !isFreeRamp(r) && y >= r.lo - EPS && y <= r.hi + height + EPS && own.some((p) => intersect(p, rectPoly(r.rect))))
        refuse(`${b.id} lays floor at ${y} in the way of Ramp ${r.id} (${r.lo} to ${r.hi})`, [r.id, b.id]);
    for (const p of own) pieces.push({ poly: p, l, owner: k });
  };
  brushes.forEach((b, k) => {
    if (!isFree(b)) return;
    // An Enclosure (Stage 9) lays two floors, as it is painted: its own, then its roof, each cutting only what lies at its height.
    for (const y of b.kind === 'enclosure' ? inp.floorLevels(b) : [b.kind === 'platform' ? b.top : b.y]) layFree(b, k, y);
  });

  // 2b. Each free Ramp's wedge, whatever its order (as a rect Ramp's cuts after painting): by the hull of its slices, the floor inside the
  // hull that no slice covers put back (Stage 0: the fewest pieces). Then nothing may lie in its way, from its foot to a body over its head.
  brushes.forEach((r) => {
    if (!isFreeRamp(r)) return;
    const slices = rampSlices(r);
    const h = hull(slices.flat());
    const next: Piece[] = [];
    for (const p of pieces) {
      const y = levels[p.l]!;
      const under = y >= r.lo - EPS && y < r.hi - EPS ? intersect(p.poly, h) : null;
      if (!under) {
        next.push(p);
        continue;
      }
      for (const q of subtractRadial(p.poly, h)) next.push({ poly: q, l: p.l, owner: p.owner });
      let back: Pt[][] = [under];
      for (const s of slices) back = back.flatMap((q) => subtractRadial(q, s));
      for (const q of back) next.push({ poly: q, l: p.l, owner: p.owner });
    }
    pieces = next;
    for (const p of pieces) {
      const y = levels[p.l]!;
      if (y >= r.lo - EPS && y <= r.hi + height + EPS && slices.some((s) => intersect(p.poly, s))) refuse(`${brushes[p.owner]!.id} lays floor at ${y} in the way of Ramp ${r.id} (${r.lo} to ${r.hi})`, [r.id, brushes[p.owner]!.id]);
    }
  });

  // 3. Free-standing Walls cut the floor along their legs.
  const legsAt = levels.map((y) => legs.filter((g) => g.bottom < y + height && g.top > y + stepUp));
  legsAt.forEach((ls, l) => {
    for (const g of ls) {
      const next: Piece[] = [];
      for (const p of pieces) {
        if (p.l !== l || !crosses(p.poly, g.a, g.b)) {
          next.push(p);
          continue;
        }
        for (const half of split(p.poly, g.a, g.b)) if (half) next.push({ poly: half, l, owner: p.owner });
      }
      pieces = next;
    }
  });

  // A mirrored map: the half east of the centre line, the west its half turn (after the join).
  const twinOf = inp.twinOf;
  if (twinOf) {
    const [south, north] = [{ x: 0, z: -2 * inp.half }, { x: 0, z: 2 * inp.half }];
    const east: Piece[] = [];
    for (const p of pieces)
      for (const q of crosses(p.poly, south, north) ? split(p.poly, south, north) : [p.poly]) if (q && q.reduce((t, c) => t + c.x, 0) > 0) east.push({ poly: q, l: p.l, owner: p.owner });
    pieces = east;
  }

  // 4. Join each Brush's pieces at a level, never across a leg.
  const walled = (l: number, u: Pt, v: Pt) => legsAt[l]!.some((g) => overlapOnLine(u, v, g.a, g.b) > ON_LINE);
  const byBrush: Piece[][] = brushes.map(() => []);
  for (let k = 0; k < brushes.length; k++) {
    levels.forEach((_, l) => {
      const mine = pieces.filter((p) => p.owner === k && p.l === l);
      if (mine.length === 0) return;
      const joined = mine.length === 1 ? [mine[0]!.poly] : joinAll(mine.map((p) => p.poly), (u, v) => !walled(l, u, v));
      for (const poly of joined) byBrush[k]!.push({ poly, l, owner: k });
    });
  }
  if (twinOf) {
    const turn = (q: Pt): Pt => ({ x: q.x === 0 ? 0 : -q.x, z: q.z === 0 ? 0 : -q.z });
    const east = byBrush.map((ps) => [...ps]);
    east.forEach((ps, k) => {
      for (const p of ps) byBrush[twinOf[k]!]!.push({ poly: p.poly.map(turn), l: p.l, owner: twinOf[k]! });
    });
  }
  const all = byBrush.flat();
  const bounds = all.map((p) => boundsOf(p.poly));

  // Slivers, and pieces the navmesh can cross into by no edge.
  const groupOf = (k: number): string | undefined => {
    const b = brushes[k]!;
    return b.kind === 'enclosure' ? b.group : undefined;
  };
  const at = (p: readonly Pt[]) => {
    const [x0, x1, z0, z1] = boundsOf(p);
    return `(${+((x0 + x1) / 2).toFixed(2)}, ${+((z0 + z1) / 2).toFixed(2)})`;
  };
  all.forEach((p, i) => {
    const id = brushes[p.owner]!.id;
    let shares = 0;
    let longest = 0;
    // The longest edge it shares with another piece of its room (a group: Stage 11c), whose floor goes on across it.
    let seam = 0;
    p.poly.forEach((u, e) => {
      const v = p.poly[(e + 1) % p.poly.length]!;
      if (walled(p.l, u, v)) return;
      all.forEach((q, j) => {
        if (j === i || q.l !== p.l) return;
        q.poly.forEach((s, f) => {
          const len = overlapOnLine(u, v, s, q.poly[(f + 1) % q.poly.length]!);
          if (len > ON_LINE) {
            shares++;
            longest = Math.max(longest, len);
            if (q.owner !== p.owner && groupOf(p.owner) !== undefined && groupOf(q.owner) === groupOf(p.owner)) seam = Math.max(seam, len);
          }
        });
      });
    });
    if (width(p.poly) < SLIVER && seam < LINK_EDGE) warnings.push({ message: `${id} leaves a sliver under ${SLIVER} m across at ${at(p.poly)}: no body walks it (widen it, or move the Brush that cuts it)`, brush: id });
    if (shares > 0 && longest < LINK_EDGE) warnings.push({ message: `${id}'s floor at ${at(p.poly)} meets the floor beside it only across edges under ${LINK_EDGE} m: the AI's navmesh cannot cross them`, brush: id });
  });

  /** The floors at (x, z) as [height, owner + 1]. */
  const floorsAt = (x: number, z: number, out: [number, number][]) => {
    out.length = 0;
    all.forEach((p, i) => {
      const [x0, x1, z0, z1] = bounds[i]!;
      if (x < x0 || x > x1 || z < z0 || z > z1) return;
      if (inside(p.poly, { x, z })) out.push([levels[p.l]!, p.owner + 1]);
    });
  };

  const { faces, overNothing } = pieceFaces(inp, all, floorsAt);
  const sides = freeRampSides(inp, floorsAt);
  return { byBrush, faces: [...faces, ...sides.faces], overNothing, skirts: sides.skirts, floorsAt };
}

/** The side letter of a face whose body looks out across it along (nx, nz): the owner's side facing the body, on the axes; else `f`. */
function faceSide(nx: number, nz: number): Side | 'f' {
  if (Math.abs(nz) < EPS) return nx > 0 ? 'w' : 'e';
  if (Math.abs(nx) < EPS) return nz > 0 ? 's' : 'n';
  return 'f';
}

/**
 * Faces from the pieces, on `floorFaces`'s rules. Each edge of a piece that is not deadly (and each Ramp's foot and head, as floors at its
 * `lo` and `hi`) is cut wherever another piece's, Ramp's or Block's edge meets its line, and each stretch is looked across at its middle,
 * `LOOK` beyond it. A floor there within a step of the edge's height: no face. Else the lowest floor above it, not an Enclosure's roof over
 * the body's own Enclosure, stands a face owned by its Brush, from `below` under the edge's floor to it; no floor at all (and no Block)
 * there is an open edge over nothing. A Ramp beyond counts only across its foot or head, as a floor at `lo` or `hi`; across its long side
 * the face is `rampSides`'s, so none is stood here.
 */
function pieceFaces(inp: VectorInput, all: readonly Piece[], floorsAt: (x: number, z: number, out: [number, number][]) => void): { faces: VectorFace[]; overNothing: Set<number> } {
  const { brushes, levels, stepUp } = inp;
  const ramps = brushes.flatMap((b, k) => (b.kind === 'ramp' ? [rampShape(b, k)] : []));
  const blocks = brushes.flatMap((b) => (b.kind === 'block' ? [rectPoly(b.rect)] : []));
  // The free pillars (Stage 6), which lay no floor: a face stands over every floor beside one, up to its top.
  const pillars = brushes.flatMap((b, k) => (b.kind === 'platform' && isFree(b) && ceilingRoom(brushes, levels, b) ? [{ k, poly: [...b.outline], top: b.top }] : []));
  // Every edge whose ends cut a stretch.
  const edges: [Pt, Pt][] = [];
  for (const p of [...all.map((q) => q.poly), ...ramps.flatMap((r) => r.polys), ...blocks, ...pillars.map((q) => q.poly)]) p.forEach((u, e) => edges.push([u, p[(e + 1) % p.length]!]));
  const edgeBounds = edges.map(([u, v]) => [Math.min(u.x, v.x), Math.max(u.x, v.x), Math.min(u.z, v.z), Math.max(u.z, v.z)] as const);
  const faces: VectorFace[] = [];
  const overNothing = new Set<number>();
  const seen: [number, number][] = [];
  /** Whether u → v lies on the line a → b and m (a point of it) on the segment a → b: a 180° spiral's foot and head share one line. */
  const onSegment = (a: Pt, b: Pt, u: Pt, v: Pt, m: Pt) => {
    if (Math.abs(offLine(a, b, u)) > ON_LINE || Math.abs(offLine(a, b, v)) > ON_LINE) return false;
    const len = DMath.hypot(b.x - a.x, b.z - a.z);
    const t = ((m.x - a.x) * (b.x - a.x) + (m.z - a.z) * (b.z - a.z)) / (len || 1);
    return t >= -ON_LINE && t <= len + ON_LINE;
  };

  /** Look out from the edge u → v (inside on its left) of a floor at `y` owned by `from` (a Brush index). */
  const lookOut = (u: Pt, v: Pt, y: number, from: number) => {
    const len = DMath.hypot(v.x - u.x, v.z - u.z);
    if (len < ON_LINE) return;
    const [nx, nz] = [(v.z - u.z) / len, -(v.x - u.x) / len];
    const ts = [0, 1];
    const [ex0, ex1, ez0, ez1] = [Math.min(u.x, v.x), Math.max(u.x, v.x), Math.min(u.z, v.z), Math.max(u.z, v.z)];
    edges.forEach(([p, q], i) => {
      const [x0, x1, z0, z1] = edgeBounds[i]!;
      if (x1 < ex0 - ON_LINE || x0 > ex1 + ON_LINE || z1 < ez0 - ON_LINE || z0 > ez1 + ON_LINE) return;
      const dp = offLine(u, v, p);
      const dq = offLine(u, v, q);
      const along = (w: Pt) => ((w.x - u.x) * (v.x - u.x) + (w.z - u.z) * (v.z - u.z)) / (len * len);
      if (Math.abs(dp) <= ON_LINE) ts.push(along(p));
      if (Math.abs(dq) <= ON_LINE) ts.push(along(q));
      if ((dp > ON_LINE && dq < -ON_LINE) || (dp < -ON_LINE && dq > ON_LINE)) {
        const w = { x: p.x + ((q.x - p.x) * dp) / (dp - dq), z: p.z + ((q.z - p.z) * dp) / (dp - dq) };
        ts.push(along(w));
      }
    });
    const cuts = [...new Set(ts.filter((t) => t >= 0 && t <= 1))].sort((a, b) => a - b);
    for (let n = 0; n + 1 < cuts.length; n++) {
      const [t0, t1] = [cuts[n]!, cuts[n + 1]!];
      if ((t1 - t0) * len < ON_LINE) continue;
      const tm = (t0 + t1) / 2;
      const m = { x: u.x + (v.x - u.x) * tm, z: u.z + (v.z - u.z) * tm };
      const q = { x: m.x + nx * LOOK, z: m.z + nz * LOOK };
      if (Math.abs(q.x) >= inp.half || Math.abs(q.z) >= inp.half) continue;
      const body = { x: m.x - nx * LOOK, z: m.z - nz * LOOK };
      floorsAt(q.x, q.z, seen);
      // A Ramp beyond: a floor across its foot or head; across its long side, `rampSides` stands the face.
      let longSide = false;
      for (const r of ramps) {
        if (!r.polys.some((p) => inside(p, q))) continue;
        const end = r.ends.find((e) => onSegment(e.a, e.b, u, v, m));
        if (end) seen.push([end.y, r.k + 1]);
        else if (r.sides.some(([a, b]) => onSegment(a, b, u, v, m))) longSide = true;
      }
      if (longSide) continue;
      let top = Infinity;
      let owner = 0;
      let level = false;
      for (const [h, o] of seen) {
        if (Math.abs(h - y) <= stepUp + EPS) {
          level = true;
          break;
        }
        // An Enclosure's roof is no ledge for a body inside its own rect (`floorFaces`).
        const e = brushes[o - 1]!;
        const roof = e.kind === 'enclosure' && h > e.y && inRoom(brushes, e, body.x, body.z);
        if (h > y && h < top && !roof) [top, owner] = [h, o];
      }
      if (level) continue;
      const pil = pillars.find((pl) => y < pl.top - EPS && inside(pl.poly, q));
      if (pil) [top, owner] = [pil.top, pil.k + 1];
      if (seen.length === 0 && !pil && !blocks.some((b) => inside(b, q))) overNothing.add(from + 1);
      if (owner === 0) continue;
      faces.push({ owner: owner - 1, side: faceSide(nx, nz), a: { x: u.x + (v.x - u.x) * t0, z: u.z + (v.z - u.z) * t0 }, b: { x: u.x + (v.x - u.x) * t1, z: u.z + (v.z - u.z) * t1 }, bottom: y - inp.below, top });
    }
  };

  for (const p of all) {
    if (brushes[p.owner]!.kind === 'hazard') continue;
    const y = levels[p.l]!;
    p.poly.forEach((u, e) => lookOut(u, p.poly[(e + 1) % p.poly.length]!, y, p.owner));
  }
  for (const r of ramps) for (const end of r.ends) lookOut(end.a, end.b, end.y, r.k);
  return { faces, overNothing };
}

/** A Ramp seen from above (rect or free): its shapes, its foot and head (each an edge with the Ramp on its left, at `lo` and `hi`), its long sides' edges. */
interface RampShape {
  readonly k: number;
  readonly polys: Pt[][];
  readonly ends: { readonly a: Pt; readonly b: Pt; readonly y: number }[];
  readonly sides: [Pt, Pt][];
}

function rampShape(r: RampBrush, k: number): RampShape {
  if (isFreeRamp(r)) {
    const n = r.left.length - 1;
    const sides: [Pt, Pt][] = [];
    for (let i = 0; i < n; i++) sides.push([r.left[i + 1]!, r.left[i]!], [r.right[i]!, r.right[i + 1]!]);
    return { k, polys: rampSlices(r), ends: [{ a: r.left[0]!, b: r.right[0]!, y: r.lo }, { a: r.right[n]!, b: r.left[n]!, y: r.hi }], sides };
  }
  const p = rectPoly(r.rect);
  /** The rect side `side` as an anticlockwise edge of the rect. */
  const edge = (side: Side): [Pt, Pt] => {
    const j = { s: 0, e: 1, n: 2, w: 3 }[side];
    return [p[j]!, p[(j + 1) % 4]!];
  };
  const down = ({ n: 's', s: 'n', e: 'w', w: 'e' } as const)[r.up];
  const [ha, hb] = edge(r.up);
  const [fa, fb] = edge(down);
  return { k, polys: [p], ends: [{ a: ha, b: hb, y: r.hi }, { a: fa, b: fb, y: r.lo }], sides: SIDES.filter((s) => s !== r.up && s !== down).map(edge) };
}

/**
 * A free Ramp's open sides (Stage 4), on `rampSides`'s rules: each slice's leg on each side, in steps of at most a step's rise along it, is
 * looked across 1 mm out (every 0.25 m at most). A floor beyond higher than the slope's lowest there by more than a step stands a face owned by it,
 * from a metre under the foot (the lowest such floor); else, where the step's top stands over the lowest floor beyond by more than a step, a
 * skirt `WALL_<ramp>_k<n>` from a metre under that floor to the top. Nothing beyond: no skirt (as a rect Ramp's side).
 */
function freeRampSides(inp: VectorInput, floorsAt: (x: number, z: number, out: [number, number][]) => void): { faces: VectorFace[]; skirts: WallSegment[][] } {
  const { brushes, stepUp, below } = inp;
  const faces: VectorFace[] = [];
  const skirts: WallSegment[][] = brushes.map(() => []);
  const seen: [number, number][] = [];
  const SAMPLE = 0.25;
  brushes.forEach((r, k) => {
    if (!isFreeRamp(r)) return;
    const n = r.left.length - 1;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const [y0, y1] = [rampHeight(r, i), rampHeight(r, i + 1)];
      const rise = y1 - y0;
      const steps = Math.max(1, Math.ceil(rise / stepUp - EPS));
      // Each leg from the foot's end to the head's, and which way is out (the left side on the left walking up).
      for (const [a, b, out] of [
        [r.left[i]!, r.left[i + 1]!, 1],
        [r.right[i]!, r.right[i + 1]!, -1],
      ] as const) {
        const len = DMath.hypot(b.x - a.x, b.z - a.z);
        const [nx, nz] = [(-(b.z - a.z) / len) * out, ((b.x - a.x) / len) * out];
        const at = (t: number): Pt => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        for (let s = 0; s < steps; s++) {
          const top = y0 + (rise * (s + 1)) / steps;
          const samples = Math.max(1, Math.ceil(len / steps / SAMPLE - EPS));
          let low = Infinity;
          for (let m = 0; m < samples; m++) {
            const [t0, t1] = [(s + m / samples) / steps, (s + (m + 1) / samples) / steps];
            const mid = at((t0 + t1) / 2);
            const q = { x: mid.x + nx * LOOK, z: mid.z + nz * LOOK };
            if (Math.abs(q.x) >= inp.half || Math.abs(q.z) >= inp.half) continue;
            floorsAt(q.x, q.z, seen);
            // The slope's lowest there, so a body on it meets the face wherever the floor beside is out of its step.
            const slope = y0 + rise * t0;
            let fTop = Infinity;
            let owner = 0;
            for (const [h, o] of seen) {
              // An Enclosure's roof over the Ramp inside it is no floor beside its slope (a step in from its side, which may lie on the room's edge).
              const e = brushes[o - 1]!;
              if (e.kind === 'enclosure' && h > e.y && inRoom(brushes, e, mid.x - nx * LOOK, mid.z - nz * LOOK)) continue;
              if (h < low) low = h;
              if (h > slope + stepUp + EPS && h < fTop) [fTop, owner] = [h, o];
            }
            if (owner) faces.push({ owner: owner - 1, side: faceSide(nx, nz), a: at(t0), b: at(t1), bottom: r.lo - below, top: fTop });
          }
          if (!(top > low + stepUp + EPS)) continue;
          skirts[k]!.push({ id: `WALL_${r.id}_k${count++}`, a: at(s / steps), b: at((s + 1) / steps), bottom: low - below, top });
        }
      }
    }
  });
  return { faces, skirts };
}

/**
 * Merge `faces` along each line, per owner, side and heights, and number them per owner and side: `WALL_<brush>_<side><n>`, in the order
 * owner, side (n, e, s, w, then f), line, heights, place along it.
 */
export function mergeVectorFaces(brushes: readonly Brush[], faces: readonly VectorFace[]): { id: string; owner: number; a: Pt; b: Pt; bottom: number; top: number }[] {
  const order: Record<Side | 'f', number> = { n: 0, e: 1, s: 2, w: 3, f: 4 };
  // A face's line, as its direction (pointing toward + x, or + z on an x line) and its offset; and its span along that direction.
  const keyed = faces.map((f) => {
    let [a, b] = [f.a, f.b];
    if (b.x < a.x - EPS || (Math.abs(b.x - a.x) <= EPS && b.z < a.z)) [a, b] = [b, a];
    const len = DMath.hypot(b.x - a.x, b.z - a.z);
    const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
    const off = a.x * dz - a.z * dx;
    const s0 = a.x * dx + a.z * dz;
    return { f, a, b, dx, dz, off, s0, s1: s0 + len };
  });
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  keyed.sort((p, q) => p.f.owner - q.f.owner || order[p.f.side] - order[q.f.side] || r6(p.dz) - r6(q.dz) || r6(p.dx) - r6(q.dx) || r6(p.off) - r6(q.off) || p.f.bottom - q.f.bottom || p.f.top - q.f.top || p.s0 - q.s0);
  const out: { id: string; owner: number; a: Pt; b: Pt; bottom: number; top: number }[] = [];
  const counts = new Map<string, number>();
  const sameLine = (p: (typeof keyed)[number], q: (typeof keyed)[number]) => q.f.owner === p.f.owner && q.f.side === p.f.side && r6(q.dx) === r6(p.dx) && r6(q.dz) === r6(p.dz) && r6(q.off) === r6(p.off) && q.f.bottom === p.f.bottom && q.f.top === p.f.top;
  for (let s = 0; s < keyed.length; ) {
    const p = keyed[s]!;
    let end = p.b;
    let s1 = p.s1;
    let e = s + 1;
    for (; e < keyed.length; e++) {
      const q = keyed[e]!;
      if (!sameLine(p, q) || q.s0 > s1 + ON_LINE) break;
      if (q.s1 > s1) [s1, end] = [q.s1, q.b];
    }
    const key = `${p.f.owner}${p.f.side}`;
    const n = counts.get(key) ?? 0;
    counts.set(key, n + 1);
    out.push({ id: `WALL_${brushes[p.f.owner]!.id}_${p.f.side}${n}`, owner: p.f.owner, a: p.a, b: end, bottom: p.f.bottom, top: p.f.top });
    s = e;
  }
  return out;
}

/** A piece's corners as a Walk Surface's points at height `y`, anticlockwise. */
export const piecePoints = (p: Piece, y: number) => (area2(p.poly) < 0 ? [...p.poly].reverse() : p.poly).map((v) => ({ x: v.x, y, z: v.z }));

export { polyOf };
