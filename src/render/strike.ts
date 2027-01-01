/**
 * How a blow reads on the struck Fighter's body: a hot flash over its whole body (a Hit) and a shudder of its drawn model along the
 * blow while Hit-stop holds it frozen (a Hit, a dagger's Hit, a Block, a Block Break), or as a Kick lands, which freezes no one. A blow that would have knocked it down but did not (Buckler Rim's
 * `KnockdownResisted`) flashes gold instead of white, and brighter, so its holder sees the Relic work. One that ducked a Special (`Ducked`) flashes mint. Like the other impact effects it lives outside the Simulation and
 * only listens to its events (ADR 0001): it never moves a Fighter, only where its model is drawn. Timed in Ticks from the blow, so a
 * replay or a rollback draws it the same; only the shudder's wobble runs on wall time, so it moves while the Fighter is frozen.
 */
import type { SimEvent, Vec3 } from '../sim';
import type { HitStopTuning } from '../tuning';

/** One blow on a Fighter: the Duel Tick it landed on, how long it froze the Fighter, and how it should read. */
interface Strike {
  readonly tick: number;
  readonly freeze: number;
  /** Peak body flash, 0..1+ (0: none, as for a Block). */
  readonly flash: number;
  /** The flash is gold, not white: a Knockdown resisted. */
  readonly gold?: boolean;
  /** Armour's Poise soaked it (a `Poise` event, not broken): its flash is drawn steel-blue, not white-hot. */
  readonly soaked?: boolean;
  /** It ducked a Special (`Ducked`), and nothing struck it: its flash is drawn mint. */
  readonly ducked?: boolean;
  /** Peak shudder, metres. */
  readonly shudder: number;
  /** Unit horizontal direction the blow travelled (the shudder's axis). */
  readonly x: number;
  readonly z: number;
}

/** The struck body's look this frame: how hot its flash is (0: none) and how far its model is drawn off its place. */
export interface StrikeLook {
  readonly flash: number;
  /** The flash is gold (a Knockdown resisted), not white. */
  readonly gold: boolean;
  /** The blow was soaked by Poise: the flash is drawn in the soak colour. */
  readonly soaked?: boolean;
  /** It ducked a Special: the flash is drawn mint. */
  readonly ducked?: boolean;
  readonly offset: Vec3;
}

export const NO_STRIKE: StrikeLook = Object.freeze({ flash: 0, gold: false, offset: Object.freeze({ x: 0, y: 0, z: 0 }) });

/** Body flash at the peak of a Hit, and of a Heavy Blow (or a Block Break). */
const HIT_FLASH = 0.3;
const HEAVY_FLASH = 0.5;
/** Body flash at the peak of a resisted Knockdown (gold): brighter than any blow's, so it reads. */
const RESISTED_FLASH = 0.8;
/** Body flash of one that ducked a Special (mint), and the Ticks it lasts: about a third of a second, longer than a blow's, as nothing freezes to show it. */
const DUCKED_FLASH = 0.7;
const DUCKED_TICKS = 20;
/** Shudder (m) at its start, for a Hit, a Heavy Blow (or a Block Break) and a Block. */
const HIT_SHUDDER = 0.035;
const HEAVY_SHUDDER = 0.06;
const BLOCK_SHUDDER = 0.02;
/** A Kick that wounds: a Knockdown's flash and shudder as strong as a Hit's or more, a Shove's faint. It has no Hit-stop, so it is drawn as if frozen this long (Ticks). */
const KICK_FLASH = 0.35;
const SHOVE_FLASH = 0.12;
const SHOVE_SHUDDER = 0.015;
const KICK_RINGS = 8;
/** A Punch's flash: between a Shove's and a Hit's. */
const PUNCH_FLASH = 0.2;
/** Ticks the flash holds at its peak before it fades. */
const FLASH_HOLD = 2;
/** The flash fades out over the rest of the freeze, but over no fewer Ticks than this (a short freeze). */
const FLASH_MIN_FADE = 4;
/** Ticks the shudder rings on after the freeze ends. */
const SHUDDER_TAIL = 3;
/** How fast the shudder rattles back and forth (Hz). */
const SHUDDER_HZ = 28;
/** Freeze (Ticks) a blow is drawn with when the Tuning Data has no Hit-stop. */
const NO_FREEZE = 0;

/** The way a Kick by `attacker` drives `defender`: a unit direction along the floor. */
export type KickPush = (attacker: number, defender: number) => { readonly x: number; readonly z: number };

