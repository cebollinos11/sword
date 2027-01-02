import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as D from './detMath';
import { hashValue } from './hash';

const bits = new DataView(new ArrayBuffer(8));
/** A number's place among all doubles, so that the difference of two is how many doubles (ulps) lie between them. */
function place(v: number): bigint {
  bits.setFloat64(0, v);
  const b = bits.getBigInt64(0);
  return b < 0n ? -(b & 0x7fffffffffffffffn) : b;
}
const ulps = (a: number, b: number): number => (Object.is(a, b) ? 0 : a !== a || b !== b ? Infinity : Math.abs(Number(place(a) - place(b))));

let seed = 7;
const random = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const within = (lo: number, hi: number): number => lo + (hi - lo) * random();

/** The worst difference in ulps between `own` and `engine` over `n` draws of `draw`. */
function worst(own: (...a: number[]) => number, engine: (...a: number[]) => number, draw: () => number[], n = 20_000): number {
  let out = 0;
  for (let i = 0; i < n; i++) {
    const a = draw();
    out = Math.max(out, ulps(own(...a), engine(...a)));
  }
  return out;
}

const SPECIAL = [0, -0, NaN, Infinity, -Infinity, 1, -1, 0.5, -0.5, Number.MIN_VALUE, -Number.MIN_VALUE, 1e-300, 1e-30, -1e-9, 1e308, -1e308];

describe('the engine-independent math (detMath.ts)', () => {
  it('is within 2 ulp of the engine\'s own over the ranges the Simulation uses, and far past them', () => {
    const log10 = (lo: number, hi: number) => () => [10 ** within(lo, hi) * (random() < 0.5 ? -1 : 1)];
    const size = (lo: number, hi: number) => () => [10 ** within(lo, hi)];
    for (const f of ['sin', 'cos', 'tan'] as const) {
      expect(worst(D[f], Math[f], () => [within(-7, 7)]), f).toBeLessThanOrEqual(2);
      expect(worst(D[f], Math[f], () => [within(-2e6, 2e6)]), `${f} far`).toBeLessThanOrEqual(2);
      expect(worst(D[f], Math[f], log10(-12, 300)), `${f} of any size`).toBeLessThanOrEqual(2);
      // Beside each quarter turn, where the angle left is tiny.
      expect(worst(D[f], Math[f], () => [Math.floor(within(-1e6, 1e6)) * (Math.PI / 2)]), `${f} at quarter turns`).toBeLessThanOrEqual(2);
    }
    for (const f of ['asin', 'acos'] as const) expect(worst(D[f], Math[f], () => [within(-1, 1)]), f).toBeLessThanOrEqual(2);
    expect(worst(D.atan, Math.atan, log10(-12, 20)), 'atan').toBeLessThanOrEqual(2);
    expect(worst(D.atan2, Math.atan2, () => [within(-30, 30), within(-30, 30)]), 'atan2').toBeLessThanOrEqual(2);
    expect(worst(D.exp, Math.exp, () => [within(-700, 700)]), 'exp').toBeLessThanOrEqual(2);
    expect(worst(D.exp, Math.exp, () => [within(-2, 2)]), 'exp near 0').toBeLessThanOrEqual(2);
    expect(worst(D.log, Math.log, size(-320, 308)), 'log').toBeLessThanOrEqual(2);
    expect(worst(D.log, Math.log, () => [within(0.3, 3)]), 'log near 1').toBeLessThanOrEqual(2);
    expect(worst(D.log1p, Math.log1p, size(-12, 6)), 'log1p').toBeLessThanOrEqual(2);
    expect(worst(D.hypot, Math.hypot, () => [within(-50, 50), within(-50, 50)]), 'hypot').toBeLessThanOrEqual(2);
    expect(worst(D.hypot3, Math.hypot, () => [within(-50, 50), within(-50, 50), within(-50, 50)]), 'hypot3').toBeLessThanOrEqual(2);
    expect(worst(D.hypot, Math.hypot, () => [...log10(-300, 300)(), ...log10(-300, 300)()]), 'hypot of any size').toBeLessThanOrEqual(2);
  });

  it('treats the special values as the engine does: both zeros, the infinities, NaN and the tiniest', () => {
    const show = (v: number) => (Object.is(v, -0) ? '-0' : String(v));
    for (const f of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'log', 'log1p'] as const) {
      for (const x of SPECIAL) expect(ulps(D[f](x), Math[f](x)), `${f}(${show(x)}) = ${show(D[f](x))}`).toBeLessThanOrEqual(1);
    }
    for (const a of SPECIAL) {
      for (const b of SPECIAL) {
        expect(ulps(D.atan2(a, b), Math.atan2(a, b)), `atan2(${show(a)}, ${show(b)}) = ${show(D.atan2(a, b))}`).toBeLessThanOrEqual(1);
        expect(ulps(D.hypot(a, b), Math.hypot(a, b)), `hypot(${show(a)}, ${show(b)}) = ${show(D.hypot(a, b))}`).toBeLessThanOrEqual(1);
      }
    }
    for (const x of [1, 3.7, 1e-9, 12345.678]) expect([D.hypot(x, 0), D.hypot(0, -x), D.hypot3(0, x, 0)]).toEqual([x, x, x]);
  });

  it('gives the very bits recorded, whatever the engine: a changed result is another Match, so another PROTOCOL_VERSION', () => {
    const out: number[] = [];
    for (let k = -400; k <= 400; k++) {
      const x = k * 0.0317 * (1 + Math.abs(k) * 0.01);
      const unit = k / 400;
      out.push(D.sin(x), D.cos(x), D.tan(x), D.asin(unit), D.acos(unit), D.atan(x), D.atan2(x, 1 - unit * 3), D.exp(x / 2), D.log(Math.abs(x) + 1e-3), D.log1p(Math.abs(x)), D.hypot(x, unit), D.hypot3(x, unit, 2));
      out.push(D.sin(x * 1e7), D.cos(x * 1e20));
    }
    expect(hashValue(out)).toBe('396d6ccb');
  });
});

