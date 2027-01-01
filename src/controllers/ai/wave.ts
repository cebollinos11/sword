/**
 * The wave (a Special of kind `wave`, docs/plans/specials.md, Stage 6): when it charges its own (`waveMoment`, `startCharge`) and lets it go (`chargeOn`; aimed by
 * `throwing.ts`'s `waveAim`), and how it gets out of the way of an enemy's (`dodgeWave`). Whether the moment is right is `specialTable.ts`'s to say (`waveWorth`).
 */
import * as DMath from '../../detMath';
import { type FighterState, type Intent, type SimState, TICK_SECONDS, type Vec2, waveArmTicks, waveSpecialOf } from '../../sim';
import { atan2Angle } from '../../math';
import { projectileTuning, sizedTuning, type WaveSpecial } from '../../tuning';
import type { Enemy, Sighting } from './types';
import { DEG, ZERO } from './constants';
import { type AiContext, aimedAt, blend, chance, random, swingReach, unit } from './context';
import { safeMove } from './safety';
import { clearLine } from './team';
import { startAttack } from './attack';
import { shieldOf } from './shield';
import { waveWorth, WAVE_TO } from './specialTable';
import { reads } from './specialSeen';
import { strikesFirst } from './specialAnswer';
import { FLEEING, waveAim, WAVE_LEAVES } from './throwing';

/** Its own armed, the chance per Tick that it lets go at a moment fully right (`waveWorth`): soon, but not on the instant; and at one that is not, so it never holds on for long. */
const SEND_RATE = 0.15;
const GIVE_UP_RATE = 0.02;

/** An enemy off the way of its own wave by less than this share of half its width stands in it: near the edge it would only have to lean. */
const WITHIN = 0.8;

/** How it plays one it answers, in Ticks before it arrives: a crouch takes about 10 to be under a high one, and a low one passes under a tapped Jump begun 10 to 24 before. */
const DUCK_FROM = 16;
const JUMP_EARLY = 23;
const JUMP_LATE = 9;
/** ...at this chance per Tick, so its timing is a person's: a little different each time, and now and then too late. */
const JUMP_RATE = 0.2;
/** Nearer than this it breaks off what it is about to do, and no longer walks. */
const READY_FROM = 34;

/** A body's half width (m) and a little: how far off the end of a wave it is clear of it. */
const CLEAR = 0.35;

/** Only a swing from further than its own blade reaches and this (m) is met as a wave: nearer, the blade is what it answers first (`Answer.through`). */
const BEYOND_BLADE = 0.4;

/** How right the moment is for its own wave at its focus (`waveWorth`), `busy` saying whether it can get out of its way. */
export function waveMoment(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], focused: Enemy, toward: Vec2, special: WaveSpecial, busy: boolean): number {
  const { o, flat, level } = focused;
  if (!level || o.airborne || o.action.kind === 'Knockdown' || flat > WAVE_TO || !clearLine(ctx, state, self, o)) return 0;
  const { arc, shieldOnly } = projectileTuning(ctx.tuning, special.projectile);
  const met = ({ o }: Enemy): boolean => shieldOnly === true && shieldOf(ctx, o) !== undefined && !o.sheathed && aimedAt(o, self);
  if (met(focused)) return 0;
  const half = (arc!.width / 2) * WITHIN;
  const line = enemies.filter((e) => {
    const x = e.o.position.x - self.position.x;
    const z = e.o.position.z - self.position.z;
    const along = x * toward.x + z * toward.z;
    return e.near && !met(e) && e.o.action.kind !== 'Knockdown' && along > 0 && along <= WAVE_TO && Math.abs(x * toward.z - z * toward.x) <= half;
  });
  const walk = ctx.tuning.fighter.walkSpeed * TICK_SECONDS;
  return waveWorth({ gap: flat - swingReach(ctx, self), dist: flat, line: line.length, flees: (o.velocity.x * toward.x + o.velocity.z * toward.z) / walk >= FLEEING, busy });
}

