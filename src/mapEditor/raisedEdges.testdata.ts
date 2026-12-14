/**
 * A test helper for free Brushes (docs/plans/free-brushes.md, Stages 3 and 4): where a body walks under a raised edge. Test data only.
 */
import type { DraftMap } from '../map/compile';
import { surfaceHeight, surfacesAt } from '../sim/ground';
import type { BattleTuning } from '../tuning';

/**
 * Where a body walks under a raised edge: every edge of every flat, safe Walk Surface, every 0.25 m, looked across 1 cm beyond it. Where
 * no floor there is within a step and one is higher by more than a step but less than a body's height, a Wall must stand on the edge that
 * a body there meets (push-out's test: its bottom under the body's head, its top over a step). Each miss as `<surface> at (x, z)`. With
 * `slopes`, a sloped Walk Surface's edges too (a Ramp's sides), at the slope's height there.
 */
export function raisedEdges(d: DraftMap, battle: Pick<BattleTuning, 'levels' | 'field'>, slopes = false): string[] {
  const { stepUp, height } = battle.levels;
  const { arena } = d;
  const half = battle.field.size / 2;
  const misses: string[] = [];
  arena.walk.forEach((w, i) => {
    if (w.lava || w.water || w.abyss) return;
    // A sloped one (a Ramp's, `slopes`) at its height where the edge is looked across.
    if (!slopes && w.points.some((p) => p.y !== w.points[0]!.y)) return;
    const cx = w.points.reduce((t, p) => t + p.x, 0) / w.points.length;
    const cz = w.points.reduce((t, p) => t + p.z, 0) / w.points.length;
    w.points.forEach((p, k) => {
      const q = w.points[(k + 1) % w.points.length]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      let [nx, nz] = [(q.z - p.z) / len, -(q.x - p.x) / len];
      if (nx * ((p.x + q.x) / 2 - cx) + nz * ((p.z + q.z) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      for (let s = 0.05; s < len - 0.05; s += 0.25) {
        const m = { x: p.x + ((q.x - p.x) * s) / len, z: p.z + ((q.z - p.z) * s) / len };
        const y = p.y + ((q.y - p.y) * s) / len;
        const at = { x: m.x + nx * 0.01, z: m.z + nz * 0.01 };
        if (Math.abs(at.x) >= half || Math.abs(at.z) >= half) continue;
        const beyond = surfacesAt(arena, at.x, at.z).filter((j) => j !== i).map((j) => surfaceHeight(arena, j, at.x, at.z));
        if (beyond.some((h) => Math.abs(h - y) <= stepUp + 1e-9)) continue;
        if (!beyond.some((h) => h > y + stepUp && h < y + height)) continue;
        const walled = arena.walls.some((v) => {
          const [dx, dz] = [v.b.x - v.a.x, v.b.z - v.a.z];
          const t = Math.max(0, Math.min(1, ((m.x - v.a.x) * dx + (m.z - v.a.z) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(v.a.x + dx * t - m.x, v.a.z + dz * t - m.z) < 1e-3 && v.bottom < y + height && v.top > y + stepUp;
        });
        if (!walled) misses.push(`${w.id} at (${m.x.toFixed(2)}, ${m.z.toFixed(2)})`);
      }
    });
  });
  return misses;
}

