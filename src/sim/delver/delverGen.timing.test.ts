/**
 * The Floor generator's budgets (docs/plans/delver.md), over the 500 Floors `delverGen.slow.test.ts` soaks: a Floor is built on the main thread
 * while the screen is dark, so a slow one is a longer wait for the Player. Timings, so in the "timing" project (`vite.config.ts`), which runs alone:
 * beside the slow tier's other files the same Floors take up to twice as long.
 */
import { describe, expect, it } from 'vitest';
import { MapCompileError } from '../../map/compile';
import { loadTuningData } from '../../tuning';
import { navMesh } from '../nav';
import { runPick } from '../dungeon';
import { buildFloor, isBossFloor, judgeFields, judgePlan, planFloor } from './index';
import { floorTuningOf, tierOf } from './troops';

const tuning = loadTuningData();
const PAIRS = 500;
const NAV_FLOORS = 20;
/** The budgets (ms), on the machine of the plans' measurements. */
const BUILD_MEAN_MS = 800;
const BUILD_MAX_MS = 2000;
/** Stage 7c: 500 (was 300): the shortcut jump Link search runs over every tier, rim and dais edge. */
const NAV_MEAN_MS = 500;

const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);

describe('the Floor generator, timed alone', () => {
  it(`plans, builds and judges ${PAIRS} Floors within ${BUILD_MEAN_MS} ms on average and ${BUILD_MAX_MS} ms at most, and their navmesh within ${NAV_MEAN_MS} ms`, () => {
    /** ms of each Floor's passing attempt, and of the navmesh of the first `NAV_FLOORS`. */
    const total: number[] = [];
    const nav: number[] = [];
    for (let k = 0; k < PAIRS; k++) {
      const seed = runPick(0x5eed, 0, k, 0, 0x1_0000_0000);
      const floor = 1 + (k % 9);
      const ft = floorTuningOf(tuning.delver, floor);
      for (let attempt = 0; attempt < tuning.delver.floor.maxAttempts; attempt++) {
        const t0 = performance.now();
        const plan = planFloor(ft, seed, floor, attempt, isBossFloor(tuning.delver, floor), tierOf(tuning.delver, floor));
        if (judgePlan(ft, plan, tuning.battle.field.size, tuning.battle).length > 0) continue;
        let built: ReturnType<typeof buildFloor>;
        try {
          built = buildFloor(tuning, plan);
        } catch (e) {
          // A reroll, as in `delverFloor`.
          if (!(e instanceof MapCompileError)) throw e;
          continue;
        }
        if (judgeFields(ft, built).length > 0) continue;
        const t1 = performance.now();
        total.push(t1 - t0);
        if (nav.length < NAV_FLOORS) {
          navMesh(built.field.arena, { ...tuning, battle: built.battle });
          nav.push(performance.now() - t1);
        }
        break;
      }
    }
    const [build, slowest, mesh] = [mean(total), Math.max(...total), mean(nav)];
    console.log(`Floor builds: mean ${build.toFixed(0)} ms, max ${slowest.toFixed(0)} ms over ${total.length}; navMesh: mean ${mesh.toFixed(0)} ms, max ${Math.max(...nav).toFixed(0)} ms over ${nav.length}`);
    expect(total.length, 'Floors that passed').toBe(PAIRS);
    expect(build, 'mean ms of a build').toBeLessThanOrEqual(BUILD_MEAN_MS);
    expect(slowest, 'ms of the slowest build').toBeLessThanOrEqual(BUILD_MAX_MS);
    expect(mesh, 'mean ms of a navmesh').toBeLessThanOrEqual(NAV_MEAN_MS);
  }, 1_200_000);
});
