/**
 * `planFloor`'s step 7c (docs/plans/delver.md, Stage 7b): each plain Hall's shape (notches or a ring's core) and its pillars; free Brushes, Stage 6
 * (docs/plans/free-brushes.md): the pillars' shape (square, octagon or diamond), or cover pieces in their place; and Stages 11a to 11c: octagonal, round and cavern Halls.
 */
import type { GroundPoint, Rect } from '../../../map/source';
import { CAVERN_FLAT, CAVERN_PART, CAVERN_TRIES, CENTRE_KEEP, COLONNADE_ROW, COLONNADE_STEP, COVER_HALF, COVER_HIGH, COVER_LOW, DOOR_LANE, DOOR_SIDE, DECK_MIN, GALLERY_DEPTH, GALLERY_RAMP, GRID_STEP, LAVA_CENTRE, MARKER_KEEP, NOTCH_MIN, OCTAGON_CUT_MIN, OCTAGON_PART, oddDown, OUTLINE_KEEP, PILLARS_MIN, PILLAR_HALF, RING_BAND, ROUND_MIN_PART, ROUND_PART, SEAM_KEEP, WALL_GAP } from '../dims';
import { centreDry } from '../edges';
import { anticlockwise, apartBy, cavernOutline, CAVERN_CORNERS, ev, flatOf, insetBy, isConvex, keepsOff, octagonOutline, offSeams, outlinePieces, roundHallOutline, roundQuarter, ROUND_NUDGE, type CavernCorner, type Pt } from '../geometry';
import { SIDES } from '../lattice';
import { floorTheme } from '../theme';
import type { DelverCover, DelverGallery, DelverPit, FreeHallShape, HallShape, PillarLayout, PillarShape } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 7c. Shapes and pillars (docs/plans/delver.md, Stage 7b), after the kinds so the patrol points and markers read the final centres. A Hall with a
 * gallery, a feature (a split, a pit or a dais) or lava is neither shaped nor pillared. A shape is cut out of the Hall's rect by solids: notches in its corners (L, T, cross) or a core (ring).
 *
 * Free Brushes, Stage 11a: with a weight for it on this tier, a Hall may be an octagon instead: no solids, its Enclosure the rect with its corners cut (`cutCorners`). Its one
 * shape is picked with the others', but a Hall with a dais or with lava (not a Lava Bridge's) may take it too. A Hall where it does not fit stays a rect.
 *
 * Free Brushes, Stage 11b: and, with a weight of its own, a round Hall: the corners rounded in three sides each, 16 in all (`roundCorners`), held as the octagon is.
 * A ring gallery's Hall may be round too, its Decks cut again along the round wall (`roundRing`).
 *
 * Free Brushes, Stage 11c: and, with a weight of its own, a cavern: a rock and a nook walked into each corner (`walkCavern`), held as the octagon is.
 */