describe('what every peer computes for itself (ADR 0001)', () => {
  const SRC = fileURLToPath(new URL('.', import.meta.url));
  /** All of `Math` whose result the standard pins (and `Math.sqrt`, which every engine rounds exactly). `Math.random` is layering.test.ts's affair. */
  const PINNED = new Set(['PI', 'SQRT2', 'SQRT1_2', 'abs', 'ceil', 'clz32', 'floor', 'fround', 'imul', 'max', 'min', 'random', 'round', 'sign', 'sqrt', 'trunc']);

  /** Each use in `code` of something an engine may round its own way: most of `Math`, `Math` itself handed on, and `**` but for a square or a power of 2. */
  function unpinned(code: string): string[] {
    const bare = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const out: string[] = [];
    for (const m of bare.matchAll(/(?<![\w.$])Math\b(?:\s*\.\s*(\w+))?/g)) if (!PINNED.has(m[1] ?? '')) out.push(m[0]);
    for (const [line] of bare.matchAll(/.*(?:(?<!(?<![\w.])2 )\*\*=? (?!2\b(?!\.))|\S\*\*|\*\*=).*/g)) out.push(line.trim());
    return out;
  }

  it('uses none of the Math functions, nor powers, that engines round differently', () => {
    const files = ['sim', 'controllers', 'tuning', 'map'].flatMap((dir) => readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f}`)).filter((f) => f.endsWith('.ts') && !/\.(test|testdata)\.ts$/.test(f));
    expect(files.length).toBeGreaterThan(150);
    const found = [...files, 'math.ts', 'detMath.ts', 'hash.ts', 'net/messages.ts', 'net/session.ts'].flatMap((f) => unpinned(readFileSync(join(SRC, f), 'utf8')).map((u) => `${f}: ${u}`));
    expect(found, "use src/detMath.ts (or math.ts's pow) instead").toEqual([]);
  });

  it('would catch one', () => {
    for (const bad of ['Math.sin(x)', 'Math.hypot(x, z)', 'a + Math.cbrt(x)', 'const { cos } = Math;', "Math['exp'](1)", 'x ** 1.5', 'x ** 2.5', 'x ** n', 'x ** -2', 'x ** 3', 'x **= 3', 'x**3', '12 ** n']) expect(unpinned(bad), bad).toHaveLength(1);
    for (const good of ['DMath.sin(x)', 'Math.max(1, Math.PI)', '(a - b) ** 2', '2 ** 32', '// Math.sin(x)', '/* x ** 3 */', 'Math.sqrt(x)']) expect(unpinned(good), good).toEqual([]);
  });
});
