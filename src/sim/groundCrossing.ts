/** Where anything thrown or sent through the air meets the ground (`dagger.ts`, `wave.ts`). */
import type { ArenaGeometry, TuningData } from '../tuning';
import { groundBelow, surfaceHeight, surfacesAt } from './ground';
import { length, normalize, type Vec3 } from './vec';

/**
 * Where the segment a→b first meets a Walk Surface (the point), and the way back out of it (a unit normal, toward `a`), or null. It meets
 * one by passing down through its plane inside its outline (out: up from the plane), or by running into raised ground sideways that a body
 * could not walk onto (higher than `fall.stepUp`, lower than `fighter.height`, as `blockedAt` counts it; out: back the way it came, level);
 * taller ground has its own Walls.
 */
export function groundCrossing(a: Vec3, b: Vec3, arena: ArenaGeometry, tuning: TuningData): { point: Vec3; normal: Vec3 } | null {
  for (const i of surfacesAt(arena, b.x, b.z)) {
    const h = surfaceHeight(arena, i, b.x, b.z);
    if (b.y >= h) continue;
    const ha = surfaceHeight(arena, i, a.x, a.z);
    if (a.y >= ha) {
      // Passed down through the plane: the point on it, and the plane's upward normal (from its slope along the step).
      const da = a.y - ha;
      const t = da / (da + (h - b.y));
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const e = 0.05;
      const sx = (surfaceHeight(arena, i, x + e, z) - surfaceHeight(arena, i, x - e, z)) / (2 * e);
      const sz = (surfaceHeight(arena, i, x, z + e) - surfaceHeight(arena, i, x, z - e)) / (2 * e);
      return { point: { x, y: surfaceHeight(arena, i, x, z), z }, normal: normalize({ x: -sx, y: 1, z: -sz }) };
    }
    const under = groundBelow(arena, a.x, a.z, a.y);
    if (under && h > under.y + tuning.fall.stepUp && h < under.y + tuning.fighter.height) {
      const back = { x: a.x - b.x, y: 0, z: a.z - b.z };
      return { point: a, normal: length(back) > 0 ? normalize(back) : { x: 0, y: 1, z: 0 } };
    }
  }
  return null;
}
