/**
 * Routes and Jumps: following the navmesh and its jump Links (`routeTo`, `approach`, `takeJump`, `flying`), escaping
 * by one (`escapeLink`), meeting a Landing (`meetLanding`), jumping Attacks (`leapAttack`) and hops (`hopStep`).
 */
import * as DMath from '../../detMath';
import { battlefieldOf, type Direction, type FighterState, findPath, inDuel, type Intent, JITTER_POS, JUMP_HOLDS, jumpArc, jumpArcFrom, jumpIsSafe, type JumpLink, JUMP_RUNUP, levelJump, mirrorDirection, navMesh, navPolygon, type PathOptions, roundWalls, seesBody, type SightBody, type SimState, steer, TICK_SECONDS, type Vec2 } from '../../sim';
import { arenaTuning } from '../../sim/delver';
import { atan2Angle } from '../../math';
import type { TuningData } from '../../tuning';
import type { Enemy, JumpRun, Sighting, TeamView, Waypoint } from './types';
import { DEFEND_LEVEL, DEG, LEVEL, SWING_IN_HOLD, ZERO } from './constants';
import { type AiContext, attacksOf, chance, guardOf, isKickThreat, isThreat, pick, swingReach, unit, world, thrustReach } from './context';
import { ownTimings } from './sight';
import { bodyTurnsToLava, safe, safeMove } from './safety';
import { narrowLine } from './team';
import { aim } from './footwork';
import { startAttack } from './attack';

/** A route is re-planned at least this often (Ticks), as its target moves about. */
const REPATH_TICKS = 30;

/** Within this far (m) of the edge of the drop Link its route takes next, a walk holds while a Fighter is settling below (`holdForLanding`). */
const DROP_HOLD_AT = 1.2;

/** A Fighter in the air or Staggered below a drop Link, this near (m) its edge, is where a Fighter dropping would land on it. */
const LANDING_CLEAR = 1.6;

/** A jump Link is run up to from this far (m) behind its takeoff, along its heading (a shortcut's run-up point is on its takeoff's Walk Surface: `JUMP_RUNUP`). */
const RUNUP = JUMP_RUNUP;

/** Lining up for a jump Link, it is at the run-up point once this close (m) to it. */
const LINED_UP = 0.12;

/**
 * Running in, it presses Jump once it is no more than this far (m) short of the takeoff along the heading. It is lined
 * up within LINED_UP across it, and a Tick's walk takes it less than this past it: well inside the error check's JITTER_POS.
 */
const TAKEOFF_SHORT = 0.1;

/** Disengaging, it takes a jump Link away from its enemy whose takeoff is within this far (m). */
const ESCAPE_NEAR = 2.5;

/** Meeting a Landing, it stands this much (m) inside its reach of where the enemy comes down. */
const LANDING_INSIDE = 0.1;

/** It gives up on a jump Link it is still not airborne on this many Ticks after it could have walked to the run-up point. */
const JUMP_PATIENCE = 120;

/** A jump Link it gave up on is left out of its routes for this many Ticks. */
const JUMP_RETRY = 60;

/**
 * Jump steps: it hops out from between two enemies in reach seen more than PINCER apart (radians, from it), or round to a
 * flank slot more than HOP_SLOT off its bearing when the walk round is blocked: unsafe, or an ally in the way (within
 * ALLY_AHEAD (m) along it and ALLY_ASIDE across). Its arc stays HOP_CLEAR beyond every enemy's reach and ALLY_CLEAR from
 * every ally, and it takes off with no enemy Attack or Kick seen coming within reach and HOP_THREAT more.
 */
const PINCER = 120 * DEG;

const HOP_SLOT = 20 * DEG;
const ALLY_AHEAD = 1.5;
const ALLY_ASIDE = 0.8;
const HOP_CLEAR = 0.1;
const ALLY_CLEAR = 0.6;
const HOP_THREAT = 0.5;

