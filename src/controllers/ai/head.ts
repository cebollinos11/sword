/**
 * Where the Head of its Weapon lands (`headBand`), for a Weapon with a shaft behind it (the Halberd, the Sledge Hammer): how near it
 * comes to its target through its own swing (`swingAt`, `headStep`), and which Directions land from where it stands (`headLands`).
 */
import * as DMath from '../../detMath';
import { type Direction, type FighterState, type SimState, type Vec2 } from '../../sim';
import { type Size, type TuningData, weaponByName } from '../../tuning';
import { type AiContext, lungeReach } from './context';
import { LUNGE_KEEP } from './constants';
import type { Sighting } from './types';
import { hazardBehind, safe } from './safety';

/** Distances (m) from its target, from `lo` to `hi`. */
export interface Band {
  readonly lo: number;
  readonly hi: number;
}

/**
 * How far (m, at the standard Size) from a standing body the Head lands, per Direction: from `lo` beyond the shaft's end (nearer, the
 * shaft lands) to `hi` beyond the tip (further, it whiffs). A Thrust's `lo` is
 * short of it: drawn back past the hip, its Head comes out from there. The arms' reach and the body's depth, so the same for every Weapon, as
 * `ai/head.test.ts` measures their swings.
 */
const HEAD_LANDS: Readonly<Record<Direction, Band>> = {
  Overhead: { lo: 0.57, hi: 0.72 },
  Left: { lo: 0.37, hi: 0.55 },
  Right: { lo: 0.42, hi: 0.6 },
  Thrust: { lo: -0.17, hi: 0.93 },
};

/** It walks in to its target through its own swing to this near (m), or `ai.retreatRange` and a little if that is further. */
const PRESS_IN = 1.0;

/** Within this far (m) of the distance it keeps it stands; HEAD_EASE beyond that its step is a full walk, nearer in proportion, so it neither shuffles nor stutters. */
const HEAD_STILL = 0.1;
const HEAD_EASE = 0.3;

/** A Direction still suits where it stands from this far (m) nearer than its Head lands (it backs out that much as it winds up)... */
const HEAD_NEARER = 0.05;
/** ...and this far beyond (it steps in). */
const HEAD_BEYOND = 0.7;

/**
 * Whether `weapon` has a shaft behind its Head, so that its distance matters: not one whose whole length is its Head (anywhere in reach will do),
 * nor one with a Spin-up, which has its own rule (`ballBand`).
 */
export function hasShaft(tuning: TuningData, weapon: string): boolean {
  const { length, head, spinUp } = weaponByName(tuning, weapon);
  return !spinUp && head < length;
}

/**
 * The distances its Weapon's Head lands from in `direction`, by the Weapon's length and Head and the Fighter's Size (its height: arms and
 * Weapon grow with it). Null for one with no shaft (`hasShaft`).
 */
export function headBand(tuning: TuningData, f: { readonly weapon: string; readonly size?: Size | undefined }, direction: Direction): Band | null {
  if (!hasShaft(tuning, f.weapon)) return null;
  const { length, head } = weaponByName(tuning, f.weapon);
  const k = f.size?.height ?? 1;
  const { lo, hi } = HEAD_LANDS[direction];
  return { lo: (length - head + lo) * k, hi: (length + hi) * k };
}

/**
 * How near (m) it comes to its target through its own swing in `direction`: PRESS_IN, or with a shaft and `headKeep`, that share of
 * the way from there to the middle of `headBand`; for a Thrust that lunges, LUNGE_KEEP inside its lunge's reach. A poor judge of it stands too near, where the shaft lands.
 */
export function swingAt(ctx: AiContext, self: FighterState, direction: Direction): number {
  const near = Math.max(PRESS_IN, ctx.tuning.ai.retreatRange + 0.1);
  const lunge = direction === 'Thrust' ? lungeReach(ctx, self) : null;
  if (lunge !== null) return Math.max(near, lunge - LUNGE_KEEP);
  const band = ctx.skill.headKeep > 0 ? headBand(ctx.tuning, self, direction) : null;
  return band ? near + ((band.lo + band.hi) / 2 - near) * ctx.skill.headKeep : near;
}

/**
 * Its step along the line to `target` (`toward`) through its own swing, to stand where its Head lands (`swingAt`), as a share of a walk: positive
 * in, negative back. From one seen backing off it reckons where that is by now. With no room behind it (`roomBehind`) it stands and
 * swings on. Null without `headKeep`, or a shaft.
 */
export function headStep(ctx: AiContext, state: SimState, self: FighterState, direction: Direction, target: Sighting, toward: Vec2): number | null {
  if (ctx.skill.headKeep <= 0 || !hasShaft(ctx.tuning, self.weapon)) return null;
  const { position: p, velocity: v } = target;
  const after = (ticks: number) => DMath.hypot(p.x + v.x * ticks - self.position.x, p.z + v.z * ticks - self.position.z);
  const off = Math.max(after(0), after(ctx.reactionTicks)) - swingAt(ctx, self, direction);
  if (Math.abs(off) <= HEAD_STILL) return 0;
  const step = Math.sign(off) * Math.min(1, (Math.abs(off) - HEAD_STILL) / HEAD_EASE);
  return step < 0 && !roomBehind(ctx, state, self, toward) ? 0 : step;
}

/** How near (m) behind it an ally keeps it from stepping back, and how far (m) off its way one still stands in it. */
const MATE_BEHIND = 1.2;
const MATE_WIDE = 0.7;

/**
 * Whether it may step straight back from its target: safe ground there (no ledge, Lava, Water or Wall), nothing deadly within a Knockdown's
 * Slide behind it (`hazardBehind`: a Kick would send it there), and no ally of its own close behind it.
 */
function roomBehind(ctx: AiContext, state: SimState, self: FighterState, toward: Vec2): boolean {
  const away = { x: -toward.x, z: -toward.z };
  if (!safe(ctx, state, self, away) || hazardBehind(ctx, state, self, away)) return false;
  return !(ctx.memory.seen[0]?.fighters ?? []).some((o) => {
    if (o.team !== self.team || o.fallen) return false;
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    const along = x * away.x + z * away.z;
    return along > 0.1 && along < MATE_BEHIND && Math.abs(x * away.z - z * away.x) < MATE_WIDE;
  });
}

/**
 * Of `options`, the Directions whose Head lands from `dist` of its target (`headBand`), a little backing out or stepping in through the
 * Wind-up allowed; when none does, the Thrust, whose Head lands nearest. `options` as they are for a Weapon with no shaft.
 */
export function headLands(ctx: AiContext, self: FighterState, options: readonly Direction[], dist: number): readonly Direction[] {
  const lands = options.filter((d) => {
    const band = headBand(ctx.tuning, self, d);
    return !band || (dist >= band.lo - HEAD_NEARER && dist <= band.hi + HEAD_BEYOND);
  });
  if (lands.length > 0) return lands;
  return options.includes('Thrust') ? ['Thrust'] : options;
}
