/**
 * A Delver Floor's plan (docs/plans/delver.md, Stage 1): Halls on a lattice, joined by Passages (a spanning tree and a few
 * loops), each Hall given a kind, patrol loops drawn along the loops' cycles and the Delver markers placed. Plain data, pure
 * and seeded: every pick is `runPick` of the attempt's seed, the Floor, a slot and a salt, so every peer builds the same
 * Floor with nothing sent, and nothing here is stored in the Simulation. The Map Source and the fields come later
 * (`floorSource`, `delverBattle`); this file knows only metres.
 *
 * Only whole metres are used, but for a Passage's half-width (`passage / 2`, a half metre): no Map iteration, no
 * floating-point trig, every tie broken by the lower index.
 */
import type { TuningData } from '../../tuning';
import type { DelverFloorTuning, GalleryPiece } from '../../tuning/delver';
import { isFree, type Brush, type Doors, type GroundPoint, type MapMaterial, type Rect, type Side } from '../../map/source';
import { LEVEL_RISE } from './dims';
import { floorRects } from './geometry';
import { FloorBuilder } from './planner/builder';
import { placeDaises } from './planner/daises';
import { cutFeatures, pickFeatures, roundPits } from './planner/features';
import { cutGalleries, pickGalleries } from './planner/galleries';
import { placeHalls } from './planner/grow';
import { chooseEnds, chooseKinds } from './planner/kinds';
import { placeLava } from './planner/lava';
import { setLevels } from './planner/levels';
import { joinLoops } from './planner/loops';
import { finishHalls, placeMarkers } from './planner/markers';
import { anglePassages } from './planner/angles';
import { cutPassages } from './planner/passages';
import { drawPatrols } from './planner/patrols';
import { countSetPieceDrops, placeSetPieces } from './planner/setPieces';
import { shapeHalls } from './planner/shapes';
import type { ThemeName } from './theme';
import { drawTogether, widenPassages } from './planner/skeleton';
import { reservePrisoner } from './planner/prisoners';

export { floorRects, passagePieces, roomFeature, spiralGeometry, spiralOrder, uphillGeometry, type PassageRoute } from './geometry';
export { attemptSeed, SALT } from './planner/salt';
export { SET_PIECE_KINDS } from './planner/setPieces';

/** A point on a Floor with its height (m). */
export interface LevelPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * A Hall's shape (docs/plans/delver.md, Stage 7b): its rect, or its rect cut by solid Blocks in its corners (L, T, cross) or its middle (ring); or (free Brushes,
 * Stage 11a) a free shape, whose Enclosure is the Hall's `outline`: its rect with the four corners cut (octagon) or (Stage 11b) rounded (round, 16 sides) or
 * (Stage 11c) a rock and a nook in each (cavern, 16 sides, concave).
 */
export type HallShape = 'rect' | 'L' | 'T' | 'cross' | 'ring' | FreeHallShape;
export const FREE_HALL_SHAPES = ['octagon', 'round', 'cavern'] as const;
export type FreeHallShape = (typeof FREE_HALL_SHAPES)[number];

/** How a Hall's pillars stand: two rows along its long axis, or a grid; or (free Brushes, Stage 6) cover pieces on the grid's spots, in place of pillars. */
export type PillarLayout = 'colonnade' | 'grid' | 'cover';

/** A pillar's shape seen from above (free Brushes, Stage 6), inside its 2 x 2 m square: the square, the square with its corners cut (`OCTAGON_CUT`), or the square turned 45° (its corners on the square's sides' middles). */
export type PillarShape = 'square' | 'octagon' | 'diamond';

/** A cover piece (free Brushes, Stage 6): a free-standing Wall from `a` to `b` at 45°, on the Hall's floor up to `top` (m). */
export interface DelverCover {
  readonly a: GroundPoint;
  readonly b: GroundPoint;
  readonly top: number;
}

export type DelverHallKind = 'Entrance' | 'Stairs' | 'Boss' | 'Rest' | 'Treasure' | 'Prisoner' | 'Mirror' | 'Fight' | 'Empty';

/** One Hall: a rectangle on a lattice cell (a great hall: on two), with a doorway on each side a Passage leaves from at its centre. */
export interface DelverHall {
  /** `hall<k>`, k its order of placement. */
  readonly id: string;
  /** Its lattice cell (a great hall's lowest). */
  readonly i: number;
  readonly j: number;
  /** The lattice cells it covers, ascending: one, or two for a great hall. */
  readonly cells: readonly number[];
  /** A great hall: one Hall over two neighbouring lattice cells. */
  readonly great: boolean;
  /** The Hall's centre: a floor point every marker, patrol point and field uses. The rect's centre, but for a ring: the centre of its south band. */
  readonly cx: number;
  readonly cz: number;
  /** The Enclosure's rect: the bounding rect of `rects`. */
  readonly rect: Rect;
  readonly shape: HallShape;
  /** Its floor seen from above: the rect less its solids, in band order (`floorRects`); [rect] for a rect. */
  readonly rects: readonly Rect[];
  /**
   * A free Hall's floor seen from above (free Brushes, Stages 10 and 11a): a polygon's corners, anticlockwise, inside `rect` and with an edge on each of its four
   * sides, which hold the doorways. Convex, but a cavern's (Stage 11c). Its Enclosure is this shape (a cavern's are its convex pieces, `outlinePieces`, one group); `rect` stays its bounds and `rects` ([rect]) its place test, though nobody can stand in a cut corner. The
   * maps draw it in place of `rects`. Such a Hall has no solid, split, pit, set piece or drawn room, and no gallery but a round Hall's ring. Absent: the Hall is its `rects`.
   */
  readonly outline?: readonly GroundPoint[];
  /** The notches (corner order NE, SE, SW, NW) or the ring's core: Blocks from the floor to the roof; [] for a rect. */
  readonly solids: readonly Rect[];
  /** 2 x 2 m Blocks standing on its floor, ascending z then x; [] for none. With a free shape (`pillarShape`) each is its pillar's square; with cover, each piece's square. */
  readonly pillars: readonly Rect[];
  /** How the pillars stand; absent: no pillars. */
  readonly layout?: PillarLayout;
  /** Free Brushes, Stage 6: the pillars' shape, each a free Platform to the roof; absent: square Blocks. */
  readonly pillarShape?: Exclude<PillarShape, 'square'>;
  /** Free Brushes, Stage 6: with layout `cover`, the pieces, one per square of `pillars` and in its order. */
  readonly cover?: readonly DelverCover[];
  readonly doors: Doors;
  readonly kind: DelverHallKind;
  /** Metres from the Entrance by the Passage graph. */
  readonly depth: number;
  /** Its floor's level (0 to `levels.max`): its floor stands at `y` = `level * LEVEL_RISE`. */
  readonly level: number;
  readonly y: number;
  /** Its roof (m): `y + HALL_STOREY`, or `y + GALLERY_STOREY` with a gallery. */
  readonly top: number;
  /** A raised walkway along one wall; absent: none. */
  readonly gallery?: DelverGallery;
  /** A split, a pit or a dais (Stage 7c); absent: none. A Hall has at most one of a gallery and a feature, but a vast hall may have a gallery and a pit. */
  readonly feature?: DelverFeature;
  /** Lava (Stage 7d): a pit, a river or troughs; absent: none. A Hall with lava has no gallery, feature, solid or pillars. */
  readonly lava?: DelverLava;
}

