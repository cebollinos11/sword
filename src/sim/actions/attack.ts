/**
 * The Attack Action: Wind-up → Release → Recovery, driven by the Attack's
 * Motion. Phase boundaries come from the Motion's `windUpEnd` and
 * `releaseEnd` markers; Recovery ends with the Motion. The Weapon's Tempo
 * stretches each phase (see tempo.ts).
 */
import { attackDirection, hasShield, mirrorName, spinUpChargeTicks, UNIT_TEMPO, weaponByName, weaponMotion, type TuningData, type WeaponTuning } from '../../tuning';
import type { WeaponShield } from '../../tuning/weapon';
import { secondsToTicks } from '../constants';
import type { Direction, Intent } from '../intent';
import { motionBlendTicks } from '../motion';
import { paceOf, windUpOf } from '../mods';
import { effectOn } from '../special';
import { motionTempo, paceTuning, playedSeconds, windUpShift, windUpTuning } from '../tempo';
import type { Action, AttackAction, AttackPhase, FighterState } from '../state';
import { IDLE_ACTION, IDLE_MOTION } from './idleAction';
import type { ActionContext, ActionHandler, ActionUpdate } from './types';

/** How long (Ticks) a Weapon stays lodged in the victim after a Hit. */
export const LODGE_TICKS = 18;

/**
 * The Motion that animates an Attack in `direction` (one Motion file per Direction). A dual Weapon's (the Twin Swords') off hand plays the
 * mirror image of the sword hand's Attack (`OverheadMirror`), and its Left is always the off hand's: the Right, mirrored.
 */
export function attackMotionName(direction: Direction, weapon?: WeaponTuning, offHand = false): string {
  if (weapon?.grip !== 'dual') return direction;
  return direction === 'Left' ? mirrorName('Right', true) : mirrorName(direction, offHand);
}

/**
 * Whether a Fighter wielding a dual Weapon swings an Attack in `direction` with its off (left) hand: a Left always does and a Right never;
 * an Overhead or a Thrust takes the other hand from its last Attack's (`FighterState.lastHand`; the sword hand's at first), or keeps `keep`'s (a Feint keeps the hand it
 * winds up with). Absent (false) for every other Weapon.
 */
export function attackOffHand(f: FighterState, weapon: WeaponTuning, direction: Direction, keep?: boolean): boolean {
  if (weapon.grip !== 'dual') return false;
  if (direction === 'Left') return true;
  if (direction === 'Right') return false;
  return keep ?? f.lastHand === 'right';
}

/** The Motion a Rear Stab plays (`AttackAction.rear`), whatever its Weapon's own Directions; each Weapon has its own (tools/rear-stab-motions/). */
export const REAR_STAB_MOTION = 'RearStab';

/** The Motion an Attack plays, by its Direction and the hand that swings it; a Rear Stab plays its own. */
const motionOf = (tuning: TuningData, f: Pick<FighterState, 'weapon'>, a: { readonly direction: Direction; readonly offHand?: boolean; readonly rear?: boolean }): string =>
  a.rear ? REAR_STAB_MOTION : attackMotionName(a.direction, weaponByName(tuning, f.weapon), a.offHand);

/** Phase boundaries of an Attack, as Motion playhead Ticks. */
export interface AttackTimings {
  /** Wind-up reaches its held pose here; Release can start from here. */
  readonly windUpEnd: number;
  /** Release ends (the Blade Sweep stops being live) here. */
  readonly releaseEnd: number;
  /** Recovery ends and the Fighter is Idle again. */
  readonly end: number;
}

/**
 * Phase boundaries of an Attack in `direction` by a Fighter wielding `weapon` (its Motion override, if any, sets them; its Tempo stretches them),
 * or of a Rear Stab (`rear`), whose Motion sets them whatever the Direction.
 */
export function attackTimings(tuning: TuningData, weapon: string, direction: Direction, rear = false): AttackTimings {
  // Either hand's Motion has the same markers (one is the other's mirror image).
  const name = rear ? REAR_STAB_MOTION : attackMotionName(direction, weaponByName(tuning, weapon));
  const motion = weaponMotion(tuning, weapon, name);
  if (!motion) throw new Error(`No Motion "${name}" for the ${direction} Attack`);
  const { windUpEnd, releaseEnd } = motion.markers;
  if (windUpEnd === undefined || releaseEnd === undefined) {
    throw new Error(`Attack Motion "${name}" needs windUpEnd and releaseEnd markers`);
  }
  const tempo = motionTempo(tuning, weapon, name) ?? UNIT_TEMPO;
  // A Fighter's `windUp` Mod lengthens the Wind-up by whole Ticks and moves the rest along (`windUpShift`).
  const shift = windUpShift(motion, tempo);
  const played = (authored: number) => secondsToTicks(playedSeconds(motion, tempo, authored)) + shift;
  return { windUpEnd: played(windUpEnd), releaseEnd: played(releaseEnd), end: played(motion.duration) };
}

