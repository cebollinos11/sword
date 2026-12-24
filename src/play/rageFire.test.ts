import { describe, expect, it } from 'vitest';
import { FIRE_HEIGHT, FIRE_WIDTH, fireHeat, stepFire } from './rageFire';

/** The heat of every row (top first) after a while at `fill`. */
function burn(fill: number, ready: boolean): { total: number; cells: Uint8Array } {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cells = new Uint8Array(FIRE_WIDTH * FIRE_HEIGHT);
  for (let i = 0; i < 80; i++) stepFire(cells, fill, fireHeat(fill, ready), random);
  return { total: cells.reduce((a, c) => a + c, 0), cells };
}

describe('the Rage bar fire', () => {
  it('is out in a near-empty bar, and grows with every step up', () => {
    expect(burn(0.05, false).total).toBe(0);
    const sizes = [burn(0.2, false), burn(0.45, false), burn(0.5, true), burn(1, true)].map((b) => b.total);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeGreaterThan(sizes[i - 1]!);
  });

  it('burns only over the filled part, and dies when the Rage is spent', () => {
    const { cells } = burn(0.5, true);
    const base = (FIRE_HEIGHT - 1) * FIRE_WIDTH;
    expect(cells[base + 10]).toBeGreaterThan(0);
    expect(cells[base + FIRE_WIDTH - 10]).toBe(0);
    for (let i = 0; i < FIRE_HEIGHT + 1; i++) stepFire(cells, 0, 0, () => 0.5);
    expect(cells.every((c) => c === 0)).toBe(true);
  });
});
