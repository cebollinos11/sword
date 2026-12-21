import { describe, expect, it } from 'vitest';
import type { ItemCombinedEvent } from '../sim';
import { FORGE_TIMING, FORGE_TIMING_REDUCED, forgeColour, forgeWords } from './forgeShow';

const at = { x: 0, y: 0, z: 0 };
const combined = (result: ItemCombinedEvent['result'], enchant?: ItemCombinedEvent['enchant']): ItemCombinedEvent => ({
  type: 'ItemCombined',
  fighter: 0,
  item: { name: 'Whetstone', grade: 1 },
  result,
  ...(enchant && { enchant }),
  at,
});

describe('the forge (docs/plans/delver.md, "Enchanting Weapons")', () => {
  it('names the reveal: the new Grade, an enchantment, or both lost', () => {
    expect(forgeWords(combined({ name: 'Whetstone', grade: 2 }))).toEqual({ title: '+2!', sub: 'Whetstone +2' });
    expect(forgeWords(combined({ name: 'Longsword', grade: 7, enchants: [{ name: 'Whetstone', grade: 2 }] }))).toEqual({ title: '+7!', sub: 'Longsword +7 · 1/7 Relics' });
    const sword = { name: 'Longsword', grade: 1 } as const;
    const whetstone = { name: 'Whetstone', grade: 2 } as const;
    expect(forgeWords(combined({ ...sword, enchants: [whetstone] }, whetstone))).toEqual({ title: 'Enchanted!', sub: 'Longsword · 1/1 Relic' });
    expect(forgeWords(combined(null))).toEqual({ title: 'Shattered', sub: 'Both items are lost' });
    expect(forgeWords(combined(null, whetstone)).sub).toBe('The Weapon and the Relic are lost');
    // A socket raise (docs/plans/item-grades.md, Stage 3): the Relic as raised, or the whole Weapon lost.
    expect(forgeWords({ ...combined({ ...sword, enchants: [{ name: 'Whetstone', grade: 3 }] }, whetstone), socket: 0 })).toEqual({ title: 'Raised!', sub: 'Whetstone +3' });
    expect(forgeWords({ ...combined(null, whetstone), socket: 0 }).sub).toBe('The Weapon and all its Relics are lost');
  });

  it('shines in the made Grade, violet for an enchantment, and not at all when both are lost', () => {
    expect(forgeColour(combined({ name: 'Whetstone', grade: 3 }))).toBe('#ff8a1f');
    expect(forgeColour(combined({ name: 'Longsword', grade: 1 }, { name: 'Whetstone', grade: 1 }))).toBe('#c79bff');
    expect(forgeColour(combined(null))).toBeNull();
  });

  it('strikes harder each time and reveals only after the last strike, reduced motion too', () => {
    for (const t of [FORGE_TIMING, FORGE_TIMING_REDUCED]) {
      const last = t.strikes.at(-1)!;
      expect(t.reveal).toBeGreaterThan(last.at);
      expect(t.strikes.every((s, k) => k === 0 || (s.at > t.strikes[k - 1]!.at && s.power > t.strikes[k - 1]!.power))).toBe(true);
      expect(t.strikes[0]!.at).toBeGreaterThanOrEqual(t.gather);
    }
  });
});
