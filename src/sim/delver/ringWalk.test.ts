/**
 * The ways up and down a ring gallery (docs/plans/free-brushes.md, Stages 8 and 11b), in a rect and in a round Hall, walked by the game's own walkers: a Warband (its anchor and its
 * Soldiers, `stepCrowd` with the Warband brain) chasing a Fighter, and one AI Fighter (`navWalk.ts`). A ring's fills end off the axes, so their ledges run through the fields' cells.
 */
import { describe, expect, it } from 'vitest';
import { walkAll } from '../../mapEditor/navWalk';
import { loadTuningData } from '../../tuning';
import { noRoomCount } from './flat.testdata';
import { onlyGallery, onlyHall } from './index';
import { floorWalker } from './walkers.testdata';

/** Fewer drawn rooms (`noRoomCount`), so the pinned Floors hold what these tests look for. */
const shipped = noRoomCount(loadTuningData());

describe('a ring gallery, walked', () => {
  for (const hall of ['rect', 'round'] as const)
    it(`in a ${hall} Hall: a Warband and an AI Fighter get from every fill to the Hall's middle, and a Warband back to a Fighter on it`, () => {
      const T = onlyHall(onlyGallery(shipped, 'ring'), hall);
      const [seed, floor] = [3, 7];
      const { built, t, arena, height, spot, chases } = floorWalker(T, seed, floor);
      const rings = built.plan.halls.filter((h) => h.gallery?.ring).slice(0, 2);
      expect(rings.length).toBe(2);
      for (const h of rings) {
        const g = h.gallery!;
        expect(!!g.rim).toBe(hall === 'round');
        const centre = spot(h.cx, h.cz, h.y);
        const fills = [...g.ring!, ...(g.rim ?? [])].map((o) => spot(o.reduce((a, q) => a + q.x, 0) / o.length, o.reduce((a, q) => a + q.z, 0) / o.length, g.y));
        // And the far end of the last Deck, open in a round Hall: the way down turns back on itself there.
        const last = g.wrap!.decks[g.wrap!.decks.length - 1]!;
        const ends = [last.x0 + 1.5, last.x1 - 1.5].flatMap((x) => [last.z0 + 2, last.z1 - 2].map((z) => spot(x, z, g.y)));
        for (const p of [...fills, ...ends]) {
          expect(height(p)).toBeCloseTo(g.y, 6);
          const here = `${h.id} (${p.x}, ${p.z})`;
          expect(chases(p, centre), `${here}: a Warband down`).toBe(true);
          const leg = walkAll({ ...T, battle: t.battle }, arena, { x: p.x, z: p.z, y: g.y }, [{ label: 'the middle', x: centre.x, z: centre.z, y: h.y }])[0]!;
          expect(leg.outcome, `${here}: a Fighter down`).toBe('arrived');
        }
        for (const p of fills) expect(chases(centre, p), `${h.id} (${p.x}, ${p.z}): a Warband up`).toBe(true);
      }
    }, 300_000);
});
