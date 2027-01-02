/**
 * `planFloor`'s last steps (docs/plans/delver.md, Stage 1): 9, the markers (spawns, the Stairs, fires, pedestals, posts and the Boss), and the Halls as
 * the plan gives them.
 */
import * as DMath from '../../../detMath';
import { CACHE_GAP, CAGE_EXIT, DAIS_DEPTH, LAVA_KEEP, DECK_POST, GALLERY_STOREY, HALL_STOREY, LEVEL_RISE, PEDESTAL_GAP, SPAWN_OFFSET, STAIRS_HALF } from '../dims';
import { floorRects, insetBy } from '../geometry';
import type { Rect } from '../../../map/source';
import { mirrorMarker } from './mirrors';
import type { DelverHall, DelverHallKind, DelverMarkers, DelverPatrol, DelverPrisoner, MarkerPoint } from '../plan';
import type { FloorBuilder, WorkHall } from './builder';
import { extraPosts, groundPost } from './posts';
import { SALT } from './salt';

/** 9. Markers. */
export function placeMarkers(b: FloorBuilder, patrols: readonly DelverPatrol[]): DelverMarkers {
  const { halls, entrance, stairs, kind, galleryOf, featureOf, cageOf, bossHall, cache, lavaOf, hy } = b;
  const at = (h: number, dx = 0): MarkerPoint => ({ hall: h, x: halls[h]!.cx + dx, y: hy(h), z: halls[h]!.cz });
  // A Fight Hall whose gallery's Deck is long enough has its post on the Deck: at its centre along the wall and across it (2 m in from the wall). A spiral gallery's
  // Deck (free Brushes, Stage 8) is 3 m deep, too shallow for a column of Soldiers, whose outer files stood on its wall's line and its open edge (found in the second
  // session of Stage 8): its post is the Hall's centre.
  const postOf = (h: number): MarkerPoint => {
    const g = galleryOf[h];
    // docs/plans/delver-heights.md: beside lava a Warband guards the Hall's centre; on the Deck it would stand over the edge.
    if (!g || g.spiral || lavaOf[h]) return at(h);
    const alongX = g.side === 'n' || g.side === 's';
    if ((alongX ? g.deck.x1 - g.deck.x0 : g.deck.z1 - g.deck.z0) < DECK_POST) return at(h);
    const r = halls[h]!.rect;
    const mid = alongX ? (g.deck.x0 + g.deck.x1) / 2 : (g.deck.z0 + g.deck.z1) / 2;
    const inset = (alongX ? g.deck.z1 - g.deck.z0 : g.deck.x1 - g.deck.x0) / 2;
    const x = alongX ? mid : g.side === 'e' ? r.x1 - inset : r.x0 + inset;
    const z = alongX ? (g.side === 'n' ? r.z1 - inset : r.z0 + inset) : mid;
    return { hall: h, x, y: g.y, z };
  };
  const ent = halls[entrance]!;
  const spawns: MarkerPoint[] = [
    { hall: entrance, x: ent.cx - SPAWN_OFFSET, y: hy(entrance), z: ent.cz - SPAWN_OFFSET },
    { hall: entrance, x: ent.cx + SPAWN_OFFSET, y: hy(entrance), z: ent.cz - SPAWN_OFFSET },
    { hall: entrance, x: ent.cx - SPAWN_OFFSET, y: hy(entrance), z: ent.cz + SPAWN_OFFSET },
    { hall: entrance, x: ent.cx + SPAWN_OFFSET, y: hy(entrance), z: ent.cz + SPAWN_OFFSET },
  ];
  const st = halls[stairs]!;
  /** A dais Hall's throne or altar point: `along` on its wall's line (even metre), `DAIS_DEPTH / 2` in from the wall, at the dais's `y`. */
  const onDais = (h: number, dm = 0): MarkerPoint | null => {
    const f = featureOf[h];
    if (f?.kind !== 'dais') return null;
    const r = halls[h]!.rect;
    const m = ((f.side === 'n' || f.side === 's' ? f.rect.x0 + f.rect.x1 : f.rect.z0 + f.rect.z1) / 2) + dm;
    return f.side === 'n' ? { hall: h, x: m, y: f.y, z: r.z1 - DAIS_DEPTH / 2 }
      : f.side === 's' ? { hall: h, x: m, y: f.y, z: r.z0 + DAIS_DEPTH / 2 }
      : f.side === 'e' ? { hall: h, x: r.x1 - DAIS_DEPTH / 2, y: f.y, z: m }
      : { hall: h, x: r.x0 + DAIS_DEPTH / 2, y: f.y, z: m };
  };
  const hallsOfKind = (k: DelverHallKind) => halls.flatMap((_, h) => (kind[h] === k ? [h] : []));
  // The Prisoner Hall's cage (docs/plans/prisoner.md): its exit CAGE_EXIT m in front of its door's middle, its guard's post at the Hall's centre.
  const prisoners = hallsOfKind('Prisoner').map((h): DelverPrisoner => {
    const { cage, wall } = cageOf[h]!;
    const mx = (cage.x0 + cage.x1) / 2;
    const mz = (cage.z0 + cage.z1) / 2;
    const exit = wall === 'n' ? { x: mx, z: cage.z0 - CAGE_EXIT } : wall === 's' ? { x: mx, z: cage.z1 + CAGE_EXIT } : wall === 'e' ? { x: cage.x0 - CAGE_EXIT, z: mz } : { x: cage.x1 + CAGE_EXIT, z: mz };
    return { hall: h, cage, wall, exit: { hall: h, x: exit.x, y: hy(h), z: exit.z }, post: at(h) };
  });
  const mirror = hallsOfKind('Mirror').map((h) => mirrorMarker(h, b.frameOf[h]!, hy(h)))[0];
  const crate = (h: number) => (cache[h] ? cacheSpot(b, h) : null);
  // docs/plans/delver-big-rooms.md: a vast Fight Hall in line with the Entrance has its Warband where no spawn sees it.
  const unseen = (h: number): MarkerPoint | null => {
    const found = b.isInLine[h] ? extraPosts(b, h, 1, [], spawns, crate(h))[0] : undefined;
    if (!found) return null;
    const { extra: _, ...own } = found;
    return own;
  };
  const posts = hallsOfKind('Fight').map((h) => groundPost(b, h, spawns, crate(h)) ?? unseen(h) ?? postOf(h));
  const per = b.t.great.vast?.posts;
  const more = per ? per[Math.min(b.tier, per.length) - 1]! : 0;
  // Its extra posts, and the Stairs Hall's beside its guard, after every Hall's own.
  const extras = more === 0 ? [] : [...posts, ...hallsOfKind('Stairs').map((h) => at(h))].flatMap((p) => extraPosts(b, p.hall, more, [p], spawns, crate(p.hall)));
  return {
    spawns,
    stairs: { hall: stairs, zone: { x0: st.cx - STAIRS_HALF, z0: st.cz - STAIRS_HALF, x1: st.cx + STAIRS_HALF, z1: st.cz + STAIRS_HALF }, y: hy(stairs) },
    fires: hallsOfKind('Rest').map((h) => at(h)),
    pedestals: hallsOfKind('Treasure').flatMap((h) => (onDais(h) ? [onDais(h, -PEDESTAL_GAP)!, onDais(h)!, onDais(h, PEDESTAL_GAP)!] : [at(h, -PEDESTAL_GAP), at(h), at(h, PEDESTAL_GAP)])),
    posts: [...posts, ...extras],
    patrols,
    ...(bossHall ? { boss: onDais(stairs) ?? at(stairs) } : {}),
    ...(prisoners.length > 0 ? { prisoners } : {}),
    ...(mirror ? { mirror } : {}),
    ...(cache.some(Boolean) ? { caches: halls.flatMap((_, h) => (cache[h] ? [cacheSpot(b, h)] : [])) } : {}),
  };
}

