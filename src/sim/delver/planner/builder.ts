/**
 * The state one `planFloor` call builds a Floor in (docs/plans/refactor.md, Stage 4): the lattice, the Halls and Passages as they grow,
 * what each step has picked for them, and the helpers more than one step uses. Each step (`planner/*.ts`) takes the builder, reads what
 * the steps before it left and adds its own; `planFloor` runs them in order. A builder lives for one call: nothing in it is kept.
 */
import type { DelverFloorTuning } from '../../../tuning/delver';
import type { GroundPoint, Rect, Side } from '../../../map/source';
import { runPick } from '../../runPick';
import type { DrawnRoom } from '../../../tuning/delverRooms';
import { CENTRE_CLEAR, DECK_MIN, GALLERY_APPROACH, GALLERY_DEPTH, GALLERY_RAMP, LEVEL_RISE, MAX_SLOPE, MIN_LEG, PASSAGE_CLEAR } from '../dims';
import { apartBy, boundsOf, passagePieces, shapeOf, type Edge, type PassageRoute, type Pt } from '../geometry';
import { latticeOf, lineOfCell, limX, limZ, offDots, opposite, SIDES, spiralWall, stepCell, type Lattice } from '../lattice';
import type { DelverCover, DelverFeature, DelverGallery, DelverHallKind, DelverLava, DelverPassage, HallShape, PassagePiece, PillarLayout, PillarShape, SetPieceDrops } from '../plan';
import { tierTheme, type ThemeName } from '../theme';
import { attemptSeed, SALT } from './salt';

/** Where a Passage may leave a Hall: a side, the lattice cell it is on, and the centre line it runs on (an x for n or s, a z for e or w). */
export interface Slot {
  readonly d: number;
  readonly cell: number;
  readonly line: number;
  /** A great hall's long-side slot (off the side's centre): its Passage is flat and its doorway is cut by the Passage's own. */
  readonly long: boolean;
  /** The Passage in it, or -1. */
  p: number;
}

export interface WorkHall {
  i: number;
  j: number;
  cx: number;
  cz: number;
  rect: Rect;
  /** The lattice cells it covers, ascending. */
  cells: number[];
  great: boolean;
  /** Its slots: by side n, e, s, w and on a side by ascending cell (a one-cell Hall's index is its side). */
  slots: Slot[];
}

export interface WorkPassage {
  a: number;
  b: number;
  /** The slots (indices into the Halls') it leaves `a` and `b` by. */
  sa: number;
  sb: number;
  loop: boolean;
  far: boolean;
  /** The Hall it was grown or found from and its slot there (a tree Passage's parent end), and the other end's Hall and slot. */
  from: number;
  fs: number;
  to: number;
  ts: number;
  route: PassageRoute;
  /** Its pieces against the Halls' rects as they stand. */
  pieces: PassagePiece[];
}

/** A turning candidate: a Hall's free slot and a perpendicular direction `p`, an L (corner cell `c1`) or an S or Z, to the cell `t`. */
export interface Turn {
  h: number;
  s: number;
  d: number;
  p: number;
  kind: 'L' | 'SZ';
  c1: number;
  t: number;
  sideB: number;
  corners: Pt[];
}

/**
 * A feature as picked: a split's axis, whether it has three tiers, the end of its one outer tier (0 low, 1 high) and the side wall its first step stands
 * against (0 low, 1 high), and whether its outer tiers lie two levels down (`edges.deepSplit`); a pit's; an Uphill's axis, high end (a side index) and rise; a Spiral's base wall (a side index) and turn.
 */
export type Feat =
  | { kind: 'split'; axis: 'x' | 'z'; three: boolean; side: 0 | 1; s: 0 | 1; deep?: true }
  | { kind: 'pit'; depth: 2 | 4; turn: 0 | 1; v: 'x' | 'z' }
  | { kind: 'uphill'; axis: 'x' | 'z'; up: number; rise: 1 | 2 }
  | { kind: 'spiral'; base: number; turn: 0 | 1 }
  | { kind: 'room'; room: DrawnRoom; frame: number; lifts: Partial<Record<Side, number>>; high: number; shift: [number, number] };

/** What a great hall may be rolled for (`great.features`). */
export type GreatFeature = 'split' | 'pit' | 'gallery';

