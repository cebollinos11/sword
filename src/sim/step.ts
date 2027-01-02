import * as DMath from '../detMath';
import { defaultWeaponName, hasShield, isGiant, projectileTuning, sizedTuning, slamsDown, storedSize, throwableTuning, weaponByName, type ArenaGeometry, type Size, type StompSpecial, type TuningData, type WallSegment } from '../tuning';
import { advanceBlockImpact, backflip, kickTimings, stompMeasures, stompsOver, stompSpot, castOf, castTimings, dashOf, groundStompOf, roundIn, cartwheel, cartwheelPlayback, cartwheelSide, atRelease, holdOf, holdTimings, ropeOut, BACKFLIP_MAX_CROUCH, fall, spinFacing, IDLE_MOTION, IDLE_ACTION, idleMotionFor, LAND_SOFT_MOTION, SHEATHED_IDLE_MOTION, SHEATHED_RUN_MOTION, updateAction, advancePunchSlow, punchSlowed, rollSlideTo, shieldLowering, sheatheTimings, type ActionUpdate } from './actions';
import { advanceSlide, startSlide } from './slide';
import { resolveChambers } from './chamber';
import { advanceDaggers, kindOf, launchDagger, launchShots, sightTarget, type DaggerSweep } from './dagger';
import { fuseOf, lodgeInFighter, lodgeInGround, lodgeInSoldier, stepLodged } from './lodged';
import { resolveGroundStomps } from './groundStomp';
import { resolveShocks } from './shock';
import { resolveDashes } from './dash';
import { duckSweep, duckWhirlwinds, withDucking } from './duck';
import { resolveBlasts, type Burst } from './blast';
import { findSoldierContacts, resolveSoldierHits, shareAlong, soldierCylinder, strikable } from './daggerCrowd';
import { battlefieldOf } from './battlefield';
import { arenaOf } from './arena';
import { flipOff, flyBody, landing, settleGround, takeOff, wheelOff } from './air';
import { resolveBodies } from './collision';
import { hauled, resolveHooks } from './hook';
import { resolveWallSlams } from './wallSlam';
import { duckHolds, placeHeld, resolveGrabs, resolveHolds, resolveSlams } from './hold';
import { deadlyGround, groundBelow, outOfArena, sweepOutOfWalls, withDoors } from './ground';
import { propAgainstWall } from './knockdownWall';
import { findContacts, findDaggerContacts, pushInAir, resolveChainKnockdowns, resolveContacts, resolveDaggers, slowShare, staggerFighter } from './combat';
import { secondsToTicks, TICK_SECONDS } from './constants';
import { bindChambered, holdBinds, resolveBinds } from './bind';
import { launchWave, waveSent } from './wave';
import { recoverWeapons } from './disarm';
import { bindBlocked } from './primed';
import { endEffects, stepSwitches } from './effect';
import { evades } from './form';
import { stepForms } from './transform';
import { canBeStruck, DUEL_FIGHTING, inDuel, updateDuel } from './duel';
import type { SimEvent } from './events';
import { IDLE_INTENT, type Intent } from './intent';
import { initialGait, updateGait } from './gait';
import { followMotion } from './motion';
import { bladeAndLeg, motionPose, withPose } from './pose';
import { createRng, nextFloat } from './rng';
import type { Placement } from './skeleton';
import type { Action, Airborne, CastAction, Death, DeathBlow, FighterState, HoldAction, KickAction, LodgedState, MotionPlayback, SimState, Vec2 } from './state';
import { daggerCapacity, fighterTuning, walkSpeedOf } from './mods';
import { rearAim, rearEnemy } from './rearStab';
import { stepRage } from './rage';
import { absorbs, wound } from './wound';

/** A lone Fighter at the Arena centre, facing +z. */
export const CENTRE_PLACEMENT: Placement = { position: { x: 0, z: 0 }, facing: 0 };

/**
 * Two Fighters facing each other across the Arena centre, `distance` metres
 * apart along z: Fighter 0 at -z facing +z, Fighter 1 at +z facing -z.
 */
export function duelPlacements(distance: number): Placement[] {
  return [
    { position: { x: 0, z: -distance / 2 }, facing: 0 },
    { position: { x: 0, z: distance / 2 }, facing: Math.PI },
  ];
}

/** Fighter i's team when none is given: alternating, so two Fighters are always opponents. */
export const defaultTeam = (i: number): number => i % 2;

/**
 * The two teams in facing lines across the Arena centre, `distance` metres
 * apart along z: team 0 at -z facing +z, team 1 at +z facing -z. Teammates
 * stand side by side `spacing` metres apart, centred on the z axis, in
 * Fighter order. `teams[i]` is Fighter i's team. One Fighter a side stands
 * exactly where `duelPlacements` puts it.
 */
export function teamPlacements(teams: readonly number[], distance: number, spacing: number): Placement[] {
  const size = [0, 1].map((t) => teams.filter((team) => team === t).length);
  const seen = [0, 0];
  return teams.map((team) => {
    const k = seen[team]!++;
    const x = (k - (size[team]! - 1) / 2) * spacing;
    // Team 1 faces the other way, so mirror x to keep line order left-to-right from each team's view.
    return team === 0 ? { position: { x, z: -distance / 2 }, facing: 0 } : { position: { x: 0 - x, z: distance / 2 }, facing: Math.PI };
  });
}

/**
 * Build the state at Tick 0: an Idle Fighter with full HP at each placement (default: one at the centre),
 * Fighter i wielding `weapons[i]` (a Weapon name; default: the default Weapon) on team `teams[i]`
 * (default: `defaultTeam(i)`), in the Arena named `arena` (default: the Editor's, Tuning Data `arena.editor`).
 * Throws on an unknown Weapon or Arena.
 */
export function createInitialState(
  tuning: TuningData,
  seed: number,
  placements: readonly Placement[] = [CENTRE_PLACEMENT],
  weapons: readonly string[] = [],
  teams: readonly number[] = [],
  arena: string = tuning.arena.editor,
  sizes: readonly (Size | undefined)[] = [],
): SimState {
  const geometry = arenaOf(tuning, arena);
  return {
    tick: 0,
    arena,
    rng: createRng(seed),
    fighters: placements.map((placement, i) => standingFighter(tuning, geometry, placement, weapons[i] ?? defaultWeaponName(tuning), teams[i] ?? defaultTeam(i), sizes[i])),
    daggers: [],
    duel: DUEL_FIGHTING,
    events: [],
  };
}

/**
 * A Fighter at the start of a Duel: Idle at guard, full HP, standing on the ground under `placement` (within a step of its
 * height), wielding `weapon` (a Weapon name; throws on an unknown one) on `team`, in a body of `bodySize` (default: the standard one). A Battle's Promotion makes its Fighters here too.
 */
export function standingFighter(
  tuning: TuningData,
  geometry: ArenaGeometry,
  { position, facing, y: placedY = 0 }: Placement,
  weaponName: string,
  team: number,
  bodySize?: Size,
): FighterState {
  // A placement stands on the ground under it, within a step of where it is placed.
  const y = groundBelow(geometry, position.x, position.z, placedY + tuning.fall.stepUp)?.y ?? placedY;
  const weapon = weaponByName(tuning, weaponName).name;
  const size = storedSize(bodySize);
  const sized = sizedTuning(tuning, size);
  return {
    position: { x: position.x, z: position.z },
    y,
    facing,
    pitch: 0,
    crouch: 0,
    team,
    hp: tuning.fighter.maxHp,
    maxHp: tuning.fighter.maxHp,
    weapon,
    ...(size && { size }),
    action: IDLE_ACTION,
    motion: IDLE_MOTION,
    ...bladeAndLeg(motionPose(sized, IDLE_MOTION.name, IDLE_MOTION.tick, { position, facing, y }, weapon)),
    daggers: daggerCapacity(tuning, {}),
    sheathed: false,
    gait: initialGait(sized, weapon, IDLE_MOTION, { position, facing, y }),
  };
}

/** Share of `fighter.walkSpeed` a blocked attacker keeps while it recoils (its Stagger is `Blocked`). */
const RECOIL_WALK_FACTOR = 0.5;

/** The share of the walk a Fighter in a hold keeps (`HoldSpecial.walk`, 1 here): reaching out or carrying it walks on, all else in a hold it stands for, or hangs. */
const holdWalk = (a: HoldAction): 0 | 1 => (a.role === 'Holder' && (a.phase === 'Wind-up' || a.phase === 'Release' || a.phase === 'Carry') ? 1 : 0);

/** A Staggered Fighter cannot act, except that a blocked attacker can still shuffle through its recoil. A kicking, spinning (a Whirlwind's Spin), backflipping, cartwheeling or knocked-down Fighter is committed: it cannot walk (it can still turn, unless backflipping or cartwheeling; a kicking one until its leg has swung: `turn`). */
const locked = (f: FighterState): boolean => (f.action.kind === 'Stagger' && f.action.cause !== 'Blocked') || f.action.kind === 'Kick' || (f.action.kind === 'Whirlwind' && f.action.phase === 'Spin') || f.action.kind === 'Knockdown' || f.action.kind === 'Backflip' || f.action.kind === 'Cartwheel' || f.action.kind === 'Bind' || (f.action.kind === 'Hold' && holdWalk(f.action) === 0);

