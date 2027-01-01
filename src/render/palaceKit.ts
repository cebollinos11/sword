/**
 * How the palace's kit is laid over a Delver Floor (docs/plans/palace-dungeon.md): which part stands where, read off the Floor by `kitFloor.ts`. Render-only.
 *
 * The parts and their frames are art/build_palace_kit.py's; `kitModel.ts` draws what this lays. It works in panels and bands, not in the castle's bays: a wall is a tiled dado, a
 * stucco field and a painted frieze, its field framed in gold into narrow panels (a lamp, a window) and wide ones (furniture, and what hangs over it). Arches stand only between
 * pillars; everywhere else the ceiling is the show: painted timber, a dome of stars or honeycomb plaster, by the Hall's rank. What a Hall is for and its light are its `Style`.
 */
import { isFreeRamp, type MapMaterial, type Rect } from '../map/source';
import type { DelverHallKind, FloorPlan } from '../sim/delver/plan';
import type { Vec2 } from '../sim';
import { stairCount, STEP_RISE } from '../tuning';
import palace from '../../data/delver/palaceKit.json';
import { cast, clearOf, cornersOf, EPS, hallWalls, hash, HEADROOM, highestUnder, kitSeed, inRect, Layer, level, ownsBrush, passageWalls, pointOn, rng, spans, walkEdges, openingsOf, type HallWalls, type KitHall, type KitPassage, type KitPiece, type Line, type Opening, type Reader, type Run } from './kitFloor';

const BOUNDS = palace as unknown as Readonly<Record<string, readonly number[]>>;

/** A palette: what a part's materials are drawn in instead of their own colours, by name (`Room_<name>`). A material that glows is unlit: its colour is all of its light. */
const NIGHT = {
  PalaceStucco: 0x5e70a8, PalaceCell: 0x8090bc, PalaceDeep: 0x2c3860, PalaceRed: 0x222c58, MarbleWhite: 0xd4dcec, MarbleLip: 0xdce4f0, ZelligeDado: 0x4a68b4, ZelligeFrieze: 0x5474bc, ZelligePanel: 0x3c56a0,
  GoldTrim: 0xc8a45c, GlowWindow: 0x5a86dc, CarpetRed: 0x3c4c88, ClothRed: 0x3a4c84, ClothPurple: 0x3c3468,
};
export const TONES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  night: NIGHT,
  rest: { PalaceStucco: 0xc4bca0, PalaceRed: 0x3c7890, ZelligeDado: 0x3a78a0, ZelligeFrieze: 0x4a90a0, ZelligePanel: 0x3a7896, GlowWindow: 0xb8702c },
  white: { PalaceStucco: 0xece4d0, PalaceCell: 0xf4ecd8, PalaceDeep: 0xb08a4c, ZelligeDado: 0xc8b88c, ZelligeFrieze: 0xd0b468, ZelligePanel: 0x8a6c9c, GoldTrim: 0xf0bc48, GlowWindow: 0xe0a040 },
  ruby: { PalaceStucco: 0x8c3a34, PalaceCell: 0xa8584c, PalaceDeep: 0x3a1414, PalaceRed: 0x34282a, MarbleWhite: 0xc8b8a8, MarbleLip: 0xc8b8a8, ZelligeDado: 0x7c3434, ZelligeFrieze: 0x8c3c30, ZelligePanel: 0x6c2028, GoldTrim: 0xe0a63c, PlanksCarved: 0x3c2820, PlanksBeam: 0x30201c, GlowWindow: 0xc83a20, GlowLamp: 0xf07850, ZelligeDome: 0x6c2430 },
  bare: { PalaceStucco: 0xa89478, PalaceRed: 0x5c4630, MarbleWhite: 0xb0a48c, MarbleLip: 0xb0a48c, ZelligeDado: 0x74705c, ZelligeFrieze: 0x7c7058, ZelligePanel: 0x7c7460, GoldTrim: 0x7c5c34, GlowWindow: 0x40506c },
  /** A lamp that has gone out. */
  dead: { ...NIGHT, GlowLamp: 0x0c0c12, MetalBrass: 0x6a6048 },
};
type Tone = keyof typeof TONES | 'warm';

/** What a Hall is dressed as. */
interface Style {
  readonly tone: Tone;
  /** How high its tiles go (m). */
  readonly dado: number;
  readonly arch: 'scallop' | 'keel';
  readonly ceiling: 'timber' | 'stars' | 'honeycomb';
  /** A wide panel's furniture, and what may hang over it (each only where the two leave each other room). */
  readonly stand: readonly string[];
  readonly hang: readonly string[];
  /** A narrow panel's, where no lamp is. */
  readonly narrow: readonly string[];
  /** Its windows are the moon's: they lie on the floor before them, and a few give light. */
  readonly moon?: true;
  readonly carpets: readonly string[];
  /** What hangs over its middle, and the smaller lamps round it. */
  readonly middle: 'lantern' | 'ring' | 'flyingcarpet' | null;
  readonly lamps: Tone | null;
  /** Whether still water may lie in its floor. */
  readonly water?: true | undefined;
  /** Its rails are its model's to draw. */
  readonly ownRails?: true;
  /** No dome, however wide its ceiling: something of its model's is there. */
  readonly flat?: true;
}

