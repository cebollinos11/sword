/**
 * `planFloor`'s Mirror Hall (docs/plans/mirror.md): a plain dead end off the main path with a magic mirror's frame, a solid Block, against the wall
 * facing its doorway. Picked before every other kind but the Entrance, the Stairs and the Rests, as its Floor must hold one (a layout without is rerolled).
 */
import type { Rect, Side } from '../../../map/source';
import { MIRROR_DOOR_LONG, MIRROR_ZONE_DEEP, MIRROR_ZONE_GAP, MIRROR_ZONE_WIDE } from '../dims';
import type { DelverMirror } from '../plan';
import type { FloorBuilder } from './builder';
import { cageFor, mirrorRolled } from './prisoners';
import { SALT } from './salt';

/** Whether the Passage at Hall `h`'s one doorway ends there flat, `passage` wide and long enough for the Door that locks the Hall. */
function takesLock(b: FloorBuilder, h: number): boolean {
  const held = b.halls[h]!.slots.filter((sl) => sl.p !== -1);
  if (held.length !== 1) return false;
  const p = b.plannedPassages[held[0]!.p]!;
  const q = p.a === h ? p.pieces[0]! : p.pieces[p.pieces.length - 1]!;
  if (q.corner || q.outline || q.y0 !== q.y1) return false;
  const [wide, long] = q.axis === 'x' ? [q.rect.z1 - q.rect.z0, q.rect.x1 - q.rect.x0] : [q.rect.x1 - q.rect.x0, q.rect.z1 - q.rect.z0];
  return wide <= 3 && long >= MIRROR_DOOR_LONG;
}

/**
 * The Mirror Hall of a Floor that holds one (`mirrorRolled`): of the dead ends with no kind yet, off the main path, with no gallery, feature or reserved
 * Lava Bridge, whose doorway takes the locking Door (`takesLock`), a kept Hall (`reservePrisoner`) first, then the furthest by walking from the main
 * path (`fromMain`; ties in a seeded order) where the frame fits (`cageFor`). None fits: none, and the layout is rerolled (`mirrorReasons`).
 */
export function chooseMirror(b: FloorBuilder, fromMain: readonly number[]): void {
  b.frameOf = b.halls.map(() => undefined);
  if (!mirrorRolled(b)) return;
  const { halls, kind, onMain, feat, galleryOf, crossRes, pick } = b;
  const open = halls
    .map((_, h) => h)
    .filter((h) => kind[h] === null && !onMain[h] && !feat[h] && !galleryOf[h] && !crossRes[h] && !halls[h]!.great && takesLock(b, h))
    .map((h) => ({ h, key: pick(h, SALT.mirrorPick, 0x1_0000_0000) }))
    .sort((a, c) => Number(b.prisonerRes[c.h]) - Number(b.prisonerRes[a.h]) || fromMain[c.h]! - fromMain[a.h]! || a.key - c.key || a.h - c.h);
  for (const { h } of open) {
    const door = halls[h]!.slots.find((sl) => sl.p !== -1)!.d;
    const fit = cageFor(b, h, (door + 2) % 4);
    if (!fit) continue;
    kind[h] = 'Mirror';
    b.frameOf[h] = { frame: fit.cage, wall: fit.wall };
    return;
  }
}

/** The mirror's marker in Hall `h` (its floor at `y`): the frame, and the zone the party stands in, in front of its glass. */
export function mirrorMarker(h: number, { frame, wall }: { readonly frame: Rect; readonly wall: Side }, y: number): DelverMirror {
  const [mx, mz] = [(frame.x0 + frame.x1) / 2, (frame.z0 + frame.z1) / 2];
  const [near, far, half] = [MIRROR_ZONE_GAP, MIRROR_ZONE_GAP + MIRROR_ZONE_DEEP, MIRROR_ZONE_WIDE / 2];
  const zone: Rect =
    wall === 'n' ? { x0: mx - half, x1: mx + half, z0: frame.z0 - far, z1: frame.z0 - near }
    : wall === 's' ? { x0: mx - half, x1: mx + half, z0: frame.z1 + near, z1: frame.z1 + far }
    : wall === 'e' ? { x0: frame.x0 - far, x1: frame.x0 - near, z0: mz - half, z1: mz + half }
    : { x0: frame.x1 + near, x1: frame.x1 + far, z0: mz - half, z1: mz + half };
  return { hall: h, frame, wall, zone, y };
}
