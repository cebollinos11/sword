import { describe, expect, it } from 'vitest';
import type { ItemCombinedEvent } from '../sim';
import { MAX_STRIKE_WINDOW } from '../tuning';
import { bandWidth, FORGE_TIMING, forgeColour, forgeWords, judgeStrike, ringGone, ringRadius, STRIKES } from './forgeShow';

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

  it('strikes harder and quicker each time, each ring appearing only once the strike before is over, at the widest window', () => {
    expect(STRIKES).toHaveLength(3);
    expect(STRIKES[0]!.at - STRIKES[0]!.lead).toBeGreaterThanOrEqual(FORGE_TIMING.gather);
    STRIKES.forEach((s, k) => {
      expect(MAX_STRIKE_WINDOW / 2).toBeLessThan(s.lead);
      // Let by, the ring is still closing past its window (a press then is too late), and gone before the round starts over.
      expect(ringGone(s)).toBeGreaterThan(s.at + MAX_STRIKE_WINDOW / 2);
      expect(judgeStrike(s, ringGone(s) - 1, MAX_STRIKE_WINDOW)).toBe('late');
      expect(ringRadius(s, ringGone(s))).toBe(1);
      const last = STRIKES[k - 1];
      if (!last) return;
      expect(s.power).toBeGreaterThan(last.power);
      expect(s.lead).toBeLessThan(last.lead);
      expect(s.at - s.lead).toBeGreaterThanOrEqual(last.at + MAX_STRIKE_WINDOW / 2);
    });
  });

  it('lands a press inside the window alone, and takes none before the ring appears', () => {
    const s = { at: 1000, lead: 500, power: 1 };
    expect([499, 500, 899, 900, 1000, 1100, 1101].map((ms) => judgeStrike(s, ms, 200))).toEqual([null, 'early', 'early', 'hit', 'hit', 'hit', 'late']);
  });

  it('draws the band exactly as wide as the window: the ring is inside it when a press would land', () => {
    const s = STRIKES[1]!;
    const middle = ringRadius(s, s.at);
    expect(ringRadius(s, s.at - 100) - middle).toBeCloseTo(bandWidth(s, 200) / 2);
    expect(middle - ringRadius(s, s.at + 100)).toBeCloseTo(bandWidth(s, 200) / 2);
  });
});
