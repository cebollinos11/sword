/**
 * Number helpers used across the code. A leaf module: it imports nothing, so the Simulation may use it.
 *
 * In `sim/` (and the AI, which runs on every peer), use one of these only where it is the very expression the code had
 * (ADR 0001): `wrapAngle` and `atan2Angle` can differ in the last bit, so one is never swapped for the other.
 */

/** `v` held within [lo, hi]. */
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** From `a` (t = 0) to `b` (t = 1). */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const TURN = 2 * Math.PI;

/** An angle wrapped into (-π, π]. */
export function wrapAngle(a: number): number {
  const w = a - TURN * Math.floor((a + Math.PI) / TURN);
  return w === -Math.PI ? Math.PI : w;
}

/** An angle wrapped into [-π, π] through its sine and cosine (`atan2`). Not bit for bit `wrapAngle`. */
export const atan2Angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The angle between two yaws, radians in [0, π]. */
export const angleBetween = (a: number, b: number): number => Math.abs(((((a - b) % TURN) + 3 * Math.PI) % TURN) - Math.PI);

/**
 * `base ** exponent`, for a `base` of 0 or more. V8 rounds `**` and `Math.pow` differently in the last bit from one version to the next (Node 22
 * and 24 disagree), enough to split two peers of a Match and to break a recorded hash. So whatever feeds the Simulation uses this for any
 * power but `** 2`: a whole exponent multiplies, any other goes by `exp` and `log`, on which those versions agree.
 */
export function pow(base: number, exponent: number): number {
  if (!Number.isInteger(exponent) || exponent < 0) return Math.exp(exponent * Math.log(base));
  let out = 1;
  for (let i = 0; i < exponent; i++) out *= base;
  return out;
}
