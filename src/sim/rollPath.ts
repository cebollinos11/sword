/**
 * Where a Recovery Roll takes a body: the Slide that carries it (`recoverySlide`), and whether that Slide would kill it
 * (`rollIsDeadly`), which `updateKnockdown` asks before it lets anyone roll. The roll is run ahead through the same steps the
 * Tick runs a Fighter through (the Slide, the Walls on its way, ledges, the flight off one and its Landing), so the answer is
 * exact for a body nothing else touches: a blow or another body met on the way may still send it into Lava.
 */
import { type ArenaGeometry, type TuningData, weaponMotion } from '../tuning';
import { flyBody, landing, settleGround, type AirBody } from './air';
import { resolveBodies } from './collision';
import { secondsToTicks } from './constants';
import { deadlyGround, lowestGround, sweepOutOfWalls } from './ground';
import { MAX_AIR_TICKS } from './jumpArc';
import { advanceSlide, startSlide } from './slide';
import type { FighterState, Slide } from './state';

/** The Slide of a Recovery Roll along the unit direction (`dx`, `dz`): `kick.rollDistance` over the Ticks of `motion`, the roll's Motion as `weapon` plays it. */
export const recoverySlide = (dx: number, dz: number, weapon: string, motion: string, tuning: TuningData): Slide =>
  startSlide(dx, dz, tuning.kick.rollDistance, Math.max(1, secondsToTicks(weaponMotion(tuning, weapon, motion)!.duration)));

/**
 * Whether a Fighter at `f`, carried by `slide` from the next Tick on, dies of the ground alone: it comes to Lava, Water or an Abyss, goes
 * over a ledge onto one or onto ground so far down that the fall fells it at the HP it has, or falls with nothing below. A Wall
 * stops it, and a ledge it survives is no danger. `tuning` is the Fighter's own (`fighterTuning`).
 */
export function rollIsDeadly(f: Pick<FighterState, 'position' | 'y' | 'hp'>, slide: Slide, arena: ArenaGeometry, tuning: TuningData): boolean {
  let body: AirBody = { position: f.position, y: f.y };
  let left: Slide | undefined = slide;
  for (let tick = 0; tick < slide.ticks + MAX_AIR_TICKS; tick++) {
    let moved: AirBody;
    if (body.air) moved = flyBody(body, body.air, { x: 0, z: 0 }, false, 0, tuning);
    else {
      if (!left) return false;
      const { delta, next } = advanceSlide(left);
      left = next;
      moved = { position: { x: body.position.x + delta.x, z: body.position.z + delta.z }, y: body.y };
    }
    const own = sweepOutOfWalls(body.position, body.y, moved.position, moved.y, arena, tuning);
    const position = resolveBodies([{ position: own, y: moved.y }], arena, tuning)[0]!;
    const next = settleGround(body, { ...moved, position }, arena, tuning, own);
    if (next.air) {
      if (next.y < lowestGround(arena)) return true;
      // Off the ground, what was left of its Slide is gone: its speed lives in the flight.
      left = undefined;
    } else {
      if (deadlyGround(arena, next.position.x, next.position.z, next.y)) return true;
      if (body.air) return landing(body.air, next.y, true, tuning).damage >= f.hp;
    }
    body = next;
  }
  return true;
}