/** A Fighter whose Action leaves it no say over its facing, pitch or crouch: Staggered, knocked down, backflipping, cartwheeling, in a Bind, or held. */
const helpless = (f: FighterState): boolean => f.action.kind === 'Stagger' || f.action.kind === 'Knockdown' || f.action.kind === 'Backflip' || f.action.kind === 'Cartwheel' || f.action.kind === 'Bind' || (f.action.kind === 'Hold' && f.action.role === 'Held');

/** The share of its speed a Fighter keeps while a dagger Hit's Slow lasts (1 when it is not slowed). It multiplies with crouch and recoil. */
const slowFactor = (f: FighterState, tuning: TuningData): number => (f.slow ? slowShare(f.slow, tuning) : 1);

/** Whether `a` is a cast that slams the ground, or a hold: its wielder stands up to it, and it never aims up or down. */
const slams = (a: Action, tuning: TuningData): boolean => a.kind === 'Hold' || (a.kind === 'Cast' && slamsDown(castOf(a, tuning)));

/** The share of its speed a shield-bearer keeps while its Action is a Block (`shield.blockWalkFactor`, raised or not); 1 for anyone else. */
const blockWalkFactor = (f: FighterState, tuning: TuningData): number => (f.action.kind === 'Block' ? (hasShield(tuning, f.weapon)?.blockWalkFactor ?? 1) : 1);

/** The share of its speed a Throwing Fighter keeps (`dagger.throwWalkFactor`), or one with a hook out on its rope (`tether.walkFactor`); 1 for anyone else. */
const throwWalk = (f: FighterState, tuning: TuningData): number => (f.action.kind !== 'Throw' ? 1 : ((f.action.rope && throwableTuning(tuning, f.throwable).tether?.walkFactor) ?? tuning.dagger.throwWalkFactor));

/**
 * How far (0..1) the Fighter's walk has gone from the drawn speed to the Sheathed one (`fighter.sheathedWalkFactor`): all the way while Sheathed,
 * none while Drawing (a Draw walks at the drawn speed from its first Tick), and through a Sheathe it speeds up evenly from its first Tick,
 * reaching the Sheathed speed on its last. Punching slows it evenly back to the drawn speed, until it has rested from it (`advancePunchSlow`).
 */
function sheathedPace(f: FighterState, tuning: TuningData): number {
  const most = 1 - punchSlowed(f, tuning);
  if (f.action.kind === 'Sheathe') return Math.min(most, (f.motion.tick + 1) / sheatheTimings(tuning, f.weapon, 'Sheathe').end);
  return f.sheathed && f.action.kind !== 'Draw' ? most : 0;
}

/**
 * Where the Fighter's movement Intent takes it this Tick, before collision. A Staggered Fighter cannot act, so it cannot walk (but a recoiling one walks slowly).
 * A Sheathed Fighter walks `fighter.sheathedWalkFactor` faster, unless `drawnPace` (the walk an AI's Jump takes off with, which is always the drawn one: ADR 0017).
 * Its `walkSpeed` Mod (the Slow Quirk's) scales the walk on the ground but not an AI's take-off (`drawnPace`), nor its flight (`fly`), so every jump
 * Link and `jumpIsSafe` check, worked out at `fighter.walkSpeed`, holds for it too.
 */
function walk(f: FighterState, intent: Intent, tuning: TuningData, drawnPace = false): FighterState['position'] {
  if (locked(f)) return f.position;
  let { x: mx, z: mz } = intent.move;
  const len = DMath.hypot(mx, mz);
  if (len === 0) return f.position;
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const backness = Math.max(0, -(mx * DMath.sin(f.facing) + mz * DMath.cos(f.facing)) / DMath.hypot(mx, mz));
  const backward = 1 - (1 - tuning.fighter.backwardWalkFactor) * backness;
  const speed = backward * slowFactor(f, tuning) * (drawnPace ? 1 : walkSpeedOf(f)) * (drawnPace ? 1 : 1 + (tuning.fighter.sheathedWalkFactor - 1) * sheathedPace(f, tuning)) * (f.action.kind === 'Stagger' ? RECOIL_WALK_FACTOR : 1) * throwWalk(f, tuning) * blockWalkFactor(f, tuning) * (giantSwings(f, f.action) ? tuning.giant.swingWalk : 1) * (f.action.kind === 'Whirlwind' && f.action.phase === 'Wind-up' ? tuning.whirlwind.holdWalkFactor : 1) * (f.action.kind === 'Cast' ? castOf(f.action, tuning).walk : f.action.kind === 'Hold' ? holdOf(f.action, tuning).walk : 1) * (1 + (tuning.fighter.crouchWalkFactor - 1) * f.crouch);
  const d = tuning.fighter.walkSpeed * TICK_SECONDS * speed;
  return { x: f.position.x + mx * d, z: f.position.z + mz * d };
}

/** Whether `f` is a giant with `action` a swing of its Weapon, until that is spent: it is slow on its feet, and slow to turn (`giant.swingWalk`, `giant.swingTurn`). */
const giantSwings = (f: FighterState, action: Action): boolean => isGiant(f.size) && action.kind === 'Attack' && action.phase !== 'Recovery';

/** Wrap a yaw into (-π, π]. */
function wrapYaw(a: number): number {
  const w = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return w === -Math.PI ? Math.PI : w;
}

/**
 * The Fighter's facing after this Tick: it turns toward `intent.face` the
 * shorter way round, at most `fighter.turnSpeed` degrees per second, and lands
 * exactly on it. A Staggered Fighter cannot act, so it cannot turn either,
 * one winding up a Rear Stab turns its back onto the enemy behind it (`rearAim`) and strikes the way it then stands,
 * a giant turns slowly as it winds up a swing, and not at all once it lets it go (`giantSwings`),
 * a kicking Fighter turns only until its leg has swung or landed (`kickAim`), and a Fighter in Knockdown lies (or gets up) facing the way it fell. `action` is the Action it has after this Tick.
 */
function turn(f: FighterState, intent: Intent, tuning: TuningData, action: Action, others: readonly FighterState[], index: number): number {
  // A Whirlwind's Spin turns the body a full turn per turn about its heading (and Recovery's entering Tick closes the last one exactly on it).
  if (action.kind === 'Whirlwind' && action.heading !== undefined && (action.phase === 'Spin' || (action.phase === 'Recovery' && action.ticks === 0))) return spinFacing(action, tuning);
  // A Kick follows its aim through Wind-up and Release; once it has landed, or in Recovery, the body holds its facing (it can still look up and down).
  if (action.kind === 'Kick' && (action.phase === 'Recovery' || action.landed)) return f.facing;
  // A dash runs straight.
  if (dashOf(action, f.weapon, tuning)) return f.facing;
  // A Holder lifts and throws the way it stood as it caught.
  if (action.kind === 'Hold' && holdWalk(action) === 0) return f.facing;
  const rear = action.kind === 'Attack' && action.rear === true;
  const heavy = giantSwings(f, action);
  if ((rear || heavy) && action.kind === 'Attack' && action.phase === 'Release') return f.facing;
  const aim = rear && action.phase === 'Wind-up' ? rearAim(others, index, tuning) : (intent.face ?? null); // tolerate Intents built before `face` existed
  if (aim === null || helpless(f)) return f.facing;
  const face = action.kind === 'Kick' || groundStompOf(action, tuning) ? kickAim(f, aim, others, tuning) : aim;
  const maxStep = ((heavy ? tuning.giant.swingTurn : tuning.fighter.turnSpeed) * Math.PI * TICK_SECONDS) / 180;
  const delta = wrapYaw(face - f.facing);
  if (Math.abs(delta) <= maxStep) return wrapYaw(face);
  return wrapYaw(f.facing + Math.sign(delta) * maxStep);
}

/**
 * Where a kicking (or Stomping) Fighter aiming at yaw `aim` turns to (the Kick's aim assist): at the nearest standing enemy within `kick.assistAngle`
 * of its aim, `kick.assistRange` and its own height, so a Kick keeps up with a strafing target; with none there, its aim as it is. A Stomp turns
 * onto the body it comes down on (`stompSpot`); one that shakes the ground (`groundStompOf`), only until its foot starts down.
 * `others` are last Tick's Fighters (itself among them), so every Fighter is judged alike whatever its place in the order.
 */