const WARM = { tone: 'warm', dado: 1.3, arch: 'scallop', ceiling: 'timber', lamps: 'warm' } as const;
const MOONLIT = { tone: 'night', dado: 2.3, arch: 'keel', ceiling: 'stars', moon: true, lamps: 'warm' } as const;
/** A Fight Hall is one of these, by seed. */
export const FIGHT_STYLES: Readonly<Record<'guardroom' | 'lounge' | 'library' | 'stores', Style>> = {
  guardroom: { ...WARM, stand: ['rack', 'drums', 'bench'], hang: ['swords', 'shields', 'swords'], narrow: ['window', 'medallion'], carpets: ['floorstar'], middle: 'ring' },
  lounge: { ...WARM, stand: ['divan', 'teatable', 'divan', 'waterpipe'], hang: ['hanging_red', 'lutes', 'hanging_blue'], narrow: ['window', 'niche'], carpets: ['carpet_red', 'carpet_blue', 'carpet_red'], middle: 'lantern', water: true },
  library: { ...MOONLIT, stand: ['scrolls', 'globe', 'scrolls', 'desk'], hang: ['starmap', 'astrolabe'], narrow: ['window', 'window', 'niche'], carpets: ['floorstar', 'carpet_blue'], middle: 'lantern' },
  stores: { ...WARM, stand: ['jars', 'sacks', 'rugs', 'jars', 'spices'], hang: ['pots', 'arabesque'], narrow: ['window', 'medallion'], carpets: [], middle: 'lantern' },
};
const STYLES: Readonly<Record<Exclude<DelverHallKind, 'Fight'>, Style>> = {
  Entrance: { ...WARM, stand: ['vase', 'bench', 'greatlamp'], hang: ['arabesque', 'hanging_red'], narrow: ['window', 'medallion'], carpets: ['floorstar', 'carpet_red'], middle: 'ring', water: true },
  Rest: { ...WARM, tone: 'rest', stand: ['divan', 'waterpipe', 'divan', 'teatable'], hang: ['hanging_blue', 'lutes', 'hanging_red'], narrow: ['window', 'niche'], carpets: ['carpet_blue', 'carpet_red'], middle: 'lantern' },
  Treasure: { ...WARM, tone: 'white', ceiling: 'honeycomb', stand: ['chest', 'coins', 'vase', 'chest'], hang: ['plate', 'hanging_red'], narrow: ['niche', 'window'], carpets: ['floorstar', 'carpet_red'], middle: 'flyingcarpet' },
  Prisoner: { ...WARM, tone: 'bare', dado: 0.9, stand: ['bars', 'bunk', 'bars', 'jug'], hang: ['medallion'], narrow: ['window'], carpets: [], middle: 'lantern', lamps: null },
  Mirror: { ...MOONLIT, stand: ['sheeted_a', 'vase', 'sheeted_b'], hang: ['nightpanel', 'medallion'], narrow: ['window'], carpets: ['floorstar', 'carpet_blue'], middle: null, lamps: 'dead' },
  Boss: { ...WARM, tone: 'ruby', dado: 1.6, ceiling: 'honeycomb', stand: ['greatlamp', 'vase'], hang: ['banner', 'sunscreen', 'banner'], narrow: ['window', 'niche'], carpets: ['floorstar', 'carpet_red'], middle: 'ring' },
  Stairs: { ...MOONLIT, stand: ['bench', 'vase'], hang: ['nightpanel', 'nightpanel', 'medallion'], narrow: ['window'], carpets: [], middle: null },
  Empty: { ...MOONLIT, stand: ['sheeted_a', 'fountain', 'sheeted_b'], hang: ['nightpanel', 'medallion'], narrow: ['window'], carpets: ['carpet_blue'], middle: null, lamps: 'dead' },
};
/** The shells of the rooms a Blender model stands in (art/palace_rooms.py): what is on their walls and overhead, round what the model brings. */
const ROOM_STYLES: Readonly<Record<string, Style>> = {
  divan: { ...FIGHT_STYLES.lounge, middle: null, carpets: [], water: undefined, flat: true },
  alcazar: { ...WARM, stand: ['vase', 'divan', 'greatlamp'], hang: ['arabesque', 'sunscreen'], narrow: ['window', 'niche'], carpets: [], middle: null },
  sultan: { ...STYLES.Boss, stand: ['greatlamp', 'rack', 'vase', 'drums'], hang: ['banner', 'swords', 'sunscreen'], carpets: [], middle: null },
  lamp: { ...STYLES.Boss, stand: ['coins', 'vase', 'chest'], hang: ['banner', 'sunscreen'], carpets: [], middle: null },
  bathhouse: { ...WARM, dado: 2.3, stand: ['fountain', 'bench', 'vase'], hang: ['arabesque', 'medallion'], narrow: ['niche', 'window'], carpets: [], middle: null },
  library: { ...FIGHT_STYLES.library, stand: ['desk', 'scrolls', 'globe', 'scrolls'], middle: null, carpets: ['carpet_blue'] },
  observatory: { ...FIGHT_STYLES.library, stand: ['desk', 'globe', 'scrolls'], hang: ['starmap', 'astrolabe', 'nightpanel'], middle: null, carpets: [] },
  jars: { ...FIGHT_STYLES.stores, middle: null, ownRails: true, flat: true },
  garden: { ...MOONLIT, stand: ['fountain', 'bench', 'vase'], hang: ['nightpanel', 'arabesque'], narrow: ['window', 'niche'], carpets: [], middle: null },
  screens: { ...FIGHT_STYLES.lounge, carpets: [], middle: null, water: undefined, ownRails: true, flat: true },
  causeway: { ...MOONLIT, flat: true, stand: ['vase'], hang: ['nightpanel', 'arabesque'], narrow: ['window'], carpets: [], middle: null },
  menagerie: { ...WARM, stand: ['sacks', 'jars', 'bench'], hang: ['arabesque', 'shields', 'hanging_red'], narrow: ['window', 'medallion'], carpets: [], middle: null },
};
/** What Hall `h` of the Floor with `seed` is dressed as. */
export function styleOf(h: Pick<KitHall, 'id' | 'kind' | 'room'>, seed: number): Style {
  if (h.room && ROOM_STYLES[h.room]) return ROOM_STYLES[h.room]!;
  if (h.kind !== 'Fight') return STYLES[h.kind];
  const names = ['guardroom', 'lounge', 'library', 'stores'] as const;
  // Hall by Hall in turn from the Floor's own start, so a Floor shows them all.
  const n = Number(/\d+/.exec(h.id)?.[0] ?? 0);
  return FIGHT_STYLES[names[(hash('fight', seed) + n) % 4]!];
}

/** The material Hall `id` of Floor `plan` is drawn in where its mood is not its kind's: a library is moonlit. Null for any other. */
export function moodOf(plan: Pick<FloorPlan, 'halls' | 'seed' | 'floor'>, id: string): MapMaterial | null {
  const h = plan.halls.find((o) => o.id === id);
  // A modelled room is made of what its file says.
  if (h?.feature?.kind === 'room' && ROOM_STYLES[h.feature.name]) return null;
  return h?.kind === 'Fight' && styleOf(h, kitSeed(plan)).moon ? 'nightpalace' : null;
}

/** The parts that give light: where in their own frame, and its colour. */
export const KIT_LAMPS: Readonly<Record<string, { readonly at: readonly [number, number, number]; readonly colour: number; readonly tones?: Readonly<Record<string, number | null>> }>> = {
  lantern: { at: [0, 0.75, 0], colour: 0xffb060, tones: { dead: null, ruby: 0xff5a40, night: 0xffc080 } },
  ring: { at: [0, 0.5, 0], colour: 0xffb060, tones: { ruby: 0xff5a40 } },
  greatlamp: { at: [0, 1.95, 0.4], colour: 0xffb060, tones: { ruby: 0xff5a40 } },
  moonlight: { at: [0.1, 2.5, 0.9], colour: 0x7ca4ff },
  smoke: { at: [0, 0.5, 0], colour: 0xff5a50 },
};

const JAMB = 0.86;
const ARCH = { scallop: { deep: 0.52, wide: 0.62, stone: 1.0 }, keel: { deep: 0.34, wide: 0.62, stone: 0.5 } } as const;
const PILASTER_HALF = 0.5;

/** An arch's inside from (0, 0) to (span, 0), `rise` high: a half ellipse, a pointed keel, or a circle that turns in under its middle (`lean`, radians). */
function curveOf(kind: 'scallop' | 'keel' | 'horseshoe', span: number, rise: number, lean = 0): { x: number; y: number }[] {
  const h = span / 2;
  const out: { x: number; y: number }[] = [];
  if (kind === 'keel') {
    const N = 16;
    for (let k = 0; k <= N; k++) {
      const x = h * Math.cos(((1 - k / N) * Math.PI) / 2 + Math.PI / 2);
      const s = 1 - -x / h;
      out.push({ x: h + x, y: rise * (0.8 * (1 - (1 - s) ** 3) ** 0.55 + 0.2 * s ** 5) });
    }
    for (let k = N - 1; k >= 0; k--) out.push({ x: span - out[k]!.x, y: out[k]!.y });
    return out;
  }
  const N = 40;
  if (kind === 'horseshoe' && lean > 0) {
    const r = h / Math.cos(lean);
    for (let k = 0; k <= N; k++) {
      const a = Math.PI + lean - ((Math.PI + 2 * lean) * k) / N;
      out.push({ x: h + r * Math.cos(a), y: r * Math.sin(lean) + r * Math.sin(a) });
    }
    return out;
  }
  for (let k = 0; k <= N; k++) out.push({ x: h - h * Math.cos((Math.PI * k) / N), y: rise * Math.sin((Math.PI * k) / N) });
  return out;
}

/** `curve` in `count` chords of one length. */
function chords(curve: readonly { x: number; y: number }[], count: (total: number) => number): { x: number; y: number }[] {
  const at = [0];
  for (let k = 1; k < curve.length; k++) at.push(at[k - 1]! + Math.hypot(curve[k]!.x - curve[k - 1]!.x, curve[k]!.y - curve[k - 1]!.y));
  const total = at[at.length - 1]!;
  const n = count(total);
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (total * i) / n;
    let k = 1;
    while (k < at.length - 1 && at[k]! < s) k++;
    const f = Math.min(1, Math.max(0, (s - at[k - 1]!) / (at[k]! - at[k - 1]! || 1)));
    return { x: curve[k - 1]!.x + (curve[k]!.x - curve[k - 1]!.x) * f, y: curve[k - 1]!.y + (curve[k]!.y - curve[k - 1]!.y) * f };
  });
}

