/**
 * `planFloor`'s Prisoner Hall (docs/plans/prisoner.md, Stage 1): picked with the kinds, right after the Treasure, off the main path; its cage a solid
 * Block against one of its walls, clear of every doorway's lane and of the Hall's centre (where its guard Warband stands).
 */
import type { Rect, Side } from '../../../map/source';
import { CAGE_DEEP, CAGE_WIDE, DOOR_LANE, DOOR_SIDE, MARKER_KEEP, oddDown } from '../dims';
import { apartBy } from '../geometry';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';
import { growthOf } from './skeleton';

/** A Hall's walls by the index a slot's `d` uses (n 0, e 1, s 2, w 3). */
const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];

/** Whether this Floor holds the Mirror Hall (`mirror.floors`): never the Run's first Floor, a Boss Floor or the Set Piece Gallery. */
export const mirrorRolled = (b: FloorBuilder): boolean => !b.gallery && !b.boss && b.floor > 1 && (b.t.mirror?.floors.includes(b.floor) ?? false);

/**
 * Whether this attempt's Floor is rolled for a Prisoner Hall: the Set Piece Gallery when it has one (`gallery.prisoner`, no pick); never the Run's first
 * Floor or a Boss Floor; else `prisoners.percent` of its tier.
 */
export function prisonerRolled(b: FloorBuilder): boolean {
  const { t, floor, boss, gallery, tier, pick } = b;
  if (gallery) return gallery.prisoner !== undefined;
  // (The Mirror Hall's Floor holds no Prisoner Hall, docs/plans/mirror.md.)
  if (floor <= 1 || boss || mirrorRolled(b)) return false;
  const percents = t.prisoners.percent;
  const p = percents[Math.min(tier, percents.length) - 1] ?? 0;
  return p > 0 && pick(0, SALT.prisoner, 100) < p;
}

/**
 * How many leaves a rolled Floor keeps plain for its Prisoner Hall: the Entrance and often the Stairs are leaves too, so one is not enough. A hub's Floor
 * keeps three: its cap (`hubCap`) leaves it fewer dead ends. So does the Mirror Hall's Floor (docs/plans/mirror.md), which must hold one.
 */
const KEPT_LEAVES = 2;
const KEPT_LEAVES_HUB = 3;

/**
 * 3a (before the set pieces, galleries, splits and pits): on a Floor rolled for a Prisoner Hall (`prisonerRolled`), up to `KEPT_LEAVES` (`KEPT_LEAVES_HUB`) of its leaves (a
 * Hall with one Passage) that are not great halls, in a seeded order, are kept plain (`prisonerRes`), so that a Hall off the main path is left for the cage
 * once the kinds are known; most of those Halls would otherwise take a feature first. On a Floor not rolled nothing is kept and no pick is made.
 */
export function reservePrisoner(b: FloorBuilder): void {
  const { halls, pick } = b;
  b.prisonerRes = halls.map(() => false);
  // (A Mirror Hall wants the same: a plain dead end.)
  b.mirrorFloor = mirrorRolled(b);
  if (!prisonerRolled(b) && !b.mirrorFloor) return;
  // The Set Piece Gallery keeps its one leaf off the path: its Prisoner Hall.
  if (b.gallery) {
    b.prisonerRes[b.gallery.path.length] = true;
    return;
  }
  const leaves = halls
    .flatMap((hall, h) => (!hall.great && hall.slots.filter((sl) => sl.p !== -1).length === 1 ? [{ h, key: pick(h, SALT.prisonerKeep, 0x1_0000_0000) }] : []))
    .sort((a, c) => a.key - c.key || a.h - c.h);
  for (const { h } of leaves.slice(0, b.mirrorFloor || growthOf(b) === 'hub' ? KEPT_LEAVES_HUB : KEPT_LEAVES)) b.prisonerRes[h] = true;
}

/**
 * The cage Hall `h` may hold, or null: against the first wall (from `first`, round n, e, s, w) that no Passage leaves by, `CAGE_WIDE` along it at its
 * middle (odd-snapped) and `CAGE_DEEP` out from it, sharing no interior with any held doorway's lane (`DOOR_LANE` in, `DOOR_SIDE` wider each side)
 * nor with the square of `MARKER_KEEP` round the Hall's centre.
 */
