/**
 * How a theme's kit is laid over a Delver Floor (docs/plans/castle-dungeon.md): which part stands where, on every Hall and Passage no whole Blender model dresses
 * (`roomArt.ts`), and on a Duel room's own Hall. Read off the Floor as compiled (its Walls, its Walk Surfaces, its Blocks), so it fits any shape at any height with no list of cases;
 * pure and seeded, so every peer sees the same Floor. Render-only: nothing here is in the Simulation, the AI or the camera, which keep reading Brushes.
 *
 * The parts and their frames are art/build_castle_kit.py's; `kitModel.ts` draws what this lays. A wall gets a plinth, a string course, a cornice on corbels and shafts in its
 * corners; buttresses carry arches over to the wall or the pillar across, and between them stands what the Hall's kind asks for (a niche, a hearth, a banner, a tomb). Doorways get
 * jambs and an arch, Passages a rib every few metres, a ledge its nosing, a fall that kills its kerb and its spikes.
 */
import type { DraftMap } from '../map/compile';
import { inEnclosure, type BlockBrush, type Brush, type EnclosureBrush, type Rect } from '../map/source';
import type { FloorDoor } from '../sim/delver/doors';
import type { DelverHallKind, FloorPlan } from '../sim/delver/plan';
import { surfaceHeight, surfacesAt, type Vec2 } from '../sim';
import castle from '../../data/delver/castleKit.json';

/** A part laid: its name, and its matrix's three rows (x: along its wall; y: up; z: out of it; then its origin), world metres. */
export interface KitPiece {
  readonly part: string;
  /** Column-major 3 x 4: x axis, y axis, z axis, origin. */
  readonly m: readonly number[];
}

/** A Hall or a Passage and all that is laid in it: drawn, and hidden, as one. */
export interface KitRegion {
  readonly id: string;
  readonly pieces: KitPiece[];
}

/** Each part's bounds in its own frame: x0, y0, z0, x1, y1, z1. */
export const KIT_BOUNDS = castle as unknown as Readonly<Record<string, readonly number[]>>;

/** What the kit reads of a Hall. */
export interface KitHall {
  /** Its Brushes' ids begin with it (`hall3`, `hall3-deck`). */
  readonly id: string;
  readonly kind: DelverHallKind;
  readonly rect: Rect;
  readonly y: number;
  readonly top: number;
  /** Its 2 x 2 m pillars, floor to ceiling. */
  readonly pillars: readonly Rect[];
  /** Whether the map draws them itself (eight-sided ones): they get a skin. */
  readonly skin: boolean;
  /** A Duel room: every Brush there is is its own. */
  readonly alone?: true;
}

/** Whether Brush `id` is Hall or Passage `h`'s own. */
export const ownsBrush = (h: { readonly id: string; readonly alone?: true }, id: string): boolean => h.alone === true || id === h.id || id.startsWith(`${h.id}-`);

/** A Duel room (its closed Enclosure `room`, `top` m high) as the one Hall of its Arena. */
export const kitHallOf = (room: EnclosureBrush, top: number): KitHall => ({ id: room.id, kind: 'Fight', rect: room.rect, y: room.y, top: room.y + top, pillars: [], skin: false, alone: true });

/** What the kit reads of a Passage: its straight pieces' centre lines, and its corners' middles. */
export interface KitPassage {
  readonly id: string;
  readonly legs: readonly { readonly a: Vec2; readonly b: Vec2; readonly top: number }[];
  readonly corners: readonly { readonly x: number; readonly z: number; readonly top: number }[];
}

export interface KitFloor {
  readonly seed: number;
  readonly halls: readonly KitHall[];
  readonly passages: readonly KitPassage[];
  readonly brushes: readonly Brush[];
  readonly draft: DraftMap;
  /** What already hangs on or stands by a wall (sconces, braziers): the kit keeps clear of them. */
  readonly keep: readonly { readonly x: number; readonly z: number }[];
  /** Floor points nothing is laid flat over (markers). */
  readonly bare: readonly { readonly x: number; readonly z: number }[];
  readonly doors: readonly FloorDoor[];
}

/** What the kit reads of a Floor: its plan's Halls but those a model of their own dresses (`dressed`, by index), and its Passages. `keep`: its sconces and braziers. */
export function kitFloorOf(plan: FloorPlan, brushes: readonly Brush[], draft: DraftMap, doors: readonly FloorDoor[], keep: KitFloor['keep'], dressed: { has(hall: number): boolean }): KitFloor {
  const m = plan.markers;
  const { zone } = m.stairs;
  return {
    seed: plan.seed * 31 + plan.floor,
    halls: plan.halls.flatMap((h, k) => (dressed.has(k) ? [] : [{ id: h.id, kind: h.kind, rect: h.rect, y: h.y, top: h.top, pillars: h.layout === 'cover' ? [] : h.pillars, skin: h.pillarShape !== undefined }])),
    passages: plan.passages.map((p) => {
      const top = Math.max(...p.pieces.map((q) => Math.max(q.y0, q.y1))) + 4;
      return {
        id: p.id,
        legs: p.pieces.flatMap((q) => {
          const roof = Math.max(q.y0, q.y1) + 4;
          if (q.line) return [{ a: q.line[0], b: q.line[1], top: roof }];
          if (q.corner) return [];
          const { x0, z0, x1, z1 } = q.rect;
          const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
          return [q.axis === 'x' ? { a: { x: x0, z: mz }, b: { x: x1, z: mz }, top: roof } : { a: { x: mx, z: z0 }, b: { x: mx, z: z1 }, top: roof }];
        }),
        corners: p.pieces.flatMap((q) => (q.corner && !q.line ? [{ x: (q.rect.x0 + q.rect.x1) / 2, z: (q.rect.z0 + q.rect.z1) / 2, top: Math.min(top, Math.max(q.y0, q.y1) + 4) }] : [])),
      };
    }),
    brushes,
    draft,
    keep,
    bare: [...m.spawns, ...m.fires, ...m.pedestals, ...(m.caches ?? []), ...(m.boss ? [m.boss] : []), { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 }, ...(m.prisoners ?? []).map((p) => ({ x: (p.cage.x0 + p.cage.x1) / 2, z: (p.cage.z0 + p.cage.z1) / 2 }))],
    doors,
  };
}

/** The Blocks the kit draws as pillars in place of the map's boxes: the square ones, 2 m to a side, floor to ceiling. */
export const kitPillars = (halls: readonly KitHall[], brushes: readonly Brush[]): BlockBrush[] =>
  brushes.filter((b): b is BlockBrush => b.kind === 'block' && halls.some((h) => ownsBrush(h, b.id)) && Math.abs(b.rect.x1 - b.rect.x0 - 2) < 0.01 && Math.abs(b.rect.z1 - b.rect.z0 - 2) < 0.01);

/** How far (m) apart the points are that a wall, an edge or a floor is read at. */
const CELL = 0.25;
const EPS = 0.05;
/** Under this over a floor nothing hangs or springs: a Fighter's head, a raised weapon. */
export const HEADROOM = 3.2;
/** Half the width (m) of a buttress's widest part, and of a doorway's jamb outside its opening. */
const BUTTRESS_HALF = 0.62;
const JAMB = 0.75;
/** The most metres between two buttresses along a wall, about; and between a Passage's ribs. */
const BAY = 6;
const RIB = 4.2;

/** `mulberry32`: render-only, and every peer's the same. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string, seed: number): number => {
  let h = seed ^ 0x9e3779b9;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
};

/** A wall seen from inside: a line on the ground, the way along it (`u`) and out of it (`n`), with what stands along it. */
interface Line {
  readonly a: Vec2;
  readonly u: Vec2;
  readonly n: Vec2;
  readonly len: number;
  readonly top: number;
  /** The Wall's solid parts: from t0 to t1 along it, over these heights. */
  readonly solid: { readonly t0: number; readonly t1: number; readonly bottom: number; readonly top: number }[];
  /** An Enclosure's side (it meets the ceiling), a Block's or an inner wall's. */
  readonly kind: 'side' | 'block' | 'wall';
  /** Stretches a buttress or an infill may not stand in. */
  readonly taken: [number, number][];
}

