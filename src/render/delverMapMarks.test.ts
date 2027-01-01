import { describe, expect, it } from 'vitest';
import { delverMapMarks, markLabel } from './delverMapMarks';
import { loadTuningData } from '../tuning';
import { createMatch, keyPickup } from '../sim';
import { floorOf } from '../sim/delver';
import { emptyReveal } from '../sim/delver/reveal';
import { canLetter, textPixels } from './parchment';

describe('markLabel', () => {
  it('writes each special Hall by name, faded when spent, looted or sealed', () => {
    expect(markLabel({ type: 'stairs', x: 0, z: 0, open: true })).toEqual({ text: 'Exit', faded: false });
    expect(markLabel({ type: 'stairs', x: 0, z: 0, open: false })).toEqual({ text: 'Exit (sealed)', faded: true });
    expect(markLabel({ type: 'boss', x: 0, z: 0 })).toEqual({ text: 'Boss Room', faded: false });
    expect(markLabel({ type: 'mirror', x: 0, z: 0 })).toEqual({ text: 'Mirror Room', faded: false });
    expect(markLabel({ type: 'fire', x: 0, z: 0, spent: false })).toEqual({ text: 'Campfire', faded: false });
    expect(markLabel({ type: 'fire', x: 0, z: 0, spent: true })).toEqual({ text: 'Campfire', faded: true });
    expect(markLabel({ type: 'treasure', x: 0, z: 0, lying: true })).toEqual({ text: 'Treasure Room', faded: false });
    expect(markLabel({ type: 'treasure', x: 0, z: 0, lying: false })).toEqual({ text: 'Treasure Room', faded: true });
  });
});

describe('a Key on the maps (docs/plans/keys.md)', () => {
  it('marks every Key lying, revealed or not, and none once taken', () => {
    const tuning = loadTuningData();
    const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0] });
    const plan = floorOf(tuning, m.arena)!.plan;
    const lying = keyPickup(0, 'Exit Key', { x: 3, y: 0, z: 5 });
    const status = { gateOpen: false, restUsed: [], pickups: [lying, { ...keyPickup(1, 'Cell Key', { x: 1, y: 0, z: 1 }), taken: true }] };
    expect(delverMapMarks(plan, emptyReveal(plan), status, 0).filter((k) => k.type === 'key')).toEqual([{ type: 'key', x: 3, z: 5, key: 'Exit Key' }]);
    expect(markLabel({ type: 'key', x: 0, z: 0, key: 'Cell Key' })).toEqual({ text: 'Cell Key', faded: false });
  });
});

describe('the maps\' bitmap font', () => {
  it('can letter every label, a pixel between glyphs', () => {
    for (const text of ['Exit', 'Exit (sealed)', 'Boss Room', 'Mirror Room', 'Campfire', 'Treasure Room', 'Nothing explored yet']) expect(canLetter(text), text).toBe(true);
    expect(textPixels('Exit').width).toBe(3 + 1 + 3 + 1 + 3 + 1 + 3);
    expect(textPixels('I').dots).toHaveLength(9);
  });
});
