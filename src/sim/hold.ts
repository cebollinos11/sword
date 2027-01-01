/**
 * Holds (docs/plans/specials.md, kind `hold`; ADR 0039): one Fighter, the Holder, catches another, lifts it, carries it and throws it. Both are in the Action
 * `Hold`, each naming the other (`with`). `src/sim/actions/hold.ts` runs the Holder's clock; here is what is between the two:
 *
 * - **The catch** (`resolveGrabs`): as a Holder reaches out, the nearest enemy before it, within `reach`, on its level with no Wall between. Every hold catches by
 *   one rule (`grabbable`): whoever stands, is in the air or is knocked down, in any phase of it; a Duck gets under it, and no Block stops it. A blow that breaks the reach the same Tick does. So do armour, a Buckler Rim and an invulnerable effect, each in its own way.
 * - **Where the held body is** (`placeHeld`): where the Holder's solved pose has it, every Tick: its waist in the two hands, in the left alone, or on the Weapon's Head. That is a
 *   pure function of the Holder, kept out of Walls and from under ceilings (`placeFor`). It has no walk, collision, ground or Gait of its own.
 * - **The throw** (`placeHeld`): it leaves in a Knockdown in the air, pushed by its thrower (`knockedBy`), so it bowls over whoever it meets as any such body
 *   does. Its Landing is a blow of the thrower's (`resolveSlams`): the fall and the Special's `landDamage` together, once.
 * - **The end of it** (`resolveHolds`): a wounding blow on the Holder, or anything else that ends either side, drops the held one beside it, unhurt and free.
 *
 * Nothing touches the held one meanwhile, friend or foe (`canBeStruck`), and it shields nobody: blades pass it by and reach the Holder.
 */
import * as DMath from '../detMath';
import { holdMotions, isGiant, sizedTuning, weaponByName, type ArenaGeometry, type HoldSpecial, type TuningData } from '../tuning';
import { FALL_ACTION, FALL_MOTION, holdOf, holdTimings, IDLE_ACTION, idleMotionFor, KNOCKDOWN_MOTION, lyingTick, throwsNow } from './actions';
import { landing } from './air';
import { resists, rewardKill } from './combat';
import { ducks, emitDucked, stoodUp, withDucking } from './duck';
import { inDuel } from './duel';
import { hurt, type Emit, type SimEvent } from './events';
import { CROUCHED, footHome } from './gait';
import { blockedAt, ceilingAbove, deadlyGround, groundBelow, outOfArena, pushOutOfWalls, sweepOutOfWalls, wallCrossing } from './ground';
import { bareMods } from './inventory';
import { fighterTuning, modsOf } from './mods';
import { followMotion, playbackTargets, type PoseTargets } from './motion';
import { poiseLeft, spendPoise } from './poise';
import { fighterPose, withPose } from './pose';
import { specialShare } from './special';
import type { FighterState, HeldAction, HolderAction, MotionPlayback, Vec2 } from './state';
import { add, cross, lerp, normalize, scale, sub, type Vec3 } from './vec';
import { absorbs, wound } from './wound';

type Holding = FighterState & { readonly action: HolderAction & { readonly with: number } };
type Held = FighterState & { readonly action: HeldAction };

/** The most a Weapon reaches from its wielder's middle, beyond its own length (m): the arm, and with nothing in hand the victim's own body. */
const ARM_REACH = 0.8;
const BARE_REACH = 0.35;
/** How far along the blade (0 at the hand, 1 at the tip) the Weapon's Head holds a body. */
const HOOK_AT = 0.92;
/** The two stand on one level if their feet are no further apart than this share of a body's height. */
const LEVEL = 0.4;
/** ...but one in the air is caught with its feet up to this share of a body's height above the Holder's: any tapped Jump, Backflip or Cartwheel, not the top of a long Jump. A Holder in a Jump reaches as far down. */
const AIR_LEVEL = 1;
/** Whether `h` is off the ground without having jumped (walked or pushed off a ledge): it catches nobody, and drops whom it holds as it Falls. */
const tipped = (h: FighterState): boolean => h.air !== undefined && !h.air.jumped;
/** Ticks the held one takes from where it was caught into the grip. */
const PULL_TICKS = 12;
/** Ticks one picked up off its back takes to come round into the held pose: longer than the pull, so that it swings up about the grip. */
const PICK_UP_TICKS = 24;
/** Ticks a thrown body takes to lie flat in the air, and a dropped one to stand up. */
const TUMBLE_TICKS = 26;
const RIGHT_TICKS = 14;
/** Ticks a body thrown skids on after its Landing, slowing to a stop. */
const SKID_TICKS = 18;