/** A gallery as picked: its first wall's side index, its Deck's end, and the side indices of the walls it wraps onto (none, or an L's, or a U's two). */
export type Gal = { d: number; end: 0 | 1; wraps: number[] };

/**
 * One Floor being planned. The fields are grouped by the step that fills them; a field a later step fills is empty (or -1) until then.
 * Its helpers are arrow fields, so a step may take them out of it (`const { halls, reachHall } = b`) and call them as they were called inside `planFloor`.
 */
export class FloorBuilder {
  readonly pick: (slot: number, salt: number, count: number) => number;
  readonly cols: number;
  readonly rows: number;
  /** The Passage's width (m) and half of it. */
  readonly w: number;
  readonly half: number;
  readonly lat: Lattice;
  readonly gx: readonly number[];
  readonly gz: readonly number[];
  readonly X: readonly number[];
  readonly Z: readonly number[];
  readonly cells: number;
  /** The Set Piece Gallery's path and pieces (dev only, `galleryFloorTuning`); absent on every Run's Floor. */
  readonly gallery: DelverFloorTuning['gallery'];
  /** Its tier's theme (docs/plans/castle-dungeon.md); undefined with no `themes`. */
  readonly theme: ThemeName | undefined;
  /** A Boss Floor that wants no great halls, where the Stairs Hall may be grown: the clearance checks test against grown reach rects. */
  readonly grows: boolean;

  // placeHalls: the Halls on the lattice and the tree's Passages.
  readonly occupied: number[];
  readonly reserved: boolean[];
  readonly halls: WorkHall[] = [];
  readonly passages: WorkPassage[] = [];
  /** A Hall holding a drawn room (Stage 7g) has taken the room's size: its rect is its reach. */
  readonly roomAt: (number[] | null)[] = [];
  /** A Boss Floor with great halls wanted started with Hall 0, the Boss Hall: a great hall, or with `bossRoom` an ordinary Hall. */
  startGreat = false;
  /** 2026-12-07: a Boss Floor with great halls wanted starts with an ordinary Hall 0 (still the Boss Hall) that tries a Boss-preferred room; every great hall goes elsewhere. */
  bossRoom = false;
  /** docs/plans/delver-variety.md: the side rooms (`drawTogether`): dead ends off their lattice points, which take no set piece and no loop. */
  side: boolean[] = [];
  private readonly rectCache: (Rect | undefined)[];

  // placeSetPieces, pickGalleries, pickFeatures, setLevels: what each Hall holds, one entry per Hall.
  feat: (Feat | null)[] = [];
  crossRes: boolean[] = [];
  gal: (Gal | null)[] = [];
  /** docs/plans/delver-big-rooms.md: what height feature each great hall is rolled for (`greatFeature`), the kinds after it tried in turn when it does not fit; null: none. */
  greatWants: (readonly GreatFeature[] | null)[] = [];
  level: number[] = [];

  // cutPassages: the doors and the planned Passages.
  doors: Record<Side, number>[] = [];
  heights: { ya: number; yb: number }[] = [];
  plannedPassages: DelverPassage[] = [];

  // chooseEnds and chooseKinds.
  /** The Passage graph by length, for walking distances. */
  adj: Edge[][] = [];
  entrance = -1;
  stairs = -1;
  depth: number[] = [];
  mainPath: number[] = [];
  onMain: boolean[] = [];
  kind: (DelverHallKind | null)[] = [];
  /** docs/plans/delver-big-rooms.md: the vast halls rolled for a gallery and a pit at once (`rollGreat`). */
  vastBoth: boolean[] = [];
  /** docs/plans/prisoner.md: the Halls kept plain for the Prisoner Hall (`reservePrisoner`): no set piece, gallery, split or pit. */
  prisonerRes: boolean[] = [];
  /** docs/plans/prisoner.md: the Prisoner Hall's cage (`choosePrisoner`), undefined for every other Hall. */
  cageOf: ({ cage: Rect; wall: Side } | undefined)[] = [];
  /** docs/plans/mirror.md: whether the Floor must hold the Mirror Hall (`mirrorRolled`): its kept dead ends (`prisonerRes`) stay dead ends, reached on the flat. */
  mirrorFloor = false;
  /** docs/plans/mirror.md: the Mirror Hall's mirror frame (`chooseMirror`), undefined for every other Hall. */
  frameOf: ({ frame: Rect; wall: Side } | undefined)[] = [];
  bossHall = false;
  /** 2026-12-07: the Hall the first of a Boss Floor's two plans made the Boss Hall, which prefers a Boss-preferred drawn room (`placeSetPieces`); -1: none. */
  bossHint = -1;
  inLine: number[] = [];
  isInLine: boolean[] = [];
  /** docs/plans/delver.md, "Dead ends": the Halls that hold a cache (`chooseKinds`), all dead ends. */
  cache: boolean[] = [];