/** A stretch of floor along a line: level, or sloping from y0 to y1, `roof` the ceiling or Deck over it. */
interface Run {
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  roof: number;
}

const inRect = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
const corners = (r: Rect): Vec2[] => [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];

/** What may fill a wall between its buttresses, by the Hall's kind; a Fight and an Empty Hall draw one of the three moods. */
const KEEP = ['banner_red', 'banner_blue', 'rack', 'casks', 'window', 'niche', 'hearth'];
const GAOL = ['shackles', 'captive', 'window', 'shackles', 'niche', 'rack'];
const CRYPT = ['tomb', 'ossuary', 'lancet_a', 'niche', 'lancet_b', 'tomb', 'knight'];
const MOODS: Readonly<Record<DelverHallKind, readonly (readonly string[])[]>> = {
  Entrance: [['banner_red', 'rack', 'window', 'hearth', 'knight']],
  Stairs: [CRYPT],
  Boss: [['banner_red', 'lancet_b', 'knight', 'banner_red', 'ossuary']],
  Rest: [['hearth', 'casks', 'banner_blue', 'window', 'hearth', 'niche']],
  Treasure: [['plate', 'knight', 'banner_blue', 'plate', 'lancet_a']],
  Prisoner: [GAOL],
  Fight: [KEEP, GAOL, CRYPT],
  Empty: [KEEP, GAOL, CRYPT],
};
/** What a tall wall has in its upper storey. */
const UPPER = ['window', 'lancet_a', 'banner_red', 'lancet_b', 'banner_blue', 'window'];
const PASSAGE_FILL = ['niche', 'shackles', 'ossuary', 'niche', 'captive', 'banner_red'];

class Layer {
  readonly pieces: KitPiece[] = [];

  /** Lay `part` with its origin at (x, y, z), its x axis along `u` (stretched `sx`, rising `rise` a unit), its z axis along `n` (stretched `sz`), stretched `sy` up. */
  at(part: string, x: number, y: number, z: number, u: Vec2, n: Vec2, sx = 1, sy = 1, sz = 1, rise = 0): void {
    this.pieces.push({ part, m: [u.x * sx, rise, u.z * sx, 0, sy, 0, n.x * sz, 0, n.z * sz, x, y, z] });
  }

  /** On line `l`, `t` along it, `d` out of it. */
  on(l: Line, part: string, t: number, y: number, d = 0, sx = 1, sy = 1, sz = 1, rise = 0): void {
    this.at(part, l.a.x + l.u.x * t + l.n.x * d, y, l.a.z + l.u.z * t + l.n.z * d, l.u, l.n, sx, sy, sz, rise);
  }

  /** A run part (1 m long) repeated from t0 to t1, stretched a little to fit. */
  runOn(l: Line, part: string, t0: number, t1: number, y: number, step = 1, d = 0, sy = 1, sz = 1): void {
    const n = Math.max(1, Math.round((t1 - t0) / step));
    for (let k = 0; k < n; k++) this.on(l, part, t0 + ((t1 - t0) * k) / n, y, d, (t1 - t0) / n, sy, sz);
  }

  /**
   * An arch from a to b (on the ground), springing at `spring`, `rise` high (a pointed one when higher than half its span, else a half ellipse; flat when next to nothing),
   * its stones `deep` high and `wide` across, walled over up to `top` where that is given.
   */
  arch(a: Vec2, b: Vec2, spring: number, rise: number, deep: number, wide: number, top?: number, stones = 0.8): void {
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    if (span < 0.2) return;
    const u = { x: (b.x - a.x) / span, z: (b.z - a.z) / span };
    const n = { x: -u.z, z: u.x };
    const curve = archCurve(span, rise);
    // Resampled to stones of one length.
    const at: number[] = [0];
    for (let k = 1; k < curve.length; k++) at.push(at[k - 1]! + Math.hypot(curve[k]!.x - curve[k - 1]!.x, curve[k]!.y - curve[k - 1]!.y));
    const total = at[at.length - 1]!;
    const count = 2 * Math.max(2, Math.round((total / stones - 1) / 2)) + 1;
    const point = (s: number): { x: number; y: number } => {
      let k = 1;
      while (k < at.length - 1 && at[k]! < s) k++;
      const f = Math.min(1, Math.max(0, (s - at[k - 1]!) / (at[k]! - at[k - 1]! || 1)));
      return { x: curve[k - 1]!.x + (curve[k]!.x - curve[k - 1]!.x) * f, y: curve[k - 1]!.y + (curve[k]!.y - curve[k - 1]!.y) * f };
    };
    let p = point(0);
    for (let k = 0; k < count; k++) {
      const q = point((total * (k + 1)) / count);
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      const l = Math.hypot(dx, dy) || 1;
      this.pieces.push({
        part: k % 2 ? 'voussoir_b' : 'voussoir_a',
        m: [u.x * dx, dy, u.z * dx, (-u.x * dy * deep) / l, (deep * dx) / l, (-u.z * dy * deep) / l, n.x * wide, 0, n.z * wide, a.x + u.x * p.x, spring + p.y, a.z + u.z * p.x],
      });
      // The wall over it, from half way up its stones: its top runs on into the ceiling where the stones slope.
      if (top !== undefined && dx > 0.02) {
        const y0 = spring + p.y + deep * 0.5;
        const high = top - Math.min(y0, y0 + dy);
        if (high > 0.05) this.at('web', a.x + u.x * p.x, y0, a.z + u.z * p.x, u, n, dx, high, wide * 0.68, dy);
      }
      p = q;
    }
  }
}

/** An arch's inside, from (0, 0) to (span, 0). */
function archCurve(span: number, rise: number): { x: number; y: number }[] {
  const h = span / 2;
  const out: { x: number; y: number }[] = [];
  if (rise < 0.12) return [{ x: 0, y: rise }, { x: span, y: rise }];
  const N = 24;
  if (rise > h * 1.05) {
    // Two arcs, each centred on the springing line past the middle.
    const r = (h * h + rise * rise) / (2 * h);
    const full = Math.atan2(rise, r - h);
    for (let k = 0; k <= N; k++) out.push({ x: r - r * Math.cos((full * k) / N), y: r * Math.sin((full * k) / N) });
    for (let k = N - 1; k >= 0; k--) out.push({ x: span - out[k]!.x, y: out[k]!.y });
  } else for (let k = 0; k <= 2 * N; k++) out.push({ x: h - h * Math.cos((Math.PI * k) / (2 * N)), y: rise * Math.sin((Math.PI * k) / (2 * N)) });
  return out;
}

/** The compiled Floor as the kit reads it. */
class Reader {
  readonly blocks: Rect[] = [];
  constructor(readonly floor: KitFloor) {
    for (const b of floor.brushes) if (b.kind === 'block') this.blocks.push(b.rect);
    for (const h of floor.halls) if (h.skin) this.blocks.push(...h.pillars);
  }

  /** The floors at (x, z), lowest first: no roof, and nothing under `low` (the abyss under everything). */
  floors(x: number, z: number, low: number): { y: number; deadly: boolean; id: string }[] {
    const { draft } = this.floor;
    const out: { y: number; deadly: boolean; id: string }[] = [];
    for (const j of surfacesAt(draft.arena, x, z)) {
      const w = draft.map.walk[j]!;
      if (w.roof || w.abyss) continue;
      const y = surfaceHeight(draft.arena, j, x, z);
      if (y < low) continue;
      if (!out.some((o) => Math.abs(o.y - y) < EPS)) out.push({ y, deadly: !!(w.lava || w.water), id: draft.surfaceBrush[j]! });
    }
    // The highest first where a Brush laid over another hides it (a Platform on a floor): one stands under the other with no room between.
    out.sort((p, q) => p.y - q.y);
    return out.filter((o, k) => k === out.length - 1 || out[k + 1]!.y - o.y > 2.2);
  }

