import { loadTuningData, type TuningData } from '../../tuning';
import type { DelverFloor } from './generate';
import { planFloor, type FloorPlan } from './plan';
import { floorTuningOf, isBossFloor, tierOf } from './troops';
import type { CrowdState } from '../crowd';
import { deployWarbands } from './warbands';
import { floorArenaName, floorOf } from './world';
import { fullFloors, noPrisoners, noStairsGuard } from './flat.testdata';

/**
 * What the Warband tests share (`warbands.test.ts`, `warbandRanks.test.ts`, `warbandPrisoner.test.ts`): the Tuning they run on and `deal`, which
 * builds each Floor once per test file and deploys its Warbands. The cases are split over three files so they run side by side (Vitest runs
 * files in parallel, the tests within one in turn); each file builds the Floors it needs.
 */

/** With no giant (docs/plans/delver-giants.md; `delverGiants.test.ts` has them): the cases hold every Warband to its template, in whose place a giant stands alone. */
function noGiants(t: TuningData): TuningData {
  const { giants: _giants, ...delver } = t.delver;
  return { ...t, delver };
}

// Full-length Floors (`fullFloors`, issue #135's tierRooms off): the cases are written against 20-Hall Floors.
/** With no Prisoner Hall (`noPrisoners`), so the cage's guard joins no Crowd but the cases that force one (`onlyPrisoner`), and no guard at the Stairs (`warbandStairs.test.ts` puts it back). */
export const tuning = noGiants(noStairsGuard(noPrisoners(fullFloors(loadTuningData()))));
export const SEEDS = [1, 7, 42];
export const TIMEOUT = 120_000;
/** The bundled Tuning with no elite posts: the Stage 3 tests that pin one Warband's Soldiers or HP to its template run on it. */
export const noElites: TuningData = { ...tuning, delver: { ...tuning.delver, elitePosts: 0 } };

/** The bundled Tuning with 1.5 Soldiers per extra party Fighter, so the fractional (seeded chance) part of the party scaling is exercised. */
export const fractional: TuningData = { ...tuning, delver: { ...tuning.delver, perPlayerSoldiers: 1.5 } };

/**
 * Tunings that change only how Warbands are dealt, never the Floor: `elitePosts`, `perPlayerSoldiers`, `postFill` and `patrolFill` are read by
 * `warbands.ts` alone, so these deal on `tuning`'s own Floors (the same bytes) instead of building their own.
 */
const SAME_FLOORS = new Set<TuningData>([noElites, fractional]);

/** Every Floor a test file builds, per Tuning Data, kept for the whole file: a Floor takes about a second to build and many tests deal on the same one, more than `floorOf`'s `KEPT_FLOORS`. */
const kept = new Map<TuningData, Map<string, DelverFloor>>();

/** The built Floor `name` under `base`, built once per test file. */
function keptFloor(base: TuningData, name: string): DelverFloor {
  let floors = kept.get(base);
  if (!floors) kept.set(base, (floors = new Map()));
  let built = floors.get(name);
  if (!built) floors.set(name, (built = floorOf(base, name)!));
  return built;
}

/** The Floor `floor` of Run `seed`: its Tuning Data (`arenaTuning`'s), plan and Battlefield, and the Crowd deployed for a party of `humans`. */
export function deal(seed: number, floor: number, humans = 1, base: TuningData = tuning) {
  const built = keptFloor(SAME_FLOORS.has(base) ? tuning : base, floorArenaName(seed, floor));
  const t: TuningData = { ...base, battle: built.battle };
  return { t, plan: built.plan, field: built.field, crowd: deployWarbands(t, built.plan, built.field, seed, floor, humans) };
}

/**
 * The first attempt's plan of Floor `floor` of Run `seed` under `tuning`, without building the Floor (milliseconds, not a second): for the
 * cases that read the plan alone. It is the plan the built Floor has whenever that passes the judge first try, as nearly every Floor does.
 */
export const planOf = (seed: number, floor: number): FloorPlan =>
  planFloor(floorTuningOf(tuning.delver, floor), seed, floor, 0, isBossFloor(tuning.delver, floor), tierOf(tuning.delver, floor));

export const FACINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
/** The index into `plan.markers.patrols[loop].halls` a patrol starts at: the first not a Fight Hall nor the Stairs', else 0. */
export const startPoint = (plan: FloorPlan, loop: number): number => Math.max(0, plan.markers.patrols[loop]!.halls.findIndex((h) => plan.halls[h]!.kind !== 'Fight' && plan.halls[h]!.kind !== 'Stairs'));
export const startHall = (plan: FloorPlan, loop: number): number => plan.markers.patrols[loop]!.halls[startPoint(plan, loop)]!;
export const members = (crowd: ReturnType<typeof deal>['crowd'], q: number) => crowd.squad.map((s, i) => (s === q ? i : -1)).filter((i) => i >= 0);

/** The Troop Rarity of Soldier `i`'s Prefab. */
export const rarityOf = (t: TuningData, crowd: CrowdState, i: number) => t.delver.troops[t.battle.troops[crowd.troop[i]!]!.prefab!]!.rarity;
