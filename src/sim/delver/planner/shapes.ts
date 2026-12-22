/**
 * `planFloor`'s step 7c (docs/plans/delver.md, Stage 7b): each plain Hall's shape (notches or a ring's core) and its pillars; free Brushes, Stage 6
 * (docs/plans/free-brushes.md): the pillars' shape (square, octagon or diamond), or cover pieces in their place; and Stage 11a: octagonal Halls.
 */
import type { GroundPoint, Rect } from '../../../map/source';
import { CENTRE_KEEP, COLONNADE_ROW, COLONNADE_STEP, COVER_HALF, COVER_HIGH, COVER_LOW, DOOR_LANE, DOOR_SIDE, GRID_STEP, LAVA_CENTRE, MARKER_KEEP, NOTCH_MIN, OCTAGON_CUT_MIN, OCTAGON_PART, oddDown, OUTLINE_KEEP, PILLARS_MIN, PILLAR_HALF, RING_BAND, WALL_GAP } from '../dims';
import { apartBy, ev, flatOf, insetBy, keepsOff, octagonOutline, type Pt } from '../geometry';
import { SIDES } from '../lattice';
import type { DelverCover, HallShape, PillarLayout, PillarShape } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 7c. Shapes and pillars (docs/plans/delver.md, Stage 7b), after the kinds so the patrol points and markers read the final centres. A Hall with a
 * gallery, a feature (a split, a pit or a dais) or lava is neither shaped nor pillared. A shape is cut out of the Hall's rect by solids: notches in its corners (L, T, cross) or a core (ring).
 *
 * Free Brushes, Stage 11a: with a weight for it on this tier, a Hall may be an octagon instead: no solids, its Enclosure the rect with its corners cut (`cutCorners`). Its one
 * shape is picked with the others', but a Hall with a dais or with lava (not a Lava Bridge's) may take it too. A Hall where it does not fit stays a rect.
 */
