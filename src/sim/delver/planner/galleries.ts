/**
 * `planFloor`'s galleries (docs/plans/delver.md, Stages 6 and 7c): step 3b picks which Halls take one, on which wall and whether its Deck wraps a
 * corner; step 7b cuts each from its Hall's final rect, once the kinds are known and the Boss Hall has grown.
 */
import { stripFault, type GroundPoint, type Rect, type Side } from '../../../map/source';
import { CENTRE_CLEAR, DECK_MIN, DIAGONAL_PATH, DOOR_LANE, DOOR_SIDE, GALLERY_APPROACH, GALLERY_DEPTH, GALLERY_RAMP, LEVEL_RISE, RING_ROUND, SPIRAL_CORE, SPIRAL_DECK, SPIRAL_POCKET } from '../dims';
import { anticlockwise, apartBy, halfTurn, ringFill, wallFrame } from '../geometry';
import { endWall, opposite, SIDES } from '../lattice';
import type { DelverGallery } from '../plan';
import type { FloorBuilder, GreatFeature } from './builder';
import { SALT } from './salt';

/**
 * Whether the Deck along wall `d` of Hall `h` covers the wall's centre line with the Passage's width and a metre each side, the strip's
 * `GALLERY_DEPTH` squares at its low and high ends left out when `trimLo` and `trimHi` (they belong to the walls across).
 */
function wrapCovers(b: FloorBuilder, h: number, d: number, trimLo: boolean, trimHi: boolean): boolean {
  const { halls, w } = b;
  const r = halls[h]!.rect;
  const alongX = d % 2 === 0;
  const lo = (alongX ? r.x0 : r.z0) + (trimLo ? GALLERY_DEPTH : 0);
  const hi = (alongX ? r.x1 : r.z1) - (trimHi ? GALLERY_DEPTH : 0);
  const centre = alongX ? halls[h]!.cx : halls[h]!.cz;
  const lines = halls[h]!.great ? halls[h]!.slots.flatMap((sl) => (sl.d === d ? [sl.line] : [])) : [centre];
  return lines.every((line) => lo <= line - (w / 2 + 1) && line + (w / 2 + 1) <= hi);
}

/**
 * docs/plans/delver-big-rooms.md: rolls each great hall for a height feature by `great.features` (`greatWants`): the kind picked by weight, then the other weighted ones in
 * order, for when it does not fit. Never one kept for a Lava Bridge. Without it no pick is made.
 */
function rollGreat(b: FloorBuilder): void {
  const { t, halls, pick, byWeight, setPieceHall } = b;
  const f = t.great.features;
  const both = t.great.vast?.both;
  b.vastBoth = halls.map((hall, h) => both !== undefined && hall.cells.length === 4 && !setPieceHall(h) && pick(h, SALT.vastBoth, 100) < both[Math.min(b.tier, both.length) - 1]!);
  b.greatWants = halls.map((hall, h) => {
    if (b.vastBoth[h]) return ['gallery', 'pit'];
    if (!f || !hall.great || setPieceHall(h) || pick(h, SALT.greatFeature, 100) >= (b.startGreat && h === 0 ? f.bossPercent : f.percent)) return null;
    const weights = GREAT_FEATURES.map((k) => f.weights[k]);
    const first = byWeight(h, SALT.greatFeatureKind, weights);
    return GREAT_FEATURES.map((_, n) => (first + n) % GREAT_FEATURES.length).filter((k) => weights[k]! > 0).map((k) => GREAT_FEATURES[k]!);
  });
}
const GREAT_FEATURES: readonly GreatFeature[] = ['split', 'pit', 'gallery'];

/** 3b. Galleries: a seeded share of the Halls with room for one (`roomFor`) get one (side n, e, s, w order), and each great hall rolled for one (`rollGreat`). Never a set piece's Hall. */
export function pickGalleries(b: FloorBuilder): void {
  const { t, halls, pick, setPieceHall, roomFor, hasOn } = b;
  b.gal = halls.map(() => null);
  rollGreat(b);
  if (t.levels.galleryPercent > 0) {
    const fitting = halls.map((hall, h) => (hall.great || setPieceHall(h) ? [] : [0, 1, 2, 3].filter((d) => roomFor(h, d, hasOn(h, d)))));
    const withRoom = halls
      .map((_, h) => ({ h, key: pick(h, SALT.galleryOrder, 0x1_0000_0000) }))
      .filter((c) => fitting[c.h]!.length > 0)
      .sort((a, b) => a.key - b.key || a.h - b.h);
    const wantedGal = Math.floor((withRoom.length * t.levels.galleryPercent + 99) / 100);
    for (const { h } of withRoom.slice(0, wantedGal)) gallery(b, h, fitting[h]!);
  }
  halls.forEach((_, h) => {
    if (b.greatWants[h]?.[0] === 'gallery') greatGallery(b, h);
  });
}

