/**
 * Disarming (docs/plans/disarm.md, ADR 0038): a Fighter's whole Weapon struck out of its hand, flying a few metres and lying there until its
 * owner takes it up again or it comes back by itself. The Lost Weapon lives on its owner (`FighterState.lost`), so only the owner may take it
 * and it is hashed, snapshotted and rolled back with the Fighter. While it is lost the Fighter is Weaponless (`weaponless`) and Sheathed: it
 * Punches, runs, cannot Block and has nothing to Draw. Its flight is a closed form of the Tick (`lostWeaponAt`) and touches nobody.
 *
 * What Disarms is not decided here: an early Chamber and a Primed Blade's Block both do it by a Bind (`src/sim/bind.ts`).
 */
import * as DMath from '../detMath';
import { sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { IDLE_ACTION, IDLE_MOTION, idleMotionFor, weaponless } from './actions';
import { secondsToTicks } from './constants';
import { inDuel } from './duel';
import type { Emit } from './events';
import { blockedAt, deadly, groundBelow, pushOutOfWalls } from './ground';
import type { Direction } from './intent';
import { fighterTuning } from './mods';
import { followMotion } from './motion';
import { withPose } from './pose';
import type { Action, FighterState, LostWeapon, Vec2 } from './state';
import type { Vec3 } from './vec';

/** Whole turns a struck Weapon makes in its flight, so it lies as it left the hand. */
const FLIGHT_TURNS = 2;

/** How finely (m) the way to the landing spot is walked: well under a body's radius, so no Wall, however thin, is stepped over. */
const WALK_STEP = 0.1;
/** How near a Wall the Weapon may lie, as the share of the body's radius a body standing on it may be pushed out by. */
const WALL_SHARE = 0.5;
/** How many `WALK_STEP`s it lies back from where the standable ground ends (a ledge, lava), so its owner need not walk the edge for it. */
const EDGE_STEPS = 3;

/** The blow that Disarms: the Direction it was struck in (it picks the shoulder it flies over), and where it met the Weapon (default: at the owner's hand). */
export interface DisarmBlow {
  readonly direction?: Direction;
  readonly point?: Vec3;
  /** How far (m) it sends the Weapon (default: `disarm.distance`). */
  readonly distance?: number;
  /** A Primed Blade's Bind (`src/sim/bind.ts`): the event says so. */
  readonly primed?: true;
  /** Torn away at the end of a Bind's circle: it flies high (`LostWeapon.wrenched`). */
  readonly wrenched?: true;
}

/** Whether `f` has its Weapon in hand, so it can be Disarmed: in the Duel, alive, neither Sheathed nor Weaponless. */
export const canBeDisarmed = (f: FighterState): boolean => inDuel(f) && f.hp > 0 && !f.sheathed && !weaponless(f);

/** Actions done with the Weapon in hand: one that loses it is Idle at once. */
const NEEDS_WEAPON: readonly Action['kind'][] = ['Attack', 'Block', 'Bind', 'Whirlwind', 'Cast', 'Hold', 'Sheathe', 'Draw'];

/**
 * Fighter `i` of `fighters` with its Weapon struck from its hand by Fighter `by` on Tick `tick` (event `Disarmed`): `lost`, Sheathed, its pose
 * solved again. The same Fighter when its Weapon is not in its hand (`canBeDisarmed`). It carries on with what it was doing (a Stagger plays
 * on, a Knockdown drops its guard) unless that needs the Weapon, which ends in Idle. `by` may be `i` itself (the dev key): the Weapon then
 * flies the way it faces. Pure.
 */
export function disarmFighter(fighters: readonly FighterState[], i: number, by: number, tick: number, arena: ArenaGeometry, tuning: TuningData, emit: Emit, blow: DisarmBlow = {}): FighterState {
  const f = fighters[i]!;
  if (!canBeDisarmed(f)) return f;
  const { hilt } = f.blade;
  const from: Vec3 = { x: hilt.x, y: hilt.y, z: hilt.z };
  const at = flungTo(fighters[by] ?? f, f, blow.direction, blow.distance ?? tuning.disarm.distance, arena, tuning);
  emit({ type: 'Disarmed', fighter: i, by, point: blow.point ?? from, at, ...(blow.primed && { primed: true as const }), ...(blow.wrenched && { wrenched: true as const }) });
  const idle = f.action.kind === 'Idle' || NEEDS_WEAPON.includes(f.action.kind);
  const action: Action = idle ? IDLE_ACTION : f.action.kind === 'Knockdown' ? { ...f.action, guard: null } : f.action;
  const motion = idle ? followMotion(fighterTuning(tuning, f), f.weapon, f.motion, { name: idleMotionFor({ sheathed: true }), tick: 0 }) : f.motion;
  return withPose({ ...f, action, motion, sheathed: true, lost: { from, at, tick, ...(blow.wrenched && { wrenched: true as const }) } }, tuning);
}

/** How much farther (m) the other shoulder must send it to be taken over the blow's own. */
const FARTHER = 0.05;
/** How much farther (m) from its owner than the striker it must lie to have got past the striker: nearer, its owner has it back in a step or two. */
const PAST = 1;

/**
 * Where the Weapon `striker` strikes from `f` comes to lie: over the striker's shoulder, `disarm.shoulderAngle` round from straight away from it,
 * so its owner has to get past the striker to it. A Left sends it over the striker's right shoulder and a Right over its left, the way the blade
 * travels; any other blow over its right. Where a Wall, a ledge or deadly ground cuts that short, the shoulder it gets farther over; where it gets
 * well past the striker (`PAST`) over neither, whichever is farthest of those two and straight away. Struck away by its owner itself (the dev key): ahead of it.
 */
function flungTo(striker: FighterState, f: FighterState, direction: Direction | undefined, distance: number, arena: ArenaGeometry, tuning: TuningData): Vec3 {
  const land = (along: Vec2): Vec3 => landingSpot(f, along, distance, arena, tuning);
  const ahead = { x: DMath.sin(striker.facing), z: DMath.cos(striker.facing) };
  if (striker === f) return land(ahead);
  const dx = f.position.x - striker.position.x;
  const dz = f.position.z - striker.position.z;
  const gap = DMath.hypot(dx, dz);
  const away = gap > 0 ? { x: dx / gap, z: dz / gap } : ahead;
  // The right of (x, z) is (-z, x) (`rightOf`).
  const angle = (tuning.disarm.shoulderAngle * Math.PI) / 180;
  const c = DMath.cos(angle);
  const s = DMath.sin(angle);
  const over = (side: 1 | -1): Vec3 => land({ x: away.x * c - side * away.z * s, z: away.z * c + side * away.x * s });
  const far = (at: Vec3): number => DMath.hypot(at.x - f.position.x, at.z - f.position.z);
  const farther = (a: Vec3, b: Vec3): Vec3 => (far(b) > far(a) + FARTHER ? b : a);
  const side = direction === 'Right' ? -1 : 1;
  const own = over(side);
  if (far(own) >= distance - FARTHER) return own;
  const best = farther(own, over(side === 1 ? -1 : 1));
  return far(best) >= gap + PAST ? best : farther(best, land(away));
}

/**
 * Where the Weapon struck from `f` along `along` comes to lie: up to `distance` away, as far as its owner could walk straight there, so
 * it can always be taken up again. The way is walked in small steps (`WALK_STEP`) and ends at the first Wall (or ground too high to step on)
 * or where the ground ends, falls away by more than a step, or is deadly (then a little back from that edge, `EDGE_STEPS`); at worst its own
 * feet. An owner in the air is taken to stand on the ground under it; over none it could stand on, the first such ground along the way counts.
 */
function landingSpot(f: FighterState, along: Vec2, distance: number, arena: ArenaGeometry, tuning: TuningData): Vec3 {
  const own = sizedTuning(tuning, f.size);
  const { stepUp } = own.fall;
  const near = own.fighter.radius * WALL_SHARE;
  const { x: px, z: pz } = f.position;
  const standable = (x: number, z: number, maxY: number): number | null => {
    const g = groundBelow(arena, x, z, maxY);
    return g && !deadly(arena.walk[g.surface]!) ? g.y : null;
  };
  let y = standable(px, pz, f.y + stepUp);
  const spots: Vec3[] = [{ x: px, y: y ?? f.y, z: pz }];
  const steps = Math.ceil(distance / WALK_STEP);
  for (let k = 1; k <= steps; k++) {
    const d = (distance * k) / steps;
    const x = px + along.x * d;
    const z = pz + along.z * d;
    const level = y ?? f.y;
    const next = standable(x, z, level + stepUp);
    const free = pushOutOfWalls({ x, z }, next ?? level, arena, own);
    if (blockedAt(arena, x, z, level, own) || DMath.hypot(free.x - x, free.z - z) > near) break;
    if (next !== null && (y === null || y - next <= stepUp + 1e-9)) {
      // The first ground found by an owner over none: nothing before it counts.
      if (y === null) spots.length = 0;
      y = next;
      spots.push({ x, y, z });
    } else if (y !== null) return spots[Math.max(0, spots.length - 1 - EDGE_STEPS)]!;
  }
  return spots[spots.length - 1]!;
}

/** The Ticks a struck Weapon flies before it lies on the ground. */
const flightTicks = (tuning: TuningData): number => secondsToTicks(tuning.disarm.flightSeconds);

/**
 * The Lost Weapons that end this Tick (`tick`), after every blow: one that has landed is taken up by its owner standing on the ground within
 * `disarm.reach` of it and Idle (in hand at once); one lost for `disarm.returnSeconds` is back in its slot, its owner still Sheathed. Event
 * `WeaponRecovered`. The fallen recover nothing. A Fighter frozen by Hit-stop takes nothing up, but its Weapon still comes back in time (the
 * clock is the Tick's). The same Fighters when nothing happens.
 */
export function recoverWeapons(fighters: readonly FighterState[], tick: number, tuning: TuningData, emit: Emit): readonly FighterState[] {
  if (fighters.every((f) => f.lost === undefined)) return fighters;
  const flown = flightTicks(tuning);
  const back = Math.max(flown, secondsToTicks(tuning.disarm.returnSeconds));
  return fighters.map((f, i) => {
    if (!f.lost || !inDuel(f) || f.hp <= 0) return f;
    const { lost, ...rest } = f;
    const age = tick - lost.tick;
    if (age >= flown && takesUp(f, lost, tuning)) {
      emit({ type: 'WeaponRecovered', fighter: i, returned: false });
      return withPose({ ...rest, sheathed: false, motion: followMotion(fighterTuning(tuning, f), f.weapon, f.motion, IDLE_MOTION) }, tuning);
    }
    if (age < back) return f;
    emit({ type: 'WeaponRecovered', fighter: i, returned: true });
    return withPose(rest, tuning);
  });
}

/** Whether `f` stands where it takes its lying Weapon up: Idle on the ground, unfrozen, within `disarm.reach` of it and on its level. */
const takesUp = (f: FighterState, { at }: LostWeapon, tuning: TuningData): boolean =>
  f.action.kind === 'Idle' && !f.air && !f.hitStop && Math.abs(f.y - at.y) < tuning.fighter.height && DMath.hypot(f.position.x - at.x, f.position.z - at.z) <= tuning.disarm.reach;

/** Where a Lost Weapon is at one moment (`lostWeaponAt`). */
export interface LostWeaponPose {
  /** Its hilt in the air, the spot it lies on once landed. */
  readonly position: Vec3;
  /** How far (radians) it has turned end over end since it left the hand; a whole number of turns once landed. */
  readonly turn: number;
  /** How far through its flight it is, 0 to 1. */
  readonly flown: number;
  readonly landed: boolean;
}

/**
 * Where a Lost Weapon is on Tick `tick` (a fraction of one between two, for the Renderer) and how it has turned: from the hand to where it
 * lies over `disarm.flightSeconds`, evenly over the ground, in an arc `disarm.arcHeight` above the straight line (`disarm.bind.arcHeight` for one
 * wrenched away in a Bind). A closed form: no state.
 */
export function lostWeaponAt(lost: LostWeapon, tick: number, tuning: TuningData): LostWeaponPose {
  const ticks = flightTicks(tuning);
  const age = tick - lost.tick;
  const u = age >= ticks ? 1 : Math.max(0, age / ticks);
  const { from, at } = lost;
  const arc = lost.wrenched ? tuning.disarm.bind.arcHeight : tuning.disarm.arcHeight;
  const y = from.y + (at.y - from.y) * u + 4 * arc * u * (1 - u);
  return { position: u === 1 ? at : { x: from.x + (at.x - from.x) * u, y, z: from.z + (at.z - from.z) * u }, turn: FLIGHT_TURNS * 2 * Math.PI * u, flown: u, landed: u === 1 };
}