export function shapeHalls(b: FloorBuilder): void {
  const { t, tier, halls, galleryOf, featureOf, lavaOf, cageOf, half, pick, byWeight, hy } = b;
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
  /** A per-tier list's entry for this Floor's tier (the last for the tiers after it). */
  const ofTier = (l: readonly number[]): number => l[Math.min(tier, l.length) - 1]!;
  const cover = t.pillars.cover;
  const coverPercent = cover ? ofTier(cover.percent) : 0;
  const shapeWeights = t.pillars.shapes ? [ofTier(t.pillars.shapes.square), ofTier(t.pillars.shapes.octagon), ofTier(t.pillars.shapes.diamond)] : null;
  // A corner's two sides (n 0, e 1, s 2, w 3) in corner order NE, SE, SW, NW; a T's side (n, e, s, w) notches the two corners that share it.
  const CORNER_SIDES = [[0, 1], [2, 1], [2, 3], [0, 3]] as const;
  const T_CORNERS = [[0, 3], [0, 1], [1, 2], [2, 3]] as const;
  const evenDown = (v: number): number => 2 * Math.floor(v / 2);
  const evenUp = (v: number): number => 2 * Math.ceil(v / 2);
  // Free Brushes, Stage 11a: the octagon's weight on this tier; at 0 it is no choice, and the pick is the other four's.
  const octagon = t.shapes.weights.octagon ? ofTier(t.shapes.weights.octagon) : 0;
  const kinds: HallShape[] = ['L', 'T', 'cross', 'ring', ...(octagon > 0 ? (['octagon'] as const) : [])];
  const kindWeights = [t.shapes.weights.L, t.shapes.weights.T, t.shapes.weights.cross, t.shapes.weights.ring, ...(octagon > 0 ? [octagon] : [])];
  /** The shape Hall `h` is rolled for, or null for none. */
  const wanted = (h: number): HallShape | null => (pick(h, SALT.shape, 100) < t.shapes.percent ? kinds[byWeight(h, SALT.shapeKind, kindWeights)]! : null);
  /**
   * Hall `h` as an octagon round the boxes it holds: its rect with every corner cut by one odd length, the longest that fits or 2 m less (a pick), or undefined when not even
   * `OCTAGON_CUT_MIN` fits. A cut fits when it is at most `OCTAGON_PART` of the shorter half, leaves on each side a flat as wide as a doorway and `DOOR_SIDE` each side of it, round
   * every doorway there, keeps the Hall's centre `LAVA_CENTRE` from every side and each box `OUTLINE_KEEP` from each slanted one.
   */
  const cutCorners = (h: number, boxes: readonly Rect[]): GroundPoint[] | undefined => {
    const hall = halls[h]!;
    const r = hall.rect;
    const short = Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2;
    const fits = (cut: number): boolean => {
      const o = octagonOutline(r, cut);
      return (
        SIDES.every((side, d) => {
          const [lo, hi] = flatOf(o, side)!;
          return hi - lo >= 2 * (half + DOOR_SIDE) && hall.slots.every((sl) => sl.p === -1 || sl.d !== d || (sl.line - half - DOOR_SIDE >= lo && sl.line + half + DOOR_SIDE <= hi));
        }) && insetBy(o, hall.cx, hall.cz, LAVA_CENTRE) && boxes.every((q) => keepsOff(o, q, OUTLINE_KEEP))
      );
    };
    let cut = oddDown(OCTAGON_PART * short);
    while (cut >= OCTAGON_CUT_MIN && !fits(cut)) cut -= 2;
    if (cut < OCTAGON_CUT_MIN) return undefined;
    if (cut - 2 >= OCTAGON_CUT_MIN && pick(h, SALT.octagonCut, 2) === 1) cut -= 2;
    return octagonOutline(r, cut);
  };
  halls.forEach((hall, h) => {
    // A Prisoner Hall (docs/plans/prisoner.md) is a plain rect whose one solid is its cage: no shape or pillar besides.
    const cage = cageOf[h];
    if (cage) {
      hallSolids[h] = [cage.cage];
      return;
    }
    const f = featureOf[h];
    const lava = lavaOf[h];
    if (galleryOf[h] || f || lava) {
      // Free Brushes, Stage 11a: a dais Hall or a plain lava Hall takes the octagon or nothing.
      if (octagon === 0 || galleryOf[h] || (f && f.kind !== 'dais') || lava?.kind === 'cross' || lava?.kind === 'room' || wanted(h) !== 'octagon') return;
      hallOutline[h] = cutCorners(h, [...(f?.kind === 'dais' ? [f.rect, ...f.steps.map((s) => s.rect)] : []), ...(lava?.rects ?? [])]);
      if (hallOutline[h]) hallShape[h] = 'octagon';
      return;
    }
    const r = hall.rect;
    const hw = (r.x1 - r.x0) / 2;
    const hd = (r.z1 - r.z0) / 2;
    // The doorway of a slot holding a Passage, with DOOR_SIDE m to each side: where a notch may not stand and a pillar may not enter.
    const spans = hall.slots.filter((sl) => sl.p !== -1).map((sl) => ({ d: sl.d, lo: sl.line - half - DOOR_SIDE, hi: sl.line + half + DOOR_SIDE }));
    let shape: HallShape = 'rect';
    let solids: Rect[] = [];
    let outline: GroundPoint[] | undefined;
    const want = wanted(h);
    if (want) {
      if (want === 'octagon') {
        outline = cutCorners(h, []);
        if (outline) shape = 'octagon';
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

    // Pillars: a Hall of any shape but the ring.
    if (shape === 'ring' || pick(h, SALT.pillars, 100) >= t.pillars.percent) return;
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
      .filter((q) => solids.every((so) => apartBy(q, so, WALL_GAP)) && apartBy(q, keep, 0) && lanes.every((ln) => apartBy(q, ln, 0)))
      // Free Brushes, Stage 11a: and `WALL_GAP` from an octagonal Hall's slanted Walls.
      .filter((q) => !outline || keepsOff(outline, q, WALL_GAP))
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
      const shape = (['square', 'octagon', 'diamond'] as const)[byWeight(h, SALT.pillarShape, shapeWeights)]!;
      if (shape !== 'square') b.hallPillarShape[h] = shape;
    }
  });
}