class PalaceLayer extends Layer {
  /** The stones of an arch along `points` (from a, along `u`, over `y`), `part`s in turn, `deep` and `wide`, their middle `d` out along `n`. */
  stones(parts: readonly string[], a: Vec2, u: Vec2, n: Vec2, y: number, points: readonly { x: number; y: number }[], deep: number, wide: number, d = 0): void {
    for (let k = 0; k < points.length - 1; k++) {
      const [p, q] = [points[k]!, points[k + 1]!];
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      const l = Math.hypot(dx, dy) || 1;
      this.pieces.push({
        part: parts[k % parts.length]!,
        m: [u.x * dx, dy, u.z * dx, (-u.x * dy * deep) / l, (deep * dx) / l, (-u.z * dy * deep) / l, n.x * wide, 0, n.z * wide, a.x + u.x * p.x + n.x * d, y + p.y, a.z + u.z * p.x + n.z * d],
        ...(this.tone ? { tone: this.tone } : {}),
      });
    }
  }
}

/** An arch between two points, springing at `spring`, and the wall it carries up to `top`: pierced over the arch's crown where there is room. */
function arcade(out: PalaceLayer, a: Vec2, b: Vec2, spring: number, top: number, kind: 'scallop' | 'keel'): void {
  const span = Math.hypot(b.x - a.x, b.z - a.z);
  if (span < 0.3) return;
  const u = { x: (b.x - a.x) / span, z: (b.z - a.z) / span };
  const n = { x: -u.z, z: u.x };
  const { deep, wide, stone } = ARCH[kind];
  const rise = Math.min(span * (kind === 'keel' ? 0.52 : 0.5), top - deep - 0.15 - spring);
  if (rise < 0.35) {
    // No room for an arch: a carved beam.
    out.at('beam', a.x, top, a.z, u, n, span, 1.3, 1.6);
    return;
  }
  const points = chords(curveOf(kind, span, rise), (t) => (kind === 'scallop' ? 2 * Math.max(2, Math.round((t / stone - 1) / 2)) + 1 : 2 * Math.max(3, Math.round(t / stone / 2))));
  out.stones([kind === 'scallop' ? 'scallop' : 'keelstone'], a, u, n, spring, points, deep, wide);
  const crown = spring + rise + deep;
  const wall = wide * 0.72;
  const sill = top - crown > 1.55 ? top - 1.3 : top;
  if (sill < top) {
    const m = Math.max(1, Math.round(span / 1.4));
    for (let k = 0; k < m; k++) out.at('pierced', a.x + (u.x * span * k) / m, sill, a.z + (u.z * span * k) / m, u, n, span / m, 1, wall);
    out.at('web', a.x, sill + 1, a.z, u, n, span, top - sill - 1, wall);
  }
  for (let k = 0; k < points.length - 1; k++) {
    const [p, q] = [points[k]!, points[k + 1]!];
    const dx = q.x - p.x;
    if (dx < 0.02) continue;
    const [y0, y1] = [spring + p.y + deep * 0.82, spring + q.y + deep * 0.82];
    const [low, high] = [Math.min(y0, y1), Math.max(y0, y1)];
    const at = (t: number) => ({ x: a.x + u.x * t, z: a.z + u.z * t });
    if (sill - high > 0.03) out.at('web', at(p.x).x, high, at(p.x).z, u, n, dx, sill - high, wall);
    // The wedge between the stones' slope and the wall over them.
    if (high - low > 0.03) {
      const from = at(y1 > y0 ? p.x : q.x);
      out.at('gore', from.x, low, from.z, y1 > y0 ? u : { x: -u.x, z: -u.z }, n, dx, high - low, wall);
    }
  }
  if (rise > 1.3 && sill - spring > 1.8) for (const t of [0.42, span - 0.42]) out.at('spandrel', a.x + u.x * t, sill - 0.5, a.z + u.z * t, u, n, 0.8, 0.8, wall);
}

/** The striped horseshoe round an opening on line `l`, in its gold frame; `top` the ceiling over it. */
function doorway(out: PalaceLayer, l: Line, o: Opening, top: number): void {
  const wide = o.t1 - o.t0;
  const back = { x: -l.u.x, z: -l.u.z };
  const deep = wide > 5 ? 0.5 : 0.42;
  if (o.head > o.y + 2.6)
    for (const [t, u] of [[o.t0, back], [o.t1, l.u]] as const) {
      const p = pointOn(l, t);
      out.at('jamb', p.x, o.y, p.z, u, l.n);
    }
  const spring = o.y + 3;
  const room = top - 0.3 - deep - spring;
  const h = wide / 2 + 0.04;
  const a = pointOn(l, o.t0 - 0.04);
  const frieze = top - 1.02;
  const post = (to: number) => {
    for (const t of [o.t0 - JAMB, o.t1 + JAMB]) out.on(l, 'frame_post', t, o.y, 0, 1, to - o.y);
  };
  if (room < 0.45) {
    // No room for an arch (a Deck's doorway under its ceiling): a flat head of the same stones.
    const n = 2 * Math.max(2, Math.round((wide / 0.5 - 1) / 2)) + 1;
    const y = Math.min(o.head, top - 0.4);
    out.stones(['stripe_a', 'stripe_b'], a, l.u, l.n, y, Array.from({ length: n + 1 }, (_, k) => ({ x: (2 * h * k) / n, y: 0 })), top - y, 0.3, 0.17);
    post(top);
    return;
  }
  // As far round as the ceiling lets it: a horseshoe, a half circle, or flatter.
  let lean = 0.42;
  while (lean > 0 && (h / Math.cos(lean)) * (1 + Math.sin(lean)) > room) lean -= 0.05;
  const rise = lean > 0 ? (h / Math.cos(lean)) * (1 + Math.sin(lean)) : Math.min(h, room);
  const points = chords(curveOf('horseshoe', 2 * h, rise, Math.max(0, lean)), (t) => 2 * Math.max(4, Math.round((t / 0.4 - 1) / 2)) + 1);
  out.stones(['stripe_a', 'stripe_b'], a, l.u, l.n, spring, points, deep, 0.3, 0.17);
  const mid = (o.t0 + o.t1) / 2;
  if (rise > 0.9) out.on(l, 'fan', mid, spring + 0.24, 0, 2 * h * 0.97, rise - 0.3);
  const crown = spring + rise + deep;
  const frame = Math.min(frieze, crown + 0.2);
  post(frame);
  if (crown < frieze) out.on(l, 'frame_head', o.t0 - JAMB - 0.07, frame, 0, wide + 2 * JAMB + 0.14);
}

/** A 2 x 2 m pillar, its head at `spring`, and the wall over it that its arches run into. */
function pillar(out: PalaceLayer, r: Rect, y: number, spring: number, top: number, look: 'pier' | 'drum' | 'octagon'): void {
  const [x, z] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  out.at(`${look}_foot`, x, y, z, u, n);
  if (look === 'octagon') {
    out.at('octagon_shaft', x, y + 0.46, z, u, n, 1, top - y - 0.46);
    for (const b of [y + 1.7, spring + 1.2]) if (b < top - 1.4) out.at('octagon_band', x, b, z, u, n);
    out.at('octagon_head', x, spring, z, u, n);
    out.at('octagon_head', x, top, z, u, n);
    return;
  }
  const [from, to] = [y + 1.3, spring - (look === 'pier' ? 0.95 : 0.9)];
  if (look === 'pier') out.at('pier_shaft', x, from, z, u, n, 1, to - from);
  else {
    const count = Math.max(1, Math.round(to - from));
    for (let k = 0; k < count; k++) {
      // Each length begins where the last left off, an eighth of a turn on: which looks the same.
      out.at('drum_shaft', x, from + ((to - from) * k) / count, z, u, n, 1, (to - from) / count);
    }
  }
  out.at(`${look}_head`, x, spring, z, u, n);
  if (top - spring > 0.05) {
    out.at('impost', x, spring, z, u, n, 1.35, top - spring, 1.35);
    if (top - spring > 2) for (const [d, e] of [[u, n], [n, u]] as const) for (const s of [1, -1]) out.at('medallion_small', x + d.x * 0.41 * s, spring + 1.25, z + d.z * 0.41 * s, e, { x: d.x * s, z: d.z * s });
  }
}

