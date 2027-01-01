/**
 * Tests only: Tuning Data whose Floors are flat (docs/plans/delver.md, Stage 6): no Hall levels and no galleries, so a Floor's plan is
 * Stage 5's plus the new fields (every `y` 0) and its compiled map is byte for byte Stage 5's. Delver tests whose expectations are about a
 * flat Floor run on it.
 */
import roomArt from '../../../data/delver/roomArt.json';
import type { TuningData } from '../../tuning';

/** `tuning` with 1 or 2 Rest Halls on every Floor (no `delver.restEvery`), as before the campfires went to the even Floors. */
export function everyFloorRests(tuning: TuningData): TuningData {
  const { restEvery: _, ...delver } = tuning.delver;
  return { ...tuning, delver: { ...delver, floor: { ...delver.floor, rests: [1, 2] } } };
}

/** `tuning` without `delver.tierRooms` (issue #135): every Floor of every tier has `delver.floor.rooms` Halls, as before it. With `everyFloorRests`. */
export function fullFloors(tuning: TuningData): TuningData {
  const { tierRooms: _, ...delver } = everyFloorRests(tuning).delver;
  return { ...tuning, delver };
}

/** `tuning` without `delver.floor.routeHalls` and `patrolsInLine`: patrols only on loops clear of the in-line Halls, as before the out-and-back routes, so a Floor is the one before them byte for byte. */
export function noRoutes(tuning: TuningData): TuningData {
  const { routeHalls: _, patrolsInLine: __, ...floor } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `tuning` without `delver.floor.pillars.shapes` and `cover` (docs/plans/free-brushes.md, Stage 6): square pillars only and no cover, so a Floor is the one before Stage 6 byte for byte. */
export function noFreePillars(tuning: TuningData): TuningData {
  const { shapes: _, cover: __, ...pillars } = tuning.delver.floor.pillars;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, pillars } } };
}

/** `tuning` without `delver.floor.lava.free` (docs/plans/free-brushes.md, Stage 7): rect lava only, so a Floor is the one before Stage 7 byte for byte. */
export function noFreeLava(tuning: TuningData): TuningData {
  const { free: _, ...lava } = tuning.delver.floor.lava;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, lava } } };
}

/**
 * `tuning` without `delver.floor.features.daisFree` and `delver.floor.galleries.spiralPercent` (docs/plans/free-brushes.md, Stage 8): rect daises and straight gallery Ramps
 * only, so a Floor is the one before Stage 8 byte for byte. It takes the remainder of Stage 8 off too (`noRoundRest`).
 */
export function noFreeVerticals(tuning: TuningData): TuningData {
  const f = noRoundRest(tuning).delver.floor;
  const { daisFree: _d, ...features } = f.features;
  const { spiralPercent: _s, ...galleries } = f.galleries;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, features, galleries } } };
}

/**
 * `tuning` without the remainder of Stage 8 (docs/plans/free-brushes.md): no `daisFree.stepPercent`, `features.pitRound` or `galleries.ringPercent`, so a Floor is the
 * one of `DELVER_VERSION` 30 byte for byte (its Stage 8 daises and spirals kept), but for a spiral gallery's Fight Hall: its post is now the Hall's centre
 * (`markers.ts`'s `postOf`), not the spiral's 3 m Deck. With spirals off too (`noFreeVerticals`) it is.
 */
export function noRoundRest(tuning: TuningData): TuningData {
  const f = tuning.delver.floor;
  const { pitRound: _p, daisFree, ...rest } = f.features;
  const features = daisFree ? { ...rest, daisFree: { percent: daisFree.percent, roundPercent: daisFree.roundPercent } } : rest;
  const { ringPercent: _r, ...galleries } = f.galleries;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, features, galleries } } };
}

/** `tuning` without `delver.floor.setPieces.rooms`, its `weights.room` 1 again: a Hall gets a drawn room by its roll alone, so a Floor is the one of `DELVER_VERSION` 40 byte for byte. */
export function noRoomCount(tuning: TuningData): TuningData {
  const { rooms: _, ...setPieces } = tuning.delver.floor.setPieces;
  if (_ === undefined) return tuning;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, setPieces: { ...setPieces, weights: { ...setPieces.weights, room: 1 } } } } };
}

/** `tuning` without `delver.floor.edges` (docs/plans/delver-feature-audit.md, item 2): lava 4 m down and 6 m from every Hall's centre and splits a level deep, so a Floor is the one of `DELVER_VERSION` 39 byte for byte. */
export function noEdges(tuning: TuningData): TuningData {
  const { edges: _, ...floor } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `tuning` without `delver.floor.posts` (docs/plans/delver-feature-audit.md): every guard at its Hall's centre or on its Deck. */
export function noPosts(tuning: TuningData): TuningData {
  const { posts: _, ...floor } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `tuning` with its guards on their ground, but chasing at once (no `delver.floor.posts.hold`). */
export function noHold(tuning: TuningData): TuningData {
  const { hold: _, ...posts } = tuning.delver.floor.posts!;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, posts } } };
}

