/**
 * `planFloor`'s step 3a' (docs/plans/delver.md, Stages 7f and 7g): the set pieces, picked before every other feature: a Lava Bridge's reservation,
 * an Uphill Room, a Spiral Stair or a drawn room. And, once the plan is done, the count of the set pieces a kind took for want of another Hall.
 */
import type { Rect } from '../../../map/source';
import { runPick } from '../../runPick';
import { framedRoom, frameHalf, ROOM_FRAMES, type DrawnRoom } from '../../../tuning/delverRooms';
import { LEVEL_RISE, MAX_SLOPE, MIN_LEG, PASSAGE_CLEAR, UPHILL_FOOT, UPHILL_TOP } from '../dims';
import { apartBy, passagePieces, spiralGeometry } from '../geometry';
import { SIDES } from '../lattice';
import type { SetPieceKind } from '../plan';
import { floorTheme } from '../theme';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * The drawn rooms there were when the deal numbered them by their place in the file list (`DELVER_VERSION` 46). Each keeps that number, and a later room takes one from its
 * name (`dealNumber`), so a new room file never deals the others anew. Nothing is added here.
 */
const FIRST_ROOMS: ReadonlySet<string> = new Set([
  'alcazar', 'amphitheatre', 'anvil', 'aqueduct', 'armoury', 'bastion', 'brimstone', 'brink', 'caldera', 'cascade', 'catacombs', 'cauldrons',
  'cellars', 'cells', 'chapel', 'chasm', 'colonnade', 'colosseum', 'crescent', 'crossing', 'crucible', 'crypt', 'delta', 'divan',
  'fault', 'gaol', 'gauntlet', 'geode', 'greathall', 'grotto', 'helix', 'hourglass', 'judgement', 'labyrinth', 'maw', 'nave',
  'pinwheel', 'prow', 'rafters', 'rampart', 'rotunda', 'ruin', 'spire', 'stones', 'summit', 'sunken', 'terraces', 'throne',
  'torture', 'towers', 'well',
]);

export const SET_PIECE_KINDS: readonly SetPieceKind[] = ['cross', 'uphill', 'spiral', 'room'];

/**
 * Stage 7g: Hall `h`'s rect if it took drawn room `room` in frame `f`, and the room's shift off the cell's lattice point, or null when it does not fit: its
 * Walls on odd metres (a half whose wall would land on an even metre moves the room 1 m along that axis, west or south first), within the cell's limits (so it
 * keeps `minPassage` from every neighbour), a doorway on every wall a Passage leaves by, its highest door within `levels.max`, and each Passage re-cut against it
 * clear of it (`PASSAGE_CLEAR`, but the piece that meets it) with every leg of positive length (the one meeting it `MIN_LEG`).
 */
function roomFits(b: FloorBuilder, h: number, room: DrawnRoom, f: number): { rect: Rect; shift: [number, number] } | null {
  const { t, halls, X, Z, cols, limX, limZ } = b;
  const hall = halls[h]!;
  const [hw, hd] = frameHalf(room, f);
  const c = hall.cells[0]!;
  const cx = X[c % cols]!;
  const cz = Z[Math.floor(c / cols)]!;
  const ways = framedRoom(room, f).doorways;
  if (hall.slots.some((sl) => sl.p !== -1 && ways[SIDES[sl.d]!] === undefined)) return null;
  if (Math.max(...Object.values(ways)) > t.levels.max) return null;
  const shifts = (centre: number, half: number): number[] => ((((centre + half) % 2) + 2) % 2 === 1 ? [0] : [-1, 1]);
  for (const sx of shifts(cx, hw))
    for (const sz of shifts(cz, hd)) {
      const rect: Rect = { x0: cx + sx - hw, z0: cz + sz - hd, x1: cx + sx + hw, z1: cz + sz + hd };
      if (hw + Math.abs(sx) <= limX(c) && hd + Math.abs(sz) <= limZ(c) && roomClear(b, h, rect)) return { rect, shift: [sx, sz] };
    }
  return null;
}

