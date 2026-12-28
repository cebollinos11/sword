/**
 * What a Stomp comes down on: a Kick started near an enemy lying in a Knockdown is one (`KickAction.stomp`, `kick.ts`).
 */
import type { TuningData } from '../../tuning';
import { canBeStruck } from '../duel';
import type { FighterState } from '../state';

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

/** Whether `o` lies (or is falling, or rolling over) on the ground, low enough to be Stomped: not once it is getting up. */
const lies = (o: FighterState): boolean => o.action.kind === 'Knockdown' && o.action.phase !== 'Rising' && !o.air && o.hookedBy === undefined;

/**
 * The nearest enemy lying down within `kick.assistAngle` of the yaw `aim`, `kick.stompRange` and a step's height of `f`, or null. With `first`, only
 * if it is nearer than every enemy still standing within that angle: a standing one in front is Kicked. `others` are last Tick's Fighters.
 */
export function stompSpot(f: FighterState, aim: number, others: readonly FighterState[], tuning: TuningData, first = false): StompSpot | null {
  const { assistAngle, stompRange } = tuning.kick;
  const cone = (assistAngle * Math.PI) / 180;
  let nearest = Infinity;
  let found: StompSpot | null = null;
  for (const o of others) {
    if (o.team === f.team || !canBeStruck(o) || Math.abs(o.y - f.y) > tuning.fall.stepUp) continue;
    const lying = lies(o);
    if (!lying && (!first || o.action.kind === 'Knockdown')) continue;
    const [bx, bz] = [-Math.sin(o.facing), -Math.cos(o.facing)];
    const tall = o.size?.height ?? 1;
    const beside = (f.position.x - o.position.x) * bx + (f.position.z - o.position.z) * bz;
    const back = lying ? Math.min(CHEST * tall, Math.max(THIGHS * tall, beside)) : 0;
    const dx = o.position.x + bx * back - f.position.x;
    const dz = o.position.z + bz * back - f.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance === 0 || distance > stompRange || distance >= nearest) continue;
    const bearing = Math.atan2(dx, dz);
    const off = Math.abs(bearing - aim) % (2 * Math.PI);
    if (Math.min(off, 2 * Math.PI - off) > cone) continue;
    nearest = distance;
    found = lying ? { distance, bearing } : null;
  }
  return found;
}

/** Whether `f` is in a Stomp and `o` is an enemy it may be coming down on: it steps in over the legs of one lying down, so their bodies pass through each other. */
export const stompsOver = (f: FighterState, o: FighterState): boolean => f.action.kind === 'Kick' && f.action.stomp === true && o.action.kind === 'Knockdown' && f.team !== o.team;