/** `tuning` with the lava pit's old weight, 2, and lava's old chances (docs/plans/delver-big-rooms.md: 3 since the big rooms left it few great halls): each Hall has the lava it had, so the Floors found or pinned before that are unchanged. */
export function rarePits(tuning: TuningData): TuningData {
  const { floor } = tuning.delver;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...floor, lava: { ...floor.lava, percent: [20, 55, 70], weights: { ...floor.lava.weights, pit: 2 } } } } };
}

/** `tuning` with vast halls as `DELVER_VERSION` 50 had them (docs/plans/delver-big-rooms.md): no gallery and pit at once, no extra Warbands and the old sizes, so a Floor is that version's byte for byte. */
export function noVastBoth(tuning: TuningData): TuningData {
  const { floor } = tuning.delver;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...floor, great: { ...floor.great, vast: { percent: floor.great.vast!.percent, half: [20, 26] } } } } };
}

/** `tuning` without `delver.floor.great.vast` and `features` and with the great halls' old lengths and the old climbs (docs/plans/delver-big-rooms.md): flat great halls over two cells, so a Floor is the one of `DELVER_VERSION` 49 byte for byte. */
export function noBigRooms(tuning: TuningData): TuningData {
  const { floor } = tuning.delver;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...floor, great: { count: floor.great.count, half: [18, 22] }, ...(floor.heights ? { heights: { ...floor.heights, changePercent: 60, dropPercent: 50 } } : {}) } } };
}

/** `noBigRooms(noPosts(noEdges(noRoomCount(tuning))))` without `delver.floor.heights` and `pairs` (docs/plans/delver-heights.md): low ceilings, one level a Passage and one feature a Hall, so a Floor is the one of `DELVER_VERSION` 38 byte for byte. */
export function noHeights(tuning: TuningData): TuningData {
  const { heights: _, pairs: _p, ...floor } = noBigRooms(noPosts(noEdges(noRoomCount(tuning)))).delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `noHeights(tuning)` without `delver.floor.skeleton` (docs/plans/delver-variety.md, part 3): every Floor a warren, no suite, side room or wide Passage, so a Floor is the one of `DELVER_VERSION` 37 byte for byte. */
export function noSkeleton(tuning: TuningData): TuningData {
  const { skeleton: _, ...floor } = noHeights(tuning).delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `tuning` without `delver.floor.angledPercent` (docs/plans/free-brushes.md, Stage 12): no L turns angled, so with `noSkeleton` a Floor is the one of `DELVER_VERSION` 35 byte for byte. */
export function noAngled(tuning: TuningData): TuningData {
  const { angledPercent: _, ...floor } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor } };
}

/** `noSkeleton(tuning)` without `delver.floor.shapes.weights.octagon`, `round` and `cavern` (docs/plans/free-brushes.md, Stages 11a to 11c): no Hall has an outline, so a Floor is the one of `DELVER_VERSION` 32 byte for byte. */
export function noFreeHalls(tuning: TuningData): TuningData {
  const f = noAngled(noSkeleton(tuning)).delver.floor;
  const { octagon: _, round: _r, cavern: _c, ...weights } = f.shapes.weights;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, shapes: { ...f.shapes, weights } } } };
}

/**
 * `tuning` with `delver.floor.setPieces.weights.room` 0 and no drawn rooms (docs/plans/delver.md, Stage 7g), the rest unchanged: no room is picked, so a Floor is 7f's byte for byte whatever room files are committed.
 * Since free Brushes Stage 6 it also takes the free pillars and cover off (`noFreePillars`), since Stage 7 the free lava shapes (`noFreeLava`) and since Stage 8 the free daises and
 * spiral galleries (`noFreeVerticals`) and since Stage 11a the octagonal Halls (`noFreeHalls`), so every pin taken on it before holds.
 */
export function noRooms(tuning: TuningData): TuningData {
  const f = noRoutes(noFreeHalls(noFreeVerticals(noFreeLava(noFreePillars(tuning))))).delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, setPieces: { ...f.setPieces, weights: { ...f.setPieces.weights, room: 0 } }, drawnRooms: [] } } };
}

/** `tuning` with `delver.floor.prisoners.percent` [0] (docs/plans/prisoner.md), and no `mirror` (docs/plans/mirror.md), the rest unchanged: no Floor is rolled for a Prisoner Hall or holds the Mirror Hall and no leaf is kept for one, so a Floor is the one from before Stage 5 shipped them, byte for byte. */
export function noPrisoners(tuning: TuningData): TuningData {
  const { mirror: _none, ...f } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, prisoners: { percent: [0] } } } };
}

/** `tuning` with `delver.floor.setPieces.percent` [0] (docs/plans/delver.md, Stage 7f) and no Prisoner Hall (`noPrisoners`), the rest unchanged: no Hall is rolled for a set piece and no pick is made, so a Floor's plan, source and map are 7d's byte for byte. */
export function noSetPieces(tuning: TuningData): TuningData {
  const f = noPrisoners(noRooms(tuning)).delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, setPieces: { ...f.setPieces, percent: [0] } } } };
}