/** Begins to charge its own, meant to go high or low (low at one crouched, or too short for a high one to meet; else either). */
export function startCharge(ctx: AiContext, tick: number, self: FighterState, focused: Enemy, special: WaveSpecial, base: Intent): Intent {
  const short = sizedTuning(ctx.tuning, focused.o.size).fighter.height < projectileTuning(ctx.tuning, special.projectile).arc!.high;
  const low = focused.o.crouch > 0.5 || short || random(ctx) < 0.5;
  const swing = startAttack(ctx, tick, self, focused.o, focused.flat, base, { direction: 'Right', timed: true, wave: low ? 'low' : 'high' });
  return { ...swing, attack: false, special: true };
}

/** Its own charging, the moment as right as `worth`: held, aimed ahead of its `target`, until it is armed and the moment is right, or a while longer. With a blow on its way to it (`threatened`) it lets go at once, armed or not. */
export function chargeOn(ctx: AiContext, self: FighterState, target: Sighting, dist: number, special: WaveSpecial, worth: number, threatened: boolean, base: Intent): Intent {
  const a = self.action;
  if (a.kind !== 'Attack' || !a.wave) return base;
  const left = waveArmTicks(ctx.tuning, self.weapon, a.wave) - a.wave.ticks;
  const low = ctx.memory.attackPlan?.wave === 'low' || (ctx.memory.attackPlan?.wave === 'high' && target.crouch > 0.5);
  const aimed: Intent = { ...base, attack: false, block: false, ...waveAim(ctx, self, target, dist, projectileTuning(ctx.tuning, special.projectile).speed, left), ...(low && { crouch: true }) };
  if (threatened || (left <= 0 && chance(ctx, Math.max(GIVE_UP_RATE, SEND_RATE * worth)))) return aimed;
  return { ...aimed, special: true };
}

/** An enemy's wave on its way to it. */
interface Coming {
  /** Ticks until it is armed, while it still charges (0: it may go any moment); null once it flies. */
  readonly arms: number | null;
  /** Ticks until it is there (below 0: passing). */
  readonly ticks: number;
  readonly low: boolean;
  /** The way (unit) it flies, how far (m) off its middle it stands (positive: to the right of one looking that way), and how far off is clear of it. */
  readonly way: Vec2;
  readonly off: number;
  readonly clear: number;
}

/** What enemy `e` has coming at it as it sees it: a wave in flight, or one charging, out of the blade's reach, that may be let go as soon as it is armed. */
function comingFrom(ctx: AiContext, state: SimState, self: FighterState, { o, i, flat }: Enemy): Coming | null {
  const from = (way: Vec2, x: number, z: number): { along: number; off: number } => ({ along: x * way.x + z * way.z, off: z * way.x - x * way.z });
  // (Anyone looking sees it once it has been out for a Reaction Time.)
  for (const d of state.daggers) {
    if (d.owner !== i || !d.wave || state.tick - d.thrownAt < ctx.reactionTicks || d.struck?.includes(state.fighters.indexOf(self))) continue;
    const { arc, maxTicks } = projectileTuning(ctx.tuning, d.kind);
    const way = unit({ x: d.velocity.x, z: d.velocity.z });
    const { along, off } = from(way, self.position.x - d.position.x, self.position.z - d.position.z);
    const ticks = along / Math.max(1, DMath.hypot(d.velocity.x, d.velocity.z)) / TICK_SECONDS;
    // How high over its own feet it will be by then.
    const height = d.position.y + d.velocity.y * ticks * TICK_SECONDS - self.y;
    if (along < -arc!.bow - CLEAR || ticks > maxTicks - d.ticks || height > sizedTuning(ctx.tuning, self.size).fighter.height + CLEAR) continue;
    return { arms: null, ticks, low: height < (arc!.low + arc!.high) / 2, way, off, clear: arc!.width / 2 + CLEAR };
  }
  const a = o.action;
  if (a.kind !== 'Attack' || a.phase !== 'Wind-up' || !a.wave || flat <= swingReach(ctx, o) + BEYOND_BLADE) return null;
  const { arc, speed, maxTicks } = projectileTuning(ctx.tuning, waveSpecialOf(a.wave, ctx.tuning).projectile);
  const way = { x: DMath.sin(o.facing), z: DMath.cos(o.facing) };
  const { along, off } = from(way, self.position.x - o.position.x, self.position.z - o.position.z);
  const flight = (along - WAVE_LEAVES) / speed / TICK_SECONDS;
  if (along <= 0 || flight > maxTicks) return null;
  const arms = Math.max(0, waveArmTicks(ctx.tuning, o.weapon, a.wave) - a.wave.ticks - ctx.reactionTicks);
  return { arms, ticks: arms + flight, low: o.crouch > 0.5, way, off, clear: arc!.width / 2 + CLEAR };
}

