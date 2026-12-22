/**
 * The Arc tool's corners (free Brushes, docs/plans/free-brushes.md, Stage 1). Worked out here, with trig, and stored as corners: the
 * session snaps them to the vertex step, and the compiler only ever sees corners. Pure, so the top view's preview and the tool draw the
 * same arc.
 */
import type { GroundPoint } from '../../map/source';

/**
 * The corners of an arc round `centre` from `start` (their distance the radius), turning `sweep` degrees clockwise as the top view draws it
 * (east on the left; anticlockwise: negative), in `sides` legs: `sides + 1` corners, the first `start`. A full turn ends on `start` itself.
 */
export function arcCorners(centre: GroundPoint, start: GroundPoint, sweep: number, sides: number): GroundPoint[] {
  const radius = Math.hypot(start.x - centre.x, start.z - centre.z);
  const from = Math.atan2(start.z - centre.z, start.x - centre.x);
  const out: GroundPoint[] = [start];
  for (let k = 1; k <= sides; k++) {
    // Clockwise on screen is anticlockwise in (x, z): east is drawn on the left.
    const t = from + (((sweep * k) / sides) * Math.PI) / 180;
    out.push({ x: centre.x + radius * Math.cos(t), z: centre.z + radius * Math.sin(t) });
  }
  if (Math.abs(sweep) === 360) out[out.length - 1] = start;
  return out;
}

/**
 * The Curved Ramp tool's corners (free Brushes, Stage 4): a ring `width` wide inside the circle round `centre` through `start` (the foot's
 * outer corner), turning `sweep` degrees clockwise as drawn (anticlockwise: negative) in `slices` slices. Its inner and outer sides from the
 * foot to the head; the session takes them as the Ramp's left and right in whichever order it winds. Null where the ring has no inside.
 */
export function curvedRampCorners(centre: GroundPoint, start: GroundPoint, width: number, sweep: number, slices: number): { inner: GroundPoint[]; outer: GroundPoint[] } | null {
  const radius = Math.hypot(start.x - centre.x, start.z - centre.z);
  if (!(width > 0 && width < radius)) return null;
  const outer = arcCorners(centre, start, sweep, slices);
  const k = (radius - width) / radius;
  return { inner: outer.map((p) => ({ x: centre.x + (p.x - centre.x) * k, z: centre.z + (p.z - centre.z) * k })), outer };
}

/** The Curved Ramp tool's fewest and most slices, and its least and greatest sweep (degrees: a full turn would put its head on its foot). */
export const CURVE_SLICES_MIN = 2;
export const CURVE_SWEEP_MIN = 90;
export const CURVE_SWEEP_MAX = 345;

/** The Circle tool's most sides (free Brushes, Stage 2: the round Hall's cap) and its fewest. */
export const CIRCLE_SIDES_CAP = 16;
export const CIRCLE_SIDES_MIN = 6;

/**
 * The Circle tool's corners (free Brushes, Stage 2): `sides` round `centre`, the first at `start` (their distance the radius), evenly
 * spaced. With trig, as `arcCorners`: the session snaps them to the vertex step.
 */
export function circleCorners(centre: GroundPoint, start: GroundPoint, sides: number): GroundPoint[] {
  return arcCorners(centre, start, 360, sides).slice(0, sides);
}

/** How many sides the Circle tool gives a room (free Brushes, Stage 9): the nearest of 8, 12 and 16, so a side faces each way along the axes. */
export const roomSides = (sides: number): number => Math.max(8, Math.min(CIRCLE_SIDES_CAP, Math.round(sides / 4) * 4));

/**
 * The Circle tool's corners for a room (free Brushes, Stage 9): as `circleCorners`, but `radius` to its flat sides, four of which lie square
 * across the axes, so a Passage on the grid meets them.
 */
export function roomCorners(centre: GroundPoint, radius: number, sides: number): GroundPoint[] {
  const n = roomSides(sides);
  const r = radius / Math.cos(Math.PI / n);
  return Array.from({ length: n }, (_, k) => {
    const t = ((k + 0.5) * 2 * Math.PI) / n;
    return { x: centre.x + r * Math.cos(t), z: centre.z + r * Math.sin(t) };
  });
}