/** Whether every Passage re-cut against Hall `h`'s rect `rect` keeps clear of it (`roomFits`). */
export function roomClear(b: FloorBuilder, h: number, rect: Rect): boolean {
  const { passages, halls, w } = b;
  for (const p of passages) {
    const at = p.a === h ? 0 : p.b === h ? 1 : -1;
    const pieces = passagePieces(p.a === h ? rect : halls[p.a]!.rect, p.b === h ? rect : halls[p.b]!.rect, p.route, w, 0, 0);
    const meets = at === 0 ? 0 : pieces.length - 1;
    // A side room stands off its lattice point, so nothing else keeps its archway long enough to slope.
    const least = b.side[p.a] || b.side[p.b] ? b.t.minPassage : MIN_LEG;
    for (let q = 0; q < pieces.length; q++) {
      const pr = pieces[q]!.rect;
      if (at >= 0 && (pr.x1 - pr.x0 <= 0 || pr.z1 - pr.z0 <= 0)) return false;
      if (at >= 0 && q === meets) {
        if ((pieces[q]!.axis === 'x' ? pr.x1 - pr.x0 : pr.z1 - pr.z0) < least || !apartBy(pr, rect, 0)) return false;
      } else if (!apartBy(pr, rect, PASSAGE_CLEAR)) return false;
    }
  }
  return true;
}

/**
 * 3a'. Set pieces (docs/plans/delver.md, Stage 7f), before every other feature: each Hall, in index order, is rolled with the tier's `setPieces.percent`
 * (with 0, no pick at all), its kind a weighted pick. A Lava Bridge only reserves its Hall here (its fit is tested at 7d'', once the kinds and final rects
 * are known); an Uphill or a Spiral is set in `feat` when it fits the rect as it stands (a Boss Hall's growth only enlarges it), never on a great hall. A kind
 * that does not fit leaves the Hall plain; no other kind is tried. A reserved Hall, or one with an Uphill or a Spiral, takes no gallery, split, pit, dais,
 * other lava, shape or pillar. With `setPieces.rooms` the Floor's drawn rooms go first (`placeRooms`), and the Halls they took are not rolled.
 */
export function placeSetPieces(b: FloorBuilder): void {
  const { t, tier, halls, drops, gallery, pick, byWeight } = b;
  b.feat = halls.map(() => null);
  const feat = b.feat;
  b.crossRes = new Array<boolean>(halls.length).fill(false);
  const crossRes = b.crossRes;
  placeRooms(b);
  const setP = t.setPieces.percent[Math.min(tier, t.setPieces.percent.length) - 1]!;
  if (setP > 0) {
    const sw = t.setPieces.weights;
    halls.forEach((hall, h) => {
      const forced = gallery ? gallery.pieces[h] ?? null : undefined;
      if (forced === null || b.prisonerRes[h] || b.side[h] || feat[h]) return;
      // 2026-12-07: the hinted Boss Hall takes a Boss-preferred room when one fits (it rolls no percent and no kind), else it is rolled as any Hall.
      if (h === b.bossHint && !hall.great && placeRoom(b, h, (room) => room.boss === true)) return;
      if (forced === undefined && pick(h, SALT.setPiece, 100) >= setP) return;
      const want = forced ? forced.kind : SET_PIECE_KINDS[byWeight(h, SALT.setPieceKind, [sw.cross, sw.uphill, sw.spiral, sw.room])]!;
      if (want === 'cross') {
        crossRes[h] = true;
        return;
      }
      if (hall.great) {
        drops.great++;
        return;
      }
      const r = hall.rect;
      const held = (d: number) => hall.slots.some((sl) => sl.d === d && sl.p !== -1);
      if (want === 'room') {
        // Stage 7g: a room picked by weight among those with a fitting frame. A Boss-preferred room (2026-12-07) only in the gallery or the hinted Boss Hall.
        if (!placeRoom(b, h, (room) => (forced ? room.name === forced.room : room.boss !== true))) drops.fit = (drops.fit ?? 0) + 1;
        return;
      }
      if (want === 'uphill') {
        // On axis k the Ramp is the half along k twice, less both landings; it rises 2 levels when that is long enough, else 1. No tree Passage leaves by a side wall.
        const riseOn = (k: 'x' | 'z'): 0 | 1 | 2 => {
          const run = k === 'x' ? r.x1 - r.x0 - UPHILL_FOOT - UPHILL_TOP : r.z1 - r.z0 - UPHILL_FOOT - UPHILL_TOP;
          return run >= (2 * LEVEL_RISE) / MAX_SLOPE ? 2 : run >= LEVEL_RISE / MAX_SLOPE ? 1 : 0;
        };
        const sized = (['x', 'z'] as const).filter((k) => riseOn(k) > 0);
        const fits = sized.filter((k) => !(k === 'x' ? [0, 2] : [1, 3]).some(held));
        if (fits.length === 0) {
          if (sized.length === 0) drops.size++;
          else drops.doorWalls++;
          return;
        }
        const axis = fits.length === 1 ? fits[0]! : (['x', 'z'] as const)[pick(h, SALT.uphillAxis, 2)]!;
        const high = pick(h, SALT.uphillEnd, 2);
        feat[h] = { kind: 'uphill', axis, up: axis === 'z' ? (high === 1 ? 0 : 2) : high === 1 ? 1 : 3, rise: riseOn(axis) as 1 | 2 };
      } else {
        const turn = pick(h, SALT.spiralTurn, 2) as 0 | 1;
        const b0 = pick(h, SALT.spiralBase, 4);
        for (let i = 0; i < 4 && !feat[h]; i++) if (spiralGeometry(r, (b0 + i) % 4, turn, 0)) feat[h] = { kind: 'spiral', base: (b0 + i) % 4, turn };
        if (!feat[h]) drops.size++;
      }
    });
  }
}

