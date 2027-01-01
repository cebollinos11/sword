/**
 * `planFloor`'s skeleton (docs/plans/delver-variety.md, part 3): how a Floor's Halls lie to each other. Three parts, each off (and no pick made) without its tuning
 * (`delver.floor.skeleton`):
 *  - the **growth** a Floor's tree follows (`growthOf`, read by `placeHalls`): a warren (any Hall, as before), a spine with branches, or a hub with wings;
 *  - **suites** and **side rooms** (`drawTogether`): neighbour Halls grown toward each other, and dead ends made small and moved up to their neighbour, so that only an
 *    archway of `minPassage` is left between them;
 *  - **wide Passages** (`widenPassages`): a straight Passage as wide as both its Halls have room for.
 * An archway is an ordinary Passage: the maps, the Reveal, the judge and the Warbands read it as any other.
 */
import type { Rect } from '../../../map/source';
import { DOOR_LANE, DOOR_SIDE, LAVA_LANE } from '../dims';
import { apartBy, flatOf, rectCorners } from '../geometry';
import { offDots, SIDES } from '../lattice';
import type { DelverPassage } from '../plan';
import { clearOfAll } from './angles';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';
import { roomClear } from './setPieces';

export type Growth = 'warren' | 'spine' | 'hub';
const GROWTHS: readonly Growth[] = ['warren', 'spine', 'hub'];

/** The growth this Floor's tree follows, by weight; the Set Piece Gallery and a Floor with no `skeleton` are warrens. */
export function growthOf(b: FloorBuilder): Growth {
  const s = b.t.skeleton;
  if (!s || b.gallery) return 'warren';
  return GROWTHS[b.byWeight(0, SALT.growth, GROWTHS.map((g) => s.growth[g]))]!;
}

/** The Passages Hall `h` has. */
const heldOf = (b: FloorBuilder, h: number): number => b.halls[h]!.slots.filter((sl) => sl.p !== -1).length;

/** Hall `h`'s rect set to `rect` when every Passage still fits it (`roomClear`); whether it was. */
function take(b: FloorBuilder, h: number, rect: Rect): boolean {
  if (!roomClear(b, h, rect)) return false;
  b.halls[h]!.rect = rect;
  return true;
}

/**
 * 3b0. Suites, then side rooms, once the tree stands and a Prisoner Hall's leaves are kept (they are left alone), before any feature is picked. Neither on a Boss Floor
 * whose Boss Hall may still be grown (`grows`), nor in the Set Piece Gallery.
 *
 * A suite is a straight tree Passage between neighbour cells, picked by `suitePercent`: both its Halls grow along it to the most their gaps allow, each about its own
 * centre, so every doorway stays at a side's centre. A side room is a dead end that is no great hall, picked by `sideRooms.percent`: it takes its size from
 * `sideRooms.half` and moves along its one Passage until `minPassage` is left. No loop joins it (`b.side`), so nothing needs its lattice point.
 */
