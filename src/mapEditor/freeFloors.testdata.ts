/**
 * Free Brushes, Stage 2's test map (docs/plans/free-brushes.md): the blank field with free floors.
 *  - An octagonal lava pool (`oct`, cut corners of whole metres) and a 12-sided one (`round`), each a Hole at 0 and lava 1 m under it.
 *  - A diagonal Deck at 2 m (`bridge`, a parallelogram 3.5 m across) between two Platforms, each reached by a Ramp.
 *  - An L of two convex floors (`arm` and `leg`), an island in a rect lava lake, joined to the ground at the lake's west bank.
 * The 12-sided pool's corners come from trig (test data may use it), on the vertex step.
 */
import { VERTEX_STEP, withOutline, type Brush, type GroundPoint, type MapSource, type OutlineBrush } from '../map/source';
import { blankSource } from './session';

const fine = (v: number): number => Math.round(v / VERTEX_STEP) * VERTEX_STEP;

/** `sides` corners round (cx, cz) at radius `r`, the first at angle 0, on the vertex step. */
export function polygon(cx: number, cz: number, r: number, sides: number): GroundPoint[] {
  return Array.from({ length: sides }, (_, k) => {
    const t = (2 * Math.PI * k) / sides;
    return { x: fine(cx + r * Math.cos(t)), z: fine(cz + r * Math.sin(t)) };
  });
}

/** An octagon in the box (x0, z0)–(x1, z1), its corners cut by `c`. */
export function octagon(x0: number, z0: number, x1: number, z1: number, c: number): GroundPoint[] {
  return [
    { x: x0 + c, z: z0 },
    { x: x1 - c, z: z0 },
    { x: x1, z: z0 + c },
    { x: x1, z: z1 - c },
    { x: x1 - c, z: z1 },
    { x: x0 + c, z: z1 },
    { x: x0, z: z1 - c },
    { x: x0, z: z0 + c },
  ];
}

/** A free Brush of `kind` shaped by `corners`. */
export function free(kind: 'floor' | 'deck' | 'hole', id: string, y: number, corners: readonly GroundPoint[]): Brush;
export function free(kind: 'hazard', id: string, y: number, corners: readonly GroundPoint[]): Brush;
export function free(kind: OutlineBrush['kind'], id: string, y: number, corners: readonly GroundPoint[]): Brush {
  const base = kind === 'hazard' ? ({ kind, id, rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, y, hazard: 'lava' } as const) : ({ kind, id, rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, y } as const);
  return withOutline(base as OutlineBrush, corners);
}

/** A lava pool shaped by `corners`: a Hole in the floor at 0 and lava 1 m under it. */
export const pool = (id: string, corners: readonly GroundPoint[]): Brush[] => [free('hole', `${id}-hole`, 0, corners), free('hazard', `${id}-lava`, -1, corners)];

export function freeFloorsSource(): MapSource {
  const s = blankSource('freefloors');
  return {
    ...s,
    levels: [-1, 0, 2],
    brushes: [
      ...s.brushes,
      ...pool('oct', octagon(-34, -24, -26, -16, 2)),
      ...pool('round', polygon(-30, 20, 4, 12)),
      // The diagonal Deck between two Platforms, a Ramp up to each.
      { kind: 'platform', id: 'west', rect: { x0: 11, z0: 19, x1: 17, z1: 29 }, top: 2 },
      { kind: 'platform', id: 'east', rect: { x0: 31, z0: 34, x1: 37, z1: 43 }, top: 2 },
      { kind: 'ramp', id: 'up-west', rect: { x0: 5, z0: 21, x1: 11, z1: 25 }, lo: 0, hi: 2, up: 'e', rails: [] },
      { kind: 'ramp', id: 'up-east', rect: { x0: 37, z0: 37, x1: 43, z1: 41 }, lo: 0, hi: 2, up: 'w', rails: [] },
      free('deck', 'bridge', 2, [
        { x: 17, z: 21.5 },
        { x: 31, z: 35.5 },
        { x: 31, z: 40.5 },
        { x: 17, z: 26.5 },
      ]),
      // The L island in a lava lake.
      { kind: 'hole', id: 'lake', rect: { x0: 40, z0: -30, x1: 60, z1: -10 }, y: 0 },
      { kind: 'hazard', id: 'lake-lava', rect: { x0: 40, z0: -30, x1: 60, z1: -10 }, y: -1, hazard: 'lava' },
      free('floor', 'arm', 0, [
        { x: 40, z: -22 },
        { x: 52, z: -22 },
        { x: 52, z: -17 },
        { x: 40, z: -16 },
      ]),
      free('floor', 'leg', 0, [
        { x: 52, z: -22 },
        { x: 57, z: -22 },
        { x: 57, z: -11 },
        { x: 54, z: -11 },
        { x: 52, z: -17 },
      ]),
    ],
  };
}
