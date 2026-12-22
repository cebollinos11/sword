/**
 * A hand-built Floor of polygon Halls (docs/plans/free-brushes.md, Stage 10), for the maps alone: no Simulation is made from it, and the planner
 * builds no such Floor yet (Stage 11a). Its places, in Reveal order:
 *
 *   0: the Entrance, 16 sides, at (0, 0), with a lava pool
 *   1: a Treasure Hall, an octagon, at (40, 0), east of it
 *   2: a Rest Hall, a wide octagon, at (0, 40), north of it
 *   3: the Stairs Hall, a rect, at (68, 40)
 *   4: the Passage from 0 to 1, 5: from 0 to 2, 6: the turning one from 1 (north, then east) to 3
 */
import type { GroundPoint, Rect, Side } from '../map/source';
import type { DelverHall, DelverHallKind, DelverPassage, FloorPlan, PassagePiece } from '../sim/delver/plan';
import { emptyReveal, withReveal } from '../sim/delver/reveal';

const rectOf = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });
const corners = (cx: number, cz: number, around: readonly (readonly [number, number])[]): GroundPoint[] => around.map(([x, z]) => ({ x: cx + x, z: cz + z }));

/** A rect of half-width `hw` and half-depth `hd` with each corner cut by `cut` m, anticlockwise from its east side's foot. */
function octagon(cx: number, cz: number, hw: number, hd: number, cut: number): GroundPoint[] {
  return corners(cx, cz, [[hw, cut - hd], [hw, hd - cut], [hw - cut, hd], [cut - hw, hd], [-hw, hd - cut], [-hw, cut - hd], [cut - hw, -hd], [hw - cut, -hd]]);
}

/** 16 sides with its flats 12 m off the centre, on the vertex step. */
function sixteen(cx: number, cz: number): GroundPoint[] {
  const quarter = [[12, 2.375], [10.1875, 6.8125], [6.8125, 10.1875], [2.375, 12]] as const;
  const turned = [0, 1, 2, 3].flatMap((q) => quarter.map(([x, z]): [number, number] => (q === 0 ? [x, z] : q === 1 ? [-z, x] : q === 2 ? [-x, -z] : [z, -x])));
  return corners(cx, cz, turned);
}

function hall(k: number, kind: DelverHallKind, rect: Rect, outline?: readonly GroundPoint[], more: Partial<DelverHall> = {}): DelverHall {
  return {
    id: `hall${k}`, i: k, j: 0, cells: [k], great: false, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2,
    rect, shape: 'rect', rects: [rect], solids: [], pillars: [], doors: {}, kind, depth: k, level: 0, y: 0, top: 5,
    ...(outline ? { outline } : {}),
    ...more,
  };
}

const piece = (rect: Rect, from: Side, to: Side, corner = false, axis: 'x' | 'z' = from === 'w' ? 'x' : 'z'): PassagePiece => ({ rect, corner, axis, from, to, y0: 0, y1: 0 });

function passage(k: number, a: number, b: number, pieces: readonly PassagePiece[]): DelverPassage {
  const rects = pieces.map((p) => p.rect);
  const rect = rectOf(Math.min(...rects.map((r) => r.x0)), Math.min(...rects.map((r) => r.z0)), Math.max(...rects.map((r) => r.x1)), Math.max(...rects.map((r) => r.z1)));
  return { id: `pass${k}`, a, b, axis: pieces[0]!.axis, rect, length: 40, loop: false, ya: 0, yb: 0, shape: pieces.length > 1 ? 'L' : 'straight', sideA: pieces[0]!.from === 'w' ? 'e' : 'n', sideB: pieces.at(-1)!.to === 'n' ? 's' : 'w', pieces };
}

const halls: DelverHall[] = [
  hall(0, 'Entrance', rectOf(-12, -12, 12, 12), sixteen(0, 0), { lava: { kind: 'pit', walls: ['s'], rects: [rectOf(3, -7, 7, -3)], bridges: [], y: -3 } }),
  hall(1, 'Treasure', rectOf(28, -12, 52, 12), octagon(40, 0, 12, 12, 6)),
  hall(2, 'Rest', rectOf(-14, 30, 14, 50), octagon(0, 40, 14, 10, 4)),
  hall(3, 'Stairs', rectOf(58, 30, 78, 50)),
];

const passages: DelverPassage[] = [
  passage(0, 0, 1, [piece(rectOf(12, -1.5, 28, 1.5), 'w', 'e')]),
  passage(1, 0, 2, [piece(rectOf(-1.5, 12, 1.5, 30), 's', 'n')]),
  passage(2, 1, 3, [piece(rectOf(38.5, 12, 41.5, 38.5), 's', 'n'), piece(rectOf(38.5, 38.5, 41.5, 41.5), 's', 'e', true), piece(rectOf(41.5, 38.5, 58, 41.5), 'w', 'e')]),
];

export const POLYGON_FLOOR: FloorPlan = {
  seed: 0, floor: 1, attempt: 0, halls, passages, entrance: 0, stairs: 3, mainPath: [0, 1, 3], inLine: [],
  markers: {
    spawns: [],
    stairs: { hall: 3, zone: rectOf(66, 38, 70, 42), y: 0 },
    fires: [{ hall: 2, x: 0, y: 0, z: 40 }],
    pedestals: [],
    posts: [],
    patrols: [],
  },
};

/** How many Reveals `POLYGON_FLOOR` has: every set of its places. */
export const POLYGON_REVEALS = 2 ** (halls.length + passages.length);

/** Reveal number `n` of `POLYGON_FLOOR`: place k revealed when bit k of `n` is set. */
export function polygonReveal(n: number): readonly number[] {
  let out: readonly number[] = emptyReveal(POLYGON_FLOOR);
  for (let k = 0; 2 ** k < POLYGON_REVEALS; k++) if ((n >> k) & 1) out = withReveal(out, k);
  return out;
}