function enter(f: Pick<FighterState, 'weapon'>, action: AttackAction, phase: AttackPhase, tick: number, ctx: ActionContext): ActionUpdate {
  if (phase !== action.phase) ctx.emit({ type: 'AttackPhase', fighter: ctx.fighter, direction: action.direction, phase });
  return { action: { ...action, phase }, motion: { name: motionOf(ctx.tuning, f, action), tick } };
}

/**
 * The Direction an Intent asking for `direction` Attacks in with `f`'s Weapon: Overhead for a Direction the Weapon
 * lacks (the Flail's Thrust). Every place an Intent's Direction becomes an Attack's goes through here, so a held Thrust
 * is never read as a Feint away from the Overhead it gave.
 */
export const attackDirectionOf = (f: FighterState, direction: Direction, tuning: TuningData): Direction =>
  attackDirection(weaponByName(tuning, f.weapon), direction);

/** The Ticks a Fighter's `windUp` Mod adds to its Attack's Wind-up in `direction` (`windUpShift`), by its own Tuning Data (`fighterTuning`); 0 without the Mod. */
export function attackWindUpShift(tuning: TuningData, weapon: string, direction: Direction, rear = false): number {
  const name = rear ? REAR_STAB_MOTION : attackMotionName(direction, weaponByName(tuning, weapon));
  const motion = weaponMotion(tuning, weapon, name);
  const tempo = motionTempo(tuning, weapon, name);
  return motion && tempo ? windUpShift(motion, tempo) : 0;
}

/** The Spin-up's charge after one more Wind-up Tick of `f`'s Attack at `charge`: one more, up to its Weapon's full charge, or full at once by its effect (`fullSpinUp`). */
export const windUpCharge = (f: FighterState, charge: number, tuning: TuningData): number =>
  effectOn(f, tuning)?.fullSpinUp ? fullCharge(f, tuning) : Math.min(charge + 1, fullCharge(f, tuning));

const fullCharge = (f: FighterState, tuning: TuningData): number => spinUpChargeTicks(weaponByName(tuning, f.weapon));

/** The phases of `f`'s next Attack in `direction`, should it start now: at its effect's pace and its Fighter's `windUp` Mod, whatever the Tuning Data it plays by now has. */
const nextTimings = (f: FighterState, direction: Direction, ctx: ActionContext): AttackTimings =>
  attackTimings(windUpTuning(paceTuning(ctx.tuning, (effectOn(f, ctx.tuning)?.swingSpeed ?? 1) / paceOf(f)), (f.mods?.windUp ?? 1) / windUpOf(f)), f.weapon, direction);

/**
 * Whether a shield-bearer whose Block ended on Tick `loweredAt` is still lowering its shield on Tick `tick`, so no Attack starts:
 * `shield.lowerSeconds` of Ticks after the first one an Attack could have started on.
 */
export const shieldLowering = (loweredAt: number, tick: number, shield: WeaponShield): boolean => tick <= loweredAt + secondsToTicks(shield.lowerSeconds);

/**
 * Pressing attack starts a Wind-up in the Intent's Direction (as the Weapon has it). With back held and an enemy behind (`ctx.rearEnemy`) it
 * is a Rear Stab instead: a Thrust that plays the `RearStab` Motion, from the sword hand, at one speed whatever the Weapon's Tempo, so neither a
 * Riposte nor at an effect's `pace`. Never while Sheathed: that Punches instead (startPunch).
 * Nor while a shield-bearer lowers its shield after a Block (`shieldLowering`): attack still held then starts the Attack as that ends.
 * A Weapon with a Spin-up starts it at no charge (so does a Chain or Whiff Chain, which start here); `charge` carries an Attack
 * Feint's on, and an effect's `fullSpinUp` starts every one full. Every other Weapon's Attack carries no `charge` at all, so its state is as it always was.
 * An effect's `swingSpeed` is its `pace` from here to its end. One begun while its Fighter has a Riposte to make (`FighterState.riposte`) is it.
 * `asGiven`: a Special's own swing (a wave's), in the Intent's Direction though the Weapon may lack it, and no Riposte.
 */
