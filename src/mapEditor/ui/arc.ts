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
