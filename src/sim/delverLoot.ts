/**
 * A Delver Run's loot (docs/plans/delver.md, Stage 4): what a wiped Warband drops where its last Soldier fell, and the pedestals a Treasure Hall holds
 * from the Floor's start. What each item is, is a pure pick of (Run seed, Floor, source, index, k) (`lootSlot`, then `pickItemAt`), so every
 * peer agrees with nothing sent; where it lies is a pure function of the Floor's plan and the fall point (`dropSpots`). The loot is shared: one copy,
 * seen by every Player, which any Player may take (the first to stand on it); the AI allies take none. Everything here is pure; the Run's step lays the results in its pickups.
 */
import { clamp } from '../math';
import { carriedGrade, type ArenaGeometry, type LevelsTuning, type TuningData } from '../tuning';
import type { CrowdState } from './crowd';
import { surfaceHeight } from './ground';
import { LAVA_KEEP, lavaDry, type FloorPlan, type PassagePiece } from './delver/plan';
import { insetBy, onPiece, pullIn } from './delver/geometry';
import { floorNear } from './levels';
import { floorTroops, tierOf } from './delver/troops';
import { presentPlayers } from './party';
import type { Dropped } from './inventory';
import type { MatchConfig } from './match';
import { ownWeaponAt, pickItemAt, type LootSource, type Pickup, type PickupAt, type Wielded } from './pickups';
import type { Vec2 } from './state';
import { BOSS, ELITE } from './warband';

/** The most items of one source's set (`lootSlot`'s k is below it). */
const MAX_SET = 16;
/**
 * The stride of `lootSlot`'s index: the slots were once per Player (4 of them), and the shared set keeps Player 0's, so a solo Run's loot is the
 * same as it was.
 */
const INDEX_STRIDE = 4 * MAX_SET;

/**
 * The pick slot of item `k` of one source's set: `source` 0 is a Warband's drop (`index` the Warband q), 1 a Treasure Hall's pedestal
 * (`index` the Hall's ordinal). Injective over its range, so no two items share a pick. Throws on a `k` out of range.
 */
export function lootSlot(source: 0 | 1, index: number, k: number): number {
  if (!Number.isInteger(k) || k < 0 || k >= MAX_SET) throw new RangeError(`k must be a whole number from 0 to ${MAX_SET - 1}, got ${k}`);
  return (index * INDEX_STRIDE + k) * 2 + source;
}

/**
 * What Warband q drops (for the whole party) when it is wiped: the Relic it carried first (an elite template's first, or the Boss Troop's first, when it has
 * one: its Boss Variant's), then `dungeon.loot.drops` of its rank (`Fight`, `Elite`, `Boss`) picked by `pickItemAt` (each at its rank's Grade roll), each avoiding the items so far; the first of them may be the Weapon a rare Soldier of it, or its Boss, fought with (`ownWeaponAt`). The carried Relic drops at its tier's Grade (`carriedGrade`; a Boss's one step higher). `tuning` is the
 * Floor's own (`arenaTuning`), so the tier's templates are `tuning.delver.warbands[tierOf - 1]`. Pure.
 */
export function warbandLoot(tuning: TuningData, crowd: CrowdState, q: number, seed: number, floor: number): Dropped[] {
  const warbands = crowd.warbands!;
  const rank = warbands.rank[q]!;
  const tierNo = tierOf(tuning.delver, floor);
  const tier = tuning.delver.warbands[tierNo - 1]!;
  const carried = rank === BOSS ? (tier.boss && tuning.delver.troops[tier.boss.prefab]?.variants[tier.boss.variant]?.relics[0]) : rank === ELITE ? tier.elite?.[warbands.encounter[q]!]?.relics[0] : undefined;
  // A giant (docs/plans/delver-giants.md) drops as an elite Warband does, but it carries no Relic.
  const elite = rank === ELITE || crowd.squad.some((s, i) => s === q && floorTroops(tuning.delver).troops[crowd.troop[i]!]!.giant);
  const { drops, grade } = tuning.dungeon.loot;
  const items: Dropped[] = carried === undefined ? [] : [{ kind: 'relic', item: { name: carried, grade: carriedGrade(grade, tierNo, rank === BOSS) } }];
  const source = { tier: tierNo, rank: rank === BOSS ? 'Boss' : elite ? 'Elite' : 'Fight' } as const;
  const count = rank === BOSS ? drops.Boss : elite ? drops.Elite : drops.Fight;
  const wielded = count > 0 ? prizedWeapons(tuning, crowd, q) : [];
  for (let k = 0; k < count; k++) {
    const slot = lootSlot(0, q, k);
    items.push((k === 0 && ownWeaponAt(tuning, seed, floor, slot, wielded, source)) || pickItemAt(tuning, seed, floor, slot, items, source));
  }
  return items;
}

