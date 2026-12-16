// Draws the game's mouse cursors, gauntlets of blackened, worn iron, and writes them to src/play/cursors/:
// `<name>.png` (32 x 32, one screen pixel per art pixel), `<name>@2x.png` (each art pixel 2 x 2, for high-density screens) and
// `hotspots.json` (the pixel of each that clicks, worked out from the drawing, read by src/play/cursors.ts).
// Run: node tools/cursors/gen.mjs [--preview <file.png>]   (the preview is every cursor side by side, large, on the menu's colours).
//
// A gauntlet is built from parts (finger plates, knuckle plates, the back plate's lames, the cuff, its brass band, rivets) in its own
// upright frame, then turned and placed. Each art pixel takes the top part under its centre, shaded by that part's curve (a dim body, a
// ridge of light down the middle of each plate, a worn bright edge) with a fixed grain; a part overlapped by a higher one gets a dark
// seam there (the plates' joints), and the whole shape gets a near-black outline and, outside that, a faint warm rim so it reads on dark panels.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/play/cursors');
const SIZE = 32;

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
/** Each material's colour from shadow (0) to the brightest worn edge (1), blended between these stops. */
const RAMPS = {
  steel: ['#0e0d0c', '#1e1c1a', '#2d2b26', '#433f37', '#69645a', '#9a9384', '#c9c1ac'].map(hex),
  dark: ['#0b0a09', '#171513', '#24221e', '#35322c', '#4c483f'].map(hex),
  brass: ['#140f08', '#2e2312', '#4f3c1e', '#7a5f33', '#a8875a', '#cdb48a'].map(hex),
  red: ['#1e0605', '#4a0f0c', '#7c1a15', '#a82a22', '#cf4a3a', '#f08a70'].map(hex),
};
const INK = hex('#0e0d0c');
const RIM = [201, 190, 160, 105];
/** Mostly from the viewer, a little from the top left: plates light along their middle ridge, as worn iron does. */
const LIGHT = norm([-0.25, -0.35, 0.9]);

/** The colour `v` (0..1) of a ramp. */
function shade(ramp, v) {
  const t = Math.max(0, Math.min(1, v)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(t)), f = t - i;
  return [0, 1, 2].map((k) => Math.round(ramp[i][k] + (ramp[i + 1][k] - ramp[i][k]) * f)).concat(255);
}
/** A fixed grain per pixel and cursor (-1..1): the iron's wear, the same on every run. */
function grain(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 1023) / 511.5 - 1;
}

function norm(v) {
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
}

// ---- Parts, in the gauntlet's own frame (art pixels, y down). Each has `sd(p)`: its signed distance (negative inside) and `n(p)`: its
// surface normal [x, y, z] there, z toward the viewer.

/** A rounded rod from `a` to `b`: a finger plate. */
function rod(a, b, r, mat = 'steel', z = 0) {
  const at = (p) => {
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / (abx * abx + aby * aby || 1)));
    return [a[0] + abx * t, a[1] + aby * t];
  };
  return {
    mat, z,
    sd: (p) => { const c = at(p); return Math.hypot(p[0] - c[0], p[1] - c[1]) - r; },
    n: (p) => {
      const c = at(p);
      const dx = (p[0] - c[0]) / r, dy = (p[1] - c[1]) / r;
      const s = Math.min(0.95, Math.hypot(dx, dy));
      const k = s > 0 ? s / Math.hypot(dx, dy) : 0;
      return [dx * k, dy * k, Math.sqrt(1 - s * s)];
    },
  };
}

/** A convex polygon with its edges bevelled over `bevel` pixels and its face bulging by `dome`: a plate. */
function plate(pts, mat = 'steel', z = 0, bevel = 1.6, dome = 0.25) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const ext = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
  /** The nearest edge: distance (negative inside) and its outward normal. */
  const edge = (p) => {
    let best = -Infinity, nrm = [0, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      let ex = b[0] - a[0], ey = b[1] - a[1];
      const l = Math.hypot(ex, ey);
      // Outward for points listed clockwise on screen (y down).
      const nx = ey / l, ny = -ex / l;
      const d = (p[0] - a[0]) * nx + (p[1] - a[1]) * ny;
      if (d > best) { best = d; nrm = [nx, ny]; }
    }
    return { d: best, nrm };
  };
  return {
    mat, z,
    sd: (p) => edge(p).d,
    n: (p) => {
      const { d, nrm } = edge(p);
      const t = Math.max(0, 1 + d / bevel); // 1 at the edge, 0 a bevel in
      const bx = (p[0] - cx) / ext * dome, by = (p[1] - cy) / ext * dome;
      return norm([nrm[0] * t * 0.85 + bx, nrm[1] * t * 0.85 + by, 1]);
    },
  };
}

