/**
 * The Map Compiler (docs/plans/map-editor.md, Stage 0): a Map Source (`source.ts`) in, an ordinary `BattleMapTuning` out, as the Python
 * generators (`art/build_battle_<map>.py`) make one from their rasters. Nothing the Simulation reads is new: a compiled map is just another
 * `data/battlemaps/<map>.json`, and the compiler hands its output to the game's own checks (`parseBattleMap`, `walkCheck`), so it can never
 * give a map the game refuses.
 *
 * How (all on the source's fine grid, one raster per level):
 *  - **Paint**: each Brush in order paints the cells of its rectangle. A Floor, Deck or Hazard lays its floor at its level; a Platform cuts
 *    out every floor under its top and lays its top. A Hole takes away, at its level, what the Brushes before it laid there (a Platform
 *    wholly, so its ground comes back). Then, whatever their order, each Ramp cuts out the floors from its foot to below its top and each
 *    Block every floor under its top. A Block that stands in an Enclosure and reaches exactly its ceiling (a Hall's pillar or solid notch) stands on
 *    that Enclosure's floor instead: it cuts the floors under its top (the abyss under the Hall, the Hall's floor) and the Enclosure's roof stays over it.
 *  - **Walk Surfaces**: each Brush's cells at its level are merged into rectangles (row by row from the south-west, each as wide and then
 *    as deep as it goes), `WALK_<brush>_<n>`; each Ramp is one sloped quad, `WALK_<ramp>`.
 *  - **Walls** (ADR 0014's and the generators' rules): the field's four edges (`WALL_edge_<side>`); a face under every edge of a floor where
 *    the ground beside it is higher than a step (so nobody walks under a raised floor or into a Platform's side), owned by the higher Brush
 *    (`WALL_<brush>_<side><n>`, merged along each line); on each Ramp's long sides a rail, or else a skirt stepped up the slope (each step
 *    no higher than `battle.levels.stepUp`, so nobody on the ramp is stopped by it and nobody beside it walks under); each Rail and Wall
 *    (`WALL_<brush>`; a polyline's legs `WALL_<brush>_<n>`, free Brushes Stage 1).
 *  - **Sharp corners** (free Brushes, Stage 0's measure): two Walls a body can stand between that meet, or come within a body's width of
 *    each other, at under 90° are refused (`sharpCorners`): one pass of push-out does not hold a body there.
 *  - **Enclosures**: each lays its floor at its level and its roof (a walkable floor, the floor under it kept, tagged `roof`: Soldiers need
 *    never reach it, a Player's Jump gets onto it) at the next level up, and stands
 *    a Wall on each side from under its floor to its roof, with a doorway (open `DOOR_HEIGHT` over its floor, a lintel above) centred where
 *    its `doors` name one. The Walls are stood line by line, so where Enclosures meet edge to edge one Wall stands (the earlier Brush's,
 *    as high as the higher roof) and a doorway in either opens through it (`WALL_<brush>_<side>d<n>`).
 *    Where the sides of two Enclosures of one `group` face each other on a stretch neither stands (free Brushes, Stage 11c): convex pieces
 *    edge to edge are one room, and a body in any of them is inside it.
 *  - **Blocks** (a Block stands on one floor, with nothing over it, unless it stands in an Enclosure to its ceiling: see Paint), Objectives, Bases, the settings and the Lobby's card carry straight through.
 *
 * A mirrored source (`mirror: true`, `mirror.ts`) compiles so that its map can be its own half turn (ADR 0022): each Brush's
 * cells are merged in a way the half turn keeps (each row's runs, then runs alike in the rows above them), and its Objectives and Blocks
 * are listed in their mirrored order (`mirrorOrder`), so that k and n - 1 - k are twins. A source without `mirror` compiles as before.
 *
 * Pure and deterministic: no trig, no `Math.random`, every tie broken by Brush order then row-major cell order, so the same source always
 * compiles to the same bytes, and every id comes from a Brush id, so a small edit gives a small diff.
 */
import * as DMath from '../detMath';
import { LOBBY_KEYS, parseBattleMap, STEP_RISE, type ArenaGeometry, type ArenaPoint, type BattleMapTuning, type BattleTuning, type WalkSurface, type WallBlock, type WallSegment } from '../tuning';
import { TuningDataError } from '../tuning/validate';
import { blockWalls } from '../sim/battlefield';
import { surfaceHeight, surfacesAt } from '../sim/ground';
import { walkCheck, type WalkReach } from '../sim/levels';
import { ceilingRoom, DOOR_HEIGHT, enclosureEdges, enclosureTop, inRoom, isFree, isFreeRamp, rampHeight, rampSlices, sliceParallel, RAIL, segmentCorners, SIDES, withOutline, type Brush, type EnclosureBrush, type GroundPoint, type MapSource, type PlatformBrush, type RectRamp, type Rect, type Side } from './source';
import { brushesTwin, inMirrorOrder } from './mirror';
import { area2, inside, intersect, subtractRadial } from './pieces';
import { LINK_EDGE, mergeVectorFaces, piecePoints, platformSolid, rectPoly, vectorPass, type Leg, type Piece, type VectorFace } from './vector';

/** Something the compiler noticed that the game accepts but the author likely did not mean. */
export interface CompileWarning {
  readonly message: string;
  /** The Brush it concerns, when one does. */
  readonly brush?: string;
}

/** The source cannot compile to a map the game accepts: `brushes` are the ids of the Brushes the error concerns (none when it is a marker or a setting). */
export class MapCompileError extends Error {
  override name = 'MapCompileError';
  constructor(
    message: string,
    readonly brushes: readonly string[] = [],
  ) {
    super(message);
  }
}

export interface CompiledMap {
  readonly map: BattleMapTuning;
  readonly warnings: readonly CompileWarning[];
}

/**
 * A compiled map before the walk check (`compileDraft`): the map `parseBattleMap` accepts, which Brush each of its Walk Surfaces, Walls
 * and Blocks comes from (`''` for the field's edge Walls), and the Arena the Simulation stands Soldiers on (its Walls and its Blocks' Walls,
 * as a Battlefield builds it). The Map Editor's checks (`checks.ts`) read it even where Soldiers cannot walk the whole map.
 */
export interface DraftMap extends CompiledMap {
  readonly surfaceBrush: readonly string[];
  readonly wallBrush: readonly string[];
  readonly blockBrush: readonly string[];
  readonly arena: ArenaGeometry;
}

/** Heights this close (m) are equal. */
const EPS = 1e-9;
/** A face Wall starts this far (m) under the floor it rises from, as the generators' do. */
const BELOW = 1;
/** The field's edge Walls rise this far (m) over the highest floor. */
const EDGE_OVER = 4;
/** Where the Simulation's Walls round a Block start (`blockWalls`). */
const BLOCK_BOTTOM = -1;
/** The most levels a source may have (a cell's levels are a bit mask). */
const MAX_LEVELS = 31;

/** A step across a cell's side: east, north, west, south as (di, dj), and the side of the cell it leaves by. */
const DIRS: readonly { readonly di: number; readonly dj: number; readonly side: Side }[] = [
  { di: 1, dj: 0, side: 'e' },
  { di: 0, dj: 1, side: 'n' },
  { di: -1, dj: 0, side: 'w' },
  { di: 0, dj: -1, side: 's' },
];
const OPPOSITE: Readonly<Record<Side, Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };
const SIDE_ORDER: Readonly<Record<Side, number>> = { n: 0, e: 1, s: 2, w: 3 };

/** A Brush's rectangle in cells: i from i0 to i1 - 1 (x), j from j0 to j1 - 1 (z). */
interface CellRect {
  readonly i0: number;
  readonly j0: number;
  readonly i1: number;
  readonly j1: number;
}

/** A face Wall along one cell side, before merging: on the line `axis` = `line` (in cells), from `a` to `b` (cells) along it. */
interface FacePiece {
  readonly owner: number;
  readonly side: Side;
  readonly axis: 'x' | 'z';
  readonly line: number;
  readonly a: number;
  readonly b: number;
  readonly bottom: number;
  readonly top: number;
}

/** The heights a Brush lays its floors at, for the kinds that lay one (an Enclosure two: its floor and its roof). */
function floorLevels(b: Brush, levels: readonly number[]): number[] {
  if (b.kind === 'floor' || b.kind === 'deck' || b.kind === 'hazard') return [b.y];
  if (b.kind === 'platform') return [b.top];
  if (b.kind === 'enclosure') {
    const top = enclosureTop(b, levels);
    return top === null ? [b.y] : [b.y, top];
  }
  return [];
}

const overlaps = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

/** The ramp's slope axis, and whether its height rises along that axis (toward + x or + z). */
const slopeOf = (r: RectRamp): { axis: 'x' | 'z'; rising: boolean } => ({ axis: r.up === 'e' || r.up === 'w' ? 'x' : 'z', rising: r.up === 'e' || r.up === 'n' });

/** A ramp's height at a corner of its rectangle (exactly `lo` or `hi`: no division). */
function rampCorner(r: RectRamp, x: number, z: number): number {
  const { axis, rising } = slopeOf(r);
  const atHigh = axis === 'x' ? (rising ? x === r.rect.x1 : x === r.rect.x0) : rising ? z === r.rect.z1 : z === r.rect.z0;
  return atHigh ? r.hi : r.lo;
}

/**
 * Compile `source` into a Battle map for `battle` (its field, army layout and walk rule). Throws MapCompileError naming the Brushes
 * concerned when the source is inconsistent or the game would refuse the map (`parseBattleMap`, `walkCheck`).
 */
export function compileMap(source: MapSource, battle: Pick<BattleTuning, 'field' | 'deploy' | 'squad' | 'levels'>): CompiledMap {
  const draft = compileDraft(source, battle);
  walkChecked(draft, battle);
  return { map: draft.map, warnings: draft.warnings };
}

/**
 * Throws MapCompileError, naming the Brush of the Walk Surface it names, where `walkCheck` refuses the draft: Soldiers cannot walk (and
 * drop) between all of its Walk Surfaces. Pass the draft's `walkReach` when it is already worked out.
 */