  /** The highest floor round a pillar at `p`. */
  floorsAround(p: Vec2, low: number, top: number): number {
    const ys = [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]].flatMap(([dx, dz]) => this.floors(p.x + dx!, p.z + dz!, low).map((f) => f.y)).filter((y) => y < top - 1);
    return ys.length > 0 ? Math.max(...ys) : low;
  }

  blocked(x: number, z: number): boolean {
    return this.blocks.some((r) => inRect(r, x, z));
  }
}

/** Merged consecutive walls of a set as lines. */
function linesOf(walls: { a: Vec2; b: Vec2; bottom: number; top: number }[], inward: (x: number, z: number) => boolean, top: number, kind: Line['kind']): Line[] {
  const lines: Line[] = [];
  for (const w of walls) {
    let [a, b] = [w.a, w.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.01) continue;
    let u = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    // Its inside on the left of a to b.
    if (!inward(mid.x - u.z * 0.1, mid.z + u.x * 0.1)) {
      [a, b] = [b, a];
      u = { x: -u.x, z: -u.z };
      if (!inward(mid.x - u.z * 0.1, mid.z + u.x * 0.1)) continue;
    }
    const n = { x: -u.z, z: u.x };
    const found = lines.find((l) => Math.abs(l.u.x - u.x) < 1e-4 && Math.abs(l.u.z - u.z) < 1e-4 && Math.abs((a.x - l.a.x) * l.n.x + (a.z - l.a.z) * l.n.z) < EPS);
    const at = found ?? { a, u, n, len: 0, top, solid: [], kind, taken: [] };
    if (!found) lines.push(at);
    const t = (p: Vec2) => (p.x - at.a.x) * u.x + (p.z - at.a.z) * u.z;
    at.solid.push({ t0: t(a), t1: t(b), bottom: w.bottom, top: w.top });
  }
  // From each one's lowest t, its length to its highest.
  return lines.map((l) => {
    const lo = Math.min(...l.solid.map((s) => s.t0));
    const hi = Math.max(...l.solid.map((s) => s.t1));
    return { ...l, a: { x: l.a.x + l.u.x * lo, z: l.a.z + l.u.z * lo }, len: hi - lo, solid: l.solid.map((s) => ({ ...s, t0: s.t0 - lo, t1: s.t1 - lo })) };
  });
}

const pointOn = (l: Line, t: number, d = 0): Vec2 => ({ x: l.a.x + l.u.x * t + l.n.x * d, z: l.a.z + l.u.z * t + l.n.z * d });
const solidAt = (l: Line, t: number, y: number): boolean => l.solid.some((s) => t > s.t0 - 1e-6 && t < s.t1 + 1e-6 && y > s.bottom && y < s.top);

/** The floors along line `l`, in runs: each a stretch of one plane, with what is over it. */
function runsOf(read: Reader, l: Line, low: number): Run[] {
  const n = Math.max(1, Math.round(l.len / CELL));
  const step = l.len / n;
  const open: Run[] = [];
  const out: Run[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) * step;
    const p = pointOn(l, t, 0.2);
    const here = read.blocked(p.x, p.z) ? [] : read.floors(p.x, p.z, low).filter((f) => f.y < l.top - 1);
    const next: Run[] = [];
    here.forEach((f, i) => {
      if (f.deadly || !solidAt(l, t, f.y + 0.3) || !solidAt(l, t, f.y + 2)) return;
      const roof = i + 1 < here.length ? here[i + 1]!.y - 0.45 : l.top;
      const run = open.find((r) => {
        if (Math.abs(r.roof - roof) > 0.3) return false;
        const cells = Math.round((r.t1 - r.t0) / step);
        // On the same plane: level, or going on at the slope it has.
        if (cells <= 1) return Math.abs(f.y - r.y1) < 0.2;
        const slope = (r.y1 - r.y0) / (cells - 1);
        return Math.abs(f.y - (r.y1 + slope)) < 0.02;
      });
      if (run) {
        run.t1 = t + step / 2;
        run.y1 = f.y;
        next.push(run);
      } else {
        const r = { t0: t - step / 2, t1: t + step / 2, y0: f.y, y1: f.y, roof };
        out.push(r);
        next.push(r);
      }
    });
    open.splice(0, open.length, ...next);
  }
  // The heights read at the cells' middles, carried on to the runs' ends.
  for (const r of out) {
    const cells = Math.round((r.t1 - r.t0) / step);
    if (cells > 1) {
      const slope = (r.y1 - r.y0) / (cells - 1);
      r.y0 -= slope / 2;
      r.y1 += slope / 2;
    }
  }
  return out;
}

const level = (r: Run): boolean => Math.abs(r.y1 - r.y0) < 0.02;
const clearOf = (l: Line, t0: number, t1: number): boolean => t0 >= 0 && t1 <= l.len && !l.taken.some(([a, b]) => t0 < b && t1 > a);

/** An opening in a line a Fighter goes through. */
interface Opening {
  t0: number;
  t1: number;
  y: number;
  head: number;
}

/** The doorways of line `l`: where it is open from a floor beyond it up to a head. */
function openingsOf(read: Reader, l: Line, low: number): Opening[] {
  const out: Opening[] = [];
  const n = Math.max(1, Math.round(l.len / CELL));
  const step = l.len / n;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) * step;
    const p = pointOn(l, t, -0.2);
    for (const f of read.floors(p.x, p.z, low)) {
      if (f.deadly || solidAt(l, t, f.y + 0.3) || solidAt(l, t, f.y + 1.5)) continue;
      const over = l.solid.filter((s) => t > s.t0 && t < s.t1 && s.bottom > f.y + 1.5).map((s) => s.bottom);
      const head = Math.min(l.top, ...over);
      // Its sill: the floor just inside, where that is the same step.
      const q = pointOn(l, t, 0.2);
      const y = read.floors(q.x, q.z, low).find((g) => Math.abs(g.y - f.y) < 0.4)?.y ?? f.y;
      const last = out.find((o) => Math.abs(o.t1 - (t - step / 2)) < 1e-6 && Math.abs(o.y - y) < 0.2);
      if (last) last.t1 = t + step / 2;
      else out.push({ t0: t - step / 2, t1: t + step / 2, y, head });
    }
  }
  return out.filter((o) => o.t1 - o.t0 > 1);
}

/** Where a ray from `p` along `d` first meets one of `lines` from its inside. */
function cast(lines: readonly Line[], p: Vec2, d: Vec2, far: number): { line: Line; t: number; dist: number } | null {
  let best: { line: Line; t: number; dist: number } | null = null;
  for (const line of lines) {
    const into = -(d.x * line.n.x + d.z * line.n.z);
    if (into < 0.2) continue;
    const dist = ((p.x - line.a.x) * line.n.x + (p.z - line.a.z) * line.n.z) / into;
    if (dist < 0.05 || dist > far || (best && dist >= best.dist)) continue;
    const t = (p.x + d.x * dist - line.a.x) * line.u.x + (p.z + d.z * dist - line.a.z) * line.u.z;
    if (t < -EPS || t > line.len + EPS) continue;
    best = { line, t, dist };
  }
  return best;
}

/** A wall's foot, its string course and its cornice, as its runs go. */
function trims(out: Layer, l: Line, runs: readonly Run[], opts: { course: number | null; cornice: number; corbels: boolean }): void {
  const off = l.kind === 'wall' ? 0.3 : 0;
  for (const r of runs) out.on(l, 'plinth', r.t0, r.y0, off, r.t1 - r.t0, 1, 1, r.y1 - r.y0);
  if (opts.course !== null) {
    const y = opts.course;
    for (const [t0, t1] of spans(runs, (r) => Math.min(r.y0, r.y1) < y && Math.max(r.y0, r.y1) + HEADROOM < y + 0.05 && r.roof > y + 0.5)) if (t1 - t0 > 0.3) out.on(l, 'course', t0, y, off, t1 - t0);
  }
  if (opts.cornice > 0) {
    for (const s of l.solid) {
      if (s.top < l.top - EPS) continue;
      out.on(l, 'cornice', s.t0, l.top, off, s.t1 - s.t0, opts.cornice, opts.cornice);
      if (opts.corbels && s.t1 - s.t0 > 1) out.runOn(l, 'corbels', s.t0, s.t1, l.top, 2.3, off);
    }
  }
}

