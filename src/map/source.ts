/**
 * The Map Source (docs/plans/map-editor.md, Stage 0): the editable description of a Battle map, saved beside the compiled map as
 * `data/battlemaps/<map>.source.json`. It is what the Map Editor edits and the Map Compiler (`compile.ts`) turns into an ordinary
 * `BattleMapTuning`; it is not Tuning Data (never loaded by `loadTuningData`, nor hashed).
 *
 * A source is a list of Brushes on a grid, in order (a later Brush paints over an earlier one), and the Battle's markers and settings:
 *  - **Floor**: a rectangle of floor at a height (the ground is one).
 *  - **Deck**: a raised floor over open space below (a bridge): the floor under it stays.
 *  - **Platform**: a solid box from the ground to its top: its top is floor, the floor under it is cut out, Walls stand on its faces.
 *  - **Ramp**: a rectangle sloped from `lo` to `hi`, rising toward its `up` side; the floor under it is cut out; optional rails on its sides.
 *  - **Hole**: takes away the floor at one level (`y`) that the Brushes before it laid there; a Hole at a Platform's top takes the Platform
 *    away there (a doorway, a corridor cut into it).
 *  - **Hazard**: deadly floor (`lava`, `water` or `abyss`) at a height, in place of the floor the Brushes before it laid at that height.
 *  - **Rail** and **Wall**: a segment with a bottom and a top (a Rail stands `height` over the floor `y`), or a polyline: its ends `a` and
 *    `b` and the corners between them, `via` (free Brushes, docs/plans/free-brushes.md, Stage 1). Its corners lie on `VERTEX_STEP`.
 *  - **Block**: the one-level solid box of `blocks` (a wall or a tower Soldiers are pushed out of); never under a Deck.
 *  - **Enclosure**: a room: a rectangle of floor at `y`, a walkable roof at the next level up (its ceiling), and a Wall round each side from
 *    floor to ceiling, with a doorway centred in each side `doors` names (its width, m). Two Enclosures edge to edge share one Wall, and a
 *    doorway in either opens through it; an Enclosure with two opposite doorways is a corridor.
 *
 * Free Brushes, Stage 2 (docs/plans/free-brushes.md): a Floor, Deck, Hazard or Hole (and a Platform, Stage 3) may carry `outline` in place
 * of `rect`, a convex polygon whose corners lie on `VERTEX_STEP`; the parsed Brush keeps `rect` too, the outline's bounds, which the file leaves out.
 * Stage 9: an Enclosure too; its doorways are then keyed by the side an edge faces, or by the edge's index off the axes (`Doors`).
 * Stage 4: a Ramp may carry `left` and `right` in place of `rect`, `up` and `rails` (`FreeRamp`): a strip of slices, rotated or curved.
 *
 * Stage 5, the look (render-only: none of it reaches the compiled map, nor the Tuning Data hash): each Brush that lays a floor or stands a
 * Wall may name a `material` from the Map Editor's palette (`MAP_MATERIALS`; absent, its kind's own, `look.ts`), and the optional `look`
 * block names the map's sky and light (`sky`, one of the Battle looks, `BATTLE_SKIES`) and places its props (trees, rubble, banners, crates,
 * torches). A source with neither is a Stage 4 source, and compiles to the same bytes.
 *
 * Stage 6, half-turn mirror mode (`mirror.ts`): `mirror: true` marks a map meant to be its own half turn (ADR 0022). Its Brushes, Objectives
 * and props may each carry a `twin`, the id of their half turn's (their own id where they are their own half turn), linked both ways; the
 * Bases of a mirrored map are each other's twins. The compiler orders a mirrored map's Objectives and Blocks so that k mirrors n - 1 - k,
 * and the checks say where it is not its own half turn. A source with no `mirror` and no `twin` compiles to the same bytes as before.
 *
 * Every coordinate snaps to the grid's whole step (`grid.step`), so the compiled Walk Surfaces' corners are exact and neighbours share
 * edges exactly; every height a Brush stands at is one of the source's `levels`. Directions are the compass of the maps: north is +z
 * (toward Team 1), east +x.
 */
import * as DMath from '../detMath';
import { STEP_RISE } from '../tuning/arena';
import { checkSites, MAX_MAP_NAME, parseMapLobby, type BattleMapLobby } from '../tuning/battle';
import { array, finiteNumber, nonEmptyString, positiveNumber, record, TuningDataError } from '../tuning/validate';
import { area2, intersect } from './pieces';

/** The format this module reads and writes; a source of another version is refused. */
export const MAP_SOURCE_VERSION = 1;

/** A side of a rectangle, or a direction on the ground: north (+z), east (+x), south (-z), west (-x). */
export type Side = 'n' | 'e' | 's' | 'w';
export const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];

/** An axis-aligned rectangle on the grid, x from x0 to x1 and z from z0 to z1 (x0 < x1, z0 < z1). */
export interface Rect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

/** A point on the ground (x, z). */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

export type HazardKind = 'lava' | 'water' | 'abyss';

/** The palette a Brush's `material` comes from (Stage 5, render-only): how its floors, faces and rails are drawn in the map's model (`look.ts`). */
export const MAP_MATERIALS = ['stone', 'brick', 'basalt', 'dungeon', 'cobble', 'plaster', 'tile', 'marble', 'wood', 'grass', 'dirt', 'sand', 'metal', 'bloodstone', 'glow', 'obsidian', 'iron', 'mossy', 'keep', 'onyx', 'palace', 'geode', 'brimstone', 'nightpalace', 'restpalace', 'whitepalace', 'redpalace', 'barepalace', 'wardstone', 'wardrest', 'wardhoard', 'wardseal', 'wardcell', 'wardrime'] as const;
export type MapMaterial = (typeof MAP_MATERIALS)[number];

/** The sky and light a map is drawn under (Stage 5, render-only): one of the Stage's existing looks, for a Battlefield (`stage.ts`). */
export const BATTLE_SKIES = ['dusk', 'mystic', 'sunset', 'fog', 'snow', 'ember', 'crypt', 'moonlit'] as const;
export type BattleSky = (typeof BATTLE_SKIES)[number];

/** What a prop is (Stage 5, render-only): drawn from a small set of models (`render/mapProps.ts`); a torch carries a light. */
export const PROP_KINDS = ['tree', 'rubble', 'banner', 'crate', 'torch'] as const;
export type PropKind = (typeof PROP_KINDS)[number];

/** The most props a map holds. */
export const MAX_PROPS = 500;

/**
 * A prop: a render-only object standing at (x, z) on the floor nearest under the height `y` (the level it was placed at, as an Objective's
 * `y` names its floor), turned `turn` degrees about the vertical (anticlockwise seen from
 * above, from facing north), a banner in a Team's colour (`team`) or plain. It never reaches the compiled map: Soldiers and Fighters walk through it.
 */
