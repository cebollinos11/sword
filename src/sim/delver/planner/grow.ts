/**
 * `planFloor`'s step 3 (docs/plans/delver.md, Stages 1 and 7a): the Halls on the lattice and the spanning tree's Passages, grown one Hall at a time,
 * with the great halls and the turning Passages.
 */
import type { Rect } from '../../../map/source';
import { PASSAGE_CLEAR } from '../dims';
import { apartBy } from '../geometry';
import { offDots, opposite } from '../lattice';
import type { FloorBuilder, Slot, Turn } from './builder';
import { SALT } from './salt';
import { growthOf } from './skeleton';

/** How often (in 100) a spine's step branches off it instead of carrying it on. */
const SPINE_BRANCH = 35;

/** How often (in 100) a full hub's step branches off the middle of a wing instead of its end: so there are dead ends enough for a Prisoner Hall off the main path. */
const WING_BRANCH = 60;

/** The most Passages a hub takes while the tree grows: a quarter of the Floor's Halls, at least 3. So a small Floor's hub has wings, not every other Hall on its own doorways. */
export const hubCap = (rooms: number): number => Math.max(3, Math.floor(rooms / 4));

/** Places a one-cell Hall in cell `c`; its index. */
function place(b: FloorBuilder, c: number): number {
  const { cols, X, Z, halls, occupied, cellRect } = b;
  const i = c % cols;
  const j = Math.floor(c / cols);
  const rect = cellRect(c);
  const slots: Slot[] = [0, 1, 2, 3].map((d) => ({ d, cell: c, line: d % 2 === 0 ? X[i]! : Z[j]!, long: false, p: -1 }));
  halls.push({ i, j, cx: X[i]!, cz: Z[j]!, rect, cells: [c], great: false, slots });
  occupied[c] = halls.length - 1;
  return halls.length - 1;
}

// A great hall over cells `lo` and `lo + 1` (k 'x') or `lo + cols` (k 'z'): centred between them along k, its half along k from `great.half` (the cells'
// gaps keep `minPassage` from every cell beyond it, as a Hall does), and across it is a Hall's on the shared cell line.
function greatRect(b: FloorBuilder, lo: number, k: 'x' | 'z'): Rect {
  const { t, cols, gx, gz, X, Z, pick, limX, limZ } = b;
  const hi = k === 'x' ? lo + 1 : lo + cols;
  const i = lo % cols;
  const j = Math.floor(lo / cols);
  const span = t.great.half[1] - t.great.half[0] + 1;
  const [g, mid, line, lk, lk2, across] = k === 'x' ? [gx[i]!, (X[i]! + X[i + 1]!) / 2, Z[j]!, limX(lo), limX(hi), limZ(lo)] : [gz[j]!, (Z[j]! + Z[j + 1]!) / 2, X[i]!, limZ(lo), limZ(hi), limX(lo)];
  const cap = g / 2 + Math.min(lk, lk2, t.halfSize[1]);
  const hl = offDots(Math.min(t.great.half[0] + pick(lo, SALT.greatLong, span), cap), mid, t.great.half[0], cap);
  const ha = offDots(Math.min(t.halfSize[1], across), line, t.halfSize[0], across);
  return k === 'x' ? { x0: mid - hl, z0: line - ha, x1: mid + hl, z1: line + ha } : { x0: line - ha, z0: mid - hl, x1: line + ha, z1: mid + hl };
}

/** docs/plans/delver-big-rooms.md: a vast hall over the 2 x 2 cells from `lo`: centred between them, each half from `great.vast.half`, its cells' gaps keeping `minPassage` beyond it. */
function vastRect(b: FloorBuilder, lo: number): Rect {
  const { t, cols, gx, gz, X, Z, pick, limX, limZ } = b;
  const half = t.great.vast!.half;
  const hi = lo + cols + 1;
  const [i, j] = [lo % cols, Math.floor(lo / cols)];
  const [cx, cz] = [(X[i]! + X[i + 1]!) / 2, (Z[j]! + Z[j + 1]!) / 2];
  const halfOn = (g: number, limit: number, mid: number, salt: number): number => {
    const cap = g / 2 + Math.min(limit, t.halfSize[1]);
    return offDots(Math.min(half[0] + pick(lo, salt, half[1] - half[0] + 1), cap), mid, half[0], cap);
  };
  const hw = halfOn(gx[i]!, Math.min(limX(lo), limX(hi)), cx, SALT.vastX);
  const hd = halfOn(gz[j]!, Math.min(limZ(lo), limZ(hi)), cz, SALT.vastZ);
  return { x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd };
}