/** The stretches of a line where some run passes `ok`, joined. */
function spans(runs: readonly Run[], ok: (r: Run) => boolean): [number, number][] {
  const list = runs.filter(ok).map((r): [number, number] => [r.t0, r.t1]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of list) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Jambs and an arch round an opening, on line `l` (its inside); `top` the ceiling over it. */
function doorway(out: Layer, l: Line, o: Opening, top: number): void {
  const wide = o.t1 - o.t0;
  const room = top - 0.12 - (o.y + 3.18);
  const deep = wide > 5 ? 0.5 : 0.4;
  const [a, b] = [pointOn(l, o.t0 - 0.03, 0.18), pointOn(l, o.t1 + 0.03, 0.18)];
  const back = { x: -l.u.x, z: -l.u.z };
  for (const [t, u] of [[o.t0, back], [o.t1, l.u]] as const) {
    const p = pointOn(l, t);
    if (o.head > o.y + 2.6) out.at('jamb', p.x, o.y, p.z, u, l.n);
  }
  const rise = Math.min(wide * 0.8, room - deep);
  if (rise < 0.35) {
    // No room for an arch (a Deck's doorway under its ceiling): a flat head of the same stones.
    out.arch(a, b, o.head, 0, Math.min(deep, top - o.head), 0.36);
    return;
  }
  out.arch(a, b, o.y + 3.18, rise, deep, 0.36, undefined, 0.62);
  if (rise > 0.9) {
    const inset = Math.min(0.25, wide * 0.08);
    out.runOn(l, 'portcullis', o.t0 + inset, o.t1 - inset, o.y + 3.06, 0.42, 0, Math.min(1.15, (rise * 0.62) / 0.95));
  }
}

/** A buttress at `t` on line `l`, from its floor to `head` where an arch springs, banded; or a corbel alone where it cannot stand. */
function buttress(out: Layer, l: Line, t: number, y: number, head: number): void {
  const off = l.kind === 'wall' ? 0.3 : 0;
  out.on(l, 'buttress_foot', t, y, off);
  if (head - 0.55 > y + 0.76) out.on(l, 'buttress_shaft', t, y + 0.76, off, 1, head - 0.55 - (y + 0.76));
  for (let b = y + 3.55; b < head - 1.4; b += 3) out.on(l, 'buttress_band', t, b, off);
  out.on(l, 'buttress_head', t, head, off);
  l.taken.push([t - BUTTRESS_HALF, t + BUTTRESS_HALF]);
}

/** A pillar's parts by its look, and which floor-to-ceiling shaft it is. */
function pillar(out: Layer, r: Rect, y: number, spring: number, top: number, look: 'pier' | 'drum' | 'octagon'): void {
  const [x, z] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  out.at(`${look}_foot`, x, y, z, u, n);
  const from = y + (look === 'pier' ? 0.62 : 0.7);
  out.at(`${look}_shaft`, x, from, z, u, n, 1, spring - 0.7 - from);
  for (let b = y + 2.75; b < spring - 1.2; b += 2.6) out.at(`${look}_band`, x, b, z, u, n);
  out.at(`${look}_head`, x, spring, z, u, n);
  if (top - spring > 0.05) out.at(look === 'octagon' ? 'octagon_shaft' : 'pier_shaft', x, spring, z, u, n, 0.8, top - spring, 0.8);
}

/** The shafts in line `l`'s corners with the others: `shaft` where the room turns in, quoins where it turns out. */
function cornersOf(out: Layer, read: Reader, lines: readonly Line[], low: number, spring: (y: number) => number, scale: number): void {
  for (const l of lines) {
    const end = pointOn(l, l.len);
    for (const m of lines) {
      if (m === l || Math.hypot(m.a.x - end.x, m.a.z - end.z) > 0.06) continue;
      const cross = l.u.x * m.u.z - l.u.z * m.u.x;
      const mid = Math.hypot(l.n.x + m.n.x, l.n.z + m.n.z) || 1;
      const n = { x: (l.n.x + m.n.x) / mid, z: (l.n.z + m.n.z) / mid };
      const u = { x: n.z, z: -n.x };
      const p = { x: end.x + n.x * 0.35, z: end.z + n.z * 0.35 };
      if (read.blocked(p.x, p.z)) continue;
      const floors = read.floors(p.x, p.z, low).filter((f) => !f.deadly && f.y < l.top - 1);
      floors.forEach((f, k) => {
        const roof = k + 1 < floors.length ? floors[k + 1]!.y - 0.45 : l.top;
        // An outer corner (a notch's, a Block's): quoins up it.
        if (cross < -0.3) {
          if (!solidAt(l, l.len - 0.05, f.y + 1) && !solidAt(m, 0.05, f.y + 1)) return;
          const count = Math.max(1, Math.round(roof - f.y));
          for (let c = 0; c < count; c++) out.at('quoin', end.x, f.y + ((roof - f.y) * c) / count, end.z, l.u, l.n, 1, (roof - f.y) / count);
          return;
        }
        // A shallow turn (a round Hall's) has none.
        if (cross < 0.5 || !solidAt(l, l.len - 0.05, f.y + 1) || !solidAt(m, 0.05, f.y + 1)) return;
        const head = k + 1 < floors.length ? roof : Math.min(roof, spring(f.y));
        out.at('corner_foot', end.x, f.y, end.z, u, n, scale, 1, scale);
        out.at('corner_shaft', end.x, f.y + 0.5, end.z, u, n, scale, head - f.y - 1.3, scale);
        out.at('corner_head', end.x, head, end.z, u, n, scale, 1, scale);
        if (roof - head > 0.3) out.at('corner_shaft', end.x, head, end.z, u, n, scale, roof - head, scale);
      });
      if (cross > 0.5) {
        l.taken.push([l.len - 0.6, l.len + 1]);
        m.taken.push([-1, 0.6]);
      }
    }
  }
}

/** A Hall's floors' edges: nosing on a ledge, cheeks down a stair's open sides, a kerb over a fall that kills, and what waits in it. */
function edgesOf(out: Layer, read: Reader, own: (id: string) => boolean, rooms: readonly EnclosureBrush[], low: number, rand: () => number): void {
  const { draft, brushes } = read.floor;
  const byId = new Map(brushes.map((b) => [b.id, b]));
  const inside = (x: number, z: number) => rooms.some((r) => inEnclosure(r, x, z));
  draft.map.walk.forEach((w, i) => {
    const id = draft.surfaceBrush[i]!;
    if (!own(id) || w.roof || w.abyss) return;
    const deck = byId.get(id)?.kind === 'deck';
    if (w.lava || w.water) {
      if (w.lava) spikes(out, read, w.points, rand);
      return;
    }
    const c = w.points.reduce((s, p) => ({ x: s.x + p.x / w.points.length, z: s.z + p.z / w.points.length }), { x: 0, z: 0 });
    w.points.forEach((p0, k) => {
      let [p, q] = [p0, w.points[(k + 1) % w.points.length]!];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 0.1) return;
      let u = { x: (q.x - p.x) / len, z: (q.z - p.z) / len };
      if (((p.x + q.x) / 2 - c.x) * -u.z + ((p.z + q.z) / 2 - c.z) * u.x < 0) {
        [p, q] = [q, p];
        u = { x: -u.x, z: -u.z };
      }
      // Out over the drop.
      const n = { x: -u.z, z: u.x };
      const cells = Math.max(1, Math.round(len / CELL));
      const step = len / cells;
      let run: { t0: number; t1: number; kind: string; down: number } | null = null;
      const y = (t: number) => p.y + ((q.y - p.y) * t) / len;
      const flush = () => {
        if (!run) return;
        const { t0, t1, kind, down } = run;
        run = null;
        const at = (t: number) => ({ x: p.x + u.x * t, z: p.z + u.z * t });
        const line: Line = { a: { x: p.x, z: p.z }, u, n, len, top: 0, solid: [], kind: 'block', taken: [] };
        const rise = y(t1) - y(t0);
        if (kind === 'fall') {
          const m = Math.max(1, Math.round(t1 - t0));
          for (let j = 0; j < m; j++) out.on(line, rand() < 0.5 ? 'kerb_a' : 'kerb_b', t0 + ((t1 - t0) * j) / m, y(t0) + (rise * j) / m, 0, (t1 - t0) / m, 1, 1, rise / m);
          return;
        }
        if (Math.abs(rise) > 0.02) {
          if (t1 - t0 > 0.6) out.on(line, 'cheek', t0, y(t0), 0, t1 - t0, 1, 1, rise);
          return;
        }
        if (deck) {
          out.on(line, 'deckbeam', t0, y(t0), 0, t1 - t0);
          return;
        }
        out.on(line, 'nosing', t0, y(t0), 0, t1 - t0);
        const drop = y(t0) - down;
        if (drop > 1.2 && down > low) {
          out.on(line, 'plinth', t0, down, 0.15, t1 - t0, 0.8);
          if (drop > 1.7 && t1 - t0 > 1.5)
            for (let j = 0, m = Math.max(1, Math.round((t1 - t0) / 2.6)); j < m; j++) {
              const s = at(t0 + ((t1 - t0) * (j + 0.5)) / m);
              out.at('buttress_shaft', s.x + n.x * 0.14, down + 0.3, s.z + n.z * 0.14, u, n, 0.7, drop - 0.5, 0.6);
            }
        }
      };
      for (let j = 0; j < cells; j++) {
        const t = (j + 0.5) * step;
        const h = y(t);
        const [x, z] = [p.x + u.x * t + n.x * 0.2, p.z + u.z * t + n.z * 0.2];
        let kind: string | null = null;
        let down = 0;
        if (inside(x, z) && !read.blocked(x, z)) {
          const beyond = surfacesAt(draft.arena, x, z).filter((s) => s !== i && !draft.map.walk[s]!.roof && !draft.map.walk[s]!.abyss);
          const heights = beyond.map((s) => surfaceHeight(draft.arena, s, x, z));
          if (!heights.some((g) => Math.abs(g - h) < 0.3)) {
            const under = beyond.filter((_, s) => heights[s]! < h);
            if (under.length > 0) {
              const floor = under.reduce((a, b) => (surfaceHeight(draft.arena, b, x, z) > surfaceHeight(draft.arena, a, x, z) ? b : a));
              down = surfaceHeight(draft.arena, floor, x, z);
              kind = draft.map.walk[floor]!.lava ? 'fall' : 'ledge';
            }
          }
        }
        if (run && (run as { kind: string }).kind === kind && Math.abs((run as { down: number }).down - down) < 0.3) (run as { t1: number }).t1 = t + step / 2;
        else {
          flush();
          if (kind) run = { t0: t - step / 2, t1: t + step / 2, kind, down };
        }
      }
      flush();
    });
  });
}

