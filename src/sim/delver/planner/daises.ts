/**
 * `planFloor`'s step 7c' (docs/plans/delver.md, Stage 7c): the daises, a Boss Hall's throne or a Treasure Hall's altar.
 */
import type { Rect } from '../../../map/source';
import { CENTRE_CLEAR, DAIS_DEPTH, DAIS_HALF, DAIS_RISE, DAIS_STEP, DAIS_STEP_HALF, DOOR_LANE, DOOR_SIDE } from '../dims';
import { apartBy, ev } from '../geometry';
import { SIDES } from '../lattice';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 7c'. Daises, after the kinds and the Boss Hall's growth, so the rects are final. A Boss or Treasure Hall with no gallery and no split or pit is picked
 * with `daisPercent`'s chance; sides are tried in turn from a picked one (n, e, s, w, wrapping) and the first that fits takes the dais (the throne or the
 * altar): no Passage leaves by the side, the Hall is deep enough across it, and the dais and its step keep clear of every doorway's lane and of the centre
 * square. None fits: no dais.
 */
export function placeDaises(b: FloorBuilder): void {
  const { t, halls, kind, galleryOf, featureOf, crossRes, half, pick, hy } = b;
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
        if (![rect, step].every((q) => inside(q) && lanes.every((ln) => apartBy(q, ln, 0)) && apartBy(q, centre, 0))) continue;
        const side = SIDES[d]!;
        featureOf[h] = {
          kind: 'dais', side, rect, y: y0 + DAIS_RISE,
          steps: [{ rect: step, lo: y0, hi: y0 + DAIS_RISE, up: side }],
        };
        break;
      }
    });
  }
}
