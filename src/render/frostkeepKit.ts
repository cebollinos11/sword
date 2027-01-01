/**
 * How the frozen keep's kit is laid over a Delver Floor (docs/plans/frozen-keep-dungeon.md): which part stands where, read off the Floor by `kitFloor.ts`. Render-only.
 *
 * The parts and their frames are art/build_frostkeep_kit.py's; `kitModel.ts` draws what this lays. A wall is a row of leaning slabs with dark slots between them, and here and there
 * a bay with something of the prison's in it. Over that comes the ice: each Hall has a source or two, a break in its ceiling, and its share of the wall by the Floor (`ICE_SHARE`)
 * freezes over from there outward: falls nearest, rime further off. Ways in, pillars, the silver line and the ceiling's beams stay clear of it, so a Hall always reads as built.
 */
import { isFreeRamp, type Rect } from '../map/source';
import type { DelverHallKind } from '../sim/delver/plan';
import type { Vec2 } from '../sim';
import { stairCount, STEP_RISE } from '../tuning';
import keep from '../../data/delver/frostkeepKit.json';
import { cast, clearOf, cornersOf, EPS, hallWalls, hash, HEADROOM, highestUnder, inRect, Layer, level, openingsOf, ownsBrush, passageWalls, pointOn, rng, walkEdges, type HallWalls, type KitHall, type KitPassage, type KitPiece, type Line, type Opening, type Reader, type Run } from './kitFloor';

const BOUNDS = keep as unknown as Readonly<Record<string, readonly number[]>>;

/** How much of its walls the ice has taken on the first, second and third Floor of the keep. */
export const ICE_SHARE = [0.25, 0.5, 0.7] as const;

/** A palette: what a part's materials are drawn in instead of their own colours, by name (`Room_<name>`). A material that glows is unlit: its colour is all of its light. */
export const TONES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  /** The wardens' hearth: stone warmed by the one orange fire. */
  rest: { WardSlab: 0x7c6e62, WardDark: 0x483e38, WardLip: 0xb8a692, WardJoist: 0x5a4a3c, MetalSilver: 0xc8b8a0, GlowSeal: 0xb06a30, GlowFlame: 0xffa24a },
  hoard: { WardSlab: 0x7c828e, WardDark: 0x4a4e58, WardLip: 0xd4d2cc, WardJoist: 0x5c6068, MetalSilver: 0xdcc890, GlowSeal: 0xc8a860, GlowFlame: 0xffe0a0, IceDeep: 0x8cacc4 },
  cell: { WardSlab: 0x4c5452, WardDark: 0x2c3230, WardLip: 0x7a8480, WardJoist: 0x363c3a, MetalSilver: 0x646e6c, GlowSeal: 0x2c4858, IcePale: 0xb4c4c8, IceDeep: 0x5c7880 },
  seal: { WardSlab: 0x4e4a62, WardDark: 0x2c2a3a, WardLip: 0x9a96b4, WardJoist: 0x3a3850, MetalSilver: 0xc4c0e0, GlowSeal: 0xa890ff, GlowFlame: 0xe0d4ff, IcePale: 0xdcd6f2, IceDeep: 0x7a74bc },
  rime: { WardSlab: 0x8a9cae, WardDark: 0x566678, WardLip: 0xe6f0f8, WardJoist: 0x64768a, MetalSilver: 0xc8d8e4, GlowSeal: 0x2c6460, GlowFlame: 0x10141c, IceDeep: 0x84acbc },
  /** All ice, as an Empty Hall, but its lamps burn. */
  lake: { WardSlab: 0x8a9cae, WardDark: 0x566678, WardLip: 0xe6f0f8, WardJoist: 0x64768a, MetalSilver: 0xc8d8e4, GlowSeal: 0x4c9c98, GlowFlame: 0xc4f4ff, IceDeep: 0x84acbc },
};
type Tone = 'slab' | 'rest' | 'hoard' | 'cell' | 'seal' | 'rime' | 'lake';

/** What a Hall is dressed as. */
interface Style {
  readonly tone: Tone;
  /** What stands in a bay, and what may hang over it (each only where the two leave each other room). */
  readonly stand: readonly string[];
  readonly hang: readonly string[];
  /** Its share of ice, times the Floor's. */
  readonly ice: number;
  /** Laid in the middle of its floor. */
  readonly floor?: string | undefined;
  readonly lamps: boolean;
  /** The night sky's light is in the break over it. */
  readonly aurora?: true;
  /** Its roof is gone over the middle of it, so far (m) each way. */
  readonly open?: number;
  /** Its ceiling is whole: something of its model's is there. */
  readonly whole?: true;
  /** Its bays are wide enough for a gate's round door. */
  readonly wide?: true;
  /** Its rails, and the walls that stand in it, low or tall, are its model's to draw. */
  readonly ownRails?: true;
  /** So are its stairs' treads. */
  readonly ownTreads?: true;
}

const PLAIN = { tone: 'slab', ice: 1, lamps: true } as const;
/** A Fight Hall is one of these, in turn. */
export const FIGHT_STYLES = {
  wards: { ...PLAIN, stand: ['sealstone', 'sealstone', 'winch'], hang: ['wallchain', 'seal'], floor: 'floorseal' },
  armoury: { ...PLAIN, stand: ['halberds', 'towershields', 'halberds'], hang: ['masks', 'hooks'] },
  scriptorium: { ...PLAIN, stand: ['tabletrack', 'desk', 'tabletrack'], hang: ['masks', 'seal'] },
  cells: { ...PLAIN, stand: ['cellbars', 'cellbars', 'inmate'], hang: ['shackles'] },
  chapel: { ...PLAIN, stand: ['kneeler', 'warden_a', 'kneeler'], hang: ['bells'], floor: 'floorseal' },
  stores: { ...PLAIN, stand: ['crates', 'barrels', 'crates'], hang: ['carcass', 'hooks', 'carcass'] },
  bathhouse: { ...PLAIN, stand: ['basin', 'bench', 'basin'], hang: ['paleslabs'] },
  workshop: { ...PLAIN, stand: ['anvil', 'furnace', 'maskbench'], hang: ['hooks', 'wallchain'] },
} as const satisfies Readonly<Record<string, Style>>;
const FIGHT_NAMES = Object.keys(FIGHT_STYLES) as (keyof typeof FIGHT_STYLES)[];

