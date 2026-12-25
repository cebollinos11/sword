/**
 * Its own Special, whichever it has (`specialOf`): when it uses it (`beginSpecial`, `switchOn`: by `specialTable.ts`, at the difficulty's chance per Tick while
 * the moment is right), how long it rests in between (`keepRest`), and how it fights on under an effect of its own (`flurry`, `pressesOn`). A Whirlwind's hold and
 * Spin are `whirlwind.ts`'s, a caught enemy `hold.ts`'s.
 */
import { castOf, castTimings, effectOn, type FighterState, hasRageFor, holdReach, holdTimings, type Intent, secondsToTicks, shockReaches, type SimState, specialOf, TICK_SECONDS, type Vec2, weaponless } from '../../sim';
import { atan2Angle } from '../../math';
import { type CastSpecial, type EffectSpecial, type HoldSpecial, projectileTuning, type SpecialTuning, spinUpChargeTicks, type WaveSpecial, weaponByName } from '../../tuning';
import type { Ally, Enemy, Sighting, TeamView } from './types';
import { DEG, SWING_IN, ZERO } from './constants';
import { type AiContext, aimedAt, chance, isThreat, random, swingReach, world } from './context';
import { safeMove } from './safety';
import { clearLine, narrowLine, turnOf } from './team';
import { chooseDirection } from './attack';
import { spinMoment, primeMoment } from './whirlwind';
import { chargeOn, startCharge, waveMoment } from './wave';
import { AIM_ERROR, aimShots, FLEEING } from './throwing';
import { effectWorth, holdWorth, type Look, SHOTS_TO, shockWorth, shotsWorth, throwScore, USE_RATE } from './specialTable';
import { answerTo, committedFor, reaching } from './specialSeen';
import { openingLeft } from './sight';
import { landingOf } from './hold';

/** It begins a Duel (or a fight it takes over) with this share of its rest still to go, so nobody opens with its Special. */
const START_REST = 0.5;

/** Having pressed for a cast or a hold, it keeps the button down for at most this many Ticks, until it is free to begin it (its shield lowered, its Punch over). */
const PRESS_FOR = 24;

/** Enemies this far (m) beyond their own reach are near (`Look.near`). */
const NEAR = 0.6;

/** Closing in: this share of a walk toward each other, at least (`Look.closing`). */
const CLOSING = 0.3;

/** A shock is worth no more than what stands this far (m) inside its edge: they walk while it winds up. */
const SHOCK_INSIDE = 0.4;

/** One free again only this many Ticks before a blow lands has hardly the time to see it and get away. */
const TOO_LATE = 14;

/** With at least this many Ticks of its own invulnerable effect left it answers no blow. */
const SHRUGS = 20;

/** What `ai.ts` works out for a Tick, as far as its own Special needs it. */
export interface Fight {
  readonly state: SimState;
  readonly fighter: number;
  readonly self: FighterState;
  readonly enemies: readonly Enemy[];
  readonly mates: readonly Ally[];
  readonly focused: Enemy;
  readonly target: Sighting;
  readonly dist: number;
  readonly level: boolean;
  readonly base: Intent;
  readonly toward: Vec2;
  readonly team: TeamView | null;
}

/** Whether its difficulty uses any Special at all: without one it keeps no rest. */
const usesAny = (ctx: AiContext): boolean => Object.values(USE_RATE).some((key) => ctx.skill[key] > 0);

/** The Special `f` is in the middle of, or has switched on, by name (a Whirlwind it may yet let go of is none). */
function using(ctx: AiContext, f: FighterState): string | null {
  const a = f.action;
  if (a.kind === 'Cast' || (a.kind === 'Hold' && a.role === 'Holder')) return a.name;
  if (a.kind === 'Whirlwind') return a.phase === 'Wind-up' ? null : (Object.values(ctx.tuning.specials.specials).find(({ kind }) => kind === 'whirlwind')?.name ?? null);
  // (A wave charging may yet be let go of too soon.)
  if (a.kind === 'Attack' && a.wave && a.phase !== 'Wind-up') return a.wave.name;
  return f.special?.name ?? null;
}

/** Its rest (`SpecialTuning.aiRestSeconds`), counted from the end of its last use, or for the first one, partly over already (START_REST). Draws nothing. */
export function keepRest(ctx: AiContext, tick: number, self: FighterState): void {
  if (!usesAny(ctx)) return;
  const name = using(ctx, self);
  const rest = (special: SpecialTuning | undefined | null, share: number) => tick + Math.round(share * secondsToTicks(special?.aiRestSeconds ?? 0));
  if (name !== null) ctx.memory.special = { rest: rest(ctx.tuning.specials.specials[name], 1) };
  else if (!ctx.memory.special) {
    const special = specialOf(self, ctx.tuning);
    if (special) ctx.memory.special = { rest: rest(special, START_REST) };
  }
}