export function drawTogether(b: FloorBuilder): void {
  const { t, halls, passages, X, Z, cols, limX, limZ, pick, prisonerRes } = b;
  b.side = halls.map(() => false);
  const s = t.skeleton;
  if (!s || b.gallery || b.grows) return;
  const boss = b.startGreat ? 0 : -1;
  passages.forEach((p, n) => {
    if (p.far || p.route.corners.length > 0 || pick(n, SALT.suite, 100) >= s.suitePercent) return;
    if ([p.a, p.b].some((h) => halls[h]!.great || prisonerRes[h] || h === boss)) return;
    const alongX = p.route.sideA === 'e' || p.route.sideA === 'w';
    for (const h of [p.a, p.b]) {
      const { rect: r, cells } = halls[h]!;
      const c = cells[0]!;
      const [centre, most, now] = alongX ? [X[c % cols]!, limX(c), (r.x1 - r.x0) / 2] : [Z[Math.floor(c / cols)]!, limZ(c), (r.z1 - r.z0) / 2];
      const half = offDots(Math.min(most, t.halfSize[1]), centre, now, most);
      if (half > now) take(b, h, alongX ? { ...r, x0: centre - half, x1: centre + half } : { ...r, z0: centre - half, z1: centre + half });
    }
  });
  const [lo, hi] = s.sideRooms.half;
  halls.forEach((hall, h) => {
    if (hall.great || prisonerRes[h] || h === boss || heldOf(b, h) !== 1 || pick(h, SALT.side, 100) >= s.sideRooms.percent) return;
    const slot = hall.slots.find((sl) => sl.p !== -1)!;
    const p = passages[slot.p]!;
    const other = p.a === h ? p.b : p.a;
    // Two Halls alone (each the other's only neighbour) keep one of them on the lattice.
    if (p.route.corners.length > 0 || b.side[other]) return;
    const o = halls[other]!.rect;
    const along = lo + pick(h, SALT.sideAlong, hi - lo + 1);
    const across = offDots(lo + pick(h, SALT.sideAcross, hi - lo + 1), slot.line, lo, hi + 1);
    // Its near wall stands `minPassage` (even, or a metre more) off the neighbour's, which is on an odd metre, so both its walls along the Passage are on odd ones.
    const gap = t.minPassage + (t.minPassage % 2);
    const [low, high] = [slot.line - across, slot.line + across];
    const rect: Rect =
      slot.d === 0 ? { x0: low, x1: high, z0: o.z0 - gap - 2 * along, z1: o.z0 - gap }
      : slot.d === 2 ? { x0: low, x1: high, z0: o.z1 + gap, z1: o.z1 + gap + 2 * along }
      : slot.d === 1 ? { z0: low, z1: high, x0: o.x0 - gap - 2 * along, x1: o.x0 - gap }
      : { z0: low, z1: high, x0: o.x1 + gap, x1: o.x1 + gap + 2 * along };
    if (halls.some((q, k) => k !== h && !apartBy(rect, q.rect, k === other ? gap : t.minPassage)) || !take(b, h, rect)) return;
    b.side[h] = true;
    hall.cx = (rect.x0 + rect.x1) / 2;
    hall.cz = (rect.z0 + rect.z1) / 2;
  });
}

/** Rect `r`'s strip `deep` m in from side `d`, from `a` to `z` along it. */
const strip = (r: Rect, d: number, a: number, z: number, deep: number): Rect =>
  d === 0 ? { x0: a, x1: z, z0: r.z1 - deep, z1: r.z1 } : d === 2 ? { x0: a, x1: z, z0: r.z0, z1: r.z0 + deep } : d === 1 ? { z0: a, z1: z, x0: r.x1 - deep, x1: r.x1 } : { z0: a, z1: z, x0: r.x0, x1: r.x0 + deep };

/**
 * Whether Hall `h` can take a doorway `w` m wide on side `d`, centred on `line`: `DOOR_SIDE` of straight wall each side of it, and its lane clear of whatever the Hall holds
 * (as every step keeps a doorway of the plain width clear). Never on a gallery's wall, nor in a drawn room, a Spiral, an Uphill or a cavern, whose doorways are cut to fit.
 */
function takesDoor(b: FloorBuilder, h: number, d: number, line: number, w: number): boolean {
  const { halls, isGalWall, hallShape, hallOutline, hallSolids, hallPillars, featureOf, galleryOf, lavaOf } = b;
  const r = halls[h]!.rect;
  const f = featureOf[h];
  if (isGalWall(h, d) || hallShape[h] === 'cavern' || f?.kind === 'room' || f?.kind === 'spiral' || f?.kind === 'uphill') return false;
  const [lo, hi] = [line - w / 2 - DOOR_SIDE, line + w / 2 + DOOR_SIDE];
  const [from, to] = hallOutline[h] ? flatOf(hallOutline[h], SIDES[d]!) ?? [0, 0] : d % 2 === 0 ? [r.x0, r.x1] : [r.z0, r.z1];
  if (lo < from || hi > to) return false;
  const lane = strip(r, d, lo, hi, DOOR_LANE);
  // Through a river's bank wall, one bridge holds the whole doorway, with 0.5 m each side (the judge's `lava` rule).
  const lava = lavaOf[h];
  if (lava?.kind === 'river' && lava.walls[0] === SIDES[d]) {
    const holds = (q: Rect, k: number): boolean => {
      const [a, z] = d % 2 === 0 ? [q.x0, q.x1] : [q.z0, q.z1];
      const slant = Math.abs(lava.slants?.[k] ?? 0);
      return a + slant <= line - w / 2 - 0.5 && z - slant >= line + w / 2 + 0.5;
    };
    if (!lava.bridges.some(holds)) return false;
  }
  const g = galleryOf[h];
  const held: Rect[] = [...hallSolids[h]!, ...hallPillars[h]!];
  if (g) held.push(g.deck, g.ramp, ...(g.wrap?.decks ?? []));
  if (f && 'steps' in f) held.push(...f.steps.map((st) => st.rect));
  if (f?.kind === 'dais') held.push(f.rect);
  if (f?.kind === 'pit' && f.round) held.push(f.pit);
  if (f?.kind === 'split') held.push(...(f.landings ?? []).map((l) => l.rect));
  // A split's lane lies on one tier.
  if (f?.kind === 'split') held.push(...f.tiers.filter((tier) => apartBy(tier.rect, strip(r, d, line, line, 0), 0) && !within(tier.rect, line, d, r)).map((tier) => tier.rect));
  return held.every((q) => apartBy(q, lane, 0)) && (lavaOf[h]?.rects ?? []).every((q) => apartBy(q, lane, LAVA_LANE));
}