/** `tuning` with `delver.floor.lava.percent` [0] (docs/plans/delver.md, Stage 7d) and no set pieces (`noSetPieces`), the rest unchanged: no Hall takes lava and no pick is made, so a Floor's plan, source and map are 7c's byte for byte. It does not apply `fullFloors`. */
export function noLava(tuning: TuningData): TuningData {
  const f = noSetPieces(tuning).delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, lava: { ...f.lava, percent: [0] } } } };
}

/** `tuning` with `delver.floor.levels` { max 0, min 1, changePercent 0, galleryPercent 0 }. */
export function flatFloors(tuning: TuningData): TuningData {
  // Stage 7c's splits, pits and daises (and its gallery knobs) go too: a flat Floor has no raised or sunk floor.
  tuning = flatHalls(tuning);
  return { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, levels: { max: 0, min: 1, changePercent: 0, galleryPercent: 0 } } } };
}

/**
 * `tuning` with the Stage 7c knobs off, lava off (`noLava`) and every Floor full length (`fullFloors`) (`galleries.wrapPercent` 0, `galleries.stairPercent` 0, `features.percent` 0 and `features.daisPercent` 0), the rest unchanged: no gallery wraps, none is picked as a stairwell and no Hall takes a split, a pit or a dais, so a Floor's plan, source and map are 7b's byte for byte.
 */
export function flatHalls(tuning: TuningData): TuningData {
  // Every Floor full length too (`fullFloors`), so 7b's pins hold on every Floor.
  tuning = fullFloors(tuning);
  tuning = noLava(tuning);
  const f = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, galleries: { ...f.galleries, wrapPercent: 0, stairPercent: 0 }, features: { ...f.features, percent: 0, daisPercent: 0 } } } };
}

/** `tuning` with Stage 6's lattice and the Stage 7a, 7b and 7c knobs off: cols 7, rows 6, rooms 22, gaps [22, 24, 26, 28], halfSize [5, 11], `turnPercent` 0 and no great halls. `flatFloors(flatRooms(t))` is Stage 5's flat Floor. */
export function flatRooms(tuning: TuningData): TuningData {
  const t = flatHalls(tuning);
  return {
    ...t,
    delver: {
      ...t.delver,
      floor: { ...t.delver.floor, cols: 7, rows: 6, rooms: 22, gaps: [22, 24, 26, 28], halfSize: [5, 11], turnPercent: 0, great: { count: [0, 0], half: [12, 16] }, shapes: { ...t.delver.floor.shapes, percent: 0 }, pillars: { ...t.delver.floor.pillars, percent: 0 } },
    },
  };
}

/** `flatHalls(tuning)` with `delver.floor.shapes.percent` and `pillars.percent` 0 (the weights unchanged): every Hall a rect, no gallery wraps, and the plan is 7a's plus the new fields. */
export function plainHalls(tuning: TuningData): TuningData {
  const t = flatHalls(tuning);
  const f = t.delver.floor;
  return { ...t, delver: { ...t.delver, floor: { ...f, shapes: { ...f.shapes, percent: 0 }, pillars: { ...f.pillars, percent: 0 } } } };
}

/** `tuning` without `delver.floor.themes` and the castle's own new rooms (docs/plans/castle-dungeon.md): every room dealt on every Floor, caverns and diamond pillars rolled, the rooms picked by their weights then, so a Floor is the one of `DELVER_VERSION` 45. */
export function noThemes(tuning: TuningData): TuningData {
  const { themes: _, ...floor } = tuning.delver.floor;
  const old = new Set(['gaol', 'crypt', 'divan', 'alcazar', 'geode', 'grotto', 'maw', 'brimstone']);
  const weights: Readonly<Record<string, number>> = { bastion: 2, crypt: 8, gaol: 1, rafters: 2 };
  const drawnRooms = floor.drawnRooms.filter((r) => r.theme !== 'frostkeep' && (old.has(r.name) || !(r.name in roomArt))).map((r) => (r.name in weights ? { ...r, weight: weights[r.name]! } : r));
  return { ...tuning, delver: { ...tuning.delver, floor: { ...floor, drawnRooms } } };
}

/** `noThemes(tuning)` without the themed rooms (docs/plans/room-art.md): the drawn rooms are dealt as before them, so a Floor is the one of `DELVER_VERSION` 44, on whose Floors a suite's seeds were found. */
export function noThemedRooms(tuning: TuningData): TuningData {
  const { floor } = noThemes(tuning).delver;
  const drawnRooms = floor.drawnRooms.filter((r) => !(r.name in roomArt));
  return { ...tuning, delver: { ...tuning.delver, floor: { ...floor, drawnRooms } } };
}

/** `tuning` with no guard at the Stairs (`delver.stairsGuard` off), for the cases about the other Warbands. */
export const noStairsGuard = (tuning: TuningData): TuningData => ({ ...tuning, delver: { ...tuning.delver, stairsGuard: false } });

/** `tuning` with no `delver.floor.mirror` (docs/plans/mirror.md): Floor 5 as it was before the Mirror Hall, byte for byte. */
export function noMirror(tuning: TuningData): TuningData {
  const { mirror: _none, ...f } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: f } };
}
