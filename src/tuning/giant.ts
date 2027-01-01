/**
 * What makes a giant (`isGiant`, docs/plans/delver-giants.md) fight like one (data/giant.json): every blade that lands throws its enemy away, every Block
 * of it breaks, and its Kick is a Stomp that shakes the ground. Every distance is per unit of its height (the standard body's: 1), so a 3× giant's are
 * 1.5 times a 2× one's. Damage in hp, distances in metres, times in Ticks.
 */
import { nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

export interface GiantStompTuning {
  /** How far away (along the ground) an enemy, standing or lying, is stepped at. */
  readonly range: number;
  /** The furthest it steps in as the knee rises, and again as the foot comes down. */
  readonly step: number;
  /** How far ahead of it the foot comes down (where the Motion `GiantStomp` puts it). */
  readonly reach: number;
  /** An enemy whose body comes within this of where the foot lands is under it. */
  readonly footRadius: number;
  readonly footDamage: number;
  /** ...unless its feet are this high (m, whatever the giant's height) off the ground. */
  readonly footHeight: number;
  /** The shock the foot sends out, from where it lands: how far, its damage, and how high (m, whatever the giant's height) a Jump must be to clear it. */
  readonly shockRadius: number;
  readonly shockDamage: number;
  readonly shockHeight: number;
  /** How far either throws whom it fells. */
  readonly slide: number;
}

export interface GiantTuning {
  /** How far a blade that Hits an enemy throws it (always a Knockdown). */
  readonly hitSlide: number;
  /** How far a blade that is Blocked throws the blocker (always a Block Break). */
  readonly blockedSlide: number;
  /** Ticks each of these Slides, and a Stomp's, lasts. */
  readonly slideTicks: number;
  /** What share of its walk it keeps through the Wind-up and Release of a swing: it plants its feet, so one it swings at can step out of it. */
  readonly swingWalk: number;
  /** How fast it turns (degrees per second) as it winds one up; not at all once it Releases. */
  readonly swingTurn: number;
  readonly stomp: GiantStompTuning;
}

function wholeTicks(obj: Record<string, unknown>, key: string, where: string): number {
  const v = positiveNumber(obj, key, where);
  if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number of Ticks, got ${v}`);
  return v;
}

export function parseGiant(raw: unknown): GiantTuning {
  const g = record(raw, 'giant');
  const s = record(g.stomp, 'giant.stomp');
  const at = 'giant.stomp';
  return {
    hitSlide: nonNegativeNumber(g, 'hitSlide', 'giant'),
    blockedSlide: nonNegativeNumber(g, 'blockedSlide', 'giant'),
    slideTicks: wholeTicks(g, 'slideTicks', 'giant'),
    swingWalk: nonNegativeNumber(g, 'swingWalk', 'giant'),
    swingTurn: nonNegativeNumber(g, 'swingTurn', 'giant'),
    stomp: {
      range: positiveNumber(s, 'range', at),
      step: nonNegativeNumber(s, 'step', at),
      reach: positiveNumber(s, 'reach', at),
      footRadius: positiveNumber(s, 'footRadius', at),
      footDamage: nonNegativeNumber(s, 'footDamage', at),
      footHeight: positiveNumber(s, 'footHeight', at),
      shockRadius: positiveNumber(s, 'shockRadius', at),
      shockDamage: nonNegativeNumber(s, 'shockDamage', at),
      shockHeight: positiveNumber(s, 'shockHeight', at),
      slide: nonNegativeNumber(s, 'slide', at),
    },
  };
}