/** The Weapons worth dropping of Warband q's Soldiers, fallen or not, in the Crowd's order: its Boss's (or giant's) alone if it has one, else each rare Soldier's (none of an unarmed one's). One with a Special only a giant has drops as its kind's other Soldiers bear it. */
function prizedWeapons(tuning: TuningData, crowd: CrowdState, q: number): Wielded[] {
  const { troops } = floorTroops(tuning.delver);
  const own = crowd.squad.flatMap((s, i) => (s === q ? [troops[crowd.troop[i]!]!] : []));
  const boss = own.find((t) => t.boss || t.giant);
  const prized = boss ? [boss] : own.filter((t) => tuning.delver.troops[t.prefab!]!.rarity === 'rare');
  return prized.flatMap((t) => {
    if (t.unarmed) return [];
    const special = t.special && tuning.specials.specials[t.special]!.giantOnly ? tuning.delver.troops[t.prefab!]!.variants.find((v) => !v.giant)?.special : t.special;
    return [{ weapon: t.weapon, ...(special ? { special } : {}) }];
  });
}

/** How far (m) inside a Hall's or Passage's walls a drop lies. */
export const DROP_MARGIN = 0.75;
/** The metres between the candidate spots along a rect's longer side. */
export const DROP_GAP = 1.2;
/** Two spots nearer than this (m) are one: the candidate is skipped. */
const DROP_APART = 1.1;
/** The candidate spots tried before the found ones are reused in turn. */
const DROP_TRIES = 16;

interface Box {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

/** The square of the distance (ground) from (x, z) to the box, 0 inside it. */
const gap2 = (b: Box, x: number, z: number): number => {
  const dx = x - clamp(x, b.x0, b.x1);
  const dz = z - clamp(z, b.z0, b.z1);
  return dx * dx + dz * dz;
};
/** The square of the distance (ground) from (x, z) to the segment `a`-`b`. */
const segmentGap2 = (a: Vec2, b: Vec2, x: number, z: number): number => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
};
const holds = (b: Box, x: number, z: number): boolean => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

/** A leg's length (m): the longer side of its rect. */
const lengthOf = (r: Box): number => Math.max(r.x1 - r.x0, r.z1 - r.z0);
/** The shortest a leg may be (m) to hold the spots itself: below it, or in a corner, a turning Passage's longest neighbouring leg does. */
const ROOMY_LEG = 4;

/** The rect `rectOf` chose, and `hall`, the index of the Hall it is one of the rects of (-1 for a Passage piece), whose pillars the spots keep clear of. */
interface Chosen {
  readonly rect: Box;
  readonly hall: number;
  /** Free Brushes, Stage 12: an angled piece's floor and centre line, `rect` then only its bounds. */
  readonly outline?: PassagePiece['outline'];
  readonly line?: PassagePiece['line'];
}

/**
 * The Hall rect (one of its `rects`: its floor seen from above, in Hall then rect order) or Passage piece rect (a leg or a corner) a fall point belongs to: the first holding it, then the first Passage's piece, else the nearest (Halls first, then Passages and their pieces in order, the lower index on a tie).
 * A Passage piece that is a corner, or a leg shorter than 4 m, is too small for the spots: the longest leg among its chain neighbours stands in (a corner's two neighbouring legs; a short leg's neighbouring legs, or the legs beyond its neighbouring corners), the earlier piece on a tie; in a bent Passage its angled piece does.
 */
