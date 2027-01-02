/**
 * Footwork: where it stands and how it circles (`footwork`, `spacingOf`, `idleLife`), where it looks (`aim`), not
 * swinging through an ally (`keepClear`), and a Battle's waiting ring (`waitAtRing`).
 */
import * as DMath from '../../detMath';
import { bubblePlayer, type FighterState, IDLE_INTENT, inDuel, type Intent, type SimState, TICK_SECONDS, type Vec2 } from '../../sim';
import { atan2Angle } from '../../math';
import type { Enemy, Pinch, Sighting, Strafe, TeamView } from './types';
import { AIM_HEIGHT, CROWD, DISENGAGE_MARGIN, HOVER_MARGIN, ZERO } from './constants';
import { type AiContext, attacksOf, chance, random, swingReach, unit, world, thrustReach } from './context';
import { hasLava, safe, safeMove } from './safety';
import { ownTimings } from './sight';
import { allyInLine } from './team';
import { ballBand, spinAim } from './spin';
import { shieldBlock } from './shield';
import { keepsBack } from './specialSeen';

/** A Fighter lying in a Knockdown is aimed at this high (m). */
const LYING_AIM = 0.3;

/** It sweeps a standing Fighter's legs this high (m): about the knee. */
const SWEEP_AIM = 0.4;

/** It holds a Wind-up for an ally in its swing line for at most this many Ticks past the Wind-up's end, then Feints into a Block. */
const LINE_HOLD = 30;

/** Once it holds for an ally, the ally must stand this much (m) further out before it lets go. */
const LINE_SLACK = 0.4;

/**
 * Idle life: its spacing varies from SPACING_IN (m) inside its own to SPACING_OUT beyond; at LIFE_STILL it stops circling
 * for the while, and at LIFE_PAUSE it stands still first for PAUSE_TICKS, plus up to as many more.
 */
const SPACING_IN = 0.15;
const SPACING_OUT = 0.35;
const LIFE_STILL = 0.3;
const LIFE_PAUSE = 0.3;
const PAUSE_TICKS = 15;

/**
 * Keeping enemies in view (`keepInView`): a pincer is an enemy within its reach and VIEW_NEAR (m) more, seen more than VIEW_EDGE (radians)
 * off the line to its target. Out of it, it steps where, PINCH_AHEAD Ticks on, every such enemy is seen within VIEW_COMFORT of that line, or
 * nearest it, out of PINCH_WAYS ways round; each metre off the distance it means to keep from its target counts as PINCH_KEEP radians more.
 */
const VIEW_NEAR = 2.5;
const VIEW_EDGE = 60 * (Math.PI / 180);
const VIEW_COMFORT = 45 * (Math.PI / 180);
const PINCH_AHEAD = 12;
const PINCH_WAYS = 16;
const PINCH_KEEP = 0.6;

/** How near (m) its spot on a Battle's waiting ring a Waiting Fighter stands still (`waitAtRing`). */
const RING_ARRIVE = 0.3;

/**
 * Played as one of a team (its Attack's roll, or for a Chamber its next one's), it never lets a Wind-up go with an ally
 * in its swing line (for the Wind-up's Direction), nor while an ally on its target is seen Kicking it, whichever plan pressed it: it holds the
 * Wind-up for LINE_HOLD Ticks (until the ally stands LINE_SLACK clear beyond the line and its Kick is done), then Feints into a Block.
 * It holds only once the blow is about to Release: whoever is in its line before that may be out of it by then, and its patience is not spent on the Wind-up.
 */
export function keepClear(ctx: AiContext, tick: number, self: FighterState, intent: Intent): Intent {
  const a = self.action;
  if (a.kind !== 'Attack' || a.phase !== 'Wind-up') {
    ctx.memory.lineHold = -1;
    return intent;
  }
  const v = ctx.view;
  if (!v || self.air || intent.block || !(ctx.memory.attackPlan?.team ?? ctx.memory.turn)) return intent;
  if (self.motion.tick < ownTimings(ctx, self, a.direction).windUpEnd - 1) return intent;
  const holding = ctx.memory.lineHold >= 0;
  const reach = swingReach(ctx, self) + (a.direction === 'Thrust' ? thrustReach(ctx, self) : 0) + (holding ? LINE_SLACK : 0);
  // An ally Kicking its target reaches its leg to it, where this blade comes down, and the Kick may send the target out from under it.
  const kicking = v.team.allies.some(({ o, i }) => o.action.kind === 'Kick' && v.team.on.includes(i));
  if (!kicking && !allyInLine(ctx, self, v.team, v.toward, v.dist, reach, a.direction)) return intent;
  if (!holding) ctx.memory.lineHold = tick + LINE_HOLD;
  return tick < ctx.memory.lineHold ? { ...intent, attack: true, direction: a.direction } : { ...intent, attack: false, block: true, direction: a.direction };
}

