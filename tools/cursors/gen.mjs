// Draws the game's mouse cursors (armoured gauntlets, in the UI's pixel style) from the pixel grids below and writes them to
// src/play/cursors/: `<name>.png` at 2 screen pixels per art pixel and `<name>@2x.png` at 4, for high-density screens.
// Run: node tools/cursors/gen.mjs [--preview <file.png>]   (the preview is every cursor side by side, large, on the menu's colours).
// The hotspots (the art pixel that clicks) live in src/play/cursors.ts: change them there if a drawing moves.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/play/cursors');

/** One colour per letter; '.' is see-through. */
const PALETTE = {
  K: '#0d0a14', // outline (the UI's ink)
  W: '#eef1f5', // steel, lit edge
  S: '#aab3bf', // steel
  D: '#626c7b', // steel, shade and plate joints
  G: '#f2b632', // brass trim
  g: '#a86f17', // brass, shade
  R: '#d6453d', // red
  r: '#8a1f1a', // red, shade
  w: '#ffffff', // white glint
};

// Every gauntlet is a right hand seen from the back, a little in the UI's pixel size (16 art pixels = 32 screen pixels).

/** Pointing up and to the left, as an arrow does: the everyday cursor. Clicks with the fingertip. */
const POINTER = [
  'KKK.............',
  'KwSK............',
  'KWSSK...........',
  '.KWSSK..........',
  '..KDDDK.........',
  '...KWSSK.KK.....',
  '....KWSSKWSK....',
  '...KKDDDKDDSK...',
  '..KWWKWSSKWSSK..',
  '..KSWWKSSSKDDSK.',
  '...KSWWSSSSSSSDK',
  '....KSSSSSSSSSGK',
  '.....KDSSSSSSGgK',
  '......KDSSSSGgDK',
  '.......KDSSGgDK.',
  '........KKKKKK..',
];

/** Index finger up, the rest curled: over anything that does something when clicked. */
const CLICK = [
  '.....KK.........',
  '....KwSK........',
  '....KWSK........',
  '....KDDK........',
  '....KWSKKK......',
  '....KWSKWSKKK...',
  '..KKKDDKWSKWSKK.',
  '.KWWKWSKDDKWSKSK',
  '.KSWWKSWSSKDDKDK',
  '.KDSWWSSSSSSSSDK',
  '..KDSSSSSSSSSDK.',
  '...KDSSSSSSSDK..',
  '....KGGGGGGGGK..',
  '....KDSSSSSSDK..',
  '....KgGGGGGGgK..',
  '....KKKKKKKKKK..',
];

/** Open, fingers spread: over an item that can be picked up. */
const OPEN = [
  '.......KK.KK....',
  '......KwSKWSK...',
  '....KKKWSKWSKKK.',
  '...KWSKWSKWSKWSK',
  '...KDDKDDKDDKDDK',
  '...KWSKWSKWSKWSK',
  'KKKKWSKWSKWSKWSK',
  'KWWKDDKDDKDDKDDK',
  'KSWWKWSSSSSSSSDK',
  '.KSWWKSSSSSSSSDK',
  '..KSWSSSSSSSSDK.',
  '...KDSSSSSSSSDK.',
  '....KGGGGGGGGK..',
  '....KDSSSSSSDK..',
  '....KgGGGGGGgK..',
  '....KKKKKKKKKK..',
];

/** Closed: carrying an item. */
const FIST = [
  '................',
  '................',
  '...KKKKKKKKKKK..',
  '..KWwKWSKWSKWSK.',
  '..KWSKWSKWSKWSK.',
  '..KDDKDDKDDKDDK.',
  '.KKKKKKKSSKSSDK.',
  'KWWWWWSSKSKSSDK.',
  'KSSSSSSDKSSSSDK.',
  '.KDDDDDKSSSSDDK.',
  '..KDSSSSSSSSDK..',
  '...KGGGGGGGGK...',
  '...KDSSSSSSDK...',
  '...KgGGGGGGgK...',
  '...KKKKKKKKKK...',
  '................',
];