function rectOf(plan: FloorPlan, x: number, z: number): Chosen {
  const entries = [
    ...plan.halls.flatMap((h, i) => h.rects.map((rect) => ({ rect: rect as Box, h: i, p: -1, k: -1 }))),
    ...plan.passages.flatMap((p, n) => p.pieces.map((piece, k) => ({ rect: piece.rect as Box, h: -1, p: n, k }))),
  ];
  const piece = (e: (typeof entries)[number]) => (e.p < 0 ? undefined : plan.passages[e.p]!.pieces[e.k]!);
  // Free Brushes, Stage 12: an angled piece first: its floor may run through the cut corner of a shaped Hall's rect.
  let best = entries.find((e) => piece(e)?.outline && onPiece(piece(e)!, x, z)) ?? entries.find((e) => !piece(e)?.outline && holds(e.rect, x, z));
  if (!best) {
    best = entries[0]!;
    for (const e of entries) if (gap2(e.rect, x, z) < gap2(best.rect, x, z)) best = e;
  }
  if (best.p < 0) return { rect: best.rect, hall: best.h };
  const pieces = plan.passages[best.p]!.pieces;
  const self = pieces[best.k]!;
  // An angled piece is long enough for the spots: they run along its line.
  if (self.outline) return { rect: best.rect, hall: -1, outline: self.outline, line: self.line };
  if (pieces.length < 2 || (!self.corner && lengthOf(self.rect) >= ROOMY_LEG)) return { rect: best.rect, hall: -1 };
  // Free Brushes, Stage 12: a short leg of a bent Passage has its angled piece beside it, and never the far leg beyond (20 m off or more).
  const bend = pieces[best.k - 1]?.outline ? pieces[best.k - 1]! : pieces[best.k + 1];
  if (bend?.outline) return { rect: bend.rect, hall: -1, outline: bend.outline, line: bend.line };
  let pick = -1;
  for (const k of [best.k - 1, best.k + 1, best.k - 2, best.k + 2]) {
    const q = pieces[k];
    if (!q || q.corner) continue;
    // Beyond a corner only: a leg two pieces away counts when the piece between is a corner.
    if (Math.abs(k - best.k) === 2 && !pieces[(k + best.k) / 2]!.corner) continue;
    if (pick < 0 || lengthOf(q.rect) > lengthOf(pieces[pick]!.rect) || (lengthOf(q.rect) === lengthOf(pieces[pick]!.rect) && k < pick)) pick = k;
  }
  return { rect: pick < 0 ? best.rect : pieces[pick]!.rect, hall: -1 };
}

/**
 * `count` spots near the fall point (x, z, at height y), where a wiped Warband's items lie. R is the rect of a Hall's `rects` holding the point (so a fall in an L's arm lays its spots in that arm), else the rect of the Passage piece (leg or corner) holding it, else
 * the nearest of them; the spots are inside R shrunk by `DROP_MARGIN`, so none lies in a Wall or the abyss. In a Hall with lava, R is instead the rect of the Hall's floor at least `LAVA_KEEP` from its lava (`lavaDry`) nearest the fall point (the first on a tie), so every spot lies at least `LAVA_KEEP` + `DROP_MARGIN` from the lava, and the floor is looked up at the Hall's own height (the fall's `y` is the lava's when a Fighter fell in). A candidate within `DROP_MARGIN` of a pillar of the Hall R belongs to
 * (nearer than it, or inside it), or of a drawn room's Block, wall or rail, is skipped, as one too near a taken spot is, and so is one within `LAVA_KEEP` of any lava of the Floor (a Passage's doorway can open beside a lava Hall's lava, as at a Lava Bridge's arm); if no candidate is left, the one spot is the candidate clear of them farthest from lava (the fall point clamped into R when there is none), so there is always one. The first is the point clamped in; the others
 * move along R's longer side (in a free Hall, a candidate beyond its outline is skipped) by 0, +1.2, -1.2, +2.4, -2.4 m and so on (`DROP_GAP`), clamped, skipping a candidate within 1.1 m of one taken, so two never
 * share a spot. After 16 candidates the spots found are reused in turn. Each spot lies on the floor nearest the fall's height `y` (`floorNear` of the Floor's `arena`: neither deadly nor a roof, above or below `y`; so a fall on a Deck lies on the Deck, one beside it on the floor, one on a Ramp on the Ramp), at `y` itself where there is none. Pure.
 */