/**
 * What a Hall's lava is (docs/plans/delver.md, Stage 7d): one rect in its middle ringed by floor, a band from wall to wall cut by bridges, or strips along
 * one or two walls; or (Stage 7f) a Lava Bridge's: all lava but a small dry island round the centre, an apron inside each held doorway and a 2 m arm from each apron to the island; or (Stage 7g) a
 * drawn room's lava pools, as the room drew them.
 */
export type LavaKind = 'pit' | 'river' | 'trough' | 'cross' | 'room';

/**
 * A free lava shape (free Brushes, Stage 7): an octagonal or round (12 sided) pit, a river that bends (each run between two bridges a parallelogram, the band shifted
 * `RIVER_BEND` across from one bridge to the next), a river with diagonal bridges (each free bridge slanted, its runs trapezoids), or a trough with chamfered inner ends.
 */
export type LavaShape = 'octagon' | 'round' | 'bend' | 'diagonal' | 'curved';

/**
 * A Hall's lava (Stage 7d): the kit's `lava` Hazard `lavaDepth` (`edges.ts`) under the Hall's floor, a Death by Lava for anyone who walks, falls or is knocked
 * over its edge. Each rect is a Hole in the floor with the Hazard under it; the Hall's `rects` (its floor less solids) still hold them.
 */
export interface DelverLava {
  readonly kind: LavaKind;
  /** A pit: [the side of the band holding the Hall's centre]; a river: [its bank wall]; troughs: their walls, one or two, in pick order. */
  readonly walls: readonly Side[];
  /** The lava seen from above, ascending z then x: each a Hole in the Hall's floor and a lava Hazard `LAVA_DEPTH` under it. */
  readonly rects: readonly Rect[];
  /** Its height (m): the Hall's `y` - `LAVA_DEPTH`. */
  readonly y: number;
  /** A river's bridges (the floor between its rects, across the whole band), ascending along the river; a cross's arms (each from its wall to the plaza, `ARM_WIDE` across), ascending z then x; [] for a pit or troughs. */
  readonly bridges: readonly Rect[];
  /** A cross's dry island round the Hall's centre (Stage 7f; `ISLAND_HALF` since 2026-12-07); absent for every other kind. */
  readonly plaza?: Rect;
  /** A cross's aprons: per arm, in `bridges` order, the dry landing `APRON_DEEP` deep against its wall, its door span wide; absent for every other kind. */
  readonly aprons?: readonly Rect[];
  /** Free Brushes, Stage 7: the shape of a free pit, river or trough; absent: rects. */
  readonly shape?: LavaShape;
  /**
   * Free Brushes, Stage 7: with `shape`, each lava piece's corners (convex, on the vertex step), one per entry of `rects` and in its order; the rect is the piece's bounding
   * rectangle, which every keep-away reads (the safe side). A piece that is a plain rect has [].
   */
  readonly outlines?: readonly (readonly GroundPoint[])[];
  /** Free Brushes, Stage 7: with `shape` `diagonal`, each bridge's slant (m, signed): how far its far edge (across the band) lies along the river from its near edge; the bridge's rect is the bounds of its slanted floor. Absent: all 0. */
  readonly slants?: readonly number[];
}

/** A feature's Ramp (Stage 7c): on the lower floor, its high end against the higher floor's edge, rising toward `up`. It has no rails: its long sides are open (a step-high skirt only), so a Fighter can walk or be knocked off them. */
export interface DelverStep {
  readonly rect: Rect;
  /** The lower floor's height (m) and the higher's. */
  readonly lo: number;
  readonly hi: number;
  /** The side its high end faces. */
  readonly up: Side;
}

/** One tier of a split: a floor part at its own level, `y` its height (m). */
export interface DelverTier {
  readonly rect: Rect;
  readonly level: number;
  readonly y: number;
}

/** A landing half way down a deep split's stairs, at height `y` (m). */
export interface DelverLanding {
  readonly rect: Rect;
  readonly y: number;
}

/**
 * A split (Stage 7c): the Hall's floor in two or three tiers a level apart, one after another along `axis`, joined by step Ramps. The main tier
 * holds the Hall's centre and its side walls' doorways, at the Hall's level; each outer tier is a level under it, its edge open (a 2 m drop down and
 * a Jump shortcut up), or two levels under it (a 4 m drop).
 */
export interface DelverSplit {
  readonly kind: 'split';
  /** The tiers follow one another along it (x: west to east; z: south to north). */
  readonly axis: 'x' | 'z';
  /** Two or three, ascending along `axis`; the main tier at the Hall's level. */
  readonly tiers: readonly DelverTier[];
  /** One per outer tier, in tier order; two for a tier two levels down (`landings`), its upper one first. */
  readonly steps: readonly DelverStep[];
  /** A split whose outer tiers lie two levels under its main one (`edges.deepSplit`): the landing half way down each one's stairs, in tier order. Absent: one level. */
  readonly landings?: readonly DelverLanding[];
}

/**
 * A pit (Stage 7c): the Hall's middle sunk `depth` m under a rim that holds every doorway, two step Ramps down. The Hall's `level` and `y` are the
 * pit floor's.
 */
export interface DelverPit {
  readonly kind: 'pit';
  readonly depth: 2 | 4;
  /** The pit's floor, at the Hall's `y`: the rect less `PIT_RIM` on every side. */
  readonly pit: Rect;
  /** The rim's height (m): `y + depth`. */
  readonly rim: number;
  /** The rim's four rects (`floorRects(rect, [pit])`: south, west, east, north). */
  readonly rims: readonly Rect[];
  /** Two, on the pit floor; none for a round pit (free Brushes, Stage 8: its curved step is `round`'s). */
  readonly steps: readonly DelverStep[];
  /**
   * Free Brushes, Stage 8 (the remainder): a round pit. `outline` its wall (a 16-gon inscribed in `pit`, anticlockwise from east), `fills` the triangles at the rim's height
   * that fill `pit`'s corners outside it; its one step a half-turn free Ramp along its wall (`left`, `right`: its sides from its foot on the pit floor to its head at the
   * rim's height, one on the wall and the other `DIAGONAL_PATH` in, as a free Ramp keeps them), onto `pier`, a Platform at the rim's height beyond its head on the wall, its
   * far face square to the wall. `middle` is the pit floor inside the step's inner side (the 16-gon of its inner corners, the one past its head moved to the pier's far inner corner), laid again as one free Floor over the
   * Enclosure's: the step's cut leaves slivers of floor along its inner side that the navmesh never reaches (found by `ai-walk`). `pit` stays the bounds every keep-away
   * reads. Absent: the rect pit.
   */
  readonly round?: {
    readonly outline: readonly GroundPoint[];
    readonly fills: readonly (readonly GroundPoint[])[];
    readonly left: readonly GroundPoint[];
    readonly right: readonly GroundPoint[];
    readonly pier: readonly GroundPoint[];
    readonly middle: readonly GroundPoint[];
  };
}

/**
 * A dais (Stage 7c): a Platform `DAIS_RISE` (1 m) over the Hall's floor against one wall of a Boss Hall (its throne: the Boss's post on it) or a Treasure
 * Hall (its altar: the three pedestals on it), reached by one step Ramp. The Hall's `level` and `y` stay the floor's.
 */
