// node match.cjs <my body> <other>[,<other>,<other>] --out <file.png>: a 2v2 Match with these Bodies; writes the picture and, 3 s later, <file>2.png.
// Needs the dev server.
const { open, URL } = require('./lib.cjs');
(async () => {
  const [me, list, , out] = process.argv.slice(2);
  if (!out) throw new Error('usage: match.cjs <my body> <other>,<other>,<other> --out <file.png>');
  const others = list.split(',');
  const { browser, page, errors } = await open();
  try {
    page.setDefaultTimeout(15000);
    // The AIs wear random Bodies: deal them these, in turn.
    await page.route('**/src/render/bodyModel.ts*', async (r) => {
      const response = await r.fetch();
      const code = await response.text(), head = 'export function randomBody()';
      if (!code.includes(head)) throw new Error('bodyModel.ts has no randomBody() any more: update match.cjs');
      await r.fulfill({ response, body: code.replace(head, () => `let __i = 0; const __o = ${JSON.stringify(others)}; export function randomBody() { return __o[__i++ % __o.length]; }\nfunction __randomBody()`) });
    });
    await page.goto(`${URL}?dev=1`);
    await page.evaluate((b) => localStorage.setItem('sword.body', b), me);
    await page.reload();
    await page.getByText('SKIRMISH').first().click();
    const button = (text) => page.locator('button').filter({ hasText: text });
    await button(/^\s*fight\s*$/i).first().waitFor();
    const add = button(/^\+$/);
    if (others.length > 1) await add.nth(0).click();
    if (others.length > 2) await add.nth(1).click();
    await button(/^\s*fight\s*$/i).first().click();
    await page.waitForTimeout(9000);
    await page.screenshot({ path: out });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: out.replace(/\.png$/, '2.png') });
    console.log('errors', errors.length);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