export function walkChecked(draft: DraftMap, battle: Pick<BattleTuning, 'levels'>, reach?: WalkReach): void {
  const unjoined = walkCheck(draft.arena, battle.levels, reach);
  if (!unjoined) return;
  // walkCheck names the Walk Surface that cannot be reached (or cannot get back) first.
  const lost = /Walk Surface (\S+)/.exec(unjoined)?.[1];
  const k = draft.map.walk.findIndex((w) => w.id === lost);
  throw new MapCompileError(`Soldiers cannot walk the whole map: ${unjoined}`, k >= 0 ? [draft.surfaceBrush[k]!] : []);
}

/** Whether cell (i, j) lies in `c`. */
const withinCells = (c: CellRect, i: number, j: number) => i >= c.i0 && i < c.i1 && j >= c.j0 && j < c.j1;

/** A run of a Brush's cells at level `l`, merged into a rectangle: i from i0 to i1 - 1, j from j0 to j1 - 1. */
type LevelRect = { l: number; i0: number; j0: number; i1: number; j1: number };

/** The source's fine grid (N by N cells) and the lookups every phase of `compileDraft` shares. */
interface Grid {
  readonly brushes: readonly Brush[];
  readonly levels: readonly number[];
  readonly N: number;
  readonly stepUp: number;
  /** A body's height (`battle.levels.height`). */
  readonly height: number;
  /** The index of each level's height in `levels`. */
  readonly levelOf: ReadonlyMap<number, number>;
  readonly cellsOf: (r: Rect) => CellRect;
  readonly xAt: (i: number) => number;
  readonly zAt: (j: number) => number;
}

/**
 * The painted grid. `own[l][c]` is 1 + the Brush whose floor stands at level l in cell c (0: none); `ramp[c]` the Ramp over cell c (-1: none);
 * `block[c]` 1 where a Block stands; `present[c]` cell c's levels as a bit mask. `each` visits each cell of a Brush's rect but those a later Hole
 * takes away from its floor at `y` (every cell when no `y`).
 */
interface Painted {
  readonly own: Int32Array[];
  readonly ramp: Int32Array;
  readonly block: Uint8Array;
  readonly present: Int32Array;
  readonly each: (r: Rect, k: number, f: (c: number) => void, y?: number) => void;
}

/** The face pieces stood so far, the Brushes with an open edge over nothing, and the look across a cell's side the Ramps' long sides share. */
interface Faces {
  readonly pieces: FacePiece[];
  readonly overNothing: Set<number>;
  /** The floors of cell n as seen from cell c across n's side `side`, into `out` as [height, owner]; false when that side is a Ramp's long side. */
  readonly across: (c: number, n: number, side: Side, out: [number, number][]) => boolean;
  readonly seen: [number, number][];
}

/**
 * `compileMap` short of the walk check: the map `parseBattleMap` accepts, with the Brush of each of its parts. Throws MapCompileError
 * where the source is inconsistent or `parseBattleMap` refuses the map. Each phase is a function below, run in this order: it decides
 * which error is thrown first and the warnings' order.
 */
export function compileDraft(source: MapSource, battle: Pick<BattleTuning, 'field' | 'deploy' | 'squad' | 'levels'>): DraftMap {
  const warnings: CompileWarning[] = [];
  const { levels } = source;
  const brushes = vectorNeeded(source.brushes) ? freePlatforms(source.brushes) : source.brushes;
  const step = source.grid.step;
  const half = source.size / 2;
  if (source.size !== battle.field.size) throw new MapCompileError(`the map is ${source.size} m a side, but a Battle's field is ${battle.field.size} m`);
  if (levels.length > MAX_LEVELS) throw new MapCompileError(`a map has at most ${MAX_LEVELS} levels, this one ${levels.length}`);
  const g: Grid = {
    brushes,
    levels,
    N: Math.round(source.size / step),
    stepUp: battle.levels.stepUp,
    height: battle.levels.height,
    levelOf: new Map(levels.map((y, l) => [y, l])),
    cellsOf: (r: Rect): CellRect => ({ i0: Math.round((r.x0 + half) / step), j0: Math.round((r.z0 + half) / step), i1: Math.round((r.x1 + half) / step), j1: Math.round((r.z1 + half) / step) }),
    xAt: (i: number) => i * step - half,
    zAt: (j: number) => j * step - half,
  };
  checkBrushes(brushes, levels);
  const masks = holeMasks(g, warnings);
  const p = paint(g, masks);
  checkRampsClear(g, p);
  const rects = levelRects(g, p.own, !!source.mirror);
  const { walk, surfaceBrush, rampWalls, faceWalls, overNothing } = vectorNeeded(brushes) ? vectorFloors(g, p, rects, !!source.mirror, warnings) : rasterFloors(g, p, rects, warnings);
  const enclosureWalls = standEnclosures(brushes, levels, g.stepUp, warnings);
  for (const k of [...overNothing].sort((a, b) => a - b)) warnings.push({ message: `${brushes[k - 1]!.id} has an open edge over nothing: a body that walks off it falls out of the map (lay a Hazard or a floor under it)`, brush: brushes[k - 1]!.id });

  if (walk.length === 0) throw new MapCompileError('the map has no floor: lay a Floor over the field');
  const { walls, wallBrush, blocks, blockBrush, objectives } = listWalls(g, source, half, walk, [faceWalls, rampWalls, enclosureWalls]);
  const draft = {
    name: source.name,
    walk,
    walls,
    blocks,
    objectives: objectives.map(({ twin: _twin, ...o }) => o),
    bases: source.bases,
    front: source.front,
    armySize: source.armySize,
    ...(source.shortcuts ? { shortcuts: true } : {}),
    ...(source.ticketsPerSoldier === undefined ? {} : { ticketsPerSoldier: source.ticketsPerSoldier }),
    ...(source.lobby === undefined ? {} : { lobby: source.lobby }),
  };
  // The game's own checks: what it would refuse, refused here, against the Brush it concerns.
  let map: BattleMapTuning;
  try {
    map = parseBattleMap(draft, `map ${source.name}`, battle);
  } catch (e) {
    if (!(e instanceof TuningDataError)) throw e;
    const of = (re: RegExp, ids: readonly string[]) => {
      const hit = re.exec(e.message);
      return hit ? ids[Number(hit[1])] : undefined;
    };
    const brush = of(/walk\[(\d+)\]/, surfaceBrush) ?? of(/walls\[(\d+)\]/, wallBrush) ?? of(/blocks\[(\d+)\]/, blockBrush);
    throw new MapCompileError(`the game refuses the map: ${e.message}`, brush ? [brush] : []);
  }
  const arena: ArenaGeometry = { name: `battle:${map.name}`, walk: map.walk, walls: [...map.walls, ...map.blocks.flatMap(blockWalls)], spawns: [], jumpLinks: map.shortcuts ? 'shortcuts' : false };
  sharpCorners(arena, [...wallBrush, ...map.blocks.flatMap((b, k) => blockWalls(b).map(() => blockBrush[k]!))], battle.levels);
  return { map, warnings, surfaceBrush, wallBrush, blockBrush, arena };
}

/**
 * Free Brushes, Stage 3: `brushes` with every rect Platform that a later free Hole at its top takes a part of made free (its outline its
 * rect's corners), so the vector pass alone brings the ground back under that Hole (`platformSolid`), as `paint`'s hole masks do for a
 * rect Hole. Only a source the vector pass compiles has a free Hole.
 */
function freePlatforms(brushes: readonly Brush[]): readonly Brush[] {
  return brushes.map((b, k) => {
    if (b.kind !== 'platform' || isFree(b)) return b;
    const foot = rectPoly(b.rect);
    const holed = brushes.some((h, m) => m > k && h.kind === 'hole' && isFree(h) && h.y === b.top && !!intersect(h.outline, foot));
    return holed ? withOutline(b, foot) : b;
  });
}


/** Whether a Wall or Rail is free: a polyline, or a segment off the axes. */
const freeSegment = (b: Brush): boolean => (b.kind === 'wall' || b.kind === 'rail') && (b.via !== undefined || (b.a.x !== b.b.x && b.a.z !== b.b.z));

/**
 * Whether the source needs the vector pass (free Brushes, Stage 2): a Brush with an outline, a free Ramp (Stage 4), a free Wall or Rail, or a room of several pieces
 * (Stage 11c, a `group`). A source with none compiles as it always has, to the same bytes.
 */
export const vectorNeeded = (brushes: readonly Brush[]): boolean => brushes.some((b) => isFree(b) || isFreeRamp(b) || freeSegment(b) || (b.kind === 'enclosure' && b.group !== undefined));

/** The floors and their faces by the raster, as every source without a free Brush compiles: its Walk Surfaces, the Ramps' sides and the floors' faces. */
function rasterFloors(g: Grid, p: Painted, rects: readonly LevelRect[][], warnings: CompileWarning[]) {
  const { walk, surfaceBrush } = walkSurfaces(g, rects, null, warnings);
  const faces = floorFaces(g, p);
  const rampWalls = rampSides(g, p, faces.pieces, (i, j, ni, nj, side, out) => faces.across(j * g.N + i, nj * g.N + ni, OPPOSITE[side], out));
  return { walk, surfaceBrush, rampWalls, faceWalls: mergeFaces(g, faces.pieces), overNothing: faces.overNothing };
}

/**
 * The floors and their faces by the vector pass (`vector.ts`): its Walk Surfaces, the Ramps' sides read against its pieces, and every face
 * (the pass's and the Ramps') merged along its line.
 */