function kickAim(f: FighterState, aim: number, others: readonly FighterState[], tuning: TuningData): number {
  const ground = groundStompOf(f.action, tuning);
  if (ground) return (f.action as KickAction | CastAction).phase === 'Wind-up' ? (stompSpot(f, aim, others, tuning, false, ground.stomp)?.bearing ?? aim) : f.facing;
  if (f.action.kind === 'Kick' && f.action.stomp) return stompSpot(f, aim, others, tuning)?.bearing ?? aim;
  const { assistAngle, assistRange } = tuning.kick;
  const cone = (assistAngle * Math.PI) / 180;
  let nearest = Infinity;
  let face = aim;
  for (const o of others) {
    if (o.team === f.team || !canBeStruck(o) || o.action.kind === 'Knockdown' || Math.abs(o.y - f.y) >= tuning.fighter.height) continue;
    const dx = o.position.x - f.position.x;
    const dz = o.position.z - f.position.z;
    const distance = DMath.hypot(dx, dz);
    if (distance === 0 || distance > assistRange || distance >= nearest) continue;
    const bearing = DMath.atan2(dx, dz);
    if (Math.abs(wrapYaw(bearing - aim)) > cone) continue;
    nearest = distance;
    face = bearing;
  }
  return face;
}

/**
 * The Fighter's pitch after this Tick: it tilts toward `intent.pitch` (held within
 * `fighter.lookPitchMax`) at `fighter.turnSpeed`, like turning. A Staggered Fighter cannot act, so it keeps its pitch.
 */
function tilt(f: FighterState, intent: Intent, tuning: TuningData): number {
  if (intent.pitch === undefined || helpless(f)) return f.pitch;
  const max = (tuning.fighter.lookPitchMax * Math.PI) / 180;
  const target = Math.min(max, Math.max(-max, intent.pitch));
  const maxStep = (tuning.fighter.turnSpeed * Math.PI * TICK_SECONDS) / 180;
  const delta = target - f.pitch;
  if (Math.abs(delta) <= maxStep) return target;
  return f.pitch + Math.sign(delta) * maxStep;
}

/** The Fighter's crouch amount after this Tick: it moves toward 1 while Intent `crouch` is held, else toward 0, at `fighter.crouchSpeed`. A Staggered Fighter cannot act, so it holds its crouch; one slamming the ground stands up to it. */
function duck(f: FighterState, intent: Intent, tuning: TuningData): number {
  if (helpless(f)) return f.crouch;
  const target = intent.crouch === true && !slams(f.action, tuning) ? 1 : 0;
  const step = tuning.fighter.crouchSpeed * TICK_SECONDS;
  return Math.abs(target - f.crouch) <= step ? target : f.crouch + Math.sign(target - f.crouch) * step;
}

/** Whether a Fighter flying a Cartwheel still wheels in `action`: it Attacked out of it (or is done Attacking), and nothing knocked it out of the turn. */
const wheelsOn = (action: Action): boolean => action.kind === 'Attack' || action.kind === 'Idle';

/**
 * Whether `f` Jumps with the whole walk it had, a Sheathed run included, and steers at `fall.playerAirControl`: a Player's Fighter (the ones
 * with a Rage meter). An AI's takes off at its drawn walk, as its jump Links and safety checks reckon (ADR 0017).
 */
const carriesRun = (f: FighterState): boolean => f.rage !== undefined;

/**
 * The share (0..1] of its walk with which `f`, Jumping this Tick, takes off at its drawn walk speed: under 1 for a Player's Fighter running faster
 * than that (`carriesRun`). For an AI that drives one (the autopilots), whose jump Links and safety checks reckon every Jump at that speed.
 */
export const drawnTakeOffShare = (f: FighterState, tuning: TuningData): number =>
  carriesRun(f) ? Math.min(1, 1 / (walkSpeedOf(f) * (1 + (tuning.fighter.sheathedWalkFactor - 1) * sheathedPace(f, tuning)))) : 1;

/**
 * An airborne Fighter's flight this Tick (`flyBody`): it steers toward where its Intent walks, at its walk speed
 * (slowed by a dagger Hit), unless it is locked. A dash made in a Jump goes its way over the ground as it falls, and leaves the Jump's own speed as it was. `action` is the Action it has after this Tick (a Backflip or a Cartwheel flies from its take-off on). A Whirlwind's Spin neither steers nor slows in the air: its flight carries what it took off with.
 */
function fly(f: FighterState, air: Airborne, intent: Intent, tuning: TuningData, action: Action): Pick<FighterState, 'position' | 'y' | 'air'> {
  const speed = DMath.hypot(air.vx, air.vz);
  const dashed = air.jumped && dashOf(action, f.weapon, tuning) ? drive(f, action, tuning) : undefined;
  if (dashed) {
    const flown = flyBody(f, air, { x: 0, z: 0 }, intent.jumpHeld === true, 0, tuning);
    return { position: dashed, y: flown.y, air: { ...flown.air, vx: air.vx, vz: air.vz } };
  }
  // A Backflip or a Cartwheel flies as it took off: no steering (it keeps its speed, not braking to a stop) and no boost.
  if (action.kind === 'Backflip' || action.kind === 'Cartwheel' || (air.wheel && wheelsOn(action))) return flyBody(f, air, speed > 0 ? { x: air.vx / speed, z: air.vz / speed } : { x: 0, z: 0 }, false, speed, tuning);
  if (f.action.kind === 'Whirlwind' && f.action.phase === 'Spin' && speed > 0) return flyBody(f, air, { x: air.vx / speed, z: air.vz / speed }, intent.jumpHeld === true, speed, tuning);
  // A thrown one flies as it was thrown, too.
  if (f.thrown) return flyBody(f, air, speed > 0 ? { x: air.vx / speed, z: air.vz / speed } : { x: 0, z: 0 }, false, speed, tuning);
  const move = locked(f) ? { x: 0, z: 0 } : intent.move;
  const walkSpeed = tuning.fighter.walkSpeed * slowFactor(f, tuning);
  // A Player steers its own Jump harder, and keeps a run it took off with, which bleeds off down to its walk speed.
  if (air.jumped && carriesRun(f) && !locked(f)) {
    const top = Math.max(walkSpeed, speed - tuning.fall.airControl * TICK_SECONDS);
    return flyBody(f, air, move, intent.jumpHeld === true, top, tuning, tuning.fall.playerAirControl);
  }
  return flyBody(f, air, move, intent.jumpHeld === true, walkSpeed, tuning);
}

/** What a ledge Fall does not replace: a Fall already, a forced Action (Stagger, Knockdown), a Sheathe or Draw, or a Whirlwind's Spin (and Recovery's entering Tick, which closes the last turn on the heading), which carry on in the air. */
const keepsOnFalling = (update: ActionUpdate): boolean => ['Fall', 'Stagger', 'Knockdown', 'Sheathe', 'Draw', 'Backflip', 'Cartwheel', 'Bind'].includes(update.action.kind) || (update.action.kind === 'Whirlwind' && (update.action.phase === 'Spin' || (update.action.phase === 'Recovery' && update.action.ticks === 0)));

/**
 * A playback of the Idle Motion as the Fighter's own Idle plays it (the Sheathed Idle while `sheathed`, or the Sheathed run while it also
 * `running`, the playhead carrying on from one to the other); any other Motion as it is.
 */
function idleAs(m: MotionPlayback, sheathed: boolean, running = false): MotionPlayback {
  if (m.name !== IDLE_MOTION.name && !(sheathed && (m.name === SHEATHED_IDLE_MOTION || m.name === SHEATHED_RUN_MOTION))) return m;
  return { ...m, name: sheathed && running ? SHEATHED_RUN_MOTION : idleMotionFor({ sheathed }) };
}

/**
 * Whether a Fighter walking from where it stands to `to` this Tick (before collision) runs forward: on the ground, the way it faces,
 * at the Gait's run speed or more (which only a Sheathed Fighter reaches). Sideways and backward it keeps upright, however fast.
 */
function runsForward(f: FighterState, to: FighterState['position'], tuning: TuningData): boolean {
  const forward = (to.x - f.position.x) * DMath.sin(f.facing) + (to.z - f.position.z) * DMath.cos(f.facing);
  return forward >= tuning.gait.runSpeed * TICK_SECONDS - 1e-9;
}

/** Whether the Fighter jumps this Tick: Jump pressed while standing on the ground, Idle, Blocking, Attacking, Punching, Throwing (but with no hook out on its rope), or in a Whirlwind whose Action after this Tick (`updated`) is still a Spin. */
const jumps = (f: FighterState, intent: Intent, updated: Action): boolean =>
  intent.jump === true && !f.air && !ropeOut({ action: updated }) && (f.action.kind === 'Idle' || f.action.kind === 'Block' || f.action.kind === 'Attack' || f.action.kind === 'Punch' || f.action.kind === 'Throw' || (f.action.kind === 'Whirlwind' && updated.kind === 'Whirlwind' && updated.phase === 'Spin'));

/** Whether the Fighter's Jump this Tick is a Backflip: it asked for one (back held), and it is Idle, not crouched past half. */
const flips = (f: FighterState, intent: Intent): boolean => intent.backflip === true && f.action.kind === 'Idle' && f.crouch <= BACKFLIP_MAX_CROUCH;