const isHeld = (f: FighterState | undefined): f is Held => f !== undefined && f.action.kind === 'Hold' && f.action.role === 'Held' && inDuel(f);
const isHolding = (f: FighterState | undefined): f is Holding => f !== undefined && f.action.kind === 'Hold' && f.action.role === 'Holder' && f.action.with !== undefined && inDuel(f) && f.hp > 0;

/** The Fighter that holds Fighter `i`, while it still does. */
function holderOf(fighters: readonly FighterState[], i: number): Holding | undefined {
  const f = fighters[i];
  const h = isHeld(f) ? fighters[f.action.with] : undefined;
  return isHolding(h) && h.action.with === i ? h : undefined;
}

/** How far (m) `special` catches in the hands of `f`: its `reach` (by the left hand alone, for every unit of its height), or if its Weapon holds, no further than that Weapon gets to. */
export function holdReach(f: Pick<FighterState, 'weapon' | 'sheathed' | 'size'>, special: HoldSpecial, tuning: TuningData): number {
  if (special.by === 'hands') return special.reach;
  if (special.by === 'offHand') return special.reach * (f.size?.height ?? 1);
  return Math.min(special.reach, ARM_REACH + (f.sheathed ? BARE_REACH : weaponByName(sizedTuning(tuning, f.size), f.weapon).length));
}

/**
 * The one rule for whom any hold may catch, whatever does the catching: standing, in the air, or anywhere in a Knockdown (falling, thrown or pushed, lying, rolling,
 * getting up), so a friend's Kick sets one up. Not one crouched under it (past half, on the ground, on its own feet), nor in a Bind or another hold. Asked of a Fighter by
 * the Simulation (`catchable`), and by an AI of what it sees.
 */
export const grabbable = ({ action, crouch, airborne }: { readonly action: FighterState['action']; readonly crouch: number; readonly airborne: boolean }): boolean =>
  (action.kind === 'Knockdown' || airborne || crouch < CROUCHED) && action.kind !== 'Bind' && !(action.kind === 'Hold' && action.with !== undefined);

/** Whether a hold could catch `f` now (a giant is too big for any). (Its place is `catchDistance`'s; armour, a Buckler Rim and the like are asked once it is caught.) */
export const catchable = (f: FighterState): boolean => inDuel(f) && f.hp > 0 && !isGiant(f.size) && grabbable({ action: f.action, crouch: f.crouch, airborne: f.air !== undefined });

/** How far off (m) Fighter `f` is for the hold of `h`, or null where it cannot catch it. */
function catchDistance(h: FighterState, f: FighterState, special: HoldSpecial, arena: ArenaGeometry, tuning: TuningData): number | null {
  if (f.team === h.team || !catchable(f)) return null;
  const { height, radius } = tuning.fighter;
  const up = f.y - h.y;
  if (up < -height * (h.air ? AIR_LEVEL : LEVEL) || up > height * (f.air ? AIR_LEVEL : LEVEL)) return null;
  const dx = f.position.x - h.position.x;
  const dz = f.position.z - h.position.z;
  // A stouter body is met sooner.
  const distance = DMath.hypot(dx, dz) - (sizedTuning(tuning, f.size).fighter.radius - radius);
  if (distance > holdReach(h, special, tuning)) return null;
  const d = DMath.hypot(dx, dz);
  if (d > 0 && (dx * DMath.sin(h.facing) + dz * DMath.cos(h.facing)) / d < DMath.cos((special.arc * Math.PI) / 180)) return null;
  const middle = (o: FighterState): Vec3 => ({ x: o.position.x, y: o.y + height / 2, z: o.position.z });
  return wallCrossing(middle(h), middle(f), arena) ? null : distance;
}