function vectorFloors(g: Grid, p: Painted, rects: readonly LevelRect[][], mirror: boolean, warnings: CompileWarning[]) {
  const { brushes, levels, xAt, zAt } = g;
  // A mirrored source whose twins are all each other's half turns: each Brush's twin's index (else the pieces are cut as they come).
  const index = new Map(brushes.map((b, k) => [b.id, k]));
  const twins = mirror ? brushes.map((b) => (b.twin === undefined ? undefined : index.get(b.twin))) : [];
  const mirrored = mirror && twins.every((t, k) => t !== undefined && brushesTwin(brushes[k]!, brushes[t]!)) ? (twins as number[]) : undefined;
  const legs: Leg[] = brushes.flatMap((b) => {
    if (b.kind !== 'wall' && b.kind !== 'rail') return [];
    const [bottom, top] = b.kind === 'rail' ? [b.y, b.y + b.height] : [b.bottom, b.top];
    const c = segmentCorners(b);
    return c.slice(1).map((q, n) => ({ a: c[n]!, b: q, bottom, top }));
  });
  const v = vectorPass(
    {
      brushes,
      levels,
      stepUp: g.stepUp,
      height: g.height,
      half: (g.N * (xAt(1) - xAt(0))) / 2,
      below: BELOW,
      rects: rects.map((rs) => rs.map((r) => ({ l: r.l, rect: { x0: xAt(r.i0), z0: zAt(r.j0), x1: xAt(r.i1), z1: zAt(r.j1) } }))),
      legs,
      floorLevels: (b) => floorLevels(b, levels),
      ...(mirrored ? { twinOf: mirrored } : {}),
      refuse: (message, ids) => {
        throw new MapCompileError(message, ids);
      },
    },
    warnings,
  );
  const { walk, surfaceBrush } = walkSurfaces(g, rects, v.byBrush, warnings);
  // A Ramp's long side reads the floors just beyond the middle of each cell's side.
  const step = xAt(1) - xAt(0);
  const cellPieces: FacePiece[] = [];
  const rampWalls = rampSides(g, p, cellPieces, (i, j, ni, nj, _side, out) => v.floorsAt(xAt(i) + step / 2 + (ni - i) * (step / 2 + 1e-3), zAt(j) + step / 2 + (nj - j) * (step / 2 + 1e-3), out));
  v.skirts.forEach((ws, k) => rampWalls[k]!.push(...ws));
  const faces: VectorFace[] = [
    ...v.faces,
    ...cellPieces.map((f) => {
      const [a, b] = f.axis === 'x' ? [{ x: xAt(f.line), z: zAt(f.a) }, { x: xAt(f.line), z: zAt(f.b) }] : [{ x: xAt(f.a), z: zAt(f.line) }, { x: xAt(f.b), z: zAt(f.line) }];
      return { owner: f.owner, side: f.side, a, b, bottom: f.bottom, top: f.top };
    }),
  ];
  const faceWalls: WallSegment[][] = brushes.map(() => []);
  for (const f of mergeVectorFaces(brushes, faces)) faceWalls[f.owner]!.push({ id: f.id, a: f.a, b: f.b, bottom: f.bottom, top: f.top });
  return { walk, surfaceBrush, rampWalls, faceWalls, overNothing: v.overNothing };
}

/** How near (m) two Walls may come at under 90° without touching: a body's width (2 × `fighter.radius`), which wedges between them. */
export const SHARP_GAP = 0.7;
/** How far (m) into a wedge, from where its two Walls meet, the sharp-corner rule looks for floor. */
const WEDGE_PROBE = 0.25;

/**
 * The sharp-corner rule (docs/plans/free-brushes.md, Stage 0: one pass of `pushOutOfWalls` holds a body at 90° and lets it sink, then
 * through, under it). Two Walls of `arena` (`owner`: the Brush of each) whose heights overlap, at least one of them off the axes, are
 * refused where they touch at under 90° (an end on the other, two ends together, or crossing), or come within `SHARP_GAP` of each other
 * at under 90° without touching, and a body can stand in the wedge: the point `WEDGE_PROBE` in along its bisector (or halfway across the
 * gap) lies over a Walk Surface both Walls stand over within a body's height (as push-out reads a Wall). A wedge filled by a Platform or a
 * Block has no such floor, and passes; so does a gap another Wall closes (free Brushes, Stage 8: two faces of a small convex solid with one between them). Two Walls on
 * the axes never meet at under 90°, so a map with no slanted Wall is not looked at.
 * Only `+ − × ÷` and comparisons: no trig.
 */
function sharpCorners(arena: ArenaGeometry, owner: readonly string[], levels: Pick<BattleTuning['levels'], 'stepUp' | 'height'>): void {
  const walls = arena.walls;
  const slanted = (w: WallSegment) => Math.abs(w.a.x - w.b.x) > EPS && Math.abs(w.a.z - w.b.z) > EPS;
  const near = (p: GroundPoint, q: GroundPoint) => Math.abs(p.x - q.x) < 1e-7 && Math.abs(p.z - q.z) < 1e-7;
  /** Whether a body can stand at (x, z) between both Walls' heights, with none of `closers` (Walls through that spot) over it there. */
  const standable = (x: number, z: number, w: WallSegment, o: WallSegment, closers: readonly WallSegment[] = []) =>
    surfacesAt(arena, x, z).some((i) => {
      const y = surfaceHeight(arena, i, x, z);
      const over = (s: WallSegment) => s.bottom < y + levels.height && s.top > y + levels.stepUp;
      return over(w) && over(o) && !closers.some(over);
    });
  const refuse = (m: number, n: number, at: { x: number; z: number }, how: string) => {
    // In the order the map lists them (so in paint order).
    const [i, j] = m < n ? [m, n] : [n, m];
    const [p, q] = [owner[i] ?? '', owner[j] ?? ''];
    const ids = [...new Set([p, q].filter((v) => v !== ''))];
    const where = `(${+at.x.toFixed(2)}, ${+at.z.toFixed(2)})`;
    throw new MapCompileError(`Walls ${walls[i]!.id} and ${walls[j]!.id} ${how} at under 90° at ${where}: a body is pushed through a corner that sharp (open it to 90° or more, or fill it with a Platform or Block)`, ids);
  };
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]!;
    if (!slanted(w)) continue;
    const [wx0, wx1, wz0, wz1] = [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x), Math.min(w.a.z, w.b.z), Math.max(w.a.z, w.b.z)];
    for (let j = 0; j < walls.length; j++) {
      const o = walls[j]!;
      // Each pair once: a slanted Wall with every Wall on the axes, and with each slanted Wall after it.
      if (j === i || (slanted(o) && j < i)) continue;
      if (!(w.bottom < o.top && o.bottom < w.top)) continue;
      if (Math.max(o.a.x, o.b.x) < wx0 - SHARP_GAP || Math.min(o.a.x, o.b.x) > wx1 + SHARP_GAP || Math.max(o.a.z, o.b.z) < wz0 - SHARP_GAP || Math.min(o.a.z, o.b.z) > wz1 + SHARP_GAP) continue;
      const meet = crossing(w, o);
      if (meet) {
        // Each wedge the two make at the point they meet: one way along each Wall from it (where it runs on that way).
        const ways = (s: WallSegment) => [s.a, s.b].filter((e) => !near(e, meet)).map((e) => ({ x: e.x - meet.x, z: e.z - meet.z }));
        for (const u of ways(w))
          for (const v of ways(o)) {
            const dot = u.x * v.x + u.z * v.z;
            const cross = u.x * v.z - u.z * v.x;
            if (dot <= EPS || Math.abs(cross) <= EPS) continue;
            // In along the bisector (the two unit directions summed).
            const [lu, lv] = [DMath.hypot(u.x, u.z), DMath.hypot(v.x, v.z)];
            const bx = u.x / lu + v.x / lv;
            const bz = u.z / lu + v.z / lv;
            const lb = DMath.hypot(bx, bz);
            const probe = { x: meet.x + (bx / lb) * WEDGE_PROBE, z: meet.z + (bz / lb) * WEDGE_PROBE };
            if (standable(probe.x, probe.z, w, o)) refuse(i, j, meet, 'meet');
          }
        continue;
      }
      // Apart: within a body's width, their lines neither parallel nor square.
      const u = { x: w.b.x - w.a.x, z: w.b.z - w.a.z };
      const v = { x: o.b.x - o.a.x, z: o.b.z - o.a.z };
      if (Math.abs(u.x * v.z - u.z * v.x) <= EPS || Math.abs(u.x * v.x + u.z * v.z) <= EPS) continue;
      const gap = closest(w, o);
      if (gap.d >= SHARP_GAP) continue;
      const mid = { x: (gap.p.x + gap.q.x) / 2, z: (gap.p.z + gap.q.z) / 2 };
      // Free Brushes, Stage 8: a gap another Wall closes holds no body: one that crosses the gap's span inside its ends (a Wall that only meets an end, as the next leg
      // of a polyline, closes nothing), or runs along it (a convex solid's face between two of its others), and stands over the floor there as both do.
      const span: WallSegment = { ...w, a: gap.p, b: gap.q };
      const closers = walls.filter((k, n) => {
        if (n === i || n === j) return false;
        if (onSegment(mid, k)) return true;
        const c = crossing(span, k);
        return c !== null && !near(c, gap.p) && !near(c, gap.q);
      });
      if (standable(mid.x, mid.z, w, o, closers)) refuse(i, j, mid, `come within ${SHARP_GAP} m`);
    }
  }
}

/** Whether point `m` lies on segment `s`, seen from above (within a micrometre). */
function onSegment(m: GroundPoint, s: WallSegment): boolean {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((m.x - s.a.x) * dx + (m.z - s.a.z) * dz) / len2));
  const [px, pz] = [s.a.x + dx * t - m.x, s.a.z + dz * t - m.z];
  return px * px + pz * pz < 1e-12;
}

/** Where segments `w` and `o` meet, seen from above (any point both hold; for two on one line, none: they make no wedge), or null. */
function crossing(w: WallSegment, o: WallSegment): GroundPoint | null {
  const rx = w.b.x - w.a.x;
  const rz = w.b.z - w.a.z;
  const sx = o.b.x - o.a.x;
  const sz = o.b.z - o.a.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) <= EPS) return null;
  const qx = o.a.x - w.a.x;
  const qz = o.a.z - w.a.z;
  const t = (qx * sz - qz * sx) / den;
  const s = (qx * rz - qz * rx) / den;
  const slack = 1e-9;
  if (t < -slack || t > 1 + slack || s < -slack || s > 1 + slack) return null;
  // An end exactly where it lies, so the ways out of it are measured from the corner itself.
  for (const e of [w.a, w.b, o.a, o.b]) if (Math.abs(e.x - (w.a.x + rx * t)) < 1e-7 && Math.abs(e.z - (w.a.z + rz * t)) < 1e-7) return { x: e.x, z: e.z };
  return { x: w.a.x + rx * t, z: w.a.z + rz * t };
}