const STYLES: Readonly<Record<Exclude<DelverHallKind, 'Fight'>, Style>> = {
  Entrance: { ...PLAIN, ice: 0.8, wide: true, stand: ['sealdoor', 'winch', 'sealdoor', 'bench'], hang: ['keys', 'hooks'], floor: 'floorseal' },
  Rest: { ...PLAIN, tone: 'rest', ice: 0.12, stand: ['hearth', 'furs', 'bench', 'woodstack'], hang: ['cloaks', 'hooks'], whole: true },
  Treasure: { ...PLAIN, tone: 'hoard', ice: 0.7, stand: ['relics_a', 'strongbox', 'relics_b'], hang: ['keys', 'seal'], floor: 'floorseal' },
  Prisoner: { ...PLAIN, tone: 'cell', stand: ['bunk', 'cellbars', 'inmate'], hang: ['tally', 'shackles', 'tally'], lamps: false },
  Mirror: { ...PLAIN, tone: 'rime', ice: 1.3, stand: ['drift', 'warden_b', 'drift'], hang: ['seal', 'wallchain'], floor: 'floorseal', lamps: false, aurora: true },
  Boss: { ...PLAIN, tone: 'seal', ice: 0.8, stand: ['burst', 'sealstone', 'burst'], hang: ['crackinlay', 'tornchain'], floor: 'floorseal_broken' },
  Stairs: { ...PLAIN, stand: ['shaftchain', 'warden_b', 'shaftchain'], hang: ['wallchain', 'seal'] },
  Empty: { ...PLAIN, tone: 'rime', ice: 1.3, stand: ['toppled', 'drift', 'drift'], hang: ['tornchain', 'wallchain'], lamps: false, aurora: true },
};
/** The shells of the rooms a Blender model stands in (art/frostkeep_rooms.py): what is on their walls and overhead, round what the model brings. Every such room has a row. */
const ROOM = { whole: true, ownRails: true, floor: undefined, lamps: false } as const;
export const ROOM_STYLES: Readonly<Record<string, Style>> = {
  gatefall: { ...STYLES.Entrance, ...ROOM, ownTreads: true },
  killyard: { ...FIGHT_STYLES.armoury, ...ROOM },
  snowcourt: { ...STYLES.Empty, ...ROOM, open: 7, ownTreads: true },
  bellfall: { ...FIGHT_STYLES.chapel, ...ROOM },
  lastsupper: { ...FIGHT_STYLES.stores, ...ROOM, stand: ['barrels', 'bench', 'crates'] },
  frozenbath: { ...FIGHT_STYLES.bathhouse, ...ROOM },
  tablets: { ...FIGHT_STYLES.scriptorium, ...ROOM },
  maskhall: { ...PLAIN, ...ROOM, stand: ['maskbench', 'kneeler'], hang: ['masks'] },
  watchwheel: { ...STYLES.Prisoner, ...ROOM, stand: ['cellbars', 'cellbars', 'inmate'] },
  oubliettes: { ...STYLES.Prisoner, ...ROOM, stand: ['winch', 'inmate', 'bunk'] },
  wardstones: { ...FIGHT_STYLES.wards, ...ROOM },
  chainbridge: { ...STYLES.Stairs, ...ROOM },
  bellchapel: { ...FIGHT_STYLES.chapel, ...ROOM },
  procession: { ...PLAIN, ...ROOM, stand: ['warden_a', 'warden_c', 'warden_b'], hang: ['bells', 'seal'] },
  sealstair: { ...STYLES.Stairs, ...ROOM },
  icefall: { ...STYLES.Empty, ...ROOM, tone: 'lake', stand: ['drift', 'toppled'] },
  floes: { ...STYLES.Empty, ...ROOM, tone: 'lake', stand: ['drift', 'inmate'] },
  colossus: { ...FIGHT_STYLES.wards, ...ROOM, stand: ['warden_a', 'sealstone', 'warden_c'] },
  splithall: { ...FIGHT_STYLES.wards, ...ROOM, hang: ['crackinlay', 'wallchain'] },
  brokenseal: { ...STYLES.Boss, ...ROOM },
  emptyprison: { ...STYLES.Boss, ...ROOM, stand: ['cellbars', 'burst', 'cellbars'], hang: ['tornchain', 'shackles'] },
  highward: { ...STYLES.Boss, ...ROOM, stand: ['warden_a', 'burst', 'warden_c'] },
  councilring: { ...STYLES.Boss, ...ROOM, stand: ['kneeler', 'warden_b', 'burst'], hang: ['masks', 'crackinlay'] },
};

/** What Hall `h` of the Floor with `seed` is dressed as. */
export function styleOf(h: Pick<KitHall, 'id' | 'kind' | 'room'>, seed: number): Style {
  if (h.room && ROOM_STYLES[h.room]) return ROOM_STYLES[h.room]!;
  if (h.kind !== 'Fight') return STYLES[h.kind];
  // Hall by Hall in turn from the Floor's own start, so a Floor shows them all.
  const n = Number(/\d+/.exec(h.id)?.[0] ?? 0);
  return FIGHT_STYLES[FIGHT_NAMES[(hash('fight', seed) + n) % FIGHT_NAMES.length]!];
}