export interface DelverDais {
  readonly kind: 'dais';
  /** The wall it stands against; no Passage leaves by that wall. */
  readonly side: Side;
  /** Its top's footprint: `DAIS_HALF` each side of the Hall's centre along the wall (on an even metre), `DAIS_DEPTH` in from it. */
  readonly rect: Rect;
  /** Its top (m): the Hall's `y` + `DAIS_RISE`. */
  readonly y: number;
  /** One: on the floor, `DAIS_STEP` long against the dais's inner edge, rising toward the wall; none for a round dais (free Brushes, Stage 8: it is walked up). */
  readonly steps: readonly DelverStep[];
  /**
   * Free Brushes, Stage 8: a free dais's shape; absent: the rect. With it `rect` is the bounds of the whole dais (a round one's lowest ring), which every keep-away reads.
   */
  readonly shape?: DaisShape;
  /** Free Brushes, Stage 8: with `shape`, its top's corners (convex, on the vertex step, anticlockwise), at `y`. */
  readonly outline?: readonly GroundPoint[];
  /** Free Brushes, Stage 8: a round dais's rings under its top, lowest (and widest) first, each a half 12-gon 0.25 m under the next; absent for the others. */
  readonly rings?: readonly { readonly outline: readonly GroundPoint[]; readonly y: number }[];
}

/**
 * A free dais's shape (free Brushes, Stage 8): the rect with its two inner corners cut at 45° (`octagon`, its step as the rect's), a stepped half disc against its wall
 * (`round`: a top and three rings 0.25 m apart, walked up from any side, no step Ramp), or a half disc cut flat at the rect's depth for the rect's straight step
 * (`roundStep`, the remainder of Stage 8).
 */
export type DaisShape = 'octagon' | 'round' | 'roundStep';

/**
 * An Uphill Room (Stage 7f): the whole Hall one Ramp the full width, from a low landing at one end wall to a high landing at the other. The Hall's
 * `level` and `y` are the high landing's; its Enclosure stands `rise` levels under it, on the low landing. Doors only on the two end walls.
 */
export interface DelverUphill {
  readonly kind: 'uphill';
  /** The axis the Ramp runs along. */
  readonly axis: 'x' | 'z';
  /** The high end's wall. */
  readonly up: Side;
  /** The levels from the low landing up to the high one. */
  readonly rise: 1 | 2;
  /** The low landing (`UPHILL_FOOT` deep, the Enclosure's floor) and the high landing (`UPHILL_TOP` deep, a Platform at the Hall's `y`). */
  readonly low: Rect;
  readonly high: Rect;
  /** One: the Ramp between them, the full width with no rails. */
  readonly steps: readonly DelverStep[];
}

/**
 * A Spiral Stair (Stage 7f): a `LEDGE_WIDE` ledge that climbs round three walls over an open floor (the well), from the base wall's corner to a door
 * landing on each of the other walls, each a level higher than the last, with a corner landing half a level between. The Hall's `level` and `y` are the
 * well's. Its inner edge is open: no rail.
 */
export interface DelverSpiral {
  readonly kind: 'spiral';
  /** The wall of the well's door. */
  readonly base: Side;
  /** 0: counter-clockwise seen from above (s, e, n, w for base s); 1: clockwise. */
  readonly turn: 0 | 1;
  /** Five, in climbing order: wall 2's door landing, a corner, wall 3's door landing, a corner, wall 4's door landing. `level` is `y / LEVEL_RISE` (a half for a corner). */
  readonly landings: readonly DelverTier[];
  /** Five Ramps, in climbing order, each before its landing; the first on the well, the others on the landing before them. */
  readonly steps: readonly DelverStep[];
  /** The well: the Hall's floor the ledge does not cover (`floorRects(rect, the ledge's footprints)`). */
  readonly well: readonly Rect[];
}

/**
 * A drawn room (docs/plans/delver.md, Stage 7g): a room the user drew 1:1 in the Map Editor (`data/delver/rooms/<name>.json`), placed whole in a Hall
 * that takes its size, in one of its 8 frames (`framedRoom`). The Hall's `level` and `y` are the room's floor; its doors stand at the room's doorway
 * levels. The room's pieces (`framedRoom(room, frame).brushes`, moved to the Hall's centre) are written by the source.
 */
export interface DelverRoom {
  readonly kind: 'room';
  /** The room's name (its file's). */
  readonly name: string;
  /** Its frame, 0 to 7 (`ROOM_FRAMES`). */
  readonly frame: number;
  /** [half-width, half-depth] in its frame: the Hall's rect's. */
  readonly half: readonly [number, number];
  /** The walls (in the world) that may hold a doorway, each with its floor's level over the Hall's; a wall left out is always solid. */
  readonly doorways: Readonly<Partial<Record<Side, number>>>;
  /** Its Ramps as steps, in Brush order (world metres and heights), so the clutter and the judge read them. */
  readonly steps: readonly DelverStep[];
  /** Its lava pools' rects (world), in Brush order; [] for none. The Hall's `lava` (kind `room`) holds them too. */
  readonly lava: readonly Rect[];
  /** Its ceiling over the Hall's floor (m): the room's `top`. */
  readonly top: number;
  /** Its centre point (world metres): where the Hall's centre and every centre marker stand. */
  readonly centre: readonly [number, number];
  /**
   * How far (m) the room stands off its cell's lattice point, on x and z: 0, or 1 m either way where its wall would land on an even metre. A doorway on a wall
   * along a shifted axis is then 1 m off the room's wall centre, at the Passage's line, and cut by the Passage (as a raised door is).
   */
  readonly shift: readonly [number, number];
  /** Its room's dry island (m, `DrawnRoom.island`): its lava keeps this far from the centre and out of each doorway's apron only. Absent: 7d's rules. */
  readonly island?: number;
  /** Its pieces as the source writes them: the room's Brushes in its frame, moved to the Hall's centre (world metres) and up to its `y`, ids `<hall>-<brush id>`, each Block to the Hall's ceiling. */
  readonly brushes: readonly Brush[];
  /** What its Hall is drawn in (`DrawnRoom.material`, render-only). Absent: its kind's. */
  readonly material?: MapMaterial;
}

/** A Hall's vertical feature besides a gallery. */
/**
 * A Hall's lava pools as polygons (world x, z), for the maps: a drawn room's pools as its lava Brushes draw them (a free one by its outline, free
 * Brushes Stage 5), every other pool by its rect's corners; [] for none.
 */
export function lavaShapesOf(hall: Pick<DelverHall, 'feature' | 'lava'>): GroundPoint[][] {
  const corners = (r: Rect): GroundPoint[] => [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];
  if (hall.feature?.kind === 'room' && hall.lava?.kind === 'room')
    return hall.feature.brushes.flatMap((b) => (b.kind === 'hazard' && b.hazard === 'lava' ? [isFree(b) ? [...b.outline] : corners(b.rect)] : []));
  const outlines = hall.lava?.outlines;
  return (hall.lava?.rects ?? []).map((r, n) => (outlines?.[n]?.length ? [...outlines[n]!] : corners(r)));
}

export type DelverFeature = DelverSplit | DelverPit | DelverDais | DelverUphill | DelverSpiral | DelverRoom;

/** A set piece (Stage 7f): a Lava Bridge (lava kind `cross`), an Uphill Room or a Spiral Stair; or (Stage 7g) a drawn room. */
export type SetPieceKind = 'cross' | 'uphill' | 'spiral' | 'room';