export interface SourceProp {
  /** Unique among the props, letters, digits and `-`. */
  readonly id: string;
  readonly kind: PropKind;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly turn: number;
  readonly team?: 0 | 1;
  /** Stage 6: its twin's id (its own where it is its own half turn). */
  readonly twin?: string;
}

/** The map's look apart from its Brushes' materials (Stage 5, render-only): each part absent for the Battlefield's own. */
export interface MapLook {
  readonly sky?: BattleSky;
  readonly props?: readonly SourceProp[];
}

interface BrushBase {
  /** Unique in the source, letters, digits and `-`; the compiled map's ids are made from it (`WALK_<id>_<n>`, `WALL_<id>_<side><n>`, `BLOCK_<id>`). */
  readonly id: string;
  /** How it is drawn (render-only; absent, its kind's own). Never on a Hole or a Hazard, which are drawn by what they are. */
  readonly material?: MapMaterial;
  /** Stage 6: its twin's id, a Brush of its kind that is its half turn (its own where it is its own half turn); absent, it is free. */
  readonly twin?: string;
}
export interface FloorBrush extends BrushBase {
  readonly kind: 'floor';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 2): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  readonly y: number;
}
export interface DeckBrush extends BrushBase {
  readonly kind: 'deck';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 2): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  readonly y: number;
}
export interface PlatformBrush extends BrushBase {
  readonly kind: 'platform';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 3): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  readonly top: number;
}
/** A Ramp on the grid: a rectangle sloped toward its `up` side. */
export interface RectRamp extends BrushBase {
  readonly kind: 'ramp';
  readonly rect: Rect;
  readonly lo: number;
  readonly hi: number;
  /** The side its high end lies along. */
  readonly up: Side;
  /** Its long sides that carry a rail (from below its foot to `RAIL` over its top); the others get a stepped skirt. */
  readonly rails: readonly Side[];
  readonly left?: undefined;
  readonly right?: undefined;
}
/**
 * A free Ramp (free Brushes, Stage 4): a strip of slices. `left` and `right` are its sides' corners from its foot to its head (seen walking
 * up), as many each; slice i is the quad left[i], right[i], right[i+1], left[i+1], anticlockwise, and corner pair i stands at
 * lo + (hi - lo) × i / n. One slice is a rotated Ramp, many a curved one. Its open sides get stepped skirts: it carries no rails.
 */
export interface FreeRamp extends BrushBase {
  readonly kind: 'ramp';
  /** Its corners' bounds (the file leaves it out). */
  readonly rect: Rect;
  readonly lo: number;
  readonly hi: number;
  readonly left: readonly GroundPoint[];
  readonly right: readonly GroundPoint[];
  /** Always empty. */
  readonly rails: readonly Side[];
  readonly up?: undefined;
}
export type RampBrush = RectRamp | FreeRamp;
export interface HoleBrush extends BrushBase {
  readonly kind: 'hole';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 2): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  readonly y: number;
}
export interface HazardBrush extends BrushBase {
  readonly kind: 'hazard';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 2): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  readonly y: number;
  readonly hazard: HazardKind;
}
export interface RailBrush extends BrushBase {
  readonly kind: 'rail';
  readonly a: GroundPoint;
  readonly b: GroundPoint;
  /** A polyline's corners between `a` and `b`, in order (absent: the segment `a` to `b`). */
  readonly via?: readonly GroundPoint[];
  /** The floor it stands on. */
  readonly y: number;
  /** How high it stands over that floor (m). */
  readonly height: number;
}
export interface WallBrush extends BrushBase {
  readonly kind: 'wall';
  readonly a: GroundPoint;
  readonly b: GroundPoint;
  /** A polyline's corners between `a` and `b`, in order (absent: the segment `a` to `b`). */
  readonly via?: readonly GroundPoint[];
  readonly bottom: number;
  readonly top: number;
}
export interface BlockBrush extends BrushBase {
  readonly kind: 'block';
  readonly rect: Rect;
  readonly top: number;
}

/**
 * An Enclosure's doorways: for each side that has one, its width (m), centred along that side; a side left out is solid Wall. On an outline
 * (free Brushes, Stage 9) a side is the edge that faces that way (at most one does), and an edge off the axes is keyed by its index: `k`
 * from corner k of the stored outline to the next.
 */
export type Doors = Readonly<Partial<Record<Side, number>>> & { readonly [edge: `${number}`]: number };
export interface EnclosureBrush extends BrushBase {
  readonly kind: 'enclosure';
  /** Its rectangle; for a free one (`outline`), the outline's bounds. */
  readonly rect: Rect;
  /** Free Brushes (Stage 9): its corners, a convex polygon anticlockwise (absent: the rectangle `rect`). */
  readonly outline?: readonly GroundPoint[];
  /** Its floor's level; its ceiling (a walkable roof) is the next level up (`enclosureTop`). */
  readonly y: number;
  readonly doors: Doors;
  /** Its ceiling's level (one of the source's `levels`, above `y`): a stairwell is taller than the next level up. Absent: the next level up. */
  readonly top?: number;
  /**
   * Free Brushes (Stage 11c): the group it is a piece of. Where the sides of two Enclosures of one group face each other on one stretch neither stands a Wall, so convex
   * pieces edge to edge are one room (a cavern). Its pieces have one floor and one ceiling. Absent: a room by itself.
   */
  readonly group?: string;
}

export type Brush = FloorBrush | DeckBrush | PlatformBrush | RampBrush | HoleBrush | HazardBrush | RailBrush | WallBrush | BlockBrush | EnclosureBrush;
export type BrushKind = Brush['kind'];
export const BRUSH_KINDS: readonly BrushKind[] = ['floor', 'deck', 'platform', 'ramp', 'hole', 'hazard', 'rail', 'wall', 'block', 'enclosure'];

/** How high (m) an Enclosure's doorway stands over its floor (under a Wall that stops a body, `Size` 1.4 included): a lintel spans the rest up to its ceiling. */
export const DOOR_HEIGHT = 3;
/** A new Enclosure's doorway width (m). */
export const DOOR_WIDTH = 2;

/** An Enclosure's ceiling: its own `top` when it names one, else the level next above its floor's (null when there is none). */
export function enclosureTop(b: Pick<EnclosureBrush, 'y' | 'top'>, levels: readonly number[]): number | null {
  if (b.top !== undefined) return b.top;
  const above = levels.find((v) => v > b.y);
  return above === undefined ? null : above;
}

/**
 * The Enclosure a Block or Platform stands in to its ceiling (a Hall's pillar or solid notch): the first whose shape holds `b`'s and whose ceiling is
 * `b`'s top. A Block there stands on its floor with the roof kept over it; a Platform there (a free pillar, free Brushes Stage 6) lays its top as that roof.
 */