/** The colours of the keep's flames: cold blue, but the wardens' own fire. */
export const KEEP_BLUE = 0x7cb8ff;
export const KEEP_GOLD = 0xffdca0;
export const KEEP_VIOLET = 0xc4b0ff;
export const KEEP_FIRE = 0xffa050;
/** The parts that give light: where in their own frame, and its colour. */
export const KIT_LAMPS: Readonly<Record<string, { readonly at: readonly [number, number, number]; readonly colour: number; readonly tones?: Readonly<Record<string, number | null>> }>> = {
  lantern: { at: [0, 0.4, 0], colour: KEEP_BLUE, tones: { rest: KEEP_FIRE, hoard: KEEP_GOLD, seal: KEEP_VIOLET, rime: null } },
  lantern_small: { at: [0, 0.25, 0], colour: KEEP_BLUE, tones: { rest: KEEP_FIRE, hoard: KEEP_GOLD, seal: KEEP_VIOLET, rime: null } },
  hearth: { at: [0, 0.9, 0.7], colour: KEEP_FIRE },
};

/** How high (m) a slab leans, and the ceiling's band over it. */
const LEAN = 3.2;
const BAND = 0.56;
/** How far (m) a jamb's foot goes from its opening. */
const JAMB = 1.12;
/** The gap (m) between two slabs. */
const SLOT = 0.14;

/** A square doorway: two leaning jambs and one great stone over them, its seal glowing. `top`: the ceiling's. */
function doorway(out: Layer, l: Line, o: Opening, top: number): void {
  const wide = o.t1 - o.t0;
  const back = { x: -l.u.x, z: -l.u.z };
  const head = Math.min(o.head, o.y + 4);
  if (head > o.y + 2.2)
    for (const [t, u] of [[o.t0, back], [o.t1, l.u]] as const) {
      const p = pointOn(l, t);
      out.at('jamb', p.x, o.y, p.z, u, l.n, 1, (head - o.y) / 3);
    }
  const tall = Math.min(wide > 5 ? 1.35 : 1.1, top - BAND + 0.1 - head);
  if (tall < 0.12) return;
  const over = Math.min(0.95, o.t0, l.len - o.t1);
  out.on(l, 'lintel', o.t0 - Math.max(0.7, over), head, 0, wide + 2 * Math.max(0.7, over), tall);
  if (tall > 0.7) out.on(l, 'lintel_seal', (o.t0 + o.t1) / 2, head + tall * 0.52, 0, 1, tall > 1 ? 1 : 0.8);
}

function pillar(out: Layer, r: Rect, y: number, top: number, skin: boolean, icy: Vec2 | null): void {
  const [x, z] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  if (skin) {
    out.at('octagon_foot', x, y, z, u, n);
    out.at('octagon_shaft', x, y + 0.4, z, u, n, 1, top - y - 0.4);
    for (const b of [1.5, 3.4, 5.6]) if (y + b < top - 1.2) out.at('octagon_band', x, y + b, z, u, n);
    if (y + 3.6 < top - 0.8) out.at('octagon_chain', x, y + 3.5, z, u, n);
    out.at('octagon_head', x, top, z, u, n);
    return;
  }
  out.at('pier_foot', x, y, z, u, n);
  out.at('pier_shaft', x, y + 0.32, z, u, n, 1, top - y - 1.02);
  out.at('pier_head', x, top, z, u, n);
  if (top - y > 3.4) out.at('pier_seal', x, y + 2.4, z, u, n);
  // Ice down the side that faces its source.
  if (icy) out.at('pier_fall', x, y, z, { x: icy.z, z: -icy.x }, icy, 1, top - y - 0.6);
}

/** Deals names in turn, each once before any again. */
class Deck {
  private readonly decks = new Map<string, string[]>();
  constructor(private readonly rand: () => number) {}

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
}
const fits = (part: string, width: number, room: number): boolean => {
  const b = BOUNDS[part]!;
  return Math.max(-b[0]!, b[3]!) * 2 + 0.06 < width && b[4]! + 0.1 < room;
};

/** A stretch of wall: a slab, or a bay between two. */
interface Lot {
  readonly l: Line;
  readonly r: Run;
  readonly t0: number;
  readonly t1: number;
  readonly kind: 'slab' | 'bay';
  /** How soon the ice takes it, and how it did: a fall floor to ceiling, or rime over the stone. */
  cold: number;
  ice: 'fall' | 'rime' | null;
}

/** The free stretches of `r` on `l`, but what is taken. */
function freeOf(l: Line, r: { readonly t0: number; readonly t1: number }, least: number): [number, number][] {
  const out: [number, number][] = [];
  let from = r.t0;
  const cuts = l.taken.filter(([a, b]) => b > r.t0 && a < r.t1).sort((a, b) => a[0] - b[0]);
  for (const [a, b] of [...cuts, [r.t1, r.t1] as [number, number]]) {
    if (a - from > least) out.push([from, a]);
    from = Math.max(from, b);
  }
  return out;
}

/** A free stretch in lots of about 2.2 m, every third a bay. */
function lotsOf(a: number, b: number, bays: number | null, rand: () => number): { t0: number; t1: number; kind: Lot['kind'] }[] {
  const w = b - a;
  const n = Math.max(1, Math.round(w / (bays === null ? 2.25 : (4.15 + bays) / 3)));
  const first = n === 1 ? (rand() < 0.5 ? 0 : 1) : n === 2 ? Math.floor(rand() * 2) : 1 + Math.floor(rand() * 2) * (n > 4 ? 1 : 0);
  const kinds = Array.from({ length: n }, (_, k): Lot['kind'] => (bays !== null && w / n > 1.55 && k % 3 === first % 3 ? 'bay' : 'slab'));
  const share = kinds.map((k) => (k === 'bay' ? bays! : 2 + 0.7 * (rand() - 0.5)));
  const unit = w / share.reduce((s, v) => s + v, 0);
  let t = a;
  return kinds.map((kind, k) => {
    const t0 = t;
    t += share[k]! * unit;
    return { t0, t1: t, kind };
  });
}

/** The stretches of line `l` whose wall is there but over no floor anyone stands on: over black water. Not its ways in (`ways`). */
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

const FALLS = ['fall_a', 'fall_b', 'fall_c'] as const;
/** Ice over a stone: more of it run down from its head than grown up from its foot. */
const RIMES = ['glaze_a', 'glaze_b', 'glaze_c', 'rime_a', 'glaze_a', 'glaze_c', 'rime_b', 'rime_c'] as const;
const widthOf = (part: string): number => BOUNDS[part]![3]! - BOUNDS[part]![0]!;

