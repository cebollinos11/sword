/**
 * Its own Special, whichever it has (`specialOf`): when it uses it (`beginSpecial`, `switchOn`: by `specialTable.ts`, at the difficulty's chance per Tick while
 * the moment is right), how long it rests in between (`keepRest`), and how it fights on under an effect of its own (`flurry`, `pressesOn`). A Whirlwind's hold and
 * Spin are `whirlwind.ts`'s, a caught enemy `hold.ts`'s.
 */
import * as DMath from '../../detMath';
import { castOf, castTimings, DASH_HEIGHT, effectOn, type FighterState, grabbable, hasRageFor, holdReach, holdTimings, type Intent, jumpArc, jumpIsSafe, lyingSpot, roundIn, secondsToTicks, shockReaches, type SimState, specialOf, stompMeasures, stompReaches, TICK_SECONDS, type Vec2, type Vec3, weaponless } from '../../sim';
import { atan2Angle } from '../../math';
import { type CastDash, type CastSpecial, type CastStomp, type EffectSpecial, type HoldSpecial, isGiant, projectileTuning, type SpecialTuning, spinUpChargeTicks, type WaveSpecial, weaponByName } from '../../tuning';
import type { Ally, Enemy, Sighting, TeamView } from './types';
import { DEG, SWING_IN, ZERO } from './constants';
import { type AiContext, aimedAt, chance, isThreat, random, swingReach, world } from './context';
import { leapHolds, leapRange } from './jumping';
import { bodyTurnsToLava, carryIsSafe, safeMove } from './safety';
import { clearLine, narrowLine, turnOf } from './team';
import { chooseDirection } from './attack';
import { spinMoment, primeMoment } from './whirlwind';
import { chargeOn, startCharge, waveMoment } from './wave';
import { AIM_ERROR, aimShots, FLEEING } from './throwing';
import { dashWorth, effectWorth, holdWorth, type Look, SHOTS_TO, shockWorth, shotsWorth, throwScore, USE_RATE } from './specialTable';
import { answerTo, committedFor, reaching } from './specialSeen';
import { openingLeft } from './sight';
import { landingOf } from './hold';
import { shieldBlock } from './shield';
import { liesFor } from './stomp';

/** Having pressed for a cast or a hold, it keeps the button down for at most this many Ticks, until it is free to begin it (its shield lowered, its Punch over). */
const PRESS_FOR = 24;

/** Enemies this far (m) beyond their own reach are near (`Look.near`). */
const NEAR = 0.6;

/** Closing in: this share of a walk toward each other, at least (`Look.closing`). */
const CLOSING = 0.3;

/** A shock is worth no more than what stands this far (m) inside its edge: they walk while it winds up. */
const SHOCK_INSIDE = 0.4;

/** A dash is worth no more than what is this far (m) short of its end. */
const DASH_INSIDE = 0.6;

/** Where a slam out of a Jump would fell no more than one from where it stands, it Jumps for it at this share of its chance. */
const LEAP_SHARE = 0.4;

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

