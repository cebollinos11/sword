import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { configDefaults, defineConfig, type Plugin } from 'vitest/config';

/**
 * Dev server only: `POST /__thumbs/<folder>/<name>.webp` saves the body under public/thumbs/,
 * so the thumbnail page (`#/thumbs`) can write the menu's pictures straight into the repo.
 */
function saveThumbs(): Plugin {
  return {
    name: 'save-thumbs',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__thumbs/', (req, res) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]!.replace(/^\//, ''));
        if (req.method !== 'POST' || !/^[a-z]+\/[a-z0-9_-]+\.webp$/.test(path)) {
          res.statusCode = 400;
          return res.end('POST /__thumbs/<folder>/<name>.webp');
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const file = resolve(__dirname, 'public/thumbs', path);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, Buffer.concat(chunks));
          res.end('saved');
        });
      });
    },
  };
}

// Production build is served from https://cebollinos11.github.io/sword/,
// so dev and preview also serve under /sword/ to match.
export default defineConfig({
  base: '/sword/',
  plugins: [saveThumbs()],
  // three.js alone is ~500 kB minified; that's expected for this app.
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    environment: 'node',
    fsModuleCache: false,
    // Many tests simulate thousands of Ticks. The same test can take over twice as long on a slow CI runner (8 s on one, 20 s
    // on another), so this only has to catch a hang, not a slow machine.
    testTimeout: 60_000,
    // Two tiers. `npm test` runs "fast" (everything but `*.slow.test.ts`); `npm run test:slow` the whole-Battle, soak and
    // Rollback-budget tests that take minutes; `npm run test:all` both. CI runs the fast tier before each deploy and the
    // slow tier nightly. Each slow scenario has its own file so the workers can run them side by side: Vitest
    // parallelises per file, not per test. "timing" (`*.timing.test.ts`) holds the budgets in ms that other tests' load would
    // spoil: `test:slow` and `test:all` run it too, one file at a time, once every other project is done (`groupOrder`).
    projects: [
      { extends: true, test: { name: 'fast', include: ['src/**/*.test.ts'], exclude: [...configDefaults.exclude, 'src/**/*.slow.test.ts', 'src/**/*.timing.test.ts'] } },
      { extends: true, test: { name: 'slow', include: ['src/**/*.slow.test.ts'] } },
      { extends: true, test: { name: 'timing', include: ['src/**/*.timing.test.ts'], fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
});
