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
 *
 * And a second set (2026-12-22), each described where it is written below: `cauldrons`, `pinwheel`, `hourglass`, `fault`, `gauntlet`, `labyrinth`,
 * `rampart`, `crescent`, `terraces` and `amphitheatre` (Boss-preferred).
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

// The second set (2026-12-22): ten rooms, each its own kind of fight, none over 26 m a side (a 28 m room hardly ever fits a Hall). ----------------------------------------------------------------------------
/** The point `r` from `c` at `deg` degrees anticlockwise from east, on the vertex step. */
const polar = (c, r, deg) => P(snap(c.x + r * Math.cos((deg * Math.PI) / 180), 1 / 16), snap(c.z + r * Math.sin((deg * Math.PI) / 180), 1 / 16));
/** A regular `n`-gon round `c`, its first corner at `from` degrees. */
const ngon = (c, r, n, from = 0) => Array.from({ length: n }, (_, k) => polar(c, r, from + (360 * k) / n));
/** `p` turned a quarter clockwise about (0, 0). */
const quarterTurn = (p) => P(p.z, -p.x);
const platform = (id, ps, top, material) => ({ kind: 'platform', id, outline: ccw(ps), top, material });
const lavaPool = (id, ps) => [
  { kind: 'hole', id: `pool-${id}`, outline: ccw(ps), y: 0 },
  { kind: 'hazard', id: `lava-${id}`, outline: ccw(ps), y: -4, hazard: 'lava' },
];
/** A free Ramp, its sides as seen walking up. */
const freeRamp = (id, lo, hi, left, right, material = 'stone') => ({ kind: 'ramp', id, lo, hi, left, right, material });
const bentWall = (id, corners, top) => ({ kind: 'wall', id, a: corners[0], b: corners.at(-1), via: corners.slice(1, -1), bottom: 0, top });
const write = (room) => writeFileSync(new URL(`${room.name}.json`, OUT), fileText(room));

// --- cauldrons -------------------------------------------------------------------------------------------------------------------------------
{
  // Four round pools of three sizes, one a quarter of the room, 2.5 m or more off the walls: a cross of floor between them, a lane behind each.
  const H = 13;
  const pools = [['ne', P(7, 7), 3.5], ['sw', P(-7, -7), 3.5], ['nw', P(-7, 7), 3], ['se', P(7, -7), 2.5]];
  const brushes = pools.flatMap(([id, c, r]) => lavaPool(id, ngon(c, r, 12, 15)));
  write({ name: 'cauldrons', half: [H, H], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 0], kinds: ['Fight', 'Empty'], island: 3, weight: 4, brushes });
}

// --- pinwheel --------------------------------------------------------------------------------------------------------------------------------
{
  // Four lava blades, quarter turns of one, round a dry island. Between two blades a bridge at 45° (4.24 m wide, its sides on x - z = 1 and 7: odd, so
  // off the fields' dots) that misses the centre by 2.8 m: whoever crosses comes in at the island's side.
  const H = 13;
  let blade = [P(3, 4), P(5, 4), P(10, 9), P(-2, 9)];
  const brushes = [];
  for (const id of ['n', 'e', 's', 'w']) {
    brushes.push(...lavaPool(id, blade));
    blade = blade.map(quarterTurn);
  }
  write({ name: 'pinwheel', half: [H, H], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 0], kinds: ['Fight', 'Empty'], island: 3, weight: 4, brushes });
}

// --- hourglass -------------------------------------------------------------------------------------------------------------------------------
{
  // Two lava wedges from the side walls pinch a long room to a 5 m neck; past it a flared Ramp climbs to a terrace 2 m up. The lava runs on under the
  // Ramp's sides and the terrace's front, so a body knocked off either burns.
  const [W, D] = [10, 13];
  const wedge = [P(2.5, 0), P(W, -4), P(W, 7), P(4, 7), P(2.5, 3)];
  const brushes = [
    ...lavaPool('e', wedge),
    ...lavaPool('w', wedge.map(mirrorX)),
    { kind: 'platform', id: 'terrace', rect: { x0: -W, z0: 7, x1: W, z1: D }, top: 2, material: 'sand' },
    freeRamp('climb', 0, 2, [P(-2.5, 3), P(-4, 7)], [P(2.5, 3), P(4, 7)], 'sand'),
  ];
  write({ name: 'hourglass', half: [W, D], doorways: { n: 1, s: 0 }, centre: [0, -9], island: 5, weight: 12, brushes });
}