/** Whether a gallery's strip along wall `d` of Hall `h` leaves every slot of side `side` (across from its end) clear: a great hall's long sides have doorways near its corners. */
function endClear(b: FloorBuilder, h: number, d: number, side: number): boolean {
  const { halls, w } = b;
  const { rect: r, slots } = halls[h]!;
  const wall = [r.z1, r.x1, r.z0, r.x0][d]!;
  return slots.every((sl) => sl.d !== side || Math.abs(sl.line - wall) >= GALLERY_DEPTH + w / 2 + 1);
}

/** Great hall `h`'s gallery, on a side with room for one; whether it has one. */
export function greatGallery(b: FloorBuilder, h: number): boolean {
  const sides = [0, 1, 2, 3].filter((d) => b.roomFor(h, d, b.hasOn(h, d)) && endClear(b, h, d, (d + 1) % 4) && endClear(b, h, d, (d + 3) % 4));
  if (sides.length > 0) gallery(b, h, sides);
  return sides.length > 0;
}

/** Hall `h` takes a gallery on one of `sides`. A great hall's always turns a corner where that fits. */
function gallery(b: FloorBuilder, h: number, sides: readonly number[]): void {
  const { t, halls, pick, hasOn, spanOf, gal } = b;
  // A stairwell's side (one that holds a tree Passage) is taken with `stairPercent`'s chance when there is one.
  const high = sides.filter((d) => hasOn(h, d));
  const d = t.galleries.stairPercent > 0 && high.length > 0 && pick(h, SALT.galleryStair, 100) < t.galleries.stairPercent ? high[pick(h, SALT.gallerySide, high.length)]! : sides[pick(h, SALT.gallerySide, sides.length)]!;
  const end = pick(h, SALT.galleryEnd, 2) as 0 | 1;
  const wraps: number[] = [];
  if (t.galleries.wrapPercent > 0 && (halls[h]!.great || pick(h, SALT.galleryWrap, 100) < t.galleries.wrapPercent)) {
    const w1 = endWall(d, end);
    // An L fits when the Hall is deep enough across `w1` and its Deck covers `w1`'s centre line; a U when the opposite wall's Deck covers its own.
    if (spanOf(h, w1).across >= GALLERY_DEPTH + CENTRE_CLEAR && wrapCovers(b, h, w1, d > 1, d <= 1) && (!halls[h]!.great || endClear(b, h, w1, opposite(d)))) {
      wraps.push(w1);
      const w2 = opposite(d);
      if (pick(h, SALT.galleryU, 100) < t.galleries.uPercent && wrapCovers(b, h, w1, true, true) && wrapCovers(b, h, w2, false, false) && (!halls[h]!.great || endClear(b, h, w2, opposite(w1)))) wraps.push(w2);
    }
  }
  gal[h] = { d, end, wraps };
}

/**
 * 7b. Each gallery's geometry from its Hall's final rect (the Boss Hall's grown): a strip `GALLERY_DEPTH` in from its wall, cut along the
 * wall into the Deck (from one corner), the Ramp (rising toward the Deck) and an approach of the Hall's own floor.
 *
 * Free Brushes, Stage 8: with `galleries.spiralPercent` (per tier) a gallery may be picked (`SALT.gallerySpiral`) for a half-turn Ramp round a core (`spiralOf`); one that does not
 * fit keeps its straight Ramp. With none (or 0) no pick is made. The remainder of Stage 8: with `galleries.ringPercent` (per tier) a wrapped gallery may be picked
 * (`SALT.galleryRing`) for a ring, its Decks filling each corner they turn to a quarter round (`ringOf`). With none (or 0) no pick is made.
 */
