/** The Mirror Hall in the Floor generator (docs/plans/mirror.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../../tuning';
import { floorDoors } from './doors';
import { delverFloor } from './generate';

const tuning = loadTuningData();
const SEEDS = Array.from({ length: 12 }, (_, k) => 1000 + 37 * k);

describe('the Mirror Hall', () => {
  it('stands on every Floor 5, judged good, with no Prisoner Hall, in a dead end whose one way in has a Door', () => {
    for (const seed of SEEDS) {
      const { plan, judgement } = delverFloor(tuning, seed, 5);
      expect(judgement.reasons, `seed ${seed}`).toEqual([]);
      const m = plan.markers.mirror!;
      expect(plan.halls.map((h, k) => (h.kind === 'Mirror' ? k : -1)).filter((k) => k >= 0)).toEqual([m.hall]);
      expect(plan.markers.prisoners).toBeUndefined();
      const leads = plan.passages.flatMap((p, n) => (p.a === m.hall || p.b === m.hall ? [n] : []));
      expect(leads).toHaveLength(1);
      expect(floorDoors(plan, tuning.delver.doors).filter((d) => d.passage === leads[0])).toHaveLength(1);
      for (const at of [...plan.markers.posts, ...(plan.markers.caches ?? []), ...plan.markers.pedestals]) expect(at.hall).not.toBe(m.hall);
      for (const p of plan.markers.patrols) expect(p.halls).not.toContain(m.hall);
    }
  }, 120_000);

  it('stands on no other Floor', () => {
    for (const floor of [1, 2, 4, 6, 8]) expect(delverFloor(tuning, 7, floor).plan.markers.mirror).toBeUndefined();
  }, 60_000);
});
