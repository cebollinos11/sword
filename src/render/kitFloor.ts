/**
 * A Delver Floor as a theme's kit reads it (docs/plans/castle-dungeon.md, palace-dungeon.md): its walls as lines with the floors along them, its doorways, its floors' edges, and
 * the pieces a kit lays. Read off the Floor as compiled (its Walls, its Walk Surfaces, its Blocks), so it fits any shape at any height with no list of cases. What a theme makes of
 * them is its own (`castleKit.ts`, `palaceKit.ts`). Pure and seeded; render-only.
 */
import type { DraftMap } from '../map/compile';
import { inEnclosure, type BlockBrush, type Brush, type EnclosureBrush, type Rect } from '../map/source';
import { floorCages } from './floorCages';
import { solidId } from '../sim/delver/source';
import type { FloorDoor } from '../sim/delver/doors';
import type { DelverHallKind, FloorPlan } from '../sim/delver/plan';
import type { ThemeName } from '../sim/delver/theme';
import { surfaceHeight, surfacesAt, type Vec2 } from '../sim';

/** A part laid: its name, and its matrix's three rows (x: along its wall; y: up; z: out of it; then its origin), world metres. */
export interface KitPiece {
  readonly part: string;
  /** Column-major 3 x 4: x axis, y axis, z axis, origin. */
  readonly m: readonly number[];
  /** The palette it is drawn in (`ThemeKit.tones`); absent: its model's own colours. */
  readonly tone?: string;
}

/** A Hall or a Passage and all that is laid in it: drawn, and hidden, as one. */
export interface KitRegion {
  readonly id: string;
  readonly pieces: KitPiece[];
}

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
  /** The way down in its floor, half its side (m). */
  readonly stairs?: { readonly x: number; readonly z: number; readonly half: number };
  /** The drawn room it holds, when a Blender model stands in it (`roomArt.ts`) and the kit lays only its shell: the model draws its Blocks. */
  readonly room?: string;
}

/** Whether `theme`'s kit lays the shell of its modelled rooms too (walls, doorways, ledges, ceiling), or their models bring their own, as the first ones do. */
export const dressesRooms = (theme: ThemeName | undefined): boolean => theme !== undefined && SHELLS.has(theme);
const SHELLS: ReadonlySet<ThemeName> = new Set(['palace', 'frostkeep']);

/** Whether Brush `id` is Hall or Passage `h`'s own. */
export const ownsBrush = (h: { readonly id: string; readonly alone?: true }, id: string): boolean => h.alone === true || id === h.id || id.startsWith(`${h.id}-`);

/** A Duel room (its closed Enclosure `room`, `top` m high) as the one Hall of its Arena. */
export const kitHallOf = (room: EnclosureBrush, top: number, model?: string): KitHall => ({ id: room.id, kind: 'Fight', rect: room.rect, y: room.y, top: room.y + top, pillars: [], skin: false, alone: true, ...(model ? { room: model } : {}) });

/** What the kit reads of a Passage: its straight pieces' centre lines, and its corners' middles. */
export interface KitPassage {
  readonly id: string;
  readonly legs: readonly { readonly a: Vec2; readonly b: Vec2; readonly top: number }[];
  readonly corners: readonly { readonly x: number; readonly z: number; readonly top: number }[];
}

