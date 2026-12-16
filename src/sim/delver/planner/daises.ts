/**
 * `planFloor`'s step 7c' (docs/plans/delver.md, Stage 7c): the daises, a Boss Hall's throne or a Treasure Hall's altar.
 */
import type { Rect } from '../../../map/source';
import { CENTRE_CLEAR, DAIS_CHAMFER, DAIS_DEPTH, DAIS_HALF, DAIS_RISE, DAIS_STEP, DAIS_STEP_HALF, DAIS_TREAD, DOOR_LANE, DOOR_SIDE, ROUND_DAIS, ROUND_STEP_DAIS } from '../dims';
import { anticlockwise, apartBy, ev, halfRound, halfTurn, wallFrame } from '../geometry';
import { SIDES } from '../lattice';
import type { DelverDais } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 7c'. Daises, after the kinds and the Boss Hall's growth, so the rects are final. A Boss or Treasure Hall with no gallery and no split or pit is picked
 * with `daisPercent`'s chance; sides are tried in turn from a picked one (n, e, s, w, wrapping) and the first that fits takes the dais (the throne or the
 * altar): no Passage leaves by the side, the Hall is deep enough across it, and the dais and its step keep clear of every doorway's lane and of the centre
 * square. None fits: no dais.
 *
 * Free Brushes, Stage 8: with `daisFree` (per tier) the dais then may take a free shape (`SALT.daisFree`): round with `roundPercent`'s chance (`SALT.daisRound`) where its
 * bounds fit as the rect dais's and step's do, else an octagon. With none (or 0) no pick is made. The remainder of Stage 8: with `daisFree.stepPercent` (per tier) a
 * round dais may instead be a half disc cut flat for the rect's step (`SALT.daisStep`, `roundStepDais`), where its bounds fit; else an octagon.
 */
export function placeDaises(b: FloorBuilder): void {
  const { t, tier, halls, kind, galleryOf, featureOf, crossRes, half, pick, hy } = b;
  const fr = t.features.daisFree;
  const freeP = fr ? fr.percent[Math.min(tier, fr.percent.length) - 1]! : 0;
  if (t.features.daisPercent > 0) {
    halls.forEach((hall, h) => {
      if ((kind[h] !== 'Boss' && kind[h] !== 'Treasure') || galleryOf[h] || featureOf[h] || crossRes[h] || pick(h, SALT.dais, 100) >= t.features.daisPercent) return;
      const r = hall.rect;
      const y0 = hy(h);
      const spans = hall.slots.filter((sl) => sl.p !== -1).map((sl) => ({ d: sl.d, lo: sl.line - half - DOOR_SIDE, hi: sl.line + half + DOOR_SIDE }));
      const lanes: Rect[] = spans.map((sp) =>
        sp.d === 0 ? { x0: sp.lo, z0: r.z1 - DOOR_LANE, x1: sp.hi, z1: r.z1 }
        : sp.d === 2 ? { x0: sp.lo, z0: r.z0, x1: sp.hi, z1: r.z0 + DOOR_LANE }
        : sp.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: sp.lo, x1: r.x1, z1: sp.hi }
        : { x0: r.x0, z0: sp.lo, x1: r.x0 + DOOR_LANE, z1: sp.hi });
      const centre: Rect = { x0: hall.cx - CENTRE_CLEAR, z0: hall.cz - CENTRE_CLEAR, x1: hall.cx + CENTRE_CLEAR, z1: hall.cz + CENTRE_CLEAR };
      const k0 = pick(h, SALT.daisSide, 4);
      for (let i = 0; i < 4; i++) {
        const d = (k0 + i) % 4;
        if (spans.some((sp) => sp.d === d)) continue;
        const alongX = d === 0 || d === 2;
        if ((alongX ? r.z1 - r.z0 : r.x1 - r.x0) / 2 < DAIS_DEPTH + DAIS_STEP + CENTRE_CLEAR) continue;
        const m = ev(alongX ? hall.cx : hall.cz);
        // `R` is a rect from its extent along the wall and its extent across it (the dais's inner edge, then the step's further in).
        const R = (a0: number, a1: number, c0: number, c1: number): Rect => (alongX ? { x0: a0, z0: c0, x1: a1, z1: c1 } : { x0: c0, z0: a0, x1: c1, z1: a1 });
        const [w0, w1] = d === 0 ? [r.z1 - DAIS_DEPTH, r.z1] : d === 2 ? [r.z0, r.z0 + DAIS_DEPTH] : d === 1 ? [r.x1 - DAIS_DEPTH, r.x1] : [r.x0, r.x0 + DAIS_DEPTH];
        const rect = R(m - DAIS_HALF, m + DAIS_HALF, w0, w1);
        const [s0, s1] = d === 0 || d === 1 ? [w0 - DAIS_STEP, w0] : [w1, w1 + DAIS_STEP];
        const step = R(m - DAIS_STEP_HALF, m + DAIS_STEP_HALF, s0, s1);
        const inside = (q: Rect) => q.x0 >= r.x0 && q.x1 <= r.x1 && q.z0 >= r.z0 && q.z1 <= r.z1;
        const fits = (q: Rect) => inside(q) && lanes.every((ln) => apartBy(q, ln, 0)) && apartBy(q, centre, 0);
        if (![rect, step].every(fits)) continue;
        const side = SIDES[d]!;
        const dais: DelverDais = {
          kind: 'dais', side, rect, y: y0 + DAIS_RISE,
          steps: [{ rect: step, lo: y0, hi: y0 + DAIS_RISE, up: side }],
        };
        if (freeP > 0 && pick(h, SALT.daisFree, 100) < freeP) {
          const round = pick(h, SALT.daisRound, 100) < fr!.roundPercent;
          // The remainder of Stage 8: a round dais may take the straight step instead of the rings, with `stepPercent` (per tier; absent: no pick).
          const sp = fr!.stepPercent;
          const straight = round && sp !== undefined && pick(h, SALT.daisStep, 100) < sp[Math.min(tier, sp.length) - 1]!;
          featureOf[h] = (straight ? roundStepDais(dais, r, d, m, fits) : round ? roundDais(dais, r, d, m, fits) : null) ?? octagonDais(dais, r, d, m);
        } else featureOf[h] = dais;
        break;
      }
    });
  }
}