/** ...a pincer is two enemies within this much (m) beyond their reach. */
const PINCER_NEAR = 0.3;

/**
 * Standing still instead of `move` while it is at the edge of the drop Link its route takes next and a Fighter still settling on the
 * ground below it (in the air, or Staggered by its own Landing) is close to where it would land: a body dropping onto another
 * pushes it hard, and a team funnelled down a ledge too small for two lands on the one before it and shoves it off the ground
 * (into an Abyss, from a pad of a Hall's far side). It goes on once they have cleared the landing.
 */
export function holdForLanding(ctx: AiContext, state: SimState, self: FighterState, fighter: number, move: Vec2): Vec2 {
  const link = ctx.memory.route?.links?.[0];
  if (link === undefined || self.air || (move.x === 0 && move.z === 0)) return move;
  const { tuning: tn, arena } = world(ctx, state);
  const l = navMesh(arena, tn).links[link]!;
  if (l.kind !== 'drop') return move;
  const toEdge = (p: Vec2): number => {
    const e = { x: l.right.x - l.left.x, z: l.right.z - l.left.z };
    const t = Math.max(0, Math.min(1, ((p.x - l.left.x) * e.x + (p.z - l.left.z) * e.z) / (e.x * e.x + e.z * e.z || 1)));
    return DMath.hypot(l.left.x + e.x * t - p.x, l.left.z + e.z * t - p.z);
  };
  if (toEdge(self.position) > DROP_HOLD_AT) return move;
  const settling = state.fighters.some(
    (o, i) => i !== fighter && inDuel(o) && o.y < self.y - ctx.tuning.fall.stepUp && (o.air !== undefined || o.action.kind === 'Stagger') && toEdge(o.position) <= LANDING_CLEAR,
  );
  return settling ? ZERO : move;
}

/**
 * Its route to `target` (Links, from where it stands), re-planned when either changes surface or every REPATH_TICKS;
 * null when they share a Walk Surface, either is off the navmesh, it is in the air, or there is no way. It follows jump
 * Links held no longer than its `jumpNav` (none while Slowed, as a Slowed Jump falls short), except one it just gave up on.
 * A Battle's open field (it has a Crowd and no Walls) has no ledges or Links: it walks straight there, and never builds a navmesh
 * for the field's thousands of Walk Surfaces. A hand-built Battle map (Walls, no jump Links) is routed like any Arena.
 */
function routeTo(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint): readonly number[] | null {
  if (!routesOnNavMesh(ctx.tuning, state)) {
    ctx.memory.route = null;
    return null;
  }
  const { tuning: tn, arena } = world(ctx, state);
  const me = { x: self.position.x, z: self.position.z, y: self.y };
  const it = { x: target.position.x, z: target.position.z, y: target.y };
  const from = navPolygon(arena, tn, me);
  const to = navPolygon(arena, tn, it);
  if (from < 0 || to < 0 || from === to || self.air) {
    if (from === to) ctx.memory.route = null;
    return null;
  }
  const r = ctx.memory.route;
  if (!r || r.from !== from || r.to !== to || state.tick - r.at >= REPATH_TICKS) {
    ctx.memory.failedJumps = ctx.memory.failedJumps.filter((f) => state.tick - f.at < JUMP_RETRY);
    const { jumpNav } = ctx.skill;
    const options: PathOptions = { jumps: jumpNav >= 0 && !self.slow, maxJumpHold: jumpNav, exclude: ctx.memory.failedJumps.map((f) => f.link) };
    ctx.memory.route = { from, to, at: state.tick, links: findPath(arena, tn, me, it, options) };
  }
  return ctx.memory.route!.links;
}

/** Whether the next Link of its route to `target` is a jump Link. */
export function jumpFirst(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint): boolean {
  const first = routeTo(ctx, state, self, target)?.[0];
  if (first === undefined) return false;
  const { tuning: tn, arena } = world(ctx, state);
  return navMesh(arena, tn).links[first]!.kind === 'jump';
}