/** Where a Whirlwind's Spin drives a grounded Fighter this Tick before collision, `driveSpeed` along the updated heading, or a cast's dash (in a Jump too, `fly`), the way it faces (no Intent, crouch, Slow or backwardness scales either). */
function drive(f: FighterState, action: Action, tuning: TuningData): FighterState['position'] | undefined {
  const dash = dashOf(action, f.weapon, tuning);
  if (dash) return { x: f.position.x + DMath.sin(f.facing) * dash.step, z: f.position.z + DMath.cos(f.facing) * dash.step };
  if (action.kind !== 'Whirlwind' || action.phase !== 'Spin' || action.heading === undefined) return undefined;
  const d = tuning.whirlwind.driveSpeed * TICK_SECONDS;
  return { x: f.position.x + DMath.sin(action.heading) * d, z: f.position.z + DMath.cos(action.heading) * d };
}

/**
 * The Slide a Recovery Roll starting this Tick (`action`, the Action after it) carries the Fighter on (`rollSlideTo`): the way it
 * rolls, over its roll Motion; undefined on any other Tick.
 */
function rollSlide(f: FighterState, action: Action, tuning: TuningData): FighterState['slide'] {
  if (action.kind !== 'Knockdown' || action.phase !== 'Roll' || (f.action.kind === 'Knockdown' && f.action.phase === 'Roll')) return undefined;
  return rollSlideTo(f, action.side ?? 'Right', tuning);
}

/**
 * The Slide a Kick starting this Tick on the ground (`action`, the Action after it) carries the Fighter on: the walk it took this Tick
 * (`from` to `walked`), scaled by `kick.carryFactor`, easing to a stop over `kick.carrySlideTicks`, so a moving kicker does not stop dead.
 * Undefined on any other Tick, for a Fighter that stood still, or with `carryFactor` 0.
 */
function kickCarrySlide(f: FighterState, action: Action, walked: FighterState['position'] | undefined, tuning: TuningData): FighterState['slide'] {
  if (!walked || action.kind !== 'Kick' || f.action.kind === 'Kick') return undefined;
  const { carryFactor, carrySlideTicks } = tuning.kick;
  const k = carryFactor / TICK_SECONDS;
  const vx = (walked.x - f.position.x) * k;
  const vz = (walked.z - f.position.z) * k;
  if (carrySlideTicks < 1 || (vx === 0 && vz === 0)) return undefined;
  return { vx, vz, ticks: carrySlideTicks };
}

/**
 * The Slide a grounded Kick entering Release this Tick (`action`, the Action after it) carries the Fighter on: a step forward of
 * `kick.lungeDistance` along its facing over `kick.lungeTicks`, as the leg extends. Undefined on any other Tick, or with `lungeDistance` 0.
 */
function kickLungeSlide(f: FighterState, action: Action, aim: number, others: readonly FighterState[], tuning: TuningData): FighterState['slide'] {
  const ground = groundStompOf(action, tuning);
  if (ground) return groundStepSlide(f, action as KickAction | CastAction, ground, aim, others, tuning);
  if (action.kind !== 'Kick') return undefined;
  if (action.stomp) return stompStepSlide(f, action, aim, others, tuning);
  if (action.phase !== 'Release' || (f.action.kind === 'Kick' && f.action.phase === 'Release')) return undefined;
  const { lungeDistance, lungeTicks } = tuning.kick;
  if (lungeDistance <= 0 || lungeTicks < 1) return undefined;
  return startSlide(DMath.sin(f.facing), DMath.cos(f.facing), lungeDistance, lungeTicks);
}

/**
 * The Slide a Stomp steps in on, as the knee rises, so that the foot comes straight down on the body (`stompSpot`): as far as `kick.stompReach` short of it,
 * at most `kick.stompStep`. Once from its first Tick, over the Wind-up, and again over the Release for a body that was still sliding or rolling away.
 * It may step in over the legs (`stompsOver`): as its Recovery begins it steps back off them, until the two no longer overlap.
 */
function stompStepSlide(f: FighterState, action: KickAction, aim: number, others: readonly FighterState[], tuning: TuningData): FighterState['slide'] {
  const { windUpEnd, releaseEnd, end } = kickTimings(tuning, f.weapon, action);
  const measures = stompMeasures(f, tuning, null);
  if (action.phase === 'Recovery') return f.action.kind === 'Kick' && f.action.phase === 'Release' ? stepOff(f, others, end - releaseEnd, tuning) : undefined;
  const starts = f.action.kind !== 'Kick';
  if (!starts && (action.phase !== 'Release' || (f.action as KickAction).phase === 'Release')) return undefined;
  const spot = stompSpot(f, aim, others, tuning, false, null);
  const step = spot ? Math.min(measures.step, spot.distance - measures.reach) : 0;
  if (!spot || step <= 0) return undefined;
  return startSlide(DMath.sin(spot.bearing), DMath.cos(spot.bearing), step, Math.max(1, starts ? windUpEnd : releaseEnd - windUpEnd));
}

/** ...and the one a Stomp that shakes the ground does: as it starts, once only, so who sees it coming may yet get out from under it; and back off whom it stands over, the same. */
function groundStepSlide(f: FighterState, action: KickAction | CastAction, special: StompSpecial, aim: number, others: readonly FighterState[], tuning: TuningData): FighterState['slide'] {
  const { windUpEnd, releaseEnd, end } = castTimings(tuning, f.weapon, special);
  if (f.action.kind === action.kind) return action.phase === 'Recovery' && (f.action as KickAction | CastAction).phase === 'Release' ? stepOff(f, others, end - releaseEnd, tuning) : undefined;
  const spot = stompSpot(f, aim, others, tuning, false, special.stomp);
  const { step, reach } = stompMeasures(f, tuning, special.stomp);
  const far = spot ? Math.min(step, spot.distance - reach) : 0;
  return spot && far > 0 ? startSlide(DMath.sin(spot.bearing), DMath.cos(spot.bearing), far, Math.max(1, windUpEnd)) : undefined;
}

/** The Slide straight back, over `ticks`, that takes a Stomping Fighter clear of every body it stands over; undefined when it stands over none. */
function stepOff(f: FighterState, others: readonly FighterState[], ticks: number, tuning: TuningData): FighterState['slide'] {
  const [bx, bz] = [-DMath.sin(f.facing), -DMath.cos(f.facing)];
  let back = 0;
  for (const o of others) {
    if (!stompsOver(f, o, tuning) || !canBeStruck(o) || Math.abs(o.y - f.y) >= tuning.fighter.height) continue;
    const gap = sizedTuning(tuning, f.size).fighter.radius + sizedTuning(tuning, o.size).fighter.radius;
    const [dx, dz] = [o.position.x - f.position.x, o.position.z - f.position.z];
    // How far back along (bx, bz) the edge of the circle of `gap` around it lies.
    const along = dx * bx + dz * bz;
    const aside = dx * dx + dz * dz - along * along;
    if (dx * dx + dz * dz < gap * gap) back = Math.max(back, along + Math.sqrt(Math.max(0, gap * gap - aside)));
  }
  return back > 0 ? startSlide(bx, bz, back, Math.max(1, ticks)) : undefined;
}

/** The Slide a Weapon's Thrust carries its wielder forward on as its Release begins (`WeaponTuning.lunge`: the Rapier's), the way it faces. Undefined on any other Tick, or for any other Attack (a Rear Stab too: it goes the other way). */
function thrustLungeSlide(f: FighterState, action: Action, tuning: TuningData): FighterState['slide'] {
  if (action.kind !== 'Attack' || action.direction !== 'Thrust' || action.rear || action.phase !== 'Release' || (f.action.kind === 'Attack' && f.action.phase === 'Release')) return undefined;
  const { lunge } = weaponByName(tuning, f.weapon);
  return lunge && startSlide(DMath.sin(f.facing), DMath.cos(f.facing), lunge.distance, lunge.ticks);
}

/** The Slide a hold's Holder steps in on as it reaches out (`HoldSpecial.lunge`), over the Ticks it catches in. Undefined on any other Tick, or without a lunge. */
function grabLungeSlide(f: FighterState, action: Action, tuning: TuningData): FighterState['slide'] {
  if (!atRelease(f.action, action)) return undefined;
  const special = holdOf(action, tuning);
  const { windUpEnd, releaseEnd } = holdTimings(tuning, f.weapon, special);
  return special.lunge > 0 ? startSlide(DMath.sin(f.facing), DMath.cos(f.facing), special.lunge, Math.max(1, releaseEnd - windUpEnd)) : undefined;
}

/**
 * One Fighter's Action and movement this Tick, before bodies collide. A Jump leaps
 * off the ground with the walk it had, an AI's at its drawn speed even when Sheathed (an Idle Fighter Falls, one Attacking, Blocking or Throwing keeps
 * at it, and a jumper can Attack or Block mid-air); a Fighter that walked off a ledge and has been
 * airborne for `fall.fallDelay` (or more) Falls, whatever it was doing, unless it is Staggered.
 */