// --- fault -----------------------------------------------------------------------------------------------------------------------------------
{
  // The ground has slipped: the north-east half stands 2 m over the south-west one along a jagged line from wall to wall, with a crack of lava (3 m
  // along z) under the cliff, and two Ramps where it has closed. Every piece is cut along x at the line's corners.
  const H = 13;
  const line = [P(-H, 6.5), P(-7, 8), P(-3, 8), P(1, 3), P(4, 1.5), P(8, 1.5), P(11, -3.5), P(H, -4.5)];
  const ramps = { 1: 'west', 4: 'east' };
  const brushes = [];
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]];
    brushes.push(platform(`cliff-${k}`, [a, b, P(b.x, H), P(a.x, H)], 2, 'basalt'));
  }
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]];
    if (ramps[k]) brushes.push(freeRamp(`ramp-${ramps[k]}`, 0, 2, [P(a.x, a.z - 4), a], [P(b.x, b.z - 4), b], 'basalt'));
    else brushes.push(...lavaPool(`crack-${k}`, [a, b, P(b.x, b.z - 3), P(a.x, a.z - 3)]));
  }
  write({ name: 'fault', half: [H, H], doorways: { n: 1, e: 1, s: 0, w: 0 }, centre: [-4, -6], island: 5, weight: 6, brushes });
}

// --- gauntlet ------------------------------------------------------------------------------------------------------------------------------
{
  // Two bent walls, half turns of each other, each from a side wall across the way in: no straight line from the n or s doorway to the centre, and a
  // lava corner behind each. A wall leaves the side wall square (a slanted one would stand at a sharp corner to it), then slants.
  const [W, D] = [10, 13];
  const baffle = [P(-W, 5), P(-8, 5), P(2, 7)];
  // (Four corners, not a triangle: the judge reads a pool at its box's middle, which lies on a right triangle's long side.)
  const corner = [P(-W, 8), P(-6, 10), P(-5, D), P(-W, D)];
  const brushes = [
    bentWall('baffle-n', baffle, 3),
    bentWall('baffle-s', baffle.map(half), 3),
    ...lavaPool('nw', corner),
    ...lavaPool('se', corner.map(half)),
  ];
  write({ name: 'gauntlet', half: [W, D], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 0], brushes });
}

// --- labyrinth -----------------------------------------------------------------------------------------------------------------------------
{
  // Two broken rings of curved walls. The inner one's four arcs stand before the doorways (3 m high e and w, waist high n and s), its gaps on the
  // diagonals; the outer one's four stand on the diagonals, 3 m high, and hide the corners behind them.
  const H = 13;
  const arc = (r, from, to, n) => Array.from({ length: n + 1 }, (_, k) => polar(P(0, 0), r, from + ((to - from) * k) / n));
  const brushes = [];
  ['e', 'n', 'w', 's'].forEach((id, q) => brushes.push(bentWall(`inner-${id}`, arc(7, 90 * q - 30, 90 * q + 30, 4), q % 2 ? 1 : 3)));
  ['ne', 'nw', 'sw', 'se'].forEach((id, q) => brushes.push(bentWall(`outer-${id}`, arc(10.75, 90 * q + 25, 90 * q + 65, 2), 3)));
  write({ name: 'labyrinth', half: [H, H], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 0], weight: 4, brushes });
}

// --- rampart -------------------------------------------------------------------------------------------------------------------------------
{
  // A fort's wall across the south of the room, 2 m up, bowed out toward the s doorway, with a 6 m gate in its middle. Each half is a wall walk 3.5 m
  // deep with a parapet on its outer side near the side wall, and a Ramp up to it from the yard, where the centre and the other doorways are.
  const H = 13;
  const inner = [P(-3, -6.5), P(-H, -4)];
  const outer = [P(-H, -7.5), P(-11, -7.5), P(-7, -9.5), P(-3, -10.25)];
  // Cut in two at x -11, where the outer side bends inward (a Platform is convex).
  const cut = P(-11, -4.5);
  // (Its outer side leaves the side wall square: slanted there, it would stand at a sharp corner to it.) The Ramp's head lies on the walk's inner side, from 3/10 to 7/10 of it, and its foot 4.25 m out square to it.
  const on = (t) => P(inner[0].x + (inner[1].x - inner[0].x) * t, inner[0].z + (inner[1].z - inner[0].z) * t);
  const out = (p) => P(p.x + 1, p.z + 4);
  const [h0, h1] = [on(0.3), on(0.7)];
  const brushes = [];
  for (const [id, f] of [['w', (p) => p], ['e', mirrorX]]) {
    brushes.push(platform(`butt-${id}`, [inner[1], outer[0], outer[1], cut].map(f), 2, 'brick'));
    brushes.push(platform(`walk-${id}`, [cut, outer[1], outer[2], outer[3], inner[0]].map(f), 2, 'brick'));
    // Walking up south: the east side is on the left.
    const [l, r] = id === 'w' ? [h0, h1] : [h1, h0];
    brushes.push(freeRamp(`stair-${id}`, 0, 2, [out(l), l].map(f), [out(r), r].map(f), 'brick'));
    const rail = outer.slice(0, 3).map(f);
    brushes.push({ kind: 'rail', id: `parapet-${id}`, a: rail[0], b: rail[2], via: [rail[1]], y: 2, height: 1 });
  }
  write({ name: 'rampart', half: [H, H], doorways: { n: 0, e: 0, s: 0, w: 0 }, centre: [0, 5], weight: 4, brushes });
}

