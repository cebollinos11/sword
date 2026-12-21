/**
 * Footwork: where it stands and how it circles (`footwork`, `spacingOf`, `idleLife`), where it looks (`aim`), not
 * swinging through an ally (`keepClear`), and a Battle's waiting ring (`waitAtRing`).
 */
import { bubblePlayer, type FighterState, IDLE_INTENT, inDuel, type Intent, type SimState, type Vec2 } from '../../sim';
import { atan2Angle } from '../../math';
import type { Enemy, Sighting, Strafe, TeamView } from './types';
import { AIM_HEIGHT, CROWD, DISENGAGE_MARGIN, HOVER_MARGIN, THRUST_REACH, ZERO } from './constants';
import { type AiContext, attacksOf, chance, random, swingReach, unit, world } from './context';
import { hasLava, safe, safeMove } from './safety';
import { allyInLine } from './team';
import { ballBand, spinAim } from './spin';
import { shieldBlock } from './shield';

/** A Fighter lying in a Knockdown is aimed at this high (m). */
const LYING_AIM = 0.3;

/** It holds a Wind-up for an ally in its swing line for at most this many Ticks, then Feints into a Block. */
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
 * Keeping enemies in view (`keepInView`): an enemy within its reach and VIEW_NEAR (m) more, seen more than VIEW_EDGE (radians) off
 * the line to its target, it circles away from; and from one ahead of its shoulder, it steps back up to VIEW_BACK of a walk too.
 */
const VIEW_NEAR = 2;
const VIEW_EDGE = 60 * (Math.PI / 180);
const VIEW_BACK = 0.3;

/** How near (m) its spot on a Battle's waiting ring a Waiting Fighter stands still (`waitAtRing`). */
const RING_ARRIVE = 0.3;

/**
 * Played as one of a team (its Attack's roll, or for a Chamber its next one's), it never lets a Wind-up go with an ally
 * in its swing line (for the Wind-up's Direction), nor while an ally on its target is seen Kicking it, whichever plan pressed it: it holds the
 * Wind-up for LINE_HOLD Ticks (until the ally stands LINE_SLACK clear beyond the line and its Kick is done), then Feints into a Block.
 */
export function keepClear(ctx: AiContext, tick: number, self: FighterState, intent: Intent): Intent {
  const a = self.action;
  if (a.kind !== 'Attack' || a.phase !== 'Wind-up') {
    ctx.memory.lineHold = -1;
    return intent;
  }
  const v = ctx.view;
  if (!v || self.air || intent.block || !(ctx.memory.attackPlan?.team ?? ctx.memory.turn)) return intent;
  const holding = ctx.memory.lineHold >= 0;
  const reach = swingReach(ctx, self) + (a.direction === 'Thrust' ? THRUST_REACH : 0) + (holding ? LINE_SLACK : 0);
  // An ally Kicking its target reaches its leg to it, where this blade comes down, and the Kick may send the target out from under it.
  const kicking = v.team.allies.some(({ o, i }) => o.action.kind === 'Kick' && v.team.on.includes(i));
  if (!kicking && !allyInLine(ctx, self, v.team, v.toward, reach, a.direction)) return intent;
  if (!holding) ctx.memory.lineHold = tick + LINE_HOLD;
  return tick < ctx.memory.lineHold ? { ...intent, attack: true, direction: a.direction } : { ...intent, attack: false, block: true, direction: a.direction };
}

/**
 * A Battle's Waiting Fighter (no Attack Slot) with no promoted ally to fight: it walks to its spot on the waiting ring
 * round the nearest enemy Player's Fighter (`battle.ring.radius` out, on its own bearing from it), facing it, and stands
 * there until it is given a slot or demotes.
 */