/**
 * Whether a Wall stands between it and `target` and its route leads round: they fight on the two sides of a thin Wall (a Hall's inner ring), where
 * no blade reaches. A low Wall it sees over does not count, nor one with no way round. Without its route's Links there is none to look for.
 */
export function walledOff(ctx: AiContext, state: SimState, self: FighterState, target: Sighting): boolean {
  if (!routeTo(ctx, state, self, target)?.length) return false;
  const body = (f: Pick<Sighting, 'position' | 'y' | 'size' | 'crouch'>): SightBody => ({ x: f.position.x, y: f.y, z: f.position.z, tall: f.size?.height ?? 1, low: f.crouch * ctx.tuning.fighter.crouchDepth });
  return !seesBody(world(ctx, state).arena, [], body(self), body(target));
}

/**
 * Which way to walk to `target` (and when to Jump): straight at it on the same Walk Surface (or off the navmesh),
 * else towards the next corner of its route there, or through the jump Link its route takes next (`takeJump`); with
 * no way there, as near as it safely can. With `round` (walking to a spot, `walkTo`) it goes round a Wall standing on a Walk Surface in its way
 * (`roundWalls`); a fight has its own answer to one between it and its enemy (`walledOff`).
 */
export function approach(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint, round = false): Pick<Intent, 'move' | 'jump' | 'jumpHeld'> {
  const { tuning: tn, arena } = world(ctx, state);
  const run = ctx.memory.jumpRun;
  if (run?.escape && run.stage !== 'Fly') return takeJump(ctx, state, self, run.link, navMesh(arena, tn).links[run.link] as JumpLink);
  const links = routeTo(ctx, state, self, target);
  const first = links?.[0] === undefined ? undefined : navMesh(arena, tn).links[links[0]]!;
  if (first?.kind === 'jump') {
    // Its enemy in the air may be on its way here: wait to see where it lands, rather than both taking the Links at once
    // and swapping levels, again and again. The wait does not count against the run.
    if (target.airborne) {
      if (run && run.link === links![0]) ctx.memory.jumpRun = { ...run, deadline: run.deadline + 1 };
      return { move: ZERO };
    }
    return takeJump(ctx, state, self, links![0]!, first);
  }
  // Lining up it may step back onto the Walk Surface before its takeoff's: it carries on, or the two would swap for good.
  if (run && run.stage !== 'Fly' && first && links![1] === run.link && !target.airborne) return takeJump(ctx, state, self, run.link, navMesh(arena, tn).links[run.link] as JumpLink);
  if (ctx.memory.jumpRun?.stage !== 'Fly') ctx.memory.jumpRun = null;
  const next = links ? steer(arena, tn, links, self.position, target.position) : target.position;
  const goal = round && !self.air ? roundWalls(arena, tn, self.position, self.y, next) : next;
  const move = unit({ x: goal.x - self.position.x, z: goal.z - self.position.z });
  // No way there it can take: go as near as it safely can, never off a ledge or into Lava or Water.
  return { move: ctx.memory.route && !ctx.memory.route.links ? safeMove(ctx, state, self, move) : move };
}

/**
 * Carry out jump Link `id` (`link`): walk to the run-up point RUNUP behind its takeoff, then run in along its heading
 * and press Jump as it reaches the takeoff (holding it while it flies: `flying`). Pushed off the line (or past the
 * takeoff), it lines up again; not airborne in time, it gives up on the Link (`giveUpJump`).
 */
