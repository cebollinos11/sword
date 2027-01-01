/**
 * The Bind (docs/plans/disarm.md, "The Bind"): how a Weapon is Disarmed. A Primed Blade (`primed.ts`) or an early Chamber
 * (`bindChambered`) locks the two Weapons together; the Fighter that caught the blade (its role: `Wrench`) sweeps its point round in one circle, dragging the caught blade and the arm that holds it
 * (`Caught`) along, and at the end of the circle the Weapon is torn from the hand (`disarmFighter`). Both are held in the Action `Bind`, whose
 * playhead is its Motion's: `disarm.bind.lockSeconds`, then `wrenchSeconds`, then for the Wrench alone `followSeconds`.
 *
 * The bodies play authored Motions (`BindWrench`, `BindCaught`), but the sword hands are solved each Tick (`holdBinds`) so that both blades run
 * through one moving point between the two (`bindPoint`), whatever the Weapons, Sizes and distance. They are written as the Motion's `hold`, so
 * the usual Motion Blend carries them in and out.
 *
 * Anyone else may break it: the Wrench hurt or Staggered before the circle is done, the caught Fighter goes free with its Weapon. The caught
 * one struck, its Weapon is torn away at once.
 */
import * as DMath from '../detMath';
import { pow } from '../math';
import { weaponByName, type ArenaGeometry, type SkeletonTuning, type TuningData } from '../tuning';
import { IDLE_ACTION, IDLE_MOTION, isDual } from './actions';
import { BIND_MOTIONS, bindTicks } from './actions/bind';
import { staggerFighter, type Contact } from './combat';
import { secondsToTicks } from './constants';
import { canBeDisarmed, disarmFighter, type DisarmBlow } from './disarm';
import { inDuel } from './duel';
import type { Emit, SimEvent } from './events';
import { toLocal } from './gait';
import { deadlyGround, groundBelow } from './ground';
import type { Direction } from './intent';
import { fighterTuning } from './mods';
import { followMotion, motionTargets, upperBody, type UpperBody } from './motion';
import { swingsOffHand, withPose } from './pose';
import { startSlide } from './slide';
import { specialOn, withoutSpecial } from './special';
import type { BindAction, FighterState } from './state';
import type { Vec3 } from './vec';
import { absorbs } from './wound';

type Bound = FighterState & { readonly action: BindAction };

/** The blades cross this far (m) in front of the Wrench, or halfway between the two when they stand closer than twice that. */
const CROSS_REACH = 0.95;
/** How far (m) in front of itself a sword hand is held in a Bind, how far under the crossing, and the share of its blade that may
 * reach up to it. */
const HAND_REACH = 0.38;
const CROSS_RISE = 0.35;
const BLADE_SHARE = 0.9;
/** The share of the circle's movement each sword hand makes; the blade's turn makes the rest. The caught arm is dragged further. */
const HAND_SHARE = { Wrench: 0.35, Caught: 0.7 } as const;
const TWO_HANDED_SHARE = 0.35;
/** A blade shorter than this (m: a Dagger) has too little to turn, so the hand goes round with it. */
const SHORT_BLADE = 0.6;
const SHORT_SHARE = 0.9;
/** A two-handed grip is held in toward the middle (`x`) and the chest (`z`) by these factors, so the off hand reaches it. */
const TWO_HANDED_IN = 0.3;
const TWO_HANDED_NEAR = 0.85;
/** The circle opens to its full radius over this share of the wrench. */
const OPENS = 0.3;
/** Stepping in (`stepIn`), the ground is looked at in this many places, and may rise or fall this much (m) between them. */
const STEP_CHECKS = 5;
const MAX_STEP = 0.3;
/** Following through, the Wrench's point flies on out to this many radii. */
const FOLLOW_REACH = 1.8;

const isBound = (f: FighterState | undefined): f is Bound => f !== undefined && f.action.kind === 'Bind' && inDuel(f) && f.hp > 0;

/** The caught Fighter's partner, while it still has it: the Wrench bound with Fighter `i`. */
const wrenchOf = (fighters: readonly FighterState[], i: number, caught: Bound): Bound | undefined => {
  const w = fighters[caught.action.with];
  return isBound(w) && w.action.role === 'Wrench' && w.action.with === i ? w : undefined;
};