export function shapeHalls(b: FloorBuilder): void {
  const { t, tier, halls, galleryOf, featureOf, lavaOf, cageOf, frameOf, plannedPassages, half, pick, byWeight, hy } = b;
  const n = halls.length;
  b.hallShape = new Array<HallShape>(n).fill('rect');
  const hallShape = b.hallShape;
  b.hallSolids = halls.map(() => []);
  const hallSolids = b.hallSolids;
  b.hallOutline = new Array<GroundPoint[] | undefined>(n).fill(undefined);
  const hallOutline = b.hallOutline;
  b.hallPillars = halls.map(() => []);
  const hallPillars = b.hallPillars;
  b.hallLayout = new Array<PillarLayout | undefined>(n).fill(undefined);
  const hallLayout = b.hallLayout;
  b.hallPillarShape = new Array<Exclude<PillarShape, 'square'> | undefined>(n).fill(undefined);
  b.hallCover = new Array<DelverCover[] | undefined>(n).fill(undefined);
  /** A castle rolls no rock cavern and no diamond pillar. */
  const theme = floorTheme(b.theme);
  /** A per-tier list's entry for this Floor's tier (the last for the tiers after it). */
  const ofTier = (l: readonly number[]): number => l[Math.min(tier, l.length) - 1]!;
  const cover = t.pillars.cover;
  const coverPercent = cover ? ofTier(cover.percent) : 0;
  const shapeWeights = t.pillars.shapes ? [ofTier(t.pillars.shapes.square), ofTier(t.pillars.shapes.octagon), theme.diamonds ? ofTier(t.pillars.shapes.diamond) : 0] : null;
  // A corner's two sides (n 0, e 1, s 2, w 3) in corner order NE, SE, SW, NW; a T's side (n, e, s, w) notches the two corners that share it.
  const CORNER_SIDES = [[0, 1], [2, 1], [2, 3], [0, 3]] as const;
  const T_CORNERS = [[0, 3], [0, 1], [1, 2], [2, 3]] as const;
  const evenDown = (v: number): number => 2 * Math.floor(v / 2);
  const evenUp = (v: number): number => 2 * Math.ceil(v / 2);
  // Free Brushes, Stage 11a: the octagon's weight on this tier; at 0 it is no choice, and the pick is the other four's.
  const octagon = t.shapes.weights.octagon ? ofTier(t.shapes.weights.octagon) : 0;
  // Free Brushes, Stage 11b: and the round Hall's, the same way.
  const round = t.shapes.weights.round ? ofTier(t.shapes.weights.round) : 0;
  // Free Brushes, Stage 11c: and the cavern's.
  const cavern = theme.caverns && t.shapes.weights.cavern ? ofTier(t.shapes.weights.cavern) : 0;
  const free: readonly (readonly [FreeHallShape, number])[] = [['octagon', octagon], ['round', round], ['cavern', cavern]];
  const kinds: HallShape[] = ['L', 'T', 'cross', 'ring', ...free.filter(([, v]) => v > 0).map(([k]) => k)];
  const kindWeights = [t.shapes.weights.L, t.shapes.weights.T, t.shapes.weights.cross, t.shapes.weights.ring, ...free.map(([, v]) => v).filter((v) => v > 0)];
  /** The shape Hall `h` is rolled for, or null for none. */
  const wanted = (h: number): HallShape | null => (pick(h, SALT.shape, 100) < t.shapes.percent ? kinds[byWeight(h, SALT.shapeKind, kindWeights)]! : null);
  /** How far (m) Hall `h`'s centre stays from its free walls: `LAVA_CENTRE`, or a lava pit's dry square (`centreDry`), whose side the centre stands that near. */
  const rockKeep = (h: number): number => (b.lavaOf[h]?.kind === 'pit' ? centreDry(t, b.kind[h]) : LAVA_CENTRE);
  /**
   * Whether outline `o` holds Hall `h` and the boxes in it: on each side of it a flat as wide as a doorway and `DOOR_SIDE` each side of it, round every doorway there, the Hall's
   * centre `rockKeep` from every side and each box `OUTLINE_KEEP` from each slanted one.
   */
  const fits = (h: number, o: readonly GroundPoint[], boxes: readonly Rect[]): boolean => {
    const hall = halls[h]!;
    return (
      SIDES.every((side, d) => {
        const [lo, hi] = flatOf(o, side)!;
        return hi - lo >= 2 * (half + DOOR_SIDE) && hall.slots.every((sl) => sl.p === -1 || sl.d !== d || (sl.line - half - DOOR_SIDE >= lo && sl.line + half + DOOR_SIDE <= hi));
      }) && insetBy(o, hall.cx, hall.cz, rockKeep(h)) && boxes.every((q) => keepsOff(o, q, OUTLINE_KEEP))
    );
  };
  /** Half of Hall `h`'s shorter side. */
  const shortHalf = (h: number): number => Math.min(halls[h]!.rect.x1 - halls[h]!.rect.x0, halls[h]!.rect.z1 - halls[h]!.rect.z0) / 2;
  /**
   * Hall `h` as an octagon round the boxes it holds: its rect with every corner cut by one odd length, the longest that fits (`fits`; at most `OCTAGON_PART` of the shorter
   * half) or 2 m less (a pick), or undefined when not even `OCTAGON_CUT_MIN` fits.
   */
  const cutCorners = (h: number, boxes: readonly Rect[]): GroundPoint[] | undefined => {
    const r = halls[h]!.rect;
    const ok = (cut: number): boolean => fits(h, octagonOutline(r, cut), boxes);
    let cut = oddDown(OCTAGON_PART * shortHalf(h));
    while (cut >= OCTAGON_CUT_MIN && !ok(cut)) cut -= 2;
    if (cut < OCTAGON_CUT_MIN) return undefined;
    if (cut - 2 >= OCTAGON_CUT_MIN && pick(h, SALT.octagonCut, 2) === 1) cut -= 2;
    return octagonOutline(r, cut);
  };
  /**
   * Free Brushes, Stage 11b: Hall `h` as a round Hall round the boxes it holds: of `ROUND_NUDGE`'s radii from `ROUND_MIN_PART` to `ROUND_PART` of the shorter half, the longest
   * that fits (`fits`) or the one before it (a pick), or undefined when none fits.
   */
  const roundCorners = (h: number, boxes: readonly Rect[], also: (radius: number) => boolean = () => true): { corners: GroundPoint[]; radius: number } | undefined => {
    const [r, short] = [halls[h]!.rect, shortHalf(h)];
    const radii = [...ROUND_NUDGE.keys()].filter((rad) => rad >= ROUND_MIN_PART * short && rad <= ROUND_PART * short && fits(h, roundHallOutline(r, rad), boxes) && also(rad));
    if (radii.length === 0) return undefined;
    const radius = radii[radii.length - (radii.length > 1 && pick(h, SALT.roundRadius, 2) === 1 ? 2 : 1)]!;
    return { corners: roundHallOutline(r, radius), radius };
  };
  /**
   * Free Brushes, Stage 11c: Hall `h` as a cavern round the boxes it holds: a walk round its four corners (SE, NE, NW, SW), each picked from the larger of `CAVERN_CORNERS`' that
   * fit there (`CAVERN_PART`) after the ones before it: each side keeps a flat of `CAVERN_FLAT`, round every doorway on it with `DOOR_SIDE` each side, and centred on the
   * doorway where a Passage slopes down from it (such a one does not open the Hall's Wall itself, and an Enclosure's doorway is centred on its edge); the Hall's centre
   * stays `rockKeep` from the rock. The whole must cut into convex pieces (`outlinePieces`), its walls `OUTLINE_KEEP` and its seams `SEAM_KEEP` off the boxes. Undefined when `CAVERN_TRIES` walks
   * find none.
   */
  const walkCavern = (h: number, boxes: readonly Rect[]): GroundPoint[] | undefined => {
    const { rect: r, slots, cx, cz } = halls[h]!;
    // Each side's doorways as (from its low end, from its high end): the most a corner there may take; and whether its flat must be centred.
    const ends = SIDES.map((_, d) => {
      const [lo, hi] = d % 2 === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
      const held = slots.filter((sl) => sl.p !== -1 && sl.d === d);
      const centred = held.some((sl) => {
        const p = plannedPassages[sl.p]!;
        const [first, last] = [p.pieces[0]!, p.pieces[p.pieces.length - 1]!];
        return p.a === h && p.sideA === SIDES[d] ? first.y0 > first.y1 : last.y1 > last.y0;
      });
      return { long: hi - lo, low: Math.min(Infinity, ...held.map((sl) => sl.line - half - DOOR_SIDE - lo)), high: Math.min(Infinity, ...held.map((sl) => hi - sl.line - half - DOOR_SIDE)), centred };
    });
    // Each corner's two walls (n or s first, then e or w), and whether it lies at each one's low end.
    const at = [[2, false, 1, true], [0, false, 1, false], [0, true, 3, false], [2, true, 3, true]] as const;
    for (let n = 0; n < CAVERN_TRIES; n++) {
      const corners: CavernCorner[] = [];
      /** How much of side `d` its other corner (`low`: the low end's) has taken, if walked. */
      const taken = (d: number, low: boolean): number | undefined => {
        const k = at.findIndex(([ns, l0, ew, l1]) => (ns === d && l0 === low) || (ew === d && l1 === low));
        const c = corners[k];
        return c && (d % 2 === 0 ? c.a : c.b);
      };
      const fitsSide = (d: number, low: boolean, reach: number): boolean => {
        const e = ends[d]!;
        const other = taken(d, !low);
        return reach <= (low ? e.low : e.high) && e.long - reach - (other ?? CAVERN_FLAT) >= CAVERN_FLAT && (!e.centred || other === undefined || other === reach);
      };
      for (const [ns, l0, ew, l1] of at) {
        const k = corners.length;
        const rock = (c: CavernCorner): GroundPoint[] => cavernOutline(r, [0, 1, 2, 3].map(() => c)).slice(4 * k, 4 * k + 4);
        const fitting = CAVERN_CORNERS.filter((c) => fitsSide(ns, l0, c.a) && fitsSide(ew, l1, c.b) && rock(c).every((p) => (p.x - cx) ** 2 + (p.z - cz) ** 2 >= rockKeep(h) ** 2));
        const most = Math.max(0, ...fitting.map((c) => c.a + c.b));
        const larger = fitting.filter((c) => c.a + c.b >= CAVERN_PART * most);
        if (larger.length === 0) break;
        corners.push(larger[pick(h * 64 + 4 * n + k, SALT.cavern, larger.length)]!);
      }
      if (corners.length < 4) continue;
      const o = cavernOutline(r, corners);
      if (insetBy(o, cx, cz, rockKeep(h)) && boxes.every((q) => keepsOff(o, q, OUTLINE_KEEP) && offSeams(o, q, SEAM_KEEP)) && outlinePieces(o).every(isConvex)) return o;
    }
    return undefined;
  };
  /** Hall `h` with the free shape `want` round its boxes, or undefined when it does not fit. */
  const freeOutline = (want: HallShape | null, h: number, boxes: readonly Rect[]): GroundPoint[] | undefined =>
    want === 'octagon' ? cutCorners(h, boxes) : want === 'round' ? roundCorners(h, boxes)?.corners : want === 'cavern' ? walkCavern(h, boxes) : undefined;
  /**
   * Free Brushes, Stage 11b: Hall `h`, whose gallery `g` is a ring, as a round Hall of radius `radius`, its gallery cut again along the round wall: every Deck stands along its
   * wall's flat, the first wall's Ramp and the floor before it moved in to the flat's end, and each corner the Decks turn is Deck out to the wall (`rim`, fanned from the Decks'
   * inner corner to the round side). The ring's own fills stay. Null when the first Deck would be under `DECK_MIN` or miss a doorway of its wall.
   */
  const roundRing = (h: number, g: DelverGallery, radius: number): DelverGallery | null => {
    const hall = halls[h]!;
    const r = hall.rect;
    const walls = [g.side, ...g.wrap!.walls].map((s) => SIDES.indexOf(s));
    /** The strip `GALLERY_DEPTH` in from wall `d`, from `a` to `z` along it. */
    const strip = (d: number, a: number, z: number): Rect => {
      const across = d === 0 ? r.z1 - GALLERY_DEPTH : d === 2 ? r.z0 : d === 1 ? r.x1 - GALLERY_DEPTH : r.x0;
      return d % 2 === 0 ? { x0: a, z0: across, x1: z, z1: across + GALLERY_DEPTH } : { x0: across, z0: a, x1: across + GALLERY_DEPTH, z1: z };
    };
    const span = (d: number): [number, number] => (d % 2 === 0 ? [r.x0 + radius, r.x1 - radius] : [r.z0 + radius, r.z1 - radius]);
    const [lo, hi] = span(walls[0]!);
    const [a, z, r0] = g.end === 0 ? [lo, hi - GALLERY_RAMP, hi - GALLERY_RAMP] : [lo + GALLERY_RAMP, hi, lo];
    if (z - a < DECK_MIN || hall.slots.some((sl) => sl.p !== -1 && sl.d === walls[0] && (sl.line - half - DOOR_SIDE < a || sl.line + half + DOOR_SIDE > z))) return null;
    const rim: GroundPoint[][] = [];
    const quarter = roundQuarter(radius);
    for (let k = 0; k + 1 < walls.length; k++) {
      // The corner between two walls in turn, and the way into the Hall from it on each axis (as `ringOf`'s).
      const [ew, ns] = walls[k]! % 2 === 1 ? [walls[k]!, walls[k + 1]!] : [walls[k + 1]!, walls[k]!];
      const [x, sx] = ew === 1 ? [r.x1, -1] : [r.x0, 1];
      const [zz, sz] = ns === 0 ? [r.z1, -1] : [r.z0, 1];
      const at = ([u, v]: readonly [number, number]): GroundPoint => ({ x: x + sx * u, z: zz + sz * v });
      const inner = at([GALLERY_DEPTH, GALLERY_DEPTH]);
      // Along the round side, between the two Decks' ends: from the one that ends on the z wall to the one on the x wall.
      const edge = [at([radius, GALLERY_DEPTH]), ...quarter.map(at), at([GALLERY_DEPTH, radius])];
      for (let i = 0; i + 1 < edge.length; i++) {
        const [p, q] = [edge[i]!, edge[i + 1]!];
        if ((p.x - inner.x) * (q.z - inner.z) !== (q.x - inner.x) * (p.z - inner.z)) rim.push(anticlockwise([inner, p, q]));
      }
    }
    const decks = walls.slice(1).map((d) => strip(d, ...span(d)));
    return { ...g, deck: strip(walls[0]!, a, z), ramp: strip(walls[0]!, r0, r0 + GALLERY_RAMP), wrap: { walls: g.wrap!.walls, decks }, rim };
  };
  /** The doorways of Hall `h`'s Passages along their walls, with `DOOR_SIDE` m to each side. */
  const spansOf = (h: number) => halls[h]!.slots.filter((sl) => sl.p !== -1).map((sl) => ({ d: sl.d, lo: sl.line - half - DOOR_SIDE, hi: sl.line + half + DOOR_SIDE }));
  /** Pillars or cover for Hall `h` (any shape but the ring), by `percent` (its pick salted `salt`), `WALL_GAP` from every wall, solid and box of `boxes` (what else the Hall holds). */
  const stand = (h: number, percent: number, salt: number, boxes: readonly Rect[]): void => {
    const hall = halls[h]!;
    const shape = hallShape[h]!;
    const solids = hallSolids[h]!;
    const outline = hallOutline[h];
    if (shape === 'ring' || pick(h, salt, 100) >= percent) return;
    const r = hall.rect;
    const hw = (r.x1 - r.x0) / 2;
    const hd = (r.z1 - r.z0) / 2;
    const spans = spansOf(h);
    // Cover (Stage 6) stands on the grid's spots in place of pillars; no pick is made when the tier has none.
    const covered = coverPercent > 0 && pick(h, SALT.cover, 100) < coverPercent;
    const layout: PillarLayout = covered ? 'cover' : (['colonnade', 'grid'] as const)[byWeight(h, SALT.pillarLayout, [t.pillars.weights.colonnade, t.pillars.weights.grid])]!;
    const cx = hall.cx;
    const cz = hall.cz;
    const centres: Pt[] = [];
    if (layout === 'colonnade') {
      const alongX = hw >= hd;
      const [u0, u1, v0, v1, cu, cv] = alongX ? [r.x0, r.x1, r.z0, r.z1, cx, cz] : [r.z0, r.z1, r.x0, r.x1, cz, cx];
      const vS = evenDown(cv - COLONNADE_ROW);
      const vN = evenUp(cv + COLONNADE_ROW);
      let rows = 0;
      while (vS - 2 * rows - PILLAR_HALF >= v0 + WALL_GAP && vN + 2 * rows + PILLAR_HALF <= v1 - WALL_GAP) rows++;
      if (rows === 0) return;
      const o = 2 * pick(h, SALT.colonnadeRow, rows);
      const along: number[] = [];
      for (let c = ev(cu); c + PILLAR_HALF <= u1 - WALL_GAP; c += COLONNADE_STEP) if (c - PILLAR_HALF >= u0 + WALL_GAP) along.push(c);
      for (let c = ev(cu) - COLONNADE_STEP; c - PILLAR_HALF >= u0 + WALL_GAP; c -= COLONNADE_STEP) if (c + PILLAR_HALF <= u1 - WALL_GAP) along.push(c);
      for (const c of along) for (const v of [vS - o, vN + o]) centres.push(alongX ? { x: c, z: v } : { x: v, z: c });
    } else {
      const xs: number[] = [];
      const zs: number[] = [];
      for (let c = ev(cx) - GRID_STEP * Math.ceil((hw + GRID_STEP) / GRID_STEP); c <= r.x1; c += GRID_STEP) if (c - PILLAR_HALF >= r.x0 + WALL_GAP && c + PILLAR_HALF <= r.x1 - WALL_GAP) xs.push(c);
      for (let c = ev(cz) - GRID_STEP * Math.ceil((hd + GRID_STEP) / GRID_STEP); c <= r.z1; c += GRID_STEP) if (c - PILLAR_HALF >= r.z0 + WALL_GAP && c + PILLAR_HALF <= r.z1 - WALL_GAP) zs.push(c);
      for (const z of zs) for (const x of xs) centres.push({ x, z });
    }
    // A cover piece's spot is its grid spot 1 m along z (an even x, an odd z: its line keeps off the dots); its square is `COVER_HALF` round it.
    const hs = layout === 'cover' ? COVER_HALF : PILLAR_HALF;
    const spots = layout === 'cover' ? centres.map((c) => ({ x: c.x, z: c.z + 1 })) : centres;
    const keep: Rect = { x0: cx - MARKER_KEEP, z0: cz - MARKER_KEEP, x1: cx + MARKER_KEEP, z1: cz + MARKER_KEEP };
    const lanes: Rect[] = spans.map((sp) =>
      sp.d === 0 ? { x0: sp.lo, z0: r.z1 - DOOR_LANE, x1: sp.hi, z1: r.z1 }
      : sp.d === 2 ? { x0: sp.lo, z0: r.z0, x1: sp.hi, z1: r.z0 + DOOR_LANE }
      : sp.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: sp.lo, x1: r.x1, z1: sp.hi }
      : { x0: r.x0, z0: sp.lo, x1: r.x0 + DOOR_LANE, z1: sp.hi });
    // Every square `WALL_GAP` inside the Hall's walls (a pillar's grid and colonnade spots already are), clear of the solids, the centre's square and the lanes.
    const kept = spots
      .map((c): Rect => ({ x0: c.x - hs, z0: c.z - hs, x1: c.x + hs, z1: c.z + hs }))
      .filter((q) => q.x0 >= r.x0 + WALL_GAP && q.x1 <= r.x1 - WALL_GAP && q.z0 >= r.z0 + WALL_GAP && q.z1 <= r.z1 - WALL_GAP)
      .filter((q) => [...solids, ...boxes].every((so) => apartBy(q, so, WALL_GAP)) && apartBy(q, keep, 0) && lanes.every((ln) => apartBy(q, ln, 0)))
      // Free Brushes, Stage 11a: and `WALL_GAP` from an octagonal Hall's slanted Walls.
      .filter((q) => !outline || (keepsOff(outline, q, WALL_GAP) && offSeams(outline, q, SEAM_KEEP)))
      .sort((a, b) => a.z0 - b.z0 || a.x0 - b.x0);
    if (kept.length < PILLARS_MIN) return;
    hallPillars[h] = kept;
    hallLayout[h] = layout;
    if (layout === 'cover') {
      // Each piece on its square's diagonal: rising to the north-east (/) or the north-west (\), as a checkerboard over the grid turned by a pick, so
      // neighbours lean apart; each waist high or tall by a pick of its own.
      const flip = pick(h, SALT.coverTurn, 2);
      const y = hy(h);
      b.hallCover[h] = kept.map((q, k): DelverCover => {
        const [sx, sz] = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
        const rise = (((Math.round((sx - ev(cx) + sz - 1 - ev(cz)) / GRID_STEP) + flip) % 2) + 2) % 2 === 0;
        const top = y + (pick(h * 64 + k, SALT.coverHigh, 100) < cover!.highPercent ? COVER_HIGH : COVER_LOW);
        return rise ? { a: { x: q.x0, z: q.z0 }, b: { x: q.x1, z: q.z1 }, top } : { a: { x: q.x0, z: q.z1 }, b: { x: q.x1, z: q.z0 }, top };
      });
    } else if (shapeWeights && shapeWeights[1]! + shapeWeights[2]! > 0) {
      // The pillars' shape (Stage 6): no pick is made when the tier has only squares.
      const pillar = (['square', 'octagon', 'diamond'] as const)[byWeight(h, SALT.pillarShape, shapeWeights)]!;
      // By a great hall's spiral gallery they stay square: its edges fall on half metres, and a slanted face half a metre off one leaves scraps of floor no Fighter fits on.
      if (pillar !== 'square' && !(hall.great && galleryOf[h]?.spiral)) b.hallPillarShape[h] = pillar;
    }
  };
  /** docs/plans/delver-heights.md: a sunk square pit's columns, by `pairs.pitPillars`: one in each corner of the pit, flush with the rim's edge, up to the ceiling, where no step comes near. */
  const pitColumns = (h: number, f: DelverPit): void => {
    const p = f.pit;
    if (f.round || !t.pairs || Math.min(p.x1 - p.x0, p.z1 - p.z0) / 2 < MARKER_KEEP + 2 * PILLAR_HALF || pick(h, SALT.pairPillars, 100) >= t.pairs.pitPillars) return;
    const s = 2 * PILLAR_HALF;
    const kept = [p.z0, p.z1 - s].flatMap((z) => [p.x0, p.x1 - s].map((x): Rect => ({ x0: x, z0: z, x1: x + s, z1: z + s }))).filter((q) => f.steps.every((st) => apartBy(q, st.rect, WALL_GAP)));
    if (kept.length < PILLARS_MIN) return;
    hallPillars[h] = kept;
    hallLayout[h] = 'grid';
  };
  /** docs/plans/delver-big-rooms.md: a great hall's pit always has columns, on a grid over its floor, up to the ceiling: clear of its centre, its steps and its walls. */
  const greatColumns = (h: number, f: DelverPit): void => {
    const { cx, cz } = halls[h]!;
    const p = f.pit;
    const line = (c: number, lo: number, hi: number): number[] => {
      const n = Math.ceil((hi - lo) / GRID_STEP);
      return Array.from({ length: 2 * n + 1 }, (_, k) => ev(c) + (k - n) * GRID_STEP).filter((v) => v - PILLAR_HALF >= lo + WALL_GAP && v + PILLAR_HALF <= hi - WALL_GAP);
    };
    const keep: Rect = { x0: cx - MARKER_KEEP, z0: cz - MARKER_KEEP, x1: cx + MARKER_KEEP, z1: cz + MARKER_KEEP };
    const kept = line(cz, p.z0, p.z1)
      .flatMap((z) => line(cx, p.x0, p.x1).map((x): Rect => ({ x0: x - PILLAR_HALF, z0: z - PILLAR_HALF, x1: x + PILLAR_HALF, z1: z + PILLAR_HALF })))
      .filter((q) => apartBy(q, keep, 0) && f.steps.every((st) => apartBy(q, st.rect, WALL_GAP)));
    if (kept.length < PILLARS_MIN) return;
    hallPillars[h] = kept;
    hallLayout[h] = 'grid';
  };
  halls.forEach((hall, h) => {
    // A Prisoner Hall (docs/plans/prisoner.md) is a plain rect whose one solid is its cage: no shape or pillar besides.
    const cage = cageOf[h];
    if (cage) {
      hallSolids[h] = [cage.cage];
      return;
    }
    // So is a Mirror Hall (docs/plans/mirror.md), its one solid the mirror's frame.
    if (frameOf[h]) {
      hallSolids[h] = [frameOf[h].frame];
      return;
    }
    const f = featureOf[h];
    const lava = lavaOf[h];
    const g = galleryOf[h];
    // docs/plans/delver-big-rooms.md: a vast hall's gallery round a pit: the pit's columns.
    if (g && f?.kind === 'pit') return greatColumns(h, f);
    if (g) {
      // docs/plans/delver-heights.md: pillars across the floor from a gallery on one wall.
      if (t.pairs && !(t.great.features && hall.great) && !g.wrap && !g.spiral && !lava) stand(h, t.pairs.galleryPillars, SALT.pairPillars, [g.deck, g.ramp]);
      // docs/plans/delver-big-rooms.md: in a great hall always, one that turns a corner too, so its floor is not left bare.
      else if (t.pairs && t.great.features && hall.great && !g.ring && !lava) stand(h, 100, SALT.pairPillars, [g.deck, g.ramp, ...(g.wrap?.decks ?? []), ...(g.spiral ? [g.spiral.pier] : [])]);
      // Free Brushes, Stage 11b: a ring gallery's Hall may be a round one, its gallery along the round wall. No other gallery has a free Hall.
      if (round === 0 || !g.ring || wanted(h) !== 'round') return;
      // Only an even radius keeps the Ramp's sides and the Decks' ends on odd metres, as a rect Hall's are: the fields' cells' own sides, so no cell has the floor beside the Ramp
      // and its centre up on it.
      const outline = roundCorners(h, [], (radius) => radius % 2 === 0 && roundRing(h, g, radius) !== null);
      if (outline) {
        galleryOf[h] = roundRing(h, g, outline.radius)!;
        [hallShape[h], hallOutline[h]] = ['round', outline.corners];
      }
      return;
    }
    if (f || lava) {
      // Free Brushes, Stages 11a to 11c: a dais Hall or a plain lava Hall takes a free shape or nothing.
      if (f?.kind === 'pit') (t.great.features && hall.great ? greatColumns : pitColumns)(h, f);
      const boxes = [...(f?.kind === 'dais' ? [f.rect, ...f.steps.map((s) => s.rect)] : []), ...(lava?.rects ?? [])];
      const paired = !t.pairs || (f && f.kind !== 'dais') || lava?.kind === 'cross' || lava?.kind === 'room' ? 0 : f ? t.pairs.daisPillars : t.pairs.lavaPillars;
      const pillars = () => {
        if (paired > 0) stand(h, paired, SALT.pairPillars, boxes);
      };
      if (octagon + round + cavern === 0) return pillars();
      if ( (f && f.kind !== 'dais') || lava?.kind === 'cross' || lava?.kind === 'room') return;
      const want = wanted(h);
      hallOutline[h] = freeOutline(want, h, boxes);
      if (hallOutline[h]) hallShape[h] = want!;
      return pillars();
    }
    const r = hall.rect;
    const hw = (r.x1 - r.x0) / 2;
    const hd = (r.z1 - r.z0) / 2;
    // The doorway of a slot holding a Passage, with DOOR_SIDE m to each side: where a notch may not stand and a pillar may not enter.
    const spans = spansOf(h);
    let shape: HallShape = 'rect';
    let solids: Rect[] = [];
    let outline: GroundPoint[] | undefined;
    const want = wanted(h);
    if (want) {
      if (want === 'octagon' || want === 'round' || want === 'cavern') {
        outline = freeOutline(want, h, []);
        if (outline) shape = want;
      } else if (want === 'ring') {
        if (hw >= RING_BAND + 2 && hd >= RING_BAND + 2) {
          const bandX = RING_BAND + 2 * pick(h, SALT.ringX, Math.floor((hw - 2 - RING_BAND) / 2) + 1);
          const bandZ = RING_BAND + 2 * pick(h, SALT.ringZ, Math.floor((hd - 2 - RING_BAND) / 2) + 1);
          shape = 'ring';
          solids = [{ x0: hall.cx - (hw - bandX), z0: hall.cz - (hd - bandZ), x1: hall.cx + (hw - bandX), z1: hall.cz + (hd - bandZ) }];
          hall.cz = r.z0 + bandZ / 2;
        }
      } else {
        const capX = evenDown(hw - CENTRE_KEEP);
        const capZ = evenDown(hd - CENTRE_KEEP);
        if (capX >= NOTCH_MIN && capZ >= NOTCH_MIN) {
          const nx = NOTCH_MIN + 2 * pick(h, SALT.notchX, (capX - NOTCH_MIN) / 2 + 1);
          const nz = NOTCH_MIN + 2 * pick(h, SALT.notchZ, (capZ - NOTCH_MIN) / 2 + 1);
          const corners: Rect[] = [
            { x0: r.x1 - nx, z0: r.z1 - nz, x1: r.x1, z1: r.z1 },
            { x0: r.x1 - nx, z0: r.z0, x1: r.x1, z1: r.z0 + nz },
            { x0: r.x0, z0: r.z0, x1: r.x0 + nx, z1: r.z0 + nz },
            { x0: r.x0, z0: r.z1 - nz, x1: r.x0 + nx, z1: r.z1 },
          ];
          // A notch passes the door check when, on each side its rect lies along, it covers no doorway's span (touching allowed).
          const passes = (k: number): boolean =>
            CORNER_SIDES[k]!.every((d) => {
              const c = corners[k]!;
              const [a, b] = d % 2 === 0 ? [c.x0, c.x1] : [c.z0, c.z1];
              return spans.every((sp) => sp.d !== d || !(a < sp.hi && sp.lo < b));
            });
          const first = pick(h, SALT.shapeTurn, 4);
          if (want === 'cross') {
            if ([0, 1, 2, 3].every(passes)) {
              shape = 'cross';
              solids = corners;
            }
          } else if (want === 'L') {
            for (let m = 0; m < 4; m++) {
              const k = (first + m) % 4;
              if (passes(k)) {
                shape = 'L';
                solids = [corners[k]!];
                break;
              }
            }
          } else {
            for (let m = 0; m < 4; m++) {
              const [c0, c1] = T_CORNERS[(first + m) % 4]!;
              if (passes(c0) && passes(c1)) {
                shape = 'T';
                solids = [corners[c0]!, corners[c1]!];
                break;
              }
            }
          }
        }
      }
    }
    hallShape[h] = shape;
    hallSolids[h] = solids;
    hallOutline[h] = outline;

    stand(h, t.pillars.percent, SALT.pillars, []);
  });
}
