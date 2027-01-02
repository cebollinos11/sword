/**
 * The Knockdown Action (ADR 0007): the Fighter falls flat on its back (Falling, the Knockdown Motion tilting
 * the whole body), lies there for `kick.knockdownTicks` (Down, the Motion held at its end) and gets up
 * (Rising, the GetUp Motion), then is Idle again. Knocked down in the air, it lies in the air and its time lying
 * only counts on the ground: it lies the whole `kick.knockdownTicks` after it lands, and never gets up mid-air. It interrupts whatever the Fighter was doing and ends only
 * by running its course. Only once the Get-up is `GUARD_FROM_GET_UP` of the way through can it guard (hold block: `guard`
 * is the Direction held, which Blocks by the normal rule), unless it is Sheathed. Throughout it cannot turn, move, Attack, Kick or Jump. It can be hit like anyone: its Hit Zones
 * lie where the body lies.
 *
 * A Recovery Roll: lying on the ground with its push over (no Slide) and not propped up against a Wall, a Fighter that asks to roll (Intent `roll`, `move` leaning left,
 * right or back from its facing) rolls over sideways (Roll, the RecoveryRollLeft or RecoveryRollRight Motion) or backwards over its shoulders (RecoveryRollBack), carried
 * `kick.rollDistance` that way (`kick.rollBackDistance` back) by a Slide (`step.ts`), and rises from the end of it: the Get-up from `kick.rollRiseFrom` seconds in (`kick.rollBackRiseFrom` after one back,
 * which ends on its feet in a crouch), so the roll also cuts its time down short.
 * A roll that would kill it by itself (into Lava, Water or an Abyss, or off a ledge it would not survive: `rollIsDeadly`) never starts: it lies on, free to roll
 * another way. It is not invulnerable: it can be hit throughout, and a Hit's push takes over from the roll's. A shield-bearer never rolls while its shield is
 * drawn: it lies its whole `kick.knockdownTicks` (the shield's cost, docs/plans/sword-and-shield.md); Sheathed, it rolls like anyone.
 */
import * as DMath from '../../detMath';
import { evades } from '../form';
import { hasShield, weaponMotion, type TuningData } from '../../tuning';
import { secondsToTicks } from '../constants';
import type { Intent } from '../intent';
import { recoverySlide, rollIsDeadly } from '../rollPath';
import type { FighterState, KnockdownAction, RollSide, RollWay, Slide } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import { advance, type ActionHandler, type ActionUpdate } from './types';

/** The Motion that animates (and times) the fall, and is held while the Fighter lies. */
export const KNOCKDOWN_MOTION = 'Knockdown';
/** The Motion that animates (and times) the Get-up. */
export const GET_UP_MOTION = 'GetUp';

/** The Motions that animate (and time) a Recovery Roll each way: to a side the body rolls over about its spine and sits up into the Get-up; back, it goes heels over head onto its feet. */
export const ROLL_MOTIONS: { readonly [W in RollWay]: string } = { Left: 'RecoveryRollLeft', Right: 'RecoveryRollRight', Back: 'RecoveryRollBack' };

/** How much of `move` must lean sideways from the facing (0 to 1, of its length) for a roll to pick a side: a walk mostly forward is no roll. */
export const ROLL_MIN_LEAN = 0.3;

/** The Fighter's right (unit, on the ground) for a facing: forward is (sin f, cos f). */
export const rightOf = (facing: number): { readonly x: number; readonly z: number } => ({ x: -DMath.cos(facing), z: DMath.sin(facing) });

/** How much further back than sideways (of its length) `move` must lean for a roll to go back: an even diagonal rolls to its side. */
const ROLL_BACK_MARGIN = 0.01;

/**
 * The way a Recovery Roll asked for this Tick goes, or null when it asks for none: Back when `move` leans more back from the Fighter's facing than
 * sideways (so a camera turned somewhat off its facing still rolls back), else the side it leans to.
 */
export function rollWay(f: Pick<FighterState, 'facing'>, intent: Intent): RollWay | null {
  if (intent.roll !== true) return null;
  const { x, z } = intent.move;
  const right = rightOf(f.facing);
  const back = -(x * DMath.sin(f.facing) + z * DMath.cos(f.facing));
  return back > Math.abs(x * right.x + z * right.z) + ROLL_BACK_MARGIN * DMath.hypot(x, z) ? 'Back' : leanSide(f, intent);
}

/** The side `intent.move` leans to from the Fighter's facing (by at least `ROLL_MIN_LEAN`), or null when it leans to neither. */
export function leanSide(f: Pick<FighterState, 'facing'>, intent: Intent): RollSide | null {
  const len = DMath.hypot(intent.move.x, intent.move.z);
  if (len === 0) return null;
  const right = rightOf(f.facing);
  const lean = (intent.move.x * right.x + intent.move.z * right.z) / len;
  if (Math.abs(lean) < ROLL_MIN_LEAN) return null;
  return lean > 0 ? 'Right' : 'Left';
}

