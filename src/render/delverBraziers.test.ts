import { describe, expect, it } from 'vitest';
import type { Rect } from '../map/source';
import { arenaOf } from '../sim/arena';
import { surfaceHeight, surfacesAt } from '../sim';
import { arenaTuning, floorArenaName, floorOf } from '../sim/delver';
import { onPiece } from '../sim/delver/geometry';
import { loadTuningData } from '../tuning';
import { BRAZIER_MARKER, BRAZIER_R, braziersOf, brazierMeshes, pillarSconcesOf } from './delverBraziers';
import { clutterOf } from './delverClutter';
import { sconcesOf } from './delverTorches';

const tuning = loadTuningData();
const inside = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

function floor(seed: number, n: number) {
  const name = floorArenaName(seed, n);
  const { plan } = floorOf(tuning, name)!;
  const arena = arenaOf(arenaTuning(tuning, name), name);
  const pillars = pillarSconcesOf(plan, arena);
  const sconces = [...sconcesOf(plan, arena), ...pillars];
  return { plan, arena, pillars, sconces, braziers: braziersOf(plan, arena, sconces) };
}

const cases = [
  [7, 1],
  [11, 2],
  [5, 4],
  [7, 7],
  [23, 8],
] as const;

describe('braziersOf', () => {
  it.each(cases)('stands each on flat floor, out of doorways, Ramps, lava and the markers\' way, the same each time (seed %i, Floor %i)', (seed, n) => {
    const { plan, arena, sconces, braziers } = floor(seed, n);
    expect(braziersOf(plan, arena, sconces)).toEqual(braziers);
    const m = plan.markers;
    const markers = [...m.fires, ...m.pedestals, ...m.spawns, ...m.posts, ...(m.caches ?? []), ...(m.boss ? [m.boss] : [])];
    const pieces = plan.passages.flatMap((p) => p.pieces);
    for (const b of braziers) {
      const at = `(${b.x}, ${b.z})`;
      const h = plan.halls.find((k) => inside(k.rect, b.x, b.z))!;
      expect(h, at).toBeDefined();
      expect(surfacesAt(arena, b.x, b.z).some((j) => !arena.walk[j]!.lava && Math.abs(surfaceHeight(arena, j, b.x, b.z) - b.floor) < 0.05), `${at} on floor`).toBe(true);
      expect(pieces.some((q) => onPiece(q, b.x, b.z, BRAZIER_R)), `${at} in a doorway`).toBe(false);
      for (const s of [...(h.feature?.steps ?? []).map((k) => k.rect), ...(h.gallery ? [h.gallery.ramp] : [])]) expect(inside(s, b.x, b.z, BRAZIER_R), `${at} on a Ramp`).toBe(false);
      for (const p of markers) expect(Math.hypot(p.x - b.x, p.z - b.z), `${at} by a marker`).toBeGreaterThanOrEqual(plan.halls[p.hall] === h ? BRAZIER_MARKER : 0);
    }
  });

  it('lights most Halls that hold a feature the plan draws', () => {
    let [held, lit] = [0, 0];
    for (const [seed, n] of cases) {
      const { plan, braziers } = floor(seed, n);
      for (const h of plan.halls) {
        const lava = h.lava && h.lava.kind !== 'trough' && h.lava.kind !== 'room';
        if (!h.gallery && !lava && (!h.feature || h.feature.kind === 'room')) continue;
        held++;
        if (braziers.some((b) => inside(h.rect, b.x, b.z))) lit++;
      }
    }
    expect(held).toBeGreaterThan(10);
    expect(lit / held).toBeGreaterThan(0.8);
  });

  it('has no rubble under them', () => {
    const { plan, arena, sconces, braziers } = floor(23, 8);
    const { heaps } = clutterOf(plan, arena, { fireRadius: tuning.delver.fireRadius, flames: sconces, braziers });
    expect(heaps.length).toBeGreaterThan(0);
    for (const h of heaps) for (const b of braziers) if (Math.abs(h.y - b.floor) < 0.1) expect(Math.hypot(h.x - b.x, h.z - b.z)).toBeGreaterThan(h.r * 0.7);
  });

  it('draws them in a few meshes, and none for none', () => {
    const { braziers } = floor(23, 8);
    expect(brazierMeshes([])).toHaveLength(0);
    // Iron and coals, and one flame material a colour.
    expect(brazierMeshes(braziers).length).toBeLessThanOrEqual(2 + new Set(braziers.map((b) => b.colour)).size);
  });
});

describe('pillarSconcesOf', () => {
  it('hangs one clear of its pillar, over the floor', () => {
    let seen = 0;
    for (const [seed, n] of cases) {
      const { plan, pillars } = floor(seed, n);
      for (const s of pillars) {
        seen++;
        const h = plan.halls.find((k) => inside(k.rect, s.x, s.z))!;
        expect(h.pillars.some((p) => inside(p, s.x, s.z))).toBe(false);
        expect(s.y).toBeLessThan(h.top);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