/** Height (m, world) of a Fighter's chest as it crouches. */
function chestHeight(f: FighterState, standard: TuningData): number {
  const { skeleton, fighter } = fighterTuning(standard, f);
  return f.y + skeleton.pelvisHeight + skeleton.spine - f.crouch * fighter.crouchDepth;
}

/**
 * Where the point the blades cross at is off its middle (in radii: `right` as the Wrench sees it, and `up`), `tick` Ticks into the Bind: still in
 * the lock, then one whole circle, faster and faster, ending up on the side the Weapon will fly off to; then on outward.
 */
function circleAt(direction: Direction, tick: number, tuning: TuningData): { readonly right: number; readonly up: number } {
  const { lock, wrench, follow } = bindTicks(tuning);
  if (tick <= lock) return { right: 0, up: 0 };
  const u = Math.min(1, (tick - lock) / wrench);
  // A Left throws the Weapon to the Wrench's right, a Right to its left (`flightAlong`).
  const side = direction === 'Right' ? -1 : 1;
  const end = direction === 'Left' || direction === 'Right' ? Math.PI / 4 : Math.PI / 2;
  const angle = end - 2 * Math.PI * (1 - pow(u, 1.6));
  const over = Math.min(1, Math.max(0, tick - lock - wrench) / follow);
  const r = Math.min(1, u / OPENS) * (1 + (FOLLOW_REACH - 1) * (1 - (1 - over) ** 2));
  return { right: side * DMath.cos(angle) * r, up: DMath.sin(angle) * r };
}

/** How far (m) in front of itself `f`'s blade reaches the crossing in a Bind. */
const bindReach = (f: FighterState, tuning: TuningData): number => HAND_REACH + Math.sqrt(Math.max(0, (BLADE_SHARE * weaponByName(tuning, f.weapon).length) ** 2 - CROSS_RISE ** 2));

/**
 * The step in that a Wrench `w` makes over the lock when the guard it catches (`c`) is too short to reach the crossing from where they stand (a Dagger's
 * at the end of a sword's reach). None in the air, nor over a drop or anything deadly.
 */
function stepIn(w: FighterState, c: FighterState, arena: ArenaGeometry, tuning: TuningData): FighterState {
  const dx = c.position.x - w.position.x;
  const dz = c.position.z - w.position.z;
  const d = DMath.hypot(dx, dz);
  const short = d - bindReach(w, tuning) - bindReach(c, tuning);
  if (w.air || short <= 0) return w;
  for (let k = 1; k <= STEP_CHECKS; k++) {
    const along = (short * k) / STEP_CHECKS / d;
    const [x, z] = [w.position.x + dx * along, w.position.z + dz * along];
    const ground = groundBelow(arena, x, z, w.y + MAX_STEP);
    if (!ground || ground.y < w.y - MAX_STEP || deadlyGround(arena, x, z, ground.y)) return w;
  }
  return { ...w, slide: startSlide(dx / d, dz / d, short, bindTicks(tuning).lock) };
}

/** The point the two bound blades cross at (world), as the Wrench `w` holds it on `other`; also while it follows through. */
export function bindPoint(w: FighterState & { readonly action: BindAction }, other: FighterState, tuning: TuningData): Vec3 {
  const dx = other.position.x - w.position.x;
  const dz = other.position.z - w.position.z;
  const d = DMath.hypot(dx, dz);
  const ahead = d > 1e-6 ? { x: dx / d, z: dz / d } : { x: DMath.sin(w.facing), z: DMath.cos(w.facing) };
  // Within either blade's own reach, the Wrench's first, so a Dagger touches too.
  const out = Math.min(bindReach(w, tuning), Math.max(Math.min(CROSS_REACH, d / 2), d - bindReach(other, tuning)));
  const { right, up } = circleAt(w.action.direction, w.motion.tick, tuning);
  const r = tuning.disarm.bind.radius;
  // The right of (x, z) is (-z, x) (`rightOf`).
  return {
    x: w.position.x + ahead.x * out - ahead.z * right * r,
    y: (chestHeight(w, tuning) + chestHeight(other, tuning)) / 2 + up * r,
    z: w.position.z + ahead.z * out + ahead.x * right * r,
  };
}

