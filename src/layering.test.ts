/**
 * Which way the source tree's imports may point. The Simulation and the Tuning Data are the bottom of the tree: they may not load the
 * screens, the renderer, the net code or the Controllers that are built on them. Type-only imports (`import type`) are erased and
 * ignored here; every other import loads the module it names.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname);

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (path.endsWith('.ts') && !/\.(test|testdata)\.ts$/.test(path)) out.push(path);
  }
  return out;
}

/** The files (relative to src/, without `.ts`) that `file` loads at runtime. */
function runtimeImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const m of text.matchAll(/^(import|export)\s+(type\s)?[^;]*?from\s+'(\.[^']+)'/gms)) {
    if (m[2]) continue;
    const target = relative(SRC, resolve(dirname(file), m[3]!)).replace(/\\/g, '/');
    out.push(target.replace(/\/index$/, ''));
  }
  for (const m of text.matchAll(/^import\s+'(\.[^']+)'/gm)) out.push(relative(SRC, resolve(dirname(file), m[1]!)).replace(/\\/g, '/'));
  return out;
}

const files = sources(SRC).map((f) => ({ path: relative(SRC, f).replace(/\\/g, '/').replace(/\.ts$/, ''), imports: runtimeImports(f) }));

/** Every runtime import from a file under one of `from` into one of `to` (prefixes of paths relative to src/). */
function offending(from: readonly string[], to: readonly string[]): string[] {
  const under = (path: string, prefixes: readonly string[]) => prefixes.some((p) => path === p || path.startsWith(`${p}/`));
  return files.filter((f) => under(f.path, from)).flatMap((f) => f.imports.filter((i) => under(i, to)).map((i) => `${f.path} -> ${i}`));
}

describe('import layering', () => {
  it('the Simulation and the Tuning Data never load the layers built on them', () => {
    const above = ['render', 'play', 'editor', 'net', 'audio', 'lobby', 'controllers', 'thumbs', 'mapEditor/ui', 'game', 'main', 'devMode'];
    expect(offending(['sim', 'tuning'], above)).toEqual([]);
  });

  it('the Tuning Data never loads the Floor planner (its dimensions are in sim/delver/dims)', () => {
    expect(offending(['tuning'], ['sim/delver/plan'])).toEqual([]);
  });

  it('the leaf modules import nothing', () => {
    for (const leaf of ['sim/delver/dims', 'sim/runPick']) {
      const file = files.find((f) => f.path === leaf);
      expect(file, leaf).toBeDefined();
      expect(file!.imports, leaf).toEqual([]);
    }
  });
});