/**
 * A Battle's Waiting Fighter (no Attack Slot) with no promoted ally to fight: it walks to its spot on the waiting ring
 * round the nearest enemy Player's Fighter (`battle.ring.radius` out, on its own bearing from it), facing it, and stands
 * there until it is given a slot or demotes. On a Delver Floor (where it stays a Fighter while it waits, and an AI may drive every party Fighter)
 * the nearest enemy Fighter, never stepping off a ledge or into Lava.
 */
export function waitAtRing(ctx: AiContext, state: SimState, self: FighterState): Intent {
  const floor = state.crowd?.warbands !== undefined;
  let player: FighterState | null = null;
  let near = Infinity;
  for (const [i, o] of state.fighters.entries()) {
    if (!inDuel(o) || o.team === self.team || !(floor || bubblePlayer(state, i))) continue;
    const d = DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    if (d < near) [player, near] = [o, d];
  }
  if (!player) return IDLE_INTENT;
  const from = near > 1e-6 ? { x: (self.position.x - player.position.x) / near, z: (self.position.z - player.position.z) / near } : { x: 0, z: -1 };
  const { radius } = ctx.tuning.battle.ring;
  const to = { x: player.position.x + from.x * radius - self.position.x, z: player.position.z + from.z * radius - self.position.z };
  const face = DMath.atan2(player.position.x - self.position.x, player.position.z - self.position.z);
  return { ...IDLE_INTENT, face, move: DMath.hypot(to.x, to.z) > RING_ARRIVE ? (floor || hasLava(world(ctx, state).arena) ? safeMove(ctx, state, self, unit(to)) : unit(to)) : ZERO };
}

/** Idle life for its next while of circling (`idleLife`, rolled with the side): a spacing of its own, maybe no circling, maybe a short pause first. */
export function idleLife(ctx: AiContext, tick: number): Pick<Strafe, 'spacing' | 'still' | 'pause'> {
  if (!chance(ctx, ctx.skill.idleLife)) return { spacing: 0, still: false, pause: -1 };
  const spacing = random(ctx) * (SPACING_IN + SPACING_OUT) - SPACING_IN;
  const still = random(ctx) < LIFE_STILL;
  const pause = random(ctx) < LIFE_PAUSE ? tick + PAUSE_TICKS + Math.floor(random(ctx) * (PAUSE_TICKS + 1)) : -1;
  return { spacing, still, pause };
}

/**
 * Where to stand, circling: hovering at its spacing for the tactic, along the side it circles, never stepping somewhere
 * unsafe. Rolled to take a flank slot (`Strafe.flank`) with `team` on its target, it circles to its slot and stops
 * there instead, and it steers clear of any ally within CROWD. Round a `target` holding a shield in a Block, it circles at `shieldFlank`
 * of a walk at least (and even when its idle life stands still). Off a flank slot, in a pincer it keeps its enemies in view in
 * (`pincerOf`, `keepInView`), it steps out of it (`unpinch`) at its full `footwork` (idle life or not), keeping its spacing as it can,
 * until both are in front. From a `target` whose Special it keeps out of the way of (`keepsBack`), it stands off as it would Disengaging.
 */
