import { describe, expect, it } from 'vitest';
import { effectMultiplier, RELIC_EFFECTS, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, SCALED_LIMITS, type RelicEffect } from '../tuning';
import { foldMods, NO_MODS, scaleEffects } from './mods';
import { pow } from '../math';

const fold = (...effects: Partial<Record<RelicEffect, number>>[]) => foldMods(effects.map((e) => ({ effects: e })));
const isMultiplier = (key: RelicEffect) => (RELIC_MULTIPLIERS as readonly string[]).includes(key);

describe('foldMods', () => {
  it('gives NO_MODS for no Relics: multipliers 1, additions 0', () => {
    expect(fold()).toEqual(NO_MODS);
    for (const key of RELIC_EFFECTS) expect(NO_MODS[key]).toBe(isMultiplier(key) ? 1 : 0);
  });

  it('changes exactly the field an effect names', () => {
    for (const key of RELIC_EFFECTS) {
      const value = isMultiplier(key) ? 1.5 : 2;
      expect(fold({ [key]: value })).toEqual({ ...NO_MODS, [key]: value });
    }
  });

  it('multiplies multipliers and adds additions', () => {
    expect(fold({ damage: 1.5 }, { damage: 0.5 }, { damage: 2 }).damage).toBeCloseTo(1.5);
    expect(fold({ daggers: 1 }, { daggers: 2 }).daggers).toBe(3);
    expect(fold({ maxHp: 0.2 }, { maxHp: 0.1 }).maxHp).toBeCloseTo(0.3);
    expect(fold({ healOnKill: 5 }, { healOnKill: 10 }).healOnKill).toBe(15);
  });

  it('counts a Relic equipped twice twice', () => {
    const r = { effects: { damage: 1.1, maxHp: 0.1 } };
    const twice = foldMods([r, r]);
    expect(twice.damage).toBeCloseTo(1.21);
    expect(twice.maxHp).toBeCloseTo(0.2);
  });

  it('leaves NO_MODS and its inputs untouched', () => {
    const r = { effects: { damage: 2 } };
    foldMods([r]);
    expect(NO_MODS.damage).toBe(1);
    expect(r.effects).toEqual({ damage: 2 });
  });
});

