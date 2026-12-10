/**
 * Writes the two showcase drawn rooms of free Brushes (docs/plans/free-brushes.md, Stage 5) to `data/delver/rooms/`: `node tools/rooms/free-rooms.mjs`.
 * Their corners are worked out here with trig, as the Map Editor's tools do, and snapped (to 1/4 m or the 1/16 m vertex step); the game only reads the
 * corners. Run it again after changing a number; then `npm run room-check -- rotunda throne`.
 *
 *  - `rotunda` (Boss-preferred, 26 x 26 m): a round floor (16 sides, about 10 m) inside a ring gallery 2 m up that fills the corners, broken at the n
 *    and s doorways (at the floor); the e and w doorways open onto it. Two curved Ramps (half turns of each other) climb along the round wall to
 *    landings on the gallery.
 *  - `throne` (28 x 28 m): a round dais 1 m up (12 sides) in the room's north half, in a lava moat, a rotated Ramp up onto it over a gap in the moat
 *    from the south; the centre in the south half.
 */
import { writeFileSync } from 'node:fs';

const OUT = new URL('../../data/delver/rooms/', import.meta.url);
const snap = (v, step) => Math.round(v / step) * step + 0;
const P = (x, z) => ({ x: x + 0, z: z + 0 });
/** Anticlockwise (positive area), as the parser stores an outline. */
const ccw = (ps) => {
  const a = ps.reduce((t, p, k) => t + p.x * ps[(k + 1) % ps.length].z - ps[(k + 1) % ps.length].x * p.z, 0);
  return a < 0 ? [...ps].reverse() : ps;
};
const mirrorX = (p) => P(-p.x, p.z);
const mirrorZ = (p) => P(p.x, -p.z);
const half = (p) => P(-p.x, -p.z);

/** The room file's text as the Map Editor's Save writes it (`roomFileText`): one Brush a line. */
function fileText(room) {
  const { brushes, ...head } = room;
  const lines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return `{\n${[...lines, `  "brushes": [\n${brushes.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]`].join(',\n')}\n}\n`;
}

// --- rotunda ---------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // The round wall's corners in the north-east quarter (about 10 m out, on the 1/2 m grid), from the east chord (|z| < 3) to the north one (|x| < 3).
  const w = [P(9.5, 3), P(7.75, 6), P(5.5, 8.5), P(3, 9.5)];
  // The curved Ramps' inner side, straight from u0 to u2 (a bend there would stand its skirts at a sharp corner), and the landing's inner corner u3.
  // Its box keeps CENTRE_CLEAR (4 m) from the centre on x; its eighths lie on the vertex step. The landing's inner corner u3 is on the same line (a
  // quarter of u0-u2 on), so the landing's face goes on from the Ramp's inner skirt: the compiler refuses Walls apart by under 0.7 m that are not in line.
  const u = [P(6.5, 2), null, P(4, 6.5), P(3.375, 7.625)];
  const brushes = [];
  const gallery = (id, ps) => brushes.push({ kind: 'platform', id, outline: ccw(ps), top: 2, material: 'marble' });
  // The gallery: the east and west chords' pieces, then a quarter's three pieces each way.
  const east = [P(w[0].x, -3), P(H, -3), P(H, 3), w[0]];
  const quarter = [
    [w[0], P(H, w[0].z), P(H, w[1].z), w[1]],
    [w[1], P(H, w[1].z), P(H, H), P(w[2].x, H), w[2]],
    [w[2], P(w[2].x, H), P(w[3].x, H), w[3]],
  ];
  gallery('gallery-e', east);
  gallery('gallery-w', east.map(mirrorX));
  const turns = [['ne', (p) => p], ['se', mirrorZ], ['nw', mirrorX], ['sw', half]];
  for (const [name, f] of turns) quarter.forEach((q, k) => gallery(`gallery-${name}${k + 1}`, q.map(f)));
  // A curved Ramp from the floor at w0 up along the chords w0-w1-w2 to a landing on the chord w2-w3: 8 slices, 0.25 m each.
  const left = [];
  const right = [];
  for (let s = 0; s <= 8; s++) {
    const [k, t] = [Math.min(Math.floor(s / 4), 1), s === 8 ? 1 : (s % 4) / 4];
    const lerp = (a, b, tt) => P(a.x + (b.x - a.x) * tt, a.z + (b.z - a.z) * tt);
    const kk = s === 8 ? 1 : k;
    // Rising anticlockwise: the outer side (at the wall) is on the right seen walking up.
    right.push(lerp(w[kk], w[kk + 1], s === 8 ? 1 : t));
    left.push(lerp(u[0], u[2], s / 8));
  }
  const ramp = (id, f) => brushes.push({ kind: 'ramp', id, lo: 0, hi: 2, left: left.map(f), right: right.map(f), material: 'stone' });
  const landing = [u[2], w[2], w[3], u[3]];
  ramp('ramp-e', (p) => p);
  gallery('landing-e', landing);
  ramp('ramp-w', half);
  gallery('landing-w', landing.map(half));
  const room = { name: 'rotunda', half: [H, H], doorways: { n: 0, e: 1, s: 0, w: 1 }, centre: [0, 0], boss: true, brushes };
  writeFileSync(new URL('rotunda.json', OUT), fileText(room));
}

// --- throne ----------------------------------------------------------------------------------------------------------------------------------
{
  const H = 14;
  const c = P(0, 4.75);
  const R_DAIS = 4.5;
  // 12 corners at 15° + 30° k, so the dais has a flat edge facing south (the Ramp's head), on the 1/8 m grid from its centre.
  const d = Array.from({ length: 12 }, (_, k) => {
    const a = ((15 + 30 * k) * Math.PI) / 180;
    return P(c.x + snap(R_DAIS * Math.cos(a), 1 / 8), c.z + snap(R_DAIS * Math.sin(a), 1 / 8));
  });
  // The moat's outer corners 1.5 times as far out, on the vertex step: each exactly on the line from the dais's centre through its dais corner,
  // as the dais's radial cut runs (a corner off that line leaves a sliver of floor at it).
  const m = d.map((p) => P(c.x + 1.5 * (p.x - c.x), c.z + 1.5 * (p.z - c.z)));
  const brushes = [{ kind: 'platform', id: 'dais', outline: ccw(d), top: 1, material: 'onyx' }];
  // The moat: one Hole and its lava a side of the dais, but the south side (k 8, from 255° to 285°), where the Ramp crosses.
  for (let k = 0; k < 12; k++) {
    if (k === 8) continue;
    const q = ccw([d[k], m[k], m[(k + 1) % 12], d[(k + 1) % 12]]);
    brushes.push({ kind: 'hole', id: `moat-${k}`, outline: q, y: 0 }, { kind: 'hazard', id: `lava-${k}`, outline: q, y: -4, hazard: 'lava' });
  }
  // The Ramp up onto the dais: its foot the moat's outer corners, its head the dais's south edge (left and right seen walking north).
  brushes.push({ kind: 'ramp', id: 'steps', lo: 0, hi: 1, left: [m[8], d[8]], right: [m[9], d[9]], material: 'onyx' });
  const room = { name: 'throne', half: [H, H], doorways: { e: 0, s: 0, w: 0 }, centre: [0, -8], brushes };
  writeFileSync(new URL('throne.json', OUT), fileText(room));
}