/** Hall `h`'s set piece, if any. */
export function setPieceOf(h: DelverHall): SetPieceKind | undefined {
  if (h.lava?.kind === 'cross') return 'cross';
  return h.feature?.kind === 'uphill' || h.feature?.kind === 'spiral' || h.feature?.kind === 'room' ? h.feature.kind : undefined;
}

/**
 * `tuning` with every Hall rolled for set piece `kind` and only that kind weighted (`setPieces.percent` [100]): the Map Editor's look at one set piece
 * (docs/plans/delver.md, Stage 7f, §9), and the tests'. Never a Run's. With `room` (Stage 7g), only the drawn room of that name is in the pool.
 */
export function onlySetPiece(tuning: TuningData, kind: SetPieceKind, room?: string): TuningData {
  const f = tuning.delver.floor;
  const weights = { cross: 0, uphill: 0, spiral: 0, room: 0, [kind]: 1 };
  const drawnRooms = room === undefined ? f.drawnRooms : f.drawnRooms.filter((r) => r.name === room);
  // A room asked for by name is looked at whatever its theme.
  const { themes, ...rest } = f;
  const free = themes !== undefined && room === undefined ? f : rest;
  if (room !== undefined && (kind !== 'room' || drawnRooms.length === 0)) throw new Error(`onlySetPiece: no drawn room ${JSON.stringify(room)} (it needs the set piece room)`);
  return { ...tuning, delver: { ...tuning.delver, floor: { ...free, setPieces: { percent: [100], weights }, drawnRooms } } };
}

/**
 * The checks' look at free pillars and cover (free Brushes, Stage 6; `ai-walk` and `camera-check` `--pillars`): `tuning` with every Hall that may take
 * pillars taking them (`pillars.percent` 100), all of shape `kind`, or all cover. Never a Run's.
 */
export function onlyPillars(tuning: TuningData, kind: PillarShape | 'cover'): TuningData {
  const f = tuning.delver.floor;
  const w = (k: PillarShape) => [kind === k ? 1 : 0];
  const pillars = { ...f.pillars, percent: 100, shapes: { square: w('square'), octagon: w('octagon'), diamond: w('diamond') }, cover: { percent: [kind === 'cover' ? 100 : 0], highPercent: f.pillars.cover?.highPercent ?? 50 } };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, pillars } } };
}

/**
 * The checks' look at free lava (free Brushes, Stage 7; `ai-walk` and `camera-check` `--lava`): `tuning` with every Hall that may hold lava holding it (`lava.percent` 100),
 * of the kind that takes `shape` (octagon and round: pits; bend and diagonal: rivers; curved: troughs), always free; `rect` gives the same kinds with no free shape. Never a Run's.
 */
export function onlyLava(tuning: TuningData, shape: LavaShape | 'rect'): TuningData {
  const f = tuning.delver.floor;
  const pit = shape === 'octagon' || shape === 'round' || shape === 'rect';
  const weights = { pit: pit ? 1 : 0, river: shape === 'bend' || shape === 'diagonal' ? 1 : 0, trough: shape === 'curved' ? 1 : 0 };
  const free = { percent: [shape === 'rect' ? 0 : 100], roundPercent: shape === 'round' ? 100 : 0, diagonalPercent: shape === 'diagonal' ? 100 : 0 };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, lava: { ...f.lava, percent: [100], weights, free } } } };
}

/**
 * The checks' look at free daises (free Brushes, Stage 8; `ai-walk` and `camera-check` `--dais`): `tuning` with every Boss and Treasure Hall that may take a dais taking one
 * (`daisPercent` 100), always of `shape` (a round one that does not fit is an octagon, as a Run's; `rect`: none free). Never a Run's.
 */
export function onlyDais(tuning: TuningData, shape: DaisShape | 'rect'): TuningData {
  const f = tuning.delver.floor;
  const daisFree = { percent: [shape === 'rect' ? 0 : 100], roundPercent: shape === 'round' || shape === 'roundStep' ? 100 : 0, stepPercent: [shape === 'roundStep' ? 100 : 0] };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, features: { ...f.features, daisPercent: 100, daisFree } } } };
}

/**
 * The checks' look at spiral and ring galleries (free Brushes, Stage 8; `ai-walk` and `camera-check` `--gallery`): `tuning` with every Hall that has room for a gallery
 * taking one (`galleryPercent` 100), each with a half-turn Ramp where it fits (`spiral`), or wrapped where a wrap fits and a ring where it fits (`ring`), or none
 * (`straight`). Never a Run's.
 */
export function onlyGallery(tuning: TuningData, kind: 'straight' | 'spiral' | 'ring'): TuningData {
  const f = tuning.delver.floor;
  const galleries = { ...f.galleries, spiralPercent: [kind === 'spiral' ? 100 : 0], ringPercent: [kind === 'ring' ? 100 : 0], ...(kind === 'ring' ? { wrapPercent: 100 } : {}) };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, levels: { ...f.levels, galleryPercent: 100 }, galleries } } };
}

/**
 * The checks' look at round pits (free Brushes, Stage 8, the remainder; `ai-walk` and `camera-check` `--pit`): `tuning` with every Hall that may take a split or pit
 * taking a pit (`features.percent` 100, the split's weight 0), 2 m deep, round where it is wide enough (`round`) or never (`rect`). Never a Run's.
 */
export function onlyPit(tuning: TuningData, shape: 'rect' | 'round'): TuningData {
  const f = tuning.delver.floor;
  const features = { ...f.features, percent: 100, weights: { split: 0, pit: 1 }, deepPercent: [0], pitRound: [shape === 'round' ? 100 : 0] };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, features } } };
}

/**
 * The checks' look at free Halls (free Brushes, Stage 11a; `ai-walk` and `camera-check` `--hall`): `tuning` with every Hall that may take a shape taking `shape` where it
 * fits (`shapes.percent` 100, the only weight), or with `rect` none shaped. Never a Run's.
 */
export function onlyHall(tuning: TuningData, shape: FreeHallShape | 'rect'): TuningData {
  const f = tuning.delver.floor;
  const shapes = shape === 'rect' ? { ...f.shapes, percent: 0 } : { percent: 100, weights: { L: 0, T: 0, cross: 0, ring: 0, [shape]: [1] } };
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, shapes } } };
}

/**
 * The checks' look at angled Passages (free Brushes, Stage 12; `ai-walk` and `camera-check` `--passage`): `tuning` with every L turning angled (`angledPercent` 100) and more
 * Passages turning (`turnPercent` `ANGLED_TURNS`), so that there are Ls to turn; `rect` turns none. Never a Run's.
 */
export function onlyPassage(tuning: TuningData, shape: 'angled' | 'rect'): TuningData {
  const f = tuning.delver.floor;
  const floor = shape === 'angled' ? { ...f, angledPercent: [100], turnPercent: ANGLED_TURNS } : { ...f, angledPercent: [0] };
  return { ...tuning, delver: { ...tuning.delver, floor } };
}
const ANGLED_TURNS = 60;

/**
 * The free Brushes a dev Feature Run forces (the Options' "Feature Run (dev)"): each one given is forced into every Hall that may take it, as the
 * checks' `only*` looks do; one left out is dealt as a Run deals it.
 */
export interface ForcedFeatures {
  readonly pillars?: PillarShape | 'cover';
  readonly lava?: LavaShape;
  readonly dais?: DaisShape;
  readonly gallery?: 'spiral' | 'ring';
  readonly pit?: 'round';
  readonly hall?: FreeHallShape;
  readonly passage?: 'angled';
}