// --- crescent ------------------------------------------------------------------------------------------------------------------------------
{
  // One long curved Ramp (16 slices of about 9°, 0.25 m each, 4 m wide) from the s doorway round the west to a landing 4 m up at the n doorway: a running
  // fight on an open slope, floor on both sides of it. Rising clockwise, its inner side is on the right.
  const H = 13;
  const O = P(0, 0);
  const [R0, R1] = [6, 10];
  // Its head lies on the line 1 west to 2 north from O (116.565°), exactly, and the landing's west side runs on along that line to the wall: a side turning
  // there left a sliver of floor behind the Ramp's head that the navmesh never reached.
  const inner = P(-2.6875, 5.375);
  const angles = Array.from({ length: 16 }, (_, k) => 258 - ((258 - 116.565) * k) / 16);
  const brushes = [
    freeRamp('sweep', 0, 4, [...angles.map((a) => polar(O, R1, a)), P(-4.5, 9)], [...angles.map((a) => polar(O, R0, a)), inner], 'marble'),
    platform('landing', [inner, P(5, 7), P(5, H), P(-H / 2, H)], 4, 'marble'),
  ];
  write({ name: 'crescent', half: [H, H], doorways: { n: 2, e: 0, s: 0 }, centre: [6, -3], weight: 6, brushes });
}

// --- terraces ----------------------------------------------------------------------------------------------------------------------------
{
  // Two round terraces step up into the north-east corner, 2 m and 4 m: the n and e doorways open on the first. A Ramp climbs to it on the diagonal,
  // another from it to the top beside the n wall, so the way up turns.
  const H = 13;
  const K = P(H, H);
  const sector = (r, angles) => [K, ...angles.map((a) => polar(K, r, a))];
  // A Ramp on the chord from `a0` to `a1` degrees at `r`, its foot `run` m out square to it.
  const radial = (id, lo, hi, r, a0, a1, run) => {
    const [p, q] = [polar(K, r, a0), polar(K, r, a1)];
    const m = ((a0 + a1) / 2) * (Math.PI / 180);
    const foot = (v) => P(snap(v.x + run * Math.cos(m), 1 / 16), snap(v.z + run * Math.sin(m), 1 / 16));
    // Walking up toward K, the lower angle is on the left.
    return freeRamp(id, lo, hi, [foot(p), p], [foot(q), q]);
  };
  const brushes = [
    platform('low', sector(15.75, [180, 192, 205, 217.5, 232.5, 245, 258, 270]), 2, 'mossy'),
    platform('high', sector(8.5, [180, 195, 217, 235, 252, 270]), 4, 'mossy'),
    radial('steps-low', 0, 2, 15.75, 217.5, 232.5, 4.125),
    radial('steps-high', 2, 4, 8.5, 195, 217, 4.125),
  ];
  write({ name: 'terraces', half: [H, H], doorways: { n: 1, e: 1, s: 0, w: 0 }, centre: [-7, -7], weight: 6, brushes });
}