export function takeJump(ctx: AiContext, state: SimState, self: FighterState, id: number, link: JumpLink): Pick<Intent, 'move' | 'jump' | 'jumpHeld'> {
  const { takeoff, heading } = link;
  const runup = { x: takeoff.x - heading.x * RUNUP, z: takeoff.z - heading.z * RUNUP };
  const toRunup = { x: runup.x - self.position.x, z: runup.z - self.position.z };
  let run = (ctx.memory.jumpRun?.link === id && ctx.memory.jumpRun.stage !== 'Fly' ? ctx.memory.jumpRun : null) ?? newJumpRun(ctx, state.tick, self, id, link, false);
  if (state.tick > run.deadline) {
    giveUpJump(ctx, state.tick, id);
    return { move: ZERO };
  }
  const off = { x: self.position.x - takeoff.x, z: self.position.z - takeoff.z };
  const along = off.x * heading.x + off.z * heading.z;
  const across = Math.abs(off.x * heading.z - off.z * heading.x);
  if (run.stage === 'RunIn' && (along > JITTER_POS || across > LINED_UP)) run = { ...run, stage: 'LineUp' };
  if (run.stage === 'LineUp') {
    if (DMath.hypot(toRunup.x, toRunup.z) > LINED_UP) {
      ctx.memory.jumpRun = run;
      return { move: unit(toRunup) };
    }
    run = { ...run, stage: 'RunIn' };
  }
  if (along >= -TAKEOFF_SHORT) {
    ctx.memory.jumpRun = { ...run, stage: 'Fly', flew: state.tick };
    return { move: heading, jump: true, jumpHeld: link.holdTicks > 0 };
  }
  ctx.memory.jumpRun = run;
  return { move: heading };
}

/** A new run at jump Link `id`, from lining up: it has until it could have walked to the run-up point, and JUMP_PATIENCE more, to get airborne. */
export function newJumpRun(ctx: AiContext, tick: number, self: FighterState, id: number, link: JumpLink, escape: boolean): JumpRun {
  const { takeoff, heading } = link;
  const far = DMath.hypot(takeoff.x - heading.x * RUNUP - self.position.x, takeoff.z - heading.z * RUNUP - self.position.z);
  return { link: id, stage: 'LineUp', deadline: tick + Math.ceil(far / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS)) + JUMP_PATIENCE, flew: -1, escape };
}

/**
 * A jump Link out of the Walk Surface it stands on to get away from `target` by (an id), or null: held no longer
 * than its `jumpNav`, onto another Walk Surface than the target's, taking off within ESCAPE_NEAR, further from the
 * target than it stands and heading away from it. The nearest takeoff; ties go to the lower id.
 */
export function escapeLink(ctx: AiContext, state: SimState, self: FighterState, target: Sighting): number | null {
  // No Battle has jump Links: the open field has no Links at all (`routeTo`), a Battle map no jump Links (`jumpLinks: false`).
  if (state.crowd) return null;
  const { tuning: tn, arena } = world(ctx, state);
  const mesh = navMesh(arena, tn);
  const from = navPolygon(arena, tn, { x: self.position.x, z: self.position.z, y: self.y });
  if (from < 0) return null;
  const theirs = navPolygon(arena, tn, { x: target.position.x, z: target.position.z, y: target.y });
  const fromThem = (p: Vec2) => DMath.hypot(p.x - target.position.x, p.z - target.position.z);
  let best: number | null = null;
  let bestDist = Infinity;
  for (const id of mesh.out[from]!) {
    const l = mesh.links[id]!;
    if (l.kind !== 'jump' || l.holdTicks > ctx.skill.jumpNav || l.to === theirs || ctx.memory.failedJumps.some((f) => f.link === id)) continue;
    const d = DMath.hypot(l.takeoff.x - self.position.x, l.takeoff.z - self.position.z);
    const away = l.heading.x * (l.takeoff.x - target.position.x) + l.heading.z * (l.takeoff.z - target.position.z) > 0;
    if (d > ESCAPE_NEAR || !away || fromThem(l.takeoff) <= fromThem(self.position) || d >= bestDist) continue;
    best = id;
    bestDist = d;
  }
  return best;
}