/** World `p` in the frame `f`'s Motions are authored in: its own, before its crouch lowers the hands and its look swings them (`applyCrouch`, `solveSkeleton`). */
function toMotionFrame(f: FighterState, p: Vec3, hipY: number, skeleton: SkeletonTuning, crouchDepth: number): Vec3 {
  const { x, z } = toLocal(p, f);
  const drop = f.crouch * crouchDepth;
  const pivot = hipY - drop + skeleton.spine;
  const y = p.y - f.y - pivot;
  const c = DMath.cos(f.pitch);
  const s = DMath.sin(f.pitch);
  return { x, y: y * c - z * s + pivot + drop, z: y * s + z * c };
}

/** `f`'s upper body with the blade it is bound by run through world point `p`, `rest` being where that point is with the circle not begun. */
function heldThrough(f: Bound, p: Vec3, rest: Vec3, standard: TuningData): UpperBody {
  const tuning = fighterTuning(standard, f);
  const targets = motionTargets(tuning, f.weapon, f.motion.name, f.motion.tick);
  const own = (v: Vec3) => toMotionFrame(f, v, targets.hip.y, tuning.skeleton, tuning.fighter.crouchDepth);
  const [to, from] = [own(p), own(rest)];
  // Both hands on a two-handed grip reach less far: it is held before the chest, and the blade turns more instead.
  const { length, grip } = weaponByName(tuning, f.weapon);
  const twoHanded = grip === 'twoHanded';
  const share = length < SHORT_BLADE ? SHORT_SHARE : twoHanded ? TWO_HANDED_SHARE : HAND_SHARE[f.action.role];
  const off = swingsOffHand(f, isDual(tuning, f.weapon));
  const { position: authored } = targets.rightHand;
  const base = twoHanded ? { x: authored.x * TWO_HANDED_IN, y: authored.y, z: authored.z * TWO_HANDED_NEAR } : authored;
  const position = { x: (off ? -base.x : base.x) + (to.x - from.x) * share, y: base.y + (to.y - from.y) * share, z: base.z + (to.z - from.z) * share };
  const [ax, ay, az] = [to.x - position.x, to.y - position.y, to.z - position.z];
  const DEG = 180 / Math.PI;
  const hand = { position, rotation: { x: -DMath.atan2(ay, DMath.hypot(ax, az)) * DEG, y: DMath.atan2(ax, az) * DEG, z: 0 } };
  if (!off) return { ...upperBody(targets), rightHand: hand };
  // The off sword is the one caught, its rotation written for the mirror image (`solveSkeleton`); the sword hand stays in its guard.
  return { ...upperBody(targets), rightHand: motionTargets(tuning, f.weapon, IDLE_MOTION.name, 0).rightHand, leftHand: { position, rotation: { ...hand.rotation, y: -hand.rotation.y } } };
}

/** `f` turned to face `to`, evenly over what is left of the lock. */
function squareUp(f: Bound, to: FighterState, tuning: TuningData): number {
  const { lock } = bindTicks(tuning);
  const left = Math.max(1, lock - f.motion.tick + 1);
  const delta = DMath.atan2(to.position.x - f.position.x, to.position.z - f.position.z) - f.facing;
  const short = delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI));
  const facing = f.facing + short / left;
  return facing - 2 * Math.PI * Math.round(facing / (2 * Math.PI));
}

/**
 * The bound Fighters after their Actions moved on this Tick and before their Skeletons are solved: each faces the other, its blade through the
 * point the two cross at. Those frozen by Hit-stop (`before`) stay as they are.
 */
export function holdBinds(before: readonly FighterState[], fighters: readonly FighterState[], tuning: TuningData): readonly FighterState[] {
  if (!fighters.some((f) => f.action.kind === 'Bind')) return fighters;
  return fighters.map((f, i) => {
    if (!isBound(f) || before[i]!.hitStop) return f;
    const other = fighters[f.action.with];
    // Its partner gone, the Bind is broken at the end of the Tick; the Wrench's follow-through needs only where it stands.
    const wrench = f.action.role === 'Wrench' ? f : wrenchOf(fighters, i, f);
    if (!other || !wrench) return f;
    const facing = squareUp(f, other, tuning);
    const caught = f.action.role === 'Wrench' ? other : f;
    const rest = bindPoint({ ...wrench, motion: { name: wrench.motion.name, tick: 0 } }, caught, tuning);
    const turned: Bound = { ...f, facing };
    return { ...turned, motion: { ...f.motion, hold: heldThrough(turned, bindPoint(wrench, caught, tuning), rest, tuning) } };
  });
}