/** What stands on, hangs from and lights a panel of `width` round `t` on line `l`, over floor `y`, under `roof`. */
class Panels {
  private readonly decks = new Map<string, string[]>();
  constructor(
    private readonly out: PalaceLayer,
    private readonly rand: () => number,
  ) {}

  /** The next of `names` that `fits`, each once before any again. */
  draw(key: string, names: readonly string[], fits: (part: string) => boolean): string | null {
    let deck = this.decks.get(key);
    if (!deck || deck.length === 0) {
      const n = Math.floor(this.rand() * names.length);
      this.decks.set(key, (deck = [...names.slice(n), ...names.slice(0, n)]));
    }
    const k = deck.findIndex(fits);
    if (k < 0) return names.find(fits) ?? null;
    return deck.splice(k, 1)[0]!;
  }

  static fits(part: string, width: number, room: number): boolean {
    const b = BOUNDS[part]!;
    return Math.max(-b[0]!, b[3]!) * 2 + 0.16 < width && b[4]! + 0.12 < room;
  }

  /** A gold frame from y0 to y1. */
  frame(l: Line, t0: number, t1: number, y0: number, y1: number, off: number): void {
    if (y1 - y0 < 0.6 || t1 - t0 < 0.5) return;
    for (const t of [t0, t1]) this.out.on(l, 'stile', t, y0, off, 1, y1 - y0);
    for (const y of [y0, y1]) this.out.on(l, 'rail', t0, y, off, t1 - t0);
  }
}

/** Where along a line its panels stand: narrow ones on its lamps, and what is between them in odd lots, wide and narrow in turn. */
function divide(l: Line, r: Run, lamps: readonly number[]): { t0: number; t1: number; kind: 'lamp' | 'wide' | 'narrow' }[] {
  const cuts = l.taken.filter(([a, b]) => b > r.t0 && a < r.t1).sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let from = r.t0;
  for (const [a, b] of [...cuts, [r.t1, r.t1] as [number, number]]) {
    if (a - from > 0.7) free.push([from, a]);
    from = Math.max(from, b);
  }
  const out: { t0: number; t1: number; kind: 'lamp' | 'wide' | 'narrow' }[] = [];
  const GAP = 0.09;
  const fill = (a: number, b: number) => {
    const w = b - a;
    if (w < 0.75) return;
    const lots = w < 1.9 ? ['narrow'] : w < 4.4 ? ['wide'] : w < 9 ? ['wide', 'narrow', 'wide'] : Array.from({ length: 2 * Math.round((w / 4.7 - 1) / 1) + 1 }, (_, k) => (k % 2 ? 'narrow' : 'wide'));
    // Two wide with a window between them would be thin in a short stretch.
    const use = lots.length === 3 && w < 6 ? ['narrow', 'wide', 'narrow'] : lots;
    const unit = w / use.reduce((s, k) => s + (k === 'wide' ? 3.1 : 1.6), 0);
    let t = a;
    for (const kind of use) {
      const long = (kind === 'wide' ? 3.1 : 1.6) * unit;
      out.push({ t0: t + GAP, t1: t + long - GAP, kind: kind as 'wide' | 'narrow' });
      t += long;
    }
  };
  for (const [a, b] of free) {
    let at = a;
    for (const t of lamps.filter((t) => t > a + 0.3 && t < b - 0.3)) {
      const half = Math.min(0.72, t - a, b - t);
      if (t - half < at) continue;
      fill(at, t - half);
      out.push({ t0: t - half + GAP, t1: t + half - GAP, kind: 'lamp' });
      at = t + half;
    }
    fill(at, b);
  }
  return out;
}

/** The stretches of line `l` whose wall is there but over no floor anyone stands on: over what burns. Not its ways in (`ways`). */
function gapsOf(l: Line, runs: readonly Run[], ways: readonly Opening[]): [number, number][] {
  const out: [number, number][] = [];
  for (const s of l.solid) {
    if (s.top < l.top - EPS) continue;
    let from = s.t0;
    for (const r of [...runs, ...ways].filter((r) => r.t1 > s.t0 && r.t0 < s.t1).sort((a, b) => a.t0 - b.t0)) {
      if (r.t0 - from > EPS) out.push([from, r.t0]);
      from = Math.max(from, r.t1);
    }
    if (s.t1 - from > EPS) out.push([from, s.t1]);
  }
  return out;
}