/** The nearest points of two segments that do not meet (one of them an end of one), and how far apart they are. */
function closest(w: WallSegment, o: WallSegment): { p: GroundPoint; q: GroundPoint; d: number } {
  const onto = (e: GroundPoint, s: WallSegment): GroundPoint => {
    const dx = s.b.x - s.a.x;
    const dz = s.b.z - s.a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((e.x - s.a.x) * dx + (e.z - s.a.z) * dz) / len2));
    return { x: s.a.x + dx * t, z: s.a.z + dz * t };
  };
  let best = { p: w.a, q: onto(w.a, o), d: Infinity };
  for (const [e, s, mine] of [[w.a, o, true], [w.b, o, true], [o.a, w, false], [o.b, w, false]] as const) {
    const f = onto(e, s);
    const d = DMath.hypot(e.x - f.x, e.z - f.z);
    if (d < best.d) best = mine ? { p: e, q: f, d } : { p: f, q: e, d };
  }
  return best;
}

/** Rectangles that must not overlap, and an Enclosure needs a level above its floor for its ceiling. */
function checkBrushes(brushes: readonly Brush[], levels: readonly number[]): void {
  // Shapes that must not overlap: a Ramp with any other Ramp, a Block with any Ramp, a Platform with a Ramp that does not stand on it. A free
  // Ramp by its slices, a free Platform by its outline (Stages 3 and 4), not their bounds.
  const shapesOf = (b: Brush): GroundPoint[][] => (isFreeRamp(b) ? rampSlices(b) : isFree(b) ? [[...b.outline]] : [rectPoly((b as { rect: Rect }).rect)]);
  brushes.forEach((r, k) => {
    if (r.kind !== 'ramp') return;
    brushes.forEach((b, m) => {
      if (m === k || !('rect' in b) || !overlaps(r.rect, b.rect)) return;
      if (!shapesOf(r).some((p) => shapesOf(b).some((q) => !!intersect(p, q)))) return;
      if (b.kind === 'ramp' && m < k) throw new MapCompileError(`Ramps ${b.id} and ${r.id} overlap`, [b.id, r.id]);
      if (b.kind === 'block') throw new MapCompileError(`Block ${b.id} overlaps Ramp ${r.id}`, [b.id, r.id]);
      if (b.kind === 'platform' && b.top > r.lo + EPS) throw new MapCompileError(`Platform ${b.id} (top ${b.top}) stands through Ramp ${r.id} (from ${r.lo})`, [b.id, r.id]);
    });
  });

  brushes.forEach((b) => {
    if (b.kind === 'enclosure' && enclosureTop(b, levels) === null) throw new MapCompileError(`Enclosure ${b.id}'s ceiling is the level above its floor (${b.y}), but there is none: add a level above it`, [b.id]);
  });
  // A room's pieces (a group: Stage 11c) are one room: one floor and one ceiling.
  const first = new Map<string, EnclosureBrush>();
  brushes.forEach((b) => {
    if (b.kind !== 'enclosure' || b.group === undefined) return;
    const o = first.get(b.group);
    if (!o) first.set(b.group, b);
    else if (o.y !== b.y || enclosureTop(o, levels) !== enclosureTop(b, levels))
      throw new MapCompileError(`Enclosures ${o.id} and ${b.id} are pieces of one room (group ${b.group}) but their floors or ceilings differ`, [o.id, b.id]);
  });
}

/**
 * What later Holes take away from each Brush that lays a floor: its cells (rect-local, 1 = taken) where a Hole at its level comes after it,
 * by `<brush>:<level>`. Warns of a Hole that takes nothing away.
 */
function holeMasks(g: Grid, warnings: CompileWarning[]): Map<string, Uint8Array> {
  const { brushes, levels, cellsOf } = g;
  const masks = new Map<string, Uint8Array>();
  brushes.forEach((b, k) => {
    // A free Brush is not painted: the vector pass cuts it and its Holes (`vector.ts`).
    if (!('rect' in b) || isFree(b)) return;
    for (const y of floorLevels(b, levels)) {
      const cr = cellsOf(b.rect);
      const w = cr.i1 - cr.i0;
      for (let h = k + 1; h < brushes.length; h++) {
        const hole = brushes[h]!;
        if (hole.kind !== 'hole' || isFree(hole) || hole.y !== y || !overlaps(hole.rect, b.rect)) continue;
        let mask = masks.get(`${k}:${y}`);
        if (!mask) masks.set(`${k}:${y}`, (mask = new Uint8Array(w * (cr.j1 - cr.j0))));
        const hr = cellsOf(hole.rect);
        for (let j = Math.max(cr.j0, hr.j0); j < Math.min(cr.j1, hr.j1); j++) for (let i = Math.max(cr.i0, hr.i0); i < Math.min(cr.i1, hr.i1); i++) mask[(j - cr.j0) * w + (i - cr.i0)] = 1;
      }
    }
  });
  brushes.forEach((hole, h) => {
    if (hole.kind !== 'hole' || isFree(hole)) return;
    if (!brushes.some((b, k) => k < h && floorLevels(b, levels).includes(hole.y) && 'rect' in b && (isFree(b) ? !!intersect(b.outline, rectPoly(hole.rect)) : overlaps(b.rect, hole.rect))))
      warnings.push({ message: `Hole ${hole.id} takes nothing away: no Brush before it lays floor at ${hole.y} under it`, brush: hole.id });
  });
  return masks;
}

/**
 * Paint: each Brush in order lays its floors; then the Ramps' wedges and the Blocks, solid whatever order they come in, cut out the floors
 * under them. Throws where a Block stands where it may not.
 */
function paint(g: Grid, masks: ReadonlyMap<string, Uint8Array>): Painted {
  const { brushes, levels, N, stepUp, height, levelOf, cellsOf } = g;
  const own = levels.map(() => new Int32Array(N * N));
  const ramp = new Int32Array(N * N).fill(-1);
  /** Each cell of `r` for Brush k, but those a later Hole takes away from its floor at `y` (every cell when no `y`). */
  const each = (r: Rect, k: number, f: (c: number) => void, y?: number) => {
    const cr = cellsOf(r);
    const mask = y === undefined ? undefined : masks.get(`${k}:${y}`);
    const w = cr.i1 - cr.i0;
    for (let j = cr.j0; j < cr.j1; j++)
      for (let i = cr.i0; i < cr.i1; i++) if (!mask || !mask[(j - cr.j0) * w + (i - cr.i0)]) f(j * N + i);
  };
  const cutBelow = (c: number, top: number, from = -Infinity) => {
    for (let l = 0; l < levels.length; l++) if (levels[l]! < top - EPS && levels[l]! >= from - EPS) own[l]![c] = 0;
  };
  brushes.forEach((b, k) => {
    switch (b.kind) {
      case 'floor':
      case 'deck':
      case 'hazard': {
        if (isFree(b)) break;
        const l = levelOf.get(b.y)!;
        each(b.rect, k, (c) => (own[l]![c] = k + 1), b.y);
        break;
      }
      case 'platform': {
        if (isFree(b)) break;
        const l = levelOf.get(b.top)!;
        each(
          b.rect,
          k,
          (c) => {
            cutBelow(c, b.top);
            own[l]![c] = k + 1;
          },
          b.top,
        );
        break;
      }
      case 'enclosure':
        if (isFree(b)) break;
        // Its floor, then its roof as a Deck lays one (the floor under it stays: that is the room).
        for (const y of floorLevels(b, levels)) {
          const l = levelOf.get(y)!;
          each(b.rect, k, (c) => (own[l]![c] = k + 1), y);
        }
        break;
      default:
        break;
    }
  });
  const deadlyOwner = (o: number) => brushes[o - 1]!.kind === 'hazard';
  // Free Platforms (Stage 3), not painted: each one's solid (`platformSolid`), and whether one after Brush o - 1 takes away its floor at
  // level l in cell c (read at the cell's middle), as the vector pass will.
  const solids = brushes.map((f, q) => (f.kind === 'platform' && isFree(f) ? platformSolid(brushes, q) : null));
  const anyFree = solids.some((ps) => ps !== null);
  const gone = (c: number, l: number, o: number): boolean => {
    if (!anyFree) return false;
    const at = { x: g.xAt(c % N) + (g.xAt(1) - g.xAt(0)) / 2, z: g.zAt(Math.floor(c / N)) + (g.zAt(1) - g.zAt(0)) / 2 };
    return solids.some((ps, q) => !!ps && q > o - 1 && levels[l]! <= (brushes[q] as PlatformBrush).top + EPS && ps.some((p) => inside(p, at)));
  };
  // A Ramp's wedge and a Block are solid whatever order they come in: they cut out the floors under them after every Brush is painted.
  const block = new Uint8Array(N * N);
  brushes.forEach((b, k) => {
    // A free Ramp is not painted: the vector pass cuts its wedge (Stage 4).
    if (b.kind === 'ramp' && !isFreeRamp(b))
      each(b.rect, k, (c) => {
        cutBelow(c, b.hi, b.lo);
        ramp[c] = k;
      });
    if (b.kind !== 'block') return;
    // A Block in an Enclosure (a pillar or a solid notch of a Hall): the first Enclosure whose rect holds it and whose ceiling is its top. It stands on that
    // Enclosure's floor: the floors under it below its top (the abyss, the Enclosure's own floor) are cut and the Enclosure's roof over it is kept.
    const room = ceilingRoom(brushes, levels, b);
    // Otherwise a Block stands on one floor, and nothing stands over it or inside it (a Deck laid across it is refused, whatever the order).
    let lowest = room ? room.y : Infinity;
    if (!room)
      each(b.rect, k, (c) => {
        for (let l = 0; l < levels.length; l++) if (own[l]![c] && !gone(c, l, own[l]![c]!)) lowest = Math.min(lowest, levels[l]!);
      });
    // The free floors over it, not painted, read by their outlines (a free Platform by its solid; the vector pass cuts them by its rect),
    // less what a later Platform takes away at or under its top, as the vector pass does (an island's floor under a dais).
    const foot = rectPoly(b.rect);
    const over: { f: Brush; y: number }[] = brushes.flatMap((f, q) => (isFree(f) && f.kind !== 'hole' ? floorLevels(f, levels).filter((y) => liesOver(f, q, y)).map((y) => ({ f, y })) : []));
    function liesOver(f: Brush & { readonly outline: readonly GroundPoint[] }, q: number, floor: number): boolean {
      let under = (solids[q] ?? [f.outline]).map((p) => intersect(p, foot)).filter((p): p is GroundPoint[] => p !== null);
      brushes.forEach((o, m) => {
        if (m > q && o.kind === 'platform' && o.top >= floor - EPS) for (const s of platformSolid(brushes, m)) under = under.flatMap((p) => subtractRadial(p, s));
      });
      return under.some((p) => Math.abs(area2(p)) > 1e-6);
    }
    if (!room) for (const { y } of over) lowest = Math.min(lowest, y);
    for (const { f, y } of over) {
      if (room && y < room.y - EPS && f.kind !== 'hazard') throw new MapCompileError(`Block ${b.id} stands in Enclosure ${room.id} over ${f.id} (at ${y}): only deadly ground may lie under an Enclosure's floor beneath a Block (move the floor or the Block)`, [b.id, room.id, f.id]);
      if (y > lowest + EPS && (!room || y < b.top - EPS)) throw new MapCompileError(`Block ${b.id} stands under ${f.id} (at ${y}): nothing may stand over a Block (make it a Platform)`, [b.id, f.id]);
    }
    each(b.rect, k, (c) => {
      for (let l = 0; l < levels.length; l++) {
        const o = own[l]![c]! && !gone(c, l, own[l]![c]!) ? own[l]![c]! : 0;
        // Under the Enclosure's own floor only deadly ground (the abyss of a Delver Hall) may be cut: the Block's Walls would stand from BLOCK_BOTTOM through any other floor.
        if (room && o && levels[l]! < room.y - EPS && !deadlyOwner(o)) throw new MapCompileError(`Block ${b.id} stands in Enclosure ${room.id} over ${brushes[o - 1]!.id} (at ${levels[l]}): only deadly ground may lie under an Enclosure's floor beneath a Block (move the floor or the Block)`, [b.id, room.id, brushes[o - 1]!.id]);
        if (o && levels[l]! > lowest + EPS && (!room || levels[l]! < b.top - EPS)) throw new MapCompileError(`Block ${b.id} stands under ${brushes[o - 1]!.id} (at ${levels[l]}): nothing may stand over a Block (make it a Platform)`, [b.id, brushes[o - 1]!.id]);
      }
      cutBelow(c, room ? b.top : Infinity);
      block[c] = 1;
    });
    // The Simulation stands its Walls from BLOCK_BOTTOM to its top: they must stand across a body on that floor.
    if (lowest < Infinity && (lowest + height <= BLOCK_BOTTOM + EPS || b.top <= lowest + stepUp + EPS))
      throw new MapCompileError(`Block ${b.id} stands on floor at ${lowest}, but a Block's Walls stand from ${BLOCK_BOTTOM} to its top (${b.top}): make it a Platform`, [b.id]);
  });
  return { own, ramp, block, present: levelMasks(N, own), each };
}

