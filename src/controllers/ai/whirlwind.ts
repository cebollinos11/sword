/**
 * The Whirlwind: beginning and steering its own (`spinMoment`, `ownWhirlwind`, `spinSteer`), and answering an
 * enemy's (`answerWhirlwind`).
 */
import * as DMath from '../../detMath';
import { canThrow, type FighterState, hasRageFor, IDLE_INTENT, type Intent, mirrorDirection, type SimState, specialOf, throwTimings, TICK_SECONDS, type Vec2, whirlwindTimings } from '../../sim';
import type { Ally, Enemy, Observation, Sighting, TeamView } from './types';
import { LEVEL, ZERO } from './constants';
import { type AiContext, attacksOf, chance, random, swingReach, unit, world, thrustReach } from './context';
import { ownTimings } from './sight';
import { pathIsSafe, retreat, safeMove } from './safety';
import { clearLine, narrowLine, turnOf } from './team';
import { blastSafe, ownThrowable, throwAim } from './throwing';
import { chooseDirection, startAttack } from './attack';
import { answerTo } from './specialSeen';

/** Beginning a Whirlwind, an enemy this far (m) beyond its own reach (flat) still counts for the spin. */
const WHIRL_NEAR = 1.5;

/** An ally this far (m) beyond its own reach (flat) forbids a Whirlwind: the spin would catch it. */
const WHIRL_ALLY = 1.0;

/** Spinning, it steers by the enemies and allies within this far (m). */
const SPIN_LOOK = 5;

/** Spinning, a steer is kept only if the ground this far (m) ahead along it is safe. */
const SPIN_AHEAD = 2;

/** Held armed with no safe way to spin, it lets go anyway after this many Ticks. */
const SPIN_WAIT = 60;

/** It switches its Primed Blade on with its target within this far (m). */
const PRIME_WITHIN = 6;

/**
 * Whether it presses for its Primed Blade this Tick (`primeRate`; docs/plans/primed-blade.md): drawn, its Special that one, off, and its target
 * near. On, it leaves it on until a Block spends it. No random number is drawn before the last test, so an AI that never does draws nothing.
 */
export const primeMoment = (ctx: AiContext, self: FighterState, focused: Enemy): boolean =>
  ctx.skill.primeRate > 0 && !self.special && !self.specialHeld && !self.sheathed && focused.level && focused.flat <= PRIME_WITHIN && specialOf(self, ctx.tuning)?.kind === 'primed' && hasRageFor(self, ctx.tuning) && chance(ctx, ctx.skill.primeRate);

/** Seeing a Whirlwind hold it cannot hit first, it backs out this far (m) beyond the spinner's reach. */
const WHIRL_CLEAR = 1.5;

/** Seeing a Spin it cannot interrupt, it Blocks once the spinner's blade is within this far (m) beyond the spinner's reach. */
const WHIRL_BLOCK = 1.0;

/** It answers a Spin only within this far (m) beyond the spinner's reach (a hold, within WHIRL_CLEAR + 1). */
const WHIRL_WATCH = 2.5;

/**
 * The moment for a Whirlwind of its own (`whirlwindRate`): Idle on the ground, drawn, level with its focus, with the Whirlwind for
 * its Special, two or more enemies within its reach + WHIRL_NEAR (or its focus there, down or Staggered), no ally within its reach +
 * WHIRL_ALLY of any point of the straight drive (a teammate in the way would be Staggered), and safe ground along the whole drive toward its focus
 * (along its facing when the focus stands on its spot: `driveClear`). Then, at `whirlwindRate` per Tick, it begins the hold, to a
 * side drawn once. With only its focus standing in reach, it spins at it too, at `whirlwindAlone` (rolled once that moment
 * comes, after `whirlwindRate`). No random number is drawn before the last tests, so an AI that never Whirlwinds draws nothing.
 */