export function dropSpots(plan: FloorPlan, arena: ArenaGeometry, _lv: LevelsTuning, x: number, z: number, y: number, count: number): PickupAt[] {
  if (count <= 0) return [];
  const chosen = rectOf(plan, x, z);
  const hall = chosen.hall;
  const lava = hall >= 0 && plan.halls[hall]!.lava !== undefined;
  let r: Box = chosen.rect;
  if (lava) {
    const dry = lavaDry(plan.halls[hall]!, LAVA_KEEP);
    r = dry[0] ?? r;
    for (const e of dry) if (gap2(e, x, z) < gap2(r, x, z)) r = e;
    y = plan.halls[hall]!.y;
  }
  // A Hall's pillars, and a drawn room's Blocks, walls and rails (its tables, its balustrades): no spot within `DROP_MARGIN` of any.
  const h = hall >= 0 ? plan.halls[hall]! : undefined;
  const pillars = h ? [...h.pillars, ...(h.feature?.kind === 'room' ? h.feature.brushes.flatMap((b) => (b.kind === 'block' ? [b.rect] : [])) : [])] : [];
  const lines = h?.feature?.kind === 'room' ? h.feature.brushes.flatMap((b) => (b.kind === 'rail' || b.kind === 'wall' ? [[b.a, ...(b.via ?? []), b.b]] : [])) : [];
  // A rect narrower than twice the margin shrinks to its middle line.
  const span = (lo: number, hi: number): [number, number] => (lo + DROP_MARGIN > hi - DROP_MARGIN ? [(lo + hi) / 2, (lo + hi) / 2] : [lo + DROP_MARGIN, hi - DROP_MARGIN]);
  const [x0, x1] = span(r.x0, r.x1);
  const [z0, z1] = span(r.z0, r.z1);
  const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
  // Free Brushes, Stage 12: in an angled piece the spots run along its centre line, at 45 degrees.
  const run = chosen.line && { x: Math.sign(chosen.line[1].x - chosen.line[0].x) * Math.SQRT1_2, z: Math.sign(chosen.line[1].z - chosen.line[0].z) * Math.SQRT1_2 };
  // A free Hall (free Brushes, Stage 11a): its rect's corners lie outside its Walls, so the fall point is moved in off them too, and no spot is taken beyond them.
  const outline = h?.outline ?? chosen.outline;
  const base = { x: clamp(x, x0, x1), z: clamp(z, z0, z1) };
  const { x: bx, z: bz } = outline ? pullIn(outline, base.x, base.z, DROP_MARGIN) : base;
  // Every lava rect of the Floor: a Passage piece (or a lava-free Hall) can meet a lava Hall's lava at its doorway, e.g. a Lava Bridge's arm.
  const lavaRects: Box[] = plan.halls.flatMap((q) => q.lava?.rects ?? []);
  const lavaGap2 = (sx: number, sz: number): number => lavaRects.reduce((g, q) => Math.min(g, gap2(q, sx, sz)), Infinity);
  const keep2 = LAVA_KEEP * LAVA_KEEP;
  let driest: { x: number; z: number; g: number } | null = null;
  const found: PickupAt[] = [];
  for (let j = 0; j < DROP_TRIES && found.length < count; j++) {
    const along = (j % 2 === 1 ? (j + 1) / 2 : -j / 2) * DROP_GAP;
    const sx = run ? bx + along * run.x : alongX ? clamp(bx + along, x0, x1) : bx;
    const sz = run ? bz + along * run.z : alongX ? bz : clamp(bz + along, z0, z1);
    if (outline && !insetBy(outline, sx, sz, DROP_MARGIN - 1e-3)) continue;
    if (pillars.some((q) => gap2(q, sx, sz) < DROP_MARGIN * DROP_MARGIN)) continue;
    if (lines.some((q) => q.some((p, i) => i > 0 && segmentGap2(q[i - 1]!, p, sx, sz) < DROP_MARGIN * DROP_MARGIN))) continue;
    const g = lavaGap2(sx, sz);
    if (!driest || g > driest.g) driest = { x: sx, z: sz, g };
    if (g < keep2) continue;
    const ground = floorNear(arena, sx, sz, y);
    const spot: PickupAt = { x: sx, y: ground >= 0 ? surfaceHeight(arena, ground, sx, sz) : y, z: sz };
    if (found.every((s) => (s.x - spot.x) ** 2 + (s.z - spot.z) ** 2 >= DROP_APART * DROP_APART)) found.push(spot);
  }
  if (found.length === 0) {
    const fx = driest ? driest.x : bx;
    const fz = driest ? driest.z : bz;
    const ground = floorNear(arena, fx, fz, y);
    found.push({ x: fx, y: ground >= 0 ? surfaceHeight(arena, ground, fx, fz) : y, z: fz });
  }
  return Array.from({ length: count }, (_, k) => found[k % found.length]!);
}

