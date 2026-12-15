/**
 * Writes the drawn rooms of free Brushes (docs/plans/free-brushes.md, Stage 5: the two showcase rooms, then `delta`, `helix`, `ruin`, `sunken` and `prow`) to `data/delver/rooms/`:
 * `node tools/rooms/free-rooms.mjs`. Their corners are worked out here with trig, as the Map Editor's tools do, and snapped (to 1/4 m or the 1/16 m
 * vertex step); the game only reads the corners. Run it again after changing a number; then `npm run room-check -- rotunda throne delta helix ruin sunken prow`.
 *
 *  - `rotunda` (Boss-preferred, 26 x 26 m): a round floor (16 sides, about 10 m) inside a ring gallery 2 m up that fills the corners, broken at the n
 *    and s doorways (at the floor); the e and w doorways open onto it. Two curved Ramps (half turns of each other) climb along the round wall to
 *    landings on the gallery.
 *  - `throne` (28 x 28 m): a round dais 1 m up (12 sides) in the room's north half, in a lava moat, a rotated Ramp up onto it over a gap in the moat
 *    from the south; the centre in the south half.
 *  - `delta` (26 x 26 m, Fight or Empty): a lava river from the north wall splits at 45° into two arms round a wedge-shaped island that holds the
 *    s doorway and the centre; each arm runs into a side wall under its e or w doorway and is crossed by a bridge square to it (so slanted, 3.5 m
 *    wide) from that doorway's bank to the island. The island's tip is a prow 1 m up, its slanted sides on the arms' banks, a Ramp up onto it.
 *  - `helix` (Boss-preferred, 26 x 26 m): a round core (16 sides, radius 3 m, 3 m up) in the room's north half, a curved Ramp winding three quarters
 *    round it from the north-west to a landing on the north wall, 3 m up, and a straight Ramp down from the landing east along that wall; the
 *    centre in the south half.
 *  - `ruin` (26 x 26 m, Fight or Empty, a doorway on each wall): broken walls at odd angles round a clear centre, for sneaking past the Warbands'
 *    view cones: four 3 m high and four 1 m (waist) high, each a bent polyline; a diamond tower base 2 m up with a slab (a Ramp) leaning on it,
 *    and three pillar stumps 1 m up (two octagons, a diamond), each with a slab up onto it.
 *  - `sunken` (26 x 26 m, Fight or Empty, a doorway on each wall, all 2 m up): a round pit 2 m deep (16 sides, about 10 m) fills the room, the room's
 *    floor its bottom and the centre down in it; a ledge at the doorways' level runs all round it (3.5 m wide at the walls' middles, filling the
 *    corners), and one curved Ramp along the pit's wall climbs from the pit floor at the east to a landing on the ledge at the north-east.
 *  - `prow` (Boss-preferred, 26 x 26 m): a ship's bow 2 m up juts from the north wall, its slanted sides at 45° meeting at a tip 6 m in front of the
 *    centre; a lava triangle lies each side of the tip along those sides, and a rotated Ramp climbs square onto each slanted side beside its lava.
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

// --- delta -----------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // The river: a trunk 4 m wide from the north wall, ending in a point at the island's tip T; each arm a band at 45° (its banks x + z = 4 and
  // x + z = 8 on the east, 2.83 m across), cut by a bridge square to it into an upper and a lower piece. The arms' upper pieces share an edge with the
  // trunk's point, from T to its corner (2, 6) or (-2, 6): the ray from the trunk's corners' mean through that corner runs on into the arm's lava, and
  // through T straight down the island (no sliver of floor between two cuts at a shared corner). The lower pieces share no corner.
  const T = P(0, 4);
  const trunk = [P(-2, H), P(2, H), P(2, 6), T, P(-2, 6)];
  // The bridge: from the island's bank (6.5, -2.5) to (9, -5) across to the outer bank (8.5, -0.5) to (11, -3): 3.54 m wide, square to the arm.
  const upper = [T, P(2, 6), P(8.5, -0.5), P(6.5, -2.5)];
  // The lower piece runs into the east wall under the e doorway (its box from z -3 down, out of the doorway's apron).
  const lower = [P(9, -5), P(11, -3), P(H, -5), P(H, -9)];
  const brushes = [];
  const pool = (id, ps) => {
    const outline = ccw(ps);
    brushes.push({ kind: 'hole', id: `river-${id}`, outline, y: 0 }, { kind: 'hazard', id: `lava-${id}`, outline, y: -4, hazard: 'lava' });
  };
  pool('trunk', trunk);
  pool('e1', upper);
  pool('e2', lower);
  pool('w1', upper.map(mirrorX));
  pool('w2', lower.map(mirrorX));
  // The prow: the island's tip raised 1 m, its slanted sides on the arms' inner banks, a Ramp up onto it from the south; the centre below it.
  brushes.push({ kind: 'platform', id: 'prow', outline: ccw([T, P(-5, -1), P(5, -1)]), top: 1, material: 'basalt' });
  brushes.push({ kind: 'ramp', id: 'prow-steps', rect: { x0: -3, z0: -3, x1: 3, z1: -1 }, lo: 0, hi: 1, up: 'n', material: 'basalt' });
  const room = { name: 'delta', half: [H, H], doorways: { e: 0, s: 0, w: 0 }, centre: [0, -7], kinds: ['Fight', 'Empty'], island: 3, weight: 6, brushes };
  writeFileSync(new URL('delta.json', OUT), fileText(room));
}

// --- helix -----------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // The core: a round pillar (a regular 16-gon, radius 3) at C, a Platform at the landing's height (3 m), as Stage 8's spiral core: its top is part of
  // the landing. A Platform to the ceiling cannot stand in a drawn room (its top would raise the room's ceiling, which is its highest floor plus
  // HALL_STOREY). Its corners at 22.5° k from C, on the vertex step: every ray from C through one runs along a slice's radial edge (no sliver).
  const C = P(0, 3);
  const [R0, R1] = [3, 6.5];
  const at = (deg, r) => P(snap(C.x + r * Math.cos((deg * Math.PI) / 180), 1 / 16), snap(C.z + r * Math.sin((deg * Math.PI) / 180), 1 / 16));
  const core = Array.from({ length: 16 }, (_, k) => at(22.5 * k, R0));
  const brushes = [{ kind: 'platform', id: 'core', outline: ccw(core), top: 3, material: 'basalt' }];
  // The climb: a curved Ramp three quarters round the core (12 slices of 22.5°, 0.25 m each, as Stage 4's test spiral), 3.5 m wide, from its foot at
  // the north-west (135°) anticlockwise through the west, south and east to its head at the north-east (45°), 3 m up. Left (inner) and right (outer)
  // as seen walking up. The north quarter between head and foot stays open: the landing in its east half, the way to the foot in its west half.
  const left = [];
  const right = [];
  for (let k = 0; k <= 12; k++) {
    left.push(at(135 + 22.5 * k, R0));
    right.push(at(135 + 22.5 * k, R1));
  }
  brushes.push({ kind: 'ramp', id: 'climb', lo: 0, hi: 3, left, right, material: 'stone' });
  // The landing: from the Ramp's head north to the wall, between the core's north corner (x 0) and x 5, at the core's height; it covers the core's
  // north-east cap (the chord from its 45° corner to its 90° one is its edge). Its west face runs on the ray from C through the core's north corner.
  const landing = [at(45, R0), at(45, R1), P(5, 9), P(5, H), P(0, H), at(90, R0)];
  brushes.push({ kind: 'platform', id: 'landing', outline: ccw(landing), top: 3, material: 'basalt' });
  // The way down: a straight Ramp from the landing east along the north wall to the floor, 6 m for 3 m (1 in 2), 4 m wide. A free Ramp of one slice,
  // not a rect one: a rect Brush's edges split the room's floor along their whole lines, and x 5 ran 0.375 m past the climb's outer corner at 315°,
  // leaving a sliver of floor there that the navmesh never reached (found by ai-walk). Left and right as seen walking up (west).
  brushes.push({ kind: 'ramp', id: 'descent', lo: 0, hi: 3, left: [P(11, 9), P(5, 9)], right: [P(11, H), P(5, H)], material: 'stone' });
  const room = { name: 'helix', half: [H, H], doorways: { e: 0, s: 0, w: 0 }, centre: [0, -8], boss: true, weight: 4, brushes };
  writeFileSync(new URL('helix.json', OUT), fileText(room));
}

// --- ruin ------------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // No whole pillar: a Platform to the ceiling cannot stand in a drawn room (see helix), and a closed loop of Walls round one leaves a pocket of floor
  // the walk check refuses (nothing walks into it). Every Platform needs a walkable way up too (the walk check counts no Jump), so each stump has its
  // slab. A Wall's heights are whole metres in a room, so the low walls are 1 m (Stage 6's COVER_LOW is 1.25), the broken ones COVER_HIGH (3 m).
  // Pillars as Stage 6's: an octagon (a square with its corners cut) or a diamond (a square turned 45°, its corners on the square's sides' middles).
  const octagon = (cx, cz, s, cut) => {
    const [x0, x1, z0, z1] = [cx - s / 2, cx + s / 2, cz - s / 2, cz + s / 2];
    return [P(x0 + cut, z0), P(x1 - cut, z0), P(x1, z0 + cut), P(x1, z1 - cut), P(x1 - cut, z1), P(x0 + cut, z1), P(x0, z1 - cut), P(x0, z0 + cut)];
  };
  const diamond = (cx, cz, s) => [P(cx, cz - s / 2), P(cx + s / 2, cz), P(cx, cz + s / 2), P(cx - s / 2, cz)];
  const brushes = [];
  const stump = (id, outline, top) => brushes.push({ kind: 'platform', id, outline: ccw(outline), top, material: 'stone' });
  // A slab: a free Ramp of one slice from its foot up onto a stump's face (left and right as seen walking up).
  const slab = (id, top, left, right) => brushes.push({ kind: 'ramp', id, lo: 0, hi: top, left, right, material: 'stone' });
  const wall = (id, corners, top) => brushes.push({ kind: 'wall', id, a: corners[0], b: corners.at(-1), via: corners.slice(1, -1), bottom: 0, top });
  // North-east: a fallen tower's base, a diamond 2 m up (4.5 m across), a slab leaning on its south-west face, square to it (3.2 m wide, 4.2 m long).
  stump('base', diamond(9.5, 8.5, 4.5), 2);
  slab('base-slab', 2, [P(4.25, 5.5), P(7.25, 8.5)], [P(6.5, 3.25), P(9.5, 6.25)]);
  wall('broken-ne', [P(4.5, 11.5), P(5, 10.5), P(5.75, 9.25)], 3);
  wall('low-ne', [P(9.5, 4), P(10.5, 4.5), P(11.5, 5)], 1);
  // North-west: an octagonal stump 1 m up (4 m across), a slab up onto its south face; a broken wall east of it, a low wall nearer the centre.
  stump('stump-nw', octagon(-9, 9, 4, 0.875), 1);
  slab('stump-nw-slab', 1, [P(-10.125, 5), P(-10.125, 7)], [P(-7.875, 5), P(-7.875, 7)]);
  wall('broken-nw', [P(-5.5, 11), P(-5, 9.75), P(-4.5, 8.5)], 3);
  wall('low-nw', [P(-6.5, 4.5), P(-5.25, 5.75), P(-4, 7)], 1);
  // South-east: an octagonal stump 1 m up, a slab up onto its north face; a broken wall towards the centre, a low wall towards the s doorway.
  stump('stump-se', octagon(9, -7.5, 4, 0.875), 1);
  slab('stump-se-slab', 1, [P(10.125, -3.5), P(10.125, -5.5)], [P(7.875, -3.5), P(7.875, -5.5)]);
  wall('broken-se', [P(4.5, -6.5), P(5.25, -5.25), P(6, -4)], 3);
  wall('low-se', [P(4.5, -9.5), P(5.25, -10.5), P(6, -11.5)], 1);
  // South-west: a diamond stump 1 m up (4.25 m across), a slab leaning on its north-east face (3 m wide); a broken wall by the w doorway, a low
  // wall in the corner.
  stump('stump-sw', diamond(-7.5, -9, 4.25), 1);
  slab('stump-sw-slab', 1, [P(-3.875, -7.5), P(-5.375, -9)], [P(-6, -5.375), P(-7.5, -6.875)]);
  wall('broken-sw', [P(-12, -7), P(-10.5, -5.5), P(-9.5, -4)], 3);
  wall('low-sw', [P(-11.5, -9), P(-10.75, -10.25), P(-10, -11.5)], 1);
  const room = { name: 'ruin', half: [H, H], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 0], kinds: ['Fight', 'Empty'], weight: 6, brushes };
  writeFileSync(new URL('ruin.json', OUT), fileText(room));
}

// --- sunken ----------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // A doorway's level is LEVEL_RISE (2 m) a step, so the pit is 2 m deep, not 1.5: the room's floor is the pit's bottom (the centre must stand on it,
  // CENTRE_CLEAR from every Brush) and the ledge is free Platforms 2 m up, edge to edge round the pit, each box clear of the centre. The pit's wall is
  // rotunda's (16 sides, about 10 m, on the 1/2 m grid), but whole: the ledge is unbroken, every doorway opening onto it.
  const w = [P(9.5, 3), P(7.75, 6), P(5.5, 8.5), P(3, 9.5)];
  const brushes = [];
  const ledge = (id, ps) => brushes.push({ kind: 'platform', id, outline: ccw(ps), top: 2, material: 'mossy' });
  // A chord's piece on each wall's middle (holding its doorway's floor), then a quarter's three pieces each way, their cuts square to the walls from
  // the pit's corners (each shared corner on the line both pieces' cuts run along: no sliver of floor).
  const east = [P(w[0].x, -3), P(H, -3), P(H, 3), w[0]];
  const north = [w[3], mirrorX(w[3]), P(-3, H), P(3, H)];
  const quarter = [
    [w[0], P(H, w[0].z), P(H, w[1].z), w[1]],
    [w[1], P(H, w[1].z), P(H, H), P(w[2].x, H), w[2]],
    [w[2], P(w[2].x, H), P(w[3].x, H), w[3]],
  ];
  ledge('ledge-e', east);
  ledge('ledge-w', east.map(mirrorX));
  ledge('ledge-n', north);
  ledge('ledge-s', north.map(mirrorZ));
  const turns = [['ne', (p) => p], ['se', mirrorZ], ['nw', mirrorX], ['sw', half]];
  for (const [name, f] of turns) quarter.forEach((q, k) => ledge(`ledge-${name}${k + 1}`, q.map(f)));
  // The way down: rotunda's curved Ramp, alone. From the pit floor at w0 up along the chords w0-w1-w2 (its right side, at the wall, rising
  // anticlockwise), 8 slices of 0.25 m (a twisted slice's step), its inner side straight from u0 to u2 (its box 4 m off the centre on x), and a landing
  // on the chord w2-w3 at the ledge's height, its inner corner u3 a quarter of u0-u2 on (the step's inner face runs on along it: no sharp corner).
  const u = [P(6.5, 2), P(4, 6.5), P(3.375, 7.625)];
  const lerp = (a, b, t) => P(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
  const left = [];
  const right = [];
  for (let s = 0; s <= 8; s++) {
    right.push(s < 4 ? lerp(w[0], w[1], s / 4) : lerp(w[1], w[2], (s - 4) / 4));
    left.push(lerp(u[0], u[1], s / 8));
  }
  brushes.push({ kind: 'ramp', id: 'step', lo: 0, hi: 2, left, right, material: 'stone' });
  ledge('landing', [u[1], w[2], w[3], u[2]]);
  const room = { name: 'sunken', half: [H, H], doorways: { n: 1, e: 1, s: 1, w: 1 }, centre: [0, 0], kinds: ['Fight', 'Empty'], weight: 6, brushes };
  writeFileSync(new URL('sunken.json', OUT), fileText(room));
}

// --- prow ------------------------------------------------------------------------------------------------------------------------------------
{
  const H = 13;
  // The bow: one convex Platform 2 m up from the north wall, 14 m wide, its slanted sides at 45° meeting at the tip T, 4 m in front of the
  // centre's keep (the centre at (0, -8), CENTRE_CLEAR 4: the bow's box from z -2 up).
  const T = P(0, -2);
  const S = P(7, 5);
  const brushes = [{ kind: 'platform', id: 'bow', outline: ccw([T, S, P(7, H), P(-7, H), mirrorX(S)]), top: 2, material: 'onyx' }];
  // The lava: a triangle each side of the tip, from T 4.24 m up the bow's slanted side to Q, square out from it to (6, -2), and back along z -2 to T.
  // Its box keeps LAVA_CENTRE (6 m) from the centre (z -2 up) and LAVA_LANE (1 m) from the e doorway's lane (x 6 in): z -2 is the line both
  // pools' southern edges run along, so the floor's edge runs straight past the tip.
  const Q = P(3, 1);
  const pool = (id, ps) => {
    const outline = ccw(ps);
    brushes.push({ kind: 'hole', id: `pool-${id}`, outline, y: 0 }, { kind: 'hazard', id: `lava-${id}`, outline, y: -4, hazard: 'lava' });
  };
  const east = [T, P(6, -2), Q];
  pool('e', east);
  pool('w', east.map(mirrorX));
  // The Ramps: each square to a slanted side, its head on it from Q to (6, 4) (4.24 m wide), 4.24 m long for 2 m; its south side on the pool's
  // edge from Q to (6, -2), so a body on it is beside the lava. Left and right as seen walking up (north-west on the east one).
  const up = { left: [P(6, -2), Q], right: [P(9, 1), P(6, 4)] };
  brushes.push({ kind: 'ramp', id: 'ramp-e', lo: 0, hi: 2, ...up, material: 'stone' });
  // Mirrored, its sides swap (seen walking up north-east).
  brushes.push({ kind: 'ramp', id: 'ramp-w', lo: 0, hi: 2, left: up.right.map(mirrorX), right: up.left.map(mirrorX), material: 'stone' });
  const room = { name: 'prow', half: [H, H], doorways: { e: 0, s: 0, w: 0 }, centre: [0, -8], boss: true, weight: 4, brushes };
  writeFileSync(new URL('prow.json', OUT), fileText(room));
}