/** Each cell's levels as a bit mask, for the quick test that a neighbour's floors are the same as a cell's. */
function levelMasks(N: number, own: readonly Int32Array[]): Int32Array {
  const present = new Int32Array(N * N);
  own.forEach((o, l) => {
    for (let c = 0; c < N * N; c++) if (o[c]) present[c]! |= 1 << l;
  });
  return present;
}

/** Nothing stands in a Ramp's way from its foot to a body's height over its top. */
function checkRampsClear(g: Grid, p: Painted): void {
  const { brushes, levels, height } = g;
  const { own, each } = p;
  brushes.forEach((b, k) => {
    if (b.kind !== 'ramp' || isFreeRamp(b)) return;
    each(b.rect, k, (c) => {
      for (let l = 0; l < levels.length; l++) {
        const o = own[l]![c]!;
        if (!o) continue;
        const y = levels[l]!;
        const other = brushes[o - 1]!;
        if (y >= b.lo - EPS && y <= b.hi + height + EPS) throw new MapCompileError(`${other.id} lays floor at ${y} in the way of Ramp ${b.id} (${b.lo} to ${b.hi})`, [b.id, other.id]);
      }
    });
  });
}

/** Per level, each Brush's cells merged into rectangles (each Brush's in order). */
function levelRects(g: Grid, own: readonly Int32Array[], mirror: boolean): LevelRect[][] {
  const { brushes, N } = g;
  const rects: LevelRect[][] = brushes.map(() => []);
  if (mirror) own.forEach((o, l) => mergeRuns(o, N, l, rects));
  else own.forEach((o, l) => {
    const used = new Uint8Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const c = j * N + i;
        const k = o[c]!;
        if (!k || used[c]) continue;
        let i1 = i + 1;
        while (i1 < N && o[j * N + i1] === k && !used[j * N + i1]) i1++;
        let j1 = j + 1;
        for (; j1 < N; j1++) {
          let full = true;
          for (let x = i; x < i1 && full; x++) full = o[j1 * N + x] === k && !used[j1 * N + x];
          if (!full) break;
        }
        for (let z = j; z < j1; z++) for (let x = i; x < i1; x++) used[z * N + x] = 1;
        rects[k - 1]!.push({ l, i0: i, j0: j, i1, j1 });
      }
  });
  return rects;
}

/**
 * Walk Surfaces: each Brush's rectangles (or, after the vector pass, its pieces: `pieces`), `WALK_<brush>_<n>`; each Ramp one sloped quad.
 * Warns of a Brush that lays no floor.
 */
function walkSurfaces(g: Grid, rects: readonly LevelRect[][], pieces: readonly Piece[][] | null, warnings: CompileWarning[]): { walk: WalkSurface[]; surfaceBrush: string[] } {
  const { brushes, levels, xAt, zAt } = g;
  const walk: WalkSurface[] = [];
  const surfaceBrush: string[] = [];
  brushes.forEach((b, k) => {
    if (isFreeRamp(b)) {
      // A free Ramp (Stage 4): each slice one quad where its head is parallel to its foot, else two triangles; `WALK_<ramp>_<n>`.
      let n = 0;
      rampSlices(b).forEach((q, i) => {
        const [y0, y1] = [rampHeight(b, i), rampHeight(b, i + 1)];
        const [p0, p1, p2, p3] = q.map((p, m) => ({ x: p.x, y: m < 2 ? y0 : y1, z: p.z })) as [ArenaPoint, ArenaPoint, ArenaPoint, ArenaPoint];
        for (const points of sliceParallel(b, i) ? [[p0, p1, p2, p3]] : [[p0, p1, p2], [p0, p2, p3]]) {
          walk.push({ id: `WALK_${b.id}_${n++}`, points, stairs: STEP_RISE });
          surfaceBrush.push(b.id);
        }
      });
      return;
    }
    if (b.kind === 'ramp') {
      const { x0, z0, x1, z1 } = b.rect;
      const corner = (x: number, z: number): ArenaPoint => ({ x, y: rampCorner(b, x, z), z });
      walk.push({ id: `WALK_${b.id}`, points: [corner(x0, z0), corner(x1, z0), corner(x1, z1), corner(x0, z1)], stairs: STEP_RISE });
      surfaceBrush.push(b.id);
      return;
    }
    if (floorLevels(b, levels).length === 0) return;
    const shapes: { l: number; points: ArenaPoint[] }[] = pieces
      ? pieces[k]!.map((p) => ({ l: p.l, points: piecePoints(p, levels[p.l]!) }))
      : rects[k]!.map((r) => {
          const y = levels[r.l]!;
          return {
            l: r.l,
            points: [
              { x: xAt(r.i0), y, z: zAt(r.j0) },
              { x: xAt(r.i1), y, z: zAt(r.j0) },
              { x: xAt(r.i1), y, z: zAt(r.j1) },
              { x: xAt(r.i0), y, z: zAt(r.j1) },
            ],
          };
        });
    // A free pillar (Stage 6) lays no floor: its room's roof stands over it.
    if (shapes.length === 0 && !(pieces && b.kind === 'platform' && isFree(b) && ceilingRoom(brushes, levels, b))) warnings.push({ message: `${b.id} lays no floor: every cell of it is painted over or taken away`, brush: b.id });
    shapes.forEach(({ l, points }, n) => {
      const y = levels[l]!;
      const id = `WALK_${b.id}_${n}`;
      // An Enclosure's roof: a floor Soldiers need never reach (a Player's Jump gets onto it).
      walk.push(b.kind === 'hazard' ? { id, points, [b.hazard]: true } : b.kind === 'enclosure' && y > b.y ? { id, points, roof: true } : { id, points });
      surfaceBrush.push(b.id);
    });
  });
  return { walk, surfaceBrush };
}

/**
 * Face Walls under the edges of floors, and at a Ramp's ends. The floors across a cell's side from it are the neighbour's levels, and a
 * Ramp's end if the side is one.
 */
