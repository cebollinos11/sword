/**
 * How the castle's kit is laid over a Delver Floor (docs/plans/castle-dungeon.md): which part stands where, read off the Floor by `kitFloor.ts`. Render-only.
 *
 * The parts and their frames are art/build_castle_kit.py's; `kitModel.ts` draws what this lays. A wall gets a plinth, a string course, a cornice on corbels and shafts in its
 * corners; buttresses carry arches over to the wall or the pillar across, and between them stands what the Hall's kind asks for (a niche, a hearth, a banner, a tomb). Doorways get
 * jambs and an arch, Passages a rib every few metres, a ledge its nosing, a fall that kills its kerb and its spikes.
 */
import type { Rect } from '../map/source';
import type { DelverHallKind } from '../sim/delver/plan';
import type { Vec2 } from '../sim';
import castle from '../../data/delver/castleKit.json';
import { cast, EPS, clearOf, hallWalls, hash, highestUnder, HEADROOM, inRect, insidePolygon, Layer, level, passageWalls, pointOn, Reader, rng, solidAt, spans, walkEdges, openingsOf, type HallWalls, type KitHall, type KitPassage, type KitPiece, type Line, type Opening, type Run } from './kitFloor';

const BOUNDS = castle as unknown as Readonly<Record<string, readonly number[]>>;

/** Half the width (m) of a buttress's widest part, and of a doorway's jamb outside its opening. */
const BUTTRESS_HALF = 0.62;
const JAMB = 0.75;
/** The most metres between two buttresses along a wall, about; and between a Passage's ribs. */
const BAY = 6;
const RIB = 4.2;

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

class CastleLayer extends Layer {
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

/** Jambs and an arch round an opening, on line `l` (its inside); `top` the ceiling over it. */
function doorway(out: CastleLayer, l: Line, o: Opening, top: number): void {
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
function edgesOf(out: Layer, read: Reader, walls: HallWalls, rand: () => number): void {
  walkEdges(read, walls, {
    deadly: (o) => spikes(out, read, o, rand),
    edge: ({ line, t0, t1, y0, y1, kind, down, deck }) => {
      const rise = y1 - y0;
      if (kind === 'fall') {
        const m = Math.max(1, Math.round(t1 - t0));
        for (let j = 0; j < m; j++) out.on(line, rand() < 0.5 ? 'kerb_a' : 'kerb_b', t0 + ((t1 - t0) * j) / m, y0 + (rise * j) / m, 0, (t1 - t0) / m, 1, 1, rise / m);
        return;
      }
      if (Math.abs(rise) > 0.02) {
        if (t1 - t0 > 0.6) out.on(line, 'cheek', t0, y0, 0, t1 - t0, 1, 1, rise);
        return;
      }
      if (deck) {
        out.on(line, 'deckbeam', t0, y0, 0, t1 - t0);
        return;
      }
      out.on(line, 'nosing', t0, y0, 0, t1 - t0);
      const drop = y0 - down;
      if (drop > 1.2 && down > walls.low) {
        out.on(line, 'plinth', t0, down, 0.15, t1 - t0, 0.8);
        if (drop > 1.7 && t1 - t0 > 1.5)
          for (let j = 0, m = Math.max(1, Math.round((t1 - t0) / 2.6)); j < m; j++) {
            const s = pointOn(line, t0 + ((t1 - t0) * (j + 0.5)) / m);
            out.at('buttress_shaft', s.x + line.n.x * 0.14, down + 0.3, s.z + line.n.z * 0.14, line.u, line.n, 0.7, drop - 0.5, 0.6);
          }
      }
    },
  });
}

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
          const s = BOUNDS[part]!;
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
          const s = BOUNDS[part]!;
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

const ARCH_DEEP = 0.45;
const ARCH_WIDE = 0.8;

/** An arch between two points at the vault's springing, as high as its span asks for and the ceiling lets it; a beam where there is no room for one. */
function rib(out: CastleLayer, read: Reader, a: Vec2, b: Vec2, v: Vault, low: number): number {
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
export function layHall(read: Reader, h: KitHall): KitPiece[] {
  const out = new CastleLayer();
  const { seed, bare } = read.floor;
  const rand = rng(hash(h.id, seed));
  const walls = hallWalls(read, h);
  if (!walls) return out.pieces;
  const { low, top, lines, shell, runs, pillars, lowWalls } = walls;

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
  edgesOf(out, read, walls, rand);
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
export function layPassage(read: Reader, p: KitPassage): KitPiece[] {
  const out = new CastleLayer();
  const { seed, doors } = read.floor;
  const rand = rng(hash(p.id, seed));
  const { low, lines, runs } = passageWalls(read, p);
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