/** A rivet: a brass dot. */
const rivet = (at, z = 50) => ({ ...rod(at, at, 0.75, 'brass', z), rivet: true });

/** `parts` turned by `deg` about `pivot`, then moved by `move`. */
function place(parts, { deg = 0, pivot = [16, 16], move = [0, 0] } = {}) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  // A screen point back into the parts' frame, and a normal from the frame out to the screen.
  const back = (p) => {
    const x = p[0] - move[0] - pivot[0], y = p[1] - move[1] - pivot[1];
    return [x * c + y * s + pivot[0], -x * s + y * c + pivot[1]];
  };
  const out = (n) => [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
  return parts.map((q) => ({ ...q, sd: (p) => q.sd(back(p)), n: (p) => out(q.n(back(p))) }));
}
/** Where a point of the parts' frame lands once placed (for hotspots). */
function placePoint(p, { deg = 0, pivot = [16, 16], move = [0, 0] } = {}) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const x = p[0] - pivot[0], y = p[1] - pivot[1];
  return [x * c - y * s + pivot[0] + move[0], x * s + y * c + pivot[1] + move[1]];
}

// ---- The gauntlet's pieces. A right hand from the back, wrist at the bottom, about 20 pixels wide.

/** The cuff (flaring to the bottom), its brass band with rivets, and the back of the hand in two overlapping lames. */
function wristAndBack() {
  return [
    plate([[9.5, 23.5], [24.5, 23.5], [26.5, 30.5], [7.5, 30.5]], 'steel', 1, 1.8, 0.6),
    plate([[9, 22.4], [25, 22.4], [25.4, 25.4], [8.6, 25.4]], 'brass', 3, 1.1, 0.1),
    rivet([11.5, 24]), rivet([17, 24]), rivet([22.5, 24]),
    plate([[10.5, 17.6], [25.5, 17.6], [25, 23], [11, 23]], 'steel', 2, 1.5, 0.75),
    plate([[11, 13.8], [25, 14.4], [25.6, 18.6], [10.4, 18.6]], 'steel', 2.5, 1.5, 0.75),
  ];
}

/** A straight finger of three plates from its knuckle `k`, `len` long, leaning `lean` degrees (0 straight up). */
function finger(k, len, lean, r, z) {
  const a = (lean * Math.PI) / 180;
  const at = (t) => [k[0] + Math.sin(a) * len * t, k[1] - Math.cos(a) * len * t];
  return [
    rod(at(0), at(0.36), r, 'steel', z + 0.3),
    rod(at(0.4), at(0.68), r * 0.95, 'steel', z + 0.2),
    rod(at(0.72), at(1), r * 0.88, 'steel', z + 0.1),
  ];
}
/** Where a finger from `finger` ends (its tip, past the last plate's end by its radius). */
function fingertip(k, len, lean, r) {
  const a = (lean * Math.PI) / 180;
  return [k[0] + Math.sin(a) * (len + r * 0.88), k[1] - Math.cos(a) * (len + r * 0.88)];
}

/** A curled finger: its knuckle plate on top, the first plate folded down under it. */
function curled(k, r, z) {
  return [rod([k[0] - 0.6, k[1]], [k[0] + 0.6, k[1] + 0.4], r, 'steel', z + 0.2), rod([k[0], k[1] + 1.8], [k[0] + 0.3, k[1] + 3.4], r * 0.9, 'dark', z)];
}

/** The thumb, from the side of the palm, in two plates; `spread` 0 lies along the hand, 1 sticks out. */
function thumb(spread, z) {
  const base = [11.5, 21];
  const a = ((-28 - spread * 32) * Math.PI) / 180;
  const mid = [base[0] + Math.sin(a) * 5.2, base[1] - Math.cos(a) * 5.2];
  const a2 = a + 0.35;
  const tip = [mid[0] + Math.sin(a2) * 3.6, mid[1] - Math.cos(a2) * 3.6];
  return [rod(base, mid, 2.6, 'steel', z + 0.1), rod(mid, tip, 2.25, 'steel', z)];
}