export function cageFor(b: FloorBuilder, h: number, first: number): { cage: Rect; wall: Side } | null {
  const { halls, half } = b;
  const hall = halls[h]!;
  const r = hall.rect;
  const held = hall.slots.filter((sl) => sl.p !== -1);
  const lanes: Rect[] = held.map((sl) => {
    const lo = sl.line - half - DOOR_SIDE;
    const hi = sl.line + half + DOOR_SIDE;
    return sl.d === 0 ? { x0: lo, z0: r.z1 - DOOR_LANE, x1: hi, z1: r.z1 }
      : sl.d === 2 ? { x0: lo, z0: r.z0, x1: hi, z1: r.z0 + DOOR_LANE }
      : sl.d === 1 ? { x0: r.x1 - DOOR_LANE, z0: lo, x1: r.x1, z1: hi }
      : { x0: r.x0, z0: lo, x1: r.x0 + DOOR_LANE, z1: hi };
  });
  const keep: Rect = { x0: hall.cx - MARKER_KEEP, z0: hall.cz - MARKER_KEEP, x1: hall.cx + MARKER_KEEP, z1: hall.cz + MARKER_KEEP };
  for (let k = 0; k < 4; k++) {
    const d = (first + k) % 4;
    if (held.some((sl) => sl.d === d)) continue;
    const alongX = d === 0 || d === 2;
    const a0 = oddDown((alongX ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2) - CAGE_WIDE / 2);
    const cage: Rect = d === 0 ? { x0: a0, z0: r.z1 - CAGE_DEEP, x1: a0 + CAGE_WIDE, z1: r.z1 }
      : d === 2 ? { x0: a0, z0: r.z0, x1: a0 + CAGE_WIDE, z1: r.z0 + CAGE_DEEP }
      : d === 1 ? { x0: r.x1 - CAGE_DEEP, z0: a0, x1: r.x1, z1: a0 + CAGE_WIDE }
      : { x0: r.x0, z0: a0, x1: r.x0 + CAGE_DEEP, z1: a0 + CAGE_WIDE };
    if (lanes.every((ln) => apartBy(cage, ln, 0)) && apartBy(cage, keep, 0)) return { cage, wall: SIDES[d]! };
  }
  return null;
}

/**
 * The Prisoner Hall, when the Floor is rolled for one (`prisonerRolled`): of the Halls with no kind yet, off the main path, with no gallery, feature or
 * reserved Lava Bridge, a kept Hall (`reservePrisoner`) first, then the furthest by walking from the main path (`fromMain`; ties in a seeded order) whose cage fits (`cageFor`, its wall first tried
 * opposite the doorway toward the Entrance). It sets the Hall's kind and `cageOf`. With no such Hall the Floor has none (counted in `drops.prisoner`).
 */
export function choosePrisoner(b: FloorBuilder, fromMain: readonly number[]): void {
  b.cageOf = b.halls.map(() => undefined);
  if (!prisonerRolled(b)) return;
  const { halls, plannedPassages, kind, onMain, feat, galleryOf, crossRes, depth, pick, drops } = b;
  const open = halls
    .map((_, h) => h)
    .filter((h) => kind[h] === null && !onMain[h] && !feat[h] && !galleryOf[h] && !crossRes[h])
    .map((h) => ({ h, key: pick(h, SALT.prisonerPick, 0x1_0000_0000) }))
    .sort((a, c) => Number(b.prisonerRes[c.h]) - Number(b.prisonerRes[a.h]) || fromMain[c.h]! - fromMain[a.h]! || a.key - c.key || a.h - c.h);
  for (const { h } of open) {
    // The doorway toward the Entrance: the held slot whose Passage leads to the shallowest neighbour.
    let toward = -1;
    let shallowest = Infinity;
    for (const sl of halls[h]!.slots) {
      if (sl.p === -1) continue;
      const p = plannedPassages[sl.p]!;
      const other = p.a === h ? p.b : p.a;
      if (depth[other]! < shallowest) {
        shallowest = depth[other]!;
        toward = sl.d;
      }
    }
    const fit = cageFor(b, h, toward < 0 ? 0 : (toward + 2) % 4);
    if (!fit) continue;
    kind[h] = 'Prisoner';
    b.cageOf[h] = fit;
    return;
  }
  drops.prisoner = (drops.prisoner ?? 0) + 1;
}
