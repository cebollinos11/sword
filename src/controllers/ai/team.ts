/**
 * Allies and focus: which enemy it fights (`chooseFocus`, `gangPick`, `spreadPick`), what it sees of its team on that
 * enemy (`teamView`), whose turn it is (`turnOf`), and whether an ally stands in its swing line (`allyInLine`).
 */
import * as DMath from '../../detMath';
import { blockedAt, type Direction, type FighterState, secondsToTicks, type SimState, type Vec2 } from '../../sim';
import { atan2Angle } from '../../math';
import type { Ally, Enemy, Observation, Sighting, TeamView, Turn } from './types';
import { CROWD, DEG } from './constants';
import { type AiContext, aimedAt, chance, inSight, isKickThreat, isThreat, swingReach, world } from './context';

/** Line of sight is checked at this spacing (m). */
const SIGHT_SPACING = 0.5;

/** Flank slots (radians, around the target from the mean bearing of the team on it), by how many share it, in Fighter-index order. */
const FLANKS: Readonly<Record<number, readonly number[]>> = { 2: [-70 * DEG, 70 * DEG], 3: [0, -115 * DEG, 115 * DEG], 4: [-45 * DEG, 45 * DEG, -135 * DEG, 135 * DEG] };

/**
 * An ally is in its swing line within this much (m) beyond its reach, and this far (radians) either side of the line to its
 * target: a Left or Right sweeps wide, an Overhead or a Thrust cuts close along the line. An enemy's blade is judged the same way (`swingsAt`).
 */
export const LINE_MARGIN = 0.4;
export const LINE_WIDE = 90 * DEG;
export const LINE_NARROW = 30 * DEG;

/** ...but a Left or Right sweeps round the body: an ally within CROWD is in its line up to this far (radians) round. */
export const LINE_CLOSE = 135 * DEG;

/**
 * ...but not one behind its target, this much (m) further along the line and no more than this far (m) off it (about a body's width): a blow lands once,
 * so the target's body stops the blade first.
 */
const BEHIND_FAR = 0.3;
const BEHIND_WIDE = 0.6;

/**
 * Taking turns: the Duel's Ticks run in windows of TURN_TICKS, one for each of the team on a target in Fighter-index
 * order; it starts an Attack from its spacing only in the first TURN_OPEN Ticks of its own. The rest (longer than any
 * Reaction Time) lets the next one see a late Wind-up before its own window opens.
 */
const TURN_TICKS = 60;
const TURN_OPEN = 30;

/** Spreading out, it may take an enemy up to this much (m) further than its nearest. */
const SPREAD_RANGE = 3;

/** Ganging up, an ally is counted on the enemy it faces: the one nearest its facing, if within this angle (radians) of it. */
const GANG_FACING = Math.PI / 4;

/** An enemy below this fraction of its max HP may be piled onto. */
const LOW_HP = 0.35;

/** An enemy that swings or Kicks at it stays its focus for this many Ticks (3 s), however near the others. */
const AGGRO_TICKS = secondsToTicks(3);

/** It leaves its focus for another enemy only once that one is this much (m) nearer. */
const SWITCH_MARGIN = 1.5;

/**
 * With `humanMistakes`, an enemy outside its sight (`inSight`) it still knows of within this much (m, flat): it hears and feels one
 * that close. Farther, one it does not see it does not take as a new focus.
 */
const HEAR_RANGE = 1.2;

/** Hurt with no enemy it sees to blame, it looks for the hitter this much (m) beyond the hitter's own reach (`swingReach`, `ai.kickRange`): it moved since. */
const HITTER_MARGIN = 0.5;

const FREE: Turn = Object.freeze({ wait: false, line: false, back: false });

/**
 * For the Fighters of one Team in one Observation: how far (in 3D) each one's nearest enemy is (NaN until asked: `nearest`),
 * whether another enemy is exactly as near (`tied`), and how many enemies (seen standing, of another Team) there are.
 */
interface Nearest {
  readonly enemies: number;
  readonly dist: number[];
  readonly tied: boolean[];
}