const insidePolygon = (o: readonly Vec2[], x: number, z: number, pad: number): boolean => {
  const area = o.reduce((s, p, k) => s + p.x * o[(k + 1) % o.length]!.z - o[(k + 1) % o.length]!.x * p.z, 0);
  return o.every((p, k) => {
    const q = o[(k + 1) % o.length]!;
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    return (((q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x)) / len) * Math.sign(area) > pad;
  });
};

/** Iron spikes over a pit's floor, a few bones among them. */
function spikes(out: Layer, read: Reader, o: readonly { readonly x: number; readonly y: number; readonly z: number }[], rand: () => number): void {
  const [x0, x1] = [Math.min(...o.map((p) => p.x)), Math.max(...o.map((p) => p.x))];
  const [z0, z1] = [Math.min(...o.map((p) => p.z)), Math.max(...o.map((p) => p.z))];
  const y = o[0]!.y;
  const step = 1.5;
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let z = z0 + step / 2; z < z1; z += step) {
      const [px, pz, a] = [x + (rand() - 0.5) * 0.7, z + (rand() - 0.5) * 0.7, rand() * Math.PI * 2];
      const r = rand();
      if (!insidePolygon(o, px, pz, 0.5) || read.blocked(px, pz) || r < 0.12) continue;
      const u = { x: Math.cos(a), z: Math.sin(a) };
      out.at(r < 0.15 ? 'fallen' : r < 0.45 ? 'spikes_a' : r < 0.72 ? 'spikes_b' : 'spikes_c', px, y, pz, u, { x: -u.z, z: u.x }, 1, r < 0.15 ? 1 : 0.95 + rand() * 0.3);
    }
}

/** What fills the walls between their buttresses. */
function infill(out: Layer, l: Line, runs: readonly Run[], mood: readonly string[], share: number, rand: () => number, upper?: number): void {
  const off = l.kind === 'wall' ? 0.3 : 0;
  let last = '';
  for (const r of runs) {
    if (!level(r) || r.t1 - r.t0 < 1.4) continue;
    // Its clear stretches.
    const cuts = l.taken.filter(([a, b]) => b > r.t0 && a < r.t1).sort((a, b) => a[0] - b[0]);
    let from = r.t0;
    const gaps: [number, number][] = [];
    for (const [a, b] of [...cuts, [r.t1, r.t1] as [number, number]]) {
      if (a - from > 1) gaps.push([from, a]);
      from = Math.max(from, b);
    }
    for (const [a, b] of gaps) {
      const n = Math.max(1, Math.floor((b - a) / 3.4));
      for (let k = 0; k < n; k++) {
        const t = a + ((b - a) * (k + 0.5)) / n;
        const roll = rand();
        const start = Math.floor(rand() * mood.length);
        const fits = (part: string, y: number, roof: number): boolean => {
          const s = KIT_BOUNDS[part]!;
          return part !== last && s[3]! - s[0]! + 0.2 < (b - a) / n && y + s[4]! + 0.15 < roof;
        };
        if (roll < share) {
          const part = [...mood.slice(start), ...mood.slice(0, start)].find((p) => fits(p, r.y0, Math.min(r.roof, upper ?? Infinity)));
          if (part) {
            out.on(l, part, t, r.y0, off);
            last = part;
          }
        }
        if (upper !== undefined && r.roof > upper + 2.8) {
          const part = UPPER[(start + k) % UPPER.length]!;
          const s = KIT_BOUNDS[part]!;
          if (s[3]! - s[0]! + 0.2 < (b - a) / n) out.on(l, part, t, upper + 0.35 - s[1]!, off);
        }
      }
    }
  }
}

/** How a Hall is vaulted: where its arches spring, and how high they may rise. */
interface Vault {
  spring: number;
  top: number;
}

/** The highest floor under the line a to b. */
function highestUnder(read: Reader, a: Vec2, b: Vec2, low: number, top: number): number {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  let best = -Infinity;
  for (let k = 0, n = Math.max(2, Math.ceil(len)); k <= n; k++) {
    const t = Math.min(0.98, Math.max(0.02, k / n));
    const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
    for (const f of read.floors(x, z, low)) if (f.y < top - 1) best = Math.max(best, f.y);
  }
  return best;
}

const ARCH_DEEP = 0.45;
const ARCH_WIDE = 0.8;

/** An arch between two points at the vault's springing, as high as its span asks for and the ceiling lets it; a beam where there is no room for one. */
function rib(out: Layer, read: Reader, a: Vec2, b: Vec2, v: Vault, low: number): number {
  const span = Math.hypot(b.x - a.x, b.z - a.z);
  const under = highestUnder(read, a, b, low, v.top);
  const spring = Math.max(v.spring, under + HEADROOM + 0.15);
  const rise = Math.min(span * 0.62, v.top - ARCH_DEEP - 0.1 - spring);
  if (rise < 0.3) {
    out.arch(a, b, v.top - ARCH_DEEP, 0, ARCH_DEEP, ARCH_WIDE, undefined, 1);
    return v.top - ARCH_DEEP;
  }
  out.arch(a, b, spring, rise, ARCH_DEEP, ARCH_WIDE, v.top, span > 14 ? 1.05 : 0.85);
  return spring;
}

