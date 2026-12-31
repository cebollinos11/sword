import { describe, expect, it } from 'vitest';
import { compileDraft } from '../map/compile';
import { floorArenaName, floorOf } from '../sim/delver';
import { floorDoors } from '../sim/delver/doors';
import { sidePoint } from '../sim/delver/geometry';
import { surfaceHeight, surfacesAt } from '../sim';
import type { ThemeName } from '../sim/delver/theme';
import { loadTuningData, STEP_RISE } from '../tuning';
import { braziersOf } from './delverBraziers';
import { sconcesOf } from './delverTorches';
import { dressedHalls } from './roomArt';
import { dressesRooms, HEADROOM, hasKit, kitBounds, kitFloorOf, kitPillars, layKit, type KitPiece } from './themeKit';

/** The theme's kit laid on real generated Floors (docs/plans/castle-dungeon.md, docs/plans/palace-dungeon.md): what the plans' "Done when" ask of it, read off the pieces. */
const tuning = loadTuningData();
// `KIT_FLOORS=all` checks the castle's Floor 1 and the palace's and the frozen keep's three each on ten seeds each, `KIT_FLOORS=4,5` those Floors; a run of the suite, six Floors.
const wanted = process.env.KIT_FLOORS;
const FLOORS: readonly (readonly [number, number])[] = wanted ? (wanted === 'all' ? [1, 4, 5, 6, 7, 8, 9] : wanted.split(',').map(Number)).flatMap((n) => Array.from({ length: 10 }, (_, k) => [k + 1, n] as const)) : [[1, 1], [2, 2], [4, 8], [2, 5], [3, 9], [5, 7], [1, 4], [4, 6]];
const built = new Map<string, ReturnType<typeof build>>();
function build(seed: number, n: number) {
  const { plan, source, battle } = floorOf(tuning, floorArenaName(seed, n))!;
  const draft = compileDraft(source, battle);
  const doors = floorDoors(plan, tuning.delver.doors);
  const dressed = dressedHalls(plan);
  const sconces = sconcesOf({ ...plan, halls: plan.halls.filter((_, k) => !dressed.has(k) || dressesRooms(plan.theme)) }, draft.arena, doors);
  const floor = kitFloorOf(plan, source.brushes, draft, doors, [...sconces, ...braziersOf(plan, draft.arena, sconces)], dressed);
  return { plan, source, draft, floor, dressed, regions: layKit(floor) };
}
const at = (seed: number, n: number) => {
  const key = `${seed},${n}`;
  if (!built.has(key)) built.set(key, build(seed, n));
  return built.get(key)!;
};
/** A piece's bounds' corners in the world. */
const cornersOf = (theme: ThemeName, p: KitPiece): { x: number; y: number; z: number }[] => {
  const b = kitBounds(theme)[p.part]!;
  return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
    const [x, y, z] = [b[k & 1 ? 3 : 0]!, b[k & 2 ? 4 : 1]!, b[k & 4 ? 5 : 2]!];
    const m = p.m;
    return { x: m[0]! * x + m[3]! * y + m[6]! * z + m[9]!, y: m[1]! * x + m[4]! * y + m[7]! * z + m[10]!, z: m[2]! * x + m[5]! * y + m[8]! * z + m[11]! };
  });
};

