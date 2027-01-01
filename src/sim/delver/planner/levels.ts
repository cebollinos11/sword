/**
 * `planFloor`'s step 3c (docs/plans/delver.md, Stage 6): each Hall's floor level, walked down the tree, dropping a wrap, a feature or a gallery that
 * cannot keep its levels in range.
 */
import type { FloorBuilder } from './builder';
import { SALT } from './salt';
import { reframeRoom } from './setPieces';

/** Whether Hall `h` at level `lv` keeps its wrap's, split's or pit's floors and door levels within 0 to `levels.max`. */
function inRange(b: FloorBuilder, h: number, lv: number): boolean {
  const { t, feat, gal } = b;
  const lmax = t.levels.max;
  const f = feat[h];
  // A pit's rim under a gallery (docs/plans/delver-big-rooms.md) puts its Deck a level over the rim.
  if (gal[h] && f?.kind === 'pit' && lv + f.depth / 2 + 1 > lmax) return false;
  if (gal[h]?.wraps.length && lv + 1 > lmax) return false;
  if (f?.kind === 'split') return lv >= (f.deep ? 2 : 1) && lv <= lmax;
  if (f?.kind === 'pit') return lv + f.depth / 2 <= lmax;
  if (f?.kind === 'uphill') return lv >= f.rise && lv <= lmax;
  if (f?.kind === 'spiral') return lv + 3 <= lmax;
  if (f?.kind === 'room') return lv + f.high <= lmax;
  return true;
}

/** Makes Hall `h`'s deep split a level deep; whether it was one. */
function shallow(b: FloorBuilder, h: number): boolean {
  const f = b.feat[h];
  if (f?.kind !== 'split' || !f.deep) return false;
  const { deep: _, ...rest } = f;
  b.feat[h] = rest;
  return true;
}

/** Drops Hall `h`'s wrap (its gallery back to its first wall) or its feature (a Hall has both only as a vast hall's gallery and pit: the pit goes first); whether it had one. */
function unwrap(b: FloorBuilder, h: number): boolean {
  const { feat, gal, halls, roomAt, drops, cellRect } = b;
  if (feat[h]) {
    if (feat[h]!.kind === 'uphill' || feat[h]!.kind === 'spiral' || feat[h]!.kind === 'room') drops.range++;
    // A drawn room dropped gives its Hall back its own cell's rect (its Passages grew against it), centred on its lattice point.
    if (feat[h]!.kind === 'room') {
      halls[h]!.rect = cellRect(halls[h]!.cells[0]!);
      roomAt[h] = null;
    }
    feat[h] = null;
    return true;
  }
  const g = gal[h];
  if (!g || g.wraps.length === 0) return false;
  g.wraps = [];
  return true;
}

/**
 * 3c. Levels, on the tree in growth order: the first Hall's level is picked; each tree Passage then keeps its child's door at its parent's
 * door height, or (by `changePercent`) one level up or down. A gallery's wall (each wall of a wrap) is a raised door, flat, and so is a great hall's
 * long side. The child's level is its door's, less one through its own gallery's wall. A wrapped gallery's Hall needs its level a level under
 * `levels.max` (its Deck's door level is in range): a wrap that breaks it is dropped (back to its first wall). When no option keeps the child's level
 * in range, a wrap of the child's is dropped and the options tried again; failing that, the gallery on this Passage's wall is dropped and the
 * Passage is flat.
 */
export function setLevels(b: FloorBuilder): void {
  const { t, halls, passages, gal, pick, lift, raised, doorLevel, isGalWall } = b;
  const lmax = t.levels.max;
  b.level = new Array<number>(halls.length).fill(0);
  const level = b.level;
  if (lmax > 0) level[0] = pick(0, SALT.levelBase, lmax + 1);
  if (!inRange(b, 0, level[0]!)) shallow(b, 0);
  if (!inRange(b, 0, level[0]!) && !reframeRoom(b, 0, () => inRange(b, 0, level[0]!))) while (!inRange(b, 0, level[0]!) && unwrap(b, 0));
  passages.forEach((p, n) => {
    const parent = p.from;
    const child = p.to;
    const dp = halls[parent]!.slots[p.fs]!.d;
    const dc = halls[child]!.slots[p.ts]!.d;
    // The route's corners as walked from the parent.
    const corners = p.a === parent ? p.route.corners : [...p.route.corners].reverse();
    const settle = (options: readonly number[]): boolean => {
      for (const delta of options) {
        const lc = doorLevel(parent, dp) + delta - lift(child, dc);
        if (lc >= 0 && lc <= lmax && inRange(b, child, lc) && b.riseFits(parent, p.fs, child, p.ts, corners, doorLevel(parent, dp), doorLevel(parent, dp) + delta)) {
          level[child] = lc;
          return true;
        }
      }
      return false;
    };
    // The level changes this Passage may make: by `changePercent` one up or down, unless a door it meets is raised or on a long side.
    const optionsNow = (): readonly number[] => {
      // A dead end kept for the Mirror Hall (docs/plans/mirror.md) is reached on the flat, as its Door must lock.
      if (b.mirrorFloor && (b.prisonerRes[parent] || b.prisonerRes[child])) return [0];
      const longSide = halls[parent]!.slots[p.fs]!.long || halls[child]!.slots[p.ts]!.long;
      if (lmax > 0 && !longSide && !raised(parent, dp) && !raised(child, dc) && pick(n, SALT.levelChange, 100) < (t.heights?.changePercent ?? t.levels.changePercent)) {
        const up = pick(n, SALT.levelUp, 2) === 1 ? 1 : -1;
        // docs/plans/delver-heights.md: a taller climb, of up to `maxDrop` levels, then each less.
        const tall = t.heights && t.heights.maxDrop > 1 && pick(n, SALT.drop, 100) < t.heights.dropPercent ? 2 + pick(n, SALT.dropFar, t.heights.maxDrop - 1) : 1;
        if (tall > 1) return [...Array.from({ length: tall }, (_, k) => [up * (tall - k), -up * (tall - k)]).flat(), 0];
        return [up, -up, 0];
      }
      return [0];
    };
    const options = optionsNow();
    // 2026-12-08: a drawn room that cannot settle first tries its other frames (`reframeRoom`), so the Passage meets it at another doorway.
    if (!settle(options) && reframeRoom(b, child, () => settle(optionsNow()))) return;
    // A deep split that cannot settle is made a level deep before it is dropped.
    if (!settle(options)) shallow(b, child);
    if (!settle(options) && !(unwrap(b, child) && settle(options)) && !(b.vastBoth[child] && unwrap(b, child) && settle(options))) {
      if (isGalWall(parent, dp)) gal[parent] = null;
      else gal[child] = null;
      settle([0]);
    }
  });
}