/** The Slide that carries a Fighter through a Recovery Roll `way`: `kick.rollDistance` that way (`kick.rollBackDistance` back), over the roll's Motion. */
export function rollSlideTo(f: Pick<FighterState, 'facing' | 'weapon'>, way: RollWay, tuning: TuningData): Slide {
  if (way === 'Back') return recoverySlide(-DMath.sin(f.facing), -DMath.cos(f.facing), tuning.kick.rollBackDistance, f.weapon, ROLL_MOTIONS.Back, tuning);
  const right = rightOf(f.facing);
  const sign = way === 'Left' ? -1 : 1;
  return recoverySlide(right.x * sign, right.z * sign, tuning.kick.rollDistance, f.weapon, ROLL_MOTIONS[way], tuning);
}

/** How far through the Get-up Motion (0 to 1) a Fighter can guard again; falling, lying and before then it holds none. */
export const GUARD_FROM_GET_UP = 0.5;

/** A Knockdown from its first Tick. */
export const knockdown = (): ActionUpdate => {
  const action: KnockdownAction = { kind: 'Knockdown', phase: 'Falling', ticks: 0, guard: null };
  return { action, motion: { name: KNOCKDOWN_MOTION, tick: 0 } };
};

/** The length in Ticks of a Motion as `weapon` plays it. */
function motionTicks(tuning: TuningData, weapon: string, name: string): number {
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the Knockdown Action`);
  return secondsToTicks(motion.duration);
}

/** The playhead of `KNOCKDOWN_MOTION` for a Fighter lying flat, as it is held while Down. */
export const lyingTick = (tuning: TuningData, weapon: string): number => motionTicks(tuning, weapon, KNOCKDOWN_MOTION);

export const updateKnockdown: ActionHandler<KnockdownAction> = (f, intent, ctx) => {
  const a = f.action;
  switch (a.phase) {
    case 'Falling': {
      const end = motionTicks(ctx.tuning, f.weapon, KNOCKDOWN_MOTION);
      if (f.motion.tick + 1 >= end) {
        ctx.emit({ type: 'KnockdownPhase', fighter: ctx.fighter, phase: 'Down' });
        return { action: { ...a, phase: 'Down', ticks: 0, guard: null }, motion: { name: KNOCKDOWN_MOTION, tick: end } };
      }
      return { action: { ...a, guard: null }, motion: advance(f.motion) };
    }
    case 'Down': {
      // In the air, or dragged along by a hook, the time lying waits for the ground.
      if (f.air || f.hookedBy !== undefined) return { action: { ...a, guard: null }, motion: f.motion };
      // On the ground with its push over, it can roll away instead of lying on; propped up against a Wall (its Wall Lean), bearing a drawn shield, or in a Form that does not roll, it cannot.
      const way = f.slide || (f.motion.wall ?? 0) > 0 || (hasShield(ctx.tuning, f.weapon) && !f.sheathed) || !evades(f, ctx.tuning) ? null : rollWay(f, intent);
      if (way && !rollIsDeadly(f, rollSlideTo(f, way, ctx.tuning), ctx.arena, ctx.tuning)) {
        ctx.emit({ type: 'KnockdownPhase', fighter: ctx.fighter, phase: 'Roll' });
        return { action: { kind: 'Knockdown', phase: 'Roll', ticks: 0, guard: null, side: way }, motion: { name: ROLL_MOTIONS[way], tick: 0 } };
      }
      const ticks = a.ticks + 1;
      if (ticks >= ctx.tuning.kick.knockdownTicks) {
        ctx.emit({ type: 'KnockdownPhase', fighter: ctx.fighter, phase: 'Rising' });
        return { action: { ...a, phase: 'Rising', ticks: 0, guard: null }, motion: { name: GET_UP_MOTION, tick: 0 } };
      }
      return { action: { ...a, ticks, guard: null }, motion: f.motion };
    }
    case 'Roll': {
      // Pushed off the ground mid-roll, it holds its pose until it lands.
      if (f.air) return { action: a, motion: f.motion };
      const end = motionTicks(ctx.tuning, f.weapon, ROLL_MOTIONS[a.side ?? 'Right']);
      if (f.motion.tick + 1 >= end) {
        ctx.emit({ type: 'KnockdownPhase', fighter: ctx.fighter, phase: 'Rising' });
        const { kick } = ctx.tuning;
        const from = Math.min(motionTicks(ctx.tuning, f.weapon, GET_UP_MOTION) - 1, secondsToTicks(a.side === 'Back' ? kick.rollBackRiseFrom : kick.rollRiseFrom));
        // The roll's last pose is the Get-up's there, turned a whole turn (about the spine, or heels over head): it takes over without a blend (a blend would unwind the turn).
        return { action: { kind: 'Knockdown', phase: 'Rising', ticks: 0, guard: null }, motion: { name: GET_UP_MOTION, tick: from }, blendTicks: 1 };
      }
      return { action: a, motion: advance(f.motion) };
    }
    case 'Rising': {
      const end = motionTicks(ctx.tuning, f.weapon, GET_UP_MOTION);
      // Pushed off the ground while getting up, it holds its pose until it lands.
      const motion = f.air ? f.motion : advance(f.motion);
      if (!f.air && f.motion.tick + 1 >= end) return { action: IDLE_ACTION, motion: IDLE_MOTION };
      // Far enough up, holding block guards in the Intent's Direction; the guard follows the Intent every Tick. A Sheathed Fighter has nothing to guard with.
      const guard = intent.block && !f.sheathed && motion.tick >= end * GUARD_FROM_GET_UP ? intent.direction : null;
      return { action: { ...a, guard }, motion };
    }
  }
};
