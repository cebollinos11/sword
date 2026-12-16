import { it } from 'vitest';
import { loadTuningData, type ArenaGeometry, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, step, type FighterState, type Intent, type SimState } from './index';
import { startSlide } from './slide';

/**
 * Free Brushes, Stage 0 (docs/plans/free-brushes.md): do bodies stay inside two Walls that meet at a sharp corner?
 * `pushOutOfWalls` pushes a body out of each Wall once, in file order, which is enough at 90°. Here Fighters walk, run
 * (Sheathed), slide (a Knockdown's Slide and harder) and crowd into corners of 90°, 60°, 45°, 30° and 15°.
 * Skipped in the normal suite; run
 *   MEASURE_FREE=1 npx vitest run src/sim/freeCorners.measure.test.ts --silent=false
 */
const base = loadTuningData();
const corner = (x: number, z: number) => ({ x, y: 0, z });
/** The corner's vertex; the wedge opens toward -z. */
const V = { x: 0, z: 10 };
const LEG = 12;

interface Wedge {
  readonly tuning: TuningData;
  /** Signed distance of a point from each Wall's line, positive inside the wedge. */
  readonly inside: (p: { x: number; z: number }) => number;
}

/** An Arena of open floor with two Walls meeting at `deg` degrees at V (`flip` puts them in the other file order). */
function wedge(deg: number, flip = false): Wedge {
  const h = (deg / 2) * (Math.PI / 180);
  const s = Math.sin(h);
  const c = Math.cos(h);
  const left = { x: V.x - LEG * s, z: V.z - LEG * c };
  const right = { x: V.x + LEG * s, z: V.z - LEG * c };
  const walls = [
    { id: 'L', a: V, b: left, bottom: 0, top: 3 },
    { id: 'R', a: V, b: right, bottom: 0, top: 3 },
  ];
  const geometry: ArenaGeometry = {
    name: 'wedge',
    walk: [{ id: 'floor', points: [corner(-30, -30), corner(-30, 30), corner(30, 30), corner(30, -30)] }],
    walls: flip ? [walls[1]!, walls[0]!] : walls,
    spawns: [],
  };
  // Inward normals: the left wall's points to +x-ish, the right's to -x-ish.
  const nl = { x: c, z: -s };
  const nr = { x: -c, z: -s };
  const inside = (p: { x: number; z: number }) => Math.min((p.x - V.x) * nl.x + (p.z - V.z) * nl.z, (p.x - V.x) * nr.x + (p.z - V.z) * nr.z);
  return { tuning: { ...base, arenas: { ...base.arenas, wedge: geometry } }, inside };
}

const yaw = (d: { x: number; z: number }) => Math.atan2(d.x, d.z);
const norm = (d: { x: number; z: number }) => {
  const l = Math.hypot(d.x, d.z);
  return { x: d.x / l, z: d.z / l };
};

interface Outcome {
  /** The least signed distance from the wedge's Walls any body's centre reached (negative: through a Wall). */
  readonly least: number;
  /** Bodies whose centre ended outside the wedge. */
  readonly escaped: number;
}

/** Run `ticks` Ticks; each Fighter's Intent from `intent(i, f)`; watch every body's centre. */
function run(w: Wedge, s: SimState, ticks: number, intent: (i: number, f: FighterState) => Partial<Intent>): Outcome {
  let least = Infinity;
  for (let t = 0; t < ticks; t++) {
    s = step(s, s.fighters.map((f, i) => ({ ...IDLE_INTENT, ...intent(i, f) })), w.tuning);
    for (const f of s.fighters) least = Math.min(least, w.inside(f.position));
  }
  return { least, escaped: s.fighters.filter((f) => w.inside(f.position) < 0).length };
}

/** A start `back` m from V along the direction `off` degrees off the bisector. */
const start = (back: number, off: number) => {
  const a = (off * Math.PI) / 180;
  return { x: V.x - back * Math.sin(a), z: V.z - back * Math.cos(a) };
};

const towardV = (f: FighterState) => norm({ x: V.x - f.position.x, z: V.z - f.position.z });

/** No result: the approach would start the body less than a radius inside both Walls (outside the wedge, or overlapping one). */
const SKIP: Outcome = { least: Infinity, escaped: 0 };
const clear = (w: Wedge, p: { x: number; z: number }) => w.inside(p) >= base.fighter.radius;

function walkIn(deg: number, flip: boolean, off: number, sheathed: boolean): Outcome {
  const w = wedge(deg, flip);
  const p = start(6, off);
  if (!clear(w, p)) return SKIP;
  let s = createInitialState(w.tuning, 1, [{ position: p, facing: yaw({ x: V.x - p.x, z: V.z - p.z }) }], [], [], 'wedge');
  if (sheathed) s = { ...s, fighters: s.fighters.map((f) => ({ ...f, sheathed: true })) };
  return run(w, s, 360, (_, f) => {
    const d = towardV(f);
    return { move: d, face: yaw(d) };
  });
}