/** `tuning` with every feature `forced` names forced (`onlyPillars`, `onlyLava`, `onlyDais`, `onlyGallery`, `onlyPit`, `onlyHall`), the rest as they are. Never a shipped Run's. */
export function forceFeatures(tuning: TuningData, forced: ForcedFeatures): TuningData {
  let t = tuning;
  if (forced.pillars) t = onlyPillars(t, forced.pillars);
  if (forced.lava) t = onlyLava(t, forced.lava);
  if (forced.pit) t = onlyPit(t, forced.pit);
  if (forced.dais) t = onlyDais(t, forced.dais);
  if (forced.gallery) t = onlyGallery(t, forced.gallery);
  if (forced.hall) t = onlyHall(t, forced.hall);
  if (forced.passage) t = onlyPassage(t, forced.passage);
  return t;
}

/**
 * Tests and the editor (docs/plans/prisoner.md): `tuning` with every Floor that may hold a Prisoner Hall rolled for one (`prisoners.percent` [100]), and none holding the Mirror Hall, which would take its place.
 * The Run's first Floor and a Boss Floor still hold none.
 */
export function onlyPrisoner(tuning: TuningData): TuningData {
  const { mirror: _none, ...f } = tuning.delver.floor;
  return { ...tuning, delver: { ...tuning.delver, floor: { ...f, prisoners: { percent: [100] } } } };
}

/** The Set Piece Gallery's lattice is at most this many columns wide, snaking back and forth over as many rows as it needs. */
const GALLERY_COLS = 5;
/** The most set pieces one gallery Floor holds: more would snake past the field's edge (5 rows of 36 m), so the rest go on the next Floor. */
export const GALLERY_FLOOR_PIECES = 5;
const galleryCache = new WeakMap<DelverFloorTuning, Map<number, DelverFloorTuning>>();

/** Every set piece the Set Piece Gallery shows, in order: a Lava Bridge, an Uphill, a Spiral, then each drawn room in file order. */
const galleryPieces = (f: DelverFloorTuning): GalleryPiece[] => [{ kind: 'cross' }, { kind: 'uphill' }, { kind: 'spiral' }, ...f.drawnRooms.map((r) => ({ kind: 'room' as const, room: r.name }))];

/** How many Floors the Set Piece Gallery's Run takes: its pieces `GALLERY_FLOOR_PIECES` a Floor, split as evenly as that allows. */
export const galleryFloors = (f: DelverFloorTuning): number => Math.max(1, Math.ceil(galleryPieces(f).length / GALLERY_FLOOR_PIECES));

/**
 * The Set Piece Gallery (dev only): `f` made into Floor `floor` (1-based) of the gallery's Run, holding its share of every set piece (`galleryPieces`,
 * `galleryFloors` Floors), one after another. The Halls snake over the lattice (left to right, then back), from the Entrance to the Stairs, each joined to the one before
 * by a straight Passage; the Hall after the Entrance and those where the snake turns are plain, so each set piece has its doorways on opposite walls.
 * A Prisoner Hall (docs/plans/prisoner.md) hangs off the first turn, the one leaf off the path, so the cage and its guard can be played in the same go.
 * Each set piece Hall is a Fight (a drawn room that may not be one, Empty) and each plain Hall Empty. No loops, Rests, Treasure, great halls or other features. `planFloor` follows `gallery` instead of rolling; `delverFloor` refuses an
 * attempt where a piece did not fit. The same object for the same `f` and `floor`.
 */
export function galleryFloorTuning(f: DelverFloorTuning, floor = 1): DelverFloorTuning {
  let byFloor = galleryCache.get(f);
  if (!byFloor) galleryCache.set(f, (byFloor = new Map()));
  const cached = byFloor.get(floor);
  if (cached) return cached;
  const all = galleryPieces(f);
  const floors = galleryFloors(f);
  if (!Number.isInteger(floor) || floor < 1 || floor > floors) throw new RangeError(`The Set Piece Gallery has Floors 1 to ${floors}, got ${floor}`);
  // Split evenly: the first Floors take one more piece where they do not divide.
  const per = Math.floor(all.length / floors);
  const extra = all.length % floors;
  const from = (floor - 1) * per + Math.min(floor - 1, extra);
  const wanted = all.slice(from, from + per + (floor <= extra ? 1 : 0));
  const cols = Math.min(GALLERY_COLS, wanted.length + 2);
  // The Entrance alone on row 0; the snake from the cell north of it, over rows 1 on, one cell at a time: first a plain Hall (the Passage into it turns,
  // so no Warband is in sight of the spawns), then the pieces in order, but where the snake turns: a row's end cell (where it turns north) and the next
  // row's first are plain. Then the Stairs.
  const path: number[] = [0];
  const pieces: (GalleryPiece | null)[] = [null];
  let next = 0;
  for (let k = 0; next < wanted.length || pieces[pieces.length - 1] !== null; k++) {
    const j = 1 + Math.floor(k / cols);
    const along = k % cols;
    const i = j % 2 === 1 ? along : cols - 1 - along;
    path.push(j * cols + i);
    const turn = along === 0 || (along === cols - 1 && next < wanted.length);
    pieces.push(turn || next >= wanted.length ? null : wanted[next++]!);
  }
  // The Prisoner Hall (docs/plans/prisoner.md): a leaf off the path, so off the main path, in the empty cell of row 0 under the first row's end, a plain
  // turn Hall (path index `cols`); far from the Entrance, so its guard is out of sight of the spawns.
  const prisoner = cols > 1 && path[cols] === 2 * cols - 1 && pieces[cols] === null ? { from: cols, cell: cols - 1 } : undefined;
  const rows = Math.floor(path[path.length - 1]! / cols) + 1;
  const big = f.halfSize[1];
  const out: DelverFloorTuning = {
    ...f,
    cols,
    rows,
    rooms: path.length + (prisoner ? 1 : 0),
    // Gaps wide enough for the biggest Halls with a Passage of a few metres between, and Halls as big as they come (a set piece wants the room).
    gaps: [2 * big + f.minPassage + 4],
    halfSize: [Math.max(f.halfSize[0], big - 2), big],
    farPercent: 0,
    turnPercent: 0,
    loops: [0, 0],
    rests: [0, 0],
    treasures: 0,
    emptyPercent: 0,
    patrols: 0,
    maxAttempts: Math.max(f.maxAttempts, 100),
    levels: { ...f.levels, galleryPercent: 0, min: 1 },
    galleries: { ...f.galleries, wrapPercent: 0, stairPercent: 0 },
    features: { ...f.features, percent: 0, daisPercent: 0 },
    great: { ...f.great, count: [0, 0] },
    shapes: { ...f.shapes, percent: 0 },
    pillars: { ...f.pillars, percent: 0 },
    lava: { ...f.lava, percent: [0] },
    setPieces: { ...f.setPieces, percent: [100] },
    heights: undefined,
    pairs: undefined,
    edges: f.edges && { ...f.edges, deepSplit: [0] },
    posts: undefined,
    gallery: { path, pieces, ...(prisoner ? { prisoner } : {}) },
  };
  byFloor.set(floor, out);
  return out;
}