  // cutGalleries, cutFeatures, placeDaises, placeLava, shapeHalls: each Hall's final geometry.
  galleryOf: (DelverGallery | undefined)[] = [];
  featureOf: (DelverFeature | undefined)[] = [];
  lavaOf: (DelverLava | undefined)[] = [];
  hallShape: HallShape[] = [];
  hallSolids: Rect[][] = [];
  /** Free Brushes, Stage 11a: each free Hall's outline (undefined: its rect less its solids). */
  hallOutline: (GroundPoint[] | undefined)[] = [];
  hallPillars: Rect[][] = [];
  hallLayout: (PillarLayout | undefined)[] = [];
  /** Free Brushes, Stage 6: each Hall's pillars' free shape (undefined: square) and its cover pieces (undefined: none). */
  hallPillarShape: (Exclude<PillarShape, 'square'> | undefined)[] = [];
  hallCover: (DelverCover[] | undefined)[] = [];

  constructor(
    readonly t: DelverFloorTuning,
    readonly seed: number,
    readonly floor: number,
    readonly attempt: number,
    readonly boss: boolean,
    readonly tier: number,
    readonly drops: SetPieceDrops,
  ) {
    const s = attemptSeed(seed, floor, attempt);
    this.pick = (slot: number, salt: number, count: number) => runPick(s, floor, slot, salt, count);
    const { cols, rows } = t;
    this.cols = cols;
    this.rows = rows;
    this.w = t.passage;
    this.half = this.w / 2;

    // 1. The lattice: a gap picked for each step along a column and a row, centred on the field's middle.
    const gx = Array.from({ length: cols - 1 }, (_, k) => t.gaps[this.pick(k, SALT.gapX, t.gaps.length)]!);
    const gz = Array.from({ length: rows - 1 }, (_, k) => t.gaps[this.pick(k, SALT.gapZ, t.gaps.length)]!);
    this.lat = latticeOf(cols, rows, gx, gz, t.minPassage);
    this.gx = gx;
    this.gz = gz;
    this.X = this.lat.X;
    this.Z = this.lat.Z;

    this.cells = cols * rows;
    this.occupied = new Array<number>(this.cells).fill(-1);
    this.reserved = new Array<boolean>(this.cells).fill(false);
    this.rectCache = new Array<Rect | undefined>(this.cells).fill(undefined);
    this.gallery = t.gallery;
    this.theme = tierTheme(t.themes, tier);
    this.grows = boss && t.great.count[1] === 0;
  }

  /** A pick of the index of `weights` by cumulative weight, in list order. */
  readonly byWeight = (h: number, salt: number, weights: readonly number[]): number => {
    let r = this.pick(h, salt, weights.reduce((a, b) => a + b, 0));
    for (let k = 0; k < weights.length; k++) {
      if (r < weights[k]!) return k;
      r -= weights[k]!;
    }
    return weights.length - 1;
  };

  /** The cell one step `d` from `c`, or -1 off the lattice. */
  readonly stepCell = (c: number, d: number): number => stepCell(this.lat, c, d);
  readonly lineOfCell = (cell: number, side: number): number => lineOfCell(this.lat, cell, side);
  readonly limX = (c: number): number => limX(this.lat, c);
  readonly limZ = (c: number): number => limZ(this.lat, c);