/** Per Observation and Team (`nearestOf`): kept only as long as the Observation is. */
const nearestSeen = new WeakMap<Observation, Map<number, Nearest>>();

function nearestOf(seen: Observation, team: number): Nearest {
  let byTeam = nearestSeen.get(seen);
  if (!byTeam) nearestSeen.set(seen, (byTeam = new Map()));
  let near = byTeam.get(team);
  if (!near) {
    let enemies = 0;
    for (const o of seen.fighters) if (!o.fallen && o.team !== team) enemies++;
    near = { enemies, dist: new Array<number>(seen.fighters.length).fill(NaN), tied: new Array<boolean>(seen.fighters.length).fill(false) };
    byTeam.set(team, near);
  }
  return near;
}

/** Fill in `near` for Fighter `i` of `team` as seen: its nearest enemy's distance, and whether two are exactly that near. */
function nearest(seen: Observation, team: number, i: number, near: Nearest): void {
  const o = seen.fighters[i]!;
  let best = Infinity;
  let tied = false;
  for (const e of seen.fighters) {
    if (e.fallen || e.team === team) continue;
    const d = DMath.hypot3(e.position.x - o.position.x, e.position.z - o.position.z, e.y - o.y);
    if (d < best) {
      best = d;
      tied = false;
    } else if (d === best) tied = true;
  }
  near.dist[i] = best;
  near.tied[i] = tied;
}

/** Scratch for `spreadPick` (never read between calls): per enemy, how many took it and how far it is. */
let spreadTaken = new Int32Array(16);
let spreadFar = new Float64Array(16);

/** Once a Tick: notice being hit, and pick its tactic (and circling side) as the old one runs out. */
/**
 * The enemy it fights (`all` its enemies, nearest first, never empty): one it sees (`inSight`) swing or Kick at it from within `reach`
 * becomes its focus for AGGRO_TICKS (the nearest such, if several); else it keeps its focus while that enemy is
 * standing and no other is SWITCH_MARGIN nearer, and otherwise takes its nearest. With `allies` and more than one
 * enemy, it rolls as it picks a new one (`teamwork`) to spread out: it takes the enemy its allies leave free
 * (`spreadPick`) instead of the nearest, and keeps it while none is SWITCH_MARGIN nearer than that one. Before that, it rolls
 * to gang up (`gangUp`): it takes the enemy most of its allies fight (`gangPick`) and follows the pack from then on, even
 * while another enemy swings at it.
 *
 * With `humanMistakes` it knows only what it sees (`known`): an enemy outside its sight, beyond HEAR_RANGE, it takes as no new
 * focus and never switches to (its focus it keeps tracking wherever it goes). But hurt with no enemy it sees to blame, it turns to
 * look: the hitter it guesses (`unseenHitter`) becomes its focus for AGGRO_TICKS, before `think` rolls to Disengage, so it backs
 * away from that one, not into it.
 */