/** The reasons a Set Piece Gallery plan is refused: each Hall whose set piece is not the one `t.gallery` wants (it did not fit). [] for a plan that is not a gallery's. */
export function galleryReasons(t: DelverFloorTuning, plan: FloorPlan): string[] {
  if (!t.gallery) return [];
  return t.gallery.pieces.flatMap((want, h) => {
    const hall = plan.halls[h];
    if (!hall) return [`gallery: Hall ${h} missing`];
    const got = setPieceOf(hall);
    const gotRoom = hall.feature?.kind === 'room' ? hall.feature.name : undefined;
    if ((want?.kind ?? undefined) === got && want?.room === gotRoom) return [];
    return [`gallery: ${hall.id} wants ${want ? (want.room ?? want.kind) : 'no set piece'}, got ${gotRoom ?? got ?? 'none'}`];
  });
}

/** Whether `plan`'s Floor must hold the Mirror Hall (docs/plans/mirror.md): one of `mirror.floors`, never the first, a Boss Floor or the Set Piece Gallery's. */
export const mirrorWanted = (t: DelverFloorTuning, plan: FloorPlan): boolean => !plan.gallery && !plan.markers.boss && plan.floor > 1 && (t.mirror?.floors.includes(plan.floor) ?? false);

/** Why a built Floor is rerolled for its Mirror Hall: it must hold one and has none. */
export const mirrorReasons = (t: DelverFloorTuning, plan: FloorPlan): string[] => (mirrorWanted(t, plan) && !plan.markers.mirror ? ['mirror: no Mirror Hall'] : []);

/** Why a set-piece roll left its Hall plain or was undone (Stage 7f): a plan-only count, never part of the plan. */
export interface SetPieceDrops {
  great: number;
  size: number;
  doorWalls: number;
  kind: number;
  range: number;
  /** An Uphill or Spiral that the Entrance, a Rest or the Treasure pick took because its pool held nothing else (§4: expected 0). */
  fallback: number;
  /** Stage 7g: a room roll with no (room, frame) that fits the Hall (its cell, its Walls' metres, its Passages, its door walls). Absent: none yet. */
  fit?: number;
  /** docs/plans/prisoner.md: a Floor rolled for a Prisoner Hall where no off-path Hall had room for the cage (not a set piece's, but counted with them). Absent: none yet. */
  prisoner?: number;
}

/** A fresh `SetPieceDrops`, every count 0. */
export const noDrops = (): SetPieceDrops => ({ great: 0, size: 0, doorWalls: 0, kind: 0, range: 0, fallback: 0, fit: 0 });

/** The Enclosure's floor of a Hall (m): a split's lowest tier, an Uphill's low landing, else the Hall's `y` (a pit's floor, a dais Hall's floor, a Spiral's well). */
export function hallBase(h: DelverHall): number {
  if (h.feature?.kind === 'split') return Math.min(...h.feature.tiers.map((t) => t.y));
  if (h.feature?.kind === 'uphill') return h.y - h.feature.rise * LEVEL_RISE;
  return h.y;
}

/**
 * A gallery: a Deck one level over its Hall's floor along one wall, reached by a Ramp inside the Hall. It is a stairwell (`high`) when a
 * Passage leaves through that wall at the Deck's height, else a balcony. Its front edge is open: the Floor's only Jump shortcut.
 */
export interface DelverGallery {
  /** The wall it runs along. */
  readonly side: Side;
  /** 0: the Deck at the low-coordinate end of the wall (west for n and s, south for e and w), 1: the other. */
  readonly end: 0 | 1;
  /** The Deck's height: the Hall's `y` + `LEVEL_RISE`, or its `base` + `LEVEL_RISE`. */
  readonly y: number;
  /** The rim it stands on, in a vast hall with a pit too (docs/plans/delver-big-rooms.md): its Ramp's low end. Absent: the Hall's `y`. */
  readonly base?: number;
  readonly deck: Rect;
  readonly ramp: Rect;
  /** The Ramp's high end, toward the Deck. */
  readonly up: Side;
  /** A stairwell: a Passage leaves through `side` (or a wall of `wrap`) at the Deck's height. */
  readonly high: boolean;
  /**
   * The Deck turned a corner (Stage 7c): onto the next wall (an L: `walls` is [the wall at the Deck's end]) or on to the one after (a U: that
   * wall, then `side`'s opposite). `decks` is the Deck along each wall, in that order. Absent: the gallery runs along `side` only.
   */
  readonly wrap?: { readonly walls: readonly Side[]; readonly decks: readonly Rect[] };
  /**
   * Free Brushes, Stage 8: the Ramp is a half turn round a core instead of a straight Ramp along the wall: `left` and `right` its sides from its foot (beside the strip's floor
   * left at the Deck's end) to its head (on the Deck's front edge), as a free Ramp keeps them; `core` the core's corners (a Platform at the Deck's height on the Ramp's inner
   * side); `pier` a Platform at the Deck's height from the wall to the Deck's front, under the Ramp's head and the core's flat side, where the Deck stops (so no face stands
   * on the Deck's front line, an even metre, through the fields' dots). `ramp` is then the bounds of the Ramp, core and pier. Absent: a straight Ramp.
   */
  readonly spiral?: { readonly left: readonly GroundPoint[]; readonly right: readonly GroundPoint[]; readonly core: readonly GroundPoint[]; readonly pier: Rect };
  /**
   * Free Brushes, Stage 8 (the remainder): a ring gallery (a wrapped one): in each corner its Decks turn, Decks at its height filling the Hall's floor's corner to a
   * quarter round (`RING_ROUND`), three triangles a corner (anticlockwise), so the open edge runs round it. Absent: square corners.
   */
  readonly ring?: readonly (readonly GroundPoint[])[];
  /**
   * Free Brushes, Stage 11b: a ring gallery in a round Hall: in each corner its Decks turn, Deck out to the round wall (triangles from the Decks' inner corner, anticlockwise);
   * its Decks and Ramp stand along the walls' flats. Absent: not in a round Hall.
   */
  readonly rim?: readonly (readonly GroundPoint[])[];
}

/**
 * The shape of a Passage: straight (one leg), or turning at right angles: an L (one corner), an S or a Z (two corners, its two ends parallel and offset); or (free Brushes,
 * Stage 12) angled: `bent`, an L whose corner is cut by a stretch at 45 degrees, or `diagonal`, at 45 degrees from a slanted side of one Hall to one of the other.
 */
export type PassageShape = 'straight' | 'L' | 'S' | 'Z' | 'bent' | 'diagonal';

/** One piece of a Passage: a leg (a stretch `passage` m wide) or a corner (the `passage` x `passage` square two legs meet in). Each is its own Enclosure. */
export interface PassagePiece {
  readonly rect: Rect;
  readonly corner: boolean;
  /** The axis it runs along (a corner's is that of the leg before it). */
  readonly axis: 'x' | 'z';
  /** The side it is entered by, walking from `a`'s end, and the side it is left by toward `b`'s. A leg's are opposite; a corner's are not. */
  readonly from: Side;
  readonly to: Side;
  /** Its floor's height (m) at its `from` and at its `to` side: equal, but on the Passage's one sloped leg. */
  readonly y0: number;
  readonly y1: number;
  /**
   * Free Brushes, Stage 12: a piece that runs on a diagonal: its floor seen from above (a convex polygon, anticlockwise, `rect` its bounds and never a place test), with
   * `line`, its centre line from `a`'s end to `b`'s, at 45 degrees. A bent Passage's middle piece (`corner`: true; six corners, open on the sides `from` and `to` name), or a
   * diagonal Passage's one piece (four corners, its ends on a slanted side of each Hall; `axis`, `from` and `to` say nothing). Absent: the piece is its `rect`.
   */
  readonly outline?: readonly GroundPoint[];
  readonly line?: readonly [GroundPoint, GroundPoint];
}

