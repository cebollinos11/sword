/**
 * What a Stomp comes down on: a Kick started near an enemy lying in a Knockdown is one (`KickAction.stomp`, `kick.ts`).
 */
import * as DMath from '../../detMath';
import { type CastStomp, giantStomp, isGiant, type Size, type StompSpecial, type TuningData } from '../../tuning';
import { canBeStruck } from '../duel';
import type { Action, FighterState, Vec2 } from '../state';
import { castOf } from './cast';

/**
 * A lying Fighter's position is where its feet are, its body stretched out behind it: the part of it that is Stomped, thighs to chest, as how far
 * (m, for the standard Size) from there. Whichever of it is nearest is.
 */
const THIGHS = 0.7;
const CHEST = 1.25;

/** Where a Stomp comes down: how far away along the ground, and at which yaw. */
export interface StompSpot {
  readonly distance: number;
  readonly bearing: number;
}

/** The Stomp that shakes the ground (`src/sim/groundStomp.ts`) a Fighter in Action `a` is making: a cast that is one, or a giant's Kick, which is the same. Null for none. */
export function groundStompOf(a: Action, tuning: TuningData): StompSpecial | null {
  if (a.kind === 'Kick') return a.giant ? giantStomp(tuning) : null;
  if (a.kind !== 'Cast') return null;
  const special = castOf(a, tuning);
  return special.stomp ? (special as StompSpecial) : null;
}

/** The Stomp the Kick of `f` is, if it shakes the ground: a giant's. */
const kicksWith = (f: Pick<FighterState, 'size'>, tuning: TuningData): CastStomp | null => (isGiant(f.size) ? giantStomp(tuning).stomp : null);

/** How far off a Stomp of `f` picks whom it comes down on, how far it steps in, and how far ahead its foot lands (m). `ground`: the one that shakes the ground it is, null for a plain one; absent, what its Kick is. */
export function stompMeasures(f: Pick<FighterState, 'size'>, tuning: TuningData, ground = kicksWith(f, tuning)): { readonly range: number; readonly step: number; readonly reach: number } {
  const { stompRange, stompStep, stompReach } = tuning.kick;
  if (!ground) return { range: stompRange, step: stompStep, reach: stompReach };
  const { range, step, reach } = ground;
  const tall = f.size?.height ?? 1;
  return { range: range * tall, step: step * tall, reach: reach * tall };
}

/** Where the nearest part of the body of `o`, lying down, is from `from`. */
export function lyingSpot(from: Vec2, o: Pick<FighterState, 'position' | 'facing'> & { readonly size?: Size | undefined }): StompSpot {
  const [bx, bz] = [-DMath.sin(o.facing), -DMath.cos(o.facing)];
  const tall = o.size?.height ?? 1;
  const beside = (from.x - o.position.x) * bx + (from.z - o.position.z) * bz;
  const back = Math.min(CHEST * tall, Math.max(THIGHS * tall, beside));
  const dx = o.position.x + bx * back - from.x;
  const dz = o.position.z + bz * back - from.z;
  return { distance: DMath.hypot(dx, dz), bearing: DMath.atan2(dx, dz) };
}

/** Whether `o` lies (or is falling, or rolling over) on the ground, low enough to be Stomped: not once it is getting up. */
const lies = (o: FighterState): boolean => o.action.kind === 'Knockdown' && o.action.phase !== 'Rising' && !o.air && o.hookedBy === undefined;

const standingSpot = (from: Vec2, at: Vec2): StompSpot => ({ distance: DMath.hypot(at.x - from.x, at.z - from.z), bearing: DMath.atan2(at.x - from.x, at.z - from.z) });

/**
 * The nearest enemy lying down within `kick.assistAngle` of the yaw `aim`, `kick.stompRange` and a step's height of `f`, or null. With `first`, only
 * if it is nearer than every enemy still standing within that angle: a standing one in front is Kicked. One that shakes the `ground` (`stompMeasures`) comes down on the nearest enemy of all, standing or lying. `others` are last Tick's Fighters.
 */
export function stompSpot(f: FighterState, aim: number, others: readonly FighterState[], tuning: TuningData, first = false, ground = kicksWith(f, tuning)): StompSpot | null {
  const { assistAngle } = tuning.kick;
  const { range } = stompMeasures(f, tuning, ground);
  const cone = (assistAngle * Math.PI) / 180;
  let nearest = Infinity;
  let found: StompSpot | null = null;
  for (const o of others) {
    if (o.team === f.team || !canBeStruck(o) || Math.abs(o.y - f.y) > tuning.fall.stepUp) continue;
    const lying = lies(o);
    if (!lying && !ground && (!first || o.action.kind === 'Knockdown')) continue;
    const { distance, bearing } = lying ? lyingSpot(f.position, o) : standingSpot(f.position, o.position);
    if (distance === 0 || distance > range || distance >= nearest) continue;
    const off = Math.abs(bearing - aim) % (2 * Math.PI);
    if (Math.min(off, 2 * Math.PI - off) > cone) continue;
    nearest = distance;
    found = lying || ground ? { distance, bearing } : null;
  }
  return found;
}

/** Whether `f` is in a Stomp and `o` is an enemy it may be coming down on: it steps in over the legs of one lying down, so their bodies pass through each other. */
export const stompsOver = (f: FighterState, o: FighterState, tuning: TuningData): boolean => ((f.action.kind === 'Kick' && f.action.stomp === true) || groundStompOf(f.action, tuning) !== null) && o.action.kind === 'Knockdown' && f.team !== o.team;