  // 2. A Hall's size when placed in cell (i, j): its half sizes, kept small enough that neighbours leave `minPassage`, then off the fields' dots (`offDots`).
  /** What `place(c)` gives a one-cell Hall in cell `c`, from its own picks. */
  readonly cellRect = (c: number): Rect => {
    const { t, X, Z, cols } = this;
    const cached = this.rectCache[c];
    if (cached) return cached;
    const cx = X[c % cols]!;
    const cz = Z[Math.floor(c / cols)]!;
    const span = t.halfSize[1] - t.halfSize[0] + 1;
    const lx = this.limX(c);
    const lz = this.limZ(c);
    const hw = offDots(Math.min(t.halfSize[0] + this.pick(c, SALT.hw, span), lx), cx, t.halfSize[0], lx);
    const hd = offDots(Math.min(t.halfSize[0] + this.pick(c, SALT.hd, span), lz), cz, t.halfSize[0], lz);
    return (this.rectCache[c] = { x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd });
  };
  /** A cell's Hall grown to the most its gaps allow (Stage 4's Boss Hall). */
  readonly grownRect = (c: number): Rect => {
    const { t, X, Z, cols } = this;
    const cx = X[c % cols]!;
    const cz = Z[Math.floor(c / cols)]!;
    const lx = this.limX(c);
    const lz = this.limZ(c);
    const hw = offDots(Math.min(t.halfSize[1], lx), cx, t.halfSize[0], lx);
    const hd = offDots(Math.min(t.halfSize[1], lz), cz, t.halfSize[0], lz);
    return { x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd };
  };
  // The reach rect of a cell: its `cellRect`, but on a Boss Floor that wants no great halls (where Stage 4 may grow the Stairs Hall) the grown rect.
  // The clearance checks test against reach rects, so no later Hall can land on a Passage.
  readonly reachCell = (c: number): Rect => (this.grows ? this.grownRect(c) : this.cellRect(c));
  readonly reachHall = (h: number): Rect => (this.halls[h]!.great || this.roomAt[h] || !this.grows ? this.halls[h]!.rect : this.reachCell(this.halls[h]!.cells[0]!));
  readonly reachOf = (c: number): Rect => (this.occupied[c]! >= 0 ? this.reachHall(this.occupied[c]!) : this.reachCell(c));

  readonly slotAt = (h: number, d: number, cell: number): number => this.halls[h]!.slots.findIndex((sl) => sl.d === d && sl.cell === cell);

  /**
   * Joins Hall `h`'s slot `hs` and Hall `o`'s slot `os` by a Passage: straight (`h` west or south of `o` along the slot's direction `d` = e or n, else the
   * other way round), or, with `corners`, turning, `a` being `h`.
   */
  readonly join = (h: number, hs: number, o: number, os: number, loop: boolean, far: boolean, corners: readonly Pt[] = []) => {
    const { halls, passages, w } = this;
    const d = halls[h]!.slots[hs]!.d;
    const flip = corners.length === 0 && d !== 0 && d !== 1;
    const [a, sa, b, sb] = flip ? [o, os, h, hs] : [h, hs, o, os];
    const slotA = halls[a]!.slots[sa]!;
    const slotB = halls[b]!.slots[sb]!;
    const route: PassageRoute = { sideA: SIDES[slotA.d]!, lineA: slotA.line, sideB: SIDES[slotB.d]!, lineB: slotB.line, corners };
    const p = passages.length;
    passages.push({ a, b, sa, sb, loop, far, from: h, fs: hs, to: o, ts: os, route, pieces: passagePieces(halls[a]!.rect, halls[b]!.rect, route, w, 0, 0) });
    slotA.p = p;
    slotB.p = p;
  };

