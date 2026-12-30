/**
 * `planFloor`'s splits and pits (docs/plans/delver.md, Stage 7c): step 3b' picks them; step 7b' cuts every feature (those and the set pieces:
 * an Uphill, a Spiral, a drawn room) from its Hall's final rect.
 */
import { stripFault, type GroundPoint, type Rect, type Side } from '../../../map/source';
import { DEEP_ACROSS, DEEP_TIER, DOOR_LANE, DOOR_SIDE, LEVEL_RISE, PIER_LEAN, PIT_APPROACH, PIT_LONG, PIT_RIM, PIT_ROUND_MIN, PIT_STEP_WIDE, PIT_WIDE, pitInset, STEP_WIDTH, TIER_MIN } from '../dims';
import { lavaDepth } from '../edges';
import { anticlockwise, cornerFills, floorRects, onStep, roomFeature, round16, spiralGeometry, uphillGeometry } from '../geometry';
import { cutsAt, SIDES } from '../lattice';
import type { DelverFeature, DelverLanding, DelverPit, DelverStep, DelverTier } from '../plan';
import type { Feat, FloorBuilder } from './builder';
import { greatGallery } from './galleries';
import { SALT } from './salt';

/**
 * 3b'. Splits and pits (Stage 7c): each Hall that has no gallery, in index order (a great hall by its own roll, `rollGreat`), is picked for one with `features.percent`'s chance;
 * its kind is a weighted pick, and a kind that does not fit leaves the Hall plain. The fit is tested on the rect as it stands (a Boss Hall's growth
 * only enlarges it); the geometry is cut in step 7 from the final rect.
 */
export function pickFeatures(b: FloorBuilder): void {
  const { t, halls, gal, pick, byWeight, setPieceHall } = b;
  if (t.features.percent > 0) {
    halls.forEach((hall, h) => {
      if (hall.great || gal[h] !== null || setPieceHall(h) || pick(h, SALT.feature, 100) >= t.features.percent) return;
      const kindOf = (['split', 'pit'] as const)[byWeight(h, SALT.featureKind, [t.features.weights.split, t.features.weights.pit])]!;
      if (kindOf === 'split') split(b, h);
      else pit(b, h);
    });
  }
  // docs/plans/delver-big-rooms.md: a great hall takes the first kind it was rolled for that fits.
  b.greatWants.forEach((wants, h) => {
    // A vast hall rolled for both has its pit within its gallery.
    if (b.vastBoth[h] && gal[h] !== null) return void pit(b, h);
    if (wants && gal[h] === null) wants.some((k) => (k === 'split' ? split(b, h) : k === 'pit' ? pit(b, h) : greatGallery(b, h)));
  });
}

/** Whether a split of Hall `h` along `axis` with its first step at end `s` keeps that step (a deep one's stairs) clear of every doorway its outer tiers' end walls may hold: a great hall's stand off the centre. */
function stepClear(b: FloorBuilder, h: number, axis: 'x' | 'z', s: 0 | 1, ends: readonly [number, number], deep: boolean): boolean {
  const { halls, half } = b;
  const { rect: r, slots, cx, cz } = halls[h]!;
  const [lo, hi, a0, a1, c] = axis === 'x' ? [r.x0, r.x1, r.z0, r.z1, cx] : [r.z0, r.z1, r.x0, r.x1, cz];
  const size = deep ? 2 * STEP_WIDTH : STEP_WIDTH;
  const [cutLo, cutHi] = cutsAt(c);
  return ends.every((d, n) => {
    if (d < 0 || (n === 0 ? cutLo - lo : hi - cutHi) - size >= DOOR_LANE) return true;
    const [q0, q1] = (n === 0) === (s === 0) ? [a0, a0 + size] : [a1 - size, a1];
    return slots.every((sl) => sl.d !== d || sl.line + half + DOOR_SIDE <= q0 || sl.line - half - DOOR_SIDE >= q1);
  });
}

/**
 * Hall `h` split in tiers, where it fits; whether it was. A great hall is split only across its short axis, so its long sides' doorways open on its outer tiers and its short
 * ends' on its main one: a causeway down its length over sunken aisles. A vast hall, with doorways off the centre on every side, never.
 */
