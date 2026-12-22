/**
 * Free Brushes, Stage 9's test map (docs/plans/free-brushes.md): rooms with outlines on the blank field, their floors at the ground's height.
 *  - A 16-sided room of radius 10 (`round`), a doorway in each side that faces along an axis; in it an octagonal pillar to its ceiling and a
 *    round lava pool.
 *  - A rect Passage (`way1`) from it to an octagonal room (`oct`), which has a doorway in a slanted side too, out to the ground.
 *  - A second Passage (`way2`) on to a rect Hall (`hall`).
 * Objectives A, B and C stand in the three rooms. Every Wall stands off the Crowd's 4 m dots (the centre check).
 */
import { withOutline, VERTEX_STEP, type Brush, type Doors, type EnclosureBrush, type GroundPoint, type MapSource } from '../map/source';
import { octagon, polygon, pool } from './freeFloors.testdata';
import { freePlatform } from './freePlatforms.testdata';
import { blankSource } from './session';
import { roomCorners } from './ui/arc';

/** A free Enclosure floored at `y` shaped by `corners`; `doors` by side, or by edge index in the stored outline. */
export const freeRoom = (id: string, corners: readonly GroundPoint[], doors: Doors, y = 0): EnclosureBrush => ({
  ...withOutline<EnclosureBrush>({ kind: 'enclosure', id, rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, y, doors: {} }, corners),
  doors,
});

/** A room of `sides` sides round (cx, cz), `radius` to its flat sides, on the vertex step (as the Circle tool lays one). */
export const ring = (cx: number, cz: number, radius: number, sides: number): GroundPoint[] =>
  roomCorners({ x: cx, z: cz }, radius, sides).map((p) => ({ x: Math.round(p.x / VERTEX_STEP) * VERTEX_STEP, z: Math.round(p.z / VERTEX_STEP) * VERTEX_STEP }));

export function freeEnclosuresSource(): MapSource {
  const s = blankSource('freeenclosures');
  const at: Record<string, GroundPoint> = { A: { x: -33, z: -1 }, B: { x: 0, z: -1 }, C: { x: 33, z: -1 } };
  const rooms: Brush[] = [
    freeRoom('round', ring(-33, -1, 10, 16), { n: 3, e: 3, s: 3, w: 3 }),
    { kind: 'enclosure', id: 'way1', rect: { x0: -23, z0: -2.5, x1: -9, z1: 0.5 }, y: 0, doors: { e: 3, w: 3 } },
    // Edge 1 of its outline (from (4, -11), the corner after its first): the slanted side to the south-east.
    freeRoom('oct', octagon(-9, -11, 9, 9, 5), { e: 3, w: 3, 1: 4 }),
    { kind: 'enclosure', id: 'way2', rect: { x0: 9, z0: -2.5, x1: 23, z1: 0.5 }, y: 0, doors: { e: 3, w: 3 } },
    { kind: 'enclosure', id: 'hall', rect: { x0: 23, z0: -11, x1: 43, z1: 9 }, y: 0, doors: { w: 3, n: 3 } },
  ];
  return {
    ...s,
    levels: [-1, 0, 4],
    objectives: s.objectives.map((o) => ({ ...o, ...(at[o.id] ? { ...at[o.id]!, y: 0 } : {}) })),
    brushes: [...s.brushes, ...rooms, freePlatform('pillar', 4, octagon(-40, -7, -38, -5, 0.5)), ...pool('pool', polygon(-29, 4, 2, 12))],
  };
}