/** A red sign put over a gauntlet's bottom-right corner: "can't" (a circle struck through). */
const BADGE_NO = [
  '..KKKKK..',
  '.KRRRRRK.',
  'KRRKKKrRK',
  'KRKKKrRRK',
  'KRKKrRKRK',
  'KRKrRKKRK',
  'KRrRKKKRK',
  '.KRRRRRK.',
  '..KKKKK..',
];

/** A red cross, for the Destroy bin. */
const BADGE_X = [
  'KK.....KK',
  'KRK...KRK',
  '.KRK.KRK.',
  '..KRKRK..',
  '...KRK...',
  '..KRKRK..',
  '.KRK.KRK.',
  'KRK...KRK',
  'KK.....KK',
];

/** A small sight, put over the pointing gauntlet's fingertip: choosing a spot on the map. */
const SIGHT = [
  '...KKK...',
  '..KRRRK..',
  '.KRK.KRK.',
  'KRK...KRK',
  'KRK.w.KRK',
  'KRK...KRK',
  '.KRK.KRK.',
  '..KRRRK..',
  '...KKK...',
];

/** Each cursor: its size in art pixels and the drawings laid over each other, in order, at (x, y). */
const CURSORS = {
  pointer: { w: 16, h: 16, layers: [[POINTER, 0, 0]] },
  click: { w: 16, h: 16, layers: [[CLICK, 0, 0]] },
  grab: { w: 16, h: 16, layers: [[OPEN, 0, 0]] },
  drag: { w: 16, h: 16, layers: [[FIST, 0, 0]] },
  no: { w: 18, h: 18, layers: [[CLICK, 0, 0], [BADGE_NO, 9, 9]] },
  destroy: { w: 18, h: 18, layers: [[FIST, 0, 0], [BADGE_X, 9, 9]] },
  target: { w: 20, h: 20, layers: [[POINTER, 4, 4], [SIGHT, 0, 0]] },
};

function rgba(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

/** The cursor's art pixels, row by row, as [r, g, b, a] (a 0 where nothing is drawn). */
function paint({ w, h, layers }) {
  const px = Array.from({ length: h }, () => Array.from({ length: w }, () => [0, 0, 0, 0]));
  for (const [grid, ox, oy] of layers) {
    grid.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c === '.') return;
        const colour = PALETTE[c];
        if (!colour) throw new Error(`unknown colour "${c}"`);
        if (py(y + oy, h) && py(x + ox, w)) px[y + oy][x + ox] = rgba(colour);
      }),
    );
  }
  return px;
}
const py = (v, n) => v >= 0 && v < n;

/** An RGBA PNG of `px` with each art pixel `scale` screen pixels square; `bg` fills see-through pixels (a preview). */
function png(px, scale, bg) {
  const h = px.length * scale;
  const w = px[0].length * scale;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      let c = px[Math.floor(y / scale)][Math.floor(x / scale)];
      if (c[3] === 0 && bg) c = bg(x, y);
      c.forEach((v, i) => (raw[row + 1 + x * 4 + i] = v));
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync(OUT, { recursive: true });
for (const [name, c] of Object.entries(CURSORS)) {
  const px = paint(c);
  writeFileSync(join(OUT, `${name}.png`), png(px, 2));
  writeFileSync(join(OUT, `${name}@2x.png`), png(px, 4));
}

const at = process.argv.indexOf('--preview');
if (at > 0) {
  // Every cursor at 8x on a 22 x 22 tile, on the menu's panel colours with a checker so the outline reads.
  const T = 22;
  const names = Object.keys(CURSORS);
  const sheet = Array.from({ length: T }, () => Array.from({ length: T * names.length }, () => [0, 0, 0, 0]));
  names.forEach((name, i) => {
    const px = paint(CURSORS[name]);
    px.forEach((row, y) => row.forEach((c, x) => c[3] && (sheet[y + 1][i * T + x + 1] = c)));
  });
  const bg = (x, y) => ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? [0x27, 0x1f, 0x36, 255] : [0x1b, 0x16, 0x26, 255]);
  writeFileSync(process.argv[at + 1], png(sheet, 8, bg));
}
console.log(`cursors written to ${OUT}`);