/** Everything laid in Hall `h`. */
export function layHall(read: Reader, h: KitHall): KitPiece[] {
  const { seed, bare, keep } = read.floor;
  const style = styleOf(h, seed);
  const out = new PalaceLayer(style.tone === 'warm' ? undefined : style.tone);
  const rand = rng(hash(h.id, seed));
  const walls = hallWalls(read, h);
  if (!walls) return out.pieces;
  const { low, top, lines, shell, runs, pillars, lowWalls } = walls;
  const { x0, z0, x1, z1 } = h.rect;
  const mids = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const base = Math.max(h.y, highestUnder(read, { x: x0, z: mids.z }, { x: x1, z: mids.z }, low, top), highestUnder(read, { x: mids.x, z: z0 }, { x: mids.x, z: z1 }, low, top));

  // Its ways in and out.
  const openings = shell.flatMap((l) => openingsOf(read, l, low).map((o) => ({ l, o })));
  for (const { l, o } of openings) {
    l.taken.push([o.t0 - JAMB - 0.1, o.t1 + JAMB + 0.1]);
    doorway(out, l, o, top);
  }

  // Its pillars, and the arcades between them and out to the walls.
  const arches: [Vec2, Vec2][] = [];
  const deep = ARCH[style.arch].deep;
  const at = pillars.map((r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }));
  const spring = Math.max(base + HEADROOM + 0.2, Math.min(base + 4.6, top - deep - 0.2 - 2.6));
  const under = (a: Vec2, b: Vec2) => Math.max(spring, highestUnder(read, a, b, low, top) + HEADROOM + 0.15);
  const look = h.skin ? 'octagon' : hash('pillar', seed) % 2 ? 'pier' : 'drum';
  pillars.forEach((r, k) => {
    const p = at[k]!;
    const y = read.floorsAround(p, low, top);
    pillar(out, r, y, Math.max(spring, y + HEADROOM + 0.2), top, look);
    for (const d of [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }]) {
      const wall = cast(lines, p, d, 40);
      const next = at
        .map((q) => ({ q, t: (q.x - p.x) * d.x + (q.z - p.z) * d.z, off: Math.abs((q.x - p.x) * d.z - (q.z - p.z) * d.x) }))
        .filter((s) => s.off < 0.3 && s.t > 0.5 && (!wall || s.t < wall.dist))
        .sort((a, b) => a.t - b.t)[0];
      const from = { x: p.x + d.x * 0.62, z: p.z + d.z * 0.62 };
      if (next) {
        // Each pair once.
        if (d.x + d.z > 0 && next.t < 15) {
          const to = { x: next.q.x - d.x * 0.62, z: next.q.z - d.z * 0.62 };
          arcade(out, from, to, under(from, to), top, style.arch);
          arches.push([from, to]);
        }
        continue;
      }
      if (!wall || wall.dist < 1.6 || wall.dist > 11) continue;
      const { line, t } = wall;
      if (openings.some(({ l, o }) => l === line && t > o.t0 - 1 && t < o.t1 + 1)) continue;
      const to = { x: p.x + d.x * (wall.dist - 0.02), z: p.z + d.z * (wall.dist - 0.02) };
      const s = under(from, to);
      arcade(out, from, to, s, top, style.arch);
      arches.push([from, to]);
      // It lands on a pilaster, or on a bracket where one cannot stand.
      const off = line.kind === 'wall' ? 0.3 : 0;
      const stand = runs.get(line)!.filter((r) => t > r.t0 && t < r.t1 && level(r));
      const highest = stand.reduce<Run | null>((b, r) => (!b || r.y0 > b.y0 ? r : b), null);
      if (highest && clearOf(line, t - PILASTER_HALF, t + PILASTER_HALF)) {
        out.on(line, 'pilaster_foot', t, highest.y0, off);
        out.on(line, 'pilaster_shaft', t, highest.y0 + 0.36, off, 1, s - 0.55 - highest.y0 - 0.36);
        out.on(line, 'pilaster_head', t, s, off);
        line.taken.push([t - PILASTER_HALF, t + PILASTER_HALF]);
      } else out.on(line, 'bracket', t, s, off);
    }
  });
  const friezeFoot = style.ceiling === 'honeycomb' ? 1.24 : 1.0;
  cornersOf(out, read, lines, low, (y) => Math.min(y + 4.4, top - friezeFoot + 0.02), 1);

  // The walls, in bands and panels.
  const panels = new Panels(out, rand);
  const tall = top - base > 7.5;
  const course = base + (tall ? 4.5 : 100);
  for (const l of lines) {
    const off = l.kind === 'wall' ? 0.3 : 0;
    // What hangs clears the gold over high tiles, where it crosses it.
    const held = off + (style.dado > 1.7 ? 0.09 : 0);
    const lamps = keep.flatMap((k) => {
      const d = (k.x - l.a.x) * l.n.x + (k.z - l.a.z) * l.n.z;
      const t = (k.x - l.a.x) * l.u.x + (k.z - l.a.z) * l.u.z;
      return d > 0.1 && d < 0.5 + off && t > 0 && t < l.len ? [t] : [];
    }).sort((a, b) => a - b);
    // A lamp's own panel holds it: its mark on the wall is not a gap there.
    const marks = l.taken.filter(([a, b]) => lamps.some((t) => Math.abs((a + b) / 2 - t) < 1e-6 && b - a < 0.81));
    for (const m of marks) l.taken.splice(l.taken.indexOf(m), 1);
    const own = runs.get(l)!;
    for (const r of own) {
      const slope = r.y1 - r.y0;
      const room = r.roof - Math.max(r.y0, r.y1);
      const dado = Math.min(style.dado, room - 1.2);
      out.on(l, 'plinth', r.t0, r.y0, off, r.t1 - r.t0, 1, 1, slope);
      out.on(l, 'dado', r.t0, r.y0, off, r.t1 - r.t0, dado, 1, slope);
      out.on(l, 'band', r.t0, r.y0 + dado, off, r.t1 - r.t0, 1, 1, slope);
      const deck = r.roof < l.top - EPS;
      if (deck) out.on(l, 'cornice_low', r.t0, r.roof, off, r.t1 - r.t0);
      if (!level(r) || room < 2.6) continue;
      // Its field: from the tiles to the frieze, the string course or the Deck over it.
      const upper = Math.min(deck ? r.roof - 0.5 : l.top - friezeFoot - 0.12, course - 0.12) - r.y0;
      for (const p of divide(l, r, lamps)) {
        const [mid, width] = [(p.t0 + p.t1) / 2, p.t1 - p.t0];
        panels.frame(l, p.t0, p.t1, r.y0 + dado + 0.22, r.y0 + upper, off);
        if (p.kind === 'lamp') {
          if (Panels.fits('lampback', width + 0.3, upper)) out.on(l, 'lampback', mid, r.y0, held);
          continue;
        }
        if (p.kind === 'narrow') {
          const part = panels.draw('narrow', style.narrow, (n) => Panels.fits(n, width, upper));
          if (part) {
            out.on(l, part, mid, r.y0, held);
            if (part === 'window' && style.moon && off === 0) moonOn(out, read, l, mid, r.y0, low, bare);
          }
          continue;
        }
        const stand = panels.draw('stand', style.stand, (n) => Panels.fits(n, width, upper));
        if (stand) out.on(l, stand, mid, r.y0, off);
        const over = stand ? BOUNDS[stand]![4]! : dado;
        const hang = panels.draw('hang', style.hang, (n) => Panels.fits(n, width, upper) && BOUNDS[n]![1]! > over - 0.02);
        if (hang) out.on(l, hang, mid, r.y0, held);
      }
    }
    // Over a drop there is no floor to stand anything on: tiles and a string course run on at the Hall's own height, and windows and panels over them.
    if (l.kind !== 'block')
      for (const [t0, t1] of gapsOf(l, own, openings.filter((x) => x.l === l).map((x) => x.o))) {
        const long = t1 - t0;
        if (long < 0.9) continue;
        out.on(l, 'dado', t0, h.y - 1.6, off, long, 1.6);
        out.on(l, 'course', t0, h.y, off, long);
        const upper = Math.min(l.top - friezeFoot - 0.12, course - 0.12) - h.y;
        const m = Math.max(1, Math.round(long / 2.9));
        for (let k = 0; k < m; k++) {
          const [a, b] = [t0 + (long * k) / m + 0.09, t0 + (long * (k + 1)) / m - 0.09];
          if (!clearOf(l, a, b)) continue;
          panels.frame(l, a, b, h.y + 0.62, h.y + upper, off);
          const part = panels.draw('over', style.moon ? ['window_wide', 'nightpanel', 'window'] : ['window_wide', 'arabesque', 'window', 'medallion'], (n) => Panels.fits(n, b - a, upper));
          if (part) out.on(l, part, (a + b) / 2, h.y, off);
        }
      }
    // A string course on a high wall, and small windows over it.
    if (tall)
      for (const [t0, t1] of spans(own, (r) => Math.max(r.y0, r.y1) + 3.4 < course && r.roof > course + 0.6)) {
        out.on(l, 'course', t0, course, off, t1 - t0);
        const field = [course + 0.5, l.top - friezeFoot - 0.1] as const;
        if (field[1] - field[0] < 1.9 || t1 - t0 < 1.6) continue;
        const n = Math.max(1, Math.round((t1 - t0) / 3.2));
        for (let k = 0; k < n; k++) {
          const t = t0 + ((t1 - t0) * (k + 0.5)) / n;
          if (openings.some(({ l: m, o }) => m === l && t > o.t0 - 1.6 && t < o.t1 + 1.6)) continue;
          out.on(l, 'window_high', t, (field[0] + field[1]) / 2 - 0.72, off);
        }
      }
    // Under the ceiling.
    for (const s of l.solid) {
      if (s.top < l.top - EPS || s.t1 - s.t0 < 0.05) continue;
      if (style.ceiling === 'honeycomb' && l.kind !== 'wall') out.runOn(l, 'cornice_honeycomb', s.t0, s.t1, l.top, 1.5, off);
      else {
        out.on(l, 'cornice', s.t0, l.top, off, s.t1 - s.t0);
        out.runOn(l, 'steps', s.t0, s.t1, l.top, 1, off);
      }
    }
  }

  // Low walls and rails.
  const ends: Vec2[] = [];
  for (const w of style.ownRails ? [] : lowWalls) {
    const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
    if (len < 0.2) continue;
    const u = { x: (w.b.x - w.a.x) / len, z: (w.b.z - w.a.z) / len };
    const n = { x: -u.z, z: u.x };
    out.at(w.rail ? 'coping' : 'coping_low', w.a.x, w.top, w.a.z, u, n, len);
    const foot = (p: Vec2) => {
      const ys = read.floors(p.x, p.z, low).filter((f) => f.y < w.top).map((f) => f.y);
      return ys.length > 0 ? Math.max(...ys) : w.top - 1;
    };
    for (const e of [w.a, w.b]) {
      if (ends.some((o) => Math.hypot(o.x - e.x, o.z - e.z) < 0.3)) continue;
      ends.push(e);
      const y = foot(e);
      out.at(w.rail ? 'newel_shaft' : 'post_shaft', e.x, y, e.z, u, n, 1, w.top - y);
      out.at(w.rail ? 'newel_cap' : 'post_cap', e.x, w.top, e.z, u, n);
    }
  }
  const burns = edges(out, read, walls);
  runners(out, read, h);
  ceiling(out, read, h, style, walls, arches, base, low, pillars, rand);
  ground(out, read, h, style, low, bare, burns, rand);
  return out.pieces;
}