export function ceilingRoom(brushes: readonly Brush[], levels: readonly number[], b: { readonly rect: Rect; readonly outline?: readonly GroundPoint[]; readonly top: number }): EnclosureBrush | undefined {
  const eps = 1e-9;
  const found = brushes.find(
    (e) => e.kind === 'enclosure' && e.rect.x0 <= b.rect.x0 + eps && e.rect.z0 <= b.rect.z0 + eps && e.rect.x1 >= b.rect.x1 - eps && e.rect.z1 >= b.rect.z1 - eps && (e.outline === undefined || brushPolygon(b).every((p) => inEnclosure(e, p.x, p.z, eps))) && Math.abs((enclosureTop(e, levels) ?? NaN) - b.top) <= eps,
  ) as EnclosureBrush | undefined;
  if (found) return found;
  // A room of several pieces (Stage 11c) holds a shape that lies across their seams: the pieces cover all of it.
  const shape = brushPolygon(b);
  return brushes.find((e): e is EnclosureBrush => {
    if (e.kind !== 'enclosure' || e.group === undefined || Math.abs((enclosureTop(e, levels) ?? NaN) - b.top) > eps || !convexOverlap(brushPolygon(e), shape)) return false;
    const covered = roomPieces(brushes, e).reduce((sum, p) => sum + area2(intersect(brushPolygon(p), shape) ?? []), 0);
    return covered >= area2(shape) - 1e-6;
  });
}

/** The Enclosures that make up `e`'s room: the pieces of its group at its height (Stage 11c), or itself. */
export const roomPieces = (brushes: readonly Brush[], e: EnclosureBrush): EnclosureBrush[] =>
  e.group === undefined ? [e] : brushes.filter((o): o is EnclosureBrush => o.kind === 'enclosure' && o.group === e.group && o.y === e.y);

/**
 * Whether (x, z) lies in `e`'s room seen from above: `inEnclosure`, or in a group (Stage 11c) in any of its pieces, a seam between two of them included (its rim, too, within
 * a hair: a body there is held by the room's own Walls).
 */
export const inRoom = (brushes: readonly Brush[], e: EnclosureBrush, x: number, z: number): boolean =>
  e.group === undefined ? inEnclosure(e, x, z) : roomPieces(brushes, e).some((p) => inEnclosure(p, x, z, 1e-6));

