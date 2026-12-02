/**
 * `planFloor`'s galleries (docs/plans/delver.md, Stages 6 and 7c): step 3b picks which Halls take one, on which wall and whether its Deck wraps a
 * corner; step 7b cuts each from its Hall's final rect, once the kinds are known and the Boss Hall has grown.
 */
import type { Rect, Side } from '../../../map/source';
import { CENTRE_CLEAR, GALLERY_APPROACH, GALLERY_DEPTH, GALLERY_RAMP, LEVEL_RISE } from '../dims';
import { endWall, opposite, SIDES } from '../lattice';
import type { DelverGallery } from '../plan';
import type { FloorBuilder } from './builder';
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
  return lo <= centre - (w / 2 + 1) && centre + (w / 2 + 1) <= hi;
}

/** 3b. Galleries: a seeded share of the Halls with room for one (`roomFor`) get one (side n, e, s, w order). Never a great hall or a set piece's Hall. */
export function pickGalleries(b: FloorBuilder): void {
  const { t, halls, pick, setPieceHall, roomFor, hasOn, spanOf } = b;
  b.gal = halls.map(() => null);
  const gal = b.gal;
  if (t.levels.galleryPercent > 0) {
    const fitting = halls.map((hall, h) => (hall.great || setPieceHall(h) ? [] : [0, 1, 2, 3].filter((d) => roomFor(h, d, hasOn(h, d)))));
    const withRoom = halls
      .map((_, h) => ({ h, key: pick(h, SALT.galleryOrder, 0x1_0000_0000) }))
      .filter((c) => fitting[c.h]!.length > 0)
      .sort((a, b) => a.key - b.key || a.h - b.h);
    const wantedGal = Math.floor((withRoom.length * t.levels.galleryPercent + 99) / 100);
    for (const { h } of withRoom.slice(0, wantedGal)) {
      const sides = fitting[h]!;
      // A stairwell's side (one that holds a tree Passage) is taken with `stairPercent`'s chance when there is one.
      const high = sides.filter((d) => hasOn(h, d));
      const d = t.galleries.stairPercent > 0 && high.length > 0 && pick(h, SALT.galleryStair, 100) < t.galleries.stairPercent ? high[pick(h, SALT.gallerySide, high.length)]! : sides[pick(h, SALT.gallerySide, sides.length)]!;
      const end = pick(h, SALT.galleryEnd, 2) as 0 | 1;
      const wraps: number[] = [];
      if (t.galleries.wrapPercent > 0 && pick(h, SALT.galleryWrap, 100) < t.galleries.wrapPercent) {
        const w1 = endWall(d, end);
        // An L fits when the Hall is deep enough across `w1` and its Deck covers `w1`'s centre line; a U when the opposite wall's Deck covers its own.
        if (spanOf(h, w1).across >= GALLERY_DEPTH + CENTRE_CLEAR && wrapCovers(b, h, w1, d > 1, d <= 1)) {
          wraps.push(w1);
          const w2 = opposite(d);
          if (pick(h, SALT.galleryU, 100) < t.galleries.uPercent && wrapCovers(b, h, w1, true, true) && wrapCovers(b, h, w2, false, false)) wraps.push(w2);
        }
      }
      gal[h] = { d, end, wraps };
    }
  }
}

/**
 * 7b. Each gallery's geometry from its Hall's final rect (the Boss Hall's grown): a strip `GALLERY_DEPTH` in from its wall, cut along the
 * wall into the Deck (from one corner), the Ramp (rising toward the Deck) and an approach of the Hall's own floor.
 */
export function cutGalleries(b: FloorBuilder): void {
  const { halls, gal, level, galWalls, hasOn } = b;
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
    galleryOf[h] = { side, end: g.end, y: level[h]! * LEVEL_RISE + LEVEL_RISE, deck: rect(d0, d1), ramp: rect(r0, r1), up, high: galWalls(h).some((x) => hasOn(h, x)), ...(wrap ? { wrap } : {}) };
  });
}