/** Whether the doorway line `line` on side `d` of rect `r` meets rect `q`. */
const within = (q: Rect, line: number, d: number, r: Rect): boolean =>
  d % 2 === 0 ? line > q.x0 && line < q.x1 && (d === 0 ? q.z1 === r.z1 : q.z0 === r.z0) : line > q.z0 && line < q.z1 && (d === 1 ? q.x1 === r.x1 : q.x0 === r.x0);

/**
 * 7f''. Wide Passages, last, when everything a Hall holds is known: each straight Passage, by `archPercent` when it is an archway (at most `ARCH_LONG` long) and by `widePercent`
 * when it is longer, takes the widest of `widths` up to a picked one that both its Halls have room for (`takesDoor`) and that keeps `PASSAGE_CLEAR` from every other Hall and
 * Passage. A sloped one too: a flight as wide as the opening. One with no room keeps the plain width.
 */
export const ARCH_LONG = 6;
export function widenPassages(b: FloorBuilder): void {
  const s = b.t.skeleton;
  if (!s || b.gallery) return;
  b.plannedPassages.forEach((p, n) => {
    if (p.shape !== 'straight' || b.kind[p.a] === 'Mirror' || b.kind[p.b] === 'Mirror') return;
    const q = p.pieces[0]!;
    const alongX = q.axis === 'x';
    const long = alongX ? q.rect.x1 - q.rect.x0 : q.rect.z1 - q.rect.z0;
    const line = alongX ? (q.rect.z0 + q.rect.z1) / 2 : (q.rect.x0 + q.rect.x1) / 2;
    const arch = long <= ARCH_LONG;
    if (b.pick(n, SALT.wide, 100) >= (arch ? s.archPercent : s.widePercent)) return;
    const widths = arch ? s.widths : s.widths.slice(0, 1);
    // The better of two picks, so an archway leans wide.
    for (let k = Math.max(b.pick(n, SALT.width, widths.length), b.pick(n, SALT.widthAgain, widths.length)); k >= 0; k--) {
      const w = widths[k]!;
      const rect: Rect = alongX ? { ...q.rect, z0: line - w / 2, z1: line + w / 2 } : { ...q.rect, x0: line - w / 2, x1: line + w / 2 };
      if (!takesDoor(b, p.a, SIDES.indexOf(p.sideA), line, w) || !takesDoor(b, p.b, SIDES.indexOf(p.sideB), line, w) || !clearOfAll(b, n, rectCorners(rect), [p.a, p.b])) continue;
      b.plannedPassages[n] = { ...p, rect, pieces: [{ ...q, rect }] } satisfies DelverPassage;
      // A doorway its Hall lists is cut by the Hall, to the same width; any other the Passage cuts itself.
      for (const [h, side] of [[p.a, p.sideA], [p.b, p.sideB]] as const) if (b.doors[h]![side] !== undefined) b.doors[h]![side] = w;
      return;
    }
  });
}