  /** The turning candidates from Hall `h`'s slot `s`, L first then S or Z, for each perpendicular direction: the cells and the route's corners, before any check. */
  readonly turnsFrom = (h: number, s: number): Turn[] => {
    const { halls, reserved, occupied, X, Z, cols, half, stepCell, reachHall, reachOf } = this;
    const slot = halls[h]!.slots[s]!;
    const d = slot.d;
    const c = slot.cell;
    const c1 = stepCell(c, d);
    const out: Turn[] = [];
    if (c1 < 0) return out;
    const lFree = !reserved[c1] && occupied[c1]! < 0;
    for (const p of [0, 1, 2, 3]) {
      if (p % 2 === d % 2) continue;
      // One step beside c1: an L's cell t, entered by its side opposite(p); an S or Z's cell t = c + d + p.
      const tp = stepCell(c1, p);
      // An L: the corner at c1's centre, then to the cell t beside it.
      const tl = tp;
      if (tl >= 0 && lFree) {
        out.push({ h, s, d, p, kind: 'L', c1, t: tl, sideB: opposite(p), corners: [{ x: X[c1 % cols]!, z: Z[Math.floor(c1 / cols)]! }] });
      }
      // An S or Z: across to t = c + d + p, entered by its side opposite(d), its middle leg at the whole-metre line m between the Halls beside it.
      const ts = tp;
      if (ts >= 0) {
        const cp = stepCell(c, p);
        const fwd = d === 0 || d === 1;
        const xAxis = d % 2 === 1;
        // The frame (u along d's axis, v across): swap x and z when d runs along z.
        const fr = (r: Rect) => (xAxis ? { u0: r.x0, u1: r.x1, v0: r.z0, v1: r.z1 } : { u0: r.z0, u1: r.z1, v0: r.x0, v1: r.x1 });
        const A = fr(reachHall(h));
        const B = fr(reachOf(ts));
        const H1 = reserved[cp] ? null : fr(reachOf(cp));
        const H2 = reserved[c1] ? null : fr(reachOf(c1));
        const lo = (fwd ? Math.max(A.u1 + MIN_LEG, H1 ? H1.u1 + PASSAGE_CLEAR : -Infinity) : Math.max(B.u1 + MIN_LEG, H2 ? H2.u1 + PASSAGE_CLEAR : -Infinity)) + half;
        const hi = (fwd ? Math.min(B.u0 - MIN_LEG, H2 ? H2.u0 - PASSAGE_CLEAR : Infinity) : Math.min(A.u0 - MIN_LEG, H1 ? H1.u0 - PASSAGE_CLEAR : Infinity)) - half;
        const m = Math.max(Math.ceil(lo), Math.floor((lo + hi) / 2));
        if (m <= hi) {
          const va = slot.line;
          const vb = xAxis ? Z[Math.floor(ts / cols)]! : X[ts % cols]!;
          const corners: Pt[] = xAxis ? [{ x: m, z: va }, { x: m, z: vb }] : [{ x: va, z: m }, { x: vb, z: m }];
          out.push({ h, s, d, p, kind: 'SZ', c1, t: ts, sideB: opposite(d), corners });
        }
      }
    }
    return out;
  };
  /** A turning candidate's route to the Hall at `t`, entered by `sideB` on the centre line `lineB`. */
  readonly routeOf = (tn: Turn, lineB: number): PassageRoute => ({ sideA: SIDES[tn.d]!, lineA: this.halls[tn.h]!.slots[tn.s]!.line, sideB: SIDES[tn.sideB]!, lineB, corners: tn.corners });
  /**
   * The clearance check: a turning Passage's pieces keep `PASSAGE_CLEAR` from every other Passage's pieces and every Hall rect (a placed Hall's, or the reach
   * rect of each empty, unreserved cell), but its first piece touches `a` and its last touches Hall `b` (`bRect`, `b` -1 for a Hall not placed yet at cell
   * `tc`) without overlapping. An L's corner cell is the Passage's own, so it is left out.
   */
  readonly clear = (pieces: readonly PassagePiece[], a: number, b: number, bRect: Rect, tc: number, skipCell: number): boolean => {
    const { passages, halls, cells, occupied, reserved, reachHall, reachCell } = this;
    const last = pieces.length - 1;
    for (let q = 0; q < pieces.length; q++) {
      const r = pieces[q]!.rect;
      for (const o of passages) for (const op of o.pieces) if (!apartBy(r, op.rect, PASSAGE_CLEAR)) return false;
      for (let h = 0; h < halls.length; h++) {
        const need = (h === a && q === 0) || (h === b && q === last) ? 0 : PASSAGE_CLEAR;
        if (!apartBy(r, reachHall(h), need)) return false;
      }
      if (b < 0 && !apartBy(r, bRect, q === last ? 0 : PASSAGE_CLEAR)) return false;
      for (let c = 0; c < cells; c++) {
        if (occupied[c]! >= 0 || reserved[c] || c === tc || c === skipCell) continue;
        if (!apartBy(r, reachCell(c), PASSAGE_CLEAR)) return false;
      }
    }
    return true;
  };
  /** Whether a turning candidate whose far Hall is `b` (placed, or -1 for the empty cell `tn.t`) passes the clearance check. */
  readonly turnClear = (tn: Turn, b: number): boolean => {
    const tr = b >= 0 ? this.reachHall(b) : this.reachCell(tn.t);
    const pieces = passagePieces(this.reachHall(tn.h), tr, this.routeOf(tn, this.lineOfCell(tn.t, tn.sideB)), this.w, 0, 0);
    return this.clear(pieces, tn.h, b, tr, tn.t, tn.kind === 'L' ? tn.c1 : -1);
  };

