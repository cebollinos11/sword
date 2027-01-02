import { describe, expect, it } from 'vitest';
import { pow } from './math';

describe('pow', () => {
  it('raises to whole and fractional powers', () => {
    expect(pow(0.9, 0)).toBe(1);
    expect(pow(0.9, 1)).toBe(0.9);
    expect(pow(3, 4)).toBe(81);
    expect(pow(0, 0.7)).toBe(0);
    expect(pow(1, 1.6)).toBe(1);
    for (const u of [0.01, 0.3, 0.77, 2.5]) for (const e of [0.7, 1.6, 25.5]) expect(pow(u, e) / u ** e).toBeCloseTo(1, 12);
  });
});