/** How far (m) a cache's spot keeps from a wall, a solid, a pillar, a step, a dais or a gallery's Deck and Ramp; and from cover, which is a line. */
const CACHE_CLEAR = 1;
const CACHE_COVER = 1.5;
/** How far (m) a cache keeps inside an Uphill Room's high landing: the judge's 2 m from its ledge. */
const UPHILL_LEDGE = 2;

/**
 * docs/plans/delver.md, "Dead ends": where Hall h's cache stands. The first of the points `CACHE_GAP` m east, west, north and south of the Hall's centre that stands on
 * its floor at its height, `CACHE_CLEAR` m clear of its walls, solids, pillars, steps, dais and gallery and `LAVA_KEEP` of its lava (on a split, on its main tier; in a pit,
 * on its floor; in an Uphill Room, on its high landing); else (and in a Spiral Stair, a Lava Bridge, a drawn room or a Hall whose gallery winds round it) the centre itself, which every Hall keeps walkable. Off the centre, so a
 * Fight Hall's Warband stands beside its crate, not on it.
 */
function cacheSpot(b: FloorBuilder, h: number): MarkerPoint {
  const { halls, featureOf, galleryOf, lavaOf, hallSolids, hallOutline, hallPillars, hallCover, hy } = b;
  const hall = halls[h]!;
  const centre: MarkerPoint = { hall: h, x: hall.cx, y: hy(h), z: hall.cz };
  const f = featureOf[h];
  const g = galleryOf[h];
  if (f?.kind === 'spiral' || f?.kind === 'room' || lavaOf[h]?.kind === 'cross' || g?.spiral || g?.ring) return centre;
  const near = (r: Rect, x: number, z: number, d: number) => x > r.x0 - d && x < r.x1 + d && z > r.z0 - d && z < r.z1 + d;
  const inside = (r: Rect, x: number, z: number, d: number) => x >= r.x0 + d && x <= r.x1 - d && z >= r.z0 + d && z <= r.z1 - d;
  const segGap = (a: { x: number; z: number }, q: { x: number; z: number }, x: number, z: number): number => {
    const dx = q.x - a.x;
    const dz = q.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    return DMath.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
  };
  const blocked: Rect[] = [...hallSolids[h]!, ...hallPillars[h]!];
  if (f && 'steps' in f) blocked.push(...f.steps.map((st) => st.rect));
  if (f?.kind === 'dais') blocked.push(f.rect);
  if (g) blocked.push(g.deck, g.ramp, ...(g.wrap?.decks ?? []));
  const lava = lavaOf[h]?.rects ?? [];
  const fits = (x: number, z: number): boolean => {
    if (!floorRects(hall.rect, hallSolids[h]!).some((r) => inside(r, x, z, CACHE_CLEAR))) return false;
    if (hallOutline[h] && !insetBy(hallOutline[h], x, z, CACHE_CLEAR)) return false;
    // An Uphill Room's: on its high landing (where its centre is), 2 m from its ledge, as the judge keeps every marker.
    if (f?.kind === 'uphill' && !inside(f.high, x, z, UPHILL_LEDGE)) return false;
    if (f?.kind === 'split' && !f.tiers.some((tier) => tier.y === centre.y && inside(tier.rect, x, z, CACHE_CLEAR))) return false;
    if (f?.kind === 'pit' && (!inside(f.pit, x, z, CACHE_CLEAR) || (f.round && DMath.hypot(x - (f.pit.x0 + f.pit.x1) / 2, z - (f.pit.z0 + f.pit.z1) / 2) > Math.min(f.pit.x1 - f.pit.x0, f.pit.z1 - f.pit.z0) / 2 - 2 * CACHE_CLEAR))) return false;
    if (blocked.some((r) => near(r, x, z, CACHE_CLEAR))) return false;
    if (lava.some((r) => near(r, x, z, LAVA_KEEP))) return false;
    return !(hallCover[h] ?? []).some((c) => segGap(c.a, c.b, x, z) < CACHE_COVER);
  };
  for (const [dx, dz] of [[CACHE_GAP, 0], [-CACHE_GAP, 0], [0, CACHE_GAP], [0, -CACHE_GAP]] as const) {
    if (fits(hall.cx + dx, hall.cz + dz)) return { ...centre, x: hall.cx + dx, z: hall.cz + dz };
  }
  return centre;
}

