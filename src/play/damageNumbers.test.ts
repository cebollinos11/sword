import { describe, expect, it } from 'vitest';
import type { MatchEvent, SimEvent, SimState } from '../sim';
import { damageNumbersFor, damageText, forgeFloatsFor, xpNumbersFor } from './damageNumbers';
import { gradeCss } from '../render/gradeColours';

const fighters = [{ position: { x: 1, z: 2 }, y: 0, size: { height: 2 } }, { position: { x: 5, z: 6 }, y: 0, size: { height: 2 } }] as unknown as SimState['fighters'];
const point = { x: 3, y: 1, z: 4 };

describe('damageNumbersFor', () => {
  it('numbers damage at the contact point, marking the local Fighter', () => {
    const events = [
      { type: 'Hit', attacker: 0, defender: 1, damage: 12, point },
      { type: 'DaggerHit', thrower: 1, defender: 0, damage: 5, point },
    ] as unknown as SimEvent[];
    expect(damageNumbersFor(events, fighters, 0).map((n) => [n.amount, n.mine])).toEqual([[12, false], [5, true]]);
  });

  it('shows nothing for a blow that deals no damage', () => {
    const events = [{ type: 'Hit', attacker: 0, defender: 1, damage: 0, point }, { type: 'Land', fighter: 0, height: 1, damage: 0 }] as unknown as SimEvent[];
    expect(damageNumbersFor(events, fighters, 0)).toEqual([]);
  });

  it('marks a Heavy Blow\'s number with a "!", and only a Heavy Blow\'s', () => {
    const events = [
      { type: 'Hit', attacker: 0, defender: 1, damage: 25.6, point, heavy: true },
      { type: 'Hit', attacker: 1, defender: 0, damage: 7.2, point, heavy: false },
      { type: 'KickLanded', attacker: 0, defender: 1, damage: 4, point },
    ] as unknown as SimEvent[];
    expect(damageNumbersFor(events, fighters, 0).map(damageText)).toEqual(['26!', '7', '4']);
  });

  it('puts a landing over the Fighter', () => {
    const events = [{ type: 'Land', fighter: 1, height: 9, damage: 20 }] as unknown as SimEvent[];
    expect(damageNumbersFor(events, fighters, 0)[0]!.point).toEqual({ x: 5, y: 1.6, z: 6 });
  });
});

describe('forgeFloatsFor', () => {
  it('floats the new Grade in its colour over a combine, or "Shattered" when both were lost', () => {
    const at = { x: 1, y: 0.5, z: 2 };
    const item = { name: 'Whetstone', grade: 2 } as const;
    expect(forgeFloatsFor([{ type: 'ItemCombined', fighter: 0, item, result: { name: 'Whetstone', grade: 3 }, at }])).toEqual([
      { point: { x: 1, y: 2.5, z: 2 }, text: '+3!', className: 'damage-number forge graded', colour: '#ff8a1f' },
    ]);
    expect(forgeFloatsFor([{ type: 'ItemCombined', fighter: 0, item, result: { name: 'Whetstone', grade: 20 }, at }])[0]).toMatchObject({ text: '+20!', className: 'damage-number forge graded', colour: gradeCss(20) });
    expect(forgeFloatsFor([{ type: 'ItemCombined', fighter: 0, item, result: null, at }])[0]).toMatchObject({ text: 'Shattered', className: 'damage-number forge failed' });
    expect(forgeFloatsFor([{ type: 'ItemCombined', fighter: 0, item: { name: 'Halberd', grade: 1, enchants: [item] }, result: { name: 'Halberd', grade: 1, enchants: [{ name: 'Whetstone', grade: 3 }] }, enchant: item, socket: 0, at }])[0]).toMatchObject({ text: 'Raised!' });
  });
});

describe('xpNumbersFor (docs/plans/delver-xp.md)', () => {
  it('floats "+N XP" over where each fallen lay, one per kill, in event order, and nothing for no XP', () => {
    const events = [
      { type: 'XpGained', amount: 25, total: 25, at: { x: 1, y: 0, z: 2 } },
      { type: 'Rested', fighter: 0, fire: 0, healed: [] },
      { type: 'XpGained', amount: 150, total: 175, at: { x: 3, y: 1, z: 4 } },
      { type: 'XpGained', amount: 0, total: 175, at: { x: 0, y: 0, z: 0 } },
    ] as unknown as MatchEvent[];
    expect(xpNumbersFor(events)).toEqual([
      { point: { x: 1, y: 1.6, z: 2 }, text: '+25 XP' },
      { point: { x: 3, y: 2.6, z: 4 }, text: '+150 XP' },
    ]);
    expect(xpNumbersFor([])).toEqual([]);
  });
});