/** Whether `room` may stand on this Floor: a themed Floor deals only its own theme's rooms (docs/plans/castle-dungeon.md); the Set Piece Gallery shows them all. */
const inTheme = (b: FloorBuilder, room: DrawnRoom): boolean => b.theme === undefined || !!b.gallery || room.theme === b.theme || !!room.alsoIn?.includes(b.theme);

/** A later room's number in the deal, from its name: past any of `FIRST_ROOMS`. */
const dealNumber = (name: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  return 1000 + (h % 1_000_000);
};

/**
 * The drawn rooms Floor `b.floor` tries first: the Run's rooms (but the Boss-preferred) in an order picked from the Run seed alone, dealt round the Floors of its theme
 * (`FloorTheme.dealt`). So every peer deals the same, no two of them share one, and a Run shows more of them.
 */
function dealtRooms(b: FloorBuilder): Set<string> {
  let first = 0;
  const dealt = b.t.drawnRooms
    .map((room) => ({ room, k: FIRST_ROOMS.has(room.name) ? first++ : dealNumber(room.name) }))
    .filter(({ room }) => !room.boss && inTheme(b, room))
    .map((x) => ({ ...x, key: runPick(b.seed, 0, x.k, SALT.roomDeal, 0x1_0000_0000) }))
    .sort((x, y) => x.key - y.key || x.k - y.k);
  const { dealt: over } = floorTheme(b.theme);
  return new Set(dealt.filter((_, i) => i % over === (b.floor - 1) % over).map((x) => x.room.name));
}

/**
 * The Floor's drawn rooms by count (`setPieces.rooms`, 2026-12-23), before any Hall is rolled: its tier's number of Halls, in a picked order, each takes a room that fits it and that the
 * Floor does not have yet, first of those dealt to this Floor (`dealtRooms`), then of any. Never the hinted Boss Hall, a great hall, a side room or a leaf kept for the prisoner. A Floor
 * whose Halls take too few has fewer. Without the count nothing is picked: the Halls roll for rooms as for any set piece.
 */
function placeRooms(b: FloorBuilder): void {
  const { t, tier, halls, feat, pick } = b;
  const counts = t.setPieces.rooms;
  if (!counts || b.gallery) return;
  const count = counts[Math.min(tier, counts.length) - 1]!;
  const dealt = dealtRooms(b);
  const used = new Set<string>();
  const order = halls
    .flatMap((hall, h) => (hall.great || b.side[h] || b.prisonerRes[h] || h === b.bossHint ? [] : [{ h, key: pick(h, SALT.roomHall, 0x1_0000_0000) }]))
    .sort((x, y) => x.key - y.key || x.h - y.h);
  for (const own of [true, false])
    for (const { h } of order) {
      if (used.size >= count) return;
      const placed = feat[h] ? null : placeRoom(b, h, (room) => !room.boss && !used.has(room.name) && (!own || dealt.has(room.name)));
      if (placed) used.add(placed.name);
    }
}

/**
 * Stage 7g: Hall `h` takes a drawn room among those `allowed`: each (room, frame) that fits, then a room picked by `weight` among those with a
 * fitting frame, then one of its frames. The Hall takes the frame's size. Returns the room, or null, changing nothing, when none fits.
 */