/** docs/plans/delver-heights.md: a Hall's ceiling may stand up to `CEILING_STEPS` levels over its least, one for every 1.5 m its shorter half is over `CEILING_FROM` (m), and one more in a great hall. */
const CEILING_FROM = 6;
const CEILING_STEPS = 5;

/** The Halls as the plan gives them: each with its doors, kind, depth, level, roof, shape, pillars and what it holds. */
export function finishHalls(b: FloorBuilder): DelverHall[] {
  const { halls, doors, kind, depth, level, galleryOf, featureOf, lavaOf, hallShape, hallSolids, hallOutline, hallPillars, hallLayout, hallPillarShape, hallCover, hy } = b;
  // docs/plans/delver-heights.md: how much higher (m) than its least a Hall's ceiling is: a wider Hall may have a higher one, a great hall the highest. A drawn room keeps its own.
  const raise = (h: WorkHall, k: number): number => {
    const c = b.t.heights;
    if (!c || featureOf[k]?.kind === 'room' || b.pick(k, SALT.ceiling, 100) >= c.ceilingPercent) return 0;
    const short = Math.min(h.rect.x1 - h.rect.x0, h.rect.z1 - h.rect.z0) / 2;
    const most = Math.min(CEILING_STEPS, Math.max(0, Math.floor((short - CEILING_FROM) / 1.5))) + (h.great ? 1 : 0);
    return most === 0 ? 0 : LEVEL_RISE * (1 + b.pick(k, SALT.ceilingHigh, most));
  };
  return halls.map((h, k): DelverHall => {
    const d = doors[k]!;
    const ordered: Record<string, number> = {};
    for (const side of ['n', 'e', 's', 'w'] as const) if (d[side] !== undefined) ordered[side] = d[side];
    const gallery = galleryOf[k];
    const feature = featureOf[k];
    const lava = lavaOf[k];
    return {
      id: `hall${k}`, i: h.i, j: h.j, cells: h.cells, great: h.great, cx: h.cx, cz: h.cz, rect: h.rect, shape: hallShape[k]!, rects: floorRects(h.rect, hallSolids[k]!), ...(hallOutline[k] ? { outline: hallOutline[k] } : {}),
      solids: hallSolids[k]!, pillars: hallPillars[k]!, ...(hallLayout[k] ? { layout: hallLayout[k] } : {}), ...(hallPillarShape[k] ? { pillarShape: hallPillarShape[k] } : {}), ...(hallCover[k] ? { cover: hallCover[k] } : {}), doors: ordered, kind: kind[k]!, depth: depth[k]!,
      level: level[k]!, y: hy(k), top: hy(k) + raise(h, k) + (gallery ? GALLERY_STOREY + (feature?.kind === 'pit' ? feature.depth : 0) : feature?.kind === 'pit' ? feature.depth + HALL_STOREY : feature?.kind === 'spiral' ? 3 * LEVEL_RISE + HALL_STOREY : feature?.kind === 'room' ? feature.top : HALL_STOREY), ...(gallery ? { gallery } : {}),
      ...(feature ? { feature } : {}),
      ...(lava ? { lava } : {}),
    };
  });
}