/** The nearest Fighter the hold of `h` catches where they all stand; -1 for none. Two just as near: neither, so no Fighter's place in the order decides. */
function reachesFor(fighters: readonly FighterState[], h: FighterState, special: HoldSpecial, arena: ArenaGeometry, tuning: TuningData): number {
  let nearest = Infinity;
  let at = -1;
  fighters.forEach((f, i) => {
    if (f === h) return;
    const d = catchDistance(h, f, special, arena, tuning);
    if (d === null || d > nearest) return;
    at = d === nearest ? -1 : i;
    nearest = d;
  });
  return at;
}

/** `f` missing: straight to the Recovery of its reach. */
function missed(f: FighterState & { readonly action: HolderAction }, i: number, tuning: TuningData, emit: Emit): FighterState {
  const own = fighterTuning(tuning, f);
  const { releaseEnd } = holdTimings(own, f.weapon, holdOf(f.action, tuning));
  emit({ type: 'HoldPhase', fighter: i, name: f.action.name, phase: 'Recovery' });
  return withPose({ ...f, action: { ...f.action, phase: 'Recovery' }, motion: followMotion(own, f.weapon, f.motion, { name: f.motion.name, tick: releaseEnd }) }, tuning);
}

/** Whether `h` reaches out for someone this Tick. */
const reachesOut = (h: FighterState): h is FighterState & { readonly action: HolderAction } =>
  h.action.kind === 'Hold' && h.action.role === 'Holder' && h.action.phase === 'Release' && inDuel(h) && h.hp > 0 && !tipped(h) && !h.hitStop;

/** Once the holds of a Tick have caught whom they catch: whoever crouches under a reach that would have them standing is noted on it, and has Ducked it when it ends with nobody. */
export function duckHolds(fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  return fighters.map((h) => {
    const a = h.action;
    if (a.kind !== 'Hold' || a.role !== 'Holder') return h;
    const before = a.ducking ?? [];
    if (a.phase === 'Recovery') for (const i of before) emitDucked(fighters, i, fighters.indexOf(h), tuning, emit);
    const now = reachesOut(h) ? fighters.flatMap((f, i) => (before.includes(i) || (ducks(f) && catchDistance(h, stoodUp(f), holdOf(a, tuning), arena, tuning) !== null) ? [i] : [])) : a.phase === 'Release' ? before : [];
    const action = withDucking(a, now);
    return action === a ? h : { ...h, action };
  });
}

/**
 * The holds that catch someone this Tick, once every blow of it has done what it does (`fighters`): a reach that a blow ended catches nobody. All are judged
 * at once, so the order of the Fighters never counts. A Fighter two reach for goes to the nearer (to neither, if as near); one that is itself reached for
 * catches nobody, so two that reach for each other both come away with nothing, for as long as they do.
 *
 * Then what is caught may still not come: one whose effect is invulnerable is not held; armour with Poise left spends what a Heavy Blow costs it
 * and is not lifted, unless that breaks it; a Buckler Rim keeps its feet by its chance. The Holder has then missed, and its Rage is its own still.
 */