export function chooseFocus(ctx: AiContext, state: SimState, self: FighterState, fighter: number, all: readonly Enemy[], reach: number, allies: readonly Ally[]): Enemy {
  const tick = state.tick;
  const spread = ctx.memory.focus?.spread ?? false;
  const attacker = all.find(({ o, flat, near }) => near && flat <= reach && (isThreat(o.action) || isKickThreat(o.action)) && aimedAt(o, self) && inSight(ctx, self, o));
  // Ganging up, it stays on the pack's enemy (it still defends against any Attack that can reach it: `planDefence`).
  if (attacker && !ctx.memory.focus?.gang) {
    ctx.memory.focus = { fighter: attacker.i, until: tick + AGGRO_TICKS, spread };
    return attacker;
  }
  const hitter = !ctx.memory.focus?.gang ? unseenHitter(ctx, self, all) : undefined;
  if (hitter) {
    ctx.memory.focus = { fighter: hitter.i, until: tick + AGGRO_TICKS, spread };
    return hitter;
  }
  const enemies = known(ctx, self, all, ctx.memory.focus?.fighter ?? -1);
  const nearest = enemies[0]!;
  const gang = ctx.memory.focus?.gang ?? false;
  const pick = gang ? gangPick(enemies, allies, ctx.memory.focus!.fighter) : spread ? spreadPick(state, self, fighter, enemies, allies) : nearest;
  const kept = ctx.memory.focus && enemies.find(({ i }) => i === ctx.memory.focus!.fighter);
  // Ganging up, it follows the pack: it keeps its focus only while that is the pack's (`gangPick` prefers it on a tie).
  if (kept && (tick < ctx.memory.focus!.until || (gang ? pick === kept : kept.dist <= pick.dist + SWITCH_MARGIN))) return kept;
  if (gang && kept) {
    ctx.memory.focus = { ...ctx.memory.focus!, fighter: pick.i };
    return pick;
  }
  const many = allies.length > 0 && enemies.length > 1;
  // Ganging up (`gangUp`) comes before spreading out, and draws nothing without it.
  if (many && chance(ctx, ctx.skill.gangUp)) {
    const chosen = gangPick(enemies, allies);
    ctx.memory.focus = { fighter: chosen.i, until: -1, spread: false, gang: true };
    return chosen;
  }
  const go = many && chance(ctx, ctx.skill.teamwork);
  const chosen = go ? spreadPick(state, self, fighter, enemies, allies) : nearest;
  ctx.memory.focus = { fighter: chosen.i, until: -1, spread: go };
  return chosen;
}

/**
 * The enemies it knows of (`all` in their order): with `humanMistakes`, those it sees (`inSight`), those within HEAR_RANGE and
 * its focus (`current`); all of them if that leaves none, so it always has one to fight. Without `humanMistakes`, all.
 */
function known(ctx: AiContext, self: FighterState, all: readonly Enemy[], current: number): readonly Enemy[] {
  if (ctx.skill.humanMistakes <= 0) return all;
  const seen = all.filter((e) => e.i === current || e.flat <= HEAR_RANGE || inSight(ctx, self, e.o));
  return seen.length > 0 ? seen : all;
}

/**
 * With `humanMistakes`, hurt this Tick (its HP below `lastHp`, which `think` updates after this) and no enemy it sees could have
 * done it: the enemy it guesses hit it, which it turns to. Could have done it: within its own reach (`swingReach`, or `ai.kickRange`
 * Kicking) and HITTER_MARGIN on its level, or Throwing with its facing on it (`aimedAt`). Of those it does not see, the nearest
 * swinging, Kicking or Throwing, else the nearest. Undefined when it sees one acting, or sees one standing by and none it does
 * not see is acting (its other rules answer that), or none could have done it (a fall, Lava). Draws nothing.
 */
function unseenHitter(ctx: AiContext, self: FighterState, all: readonly Enemy[]): Enemy | undefined {
  if (ctx.skill.humanMistakes <= 0 || ctx.memory.lastHp < 0 || self.hp >= ctx.memory.lastHp) return undefined;
  const acting = (o: Sighting) => o.action.kind === 'Attack' || o.action.kind === 'Kick' || o.action.kind === 'Throw';
  const could = (e: Enemy) =>
    (e.o.action.kind === 'Throw' && aimedAt(e.o, self)) ||
    (e.near && e.flat <= (e.o.action.kind === 'Kick' ? ctx.tuning.ai.kickRange : swingReach(ctx, e.o)) + HITTER_MARGIN);
  // `all` is nearest first: the nearest unseen one acting, else (with none it sees standing by to blame) the nearest unseen one.
  let unseenActing: Enemy | undefined;
  let unseen: Enemy | undefined;
  let standingBy = false;
  for (const e of all) {
    if (!could(e)) continue;
    if (inSight(ctx, self, e.o)) {
      if (acting(e.o)) return undefined;
      standingBy = true;
    } else if (acting(e.o)) unseenActing ??= e;
    else unseen ??= e;
  }
  return unseenActing ?? (standingBy ? undefined : unseen);
}