export function spinMoment(ctx: AiContext, state: SimState, self: FighterState, focused: Enemy, enemies: readonly Enemy[], mates: readonly Ally[], toward: Vec2, base: Intent): Intent | null {
  if (ctx.skill.whirlwindRate <= 0 || self.action.kind !== 'Idle' || self.air || self.sheathed || !focused.level || specialOf(self, ctx.tuning)?.kind !== 'whirlwind' || !hasRageFor(self, ctx.tuning) || answerTo(ctx, focused.o)?.spare) return null;
  const myReach = swingReach(ctx, self);
  const within = myReach + WHIRL_NEAR;
  const down = focused.flat <= within && (focused.o.action.kind === 'Knockdown' || focused.o.action.kind === 'Stagger');
  // A lone enemy standing in reach: only a Showoff spins at it (`whirlwindAlone`, rolled after the rest).
  const alone = !down && enemies.filter((e) => e.level && e.flat <= within && !answerTo(ctx, e.o)?.spare).length < 2;
  if (alone && (ctx.skill.whirlwindAlone <= 0 || focused.flat > within)) return null;
  // With its focus on its own spot it has no direction: the drive goes along its facing.
  const dir = toward.x === 0 && toward.z === 0 ? { x: DMath.sin(self.facing), z: DMath.cos(self.facing) } : toward;
  if (!driveClear(ctx, state, self, dir, mates)) return null;
  if (!chance(ctx, ctx.skill.whirlwindRate)) return null;
  if (alone && !chance(ctx, ctx.skill.whirlwindAlone)) return null;
  return { ...base, special: true, direction: random(ctx) < 0.5 ? 'Left' : 'Right' };
}

/**
 * Whether a Whirlwind driving along `dir` (a unit vector) for its whole length is clear: safe ground all the way (`pathIsSafe`)
 * and no teammate (`mates`) within its reach + WHIRL_ALLY of any point of the straight drive.
 */
function driveClear(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2, mates: readonly Ally[]): boolean {
  const drive = ctx.tuning.whirlwind.driveSpeed * whirlwindTimings(ctx.tuning).spinTicks * TICK_SECONDS;
  const allyWithin = swingReach(ctx, self) + WHIRL_ALLY;
  for (const { o } of mates) {
    const rx = o.position.x - self.position.x;
    const rz = o.position.z - self.position.z;
    const along = Math.min(drive, Math.max(0, rx * dir.x + rz * dir.z));
    if (DMath.hypot(rx - dir.x * along, rz - dir.z * along) <= allyWithin) return false;
  }
  const { tuning: tn, arena } = world(ctx, state);
  return pathIsSafe(arena, tn, self.position, self.y, dir, drive);
}

/**
 * Its own Whirlwind, once begun (null when it has none, or in its Recovery, which it plays as any). Wind-up: it checks its drive
 * along its facing (`driveClear`) every Tick, as the Spin's heading is its facing on the Tick it lets go. Unarmed and not clear, it
 * lets go (the hold is cancelled). Armed and clear, it lets go (a Spin). Armed and not clear, it keeps holding and turns to the first
 * of its focus, a quarter turn either way and back whose drive is clear (none: its focus), letting go anyway after SPIN_WAIT Ticks
 * armed. It never Attacks, Blocks, Kicks, throws, Crouches or Jumps. Spin: it steers (`spinSteer`) and does nothing else.
 */
export function ownWhirlwind(ctx: AiContext, state: SimState, self: FighterState, focused: Enemy, aimAt: (o: Sighting, flat: number) => Intent, enemies: readonly Enemy[], mates: readonly Ally[]): Intent | null {
  const a = self.action;
  if (a.kind !== 'Whirlwind') return null;
  if (a.phase === 'Wind-up') {
    const dist = focused.flat;
    const toward: Vec2 = dist > 0 ? { x: (focused.o.position.x - self.position.x) / dist, z: (focused.o.position.z - self.position.z) / dist } : ZERO;
    const aim = aimAt(focused.o, dist);
    // Unarmed, it is still turning to its focus: judge the drive it will face (its focus bearing), not the bearings it sweeps past.
    const facing = a.armed ? self.facing : (aim.face ?? self.facing);
    const clear = driveClear(ctx, state, self, { x: DMath.sin(facing), z: DMath.cos(facing) }, mates);
    if (!a.armed) {
      return clear ? { ...aim, special: true, move: dist > swingReach(ctx, self) ? safeMove(ctx, state, self, toward) : ZERO } : { ...aim, special: false };
    }
    if (clear || a.ticks - whirlwindTimings(ctx.tuning).armTicks >= SPIN_WAIT) return { ...aim, special: false, move: dist > swingReach(ctx, self) ? safeMove(ctx, state, self, toward) : ZERO };
    const bearing = aim.face ?? self.facing;
    const turn = [bearing, bearing + Math.PI / 2, bearing - Math.PI / 2, bearing + Math.PI].find((f) => driveClear(ctx, state, self, { x: DMath.sin(f), z: DMath.cos(f) }, mates));
    return { ...aim, special: true, face: turn ?? bearing };
  }
  if (a.phase === 'Spin') return { ...IDLE_INTENT, face: spinSteer(ctx, state, self, a.heading ?? 0, enemies, mates) };
  return null;
}

