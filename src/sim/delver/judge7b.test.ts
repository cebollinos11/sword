import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../../tuning';
import { fullFloors, noSetPieces } from './flat.testdata';
import { isBossFloor } from './troops';
import { judgeAttempt, judgePlan, planFloor, type FloorPlan } from './index';

/**
 * The judge on Floors with shaped and pillared Halls (Stage 7b): 54 real plans pass it whole, first try. It builds each Floor (about a second
 * apiece), so it has a file of its own and runs beside `judge.test.ts` (Vitest runs files in parallel, the tests within one in turn).
 */
// Full-length Floors (`fullFloors`, issue #135's tierRooms off), with Stage 7f's set pieces off (`noSetPieces`): these cases were found on 7b's Floors.
const tuning7b = noSetPieces(fullFloors(loadTuningData()));
const tb = tuning7b.delver.floor;
const size = tuning7b.battle.field.size;
/** The first attempt's plan of each of seeds 1 to 6 of Floors 1 to 9. */
const plans: FloorPlan[] = [];
for (let seed = 1; seed <= 6; seed++) for (let floor = 1; floor <= 9; floor++) plans.push(planFloor(tb, seed, floor, 0, isBossFloor(tuning7b.delver, floor)));

describe('the judge on Floors with shaped and pillared Halls (Stage 7b)', () => {
  it('passes 7b Floors first try on 54 plans (seeds 1 to 6 of Floors 1 to 9), with every shape and both layouts among them', () => {
    const shapes = new Set<string>();
    const layouts = new Set<string>();
    for (const plan of plans) {
      for (const h of plan.halls) {
        shapes.add(h.shape);
        if (h.layout) layouts.add(h.layout);
      }
      expect(judgePlan(tb, plan, size)).toEqual([]);
      const { reasons } = judgeAttempt(tuning7b, plan);
      expect(reasons, `Floor ${plan.floor} of seed ${plan.seed}`).toEqual([]);
    }
    expect([...shapes].sort()).toEqual(['L', 'T', 'cross', 'rect', 'ring']);
    expect([...layouts].sort()).toEqual(['colonnade', 'grid']);
  }, 600_000);
});
