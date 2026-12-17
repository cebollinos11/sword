import { describe, expect, it } from 'vitest';
import { LOOKS, moteSeed, pillarLight, restoreBursts, ringAt } from './restoreEffects';

const fighters = [{ position: { x: 1, z: 2 }, y: 0 }, { position: { x: 5, z: 6 }, y: 1 }];
const item = { name: 'Health Potion', rarity: 'Common' } as const;

describe('restoreBursts', () => {
  it('a Rest and a Health Potion heal, a Revived revives, each at its Fighter', () => {
    expect(restoreBursts([{ type: 'Rested', fighter: 1, healed: 4 }], fighters)).toEqual([{ kind: 'heal', at: { x: 5, y: 1, z: 6 } }]);
    expect(restoreBursts([{ type: 'ItemUsed', fighter: 0, item, effect: 'healFull' }], fighters)).toEqual([{ kind: 'heal', at: { x: 1, y: 0, z: 2 } }]);
    expect(restoreBursts([{ type: 'Revived', fighter: 0, fire: -2 }], fighters)).toEqual([{ kind: 'revive', at: { x: 1, y: 0, z: 2 } }]);
  });
  it('other events, other Consumables and unknown Fighters make nothing', () => {
    expect(restoreBursts([{ type: 'ItemUsed', fighter: 0, item, effect: 'revealFloor' }, { type: 'Rested', fighter: 9, healed: 1 }], fighters)).toEqual([]);
  });
});

describe('restore looks', () => {
  it('a ring widens to its size and fades out; the pillar flares and fades', () => {
    expect(ringAt('heal', 0).light).toBe(1);
    expect(ringAt('revive', 10)).toEqual({ radius: LOOKS.revive.ring, light: 0 });
    expect(ringAt('revive', 0.3).radius).toBeGreaterThan(ringAt('revive', 0.1).radius);
    expect(pillarLight(0)).toBe(1);
    expect(pillarLight(0.7)).toBeLessThan(1);
    expect(pillarLight(5)).toBe(0);
  });
  it('a mote is the same every time and stays in range', () => {
    expect(moteSeed(7)).toEqual(moteSeed(7));
    const m = moteSeed(3);
    expect(m.radius).toBeGreaterThan(0);
    expect(m.delay).toBeLessThan(0.35);
  });
});