/** Free Brushes, Stage 8: dais `dais` against wall `d` of Hall rect `r`, its middle `m` along the wall, with its two inner corners cut `DAIS_CHAMFER` at 45°; its step stays. */
function octagonDais(dais: DelverDais, r: Rect, d: number, m: number): DelverDais {
  const at = wallFrame(r, d);
  const [a, c, deep] = [DAIS_HALF, DAIS_CHAMFER, DAIS_DEPTH];
  const local: [number, number][] = [[-a, 0], [a, 0], [a, deep - c], [a - c, deep], [-(a - c), deep], [-a, deep - c]];
  return { ...dais, shape: 'octagon', outline: anticlockwise(local.map(([u, v]) => at(m + u, v))) };
}

/**
 * Free Brushes, Stage 8: a round dais in place of `dais` against wall `d` of Hall rect `r`, centred on the wall's line at `m`: its top a half 12-gon of radius `ROUND_DAIS` at
 * the dais's `y`, and three rings under it, each `DAIS_TREAD` wider and a quarter of `DAIS_RISE` lower, so every rise is under a step and it needs no step Ramp. Null when its
 * bounds (the lowest ring's) do not fit (`fits`).
 */
function roundDais(dais: DelverDais, r: Rect, d: number, m: number, fits: (q: Rect) => boolean): DelverDais | null {
  const at = wallFrame(r, d);
  const y0 = dais.y - DAIS_RISE;
  const rings = [3, 2, 1].map((k) => ({ outline: halfRound(at, m, ROUND_DAIS + k * DAIS_TREAD), y: y0 + ((4 - k) * DAIS_RISE) / 4 }));
  const outer = rings[0]!.outline;
  const rect: Rect = { x0: Math.min(...outer.map((p) => p.x)), z0: Math.min(...outer.map((p) => p.z)), x1: Math.max(...outer.map((p) => p.x)), z1: Math.max(...outer.map((p) => p.z)) };
  if (!fits(rect)) return null;
  return { kind: 'dais', side: dais.side, rect, y: dais.y, steps: [], shape: 'round', outline: halfRound(at, m, ROUND_DAIS), rings };
}

/**
 * Free Brushes, Stage 8 (the remainder): a round dais with a straight step in place of `dais` against wall `d` of Hall rect `r`, its middle `m` along the wall: a half
 * 16-gon of radius `ROUND_STEP_DAIS` on the wall's line, cut flat at `DAIS_DEPTH` (where the cut meets its sides, on the vertex step), the rect dais's step before its
 * front. Null when its bounds (wider than the rect dais's, as deep) and the step do not fit (`fits`).
 */
function roundStepDais(dais: DelverDais, r: Rect, d: number, m: number, fits: (q: Rect) => boolean): DelverDais | null {
  const at = wallFrame(r, d);
  // The half turn's corners in the wall's frame (u along from `m`, v in), from u = +R round to u = -R; those deeper than the cut are dropped, and the cut's two ends added.
  const arc = halfTurn((u, v) => ({ x: u, z: v }), 0, 0, ROUND_STEP_DAIS, false);
  const cut: { x: number; z: number }[] = [];
  arc.forEach((c, k) => {
    const prev = arc[k - 1];
    if (prev && (prev.z <= DAIS_DEPTH) !== (c.z <= DAIS_DEPTH)) {
      const u = prev.x + ((c.x - prev.x) * (DAIS_DEPTH - prev.z)) / (c.z - prev.z);
      cut.push({ x: Math.round(u * 16) / 16, z: DAIS_DEPTH });
    }
    if (c.z <= DAIS_DEPTH) cut.push(c);
  });
  const outline = anticlockwise(cut.map((c) => at(m + c.x, c.z)));
  const rect: Rect = { x0: Math.min(...outline.map((p) => p.x)), z0: Math.min(...outline.map((p) => p.z)), x1: Math.max(...outline.map((p) => p.x)), z1: Math.max(...outline.map((p) => p.z)) };
  if (!fits(rect) || !fits(dais.steps[0]!.rect)) return null;
  return { ...dais, rect, shape: 'roundStep', outline };
}