export function resolveGrabs(fighters: readonly FighterState[], tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit, seed: number): readonly FighterState[] {
  const reaching = fighters.flatMap((h, i) => {
    if (!reachesOut(h)) return [];
    const special = holdOf(h.action, tuning);
    const caught = reachesFor(fighters, h, special, arena, tuning);
    return caught < 0 ? [] : [{ by: i, caught, special, distance: catchDistance(h, fighters[caught]!, special, arena, tuning)! }];
  });
  if (reaching.length === 0) return fighters;
  const reachedFor = new Set(reaching.map((r) => r.caught));
  const free = reaching.filter((r) => !reachedFor.has(r.by));
  const out = fighters.slice();
  for (const r of free) {
    if (free.some((o) => o !== r && o.caught === r.caught && o.distance <= r.distance)) continue;
    const h = out[r.by] as FighterState & { readonly action: HolderAction };
    let f = out[r.caught]!;
    const down = f.action.kind === 'Knockdown';
    const point = down ? gripOf(f, tuning) : { x: f.position.x, y: f.y + sizedTuning(tuning, f.size).fighter.height * 0.6, z: f.position.z };
    let kept = absorbs(f, tuning);
    if (!kept && poiseLeft(f, tick, tuning) > 0) {
      const { fighter, soaked } = spendPoise(f, r.caught, true, point, tick, tuning, emit);
      f = out[r.caught] = fighter;
      kept = soaked;
    }
    if (!kept && resists(f, r.caught, seed)) {
      emit({ type: 'KnockdownResisted', fighter: r.caught, point });
      kept = true;
    }
    if (kept) {
      out[r.by] = missed(h, r.by, tuning, emit);
      continue;
    }
    emit({ type: 'Grab', fighter: r.by, caught: r.caught, name: r.special.name, point });
    emit({ type: 'HoldPhase', fighter: r.by, name: r.special.name, phase: 'Lift' });
    const names = holdMotions(r.special);
    const begin = (o: FighterState, action: HolderAction | HeldAction, name: string): FighterState => {
      // Whatever flight, push or throw it was in ends here, its Landing with it: this hold has it now. (A hook's rope lets go of it by itself: `resolveHooks`.)
      // Only a Holder that jumped flies on, its victim with it.
      const { air, slide: _slide, blockImpact: _impact, hitStop: _stop, knockedBy: _chain, bowled: _bowled, thrown: _thrown, ...rest } = o;
      const own = fighterTuning(tuning, o);
      // One picked up off its back comes round as it is drawn in, by the short way.
      const motion = o.action.kind === 'Knockdown' ? letGoInto(o, name, 0, playbackTargets(own, o.weapon, { name, tick: 0 }).body?.tilt ?? 0, PICK_UP_TICKS, own) : followMotion(own, o.weapon, o.motion, { name, tick: 0 });
      return withPose({ ...rest, ...(air && action.role === 'Holder' && { air }), action, motion }, tuning);
    };
    out[r.by] = begin(h, { kind: 'Hold', role: 'Holder', name: r.special.name, phase: 'Lift', with: r.caught }, names.lift);
    out[r.caught] = begin(f, { kind: 'Hold', role: 'Held', name: r.special.name, with: r.by }, names.heldLift);
  }
  return out;
}

/** Where the Holder `h` holds a body, as its solved pose has it: between its hands, in its left one, or at its Weapon's Head. */
export function holdPoint(h: FighterState, special: HoldSpecial, tuning: TuningData): Vec3 {
  const { joints, blade } = fighterPose(h, tuning);
  if (special.by === 'offHand') return joints.leftHand;
  return special.by === 'weapon' && !h.sheathed ? lerp(blade.hilt, blade.tip, HOOK_AT) : lerp(joints.leftHand, joints.rightHand, 0.5);
}

/** The point of `f`'s own body it is held by: its belly, halfway up its torso. */
export function gripOf(f: FighterState, tuning: TuningData): Vec3 {
  const { pelvis, chest, leftShoulder, rightShoulder } = fighterPose(f, tuning).joints;
  const front = normalize(cross(sub(chest, pelvis), sub(rightShoulder, leftShoulder)));
  return add(lerp(pelvis, chest, 0.5), scale(front, sizedTuning(tuning, f.size).hitZones.torso.radius));
}

/** Wrap a yaw into (-π, π]. */
const wrapYaw = (a: number): number => a - 2 * Math.PI * Math.ceil((a - Math.PI) / (2 * Math.PI));

/** Where a body in `h`'s hold may be, if it was let go there: over ground, inside no Wall, rise or ceiling. */
interface Spot {
  readonly position: Vec2;
  readonly y: number;
}

/**
 * The place nearest `to` (at height `y`) for a body `f` in the hold of `h` that it could be let go at: on the way there from the Holder's own feet, which are
 * always such a place, up to the first Wall (or shut Door); under any ceiling; over ground, and not inside a rise of it. With `landing`, ground the
 * Holder could step onto from where it stands (in a Jump, from the ground under it), that kills nobody.
 */
