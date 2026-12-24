/**
 * The wave (a Special of kind `wave`, docs/plans/specials.md, Stage 6): when it switches its own on (`waveMoment`) and swings it off (`sendWave`; aimed by
 * `throwing.ts`'s `waveAim`), and how it gets out of the way of an enemy's (`dodgeWave`). Whether the moment is right is `specialTable.ts`'s to say (`waveWorth`).
 */
import { type FighterState, type Intent, type SimState, switchedOn, TICK_SECONDS, type Vec2, weaponless } from '../../sim';
import { atan2Angle } from '../../math';
import { projectileTuning, sizedTuning, type WaveSpecial } from '../../tuning';
import type { Enemy, Sighting } from './types';
import { DEG, ZERO } from './constants';
import { type AiContext, aimedAt, blend, chance, random, swingReach, unit } from './context';
import { safeMove } from './safety';
import { clearLine } from './team';
import { seenTimings } from './sight';
import { startAttack } from './attack';
import { shieldOf } from './shield';
import { waveWorth, WAVE_TO } from './specialTable';
import { reads } from './specialSeen';
import { FLEEING, WAVE_LEAVES } from './throwing';

/** Its own on, the chance per Tick that it swings it off at a moment fully right (`waveWorth`): soon, but not on the instant. */
const SEND_RATE = 0.08;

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
export function waveMoment(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], focused: Enemy, toward: Vec2, special: WaveSpecial, busy: boolean, on: boolean): number {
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
  return waveWorth({ gap: flat - swingReach(ctx, self), dist: flat, line: line.length, flees: (o.velocity.x * toward.x + o.velocity.z * toward.z) / walk >= FLEEING, busy, on });
}

/** Its own on, the moment as right as `worth`: the swing that sends it, high or low (low at one crouched, or too short for a high one to meet; else either). Null: not now. */
export function sendWave(ctx: AiContext, state: SimState, self: FighterState, focused: Enemy, worth: number, base: Intent): Intent | null {
  if (worth <= 0 || self.action.kind !== 'Idle' || self.air || self.sheathed || weaponless(self) || !chance(ctx, SEND_RATE * worth)) return null;
  const on = switchedOn(self, ctx.tuning);
  const short = on?.kind === 'wave' && sizedTuning(ctx.tuning, focused.o.size).fighter.height < projectileTuning(ctx.tuning, on.projectile).arc!.high;
  const low = focused.o.crouch > 0.5 || short || random(ctx) < 0.5;
  return startAttack(ctx, state.tick, self, focused.o, focused.flat, { ...base, ...(low && { crouch: true }) }, { direction: random(ctx) < 0.5 ? 'Left' : 'Right', timed: true, wave: low ? 'low' : 'high' });
}

/** An enemy's wave on its way to it. */
interface Coming {
  /** Ticks until it is there (below 0: passing). */
  readonly ticks: number;
  readonly low: boolean;
  /** The way (unit) it flies, how far (m) off its middle it stands (positive: to the right of one looking that way), and how far off is clear of it. */
  readonly way: Vec2;
  readonly off: number;
  readonly clear: number;
}

/** What enemy `e` has coming at it as it sees it: a wave in flight, or a side swing winding up, out of the blade's reach, with one on. */
function comingFrom(ctx: AiContext, state: SimState, self: FighterState, { o, i, flat }: Enemy): Coming | null {
  const from = (way: Vec2, x: number, z: number): { along: number; off: number } => ({ along: x * way.x + z * way.z, off: z * way.x - x * way.z });
  // (Anyone looking sees it once it has been out for a Reaction Time.)
  for (const d of state.daggers) {
    if (d.owner !== i || !d.wave || state.tick - d.thrownAt < ctx.reactionTicks || d.struck?.includes(state.fighters.indexOf(self))) continue;
    const { arc, speed, maxTicks } = projectileTuning(ctx.tuning, d.kind);
    const way = unit({ x: d.velocity.x, z: d.velocity.z });
    const { along, off } = from(way, self.position.x - d.position.x, self.position.z - d.position.z);
    const ticks = along / speed / TICK_SECONDS;
    if (along < -arc!.bow - CLEAR || ticks > maxTicks - d.ticks) continue;
    return { ticks, low: d.wave.height < (arc!.low + arc!.high) / 2, way, off, clear: arc!.width / 2 + CLEAR };
  }
  const a = o.action;
  const special = switchedOn(o, ctx.tuning);
  if (special?.kind !== 'wave' || a.kind !== 'Attack' || a.phase !== 'Wind-up' || (a.direction !== 'Left' && a.direction !== 'Right') || flat <= swingReach(ctx, o) + BEYOND_BLADE) return null;
  const { arc, speed, maxTicks } = projectileTuning(ctx.tuning, special.projectile);
  const way = { x: Math.sin(o.facing), z: Math.cos(o.facing) };
  const { along, off } = from(way, self.position.x - o.position.x, self.position.z - o.position.z);
  const flight = (along - WAVE_LEAVES) / speed / TICK_SECONDS;
  if (along <= 0 || flight > maxTicks) return null;
  return { ticks: Math.max(0, seenTimings(ctx, o, a.direction).windUpEnd - o.motionTick - ctx.reactionTicks) + flight, low: o.crouch > 0.5, way, off, clear: arc!.width / 2 + CLEAR };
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
    const face = Math.atan2(-wave.way.x, -wave.way.z);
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
    const aside = (wave.clear - Math.abs(wave.off)) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
    if (!self.air && aside + 2 < wave.ticks) {
      const move = safeMove(ctx, state, self, blend({ x: -wave.way.x, z: -wave.way.z }, 0, wave.off > 0 ? -1 : 1));
      if (move.x !== 0 || move.z !== 0) return { ...base, move };
    }
    if (shieldOf(ctx, self)) return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
    if (!wave.low) return wave.ticks <= DUCK_FROM ? { ...base, crouch: true } : { ...base, move: ZERO };
    return own.kind === 'Idle' && !self.air && wave.ticks <= JUMP_EARLY && wave.ticks >= JUMP_LATE && chance(ctx, JUMP_RATE) ? { ...base, jump: true } : { ...base, move: ZERO };
  }
  return null;
}