export interface KitFloor {
  /** Whose kit is laid. */
  readonly theme: ThemeName;
  readonly seed: number;
  /** The Floor's place in its tier (1 to 3); a Duel room's is 2. */
  readonly depth: number;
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

/** What the kit reads of a Floor: its plan's Halls but those a model of their own dresses whole (`dressed`, by index), and its Passages. `keep`: its sconces and braziers. */
export function kitFloorOf(plan: FloorPlan, brushes: readonly Brush[], draft: DraftMap, doors: readonly FloorDoor[], keep: KitFloor['keep'], dressed: { has(hall: number): boolean }): KitFloor {
  const m = plan.markers;
  const cages = floorCages(plan);
  const mirror = plan.markers.mirror;
  const pier = mirror && solidId(plan.halls[mirror.hall]!, 0);
  const { zone } = m.stairs;
  return {
    theme: plan.theme ?? 'castle',
    seed: kitSeed(plan),
    depth: ((plan.floor - 1) % 3) + 1,
    halls: plan.halls.flatMap((h, k) => (dressed.has(k) && !dressesRooms(plan.theme) ? [] : [{ id: h.id, kind: h.kind, rect: h.rect, y: h.y, top: h.top, ...(dressed.has(k) && h.feature?.kind === 'room' ? { room: h.feature.name } : {}), pillars: h.layout === 'cover' || dressed.has(k) ? [] : h.pillars, skin: h.pillarShape !== undefined, ...(m.stairs.hall === k ? { stairs: { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2, half: (zone.x1 - zone.x0) / 2 } } : {}) }])),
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
    // A Prisoner's cage is drawn as a cage, not as the Block it is: nothing is fitted to that Block. (The castle's kit still does, and stays as it is.)
    // Nor to a magic mirror's pier, in any theme: the mirror is all that hangs on it.
    brushes: dressesRooms(plan.theme) || pier ? brushes.filter((b) => b.id !== pier && !(dressesRooms(plan.theme) && cages.has(b.id))) : brushes,
    draft,
    keep,
    bare: [...m.spawns, ...m.fires, ...m.pedestals, ...(m.caches ?? []), ...(m.boss ? [m.boss] : []), { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 }, ...[...(m.prisoners ?? []), ...(m.mirror ? [{ cage: m.mirror.frame }] : [])].map((p) => ({ x: (p.cage.x0 + p.cage.x1) / 2, z: (p.cage.z0 + p.cage.z1) / 2 }))],
    doors,
  };
}

/** The Blocks the kit draws as pillars in place of the map's boxes: the square ones, 2 m to a side, floor to ceiling. */
export const kitPillars = (halls: readonly KitHall[], brushes: readonly Brush[]): BlockBrush[] =>
  brushes.filter((b): b is BlockBrush => b.kind === 'block' && halls.some((h) => !h.room && ownsBrush(h, b.id)) && Math.abs(b.rect.x1 - b.rect.x0 - 2) < 0.01 && Math.abs(b.rect.z1 - b.rect.z0 - 2) < 0.01);

/** How far (m) apart the points are that a wall, an edge or a floor is read at. */
export const CELL = 0.25;
export const EPS = 0.05;
/** Under this over a floor nothing hangs or springs: a Fighter's head, a raised weapon. */
export const HEADROOM = 3.2;
/** `mulberry32`: render-only, and every peer's the same. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The seed Floor `plan`'s kit is laid by. */
export const kitSeed = (plan: { readonly seed: number; readonly floor: number }): number => plan.seed * 31 + plan.floor;

export const hash = (s: string, seed: number): number => {
  let h = seed ^ 0x9e3779b9;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
};

/** A wall seen from inside: a line on the ground, the way along it (`u`) and out of it (`n`), with what stands along it. */
export interface Line {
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
export interface Run {
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  roof: number;
}

export const inRect = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
export const corners = (r: Rect): Vec2[] => [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];

/** Collects what is laid. A theme's own layer may add shapes of its own (the castle's arches). */
export class Layer {
  readonly pieces: KitPiece[] = [];

  /** `tone`: the palette of what is laid. */
  constructor(readonly tone?: string) {}