function stepFighter(was: FighterState, index: number, tick: number, intent: Intent, tuning: TuningData, emit: (e: SimEvent) => void, others: readonly FighterState[], arena: ArenaGeometry): FighterState {
  let f = was;
  let air = f.air;
  // Whether an enemy stands behind it is only worked out when an Attack could be a Rear Stab (attack and back held).
  const rear = intent.attack && intent.back === true && rearEnemy(others, index, tuning) !== undefined;
  let update = updateAction(f, intent, { fighter: index, tick, tuning, arena, emit, others, ...(rear && { rearEnemy: true }) });
  const driven = drive(f, update.action, tuning);
  // A Form may have it do neither a Cartwheel nor a Backflip: it only Jumps then.
  const nimble = evades(f, tuning);
  const wheel = nimble && cartwheelSide(f, intent);
  if (jumps(f, intent, update.action) && nimble && flips(f, intent)) {
    // Whatever Idle would have started this Tick gives way to the Backflip.
    air = flipOff(f.facing, f.y, tuning);
    update = backflip();
    emit({ type: 'Jump', fighter: index });
  } else if (wheel && jumps(f, intent, update.action)) {
    air = wheelOff(f.facing, wheel, f.y, tuning);
    // A Wind-up carries on in the air, the body turning under it (`wheeling`); whatever Idle would have started gives way to the Cartwheel.
    if (f.action.kind === 'Idle') update = cartwheel(wheel);
    emit({ type: 'Jump', fighter: index });
  } else if (jumps(f, intent, update.action)) {
    air = takeOff(f.position, driven ?? walk(f, intent, tuning, !carriesRun(f)), f.y, tuning);
    // An Attack, Block or Throw carries on in the air; only an Idle Fighter takes the Fall pose.
    if (update.action.kind === 'Idle') update = fall();
    emit({ type: 'Jump', fighter: index });
  } else if (air && !air.jumped && air.ticks + 1 >= secondsToTicks(tuning.fall.fallDelay) && !keepsOnFalling(update)) {
    update = fall();
  }
  const sheathed = update.sheathed ?? f.sheathed;
  // The dagger leaves the hand on the first Tick of Release: one fewer to throw.
  const released = update.action.kind === 'Throw' && update.action.phase === 'Release' && !(f.action.kind === 'Throw' && f.action.phase === 'Release');
  const kickback = released ? throwableTuning(tuning, f.throwable).kickback : undefined;
  if (released) emit({ type: 'DaggerThrown', thrower: index, ...(f.throwable === undefined ? {} : { kind: f.throwable }), ...(kickback && { kickback: true }) });
  // A round of a cast's shots leaves it at the cast's moment, all at once, and any others after it; they cost it no Throwable.
  const { shots } = update.action.kind === 'Cast' && roundIn({ ...f, action: update.action, motion: update.motion }, tuning) === 0 ? castOf(update.action, tuning) : {};
  if (shots) emit({ type: 'DaggerThrown', thrower: index, kind: shots.projectile, shots: shots.count });
  // A charged swing lets its wave go as its Release begins: spent there and then.
  const sent = waveSent(f, update.action, tuning);
  if (sent) emit({ type: 'WaveSent', fighter: index, ...sent });
  // The Block Impact rings down whatever the Fighter does next, so letting go of the Block never snaps the hand still.
  const { blockImpact, air: _air, slide: _slide, slow, punchSlow, knockedBy, bowled, shieldLoweredAt: _lowered, lastHand, riposte, ...rest } = f;
  const impact = blockImpact && advanceBlockImpact(blockImpact, tuning);
  // A Slide carries a grounded Fighter along on top of its walk; once airborne its speed lives in `air` instead.
  const sliding = !air && f.slide ? advanceSlide(f.slide) : undefined;
  const walked = air ? undefined : (driven ?? walk(f, intent, tuning));
  const moved = air
    ? fly(f, air, intent, tuning, update.action)
    : { position: sliding ? { x: walked!.x + sliding.delta.x, z: walked!.z + sliding.delta.z } : walked!, y: f.y };
  const motion = followMotion(tuning, f.weapon, f.motion, idleAs(update.motion, sheathed, update.action.kind === 'Idle' && walked !== undefined && runsForward(f, walked, tuning)), update.blendTicks);
  // A Cartwheel Attacked out of, or made in a Wind-up, turns on under the Attack until it lands.
  const wheeling = moved.air?.wheel && wheelsOn(update.action) ? cartwheelPlayback(tuning, f.weapon, moved.air.wheel, moved.air.ticks) : undefined;
  const next = {
    ...rest,
    ...moved,
    facing: turn(f, intent, tuning, update.action, others, index),
    pitch: tilt(f, intent, tuning),
    crouch: duck(f, intent, tuning),
    action: update.action,
    daggers: released ? f.daggers - 1 : f.daggers,
    sheathed,
    // The last Punch's fist, or a dual Weapon's last Attack's hand (`punchHand` and `attackOffHand` alternate from it).
    ...(update.action.kind === 'Punch' ? { lastHand: update.action.hand } : update.action.kind === 'Attack' && weaponByName(tuning, f.weapon).grip === 'dual' ? { lastHand: update.action.offHand ? ('left' as const) : ('right' as const) } : lastHand && { lastHand }),
    motion: wheeling ? { ...motion, wheel: wheeling } : motion,
  };
  // A Recovery Roll carries the body sideways or back over its Motion, from the Tick it starts.
  const rolled = rollSlide(f, update.action, tuning);
  // A Kick keeps some of the walk it started from, easing to a stop, unless a push (a Shove) already carries the Fighter.
  const carried = sliding?.next ? undefined : kickCarrySlide(f, update.action, walked, tuning);
  // As the leg extends, a grounded Kick steps forward, taking over from whatever Slide is left (its carry, which is over by then at the default tuning).
  const lunge = air ? undefined : (kickLungeSlide(f, update.action, intent.face ?? f.facing, others, tuning) ?? grabLungeSlide(f, update.action, tuning) ?? thrustLungeSlide(f, update.action, tuning));
  // A cannon going off throws its thrower back, away from where it faces (in the air, `pushInAir` below), over any push it was still under.
  const back = { x: -DMath.sin(next.facing), z: -DMath.cos(next.facing) };
  const recoiled = kickback && !air ? startSlide(back.x, back.z, kickback.distance, kickback.ticks) : undefined;
  // A Knockdown's chain (`knockedBy`) lasts while the Fighter is down and its push still moved it this Tick (a Slide, or its flight), or a hook's rope has it.
  const chain = knockedBy !== undefined && update.action.kind === 'Knockdown' && (f.slide !== undefined || f.air !== undefined || f.hookedBy !== undefined);
  const lowered = shieldLowered(f, update.action, tick, tuning);
  const punched = advancePunchSlow(punchSlow, update.action, tuning);
  // The Slow counts down every Tick, in Stagger and in the air too; it is stripped, never stored, at zero.
  const after: FighterState = {
    ...next,
    ...(impact ? { blockImpact: impact } : {}),
    ...(recoiled ? { slide: recoiled } : rolled ? { slide: rolled } : lunge ? { slide: lunge } : carried ? { slide: carried } : sliding?.next ? { slide: sliding.next } : {}),
    ...(slow && slow.ticks > 1 ? { slow: { ...slow, ticks: slow.ticks - 1 } } : {}),
    ...(punched ? { punchSlow: punched } : {}),
    ...(chain ? { knockedBy, ...(bowled && { bowled }) } : {}),
    ...(lowered !== undefined ? { shieldLoweredAt: lowered } : {}),
    ...(riposte !== undefined && tick < riposte && update.action.kind !== 'Attack' && !sheathed ? { riposte } : {}),
  };
  return kickback && air ? pushInAir(after, back.x, back.z, kickback.distance, kickback.ticks) : after;
}

/**
 * The `shieldLoweredAt` a Fighter keeps after this Tick (`tick`; `action` is its Action after it): this Tick, when a shield-bearer's Block
 * ends on it (whatever ends it), or the one it had while an Attack is still refused next Tick (`shieldLowering`); otherwise none.
 */
function shieldLowered(f: FighterState, action: Action, tick: number, tuning: TuningData): number | undefined {
  const shield = hasShield(tuning, f.weapon);
  if (!shield) return undefined;
  const at = f.action.kind === 'Block' && action.kind !== 'Block' ? tick : f.shieldLoweredAt;
  return at !== undefined && shieldLowering(at, tick + 1, shield) ? at : undefined;
}

/**
 * A Fighter that just landed (last Tick `prev` was airborne), counted by `landing`: only a Fighter in Knockdown takes fall
 * damage (`fall.knockdownDamageFactor` times it from the real top of its arc, only while the Duel is being fought) and stays
 * down; a Jump lands unhurt, and one that walked or was pushed off a ledge lands unhurt but, beyond `fall.safeHeight`, Staggers
 * (cause `Landed`). A soft Landing ends a Fall in Idle, playing `LandSoft` (a Sheathed Fighter goes straight to its Sheathed Idle).
 * A Fighter already Staggered by something else keeps that Stagger. An invulnerable one (`absorbs`) lands unhurt and softly from any height.
 */