export const startAttack = (f: FighterState, intent: Intent, ctx: ActionContext, charge = 0, keepHand?: boolean, asGiven = false): ActionUpdate | null => {
  if (!intent.attack || f.sheathed) return null;
  const shield = hasShield(ctx.tuning, f.weapon);
  if (shield && f.shieldLoweredAt !== undefined && shieldLowering(f.shieldLoweredAt, ctx.tick, shield)) return null;
  const weapon = weaponByName(ctx.tuning, f.weapon);
  const rear = !asGiven && intent.back === true && ctx.rearEnemy === true;
  const direction = rear ? 'Thrust' : asGiven ? intent.direction : attackDirection(weapon, intent.direction);
  const riposte = !asGiven && !rear && f.riposte !== undefined && ctx.tick <= f.riposte ? weapon.riposte?.windUp : undefined;
  const offHand = !rear && attackOffHand(f, weapon, direction, keepHand);
  const effect = effectOn(f, ctx.tuning);
  const action: AttackAction = {
    kind: 'Attack',
    direction,
    phase: 'Wind-up',
    landed: false,
    ...(weapon.spinUp ? { charge: effect?.fullSpinUp ? fullCharge(f, ctx.tuning) : charge } : {}),
    ...(offHand && { offHand: true as const }),
    ...(rear && { rear: true as const }),
    ...(!rear && effect?.swingSpeed !== undefined && { pace: effect.swingSpeed }),
    ...(riposte !== undefined && { riposte }),
  };
  ctx.emit({ type: 'AttackPhase', fighter: ctx.fighter, direction: action.direction, phase: 'Wind-up' });
  const motion = { name: motionOf(ctx.tuning, f, action), tick: 0 };
  // A Chain's blend was measured for the pace of its time: at a pace of its own, the Attack's arrives with its own Wind-up.
  if (action.pace !== undefined && f.motion.blend?.ticks !== undefined) return { action, motion, blendTicks: nextTimings(f, direction, ctx).windUpEnd + 1 };
  return { action, motion };
};

export const updateAttack: ActionHandler<AttackAction> = (as, intent, ctx) => {
  // An effect's `noRecovery`: with attack held, one swing flows into the next (but never out of a Rear Stab, which is committed).
  const flows = as.action.rear !== true && effectOn(as, ctx.tuning)?.noRecovery === true;
  const f = flows ? { ...as, action: freed(as.action) } : as;
  const a = f.action;
  const t = attackTimings(ctx.tuning, f.weapon, a.direction, a.rear);
  const tick = f.motion.tick;
  // The Weapon is lodged in the victim after a Hit: hold the pose, then play out the rest of the swing.
  if (a.lodge) return { action: { ...a, lodge: a.lodge - 1 }, motion: { name: motionOf(ctx.tuning, f, a), tick } };
  switch (a.phase) {
    case 'Wind-up': {
      // Wind-up always plays to its held pose; it then holds (playhead frozen) while attack is held.
      // A held Wind-up looks and swings exactly like a short one; only a Weapon with a Spin-up gains by it (its charge).
      // The Ticks a `windUp` Mod adds to the Wind-up (its first ones) build no charge, so a Slow Flail let go at once swings as hard as anyone's.
      // A Rear Stab never holds: it Releases as its Wind-up reaches the held pose, however long attack is held.
      const spun = a.charge === undefined || (tick < attackWindUpShift(ctx.tuning, f.weapon, a.direction, a.rear) && !effectOn(f, ctx.tuning)?.fullSpinUp) ? a : { ...a, charge: windUpCharge(f, a.charge, ctx.tuning) };
      if (tick < t.windUpEnd) return enter(f, spun, 'Wind-up', tick + 1, ctx);
      if (intent.attack && !flows && !a.rear) return enter(f, spun, 'Wind-up', tick, ctx);
      // The Tick that lets go is Release's first: the charge Released with is the last Wind-up Tick's.
      return enter(f, a, 'Release', tick + 1, ctx);
    }
    case 'Release': {
      if (tick + 1 < t.releaseEnd) return enter(f, a, 'Release', tick + 1, ctx);
      // Attack pressed again during Release, the swing having found nothing yet: queue a Whiff Chain in the Direction held now.
      // A Rear Stab is committed: no Whiff Chain out of it.
      const queued = intent.attack && !a.rear && (!a.landed || flows) ? { ...a, whiffChain: attackDirectionOf(f, intent.direction, ctx.tuning) } : a;
      return enter(f, queued, 'Recovery', tick + 1, ctx);
    }
    case 'Recovery': {
      const { whiffChain, ...rest } = a;
      // (Pressed only now, or its effect just begun, it still skips what is left of the Recovery.)
      if (flows && intent.attack) return startWhiffChain(f, whiffChain ?? attackDirectionOf(f, intent.direction, ctx.tuning), intent, ctx);
      if (whiffChain !== undefined) {
        if (intent.attack && !a.landed) return startWhiffChain(f, whiffChain, intent, ctx);
        return recover({ ...f, action: rest }, t, intent, ctx);
      }
      return recover(f, t, intent, ctx);
    }
  }
};