/** The strike each Tick's events leave on each struck Fighter (indexed by Fighter). `push`: a Kick's direction (none: it rattles like a Block). Pure, so it is tested headlessly. */
export function strikesOf(tick: number, events: readonly SimEvent[], stop: HitStopTuning | undefined, push?: KickPush): Map<number, Strike> {
  const out = new Map<number, Strike>();
  for (const e of events) {
    if (e.type === 'Hit') {
      if (e.damage <= 0) continue;
      const heavy = e.heavy;
      const dir = flat(e.travel);
      out.set(e.defender, { tick, freeze: (heavy ? stop?.heavy : stop?.hit) ?? NO_FREEZE, flash: heavy ? HEAVY_FLASH : HIT_FLASH, shudder: heavy ? HEAVY_SHUDDER : HIT_SHUDDER, ...dir });
    } else if (e.type === 'DaggerHit') {
      if (e.damage <= 0) continue;
      out.set(e.defender, { tick, freeze: stop?.hit ?? NO_FREEZE, flash: HIT_FLASH, shudder: HIT_SHUDDER, ...flat(e.travel) });
    } else if (e.type === 'Block') {
      const broken = e.broken === true;
      if (out.has(e.defender)) continue;
      out.set(e.defender, { tick, freeze: (broken ? stop?.heavy : stop?.block) ?? NO_FREEZE, flash: broken ? HEAVY_FLASH * 0.6 : 0, shudder: broken || e.heavy ? HEAVY_SHUDDER : BLOCK_SHUDDER, x: 0, z: 0 });
    } else if (e.type === 'PunchLanded') {
      // The struck Fighter fights on, so this is its whole flinch: a light flash and a shudder along the blow. A blade's on the same Tick wins.
      if (e.damage <= 0 || out.has(e.defender)) continue;
      out.set(e.defender, { tick, freeze: KICK_RINGS, flash: PUNCH_FLASH, shudder: HIT_SHUDDER, ...(push?.(e.attacker, e.defender) ?? { x: 0, z: 0 }) });
    } else if (e.type === 'KickLanded') {
      // A blade's blow on the same Tick keeps its own, stronger strike.
      if (e.damage <= 0 || out.has(e.defender)) continue;
      const shove = e.outcome === 'Shove';
      const { x, z } = push?.(e.attacker, e.defender) ?? { x: 0, z: 0 };
      out.set(e.defender, { tick, freeze: KICK_RINGS, flash: shove ? SHOVE_FLASH : KICK_FLASH, shudder: shove ? SHOVE_SHUDDER : HEAVY_SHUDDER, x, z });
    } else if (e.type === 'ShockHit' || e.type === 'Slam' || e.type === 'WallSlam') {
      // The ground heaves under it, or it comes down on it: a blade's blow on the same Tick keeps its own strike.
      if (e.damage <= 0 || out.has(e.defender)) continue;
      out.set(e.defender, { tick, freeze: (e.type === 'Slam' ? stop?.heavy : stop?.hit) ?? NO_FREEZE, flash: KICK_FLASH, shudder: HEAVY_SHUDDER, ...(push?.(e.attacker, e.defender) ?? { x: 0, z: 0 }) });
    } else if (e.type === 'KnockdownResisted') {
      // It follows its blow's event: the blow's strike turns gold. A blow that left none (a teammate's Kick, a Chain, a Throwable) gets one of its own.
      const blow = out.get(e.fighter);
      out.set(e.fighter, blow ? { ...blow, flash: RESISTED_FLASH, gold: true } : { tick, freeze: stop?.hit ?? NO_FREEZE, flash: RESISTED_FLASH, gold: true, shudder: HIT_SHUDDER, x: 0, z: 0 });
    } else if (e.type === 'Ducked') {
      // Any blow on the same Tick keeps its own strike.
      if (!out.has(e.fighter)) out.set(e.fighter, { tick, freeze: DUCKED_TICKS, flash: DUCKED_FLASH, ducked: true, shudder: 0, x: 0, z: 0 });
    } else if (e.type === 'Poise' && !e.broken) {
      // Armour soaked the Hit just before it (`Hit` or `DaggerHit` comes first): the same strike, flashed in the soak colour.
      const s = out.get(e.fighter);
      if (s) out.set(e.fighter, { ...s, soaked: true });
    }
  }
  return out;
}

/** A travel direction flattened onto the floor and normalised (none: shudder sideways in x). */
function flat(travel: Vec3 | undefined): { x: number; z: number } {
  const len = travel ? Math.hypot(travel.x, travel.z) : 0;
  return len < 1e-6 ? { x: 1, z: 0 } : { x: travel!.x / len, z: travel!.z / len };
}

/** The look a strike gives its body at Duel Tick `tick` (fractional, between Ticks) and wall time `seconds`. */
export function strikeLook(s: Strike, tick: number, seconds: number): StrikeLook {
  const age = tick - s.tick;
  if (age < 0) return NO_STRIKE;
  const fade = Math.max(FLASH_MIN_FADE, s.freeze - FLASH_HOLD);
  const flash = s.flash * (age <= FLASH_HOLD ? 1 : Math.max(0, 1 - (age - FLASH_HOLD) / fade));
  const span = s.freeze + SHUDDER_TAIL;
  const ring = age < span ? s.shudder * (1 - age / span) : 0;
  const w = ring * Math.sin(seconds * SHUDDER_HZ * 2 * Math.PI);
  // A Block has no blow direction of its own: it rattles sideways and up a little instead.
  const blocky = s.x === 0 && s.z === 0;
  const offset = { x: blocky ? w : s.x * w, y: blocky ? w * 0.3 : 0, z: blocky ? 0 : s.z * w };
  return flash <= 0 && ring <= 0 ? NO_STRIKE : { flash, gold: s.gold === true, offset, ...(s.soaked && { soaked: true }), ...(s.ducked && { ducked: true }) };
}

/**
 * The latest strike on each Fighter. `onTick` after each step (ImpactEffects calls it, once per Tick), `seek` when the loop jumps,
 * and `lookOf` for each Fighter drawn.
 */
export class Strikes {
  private readonly last = new Map<number, Strike>();

  onTick(tick: number, events: readonly SimEvent[], stop: HitStopTuning | undefined, push?: KickPush): void {
    for (const [i, s] of strikesOf(tick, events, stop, push)) this.last.set(i, s);
  }

  seek(): void {
    this.last.clear();
  }

  lookOf(fighter: number, tick: number, seconds: number): StrikeLook {
    const s = this.last.get(fighter);
    return s ? strikeLook(s, tick, seconds) : NO_STRIKE;
  }
}
