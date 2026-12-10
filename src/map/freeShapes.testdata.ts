/**
 * Free shapes for the Free Brushes spike (docs/plans/free-brushes.md, Stage 0): regular polygons on the vertex step, Walk Surfaces and Walls
 * from them, and a round Hall with a spiral Ramp round a pillar, cut with `pieces.ts`. Test data only.
 */
import type { WalkSurface, WallSegment } from '../tuning';
import { ccw, cutAll, cutAllRadial, hull, joinAll, width, type Poly, type Pt } from './pieces';

const STEP = 1 / 16;
export const snap = (v: number) => Math.round(v / STEP) * STEP;

/** A regular `n`-gon of radius `r` round (cx, cz), its first corner at `phase` degrees, corners on the vertex step, counter-clockwise. */
export function ring(n: number, r: number, cx = 0, cz = 0, phase = 0): Pt[] {
  return Array.from({ length: n }, (_, k) => {
    const a = ((phase + (360 * k) / n) * Math.PI) / 180;
    return { x: snap(cx + r * Math.cos(a)), z: snap(cz + r * Math.sin(a)) };
  });
}
export const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
let ids = 0;
/** A fresh id for a Walk Surface or Wall. */
export const nextId = (): number => ids++;
export const surface = (pts: Poly, y: number | ((p: Pt) => number), extra: Partial<WalkSurface> = {}): WalkSurface => ({
  id: `WALK_${ids++}`,
  points: pts.map((p) => ({ x: p.x, y: typeof y === 'number' ? y : y(p), z: p.z })),
  ...extra,
});
/** A Wall on each edge of `pts` (closed), but those `skip` names by index. */
export const wallsOn = (pts: Poly, bottom: number, top: number, skip: (k: number) => boolean = () => false): WallSegment[] =>
  pts.flatMap((a, k) => (skip(k) ? [] : [{ id: `WALL_${ids++}`, a, b: pts[(k + 1) % pts.length]!, bottom, top }]));
// ---------------------------------------------------------------------------------------------------------------------------------------
// A round Hall with a spiral Ramp round a pillar.

export interface RoundHall {
  readonly walk: WalkSurface[];
  readonly walls: WallSegment[];
  readonly floorCut: number;
  readonly floorJoined: number;
  readonly slivers: number;
  readonly top: Pt;
}

/** How the floor is cut under a round Hall's Ramp: each slice and the pillar in turn (`fan`: `subtract`; `radial`: `subtractRadial`), or once by the hull of them all, radially, the floor inside the hull that none of them covers put back (`hull`). */
export type CutWay = 'fan' | 'radial' | 'hull';

/**
 * A round Hall of `sides` (radius 12) round (cx, cz), a spiral Ramp of `slices` slices from radius 3 to 6 over `sweep` degrees rising
 * 0.125 m a slice (two triangles each) round a pillar, its head onto a flat landing 20° long level with the pillar's top, the floor cut
 * under the Ramp, the landing and the pillar. The Hall is open on its `door` edge (by index) if given.
 */
export function roundHall(sides: number, slices: number, sweep: number, cx: number, cz: number, way: CutWay = 'hull', door = -1): RoundHall {
  const outline = ring(sides, 12, cx, cz, 180 / sides);
  const r1 = 3;
  const r2 = 6;
  const rise = 0.125;
  const H = slices * rise;
  const LAND = 20;
  const at = (r: number, deg: number): Pt => {
    const a = (deg * Math.PI) / 180;
    return { x: snap(cx + r * Math.cos(a)), z: snap(cz + r * Math.sin(a)) };
  };
  const deg = (k: number) => (sweep * k) / slices;
  const inner = Array.from({ length: slices + 1 }, (_, k) => at(r1, deg(k)));
  const outer = Array.from({ length: slices + 1 }, (_, k) => at(r2, deg(k)));
  const landIn = at(r1, sweep + LAND);
  const landOut = at(r2, sweep + LAND);
  const landing = ccw([inner[slices]!, outer[slices]!, landOut, landIn]) as Pt[];
  const pillar = ccw([...inner, landIn]) as Pt[];
  const quads = Array.from({ length: slices }, (_, k) => ccw([inner[k]!, outer[k]!, outer[k + 1]!, inner[k + 1]!]) as Pt[]);
  let floor: Pt[][] = [outline];
  if (way === 'hull') {
    const all = hull([...outer, landOut, ...inner, landIn]);
    floor = cutAllRadial(floor, all);
    // Inside the hull, the gap between the landing's end and the Ramp's foot is floor.
    floor.push(ccw([landIn, landOut, outer[0]!, inner[0]!]) as Pt[]);
  } else for (const c of [pillar, landing, ...quads]) floor = way === 'radial' ? cutAllRadial(floor, c) : cutAll(floor, c);
  const joined = joinAll(floor);
  const h = (k: number) => k * rise;
  const heightOf = (p: Pt): number => {
    for (let k = 0; k <= slices; k++) if (p === inner[k] || p === outer[k]) return h(k);
    throw new Error('not a Ramp corner');
  };
  const walk: WalkSurface[] = [...joined.map((p) => surface(p, 0)), surface(pillar, H), surface(landing, H)];
  for (let k = 0; k < slices; k++) {
    const [a, b, c, d] = [inner[k]!, outer[k]!, outer[k + 1]!, inner[k + 1]!];
    walk.push(surface(ccw([a, b, c]), heightOf, { stairs: 0.2 }), surface(ccw([a, c, d]), heightOf, { stairs: 0.2 }));
  }
  const walls: WallSegment[] = [...wallsOn(outline, -1, 6, (k) => k === door)];
  const wall = (a: Pt, b: Pt, bottom: number, top: number) => walls.push({ id: `WALL_${ids++}`, a, b, bottom, top });
  for (let k = 0; k < slices; k++) {
    // The pillar's face over the slice beside it; the skirt along the Ramp's outer side, as high as its lower end.
    wall(inner[k]!, inner[k + 1]!, h(k) - 1, H);
    wall(outer[k]!, outer[k + 1]!, -1, h(k));
  }
  // The landing's outer side and end, and the pillar's face across the gap, over the floor.
  wall(outer[slices]!, landOut, -1, H);
  wall(landOut, landIn, -1, H);
  wall(landIn, inner[0]!, -1, H);
  return { walk, walls, floorCut: floor.length, floorJoined: joined.length, slivers: joined.filter((p) => width(p) < 0.25).length, top: { x: cx, z: cz } };
}

