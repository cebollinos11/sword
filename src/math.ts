/**
 * Number helpers used across the code. It imports only detMath.ts, so the Simulation may use it.
 *
 * In `sim/` (and the AI, which runs on every peer), use one of these only where it is the very expression the code had
 * (ADR 0001): `wrapAngle` and `atan2Angle` can differ in the last bit, so one is never swapped for the other.
 */

import * as DMath from './detMath';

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
export const atan2Angle = (a: number): number => DMath.atan2(DMath.sin(a), DMath.cos(a));

/** The angle between two yaws, radians in [0, π]. */
export const angleBetween = (a: number, b: number): number => Math.abs(((((a - b) % TURN) + 3 * Math.PI) % TURN) - Math.PI);

/**
 * `base ** exponent`, for a `base` of 0 or more. Engines round `**` and `Math.pow` differently in the last bit (even Node 22 and 24
 * disagree), enough to split two peers of a Match and to break a recorded hash. So whatever feeds the Simulation uses this for any
 * power but `** 2`: a whole exponent multiplies, any other goes by our own `exp` and `log` (detMath.ts).
 */
export function pow(base: number, exponent: number): number {
  if (!Number.isInteger(exponent) || exponent < 0) return DMath.exp(exponent * DMath.log(base));
  let out = 1;
  for (let i = 0; i < exponent; i++) out *= base;
  return out;
}
