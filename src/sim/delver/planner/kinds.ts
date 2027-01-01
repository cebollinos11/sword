/**
 * `planFloor`'s kinds (docs/plans/delver.md, Stages 1 and 4): the Entrance, the Stairs (a Boss Floor's Boss Hall, grown) and the main path between
 * them, then, once the galleries and features are cut, the Halls in line with the Entrance, the Rests, the Treasure and the Fight and Empty Halls.
 */
import { ISLAND_STAIRS_HALF } from '../dims';
import { dijkstra, type Edge } from '../geometry';
import type { DelverHallKind } from '../plan';
import type { FloorBuilder } from './builder';
import { chooseMirror } from './mirrors';
import { choosePrisoner } from './prisoners';
import { SALT } from './salt';

/**
 * 7. The ends. The Entrance is a leaf (a Hall with one Passage) that is not a great hall when there is one, else any Hall that is not great. A Boss Floor with
 * great halls has Hall 0, a great hall, for its Boss Hall: the Entrance is then the leaf (not great) furthest from it by walking. 6. Depth: the walk from the
 * Entrance, the Stairs the deepest Hall. A Boss Floor's Stairs Hall is the Boss Hall, grown to the most its gaps allow when no great halls are wanted.
 */
export function chooseEnds(b: FloorBuilder): void {
  const { boss, halls, passages, plannedPassages, feat, gallery, grows, startGreat, pick, plainOf, roomKinds, grownRect, planOf } = b;
  const n = halls.length;
  b.adj = halls.map(() => []);
  const adj: Edge[][] = b.adj;
  for (const p of plannedPassages) {
    adj[p.a]!.push({ to: p.b, w: p.length });
    adj[p.b]!.push({ to: p.a, w: p.length });
  }

  const passageCount = halls.map((hall) => hall.slots.filter((sl) => sl.p !== -1).length);
  const leaves = halls.flatMap((_, h) => (passageCount[h] === 1 ? [h] : []));
  const flats = leaves.filter((h) => !halls[h]!.great);
  const notGreat = halls.flatMap((hall, h) => (hall.great ? [] : [h]));
  // The Entrance's candidates: `plainOf` the first non-empty list, but (2026-12-07) without the drawn rooms whose lava island is too small for the spawns
  // (under `ISLAND_STAIRS_HALF`); when that leaves none, the next list's the same way (else the first's, and the judge rerolls).
  const tooSmall = (h: number) => { const f = feat[h]; return f?.kind === 'room' && f.room.island !== undefined && f.room.island < ISLAND_STAIRS_HALF; };
  const entrancePool = (lists: readonly (readonly number[])[]): number[] => {
    const tried = lists.filter((l) => l.length > 0).map((l) => plainOf(l));
    return tried.map((p) => p.filter((h) => !tooSmall(h))).find((p) => p.length > 0) ?? tried[0] ?? [];
  };
  let entrance: number;
  let stairs: number;
  if (startGreat) {
    const from0 = dijkstra(adj, [0]).dist;
    const pool = entrancePool([flats, notGreat]);
    entrance = 0;
    for (const h of pool) if (entrance === 0 || from0[h]! > from0[entrance]!) entrance = h;
    stairs = 0;
  } else {
    const pool = entrancePool([flats, notGreat, leaves, halls.map((_, h) => h)]);
    entrance = gallery ? 0 : pool[pick(0, SALT.entrance, pool.length)]!;
    stairs = entrance;
  }

  // 6. Depth: the walk from the Entrance.
  const { dist: depth, pred } = dijkstra(adj, [entrance]);
  // Stage 7g: the Stairs (a Boss Floor's Boss Hall) is never a drawn room that may not serve as one, while another Hall can.
  const stairsKind: DelverHallKind = boss ? 'Boss' : 'Stairs';
  const mayStairs = (h: number): boolean => !(roomKinds(h)?.includes(stairsKind) === false);
  if (!startGreat) {
    for (let h = 0; h < n; h++) if (depth[h]! > depth[stairs]!) stairs = h;
    if (!mayStairs(stairs)) {
      let alt = -1;
      for (let h = 0; h < n; h++) if (h !== entrance && mayStairs(h) && (alt < 0 || depth[h]! > depth[alt]!)) alt = h;
      if (alt >= 0) stairs = alt;
    }
  }
  const mainPath: number[] = [];
  for (let h = stairs; h !== -1; h = pred[h]!) mainPath.push(h);
  mainPath.reverse();
  const onMain = new Array<boolean>(n).fill(false);
  for (const h of mainPath) onMain[h] = true;

  const kind = new Array<DelverHallKind | null>(n).fill(null);
  kind[entrance] = 'Entrance';
  // A Boss Floor's Stairs Hall is the Boss Hall, grown to the most its gaps allow when no great halls are wanted (the Passages touching it re-pieced
  // from the same corners, which were placed against the grown reach rect).
  const bossHall = boss && stairs !== entrance;
  if (stairs !== entrance) kind[stairs] = bossHall ? 'Boss' : 'Stairs';
  if (bossHall && grows && feat[stairs]?.kind !== 'room') {
    halls[stairs]!.rect = grownRect(halls[stairs]!.cells[0]!);
    passages.forEach((p, k) => {
      if (p.a === stairs || p.b === stairs) plannedPassages[k] = planOf(k);
    });
  }
  b.entrance = entrance;
  b.stairs = stairs;
  b.depth = depth;
  b.mainPath = mainPath;
  b.onMain = onMain;
  b.kind = kind;
  b.bossHall = bossHall;
}