/** A frozen fall `width` wide and `tall` high from `y` up: its body, and over head height its head. */
function ice(out: Layer, read: Reader, low: number, l: Line, part: string, t: number, y: number, off: number, width: number, tall: number): void {
  const sx = width / widthOf(part);
  // A little over head height: a floor may lie a few cm over the one read under it.
  const neck = LEAN + 0.05;
  const headless = part === 'fall_low' || tall <= neck + 0.05;
  out.on(l, part, t, y, off, sx, headless ? tall : neck);
  if (headless) return;
  // Beside a higher floor its head keeps as close to the wall as its body.
  const beside = [-0.55, 0, 0.55].some((k) => [0.5, 1.2].some((d) => {
    const p = pointOn(l, t + k * width, off + d);
    return read.floors(p.x, p.z, low).some((f) => f.y > y + 0.1 && f.y < y + tall);
  }));
  out.on(l, part.replace('fall', 'fallhead'), t, y + neck, off, sx, tall - neck, beside ? 0.4 : 1);
}

/** Everything laid in Hall `h`. */
export function layHall(read: Reader, h: KitHall): KitPiece[] {
  const { seed, bare, keep: held, depth } = read.floor;
  const style = styleOf(h, seed);
  const out = new Layer(style.tone === 'slab' ? undefined : style.tone);
  const rand = rng(hash(h.id, seed));
  const walls = hallWalls(read, h);
  if (!walls) return out.pieces;
  const { low, top, shell, runs, pillars, lowWalls } = walls;
  const lines = style.ownRails ? shell : walls.lines;
  const { x0, z0, x1, z1 } = h.rect;
  const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const share = Math.min(0.92, ICE_SHARE[Math.min(2, Math.max(0, depth - 1))]! * style.ice);

  const openings = shell.flatMap((l) => openingsOf(read, l, low).map((o) => ({ l, o })));
  for (const { l, o } of openings) {
    l.taken.push([o.t0 - JAMB, o.t1 + JAMB]);
    doorway(out, l, o, top);
  }

  // Where its ice comes from: a spot 2.5 to 5 m in from a corner or a wall, one or two to a Hall.
  const sources: Vec2[] = [];
  const spots = [[-1, -1], [1, 1], [1, -1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dz]) => ({ x: mid.x + dx! * ((x1 - x0) / 2 - 3.4), z: mid.z + dz! * ((z1 - z0) / 2 - 3.4) }));
  const want = share > 0.4 && Math.min(x1 - x0, z1 - z0) > 17 ? 2 : 1;
  for (let k = 0, at = Math.floor(rand() * spots.length); k < spots.length && sources.length < want; k++) {
    const p = spots[(at + k * 3) % spots.length]!;
    if (walls.inside(p.x, p.z) && !read.blocked(p.x, p.z) && sources.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > 9)) sources.push(p);
  }
  if (sources.length === 0) sources.push(spots[0]!);
  const toSource = (p: Vec2): number => Math.min(...sources.map((s) => Math.hypot(s.x - p.x, s.z - p.z)));

  for (const r of pillars) {
    const p = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
    const s = sources.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b));
    const near = toSource(p) < 4 + 12 * share && share > 0.1;
    const [dx, dz] = [s.x - p.x, s.z - p.z];
    const icy = Math.abs(dx) > Math.abs(dz) ? { x: Math.sign(dx), z: 0 } : { x: 0, z: Math.sign(dz) || 1 };
    pillar(out, r, read.floorsAround(p, low, top), top, h.skin, near ? icy : null);
  }
  cornersOf(out, read, lines, low, (y) => Math.min(y + 5.2, top - BAND + 0.02), 1);

  // The walls in lots, and the share of them the ice takes.
  const lots: Lot[] = [];
  const lampsOn = new Map<Line, number[]>();
  for (const l of lines) {
    const off = l.kind === 'wall' ? 0.3 : 0;
    // A lamp hangs in the dark between two slabs.
    const lamps = held.flatMap((k) => {
      const d = (k.x - l.a.x) * l.n.x + (k.z - l.a.z) * l.n.z;
      const t = (k.x - l.a.x) * l.u.x + (k.z - l.a.z) * l.u.z;
      return d > 0.1 && d < 0.5 + off && t > 0 && t < l.len ? [t] : [];
    });
    lampsOn.set(l, lamps);
    for (const r of runs.get(l)!)
      for (const [a, b] of freeOf(l, r, 0.5))
        for (const lot of lotsOf(a, b, level(r) && r.roof - r.y0 > 2.6 ? (style.wide ? 3.4 : 2.45) : null, rand)) {
          const p = pointOn(l, (lot.t0 + lot.t1) / 2, 0.3);
          // A bay keeps what is in it as long as there is stone left to freeze.
          lots.push({ l, r, ...lot, cold: toSource(p) + 4 * rand() + (lot.kind === 'bay' ? 7 : 0), ice: null });
        }
  }
  const whole = lots.reduce((s, q) => s + q.t1 - q.t0, 0);
  let taken = 0;
  for (const q of [...lots].sort((a, b) => a.cold - b.cold)) {
    if (taken >= whole * share) break;
    q.ice = taken < whole * share * 0.45 && level(q.r) ? 'fall' : 'rime';
    taken += q.t1 - q.t0;
  }

  const deck = new Deck(rand);
  let [nth, frozen] = [Math.floor(rand() * 3), 0];
  for (const l of lines) {
    const off = l.kind === 'wall' ? 0.3 : 0;
    for (const r of runs.get(l)!) {
      out.on(l, 'plinth', r.t0, r.y0, off, r.t1 - r.t0, 1, 1, r.y1 - r.y0);
      if (r.roof < l.top - EPS) out.on(l, 'cornice_low', r.t0, r.roof, off, r.t1 - r.t0);
      for (const t of lampsOn.get(l)!) if (t > r.t0 && t < r.t1) out.on(l, 'slot', t, r.y0, off, 0.8, Math.min(LEAN, r.roof - r.y0 - 0.3));
    }
    for (const s of l.solid) if (s.top > l.top - EPS && s.t1 - s.t0 > 0.05) out.on(l, 'cornice', s.t0, l.top, off, s.t1 - s.t0);
  }
  for (const q of lots) {
    const { l, r } = q;
    const off = l.kind === 'wall' ? 0.3 : 0;
    const [t, width] = [(q.t0 + q.t1) / 2, q.t1 - q.t0];
    const long = r.t1 - r.t0;
    const slope = (r.y1 - r.y0) / long;
    const y = r.y0 + slope * (t - r.t0);
    const under = r.roof < l.top - EPS ? 0.24 : BAND;
    const room = Math.min(r.roof, l.top) - Math.max(r.y0, r.y1);
    const reach = room - under;
    const silver = (d: number) => {
      if (room > 2.2) out.on(l, 'silver', q.t0, r.y0 + slope * (q.t0 - r.t0), off + d, width, 1, 1, slope * width);
    };
    const slabs = () => {
      const sy = Math.min(1, reach / LEAN);
      out.on(l, ['slab_a', 'slab_a', 'slab_b', 'slab_c'][Math.floor(rand() * 4)]!, t, y, off, width - SLOT, sy, 1, slope * (width - SLOT));
      if (reach > LEAN + 0.15) out.on(l, 'slab_top', t, y + LEAN, off, width - SLOT, reach - LEAN, 1, slope * (width - SLOT));
      if (reach > LEAN + 0.6) out.on(l, 'ledge_top', t, y + LEAN, off, width - SLOT, 1, 1, slope * (width - SLOT));
    };
    if (q.ice === 'fall') {
      // Someone is in it, here and there; more on the lower Floors.
      const who = ['warden_a', 'warden_b', 'warden_c'][Math.floor(rand() * 3)]!;
      const full = room > LEAN + 0.9;
      const part = full ? FALLS[Math.floor(rand() * 3)]! : 'fall_low';
      if (width > widthOf(who) && fits(who, width + 0.2, reach) && frozen * 5 < depth && rand() < 0.45) {
        frozen++;
        slabs();
        out.on(l, who, t, y, off);
        if (reach - 3.3 > 0.3) out.on(l, 'icicles', t, l.top - BAND + 0.04, off, width / 1.4, Math.min(1, (reach - 3.3) / 1.2));
        continue;
      }
      if (q.kind === 'slab') silver(0.12);
      ice(out, read, low, l, part, t, y, off, width + 0.12, full ? room - 0.1 : reach);
      out.on(l, 'snow_edge', q.t0, y, off, width);
      continue;
    }
    if (q.kind === 'slab') {
      slabs();
      if (q.ice) {
        const part = RIMES[Math.floor(rand() * RIMES.length)]!;
        out.on(l, part, t, y, off, (width * 0.98) / widthOf(part), Math.min(1, reach / 3.3), 1, (slope * (width * 0.98)) / widthOf(part));
        if (reach > 4.4 && r.roof >= l.top - EPS) out.on(l, 'icicles', t, l.top - BAND + 0.04, off, width / 1.4, Math.min(1.3, (reach - 3.3) / 1.2));
        if (level(r) && rand() < 0.5) out.on(l, 'snow_edge', q.t0, y, off, width);
      } else if (width > 1.75 && reach > 2.9 && level(r) && ++nth % 3 === 0) out.on(l, style.tone === 'seal' ? 'seal_dim' : 'seal', t, y, off);
      silver(q.ice ? 0.075 : 0);
      continue;
    }
    // A bay: the bare wall between two slabs, and what the wardens left in it.
    out.on(l, 'slot', t, y, off, width - 0.02, reach);
    if (room > 2.2) out.on(l, 'silver_low', q.t0, y, off - 0.06, width);
    const stand = deck.draw('stand', style.stand, (n) => fits(n, width, reach));
    if (stand) out.on(l, stand, t, y, off);
    const over = stand ? BOUNDS[stand]![4]! : 0;
    const hang = deck.draw('hang', style.hang, (n) => fits(n, width, reach) && BOUNDS[n]![1]! > over - 0.02);
    if (hang) out.on(l, hang, t, y, hang === 'seal' ? off - 0.15 : off);
    if (q.ice && reach > 4.4) out.on(l, 'icicles', t, l.top - BAND + 0.04, off, width / 1.4, Math.min(1.3, (reach - 3.3) / 1.2));
  }
  // Over black water no one stands: the slabs go on down into it, and the falls with them.
  for (const l of lines) {
    if (l.kind === 'block') continue;
    const off = l.kind === 'wall' ? 0.3 : 0;
    for (const [t0, t1] of gapsOf(l, runs.get(l)!, openings.filter((x) => x.l === l).map((x) => x.o))) {
      if (t1 - t0 < 0.5) continue;
      const foot = h.y - 0.7;
      for (const [a, b] of freeOf(l, { t0, t1 }, 0.5))
        for (const q of lotsOf(a, b, null, rand)) {
          const [t, width] = [(q.t0 + q.t1) / 2, q.t1 - q.t0];
          const tall = l.top - BAND - foot;
          if (rand() < share * 1.1) {
            const part = FALLS[Math.floor(rand() * 3)]!;
            ice(out, read, low, l, part, t, foot, off, width + 0.1, tall + 0.4);
          } else {
            out.on(l, 'slab_top', t, foot, off, width - SLOT, tall);
            out.on(l, 'silver_low', q.t0, h.y + 0.08, off - 0.02, width);
          }
        }
    }
  }

  // Low walls and rails: iron, with chains slung along them.
  const ends: Vec2[] = [];
  for (const w of style.ownRails ? [] : lowWalls) {
    const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
    if (len < 0.2) continue;
    const u = { x: (w.b.x - w.a.x) / len, z: (w.b.z - w.a.z) / len };
    const n = { x: -u.z, z: u.x };
    out.at(w.rail ? 'coping' : 'coping_low', w.a.x, w.top, w.a.z, u, n, len);
    if (w.rail) for (let k = 0, m = Math.max(1, Math.round(len / 1.6)); k < m; k++) out.at('railchain', w.a.x + (u.x * len * k) / m, w.top, w.a.z + (u.z * len * k) / m, u, n, len / m);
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
  edges(out, read, walls, share, rand);
  if (!style.ownTreads) stairs(out, read, h, share);
  ceiling(out, read, h, style, walls, sources, share, low, rand);
  ground(out, read, h, style, low, bare, share, toSource, rand);
  return out.pieces;
}