export function waitAtRing(ctx: AiContext, state: SimState, self: FighterState): Intent {
  let player: FighterState | null = null;
  let near = Infinity;
  for (const [i, o] of state.fighters.entries()) {
    if (!inDuel(o) || o.team === self.team || !bubblePlayer(state, i)) continue;
    const d = Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    if (d < near) [player, near] = [o, d];
  }
  if (!player) return IDLE_INTENT;
  const from = near > 1e-6 ? { x: (self.position.x - player.position.x) / near, z: (self.position.z - player.position.z) / near } : { x: 0, z: -1 };
  const { radius } = ctx.tuning.battle.ring;
  const to = { x: player.position.x + from.x * radius - self.position.x, z: player.position.z + from.z * radius - self.position.z };
  const face = Math.atan2(player.position.x - self.position.x, player.position.z - self.position.z);
  return { ...IDLE_INTENT, face, move: Math.hypot(to.x, to.z) > RING_ARRIVE ? (hasLava(world(ctx, state).arena) ? safeMove(ctx, state, self, unit(to)) : unit(to)) : ZERO };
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
 * of a walk at least (and even when its idle life stands still). Off a flank slot, with another of `enemies` seen wide of its target
 * (`flanker`) and rolled to keep its enemies in view (`Strafe.view`, rolled the first time it sees one so this side), it circles away
 * from it at its full `footwork` (idle life or not; never toward it, should that way be unsafe), and steps back a little from one
 * ahead of its shoulder, until both are in front.
 */
export function footwork(ctx: AiContext, state: SimState, self: FighterState, dist: number, toward: Vec2, myReach: number, theirReach: number, team: TeamView | null = null, target?: Sighting, enemies: readonly Enemy[] = []): Vec2 {
  const { mode } = ctx.memory.tactic;
  // Pressing with a spin (`spinHold`), it keeps out of the range where only its shaft lands.
  const floor = spinAim(ctx, self) > 0 ? Math.max(...attacksOf(ctx, self).map((d) => ballBand(ctx, self, d).lo)) : 0;
  const spacing = spacingOf(ctx, myReach, theirReach, floor);
  const flank = team !== null && ctx.memory.strafe.flank;
  const slotted = flank && team.slot !== null;
  // An enemy wide of its target (`keepInView`, rolled as it first sees one): it brings it round to its front, holding no flank slot (that it keeps).
  let wide = ctx.skill.keepInView > 0 && ctx.memory.strafe.view !== false && !slotted && target !== undefined ? flanker(ctx, self, toward, target, enemies) : null;
  if (wide && ctx.memory.strafe.view === null) ctx.memory.strafe = { ...ctx.memory.strafe, view: chance(ctx, ctx.skill.keepInView) };
  if (!ctx.memory.strafe.view) wide = null;
  // Idle life: a short pause, out of their reach.
  if (mode === 'Neutral' && state.tick < ctx.memory.strafe.pause && dist > theirReach && !wide) return ZERO;
  let radial = Math.max(-1, Math.min(1, (dist - spacing) * 2.5));
  // Round a shield (`shieldFlank`): it circles at least that share of a walk, to get beyond the shield's arc.
  const round = ctx.skill.shieldFlank > 0 && target !== undefined && shieldBlock(ctx, target) ? ctx.skill.shieldFlank : 0;
  let side = ctx.memory.strafe.still && round === 0 ? 0 : ctx.memory.strafe.sign * Math.max(ctx.skill.footwork * (mode === 'Pressure' ? 0.5 : 1), round);
  if (wide) {
    // Away from it round its target, kept as its circling side; and back a little from one ahead of its shoulder.
    const sign = wide.side > 0 ? -1 : 1;
    if (ctx.memory.strafe.sign !== sign) ctx.memory.strafe = { ...ctx.memory.strafe, sign };
    side = sign * Math.max(ctx.skill.footwork, round);
    radial = Math.max(-1, radial - VIEW_BACK * Math.max(0, wide.ahead));
  }
  const tangent = (s: number): Vec2 => ({ x: -toward.z * s, z: toward.x * s });
  if (slotted) {
    // To its slot: a positive side turns its bearing from the target up.
    const off = team.slot - Math.atan2(-toward.x, -toward.z);
    side = Math.max(-1, Math.min(1, atan2Angle(off) * 2));
    if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) side = 0;
  } else if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) {
    if (wide) side = 0;
    else {
      side = -side;
      ctx.memory.strafe = { ...ctx.memory.strafe, sign: -ctx.memory.strafe.sign };
    }
  }
  const t = tangent(side);
  const m = { x: toward.x * radial + t.x, z: toward.z * radial + t.z };
  if (flank) {
    for (const { o } of team.allies) {
      const dx = self.position.x - o.position.x;
      const dz = self.position.z - o.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6 && d < CROWD) {
        m.x += (dx / d) * (1 - d / CROWD) * 2;
        m.z += (dz / d) * (1 - d / CROWD) * 2;
      }
    }
  }
  const len = Math.hypot(m.x, m.z);
  if (len < 0.15) return ZERO;
  return safeMove(ctx, state, self, len > 1 ? { x: m.x / len, z: m.z / len } : m);
}

/**
 * The enemy it keeps in view (`keepInView`): of `enemies` other than its `target`, on its level and standing (not in the air or a
 * Knockdown), within its reach and VIEW_NEAR, the one seen furthest off the line to its target, more than VIEW_EDGE off. Its
 * `side` is across that line (positive where `footwork` circles at a positive side), and `ahead` along it (the cosine), as a unit.
 * Null when none is. Draws nothing.
 */
function flanker(ctx: AiContext, self: FighterState, toward: Vec2, target: Sighting, enemies: readonly Enemy[]): { side: number; ahead: number } | null {
  let best: { side: number; ahead: number } | null = null;
  let widest = VIEW_EDGE;
  for (const { o, flat, level } of enemies) {
    if (o === target || !level || o.airborne || o.action.kind === 'Knockdown' || flat < 1e-6 || flat > swingReach(ctx, o) + VIEW_NEAR) continue;
    const x = (o.position.x - self.position.x) / flat;
    const z = (o.position.z - self.position.z) / flat;
    const ahead = x * toward.x + z * toward.z;
    const side = -x * toward.z + z * toward.x;
    const off = Math.abs(Math.atan2(side, ahead));
    if (off > widest) [best, widest] = [{ side, ahead }, off];
  }
  return best;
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

/** Where it pitches its look: at the chest of `o` (lower when it crouches, the floor when it lies in a Knockdown), so its blows reach it. */
export function aim(ctx: AiContext, self: FighterState, o: Sighting, flat: number): number {
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  const theirs = o.action.kind === 'Knockdown' ? LYING_AIM * (o.size?.height ?? 1) : AIM_HEIGHT * (o.size?.height ?? 1) * (1 - crouchDrop * o.crouch);
  const mine = AIM_HEIGHT * (self.size?.height ?? 1) * (1 - crouchDrop * self.crouch);
  return Math.atan2(o.y + theirs - (self.y + mine), Math.max(flat, 0.5));
}