export function cutGalleries(b: FloorBuilder): void {
  const { t, tier, pick, halls, gal, feat, level, galWalls, hasOn } = b;
  const sp = t.galleries.spiralPercent;
  const spiralP = sp ? sp[Math.min(tier, sp.length) - 1]! : 0;
  const rg = t.galleries.ringPercent;
  const ringP = rg ? rg[Math.min(tier, rg.length) - 1]! : 0;
  const n = halls.length;
  b.galleryOf = new Array<DelverGallery | undefined>(n).fill(undefined);
  const galleryOf = b.galleryOf;
  halls.forEach((hall, h) => {
    const g = gal[h];
    if (!g) return;
    const r = hall.rect;
    const side = SIDES[g.d]!;
    const alongX = g.d % 2 === 0;
    const u0 = alongX ? r.x0 : r.z0;
    const u1 = alongX ? r.x1 : r.z1;
    const [d0, d1, r0, r1] = g.end === 0 ? [u0, u1 - GALLERY_APPROACH - GALLERY_RAMP, u1 - GALLERY_APPROACH - GALLERY_RAMP, u1 - GALLERY_APPROACH] : [u0 + GALLERY_APPROACH + GALLERY_RAMP, u1, u0 + GALLERY_APPROACH, u0 + GALLERY_APPROACH + GALLERY_RAMP];
    // Across the wall the strip is `GALLERY_DEPTH` deep: n and e walls are at the high coordinate, s and w at the low one.
    const across = (): [number, number] => (g.d <= 1 ? [(alongX ? r.z1 : r.x1) - GALLERY_DEPTH, alongX ? r.z1 : r.x1] : [alongX ? r.z0 : r.x0, (alongX ? r.z0 : r.x0) + GALLERY_DEPTH]);
    const [c0, c1] = across();
    const rect = (a: number, b: number): Rect => (alongX ? { x0: a, z0: c0, x1: b, z1: c1 } : { x0: c0, z0: a, x1: c1, z1: b });
    const up: Side = alongX ? (g.end === 0 ? 'w' : 'e') : g.end === 0 ? 's' : 'n';
    // A wrap's Decks: the strip along each wrap wall, cut along the wall (`from`, `to`) clear of the strips of the walls across it, the first wall's
    // and (for a U) the opposite one's. The strip is `GALLERY_DEPTH` in from its wall: n and e at the high coordinate, s and w at the low one.
    const strip = (wd: number, from: number, to: number): Rect => {
      const ax = wd % 2 === 0;
      const lo = ax ? r.x0 : r.z0;
      const hi = ax ? r.x1 : r.z1;
      const [a0, a1] = [lo + from, hi - to];
      const [lo2, hi2] = wd <= 1 ? [(ax ? r.z1 : r.x1) - GALLERY_DEPTH, ax ? r.z1 : r.x1] : [ax ? r.z0 : r.x0, (ax ? r.z0 : r.x0) + GALLERY_DEPTH];
      return ax ? { x0: a0, z0: lo2, x1: a1, z1: hi2 } : { x0: lo2, z0: a0, x1: hi2, z1: a1 };
    };
    const [w1, w2] = g.wraps;
    const decks: Rect[] = [];
    if (w1 !== undefined) {
      const u = w2 !== undefined;
      decks.push(strip(w1, g.d > 1 || u ? GALLERY_DEPTH : 0, g.d <= 1 || u ? GALLERY_DEPTH : 0));
      if (w2 !== undefined) decks.push(strip(w2, 0, 0));
    }
    const wrap = w1 !== undefined ? { walls: g.wraps.map((x) => SIDES[x]!), decks } : undefined;
    // docs/plans/delver-big-rooms.md: in a vast hall with a pit too it stands over the pit's rim, its Ramp on it: straight and with square corners, so the rim before it stays wide.
    const f = feat[h];
    const base = f?.kind === 'pit' ? level[h]! * LEVEL_RISE + f.depth : undefined;
    const y = (base ?? level[h]! * LEVEL_RISE) + LEVEL_RISE;
    // A wrapped gallery keeps its straight Ramp: its first Deck must stay `GALLERY_DEPTH` deep to meet the wrap's.
    const spiral = spiralP > 0 && pick(h, SALT.gallerySpiral, 100) < spiralP && !wrap && base === undefined ? spiralOf(b, h, g.d, g.end, y) : null;
    // The remainder of Stage 8: a wrapped gallery may be a ring, its corners filled round (`ringOf`); one whose fills do not fit keeps square corners.
    const ring = ringP > 0 && wrap && base === undefined && pick(h, SALT.galleryRing, 100) < ringP ? ringOf(b, h, [g.d, ...g.wraps]) : null;
    galleryOf[h] = {
      side, end: g.end, y, ...(base !== undefined ? { base } : {}), deck: spiral ? spiral.deck : rect(d0, d1), ramp: spiral ? spiral.bounds : rect(r0, r1), up, high: galWalls(h).some((x) => hasOn(h, x)),
      ...(wrap ? { wrap } : {}), ...(spiral ? { spiral: { left: spiral.left, right: spiral.right, core: spiral.core, pier: spiral.pier } } : {}), ...(ring ? { ring } : {}),
    };
  });
}