/** Moonlight on the floor before the window at `t` on line `l`, where the floor is level and open that far. */
function moonOn(out: PalaceLayer, read: Reader, l: Line, t: number, y: number, low: number, bare: readonly Vec2[], reach = 1): void {
  for (const d of [0.7, 1.3, 1.9, 2.6, 3.4])
    for (const s of [-0.7, -0.2, 0.3, 0.8, 1.4]) {
      const p = pointOn(l, t + s, d * reach);
      if (read.blocked(p.x, p.z) || bare.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.2)) return;
      const f = read.floors(p.x, p.z, low);
      if (!f.some((g) => Math.abs(g.y - y) < 0.01 && !g.deadly)) return;
    }
  out.on(l, 'moonlight', t, y, 0, 1, 1, reach);
}

/** A Hall's floors' edges: a marble lip and a face of blind arches on a ledge, a carved beam and its lamps on a Deck, a kerb round what burns. Returns what burns. */
function edges(out: PalaceLayer, read: Reader, walls: HallWalls): (readonly { readonly x: number; readonly z: number }[])[] {
  const burns: (readonly { readonly x: number; readonly z: number }[])[] = [];
  walkEdges(read, walls, {
    deadly: (o) => burns.push(o),
    edge: ({ line, t0, t1, y0, y1, kind, down, deck }) => {
      const [rise, long] = [y1 - y0, t1 - t0];
      if (kind === 'fall') {
        out.on(line, 'kerb', t0, y0, 0, long, 1, 1, rise);
        out.on(line, 'kerbinside', t0, y0, 0, long, 1, 1, rise);
        return;
      }
      if (Math.abs(rise) > 0.02) {
        if (long > 0.6) out.on(line, 'cheek', t0, y0, 0, long, 1, 1, rise);
        return;
      }
      if (deck) {
        out.on(line, 'deckbeam', t0, y0, 0, long);
        // Nothing hangs in the way of who walks under it.
        if (y0 - down < HEADROOM + 1.05) return;
        out.runOn(line, 'fringe', t0, t1, y0);
        for (let j = 0, m = Math.floor(long / 3.5); j < m; j++) out.on(line, 'decklamp', t0 + (long * (j + 0.5)) / m, y0 + 0.2);
        return;
      }
      out.on(line, 'nosing', t0, y0, 0, long);
      const drop = y0 - down;
      if (drop < 0.3 || down <= walls.low) return;
      out.on(line, 'ledgeface', t0, down, 0, long, drop - 0.15);
      if (drop > 0.8 && long > 0.7) {
        const m = Math.max(1, Math.round(long / 0.95));
        for (let j = 0; j < m; j++) out.on(line, 'blindarch', t0 + (long * j) / m, down + 0.08, 0, long / m, drop - 0.35);
      }
    },
  });
  return burns;
}

/** A carpet down the middle of every wide stair, step by step as `mapModel` draws them. */
function runners(out: PalaceLayer, read: Reader, h: KitHall): void {
  for (const b of read.floor.brushes) {
    if (b.kind !== 'ramp' || !ownsBrush(h, b.id) || isFreeRamp(b)) continue;
    const { x0, z0, x1, z1 } = b.rect;
    const onX = b.up === 'e' || b.up === 'w';
    const wide = onX ? z1 - z0 : x1 - x0;
    const long = onX ? x1 - x0 : z1 - z0;
    if (wide < 3) continue;
    const way = { e: { x: 1, z: 0 }, w: { x: -1, z: 0 }, n: { x: 0, z: 1 }, s: { x: 0, z: -1 } }[b.up];
    const foot = { x: way.x > 0 ? x0 : way.x < 0 ? x1 : (x0 + x1) / 2, z: way.z > 0 ? z0 : way.z < 0 ? z1 : (z0 + z1) / 2 };
    const side = { x: way.z, z: -way.x };
    const w = Math.min(2.2, wide * 0.5);
    const steps = stairCount(b.lo, b.hi, STEP_RISE);
    for (let n = 0; n < steps; n++) {
      const [d, y] = [(long * n) / steps, b.lo + ((n + 1) / steps) * (b.hi - b.lo)];
      const p = { x: foot.x + way.x * d, z: foot.z + way.z * d };
      out.at('tread', p.x, y + 0.012, p.z, side, way, w, 1, long / steps);
      out.at('riser', p.x - way.x * 0.012, y - (b.hi - b.lo) / steps, p.z - way.z * 0.012, side, way, w, (b.hi - b.lo) / steps + 0.012);
    }
  }
}