/**
 * Meet the Landing of `target` seen in the air (rolled once per time in the air, at `landingPunish`): predict where
 * it comes down from what was seen of it (`jumpArcFrom`, carrying on as it moved, with no more boost), and if that is
 * on its level and it can walk to LANDING_INSIDE within its reach of it before then, go there facing it and press
 * an Overhead timed to Release as the target lands. Null when it does not.
 */
export function meetLanding(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, targetIndex: number, seenTick: number, base: Intent): Intent | null {
  if (!target.airborne || target.airStart === null || ctx.skill.landingPunish <= 0 || self.air) return null;
  if (ctx.memory.landing?.fighter !== targetIndex || ctx.memory.landing.airStart !== target.airStart) {
    ctx.memory.landing = { fighter: targetIndex, airStart: target.airStart, go: chance(ctx, ctx.skill.landingPunish) };
  }
  if (!ctx.memory.landing.go) return null;
  const { walkSpeed } = ctx.tuning.fighter;
  const air = { vx: target.velocity.x / TICK_SECONDS, vz: target.velocity.z / TICK_SECONDS, vy: target.rise / TICK_SECONDS, peakY: target.y, ticks: 0, jumped: true };
  const { tuning: tn, arena } = world(ctx, state);
  const arc = jumpArcFrom(arena, tn, { at: target.position, y: target.y, air, move: { x: air.vx / walkSpeed, z: air.vz / walkSpeed } });
  const lands = arc.lands;
  if (!lands || Math.abs(lands.y - self.y) >= LEVEL) return null;
  const landTick = seenTick + arc.ticks;
  const windUp = ownTimings(ctx, self, 'Overhead').windUpEnd;
  const pressAt = landTick - windUp - 1;
  if (state.tick > landTick) return null;
  const face = DMath.atan2(lands.x - self.position.x, lands.z - self.position.z);
  const toward = { x: DMath.sin(face), z: DMath.cos(face) };
  const flat = DMath.hypot(lands.x - self.position.x, lands.z - self.position.z);
  const stand = swingReach(ctx, self) - LANDING_INSIDE;
  const spot = { x: lands.x - toward.x * stand, z: lands.z - toward.z * stand };
  const walk = DMath.hypot(spot.x - self.position.x, spot.z - self.position.z) / (walkSpeed * TICK_SECONDS);
  if (state.tick < pressAt && walk > landTick - state.tick) return null;
  const aimed = { ...base, face, pitch: aim(ctx, self, { ...target, position: lands, y: lands.y, airborne: false }, Math.max(flat, stand)) };
  if (state.tick >= pressAt && self.action.kind === 'Idle') return startAttack(ctx, state.tick, self, target, flat, aimed, { direction: 'Overhead', timed: true });
  const step = Math.abs(flat - stand) < 0.05 ? ZERO : unit({ x: spot.x - self.position.x, z: spot.z - self.position.z });
  return { ...aimed, move: safeMove(ctx, state, self, step) };
}

/** Give up on jump Link `id` on Tick `tick`: forget it, and leave it out of its routes for a while. */
function giveUpJump(ctx: AiContext, tick: number, id: number): void {
  ctx.memory.jumpRun = null;
  ctx.memory.route = null;
  ctx.memory.failedJumps = [...ctx.memory.failedJumps.filter((f) => tick - f.at < JUMP_RETRY), { link: id, at: tick }];
}

/**
 * In the air on a jump Link: keep walking along its heading and hold Jump for its hold, starting nothing (it may still
 * Block). Back on the ground it is done, and re-plans from wherever it landed; if the press never took it off, it gives up on the Link.
 */