/** `a` with its Weapon lodged in nothing: a flowing swing cuts on through its victim. */
function freed(a: AttackAction): AttackAction {
  if (!a.lodge) return a;
  const { lodge: _lodge, ...rest } = a;
  return rest;
}

/**
 * A Whiff Chain: an Attack that landed nothing, with attack pressed again during its Release and still held as its
 * Recovery begins, skips the Recovery. The next Attack starts at once in the Direction held as Release ended, its pose
 * blending from the end of the swing straight to its held Wind-up pose, which it reaches on the usual Wind-up Tick.
 * Only one Tick of Recovery is played: the last Blade Sweep segment, into the end-of-Release pose, belongs to the old swing.
 * An effect's `noRecovery` chains every Attack so, one that landed too.
 */
function startWhiffChain(f: FighterState, direction: Direction, intent: Intent, ctx: ActionContext): ActionUpdate {
  // A Whiff Chain is always an ordinary Attack, never a Rear Stab.
  const started = startAttack(f, { ...intent, direction, back: false }, ctx)!;
  // The blend arrives as the Wind-up reaches its held pose (blend Tick 1 shows the Wind-up's Tick 0).
  return { ...started, blendTicks: nextTimings(f, direction, ctx).windUpEnd + 1 };
}

/**
 * One Tick of Recovery. Its length never changes, but holding attack during it Chains: rather than
 * playing back to guard and winding up from there, the pose blends straight from where it is to the
 * next Attack's held Wind-up pose, arriving on the very Tick it would have anyway (Recovery, the Idle
 * Tick that follows it, then the whole Wind-up). The blade is not live meanwhile, so only the pose changes.
 * Letting go drops the Chain and the Recovery plays on.
 */
function recover(f: FighterState & { readonly action: AttackAction }, t: AttackTimings, intent: Intent, ctx: ActionContext): ActionUpdate {
  const { chain, ...unchained } = f.action;
  // While Chained the playback shows the next Attack, so the Recovery's own playhead lives in the Chain.
  const tick = chain?.tick ?? f.motion.tick;
  // A Rear Stab is committed: it never Chains, so its Recovery plays out whatever is held.
  if (f.action.rear) return tick + 1 >= t.end ? { action: IDLE_ACTION, motion: IDLE_MOTION } : enter(f, unchained, 'Recovery', tick + 1, ctx);
  if (tick + 1 >= t.end) {
    // A Chain still held goes on showing the next Attack through the Idle Tick, until that Attack starts.
    const motion = chain && intent.attack ? { name: motionOf(ctx.tuning, f, chain), tick: 0 } : IDLE_MOTION;
    return { action: IDLE_ACTION, motion };
  }
  if (!intent.attack) {
    if (!chain) return enter(f, unchained, 'Recovery', tick + 1, ctx);
    // Dropping the Chain: blend back into the Recovery where it has got to.
    return { ...enter(f, unchained, 'Recovery', tick + 1, ctx), blendTicks: motionBlendTicks(ctx.tuning) };
  }
  const direction = chain?.direction ?? attackDirectionOf(f, intent.direction, ctx.tuning);
  // The Chained Attack swings with the hand it will start with (`attackOffHand`, from this Attack's).
  const offHand = chain ? chain.offHand === true : attackOffHand(f, weaponByName(ctx.tuning, f.weapon), direction);
  const next = { direction, tick: tick + 1, ...(offHand && { offHand: true as const }) };
  const action: AttackAction = { ...unchained, chain: next };
  const motion = { name: motionOf(ctx.tuning, f, next), tick: 0 };
  if (chain) return { action, motion };
  // One blend over the rest of Recovery, the Idle Tick and the next Wind-up, ending as that Wind-up reaches its held pose.
  const blendTicks = t.end - tick + 1 + nextTimings(f, direction, ctx).windUpEnd;
  return { action, motion, blendTicks };
}

/**
 * Whether the Blade Sweep between a Fighter's previous and next Tick is live:
 * the segment lies in the Release span of one Attack (entering Release,
 * during it, or leaving it into Recovery).
 */
export function attackSweepLive(prev: Action, next: Action): next is AttackAction {
  if (next.kind !== 'Attack' || next.landed) return false;
  return next.phase === 'Release' || (prev.kind === 'Attack' && prev.phase === 'Release');
}
