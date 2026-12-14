/**
 * Free Brushes, Stage 3's test map (docs/plans/free-brushes.md): the blank field with free Platforms.
 *  - An octagonal Platform at 2 m (`oct`), a Ramp up its west side.
 *  - A raised diagonal causeway at 1 m (`causeway`, a parallelogram 4.2 m across at 45°) between two rect Platforms as wide as its ends (so
 *    its sides meet theirs at 135°: a Platform's side running on past it would make a 45° corner, which the sharp-corner rule refuses), a
 *    Ramp up the first.
 *  - A stepped round dais (`dais1` to `dais3`, 16-sided Platforms at 0.25, 0.5 and 0.75 m), walked up.
 *  - A free Platform (`mesa`, 1 m) with a rect notch in its east side down to the ground, and a rect Platform (`tower`, 1 m) with a free
 *    octagonal notch in its west side: a Hole at a Platform's top takes it away wholly, so the ground comes back there. A Ramp up each.
 * Every Wall stands off the Crowd's 4 m dots (the centre check): no line on a multiple of 4, no diagonal through one.
 */
import { withOutline, type Brush, type GroundPoint, type MapSource, type PlatformBrush } from '../map/source';
import { blankSource } from './session';
import { free, octagon, polygon } from './freeFloors.testdata';

/** A free Platform shaped by `corners`, its top at `top`. */
export const freePlatform = (id: string, top: number, corners: readonly GroundPoint[]): Brush => withOutline<PlatformBrush>({ kind: 'platform', id, rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, top }, corners);

export function freePlatformsSource(): MapSource {
  const s = blankSource('freeplatforms');
  return {
    ...s,
    levels: [0, 0.25, 0.5, 0.75, 1, 2],
    brushes: [
      ...s.brushes,
      // The octagon, its west side from z -26 to -22.
      freePlatform('oct', 2, octagon(-29, -29, -19, -19, 3)),
      { kind: 'ramp', id: 'up-oct', rect: { x0: -37, z0: -26, x1: -29, z1: -22 }, lo: 0, hi: 2, up: 'e', rails: [] },
      // The causeway between `pa` and `pb`.
      { kind: 'platform', id: 'pa', rect: { x0: 13, z0: -29, x1: 18, z1: -23 }, top: 1 },
      { kind: 'platform', id: 'pb', rect: { x0: 30, z0: -17, x1: 35, z1: -11 }, top: 1 },
      { kind: 'ramp', id: 'up-pa', rect: { x0: 7, z0: -29, x1: 13, z1: -25 }, lo: 0, hi: 1, up: 'e', rails: [] },
      freePlatform('causeway', 1, [
        { x: 18, z: -29 },
        { x: 30, z: -17 },
        { x: 30, z: -11 },
        { x: 18, z: -23 },
      ]),
      // The dais, each step painted over the one below it.
      freePlatform('dais1', 0.25, polygon(20, 20, 6, 16)),
      freePlatform('dais2', 0.5, polygon(20, 20, 4.5, 16)),
      freePlatform('dais3', 0.75, polygon(20, 20, 3, 16)),
      // The mesa and its notch, a Ramp up its south side.
      freePlatform('mesa', 1, octagon(-38, 11, -18, 31, 4)),
      { kind: 'hole', id: 'notch', rect: { x0: -25, z0: 17, x1: -17, z1: 25 }, y: 1 },
      { kind: 'ramp', id: 'up-mesa', rect: { x0: -31, z0: 5, x1: -27, z1: 11 }, lo: 0, hi: 1, up: 'n', rails: [] },
      // The tower and its notch, a Ramp up its south side.
      { kind: 'platform', id: 'tower', rect: { x0: 30, z0: 30, x1: 46, z1: 46 }, top: 1 },
      free('hole', 'bite', 1, octagon(26, 34, 34, 42, 2)),
      { kind: 'ramp', id: 'up-tower', rect: { x0: 38, z0: 24, x1: 42, z1: 30 }, lo: 0, hi: 1, up: 'n', rails: [] },
    ],
  };
}