/** A wiped Warband, as `warbandDrops` reads it: where it fell, on which Floor, and the ids its drops take. */
export interface WarbandWipe {
  readonly plan: FloorPlan;
  readonly arena: ArenaGeometry;
  readonly crowd: CrowdState;
  /** The Warband. */
  readonly q: number;
  /** Where its last Soldier fell. */
  readonly fall: { readonly x: number; readonly y: number; readonly z: number };
  /** The Run's seed. */
  readonly seed: number;
  /** The Floor (1-based). */
  readonly floor: number;
  /** The first drop's id; the rest follow. */
  readonly firstId: number;
  /** The away Players (default: none). */
  readonly away?: readonly number[];
}

/**
 * What wiped Warband q drops where its last Soldier fell (`fall`): its `warbandLoot`, once for the whole party, item k at `dropSpots` k, shared
 * (`owner` null: every Player sees it and any may take it), `warband` q, ids from `firstId` on. Nothing when no Player is present (`presentPlayers`:
 * all away). Pure.
 */
export function warbandDrops(
  tuning: TuningData,
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  { plan, arena, crowd, q, fall, seed, floor, firstId, away }: WarbandWipe,
): Pickup[] {
  if (presentPlayers(config, away).length === 0) return [];
  const items = warbandLoot(tuning, crowd, q, seed, floor);
  const spots = dropSpots(plan, arena, tuning.battle.levels, fall.x, fall.z, fall.y, items.length);
  return items.map((item, k) => ({ id: firstId + k, owner: null, ...item, at: spots[k]!, taken: false, warband: q }));
}

/** The markers of one Treasure Hall's pedestals. */
const PEDESTALS = 3;
/**
 * docs/plans/delver.md, "Dead ends": a cache's `lootSlot` index is this plus its ordinal, as a Treasure Hall's pedestal (`source` 1), far past any Treasure
 * Hall's ordinal, so the Treasure Halls' picks stay as they were.
 */
export const CACHE_INDEX = 256;

/**
 * The pedestals a Floor's Treasure Halls hold from its start: Halls in `plan.markers.pedestals` order (three markers each, the Hall's ordinal t), each
 * `loot.pedestals` items for the whole party, the k-th on the Hall's marker k mod 3 (`lootSlot` 1), shared (`owner` null), in one `group` per Hall: the id
 * of its first pickup. Each is taken on its own: taking one leaves the rest. Then (docs/plans/delver.md, "Dead ends") one item on each cache's marker, in
 * `plan.markers.caches` order (cache c's `lootSlot(1, CACHE_INDEX + c, 0)`, at a plain Warband's Grade roll), shared, `cache` true. None when no Player is present (all away). Pure.
 */
export function treasurePickups(tuning: TuningData, config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>, plan: FloorPlan, seed: number, floor: number, away?: readonly number[]): Pickup[] {
  const pickups: Pickup[] = [];
  const { pedestals } = plan.markers;
  const source: LootSource = { tier: tierOf(tuning.delver, floor), rank: 'Pedestal' };
  if (presentPlayers(config, away).length === 0) return pickups;
  for (let t = 0; t * PEDESTALS < pedestals.length; t++) {
    const markers = pedestals.slice(t * PEDESTALS, (t + 1) * PEDESTALS);
    const group = pickups.length;
    const items: Dropped[] = [];
    for (let k = 0; k < tuning.dungeon.loot.pedestals; k++) items.push(pickItemAt(tuning, seed, floor, lootSlot(1, t, k), items, source));
    for (const [k, item] of items.entries()) {
      const m = markers[k % markers.length]!;
      pickups.push({ id: group + k, owner: null, ...item, at: { x: m.x, y: m.y, z: m.z }, taken: false, group });
    }
  }
  const plain: LootSource = { tier: source.tier, rank: 'Fight' };
  (plan.markers.caches ?? []).forEach((m, c) => {
    const item = pickItemAt(tuning, seed, floor, lootSlot(1, CACHE_INDEX + c, 0), [], plain);
    pickups.push({ id: pickups.length, owner: null, ...item, at: { x: m.x, y: m.y, z: m.z }, taken: false, cache: true });
  });
  return pickups;
}