/**
 * The enemy to fight ganging up (`gangUp`): of `enemies` within SPREAD_RANGE of its own nearest, the one most of its `allies`
 * fight. An ally (as seen) fights the enemy it faces: the one whose bearing from it is nearest its facing, within GANG_FACING.
 * On a tie, `current` (its focus) if it is one of them, else the nearest.
 */
function gangPick(enemies: readonly Enemy[], allies: readonly Ally[], current = -1): Enemy {
  const on = new Map<number, number>();
  for (const { o } of allies) {
    let best = -1;
    let bestOff = GANG_FACING;
    for (const e of enemies) {
      const bearing = DMath.atan2(e.o.position.x - o.position.x, e.o.position.z - o.position.z);
      const off = Math.abs(atan2Angle(bearing - o.facing));
      if (off < bestOff) {
        best = e.i;
        bestOff = off;
      }
    }
    if (best >= 0) on.set(best, (on.get(best) ?? 0) + 1);
  }
  const near = enemies[0]!.dist + SPREAD_RANGE;
  const count = (e: Enemy) => on.get(e.i) ?? 0;
  let chosen = enemies.find((e) => e.i === current && e.dist <= near) ?? enemies[0]!;
  for (const e of enemies) if (e.dist <= near && count(e) > count(chosen)) chosen = e;
  return chosen;
}

/**
 * The enemy to fight spreading out: its team (itself and `allies`, as seen) is shared out over `enemies` in Fighter-index
 * order, each taking, of the enemies within SPREAD_RANGE of its nearest, the one the fewest before it took (nearest
 * first on a tie). An enemy below LOW_HP of its max HP (its HP bar shows it), or the last standing, counts as free
 * however many took it. The same sharing for every one of the team, so each takes its own.
 */
function spreadPick(state: SimState, self: FighterState, fighter: number, enemies: readonly Enemy[], allies: readonly Ally[]): Enemy {
  const n = enemies.length;
  // Per enemy (as `enemies` orders them): how many of the team before it took it (-1: free, never counted), and how far this member is from it.
  const taken = n <= spreadTaken.length ? spreadTaken : (spreadTaken = new Int32Array(n * 2));
  const far = n <= spreadFar.length ? spreadFar : (spreadFar = new Float64Array(n * 2));
  for (let j = 0; j < n; j++) taken[j] = n === 1 || enemies[j]!.o.hp < LOW_HP * state.fighters[enemies[j]!.i]!.maxHp ? -1 : 0;
  /** The pick of a member standing at (`at`, `y`): of the enemies within SPREAD_RANGE of its nearest, the least taken, then the nearest, then the lowest index. */
  const pickOf = (at: Vec2, y: number): number => {
    let closest = Infinity;
    for (let j = 0; j < n; j++) {
      const e = enemies[j]!.o;
      const d = (far[j] = DMath.hypot3(e.position.x - at.x, e.position.z - at.z, e.y - y));
      if (d < closest) closest = d;
    }
    let best = -1;
    for (let j = 0; j < n; j++) {
      if (!(far[j]! <= closest + SPREAD_RANGE)) continue;
      if (best < 0) {
        best = j;
        continue;
      }
      const order = Math.max(0, taken[j]!) - Math.max(0, taken[best]!) || far[j]! - far[best]! || enemies[j]!.i - enemies[best]!.i;
      if (order < 0) best = j;
    }
    return best;
  };
  // In Fighter-index order (as `allies` is): only those before it have taken theirs when its own turn comes.
  for (const { o, i } of allies) {
    if (i > fighter) break;
    const best = pickOf(o.position, o.y);
    if (taken[best]! >= 0) taken[best]!++;
  }
  return enemies[pickOf(self.position, self.y)]!;
}

/**
 * Its team around `focused` as seen: the allies on it (each nearer it than any other enemy, in 3D, the lower index
 * on a tie), its own flank slot among them (FLANKS, ranked by Fighter index, about the mean bearing of the team from
 * the target), whether an ally on it is seen swinging, and whether the target faces one of them and not itself.
 */