  /** Lay `part` with its origin at (x, y, z), its x axis along `u` (stretched `sx`, rising `rise` a unit), its z axis along `n` (stretched `sz`), stretched `sy` up. */
  at(part: string, x: number, y: number, z: number, u: Vec2, n: Vec2, sx = 1, sy = 1, sz = 1, rise = 0): void {
    this.pieces.push({ part, m: [u.x * sx, rise, u.z * sx, 0, sy, 0, n.x * sz, 0, n.z * sz, x, y, z], ...(this.tone ? { tone: this.tone } : {}) });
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
}

/** The compiled Floor as the kit reads it. */
export class Reader {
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
export function linesOf(walls: { a: Vec2; b: Vec2; bottom: number; top: number }[], inward: (x: number, z: number) => boolean, top: number, kind: Line['kind']): Line[] {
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

export const pointOn = (l: Line, t: number, d = 0): Vec2 => ({ x: l.a.x + l.u.x * t + l.n.x * d, z: l.a.z + l.u.z * t + l.n.z * d });
export const solidAt = (l: Line, t: number, y: number): boolean => l.solid.some((s) => t > s.t0 - 1e-6 && t < s.t1 + 1e-6 && y > s.bottom && y < s.top);

/** The floors along line `l`, in runs: each a stretch of one plane, with what is over it. */
export function runsOf(read: Reader, l: Line, low: number): Run[] {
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

export const level = (r: Run): boolean => Math.abs(r.y1 - r.y0) < 0.02;
export const clearOf = (l: Line, t0: number, t1: number): boolean => t0 >= 0 && t1 <= l.len && !l.taken.some(([a, b]) => t0 < b && t1 > a);

/** An opening in a line a Fighter goes through. */
export interface Opening {
  t0: number;
  t1: number;
  y: number;
  head: number;
}

/** The doorways of line `l`: where it is open from a floor beyond it up to a head. */
export function openingsOf(read: Reader, l: Line, low: number): Opening[] {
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
export function cast(lines: readonly Line[], p: Vec2, d: Vec2, far: number): { line: Line; t: number; dist: number } | null {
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

/** The stretches of a line where some run passes `ok`, joined. */
export function spans(runs: readonly Run[], ok: (r: Run) => boolean): [number, number][] {
  const list = runs.filter(ok).map((r): [number, number] => [r.t0, r.t1]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of list) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const insidePolygon = (o: readonly Vec2[], x: number, z: number, pad: number): boolean => {
  const area = o.reduce((s, p, k) => s + p.x * o[(k + 1) % o.length]!.z - o[(k + 1) % o.length]!.x * p.z, 0);
  return o.every((p, k) => {
    const q = o[(k + 1) % o.length]!;
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    return (((q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x)) / len) * Math.sign(area) > pad;
  });
};

/** The highest floor under the line a to b. */
export function highestUnder(read: Reader, a: Vec2, b: Vec2, low: number, top: number): number {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  let best = -Infinity;
  for (let k = 0, n = Math.max(2, Math.ceil(len)); k <= n; k++) {
    const t = Math.min(0.98, Math.max(0.02, k / n));
    const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
    for (const f of read.floors(x, z, low)) if (f.y < top - 1) best = Math.max(best, f.y);
  }
  return best;
}

/** What stands in the lines' corners, by the parts every kit has: `corner_foot` (0.5 m), `corner_shaft` and `corner_head` where the room turns in, `quoin`s where it turns out. */
export function cornersOf(out: Layer, read: Reader, lines: readonly Line[], low: number, spring: (y: number) => number, scale: number): void {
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

/** A stretch of a floor's edge with lower floor beyond it: `line` runs along it with its `n` out over the drop, from t0 (height y0) to t1 (y1). */
export interface FloorEdge {
  readonly line: Line;
  readonly t0: number;
  readonly t1: number;
  readonly y0: number;
  readonly y1: number;
  /** A fall into lava, or down to a lower floor. */
  readonly kind: 'fall' | 'ledge';
  /** The height (m) of what is under it. */
  readonly down: number;
  /** A Deck's edge (open space under it). */
  readonly deck: boolean;
}

/** Every edge of the Hall `h`'s floors with a drop beyond it, and the outline of every floor that kills, in the map's order. */
export function walkEdges(read: Reader, h: Pick<HallWalls, 'own' | 'inside'>, visit: { edge(e: FloorEdge): void; deadly(outline: readonly { readonly x: number; readonly y: number; readonly z: number }[]): void }): void {
  const { own, inside } = h;
  const { draft, brushes } = read.floor;
  const byId = new Map(brushes.map((b) => [b.id, b]));
  draft.map.walk.forEach((w, i) => {
    const id = draft.surfaceBrush[i]!;
    if (!own(id) || w.roof || w.abyss) return;
    const deck = byId.get(id)?.kind === 'deck';
    if (w.lava || w.water) {
      if (w.lava) visit.deadly(w.points);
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
      let run: { t0: number; t1: number; kind: FloorEdge['kind']; down: number } | null = null;
      const y = (t: number) => p.y + ((q.y - p.y) * t) / len;
      const flush = () => {
        if (!run) return;
        const { t0, t1, kind, down } = run;
        run = null;
        const line: Line = { a: { x: p.x, z: p.z }, u, n, len, top: 0, solid: [], kind: 'block', taken: [] };
        visit.edge({ line, t0, t1, y0: y(t0), y1: y(t1), kind, down, deck });
      };
      for (let j = 0; j < cells; j++) {
        const t = (j + 0.5) * step;
        const h = y(t);
        const [x, z] = [p.x + u.x * t + n.x * 0.2, p.z + u.z * t + n.z * 0.2];
        let kind: FloorEdge['kind'] | null = null;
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

/** A Hall's walls as the kit reads them. */
export interface HallWalls {
  readonly own: (id: string) => boolean;
  readonly inside: (x: number, z: number) => boolean;
  /** Under this (m) is nothing of the Hall. */
  readonly low: number;
  readonly top: number;
  /** Every wall: the Enclosure's sides (`shell`), its Blocks' faces and inner walls' two. */
  readonly lines: readonly Line[];
  readonly shell: readonly Line[];
  readonly runs: ReadonlyMap<Line, Run[]>;
  readonly pillars: readonly Rect[];
  /** Low walls and rails. */
  readonly lowWalls: readonly { readonly a: Vec2; readonly b: Vec2; readonly top: number; readonly rail: boolean }[];
}

/** Hall `h`'s walls, what hangs on them already marked taken; null for one with no Enclosure of its own. */
export function hallWalls(read: Reader, h: KitHall): HallWalls | null {
  const { draft, brushes, keep } = read.floor;
  const own = (id: string) => ownsBrush(h, id);
  const mine = brushes.filter((b) => own(b.id));
  const rooms = mine.filter((b): b is EnclosureBrush => b.kind === 'enclosure');
  if (rooms.length === 0) return null;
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
  const solids = mine.flatMap((b) => (b.kind === 'block' && !h.room ? [b] : []));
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
  return { own, inside, low, top, lines, shell, runs, pillars, lowWalls };
}

/** Passage `p`'s walls, what hangs on them already marked taken. */
export function passageWalls(read: Reader, p: KitPassage): { readonly low: number; readonly lines: readonly Line[]; readonly runs: ReadonlyMap<Line, Run[]> } {
  const { draft, brushes, keep } = read.floor;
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
  return { low, lines, runs };
}