/** A Hall's floors' edges: a black face under a pale worn lip on a ledge, iron brackets under a gallery, a broken shelf of ice round black water with a line of light under it. */
function edges(out: Layer, read: Reader, walls: HallWalls, share: number, rand: () => number): void {
  walkEdges(read, walls, {
    deadly: () => {},
    edge: ({ line, t0, t1, y0, y1, kind, down, deck }) => {
      const [rise, long] = [y1 - y0, t1 - t0];
      if (kind === 'fall') {
        const m = Math.max(1, Math.round(long / 1.3));
        for (let k = 0; k < m; k++) out.on(line, 'kerb', t0 + (long * k) / m, y0 + (rise * k) / m, 0, long / m, 1, 1, rise / m);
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
        if (y0 - down < HEADROOM + 1) return;
        for (let j = 0, m = Math.max(1, Math.round(long / 2.6)); j < m; j++) {
          const t = t0 + (long * (j + 0.5)) / m;
          out.on(line, 'deckbracket', t, y0);
          if (rand() < share * 0.8) out.on(line, 'deckice', t - Math.min(0.9, long / m / 2), y0, 0, Math.min(1.8, long / m));
        }
        return;
      }
      out.on(line, 'nosing', t0, y0, 0, long);
      const drop = y0 - down;
      if (drop < 0.3 || down <= walls.low) return;
      out.on(line, 'ledgeface', t0, down, 0, long, drop - 0.05);
      if (drop < 0.8 || long < 1.4) return;
      const m = Math.max(1, Math.round(long / 2));
      for (let j = 0; j < m; j++) {
        if (j > 0) out.on(line, 'ledgeslot', t0 + (long * j) / m, down, 0, 1, drop - 0.06);
        if (rand() < share * 0.75) out.on(line, 'ledgeice', t0 + (long * j) / m + 0.1, down, 0, (long / m - 0.2) / 1.6, drop);
      }
    },
  });
}