/** Index finger up, the rest curled. */
const POINTING = { tip: fingertip([13.6, 15], 12, -2, 2.5) };
function pointing() {
  return [...wristAndBack(), ...finger([13.6, 15], 12, -2, 2.5, 6), ...curled([18.2, 14.6], 2.35, 5), ...curled([21.7, 15.2], 2.3, 5.5), ...curled([24.8, 16.2], 2.05, 6), ...thumb(0.15, 8)];
}
/** Open, fingers spread. */
function open() {
  return [
    ...wristAndBack(),
    ...finger([13.4, 15], 11.5, -11, 2.4, 6),
    ...finger([17.4, 14.4], 12.5, -3, 2.4, 6),
    ...finger([21.2, 14.8], 11.8, 5, 2.3, 6),
    ...finger([24.6, 16], 9.4, 13, 2.05, 6),
    ...thumb(1, 8),
  ];
}
/** A fist: four knuckle plates on top, the fingers folded under, the thumb across them. */
function fist() {
  return [
    ...wristAndBack(),
    ...curled([12.6, 11.8], 2.8, 6), ...curled([16.8, 11.2], 2.85, 6.5), ...curled([20.9, 11.6], 2.75, 7), ...curled([24.5, 12.8], 2.45, 7.5),
    rod([9.6, 19.2], [16.4, 17.8], 2.7, 'steel', 9.2), rod([16.4, 17.8], [21.2, 16.6], 2.3, 'steel', 9),
  ];
}

// ---- Badges, drawn the same way over a corner.

/** A red ring struck through: "can't". */
function noSign(c, r) {
  const ring = { ...rod(c, c, r, 'red', 60) };
  const hole = rod(c, c, r - 1.9, 'red', 60);
  const slash = rod([c[0] - r * 0.6, c[1] + r * 0.6], [c[0] + r * 0.6, c[1] - r * 0.6], 0.95, 'red', 61);
  return [{ ...ring, sd: (p) => Math.max(ring.sd(p), -hole.sd(p)) }, slash];
}
/** A red cross. */
function cross(c, r) {
  return [rod([c[0] - r, c[1] - r], [c[0] + r, c[1] + r], 1.15, 'red', 60), rod([c[0] - r, c[1] + r], [c[0] + r, c[1] - r], 1.15, 'red', 61)];
}
/** A red sight: a ring with four ticks and an open centre. */
function sight(c, r) {
  const ring = rod(c, c, r, 'red', 60);
  const hole = rod(c, c, r - 1.4, 'red', 60);
  const tick = (dx, dy) => rod([c[0] + dx * (r - 2.6), c[1] + dy * (r - 2.6)], [c[0] + dx * (r + 1.2), c[1] + dy * (r + 1.2)], 0.55, 'red', 61);
  return [{ ...ring, sd: (p) => Math.max(ring.sd(p), -hole.sd(p)) }, tick(1, 0), tick(-1, 0), tick(0, 1), tick(0, -1)];
}

// ---- The cursors: their parts and the art pixel that clicks.

const DIAG = { deg: -38, pivot: [16, 20], move: [0, -3] };
/** Each cursor: its parts as placed, and its hotspot in art pixels. */
const CURSORS = {
  pointer: { parts: place(pointing(), DIAG), hot: placePoint(POINTING.tip, DIAG) },
  click: { parts: place(pointing(), { move: [0, 1] }), hot: placePoint(POINTING.tip, { move: [0, 1] }) },
  grab: { parts: place(open(), { move: [-1, 0] }), hot: [16, 16] },
  drag: { parts: place(fist(), { move: [-1, 2] }), hot: [16, 16] },
  no: { parts: [...place(pointing(), { move: [-3, 1] }), ...noSign([24.5, 24.5], 6)], hot: placePoint(POINTING.tip, { move: [-3, 1] }) },
  destroy: { parts: [...place(fist(), { move: [-3, 1] }), ...cross([25, 25], 4.2)], hot: [16, 16] },
  target: { parts: [...place(pointing(), { ...DIAG, move: [5, 3] }), ...sight([7, 7], 6)], hot: [7, 7] },
};

// ---- Rendering.