function floorFaces(g: Grid, p: Painted): Faces {
  const { brushes, levels, N, stepUp, cellsOf } = g;
  const { own, ramp, block, present } = p;
  const deadlyOwner = (o: number) => brushes[o - 1]!.kind === 'hazard';
  const pieces: FacePiece[] = [];
  const overNothing = new Set<number>();
  const rampEnd = (r: RectRamp, side: Side): number | null => (side === r.up ? r.hi : side === OPPOSITE[r.up] ? r.lo : null);
  /** The floors of cell n as seen from cell c across n's side `side`, into `out` as [height, owner]; false when that side is a Ramp's long side. */
  const across = (c: number, n: number, side: Side, out: [number, number][]): boolean => {
    out.length = 0;
    const m = present[n]!;
    if (m) for (let l = 0; l < levels.length; l++) if (m & (1 << l)) out.push([levels[l]!, own[l]![n]!]);
    const r = ramp[n]!;
    if (r < 0 || ramp[c] === r) return true;
    const end = rampEnd(brushes[r] as RectRamp, side);
    if (end === null) return false;
    out.push([end, r + 1]);
    return true;
  };
  const seen: [number, number][] = [];
  /** The face (if any) on the side `dir` of cell (i, j) for a body on its floor at `y` owned by `from`. */
  const faceFrom = (i: number, j: number, y: number, from: number, dir: (typeof DIRS)[number]) => {
    const ni = i + dir.di;
    const nj = j + dir.dj;
    if (ni < 0 || nj < 0 || ni >= N || nj >= N) return;
    const side = OPPOSITE[dir.side];
    if (!across(j * N + i, nj * N + ni, side, seen)) return;
    let top = Infinity;
    let owner = 0;
    for (const [h, o] of seen) {
      if (Math.abs(h - y) <= stepUp + EPS) return;
      // An Enclosure's roof is no ledge to wall for a body inside its own rect: its own Walls stand to it, and a Deck under it (a gallery) has an open edge.
      // A body beside the Enclosure still meets its roof as a ledge, as before.
      const e = brushes[o - 1]!;
      const roof = e.kind === 'enclosure' && h > e.y && withinCells(cellsOf(e.rect), i, j);
      if (h > y && h < top && !roof) [top, owner] = [h, o];
    }
    if (seen.length === 0 && !block[nj * N + ni]) overNothing.add(from);
    if (owner === 0) return;
    const axis = dir.di !== 0 ? 'x' : 'z';
    const line = dir.di > 0 ? i + 1 : dir.di < 0 ? i : dir.dj > 0 ? j + 1 : j;
    const a = axis === 'x' ? j : i;
    pieces.push({ owner: owner - 1, side, axis, line, a, b: a + 1, bottom: y - BELOW, top });
  };
  own.forEach((o, l) => {
    const y = levels[l]!;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const c = j * N + i;
        const k = o[c]!;
        if (!k || deadlyOwner(k)) continue;
        for (const dir of DIRS) {
          const ni = i + dir.di;
          const nj = j + dir.dj;
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const n = nj * N + ni;
          if (present[n] === present[c] && ramp[n]! < 0) continue;
          faceFrom(i, j, y, k, dir);
        }
      }
  });
  // A Ramp's ends are floors at its foot and its top, seen across that end only.
  brushes.forEach((b, k) => {
    if (b.kind !== 'ramp' || isFreeRamp(b)) return;
    const cr = cellsOf(b.rect);
    for (const side of [b.up, OPPOSITE[b.up]]) {
      const y = side === b.up ? b.hi : b.lo;
      const dir = DIRS.find((d) => d.side === side)!;
      const cells: [number, number][] = [];
      if (side === 'e' || side === 'w') for (let j = cr.j0; j < cr.j1; j++) cells.push([side === 'e' ? cr.i1 - 1 : cr.i0, j]);
      else for (let i = cr.i0; i < cr.i1; i++) cells.push([i, side === 'n' ? cr.j1 - 1 : cr.j0]);
      for (const [i, j] of cells) faceFrom(i, j, y, k + 1, dir);
    }
  });
  return { pieces, overNothing, across, seen };
}

/**
 * The floors beside a Ramp's long side: those across the side `side` of its cell (i, j), from the cell (ni, nj) beyond, into `out` as
 * [height, owner + 1].
 */
type Beside = (i: number, j: number, ni: number, nj: number, side: Side, out: [number, number][]) => void;

/**
 * A Ramp's long sides: a face where the floor beside is higher than the slope there, and a rail or a stepped skirt where it is lower. The
 * faces go into `pieces`; `beside` reads the floors beside it (the raster's, or the vector pass's pieces).
 */
function rampSides(g: Grid, p: Painted, pieces: FacePiece[], beside: Beside): WallSegment[][] {
  const { brushes, N, stepUp, cellsOf } = g;
  const { ramp } = p;
  const seen: [number, number][] = [];
  const rampWalls: WallSegment[][] = brushes.map(() => []);
  brushes.forEach((b, k) => {
    // A free Ramp's sides are the vector pass's (`freeRampSides`).
    if (b.kind !== 'ramp' || isFreeRamp(b)) return;
    const cr = cellsOf(b.rect);
    const { axis, rising } = slopeOf(b);
    const m = axis === 'x' ? cr.i1 - cr.i0 : cr.j1 - cr.j0;
    const rise = b.hi - b.lo;
    // The slope's height at t cells from the ramp's foot.
    const at = (t: number) => b.lo + (rise * t) / m;
    for (const side of SIDES) {
      if (side === b.up || side === OPPOSITE[b.up]) continue;
      const dir = DIRS.find((d) => d.side === side)!;
      // Per cell along the side from the foot: the lowest floor beside it, and whether any floor lies there at all.
      const lowest: number[] = [];
      for (let t = 0; t < m; t++) {
        const u = rising ? t : m - 1 - t;
        const i = axis === 'x' ? cr.i0 + u : side === 'e' ? cr.i1 - 1 : cr.i0;
        const j = axis === 'z' ? cr.j0 + u : side === 'n' ? cr.j1 - 1 : cr.j0;
        const ni = i + dir.di;
        const nj = j + dir.dj;
        lowest.push(Infinity);
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const n = nj * N + ni;
        beside(i, j, ni, nj, side, seen);
        let top = Infinity;
        let owner = 0;
        for (const [h, o] of seen) {
          if (ramp[n]! >= 0 && o === ramp[n]! + 1) continue;
          // An Enclosure's roof over a Ramp inside it (a Gallery's) is no floor beside the slope, as for any floor's face (`faceFrom`).
          const e = brushes[o - 1]!;
          if (e.kind === 'enclosure' && h > e.y && (isFree(e) || e.group !== undefined ? inRoom(brushes, e, (g.xAt(i) + g.xAt(i + 1)) / 2, (g.zAt(j) + g.zAt(j + 1)) / 2) : withinCells(cellsOf(e.rect), i, j))) continue;
          if (h < lowest[t]!) lowest[t] = h;
          if (h > at(t + 1) + stepUp + EPS && h < top) [top, owner] = [h, o];
        }
        if (owner) {
          const line = axis === 'x' ? (side === 'n' ? cr.j1 : cr.j0) : side === 'e' ? cr.i1 : cr.i0;
          pieces.push({ owner: owner - 1, side: OPPOSITE[side], axis: axis === 'x' ? 'z' : 'x', line, a: axis === 'x' ? i : j, b: (axis === 'x' ? i : j) + 1, bottom: b.lo - BELOW, top });
        }
      }
      // From the side's foot end to its top end, `f` of the way along (0 to 1), as a point on the ground.
      const lineAt = (num: number, den: number): { x: number; z: number } => {
        const { x0, z0, x1, z1 } = b.rect;
        const fx = side === 'e' ? x1 : x0;
        const fz = side === 'n' ? z1 : z0;
        if (axis === 'x') return { x: rising ? x0 + ((x1 - x0) * num) / den : x1 - ((x1 - x0) * num) / den, z: fz };
        return { x: fx, z: rising ? z0 + ((z1 - z0) * num) / den : z1 - ((z1 - z0) * num) / den };
      };
      if (b.rails.includes(side)) {
        const low = Math.min(b.lo, ...lowest);
        rampWalls[k]!.push({ id: `WALL_${b.id}_${side}`, a: lineAt(0, 1), b: lineAt(1, 1), bottom: low - BELOW, top: b.hi + RAIL });
        continue;
      }
      // The skirt: steps no higher than a step each, each topped at the slope's height at its high end.
      const steps = Math.max(1, Math.ceil(rise / stepUp - EPS));
      for (let s = 0; s < steps; s++) {
        const top = b.lo + (rise * (s + 1)) / steps;
        let low = Infinity;
        for (let t = Math.floor((s * m) / steps); t < Math.ceil(((s + 1) * m) / steps); t++) if (lowest[t]! < low) low = lowest[t]!;
        if (!(top > low + stepUp + EPS)) continue;
        rampWalls[k]!.push({ id: `WALL_${b.id}_${side}${s}`, a: lineAt(s, steps), b: lineAt(s + 1, steps), bottom: low - BELOW, top });
      }
    }
  });
  return rampWalls;
}

/** Merge the faces along each line, per owner, side, height range; number them per owner and side. */
function mergeFaces(g: Grid, pieces: FacePiece[]): WallSegment[][] {
  const { brushes, xAt, zAt } = g;
  pieces.sort((p, q) => p.owner - q.owner || SIDE_ORDER[p.side] - SIDE_ORDER[q.side] || (p.axis < q.axis ? -1 : p.axis > q.axis ? 1 : 0) || p.line - q.line || p.bottom - q.bottom || p.top - q.top || p.a - q.a);
  const faceWalls: WallSegment[][] = brushes.map(() => []);
  const counts = new Map<string, number>();
  for (let s = 0; s < pieces.length; ) {
    const p = pieces[s]!;
    let b = p.b;
    let e = s + 1;
    for (; e < pieces.length; e++) {
      const q = pieces[e]!;
      if (q.owner !== p.owner || q.side !== p.side || q.axis !== p.axis || q.line !== p.line || q.bottom !== p.bottom || q.top !== p.top || q.a > b) break;
      if (q.b > b) b = q.b;
    }
    const key = `${p.owner}${p.side}`;
    const n = counts.get(key) ?? 0;
    counts.set(key, n + 1);
    const id = brushes[p.owner]!.id;
    const [a, z] = p.axis === 'x' ? [{ x: xAt(p.line), z: zAt(p.a) }, { x: xAt(p.line), z: zAt(b) }] : [{ x: xAt(p.a), z: zAt(p.line) }, { x: xAt(b), z: zAt(p.line) }];
    faceWalls[p.owner]!.push({ id: `WALL_${id}_${p.side}${n}`, a, b: z, bottom: p.bottom, top: p.top });
    s = e;
  }
  return faceWalls;
}

/**
 * The field's edge Walls, then each Brush's Walls (its faces, its Ramp sides, its Enclosure's, a Rail's or a Wall's) and its Block, with
 * the Brush of each. A mirrored map lists its Objectives and Blocks so that k and n - 1 - k are twins (ADR 0022: Team 1 breaks its ties
 * the half-turned way).
 */
