/** What the tests of the free Halls (docs/plans/free-brushes.md, Stages 11b and 11c) share: their slanted sides, their floor's points, and a crude walker down the Crowd's fields. */
import { edgeSide, type GroundPoint } from '../../map/source';
import { distanceTo, leadsDown, oneField, steerToward, type DestinationFields } from '../destinations';
import { surfaceHeight } from '../ground';
import { floorNear, walkTo } from '../levels';
import { insetBy } from './geometry';
import type { DelverFloor, DelverHall } from './index';

/** The sides of outline `o` off the axes. */
export const slanted = (o: readonly GroundPoint[]) => o.map((a, i) => [a, o[(i + 1) % o.length]!] as const).filter(([a, b]) => edgeSide(a, b) === null);
/** How far (m) (x, z) is from the segment a to b. */
export const segGap = (a: GroundPoint, b: GroundPoint, x: number, z: number): number => {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
};

/** The floor points of free Hall `h` a body's centre may stand at: every quarter metre, `inset` m or more inside its outline and from every Wall across it at its height. */
export function floorPoints(f: DelverFloor, h: DelverHall, inset: number): { x: number; z: number; s: number }[] {
  const out: { x: number; z: number; s: number }[] = [];
  for (let x = h.rect.x0 + 0.05; x < h.rect.x1; x += 0.25)
    for (let z = h.rect.z0 + 0.05; z < h.rect.z1; z += 0.25) {
      if (!insetBy(h.outline!, x, z, inset)) continue;
      const s = floorNear(f.field.arena, x, z, h.y);
      if (s < 0) continue;
      const y = surfaceHeight(f.field.arena, s, x, z);
      const { height, stepUp } = f.battle.levels;
      if (f.field.arena.walls.some((w) => w.bottom < y + height && w.top > y + stepUp && segGap(w.a, w.b, x, z) < inset)) continue;
      if (f.field.blocks.some((b) => x > b.minX - inset && x < b.maxX + inset && z > b.minZ - inset && z < b.maxZ + inset)) continue;
      out.push({ x, z, s });
    }
  return out;
}

/** A Soldier or an anchor walking from (x, z) on `s` to (tx, tz) on `ts` as a Warband chases: straight when the way is clear, else down the field. Whether it gets within 0.3 m. */
export function arrives(f: DelverFloor, F: DestinationFields, from: { x: number; z: number; s: number }, to: { x: number; z: number; s: number }): boolean {
  const field = oneField(F, distanceTo(F, to.x, to.z, to.s));
  let { x, z, s } = from;
  const out: [number, number] = [0, 0];
  for (let n = 0; n < 12000; n++) {
    const d = Math.hypot(to.x - x, to.z - z);
    if (d < 0.3) return true;
    const way = steerToward(field, 0, x, z, to.x, to.z, 0, s, to.s);
    const step = Math.min(0.2, d);
    let on = walkTo(f.field.arena, f.battle.levels, s, x, z, x + Math.sin(way) * step, z + Math.cos(way) * step, out);
    // As a Soldier does: off a ledge only where the field leads down.
    if (on !== s && surfaceHeight(f.field.arena, on, out[0], out[1]) < surfaceHeight(f.field.arena, s, x, z) - f.battle.levels.stepUp) {
      if (!leadsDown(field, 0, x, z, s, out[0], out[1], on)) on = walkTo(f.field.arena, f.battle.levels, s, x, z, x + Math.sin(way) * step, z + Math.cos(way) * step, out, false);
    }
    s = on;
    [x, z] = out;
  }
  return false;
}