export function flying(ctx: AiContext, state: SimState, self: FighterState, intent: Intent): Intent {
  const run = ctx.memory.jumpRun;
  if (!run || run.stage !== 'Fly' || state.tick === run.flew) return intent;
  if (!self.air) {
    if (state.tick === run.flew + 1) giveUpJump(ctx, state.tick, run.link);
    else {
      ctx.memory.jumpRun = null;
      ctx.memory.route = null;
    }
    return intent;
  }
  const { tuning: tn, arena } = world(ctx, state);
  const link = navMesh(arena, tn).links[run.link] as JumpLink;
  return { ...intent, move: link.heading, jump: false, jumpHeld: state.tick - run.flew < link.holdTicks, attack: false, kick: false, throw: false };
}

/** The holds (Ticks) a jumping Attack (or a slam begun in a Jump, `special.ts`) may use, shortest first: up to its `jumpNav`, or a tap without one. */
export function leapHolds(ctx: AiContext): readonly number[] {
  return (ctx.holds ??= JUMP_HOLDS.filter((h) => h <= Math.max(0, ctx.skill.jumpNav)));
}

/** How far (m) its longest jumping Attack carries it on level ground. */
export function leapRange(ctx: AiContext): number {
  const holds = leapHolds(ctx);
  return (ctx.leapFar ??= levelJump(ctx.tuning, holds[holds.length - 1]!).distance);
}

/**
 * A jumping Attack at `target`: an Overhead with a Jump along `toward`, held for the shortest of its holds whose arc
 * (`jumpArc`) brings it within its reach (in 3D) of where the target will be (as seen, carried on at the walk it was seen at)
 * as its blade comes down (the second half of its Release, which starts once it is in
 * reach or can hold its Wind-up no longer), and that lands safely (`jumpIsSafe`, `bodyTurnsToLava`). It never Feints it: the
 * arc was picked for this Release. Null when none does. It covers leaping down onto lower ground too.
 */
export function leapAttack(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, base: Intent): Intent | null {
  const { tuning: tn, arena } = world(ctx, state);
  const reach = swingReach(ctx, self);
  const direction = leapDirection(ctx, self, target);
  const { windUpEnd: windUp, releaseEnd } = ownTimings(ctx, self, direction);
  const release = releaseEnd - windUp;
  for (const hold of leapHolds(ctx)) {
    const plan = { at: self.position, y: self.y, heading: toward, holdTicks: hold };
    const arc = jumpArc(arena, tn, plan);
    if (!arc.lands) continue;
    /** Where it is `k` Ticks after the press (on the ground where it lands, once down), and how far from where the target will be then. */
    const at = (k: number) => arc.path[Math.min(k, arc.ticks) - 1]!;
    const off = (k: number) => {
      const p = at(k);
      const lead = ctx.reactionTicks + k;
      return DMath.hypot(target.position.x + target.velocity.x * lead - p.x, target.position.z + target.velocity.z * lead - p.z);
    };
    // It Releases as it comes within its reach (as `pressOn` does), or once it can hold the Wind-up no longer...
    let natural = windUp;
    while (natural < SWING_IN_HOLD && off(natural) > reach - 0.05) natural++;
    // ...and its blade comes down in the second half of the Release: it must be within reach all through it, counting the height between them.
    const meets = (released: number) => {
      for (let k = released + Math.ceil(release / 2); k <= released + release; k++) if (DMath.hypot(off(k), target.y - at(k).y) > reach) return false;
      return true;
    };
    // Coming down too soon (a quick Wind-up, still high above the target): it holds the Wind-up on, as long as it could anyway, to time the fall.
    let released = natural;
    while (!meets(released) && released < SWING_IN_HOLD) released++;
    if (!meets(released) || !jumpIsSafe(arena, tn, plan) || bodyTurnsToLava(ctx, state, self, arc.path)) continue;
    const releaseAt = released > natural ? state.tick + released : undefined;
    return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward, jump: true, jumpHeld: hold > 0 }, { direction, swingIn: true, holdJump: hold, timed: true, releaseAt });
  }
  return null;
}

/**
 * The Direction of a jumping Attack: an Overhead, Left or Right (never a Thrust), around the Direction the target guards;
 * an Overhead only against a Crouch or a Fighter in the air, or with an ally beside its line. A random one on a mistake.
 * An Overhead when its Weapon Attacks in none of them.
 */