  /** Whether Hall `h` holds or is reserved for a set piece (Stage 7f): no other feature is picked for it. */
  readonly setPieceHall = (h: number): boolean => {
    const { crossRes, feat, prisonerRes } = this;
    return crossRes[h]! || feat[h]?.kind === 'uphill' || feat[h]?.kind === 'spiral' || feat[h]?.kind === 'room' || prisonerRes[h] === true;
  };

  // Galleries: a Hall's side has room for one when the wall is deep enough across (`GALLERY_DEPTH` and the clear centre) and long enough
  // along (the Ramp, its approach and the shortest Deck); a side already holding a tree Passage needs the stairwell's room too (its Deck covers
  // the Passage's door with a metre each side).
  readonly spanOf = (h: number, d: number) => {
    const r = this.halls[h]!.rect;
    return d % 2 === 0 ? { across: (r.z1 - r.z0) / 2, par: (r.x1 - r.x0) / 2 } : { across: (r.x1 - r.x0) / 2, par: (r.z1 - r.z0) / 2 };
  };
  readonly roomFor = (h: number, d: number, stairwell: boolean): boolean => {
    const { across, par } = this.spanOf(h, d);
    if (across < GALLERY_DEPTH + CENTRE_CLEAR || par < (GALLERY_RAMP + GALLERY_APPROACH + DECK_MIN) / 2) return false;
    // Every slot on the side, as a loop may still take one: at the side's centre, or (a great hall's long side) off it.
    const { halls } = this;
    const mid = d % 2 === 0 ? halls[h]!.cx : halls[h]!.cz;
    return !stairwell || halls[h]!.slots.every((sl) => sl.d !== d || par - GALLERY_RAMP - GALLERY_APPROACH >= Math.abs(sl.line - mid) + this.w / 2 + 1);
  };
  /** Whether Hall `h` has a Passage leaving by its side `d`. */
  readonly hasOn = (h: number, d: number): boolean => this.halls[h]!.slots.some((sl) => sl.d === d && sl.p !== -1);
  /** Hall `h`'s gallery walls: its first wall, then its wrap walls. */
  readonly galWalls = (h: number): number[] => {
    const { gal } = this;
    return gal[h] ? [gal[h]!.d, ...gal[h]!.wraps] : [];
  };
  /** Whether a door of Hall `h` on side `d` opens on its gallery's Deck (a raised door, a metre over its floor's level). */
  readonly isGalWall = (h: number, d: number): boolean => this.galWalls(h).includes(d);

  /** The side indices of a split's low-end and high-end walls (s and n along z, w and e along x), -1 for an end with no outer tier. */
  readonly outerEnds = (f: Feat & { kind: 'split' }): [number, number] => {
    const [lo, hi] = f.axis === 'z' ? [2, 0] : [3, 1];
    return [f.three || f.side === 0 ? lo : -1, f.three || f.side === 1 ? hi : -1];
  };
  /** Whether side `d` of Hall `h` is the end wall of one of its split's outer tiers. */
  readonly isOuterEnd = (h: number, d: number): boolean => {
    const f = this.feat[h];
    return f?.kind === 'split' && this.outerEnds(f).includes(d);
  };

  /** How many levels a door of Hall `h` on side `d` stands over the Hall's level: a gallery wall +1 (over a pit's rim, in a vast hall that has both), an outer tier's end wall -1 (a deep one's -2), a pit's every wall half its depth. */
  readonly lift = (h: number, d: number): number => {
    const { isGalWall, feat, isOuterEnd } = this;
    const f = feat[h];
    if (isGalWall(h, d)) return 1 + (f?.kind === 'pit' ? f.depth / 2 : 0);
    if (f?.kind === 'pit') return f.depth / 2;
    // An Uphill's high end is the Hall's level and its low end `rise` under it; a Spiral's walls climb a level each from its base.
    if (f?.kind === 'uphill') return d === opposite(f.up) ? -f.rise : 0;
    if (f?.kind === 'spiral') return spiralWall(f.base, f.turn, d);
    // A drawn room's doorway stands at its level (Stage 7g).
    if (f?.kind === 'room') return f.lifts[SIDES[d]!] ?? 0;
    return isOuterEnd(h, d) ? (f?.kind === 'split' && f.deep ? -2 : -1) : 0;
  };
  /** Whether a door of Hall `h` on side `d` opens above the Hall's Enclosure floor (a gallery wall, a split's wall but an outer tier's end, every wall of a pit): its Passage is flat and cuts the door itself. */
  readonly raised = (h: number, d: number): boolean => {
    const { isGalWall, feat, isOuterEnd } = this;
    const f = feat[h];
    if (f?.kind === 'uphill') return d === f.up;
    if (f?.kind === 'spiral') return spiralWall(f.base, f.turn, d) > 0;
    // A raised doorway, or one on a wall the room was shifted along (its centre 1 m off the Passage's line): the Passage cuts it.
    if (f?.kind === 'room') return (f.lifts[SIDES[d]!] ?? 0) > 0 || (d % 2 === 0 ? f.shift[0] : f.shift[1]) !== 0;
    return isGalWall(h, d) || f?.kind === 'pit' || (f?.kind === 'split' && !isOuterEnd(h, d));
  };
  readonly doorLevel = (h: number, d: number): number => this.level[h]! + this.lift(h, d);