function placeFor(h: FighterState, f: FighterState, to: Vec2, y: number, arena: ArenaGeometry, tuning: TuningData, landing = false): Spot {
  const own = sizedTuning(tuning, f.size);
  const { stepUp } = own.fall;
  const from = h.position;
  const stands = h.air ? (groundBelow(arena, from.x, from.z, h.y + stepUp)?.y ?? h.y) : h.y;
  const swept = pushOutOfWalls(sweepOutOfWalls(from, h.y, to, h.y, arena, own), h.y, arena, own);
  for (let k = 4; k > 0; k--) {
    const position = k === 4 ? swept : { x: from.x + ((swept.x - from.x) * k) / 4, z: from.z + ((swept.z - from.z) * k) / 4 };
    const ground = groundBelow(arena, position.x, position.z, h.y + stepUp);
    if (!ground || (arena.radius !== undefined && DMath.hypot(position.x, position.z) > arena.radius - own.fighter.radius)) continue;
    if (landing && (ground.y < stands - stepUp || deadlyGround(arena, position.x, position.z, ground.y))) continue;
    const under = underCeiling(arena, position, h.y, Math.max(y, ground.y), own);
    if (under < ground.y || blockedAt(arena, position.x, position.z, under, own)) continue;
    return { position, y: under };
  }
  return { position: from, y: underCeiling(arena, from, h.y, Math.max(y, h.y), own) };
}

/** `y`, or as high under the first ceiling a body lifted to it at `p` from feet at `from` meets as its head allows. */
function underCeiling(arena: ArenaGeometry, p: Vec2, from: number, y: number, tuning: TuningData): number {
  const ceiling = y > from ? ceilingAbove(arena, p.x, p.z, from, y, tuning) : null;
  return ceiling === null ? y : Math.max(from, ceiling - tuning.fighter.height);
}

/** `f` with its feet hanging where its Motion has them. */
const hanging = (f: FighterState, tuning: TuningData): FighterState => {
  const home = footHome(tuning, f.weapon, f.motion, f);
  return { ...f, gait: { left: { planted: home.left, y: f.y, step: null }, right: { planted: home.right, y: f.y, step: null } } };
};

/** `turn` (degrees) as near `to` as whole turns bring it. */
const nearest = (turn: number, to: number): number => turn - 360 * Math.round((turn - to) / 360);

/** The Motion of a body let go (or picked up off its back): `name` from `tick`, blended over `ticks` out of the pose it was held in, by the short way round to lying `tilt` degrees back. */
function letGoInto(f: FighterState, name: string, tick: number, tilt: number, ticks: number, tuning: TuningData): MotionPlayback {
  const held = playbackTargets(tuning, f.weapon, f.motion);
  const { body } = held;
  const from: PoseTargets = body ? { ...held, body: { ...body, tilt: nearest(body.tilt, tilt), ...(body.roll !== undefined && { roll: nearest(body.roll, 0) }), ...(body.side !== undefined && { side: nearest(body.side, 0) }) } } : held;
  return { name, tick, blend: { from, tick: 1, ticks } };
}

/** `f`, let go in the air at `spot`, moving at `velocity`. */
function inAir(f: FighterState, { position, y }: Spot, velocity: Vec3): FighterState {
  const { slide: _slide, ...rest } = f;
  return { ...rest, position, y, air: { vx: velocity.x, vz: velocity.z, vy: velocity.y, peakY: y, ticks: 0, jumped: false } };
}

/** `f` dropped by `h`: upright and free, falling the last of the way to its feet beside it. */
function dropped(h: FighterState, f: FighterState, arena: ArenaGeometry, tuning: TuningData): FighterState {
  const own = fighterTuning(tuning, f);
  const free = inAir(f, placeFor(h, f, f.position, f.y, arena, tuning, true), { x: 0, y: 0, z: 0 });
  return withPose(hanging({ ...free, action: FALL_ACTION, motion: letGoInto(f, FALL_MOTION, 0, 0, RIGHT_TICKS, own) }, own), tuning);
}

