/**
 * What makes a giant (`isGiant`, docs/plans/delver-giants.md) fight like one (data/giant.json): every blade that lands throws its enemy away, every Block
 * of it breaks, and its Kick is the Stomp (data/specials.json), which others have for a Special. Every distance is per unit of its height (the standard body's: 1), so a 3× giant's are
 * 1.5 times a 2× one's. Damage in hp, distances in metres, times in Ticks.
 */
import { nonEmptyString, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

export interface GiantTuning {
  /** How far a blade that Hits an enemy throws it (always a Knockdown). */
  readonly hitSlide: number;
  /** How far a blade that is Blocked throws the blocker (always a Block Break). */
  readonly blockedSlide: number;
  /** Ticks each of these Slides lasts. */
  readonly slideTicks: number;
  /** What share of its walk it keeps through the Wind-up and Release of a swing: it plants its feet, so one it swings at can step out of it. */
  readonly swingWalk: number;
  /** How fast it turns (degrees per second) as it winds one up; not at all once it Releases. */
  readonly swingTurn: number;
  /** The Special (data/specials.json, a cast with a `stomp`) its Kick is, free and by the Kick's own button. */
  readonly stomp: string;
  /** How many more of its Throwable it carries than anyone else would (a whole number). */
  readonly moreThrowables: number;
}

function wholeTicks(obj: Record<string, unknown>, key: string, where: string): number {
  const v = positiveNumber(obj, key, where);
  if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number of Ticks, got ${v}`);
  return v;
}

export function parseGiant(raw: unknown): GiantTuning {
  const g = record(raw, 'giant');
  const moreThrowables = nonNegativeNumber(g, 'moreThrowables', 'giant');
  if (!Number.isInteger(moreThrowables)) throw new TuningDataError(`giant.moreThrowables must be a whole number, got ${moreThrowables}`);
  return {
    hitSlide: nonNegativeNumber(g, 'hitSlide', 'giant'),
    blockedSlide: nonNegativeNumber(g, 'blockedSlide', 'giant'),
    slideTicks: wholeTicks(g, 'slideTicks', 'giant'),
    swingWalk: nonNegativeNumber(g, 'swingWalk', 'giant'),
    swingTurn: nonNegativeNumber(g, 'swingTurn', 'giant'),
    stomp: nonEmptyString(g, 'stomp', 'giant'),
    moreThrowables,
  };
}
