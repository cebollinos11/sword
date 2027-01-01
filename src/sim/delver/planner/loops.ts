/**
 * `planFloor`'s step 4 (docs/plans/delver.md, Stages 1 and 7a): the loops, extra Passages that close cycles in the spanning tree.
 */
import type { Side } from '../../../map/source';
import type { Pt } from '../geometry';
import { opposite, SIDES } from '../lattice';
import type { FloorBuilder, Turn } from './builder';
import { SALT } from './salt';

interface LoopCand {
  h: number;
  s: number;
  b: number;
  bs: number;
  far: boolean;
  c1: number;
  /** A turning loop: its candidate. */
  turn?: Turn;
}

/**
 * 4. Loops: extra Passages between Halls at least 3 Passages apart in the tree, to the nearest Hall that way: straight first (from the slots, on the
 * sides n and e), then turning (an L, S or Z to a Hall with a free slot on the side entered, a Hall of a higher index).
 */
export function joinLoops(fb: FloorBuilder): void {
  const { t, halls, passages, occupied, reserved, feat, gal, pick, stepCell, slotAt, turnsFrom, turnClear, join, doorLevel, isGalWall, raised, roomFor } = fb;
  /** Whether side `d` of Hall `h` is a wall its drawn room holds no doorway on (Stage 7g): no Passage leaves by it. */
  const roomSolid = (h: number, d: number): boolean => feat[h]?.kind === 'room' && (feat[h] as { lifts: Partial<Record<Side, number>> }).lifts[SIDES[d]!] === undefined;
  /** Whether side `d` of Hall `h` is a side wall of its Uphill (along the Ramp): no Passage leaves by it. */
  const uphillSide = (h: number, d: number): boolean => feat[h]?.kind === 'uphill' && d % 2 !== (feat[h] as { up: number }).up % 2;

  const treeAdj: number[][] = halls.map(() => []);
  for (const p of passages) {
    treeAdj[p.a]!.push(p.b);
    treeAdj[p.b]!.push(p.a);
  }
  const treeDist = (from: number): number[] => {
    const dist = new Array<number>(halls.length).fill(-1);
    dist[from] = 0;
    const queue = [from];
    for (let q = 0; q < queue.length; q++) {
      for (const v of treeAdj[queue[q]!]!) {
        if (dist[v] === -1) {
          dist[v] = dist[queue[q]!]! + 1;
          queue.push(v);
        }
      }
    }
    return dist;
  };
  const apart = halls.map((_, h) => treeDist(h));
  /** Whether a loop from Hall `h`'s slot `s` to Hall `b`'s slot `bs` is allowed: not joined, apart in the tree, and its doors' levels (flat when forced). */
  const loopOk = (h: number, s: number, b: number, bs: number, corners: readonly Pt[] = []): boolean => {
    if (b === h || halls[b]!.slots[bs]!.p !== -1) return false;
    if (fb.side[h] || fb.side[b]) return false; // a side room stays a dead end (`drawTogether`)
    if (fb.mirrorFloor && (fb.prisonerRes[h] || fb.prisonerRes[b])) return false; // so does one kept for the Mirror Hall
    if (fb.startGreat && (h === 0 || b === 0)) return false; // a Boss Floor's Boss Hall (Hall 0) stays a dead end (`placeHalls`)
    if (passages.some((p) => (p.a === h && p.b === b) || (p.a === b && p.b === h))) return false;
    if (apart[h]![b]! < 3) return false;
    if (uphillSide(h, halls[h]!.slots[s]!.d) || uphillSide(b, halls[b]!.slots[bs]!.d)) return false;
    if (roomSolid(h, halls[h]!.slots[s]!.d) || roomSolid(b, halls[b]!.slots[bs]!.d)) return false;
    // Levels: the doors at most one level apart, equal through a gallery's wall or a great hall's long side, a wall then needing the stairwell's room.
    const d = halls[h]!.slots[s]!.d;
    const db = halls[b]!.slots[bs]!.d;
    const lh = doorLevel(h, d);
    const lb = doorLevel(b, db);
    const wallH = isGalWall(h, d);
    const wallB = isGalWall(b, db);
    const forced = raised(h, d) || raised(b, db) || halls[h]!.slots[s]!.long || halls[b]!.slots[bs]!.long;
    if (!fb.riseFits(h, s, b, bs, corners, lh, lb) || (forced && lh !== lb)) return false;
    // A first wall's Deck needs the stairwell's room; a wrap wall's whole strip is Deck, which covered its centre when the wrap was picked.
    if ((wallH && gal[h]!.d === d && !roomFor(h, d, true)) || (wallB && gal[b]!.d === db && !roomFor(b, db, true))) return false;
    return true;
  };
  const loopCandidates = () => {
    const out: LoopCand[] = [];
    for (let h = 0; h < halls.length; h++) {
      const hall = halls[h]!;
      for (let s = 0; s < hall.slots.length; s++) {
        const slot = hall.slots[s]!;
        if (slot.p !== -1 || slot.d >= 2) continue;
        const d = slot.d;
        const c1 = stepCell(slot.cell, d);
        if (c1 < 0 || reserved[c1]) continue;
        let b = occupied[c1]!;
        let cb = c1;
        let far = false;
        if (b < 0) {
          const c2 = stepCell(c1, d);
          if (c2 < 0 || reserved[c2]) continue;
          b = occupied[c2]!;
          cb = c2;
          far = true;
        }
        if (b < 0) continue;
        const bs = slotAt(b, opposite(d), cb);
        if (bs < 0 || !loopOk(h, s, b, bs)) continue;
        out.push({ h, s, b, bs, far, c1 });
      }
    }
    if (t.turnPercent > 0) {
      for (let h = 0; h < halls.length; h++) {
        for (let s = 0; s < halls[h]!.slots.length; s++) {
          if (halls[h]!.slots[s]!.p !== -1) continue;
          for (const tn of turnsFrom(h, s)) {
            const b = occupied[tn.t]!;
            if (reserved[tn.t] || b <= h) continue;
            const bs = slotAt(b, tn.sideB, tn.t);
            if (bs < 0 || !loopOk(h, s, b, bs, tn.corners) || !turnClear(tn, b)) continue;
            out.push({ h, s, b, bs, far: false, c1: tn.c1, turn: tn });
          }
        }
      }
    }
    return out;
  };
  const loopCount = t.loops[0] + pick(0, SALT.loopCount, t.loops[1] - t.loops[0] + 1);
  for (let n = 0; n < loopCount; n++) {
    const valid = loopCandidates();
    if (valid.length === 0) break;
    const chosen = valid[pick(n, SALT.loop, valid.length)]!;
    if (chosen.far || chosen.turn?.kind === 'L') reserved[chosen.c1] = true;
    join(chosen.h, chosen.s, chosen.b, chosen.bs, true, chosen.far, chosen.turn?.corners);
  }
}