/** `f` thrown by `h` (Fighter `by`) from where it has it: off in a Knockdown, by the Special's own numbers. */
function thrown(h: FighterState, by: number, f: FighterState, special: HoldSpecial, tuning: TuningData): FighterState {
  const own = fighterTuning(tuning, f);
  const { throwForward, throwUp, landDamage } = special;
  const mods = h.sheathed ? bareMods(tuning, h) : modsOf(h);
  const flying = inAir(f, f, { x: DMath.sin(h.facing) * throwForward, y: throwUp, z: DMath.cos(h.facing) * throwForward });
  return {
    ...flying,
    action: { kind: 'Knockdown', phase: 'Down', ticks: 0, guard: null },
    motion: letGoInto(f, KNOCKDOWN_MOTION, lyingTick(own, f.weapon), 90, TUMBLE_TICKS, own),
    knockedBy: by,
    bowled: true,
    thrown: { by, damage: landDamage * specialShare(h, tuning) * mods.damage, from: h.air?.launchY ?? h.y },
  };
}

/**
 * The held Fighters of this Tick, once everyone else has moved and been posed (`fighters`; `before`: last Tick's): each hangs where its Holder's pose has it, its
 * own Motion in step with the Holder's; or is thrown, on the Tick the Holder lets go. It is drawn into the grip over the first `PULL_TICKS`. One whose
 * Holder is frozen by Hit-stop hangs still with it, and one whose Holder is gone is dropped (while the Duel is on, `resolveHolds` has seen to it before).
 */
export function placeHeld(before: readonly FighterState[], fighters: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  if (!fighters.some(isHeld)) return fighters;
  return fighters.map((f, i) => {
    if (!isHeld(f)) return f;
    const by = f.action.with;
    const [was, h] = [before[by]!, fighters[by]!];
    const lets = throwsNow(was.action, h.action) && was.action.kind === 'Hold' && was.action.with === i;
    if (!lets && !holderOf(fighters, i)) {
      emit({ type: 'HoldEnd', fighter: by, released: i, dropped: true });
      return dropped(h, f, arena, tuning);
    }
    if (was.hitStop) return before[i]!;
    const own = fighterTuning(tuning, f);
    const special = holdOf(f.action, tuning);
    const { heldLift, heldCarry, heldThrow } = holdMotions(special);
    const { phase, carried = 0 } = h.action as HolderAction;
    const name = phase === 'Lift' ? heldLift : phase === 'Carry' ? heldCarry! : heldThrow;
    // Its playhead is its Holder's (carried, it goes round and round); how far its own blend has come is its own.
    const tick = phase === 'Carry' ? carried : h.motion.tick;
    const motion = f.motion.name === name ? { ...f.motion, tick } : followMotion(own, f.weapon, f.motion, { name, tick });
    const left = phase === 'Lift' ? Math.max(1, PULL_TICKS - h.motion.tick) : 1;
    const eased = { facing: wrapYaw(f.facing + wrapYaw(h.facing + Math.PI - f.facing) / left), pitch: f.pitch * (1 - 1 / left), crouch: f.crouch * (1 - 1 / left) };
    const turned = hanging({ ...f, ...eased, motion }, own);
    // Posed where it is, then moved so that its waist is in the grip.
    const [to, grip] = [holdPoint(h, special, tuning), gripOf(turned, tuning)];
    const at = { x: f.position.x + (to.x - grip.x) / left, z: f.position.z + (to.z - grip.z) / left };
    const spot = placeFor(h, f, at, f.y + (to.y - grip.y) / left, arena, tuning);
    const placed = { ...turned, ...spot };
    if (!lets) return withPose(hanging(placed, own), tuning);
    emit({ type: 'HoldEnd', fighter: by, released: i, dropped: false });
    return withPose(hanging(thrown(h, by, placed, special, tuning), own), tuning);
  });
}