/**
 * An enemy Whirlwind it answers (`whirlwindRead`), as seen Reaction Time ago, while it is Idle or Blocking: the nearest enemy
 * on a near level holding one within its reach + WHIRL_CLEAR + 1, or Spinning within its reach + WHIRL_WATCH, rolled once per
 * phase (`whirlReads`). Seeing a hold, it Attacks if that lands before it can arm, else backs out beyond reach + WHIRL_CLEAR.
 * Seeing a Spin, it interrupts it with a Thrust or a dagger that lands before the blade can reach it, else Blocks the mirrored
 * side once the blade is within WHIRL_BLOCK, else steps away. Never a Jump or a Crouch. Played as one of a team it rolls its turn
 * as any Attack does (`turnOf`), so `keepClear` guards its swing, and it starts no Attack with an ally in the swing line.
 * Null: nothing to answer.
 */
export function answerWhirlwind(ctx: AiContext, state: SimState, self: FighterState, seen: Observation, enemies: readonly Enemy[], mates: readonly Ally[], aimAt: (o: Sighting, flat: number) => Intent, team: TeamView | null): Intent | null {
  if (ctx.skill.whirlwindRead <= 0 || self.sheathed || (self.action.kind !== 'Idle' && self.action.kind !== 'Block')) return null;
  // A roll is kept only while its spinner is still in a Whirlwind (as seen).
  if (ctx.memory.whirlReads.length > 0) {
    ctx.memory.whirlReads = ctx.memory.whirlReads.filter((r) => {
      const a = seen.fighters[r.fighter]?.action;
      return a?.kind === 'Whirlwind' && a.phase !== 'Recovery';
    });
  }
  const spinner = enemies.find(({ o, flat, near }) => {
    const a = o.action;
    if (!near || a.kind !== 'Whirlwind') return false;
    const reach = swingReach(ctx, o);
    return a.phase === 'Wind-up' ? flat <= reach + WHIRL_CLEAR + 1 : a.phase === 'Spin' && flat <= reach + WHIRL_WATCH;
  });
  if (!spinner || spinner.o.action.kind !== 'Whirlwind') return null;
  const spin = spinner.o.action;
  if (spin.phase !== 'Wind-up' && spin.phase !== 'Spin') return null;
  const since = seen.tick - spin.ticks;
  const rolled = ctx.memory.whirlReads.find((r) => r.fighter === spinner.i);
  let read = rolled?.read ?? false;
  if (rolled?.phase !== spin.phase || rolled.since !== since) {
    // It reads it (`whirlwindRead`) and defends at all (`defendRate`, drawing nothing at 1).
    read = chance(ctx, ctx.skill.whirlwindRead) && chance(ctx, ctx.skill.defendRate);
    ctx.memory.whirlReads = [...ctx.memory.whirlReads.filter((r) => r.fighter !== spinner.i), { fighter: spinner.i, phase: spin.phase, since, read }].sort((x, y) => x.fighter - y.fighter);
  }
  if (!read) return null;

  ctx.memory.feintPlan = null;
  const { o, flat: dist } = spinner;
  const R = swingReach(ctx, o);
  const myReach = swingReach(ctx, self);
  const base = aimAt(o, dist);
  const toward: Vec2 = dist > 0 ? { x: (o.position.x - self.position.x) / dist, z: (o.position.z - self.position.z) / dist } : ZERO;
  const away: Vec2 = { x: -toward.x, z: -toward.z };

  if (spin.phase === 'Wind-up') {
    // Ticks from now before it can arm: its Attack must Release (about half through) before that. `timed`: no Feint to spoil it.
    const left = whirlwindTimings(ctx.tuning).armTicks - spin.ticks - ctx.reactionTicks;
    const direction = chooseDirection(ctx, self, o, dist, narrowLine(ctx, self));
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
    const walk = Math.ceil(Math.max(0, dist - myReach) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
    if (Math.max(windUpEnd, walk) + Math.ceil((releaseEnd - windUpEnd) / 2) < left && !turnOf(ctx, state.tick, self, team, toward, dist, myReach).line) {
      return startAttack(ctx, state.tick, self, o, dist, dist > myReach ? { ...base, move: toward } : base, { swingIn: dist > myReach, direction, timed: true });
    }
    if (dist <= R + WHIRL_CLEAR) return { ...base, move: retreat(ctx, state, self, away) };
    return base;
  }

  // A Spin: how many Ticks before the blade can reach it, the spinner driving along its heading (less than full speed when not at it).
  const heading = spin.heading ?? 0;
  const closing = Math.max(0.3, DMath.sin(heading) * -toward.x + DMath.cos(heading) * -toward.z);
  const reachIn = dist <= R ? 0 : (dist - R) / (ctx.tuning.whirlwind.driveSpeed * TICK_SECONDS * closing);
  if (attacksOf(ctx, self).includes('Thrust') && dist <= myReach + thrustReach(ctx, self) && dist > R && !turnOf(ctx, state.tick, self, team, toward, dist, myReach + thrustReach(ctx, self)).line) {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, 'Thrust');
    if (windUpEnd + Math.ceil((releaseEnd - windUpEnd) / 2) + ctx.reactionTicks < reachIn) return startAttack(ctx, state.tick, self, o, dist, base, { direction: 'Thrust', timed: true });
  }
  // A Throwable only from an AI that throws at all (`throwRate` above 0: the NoThrow Quirk sets it to 0), and never a Fuma (one that cuts
  // on through Fighters: it may wound an ally, and only Staggers a spinner), nor what would blow up on itself or an ally. A Spear's Knockdown ends the Spin.
  if (ctx.skill.throwRate > 0 && canThrow(self, ctx.tuning) && !ownThrowable(ctx, self).pierces && blastSafe(ctx, self, ownThrowable(ctx, self), o, dist, mates) && dist > R + 1 && dist <= ctx.tuning.ai.throwRange && clearLine(ctx, state, self, o) && throwTimings(ctx.tuning, self).windUpEnd + ctx.reactionTicks < reachIn) {
    ctx.memory.aimError = 0;
    return { ...base, ...throwAim(ctx, self, o, dist), throw: true };
  }
  if (dist <= R + WHIRL_BLOCK) return { ...base, block: true, direction: mirrorDirection(spin.direction) };
  return { ...base, move: retreat(ctx, state, self, away) };
}