/** Places a vast hall over the 2 x 2 cells from `lo`, two slots on each side, one on each cell's centre line; its index. */
function placeVast(b: FloorBuilder, lo: number): number {
  const { cols, X, Z, halls, occupied } = b;
  const i = lo % cols;
  const j = Math.floor(lo / cols);
  const rect = vastRect(b, lo);
  const [se, nw, ne] = [lo + 1, lo + cols, lo + cols + 1];
  const sl = (d: number, cell: number): Slot => ({ d, cell, line: d % 2 === 0 ? X[cell % cols]! : Z[Math.floor(cell / cols)]!, long: true, p: -1 });
  const slots = [sl(0, nw), sl(0, ne), sl(1, se), sl(1, ne), sl(2, lo), sl(2, se), sl(3, lo), sl(3, nw)];
  halls.push({ i, j, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2, rect, cells: [lo, se, nw, ne], great: true, slots });
  for (const c of [lo, se, nw, ne]) occupied[c] = halls.length - 1;
  return halls.length - 1;
}

/** Places a great hall over cells `lo` and its neighbour along `k`; its index. */
function placeGreat(b: FloorBuilder, lo: number, k: 'x' | 'z'): number {
  const { cols, X, Z, halls, occupied } = b;
  const hi = k === 'x' ? lo + 1 : lo + cols;
  const i = lo % cols;
  const j = Math.floor(lo / cols);
  const rect = greatRect(b, lo, k);
  const sl = (d: number, cell: number, line: number, long: boolean): Slot => ({ d, cell, line, long, p: -1 });
  // One slot on each short end (at the side's centre) and two on each long side, one on each cell's centre line, ordered n, e, s, w and by ascending cell.
  const slots =
    k === 'x'
      ? [sl(0, lo, X[i]!, true), sl(0, hi, X[i + 1]!, true), sl(1, hi, Z[j]!, false), sl(2, lo, X[i]!, true), sl(2, hi, X[i + 1]!, true), sl(3, lo, Z[j]!, false)]
      : [sl(0, hi, X[i]!, false), sl(1, lo, Z[j]!, true), sl(1, hi, Z[j + 1]!, true), sl(2, lo, X[i]!, false), sl(3, lo, Z[j]!, true), sl(3, hi, Z[j + 1]!, true)];
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  halls.push({ i, j, cx, cz, rect, cells: [lo, hi], great: true, slots });
  occupied[lo] = halls.length - 1;
  occupied[hi] = halls.length - 1;
  return halls.length - 1;
}

/**
 * 3. Growth: the spanning tree. A Boss Floor with great halls wanted starts with one (Hall 0, the Boss Hall). So that the Boss Hall lies deep, as the
 * Stairs do on other Floors (2026-12-08: grown from a random cell with every slot open, the tree spread round it and its furthest leaf, the Entrance,
 * was on average 2.8 Halls from it on Floor 3, against 4.1 to the Stairs on Floor 2), it starts in a corner of the lattice and takes one Passage only,
 * a dead end the rest of the Floor grows away from (no loop joins it either, `joinLoops`).
 */