/** Every stair's steps edged pale, and snow in their corners where the ice has come far. */
function stairs(out: Layer, read: Reader, h: KitHall, share: number): void {
  for (const b of read.floor.brushes) {
    if (b.kind !== 'ramp' || !ownsBrush(h, b.id) || isFreeRamp(b)) continue;
    const { x0, z0, x1, z1 } = b.rect;
    const onX = b.up === 'e' || b.up === 'w';
    const wide = onX ? z1 - z0 : x1 - x0;
    const long = onX ? x1 - x0 : z1 - z0;
    const way = { e: { x: 1, z: 0 }, w: { x: -1, z: 0 }, n: { x: 0, z: 1 }, s: { x: 0, z: -1 } }[b.up];
    const foot = { x: way.x > 0 ? x0 : way.x < 0 ? x1 : (x0 + x1) / 2, z: way.z > 0 ? z0 : way.z < 0 ? z1 : (z0 + z1) / 2 };
    const side = { x: way.z, z: -way.x };
    const steps = stairCount(b.lo, b.hi, STEP_RISE);
    for (let n = 0; n < steps; n++) {
      const [d, y] = [(long * n) / steps, b.lo + ((n + 1) / steps) * (b.hi - b.lo)];
      const p = { x: foot.x + way.x * d, z: foot.z + way.z * d };
      out.at('tread', p.x, y + 0.012, p.z, side, way, wide, 1, Math.min(1, long / steps / 0.6));
      if (share > 0.3 && wide > 2) out.at('treadfrost', p.x, y + 0.016, p.z, side, way, wide, 1, long / steps);
    }
  }
}