export function footwork(ctx: AiContext, state: SimState, self: FighterState, dist: number, toward: Vec2, myReach: number, theirReach: number, team: TeamView | null = null, target?: Sighting): Vec2 {
  const { mode } = ctx.memory.tactic;
  // Pressing with a spin (`spinHold`), it keeps out of the range where only its shaft lands.
  const floor = spinAim(ctx, self) > 0 ? Math.max(...attacksOf(ctx, self).map((d) => ballBand(ctx, self, d).lo)) : 0;
  const spacing = target !== undefined && keepsBack(ctx, target) ? Math.max(myReach, theirReach) + DISENGAGE_MARGIN : spacingOf(ctx, myReach, theirReach, floor);
  const flank = team !== null && ctx.memory.strafe.flank;
  const slotted = flank && team.slot !== null;
  let radial = Math.max(-1, Math.min(1, (dist - spacing) * 2.5));
  // Round a shield (`shieldFlank`): it circles at least that share of a walk, to get beyond the shield's arc.
  const round = ctx.skill.shieldFlank > 0 && target !== undefined && shieldBlock(ctx, target) ? ctx.skill.shieldFlank : 0;
  // In a pincer (`keepInView`): out of it, at its full footwork (even in Pressure, a still idle life or a pause), keeping its spacing as it can.
  const out = slotted ? null : unpinch(ctx, state, self, spacing, Math.max(ctx.skill.footwork, round));
  if (out) return out;
  // Idle life: a short pause, out of their reach.
  if (mode === 'Neutral' && state.tick < ctx.memory.strafe.pause && dist > theirReach) return ZERO;
  let side = ctx.memory.strafe.still && round === 0 ? 0 : ctx.memory.strafe.sign * Math.max(ctx.skill.footwork * (mode === 'Pressure' ? 0.5 : 1), round);
  const tangent = (s: number): Vec2 => ({ x: -toward.z * s, z: toward.x * s });
  if (slotted) {
    // To its slot: a positive side turns its bearing from the target up.
    const off = team.slot - DMath.atan2(-toward.x, -toward.z);
    side = Math.max(-1, Math.min(1, atan2Angle(off) * 2));
    if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) side = 0;
  } else if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) {
    side = -side;
    ctx.memory.strafe = { ...ctx.memory.strafe, sign: -ctx.memory.strafe.sign };
  }
  const t = tangent(side);
  const m = { x: toward.x * radial + t.x, z: toward.z * radial + t.z };
  if (flank) {
    for (const { o } of team.allies) {
      const dx = self.position.x - o.position.x;
      const dz = self.position.z - o.position.z;
      const d = DMath.hypot(dx, dz);
      if (d > 1e-6 && d < CROWD) {
        m.x += (dx / d) * (1 - d / CROWD) * 2;
        m.z += (dz / d) * (1 - d / CROWD) * 2;
      }
    }
  }
  const len = DMath.hypot(m.x, m.z);
  if (len < 0.15) return ZERO;
  return safeMove(ctx, state, self, len > 1 ? { x: m.x / len, z: m.z / len } : m);
}

/**
 * Whether it is in a pincer it means to get out of (`keepInView`): of `enemies` other than its `target`, those on its level and standing (not
 * in the air or a Knockdown) within their reach and VIEW_NEAR, one of them seen more than VIEW_EDGE off the line to its target. The first time
 * it sees one there while circling this side it rolls `keepInView` (`Strafe.view`); rolled false, or holding a flank slot with `team` on its
 * target (that it keeps), it lets them be. Null when it is in none it minds. Draws nothing beyond that one roll.
 */
export function pincerOf(ctx: AiContext, self: FighterState, target: Sighting, enemies: readonly Enemy[], team: TeamView | null): Pinch | null {
  if (ctx.skill.keepInView <= 0 || ctx.memory.strafe.view === false || (team !== null && ctx.memory.strafe.flank && team.slot !== null)) return null;
  const tx = target.position.x - self.position.x;
  const tz = target.position.z - self.position.z;
  const td = DMath.hypot(tx, tz);
  if (td < 1e-6) return null;
  const others: Sighting[] = [];
  let wide = false;
  for (const { o, flat, level } of enemies) {
    if (o === target || !level || o.airborne || o.action.kind === 'Knockdown' || flat < 1e-6 || flat > swingReach(ctx, o) + VIEW_NEAR) continue;
    others.push(o);
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    if (Math.abs(DMath.atan2(x * tz - z * tx, x * tx + z * tz)) > VIEW_EDGE) wide = true;
  }
  if (!wide) return null;
  if (ctx.memory.strafe.view === null) ctx.memory.strafe = { ...ctx.memory.strafe, view: chance(ctx, ctx.skill.keepInView) };
  return ctx.memory.strafe.view ? { target, others } : null;
}

/**
 * Its way out of this Tick's pincer (`ctx.pinch`), at `strength` of a walk: of PINCH_WAYS ways round that are `safe`, the one that, PINCH_AHEAD Ticks
 * on (every enemy carrying on as seen), leaves the enemy seen furthest off the line to its target least beyond VIEW_COMFORT of it, each metre
 * off `keep` (m from its target) counting PINCH_KEEP radians more: back and away from the two, so both end up in front of it. Its circling side
 * follows the way it steps. Null when it is in no pincer, or no way out does better than standing. Draws nothing.
 */