function split(b: FloorBuilder, h: number): boolean {
  const { t, tier, halls, feat, pick, outerEnds } = b;
  const hall = halls[h]!;
  const r = hall.rect;
  const halfX = (r.x1 - r.x0) / 2;
  const halfZ = (r.z1 - r.z0) / 2;
  const fits = (['x', 'z'] as const).filter((k) => {
    const [c, hf] = k === 'x' ? [hall.cx, halfX] : [hall.cz, halfZ];
    return hf - (cutsAt(c)[1] - c) >= TIER_MIN && !hall.slots.some((sl) => sl.long && sl.d % 2 === (k === 'x' ? 0 : 1));
  });
  if (fits.length === 0) return false;
  const axis = fits.length === 1 ? fits[0]! : (['x', 'z'] as const)[pick(h, SALT.splitAxis, 2)]!;
  const three = pick(h, SALT.splitTiers, 100) < t.features.threePercent;
  const side = three ? 0 : (pick(h, SALT.splitSide, 2) as 0 | 1);
  // `edges.deepSplit`: outer tiers two levels down, where the Hall is long and wide enough for their stairs round the corner (`cutFeatures`).
  const e = t.edges?.deepSplit;
  const [c, hf, wide] = axis === 'x' ? [hall.cx, halfX, halfZ] : [hall.cz, halfZ, halfX];
  const deep = e !== undefined && pick(h, SALT.splitDeep, 100) < e[Math.min(tier, e.length) - 1]! && hf - (cutsAt(c)[1] - c) >= DEEP_TIER && wide >= DEEP_ACROSS;
  const s = pick(h, SALT.splitStep, 2) as 0 | 1;
  const as = (at: 0 | 1, down: boolean): Feat & { kind: 'split' } => ({ kind: 'split', axis, three, side, s: at, ...(down ? { deep: true } : {}) });
  if (!hall.great) {
    feat[h] = as(s, deep);
    return true;
  }
  const other = (1 - s) as 0 | 1;
  const tries = [...(deep ? [as(s, true), as(other, true)] : []), as(s, false), as(other, false)];
  const found = tries.find((f) => stepClear(b, h, axis, f.s, outerEnds(f), f.deep === true));
  if (found) feat[h] = found;
  return found !== undefined;
}

/** Hall `h` with a pit, where it fits; whether it has one. Its rim holds every doorway, wherever a great hall's stand. */
function pit(b: FloorBuilder, h: number): boolean {
  const { t, tier, halls, feat, pick } = b;
  const r = halls[h]!.rect;
  const halfX = (r.x1 - r.x0) / 2;
  const halfZ = (r.z1 - r.z0) / 2;
  const v: 'x' | 'z' = halfX > halfZ ? 'x' : 'z';
  const [hv, hu] = v === 'x' ? [halfX, halfZ] : [halfZ, halfX];
  if (hv < PIT_WIDE || hu < PIT_LONG) return false;
  // A 4 m pit's 8 m step leaves PIT_APPROACH of pit floor before its foot: along u the pit must be at least 10 m (a half of 9), else it is 2 m deep.
  const deep = pick(h, SALT.pitDeep, 100) < t.features.deepPercent[Math.min(tier, t.features.deepPercent.length) - 1]! && 2 * (hu - PIT_RIM) >= 2 * 4 + PIT_APPROACH;
  feat[h] = { kind: 'pit', depth: deep ? 4 : 2, turn: pick(h, SALT.pitTurn, 2) as 0 | 1, v };
  return true;
}

