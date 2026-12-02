/**
 * `planFloor`'s step 5 (docs/plans/delver.md, Stages 6 and 7a): each Passage's geometry and door heights, and the doors each Hall lists.
 */
import type { Side } from '../../../map/source';
import { LEVEL_RISE } from '../dims';
import { SIDES } from '../lattice';
import type { DelverPassage } from '../plan';
import type { FloorBuilder } from './builder';

/**
 * 5. A Passage's geometry: its pieces from the route and the Halls' final rects, with the heights of its doors. A Hall's doors list only the Passages
 * attached at its floor at a side's centre: a gallery's wall is cut by the Passage's own doorway, and so is a great hall's long side.
 */
export function cutPassages(b: FloorBuilder): void {
  const { halls, passages, w, raised, doorLevel, planOf } = b;
  b.doors = halls.map(() => ({}) as Record<Side, number>);
  const doors = b.doors;
  b.heights = passages.map((p) => {
    const da = halls[p.a]!.slots[p.sa]!.d;
    const db = halls[p.b]!.slots[p.sb]!.d;
    if (!halls[p.a]!.slots[p.sa]!.long && !raised(p.a, da)) doors[p.a]![SIDES[da]!] = w;
    if (!halls[p.b]!.slots[p.sb]!.long && !raised(p.b, db)) doors[p.b]![SIDES[db]!] = w;
    return { ya: doorLevel(p.a, da) * LEVEL_RISE, yb: doorLevel(p.b, db) * LEVEL_RISE };
  });
  b.plannedPassages = passages.map((_, n): DelverPassage => planOf(n));
}