/** A Passage between two Halls' slots: straight between facing slots, or turning by corners. */
export interface DelverPassage {
  /** `pass<n>`: the tree's Passages first (in growth order), then the loops. */
  readonly id: string;
  /** Hall indices: a straight Passage's `a` is west of `b` (axis 'x') or south of it (axis 'z'); a turning one's is the Hall it was grown or found from. */
  readonly a: number;
  readonly b: number;
  /** The axis of its first leg. */
  readonly axis: 'x' | 'z';
  /** The bounding rect of its pieces (a straight Passage's one piece). It is never a place test: use `pieces`. */
  readonly rect: Rect;
  /** Centre to centre (m): |dx| + |dz|. */
  readonly length: number;
  /** Whether it is one of the extra Passages after the spanning tree. */
  readonly loop: boolean;
  /** Its door heights (m) at `a`'s and `b`'s end: the Hall's floor, or the Deck's through a gallery's wall. A sloped Passage has them one level apart, or with `heights` up to `maxDrop`. */
  readonly ya: number;
  readonly yb: number;
  readonly shape: PassageShape;
  /** The sides of `a` and `b` it leaves by. */
  readonly sideA: Side;
  readonly sideB: Side;
  /** From `a`'s end to `b`'s. */
  readonly pieces: readonly PassagePiece[];
}

export interface MarkerPoint {
  readonly hall: number;
  readonly x: number;
  /** The floor it stands on (m): its Hall's, or its Deck's. */
  readonly y: number;
  readonly z: number;
  /** A Warband post that takes its Hall's ground (`planner/posts.ts`): which kind; absent on every other marker, and on a post at its Hall's centre or its Deck's middle by the old rule. */
  readonly ground?: PostGround;
  /** One of a vast hall's posts beyond its first (docs/plans/delver-big-rooms.md): always filled, whatever `postFill`. */
  readonly extra?: true;
}

/** The ground a Warband post takes: beside lava or a drop with its back to it, past the lava from the way in, over the way in, or hidden from it. */
export type PostGround = 'brink' | 'bank' | 'high' | 'hidden';

/**
 * A patrol loop: a cycle of Halls (consecutive ones joined, the last to the first) and their centres. An out-and-back route (`routeHalls`) is one
 * too, written out and back: the tree path A … B then its inner Halls reversed (A, X, Y, B, Y, X), so a Hall may appear twice.
 */
export interface DelverPatrol {
  readonly halls: readonly number[];
  readonly points: readonly LevelPoint[];
}

/**
 * A Prisoner Hall's cage (docs/plans/prisoner.md): a solid Block (the Hall's only solid, `CAGE_WIDE` along its wall by `CAGE_DEEP`) standing against
 * wall `wall`, clear of every doorway's lane, its door on the side facing into the Hall. The prisoner sits inside with its back to the wall.
 */
export interface DelverPrisoner {
  readonly hall: number;
  /** The cage's rect (one of the Hall's `solids`): its edges on odd metres. */
  readonly cage: Rect;
  /** The Hall's wall the cage stands against; its door faces the opposite way. */
  readonly wall: Side;
  /** Where a freed prisoner steps out: `CAGE_EXIT` m in front of the door's middle, on the Hall's floor. */
  readonly exit: MarkerPoint;
  /** Where the cage's guard Warband stands: the Hall's centre. */
  readonly post: MarkerPoint;
}

/**
 * A Mirror Hall's mirror (docs/plans/mirror.md): its frame a solid Block (the Hall's only solid) against wall `wall`, its glass on the side facing into the
 * Hall, and the zone in front of it where the whole living party stands to break it. The Hall is a dead end whose one doorway has the Door that locks.
 */
export interface DelverMirror {
  readonly hall: number;
  readonly frame: Rect;
  readonly wall: Side;
  readonly zone: Rect;
  /** The Hall's floor (m). */
  readonly y: number;
}

export interface DelverMarkers {
  /** The four Entrance spawns. */
  readonly spawns: readonly MarkerPoint[];
  readonly stairs: { readonly hall: number; readonly zone: Rect; readonly y: number };
  readonly fires: readonly MarkerPoint[];
  readonly pedestals: readonly MarkerPoint[];
  /** The Warband posts: one in each Fight Hall, at its centre, on its Deck or, with `delver.floor.posts`, on the ground its feature makes. */
  readonly posts: readonly MarkerPoint[];
  readonly patrols: readonly DelverPatrol[];
  /** A Boss Floor only: the Boss Hall's centre, where the Boss Warband stands (Stage 4). Absent on any other Floor. */
  readonly boss?: MarkerPoint;
  /** The Floor's Prisoner Hall's cage (docs/plans/prisoner.md), at most one; absent on a Floor with none. */
  readonly prisoners?: readonly DelverPrisoner[];
  /** The Floor's magic mirror (docs/plans/mirror.md); absent on a Floor with none. */
  readonly mirror?: DelverMirror;
  /**
   * docs/plans/delver.md, "Dead ends": the caches, one item on a crate each, in Hall order: one in each dead end (a leaf Hall) that would hold nothing else, and in
   * some others that hold a Warband (`cachePercent`). `CACHE_GAP` m off the Hall's centre where that is clear floor, else at the centre. Absent on a Floor with none.
   */
  readonly caches?: readonly MarkerPoint[];
}

export interface FloorPlan {
  readonly seed: number;
  readonly floor: number;
  readonly attempt: number;
  readonly halls: readonly DelverHall[];
  readonly passages: readonly DelverPassage[];
  readonly entrance: number;
  readonly stairs: number;
  /** Hall indices from the Entrance to the Stairs by the shortest walk. */
  readonly mainPath: readonly number[];
  /** The Halls in line with the Entrance (never posts, nor patrol Halls unless `patrolsInLine`), in the order followed. */
  readonly inLine: readonly number[];
  readonly markers: DelverMarkers;
  /** The Set Piece Gallery's Floor (dev only, `galleryFloorTuning`); absent on every Run's Floor. */
  readonly gallery?: true;
  /** What it is built in (`delver.floor.themes`, by tier; docs/plans/castle-dungeon.md). Absent: no theme. */
  readonly theme?: ThemeName;
}
export * from './dims';

/**
 * A Hall's floor at least `keep` m from its lava (Stage 7d), in band order: `floorRects` of the rect less its solids and each lava rect grown by `keep`
 * on every side and clipped to the rect. Callers test `hall.lava` first (with none it is the Hall's `rects`).
 */
export function lavaDry(hall: DelverHall, keep: number): Rect[] {
  const r = hall.rect;
  const grown = (hall.lava?.rects ?? []).map((q): Rect => ({ x0: Math.max(r.x0, q.x0 - keep), z0: Math.max(r.z0, q.z0 - keep), x1: Math.min(r.x1, q.x1 + keep), z1: Math.min(r.z1, q.z1 + keep) }));
  return floorRects(r, [...hall.solids, ...grown]);
}