/** `f` begins its side of a Bind with Fighter `other`, its blade coming in from wherever it was over the lock. */
function bound(f: FighterState, role: BindAction['role'], other: number, direction: Direction, standard: TuningData, chamber = false): FighterState {
  const tuning = fighterTuning(standard, f);
  const offHand = swingsOffHand(f, isDual(tuning, f.weapon));
  const { blockImpact: _impact, slide: _slide, ...rest } = f;
  const action: BindAction = { kind: 'Bind', role, with: other, direction, ...(offHand && { offHand: true as const }), ...(chamber && { chamber: true as const }) };
  const name = BIND_MOTIONS[role];
  const hold = upperBody(motionTargets(tuning, f.weapon, name, 0));
  return withPose({ ...rest, action, motion: followMotion(tuning, f.weapon, f.motion, { name, tick: 0, hold }, bindTicks(tuning).lock) }, standard);
}

/** The blade a Bind catches: `attacker`'s (or, `guard`, the one that Blocked), by Fighter `defender`'s own (its Block's or Attack's `direction`), where they met. */
export interface Catch {
  readonly attacker: number;
  readonly defender: number;
  /** The attacker as the blow met it, which knows the hand it swung with. */
  readonly swung: FighterState;
  readonly direction: Direction;
  readonly point: Vec3;
  /** An early Chamber caught it, rather than a Primed Blade. */
  readonly chamber?: true;
  /** The blade caught did not swing: it Blocked the Attack of the one that catches it. */
  readonly guard?: true;
}

/**
 * Fighters with the blade of `c` caught: locked in a Bind when its wielder is only stopped by it, or Blocked with it (`guard`) (`Bind` event). One that another blow already sent
 * reeling this Tick cannot be held: its Weapon is struck away there and then. The same Fighters when there is nothing to strike away, it is
 * already in a Bind, or it is invulnerable (`absorbs`): its blow is stopped, and no more.
 */
export function catchBlade(fighters: readonly FighterState[], c: Catch, tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  const { attacker, defender, swung, direction, point } = c;
  const { action } = fighters[attacker]!;
  if (action.kind === 'Bind' || !canBeDisarmed(fighters[attacker]!) || absorbs(fighters[attacker]!, tuning)) return fighters;
  if (action.kind !== 'Whirlwind' && !(action.kind === 'Stagger' && (action.cause === 'Blocked' || action.cause === 'Chambered')) && !(c.guard && action.kind === 'Block')) {
    const struck = disarmFighter(fighters, attacker, defender, tick, arena, tuning, emit, blowOf(c, point, tuning));
    return fighters.map((f, i) => (i === attacker ? struck : f));
  }
  emit({ type: 'Bind', fighter: defender, caught: attacker, point });
  return fighters.map((f, i) => {
    if (i === defender) {
      const wrench = bound(f, 'Wrench', attacker, direction, tuning, c.chamber);
      return c.guard ? stepIn(wrench, fighters[attacker]!, arena, tuning) : wrench;
    }
    if (i !== attacker) return f;
    const caught = bound(f, 'Caught', defender, direction, tuning) as Bound;
    if (!swingsOffHand(swung, isDual(tuning, swung.weapon))) return caught;
    return withPose({ ...caught, action: { ...caught.action, offHand: true } }, tuning);
  });
}

/** The blow that strikes the Weapon away: a Primed Blade sends it `disarm.primedDistance`, and says so; an early Chamber `disarm.distance`. */
const blowOf = ({ direction, chamber }: Pick<BindAction, 'direction' | 'chamber'>, point: Vec3, tuning: TuningData): DisarmBlow =>
  chamber ? { point, direction } : { point, direction, distance: tuning.disarm.primedDistance, primed: true };

/**
 * The Binds of this Tick's early Chambers: every Attack a Chamber landed on (`contacts`, judged against `before`, the Fighters as they were when
 * it did) whose chamberer pressed within its first `chamber.disarmSeconds` (`AttackAction.chamberedEarly`) is caught by it (`catchBlade`), the
 * chamberer's own Attack ending in the Bind. Of several, the first catches it. A chamberer that is itself struck this Tick, or
 * has caught another, holds nothing: that is a Chamber and no more. One felled this Tick keeps its Weapon.
 */
