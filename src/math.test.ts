import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pow } from './math';

const SRC = fileURLToPath(new URL('.', import.meta.url));

describe('pow', () => {
  it('raises to whole and fractional powers', () => {
    expect(pow(0.9, 0)).toBe(1);
    expect(pow(0.9, 1)).toBe(0.9);
    expect(pow(3, 4)).toBe(81);
    expect(pow(0, 0.7)).toBe(0);
    expect(pow(1, 1.6)).toBe(1);
    for (const u of [0.01, 0.3, 0.77, 2.5]) for (const e of [0.7, 1.6, 25.5]) expect(pow(u, e) / u ** e).toBeCloseTo(1, 12);
  });

  it('is what the Simulation and the AI use for any power but a square (or a power of 2)', () => {
    const found: string[] = [];
    for (const dir of ['sim', 'controllers', 'tuning']) {
      for (const file of readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' })) {
        if (!file.endsWith('.ts') || /\.(test|testdata)\.ts$/.test(file)) continue;
        const code = readFileSync(join(SRC, dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        for (const [line] of code.matchAll(/.*(?:Math\.pow|(?<!\b2 )\*\* (?!2\b(?!\.))).*/g)) found.push(`${dir}/${file}: ${line.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });
});