/** The ceiling: a grid of deep square beams, open where the ice comes in, and iron lanterns on chains. */
function ceiling(out: Layer, read: Reader, h: KitHall, style: Style, walls: HallWalls, sources: readonly Vec2[], share: number, low: number, rand: () => number): void {
  const { top, inside } = walls;
  const { x0, z0, x1, z1 } = h.rect;
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  const open = (x: number, z: number) => inside(x, z) && !read.blocked(x, z);
  const over = (p: Vec2, r: number) => Math.max(highestUnder(read, { x: p.x - r, z: p.z }, { x: p.x + r, z: p.z }, low, top), highestUnder(read, { x: p.x, z: p.z - r }, { x: p.x, z: p.z + r }, low, top));
  const breaks: { p: Vec2; r: number }[] = [];
  if (style.open !== undefined) {
    const p = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    out.at('aurora', p.x, top, p.z, u, n, style.open, 1.4, style.open);
    breaks.push({ p, r: style.open * 1.3 });
  }
  if (!style.whole && share > 0.08)
    for (const p of sources) {
      let r = 1.5 + 1.1 * share;
      while (r > 0.8 && !Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6).every((a) => open(p.x + r * 1.35 * Math.cos(a), p.z + r * 1.35 * Math.sin(a)))) r -= 0.2;
      if (r <= 0.8) continue;
      const a = Math.floor(rand() * 4) * (Math.PI / 2);
      const [bu, bn] = [{ x: Math.round(Math.cos(a)), z: Math.round(Math.sin(a)) }, { x: -Math.round(Math.sin(a)), z: Math.round(Math.cos(a)) }];
      out.at(style.aurora ? 'aurora' : 'broken', p.x, top, p.z, bu, bn, r, 1.4, r);
      breaks.push({ p, r: r * 1.25 });
      const room = top - over(p, r) - HEADROOM - 0.2;
      if (room > 0.5) out.at('hanging', p.x, top - 0.1, p.z, bu, bn, r * 0.95, Math.min(3.4, room), r * 0.95);
    }
  // The beams, both ways, each broken where the ceiling is.
  const lines = (a0: number, a1: number) => {
    const m = Math.max(2, Math.round((a1 - a0) / 4.3));
    return Array.from({ length: m - 1 }, (_, k) => a0 + ((a1 - a0) * (k + 1)) / m);
  };
  const [xs, zs] = [lines(x0, x1), lines(z0, z1)];
  const beams = (along: Vec2, across: Vec2, from: number, to: number, at: (a: number) => Vec2) => {
    let start: number | null = null;
    const cells = Math.round((to - from) / 0.25);
    for (let c = 0; c <= cells; c++) {
      const a = from + ((to - from) * (c + 0.5)) / cells;
      const p = at(a);
      const ok = c < cells && open(p.x, p.z) && breaks.every((b) => Math.hypot(b.p.x - p.x, b.p.z - p.z) > b.r) && top - over(p, 0.2) > HEADROOM + 0.64;
      if (ok && start === null) start = a - 0.125;
      if (!ok && start !== null) {
        const long = a - 0.125 - start;
        if (long > 0.8) out.at('beam', at(start).x, top, at(start).z, along, across, long);
        start = null;
      }
    }
  };
  for (const z of zs) beams(u, n, x0, x1, (a) => ({ x: a, z }));
  for (const x of xs) beams(n, { x: -1, z: 0 }, z0, z1, (a) => ({ x, z: a }));
  // Lanterns under the crossings, about 9 m apart; dead ones where no one tends them.
  if (!style.lamps && !style.aurora) return;
  const hung: Vec2[] = [];
  const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  const crossings = xs.flatMap((x) => zs.map((z) => ({ x, z }))).sort((a, b) => Math.hypot(a.x - mid.x, a.z - mid.z) - Math.hypot(b.x - mid.x, b.z - mid.z));
  for (const p of crossings) {
    if (!open(p.x, p.z) || breaks.some((b) => Math.hypot(b.p.x - p.x, b.p.z - p.z) < b.r + 0.6) || walls.pillars.some((r) => inRect(r, p.x, p.z, 1)) || hung.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 8.4)) continue;
    const floor = over(p, 0.9);
    if (floor === -Infinity) continue;
    const y = Math.max(floor + HEADROOM + 0.4, Math.min(floor + 4, top - 2));
    if (y + 1.15 > top - 0.62) continue;
    hung.push(p);
    out.at('boss', p.x, top, p.z, u, n);
    out.at('lantern', p.x, y, p.z, u, n);
    out.at('chain', p.x, y + 1.1, p.z, u, n, 1, top - 0.68 - y - 1.1);
  }
}

/** What lies flat on a Hall's floor: silver, snow and dull ice. */
function ground(out: Layer, read: Reader, h: KitHall, style: Style, low: number, bare: readonly Vec2[], share: number, toSource: (p: Vec2) => number, rand: () => number): void {
  const { x0, z0, x1, z1 } = h.rect;
  const [u, n] = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  if (h.stairs) {
    const y = read.floors(h.stairs.x + h.stairs.half + 0.6, h.stairs.z, low)[0]?.y;
    if (y !== undefined) out.at('shaftrings', h.stairs.x, y, h.stairs.z, u, n, h.stairs.half, 1, h.stairs.half);
  }
  const flat = (x: number, z: number, r: number, marks: number): number | null => {
    let y: number | null = null;
    for (const q of [0, 0.5, 1])
      for (let a = 0; a < (q === 0 ? 1 : 12); a++) {
        const [px, pz] = [x + q * r * Math.cos((a * Math.PI) / 6), z + q * r * Math.sin((a * Math.PI) / 6)];
        if (read.blocked(px, pz)) return null;
        const g = read.floors(px, pz, low);
        if (!g[0] || g.length > 1 || g[0].deadly || (y !== null && Math.abs(g[0].y - y) > 0.01)) return null;
        y = g[0].y;
      }
    if (h.stairs && Math.hypot(h.stairs.x - x, h.stairs.z - z) < h.stairs.half * 1.6 + r) return null;
    return bare.some((b) => Math.hypot(b.x - x, b.z - z) < r + marks) ? null : y;
  };
  const laid: { x: number; z: number; r: number }[] = [];
  if (style.floor)
    for (const r of [4.2, 3.2, 2.4]) {
      const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
      const y = flat(x, z, r * 1.05, h.kind === 'Boss' || h.kind === 'Entrance' ? -99 : 0.3);
      if (y === null) continue;
      out.at(style.floor, x, y, z, u, n, r, 1, r);
      laid.push({ x, z, r });
      break;
    }
  const tries = Math.round(((x1 - x0) * (z1 - z0) * (0.3 + share)) / 26);
  for (let t = 0; t < tries && share > 0.08; t++) {
    const p = { x: x0 + (x1 - x0) * (0.08 + 0.84 * rand()), z: z0 + (z1 - z0) * (0.08 + 0.84 * rand()) };
    const s = 0.9 + 1.3 * rand();
    const part = rand() < 0.62 ? 'snow_patch' : 'ice_patch';
    if (toSource(p) > 5 + 14 * share || laid.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + s * 0.8)) continue;
    const y = flat(p.x, p.z, s * 1.42, 0.5 - s * 0.42);
    if (y === null) continue;
    const a = rand() * Math.PI * 2;
    out.at(part, p.x, y, p.z, { x: Math.cos(a), z: Math.sin(a) }, { x: -Math.sin(a), z: Math.cos(a) }, s, 1, s);
    laid.push({ ...p, r: s });
  }
}

/** How far apart a Passage's frames stand (m). */
const FRAME = 4.4;