export function bindChambered(before: readonly FighterState[], fighters: readonly FighterState[], contacts: readonly Contact[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  let out = fighters;
  for (const c of contacts) {
    if (!('chambered' in c) || !c.chambered) continue;
    const swung = before[c.attacker]!;
    const chamberer = out[c.defender]!;
    if (swung.action.kind !== 'Attack' || swung.action.landed || !swung.action.chamberedEarly?.includes(c.defender)) continue;
    if (chamberer.action.kind !== 'Attack' || chamberer.hp <= 0) continue;
    out = catchBlade(out, { attacker: c.attacker, defender: c.defender, swung, direction: chamberer.action.direction, point: c.point, chamber: true }, tick, arena, tuning, emit);
  }
  return out;
}

/** `f` let go of a Bind: Idle. */
function released(f: FighterState, tuning: TuningData): FighterState {
  return withPose({ ...f, action: IDLE_ACTION, motion: followMotion(fighterTuning(tuning, f), f.weapon, f.motion, IDLE_MOTION) }, tuning);
}

/** Whether this Tick's `events` did damage to Fighter `i` (armour may soak it without a Stagger). */
const hurt = (events: readonly SimEvent[], i: number): boolean =>
  events.some((e) => (e.type === 'Hit' || e.type === 'DaggerHit' || e.type === 'PunchLanded' || e.type === 'KickLanded' || e.type === 'ShockHit') && e.defender === i && e.damage > 0);

/**
 * The Binds after this Tick's blows (`events`). One whose circle is done, or whose caught Fighter was struck, tears the Weapon away: it flies
 * off, its owner Staggers back (cause Disarmed), and a Primed Blade that did it is spent. One whose Wrench was struck, or fell, is
 * broken: the caught Fighter goes free, Weapon in hand, and a Primed Blade stays on.
 */
export function resolveBinds(fighters: readonly FighterState[], events: readonly SimEvent[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  if (!fighters.some((f) => f.action.kind === 'Bind')) return fighters;
  const out = fighters.slice();
  const { lock, wrench } = bindTicks(tuning);
  const blows = events.slice();
  for (let i = 0; i < out.length; i++) {
    const f = out[i]!;
    if (!isBound(f)) continue;
    if (f.action.role === 'Caught') {
      const w = wrenchOf(out, i, f);
      if (w && !hurt(blows, f.action.with)) continue;
      out[i] = released(f, tuning);
      if (w) out[f.action.with] = released(w, tuning);
    }
  }
  for (let i = 0; i < out.length; i++) {
    const w = out[i]!;
    if (!isBound(w) || w.action.role !== 'Wrench' || w.action.torn) continue;
    const c = w.action.with;
    const caught = out[c];
    const held = isBound(caught) && caught.action.with === i;
    if (held && w.motion.tick < lock + wrench) continue;
    // A Primed Blade that went off half way (its Weapon changed) has nothing left to tear with.
    if ((!w.action.chamber && !specialOn(w, 'primed', tuning)) || !caught || !canBeDisarmed(caught) || (!held && !hurt(blows, c))) {
      out[i] = released(w, tuning);
      continue;
    }
    const blow: DisarmBlow = { ...blowOf(w.action, bindPoint(w, caught, tuning), tuning), wrenched: true };
    const reeling = held ? pushedBack(staggerFighter(caught, c, 'Disarmed', tuning, emit), w, tuning) : caught;
    out[c] = disarmFighter(out.map((f, k) => (k === c ? reeling : f)), c, i, tick, arena, tuning, emit, blow);
    // Torn loose early, the Wrench goes straight to its follow-through.
    out[i] = { ...(w.action.chamber ? w : withoutSpecial(w)), action: { ...w.action, torn: true }, motion: { ...w.motion, tick: Math.max(w.motion.tick, lock + wrench) } };
  }
  return out;
}

/** `f` stumbling back from the Wrench `w` (on the ground; in the air it flies on). */
function pushedBack(f: FighterState, w: FighterState, tuning: TuningData): FighterState {
  if (f.air) return f;
  const dx = f.position.x - w.position.x;
  const dz = f.position.z - w.position.z;
  const d = DMath.hypot(dx, dz) || 1;
  const { pushDistance, pushSeconds } = tuning.disarm.bind;
  return { ...f, slide: startSlide(dx / d, dz / d, pushDistance, Math.max(1, secondsToTicks(pushSeconds))) };
}