/** Its rest (`SpecialTuning.aiRestSeconds`), counted from the end of its last use, or for the first one, partly over already (`startRest`). Draws nothing. */
export function keepRest(ctx: AiContext, tick: number, self: FighterState): void {
  if (!usesAny(ctx)) return;
  // Its Jump for a slam is over once it is down, or something else has become of it.
  const leap = self.air && (self.action.kind === 'Fall' || self.action.kind === 'Cast') ? ctx.memory.special?.leap : undefined;
  if (!leap && ctx.memory.special?.leap) ctx.memory.special = { rest: ctx.memory.special.rest };
  const name = using(ctx, self);
  const rest = (special: SpecialTuning | undefined | null, share: number) => tick + Math.round(share * secondsToTicks(special?.aiRestSeconds ?? 0));
  if (name !== null) ctx.memory.special = { rest: rest(ctx.tuning.specials.specials[name], 1), ...(leap && { leap }) };
  else if (!ctx.memory.special) {
    const special = specialOf(self, ctx.tuning);
    if (special) ctx.memory.special = { rest: rest(special, ctx.skill.startRest) };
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

/** How right the moment is for a shock begun at `from`, `ticks` Ticks after what it sees: by whom it would fell, each standing where it was seen, and where it will be by then, going on so. */
function shockMoment(ctx: AiContext, f: Fight, special: CastSpecial, from: Vec3, ticks: number, landed = false): number {
  const { tuning, arena } = world(ctx, f.state);
  const shock = { ...special.shock!, radius: special.shock!.radius - SHOCK_INSIDE };
  const felled = f.enemies.filter(({ o }) => {
    if (o.airborne || o.action.kind === 'Knockdown' || answerTo(ctx, o)?.spare) return false;
    const position = { x: o.position.x + o.velocity.x * ticks, z: o.position.z + o.velocity.z * ticks };
    // (One it leaps at may walk into its reach while it flies.)
    return (landed || shockReaches(shock, from, o, arena, tuning)) && shockReaches(shock, from, { position, y: o.y }, arena, tuning);
  });
  return shockWorth(felled.length, felled.some(({ o }) => busy(ctx, o, ticks - ctx.reactionTicks)));
}

/** The moment for a shock, a fan, or both. */
function castWorth(ctx: AiContext, f: Fight, special: CastSpecial): number {
  const { state, self, enemies, target, dist, toward } = f;
  if (threatened(ctx, self, enemies)) return 0;
  let worth = 0;
  if (special.shock && !self.air) {
    worth = shockMoment(ctx, f, special, { x: self.position.x, y: self.y, z: self.position.z }, ctx.reactionTicks + castTimings(ctx.tuning, self.weapon, special).releaseEnd);
  }
  if (special.shots && clearLine(ctx, state, self, target) && !answerTo(ctx, target)?.spare) {
    const facing = DMath.atan2(toward.x, toward.z);
    const half = (special.shots.spread / 2) * DEG;
    const within = enemies.filter(({ o, flat, near }) => near && flat <= SHOTS_TO && Math.abs(atan2Angle(DMath.atan2(o.position.x - self.position.x, o.position.z - self.position.z) - facing)) <= half);
    worth = Math.max(worth, shotsWorth(dist, within.length, along(target, toward) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS) >= FLEEING));
  }
  if (special.stomp && !self.air) worth = Math.max(worth, stompMoment(ctx, f, special, special.stomp));
  if (special.dash && !self.air) worth = Math.max(worth, dashMoment(ctx, f, special, special.dash));
  return worth;
}

/**
 * How right the moment is for a Stomp at its focus, standing or lying, if it gets its foot over where that will be by then and the step in is over safe ground: as for a shock, by how many others
 * stand within its shock of there.
 */
function stompMoment(ctx: AiContext, f: Fight, special: CastSpecial, stomp: CastStomp): number {
  const { state, self, enemies, target, level, toward } = f;
  const down = target.action.kind === 'Knockdown';
  if (!level || target.airborne || answerTo(ctx, target)?.spare) return 0;
  const { releaseEnd } = castTimings(ctx.tuning, self.weapon, special);
  const ticks = ctx.reactionTicks + releaseEnd;
  // (One down long enough lies there still.)
  if (down && liesFor(ctx, target) < ticks) return 0;
  const { step, reach } = stompMeasures(self, ctx.tuning, stomp);
  const { foot, shock } = stompReaches(self, stomp);
  const at = { x: target.position.x + target.velocity.x * ticks, z: target.position.z + target.velocity.z * ticks };
  const far = down ? lyingSpot(self.position, target).distance : DMath.hypot(at.x - self.position.x, at.z - self.position.z);
  if (far > step + reach + foot || !carryIsSafe(ctx, state, self, toward, Math.min(step, Math.max(0, far - reach)))) return 0;
  const beside = enemies.filter(({ o, level: near }) => o !== target && near && !o.airborne && o.action.kind !== 'Knockdown' && DMath.hypot(o.position.x - at.x, o.position.z - at.z) <= shock);
  return shockWorth(1 + beside.length, down || busy(ctx, target, releaseEnd));
}

/** Whether a dash along `dir` ends on safe ground (`carryIsSafe`). */
const dashIsSafe = (ctx: AiContext, state: SimState, self: FighterState, dir: Vec2, dash: CastDash): boolean => carryIsSafe(ctx, state, self, dir, dash.distance);

/** How right the moment is for a dash at its focus: by whom it would run through, each going on as it was seen to until it sets off, if it ends on safe ground. */
function dashMoment(ctx: AiContext, f: Fight, special: CastSpecial, dash: CastDash): number {
  const { state, self, enemies, target, dist, toward } = f;
  const reach = dash.distance + dash.reach - DASH_INSIDE;
  if (dist > reach || answerTo(ctx, target)?.spare || !clearLine(ctx, state, self, target)) return 0;
  const { windUpEnd } = castTimings(ctx.tuning, self.weapon, special);
  const ticks = ctx.reactionTicks + windUpEnd;
  const struck = enemies.filter(({ o }) => {
    if (o.action.kind === 'Knockdown' || Math.abs(o.y - self.y) >= DASH_HEIGHT || answerTo(ctx, o)?.spare) return false;
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    const far = x * toward.x + z * toward.z;
    // (It turns after its focus, so only how far off that gets counts; the others must stand on the line to it.)
    return far > 0 && far + Math.max(0, along(o, toward)) * ticks <= reach && (o === target || Math.abs(x * toward.z - z * toward.x) <= dash.halfWidth);
  });
  if (struck.length === 0 || !dashIsSafe(ctx, state, self, toward, dash)) return 0;
  return dashWorth(struck.length, struck.some(({ o }) => busy(ctx, o, windUpEnd)));
}

/** The moment for a hold on its focus: one it can catch (`grabbable`), in reach as the hands or the hook close, and nobody's blow on its way to break it. One that throws behind it looks first at what is there. */
function grabWorth(ctx: AiContext, f: Fight, special: HoldSpecial): number {
  const { state, self, enemies, mates, target: o, dist, level, toward } = f;
  if (!level || self.air || !grabbable(o) || answerTo(ctx, o)?.spare || threatened(ctx, self, enemies)) return 0;
  const { windUpEnd } = holdTimings(ctx.tuning, self.weapon, special);
  // One knocked down cannot step out of it.
  const open = o.action.kind === 'Knockdown' || busy(ctx, o, windUpEnd);
  const step = special.walk * ctx.tuning.fighter.walkSpeed * TICK_SECONDS * windUpEnd;
  const by = dist + Math.max(0, along(o, toward)) * (ctx.reactionTicks + windUpEnd) - step;
  if (by > holdReach(self, special, ctx.tuning) + special.lunge - 0.1) return 0;
  // (A giant snatches at whoever is in its reach: what it throws down gets up again next to it.)
  if (special.throwForward >= 0) return holdWorth(open || isGiant(self.size), false);
  const landing = landingOf(ctx, state, self, special, toward, 0, enemies.filter((e) => e.o !== o), mates);
  return throwScore(landing) < 0 && landing.mates > 0 ? 0 : holdWorth(open, landing.deadly);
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

/**
 * A Jump toward its focus to begin a shock in (`leaping`), so that it comes down with it: held for the shortest of its holds that fells the most from where it lands, and
 * that lands safely. Always so when standing where it is would do less (`standing`), so at one out of the shock's reach; else now and then (LEAP_SHARE). Null when it does not.
 */
function leapSlam(ctx: AiContext, f: Fight, special: CastSpecial, standing: number): Intent | null {
  const { state, self, enemies, base, toward } = f;
  const plan = ctx.memory.special!;
  if (!special.shock || self.action.kind !== 'Idle' || self.air || self.slow || self.sheathed || plan.press !== undefined || threatened(ctx, self, enemies)) return null;
  if (!enemies.some(({ near, flat }) => near && flat <= special.shock!.radius + leapRange(ctx)) || !chance(ctx, Math.min(1, ctx.skill.specialRate))) return null;
  const { tuning, arena } = world(ctx, state);
  // It begins the Tick after it leaves the ground, and is over no sooner than its Wind-up and Release are.
  const soonest = castTimings(ctx.tuning, self.weapon, special).releaseEnd + 1;
  let best: { readonly worth: number; readonly hold: number } | null = null;
  for (const hold of leapHolds(ctx)) {
    const { lands, ticks } = jumpArc(arena, tuning, { at: self.position, y: self.y, heading: toward, holdTicks: hold });
    if (!lands) continue;
    const worth = shockMoment(ctx, f, special, lands, ctx.reactionTicks + Math.max(ticks, soonest), true);
    if (worth > (best?.worth ?? 0)) best = { worth, hold };
  }
  if (!best || best.worth < standing || !chance(ctx, best.worth > standing ? best.worth : best.worth * LEAP_SHARE)) return null;
  const jump = { at: self.position, y: self.y, heading: toward, holdTicks: best.hold };
  if (!jumpIsSafe(arena, tuning, jump) || bodyTurnsToLava(ctx, state, self, jumpArc(arena, tuning, jump).path)) return null;
  ctx.memory.special = { rest: plan.rest, leap: { heading: toward, holdUntil: state.tick + best.hold } };
  ctx.memory.attackPlan = null;
  ctx.memory.feintPlan = null;
  return { ...base, move: toward, jump: true, jumpHeld: best.hold > 0 };
}

/** In the air on a Jump of `leapSlam`'s: on along its heading, pressing for the cast until it has begun. Null when it is on none. */
export function leaping(ctx: AiContext, { state, self, base }: Fight): Intent | null {
  const leap = ctx.memory.special?.leap;
  if (!leap || !self.air) return null;
  return { ...base, move: leap.heading, jumpHeld: state.tick < leap.holdUntil, ...(self.action.kind === 'Fall' && !self.specialHeld && { special: true }) };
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
    case 'cast': {
      const worth = castWorth(ctx, f, special);
      return leapSlam(ctx, f, special, worth) ?? pressFor(ctx, f, worth);
    }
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
    if (a.kind === 'Cast') return a.phase !== 'Recovery' && (castOf(a, ctx.tuning).shock ?? castOf(a, ctx.tuning).stomp ?? castOf(a, ctx.tuning).dash) !== undefined;
    if (reaching(a)) return a.phase !== 'Recovery';
    const spin = spinUpChargeTicks(weaponByName(ctx.tuning, o.weapon));
    return isThreat(a) && ((spin > 0 && (a.charge ?? 0) >= (ctx.tuning.ai.spinThreat ?? 1) * spin) || answerTo(ctx, o)?.noBlock === true || answerTo(ctx, o)?.noOpening === true);
  });
  return {
    hp: self.hp / self.maxHp,
    gap: dist - swingReach(ctx, self),
    blocks: target.action.kind === 'Block',
    shields: shieldBlock(ctx, target),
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
  if (dist > reach + SWING_IN || turnOf(ctx, state.tick, self, team, toward, dist, reach).line) return null;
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
  const leap = leaping(ctx, f);
  if (leap) return leap;
  const special = castOf(a, ctx.tuning);
  const left = castTimings(ctx.tuning, self.weapon, special).releaseEnd - self.motion.tick;
  if (special.shots) return { ...base, ...aimShots(ctx, self, target, dist, projectileTuning(ctx.tuning, special.shots.projectile), roundIn(self, ctx.tuning) ?? 0) };
  // Its dash follows its focus until it sets off, but never toward a hazard.
  if (special.dash && a.phase === 'Wind-up') return dashIsSafe(ctx, state, self, toward, special.dash) ? base : { ...base, face: self.facing };
  return left > 0 && special.shock && dist > special.shock.radius - 1 ? { ...base, move: safeMove(ctx, state, self, toward) } : base;
}
