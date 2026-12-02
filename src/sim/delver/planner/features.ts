/**
 * `planFloor`'s splits and pits (docs/plans/delver.md, Stage 7c): step 3b' picks them; step 7b' cuts every feature (those and the set pieces:
 * an Uphill, a Spiral, a drawn room) from its Hall's final rect.
 */
import type { Rect, Side } from '../../../map/source';
import { LEVEL_RISE, PIT_APPROACH, PIT_LONG, PIT_RIM, PIT_WIDE, STEP_WIDTH, TIER_MIN } from '../dims';
import { floorRects, roomFeature, spiralGeometry, uphillGeometry } from '../geometry';
import { cutsAt, SIDES } from '../lattice';
import type { DelverFeature, DelverStep, DelverTier } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 3b'. Splits and pits (Stage 7c): each Hall that is not great and has no gallery, in index order, is picked for one with `features.percent`'s chance;
 * its kind is a weighted pick, and a kind that does not fit leaves the Hall plain. The fit is tested on the rect as it stands (a Boss Hall's growth
 * only enlarges it); the geometry is cut in step 7 from the final rect.
 */
export function pickFeatures(b: FloorBuilder): void {
  const { t, tier, halls, gal, feat, pick, byWeight, setPieceHall } = b;
  if (t.features.percent > 0) {
    halls.forEach((hall, h) => {
      if (hall.great || gal[h] !== null || setPieceHall(h) || pick(h, SALT.feature, 100) >= t.features.percent) return;
      const kindOf = (['split', 'pit'] as const)[byWeight(h, SALT.featureKind, [t.features.weights.split, t.features.weights.pit])]!;
      const r = hall.rect;
      const halfX = (r.x1 - r.x0) / 2;
      const halfZ = (r.z1 - r.z0) / 2;
      if (kindOf === 'split') {
        const fits = (['x', 'z'] as const).filter((k) => {
          const [c, hf] = k === 'x' ? [hall.cx, halfX] : [hall.cz, halfZ];
          return hf - (cutsAt(c)[1] - c) >= TIER_MIN;
        });
        if (fits.length === 0) return;
        const axis = fits.length === 1 ? fits[0]! : (['x', 'z'] as const)[pick(h, SALT.splitAxis, 2)]!;
        const three = pick(h, SALT.splitTiers, 100) < t.features.threePercent;
        const side = three ? 0 : (pick(h, SALT.splitSide, 2) as 0 | 1);
        feat[h] = { kind: 'split', axis, three, side, s: pick(h, SALT.splitStep, 2) as 0 | 1 };
      } else {
        const v: 'x' | 'z' = halfX > halfZ ? 'x' : 'z';
        const [hv, hu] = v === 'x' ? [halfX, halfZ] : [halfZ, halfX];
        if (hv < PIT_WIDE || hu < PIT_LONG) return;
        // A 4 m pit's 8 m step leaves PIT_APPROACH of pit floor before its foot: along u the pit must be at least 10 m (a half of 9), else it is 2 m deep.
        const deep = pick(h, SALT.pitDeep, 100) < t.features.deepPercent[Math.min(tier, t.features.deepPercent.length) - 1]! && 2 * (hu - PIT_RIM) >= 2 * 4 + PIT_APPROACH;
        feat[h] = { kind: 'pit', depth: deep ? 4 : 2, turn: pick(h, SALT.pitTurn, 2) as 0 | 1, v };
      }
    });
  }
}

