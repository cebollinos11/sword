/**
 * Where a Fight Hall's guard Warband stands (docs/plans/delver-feature-audit.md, "Warbands take the ground"): by `delver.floor.posts` on the ground its Hall's
 * feature makes, in place of the centre (`placeMarkers`). Without it no pick is made and every post is the one before, byte for byte.
 */
import { apartBy, insetBy, sidePoint, type Pt } from '../geometry';
import type { Rect } from '../../../map/source';
import { DECK_POST, LAVA_KEEP } from '../dims';
import type { MarkerPoint, PostGround } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/** A post keeps this far (m) from its walls, solids, pillars, steps and any other floor's edge (the judge asks 1). */
const CLEAR = 1.5;
/** How much farther (m) than its least a post by an edge may stand from it. */
const NEAR = 1.5;
/** No post is within this (m) of a doorway, nor a hidden one within `DOOR_HIDDEN`. */
const DOOR = 6;
const DOOR_HIDDEN = 4;
/** A post behind a bridge stands at most this far (m) past it, and one in hiding from what hides it. */
const BEHIND = 3;
/** The grounds, in the order they are weighed. */
const GROUNDS: readonly PostGround[] = ['brink', 'bank', 'high', 'hidden'];

const at2 = (ax: number, az: number, bx: number, bz: number): number => (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
/** The point of `r` nearest (x, z). */
const nearest = (r: Rect, x: number, z: number): Pt => ({ x: Math.max(r.x0, Math.min(r.x1, x)), z: Math.max(r.z0, Math.min(r.z1, z)) });
const gap2 = (r: Rect, x: number, z: number): number => {
  const c = nearest(r, x, z);
  return at2(c.x, c.z, x, z);
};
const within = (r: Rect, x: number, z: number, pad = 0): boolean => x >= r.x0 + pad && x <= r.x1 - pad && z >= r.z0 + pad && z <= r.z1 - pad;

/** Whether the segment from `a` to `b` passes through the inside of `r`. */
function crosses(r: Rect, a: Pt, b: Pt): boolean {
  let [t0, t1] = [0, 1];
  for (const [from, by, lo, hi] of [[a.x, b.x - a.x, r.x0, r.x1], [a.z, b.z - a.z, r.z0, r.z1]] as const) {
    if (by === 0) {
      if (from <= lo || from >= hi) return false;
      continue;
    }
    const [p, q] = [(lo - from) / by, (hi - from) / by];
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  }
  return t0 < t1;
}

/** The doorway of Hall `h` the party most likely comes by: the Passage to the neighbour of least `depth` (as `guardFacing`), its point on the wall and its height; every doorway's point, and the highest one's height. */
function doorsOf(b: FloorBuilder, h: number): { entry: (Pt & { y: number }) | null; all: Pt[]; top: number } {
  let entry: (Pt & { y: number }) | null = null;
  let best = Infinity;
  let top = -Infinity;
  const all: Pt[] = [];
  b.passages.forEach((p, n) => {
    const own = p.a === h ? { side: p.route.sideA, line: p.route.lineA, to: p.b, y: b.heights[n]!.ya } : p.b === h ? { side: p.route.sideB, line: p.route.lineB, to: p.a, y: b.heights[n]!.yb } : null;
    if (!own) return;
    const c = sidePoint(b.halls[h]!.rect, own.side, own.line);
    all.push(c);
    top = Math.max(top, own.y);
    if (b.depth[own.to]! < best) {
      best = b.depth[own.to]!;
      entry = { x: c.x, z: c.z, y: own.y };
    }
  });
  return { entry, all, top };
}

/** Whether (x, z) may be seen from an Entrance spawn, read generously: the line lies all on floor of some Hall or Passage, whatever stands on it. The judge's `sight` rule has the last word. */
function maybeSeen(b: FloorBuilder, spawns: readonly MarkerPoint[], x: number, z: number): boolean {
  const floors = [...b.halls.map((o) => o.rect), ...b.plannedPassages.flatMap((p) => p.pieces.map((q) => q.rect))];
  return spawns.some((s) => {
    const steps = Math.ceil(Math.sqrt(at2(s.x, s.z, x, z)));
    for (let k = 1; k < steps; k++) {
      const [px, pz] = [s.x + ((x - s.x) * k) / steps, s.z + ((z - s.z) * k) / steps];
      if (!floors.some((r) => within(r, px, pz, -0.5))) return false;
    }
    return true;
  });
}

/**
 * The ground Hall `h`'s guard takes, by `posts.percent` (its Deck's middle, or a point every metre of its floors), one of the four grounds by weight among those its Hall has; null
 * when it takes none: the pick says so, or no point fits.
 *  - `brink`: beside lava or a drop, which lies behind it as seen from the entry door.
 *  - `bank`: past the lava from the entry door, at the end of a river's bridge or by a pit's far side.
 *  - `high`: over the entry door's floor: a Deck's middle, a split's upper tier at its lip, a Spiral's landing.
 *  - `hidden`: just behind a solid or a pillar that hides it from the entry door.
 * A set piece whose centre is already its ground (a Lava Bridge's island, a drawn room, an Uphill's high landing) keeps it.
 */
export function groundPost(b: FloorBuilder, h: number, spawns: readonly MarkerPoint[], keepOff: Pt | null): MarkerPoint | null {
  const t = b.t.posts;
  if (!t || b.gallery || b.pick(h, SALT.post, 100) >= t.percent) return null;
  const hall = b.halls[h]!;
  const f = b.featureOf[h];
  const lava = b.lavaOf[h];
  const g = b.galleryOf[h];
  const { entry, all, top } = doorsOf(b, h);
  if (!entry || f?.kind === 'room' || f?.kind === 'uphill' || lava?.kind === 'cross') return null;
  const door: Pt & { y: number } = entry;
  const y0 = b.hy(h);
  const found: Record<PostGround, MarkerPoint[]> = { brink: [], bank: [], high: [], hidden: [] };
  const add = (ground: PostGround, x: number, z: number, y: number) => found[ground].push({ hall: h, x, y, z, ground });

  // The Hall's floors a guard may take, each with its height and the lower floors beside it.
  const floors: { rect: Rect; y: number; drops: readonly Rect[] }[] =
    f?.kind === 'split' ? f.tiers.map((o) => ({ rect: o.rect, y: o.y, drops: f.tiers.filter((q) => q.y < o.y).map((q) => q.rect) }))
    : f?.kind === 'pit' ? f.rims.map((rect) => ({ rect, y: f.rim, drops: [f.pit] }))
    : f?.kind === 'spiral' ? []
    : [{ rect: hall.rect, y: y0, drops: [] }];
  const outline = b.hallOutline[h];
  const pools = lava?.rects ?? [];
  const hides = [...b.hallSolids[h]!, ...b.hallPillars[h]!];
  const steps = f && 'steps' in f ? f.steps.map((s) => s.rect) : [];
  const decks = g ? [g.deck, g.ramp, ...(g.wrap?.decks ?? [])] : [];
  const keep2 = LAVA_KEEP * LAVA_KEEP;
  for (const floor of floors) {
    const r = floor.rect;
    // A rim or a tier ends at another floor: only its walls and its edge keep it `CLEAR`.
    for (let x = Math.ceil(r.x0 + CLEAR); x <= r.x1 - CLEAR; x++)
      for (let z = Math.ceil(r.z0 + CLEAR); z <= r.z1 - CLEAR; z++) {
        if (outline && !insetBy(outline, x, z, CLEAR)) continue;
        if (keepOff && at2(keepOff.x, keepOff.z, x, z) < 4) continue;
        const me: Rect = { x0: x, z0: z, x1: x, z1: z };
        if (![...hides, ...steps, ...decks].every((q) => apartBy(q, me, CLEAR)) || pools.some((q) => gap2(q, x, z) < keep2)) continue;
        const near = all.reduce((least, d) => Math.min(least, at2(d.x, d.z, x, z)), Infinity);
        if (near < DOOR_HIDDEN * DOOR_HIDDEN) continue;
        const p: Pt = { x, z };
        if (hides.some((q) => gap2(q, x, z) <= BEHIND * BEHIND && crosses(q, door, p))) add('hidden', x, z, floor.y);
        if (near < DOOR * DOOR) continue;
        // The nearest edge, and whether it lies on beyond the guard from the door (`ahead` > 0) or between them.
        for (const [edges, least] of [[pools, LAVA_KEEP], [floor.drops, CLEAR]] as const) {
          const most = (least + NEAR) * (least + NEAR);
          for (const q of edges) {
            const c = nearest(q, x, z);
            const d2 = at2(c.x, c.z, x, z);
            if (d2 > most) continue;
            const ahead = (c.x - x) * (x - door.x) + (c.z - z) * (z - door.z);
            // Within 60 degrees of straight on (or back).
            if (4 * ahead * ahead < d2 * at2(x, z, door.x, door.z)) continue;
            if (ahead > 0) add('brink', x, z, floor.y);
            else if (edges === pools) {
              if (lava!.kind !== 'river' || lava!.bridges.some((o) => gap2(o, x, z) <= BEHIND * BEHIND)) add('bank', x, z, floor.y);
            } else if (floor.y > door.y + 1) add('high', x, z, floor.y);
            else if (f?.kind === 'pit') add('bank', x, z, floor.y);
            break;
          }
        }
      }
  }
  // A river's bridge end lies between two pools: the nearest pool is beside it, so it is found by its bridge.
  if (lava?.kind === 'river')
    for (const o of lava.bridges)
      for (const [x, z] of [[(o.x0 + o.x1) / 2, o.z1 + 2], [(o.x0 + o.x1) / 2, o.z0 - 2], [o.x1 + 2, (o.z0 + o.z1) / 2], [o.x0 - 2, (o.z0 + o.z1) / 2]] as const)
        if (pools.every((q) => gap2(q, x, z) >= keep2) && within(hall.rect, x, z, CLEAR) && crosses(o, door, { x, z }) && [...hides, ...decks].every((q) => apartBy(q, { x0: x, z0: z, x1: x, z1: z }, CLEAR)) && all.every((d) => at2(d.x, d.z, x, z) >= DOOR_HIDDEN * DOOR_HIDDEN))
          add('bank', x, z, y0);
  // A gallery's Deck, long enough for a Warband (as `placeMarkers`), over lava or not, unless the party comes in on it.
  if (g && !g.spiral && door.y < g.y) {
    const q = g.deck;
    if (Math.max(q.x1 - q.x0, q.z1 - q.z0) >= DECK_POST) add('high', (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, g.y);
  }
  // A Spiral's door landings over the way in, on the way to its highest doorway.
  if (f?.kind === 'spiral') for (const l of f.landings) if (Number.isInteger(l.level) && l.y > door.y + 1 && l.y <= top + 0.1) add('high', (l.rect.x0 + l.rect.x1) / 2, (l.rect.z0 + l.rect.z1) / 2, l.y);

  const has = GROUNDS.map((k) => (found[k].length > 0 ? t.weights[k] : 0));
  if (has.every((v) => v === 0)) return null;
  const spots = found[GROUNDS[b.byWeight(h, SALT.postGround, has)]!];
  const first = b.pick(h, SALT.postSpot, spots.length);
  // The picked spot, or the next one round that no spawn can see; a few tries, spread out.
  for (let k = 0; k < SPOT_TRIES; k++) {
    const s = spots[(first + k * (1 + Math.floor(spots.length / SPOT_TRIES))) % spots.length]!;
    if (!maybeSeen(b, spawns, s.x, s.z)) return s;
  }
  return null;
}
const SPOT_TRIES = 6;

/** How far (m) apart a vast hall's Warbands stand at least. */
const APART = 12;

/**
 * docs/plans/delver-big-rooms.md: the posts of vast Hall `h` (a Fight or the Stairs Hall) beyond the Warbands standing at `held`, `count` of them where it has room: each on a floor
 * height where no other of its Warbands stands while there is one (its Deck, its rim or floor, its pit), `APART` from the others, `DOOR` from every doorway and out of the spawns' sight.
 * One on the Deck, over the way in, takes it as high ground. [] for any other Hall.
 */
export function extraPosts(b: FloorBuilder, h: number, count: number, held: readonly MarkerPoint[], spawns: readonly MarkerPoint[], keepOff: Pt | null): MarkerPoint[] {
  const hall = b.halls[h]!;
  const f = b.featureOf[h];
  if (b.gallery || hall.cells.length !== 4 || (f && f.kind !== 'pit')) return [];
  const g = b.galleryOf[h];
  const lava = b.lavaOf[h];
  const { entry, all } = doorsOf(b, h);
  const y0 = b.hy(h);
  const spots: MarkerPoint[] = [];
  const free = (x: number, z: number) => all.every((d) => at2(d.x, d.z, x, z) >= DOOR * DOOR) && !(keepOff && at2(keepOff.x, keepOff.z, x, z) < 9);
  const blocks = [...b.hallSolids[h]!, ...b.hallPillars[h]!, ...(f ? f.steps.map((s) => s.rect) : []), ...(g ? [g.deck, g.ramp, ...(g.wrap?.decks ?? [])] : [])];
  const floors = f?.kind === 'pit' ? [...f.rims.map((rect) => ({ rect, y: f.rim })), { rect: f.pit, y: y0 }] : [{ rect: hall.rect, y: y0 }];
  for (const { rect: r, y } of floors)
    for (let x = Math.ceil(r.x0 + CLEAR); x <= r.x1 - CLEAR; x++)
      for (let z = Math.ceil(r.z0 + CLEAR); z <= r.z1 - CLEAR; z++) {
        const me: Rect = { x0: x, z0: z, x1: x, z1: z };
        if (!free(x, z) || (b.hallOutline[h] && !insetBy(b.hallOutline[h], x, z, CLEAR)) || !blocks.every((q) => apartBy(q, me, CLEAR))) continue;
        // A whole column's reach from lava, as the judge asks of a post that takes no ground by it.
        if ((lava?.rects ?? []).some((q) => gap2(q, x, z) < LAVA_REACH * LAVA_REACH)) continue;
        spots.push({ hall: h, x, y, z, extra: true });
      }
  if (g && !g.spiral)
    for (const q of [g.deck, ...(g.wrap?.decks ?? [])]) {
      const [x, z] = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
      if (Math.max(q.x1 - q.x0, q.z1 - q.z0) >= DECK_POST && free(x, z)) spots.push({ hall: h, x, y: g.y, z, ...(entry && g.y > entry.y + 1 ? { ground: 'high' as const } : {}), extra: true });
    }
  const out: MarkerPoint[] = [];
  for (let n = 0; n < count; n++) {
    const taken = [...held, ...out];
    const open = spots.filter((s) => taken.every((o) => at2(o.x, o.z, s.x, s.z) >= APART * APART));
    const heights = [...new Set(open.map((s) => s.y))].sort((a, c) => a - c);
    const fresh = heights.filter((y) => !taken.some((o) => o.y === y));
    const from = fresh.length > 0 ? fresh : heights;
    if (from.length === 0) break;
    const y = from[b.pick(4 * h + n, SALT.extraFloor, from.length)]!;
    const there = open.filter((s) => s.y === y);
    const start = b.pick(4 * h + n, SALT.extraSpot, there.length);
    const step = 1 + Math.floor(there.length / SPOT_TRIES);
    const spot = Array.from({ length: SPOT_TRIES }, (_, k) => there[(start + k * step) % there.length]!).find((s) => !maybeSeen(b, spawns, s.x, s.z));
    if (spot) out.push(spot);
  }
  return out;
}
const LAVA_REACH = 6;
