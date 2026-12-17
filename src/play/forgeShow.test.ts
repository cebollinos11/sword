import { describe, expect, it } from 'vitest';
import type { ItemCombinedEvent } from '../sim';
import { FORGE_TIMING, FORGE_TIMING_REDUCED, forgeColour, forgeWords } from './forgeShow';

const at = { x: 0, y: 0, z: 0 };
const combined = (result: ItemCombinedEvent['result'], enchant?: ItemCombinedEvent['enchant']): ItemCombinedEvent => ({
  type: 'ItemCombined',
  fighter: 0,
  item: { name: 'Whetstone', rarity: 'Common' },
  result,
  ...(enchant && { enchant }),
  at,
});

describe('the forge (docs/plans/delver.md, "Enchanting Weapons")', () => {
  it('names the reveal: the new Rarity, an enchantment, or both lost', () => {
    expect(forgeWords(combined({ name: 'Whetstone', rarity: 'Rare' }))).toEqual({ title: 'Rare!', sub: 'Whetstone · Rare' });
    const sword = { name: 'Longsword', rarity: 'Common' } as const;
    const whetstone = { name: 'Whetstone', rarity: 'Rare' } as const;
    expect(forgeWords(combined({ ...sword, enchants: [whetstone] }, whetstone))).toEqual({ title: 'Enchanted!', sub: 'Enchanted Longsword' });
    expect(forgeWords(combined(null))).toEqual({ title: 'Shattered', sub: 'Both items are lost' });
    expect(forgeWords(combined(null, whetstone)).sub).toBe('The Weapon and the Relic are lost');
  });

  it('shines in the made Rarity, violet for an enchantment, and not at all when both are lost', () => {
    expect(forgeColour(combined({ name: 'Whetstone', rarity: 'Legendary' }))).toBe('#ff8a1f');
    expect(forgeColour(combined({ name: 'Longsword', rarity: 'Common' }, { name: 'Whetstone', rarity: 'Common' }))).toBe('#c79bff');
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