function land(prev: FighterState, f: FighterState, index: number, fighting: boolean, tuning: TuningData, emit: (e: SimEvent) => void): FighterState {
  const { drop, damage: fallDamage, hard } = landing(prev.air!, f.y, f.action.kind === 'Knockdown', tuning);
  const safe = absorbs(f, tuning);
  const damage = fighting && !safe ? fallDamage : 0;
  // What a thrown one's Landing does to it is its thrower's blow (`resolveSlams`).
  if (f.thrown) {
    emit({ type: 'Land', fighter: index, height: drop, damage: 0 });
    return f;
  }
  emit({ type: 'Land', fighter: index, height: drop, damage });
  // A Fighter lying down takes the damage but stays down: it is not Staggered upright.
  if (f.action.kind === 'Knockdown') return wound(f, damage, tuning);
  if (hard && !safe) return staggerFighter(wound(f, damage, tuning), index, 'Landed', tuning, emit);
  if (f.action.kind !== 'Fall') return f;
  const soft = f.sheathed ? idleAs(IDLE_MOTION, true) : { name: LAND_SOFT_MOTION, tick: 0 };
  return { ...f, action: IDLE_ACTION, motion: followMotion(tuning, f.weapon, f.motion, soft) };
}

/**
 * Each Fighter's own move this Tick stops at the first Wall on its way (`sweepOutOfWalls`: no push carries it through one), then
 * living Fighter capsules push each other apart and stay inside the Arena (the fallen lie where they fell), a knocked-down body
 * is propped up by any Wall behind it, a held one hangs where its Holder has it (`placeHeld`), the Gait
 * steps the feet after the bodies' final moves (ADR 0003), then each Skeleton
 * is solved at its final position. Motion is simulation: the Skeleton is
 * solved by IK inside the Tick (ADR 0001). `before` is last Tick's Fighters.
 */
function settleBodies(
  before: readonly FighterState[],
  fighters: readonly FighterState[],
  tuning: TuningData,
  arena: ArenaGeometry,
  fighting: boolean,
  emit: (e: SimEvent) => void,
): FighterState[] {
  // (One dragged in on a hook's rope is where the rope has it: it goes over or through whoever is in the way, `hauled`.)
  const living = fighters.flatMap((f, i) => (canBeStruck(f) && f.hookedBy === undefined ? [i] : []));
  // Where each moved itself this Tick (its walk, Slide or flight), stopped at the first Wall on the way however far it went (ADR 0035).
  const swept = fighters.map((f, i) => {
    const was = before[i]!;
    if (!canBeStruck(f) || was.hitStop || f.hookedBy !== undefined) return f;
    const position = sweepOutOfWalls(was.position, was.y, f.position, f.y, arena, sizedTuning(tuning, f.size));
    return position === f.position ? f : { ...f, position };
  });
  const resolved = resolveBodies(
    living.map((i) => swept[i]!),
    arena,
    tuning,
    // A thrown body leaves from over its thrower's own; a Stomp steps in over the legs of the one it comes down on; a dash runs on past anyone.
    (a, b) => {
      const [x, y] = [swept[living[a]!]!, swept[living[b]!]!];
      return x.thrown?.by === living[b] || y.thrown?.by === living[a] || dashOf(x.action, x.weapon, tuning) !== null || dashOf(y.action, y.weapon, tuning) !== null || stompsOver(x, y, tuning) || stompsOver(y, x, tuning);
    },
  );
  const positions = new Map(living.map((i, k) => [i, resolved[k]!]));
  const settledBodies = swept.map((f, i) => {
    // A Fighter frozen by Hit-stop holds where it is: pushed by no one, its Gait and pose as they were.
    if (!canBeStruck(f) || before[i]!.hitStop) return f;
    const own = fighterTuning(tuning, f);
    if (f.hookedBy !== undefined) {
      const by = fighters[f.hookedBy]!;
      const pulled = hauled(before[i]!, f, { ...by, position: positions.get(f.hookedBy) ?? by.position }, arena, tuning);
      return withPose({ ...pulled, gait: updateGait(before[i]!, pulled, i, own, arena, emit) }, tuning);
    }
    const grounded = settleGround(before[i]!, { ...f, position: positions.get(i)! }, arena, own, f.position);
    const landed = before[i]!.air && !grounded.air ? land(before[i]!, grounded, i, fighting, own, emit) : grounded;
    // A body knocked down against a Wall sits up against it rather than lying through it.
    const moved = propAgainstWall(before[i]!, landed, arena, own);
    const settled = { ...moved, gait: updateGait(before[i]!, moved, i, own, arena, emit) };
    return withPose(settled, tuning);
  });
  return placeHeld(before, settledBodies, arena, tuning, emit).slice();
}

/** A Fighter frozen by Hit-stop this Tick: nothing about it changes but one Tick off the freeze (stripped, never stored, at zero). */
function thaw(f: FighterState): FighterState {
  const { hitStop, ...rest } = f;
  return hitStop && hitStop.ticks > 1 ? { ...rest, hitStop: { ticks: hitStop.ticks - 1 } } : rest;
}

/**
 * Hit-stop: each Hit (`fighter.hitStop.hit`, or `heavy` for a Heavy Blow) and each Block (`block`, or `heavy` for a Block Break) this
 * Tick freezes both its attacker and its defender for that many Ticks, from next Tick on; a longer freeze already running is kept.
 * A teammate's harmless touch freezes no one, and a Whirlwind's blow freezes only the struck (the spinner spins on). A dagger's Hit
 * (`hit`), a cast's shock (`hit`), a Wall Slam (`hit`) and a throw's Landing (`heavy`) freeze only the struck too: the thrower is away across the Arena, and the shock is the ground's. A hold
 * freezes both as it catches (`block`: the held hangs from the Holder). A Bind freezes both as the blades lock and again as the Weapon tears free (`block`).
 */
function applyHitStop(fighters: readonly FighterState[], events: readonly SimEvent[], tuning: TuningData): readonly FighterState[] {
  const stop = tuning.fighter.hitStop;
  if (!stop) return fighters;
  const ticks = new Map<number, number>();
  const freeze = (i: number, n: number) => {
    if (n > 0) ticks.set(i, Math.max(ticks.get(i) ?? 0, n));
  };
  for (const e of events) {
    if (e.type === 'Hit') {
      if (e.damage <= 0) continue;
      const n = e.heavy ? stop.heavy : stop.hit;
      freeze(e.defender, n);
      if (!e.whirlwind && !e.dash) freeze(e.attacker, n);
    } else if (e.type === 'DaggerHit') {
      if (e.damage > 0) freeze(e.defender, stop.hit);
    } else if (e.type === 'ShockHit' || e.type === 'WallSlam') {
      if (e.damage > 0) freeze(e.defender, stop.hit);
    } else if (e.type === 'Slam') {
      if (e.damage > 0) freeze(e.defender, stop.heavy);
    } else if (e.type === 'Grab') {
      freeze(e.fighter, stop.block);
    } else if (e.type === 'Block') {
      const n = e.broken ? stop.heavy : stop.block;
      freeze(e.defender, n);
      if (!e.whirlwind) freeze(e.attacker, n);
    } else if (e.type === 'Bind') {
      // The blades lock: a Chamber freezes no one otherwise, nor a Block the Whirlwind it stopped.
      freeze(e.fighter, stop.block);
      freeze(e.caught, stop.block);
    } else if (e.type === 'Disarmed' && e.wrenched) {
      freeze(e.fighter, stop.block);
      freeze(e.by, stop.block);
    }
  }
  if (ticks.size === 0) return fighters;
  return fighters.map((f, i) => {
    const n = ticks.get(i);
    if (n === undefined || !inDuel(f)) return f;
    return { ...f, hitStop: { ticks: Math.max(n, f.hitStop?.ticks ?? 0) } };
  });
}

/** How Fighter `i` fell this Tick: to the last Hit on it, or else to a hard Landing. */
function felled(events: readonly SimEvent[], i: number, fighters: readonly FighterState[], tick: number, tuning: TuningData): Death {
  const blow = fellingBlow(events, i, fighters, tuning);
  const fall = !blow && events.some((e) => e.type === 'Land' && e.fighter === i && e.damage > 0);
  return { tick, cause: fall ? 'Fall' : 'Hit', blow };
}

/** The speed (m/s) a felling Punch drives the body at. */
const PUNCH_DEATH_SPEED = 5;

/**
 * The last blow this Tick on Fighter `defender` (a blade's, a dagger's, a Punch's, a Kick's, a shock's, a throw's Landing or a Chain Knockdown's), as the blow that felled it. A dagger drives the
 * body at its launch speed, along a Thrust; a Kick, a shock or a Chain Knockdown is a Thrust, at the speed it set the body moving (its Slide's, or flight's).
 * A blade's Overhead, Left or Right that landed with the Head of a Weapon that `cuts` records the cut (the blade at contact and its travel). It is decided
 * here, from the Weapon the attacker holds on this Tick, because that Weapon may change later (a Run's Inventory). A body the blow set
 * moving (`pushOf`) records that push, so its Death Ragdoll is carried along as the living body would have slid.
 */