describe('scaleEffects', () => {
  /** Each effect as the data has it, scaled by x1.5 and x2. */
  const cases: readonly [RelicEffect, number, number, number][] = [
    ['damage', 1.1, 1.15, 1.2],
    ['heavyDamage', 1.3, 1.45, 1.6],
    ['damageTaken', 0.9, 0.9 ** 1.5, 0.81],
    ['blockImpactTaken', 0.7, 0.7 ** 1.5, 0.49],
    ['knockdownTaken', 0.5, 0.5 ** 1.5, 0.25],
    ['walkSpeed', 1.2, 1.3, 1.4],
    ['windUp', 0.8, 0.8 ** 1.5, 0.64],
    ['daggerDamage', 1.4, 1.6, 1.8],
    ['kickDamage', 1.5, 1.75, 2],
    ['kickPush', 2, 2.5, 3],
    ['maxHp', 0.2, 0.3, 0.4],
    ['daggers', 1, 2, 2],
    ['healOnKill', 10, 15, 20],
    ['rageGain', 1.4, 1.6, 1.8],
    ['specialPower', 1.2, 1.3, 1.4],
    ['poise', 1, 2, 2],
  ];

  it.each(cases)('%s %d becomes %d at x1.5 and %d at x2', (key, base, rare, legendary) => {
    expect(scaleEffects({ [key]: base }, 1.5)[key]).toBeCloseTo(rare, 12);
    expect(scaleEffects({ [key]: base }, 2)[key]).toBeCloseTo(legendary, 12);
  });

  it('covers every effect of the vocabulary', () => {
    expect(cases.map(([key]) => key).sort()).toEqual([...RELIC_EFFECTS].sort());
  });

  it('scales the good side of a Relic with a downside and keeps the downside: Glass Cannon', () => {
    for (const m of [1, 1.5, 2, 3]) {
      const scaled = scaleEffects({ damage: 1.3, damageTaken: 1.25 }, m);
      expect(scaled.damage).toBeCloseTo(1 + 0.3 * m, 12);
      expect(scaled.damageTaken).toBe(1.25);
    }
  });

  it('scales a good-below-1 effect geometrically, so no Grade takes it to 0 or below (Buckler Rim never makes its holder immune)', () => {
    expect(scaleEffects({ knockdownTaken: 0.5 }, 3).knockdownTaken).toBe(0.125);
    expect(scaleEffects({ knockdownTaken: 0.4 }, 2).knockdownTaken).toBeCloseTo(0.16, 12);
  });

  it('at high Grades (to Grade 50, m = 25.5): never takes a good-below-1 effect to 0 or below, every effect monotonic, and each within its limit', () => {
    const data = { damage: 1.1, heavyDamage: 1.3, damageTaken: 0.85, blockImpactTaken: 0.75, knockdownTaken: 0.5, daggerDamage: 1.4, kickDamage: 1.5, kickPush: 2, walkSpeed: 1.2, windUp: 0.92, maxHp: 0.2, daggers: 1, healOnKill: 10, rageGain: 1.4, specialPower: 1.2, poise: 2 };
    const m = (g: number) => effectMultiplier({ effectStep: 0.5 }, g);
    let before = scaleEffects(data, 1);
    for (let g = 2; g <= 50; g++) {
      const now = scaleEffects(data, m(g));
      for (const key of RELIC_GOOD_LOW) {
        expect(now[key]!).toBeGreaterThan(0);
        expect(now[key]!).toBeLessThanOrEqual(before[key]!);
      }
      for (const key of RELIC_EFFECTS.filter((k) => !(RELIC_GOOD_LOW as readonly string[]).includes(k))) expect(now[key]!).toBeGreaterThanOrEqual(before[key]!);
      for (const [key, limit] of Object.entries(SCALED_LIMITS) as [RelicEffect, { min?: number; max?: number }][]) {
        if (limit.max !== undefined) expect(now[key]!).toBeLessThanOrEqual(limit.max);
        if (limit.min !== undefined) expect(now[key]!).toBeGreaterThanOrEqual(limit.min);
      }
      before = now;
    }
    expect(before).toMatchObject({ damageTaken: pow(0.85, 25.5), windUp: 0.5, daggers: 10, poise: 10, walkSpeed: 2, healOnKill: 255 });
    expect(before.kickPush).toBeCloseTo(3 + Math.log1p(26.5 - 3), 12);
    expect(before.damage).toBeCloseTo(1 + 0.1 * 25.5, 12);
    // Grades 1 to 3 of the data are inside every limit: the limits change nothing there.
    expect(scaleEffects(data, m(3))).toMatchObject({ windUp: 0.92 ** 2, daggers: 2, poise: 4, kickPush: 3 });
    // A value already past its limit in the data is never moved toward it.
    expect(scaleEffects({ windUp: 0.4, daggers: 12 }, 3)).toEqual({ windUp: 0.4, daggers: 12 });
  });

  it('grows kickPush ever more slowly past its knee (3): the same to Grade 3, then logarithmic, strictly rising and finite to Grade 999', () => {
    const m = (g: number) => effectMultiplier({ effectStep: 0.5 }, g);
    const boots = (g: number) => scaleEffects({ kickDamage: 1.5, kickPush: 2 }, m(g)).kickPush!;
    expect([1, 2, 3].map(boots)).toEqual([2, 2.5, 3]);
    expect(boots(5)).toBeCloseTo(3 + Math.log(2), 12);
    expect(boots(20)).toBeCloseTo(3 + Math.log(9.5), 12);
    let before = boots(1);
    for (let g = 2; g <= 999; g++) {
      const now = boots(g);
      expect(Number.isFinite(now), `Grade ${g}`).toBe(true);
      expect(now, `Grade ${g}`).toBeGreaterThan(before);
      before = now;
    }
    expect(before).toBeLessThan(10);
    // Its kickDamage is no part of it: it keeps growing linearly.
    expect(scaleEffects({ kickDamage: 1.5, kickPush: 2 }, m(999)).kickDamage).toBeCloseTo(1 + 0.5 * m(999), 9);
    // A value already past the knee in the data is the knee: it grows from there, never back toward 3.
    expect(scaleEffects({ kickPush: 5 }, 2).kickPush).toBeCloseTo(5 + Math.log1p(4), 12);
    expect(Number.isNaN(scaleEffects({ kickPush: 2 }, 1e9).kickPush)).toBe(false);
  });

  it('keeps a factor of exactly 1', () => {
    expect(scaleEffects({ damage: 1, damageTaken: 1 }, 2)).toEqual({ damage: 1, damageTaken: 1 });
  });

  it('is the identity at x1, bit for bit, and a new object', () => {
    const effects = { damage: 1.1, heavyDamage: 1.3, damageTaken: 0.9, blockImpactTaken: 0.7, knockdownTaken: 0.5, daggerDamage: 1.4, kickDamage: 1.5, kickPush: 2, walkSpeed: 1.2, windUp: 0.8, maxHp: 0.2, daggers: 1, healOnKill: 10, rageGain: 1.4, specialPower: 1.2, poise: 2 };
    const same = scaleEffects(effects, 1);
    expect(same).toEqual(effects);
    expect(same).not.toBe(effects);
    for (const key of RELIC_EFFECTS) expect(Object.is(same[key], effects[key])).toBe(true);
  });

  it('rounds a count, a half up, and keeps it whole', () => {
    expect(scaleEffects({ daggers: 1 }, 1.5).daggers).toBe(2);
    expect(scaleEffects({ daggers: 3 }, 1.5).daggers).toBe(5);
    expect(scaleEffects({ healOnKill: 7 }, 1.5).healOnKill).toBe(11);
    for (const m of [1.5, 2, 2.7]) for (const n of [1, 2, 3, 7, 10]) expect(Number.isInteger(scaleEffects({ daggers: n, healOnKill: n }, m).daggers)).toBe(true);
  });

  it('returns the same keys and leaves its input untouched', () => {
    const effects = Object.freeze({ damage: 1.3, damageTaken: 1.25 });
    const scaled = scaleEffects(effects, 2);
    expect(Object.keys(scaled).sort()).toEqual(['damage', 'damageTaken']);
    expect(effects).toEqual({ damage: 1.3, damageTaken: 1.25 });
  });
});