/** `h` with nothing in its hold any more: Idle. */
const idled = (h: FighterState, tuning: TuningData): FighterState => withPose({ ...h, action: IDLE_ACTION, motion: followMotion(fighterTuning(tuning, h), h.weapon, h.motion, { name: idleMotionFor(h), tick: 0 }) }, tuning);

/**
 * The holds that end with this Tick, after its blows (`events`) and Deaths: one whose Holder was wounded, whatever that did to it, or that either side is no
 * longer in. The held one is dropped, and a Holder the blow left in its hold is Idle. A hold begun this very Tick (not in
 * `before`) has met no blow yet. So no Tick ends with a Fighter held by nobody, or a Holder holding air.
 */
export function resolveHolds(before: readonly FighterState[], fighters: readonly FighterState[], events: readonly SimEvent[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): readonly FighterState[] {
  if (!fighters.some((f) => f.action.kind === 'Hold' && f.action.with !== undefined)) return fighters;
  const seen = events.slice();
  const out = fighters.slice();
  fighters.forEach((f, i) => {
    if (!isHeld(f)) return;
    const by = f.action.with;
    const h = holderOf(fighters, i);
    if (h && !(holderOf(before, i) && hurt(seen, by))) return;
    emit({ type: 'HoldEnd', fighter: by, released: i, dropped: true });
    out[i] = dropped(fighters[by]!, f, arena, tuning);
    if (h) out[by] = idled(h, tuning);
  });
  // (One whose victim was taken out of the Duel from outside it.)
  out.forEach((h, i) => {
    const { action } = h;
    if (action.kind !== 'Hold' || action.role !== 'Holder' || action.with === undefined || holderOf(out, action.with) === h) return;
    out[i] = idled(h, tuning);
  });
  return out;
}

/**
 * The Landings of thrown Fighters this Tick (`before`: last Tick's): the fall (from the thrower's own ground down, or in a Jump the ground it left) and the throw's own damage in one blow of the thrower's (event `Slam`), by the
 * victim's `mods`, and the body skids on. The kill is the thrower's, also where the ground it threw it onto kills (lava, water, an Abyss) or there was none. After the
 * Duel it lands unhurt.
 */
export function resolveSlams(before: readonly FighterState[], fighters: readonly FighterState[], arena: ArenaGeometry, fighting: boolean, tuning: TuningData, emit: Emit, delve: boolean): readonly FighterState[] {
  if (!fighters.some((f) => f.thrown)) return fighters;
  const out = fighters.slice();
  fighters.forEach((f, i) => {
    if (!f.thrown || !inDuel(f)) return;
    const { by } = f.thrown;
    const { x, z } = f.position;
    const point = { x, y: f.y, z };
    const lost = f.air !== undefined && outOfArena(arena, f.y);
    if (f.air && !lost) return;
    const { thrown: _over, ...rest } = out[i]!;
    out[i] = rest;
    if (!fighting) return;
    const own = fighterTuning(tuning, f);
    const { air } = before[i]!;
    const absorbed = absorbs(f, tuning);
    const damage = absorbed || lost ? 0 : (air ? landing({ ...air, peakY: Math.min(air.peakY, f.thrown.from) }, f.y, true, own).damage : 0) + f.thrown.damage * modsOf(f).damageTaken;
    emit({ type: 'Slam', attacker: by, defender: i, point, damage, ...(absorbed && { absorbed }) });
    const wounded = wound(rest, damage, tuning);
    out[i] = lost || !air ? wounded : { ...wounded, slide: { vx: air.vx, vz: air.vz, ticks: SKID_TICKS } };
    if (fighters[by]!.team !== f.team) rewardKill(out, by, rest.hp, lost || deadlyGround(arena, x, z, f.y) ? 0 : wounded.hp, tuning, delve);
  });
  return out;
}

/** How far (m) `special` throws on level ground, from where it lets go at `y` above it: for whoever judges a throw ahead of time. */
export function throwDistance(special: HoldSpecial, y: number, tuning: Pick<TuningData, 'fall'>): number {
  const { gravity } = tuning.fall;
  return special.throwForward * ((special.throwUp + Math.sqrt(special.throwUp ** 2 + 2 * gravity * Math.max(0, y))) / gravity);
}