export function teamView(seen: Observation, self: FighterState, fighter: number, focused: Enemy, enemies: readonly Enemy[], allies: readonly Ally[]): TeamView {
  const t = focused.o;
  const nearestEnemy = (o: Sighting) => {
    let best = -1;
    let bestDist = Infinity;
    for (const e of enemies) {
      const d = DMath.hypot3(e.o.position.x - o.position.x, e.o.position.z - o.position.z, e.o.y - o.y);
      if (d < bestDist) {
        best = e.i;
        bestDist = d;
      }
    }
    return best;
  };
  // How near each ally's nearest enemy is, is the same for every AI of the team acting on this Observation: worked out
  // once for them all (`nearestOf`), when its enemies are all of them as seen (not a Waiting Fighter's fewer).
  const shared = nearestOf(seen, self.team);
  const near = shared.enemies === enemies.length ? shared : null;
  const onIt = allies.filter(({ o, i }) => {
    if (!near) return nearestEnemy(o) === focused.i;
    if (Number.isNaN(near.dist[i]!)) nearest(seen, self.team, i, near);
    // Its target is the ally's nearest when none is nearer; where several are exactly as near, the first as it orders them.
    if (DMath.hypot3(t.position.x - o.position.x, t.position.z - o.position.z, t.y - o.y) !== near.dist[i]) return false;
    return !near.tied[i] || nearestEnemy(o) === focused.i;
  });
  const on = [fighter, ...onIt.map(({ i }) => i)].sort((a, b) => a - b);
  const rank = on.indexOf(fighter);
  let slot: number | null = null;
  if (on.length > 1) {
    const bearings = [self.position, ...onIt.map(({ o }) => o.position)].map((p) => DMath.atan2(p.x - t.position.x, p.z - t.position.z));
    const mean = DMath.atan2(bearings.reduce((a, b) => a + DMath.sin(b), 0), bearings.reduce((a, b) => a + DMath.cos(b), 0));
    // More than MAX_TEAM_SIZE on one target (a Big Battle's Fighter Pool): spaced evenly round it.
    slot = mean + (FLANKS[on.length]?.[rank] ?? ((rank + 0.5) / on.length - 0.5) * 2 * Math.PI);
  }
  // An ally in a Cartwheel may be about to swing out of it.
  const attacking = onIt.some(({ o }) => isThreat(o.action) || (o.action.kind === 'Cartwheel' && o.action.phase === 'Wheel'));
  const exposed = onIt.some(({ o }) => aimedAt(t, o)) && !aimedAt(t, self);
  return { allies, on, rank, slot, attacking, exposed };
}

/** Whether `tick` is in its own turn window (TURN_TICKS), as one of `team` on its target. */
export function ownWindow(tick: number, team: TeamView): boolean {
  const n = team.on.length;
  return n < 2 || (tick % TURN_TICKS < TURN_OPEN && Math.floor(tick / TURN_TICKS) % n === team.rank);
}

/**
 * Whether its team lets it start an Attack this Tick. With allies standing, it rolls (`teamRoll`) to play its next
 * Attack as one of a team: then
 * it waits while an ally is in its swing line or an ally on its target is seen swinging; swings at once at a back
 * turned on an ally; and otherwise starts one from its spacing only in its own turn window (TURN_TICKS).
 */
export function turnOf(ctx: AiContext, tick: number, self: FighterState, team: TeamView | null, toward: Vec2, dist: number, myReach: number): Turn {
  if (!team || !teamRoll(ctx)) return FREE;
  const line = allyInLine(ctx, self, team, toward, dist, myReach);
  if (line) return { wait: true, line: true, back: false };
  if (team.attacking) return { wait: true, line: false, back: false };
  if (team.exposed) return { wait: false, line: false, back: true };
  return ownWindow(tick, team) ? FREE : { wait: true, line: false, back: false };
}

/** Played as one of a team with an ally beside its line (where a Left or Right would sweep), it cuts along the line (an Overhead or a Thrust), not across it. */
export function narrowLine(ctx: AiContext, self: FighterState): boolean {
  const v = ctx.view;
  return ctx.memory.turn === true && v !== null && allyInLine(ctx, self, v.team, v.toward, v.dist, swingReach(ctx, self), 'Left');
}