/** Everything laid in Passage `p`: a black corridor under square frames, the ice down one side of it. */
export function layPassage(read: Reader, p: KitPassage): KitPiece[] {
  const out = new Layer();
  const { seed, doors, depth } = read.floor;
  const rand = rng(hash(p.id, seed));
  const { low, lines, runs } = passageWalls(read, p);
  const share = ICE_SHARE[Math.min(2, Math.max(0, depth - 1))]!;
  const icy = rand() < 0.5 ? 1 : -1;
  for (const leg of p.legs) {
    const len = Math.hypot(leg.b.x - leg.a.x, leg.b.z - leg.a.z);
    if (len < 1.2) continue;
    const u = { x: (leg.b.x - leg.a.x) / len, z: (leg.b.z - leg.a.z) / len };
    const across = { x: -u.z, z: u.x };
    const back = { x: u.z, z: -u.x };
    const n = Math.max(1, Math.round((len - 0.9) / FRAME));
    for (let k = 0; k <= n; k++) {
      const want = 0.45 + ((len - 0.9) * k) / n;
      for (const shift of k === 0 || k === n ? [0] : [0, 0.5, -0.5, 1, -1]) {
        const c = { x: leg.a.x + u.x * (want + shift), z: leg.a.z + u.z * (want + shift) };
        // Clear of a Door and the leaves it swings along the walls.
        if (doors.some((d) => Math.hypot((d.wall.a.x + d.wall.b.x) / 2 - c.x, (d.wall.a.z + d.wall.b.z) / 2 - c.z) < 2.1)) continue;
        const [a, b] = [cast(lines, c, back, 9), cast(lines, c, across, 9)];
        if (!a || !b) continue;
        if ([a, b].some((h) => !clearOf(h.line, Math.max(0, h.t - 0.34), Math.min(h.line.len, h.t + 0.34)))) continue;
        out.at('beam_low', c.x + back.x * a.dist, leg.top, c.z + back.z * a.dist, across, u, a.dist + b.dist, 1.6, 1.3);
        for (const hit of [a, b]) {
          const q = pointOn(hit.line, hit.t);
          const y = Math.max(...read.floors(q.x + hit.line.n.x * 0.2, q.z + hit.line.n.z * 0.2, low).map((f) => f.y), low);
          out.at('framepost', q.x, y, q.z, hit.line.u, hit.line.n, 1, leg.top - 0.36 - y);
          hit.line.taken.push([hit.t - 0.36, hit.t + 0.36]);
        }
        if (rand() < share && leg.top - 0.38 - 0.45 > Math.max(...read.floors(c.x, c.z, low).map((f) => f.y), low) + HEADROOM - 0.1) out.at('icicles_low', c.x + across.x * (b.dist - 0.7) * icy, leg.top - 0.36, c.z + across.z * (b.dist - 0.7) * icy, across, u, 1, 0.9);
        break;
      }
    }
  }
  // A blue flame at each turn.
  for (const c of p.corners) {
    const y = c.top - 0.66;
    const floor = Math.max(low, ...read.floors(c.x, c.z, low).map((f) => f.y));
    if (y < floor + HEADROOM + 0.12) continue;
    out.at('lantern_small', c.x, y, c.z, { x: 1, z: 0 }, { x: 0, z: 1 }, 0.9, 0.9, 0.9);
  }
  cornersOf(out, read, lines, low, (y) => y + 3.75, 0.7);
  for (const d of doors)
    for (const l of lines) {
      const m = { x: (d.wall.a.x + d.wall.b.x) / 2, z: (d.wall.a.z + d.wall.b.z) / 2 };
      const t = (m.x - l.a.x) * l.u.x + (m.z - l.a.z) * l.u.z;
      if (Math.abs((m.x - l.a.x) * l.n.x + (m.z - l.a.z) * l.n.z) < 3 && t > -1 && t < l.len + 1) l.taken.push([t - 2, t + 2]);
    }
  // Which of its walls the ice is on: those on one side of the way along it.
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
    return best.s === icy;
  };
  let nth = Math.floor(rand() * 3);
  for (const l of lines) {
    // Its whole share on the one side, so the other stays the wardens'.
    const cold = side(l) ? Math.min(0.95, share * 1.5) : Math.max(0, share * 2 - 1) * 0.6;
    for (const r of runs.get(l)!) {
      const long = r.t1 - r.t0;
      const slope = (r.y1 - r.y0) / long;
      const reach = Math.min(r.roof, l.top) - Math.max(r.y0, r.y1) - 0.24;
      out.on(l, 'plinth', r.t0, r.y0, 0, long, 0.8, 0.62, r.y1 - r.y0);
      out.on(l, 'silver_low', r.t0, r.y0, cold > 0.5 ? 0.06 : 0, long, 1, 1, r.y1 - r.y0);
      for (const [a, b] of freeOf(l, r, 0.4)) {
        const m = Math.max(1, Math.round((b - a) / 1.9));
        for (let k = 0; k < m; k++) {
          const [t, width] = [a + ((b - a) * (k + 0.5)) / m, (b - a) / m];
          const y = r.y0 + slope * (t - r.t0);
          out.on(l, 'lowslab', t, y, 0, width - 0.1, reach, 1, slope * (width - 0.1));
          if (reach < 2.7) continue;
          if (rand() < cold) {
            if (level(r) && width > 1.3 && rand() < 0.22) out.on(l, 'lowwarden', t, y, 0.04);
            else out.on(l, 'lowrime', t, y, 0, width / 2.4, Math.min(1.1, reach / 3), 1, (slope * width) / 2.4);
            if (level(r)) out.on(l, 'snow_edge', a + ((b - a) * k) / m, y, -0.12, width, 1, 0.75);
          } else if (width > 1.2 && ++nth % 3 === 0) out.on(l, 'lowseal', t, y);
        }
      }
    }
    for (const s of l.solid) if (s.top > l.top - EPS && s.t1 - s.t0 > 0.05) out.on(l, 'cornice_low', s.t0, l.top, 0, s.t1 - s.t0);
  }
  return out.pieces;
}
