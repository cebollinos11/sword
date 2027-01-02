/**
 * Disarmed (`FighterState.lost`, docs/plans/disarm.md): it goes and takes its Weapon up. Weaponless it runs (`sheathedWalkFactor`), far faster than
 * an enemy with its Weapon in hand walks after it, its Weapon mostly lying behind whoever struck it: so it runs for it as soon as it has
 * seen it fly (its Reaction Time), rather than back away or Punch, and waits on the spot should it come before the Weapon does. An enemy in its way
 * it boxes for a while (`BOX_FOR`), then goes round; one that stands on it, it boxes. What it meets on the way (an Attack, a Throwable, a
 * Whirlwind, a Kick) it answers as one with no Weapon does (`slip`), drifting on to its Weapon. It keeps nothing: every Tick is decided from the
 * state and what it sees, and nothing is drawn.
 */
import * as DMath from '../../detMath';
import { blockedAt, deadlyGround, type FighterState, groundBelow, IDLE_INTENT, type Intent, secondsToTicks, type SimState, type Vec2 } from '../../sim';
import { pushOutOfWalls } from '../../sim/ground';
import type { Enemy } from './types';
import { LEVEL, ZERO } from './constants';
import { type AiContext, unit, world } from './context';
import { approach } from './jumping';
import { keepsOffFor, safeMove } from './safety';

/** It stands still this near (m) its Weapon: well inside `disarm.reach`, so it takes it up as soon as it is Idle and the Weapon lies there. */
export const FETCH_STOP = 0.25;

/** An enemy within this far (m) of the straight way to its Weapon, before it, stands in the way. */
const IN_WAY = 0.8;

/** An enemy this near (m) its Weapon stands on it: their bodies would touch before it is in `disarm.reach`. */
const ON_IT = 0.35;

/** An enemy in the way and this near (m) it boxes, for its first BOX_FOR seconds without its Weapon; from then on it goes round. */
const BOX_AT = 1.6;
const BOX_FOR = 1.5;

/** Going round an enemy, it passes it this far (m) off. */
const ROUND = 1.6;

/** How finely (m) the straight way to its Weapon is looked along (`straightThere`). */
const LOOK_STEP = 0.2;
/** A Wall that would push its body off that way by less than this share of its radius it slides along. */
const GRAZE = 0.6;

/**
 * Its walk to its Lost Weapon this Tick, running where it looks; standing (as `stand`: facing its enemy) once it is there, and through its Reaction Time. Null when it has none
 * lost, or boxes instead: an enemy in the way that it does not go round (yet), no safe way round one, or its Weapon lying where it does not go with an
 * enemy near (`keepsOffFor`: wary, by Lava). `enemies` are those it sees (none: it simply walks there).
 */
export function fetchWeapon(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], stand: Intent): Intent | null {
  const { lost } = self;
  if (!lost) return null;
  // It has to see where it flies first.
  if (state.tick - lost.tick < ctx.reactionTicks) return { ...stand, move: ZERO };
  const { at } = lost;
  const dx = at.x - self.position.x;
  const dz = at.z - self.position.z;
  const far = DMath.hypot(dx, dz);
  const level = Math.abs(at.y - self.y) < LEVEL;
  if (far <= FETCH_STOP && level) return { ...stand, move: ZERO };
  if (enemies.length > 0 && keepsOffFor(ctx, state, self, at)) return null;

  const way = { x: dx / far, z: dz / far };
  const straight = level && straightThere(ctx, state, self, way, far);
  const blocker = straight ? inTheWay(ctx, self, enemies, way, far) : null;
  if (blocker) {
    if (blocker.on || (blocker.flat <= BOX_AT && state.tick - lost.tick < secondsToTicks(BOX_FOR))) return null;
    const round = goRound(ctx, state, self, blocker);
    return round && running(round);
  }
  if (straight) return running(way);
  const walk = approach(ctx, state, self, { position: { x: at.x, z: at.z }, y: at.y, airborne: false });
  // Off the navmesh, or on one Walk Surface with the straight way not clear: `approach` walks straight at it, so mind the ground.
  const move = ctx.memory.route || ctx.memory.jumpRun ? walk.move : safeMove(ctx, state, self, walk.move);
  return { ...running(move), ...walk, move };
}

/** Walking along `move`, looking where it goes. */
const running = (move: Vec2): Intent => ({ ...IDLE_INTENT, move, face: move.x === 0 && move.z === 0 ? null : DMath.atan2(move.x, move.z) });

/** An enemy standing in the way: where it is by now (`dx`, `dz` from this Fighter, led as it was seen moving), and how near it is. */
interface Blocker {
  readonly dx: number;
  readonly dz: number;
  readonly flat: number;
  /** How far off the way it stands, positive to the right of one going along it (`way` × its place). */
  readonly off: number;
  readonly way: Vec2;
  /** It stands on the Weapon (ON_IT). */
  readonly on: boolean;
}

/** The nearest enemy on its level that stands in the straight way, `far` (m) along `way`, to its Weapon; null with none. */
function inTheWay(ctx: AiContext, self: FighterState, enemies: readonly Enemy[], way: Vec2, far: number): Blocker | null {
  let best: Blocker | null = null;
  for (const { o, near } of enemies) {
    if (!near || o.action.kind === 'Knockdown') continue;
    const dx = o.position.x + o.velocity.x * ctx.reactionTicks - self.position.x;
    const dz = o.position.z + o.velocity.z * ctx.reactionTicks - self.position.z;
    const along = dx * way.x + dz * way.z;
    const off = way.x * dz - way.z * dx;
    const flat = DMath.hypot(dx, dz);
    const on = DMath.hypot(along - far, off) < ON_IT;
    if (along > 0 && (on || (along < far && Math.abs(off) < IN_WAY)) && (!best || flat < best.flat)) best = { dx, dz, flat, off, way, on };
  }
  return best;
}

/** Its step round `b`, ROUND off it, on the side its Weapon lies more to (else the other): null when neither is safe ground. */
function goRound(ctx: AiContext, state: SimState, self: FighterState, b: Blocker): Vec2 | null {
  const near = b.off > 0 ? -1 : 1;
  const cross = { x: -b.way.z, z: b.way.x };
  for (const side of [near, -near]) {
    const to = unit({ x: b.dx + cross.x * side * ROUND, z: b.dz + cross.z * side * ROUND });
    const move = safeMove(ctx, state, self, to);
    // Turned right back by the ground, it is no way round.
    if (move.x * to.x + move.z * to.z > 0.5) return move;
  }
  return null;
}

/**
 * Whether it can walk straight to its Weapon, `far` (m) along `way`: on standable ground all the way, no step too high or too low, no Wall. A
 * Weapon may lie nearer a ledge than `safeMove` would step, so its way is judged only as far as it goes.
 */
function straightThere(ctx: AiContext, state: SimState, self: FighterState, way: Vec2, far: number): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  const { stepUp } = tn.fall;
  let y = self.y;
  for (let d = LOOK_STEP; d < far + LOOK_STEP; d += LOOK_STEP) {
    const k = Math.min(d, far);
    const x = self.position.x + way.x * k;
    const z = self.position.z + way.z * k;
    const g = groundBelow(arena, x, z, y + stepUp);
    if (!g || y - g.y > stepUp + 1e-9 || deadlyGround(arena, x, z, g.y) || blockedAt(arena, x, z, y, tn)) return false;
    const free = pushOutOfWalls({ x, z }, g.y, arena, tn);
    if (DMath.hypot(free.x - x, free.z - z) > tn.fighter.radius * GRAZE) return false;
    y = g.y;
  }
  return true;
}