/**
 * Floor `floor`'s layout for one attempt, with its levels (docs/plans/delver.md, Stage 6) and its great halls and turning Passages (Stage 7a): galleries
 * picked on the Halls with room (3b; with `galleries.stairPercent` a stairwell's side is preferred, and with `galleries.wrapPercent` a gallery's Deck
 * may turn one corner (an L) or two (a U) onto the next walls), the Halls' levels walked down the tree (3c; a wrapped gallery's Hall keeps a level
 * under `levels.max`, and every gallery wall is a raised door, flat), loops that keep the doors at most a level apart (with `heights`, as many as their run allows) (4), pieces and door
 * heights on the Passages (5), each gallery cut from its Hall's final rect (7) and the markers at their floors' heights (9). With `levels.max` and
 * `galleryPercent` 0 nothing of that is picked and the plan is Stage 5's plus the new fields (every `y` 0); with `turnPercent` 0 and `great.count` [0, 0] every
 * decision, candidate and rect is Stage 6's and every Passage is straight; with `galleries.wrapPercent` and `stairPercent` 0 no gallery wraps and none
 * is picked as a stairwell, and no pick is made for either. With `features.percent` above 0 a one-cell Hall with no gallery may take a split (its floor in two
 * or three tiers a level apart, joined by steps) or a pit (its middle sunk 2 or 4 m under a rim that holds every doorway): 3b' picks them, 3c keeps their
 * levels in range (a split's main tier at 1 to `levels.max`, a pit's rim within it; a feature that cannot is dropped), their raised doors are flat Passages
 * the Hall does not list, and step 7 cuts them from the final rect; `tier` (the Run tier) is read only by `features.deepPercent`, and with `percent` 0 no pick
 * is made and the plan is 7b's. With `features.daisPercent` above 0 a Boss or Treasure Hall with no feature may take a dais (7c'): a 1 m Platform against a wall
 * no Passage leaves by, clear of every doorway's lane and the centre square, with a step Ramp; the Boss Hall's throne and the Treasure Hall's altar (its three pedestals) stand on it,
 * and with `daisPercent` 0 no pick is made. With `lava.percent` (per Run `tier`) above 0 a Fight, Empty, Boss or Stairs Hall with no gallery and no feature may hold lava (7d'): a pit, a river with bridges or troughs along its walls, and with it 0 no pick is made (7c's plan, with no `lava` field). If growth stalls before `t.rooms` Halls it returns the fewer Halls it has, kinds
 * assigned as far as possible; the judge refuses such a plan. `boss` (a Boss Floor, Stage 4) makes the Stairs Hall a Boss Hall (grown to the
 * most the gaps allow, unless great halls are wanted: then Hall 0 is a great hall and the Boss Hall), and adds `markers.boss`; with it false the plan has no Boss key anywhere.
 */
export function planFloor(t: DelverFloorTuning, seed: number, floor: number, attempt: number, boss = false, tier = 1, drops: SetPieceDrops = noDrops()): FloorPlan {
  // Boss-preferred rooms (2026-12-07). With great halls wanted, a Boss Floor's Boss Hall is Hall 0, a great hall, which no drawn room takes: so
  // the Floor first tries Hall 0 as an ordinary Hall that takes a Boss-preferred room (`bossRoom`, every great hall placed elsewhere), and keeps
  // that plan when the room fit. Else (and with no great halls) the Boss Hall is known only at step 7, after the set pieces: the Floor plans once
  // to learn it, then again with that Hall hinted (`placeSetPieces`), and keeps the second plan when the hinted Hall is still the Boss Hall, else
  // the first. Only the kept plan's drops are counted. With no Boss-preferred room (or in the gallery), one plan as before.
  if (!boss || t.gallery || !t.drawnRooms.some((r) => r.boss)) return planOnce(t, seed, floor, attempt, boss, tier, drops, -1, false);
  const holds = (p: FloorPlan, h: number) => {
    const f = p.halls[h]?.feature;
    return p.halls[h]?.kind === 'Boss' && f?.kind === 'room' && t.drawnRooms.some((r) => r.boss && r.name === f.name);
  };
  if (t.great.count[1] > 0) {
    const d0 = noDrops();
    const tried = planOnce(t, seed, floor, attempt, boss, tier, d0, 0, true);
    if (tried.stairs === 0 && holds(tried, 0)) {
      addDrops(drops, d0);
      return tried;
    }
  }
  const d1 = noDrops();
  const first = planOnce(t, seed, floor, attempt, boss, tier, d1, -1, false);
  const hint = first.stairs;
  let kept = first;
  let kd = d1;
  if (first.halls[hint]?.kind === 'Boss' && !first.halls[hint]!.great) {
    const d2 = noDrops();
    const second = planOnce(t, seed, floor, attempt, boss, tier, d2, hint, false);
    if (second.stairs === hint && second.halls[hint]?.kind === 'Boss') {
      kept = second;
      kd = d2;
    }
  }
  addDrops(drops, kd);
  return kept;
}

/** Adds every count of `from` into `into`. */
function addDrops(into: SetPieceDrops, from: SetPieceDrops): void {
  for (const k of Object.keys(from) as (keyof SetPieceDrops)[]) into[k] = (into[k] ?? 0) + (from[k] ?? 0);
}

/** One plan of `planFloor`; `bossHint` is the Hall that prefers a Boss-preferred drawn room (-1: none); `bossRoom`, a Boss Floor's Hall 0 placed as an ordinary Hall. */
function planOnce(t: DelverFloorTuning, seed: number, floor: number, attempt: number, boss: boolean, tier: number, drops: SetPieceDrops, bossHint: number, bossRoom: boolean): FloorPlan {
  // 1 and 2: the lattice, and the Halls' sizes on it (`FloorBuilder`).
  const b = new FloorBuilder(t, seed, floor, attempt, boss, tier, drops);
  b.bossHint = bossHint;
  b.bossRoom = bossRoom;
  placeHalls(b); // 3: the Halls and the spanning tree
  reservePrisoner(b); // 3a, docs/plans/prisoner.md
  drawTogether(b); // docs/plans/delver-variety.md: suites and side rooms
  placeSetPieces(b); // 3a'
  pickGalleries(b); // 3b
  pickFeatures(b); // 3b': splits and pits
  setLevels(b); // 3c
  joinLoops(b); // 4
  cutPassages(b); // 5
  chooseEnds(b); // 7 and 6: the Entrance, the Stairs or Boss Hall, the main path
  cutGalleries(b); // 7b
  cutFeatures(b); // 7b'
  chooseKinds(b); // in line, Rests, Treasure, the Prisoner Hall, Fight and Empty
  roundPits(b); // 7c'': round pits (free Brushes, Stage 8)
  placeDaises(b); // 7c'
  placeLava(b); // 7d' and 7d''
  shapeHalls(b); // 7c: shapes and pillars
  anglePassages(b); // 7f': angled Passages (free Brushes, Stage 12)
  widenPassages(b); // docs/plans/delver-variety.md: wide archways and Passages
  const patrols = drawPatrols(b); // 8
  countSetPieceDrops(b);
  const markers = placeMarkers(b, patrols); // 9
  const halls = finishHalls(b);
  const { plannedPassages: passages, entrance, stairs, mainPath, inLine, gallery } = b;
  return { seed, floor, attempt, halls, passages, entrance, stairs, mainPath, inLine, markers, ...(gallery ? { gallery: true as const } : {}), ...(b.theme ? { theme: b.theme } : {}) };
}