export function placeHalls(b: FloorBuilder): void {
  let greatPlaced = 0;
  const { tier } = b;
  const { t, boss, cols, rows, cells, halls, passages, occupied, reserved, pick, stepCell, join, slotAt, turnsFrom, turnClear } = b;
  const G = t.great.count[1] > 0 ? t.great.count[0] + pick(0, SALT.greatCount, t.great.count[1] - t.great.count[0] + 1) : 0;
  // docs/plans/delver-big-rooms.md: one great hall of the Floor may be vast, never the Boss Hall.
  const vast = t.great.vast;
  let vastDue = vast !== undefined && G > 0 && pick(0, SALT.vast, 100) < vast.percent[Math.min(tier, vast.percent.length) - 1]!;
  // The Set Piece Gallery (dev only) grows along its path: from its first cell, each Hall joined to the one before.
  const gallery = b.gallery;
  const startGreat = boss && G >= 1;
  const corners = [0, cols - 1, cells - cols, cells - 1];
  // docs/plans/delver-variety.md: a hub starts in the middle of the lattice.
  const growth = growthOf(b);
  const middle = [0, 1].flatMap((j) => [0, 1].map((i) => (Math.floor((rows - 1) / 2) + (rows > 1 ? j : 0)) * cols + Math.floor((cols - 1) / 2) + (cols > 1 ? i : 0)));
  const start = gallery ? gallery.path[0]! : startGreat ? corners[pick(0, SALT.start, 4)]! : growth === 'hub' ? middle[pick(0, SALT.start, 4)]! : pick(0, SALT.start, cells);
  b.startGreat = startGreat;
  if (startGreat && !b.bossRoom) {
    const k: 'x' | 'z' = pick(0, SALT.greatAxis, 2) === 0 ? 'x' : 'z';
    const next = k === 'x' ? ((start % cols) + 1 < cols ? start + 1 : start - 1) : Math.floor(start / cols) + 1 < rows ? start + cols : start - cols;
    placeGreat(b, Math.min(start, next), k);
  } else if (growth === 'hub' && !startGreat && G >= 1 && vastDue && cols > 1 && rows > 1) {
    placeVast(b, Math.min(Math.floor(start / cols), rows - 2) * cols + Math.min(start % cols, cols - 2));
    vastDue = false;
    greatPlaced = 1;
  } else if (growth === 'hub' && !startGreat && G >= 1) {
    // The hub is a great hall when the Floor has one.
    const k: 'x' | 'z' = pick(0, SALT.greatAxis, 2) === 0 ? 'x' : 'z';
    const next = k === 'x' ? ((start % cols) + 1 < cols ? start + 1 : start - 1) : Math.floor(start / cols) + 1 < rows ? start + cols : start - cols;
    placeGreat(b, Math.min(start, next), k);
    greatPlaced = 1;
  } else {
    place(b, start);
  }
  /**
   * The Halls the next one is grown from, when any of them can: a hub's own free sides, up to `hubCap`, then its wings, at their ends or (`WING_BRANCH`) off their middles; a spine's end, but for the steps that branch off it
   * (`SPINE_BRANCH`). A Boss Hall (Hall 0) takes one Passage, so the hub or the spine is Hall 1 on.
   */
  const hub = startGreat ? 1 : 0;
  let tip = 0;
  const focused = <T extends { readonly h: number }>(list: T[], step: number): T[] => {
    if (growth === 'warren') return list;
    const only = (ok: (h: number) => boolean) => list.filter((c) => ok(c.h));
    if (growth === 'spine') {
      const branch = pick(step, SALT.spine, 100) < SPINE_BRANCH;
      const some = only((h) => (h === tip) !== branch);
      return some.length > 0 ? some : list;
    }
    const held = (h: number) => halls[h]?.slots.filter((sl) => sl.p !== -1).length ?? 0;
    const full = held(hub) >= hubCap(t.rooms);
    const own = only((h) => h === hub);
    if (own.length > 0 && !full) return own;
    const middles = full && pick(step, SALT.spine, 100) < WING_BRANCH ? only((h) => h !== hub && held(h) > 1) : [];
    if (middles.length > 0) return middles;
    const ends = only((h) => h !== hub && held(h) === 1);
    if (ends.length > 0) return ends;
    // A full hub takes one more only when no other Hall can grow.
    const others = full ? only((h) => h !== hub) : [];
    return others.length > 0 ? others : list;
  };
  /** After each Hall is placed, grown from Hall `from`: a spine's end moves on with it. */
  const placed = (from: number) => {
    if (from === tip) tip = halls.length - 1;
  };
  const wanted = startGreat && !b.bossRoom ? G - 1 : G;
  for (let step = 1; halls.length < t.rooms; step++) {
    const near: { h: number; s: number; d: number; c1: number }[] = [];
    const far: { h: number; s: number; d: number; c1: number; c2: number }[] = [];
    const great: { h: number; s: number; d: number; c1: number; lo: number; k: 'x' | 'z' }[] = [];
    const vasts: { h: number; s: number; d: number; c1: number; lo: number }[] = [];
    const turns: Turn[] = [];
    const greatDue = greatPlaced < wanted && step >= Math.floor(((greatPlaced + 1) * t.rooms) / (wanted + 1));
    for (let h = 0; h < halls.length; h++) {
      const hall = halls[h]!;
      if (startGreat && h === 0 && hall.slots.some((sl) => sl.p !== -1)) continue; // the Boss Hall is a dead end
      for (let sIdx = 0; sIdx < hall.slots.length; sIdx++) {
        const slot = hall.slots[sIdx]!;
        if (slot.p !== -1) continue;
        const d = slot.d;
        const c1 = stepCell(slot.cell, d);
        if (c1 < 0) continue;
        if (reserved[c1] || occupied[c1]! >= 0) continue;
        // Then its Prisoner Hall, last, off the path (docs/plans/prisoner.md).
        if (gallery) {
          const pr = gallery.prisoner;
          const onPath = h === halls.length - 1 && c1 === gallery.path[halls.length];
          const branch = pr !== undefined && halls.length === gallery.path.length && h === pr.from && c1 === pr.cell;
          if (!onPath && !branch) continue;
        }
        near.push({ h, s: sIdx, d, c1 });
        const c2 = stepCell(c1, d);
        if (c2 >= 0 && !reserved[c2] && occupied[c2]! < 0) far.push({ h, s: sIdx, d, c1, c2 });
        if (greatDue && vastDue) {
          // The vast hall's 2 x 2 cells: c1, the one beyond it, and the two beside them either way, all inside, empty and unreserved.
          for (const dd of [0, 1, 2, 3].filter((q) => q % 2 !== d % 2)) {
            const on = stepCell(c1, d);
            const beside = stepCell(c1, dd);
            if (on < 0 || beside < 0) continue;
            const four = [c1, on, beside, stepCell(on, dd)];
            if (four.some((c) => reserved[c] || occupied[c]! >= 0)) continue;
            const lo = Math.min(...four);
            const rect = vastRect(b, lo);
            if (passages.every((o) => o.pieces.every((q) => apartBy(rect, q.rect, PASSAGE_CLEAR)))) vasts.push({ h, s: sIdx, d, c1, lo });
          }
        }
        if (greatDue) {
          // The great hall's second cell: along d first, then each perpendicular direction, inside, empty and unreserved, and its rect clear of every Passage's pieces.
          for (const dd of [d, ...[0, 1, 2, 3].filter((q) => q % 2 !== d % 2)]) {
            const c2g = stepCell(c1, dd);
            if (c2g < 0 || reserved[c2g] || occupied[c2g]! >= 0) continue;
            const lo = Math.min(c1, c2g);
            const k: 'x' | 'z' = Math.abs(c2g - c1) === 1 ? 'x' : 'z';
            const rect = greatRect(b, lo, k);
            if (passages.every((o) => o.pieces.every((q) => apartBy(rect, q.rect, PASSAGE_CLEAR)))) {
              great.push({ h, s: sIdx, d, c1, lo, k });
              break;
            }
          }
        }
      }
    }
    const greatNow = greatDue && great.length > 0;
    // The turning list is built only when it will be used: a turn is taken (its pick passed) or there is no near candidate, and no great hall comes first.
    const turnNow = t.turnPercent > 0 && !greatNow && (near.length === 0 || pick(step, SALT.turn, 100) < t.turnPercent);
    if (turnNow) {
      for (let h = 0; h < halls.length; h++) {
        const hall = halls[h]!;
        if (startGreat && h === 0 && hall.slots.some((sl) => sl.p !== -1)) continue;
        for (let sIdx = 0; sIdx < hall.slots.length; sIdx++) {
          if (hall.slots[sIdx]!.p !== -1 || stepCell(hall.slots[sIdx]!.cell, hall.slots[sIdx]!.d) < 0) continue;
          for (const tn of turnsFrom(h, sIdx)) {
            if (!reserved[tn.t] && occupied[tn.t]! < 0 && turnClear(tn, -1)) turns.push(tn);
          }
        }
      }
    }
    // Only turning candidates left: take a turn whatever the pick; nothing at all: the lattice is full.
    if (near.length === 0 && turns.length === 0 && !greatNow) break;
    if (vasts.length > 0) {
      const from = focused(vasts, step);
      const g = from[pick(step, SALT.great, from.length)]!;
      const o = placeVast(b, g.lo);
      join(g.h, g.s, o, slotAt(o, opposite(g.d), g.c1), false, false);
      vastDue = false;
      greatPlaced++;
      placed(g.h);
      continue;
    }
    if (greatNow) {
      const from = focused(great, step);
      const g = from[pick(step, SALT.great, from.length)]!;
      const o = placeGreat(b, g.lo, g.k);
      join(g.h, g.s, o, slotAt(o, opposite(g.d), g.c1), false, false);
      greatPlaced++;
      placed(g.h);
      continue;
    }
    if (turns.length > 0) {
      const from = focused(turns, step);
      const tn = from[pick(step, SALT.turnPick, from.length)]!;
      const o = place(b, tn.t);
      join(tn.h, tn.s, o, tn.sideB, false, false, tn.corners);
      if (tn.kind === 'L') reserved[tn.c1] = true;
      placed(tn.h);
      continue;
    }
    const useFar = far.length > 0 && pick(step, SALT.far, 100) < t.farPercent;
    const list = focused(useFar ? far : near, step);
    const chosen = list[pick(step, SALT.grow, list.length)]!;
    const target = useFar ? (chosen as (typeof far)[number]).c2 : chosen.c1;
    const o = place(b, target);
    if (useFar) reserved[chosen.c1] = true;
    join(chosen.h, chosen.s, o, opposite(chosen.d), false, useFar);
    placed(chosen.h);
  }
}
