// node thumb.cjs <name>...: draws just these Bodies' menu pictures (public/thumbs/bodies/<name>.webp). Needs the dev server.
const { open, URL } = require('./lib.cjs');
(async () => {
  for (const name of process.argv.slice(2)) {
    const { browser, page } = await open(900, 700);
    try {
      // The page may save others too: only this one gets through.
      await page.route('**/__thumbs/**', (r) => (r.request().url().endsWith(`/bodies/${name}.webp`) ? r.continue() : r.fulfill({ status: 200, body: 'skipped' })));
      await page.goto(`${URL}#/thumbs/bodies/${name}`);
      await page.waitForFunction(() => document.title === 'Thumbnails done', null, { timeout: 60000 });
      console.log('drawn', name);
    } finally { await browser.close(); }
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