/** The ceiling, by the Hall's rank, and what hangs from it. */
function ceiling(out: PalaceLayer, read: Reader, h: KitHall, style: Style, walls: HallWalls, arches: readonly [Vec2, Vec2][], base: number, low: number, pillars: readonly Rect[], rand: () => number): void {
  const { top, inside } = walls;
  const { x0, z0, x1, z1 } = h.rect;
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  const open = (x: number, z: number) => inside(x, z) && !read.blocked(x, z);
  // The largest round clear of walls, pillars and arches over the middle, or beside it.
  const toArch = (p: Vec2) => Math.min(Infinity, ...arches.map(([a, b]) => {
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t) - 0.45;
  }));
  const roomAt = (p: Vec2): number => {
    let r = Math.min(6.5, toArch(p), ...pillars.map((q) => Math.hypot((q.x0 + q.x1) / 2 - p.x, (q.z0 + q.z1) / 2 - p.z) - 1.2));
    for (; r > 2; r -= 0.4) if (Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).every((a) => open(p.x + (r + 0.5) * Math.cos(a), p.z + (r + 0.5) * Math.sin(a)))) break;
    return r;
  };
  const middle = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  let [centre, round] = [middle, roomAt(middle)];
  for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [6, 0], [-6, 0], [0, 6], [0, -6], [5, 5], [-5, -5], [5, -5], [-5, 5]]) {
    const p = { x: middle.x + dx!, z: middle.z + dz! };
    const r = roomAt(p);
    if (r > round + 1.5) [centre, round] = [p, r];
  }
  const large = Math.min(x1 - x0, z1 - z0) >= 20 && pillars.length === 0;
  const show = style.ceiling === 'honeycomb' ? 'rosette' : style.ceiling === 'stars' || large ? 'dome' : null;
  const depth = Math.min(1.3, top - (highestUnder(read, { x: centre.x - round, z: centre.z }, { x: centre.x + round, z: centre.z }, low, top) + HEADROOM + 0.4));
  const crowned = show !== null && !style.flat && round >= 2.6 && depth > 0.5;
  if (crowned) out.at(show!, centre.x, top, centre.z, u, n, round, depth, round);
  const uncovered = (x: number, z: number, pad: number) => !crowned || Math.hypot(x - centre.x, z - centre.z) > round + pad;

  if (style.ceiling === 'stars') {
    for (let x = x0 + 2; x < x1; x += 4) for (let z = z0 + 2; z < z1; z += 4) if (open(x, z) && uncovered(x, z, 2)) out.at('stars', x, top, z, rand() < 0.5 ? u : n, rand() < 0.5 ? n : u);
  }
  if (style.ceiling === 'timber' || style.ceiling === 'honeycomb') {
    // Beams the short way, broken where the ceiling is, and painted lozenges between them.
    const onX = x1 - x0 <= z1 - z0;
    const [a0, a1, b0, b1] = onX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    const count = Math.max(2, Math.round((b1 - b0) / 2.1));
    const at = (a: number, b: number): Vec2 => (onX ? { x: a, z: b } : { x: b, z: a });
    const [along, over] = onX ? [u, n] : [n, u];
    for (let k = 0; k <= count; k++) {
      const b = b0 + ((b1 - b0) * k) / count;
      if (k > 0 && k < count && style.ceiling === 'timber') {
        let from: number | null = null;
        const cells = Math.round((a1 - a0) / 0.25);
        for (let c = 0; c <= cells; c++) {
          const a = a0 + ((a1 - a0) * (c + 0.5)) / cells;
          const p = at(a, b);
          const ok = c < cells && open(p.x, p.z) && uncovered(p.x, p.z, 0);
          if (ok && from === null) from = a - 0.125;
          if (!ok && from !== null) {
            if (a - 0.125 - from > 0.5) out.at('beam', at(from, b).x, top, at(from, b).z, along, over, a - 0.125 - from);
            from = null;
          }
        }
      }
      if (k === count) break;
      const mid = b + (b1 - b0) / count / 2;
      const m = Math.max(1, Math.round((a1 - a0) / 2.6));
      for (let c = 0; c < m; c++) {
        const p = at(a0 + ((a1 - a0) * (c + 0.5)) / m, mid);
        if ([[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].every(([dx, dz]) => open(p.x + dx!, p.z + dz!)) && uncovered(p.x, p.z, 0.8) && toArch(p) > 0.3 && (style.ceiling === 'timber' || walls.lines.every((l) => (p.x - l.a.x) * l.n.x + (p.z - l.a.z) * l.n.z > 1.8 || (p.x - l.a.x) * l.n.x + (p.z - l.a.z) * l.n.z < 0))) out.at('lozenge', p.x, top, p.z, along, over);
      }
    }
  }

  // What hangs.
  const hang = (part: string, x: number, z: number, want: number, tall: number, layer: PalaceLayer): void => {
    if (!open(x, z) || pillars.some((r) => inRect(r, x, z, 1.4))) return;
    const under = Math.max(highestUnder(read, { x: x - 1, z }, { x: x + 1, z }, low, top), highestUnder(read, { x, z: z - 1 }, { x, z: z + 1 }, low, top));
    const y = Math.max(under + HEADROOM + 0.15, Math.min(want, top - tall - 0.2));
    if (under === -Infinity || y + tall > top) return;
    layer.at(part, x, y, z, u, n);
    layer.at('chain', x, y + tall - 0.1, z, u, n, 1, top - y - tall + 0.1);
  };
  const lit = new PalaceLayer(style.lamps === 'warm' || style.lamps === null ? out.tone : style.lamps);
  if (style.middle === 'flyingcarpet') {
    const a = rand() * Math.PI;
    const y = Math.max(highestUnder(read, { x: centre.x - 1.5, z: centre.z }, { x: centre.x + 1.5, z: centre.z }, low, top) + HEADROOM + 0.35, base + 3.6);
    if (open(centre.x, centre.z) && y < top - 1.2 && round > 2) out.at('flyingcarpet', centre.x, y, centre.z, { x: Math.cos(a), z: Math.sin(a) }, { x: -Math.sin(a), z: Math.cos(a) });
  } else if (style.middle) hang(style.middle, centre.x, centre.z, base + 4.1, style.middle === 'ring' ? 1.5 : 1.8, lit);
  // Smaller lamps round it, in two rows, about 9 m apart.
  const [wide, deep] = [x1 - x0, z1 - z0];
  const rows = (long: number): number[] => {
    const m = Math.max(2, Math.round(long / 9));
    return Array.from({ length: m }, (_, k) => (m === 2 ? [0.22, 0.78][k]! : (k + 0.5) / m));
  };
  if (style.lamps !== null && Math.min(wide, deep) > 12)
    for (const [fx, fz] of rows(wide).flatMap((a) => rows(deep).map((b) => [a, b] as const))) {
      const p = { x: x0 + wide * fx, z: z0 + deep * fz };
      if (toArch(p) > 0.4 && Math.hypot(p.x - centre.x, p.z - centre.z) > 3.5) hang(style.moon ? 'lantern_small' : 'lantern', p.x, p.z, base + 4, style.moon ? 0.95 : 1.8, lit);
    }
  out.pieces.push(...lit.pieces);
  if (h.kind === 'Boss') {
    // A djinn's smoke in a far corner, out of the way.
    const c = [{ x: x0 + 1.1, z: z0 + 1.1 }, { x: x1 - 1.1, z: z1 - 1.1 }, { x: x1 - 1.1, z: z0 + 1.1 }, { x: x0 + 1.1, z: z1 - 1.1 }].find((p) => open(p.x, p.z));
    const y = c ? Math.max(low, ...read.floors(c.x, c.z, low).map((f) => f.y)) : low;
    if (c && y > low && top - y > HEADROOM + 1.5) out.at('smoke', c.x, y + HEADROOM + 0.1, c.z, u, n, 1.7, top - y - HEADROOM - 0.3, 1.7);
  }
}

/** What lies flat on a Hall's floor. */
function ground(out: PalaceLayer, read: Reader, h: KitHall, style: Style, low: number, bare: readonly Vec2[], burns: readonly unknown[], rand: () => number): void {
  const { x0, z0, x1, z1 } = h.rect;
  if (h.stairs) {
    const y = read.floors(h.stairs.x + h.stairs.half + 0.6, h.stairs.z, low)[0]?.y;
    if (y !== undefined) out.at('mosaic', h.stairs.x, y, h.stairs.z, { x: 1, z: 0 }, { x: 0, z: 1 }, h.stairs.half, 1, h.stairs.half);
  }
  const flat = (x: number, z: number, rx: number, rz: number): number | null => {
    let y: number | null = null;
    const steps = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
    for (const a of steps)
      for (const b of steps) {
        const [px, pz] = [x + a * rx, z + b * rz];
        if (read.blocked(px, pz)) return null;
        const g = read.floors(px, pz, low)[0];
        if (!g || g.deadly || (y !== null && Math.abs(g.y - y) > 0.01)) return null;
        y = g.y;
      }
    if (h.stairs && Math.hypot(h.stairs.x - x, h.stairs.z - z) < h.stairs.half * 1.5 + Math.max(rx, rz)) return null;
    return bare.some((b) => Math.hypot(b.x - x, b.z - z) < Math.max(rx, rz) + 0.5) ? null : y;
  };
  const laid: { x: number; z: number; r: number }[] = [];
  const put = (part: string, x: number, z: number, turned: boolean, s: number): boolean => {
    const b = BOUNDS[part]!;
    const [w, d] = [b[3]! * s, b[5]! * s];
    const [rx, rz] = turned ? [d, w] : [w, d];
    if (laid.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + Math.max(rx, rz))) return false;
    const y = flat(x, z, rx + 0.2, rz + 0.2);
    if (y === null) return false;
    laid.push({ x, z, r: Math.max(rx, rz) });
    out.at(part, x, y, z, turned ? { x: 0, z: 1 } : { x: 1, z: 0 }, turned ? { x: -1, z: 0 } : { x: 0, z: 1 }, s, 1, s);
    return true;
  };
  // Water and what burns never share a Hall (docs/plans/palace-dungeon.md, decision 14).
  const wet = style.water && burns.length === 0 && rand() < 0.6;
  const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  if (wet && put('basin', mid.x, mid.z, false, 1)) {
    const onX = x1 - x0 > z1 - z0;
    for (const s of [1, -1]) {
      const [u, n] = onX ? [{ x: s, z: 0 }, { x: 0, z: s }] : [{ x: 0, z: s }, { x: -s, z: 0 }];
      let long = 0;
      const y = read.floors(mid.x, mid.z, low)[0]!.y;
      while (long < 9 && [0.6, -0.6].every((o) => {
        const p = { x: mid.x + u.x * (1.9 + long + 1.2) + n.x * o, z: mid.z + u.z * (1.9 + long + 1.2) + n.z * o };
        const f = read.floors(p.x, p.z, low)[0];
        return !read.blocked(p.x, p.z) && f !== undefined && !f.deadly && Math.abs(f.y - y) < 0.01 && !bare.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.4);
      })) long += 1;
      if (long > 1) {
        out.at('channel', mid.x + u.x * 1.45, y, mid.z + u.z * 1.45, u, n, long + 0.4);
        laid.push(...Array.from({ length: Math.ceil(long / 2) }, (_, k) => ({ x: mid.x + u.x * (2.4 + 2 * k), z: mid.z + u.z * (2.4 + 2 * k), r: 1 })));
      }
    }
  }
  if (style.carpets.length === 0) return;
  let k = 0;
  if (style.carpets[0] === 'floorstar' && !wet) for (const s of [1.7, 1.2]) if (put('floorstar', mid.x, mid.z, false, s)) break;
  const rugs = style.carpets.filter((c) => c !== 'floorstar');
  if (rugs.length === 0) return;
  const tries = Math.round(((x1 - x0) * (z1 - z0)) / 45);
  for (let t = 0; t < tries; t++) {
    const [x, z] = [x0 + (x1 - x0) * (0.14 + 0.72 * rand()), z0 + (z1 - z0) * (0.14 + 0.72 * rand())];
    if (put(rugs[k % rugs.length]!, Math.round(x * 2) / 2, Math.round(z * 2) / 2, rand() < 0.5, 0.9 + 0.5 * rand())) k++;
  }
}