/**
 * Free Brushes, Stage 8: Hall `h`'s gallery on wall `d` (its Deck at end `end`, at height `y`, no wrap) with a half-turn Ramp round a core in place of its straight Ramp, or
 * null when it does not fit. The Deck is `SPIRAL_DECK` deep and ends `SPIRAL_POCKET` from the far corner (its along extent `d0` to `d1`); the core's centre is the Deck's inner
 * front corner. In the wall's frame (u along, v in), the Ramp's sides run every 22.5° from the pocket's side of the Deck's front line (its foot, entered from the pocket) round
 * through the Hall to the Deck's side (its head, on the Deck's front edge), at radius `SPIRAL_CORE` and `DIAGONAL_PATH` more; the core is a Platform at the Deck's height on
 * its inner corners. It fits when the Deck is still `DECK_MIN` long and covers every doorway on its wall with a metre each side, and the Ramp's and core's bounds lie in the
 * Hall, apart from every held doorway's lane and the centre square.
 */
function spiralOf(b: FloorBuilder, h: number, d: number, end: 0 | 1, y: number): { deck: Rect; bounds: Rect; left: GroundPoint[]; right: GroundPoint[]; core: GroundPoint[]; pier: Rect } | null {
  const { halls, half, hy } = b;
  const hall = halls[h]!;
  const r = hall.rect;
  const alongX = d % 2 === 0;
  const [u0, u1] = alongX ? [r.x0, r.x1] : [r.z0, r.z1];
  const cu = end === 0 ? u1 - SPIRAL_POCKET : u0 + SPIRAL_POCKET;
  // The Deck stops at the pier, which runs from the Ramp's head's far side to the core's far side.
  const reach = SPIRAL_CORE + DIAGONAL_PATH;
  const [d0, d1] = end === 0 ? [u0, cu - reach] : [cu + reach, u1];
  const [p0, p1] = end === 0 ? [cu - reach, cu + SPIRAL_CORE] : [cu - SPIRAL_CORE, cu + reach];
  if (d1 - d0 < DECK_MIN) return null;
  const held = hall.slots.filter((sl) => sl.p !== -1);
  if (held.some((sl) => sl.d === d && (sl.line - half - 1 < d0 || sl.line + half + 1 > d1))) return null;
  const at = wallFrame(r, d);
  const inner = halfTurn(at, cu, SPIRAL_DECK, SPIRAL_CORE, end === 1);
  // The outer side's second and second-last corners are squared to its ends' along the wall, so its end slices' outer edges run square off the Deck's front line: a
  // 22.5° chord left a sliver of floor beside them, under a body's width, that the navmesh never reached (found by `ai-walk`).
  const round = halfTurn(at, cu, SPIRAL_DECK, SPIRAL_CORE + DIAGONAL_PATH, end === 1);
  const square = (c: GroundPoint, e: GroundPoint): GroundPoint => (alongX ? { x: e.x, z: c.z } : { x: c.x, z: e.z });
  const outer = round.map((c, k) => (k === 1 ? square(c, round[0]!) : k === round.length - 2 ? square(c, round[round.length - 1]!) : c));
  const box = (a: number, z: number): Rect => {
    const [c0, c1] = [at(a, 0), at(z, SPIRAL_DECK)];
    return { x0: Math.min(c0.x, c1.x), z0: Math.min(c0.z, c1.z), x1: Math.max(c0.x, c1.x), z1: Math.max(c0.z, c1.z) };
  };
  const pier = box(p0, p1);
  const all = [...inner, ...outer, { x: pier.x0, z: pier.z0 }, { x: pier.x1, z: pier.z1 }];
  const bounds: Rect = { x0: Math.min(...all.map((p) => p.x)), z0: Math.min(...all.map((p) => p.z)), x1: Math.max(...all.map((p) => p.x)), z1: Math.max(...all.map((p) => p.z)) };
  const lanes: Rect[] = held.map((sl) => {
    const [lo, hi] = [sl.line - half - DOOR_SIDE, sl.line + half + DOOR_SIDE];
    return sl.d === 0 ? { x0: lo, z0: r.z1 - DOOR_LANE, x1: hi, z1: r.z1 } : sl.d === 2 ? { x0: lo, z0: r.z0, x1: hi, z1: r.z0 + DOOR_LANE } : sl.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: lo, x1: r.x1, z1: hi } : { x0: r.x0, z0: lo, x1: r.x0 + DOOR_LANE, z1: hi };
  });
  const centre: Rect = { x0: hall.cx - CENTRE_CLEAR, z0: hall.cz - CENTRE_CLEAR, x1: hall.cx + CENTRE_CLEAR, z1: hall.cz + CENTRE_CLEAR };
  const inside = bounds.x0 >= r.x0 && bounds.x1 <= r.x1 && bounds.z0 >= r.z0 && bounds.z1 <= r.z1;
  if (!inside || !apartBy(bounds, centre, 0) || !lanes.every((ln) => apartBy(bounds, ln, 0))) return null;
  const strip = stripFault(inner, outer, hy(h), y);
  if ('fault' in strip) return null;
  return { deck: box(d0, d1), bounds, left: strip.left, right: strip.right, core: anticlockwise(inner), pier };
}