function fellingBlow(events: readonly SimEvent[], defender: number, fighters: readonly FighterState[], tuning: TuningData): DeathBlow | null {
  const push = pushOf(fighters[defender]!, tuning);
  const pushed = (blow: DeathBlow): DeathBlow => (push ? { ...blow, push } : blow);
  for (let k = events.length - 1; k >= 0; k--) {
    const e = events[k]!;
    if (e.type === 'DaggerHit' && e.defender === defender) {
      // An explosion drives it away from where it went off, whoever fired it (itself, maybe).
      const { x, z } = e.splash && e.travel ? { x: e.point.x - e.travel.x, z: e.point.z - e.travel.z } : fighters[e.thrower]!.position;
      return pushed({ point: e.point, bladeSpeed: projectileTuning(tuning, e.kind).speed, direction: 'Thrust', from: { x, z } });
    }
    // A Kick's, a shock's or a Chain Knockdown's blow: the push is the blow, driving the body away from whoever struck it.
    const by = (e.type === 'KickLanded' || e.type === 'ShockHit' || e.type === 'Slam' || e.type === 'WallSlam') && e.defender === defender ? e.attacker : e.type === 'ChainKnockdown' && e.fighter === defender ? e.by : -1;
    if (by >= 0 && (e.type === 'KickLanded' || e.type === 'ShockHit' || e.type === 'Slam' || e.type === 'WallSlam' || e.type === 'ChainKnockdown') && e.damage > 0) {
      const { x, z } = fighters[by]!.position;
      const v = fighters[defender]!.slide ?? fighters[defender]!.air;
      return pushed({ point: e.point, bladeSpeed: v ? DMath.hypot(v.vx, v.vz) : 0, direction: 'Thrust', from: { x, z } });
    }
    if (e.type === 'PunchLanded' && e.defender === defender && e.damage > 0) {
      const { x, z } = fighters[e.attacker]!.position;
      return pushed({ point: e.point, bladeSpeed: PUNCH_DEATH_SPEED, direction: 'Thrust', from: { x, z } });
    }
    // A teammate's harmless touch (damage 0, as a Whirlwind's blade gives) never felled anyone.
    if (e.type !== 'Hit' || e.defender !== defender || e.damage <= 0) continue;
    const attacker = fighters[e.attacker]!;
    const { x, z } = attacker.position;
    const blow: DeathBlow = pushed({ point: e.point, bladeSpeed: e.bladeSpeed, direction: e.direction, from: { x, z } });
    const cuts = e.head && e.direction !== 'Thrust' && e.blade && e.travel && weaponByName(tuning, attacker.weapon).cuts;
    return cuts ? { ...blow, cut: { hilt: e.blade!.hilt, tip: e.blade!.tip, travel: e.travel! } } : blow;
  }
  return null;
}

/**
 * How far along the ground a blow was still to carry Fighter `f` (m, x and z): what is left of its Slide, or once knocked down
 * (`knockedBy`) in the air, its flight's level speed over a Kick's Knockdown Slide's Ticks (the time a push in the air is given over). Undefined if neither.
 */
function pushOf(f: FighterState, tuning: TuningData): Vec2 | undefined {
  const flight = f.knockedBy !== undefined ? f.air : undefined;
  // A Slide decelerates linearly to a stop: it covers half its speed over its Ticks.
  const seconds = f.slide ? (f.slide.ticks * TICK_SECONDS) / 2 : tuning.kick.knockdownSlideTicks * TICK_SECONDS;
  const v = f.slide ?? flight;
  return v && (v.vx !== 0 || v.vz !== 0) ? { x: v.vx * seconds, z: v.vz * seconds } : undefined;
}

/** What left Fighter `i`'s hand on Tick `tick` (it raised `DaggerThrown`): its Throwable, or a round of its cast's shots. */
function launched(fighters: readonly FighterState[], i: number, tick: number, tuning: TuningData, arena: ArenaGeometry, soldiers: Parameters<typeof launchDagger>[6]): SimState['daggers'] {
  const f = fighters[i]!;
  const shots = f.action.kind === 'Cast' ? castOf(f.action, tuning).shots : undefined;
  return shots ? launchShots(shots, f, i, tick, tuning, fighters, arena, soldiers) : [launchDagger(f, i, tick, tuning, fighters, arena, soldiers)];
}

/**
 * Advance the Simulation by exactly one Tick. Pure: never mutates `state`.
 * `intents[i]` drives `state.fighters[i]`; a missing Intent means Idle.
 *
 * Order within a Tick: Actions and movement → Chambers pressed (pending) → Blade Sweeps (a pending Chamber lands where the blades meet) against Hit Zones
 * → damage, then the ground a cast shakes → Disarms (the Binds of an early Chamber or a Primed Blade) → holds that catch → Lost Weapons taken up or back → Deaths (a Fighter standing on lava, water or an abyss dies of it, whatever its HP, as does one that fell out of the Arena) → holds broken → Duel end. A Fighter falls (Death) on the Tick its HP reaches zero, even with
 * its team still fighting. Once the Duel is over, Intents are ignored and no
 * more hits land (a Match, #14, starts the next Duel). `doors` are the Doors standing shut on a Delver Floor (docs/plans/doors.md): Walls for this Tick.
 */