describe('a theme\'s kit laid over a Floor', () => {
  it.each(FLOORS)('names only parts it has, and lays the same twice (seed %i, Floor %i)', (seed, n) => {
    const { plan, floor, regions } = at(seed, n);
    expect(hasKit(plan.theme)).toBe(true);
    expect(floor.theme).toBe(plan.theme);
    for (const r of regions) for (const p of r.pieces) {
      expect(kitBounds(floor.theme)[p.part], p.part).toBeDefined();
      if (!p.m.every(Number.isFinite)) throw new Error(`${r.id}: ${p.part} is nowhere`);
    }
    expect(layKit(floor)).toEqual(regions);
  });

  it.each(FLOORS)('frames every doorway, dresses every pillar and mouldings every wall (seed %i, Floor %i)', (seed, n) => {
    const { plan, source, floor, dressed, regions } = at(seed, n);
    const bare: string[] = [];
    for (const p of plan.passages)
      for (const [hall, side, y, end] of [[p.a, p.sideA, p.ya, 0], [p.b, p.sideB, p.yb, p.pieces.length - 1]] as const) {
        if (dressed.has(hall)) continue;
        const h = plan.halls[hall]!;
        const q = p.pieces[end]!;
        const line = q.line ? q.line[end === 0 ? 0 : 1] : null;
        const c = line ?? (side === 'n' || side === 's' ? sidePoint(h.rect, side, (q.rect.x0 + q.rect.x1) / 2) : sidePoint(h.rect, side, (q.rect.z0 + q.rect.z1) / 2));
        const jambs = regions.find((r) => r.id === h.id)!.pieces.filter((k) => k.part === 'jamb' && Math.hypot(k.m[9]! - c.x, k.m[11]! - c.z) < 7 && Math.abs(k.m[10]! - y) < 0.4);
        if (jambs.length < 2) bare.push(`${p.id} into ${h.id} (${h.kind}, ${side})`);
      }
    expect(bare).toEqual([]);
    const feet = regions.flatMap((r) => r.pieces.filter((k) => /_foot$/.test(k.part)));
    for (const b of [...kitPillars(floor.halls, source.brushes).map((k) => k.rect), ...floor.halls.flatMap((h) => (h.skin ? h.pillars : []))])
      expect(feet.some((k) => Math.hypot(k.m[9]! - (b.x0 + b.x1) / 2, k.m[11]! - (b.z0 + b.z1) / 2) < 0.1)).toBe(true);
    for (const r of regions) for (const part of [/^plinth$/, /^cornice/]) expect(r.pieces.some((k) => part.test(k.part)), `${r.id} ${part}`).toBe(true);
  });

  it.each(FLOORS)('leaves every doorway clear from its sill to head height (seed %i, Floor %i)', (seed, n) => {
    const { plan, floor, regions } = at(seed, n);
    const pieces = regions.flatMap((r) => r.pieces.map((p) => ({ id: r.id, p, cs: cornersOf(floor.theme, p) })));
    const out: string[] = [];
    for (const p of plan.passages)
      for (const [hall, side, y, end] of [[p.a, p.sideA, p.ya, 0], [p.b, p.sideB, p.yb, p.pieces.length - 1]] as const) {
        const [h, q] = [plan.halls[hall]!, p.pieces[end]!];
        if (q.line) continue;
        const across = side === 'n' || side === 's';
        const c = sidePoint(h.rect, side, across ? (q.rect.x0 + q.rect.x1) / 2 : (q.rect.z0 + q.rect.z1) / 2);
        const half = (across ? q.rect.x1 - q.rect.x0 : q.rect.z1 - q.rect.z0) / 2 - 0.45;
        const [rx, rz] = across ? [half, 0.3] : [0.3, half];
        for (const { id, p: k, cs } of pieces) {
          const span = (f: (c: { x: number; y: number; z: number }) => number) => [Math.min(...cs.map(f)), Math.max(...cs.map(f))] as const;
          const [x, v, z] = [span((o) => o.x), span((o) => o.y), span((o) => o.z)];
          if (x[1] > c.x - rx && x[0] < c.x + rx && z[1] > c.z - rz && z[0] < c.z + rz && v[1] > y + 0.12 && v[0] < y + 2.3) out.push(`${id} ${k.part} in ${p.id}'s doorway into ${h.id}`);
        }
      }
    expect(out).toEqual([]);
  });

  it.each(FLOORS)('puts nothing in a Fighter\'s way (seed %i, Floor %i)', (seed, n) => {
    const { draft, source, floor, regions } = at(seed, n);
    const { arena, map } = draft;
    const blocks = [...source.brushes.flatMap((b) => (b.kind === 'block' ? [b.rect] : [])), ...floor.halls.flatMap((h) => (h.skin ? h.pillars : []))];
    const height = (x: number, z: number, under: number) => Math.max(-Infinity, ...surfacesAt(arena, x, z).filter((j) => !map.walk[j]!.roof).map((j) => surfaceHeight(arena, j, x, z)).filter((y) => y < under));
    const walls = map.walls;
    // `y` is 0.1 m over the floor, so a ledge is a floor 0.2 m higher. Within 0.45 m of a wall's face (drawn up to 0.3 m off its line), of a Block, or of a ledge's edge.
    const near = (x: number, y: number, z: number): boolean =>
      [0, 1, 2, 3, 4, 5, 6, 7].some((k) => height(x + 0.45 * Math.cos((k * Math.PI) / 4), z + 0.45 * Math.sin((k * Math.PI) / 4), y + 2.5) > y + 0.1) ||
      blocks.some((r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)) < 0.47) ||
      walls.some((w) => {
        if (w.top < y - 0.9 || w.bottom > y + 0.1) return false;
        const [dx, dz] = [w.b.x - w.a.x, w.b.z - w.a.z];
        const t = Math.max(0, Math.min(1, ((x - w.a.x) * dx + (z - w.a.z) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - w.a.x - dx * t, z - w.a.z - dz * t) < 0.77;
      });
    const out: string[] = [];
    for (const r of regions)
      for (const p of r.pieces) {
        // A stair's carpet lies on its steps as they are drawn: a tread stands at most a riser over the slope that is walked (`mapModel.ts`).
        const carpet = /^(tread|riser)$/.test(p.part) ? STEP_RISE : 0;
        // What stands in a pit nobody lives in, and a Deck's edge beam, no lower than its slab.
        if (/^(spikes|fallen|kerb|deckbeam)/.test(p.part)) continue;
        const cs = cornersOf(floor.theme, p);
        const lowest = Math.min(...cs.map((c) => c.y));
        const highest = Math.max(...cs.map((c) => c.y));
        for (const c of cs) {
          const floors = surfacesAt(arena, c.x, c.z).filter((j) => !map.walk[j]!.roof && !map.walk[j]!.abyss && !map.walk[j]!.lava).map((j) => surfaceHeight(arena, j, c.x, c.z)).filter((y) => y < highest - 0.07 && lowest < y + HEADROOM - 0.02 && highest > y + carpet + 0.07);
          if (floors.length === 0) continue;
          // It lies flat on a floor of its own, over that one.
          if (surfacesAt(arena, c.x, c.z).some((j) => !map.walk[j]!.roof && Math.abs(surfaceHeight(arena, j, c.x, c.z) - lowest) < 0.07) && highest - lowest < 0.07) continue;
          const y = Math.max(...floors);
          if (!near(c.x, Math.max(lowest, y + 0.1), c.z)) {
            out.push(`${r.id} ${p.part} at ${c.x.toFixed(1)}, ${lowest.toFixed(2)} to ${highest.toFixed(2)}, ${c.z.toFixed(1)} over ${y.toFixed(2)}`);
            break;
          }
        }
      }
    expect(out).toEqual([]);
  });
});