/** 7b'. Each split's and pit's geometry from its Hall's final rect (the Boss Hall's grown), the cuts recomputed from the Hall's centre. */
export function cutFeatures(b: FloorBuilder): void {
  const { halls, feat, level, hy, outerEnds } = b;
  const n = halls.length;
  b.featureOf = new Array<DelverFeature | undefined>(n).fill(undefined);
  const featureOf = b.featureOf;
  halls.forEach((hall, h) => {
    const f = feat[h];
    if (!f) return;
    const r = hall.rect;
    const y = hy(h);
    const L = level[h]!;
    if (f.kind === 'room') {
      // Stage 7g: the room in its frame, moved to the Hall's centre and up to its floor; the centre markers stand at its centre point.
      const placed = { ...roomFeature(`hall${h}`, f.room, f.frame, r, y), shift: f.shift };
      featureOf[h] = placed;
      [hall.cx, hall.cz] = placed.centre;
      return;
    }
    if (f.kind === 'uphill') {
      // Stage 7f: the Hall's centre moves to the high landing's middle, as a ring's moves, so every centre marker stands on the high ground.
      const g = uphillGeometry(r, f.up, f.rise, y)!;
      hall.cx = g.cx;
      hall.cz = g.cz;
      featureOf[h] = { kind: 'uphill', axis: f.axis, up: SIDES[f.up]!, rise: f.rise, low: g.low, high: g.high, steps: [g.step] };
      return;
    }
    if (f.kind === 'spiral') {
      const g = spiralGeometry(r, f.base, f.turn, y)!;
      const well = floorRects(r, [...g.landings.map((l) => l.rect), ...g.steps.map((st) => st.rect)]);
      featureOf[h] = { kind: 'spiral', base: SIDES[f.base]!, turn: f.turn, landings: g.landings, steps: g.steps, well };
      return;
    }
    if (f.kind === 'split') {
      // Along z (tiers south to north); along x the same with x and z swapped. `R` is a rect from its extent along the axis and its extent across.
      const alongX = f.axis === 'x';
      const [lo, hi, a0, a1, c] = alongX ? [r.x0, r.x1, r.z0, r.z1, hall.cx] : [r.z0, r.z1, r.x0, r.x1, hall.cz];
      const R = (p0: number, p1: number, q0 = a0, q1 = a1): Rect => (alongX ? { x0: p0, z0: q0, x1: p1, z1: q1 } : { x0: q0, z0: p0, x1: q1, z1: p1 });
      const [cutLo, cutHi] = cutsAt(c);
      const [dLo, dHi] = outerEnds(f);
      const tiers: DelverTier[] = [];
      if (dLo >= 0) tiers.push({ rect: R(lo, cutLo), level: L - 1, y: (L - 1) * LEVEL_RISE });
      tiers.push({ rect: R(dLo >= 0 ? cutLo : lo, dHi >= 0 ? cutHi : hi), level: L, y });
      if (dHi >= 0) tiers.push({ rect: R(cutHi, hi), level: L - 1, y: (L - 1) * LEVEL_RISE });
      // The low-end outer tier's step stands against the low side wall when `s` is 0, else the high one; the high-end outer tier's against the other.
      const lowWall = f.s === 0;
      const across = (atLow: boolean): [number, number] => (atLow ? [a0, a0 + STEP_WIDTH] : [a1 - STEP_WIDTH, a1]);
      const lowY = (L - 1) * LEVEL_RISE;
      const steps: DelverStep[] = [];
      if (dLo >= 0) steps.push({ rect: R(cutLo - STEP_WIDTH, cutLo, ...across(lowWall)), lo: lowY, hi: y, up: alongX ? 'e' : 'n' });
      if (dHi >= 0) steps.push({ rect: R(cutHi, cutHi + STEP_WIDTH, ...across(!lowWall)), lo: lowY, hi: y, up: alongX ? 'w' : 's' });
      featureOf[h] = { kind: 'split', axis: f.axis, tiers, steps };
    } else {
      const pit: Rect = { x0: r.x0 + PIT_RIM, z0: r.z0 + PIT_RIM, x1: r.x1 - PIT_RIM, z1: r.z1 - PIT_RIM };
      const rim = y + f.depth;
      // v is the longer axis (the steps stand along its two edges), u the other (the steps run along it, `2 * depth` long, from a corner).
      const vz = f.v === 'z';
      const [pv0, pv1, pu0, pu1] = vz ? [pit.z0, pit.z1, pit.x0, pit.x1] : [pit.x0, pit.x1, pit.z0, pit.z1];
      const run = 2 * f.depth;
      const R = (u0: number, u1: number, v0: number, v1: number): Rect => (vz ? { x0: u0, z0: v0, x1: u1, z1: v1 } : { x0: v0, z0: u0, x1: v1, z1: u1 });
      const [uLow, uHigh]: [Side, Side] = vz ? ['w', 'e'] : ['s', 'n'];
      const lowCorner = (v0: number, v1: number) => R(pu0, pu0 + run, v0, v1);
      const highCorner = (v0: number, v1: number) => R(pu1 - run, pu1, v0, v1);
      const steps: DelverStep[] =
        f.turn === 0
          ? [
              { rect: lowCorner(pv0, pv0 + STEP_WIDTH), lo: y, hi: rim, up: uLow },
              { rect: highCorner(pv1 - STEP_WIDTH, pv1), lo: y, hi: rim, up: uHigh },
            ]
          : [
              { rect: highCorner(pv0, pv0 + STEP_WIDTH), lo: y, hi: rim, up: uHigh },
              { rect: lowCorner(pv1 - STEP_WIDTH, pv1), lo: y, hi: rim, up: uLow },
            ];
      featureOf[h] = { kind: 'pit', depth: f.depth, pit, rim, rims: floorRects(r, [pit]), steps };
    }
  });
}