function render(parts, seed) {
  const id = Array.from({ length: SIZE }, () => new Array(SIZE).fill(-1));
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const p = [x + 0.5, y + 0.5];
      let best = -1;
      parts.forEach((q, i) => {
        if (q.sd(p) <= 0 && (best < 0 || q.z >= parts[best].z)) best = i;
      });
      id[y][x] = best;
    }
  const px = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => [0, 0, 0, 0]));
  const at = (x, y) => (x >= 0 && y >= 0 && x < SIZE && y < SIZE ? id[y][x] : -1);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = id[y][x];
      if (i < 0) continue;
      const q = parts[i];
      const ramp = RAMPS[q.mat];
      if (q.rivet) {
        px[y][x] = shade(ramp, 0.62);
        continue;
      }
      const n = q.n([x + 0.5, y + 0.5]);
      const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      // A dim body, a soft ridge of light where the plate faces the light, a sharp worn edge right on it, and the grain.
      let v = 0.07 + 0.66 * d ** 4 + 0.22 * d ** 40 + 0.06 * grain(x, y, seed) + 0.04 * grain(x >> 1, y >> 1, seed + 7);
      if (q.mat === 'red') v += 0.22;
      // A joint: a higher part over this one just beside it casts a line; between plates of one finger, a fainter one.
      let seam = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = at(x + dx, y + dy);
        if (j < 0 || j === i || parts[j].rivet || parts[j].mat === 'red' || parts[j].z <= q.z) continue;
        seam = Math.max(seam, Math.floor(parts[j].z) !== Math.floor(q.z) ? 1 : 0.55);
      }
      v = v * (1 - 0.75 * seam);
      px[y][x] = shade(ramp, v);
    }
  // The ink outline round everything drawn (4-neighbours), then the shadow one pixel down and right of that.
  const solid = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && px[y][x][3] === 255;
  const ink = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (!solid(x, y) && (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1))) ink.push([x, y]);
  for (const [x, y] of ink) px[y][x] = INK;
  // A faint warm rim round the ink, so the dark iron still reads on the menus' dark panels.
  const inked = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && px[y][x][3] === 255;
  const rim = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (!inked(x, y) && (inked(x + 1, y) || inked(x - 1, y) || inked(x, y + 1) || inked(x, y - 1))) rim.push([x, y]);
  for (const [x, y] of rim) px[y][x] = RIM;
  return px;
}

/** An RGBA PNG of `px` with each art pixel `scale` screen pixels square; `bg` fills see-through pixels (a preview). */
function png(px, scale, bg) {
  const h = px.length * scale;
  const w = px[0].length * scale;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      let c = px[Math.floor(y / scale)][Math.floor(x / scale)];
      if (bg && c[3] < 255) {
        const b = bg(x, y), a = c[3] / 255;
        c = [0, 1, 2].map((k) => Math.round(c[k] * a + b[k] * (1 - a))).concat(255);
      }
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
const hotspots = {};
const drawn = {};
for (const [name, c] of Object.entries(CURSORS)) {
  const px = (drawn[name] = render(c.parts, Object.keys(CURSORS).indexOf(name) + 1));
  writeFileSync(join(OUT, `${name}.png`), png(px, 1));
  writeFileSync(join(OUT, `${name}@2x.png`), png(px, 2));
  hotspots[name] = c.hot.map((v) => Math.max(0, Math.min(SIZE - 1, Math.floor(v))));
}
writeFileSync(join(OUT, 'hotspots.json'), `${JSON.stringify(hotspots, null, 2)}\n`);

const arg = process.argv.indexOf('--preview');
if (arg > 0) {
  // Every cursor at 6x on a tile of the menu's panel colours (a checker so the outline and shadow read), its hotspot marked in green.
  const T = SIZE + 4;
  const names = Object.keys(CURSORS);
  const sheet = Array.from({ length: T }, () => Array.from({ length: T * names.length }, () => [0, 0, 0, 0]));
  names.forEach((name, i) => {
    drawn[name].forEach((row, y) => row.forEach((c, x) => c[3] && (sheet[y + 2][i * T + x + 2] = c)));
    const [hx, hy] = hotspots[name];
    sheet[hy + 2][i * T + hx + 2] = [60, 255, 90, 255];
  });
  const bg = (x, y) => ((Math.floor(x / 12) + Math.floor(y / 12)) % 2 ? [0x27, 0x1f, 0x36] : [0x1b, 0x16, 0x26]);
  writeFileSync(process.argv[arg + 1], png(sheet, 6, bg));
}
console.log(`cursors written to ${OUT}`);
