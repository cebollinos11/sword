/**
 * The ways up and down a ring gallery (docs/plans/free-brushes.md, Stages 8 and 11b), in a rect and in a round Hall, walked by the game's own walkers: a Warband (its anchor and its
 * Soldiers, `stepCrowd` with the Warband brain) chasing a Fighter, and one AI Fighter (`navWalk.ts`). A ring's fills end off the axes, so their ledges run through the fields' cells.
 */
import { describe, expect, it } from 'vitest';
import { walkAll } from '../../mapEditor/navWalk';
import { loadTuningData } from '../../tuning';
import { stepCrowd, walkDistance, walkField, type CrowdState } from '../crowd';
import { arenaTuning, deployWarbands, floorArenaName, floorOf, warbandHomes } from '../delver';
import { battleMapOf } from '../destinations';
import { surfaceHeight } from '../ground';
import { floorNear } from '../levels';
import { CHASE, warbandBrain } from '../warband';
import { onlyGallery, onlyHall } from './index';

const shipped = loadTuningData();
interface Spot {
  readonly x: number;
  readonly z: number;
  readonly s: number;
}
/** The longest a walk may take (s): the longest here is about 30 s. */
const PATIENCE = 60;

describe('a ring gallery, walked', () => {
  for (const hall of ['rect', 'round'] as const)
    it(`in a ${hall} Hall: a Warband and an AI Fighter get from every fill to the Hall's middle, and a Warband back to a Fighter on it`, () => {
      const T = onlyHall(onlyGallery(shipped, 'ring'), hall);
      const [seed, floor] = [3, 7];
      const name = floorArenaName(seed, floor);
      const built = floorOf(T, name)!;
      const t = arenaTuning(T, name);
      const map = battleMapOf(t.battle, name);
      const { arena } = map.field;
      // It never forgets nor turns back: the walk is what is tested.
      const brain = warbandBrain(warbandHomes(built.plan), { ...t.delver, leash: 1e9, forgetSeconds: 1e6 });
      const start = deployWarbands(t, built.plan, built.field, seed, floor, 1);
      const mine = start.squad.map((q) => q === 0);
      const height = (p: Spot) => surfaceHeight(arena, p.s, p.x, p.z);
      const spot = (x: number, z: number, y: number): Spot => ({ x, z, s: floorNear(arena, x, z, y) });

      /** Whether Warband 0, all of it put at `from`, comes within `closeIn` and a Formation's depth of a Fighter standing at `to`, by walking: the anchor and every Soldier. */
      const chases = (from: Spot, to: Spot): boolean => {
        const at = <A,>(a: readonly A[], v: A): A[] => a.map((u, i) => (mine[i] ? v : u));
        const first = <A,>(a: readonly A[], v: A): A[] => a.map((u, q) => (q === 0 ? v : u));
        const { squads, warbands } = start;
        let c: CrowdState = {
          ...start,
          alive: start.alive.map((_, i) => (mine[i] ? 1 : 0)),
          // A hand apart: Soldiers on one point have no way to push off it.
          x: start.x.map((v, i) => (mine[i] ? from.x + 0.05 * (i % 6) : v)),
          z: at(start.z, from.z),
          surface: at(start.surface, from.s),
          squads: { ...squads, x: first(squads.x, from.x), z: first(squads.z, from.z), surface: first(squads.surface, from.s) },
          warbands: { ...warbands!, mode: first(warbands!.mode, CHASE), chased: first(warbands!.chased, 0), seen: first(warbands!.seen, 0) },
        };
        const quarry = { x: to.x, z: to.z, y: height(to), team: 0 as const, slot: 0 };
        const way = walkField(t.battle, map, to.x, to.z, quarry.y);
        for (let tick = 1; tick <= PATIENCE * 60; tick++) {
          c = stepCrowd(c, tick, t.battle, [quarry], map, brain);
          if (tick % 30 !== 0) continue;
          const near = (x: number, z: number, s: number) => walkDistance(way, x, z, s) <= t.delver.closeIn + 4;
          if (near(c.squads.x[0]!, c.squads.z[0]!, c.squads.surface[0]!) && mine.every((m, i) => !m || near(c.x[i]!, c.z[i]!, c.surface[i]!))) return true;
        }
        return false;
      };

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