/** Whether (x, z) lies inside Enclosure `e` seen from above: within its rect, or its outline; on its edge or within `slack` (m) of it counts only with `slack` > 0. */
export function inEnclosure(e: Pick<EnclosureBrush, 'rect' | 'outline'>, x: number, z: number, slack = 0): boolean {
  const over = slack > 0 ? (d: number) => d >= -slack : (d: number) => d > 0;
  if (e.outline === undefined) return over(x - e.rect.x0) && over(e.rect.x1 - x) && over(z - e.rect.z0) && over(e.rect.z1 - z);
  return e.outline.every((a, k) => {
    const b = e.outline![(k + 1) % e.outline!.length]!;
    return over(((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / DMath.hypot(b.x - a.x, b.z - a.z));
  });
}

/** The side the edge a → b of an anticlockwise polygon faces (its outside on the right), or null off the axes. */
export function edgeSide(a: GroundPoint, b: GroundPoint): Side | null {
  if (a.z === b.z) return b.x > a.x ? 's' : 'n';
  if (a.x === b.x) return b.z > a.z ? 'e' : 'w';
  return null;
}

/** The key in `Doors` of edge `k` of the anticlockwise polygon `c`: the side it faces, or off the axes its index. */
const edgeKey = (c: readonly GroundPoint[], k: number): Side | `${number}` => edgeSide(c[k]!, c[(k + 1) % c.length]!) ?? `${k}`;

/** An edge of an Enclosure: its ends (anticlockwise), its key in `doors`, and its doorway's width (undefined: solid Wall). */
export interface EnclosureEdge {
  readonly a: GroundPoint;
  readonly b: GroundPoint;
  readonly key: Side | `${number}`;
  readonly door: number | undefined;
}

/** An Enclosure's edges, anticlockwise from its first corner (a rect's from the south-west: s, e, n, w). */
export function enclosureEdges(e: Pick<EnclosureBrush, 'rect' | 'outline' | 'doors'>): EnclosureEdge[] {
  const c = brushPolygon(e);
  return c.map((a, k) => {
    const key = edgeKey(c, k);
    return { a, b: c[(k + 1) % c.length]!, key, door: e.doors[key] };
  });
}

/** The key edge `k` of `corners` (either way round, from any corner) has once they are stored as an outline (`normalOutline`). */
function storedEdgeKey(corners: readonly GroundPoint[], stored: readonly GroundPoint[], k: number): Side | `${number}` {
  const [p, q] = [corners[k]!, corners[(k + 1) % corners.length]!];
  const at = (v: GroundPoint, w: GroundPoint) => v.x === w.x && v.z === w.z;
  const n = stored.findIndex((u, m) => {
    const v = stored[(m + 1) % stored.length]!;
    return (at(u, p) && at(v, q)) || (at(u, q) && at(v, p));
  });
  return edgeKey(stored, n);
}

/** A Rail's height over its floor when the source leaves it out (m), and a Ramp's rail over its top. */
export const RAIL = 1;

/** An Objective as the source places it: as the map file's (`ObjectiveSite`), its `y` naming its level when set. */
export interface SourceObjective {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly weight: number;
  readonly owner: -1 | 0 | 1;
  readonly spawn: boolean;
  readonly y?: number;
  /** Stage 6: its twin's id (its own where it is its own half turn). */
  readonly twin?: string;
}

/** The map's card in the Lobby's map picker (Stage 3): the compiled map's `lobby`, render-only text, each part absent for the Lobby's own. */
export type SourceLobby = BattleMapLobby;

export interface MapSource {
  readonly version: number;
  /** The map's name: lower-case letters and digits, as `battle.maps` requires. */
  readonly name: string;
  /** The side of the square field (m): the Battle's `field.size`. */
  readonly size: number;
  /** `step`: the fine grid every coordinate snaps to (m); `cell`: the coarse grid drawn over it (the destination fields' cell, m). */
  readonly grid: { readonly step: number; readonly cell: number };
  /** The heights Brushes stand at, ascending. */
  readonly levels: readonly number[];
  /** In paint order: a later Brush paints over an earlier one. */
  readonly brushes: readonly Brush[];
  readonly objectives: readonly SourceObjective[];
  /** Each Team's Base: [Team 0, Team 1]. */
  readonly bases: readonly [GroundPoint, GroundPoint];
  readonly front: number;
  readonly armySize: { readonly standard: number; readonly max: number };
  readonly ticketsPerSoldier?: number;
  readonly lobby?: SourceLobby;
  /** Stage 5: the sky and the props (render-only). */
  readonly look?: MapLook;
  /** Stage 6: the map is meant to be its own half turn (mirror mode): the Bases are twins, and the compiler and checks mirror it. */
  readonly mirror?: true;
  /** Stage 6: the map's navmesh builds shortcut jump Links only (`ArenaGeometry.jumpLinks`): the Delver's Floors. */
  readonly shortcuts?: true;
}

/**
 * The fine step (m) a free Brush's corners lie on (docs/plans/free-brushes.md): a Wall's and a Rail's, every one of them. 1/16 m is exact in
 * binary, so corners stay exact numbers as the grid's do; a corner on the grid's step lies on it too. The Simulation never sees a grid, so the
 * step costs nothing at run time.
 */
export const VERTEX_STEP = 0.0625;

/** A Rail's or Wall's corners in order: `a`, its `via`, `b`. */
export const segmentCorners = (b: RailBrush | WallBrush): GroundPoint[] => [b.a, ...(b.via ?? []), b.b];

/** A Rail's or Wall's bounding rectangle (it may be flat: a segment along an axis). */
export function segmentBounds(b: RailBrush | WallBrush): Rect {
  const c = segmentCorners(b);
  const xs = c.map((p) => p.x);
  const zs = c.map((p) => p.z);
  return { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
}

/** A Rail or Wall run the other way: `b` to `a` (it stands the same Walls). */
export function reversedSegment<B extends RailBrush | WallBrush>(b: B): B {
  return b.via === undefined ? { ...b, a: b.b, b: b.a } : { ...b, a: b.b, b: b.a, via: [...b.via].reverse() };
}

/** A Rail or Wall through `corners` (at least two): its ends and, with more than two, its `via`. */
export function withCorners<B extends RailBrush | WallBrush>(b: B, corners: readonly GroundPoint[]): B {
  const { via: _via, ...rest } = b;
  const ends = { ...rest, a: corners[0]!, b: corners[corners.length - 1]! } as B;
  return corners.length > 2 ? { ...ends, via: corners.slice(1, -1) } : ends;
}

/** The most corners an outline has (free Brushes, Stage 2): the unit-circle table's largest. */
export const OUTLINE_CAP = 24;

/** The Brushes that may be free (carry an `outline`): a Floor, Deck, Hazard or Hole (Stage 2), a Platform (Stage 3), an Enclosure (Stage 9). */
export type OutlineBrush = FloorBrush | DeckBrush | HazardBrush | HoleBrush | PlatformBrush | EnclosureBrush;
export const OUTLINE_KINDS: readonly BrushKind[] = ['floor', 'deck', 'hazard', 'hole', 'platform', 'enclosure'];

/** Whether `b` is a free Brush shaped by an outline. */
export const isFree = (b: Brush): b is OutlineBrush & { readonly outline: readonly GroundPoint[] } => (b as { outline?: unknown }).outline !== undefined;

/** The bounding rectangle of `corners`. */
export function cornersBounds(corners: readonly GroundPoint[]): Rect {
  const xs = corners.map((p) => p.x);
  const zs = corners.map((p) => p.z);
  return { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
}

/**
 * `corners` as an outline is stored: anticlockwise (its signed area positive, as `pieces.ts` winds), from its corner of least z (then least
 * x), so one shape is written one way whatever corner it was drawn from (twins compare equal).
 */
export function normalOutline(corners: readonly GroundPoint[]): GroundPoint[] {
  let a = 0;
  for (let i = 0; i < corners.length; i++) {
    const q = corners[(i + 1) % corners.length]!;
    a += corners[i]!.x * q.z - q.x * corners[i]!.z;
  }
  const c = a < 0 ? [...corners].reverse() : [...corners];
  let s = 0;
  c.forEach((p, k) => {
    if (p.z < c[s]!.z || (p.z === c[s]!.z && p.x < c[s]!.x)) s = k;
  });
  return [...c.slice(s), ...c.slice(0, s)];
}

/** Why `corners` is no outline (null when it is one): fewer than 3, a corner on another, or not strictly convex (a corner that does not turn, or turns the other way, or a crossed shape). */
export function outlineFault(corners: readonly GroundPoint[]): string | null {
  const n = corners.length;
  if (n < 3) return 'an outline has at least 3 corners';
  if (n > OUTLINE_CAP) return `an outline has at most ${OUTLINE_CAP} corners`;
  const c = normalOutline(corners);
  // Every other corner strictly on the left of each edge: convex, simple and with no three corners in a line.
  for (let i = 0; i < n; i++) {
    const a = c[i]!;
    const b = c[(i + 1) % n]!;
    if (a.x === b.x && a.z === b.z) return `corners ${i} and ${(i + 1) % n} are the same point`;
    for (let k = 0; k < n; k++) {
      if (k === i || k === (i + 1) % n) continue;
      const v = c[k]!;
      if ((b.x - a.x) * (v.z - a.z) - (b.z - a.z) * (v.x - a.x) <= 0) return 'an outline must be convex, every corner turning (no three corners in a line)';
    }
  }
  return null;
}

/**
 * `b` shaped by `corners` (stored as `normalOutline`), its `rect` their bounds. An Enclosure's doorways go with their edges: `corners` are its own
 * (`brushPolygon`), each moved, in their order, and an edge may take another key (a turn, a corner dragged off the axes).
 */
export function withOutline<B extends OutlineBrush>(b: B, corners: readonly GroundPoint[]): B {
  const outline = normalOutline(corners);
  if (b.kind === 'enclosure') {
    const edges = enclosureEdges(b);
    if (edges.length !== corners.length && Object.keys(b.doors).length > 0) throw new TuningDataError(`${b.id}: an Enclosure with doorways keeps its number of corners`);
    const doors = Object.fromEntries(edges.flatMap((e, k) => (e.door === undefined ? [] : [[storedEdgeKey(corners, outline, k), e.door]])));
    return { ...b, rect: cornersBounds(outline), outline, doors };
  }
  return { ...b, rect: cornersBounds(outline), outline };
}

/** A Brush's shape seen from above as a polygon, anticlockwise: its outline, or its rectangle's corners from the south-west. */
export function brushPolygon(b: { readonly rect: Rect; readonly outline?: readonly GroundPoint[] }): GroundPoint[] {
  if (b.outline !== undefined) return [...b.outline];
  const { x0, z0, x1, z1 } = b.rect;
  return [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
}

/** `b` moved by (dx, dz): a rect, a segment's corners, an outline's or a free Ramp's. */
export function shiftBrush(b: Brush, dx: number, dz: number): Brush {
  const move = (p: GroundPoint) => ({ x: p.x + dx, z: p.z + dz });
  if (b.kind === 'rail' || b.kind === 'wall') return b.via === undefined ? { ...b, a: move(b.a), b: move(b.b) } : { ...b, a: move(b.a), b: move(b.b), via: b.via.map(move) };
  if (isFree(b)) return withOutline(b, b.outline.map(move));
  if (isFreeRamp(b)) return withStrip(b, b.left.map(move), b.right.map(move));
  return { ...b, rect: { x0: b.rect.x0 + dx, z0: b.rect.z0 + dz, x1: b.rect.x1 + dx, z1: b.rect.z1 + dz } } as Brush;
}

/** The most slices a free Ramp has (Stage 4): a full turn at 22.5° a slice. */
export const RAMP_SLICE_CAP = 16;
/** How far (m) a slice of a free Ramp whose head is not parallel to its foot may rise: one step of its stairs (`STEP_RISE`), so its two triangles are one tread. */
export const TWISTED_RISE = STEP_RISE;

/** Whether `b` is a free Ramp (a strip of slices). */
export const isFreeRamp = (b: Brush): b is FreeRamp => b.kind === 'ramp' && b.left !== undefined;

/** A free Ramp's slices, each anticlockwise: left[i], right[i], right[i+1], left[i+1]. */
export function rampSlices(r: Pick<FreeRamp, 'left' | 'right'>): GroundPoint[][] {
  return r.left.slice(1).map((l, i) => [r.left[i]!, r.right[i]!, r.right[i + 1]!, l]);
}

/** The height of a free Ramp's corner pair i (of n + 1). */
export const rampHeight = (r: Pick<FreeRamp, 'lo' | 'hi' | 'left'>, i: number): number => {
  const n = r.left.length - 1;
  return i === 0 ? r.lo : i === n ? r.hi : r.lo + ((r.hi - r.lo) * i) / n;
};

/** Whether slice i's head is parallel to its foot (the slice is one planar quad), exactly: corners on the vertex step multiply exactly. */
export function sliceParallel(r: Pick<FreeRamp, 'left' | 'right'>, i: number): boolean {
  const [a, b, c, d] = [r.left[i]!, r.right[i]!, r.right[i + 1]!, r.left[i + 1]!];
  return (b.x - a.x) * (c.z - d.z) - (b.z - a.z) * (c.x - d.x) === 0;
}

/** A rect Ramp's sides as a strip of one slice: its foot's corners and its head's, left and right as seen walking up. */
export function rectStrip(r: RectRamp): { left: GroundPoint[]; right: GroundPoint[] } {
  const { x0, z0, x1, z1 } = r.rect;
  const p = (x: number, z: number) => ({ x, z });
  switch (r.up) {
    case 'n':
      return { left: [p(x0, z0), p(x0, z1)], right: [p(x1, z0), p(x1, z1)] };
    case 's':
      return { left: [p(x1, z1), p(x1, z0)], right: [p(x0, z1), p(x0, z0)] };
    case 'e':
      return { left: [p(x0, z1), p(x1, z1)], right: [p(x0, z0), p(x1, z0)] };
    case 'w':
      return { left: [p(x1, z0), p(x0, z0)], right: [p(x1, z1), p(x0, z1)] };
  }
}

/** `r` with the strip `left`, `right`, its `rect` their bounds. */
export function withStrip(r: RampBrush, left: readonly GroundPoint[], right: readonly GroundPoint[]): FreeRamp {
  const { up: _up, rect: _rect, ...rest } = r;
  return { ...rest, kind: 'ramp', rect: cornersBounds([...left, ...right]), left: [...left], right: [...right], rails: [] };
}

/**
 * Why `left`, `right` (from `lo` to `hi`) make no free Ramp (null when they do), and the two sides in the order a Ramp keeps them (swapped
 * when every slice winds clockwise). Each slice strictly convex and anticlockwise, no two overlapping, a twisted slice rising one step.
 */
export function stripFault(left: readonly GroundPoint[], right: readonly GroundPoint[], lo: number, hi: number): { fault: string } | { left: GroundPoint[]; right: GroundPoint[] } {
  if (left.length !== right.length) return { fault: 'left and right must hold as many corners each' };
  const n = left.length - 1;
  if (n < 1) return { fault: 'a free Ramp has at least 2 corners a side (one slice)' };
  if (n > RAMP_SLICE_CAP) return { fault: `a free Ramp has at most ${RAMP_SLICE_CAP} slices (${RAMP_SLICE_CAP + 1} corners a side)` };
  const area = (p: readonly GroundPoint[]) => p.reduce((t, v, k) => t + v.x * p[(k + 1) % p.length]!.z - p[(k + 1) % p.length]!.x * v.z, 0);
  let [l, r] = [[...left], [...right]];
  if (area(rampSlices({ left: l, right: r })[0]!) < 0) [l, r] = [r, l];
  const slices = rampSlices({ left: l, right: r });
  for (let i = 0; i < n; i++) {
    const q = slices[i]!;
    for (let k = 0; k < 4; k++) {
      const a = q[k]!;
      const b = q[(k + 1) % 4]!;
      if (a.x === b.x && a.z === b.z) return { fault: `slice ${i} has two corners on one point` };
      for (let m = 0; m < 4; m++) {
        if (m === k || m === (k + 1) % 4) continue;
        const v = q[m]!;
        if ((b.x - a.x) * (v.z - a.z) - (b.z - a.z) * (v.x - a.x) <= 0) return { fault: `slice ${i} must be convex and wind as slice 0 does (left and right each side of it, no three corners in a line)` };
      }
    }
    if (!sliceParallel({ left: l, right: r }, i) && (hi - lo) / n > TWISTED_RISE + 1e-9)
      return { fault: `slice ${i}'s head is not parallel to its foot, so it rises at most ${TWISTED_RISE} m (one step): give the Ramp more slices` };
  }
  // No two slices overlap seen from above (neighbours share an edge, on opposite sides of it, as both wind anticlockwise).
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (convexOverlap(slices[i]!, slices[j]!)) return { fault: `slices ${i} and ${j} overlap seen from above` };
      // Two slices that are not neighbours meeting along an edge: a full turn's head on its foot, which no floor at its foot could reach.
      if (slices[i]!.filter((u) => slices[j]!.some((v) => u.x === v.x && u.z === v.z)).length >= 2) return { fault: `slices ${i} and ${j} meet along an edge (a full turn's head on its foot): turn it less` };
    }
  return { left: l, right: r };
}

/** Whether two convex anticlockwise polygons overlap with some area (touching along an edge or at a corner is not overlap): no edge of either separates them. */
export function convexOverlap(p: readonly GroundPoint[], q: readonly GroundPoint[]): boolean {
  const separates = (a: readonly GroundPoint[], b: readonly GroundPoint[]) =>
    a.some((u, k) => {
      const v = a[(k + 1) % a.length]!;
      return b.every((w) => (v.x - u.x) * (w.z - u.z) - (v.z - u.z) * (w.x - u.x) <= 1e-9);
    });
  return !separates(p, q) && !separates(q, p);
}

/** Brush ids: letters, digits and `-`. No `_`, which the compiled ids put between a Brush's id and the rest, so none can collide. */
const ID = /^[A-Za-z0-9-]+$/;

/** Whether `v` lies on the grid of `step` (a whole number of steps from 0). */
export const onGrid = (v: number, step: number): boolean => Number.isInteger(v / step);

function gridNumber(o: Record<string, unknown>, key: string, where: string, step: number, half: number): number {
  const v = finiteNumber(o, key, where);
  if (!onGrid(v, step)) throw new TuningDataError(`${where}.${key} (${v}) must lie on the ${step} m grid`);
  if (Math.abs(v) > half) throw new TuningDataError(`${where}.${key} (${v}) must lie inside the field (±${half})`);
  return v;
}

function parseRect(raw: unknown, where: string, step: number, half: number): Rect {
  const o = record(raw, where);
  const rect = { x0: gridNumber(o, 'x0', where, step, half), z0: gridNumber(o, 'z0', where, step, half), x1: gridNumber(o, 'x1', where, step, half), z1: gridNumber(o, 'z1', where, step, half) };
  if (rect.x1 <= rect.x0 || rect.z1 <= rect.z0) throw new TuningDataError(`${where}: x1 must lie beyond x0 and z1 beyond z0`);
  return rect;
}

function parsePoint(raw: unknown, where: string, step: number, half: number): GroundPoint {
  const o = record(raw, where);
  return { x: gridNumber(o, 'x', where, step, half), z: gridNumber(o, 'z', where, step, half) };
}

function side(v: unknown, where: string): Side {
  if (typeof v !== 'string' || !(SIDES as readonly string[]).includes(v)) throw new TuningDataError(`${where} must be one of ${SIDES.join(', ')}, got ${JSON.stringify(v)}`);
  return v as Side;
}

/**
 * A Brush with its `material`, if the source names one (render-only: the compiler never reads it). Exported for a drawn room's file (docs/plans/delver.md,
 * Stage 7g, `parseRoom`), whose Brushes are a Map Source's.
 */
export function parseBrush(raw: unknown, where: string, step: number, half: number, level: (v: number, at: string) => number, levels: readonly number[]): Brush {
  const shape = parseShape(raw, where, step, half, level, levels);
  const m = (raw as Record<string, unknown>).material;
  let brush = shape;
  if (m !== undefined) {
    const at = `${where} (${shape.id}).material`;
    if (shape.kind === 'hole' || shape.kind === 'hazard') throw new TuningDataError(`${at}: a ${shape.kind === 'hole' ? 'Hole' : 'Hazard'} has no material of its own`);
    if (typeof m !== 'string' || !(MAP_MATERIALS as readonly string[]).includes(m)) throw new TuningDataError(`${at} must be one of ${MAP_MATERIALS.join(', ')}, got ${JSON.stringify(m)}`);
    brush = { ...shape, material: m as MapMaterial };
  }
  return withTwin(brush, raw, `${where} (${shape.id})`);
}

/** `v` with the `twin` the raw part names, if any (Stage 6; that it names a part that names it back is checked over the whole list, `checkTwins`). */
function withTwin<T extends { readonly id: string }>(v: T, raw: unknown, where: string): T {
  const t = (raw as Record<string, unknown>).twin;
  if (t === undefined) return v;
  if (typeof t !== 'string' || t === '') throw new TuningDataError(`${where}.twin must be the id of its twin, got ${JSON.stringify(t)}`);
  return { ...v, twin: t };
}

/** Every `twin` in `items` names one of them of the same kind that names it back (or itself). */
function checkTwins(items: readonly { readonly id: string; readonly twin?: string; readonly kind?: string }[], where: string, what: string): void {
  const byId = new Map(items.map((v) => [v.id, v]));
  items.forEach((v, i) => {
    if (v.twin === undefined) return;
    const t = byId.get(v.twin);
    const at = `${where}[${i}] (${v.id}).twin`;
    if (!t) throw new TuningDataError(`${at} names "${v.twin}", but no ${what} is`);
    if (t.kind !== v.kind) throw new TuningDataError(`${at} names "${v.twin}", a ${t.kind}: a twin is of its own kind (${v.kind})`);
    if (t.twin !== v.id) throw new TuningDataError(`${at} names "${v.twin}", whose twin is ${t.twin === undefined ? 'none' : `"${t.twin}"`}: twins name each other`);
  });
}

function parseShape(raw: unknown, where: string, step: number, half: number, level: (v: number, at: string) => number, levels: readonly number[]): Brush {
  const o = record(raw, where);
  const id = nonEmptyString(o, 'id', where);
  if (!ID.test(id)) throw new TuningDataError(`${where}.id "${id}" may hold only letters, digits and -`);
  const at = `${where} (${id})`;
  const rect = () => parseRect(o.rect, `${at}.rect`, step, half);
  const lv = (key: string) => level(finiteNumber(o, key, at), `${at}.${key}`);
  /** A Floor's, Deck's, Hazard's, Hole's or Platform's shape: its `rect`, or its `outline` (free Brushes, Stages 2 and 3) and the bounds of it. */
  const area = (): { rect: Rect; outline?: GroundPoint[] } => {
    if (o.outline === undefined) return { rect: rect() };
    const corners = array(o.outline, `${at}.outline`).map((p, k) => parsePoint(p, `${at}.outline[${k}]`, VERTEX_STEP, half));
    const fault = outlineFault(corners);
    if (fault) throw new TuningDataError(`${at}.outline: ${fault}`);
    const outline = normalOutline(corners);
    const bounds = cornersBounds(outline);
    // A parsed source parses again: its `rect` is the outline's bounds, which it may carry.
    if (o.rect !== undefined) {
      const r = record(o.rect, `${at}.rect`);
      if (r.x0 !== bounds.x0 || r.z0 !== bounds.z0 || r.x1 !== bounds.x1 || r.z1 !== bounds.z1) throw new TuningDataError(`${at}: a Brush with an outline has no rect of its own (leave rect out)`);
    }
    return { rect: bounds, outline };
  };
  switch (o.kind) {
    case 'floor':
    case 'deck':
    case 'hole':
      return { kind: o.kind, id, ...area(), y: lv('y') };
    case 'platform':
      return { kind: 'platform', id, ...area(), top: lv('top') };
    case 'block':
      return { kind: 'block', id, rect: rect(), top: positiveNumber(o, 'top', at) };
    case 'hazard': {
      if (o.hazard !== 'lava' && o.hazard !== 'water' && o.hazard !== 'abyss') throw new TuningDataError(`${at}.hazard must be lava, water or abyss, got ${JSON.stringify(o.hazard)}`);
      return { kind: 'hazard', id, ...area(), y: lv('y'), hazard: o.hazard };
    }
    case 'ramp': {
      const lo = lv('lo');
      const hi = lv('hi');
      if (hi <= lo) throw new TuningDataError(`${at}.hi must be above its lo`);
      if (o.left !== undefined || o.right !== undefined) {
        // A free Ramp (Stage 4): its two sides' corners, on the vertex step.
        const side = (key: 'left' | 'right') => array(o[key], `${at}.${key}`).map((p, k) => parsePoint(p, `${at}.${key}[${k}]`, VERTEX_STEP, half));
        const [left, right] = [side('left'), side('right')];
        if (o.up !== undefined) throw new TuningDataError(`${at}: a free Ramp (left and right) has no up: it rises from its first corners to its last`);
        if (o.rails !== undefined && array(o.rails, `${at}.rails`).length > 0) throw new TuningDataError(`${at}: a free Ramp has no rails (its open sides get skirts)`);
        const strip = stripFault(left, right, lo, hi);
        if ('fault' in strip) throw new TuningDataError(`${at}: ${strip.fault}`);
        const bounds = cornersBounds([...strip.left, ...strip.right]);
        if (o.rect !== undefined) {
          const r = record(o.rect, `${at}.rect`);
          if (r.x0 !== bounds.x0 || r.z0 !== bounds.z0 || r.x1 !== bounds.x1 || r.z1 !== bounds.z1) throw new TuningDataError(`${at}: a free Ramp has no rect of its own (leave rect out)`);
        }
        return { kind: 'ramp', id, rect: bounds, lo, hi, left: strip.left, right: strip.right, rails: [] };
      }
      const up = side(o.up, `${at}.up`);
      const rails = array(o.rails ?? [], `${at}.rails`).map((r, k) => side(r, `${at}.rails[${k}]`));
      const along = up === 'n' || up === 's' ? ['e', 'w'] : ['n', 's'];
      rails.forEach((r, k) => {
        if (!along.includes(r)) throw new TuningDataError(`${at}.rails[${k}] (${r}) must be a long side of the ramp (${along.join(' or ')})`);
      });
      return { kind: 'ramp', id, rect: rect(), lo, hi, up, rails: SIDES.filter((s) => rails.includes(s)) };
    }
    case 'rail':
    case 'wall': {
      // Every corner on the vertex step (one on the grid's step is on it too): free Brushes, Stage 1.
      const a = parsePoint(o.a, `${at}.a`, VERTEX_STEP, half);
      const b = parsePoint(o.b, `${at}.b`, VERTEX_STEP, half);
      const via = o.via === undefined ? undefined : array(o.via, `${at}.via`).map((p, k) => parsePoint(p, `${at}.via[${k}]`, VERTEX_STEP, half));
      if (via !== undefined && via.length === 0) throw new TuningDataError(`${at}.via must hold at least one corner, or be left out`);
      const corners = [a, ...(via ?? []), b];
      corners.forEach((p, k) => {
        const q = corners[k + 1];
        if (q && p.x === q.x && p.z === q.z) throw new TuningDataError(via === undefined ? `${at}: a and b must be different points` : `${at}: corners ${k} and ${k + 1} are the same point`);
      });
      const shape = via === undefined ? { a, b } : { a, b, via };
      if (o.kind === 'rail') return { kind: 'rail', id, ...shape, y: lv('y'), height: o.height === undefined ? RAIL : positiveNumber(o, 'height', at) };
      const bottom = finiteNumber(o, 'bottom', at);
      const top = finiteNumber(o, 'top', at);
      if (top <= bottom) throw new TuningDataError(`${at}.top must be above its bottom`);
      return { kind: 'wall', id, ...shape, bottom, top };
    }
    case 'enclosure': {
      const y = lv('y');
      if (!levels.some((v) => v > y)) throw new TuningDataError(`${at}: an Enclosure's ceiling is the level above its floor (${y}): add a level above it`);
      const raw = o.doors === undefined ? {} : record(o.doors, `${at}.doors`);
      const shape = area();
      const doors: { [key in Side | `${number}`]?: number } = {};
      if (shape.outline === undefined) {
        for (const k of Object.keys(raw)) side(k, `${at}.doors key`);
        for (const s of SIDES) if (raw[s] !== undefined) doors[s] = positiveNumber(raw, s, `${at}.doors`);
      } else {
        // On an outline (free Brushes, Stage 9): a side some edge faces, or an edge's index in the corners as written (stored under its side's letter where it faces one).
        const outline = shape.outline;
        const written = array(o.outline, `${at}.outline`).map((p, k) => parsePoint(p, `${at}.outline[${k}]`, VERTEX_STEP, half));
        const facing = outline.map((p, k) => edgeSide(p, outline[(k + 1) % outline.length]!));
        for (const k of Object.keys(raw)) {
          const width = positiveNumber(raw, k, `${at}.doors`);
          let key: Side | `${number}`;
          if (/^\d+$/.test(k)) {
            if (Number(k) >= written.length) throw new TuningDataError(`${at}.doors names edge ${k}, but its outline has ${written.length} edges (0 to ${written.length - 1})`);
            key = storedEdgeKey(written, outline, Number(k));
          } else {
            key = side(k, `${at}.doors key`);
            if (!facing.includes(key)) throw new TuningDataError(`${at}.doors.${k}: no edge of its outline faces ${k} (name a slanted edge by its index)`);
          }
          if (doors[key] !== undefined) throw new TuningDataError(`${at}.doors names one edge twice (${k} and ${key})`);
          doors[key] = width;
        }
      }
      let top: number | undefined;
      if (o.top !== undefined) {
        top = lv('top');
        if (top <= y) throw new TuningDataError(`${at}.top (${top}) must be above its floor (${y})`);
      }
      const group = o.group === undefined ? undefined : nonEmptyString(o, 'group', at);
      if (group !== undefined && !ID.test(group)) throw new TuningDataError(`${at}.group "${group}" may hold only letters, digits and -`);
      return { kind: 'enclosure', id, ...shape, y, doors: doors as Doors, ...(top === undefined ? {} : { top }), ...(group === undefined ? {} : { group }) };
    }
    default:
      throw new TuningDataError(`${at}.kind must be one of ${BRUSH_KINDS.join(', ')}, got ${JSON.stringify(o.kind)}`);
  }
}

function parseObjective(raw: unknown, where: string, half: number): SourceObjective {
  const o = record(raw, where);
  const id = nonEmptyString(o, 'id', where);
  const x = finiteNumber(o, 'x', where);
  const z = finiteNumber(o, 'z', where);
  if (Math.abs(x) >= half || Math.abs(z) >= half) throw new TuningDataError(`${where} (${id}) must lie inside the field`);
  if (o.owner !== -1 && o.owner !== 0 && o.owner !== 1) throw new TuningDataError(`${where}.owner must be -1 (none), 0 or 1, got ${JSON.stringify(o.owner)}`);
  if (typeof o.spawn !== 'boolean') throw new TuningDataError(`${where}.spawn must be true or false`);
  const site: SourceObjective = { id, x, z, weight: positiveNumber(o, 'weight', where), owner: o.owner, spawn: o.spawn };
  return withTwin(o.y === undefined ? site : { ...site, y: finiteNumber(o, 'y', where) }, raw, where);
}

function parseProp(raw: unknown, where: string, step: number, half: number): SourceProp {
  const o = record(raw, where);
  const id = nonEmptyString(o, 'id', where);
  if (!ID.test(id)) throw new TuningDataError(`${where}.id "${id}" may hold only letters, digits and -`);
  const at = `${where} (${id})`;
  if (typeof o.kind !== 'string' || !(PROP_KINDS as readonly string[]).includes(o.kind)) throw new TuningDataError(`${at}.kind must be one of ${PROP_KINDS.join(', ')}, got ${JSON.stringify(o.kind)}`);
  const kind = o.kind as PropKind;
  const turn = finiteNumber(o, 'turn', at);
  if (turn < 0 || turn >= 360) throw new TuningDataError(`${at}.turn (${turn}) must be at least 0 and under 360 degrees`);
  const prop: SourceProp = { id, kind, x: gridNumber(o, 'x', at, step, half), z: gridNumber(o, 'z', at, step, half), y: finiteNumber(o, 'y', at), turn };
  if (o.team === undefined) return withTwin(prop, raw, at);
  if (kind !== 'banner') throw new TuningDataError(`${at}.team: only a banner is in a Team's colour`);
  if (o.team !== 0 && o.team !== 1) throw new TuningDataError(`${at}.team must be 0 or 1, got ${JSON.stringify(o.team)}`);
  return withTwin({ ...prop, team: o.team }, raw, at);
}

/** The `look` block: its sky and props, each absent when the source leaves it out (and the block itself when both are). */
function parseLook(raw: unknown, step: number, half: number): MapLook | undefined {
  if (raw === undefined) return undefined;
  const o = record(raw, 'source.look');
  let look: MapLook = {};
  if (o.sky !== undefined) {
    if (typeof o.sky !== 'string' || !(BATTLE_SKIES as readonly string[]).includes(o.sky)) throw new TuningDataError(`source.look.sky must be one of ${BATTLE_SKIES.join(', ')}, got ${JSON.stringify(o.sky)}`);
    look = { sky: o.sky as BattleSky };
  }
  if (o.props !== undefined) {
    const props = array(o.props, 'source.look.props').map((p, i) => parseProp(p, `source.look.props[${i}]`, step, half));
    if (props.length > MAX_PROPS) throw new TuningDataError(`source.look.props holds at most ${MAX_PROPS} props, this one ${props.length}`);
    const ids = new Set<string>();
    props.forEach((p, i) => {
      if (ids.has(p.id)) throw new TuningDataError(`source.look.props[${i}]: another prop is already "${p.id}"`);
      ids.add(p.id);
    });
    checkTwins(props, 'source.look.props', 'prop');
    if (props.length > 0) look = { ...look, props };
  }
  return look.sky === undefined && look.props === undefined ? undefined : look;
}

/**
 * Validate a raw Map Source (a parsed `.source.json`). Throws TuningDataError naming the path (and the Brush's id). Accepts its own
 * output, so a parsed source parses again.
 */
export function parseMapSource(raw: unknown): MapSource {
  const r = record(raw, 'source');
  if (r.version !== MAP_SOURCE_VERSION) throw new TuningDataError(`source.version must be ${MAP_SOURCE_VERSION}, got ${JSON.stringify(r.version)}`);
  const name = nonEmptyString(r, 'name', 'source');
  if (!/^[a-z][a-z0-9]*$/.test(name) || name.length > MAX_MAP_NAME) throw new TuningDataError(`source.name "${name}" must be lower-case letters and digits, starting with a letter, at most ${MAX_MAP_NAME}`);
  const size = positiveNumber(r, 'size', 'source');
  const g = record(r.grid, 'source.grid');
  const step = positiveNumber(g, 'step', 'source.grid');
  // A step of whole quarter metres keeps every coordinate exact in binary, so neighbours share their edges to the bit.
  if (!Number.isInteger(step * 4)) throw new TuningDataError(`source.grid.step (${step}) must be a whole number of quarter metres`);
  if (!onGrid(size / 2, step)) throw new TuningDataError(`source.grid.step (${step}) must divide half the field (${size / 2})`);
  const grid = { step, cell: positiveNumber(g, 'cell', 'source.grid') };
  const levels = array(r.levels, 'source.levels').map((v, i) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TuningDataError(`source.levels[${i}] must be a number`);
    return v;
  });
  if (levels.length === 0) throw new TuningDataError('source.levels must hold at least one height');
  levels.forEach((v, i) => {
    if (i > 0 && v <= levels[i - 1]!) throw new TuningDataError('source.levels must be ascending, each height once');
  });
  const level = (v: number, at: string) => {
    if (!levels.includes(v)) throw new TuningDataError(`${at} (${v}) must be one of the source's levels (${levels.join(', ')})`);
    return v;
  };
  const half = size / 2;
  const brushes = array(r.brushes, 'source.brushes').map((b, i) => parseBrush(b, `source.brushes[${i}]`, step, half, level, levels));
  const ids = new Set<string>();
  brushes.forEach((b, i) => {
    if (ids.has(b.id)) throw new TuningDataError(`source.brushes[${i}]: another Brush is already "${b.id}"`);
    ids.add(b.id);
  });
  checkTwins(brushes, 'source.brushes', 'Brush');
  const objectives = array(r.objectives, 'source.objectives').map((o, i) => parseObjective(o, `source.objectives[${i}]`, half));
  // The game's own rule for a map's Objectives (`parseBattleMap`), so the editor refuses the edit rather than Save the map.
  checkSites(objectives, 'source.objectives');
  checkTwins(objectives, 'source.objectives', 'Objective');
  const bases = array(r.bases, 'source.bases');
  if (bases.length !== 2) throw new TuningDataError("source.bases must hold Team 0's Base and Team 1's");
  const basePoint = (v: unknown, at: string): GroundPoint => {
    const o = record(v, at);
    const p = { x: finiteNumber(o, 'x', at), z: finiteNumber(o, 'z', at) };
    if (Math.abs(p.x) >= half || Math.abs(p.z) >= half) throw new TuningDataError(`${at} must lie inside the field`);
    return p;
  };
  const army = record(r.armySize, 'source.armySize');
  const source: MapSource = {
    version: MAP_SOURCE_VERSION,
    name,
    size,
    grid,
    levels,
    brushes,
    objectives,
    bases: [basePoint(bases[0], 'source.bases[0]'), basePoint(bases[1], 'source.bases[1]')],
    front: positiveNumber(r, 'front', 'source'),
    armySize: { standard: positiveNumber(army, 'standard', 'source.armySize'), max: positiveNumber(army, 'max', 'source.armySize') },
    ...(r.ticketsPerSoldier === undefined ? {} : { ticketsPerSoldier: positiveNumber(r, 'ticketsPerSoldier', 'source') }),
  };
  const lobby = parseMapLobby(r.lobby, 'source.lobby');
  const look = parseLook(r.look, step, half);
  if (r.mirror !== undefined && r.mirror !== true) throw new TuningDataError(`source.mirror must be true (a map meant to be its own half turn) or left out, got ${JSON.stringify(r.mirror)}`);
  if (r.shortcuts !== undefined && r.shortcuts !== true) throw new TuningDataError(`source.shortcuts must be true (a map whose navmesh builds shortcut jump Links only) or left out, got ${JSON.stringify(r.shortcuts)}`);
  return { ...source, ...(lobby ? { lobby } : {}), ...(look ? { look } : {}), ...(r.mirror ? { mirror: true as const } : {}), ...(r.shortcuts ? { shortcuts: true as const } : {}) };
}