/** Everything laid in Hall `h`. */
function layHall(read: Reader, h: KitHall): KitPiece[] {
  const out = new Layer();
  const { draft, brushes, seed, keep, bare } = read.floor;
  const rand = rng(hash(h.id, seed));
  const own = (id: string) => ownsBrush(h, id);
  const mine = brushes.filter((b) => own(b.id));
  const rooms = mine.filter((b): b is EnclosureBrush => b.kind === 'enclosure');
  if (rooms.length === 0) return out.pieces;
  const low = Math.min(...rooms.map((r) => r.y)) - 6;
  const top = h.top;
  const kindOf = new Map(brushes.map((b) => [b.id, b.kind]));
  // Its walls: the Enclosure's sides, its Blocks' faces, and inner walls' two.
  const sides: { a: Vec2; b: Vec2; bottom: number; top: number }[] = [];
  const inner: Line[] = [];
  const lowWalls: { a: Vec2; b: Vec2; top: number; rail: boolean }[] = [];
  draft.map.walls.forEach((w, i) => {
    const id = draft.wallBrush[i]!;
    if (!own(id)) return;
    const kind = kindOf.get(id);
    if (kind === 'enclosure' && /_[neswf]d\d+$/.test(w.id)) sides.push(w);
    else if (kind === 'wall' && w.top > h.y + 2.2)
      for (const s of [1, -1]) {
        const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
        const u = { x: ((w.b.x - w.a.x) / len) * s, z: ((w.b.z - w.a.z) / len) * s };
        const a = s > 0 ? w.a : w.b;
        inner.push({ a, u, n: { x: -u.z, z: u.x }, len, top: Math.min(top, w.top), solid: [{ t0: 0, t1: len, bottom: w.bottom, top: w.top }], kind: 'wall', taken: [] });
      }
    if (kind === 'wall' && w.top < top - 0.3) lowWalls.push({ a: w.a, b: w.b, top: w.top, rail: false });
    if (kind === 'rail') lowWalls.push({ a: w.a, b: w.b, top: w.top, rail: true });
  });
  const inside = (x: number, z: number) => rooms.some((r) => inEnclosure(r, x, z));
  const shell = linesOf(sides, inside, top, 'side');
  const solids = mine.flatMap((b) => (b.kind === 'block' ? [b] : []));
  const square = kitPillars([h], mine);
  const pillars = h.skin ? [...h.pillars] : square.map((b) => b.rect);
  const faces = solids
    .filter((b) => !square.includes(b))
    .flatMap((b) => {
      const c = corners(b.rect);
      return c.map((p, k): Line => {
        // Clockwise, so its outside is on the left.
        const q = c[(k + 3) % 4]!;
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        const u = { x: (q.x - p.x) / len, z: (q.z - p.z) / len };
        return { a: p, u, n: { x: -u.z, z: u.x }, len, top: Math.min(top, b.top), solid: [{ t0: 0, t1: len, bottom: low, top: b.top }], kind: 'block', taken: [] };
      });
    })
    // A face against the Hall's side, or another Block's.
    .filter((l) => {
      const p = pointOn(l, l.len / 2, 0.2);
      return inside(p.x, p.z) && !read.blocked(p.x, p.z);
    });
  const lines = [...shell, ...faces, ...inner];
  const runs = new Map(lines.map((l) => [l, runsOf(read, l, low)]));
  for (const l of lines)
    for (const k of keep) {
      const d = (k.x - l.a.x) * l.n.x + (k.z - l.a.z) * l.n.z;
      const t = (k.x - l.a.x) * l.u.x + (k.z - l.a.z) * l.u.z;
      if (d > -0.1 && d < 1.3 && t > 0 && t < l.len) l.taken.push([t - 0.4, t + 0.4]);
    }

  // Its doorways.
  const openings = shell.flatMap((l) => openingsOf(read, l, low).map((o) => ({ l, o })));
  for (const { l, o } of openings) {
    l.taken.push([o.t0 - JAMB, o.t1 + JAMB]);
    doorway(out, l, o, top);
  }

  // Its vault. The arches spring from as high as leaves them the rise their spans ask for, and never under a head.
  const { x0, z0, x1, z1 } = h.rect;
  const mids = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const base = Math.max(h.y, highestUnder(read, { x: x0, z: mids.z }, { x: x1, z: mids.z }, low, top), highestUnder(read, { x: mids.x, z: z0 }, { x: mids.x, z: z1 }, low, top));
  const along = z1 - z0 >= x1 - x0 ? 'z' : 'x';
  const spanOf = pillars.length > 0 ? 7 : Math.min(x1 - x0, z1 - z0);
  const vault: Vault = { top, spring: Math.max(base + HEADROOM + 0.4, top - ARCH_DEEP - 0.1 - spanOf * 0.55) };
  /** Lands an arch's end on a wall: a buttress under it where one can stand, else a corbel; false where it cannot land (over a doorway). */
  const landing = (hit: { line: Line; t: number }): 'buttress' | 'corbel' | null => {
    const { line, t } = hit;
    if (openings.some(({ l, o }) => l === line && t > o.t0 - 0.9 && t < o.t1 + 0.9)) return null;
    if (clearOf(line, t - BUTTRESS_HALF, t + BUTTRESS_HALF) && runs.get(line)!.some((r) => level(r) && t - BUTTRESS_HALF > r.t0 - 0.1 && t + BUTTRESS_HALF < r.t1 + 0.1)) return 'buttress';
    return t > 0.5 && t < line.len - 0.5 ? 'corbel' : null;
  };
  const land = (hit: { line: Line; t: number }, how: 'buttress' | 'corbel', spring: number) => {
    const { line, t } = hit;
    const off = line.kind === 'wall' ? 0.3 : 0;
    const under = runs.get(line)!.filter((r) => t > r.t0 && t < r.t1 && level(r));
    const highest = under.reduce<Run | null>((b, r) => (!b || r.y0 > b.y0 ? r : b), null);
    if (how === 'corbel' || !highest) out.on(line, 'corbel', t, spring, off);
    else {
      buttress(out, line, t, highest.y0, spring);
      // Under a Deck: a short one that carries it.
      for (const r of under) if (r !== highest && r.roof - r.y0 > 2.2) buttress(out, line, t, r.y0, r.roof);
    }
  };
  const taken = new Set<string>();
  const join = (p: Vec2, q: Vec2, hits: readonly { line: Line; t: number }[]): boolean => {
    const how = hits.map(landing);
    if (how.includes(null)) return false;
    const key = [p, q].map((e) => `${e.x.toFixed(1)},${e.z.toFixed(1)}`).sort().join('|');
    if (taken.has(key)) return true;
    taken.add(key);
    const spring = rib(out, read, p, q, vault, low);
    hits.forEach((hit, k) => land(hit, how[k]!, spring));
    return true;
  };
  if (pillars.length > 0) {
    const look = h.skin ? 'octagon' : rand() < 0.5 ? 'pier' : 'drum';
    const at = pillars.map((r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }));
    pillars.forEach((r, k) => {
      const p = at[k]!;
      const ys = read.floorsAround(p, low, top);
      pillar(out, r, ys, Math.max(vault.spring, ys + HEADROOM + 0.15), top, look);
      for (const d of [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
        const wall = cast(lines, p, d, 40);
        const next = at
          .map((q) => ({ q, t: (q.x - p.x) * d.x + (q.z - p.z) * d.z, off: Math.abs((q.x - p.x) * d.z - (q.z - p.z) * d.x) }))
          .filter((s) => s.off < 0.3 && s.t > 0.5 && (!wall || s.t < wall.dist))
          .sort((a, b) => a.t - b.t)[0];
        const from = { x: p.x + d.x * 0.7, z: p.z + d.z * 0.7 };
        if (next) {
          // Each pair once.
          if (d.x + d.z > 0 && next.t < 15) join(from, { x: next.q.x - d.x * 0.7, z: next.q.z - d.z * 0.7 }, []);
        } else if (wall && wall.dist > 1.6 && wall.dist < 11) join(from, { x: p.x + d.x * (wall.dist - 0.1), z: p.z + d.z * (wall.dist - 0.1) }, [wall]);
      }
    });
    // And over each bay between four of them, two ribs crossing on a boss.
    for (const p of at)
      for (const q of at) {
        const [dx, dz] = [q.x - p.x, q.z - p.z];
        if (dx < 4 || dz < 4 || dx > 13 || dz > 13) continue;
        const [r, s] = [{ x: q.x, z: p.z }, { x: p.x, z: q.z }];
        if (![r, s].every((c) => at.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 0.3)) || at.some((o) => o !== p && o !== q && o.x > p.x - 0.3 && o.x < q.x + 0.3 && o.z > p.z - 0.3 && o.z < q.z + 0.3 && Math.min(Math.hypot(o.x - r.x, o.z - r.z), Math.hypot(o.x - s.x, o.z - s.z)) > 0.3)) continue;
        const spring = Math.max(vault.spring, highestUnder(read, p, q, low, top) + HEADROOM + 0.15);
        const rise = top - 0.3 - spring;
        if (rise < 0.5) continue;
        const l = Math.hypot(dx, dz);
        const [ux, uz] = [(dx / l) * 0.8, (dz / l) * 0.8];
        out.arch({ x: p.x + ux, z: p.z + uz }, { x: q.x - ux, z: q.z - uz }, spring, rise, 0.3, 0.36, undefined, 1.2);
        out.arch({ x: r.x - ux, z: r.z + uz }, { x: s.x + ux, z: s.z - uz }, spring, rise, 0.3, 0.36, undefined, 1.2);
        out.at('boss', (p.x + q.x) / 2, top - 0.12, (p.z + q.z) / 2, { x: 1, z: 0 }, { x: 0, z: 1 }, 1, 0.8);
      }
  } else {
    // From wall to wall across its short way, a bay about `BAY` m, odd in number so that none stands over a doorway in the middle.
    const [from, to] = along === 'z' ? [z0, z1] : [x0, x1];
    const n = Math.max(3, 2 * Math.round(((to - from) / BAY - 1) / 2) + 1);
    const d = along === 'z' ? { x: 1, z: 0 } : { x: 0, z: 1 };
    for (let k = 1; k < n; k++)
      for (const shift of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
        const c = from + ((to - from) * k) / n + shift;
        const p = along === 'z' ? { x: mids.x, z: c } : { x: c, z: mids.z };
        if (read.blocked(p.x, p.z)) break;
        const back = { x: -d.x, z: -d.z };
        const [a, b] = [cast(lines, p, back, 60), cast(lines, p, d, 60)];
        if (!a || !b) break;
        const last = shift === -1.5;
        const how = [landing(a), landing(b)];
        if (how.includes(null) || (!last && how.includes('corbel'))) continue;
        const e = (hit: { dist: number }, w: Vec2) => ({ x: p.x + w.x * (hit.dist - 0.1), z: p.z + w.z * (hit.dist - 0.1) });
        if (join(e(a, back), e(b, d), [a, b])) break;
      }
  }
  cornersOf(out, read, lines, low, () => vault.spring, 1);
  // Buttresses of their own where a wall still runs bare for long.
  for (const l of lines) {
    if (l.kind === 'wall' && l.len < 5) continue;
    for (const r of runs.get(l)!) {
      if (!level(r) || r.t1 - r.t0 < 5 || r.roof - r.y0 < 3.4) continue;
      const n = Math.round((r.t1 - r.t0) / BAY);
      for (let k = 1; k < n; k++) {
        const want = r.t0 + ((r.t1 - r.t0) * k) / n;
        // Not beside another, an arch's.
        if (l.taken.some(([a, b]) => Math.abs(b - a - 2 * BUTTRESS_HALF) < 1e-6 && Math.abs((a + b) / 2 - want) < 3)) continue;
        const t = [0, 0.6, -0.6, 1.2, -1.2].map((d) => want + d).find((x) => clearOf(l, x - BUTTRESS_HALF - 0.1, x + BUTTRESS_HALF + 0.1));
        if (t !== undefined) buttress(out, l, t, r.y0, r.roof < top ? r.roof : Math.max(vault.spring, r.y0 + HEADROOM + 0.2));
      }
    }
  }
  // What the walls hold, and their mouldings.
  const moods = MOODS[h.kind];
  const mood = moods[Math.floor(rand() * moods.length)]!;
  const course = base + 3.72;
  const tall = top - base > 8.5;
  for (const l of lines) {
    const r = runs.get(l)!;
    infill(out, l, r, mood, l.kind === 'wall' ? 0.5 : 0.9, rand, tall ? course + 0.24 : undefined);
    trims(out, l, r, { course: top - course > 1.1 ? course : null, cornice: 1, corbels: top - base > 5 });
    for (let y = course + 4.6; y < top - 2; y += 4.6) for (const s of l.solid) if (s.top >= y && s.bottom <= y) out.on(l, 'course', s.t0, y, l.kind === 'wall' ? 0.3 : 0, s.t1 - s.t0);
  }
  // Low walls and rails: a coping, and a post at each end.
  const ends: Vec2[] = [];
  for (const w of lowWalls) {
    const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
    if (len < 0.2) continue;
    const u = { x: (w.b.x - w.a.x) / len, z: (w.b.z - w.a.z) / len };
    const n = { x: -u.z, z: u.x };
    const thick = w.rail ? 1 : 2.1;
    out.at('coping', w.a.x, w.top, w.a.z, u, n, len, 1, thick);
    for (const e of [w.a, w.b]) {
      if (ends.some((o) => Math.hypot(o.x - e.x, o.z - e.z) < 0.3)) continue;
      ends.push(e);
      const ys = read.floors(e.x, e.z, low).filter((f) => f.y < w.top).map((f) => f.y);
      const y = ys.length > 0 ? Math.max(...ys) : w.top - 1;
      out.at(w.rail ? 'newel_shaft' : 'post_shaft', e.x, y, e.z, u, n, 1, w.top - y);
      out.at(w.rail ? 'newel_cap' : 'post_cap', e.x, w.top, e.z, u, n);
    }
  }
  edgesOf(out, read, own, rooms, low, rand);
  hangings(out, read, h, base, vault, low, pillars, rand);
  ground(out, read, h, low, bare, rand);
  return out.pieces;
}