/** The Special it could use now: rested, its button free, and paid for (one that is metered). */
function rested(ctx: AiContext, tick: number, self: FighterState): SpecialTuning | null {
  if (!ctx.memory.special || tick < ctx.memory.special.rest || self.specialHeld) return null;
  const special = specialOf(self, ctx.tuning);
  return special && hasRageFor(self, ctx.tuning) ? special : null;
}

/** Whether a blow of `enemies` is on its way that would break off what it begins: an Attack aimed at it from about its reach. */
const threatened = (ctx: AiContext, self: FighterState, enemies: readonly Enemy[]): boolean =>
  enemies.some(({ o, flat, near }) => near && isThreat(o.action) && flat <= swingReach(ctx, o) + NEAR && aimedAt(o, self));

/** Whether `o` is seen busy: in a Block, or with something it cannot break off for long enough yet that it hardly gets out of the way of what comes in `ticks` Ticks (TOO_LATE). */
function busy(ctx: AiContext, o: Sighting, ticks: number): boolean {
  const a = o.action;
  const committed = a.kind === 'Attack' ? a.phase === 'Recovery' && !answerTo(ctx, o)?.noOpening : a.kind === 'Kick' || a.kind === 'Punch' || a.kind === 'Stagger' || a.kind === 'Throw' || a.kind === 'Sheathe' || a.kind === 'Draw' || committedFor(ctx, o) !== null;
  return a.kind === 'Block' || (committed && openingLeft(ctx, o) - ctx.reactionTicks >= ticks - TOO_LATE);
}

/** How fast (m per Tick) `o` was seen to go along `dir`. */
const along = (o: Sighting, dir: Vec2): number => o.velocity.x * dir.x + o.velocity.z * dir.z;

/** The moment for a shock, a fan, or both. */
function castWorth(ctx: AiContext, f: Fight, special: CastSpecial): number {
  const { state, self, enemies, target, dist, toward } = f;
  if (threatened(ctx, self, enemies)) return 0;
  let worth = 0;
  if (special.shock && !self.air) {
    const { tuning, arena } = world(ctx, state);
    const shock = { ...special.shock, radius: special.shock.radius - SHOCK_INSIDE };
    const from = { x: self.position.x, y: self.y, z: self.position.z };
    // Where each stands by the moment, going on as it was seen to.
    const ticks = ctx.reactionTicks + castTimings(ctx.tuning, self.weapon, special).releaseEnd;
    const felled = enemies.filter(({ o }) => {
      if (o.airborne || o.action.kind === 'Knockdown' || answerTo(ctx, o)?.spare) return false;
      const position = { x: o.position.x + o.velocity.x * ticks, z: o.position.z + o.velocity.z * ticks };
      return shockReaches(shock, from, o, arena, tuning) && shockReaches(shock, from, { position, y: o.y }, arena, tuning);
    });
    worth = shockWorth(felled.length, felled.some(({ o }) => busy(ctx, o, ticks - ctx.reactionTicks)));
  }
  if (special.shots && clearLine(ctx, state, self, target) && !answerTo(ctx, target)?.spare) {
    const facing = Math.atan2(toward.x, toward.z);
    const half = (special.shots.spread / 2) * DEG;
    const within = enemies.filter(({ o, flat, near }) => near && flat <= SHOTS_TO && Math.abs(atan2Angle(Math.atan2(o.position.x - self.position.x, o.position.z - self.position.z) - facing)) <= half);
    worth = Math.max(worth, shotsWorth(dist, within.length, along(target, toward) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS) >= FLEEING));
  }
  return worth;
}

/** The moment for a hold on its focus: standing, in reach as the hands or the hook close, and nobody's blow on its way to break it. One that throws behind it looks first at what is there. */
function grabWorth(ctx: AiContext, f: Fight, special: HoldSpecial): number {
  const { state, self, enemies, mates, target: o, dist, level, toward } = f;
  const a = o.action;
  if (!level || self.air || o.airborne || a.kind === 'Knockdown' || a.kind === 'Bind' || (a.kind === 'Hold' && a.with !== undefined) || answerTo(ctx, o)?.spare || threatened(ctx, self, enemies)) return 0;
  const { windUpEnd } = holdTimings(ctx.tuning, self.weapon, special);
  const step = special.walk * ctx.tuning.fighter.walkSpeed * TICK_SECONDS * windUpEnd;
  const by = dist + Math.max(0, along(o, toward)) * (ctx.reactionTicks + windUpEnd) - step;
  if (by > holdReach(self, special, ctx.tuning) + special.lunge - 0.1) return 0;
  if (special.throwForward >= 0) return holdWorth(busy(ctx, o, windUpEnd), false);
  const landing = landingOf(ctx, state, self, special, toward, 0, enemies.filter((e) => e.o !== o), mates);
  return throwScore(landing) < 0 && landing.mates > 0 ? 0 : holdWorth(busy(ctx, o, windUpEnd), landing.deadly);
}