function listWalls(g: Grid, source: MapSource, half: number, walk: readonly WalkSurface[], byBrush: readonly (readonly WallSegment[][])[]) {
  const { brushes } = g;
  const [faceWalls, rampWalls, enclosureWalls] = byBrush as [WallSegment[][], WallSegment[][], WallSegment[][]];
  const ys = walk.flatMap((w) => w.points.map((p) => p.y));
  const bottom = Math.min(...ys) - BELOW;
  const top = Math.max(...ys) + EDGE_OVER;
  const corner = (x: number, z: number) => ({ x: x * half, z: z * half });
  const walls: WallSegment[] = [
    { id: 'WALL_edge_s', a: corner(-1, -1), b: corner(1, -1), bottom, top },
    { id: 'WALL_edge_e', a: corner(1, -1), b: corner(1, 1), bottom, top },
    { id: 'WALL_edge_n', a: corner(1, 1), b: corner(-1, 1), bottom, top },
    { id: 'WALL_edge_w', a: corner(-1, 1), b: corner(-1, -1), bottom, top },
  ];
  const wallBrush: string[] = walls.map(() => '');
  const blocks: WallBlock[] = [];
  brushes.forEach((b, k) => {
    const own = [...faceWalls[k]!, ...rampWalls[k]!, ...enclosureWalls[k]!];
    if (b.kind === 'rail' || b.kind === 'wall') {
      const [bottom, top] = b.kind === 'rail' ? [b.y, b.y + b.height] : [b.bottom, b.top];
      // A segment is one Wall, as it always was; a polyline one a leg.
      const c = segmentCorners(b);
      if (c.length === 2) own.push({ id: `WALL_${b.id}`, a: b.a, b: b.b, bottom, top });
      else for (let n = 0; n + 1 < c.length; n++) own.push({ id: `WALL_${b.id}_${n}`, a: c[n]!, b: c[n + 1]!, bottom, top });
    }
    if (b.kind === 'block') blocks.push({ id: `BLOCK_${b.id}`, minX: b.rect.x0, minZ: b.rect.z0, maxX: b.rect.x1, maxZ: b.rect.z1, top: b.top });
    walls.push(...own);
    wallBrush.push(...own.map(() => b.id));
  });
  let blockBrush = brushes.filter((b) => b.kind === 'block').map((b) => b.id);
  let objectives = source.objectives;
  if (source.mirror) {
    objectives = inMirrorOrder(objectives);
    const order = inMirrorOrder(brushes.filter((b) => b.kind === 'block')).map((b) => blockBrush.indexOf(b.id));
    const listed = [...blocks];
    order.forEach((k, n) => (blocks[n] = listed[k]!));
    blockBrush = order.map((k) => blockBrush[k]!);
  }
  return { walls, wallBrush, blocks, blockBrush, objectives };
}

/**
 * One side of an Enclosure as its Wall stands: on the line `axis` = `line` (m), from `a` to `b` along it, its doorway's span (if any). An
 * outline's edge off the axes (free Brushes, Stage 9) is side `f`: its `a`, `b` and doorway are places along its own line (`slantedLines`).
 */
interface EnclosureSide {
  readonly owner: number;
  readonly side: Side | 'f';
  readonly axis: 'x' | 'z';
  readonly line: number;
  readonly a: number;
  readonly b: number;
  readonly y: number;
  readonly top: number;
  readonly door: readonly [number, number] | null;
  /** Its room's group (Stage 11c), and whether its Enclosure lies on the line's low side: two sides of one group facing each other are a seam. */
  readonly group?: string;
  readonly low: boolean;
}

/** Whether `s` and `o`, two sides on one stretch, are the two sides of a seam between two pieces of one room (Stage 11c). */
const seam = (s: EnclosureSide, o: EnclosureSide): boolean => s.group !== undefined && s.group === o.group && s.low !== o.low;

/**
 * The Enclosures' Walls, by Brush (Brush order, as `brushes`): each side from under its floor (`y` - BELOW) to its roof, less its doorway
 * (open from under the floor to `DOOR_HEIGHT` over it, the lintel standing over that to the roof). Stood line by line, so sides on one line
 * (Enclosures edge to edge) stand one Wall: where any of them stands solid it is solid, as high as the highest roof, and a doorway in any
 * of them opens through it. The earliest Enclosure on a stretch owns it (`WALL_<brush>_<side>d<n>`, merged along the line). An outline's edges
 * on the axes stand among the rects' sides (so a Passage meets a polygon Hall as it does a rect one); its slanted ones (`fd<n>`) after them.
 */
function standEnclosures(brushes: readonly Brush[], levels: readonly number[], stepUp: number, warnings: CompileWarning[]): WallSegment[][] {
  const out: WallSegment[][] = brushes.map(() => []);
  const sides: EnclosureSide[] = [];
  brushes.forEach((b, k) => {
    if (b.kind !== 'enclosure') return;
    const top = enclosureTop(b, levels)!;
    if (top - b.y < DOOR_HEIGHT - EPS) warnings.push({ message: `Enclosure ${b.id} is ${top - b.y} m high: under ${DOOR_HEIGHT} m the tallest Fighters cannot stand in it (raise the level above its floor)`, brush: b.id });
    if (isFree(b)) sides.push(...outlineSides(b, k, top));
    else for (const side of SIDES) sides.push(enclosureSide(b, k, side, top));
  });
  doorwayGaps(brushes, levels);
  if (!brushes.some((b) => b.kind === 'enclosure')) return out;
  // The lines, in one order: x lines (east and west sides) then z lines, each by its coordinate.
  const lines = new Map<string, EnclosureSide[]>();
  for (const s of sides) {
    const key = `${s.axis}:${s.line}`;
    const on = lines.get(key);
    if (on) on.push(s);
    else lines.set(key, [s]);
  }
  const keys = [...lines.keys()].sort((p, q) => {
    const [pa, pl] = p.split(':');
    const [qa, ql] = q.split(':');
    return pa! < qa! ? -1 : pa! > qa! ? 1 : Number(pl) - Number(ql);
  });
  const counts = new Map<string, number>();
  const straight = keys.map((key) => {
    const on = lines.get(key)!;
    const { axis, line } = on[0]!;
    return { on, at: (t: number): GroundPoint => (axis === 'x' ? { x: line, z: t } : { x: t, z: line }) };
  });
  for (const { on, at } of [...straight, ...slantedLines(brushes, levels)]) {
    const cuts = [...new Set(on.flatMap((s) => [s.a, s.b, ...(s.door ?? [])]))].sort((p, q) => p - q);
    // Each stretch between two cuts: who owns it and the heights it stands solid over.
    type Stretch = { a: number; b: number; owner: number; side: Side | 'f'; solid: [number, number][] };
    const stretches: Stretch[] = [];
    for (let n = 0; n + 1 < cuts.length; n++) {
      const a = cuts[n]!;
      const b = cuts[n + 1]!;
      const mid = (a + b) / 2;
      const all = on.filter((s) => s.a < mid && mid < s.b);
      // Between two pieces of one room (Stage 11c) neither stands a Wall.
      const here = all.filter((s) => !all.some((o) => seam(s, o)));
      if (here.length === 0) continue;
      const owner = here.reduce((p, q) => (q.owner < p.owner ? q : p));
      const solid: [number, number][] = [];
      const open: [number, number][] = [];
      for (const s of here) {
        const inDoor = s.door !== null && s.door[0] < mid && mid < s.door[1];
        if (!inDoor) solid.push([s.y - BELOW, s.top]);
        else {
          // From under its floor, but not into the Wall of a room under this one (whose roof is this floor).
          const under = here.filter((o) => o !== s && o.top <= s.y + EPS).map((o) => o.top);
          open.push([Math.max(s.y - BELOW, ...under), s.y + DOOR_HEIGHT]);
          if (s.top > s.y + DOOR_HEIGHT + stepUp + EPS) solid.push([s.y + DOOR_HEIGHT, s.top]);
        }
      }
      stretches.push({ a, b, owner: owner.owner, side: owner.side, solid: subtract(union(solid), open) });
    }
    // Merge neighbouring stretches alike, then stand a Wall for each height range.
    for (let s = 0; s < stretches.length; ) {
      const p = stretches[s]!;
      let e = s + 1;
      let b = p.b;
      while (e < stretches.length && stretches[e]!.a === b && stretches[e]!.owner === p.owner && stretches[e]!.side === p.side && JSON.stringify(stretches[e]!.solid) === JSON.stringify(p.solid)) b = stretches[e++]!.b;
      const id = brushes[p.owner]!.id;
      for (const [bottom, top] of p.solid) {
        const ck = `${p.owner}${p.side}`;
        const n = counts.get(ck) ?? 0;
        counts.set(ck, n + 1);
        out[p.owner]!.push({ id: `WALL_${id}_${p.side}d${n}`, a: at(p.a), b: at(b), bottom, top });
      }
      s = e;
    }
  }
  return out;
}

/** The side `side` of Enclosure `b` (Brush k), its doorway centred along it and cut to it. */
function enclosureSide(b: EnclosureBrush, k: number, side: Side, top: number): EnclosureSide {
  const { x0, z0, x1, z1 } = b.rect;
  const axis = side === 'e' || side === 'w' ? 'x' : 'z';
  const line = side === 'e' ? x1 : side === 'w' ? x0 : side === 'n' ? z1 : z0;
  const [a, e] = axis === 'x' ? [z0, z1] : [x0, x1];
  const width = b.doors[side];
  const mid = (a + e) / 2;
  const door: [number, number] | null = width === undefined ? null : [Math.max(a, mid - width / 2), Math.min(e, mid + width / 2)];
  return { owner: k, side, axis, line, a, b: e, y: b.y, top, door, ...(b.group === undefined ? {} : { group: b.group }), low: side === 'e' || side === 'n' };
}

/** The sides of a free Enclosure `b` (Brush k) that lie on the axes, as `enclosureSide` gives a rect's: each edge its own length, its doorway centred on it. */
function outlineSides(b: EnclosureBrush, k: number, top: number): EnclosureSide[] {
  return SIDES.flatMap((side) => {
    const e = enclosureEdges(b).find((v) => v.key === side);
    if (!e) return [];
    const { a, b: end } = e;
    const rect = { x0: Math.min(a.x, end.x), z0: Math.min(a.z, end.z), x1: Math.max(a.x, end.x), z1: Math.max(a.z, end.z) };
    // The edge as a flat rect: its side `side` is the edge itself.
    return [enclosureSide({ ...b, rect }, k, side, top)];
  });
}