  /** Stage 7f: `pool` without its Uphill, Spiral and (Stage 7g) drawn-room Halls (the Entrance, a Rest and the Treasure never take one), unless that leaves it empty. With none, `pool`. */
  readonly plainOf = (pool: readonly number[]): number[] => {
    const { feat } = this;
    const plain = pool.filter((h) => feat[h]?.kind !== 'uphill' && feat[h]?.kind !== 'spiral' && feat[h]?.kind !== 'room');
    return plain.length > 0 ? plain : [...pool];
  };
  /** Stage 7g: the kinds Hall `h`'s drawn room may serve as, or null for a Hall with no drawn room. */
  readonly roomKinds = (h: number): readonly string[] | null => {
    const { feat } = this;
    return feat[h]?.kind === 'room' ? (feat[h] as { room: DrawnRoom }).room.kinds : null;
  };

  /** Passage `n` planned: its pieces from the route and the Halls' rects as they stand, with its door heights (`heights`). */
  readonly planOf = (n: number): DelverPassage => {
    const { passages, halls, heights, w } = this;
    const p = passages[n]!;
    const ha = halls[p.a]!;
    const hb = halls[p.b]!;
    const { ya, yb } = heights[n]!;
    const pieces = passagePieces(ha.rect, hb.rect, p.route, w, ya, yb);
    return {
      id: `pass${n}`, a: p.a, b: p.b, axis: pieces[0]!.axis, rect: boundsOf(pieces), length: Math.abs(ha.cx - hb.cx) + Math.abs(ha.cz - hb.cz), loop: p.loop, ya, yb,
      shape: shapeOf(pieces), sideA: p.route.sideA, sideB: p.route.sideB, pieces,
    };
  };

  /**
   * docs/plans/delver-heights.md: whether a Passage from Hall `h`'s slot `hs` to Hall `o`'s slot `os` can climb from door level `lh` to `lo`: at most `heights.maxDrop` levels, and its
   * one sloped leg (`passagePieces`) long enough to stay within `MAX_SLOPE`. Without `heights`, one level, which `minPassage` always leaves room for.
   */
  readonly riseFits = (h: number, hs: number, o: number, os: number, corners: readonly Pt[], lh: number, lo: number): boolean => {
    const rise = Math.abs(lh - lo);
    if (rise <= 1) return true;
    const { t, halls, w, grows } = this;
    if (!t.heights || grows || rise > t.heights.maxDrop) return false;
    const [from, to] = [halls[h]!, halls[o]!];
    const [sh, so] = [from.slots[hs]!, to.slots[os]!];
    const pieces = passagePieces(from.rect, to.rect, { sideA: SIDES[sh.d]!, lineA: sh.line, sideB: SIDES[so.d]!, lineB: so.line, corners }, w, lh * LEVEL_RISE, lo * LEVEL_RISE);
    const leg = pieces.find((q) => q.y0 !== q.y1);
    return leg !== undefined && (leg.axis === 'x' ? leg.rect.x1 - leg.rect.x0 : leg.rect.z1 - leg.rect.z0) * MAX_SLOPE >= rise * LEVEL_RISE;
  };

  /** Hall `h`'s floor height (m). */
  readonly hy = (h: number): number => this.level[h]! * LEVEL_RISE;
}
