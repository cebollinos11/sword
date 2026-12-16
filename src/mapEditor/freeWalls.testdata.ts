/**
 * Free Brushes, Stage 1's test map (docs/plans/free-brushes.md): the blank field with free Walls and Rails round its open floor.
 *  - A V of two Walls opening east at about 120°, between Objectives A and B (`vee`).
 *  - A round Wall of 13 sides over 300° round (25, 0), between B and C, its gap facing south-west (`ring`).
 *  - A Rail that zigzags at obtuse corners south of B (`zigzag`), and a slanted plain Wall north of B (`slant`).
 * Corners from trig (test data may use it) on the vertex step, as the Arc tool makes them.
 */
import { VERTEX_STEP, type Brush, type GroundPoint, type MapSource } from '../map/source';
import { blankSource } from './session';

const fine = (v: number): number => Math.round(v / VERTEX_STEP) * VERTEX_STEP;

/** `sides` + 1 corners round (cx, cz) of radius `r`, from `from` degrees through `sweep` degrees (anticlockwise in x, z), on the vertex step. */
export function arc(cx: number, cz: number, r: number, from: number, sweep: number, sides: number): GroundPoint[] {
  return Array.from({ length: sides + 1 }, (_, k) => {
    const t = ((from + (sweep * k) / sides) * Math.PI) / 180;
    return { x: fine(cx + r * Math.cos(t)), z: fine(cz + r * Math.sin(t)) };
  });
}

/** A Wall through `corners`, from 1 m under the ground to 3 m over it. */
export function polyWall(id: string, corners: readonly GroundPoint[]): Brush {
  const [a, b] = [corners[0]!, corners[corners.length - 1]!];
  return corners.length > 2 ? { kind: 'wall', id, a, b, via: corners.slice(1, -1), bottom: -1, top: 3 } : { kind: 'wall', id, a, b, bottom: -1, top: 3 };
}

export function freeWallsSource(): MapSource {
  const s = blankSource('freewalls');
  const half = 8.66;
  return {
    ...s,
    brushes: [
      ...s.brushes,
      polyWall('vee', [{ x: -20, z: fine(half) }, { x: -25, z: 0 }, { x: -20, z: fine(-half) }]),
      polyWall('ring', arc(25, 0, 8, 255, 300, 13)),
      { kind: 'rail', id: 'zigzag', a: { x: -12, z: -20 }, via: [{ x: -6, z: -17 }, { x: 0, z: -20 }, { x: 6, z: -17 }], b: { x: 12, z: -20 }, y: 0, height: 1 },
      { kind: 'wall', id: 'slant', a: { x: -6, z: 14 }, b: { x: 6, z: 20 }, bottom: -1, top: 3 },
    ],
  };
}