/**
 * Where a Spin steers its drive (a yaw): toward the enemies on its level within SPIN_LOOK (each weighted by 1 / its distance, at
 * least 1 m) and away from the allies there (1.5 times as hard); no pull keeps the `heading`. A steer is kept only if the ground
 * SPIN_AHEAD along it is safe; else the first safe of the heading, a quarter turn either way, and back (none: the heading).
 */
function spinSteer(ctx: AiContext, state: SimState, self: FighterState, heading: number, enemies: readonly Enemy[], mates: readonly Ally[]): number {
  let x = 0;
  let z = 0;
  const pull = (o: Sighting, flat: number, k: number) => {
    const u = unit({ x: o.position.x - self.position.x, z: o.position.z - self.position.z });
    x += (k * u.x) / Math.max(1, flat);
    z += (k * u.z) / Math.max(1, flat);
  };
  for (const e of enemies) if (e.level && e.flat <= SPIN_LOOK) pull(e.o, e.flat, 1);
  for (const al of mates) {
    const flat = DMath.hypot(al.o.position.x - self.position.x, al.o.position.z - self.position.z);
    if (flat <= SPIN_LOOK && Math.abs(al.o.y - self.y) < LEVEL) pull(al.o, flat, -1.5);
  }
  const chosen = DMath.hypot(x, z) < 1e-6 ? heading : DMath.atan2(x, z);
  const { tuning: tn, arena } = world(ctx, state);
  for (const f of [chosen, heading, heading + Math.PI / 2, heading - Math.PI / 2, heading + Math.PI]) {
    if (pathIsSafe(arena, tn, self.position, self.y, { x: DMath.sin(f), z: DMath.cos(f) }, SPIN_AHEAD)) return f;
  }
  return heading;
}