/** Points this close (m) to a line, or along one, are on it, or one. */
const ON_LINE = 1e-6;

/**
 * The free Enclosures' edges off the axes (Stage 9), by the line each lies on, in Brush order: places along a line are metres from its first
 * edge's first corner, eastward. `at` gives back each corner as it is stored, and a jamb as its own edge's middle and half its width give it
 * (so a mirrored map's twins stand exact half turns).
 */
function slantedLines(brushes: readonly Brush[], levels: readonly number[]): { on: EnclosureSide[]; at: (t: number) => GroundPoint }[] {
  interface Line {
    readonly o: GroundPoint;
    readonly ux: number;
    readonly uz: number;
    readonly on: EnclosureSide[];
    readonly places: { readonly t: number; readonly p: GroundPoint }[];
  }
  const lines: Line[] = [];
  brushes.forEach((b, k) => {
    if (b.kind !== 'enclosure' || !isFree(b)) return;
    const top = enclosureTop(b, levels)!;
    for (const e of enclosureEdges(b)) {
      if (e.key === 'n' || e.key === 'e' || e.key === 's' || e.key === 'w') continue;
      const [p, q] = e.a.x < e.b.x ? [e.a, e.b] : [e.b, e.a];
      const len = DMath.hypot(q.x - p.x, q.z - p.z);
      const [ux, uz] = [(q.x - p.x) / len, (q.z - p.z) / len];
      const off = (l: Line, v: GroundPoint) => Math.abs(l.ux * (v.z - l.o.z) - l.uz * (v.x - l.o.x));
      let line = lines.find((l) => off(l, p) <= ON_LINE && off(l, q) <= ON_LINE);
      if (!line) lines.push((line = { o: p, ux, uz, on: [], places: [] }));
      const { o, places } = line;
      const place = (v: GroundPoint): number => {
        const t = (v.x - o.x) * line.ux + (v.z - o.z) * line.uz;
        const had = places.find((s) => Math.abs(s.t - t) <= ON_LINE);
        if (!had) places.push({ t, p: v });
        return had ? had.t : t;
      };
      const [a, z] = [place(p), place(q)];
      let door: [number, number] | null = null;
      if (e.door !== undefined) {
        const half = Math.min(e.door, len) / 2;
        const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
        door = e.door >= len - ON_LINE ? [a, z] : [place({ x: mid.x - ux * half, z: mid.z - uz * half }), place({ x: mid.x + ux * half, z: mid.z + uz * half })];
      }
      // An edge that runs eastward has its room to the north of it: on the line's low side is one that runs west.
      line.on.push({ owner: k, side: 'f', axis: 'x', line: 0, a, b: z, y: b.y, top, door, ...(b.group === undefined ? {} : { group: b.group }), low: e.a.x > e.b.x });
    }
  });
  return lines.map(({ on, places }) => ({ on, at: (t) => places.find((s) => s.t === t)!.p }));
}

/**
 * Refuses a doorway, of a free Enclosure or facing one, that opens on another Enclosure whose edge runs along its own a little way off (under a
 * body's width, `LINK_EDGE`): the two are not joined, and the slit between them is too thin to see in the editor.
 */
function doorwayGaps(brushes: readonly Brush[], levels: readonly number[]): void {
  const rooms = brushes.flatMap((b) => (b.kind === 'enclosure' ? [{ b, edges: enclosureEdges(b), top: enclosureTop(b, levels)! }] : []));
  if (!rooms.some((r) => isFree(r.b))) return;
  for (const r of rooms)
    for (const e of r.edges) {
      if (e.door === undefined) continue;
      const len = DMath.hypot(e.b.x - e.a.x, e.b.z - e.a.z);
      const [ux, uz] = [(e.b.x - e.a.x) / len, (e.b.z - e.a.z) / len];
      const mid = { x: (e.a.x + e.b.x) / 2, z: (e.a.z + e.b.z) / 2 };
      for (const o of rooms) {
        // Only a room at the height the doorway is open: one passing over its lintel is nothing it opens on.
        if (o === r || (r.b.group !== undefined && r.b.group === o.b.group) || !(isFree(r.b) || isFree(o.b)) || o.b.y >= Math.min(r.b.y + DOOR_HEIGHT, r.top) - EPS || r.b.y >= o.top - EPS) continue;
        for (const f of o.edges) {
          const flen = DMath.hypot(f.b.x - f.a.x, f.b.z - f.a.z);
          // Facing it: the other way round, on lines side by side.
          const [vx, vz] = [(f.b.x - f.a.x) / flen, (f.b.z - f.a.z) / flen];
          if (ux * vx + uz * vz > -0.99) continue;
          const along = (mid.x - f.a.x) * vx + (mid.z - f.a.z) * vz;
          const gap = Math.abs(vx * (mid.z - f.a.z) - vz * (mid.x - f.a.x));
          if (along <= 0 || along >= flen || gap <= ON_LINE || gap >= LINK_EDGE) continue;
          throw new MapCompileError(`Enclosure ${r.b.id}'s doorway at (${+mid.x.toFixed(2)}, ${+mid.z.toFixed(2)}) stops ${+gap.toFixed(3)} m off ${o.b.id}'s side: the two are not joined (lay both edges on one line)`, [r.b.id, o.b.id]);
        }
      }
    }
}

/** Height ranges merged where they overlap or touch, ascending. */
function union(ranges: readonly [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const out: [number, number][] = [];
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + EPS) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

/** `ranges` (ascending, apart) less every range of `cut`, dropping slivers. */
function subtract(ranges: readonly [number, number][], cut: readonly [number, number][]): [number, number][] {
  let out = ranges.map(([lo, hi]) => [lo, hi] as [number, number]);
  for (const [clo, chi] of cut) {
    const next: [number, number][] = [];
    for (const [lo, hi] of out) {
      if (chi <= lo + EPS || clo >= hi - EPS) {
        next.push([lo, hi]);
        continue;
      }
      if (clo > lo + EPS) next.push([lo, clo]);
      if (chi < hi - EPS) next.push([chi, hi]);
    }
    out = next;
  }
  return out;
}

/**
 * A mirrored source's merge: each row's runs of one Brush's cells at level `l`, then each run stacked with the same run in the rows
 * above it, as `art/build_battle_fort.py`'s `floor_rects` does. It depends only on the cells, and the half turn maps a row's runs to its
 * turned row's and a stack to a stack, so a map whose cells are their own half turn gets Walk Surfaces that are too (row-major greedy
 * rectangles do not: they grow from the south-west). Each Brush's rectangles in row-major order of their south-west corners.
 */
function mergeRuns(o: Int32Array, N: number, l: number, rects: LevelRect[][]): void {
  type Run = { k: number; i0: number; i1: number; j0: number };
  // The runs still open after the rows so far, by owner and span, each with the row it began in.
  let open = new Map<string, Run>();
  const done: Run[] = [];
  const ends: number[] = [];
  for (let j = 0; j <= N; j++) {
    const next = new Map<string, Run>();
    for (let i = 0; j < N && i < N; ) {
      const k = o[j * N + i]!;
      let i1 = i + 1;
      while (i1 < N && o[j * N + i1] === k) i1++;
      if (k) {
        const key = `${k}:${i}:${i1}`;
        next.set(key, open.get(key) ?? { k, i0: i, i1, j0: j });
        open.delete(key);
      }
      i = i1;
    }
    for (const r of open.values()) {
      done.push(r);
      ends.push(j);
    }
    open = next;
  }
  const order = done.map((_, n) => n).sort((p, q) => done[p]!.j0 - done[q]!.j0 || done[p]!.i0 - done[q]!.i0);
  for (const n of order) {
    const r = done[n]!;
    rects[r.k - 1]!.push({ l, i0: r.i0, j0: r.j0, i1: r.i1, j1: ends[n]! });
  }
}

/** A file's list `key`, one entry a line (the layout of the map files and the Map Sources). */
export function list(key: string, items: readonly unknown[]): string {
  const line = (v: unknown) => JSON.stringify(v);
  return items.length === 0 ? `  ${line(key)}: []` : `  ${line(key)}: [\n${items.map((v) => `    ${line(v)}`).join(',\n')}\n  ]`;
}

/**
 * A compiled map as `data/battlemaps/<map>.json` writes it (the generators' layout: points `[x, y, z]`, Wall ends `[x, z]`, Blocks by
 * `min` and `max`), one entry a line so a small edit gives a small diff. `parseBattleMap` reads it back as the same map.
 */
export function mapFileText(map: BattleMapTuning): string {
  const line = (v: unknown) => JSON.stringify(v);
  const head: string[] = [`  "name": ${line(map.name)}`, `  "front": ${line(map.front)}`, `  "armySize": ${line(map.armySize)}`];
  if (map.shortcuts) head.push(`  "shortcuts": true`);
  if (map.ticketsPerSoldier !== undefined) head.push(`  "ticketsPerSoldier": ${line(map.ticketsPerSoldier)}`);
  // The Lobby's card, its parts in one order whatever order the source gave them.
  if (map.lobby !== undefined) head.push(`  "lobby": ${line(Object.fromEntries(LOBBY_KEYS.filter((k) => map.lobby![k] !== undefined).map((k) => [k, map.lobby![k]])))}`);
  head.push(`  "bases": ${line(map.bases.map((b) => [b.x, b.z]))}`);
  const body = [
    list('objectives', map.objectives),
    list(
      'blocks',
      map.blocks.map((b) => ({ id: b.id, min: [b.minX, b.minZ], max: [b.maxX, b.maxZ], top: b.top })),
    ),
    list(
      'walls',
      map.walls.map((w) => ({ id: w.id, a: [w.a.x, w.a.z], b: [w.b.x, w.b.z], bottom: w.bottom, top: w.top })),
    ),
    list(
      'walk',
      map.walk.map((w) => {
        const { id, points, ...kind } = w;
        return { id, points: points.map((p) => [p.x, p.y, p.z]), ...kind };
      }),
    ),
  ];
  return `{\n${[...head, ...body].join(',\n')}\n}\n`;
}