/** The moment for a wave at its focus, sent `left` Ticks from now. */
function waveWorthOf(ctx: AiContext, f: Fight, special: WaveSpecial, left: number): number {
  const { state, self, enemies, focused, toward } = f;
  const ticks = left + focused.flat / projectileTuning(ctx.tuning, special.projectile).speed / TICK_SECONDS;
  return threatened(ctx, self, enemies) ? 0 : waveMoment(ctx, state, self, enemies, focused, toward, special, busy(ctx, focused.o, ticks));
}

/** Presses for a cast or a hold as good as `worth` now, and keeps the button down until it begins (PRESS_FOR) while it is still worth it. */
function pressFor(ctx: AiContext, f: Fight, worth: number): Intent | null {
  const { state, self, target, base } = f;
  const plan = ctx.memory.special!;
  const pressing = plan.press !== undefined && state.tick < plan.press;
  if (worth <= 0 || (!pressing && !chance(ctx, Math.min(1, ctx.skill.specialRate * worth)))) {
    if (plan.press !== undefined) ctx.memory.special = { rest: plan.rest };
    return null;
  }
  if (!pressing) {
    ctx.memory.special = { ...plan, press: state.tick + PRESS_FOR };
    ctx.memory.aimError = ctx.skill.mistakeRate > 0 ? (random(ctx) * 2 - 1) * AIM_ERROR * ctx.skill.mistakeRate : 0;
  }
  ctx.memory.attackPlan = null;
  ctx.memory.feintPlan = null;
  return { ...base, special: true, move: self.action.kind === 'Idle' && target.moving ? safeMove(ctx, state, self, f.toward) : ZERO };
}

/** Beginning a Special that is an Action, or switching a Primed Blade on: its Intent when the moment is right and it is rested, by the kind it has. Null when not (an effect is `switchOn`'s). */
export function beginSpecial(ctx: AiContext, f: Fight): Intent | null {
  const { state, self, base } = f;
  const special = rested(ctx, state.tick, self);
  if (!special || ctx.skill[USE_RATE[special.kind]] <= 0) return null;
  switch (special.kind) {
    case 'whirlwind':
      return spinMoment(ctx, state, self, f.focused, f.enemies, f.mates, f.toward, base);
    case 'primed':
      return primeMoment(ctx, self, f.focused) ? { ...base, special: true } : null;
    case 'wave':
      if (self.sheathed || self.air || weaponless(self) || !chance(ctx, Math.min(1, ctx.skill.specialRate * waveWorthOf(ctx, f, special, secondsToTicks(special.chargeSeconds))))) return null;
      return startCharge(ctx, state.tick, self, f.focused, special, base);
    case 'cast':
      return pressFor(ctx, f, castWorth(ctx, f, special));
    case 'hold':
      return pressFor(ctx, f, grabWorth(ctx, f, special));
    case 'effect':
      return null;
  }
}

/** The fight as an effect of its own is judged by. */
function lookOf(ctx: AiContext, f: Fight): Look {
  const { self, enemies, target, dist, toward } = f;
  const walk = ctx.tuning.fighter.walkSpeed * TICK_SECONDS;
  const seen = ctx.memory.seen[ctx.memory.seen.length - 2]?.fighters[f.fighter];
  const own = seen ? (self.position.x - seen.position.x) * toward.x + (self.position.z - seen.position.z) * toward.z : 0;
  const beset = enemies.filter(({ o, flat, near }) => near && o.action.kind !== 'Knockdown' && flat <= swingReach(ctx, o) + NEAR);
  const big = beset.some(({ o }) => {
    if (!aimedAt(o, self)) return false;
    const a = o.action;
    if (a.kind === 'Cast') return a.phase !== 'Recovery' && castOf(a, ctx.tuning).shock !== undefined;
    if (reaching(a)) return a.phase !== 'Recovery';
    const spin = spinUpChargeTicks(weaponByName(ctx.tuning, o.weapon));
    return isThreat(a) && ((spin > 0 && (a.charge ?? 0) >= (ctx.tuning.ai.spinThreat ?? 1) * spin) || answerTo(ctx, o)?.noBlock === true || answerTo(ctx, o)?.noOpening === true);
  });
  return {
    hp: self.hp / self.maxHp,
    gap: dist - swingReach(ctx, self),
    blocks: target.action.kind === 'Block',
    closing: (own - along(target, toward)) / walk >= CLOSING,
    near: beset.length,
    bigBlow: big,
    spins: weaponByName(ctx.tuning, self.weapon).spinUp !== undefined,
  };
}