// --- amphitheatre --------------------------------------------------------------------------------------------------------------------------
{
  // Boss-preferred: a stage (the centre) under two curved tiers of seats, 1 m and 2 m up, that fill the room's north; the n, e and w doorways open on the
  // upper one, the s doorway on the stage. A grand Ramp climbs from the stage to the top on the middle line; a step goes up to each end of the
  // lower tier, and one more from it to the upper. Every cut runs on a ray from the stage's middle C, at 30° steps but for the grand Ramp's two sides (1 across
  // to 4 out) and the tiers' two ends (4 across to 1 down): every corner on those lies exactly on its line at the vertex step, so the Ramps fit them.
  const H = 13;
  const C = P(0, -6);
  const [R1, R2] = [7, 11];
  const ray = (a) => {
    // Where the ray at `a` degrees leaves the room (its east or north wall; mirrored for the west).
    const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
    const t = Math.min(H / Math.abs(c), s > 0 ? (H - C.z) / s : Infinity);
    return P(snap(C.x + t * c, 1 / 16), snap(C.z + t * s, 1 / 16));
  };
  // On the grand Ramp's side (`east` or west), `z` north of C.
  const side = (z, east) => P(C.x + (east ? z : -z) / 4, C.z + z);
  // On the tiers' ends, `x` east or west of C.
  const end = (x, east) => P(C.x + (east ? x : -x), C.z - x / 4);
  // The corners at 15° and 45° are laid by hand: the faces next to the grand Ramp stand a little over 90° to its sides (on the rays they would be 75°, a
  // sharp corner), and the upper tier's face between them runs 4 across to 9 up, so twelfths of it are on the vertex step (the rise's head).
  const laid = { 15: [P(6.75, 2.25), P(10.75, 2.75)], 45: [P(4.9375, 6), P(7.75, 9.5)] };
  const corner = (r, a) => {
    if (a === 75 || a === 105) return side(r - 0.25, a === 75);
    if (a === -15 || a === 195) return end(r - 0.25, a === -15);
    const p = laid[a > 90 ? 180 - a : a][r === R1 ? 0 : 1];
    return P(C.x + (a > 90 ? -p.x : p.x), C.z + p.z);
  };
  const edge = (a) => (a === 75 || a === 105 ? side(H - C.z, a === 75) : a === -15 || a === 195 ? end(H, a === -15) : ray(a));
  const brushes = [];
  const steps = [];
  for (let k = 0; k < 7; k++) {
    const [a0, a1] = [-15 + 30 * k, 15 + 30 * k];
    const [p0, p1, q0, q1] = [corner(R1, a0), corner(R1, a1), corner(R2, a0), corner(R2, a1)];
    const wall = [edge(a0), ...(k === 2 ? [P(H, H)] : k === 4 ? [P(-H, H)] : []), edge(a1)];
    brushes.push(platform(`upper-${k}`, [q0, ...wall, q1], 2, 'marble'));
    // Walking out from C, the higher angle is on the left.
    if (k === 3) {
      steps.push(freeRamp('grand', 0, 2, [side(6.5, false), q1], [side(6.5, true), q0], 'marble'));
      continue;
    }
    brushes.push(platform(`lower-${k}`, [p0, q0, q1, p1], 1, 'stone'));
    if (k === 1 || k === 5) {
      // From the lower tier to the upper: 3.7 m wide in the middle of the upper's 7.4 m face, off the next faces (they bend inward, a sharp corner to its sides).
      const at = (t) => P(snap(q0.x + (q1.x - q0.x) * t, 1 / 16), snap(q0.z + (q1.z - q0.z) * t, 1 / 16));
      const [l, r] = [at(9 / 12), at(3 / 12)];
      // Exactly square to the face, 2.46 m long.
      const foot = (p) => P(p.x - (k === 1 ? 2.25 : -2.25), p.z - 1);
      steps.push(freeRamp(`rise-${k === 1 ? 'e' : 'w'}`, 1, 2, [foot(l), l], [foot(r), r]));
    }
  }
  // From the floor up onto each end of the lower tier, 2 m long, along the tier; the foot's outer corner leans 0.25 m in, so its side stands at over 90°
  // to the upper tier's end.
  const [e0, e1] = [corner(R1, -15), corner(R2, -15)];
  const [f0, f1] = [P(e0.x - 0.5, e0.z - 2), P(e1.x - 0.75, e1.z - 1.9375)];
  steps.push(freeRamp('step-e', 0, 1, [f0, e0], [f1, e1]), freeRamp('step-w', 0, 1, [f1, e1].map(mirrorX), [f0, e0].map(mirrorX)));
  write({ name: 'amphitheatre', half: [H, H], doorways: { n: 1, e: 1, s: 0, w: 1 }, centre: [0, -6], boss: true, weight: 4, brushes: [...brushes, ...steps] });
}
