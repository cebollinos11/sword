/**
 * What a Warband's Soldier sees (docs/plans/delver.md, "Stealth"): a line from its eyes to the other body's shoulders, in three dimensions, so
 * heights, Sizes and a crouch all count. One line a pair, tested only once the pair is within reach and inside the view cone.
 */
import * as DMath from '../detMath';
import type { ArenaGeometry, DelverTuning, WallSegment } from '../tuning';
import { rayClear } from './levels';

/** The height (m) of a standard standing body's eyes, and of its shoulders, over its feet (the skeleton's; `sight.test.ts` holds them to it). */
export const EYES = 1.66;
/**
 * The shoulders, not the crown, are what must show: a body crouched behind waist-high cover (`COVER_LOW`) is hidden from a Soldier on its level
 * that is not right up to it, though its hair is over the top; one standing there is seen.
 */
export const SHOULDERS = 1.45;

/** A body as sight has it: where its feet are, how tall it is (a multiple of the standard body) and how far (m) a crouch lowers it. */
export interface SightBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tall: number;
  readonly low: number;
}

const eyesOf = (b: SightBody): number => b.y + EYES * b.tall - b.low;

/** How far (m) body `b` is above or below `a`'s eyes: 0 while they are between its feet and its own eyes' height, or `b` is as tall or taller on one level. */
export function riseTo(a: SightBody, b: SightBody): number {
  const eye = eyesOf(a);
  return Math.max(0, b.y - eye, eye - eyesOf(b));
}

/** The gap (m) in height between two bodies: 0 while they stand beside one another at all. */
export const gapBetween = (a: SightBody, b: SightBody): number => Math.max(0, a.y - eyesOf(b), b.y - eyesOf(a));

/** Whether nothing (a Wall, one of the shut `doors`, a floor) stands between `a`'s eyes and `b`'s shoulders. */
export const seesBody = (arena: ArenaGeometry, doors: readonly WallSegment[], a: SightBody, b: SightBody): boolean =>
  rayClear(arena, doors, a.x, eyesOf(a), a.z, b.x, b.y + SHOULDERS * b.tall - b.low, b.z);

/**
 * Whether a Soldier at (sx, sz) facing yaw `facing` sees a body at (tx, tz), `rise` (m) above or below its eyes, within `sight` (straight, not
 * flat): within `rules.sense` all round, else only inside its view cone (`rules.sightCone`, the cone's full angle in degrees, round its facing,
 * held level: a true cone, so it reaches as far up and down as to the sides). `cone` false (an aware Warband looking about), or a facing that is
 * not a number: all round. What stands between them is not checked here (`seesBody`).
 */
export function inView(rules: Pick<DelverTuning, 'sight' | 'sightCone' | 'sense'>, sx: number, sz: number, facing: number, tx: number, tz: number, cone: boolean, rise = 0): boolean {
  const dx = tx - sx;
  const dz = tz - sz;
  const d2 = dx * dx + dz * dz + rise * rise;
  if (d2 > rules.sight * rules.sight) return false;
  if (!cone || facing !== facing || d2 <= rules.sense * rules.sense) return true;
  // Inside the cone: the angle off its facing at most half the cone.
  return DMath.sin(facing) * dx + DMath.cos(facing) * dz >= DMath.cos(((rules.sightCone / 2) * Math.PI) / 180) * Math.sqrt(d2);
}