function leapDirection(ctx: AiContext, self: FighterState, target: Sighting): Direction {
  let options = attacksOf(ctx, self).filter((d) => d !== 'Thrust');
  if (options.length === 0 || ctx.skill.leapSides <= 0 || !chance(ctx, ctx.skill.leapSides)) return 'Overhead';
  if (chance(ctx, ctx.skill.mistakeRate)) return pick(ctx, options);
  const guard = guardOf(target.action);
  const open = options.filter((d) => guard === null || mirrorDirection(d) !== guard);
  if (open.length > 0) options = open;
  if (narrowLine(ctx, self) || target.crouch > 0.5 || target.airborne || target.action.kind === 'Knockdown') {
    const high = options.filter((d) => d === 'Overhead');
    if (high.length > 0) options = high;
  }
  return pick(ctx, options);
}

/**
 * A hop to reposition (`jumpStep`: rolled with its circling side, taken once), a tapped Jump. A hop is no quicker than a
 * walk (it carries on at walk speed, then lands) and cannot Block, so it hops only where walking does worse: out from
 * between two enemies on its level within reach (PINCER_NEAR) seen more than PINCER apart, sideways so both are in front;
 * or round its target to its flank slot (`team`) more than HOP_SLOT off when the walk round is blocked (`walkBlocked`),
 * landing as far from the target as it stands (or straight along its way round). Never with an enemy Attack or Kick
 * seen coming within its reach and HOP_THREAT of where it takes off, and only a hop `jumpIsSafe` lands safely, whose arc
 * (a pincer's last quarter) stays HOP_CLEAR beyond every enemy's reach and ALLY_CLEAR from every ally (each where it
 * will be, carrying on as seen), and that no body in its way can turn into Lava (`bodyTurnsToLava`). Null when it does not hop.
 */