export function step(begun: SimState, intents: readonly Intent[], tuning: TuningData, doors: readonly WallSegment[] = []): SimState {
  const events: SimEvent[] = [];
  const emit = (e: SimEvent) => void events.push(e);
  const fighting = begun.duel.status === 'Fighting';
  const tick = begun.tick + 1;
  // In a Delve a kill gives a Throwable back only every `delveKills` kills (`rewardKill`).
  const delve = begun.delver !== undefined;

  const arena = withDoors(arenaOf(tuning, begun.arena), doors);
  // Whoever has a Form is as big this Tick as it has grown by now, through all of it.
  const formed = stepForms(begun.fighters, tick, arena, tuning, emit);
  const state = formed === begun.fighters ? begun : { ...begun, fighters: formed };
  let fighters: readonly FighterState[] = settleBodies(
    state.fighters,
    holdBinds(
      state.fighters,
      state.fighters.map((f, i) => (!inDuel(f) ? f : f.hitStop ? thaw(f) : stepFighter(f, i, tick, (fighting && intents[i]) || IDLE_INTENT, fighterTuning(tuning, f), emit, state.fighters, arena))),
      tuning,
    ),
    tuning,
    arena,
    fighting,
    emit,
  );
  // Daggers already in flight move first; one thrown this Tick leaves the solved left hand and first moves next Tick.
  const flight = advanceDaggers(state.daggers, fighters, arena, tuning, emit);
  // In a Battle or on a Floor, the Soldiers still in the Crowd: a Player's sight meets them, and a thrown one Hits them (`daggerCrowd.ts`).
  const field = (state.crowd && battlefieldOf(tuning.battle, state.arena)) || undefined;
  let crowd = state.crowd;
  const soldierBodies = () => (crowd && field ? crowd.x.flatMap((_, i) => (strikable(crowd!, i) ? [{ ...soldierCylinder(crowd!, i, field, tuning), team: crowd!.team[i]! }] : [])) : []);
  const thrown = events.flatMap((e) => {
    if (e.type === 'DaggerThrown') return launched(fighters, e.thrower, tick, tuning, arena, soldierBodies);
    if (e.type !== 'WaveSent') return [];
    const { action } = fighters[e.fighter]!;
    const sight = action.kind === 'Attack' ? action.wave?.sight : undefined;
    const aim = sight && { sight, target: sightTarget(sight, e.fighter, fighters, arena, tuning, soldierBodies()) };
    return launchWave(fighters[e.fighter]!, e.fighter, tick, e, aim, tuning, arena, emit) ?? [];
  });
  let flying = flight.daggers;
  // Those that explode, where they stopped short of any body.
  // (One that sticks first, `blast.fuse`, only as its Ticks run out in mid-air; whatever it meets, it lodges in: `lodged.ts`.)
  const bursts: Burst[] = flight.sweeps.flatMap((s, k) => (s.ended && !s.lodges && kindOf(s.dagger, tuning).blast ? [{ sweep: k, at: s.bursts ?? s.to }] : []));
  // Those stuck already go along with their bearers, and off when their time is up; those that stick this Tick start theirs.
  const landed: LodgedState[] = [];
  const intoGround = (spent?: ReadonlySet<number>) => flight.sweeps.forEach((s, k) => s.lodges && !spent?.has(k) && landed.push(lodgeInGround(s.dagger, s.lodges.at, s.lodges.into, tick, tuning)));
  if (!fighting) intoGround();
  if (fighting) fighters = resolveChambers(state.fighters, fighters, tuning);
  if (fighting) {
    const contacts = findContacts(state.fighters, fighters, arena, tuning);
    // Whatever ground a cast shakes this Tick shakes under the same Fighters the blades met.
    const shocked = resolveShocks(state.fighters, fighters, resolveContacts(fighters, contacts, intents, tuning, emit, tick, delve, state.rng.seed), arena, tuning, emit, delve, state.rng.seed);
    // And the foot of a Stomp that shakes it, where it comes down.
    const shaken = resolveGroundStomps(state.fighters, fighters, shocked, arena, tuning, emit, delve, state.rng.seed);
    // Whoever a cast's dash ran through on its way.
    const struck = resolveDashes(state.fighters, fighters, shaken, arena, tuning, emit, delve, state.rng.seed);
    // An early Chamber locks onto its attacker's blade, to wrench it away, once every contact has done what it does.
    const met = fighters;
    fighters = bindChambered(met, struck, contacts, tick, arena, tuning, emit);
    // A Primed Blade does as much to the blade it stopped, and a Player's to the one that stopped it.
    fighters = bindBlocked(met, fighters, events, tick, arena, tuning, emit);
    fighters = duckWhirlwinds(state.fighters, met, fighters, tuning, emit);
  }
  if (fighting) {
    // Throwables land after blade and Kick contacts, against the post-contact Fighters; one that hit (unless it pierces) or was Blocked is spent.
    // A Soldier in the Crowd nearer along a path than any Fighter on it takes a Throwable that does not pierce (`daggerCrowd.ts`).
    const crowdContacts = crowd && field ? findSoldierContacts(flight.sweeps, crowd, field, tuning) : [];
    const soldierFirst = new Map<number, number>();
    for (const c of crowdContacts) if (!soldierFirst.has(c.sweep)) soldierFirst.set(c.sweep, c.s);
    const fighterContacts = findDaggerContacts(flight.sweeps, fighters, tuning).filter((c) => {
      const sweep = flight.sweeps[c.sweep]!;
      const first = soldierFirst.get(c.sweep);
      return first === undefined || kindOf(sweep.dagger, tuning).pierces || shareAlong(sweep, c.point) <= first;
    });
    const resolved = resolveDaggers(fighters, fighterContacts, flight.sweeps, tick, tuning, emit, delve, state.rng.seed);
    fighters = resolved.fighters;
    // The Soldiers it reaches before it stopped on a Fighter (a Hit, or a Block).
    const reached = crowdContacts.filter((c) => {
      const stop = resolved.stopAt.get(c.sweep);
      return !stop || c.s < shareAlong(flight.sweeps[c.sweep]!, stop);
    });
    const crowdHit = crowd && reached.length > 0 ? resolveSoldierHits(crowd, fighters, reached, flight.sweeps, tick, tuning, emit, delve) : undefined;
    if (crowdHit) {
      crowd = crowdHit.crowd;
      fighters = crowdHit.fighters.slice();
    }
    // One that met a body blows up on it, not where it would have got to.
    flight.sweeps.forEach((s, k) => {
      if (!kindOf(s.dagger, tuning).blast) return;
      const soldier = crowdHit?.spent.has(k) ? reached.find((c) => c.sweep === k) : undefined;
      const at = soldier?.point ?? resolved.stopAt.get(k);
      if (!at) return;
      if (fuseOf(s.dagger.kind, tuning) !== undefined) {
        const early = bursts.findIndex((b) => b.sweep === k);
        if (early >= 0) bursts.splice(early, 1);
        const on = resolved.lodged.get(k);
        if (soldier) landed.push(lodgeInSoldier(s.dagger, soldier.soldier, crowd!, field!, soldier.point, tick, tuning));
        else if (on) landed.push(lodgeInFighter(s.dagger, on.fighter, fighters[on.fighter]!, on.point, on.shield, tick, tuning));
        return;
      }
      const fighter = soldier ? undefined : resolved.direct.get(k);
      const missed = bursts.findIndex((b) => b.sweep === k);
      bursts.splice(missed < 0 ? bursts.length : missed, missed < 0 ? 0 : 1, { sweep: k, at, ...(fighter !== undefined && { fighter }), ...(soldier && { soldier: soldier.soldier }) });
    });
    intoGround(new Set([...resolved.spent, ...(crowdHit?.spent ?? [])]));
    // `flight.daggers` holds a survivor for each sweep that did not end, in order.
    let survivor = 0;
    flying = flight.sweeps.flatMap((sweep, k) => {
      const flown = sweep.ended ? undefined : flight.daggers[survivor++];
      const over = !flown || resolved.spent.has(k) || crowdHit?.spent.has(k) === true;
      const ducking = duckSweep(sweep, fighterContacts.flatMap((c) => (c.sweep === k ? [c.defender] : [])), over, fighters, tuning, emit);
      if (!flown || over) return [];
      const next = withDucking(flown, ducking);
      // A piercing one flies on, remembering whom it cut this Tick.
      const struck = resolved.struck.get(k);
      const cut = crowdHit?.cut.get(k);
      if (!struck && !cut) return [next];
      return [{ ...next, ...(struck ? { struck: [...(next.struck ?? []), ...struck] } : {}), ...(cut ? { cut: [...(next.cut ?? []), ...cut] } : {}) }];
    });
  }
  // Everyone near what explodes is caught in it, once every Throwable has struck.
  const stuck = stepLodged(state.lodged ?? [], fighters, crowd, field, arena, tick, tuning);
  const lodged = [...stuck.lodged, ...landed];
  const sweeps = [...flight.sweeps, ...stuck.off.map((dagger): DaggerSweep => ({ from: dagger.position, to: dagger.position, ended: true, dagger }))];
  stuck.off.forEach((d, k) => bursts.push({ sweep: flight.sweeps.length + k, at: d.position }));
  if (bursts.length > 0) ({ fighters, crowd } = resolveBlasts(bursts, sweeps, fighters, crowd, field, arena, tick, fighting, tuning, emit, delve, state.rng.seed));
  // A body a hold threw has landed: its thrower's blow.
  fighters = resolveSlams(state.fighters, fighters, arena, fighting, tuning, emit, delve);
  // A body knocked down and driven into a Wall is hurt by it, and goes no further.
  if (fighting) fighters = resolveWallSlams(state.fighters, fighters, arena, tuning, emit, delve);
  // A body knocked down and still pushed knocks down whoever it runs into (a Chain Knockdown), after every blow this Tick has landed.
  if (fighting) fighters = resolveChainKnockdowns(state.fighters, fighters, tuning, emit, delve, state.rng.seed);
  // A Bind goes on, tears the Weapon away or is broken, by what every blow this Tick did to the two in it.
  if (fighting) fighters = resolveBinds(fighters, events, tick, arena, tuning, emit);
  // Whoever reaches out for a hold catches, on what every blow has left standing.
  if (fighting) fighters = duckHolds(resolveGrabs(fighters, tick, arena, tuning, emit, state.rng.seed), arena, tuning, emit);
  // A Lost Weapon is taken up, or comes back, on what every blow this Tick has left of its owner.
  if (fighting) fighters = recoverWeapons(fighters, tick, tuning, emit);
  // Every blow landed or Blocked this Tick freezes its attacker and defender (Hit-stop), from next Tick on.
  if (fighting) fighters = applyHitStop(fighters, events, tuning);
  let daggers = [...flying, ...thrown];
  if (fighting)
    fighters = fighters.map((f) => {
      // One on a hook's rope is carried over whatever kills. In the air only the safety net kills: a body that fell out of the Arena, below any ground it could land on.
      const cause = !canBeStruck(f) || f.hookedBy !== undefined ? null : f.air ? (outOfArena(arena, f.y) ? 'Fall' : null) : deadlyGround(arena, f.position.x, f.position.z, f.y);
      return cause ? { ...f, hp: 0, death: { tick, cause, blow: null } } : f;
    });
  if (fighting) fighters = fighters.map((f, i) => (f.hp > 0 || !inDuel(f) ? f : { ...f, death: felled(events, i, fighters, tick, tuning) }));
  // Whatever broke a hold this Tick, a blow or a Death, its victim is let go: no Tick ends with half of one.
  fighters = resolveHolds(state.fighters, fighters, events, arena, tuning, emit);
  // So is one on a hook's rope, or it has come to its thrower's feet.
  ({ fighters, daggers } = resolveHooks(state.fighters, fighters, daggers, events, arena, tuning, emit));
  fighters.forEach((f, i) => {
    if (f.death?.tick === tick) emit({ type: 'Death', fighter: i, cause: f.death.cause });
  });
  // Last, once every blow and Death of the Tick is known: the Players' Rage, then the Primed Blades switched and the effects started and ended, on what Rage is left.
  fighters = fighting ? stepSwitches(stepRage(state.fighters, fighters, intents, events, tuning, emit), intents, tick, tuning, emit) : endEffects(fighters, tick, tuning, emit);
  // A Battle's Duel never ends by its Fighters: the Battle ends by a Rout (`stepBattle`). A Floor's does (a wipe of Team 0).
  const duel = state.crowd && state.delver === undefined ? state.duel : updateDuel(state.duel, fighters, tick, emit, state.delver !== undefined);

  // The seeded generator advances every Tick, so whatever draws from it (the AI Controller) sees a fresh value each Tick.
  return { tick, arena: state.arena, rng: nextFloat(state.rng)[1], fighters, daggers, ...(lodged.length > 0 && { lodged }), duel, events, ...(state.delver === undefined ? {} : { delver: state.delver }), ...(crowd === undefined ? {} : { crowd }) };
}
