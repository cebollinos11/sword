// A page of the dev server in a headless browser that draws WebGL in software; counts what the console complains of.
const { chromium } = require('playwright');
exports.URL = process.env.SWORD_URL ?? 'http://localhost:5199/sword/';
// Not faults: the software renderer's own remarks.
const HARMLESS = /ReadPixels|KHR_parallel_shader_compile/;
exports.open = async (width = 1280, height = 720) => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  const add = (text) => { errors.push(text); console.log('console:', text.slice(0, 300)); };
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !HARMLESS.test(m.text())) add(m.text()); });
  page.on('pageerror', (e) => add(e.message));
  return { browser, page, errors };
};
