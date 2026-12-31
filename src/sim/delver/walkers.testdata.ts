/** The game's own walkers on a Delver Floor, for the tests of the ways round its Halls: one Warband (its anchor and its Soldiers, `stepCrowd` with the Warband brain) chasing a Fighter. */
import type { TuningData } from '../../tuning';
import { stepCrowd, walkDistance, walkField, type CrowdState } from '../crowd';
import { arenaTuning, deployWarbands, floorArenaName, floorOf, warbandHomes } from '../delver';
import { battleMapOf } from '../destinations';
import { surfaceHeight } from '../ground';
import { floorNear } from '../levels';
import { CHASE, warbandBrain } from '../warband';

export interface Spot {
  readonly x: number;
  readonly z: number;
  readonly s: number;
}
/** The longest a walk may take (s): the longest here is about 30 s. */
const PATIENCE = 60;

/** Floor `floor` of seed `seed` under `T`, built, and a Warband of it to walk. */
export function floorWalker(T: TuningData, seed: number, floor: number) {
  const name = floorArenaName(seed, floor);
  const built = floorOf(T, name)!;
  const t = arenaTuning(T, name);
  const map = battleMapOf(t.battle, name);
  const { arena } = map.field;
  // It never forgets nor turns back: the walk is what is tested.
  const brain = warbandBrain(warbandHomes(built.plan), { ...t.delver, leash: 1e9, forgetSeconds: 1e6 });
  const start = deployWarbands(t, built.plan, built.field, seed, floor, 1);
  const mine = start.squad.map((q) => q === 0);
  /** A band of more than three stands in line in a Passage, each one 2 m behind the last. */
  const queue = 2 * Math.max(0, mine.filter(Boolean).length - 3);
  const height = (p: Spot) => surfaceHeight(arena, p.s, p.x, p.z);
  const spot = (x: number, z: number, y: number): Spot => ({ x, z, s: floorNear(arena, x, z, y) });

  /** Whether Warband 0, all of it put at `from`, comes within `within` (`closeIn` and a Formation's depth; more by `queue` for a big band) of a Fighter standing at `to`, by walking: the anchor and every Soldier. */
  const chases = (from: Spot, to: Spot, within = t.delver.closeIn + 4): boolean => {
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
      const near = (x: number, z: number, s: number) => walkDistance(way, x, z, s) <= within + queue;
      if (near(c.squads.x[0]!, c.squads.z[0]!, c.squads.surface[0]!) && mine.every((m, i) => !m || near(c.x[i]!, c.z[i]!, c.surface[i]!))) return true;
    }
    return false;
  };
  return { built, t, arena, height, spot, chases };
}