export function unpinch(ctx: AiContext, state: SimState, self: FighterState, keep: number, strength: number): Vec2 | null {
  const pinch = ctx.pinch;
  if (!pinch || strength <= 0) return null;
  const lead = ctx.reactionTicks + PINCH_AHEAD;
  const ahead = (o: Sighting): Vec2 => ({ x: o.position.x + o.velocity.x * lead, z: o.position.z + o.velocity.z * lead });
  const t = ahead(pinch.target);
  const others = pinch.others.map(ahead);
  const cost = (x: number, z: number): number => {
    const tx = t.x - x;
    const tz = t.z - z;
    let worst = 0;
    for (const o of others) {
      const ox = o.x - x;
      const oz = o.z - z;
      worst = Math.max(worst, Math.abs(DMath.atan2(ox * tz - oz * tx, ox * tx + oz * tz)) - VIEW_COMFORT);
    }
    return worst + PINCH_KEEP * Math.abs(DMath.hypot(tx, tz) - keep);
  };
  const step = ctx.tuning.fighter.walkSpeed * TICK_SECONDS * PINCH_AHEAD * strength;
  const { x, z } = self.position;
  let best: Vec2 | null = null;
  let least = cost(x, z);
  for (let k = 0; k < PINCH_WAYS; k++) {
    const a = (k / PINCH_WAYS) * 2 * Math.PI;
    const dir = { x: DMath.sin(a), z: DMath.cos(a) };
    const c = cost(x + dir.x * step, z + dir.z * step);
    if (c < least && safe(ctx, state, self, dir)) [best, least] = [dir, c];
  }
  if (!best) return null;
  // Its circling side: the way it steps across the line to its target.
  const across = -best.x * (t.z - z) + best.z * (t.x - x);
  const sign = across > 0 ? 1 : -1;
  if (Math.abs(across) > 1e-6 && ctx.memory.strafe.sign !== sign) ctx.memory.strafe = { ...ctx.memory.strafe, sign };
  return { x: best.x * strength, z: best.z * strength };
}

/** How far (m) from its target it hovers, for its tactic (and in Neutral, its idle life's spacing). */
function spacingOf(ctx: AiContext, myReach: number, theirReach: number, floor = 0): number {
  const { mode } = ctx.memory.tactic;
  const longer = Math.max(myReach, theirReach);
  // Outreached by its own Weapon, it stands in its reach and out of theirs; else just outside the longer reach.
  const poke = myReach > theirReach + 0.2 ? myReach - 0.1 : longer + HOVER_MARGIN;
  if (mode === 'Pressure') return Math.max((ctx.tuning.ai.retreatRange + myReach) / 2, floor);
  return mode === 'Disengage' ? longer + DISENGAGE_MARGIN : ctx.memory.strafe.spacing === 0 ? poke : poke + ctx.memory.strafe.spacing;
}

/** Whether its own swing under way is a leg sweep (`AttackPlan.sweep`): a Left or Right from the ground, up to the end of its Release, at a Fighter on its feet. */
function sweeping(ctx: AiContext, self: FighterState, o: Sighting): boolean {
  const a = self.action;
  if (a.kind !== 'Attack' || a.phase === 'Recovery' || (a.direction !== 'Left' && a.direction !== 'Right')) return false;
  return !self.air && !o.airborne && o.action.kind !== 'Knockdown' && ctx.memory.attackPlan?.sweep === true;
}

/**
 * Where it pitches its look: at the chest of `o` (lower when it crouches, the floor when it lies in a Knockdown), so its blows reach it; at
 * its legs in a leg sweep of its own (`sweeping`).
 */
export function aim(ctx: AiContext, self: FighterState, o: Sighting, flat: number): number {
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  const theirs = sweeping(ctx, self, o) ? SWEEP_AIM * (o.size?.height ?? 1) : o.action.kind === 'Knockdown' ? LYING_AIM * (o.size?.height ?? 1) : AIM_HEIGHT * (o.size?.height ?? 1) * (1 - crouchDrop * o.crouch);
  const mine = AIM_HEIGHT * (self.size?.height ?? 1) * (1 - crouchDrop * self.crouch);
  return DMath.atan2(o.y + theirs - (self.y + mine), Math.max(flat, 0.5));
}