/**
 * Free Brushes, Stage 8 (the remainder): a ring gallery's fills in Hall `h` whose Decks run along `walls` (its first wall, then its wrap's, in order: a corner between each
 * two in turn), or null when one does not fit. In each corner the Decks' inner corner is `GALLERY_DEPTH` in from both walls; the fill rounds it by a quarter of radius
 * `RING_ROUND` (`ringFill`), inside the square from there `RING_ROUND` further in, which must keep off the centre square and every held doorway's lane on a wall the gallery
 * does not run along (those doorways are at the floor; the gallery's own are on its Decks, which the fill only widens).
 */
function ringOf(b: FloorBuilder, h: number, walls: readonly number[]): GroundPoint[][] | null {
  const { halls, half } = b;
  const hall = halls[h]!;
  const r = hall.rect;
  const lanes: Rect[] = hall.slots
    .filter((sl) => sl.p !== -1 && !walls.includes(sl.d))
    .map((sl) => {
      const [lo, hi] = [sl.line - half - DOOR_SIDE, sl.line + half + DOOR_SIDE];
      return sl.d === 0 ? { x0: lo, z0: r.z1 - DOOR_LANE, x1: hi, z1: r.z1 } : sl.d === 2 ? { x0: lo, z0: r.z0, x1: hi, z1: r.z0 + DOOR_LANE } : sl.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: lo, x1: r.x1, z1: hi } : { x0: r.x0, z0: lo, x1: r.x0 + DOOR_LANE, z1: hi };
    });
  const centre: Rect = { x0: hall.cx - CENTRE_CLEAR, z0: hall.cz - CENTRE_CLEAR, x1: hall.cx + CENTRE_CLEAR, z1: hall.cz + CENTRE_CLEAR };
  const fills: GroundPoint[][] = [];
  for (let k = 0; k + 1 < walls.length; k++) {
    // The corner between two walls in turn: x from the e or w one, z from the n or s one; `sx`, `sz` the way into the Hall.
    const [ew, ns] = walls[k]! % 2 === 1 ? [walls[k]!, walls[k + 1]!] : [walls[k + 1]!, walls[k]!];
    const sx = ew === 1 ? -1 : 1;
    const sz = ns === 0 ? -1 : 1;
    const px = (ew === 1 ? r.x1 : r.x0) + sx * GALLERY_DEPTH;
    const pz = (ns === 0 ? r.z1 : r.z0) + sz * GALLERY_DEPTH;
    const [qx, qz] = [px + sx * RING_ROUND, pz + sz * RING_ROUND];
    const square: Rect = { x0: Math.min(px, qx), z0: Math.min(pz, qz), x1: Math.max(px, qx), z1: Math.max(pz, qz) };
    const inside = square.x0 >= r.x0 && square.x1 <= r.x1 && square.z0 >= r.z0 && square.z1 <= r.z1;
    if (!inside || !apartBy(square, centre, 0) || !lanes.every((ln) => apartBy(square, ln, 0))) return null;
    fills.push(...ringFill(px, pz, sx, sz, RING_ROUND));
  }
  return fills;
}