/** `intent` with the button pressed for an effect of its own, when the moment is right and it is rested: it needs no pause in what it does, but for a Stagger, a Knockdown, a Bind or a hold. */
export function switchOn(ctx: AiContext, f: Fight, intent: Intent): Intent {
  const { state, self, target, level } = f;
  const { kind } = self.action;
  if (ctx.skill.specialRate <= 0 || !level || kind === 'Bind' || kind === 'Hold' || kind === 'Stagger' || kind === 'Knockdown' || intent.special) return intent;
  const special = rested(ctx, state.tick, self);
  if (special?.kind !== 'effect' || weaponless(self) || (answerTo(ctx, target)?.spare && !special.invulnerable)) return intent;
  const worth = effectWorth(special, lookOf(ctx, f));
  return worth > 0 && chance(ctx, Math.min(1, ctx.skill.specialRate * worth)) ? { ...intent, special: true } : intent;
}

/** The effect it has running, which it presses its enemy under (its tactic, `ai.ts`); null: none. */
export const ownEffect = (ctx: AiContext, self: FighterState): EffectSpecial | null => (self.special === undefined ? null : effectOn(self, ctx.tuning));

/** Whether no blow needs answering just now: it is invulnerable, and for a while yet. */
export const shrugsOff = (ctx: AiContext, state: SimState, self: FighterState): boolean => ownEffect(ctx, self)?.invulnerable === true && (self.special?.until ?? 0) - state.tick > SHRUGS;

/**
 * Under an effect of its own without Recovery (`noRecovery`), its focus in reach or a step off: attack held, one swing into the next, each in a Direction
 * chosen as the last lets go. Null when it is not, or a teammate stands in the way.
 */
export function flurry(ctx: AiContext, f: Fight): Intent | null {
  const { state, self, target, dist, level, base, toward, team } = f;
  if (!ownEffect(ctx, self)?.noRecovery || ctx.skill.aggression <= 0 || !level || self.air || self.sheathed || answerTo(ctx, target)?.spare) return null;
  const a = self.action;
  if (a.kind !== 'Idle' && a.kind !== 'Attack' && a.kind !== 'Block') return null;
  const reach = swingReach(ctx, self);
  if (dist > reach + SWING_IN || turnOf(ctx, state.tick, self, team, toward, reach).line) return null;
  ctx.memory.attackPlan = null;
  ctx.memory.feintPlan = null;
  const direction = a.kind === 'Attack' && a.phase === 'Wind-up' ? a.direction : chooseDirection(ctx, self, target, dist, narrowLine(ctx, self));
  return { ...base, attack: true, direction, move: dist > reach - 0.3 ? safeMove(ctx, state, self, toward) : ZERO };
}

/** Its own wave charging (`chargeOn`). */
export function ownCharge(ctx: AiContext, f: Fight): Intent | null {
  const a = f.self.action;
  const special = a.kind === 'Attack' && a.phase === 'Wind-up' && a.wave ? ctx.tuning.specials.specials[a.wave.name] : undefined;
  return special?.kind === 'wave' ? chargeOn(ctx, f.self, f.target, f.dist, special, waveWorthOf(ctx, f, special, 0), threatened(ctx, f.self, f.enemies), f.base) : null;
}

/** Its own cast under way: it turns its shots on its focus, and walks on toward one a shock would fall short of. */
export function ownCast(ctx: AiContext, f: Fight): Intent {
  const { state, self, target, dist, base, toward } = f;
  const a = self.action;
  if (a.kind !== 'Cast') return base;
  const special = castOf(a, ctx.tuning);
  const left = castTimings(ctx.tuning, self.weapon, special).releaseEnd - self.motion.tick;
  if (special.shots) return { ...base, ...aimShots(ctx, self, target, dist, projectileTuning(ctx.tuning, special.shots.projectile), Math.max(0, left)) };
  return left > 0 && special.shock && dist > special.shock.radius - 1 ? { ...base, move: safeMove(ctx, state, self, toward) } : base;
}