/**
 * The kinds of the Halls left: in line with the Entrance (straight on from it), the Rests about halfway and three quarters along the main path, the Treasure
 * off it, then Fight or Empty for the rest.
 */
export function chooseKinds(b: FloorBuilder): void {
  const { t, halls, plannedPassages, adj, entrance, stairs, depth, mainPath, onMain, kind, gallery, pick, plainOf, roomKinds } = b;
  const n = halls.length;
  const joined = (a: number, b: number) => plannedPassages.some((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));

  // In line: straight on from the Entrance, through each Hall by its slot on the side opposite the one entered, on the same lattice line, and only
  // through straight Passages.
  const inLine: number[] = [];
  const seen = new Array<boolean>(n).fill(false);
  seen[entrance] = true;
  for (let d = 0; d < 4; d++) {
    for (let s0 = 0; s0 < halls[entrance]!.slots.length; s0++) {
      if (halls[entrance]!.slots[s0]!.d !== d) continue;
      let from = entrance;
      let at = s0;
      for (;;) {
        const slot = halls[from]!.slots[at]!;
        if (slot.p === -1) break;
        const pass = plannedPassages[slot.p]!;
        if (pass.shape !== 'straight') break;
        const next = pass.a === from ? pass.b : pass.a;
        if (seen[next]) break;
        seen[next] = true;
        inLine.push(next);
        from = next;
        at = halls[next]!.slots.findIndex((sl) => sl.d === d && sl.line === slot.line);
        if (at < 0) break;
      }
    }
  }
  const isInLine = new Array<boolean>(n).fill(false);
  for (const h of inLine) isInLine[h] = true;
  b.inLine = inLine;
  b.isInLine = isInLine;

  // Rest: one about halfway along the main path, a second about three quarters of the way.
  const D = depth[stairs]!;
  const restCount = t.rests[0] + pick(0, SALT.rests, t.rests[1] - t.rests[0] + 1);
  const rests: number[] = [];
  // docs/plans/delver-big-rooms.md: a vast hall is for fighting in: a Rest or the Treasure goes elsewhere where it can.
  const notVast = (pool: number[]): number[] => {
    const rest = t.great.vast?.posts ? pool.filter((h) => halls[h]!.cells.length < 4) : pool;
    return rest.length > 0 ? rest : pool;
  };
  const best = (from: readonly number[], score: (h: number) => number): number => {
    let at = -1;
    for (const h of from) if (at < 0 || score(h) < score(at)) at = h;
    return at;
  };
  if (restCount >= 1) {
    const other = (h: number) => h !== entrance && h !== stairs;
    const onPath = mainPath.filter(other);
    const all = halls.map((_, h) => h).filter(other);
    const first = best(notVast(plainOf(onPath.length > 0 ? [...onPath].sort((a, b) => a - b) : all)), (h) => Math.abs(2 * depth[h]! - D));
    if (first >= 0) {
      kind[first] = 'Rest';
      rests.push(first);
      if (restCount >= 2) {
        const pool = halls.map((_, h) => h).filter((h) => kind[h] === null && !joined(h, first));
        const second = best(notVast(plainOf(pool)), (h) => Math.abs(4 * depth[h]! - 3 * D));
        if (second >= 0) {
          kind[second] = 'Rest';
          rests.push(second);
        }
      }
    }
  }

  // Treasure: off the main path, furthest by walking from it; in a great hall when it has one to choose.
  const fromMain = dijkstra(adj, mainPath).dist;
  // The Mirror Hall (docs/plans/mirror.md) first: its Floor must hold one.
  chooseMirror(b, fromMain);
  for (let k = 0; k < t.treasures; k++) {
    const open = notVast(plainOf(halls.map((_, h) => h).filter((h) => !onMain[h] && kind[h] === null)));
    const pool = open.some((h) => halls[h]!.great) ? open.filter((h) => halls[h]!.great) : open;
    if (pool.length === 0) break;
    const far = Math.max(...pool.map((h) => fromMain[h]!));
    const tied = pool.filter((h) => fromMain[h] === far);
    kind[tied[pick(k, SALT.treasure, tied.length)]!] = 'Treasure';
  }

  // The Prisoner Hall (docs/plans/prisoner.md): off the main path too, the furthest left whose cage fits.
  choosePrisoner(b, fromMain);

  // Fight / Empty: the Halls left. Those in line are Empty; of the others, a share by a seeded order, a great hall never one of them (it is a Fight).
  // Dead ends (docs/plans/delver.md, "Dead ends", 2026-12-17): a leaf Hall (one Passage) is never left with nothing. One in line is Empty but holds a cache;
  // any other is a Fight (a Warband guards a cache there, and a leaf that was a Fight anyway holds one by `cachePercent`), so the Empty share goes to the
  // Halls that are not leaves (fewer Empty Halls when there are too few of them).
  const leaf = (h: number) => adj[h]!.length === 1 && h !== entrance;
  const left = halls.map((_, h) => h).filter((h) => kind[h] === null);
  // The Set Piece Gallery's Halls are all in line: there its plain Halls are Empty and its set pieces the others (a set piece is tried with its Warband).
  const leftInLine = left.filter((h) => (gallery ? !gallery.pieces[h] : isInLine[h]));
  const free = left
    .filter((h) => (gallery ? !!gallery.pieces[h] : !isInLine[h]))
    .map((h) => ({ h, key: pick(h, SALT.order, 0x1_0000_0000) }))
    .sort((a, b) => a.key - b.key || a.h - b.h);
  const empties = Math.max(0, Math.floor((left.length * t.emptyPercent) / 100) - leftInLine.length);
  const cache = new Array<boolean>(n).fill(false);
  for (const h of leftInLine) {
    // docs/plans/delver-big-rooms.md: a vast hall is a Fight even there, its Warbands out of the spawns' sight.
    kind[h] = t.great.vast?.posts && !gallery && halls[h]!.cells.length === 4 ? 'Fight' : 'Empty';
    if (leaf(h)) cache[h] = true;
  }
  // `before` counts the Empty picks the rule before dead ends made (2026-12-17): a leaf it would have left Empty is a Fight with a cache.
  let emptied = 0;
  let before = 0;
  for (const f of free) {
    // Stage 7g: a drawn room that may not be Empty is a Fight, and one that may not be a Fight is Empty.
    const rk = roomKinds(f.h);
    const forced = rk && !rk.includes('Empty') ? 'Fight' : rk && !rk.includes('Fight') ? 'Empty' : null;
    const wasEmpty = forced === null && !halls[f.h]!.great && before < empties;
    if (wasEmpty) before++;
    if (forced) kind[f.h] = forced;
    else if (!halls[f.h]!.great && !leaf(f.h) && emptied < empties) {
      kind[f.h] = 'Empty';
      emptied++;
    } else {
      kind[f.h] = 'Fight';
    }
    // A dead end holds a cache when it is Empty (a drawn room that may not be a Fight: the cache alone) or was before, else by `cachePercent`.
    if (leaf(f.h)) cache[f.h] = kind[f.h] === 'Empty' || wasEmpty || pick(f.h, SALT.cache, 100) < (t.cachePercent ?? 0);
  }
  b.cache = cache;
}