/** What hangs from the ceiling: a ring of candles over the middle, cages between the arches. */
function hangings(out: Layer, read: Reader, h: KitHall, base: number, v: Vault, low: number, pillars: readonly Rect[], rand: () => number): void {
  const { x0, z0, x1, z1 } = h.rect;
  const [w, d] = [x1 - x0, z1 - z0];
  const chain = (x: number, from: number, z: number) => {
    const long = v.top - from;
    const n = Math.max(1, Math.round(long));
    for (let k = 0; k < n; k++) out.at('chain', x, from + (long * k) / n, z, { x: 1, z: 0 }, { x: 0, z: 1 }, 1, long / n);
  };
  const clear = (x: number, z: number) => !read.blocked(x, z) && !pillars.some((r) => inRect(r, x, z, 1.4));
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const over = highestUnder(read, { x: cx - 1, z: cz }, { x: cx + 1, z: cz }, low, v.top);
  const ring = Math.max(over + HEADROOM + 0.6, Math.min(v.top - 1.6, base + 5.2));
  if (h.kind !== 'Prisoner' && clear(cx, cz) && over > -Infinity && v.top - ring >= 1.3) {
    out.at('candles', cx, ring, cz, { x: 1, z: 0 }, { x: 0, z: 1 });
    chain(cx, ring + 1.1, cz);
  }
  const cages = h.kind === 'Prisoner' || h.kind === 'Boss' ? 3 : h.kind === 'Rest' || h.kind === 'Entrance' || h.kind === 'Treasure' ? 0 : Math.floor(rand() * 3);
  for (let k = 0; k < cages; k++) {
    const [x, z] = [x0 + w * (0.2 + 0.6 * rand()), z0 + d * (0.2 + 0.6 * rand())];
    const a = rand() * Math.PI * 2;
    if (!clear(x, z) || Math.hypot(x - cx, z - cz) < 2.6) continue;
    const y = Math.max(highestUnder(read, { x: x - 0.8, z }, { x: x + 0.8, z }, low, v.top), highestUnder(read, { x, z: z - 0.8 }, { x, z: z + 0.8 }, low, v.top)) + HEADROOM + 0.1 + rand() * 0.6;
    if (y === -Infinity || v.top - y < 2.1) continue;
    out.at(rand() < 0.7 ? 'gibbet' : 'cage', x, y, z, { x: Math.cos(a), z: Math.sin(a) }, { x: -Math.sin(a), z: Math.cos(a) });
    chain(x, y + 1.8, z);
  }
}