/** How far apart a Passage's arches stand (m). */
const RIB = 4.4;
/** Its windows and niches, brought down under its low ceiling. */
const LOW = 0.87;

/** Everything laid in Passage `p`: a moonlit gallery, its windows all on one side. */
export function layPassage(read: Reader, p: KitPassage): KitPiece[] {
  const out = new PalaceLayer('night');
  const { seed, doors, keep, bare } = read.floor;
  const rand = rng(hash(p.id, seed));
  const { low, lines, runs } = passageWalls(read, p);
  const windowed = rand() < 0.5 ? 1 : -1;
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
        if ([a, b].some((h) => !clearOf(h.line, Math.max(0, h.t - 0.34), Math.min(h.line.len, h.t + 0.34)))) continue;
        const spring = leg.top - 0.98;
        const e = (hit: { dist: number }, w: Vec2) => ({ x: c.x + w.x * (hit.dist - 0.04), z: c.z + w.z * (hit.dist - 0.04) });
        const [from, to] = [e(a, back), e(b, across)];
        const span = Math.hypot(to.x - from.x, to.z - from.z);
        const points = chords(curveOf('keel', span, 0.72), () => 10);
        out.stones(['keelstone'], from, across, u, spring, points, 0.24, 0.44);
        for (let j = 0; j < points.length - 1; j++) {
          const [q, r] = [points[j]!, points[j + 1]!];
          const y0 = spring + Math.min(q.y, r.y) + 0.2;
          if (leg.top - y0 > 0.04 && r.x - q.x > 0.02) out.at('web', from.x + across.x * q.x, y0, from.z + across.z * q.x, across, u, r.x - q.x, leg.top - y0, 0.3);
        }
        for (const hit of [a, b]) {
          const q = pointOn(hit.line, hit.t);
          const y = Math.max(...read.floors(q.x + hit.line.n.x * 0.2, q.z + hit.line.n.z * 0.2, low).map((f) => f.y), low);
          const { u: hu, n: hn } = hit.line;
          out.at('pilaster_foot', q.x, y, q.z, hu, hn, 0.72, 1, 0.8);
          out.at('pilaster_shaft', q.x, y + 0.36, q.z, hu, hn, 0.72, spring - y - 0.36 - 0.4, 0.8);
          out.at('pilaster_head', q.x, spring, q.z, hu, hn, 0.66, 0.7, 0.7);
          hit.line.taken.push([hit.t - 0.38, hit.t + 0.38]);
        }
        break;
      }
    }
    // Stars painted between the arches.
    for (let k = 0; k < n; k++) out.at('stars', leg.a.x + u.x * (0.45 + ((len - 0.9) * (k + 0.5)) / n), leg.top, leg.a.z + u.z * (0.45 + ((len - 0.9) * (k + 0.5)) / n), across, u, 0.62, 1, 0.95);
  }
  // A lamp at each turn.
  for (const c of p.corners) {
    const y = c.top - 0.95 - 0.02;
    const floor = Math.max(low, ...read.floors(c.x, c.z, low).map((f) => f.y));
    if (y < floor + 2.95) continue;
    out.at('lantern_small', c.x, Math.max(y, floor + HEADROOM), c.z, { x: 1, z: 0 }, { x: 0, z: 1 }, 0.8, 0.8, 0.8);
  }
  cornersOf(out, read, lines, low, (y) => y + 3.55, 0.7);
  for (const d of doors)
    for (const l of lines) {
      const m = { x: (d.wall.a.x + d.wall.b.x) / 2, z: (d.wall.a.z + d.wall.b.z) / 2 };
      const t = (m.x - l.a.x) * l.u.x + (m.z - l.a.z) * l.u.z;
      if (Math.abs((m.x - l.a.x) * l.n.x + (m.z - l.a.z) * l.n.z) < 3 && t > -1 && t < l.len + 1) l.taken.push([t - 2, t + 2]);
    }
  // Which of its walls look out on the night: those on one side of the way along it.
  const side = (l: Line): boolean => {
    const m = pointOn(l, l.len / 2);
    let best = { d: Infinity, s: 1 };
    for (const { a, b } of p.legs) {
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const t = Math.max(0, Math.min(len, (m.x - a.x) * ux + (m.z - a.z) * uz));
      const d = Math.hypot(m.x - a.x - ux * t, m.z - a.z - uz * t);
      if (d < best.d) best = { d, s: Math.sign(ux * (m.z - a.z) - uz * (m.x - a.x)) || 1 };
    }
    return best.s === windowed;
  };
  for (const l of lines) {
    const out2 = side(l);
    for (const r of runs.get(l)!) {
      const slope = r.y1 - r.y0;
      const long = r.t1 - r.t0;
      out.on(l, 'plinth', r.t0, r.y0, 0, long, 0.9, 0.8, slope);
      out.on(l, 'dado', r.t0, r.y0, 0, long, 1.15, 1, slope);
      out.on(l, 'band', r.t0, r.y0 + 1.15, 0, long, 1, 1, slope);
      // On a slope a window stands at its own height, its sill as level as anywhere.
      const at = (t: number) => r.y0 + (slope * (t - r.t0)) / long;
      const cuts = l.taken.filter(([a, b]) => b > r.t0 && a < r.t1).sort((a, b) => a[0] - b[0]);
      let from = r.t0;
      for (const [a, b] of [...cuts, [r.t1, r.t1] as [number, number]]) {
        if (a - from > 1.45) {
          const m = Math.max(1, Math.round((a - from) / 2.6));
          for (let k = 0; k < m; k++) {
            const t = from + ((a - from) * (k + 0.5)) / m;
            if (out2) {
              out.on(l, 'window', t, at(t), 0, 1, LOW);
              if (level(r) && k === Math.floor(m / 2)) moonOn(out, read, l, t, r.y0, low, bare, 0.72);
            } else out.on(l, k % 2 === (m > 1 ? 1 : 0) && rand() < 0.6 ? 'niche' : 'lampback', t, at(t), 0, 0.9, LOW, 0.9);
          }
        }
        from = Math.max(from, b);
      }
    }
    for (const s of l.solid) if (s.top > l.top - EPS && s.t1 - s.t0 > 0.05) out.on(l, 'cornice_low', s.t0, l.top, 0, s.t1 - s.t0);
  }
  void keep;
  return out.pieces;
}