/** 7b'. Each split's and pit's geometry from its Hall's final rect (the Boss Hall's grown), the cuts recomputed from the Hall's centre. */
export function cutFeatures(b: FloorBuilder): void {
  const { t, halls, feat, level, hy, outerEnds } = b;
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
      const placed = { ...roomFeature(`hall${h}`, f.room, f.frame, r, y, lavaDepth(t)), shift: f.shift };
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
      const down = f.deep ? 2 : 1;
      const tiers: DelverTier[] = [];
      if (dLo >= 0) tiers.push({ rect: R(lo, cutLo), level: L - down, y: (L - down) * LEVEL_RISE });
      tiers.push({ rect: R(dLo >= 0 ? cutLo : lo, dHi >= 0 ? cutHi : hi), level: L, y });
      if (dHi >= 0) tiers.push({ rect: R(cutHi, hi), level: L - down, y: (L - down) * LEVEL_RISE });
      // The low-end outer tier's step stands against the low side wall when `s` is 0, else the high one; the high-end outer tier's against the other.
      const lowWall = f.s === 0;
      const across = (atLow: boolean): [number, number] => (atLow ? [a0, a0 + STEP_WIDTH] : [a1 - STEP_WIDTH, a1]);
      const lowY = (L - down) * LEVEL_RISE;
      const steps: DelverStep[] = [];
      if (f.deep) {
        // A deep tier's stairs turn the corner: a step down along the side wall to a landing half way, then one along the landing's far side toward the Hall's middle, so
        // they need no more of the tier's length than `DEEP_TIER` and stand clear of the end wall's doorway.
        const mid = y - LEVEL_RISE;
        const landings: DelverLanding[] = [];
        const stair = (cut: number, out: 1 | -1, atLow: boolean): void => {
          const at = (n: number): [number, number] => (out < 0 ? [cut - (n + 1) * STEP_WIDTH, cut - n * STEP_WIDTH] : [cut + n * STEP_WIDTH, cut + (n + 1) * STEP_WIDTH]);
          const foot: [number, number] = atLow ? [a0 + STEP_WIDTH, a0 + 2 * STEP_WIDTH] : [a1 - 2 * STEP_WIDTH, a1 - STEP_WIDTH];
          const [s0, s1] = [at(0), at(1)];
          steps.push({ rect: R(...s0, ...across(atLow)), lo: mid, hi: y, up: out < 0 ? (alongX ? 'e' : 'n') : alongX ? 'w' : 's' });
          steps.push({ rect: R(...s1, ...foot), lo: lowY, hi: mid, up: atLow ? (alongX ? 's' : 'w') : alongX ? 'n' : 'e' });
          landings.push({ rect: R(...s1, ...across(atLow)), y: mid });
        };
        if (dLo >= 0) stair(cutLo, -1, lowWall);
        if (dHi >= 0) stair(cutHi, 1, !lowWall);
        featureOf[h] = { kind: 'split', axis: f.axis, tiers, steps, landings };
        return;
      }
      if (dLo >= 0) steps.push({ rect: R(cutLo - STEP_WIDTH, cutLo, ...across(lowWall)), lo: lowY, hi: y, up: alongX ? 'e' : 'n' });
      if (dHi >= 0) steps.push({ rect: R(cutHi, cutHi + STEP_WIDTH, ...across(!lowWall)), lo: lowY, hi: y, up: alongX ? 'w' : 's' });
      featureOf[h] = { kind: 'split', axis: f.axis, tiers, steps };
    } else {
      const inset = pitInset(b.galleryOf[h] !== undefined);
      const pit: Rect = { x0: r.x0 + inset, z0: r.z0 + inset, x1: r.x1 - inset, z1: r.z1 - inset };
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

/**
 * 7c''. Free Brushes, Stage 8 (the remainder): round pits, once the kinds are known. With `features.pitRound` (per tier) each 2 m pit is picked (`SALT.pitRound`) to be round
 * where its floor is at least `PIT_ROUND_MIN` from its centre on each axis, but in the Entrance, the Stairs Hall and a Treasure Hall (their markers stand off the centre,
 * where the step runs). Its floor's wall is a 16-gon inscribed in the pit's rect, the corners outside it filled at the rim's height, and its two straight steps give way to
 * one curved step (`roundPit`) that starts at one of the 16-gon's four corners toward the rect's corners and turns either way (`SALT.pitCurve`). One that cannot be cut stays a
 * rect pit. With none (or 0) no pick is made.
 */
export function roundPits(b: FloorBuilder): void {
  const { t, tier, halls, kind, featureOf, entrance, stairs, pick } = b;
  const rp = t.features.pitRound;
  const percent = rp ? rp[Math.min(tier, rp.length) - 1]! : 0;
  if (percent <= 0) return;
  halls.forEach((hall, h) => {
    const f = featureOf[h];
    // A great hall's stays square: as wide as that, the corners filled outside the round wall end too sharp for the compiler.
    if (hall.great || f?.kind !== 'pit' || pick(h, SALT.pitRound, 100) >= percent) return;
    if (f.depth !== 2 || h === entrance || h === stairs || kind[h] === 'Treasure') return;
    const round = roundPit(f, pick(h, SALT.pitCurve, 8));
    if (round) featureOf[h] = { ...f, steps: [], round };
  });
}

/**
 * Free Brushes, Stage 8 (the remainder): pit `f` made round, its curved step starting at the 16-gon's corner `4 * (start % 4) + 2` (toward the rect's north-east, north-west,
 * south-west or south-east corner, so its head and pier end toward the opposite one: a head on a side's middle left the pier joined to the rim only past a corner of
 * the wall, where walking-only Walk the AI stuck) and climbing anticlockwise (`start` under 4) or clockwise: a half turn of 8 slices, its right side on the pit's wall and its left `PIT_STEP_WIDE` in (the 16-gon
 * of the pit's half extents less that), each slice rising a quarter of the pit's 2 m (a twisted slice's step). Beyond its head the pier, a Platform at the rim's height
 * from the head to the wall's next corner, its far face square to the wall's next side (`PIER_LEAN` toward the pier) and `PIT_STEP_WIDE` long: a face along a radius would
 * meet the wall at 78.75°, which the compiler's sharp-corner rule refuses. The face's direction is the side's normal over its length (`Math.sqrt`, exact in IEEE doubles: no
 * trig), snapped. Null when the pit is too small or a piece is not convex.
 */
function roundPit(f: DelverPit, start: number): NonNullable<DelverPit['round']> | null {
  const p = f.pit;
  const [cx, cz, a, b] = [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, (p.x1 - p.x0) / 2, (p.z1 - p.z0) / 2];
  if (a < PIT_ROUND_MIN || b < PIT_ROUND_MIN) return null;
  // Squashed under two thirds (16 x 10 m), it leaves 3 m of floor at the step's foot, where walking-only Walk the AI stuck on some ways in.
  if (3 * Math.min(a, b) < 2 * Math.max(a, b)) return null;
  const outline = round16(cx, cz, a, b);
  const inner = round16(cx, cz, a - PIT_STEP_WIDE, b - PIT_STEP_WIDE);
  const s = 4 * (start % 4) + 2;
  const dir = start < 4 ? 1 : -1;
  const at = (k: number) => (((s + dir * k) % 16) + 16) % 16;
  const right = Array.from({ length: 9 }, (_, k) => outline[at(k)]!);
  const left = Array.from({ length: 9 }, (_, k) => inner[at(k)]!);
  const y = f.rim - f.depth;
  const strip = stripFault(left, right, y, f.rim);
  if ('fault' in strip) return null;
  const [q, n] = [outline[at(9)]!, outline[at(10)]!];
  const [dx, dz] = [n.x - q.x, n.z - q.z];
  const len = Math.sqrt(dx * dx + dz * dz);
  const inward = -dz * (cx - q.x) + dx * (cz - q.z) > 0 ? 1 : -1;
  const far: GroundPoint = { x: onStep(q.x + (inward * -dz * PIT_STEP_WIDE - dx * PIER_LEAN) / len), z: onStep(q.z + (inward * dx * PIT_STEP_WIDE - dz * PIER_LEAN) / len) };
  const pier = anticlockwise([left[8]!, right[8]!, q, far]);
  // The pit floor inside the step is its inner 16-gon with the corner past the pier's head moved to the pier's far inner corner, so the pier's inner face is one of its
  // sides and no sliver of floor is left between them.
  const middle = inner.map((c, k) => (k === at(9) ? far : c));
  const turns = (o: readonly GroundPoint[]) =>
    o.every((c, k) => {
      const [c1, c2] = [o[(k + 1) % o.length]!, o[(k + 2) % o.length]!];
      return (c1.x - c.x) * (c2.z - c1.z) - (c1.z - c.z) * (c2.x - c1.x) > 0;
    });
  if (!turns(pier) || !turns(middle)) return null;
  return { outline, fills: cornerFills(p, outline), left: strip.left, right: strip.right, pier, middle };
}