/**
 * An enemy's wave that it has read (`reads`): off to the side of it while there is time, else Blocked with a shield, a high one Ducked, a low one Jumped, by what it
 * sees of how low the swing or the wave is. Before any other defence: none of the rest helps. Null: none is coming at it.
 */
export function dodgeWave(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent): Intent | null {
  if (ctx.memory.specialReads.length === 0) return null;
  for (const e of enemies) {
    if (!reads(ctx, e.i)) continue;
    const wave = comingFrom(ctx, state, self, e);
    if (!wave || Math.abs(wave.off) > wave.clear || wave.ticks > READY_FROM * 1.5) continue;
    // One it is as good as beside it walks on from; it looks at where the wave comes from, not where the enemy has gone.
    const face = DMath.atan2(-wave.way.x, -wave.way.z);
    const base: Intent = { ...aimAt(e.o, e.flat), ...(Math.abs(atan2Angle(face - self.facing)) < 90 * DEG && { face }) };
    const own = self.action;
    const winding = own.kind === 'Attack' && own.phase === 'Wind-up';
    if (wave.ticks > READY_FROM && own.kind !== 'Idle' && own.kind !== 'Block') continue;
    ctx.memory.feintPlan = null;
    // A Wind-up of its own it Feints into a Block first: from there it is free the Tick after.
    if (winding && !shieldOf(ctx, self)) {
      ctx.memory.attackPlan = null;
      return { ...base, block: true, direction: own.direction };
    }
    // Before it is armed there may be time to get there and strike.
    const strike = wave.arms !== null && wave.arms > 0 ? strikesFirst(ctx, { state, self, o: e.o, near: e.near, flat: e.flat, toward: unit({ x: e.o.position.x - self.position.x, z: e.o.position.z - self.position.z }), base, team: null }, wave.arms) : null;
    if (strike) return strike;
    const aside = (wave.clear - Math.abs(wave.off)) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
    // (One armed and not let go yet turns after it: a step aside is only worth it from one that flies, or that it will see fly in time.)
    const sooner = wave.arms === 0 ? ctx.reactionTicks : 0;
    if (!self.air && aside + 2 < wave.ticks - sooner) {
      const move = safeMove(ctx, state, self, blend({ x: -wave.way.x, z: -wave.way.z }, 0, wave.off > 0 ? -1 : 1));
      if (move.x !== 0 || move.z !== 0) return { ...base, move };
    }
    if (shieldOf(ctx, self)) return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
    // A high one armed so near that it would see it fly too late to Duck, it Ducks before it goes.
    if (!wave.low) return wave.ticks - sooner <= DUCK_FROM ? { ...base, crouch: true } : { ...base, move: ZERO };
    return own.kind === 'Idle' && !self.air && wave.ticks <= JUMP_EARLY && wave.ticks >= JUMP_LATE && chance(ctx, JUMP_RATE) ? { ...base, jump: true } : { ...base, move: ZERO };
  }
  return null;
}