/** Whether it plays its next Attack as one of a team: rolled at `teamwork` (once, kept in `turn` until it starts one). Only asked with allies standing. */
export function teamRoll(ctx: AiContext): boolean {
  if (ctx.memory.turn === null) ctx.memory.turn = chance(ctx, ctx.skill.teamwork);
  return ctx.memory.turn;
}

/**
 * Whether an ally (where it is by now, carrying on as seen, or where it was seen: it may have stopped or turned back
 * since) stands where its blade would sweep in `direction` (any Direction: the narrowest, an Overhead's): within
 * LINE_MARGIN beyond `myReach`, and LINE_WIDE (a Left or Right, LINE_CLOSE for an ally within CROWD) or LINE_NARROW
 * (an Overhead or a Thrust, LINE_WIDE for an ally within CROWD: that close, one step puts it in the blade's way) of
 * the line `toward` its target. Not one seen right behind its target, `dist` (m) away (BEHIND_FAR, BEHIND_WIDE).
 */
export function allyInLine(ctx: AiContext, self: FighterState, team: TeamView, toward: Vec2, dist: number, myReach: number, direction?: Direction): boolean {
  const sweeps = direction === 'Left' || direction === 'Right';
  const inLine = (x: number, z: number) => {
    const d = DMath.hypot(x, z);
    const cos = DMath.cos(d < CROWD ? (sweeps ? LINE_CLOSE : LINE_WIDE) : sweeps ? LINE_WIDE : LINE_NARROW);
    return d <= myReach + LINE_MARGIN && (d < 1e-6 || (x * toward.x + z * toward.z) / d > cos);
  };
  return team.allies.some(({ o }) => {
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    if (x * toward.x + z * toward.z > dist + BEHIND_FAR && Math.abs(x * toward.z - z * toward.x) < BEHIND_WIDE) return false;
    return inLine(x + o.velocity.x * ctx.reactionTicks, z + o.velocity.z * ctx.reactionTicks) || inLine(x, z);
  });
}

/** How far (m) beyond its target a Kick's Knockdown may carry it (a Slide, and the reach of its body), for `allyBehind`. */
const SLIDE_REACH = 2.5;
/** ...and how far (m) off that line an ally still meets the sliding body: two Fighters' radii and a margin. */
const SLIDE_WIDE = 0.9;

/**
 * Whether a mate (where it is by now, carrying on as seen, or where it was seen) stands where a Kick along `toward` would slide `target`:
 * beyond it, within SLIDE_REACH, and within SLIDE_WIDE of the line. The sliding body would knock it down too (a Chain Knockdown), off a
 * ledge or into Lava as readily as the target.
 */
export function allyBehind(ctx: AiContext, mates: readonly Ally[], target: Sighting, toward: Vec2): boolean {
  const behind = (x: number, z: number) => {
    const along = x * toward.x + z * toward.z;
    return along > 0 && along <= SLIDE_REACH && Math.abs(x * toward.z - z * toward.x) <= SLIDE_WIDE;
  };
  return mates.some(({ o }) => {
    const x = o.position.x - target.position.x;
    const z = o.position.z - target.position.z;
    return behind(x + o.velocity.x * ctx.reactionTicks, z + o.velocity.z * ctx.reactionTicks) || behind(x, z);
  });
}

/** Whether no ground rises in the way between it and `target` (sampled along the line). */
export function clearLine(ctx: AiContext, state: SimState, self: FighterState, target: Sighting): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  const dx = target.position.x - self.position.x;
  const dz = target.position.z - self.position.z;
  const steps = Math.ceil(DMath.hypot(dx, dz) / SIGHT_SPACING);
  for (let k = 1; k < steps; k++) {
    if (blockedAt(arena, self.position.x + (dx * k) / steps, self.position.z + (dz * k) / steps, self.y, tn)) return false;
  }
  return true;
}
