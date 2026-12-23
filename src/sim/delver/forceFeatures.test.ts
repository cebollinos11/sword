/** The dev Feature Run's tuning (`forceFeatures`): it forces what it names, leaves the rest, and every Floor of a Run still generates with all of it forced. */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../../tuning';
import { noRoomCount } from './flat.testdata';
import { delverFloor, forceFeatures, onlyLava, onlyPillars } from './index';

const tuning = loadTuningData();

describe('forceFeatures', () => {
  it('leaves the tuning as it is with nothing forced, and composes the only* looks', () => {
    expect(forceFeatures(tuning, {})).toBe(tuning);
    expect(forceFeatures(tuning, { pillars: 'octagon', lava: 'round' })).toEqual(onlyLava(onlyPillars(tuning, 'octagon'), 'round'));
  });

  it('generates every Floor of a Run with every feature forced at once', { timeout: 120_000 }, () => {
    const forced = forceFeatures(tuning, { pillars: 'diamond', lava: 'bend', dais: 'roundStep', gallery: 'ring', pit: 'round', hall: 'octagon' });
    const floors = tuning.delver.tiers * tuning.delver.floorsPerTier;
    for (let floor = 1; floor <= floors; floor++) expect(() => delverFloor(forced, 7, floor)).not.toThrow();
  });

  it("deals what it forces: a Run's Halls hold octagon pillars and round lava, and no square pillars or other lava", { timeout: 120_000 }, () => {
    const forced = forceFeatures(tuning, { pillars: 'octagon', lava: 'round' });
    const halls = [1, 2, 3].flatMap((floor) => delverFloor(forced, 2, floor).plan.halls);
    expect(halls.some((h) => h.pillarShape === 'octagon')).toBe(true);
    expect(halls.some((h) => h.lava?.shape === 'round')).toBe(true);
    // A pit's corner columns are part of it, always square.
    for (const h of halls) if (h.pillars.length > 0 && h.feature?.kind !== 'room' && h.feature?.kind !== 'pit') expect(h.pillarShape).toBe('octagon');
    // Lava beside a gallery (docs/plans/delver-heights.md) is a trough or a river.
    for (const h of halls) if (h.lava && !h.gallery && h.lava.kind !== 'room' && h.lava.kind !== 'cross') expect(h.lava.shape).toBe('round');
  });

  it('gives a spiral Ramp to a gallery where one fits (seed 11, Floor 1 has one)', () => {
    const halls = delverFloor(forceFeatures(noRoomCount(tuning), { gallery: 'spiral' }), 11, 1).plan.halls;
    expect(halls.some((h) => h.gallery?.spiral !== undefined)).toBe(true);
  });
});