/** A Slide of `distance` over `ticks` from `back` m out, aimed at V (a Knockdown's: 1.5 m over 24 Ticks). */
function slideIn(deg: number, flip: boolean, off: number, back: number, distance: number, ticks: number): Outcome {
  const w = wedge(deg, flip);
  const p = start(back, off);
  if (!clear(w, p)) return SKIP;
  const d = norm({ x: V.x - p.x, z: V.z - p.z });
  const s0 = createInitialState(w.tuning, 1, [{ position: p, facing: yaw(d) }], [], [], 'wedge');
  const s = { ...s0, fighters: s0.fighters.map((f) => ({ ...f, slide: startSlide(d.x, d.z, distance, ticks) })) };
  return run(w, s, ticks + 30, () => ({}));
}

/** `n` Fighters in a column behind each other, all walking (Sheathed: running) into the corner. */
function crowdIn(deg: number, flip: boolean, n: number, sheathed: boolean): Outcome {
  const w = wedge(deg, flip);
  const placements = Array.from({ length: n }, (_, k) => {
    const p = start(2 + k * 0.9, (k % 3) * 4 - 4);
    return { position: p, facing: 0 };
  });
  if (!placements.every((q) => clear(w, q.position))) return SKIP;
  let s = createInitialState(w.tuning, 1, placements, [], [], 'wedge');
  if (sheathed) s = { ...s, fighters: s.fighters.map((f) => ({ ...f, sheathed: true })) };
  return run(w, s, 600, (_, f) => {
    const d = towardV(f);
    return { move: d, face: yaw(d) };
  });
}

/** The Kicker behind the victim, the victim walking into the corner as the Kick lands (a Knockdown), both aimed at V. */
function kickIn(deg: number, flip: boolean, back: number): Outcome {
  const w = wedge(deg, flip);
  const victim = start(back, 0);
  const kicker = start(back + 0.95, 0);
  if (!clear(w, victim)) return SKIP;
  let s = createInitialState(w.tuning, 1, [{ position: kicker, facing: 0 }, { position: victim, facing: 0 }], [], [], 'wedge');
  let least = Infinity;
  let down = false;
  for (let t = 0; t < 240; t++) {
    const intents: Intent[] = [
      { ...IDLE_INTENT, kick: t === 0 },
      { ...IDLE_INTENT, move: t < 40 ? { x: 0, z: 0.2 } : { x: 0, z: 0 } },
    ];
    s = step(s, intents, w.tuning);
    for (const f of s.fighters) least = Math.min(least, w.inside(f.position));
    down ||= s.fighters[1]!.action.kind === 'Knockdown';
  }
  if (!down) throw new Error(`the Kick at ${deg}° knocked no one down`);
  return { least, escaped: s.fighters.filter((f) => w.inside(f.position) < 0).length };
}

const ANGLES = [90, 75, 60, 45, 30, 15];
const fmt = (o: Outcome) => o.least === Infinity ? 'n/a' : `${o.least < 0 ? '**' : ''}${o.least.toFixed(3)}${o.least < 0 ? '**' : ''}${o.escaped ? ` (${o.escaped} out)` : ''}`;

/** The worst over both file orders and several approach angles. */
const worst = (f: (flip: boolean, off: number) => Outcome): Outcome => {
  let w: Outcome = { least: Infinity, escaped: 0 };
  for (const flip of [false, true])
    for (const off of [0, 3, 7, 12, -5]) {
      const o = f(flip, off);
      if (o.least < w.least) w = { least: o.least, escaped: Math.max(w.escaped, o.escaped) };
      else w = { ...w, escaped: Math.max(w.escaped, o.escaped) };
    }
  return w;
};

it.skipIf(!process.env.MEASURE_FREE)('measure sharp corners', () => {
  const r = base.fighter.radius;
  const out = [
    `fighter.radius ${r}; each cell: the least distance (m) any body's centre came to a Wall's line (negative: through it), worst over both file orders and the five approaches that start a radius clear of both Walls (n/a: none does).`,
    '',
    '| Corner | Walk | Run (Sheathed) | Knockdown Slide (1.5 m / 24 Ticks) | Slide 3 m / 12 | Slide 6 m / 12 | Kick (Knockdown) | 6 walking | 6 running |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const deg of ANGLES) {
    const row = [
      worst((flip, off) => walkIn(deg, flip, off, false)),
      worst((flip, off) => walkIn(deg, flip, off, true)),
      worst((flip, off) => slideIn(deg, flip, off, 1.6, 1.5, 24)),
      worst((flip, off) => slideIn(deg, flip, off, 3, 3, 12)),
      worst((flip, off) => slideIn(deg, flip, off, 6, 6, 12)),
      worst((flip) => kickIn(deg, flip, 2)),
      worst((flip) => crowdIn(deg, flip, 6, false)),
      worst((flip) => crowdIn(deg, flip, 6, true)),
    ];
    out.push(`| ${deg}° | ${row.map(fmt).join(' | ')} |`);
  }
  console.log(out.join('\n'));
});