export function hopStep(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], focused: Enemy, team: TeamView | null, base: Intent): Intent | null {
  if (!ctx.memory.strafe.hop || self.air || self.slow || ctx.memory.jumpRun || self.action.kind !== 'Idle') return null;
  // The longest it could reach: Thrusting, if its Weapon has a Thrust.
  const reachOf = (o: Sighting) => swingReach(ctx, o) + (attacksOf(ctx, o).includes('Thrust') ? thrustReach(ctx, o) : 0);
  // As seen Reaction Time ago, even an Attack it has yet to notice (`reactionJitter`): in the air it could not Block it.
  const fresh = ctx.memory.seen.find((o) => o.tick === state.tick - ctx.reactionTicks)!;
  const coming = enemies.some(({ i }) => {
    const o = fresh.fighters[i];
    return o !== undefined && (isThreat(o.action) || isKickThreat(o.action)) && Math.abs(o.y - self.y) < DEFEND_LEVEL && DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= reachOf(o) + HOP_THREAT;
  });
  if (coming) return null;
  const { tuning: tn, arena } = world(ctx, state);
  const at = self.position;
  const t = focused.o.position;
  const tries: { heading: Vec2; pincer: boolean }[] = [];
  // Out of a pincer: sideways off the line between the two, its circling side first.
  const close = enemies.filter(({ o, flat, level }) => level && flat <= reachOf(o) + PINCER_NEAR);
  const bearing = (p: Vec2) => DMath.atan2(p.x - at.x, p.z - at.z);
  for (let a = 0; a < close.length && tries.length === 0; a++) {
    for (let b = a + 1; b < close.length && tries.length === 0; b++) {
      const d = bearing(close[a]!.o.position) - bearing(close[b]!.o.position);
      if (Math.abs(atan2Angle(d)) <= PINCER) continue;
      const u = unit({ x: close[b]!.o.position.x - close[a]!.o.position.x, z: close[b]!.o.position.z - close[a]!.o.position.z });
      const side = { x: -u.z * ctx.memory.strafe.sign, z: u.x * ctx.memory.strafe.sign };
      tries.push({ heading: side, pincer: true }, { heading: { x: -side.x, z: -side.z }, pincer: true });
    }
  }
  // Round to its flank slot, its walk there blocked: a chord of the circle it stands on, as far round as a hop carries it, or straight along its way round.
  if (team && team.slot !== null && ctx.memory.strafe.flank) {
    const mine = DMath.atan2(at.x - t.x, at.z - t.z);
    const off = atan2Angle(team.slot - mine);
    const r = focused.flat;
    const round = unit({ x: (at.z - t.z) * Math.sign(off), z: -(at.x - t.x) * Math.sign(off) });
    if (Math.abs(off) > HOP_SLOT && r > 0.5 && walkBlocked(ctx, state, self, team, round)) {
      const turn = Math.sign(off) * Math.min(Math.abs(off), 2 * DMath.asin(Math.min(1, levelJump(ctx.tuning, 0).distance / (2 * r))));
      const land = { x: t.x + DMath.sin(mine + turn) * r, z: t.z + DMath.cos(mine + turn) * r };
      tries.push({ heading: unit({ x: land.x - at.x, z: land.z - at.z }), pincer: false }, { heading: round, pincer: false });
    }
  }
  const lead = ctx.reactionTicks;
  for (const { heading, pincer } of tries) {
    const plan = { at, y: self.y, heading, holdTicks: 0 };
    const arc = jumpArc(arena, tn, plan);
    if (!arc.lands) continue;
    let clear = true;
    for (let k = pincer ? Math.ceil((arc.ticks * 3) / 4) : 1; k <= arc.ticks && clear; k++) {
      const p = arc.path[k - 1]!;
      const off = (o: Sighting) => DMath.hypot(o.position.x + o.velocity.x * (lead + k) - p.x, o.position.z + o.velocity.z * (lead + k) - p.z);
      clear = enemies.every(({ o }) => off(o) > reachOf(o) + HOP_CLEAR) && (team?.allies ?? []).every(({ o }) => off(o) > ALLY_CLEAR);
    }
    if (!clear || !jumpIsSafe(arena, tn, plan) || bodyTurnsToLava(ctx, state, self, arc.path)) continue;
    ctx.memory.strafe = { ...ctx.memory.strafe, hop: false };
    return { ...base, move: heading, jump: true };
  }
  return null;
}

/** Whether its walk `round` (a unit vector) to its flank slot is blocked: the step is unsafe, or an ally (where it is by now, carrying on as seen) stands in the way. */
function walkBlocked(ctx: AiContext, state: SimState, self: FighterState, team: TeamView, round: Vec2): boolean {
  if (!safe(ctx, state, self, round)) return true;
  const lead = ctx.reactionTicks;
  return team.allies.some(({ o }) => {
    const x = o.position.x + o.velocity.x * lead - self.position.x;
    const z = o.position.z + o.velocity.z * lead - self.position.z;
    const along = x * round.x + z * round.z;
    return along > 0 && along < ALLY_AHEAD && Math.abs(x * round.z - z * round.x) < ALLY_ASIDE;
  });
}

/** Keep Jump held through a jumping Attack's hold, while in the air. */
export function holdingJump(ctx: AiContext, tick: number, self: FighterState, intent: Intent): Intent {
  const plan = ctx.memory.attackPlan;
  return plan && self.air && tick < plan.holdJumpUntil ? { ...intent, jumpHeld: true } : intent;
}

/** Whether the AI routes over a navmesh in this Duel's Arena: everywhere but a Battle's open field (a Crowd and no Walls, `routeTo`). */
export function routesOnNavMesh(tuning: TuningData, state: SimState): boolean {
  return !(state.crowd && !battlefieldOf(arenaTuning(tuning, state.arena).battle, state.arena)?.heights.walk);
}
