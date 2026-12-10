/**
 * Free Brushes, Stage 4's test map (docs/plans/free-brushes.md): the blank field with free Ramps.
 *  - A spiral (`spiral`): 12 slices over 270°, from 0 to 3 m, round a pillar (`pillar`, a 14-sided Platform at 3 m on the spiral's inner
 *    corners), from radius 3 to 6, onto a landing (`landing`, a Deck at 3 m, 20° on round the pillar, the ground under it). Each slice rises 0.25 m: one step.
 *  - A rotated Ramp (`diag`) at 45°, 5.7 m across, from 0 up 2 m to the south-west side of an octagonal Platform (`oct`).
 * The spiral's corners come from trig (test data may use it), on the vertex step.
 */
import { VERTEX_STEP, withStrip, type Brush, type GroundPoint, type MapSource, type RampBrush } from '../map/source';
import { blankSource } from './session';
import { free, octagon } from './freeFloors.testdata';
import { freePlatform } from './freePlatforms.testdata';

const fine = (v: number): number => Math.round(v / VERTEX_STEP) * VERTEX_STEP;

/** A free Ramp from `lo` to `hi` through `left` and `right`. */
export const freeRamp = (id: string, lo: number, hi: number, left: readonly GroundPoint[], right: readonly GroundPoint[]): Brush =>
  withStrip({ kind: 'ramp', id, rect: { x0: 0, z0: 0, x1: 1, z1: 1 }, lo, hi, up: 'n', rails: [] } as RampBrush, left, right);

/** The point at radius `r`, `deg` degrees anticlockwise from east, round (cx, cz), on the vertex step. */
export const onCircle = (cx: number, cz: number, r: number, deg: number): GroundPoint => ({ x: fine(cx + r * Math.cos((deg * Math.PI) / 180)), z: fine(cz + r * Math.sin((deg * Math.PI) / 180)) });

/**
 * A spiral Ramp round (cx, cz) from radius `r1` to `r2`, `slices` slices over `sweep` degrees anticlockwise from `from`, rising `lo` to `hi`;
 * its pillar (a Platform at `hi` on its inner corners and the landing's) and its landing (`land` degrees on, a Deck at `hi`: the ground stays under it).
 */
export function spiral(id: string, cx: number, cz: number, r1: number, r2: number, from: number, sweep: number, slices: number, lo: number, hi: number, land = 20): Brush[] {
  const deg = (k: number) => from + (sweep * k) / slices;
  const inner = Array.from({ length: slices + 1 }, (_, k) => onCircle(cx, cz, r1, deg(k)));
  const outer = Array.from({ length: slices + 1 }, (_, k) => onCircle(cx, cz, r2, deg(k)));
  const [landIn, landOut] = [onCircle(cx, cz, r1, from + sweep + land), onCircle(cx, cz, r2, from + sweep + land)];
  return [
    freePlatform(`${id}-pillar`, hi, [...inner, landIn]),
    free('deck', `${id}-landing`, hi, [inner[slices]!, outer[slices]!, landOut, landIn]),
    // Turning anticlockwise, the inner side is on the left walking up.
    freeRamp(id, lo, hi, inner, outer),
  ];
}

export function freeRampsSource(): MapSource {
  const s = blankSource('freeramps');
  return {
    ...s,
    levels: [0, 2, 3],
    brushes: [
      ...s.brushes,
      ...spiral('spiral', -22, 18, 3, 6, 0, 270, 12, 0, 3),
      // The octagon, its south-west side from (11.5, -25.5) to (15.5, -29.5); the Ramp up to it from the south-west, 6 m out each way. Off
      // the Crowd's 4 m dots: no side on a multiple of 4, no diagonal through one.
      freePlatform('oct', 2, octagon(11.5, -29.5, 25.5, -15.5, 4)),
      freeRamp(
        'diag',
        0,
        2,
        [
          { x: 5.5, z: -31.5 },
          { x: 11.5, z: -25.5 },
        ],
        [
          { x: 9.5, z: -35.5 },
          { x: 15.5, z: -29.5 },
        ],
      ),
    ],
  };
}