function placeRoom(b: FloorBuilder, h: number, allowed: (room: DrawnRoom) => boolean): DrawnRoom | null {
  const { t, pick, byWeight } = b;
  const fits = t.drawnRooms.map((room) => (allowed(room) && inTheme(b, room) ? ROOM_FRAMES.filter((f) => roomFits(b, h, room, f) !== null) : []));
  const rooms = t.drawnRooms.flatMap((_, k) => (fits[k]!.length > 0 ? [k] : []));
  if (rooms.length === 0) return null;
  // 2026-12-08: by each room's `weight` (1 when absent), so a room that fits few Halls is not crowded out.
  const k = rooms[byWeight(h, SALT.roomPick, rooms.map((r) => t.drawnRooms[r]!.weight ?? 1))]!;
  const frame = fits[k]![pick(h, SALT.roomFrame, fits[k]!.length)]!;
  setRoom(b, h, k, frame, roomFits(b, h, t.drawnRooms[k]!, frame)!);
  return t.drawnRooms[k]!;
}

/** Hall `h` takes drawn room `k` in frame `frame`, at `fit` (`roomFits`): its rect, `roomAt` and `feat`. */
function setRoom(b: FloorBuilder, h: number, k: number, frame: number, fit: { rect: Rect; shift: [number, number] }): void {
  const room = b.t.drawnRooms[k]!;
  const framed = framedRoom(room, frame);
  const high = Math.max(0, ...Object.values(framed.doorways), ...framed.brushes.map((r) => (r.kind === 'platform' ? Math.ceil(r.top / LEVEL_RISE) : r.kind === 'ramp' ? Math.ceil(r.hi / LEVEL_RISE) : 0)));
  b.halls[h]!.rect = fit.rect;
  b.roomAt[h] = [k, frame];
  b.feat[h] = { kind: 'room', room, frame, lifts: framed.doorways, high, shift: fit.shift };
}

/**
 * Step 3c's second chance for a drawn room (2026-12-08): Hall `h`'s room turned to each of its other frames that still fits (`roomFits`), in frame
 * order after its own, until `ok` holds. Returns whether one did; else the room is back in its own frame, as it was. A room whose Passage meets the
 * wrong door height (its floor under level 0, or its top over `levels.max`) mostly keeps its room this way, meeting that Passage at another doorway.
 */
export function reframeRoom(b: FloorBuilder, h: number, ok: () => boolean): boolean {
  const at = b.roomAt[h];
  if (!at || b.feat[h]?.kind !== 'room') return false;
  const [k, own] = at as [number, number];
  const room = b.t.drawnRooms[k]!;
  const rect = b.halls[h]!.rect;
  const feat = b.feat[h];
  for (let i = 1; i < ROOM_FRAMES.length; i++) {
    const f = ROOM_FRAMES[(own + i) % ROOM_FRAMES.length]!;
    const fit = roomFits(b, h, room, f);
    if (!fit) continue;
    setRoom(b, h, k, f, fit);
    if (ok()) return true;
  }
  b.halls[h]!.rect = rect;
  b.roomAt[h] = at;
  b.feat[h] = feat;
  return false;
}

/** Counts, once the plan is done, the set pieces a Hall kept though its kind should not have taken one (`drops.fallback`, `drops.kind`). */
export function countSetPieceDrops(b: FloorBuilder): void {
  const { halls, kind, feat, featureOf, drops, roomKinds } = b;
  const n = halls.length;
  // Stage 7f: an Uphill or a Spiral the Entrance, a Rest or the Treasure took for want of any other Hall (`plainOf`).
  for (let h = 0; h < n; h++) if ((kind[h] === 'Entrance' || kind[h] === 'Rest' || kind[h] === 'Treasure') && (featureOf[h]?.kind === 'uphill' || featureOf[h]?.kind === 'spiral' || featureOf[h]?.kind === 'room')) drops.fallback++;
  // Stage 7g: a drawn room whose Hall's kind it may not serve (the Stairs or the in-line Empty had no other Hall). It keeps the room: its doors already stand at the room's heights.
  for (let h = 0; h < n; h++) if (feat[h]?.kind === 'room' && featureOf[h]?.kind === 'room' && kind[h] !== 'Entrance' && kind[h] !== 'Rest' && kind[h] !== 'Treasure' && !roomKinds(h)!.includes(kind[h]!)) drops.kind++;
}