/** What lies flat on a Hall's floor: drains, grave slabs, a Rest's carpet. */
function ground(out: Layer, read: Reader, h: KitHall, low: number, bare: readonly { readonly x: number; readonly z: number }[], rand: () => number): void {
  const { x0, z0, x1, z1 } = h.rect;
  const flat = (x: number, z: number, rx: number, rz: number): number | null => {
    let y: number | null = null;
    for (const [dx, dz] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const [px, pz] = [x + dx * rx, z + dz * rz];
      if (read.blocked(px, pz)) return null;
      const f = read.floors(px, pz, low);
      const g = f[0];
      if (!g || g.deadly || (y !== null && Math.abs(g.y - y) > 0.01)) return null;
      y = g.y;
    }
    return bare.some((b) => Math.hypot(b.x - x, b.z - z) < Math.max(rx, rz) + 1.6) ? null : y;
  };
  const laid: Vec2[] = [];
  const tries = Math.round(((x1 - x0) * (z1 - z0)) / 130);
  for (let k = 0; k < tries; k++) {
    const [x, z] = [Math.round(x0 + (x1 - x0) * (0.15 + 0.7 * rand())), Math.round(z0 + (z1 - z0) * (0.15 + 0.7 * rand()))];
    const turned = rand() < 0.5;
    const part = rand() < 0.4 ? 'drain' : 'slab';
    const half: [number, number] = part === 'drain' ? [1.2, 1.2] : turned ? [1.95, 1] : [1, 1.95];
    if (laid.some((p) => Math.hypot(p.x - x, p.z - z) < 4.5)) continue;
    const y = flat(x, z, ...half);
    if (y === null) continue;
    laid.push({ x, z });
    out.at(part, x, y, z, turned ? { x: 0, z: 1 } : { x: 1, z: 0 }, turned ? { x: -1, z: 0 } : { x: 0, z: 1 });
  }
}

/** Everything laid in Passage `p`. */
function layPassage(read: Reader, p: KitPassage): KitPiece[] {
  const out = new Layer();
  const { draft, brushes, seed, keep, doors } = read.floor;
  const rand = rng(hash(p.id, seed));
  const own = (id: string) => ownsBrush(p, id);
  const rooms = brushes.filter((b): b is EnclosureBrush => own(b.id) && b.kind === 'enclosure');
  const low = Math.min(...rooms.map((r) => r.y)) - 2;
  const inside = (x: number, z: number) => rooms.some((r) => inEnclosure(r, x, z));
  const lines: Line[] = [];
  for (const r of rooms) {
    const walls = draft.map.walls.filter((w, i) => draft.wallBrush[i] === r.id && /_[neswf]d\d+$/.test(w.id));
    if (walls.length > 0) lines.push(...linesOf(walls, inside, Math.max(...walls.map((w) => w.top)), 'side'));
  }
  const runs = new Map(lines.map((l) => [l, runsOf(read, l, low)]));
  for (const l of lines)
    for (const k of keep) {
      const d = (k.x - l.a.x) * l.n.x + (k.z - l.a.z) * l.n.z;
      const t = (k.x - l.a.x) * l.u.x + (k.z - l.a.z) * l.u.z;
      if (d > -0.1 && d < 0.8 && t > 0 && t < l.len) l.taken.push([t - 0.4, t + 0.4]);
    }
  for (const leg of p.legs) {
    const len = Math.hypot(leg.b.x - leg.a.x, leg.b.z - leg.a.z);
    if (len < 1.2) continue;
    const u = { x: (leg.b.x - leg.a.x) / len, z: (leg.b.z - leg.a.z) / len };
    const across = { x: -u.z, z: u.x };
    const back = { x: u.z, z: -u.x };
    const n = Math.max(1, Math.round((len - 0.9) / RIB));
    for (let k = 0; k <= n; k++) {
      const want = 0.45 + ((len - 0.9) * k) / n;
      for (const shift of k === 0 || k === n ? [0] : [0, 0.5, -0.5, 1, -1]) {
        const c = { x: leg.a.x + u.x * (want + shift), z: leg.a.z + u.z * (want + shift) };
        // Clear of a Door and the leaves it swings along the walls.
        if (doors.some((d) => Math.hypot((d.wall.a.x + d.wall.b.x) / 2 - c.x, (d.wall.a.z + d.wall.b.z) / 2 - c.z) < 2.1)) continue;
        const [a, b] = [cast(lines, c, back, 9), cast(lines, c, across, 9)];
        if (!a || !b) continue;
        if ([a, b].some((h) => !clearOf(h.line, Math.max(0, h.t - 0.3), Math.min(h.line.len, h.t + 0.3)))) continue;
        const spring = leg.top - 0.86;
        const e = (hit: { dist: number }, w: Vec2) => ({ x: c.x + w.x * (hit.dist - 0.05), z: c.z + w.z * (hit.dist - 0.05) });
        out.arch(e(a, back), e(b, across), spring, 0.5, 0.36, 0.5, leg.top, 0.6);
        for (const hit of [a, b]) {
          const q = pointOn(hit.line, hit.t);
          const y = Math.max(...read.floors(q.x + hit.line.n.x * 0.2, q.z + hit.line.n.z * 0.2, low).map((f) => f.y), low);
          const { u: hu, n: hn } = hit.line;
          out.at('corner_foot', q.x, y, q.z, hu, hn, 0.9, 1, 0.75);
          out.at('corner_shaft', q.x, y + 0.5, q.z, hu, hn, 0.9, spring - y - 1, 0.9);
          out.at('corner_head', q.x, spring, q.z, hu, hn, 0.8, 0.7, 0.8);
          hit.line.taken.push([hit.t - 0.42, hit.t + 0.42]);
        }
        break;
      }
    }
  }
  for (const c of p.corners) out.at('boss', c.x, c.top, c.z, { x: 1, z: 0 }, { x: 0, z: 1 }, 1, 0.75);
  cornersOf(out, read, lines, low, (y) => y + 3.4, 0.6);
  for (const d of doors)
    for (const l of lines) {
      const m = { x: (d.wall.a.x + d.wall.b.x) / 2, z: (d.wall.a.z + d.wall.b.z) / 2 };
      const t = (m.x - l.a.x) * l.u.x + (m.z - l.a.z) * l.u.z;
      if (Math.abs((m.x - l.a.x) * l.n.x + (m.z - l.a.z) * l.n.z) < 3 && t > -1 && t < l.len + 1) l.taken.push([t - 2, t + 2]);
    }
  for (const l of lines) {
    const r = runs.get(l)!;
    infill(out, l, r, PASSAGE_FILL, 0.3, rand);
    trims(out, l, r, { course: null, cornice: 0.62, corbels: false });
  }
  return out.pieces;
}

/** The kit laid over a Floor, a region a Hall and a Passage. */
export function layKit(floor: KitFloor): KitRegion[] {
  const read = new Reader(floor);
  return [...floor.halls.map((h) => ({ id: h.id, pieces: layHall(read, h) })), ...floor.passages.map((p) => ({ id: p.id, pieces: layPassage(read, p) }))];
}
