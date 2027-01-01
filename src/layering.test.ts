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

  it('the Simulation, the Tuning Data and the map format never load the Map Editor (the map format is in map/)', () => {
    expect(offending(['sim', 'tuning', 'map'], ['mapEditor'])).toEqual([]);
  });

  it('the Arena geometry lookups (sim/ground) load only the Tuning Data and the leaf detMath, not the Arena registry', () => {
    const ground = files.find((f) => f.path === 'sim/ground');
    expect(ground).toBeDefined();
    expect(ground!.imports.filter((i) => i !== 'tuning' && i !== 'detMath')).toEqual([]);
  });

  it('the Tuning Data never loads the Floor planner (its dimensions are in sim/delver/dims)', () => {
    expect(offending(['tuning'], ['sim/delver/plan', 'sim/delver/planner', 'sim/delver/lattice', 'sim/delver/geometry'])).toEqual([]);
  });

  it('planFloor stays the list of its steps (sim/delver/planner), and the lattice loads only the dimensions', () => {
    // Stage 4 of docs/plans/refactor.md: each step is its own module taking the FloorBuilder; planFloor only runs them in order.
    const text = readFileSync(join(SRC, 'sim/delver/plan.ts'), 'utf8');
    const start = text.indexOf('export function planFloor(');
    expect(start).toBeGreaterThan(0);
    expect(text.slice(start, text.indexOf('\n}\n', start)).split('\n').length).toBeLessThanOrEqual(50);
    expect(files.find((f) => f.path === 'sim/delver/lattice')!.imports).toEqual(['sim/delver/dims']);
  });

  it('startGame holds one Screen, not a flag per screen, and the screens load the heavy views on demand', () => {
    // Stage 5 of docs/plans/refactor.md: which screen shows is `screen` (play/screen.ts lists them); the loop's clock is the rest.
    const file = readFileSync(join(SRC, 'game.ts'), 'utf8');
    const start = file.indexOf('export function startGame(');
    expect(start).toBeGreaterThan(0);
    const text = file.slice(start, file.indexOf('\n}\n', start));
    expect([...text.matchAll(/^ {2}let (\w+)/gm)].map((m) => m[1])).toEqual(['screen', 'prev', 'curr', 'accumulator', 'last', 'pausedAt', 'lastFailure']);
    const screens = ['game', 'play/screen', 'play/duelScreen', 'play/floorScreen', 'play/battleMatch', 'play/lobbyFlow', 'play/menuScene', 'play/framing'];
    expect(offending(screens, ['play/battleScreen', 'play/floorCrowd'])).toEqual([]);
    expect(offending(screens.slice(1), ['game'])).toEqual([]);
  });

  it('RuleAi keeps only its entry points, and its parts (controllers/ai/) keep nothing between calls but in its memory', () => {
    // Stage 6 of docs/plans/refactor.md: each part is functions of (ctx, ...) that read and write ctx.memory, which save() and
    // load() copy; module state would be left out of a rollback. The only top-level `let`s are spreadPick's scratch arrays.
    const file = readFileSync(join(SRC, 'controllers/ai.ts'), 'utf8');
    const start = file.indexOf('class RuleAi ');
    expect(start).toBeGreaterThan(0);
    const body = file.slice(start, file.indexOf('\n}\n', start));
    expect([...body.matchAll(/^ {2}(?:private |public )?(\w+)\(/gm)].map((m) => m[1])).toEqual(['constructor', 'save', 'load', 'intent', 'guard', 'walkTo']);
    const parts = files.filter((f) => f.path.startsWith('controllers/ai/'));
    expect(parts.length).toBeGreaterThanOrEqual(10);
    const lets = ['controllers/ai', ...parts.map((f) => f.path)].flatMap((p) => [...readFileSync(join(SRC, `${p}.ts`), 'utf8').matchAll(/^(?:export )?(?:let|var) (\w+)/gm)].map((m) => `${p}: ${m[1]}`));
    expect(lets).toEqual(['controllers/ai/team: spreadTaken', 'controllers/ai/team: spreadFar']);
    expect(parts.flatMap((f) => f.imports.filter((i) => i === 'controllers/ai').map((i) => `${f.path} -> ${i}`))).toEqual([]);
  });

  it('startMapEditor keeps the layout, the keys and sync, and its parts load each other only through EditorUi', () => {
    // Stage 7 of docs/plans/refactor.md: the checks, the files, the menus and the folders are each a module taking the one EditorUi; what one
    // calls of another it is handed when it is made, so none loads another (or index.ts) at runtime.
    const file = readFileSync(join(SRC, 'mapEditor/ui/index.ts'), 'utf8');
    const start = file.indexOf('export function startMapEditor(');
    expect(start).toBeGreaterThan(0);
    const text = file.slice(start, file.indexOf('\n}\n', start));
    expect([...text.matchAll(/^ {2}let (\w+)/gm)].map((m) => m[1])).toEqual(['panelShown']);
    expect(text.split('\n').length).toBeLessThanOrEqual(280);
    const parts = ['checks', 'files', 'menus', 'folders', 'editorUi'].map((p) => `mapEditor/ui/${p}`);
    const loads = (from: string[], to: string[]) => files.filter((f) => from.includes(f.path)).flatMap((f) => f.imports.filter((i) => to.includes(i)).map((i) => `${f.path} -> ${i}`));
    expect(loads(parts, ['mapEditor/ui', ...parts.slice(0, 4)])).toEqual([]);
    expect(files.find((f) => f.path === 'mapEditor/ui/editorUi')!.imports).toEqual([]);
  });

  it('stepWarbands keeps the Tick\'s set-up and the anchors\' walk; each due Warband thinks in thinkWarband', () => {
    // Stage 8 of docs/plans/refactor.md: the 224-line closure each due Warband ran is a named function of the step's columns.
    const file = readFileSync(join(SRC, 'sim/warband.ts'), 'utf8');
    const start = file.indexOf('export function stepWarbands(');
    expect(start).toBeGreaterThan(0);
    const text = file.slice(start, file.indexOf('\n}\n', start));
    expect(text.split('\n').length).toBeLessThanOrEqual(130);
    expect(text).toContain('thinkWarband(step, q, members[d]!)');
  });

  it('the long functions stay split into the phases their comments name', () => {
    // Stage 8 of docs/plans/refactor.md: each was split along the phases its own comments marked; a phase grows in its own function.
    const lines = (path: string, fn: string) => {
      const file = readFileSync(join(SRC, path), 'utf8');
      const exported = file.indexOf(`export function ${fn}(`);
      const start = exported >= 0 ? exported : file.indexOf(`\nfunction ${fn}(`) + 1;
      expect(start, fn).toBeGreaterThan(0);
      return file.slice(start, file.indexOf('\n}\n', start)).split('\n').length;
    };
    expect(lines('tuning/delver.ts', 'parseDelver')).toBeLessThanOrEqual(55);
    expect(lines('tuning/battle.ts', 'parseBattle')).toBeLessThanOrEqual(70);
    expect(lines('map/compile.ts', 'compileDraft')).toBeLessThanOrEqual(65);
    expect(lines('sim/bubble.ts', 'stepBubbles')).toBeLessThanOrEqual(25);
    expect(lines('sim/crowd.ts', 'stepCrowd')).toBeLessThanOrEqual(35);
    expect(lines('sim/squad.ts', 'stepSquads')).toBeLessThanOrEqual(55);
    expect(lines('sim/delverRun.ts', 'stepDelver')).toBeLessThanOrEqual(30);
    expect(lines('sim/delver/judge.ts', 'judgeFields')).toBeLessThanOrEqual(20);
    expect(lines('sim/delver/planner/lava.ts', 'placeLava')).toBeLessThanOrEqual(15);
    expect(lines('sim/nav.ts', 'jumpLinks')).toBeLessThanOrEqual(10);
    // solveSkeleton stays whole (a split into phases measured 15 to 20% slower in the hot loop): it may not grow.
    expect(lines('sim/skeleton.ts', 'solveSkeleton')).toBeLessThanOrEqual(320);
    // thinkWarband stays whole too (its mode branches share the anchor and six closures over it): it may not grow.
    expect(lines('sim/warband.ts', 'thinkWarband')).toBeLessThanOrEqual(235);
  });

  it('the leaf modules import nothing (math: only detMath)', () => {
    expect(files.find((f) => f.path === 'math')!.imports).toEqual(['detMath']);
    for (const leaf of ['sim/delver/dims', 'sim/runPick', 'detMath', 'validate']) {
      const file = files.find((f) => f.path === leaf);
      expect(file, leaf).toBeDefined();
      expect(file!.imports, leaf).toEqual([]);
    }
  });

  it('untrusted input is checked with src/validate.ts, not a copy of its blocks', () => {
    // A file of its own `isObject` (or the expression it stands for) is a validator outside the toolkit, whose errors name no path.
    const copies = files.filter((f) => f.path !== 'validate' && /\b(const|function)\s+isObject\b|typeof (\w+) === 'object' && \2 !== null && !Array\.isArray/.test(readFileSync(join(SRC, `${f.path}.ts`), 'utf8')));
    expect(copies.map((f) => f.path)).toEqual([]);
  });

  it('the Simulation reads no wall clock and no unseeded random (ADR 0001: every peer must step the same)', () => {
    // Randomness comes from sim/rng.ts, held in the state; time comes from the Tick. Comments may name the forbidden calls.
    const code = (path: string) => readFileSync(join(SRC, `${path}.ts`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const uses = files.filter((f) => f.path.startsWith('sim/')).flatMap((f) => [...code(f.path).matchAll(/\b(Math\.random|Date\.now|performance\.now|new Date)\b/g)].map((m) => `${f.path}: ${m[1]}`));
    expect(uses).toEqual([]);
  });

  it('no runtime import cycles', () => {
    expect(cycles()).toEqual([]);
  });
});

/** The strongly connected components of more than one file in the runtime import graph (Tarjan's algorithm), each sorted. */
function cycles(): string[][] {
  const paths = new Set(files.map((f) => f.path));
  const fileOf = (i: string) => (paths.has(i) ? i : `${i}/index`);
  const edges = new Map(files.map((f) => [f.path, f.imports.map(fileOf).filter((i) => paths.has(i))]));
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const out: string[][] = [];
  const visit = (v: string) => {
    index.set(v, index.size);
    low.set(v, index.get(v)!);
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v)!) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) !== index.get(v)) return;
    const component: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      component.push(w);
    } while (w !== v);
    if (component.length > 1) out.push(component.sort());
  };
  for (const f of files) if (!index.has(f.path)) visit(f.path);
  return out;
}
