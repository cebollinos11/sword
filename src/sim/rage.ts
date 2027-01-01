/**
 * Rage (docs/plans/rage.md): what a Player's Fighter earns by fighting and spends on the Special it has (`specialOf`: the Whirlwind, the Primed Blade). A Fighter with
 * `FighterState.rage` is metered: its Special starts only with the Special's cost in hand, and the cost is spent on the Tick the Spin begins,
 * so a hold let go early or interrupted costs nothing; the Primed Blade's (`primed.ts`) is spent by the Block that Disarms, a wave's (`wave.ts`) as it leaves its charged swing, an effect's (`effect.ts`) as it starts.
 * A cast (`actions/cast.ts`) and a hold (`hold.ts`) take a part as they start and the rest as they come off (`startCostOf`), kept if they do not. One without `rage` (every AI's) uses its Special freely.
 *
 * It fills from the Tick's own events (`rage.gains`), enemies' only, times its `rageGain` Mod (the Wreath of Wrath). A Whirlwind's own Hits and kills give nothing, nor do a cast's or a wave's. It never
 * drains. With no Special, or an effect running (which so never pays for its own next use), it stands still. It carries over Duels and new bodies whole, and
 * over Delver Floors cut to `rage.floorKeeps` of it; a fresh Match starts it empty.
 */
import { slamsDown, type SpecialTuning, type TuningData } from '../tuning';
import { inDuel } from './duel';
import { lastBlow, type Emit, type SimEvent } from './events';
import type { Intent } from './intent';
import { rageGainOf } from './mods';
import { effectOn, specialOf } from './special';
import type { FighterState, RageState } from './state';

/** An empty meter. */
export const NO_RAGE: RageState = { points: 0 };

/** Whether `f` may start its Special (`specialOf`): it is not metered, or holds the Special's cost. (Whether it has one is the Special's own rule.) */
export function hasRageFor(f: Pick<FighterState, 'weapon' | 'weaponSpecial' | 'sheathed' | 'rage'>, tuning: Pick<TuningData, 'weapons' | 'specials'>): boolean {
  return f.rage === undefined || f.rage.points >= (specialOf(f, tuning)?.cost ?? 0);
}

/** What of its `cost` a Special takes as its Action starts, its `startCost`: without one, a cast all of it, any other nothing. The rest it takes as it comes off (`paid`). */
export const startCostOf = (special: SpecialTuning): number => (special.kind === 'cast' ? (special.startCost ?? special.cost) : special.kind === 'hold' ? (special.startCost ?? 0) : 0);

/** Whether the Special `name` is a cast with a dash. */
function dashes(name: string, tuning: Pick<TuningData, 'specials'>): boolean {
  const special = tuning.specials.specials[name];
  return special?.kind === 'cast' && special.dash !== undefined;
}

/** The cast or hold `f` has begun that has not come off yet (its moment, its catch), or missed: what it was started as, whatever `f` has now. Null when none. */
function pending(f: Pick<FighterState, 'action'>, tuning: Pick<TuningData, 'specials'>): SpecialTuning | null {
  const a = f.action;
  // (A dash comes off as it sets off, its Release.)
  const under = (a.kind === 'Cast' && a.phase !== 'Recovery' && !(a.phase === 'Release' && dashes(a.name, tuning))) || (a.kind === 'Hold' && a.role === 'Holder' && a.with === undefined && (a.phase === 'Wind-up' || a.phase === 'Release'));
  return under ? (tuning.specials.specials[a.name] ?? null) : null;
}

/** The Rage in `f`'s meter that is spoken for: the rest of the cost of a Special under way, taken if it comes off. */
export function owedRage(f: Pick<FighterState, 'action'>, tuning: Pick<TuningData, 'specials'>): number {
  const special = pending(f, tuning);
  return special ? special.cost - startCostOf(special) : 0;
}

/** The Rage Fighter `i`, `before` as the Tick began, pays for its Special by this Tick's `events`. */
function paid(before: FighterState, i: number, events: readonly SimEvent[], tuning: TuningData): number {
  // The Special it had: it may have lost its Weapon by the same Tick.
  const had = specialOf(before, tuning);
  const begun = pending(before, tuning);
  const shook = events.some((e) => e.type === 'Shockwave' && e.fighter === i);
  let sum = 0;
  for (const e of events) {
    if (had && ((e.type === 'WhirlwindPhase' && e.fighter === i && e.phase === 'Spin') || (e.type === 'Disarmed' && e.by === i && e.primed) || (e.type === 'WaveSent' && e.fighter === i))) sum += had.cost;
    else if (had && (e.type === 'CastPhase' || e.type === 'HoldPhase') && e.fighter === i && e.phase === 'Wind-up') sum += startCostOf(had);
    // A cast comes off at its moment, felling someone or not (a shock that never ran, off a ledge, did not); a hold as it catches someone.
    else if (begun && ((e.type === 'CastPhase' && e.fighter === i && e.phase === (dashes(e.name, tuning) ? 'Release' : 'Recovery') && (begun.kind !== 'cast' || !slamsDown(begun) || shook)) || (e.type === 'Grab' && e.fighter === i))) sum += begun.cost - startCostOf(begun);
  }
  return sum;
}

/** `f` without a meter (an AI has taken it over): its Special is free from now on. */
export function unmetered(f: FighterState): FighterState {
  if (f.rage === undefined) return f;
  const { rage: _gone, ...rest } = f;
  return rest;
}

/**
 * `fighters` at the start of a Duel or a Floor, the Players' (`players`, Fighter indices; absent: none) metered: with `keeps` (a share) of the Rage they had in
 * `before`, or empty for the first (`before` null). One without a meter in `before` (taken over by an AI) stays without.
 */
export function withRage(fighters: readonly FighterState[], players: readonly number[] | undefined, before: readonly FighterState[] | null, keeps = 1): readonly FighterState[] {
  if (!players?.length) return fighters;
  return fighters.map((f, i) => {
    if (!players.includes(i)) return f;
    const had = before ? before[i]?.rage : NO_RAGE;
    return had ? { ...f, rage: { points: had.points * keeps } } : f;
  });
}

/** Whether `f` is doing its Special: a Whirlwind past its Wind-up, the swing that sent a wave, a cast past its moment, or a hold with someone in it. */
const usingSpecial = (f: FighterState, tuning: Pick<TuningData, 'specials'>): boolean => (f.action.kind === 'Whirlwind' && f.action.phase !== 'Wind-up') || (f.action.kind === 'Attack' && f.action.wave !== undefined && f.action.phase !== 'Wind-up') || (f.action.kind === 'Cast' && (f.action.phase === 'Recovery' || (f.action.phase === 'Release' && dashes(f.action.name, tuning)))) || (f.action.kind === 'Hold' && f.action.role === 'Holder' && f.action.with !== undefined);

/** The Rage Fighter `i` earns by this Tick's `events`. `before` and `after` are the Fighters around the Tick. */
function earned(i: number, before: readonly FighterState[], after: readonly FighterState[], events: readonly SimEvent[], tuning: TuningData): number {
  const { gains } = tuning.rage;
  const team = after[i]!.team;
  const enemy = (k: number) => after[k] !== undefined && after[k]!.team !== team;
  // What it deals while its Special runs is the Special's own: it gives nothing (the Hits say so themselves, a kill does not). So is what its cast or its swing sent flying, or whom its hold threw, whenever it lands.
  const special = usingSpecial(before[i]!, tuning) || usingSpecial(after[i]!, tuning);
  const cast = (e: SimEvent) => e.type === 'ShockHit' || e.type === 'Slam' || ((e.type === 'ChainKnockdown' || e.type === 'WallSlam') && e.thrown === true) || (e.type === 'DaggerHit' && e.kind !== undefined && e.kind in tuning.projectiles);
  let sum = 0;
  const blow = (attacker: number, defender: number, damage: number, gain: number) => {
    if (damage <= 0) return;
    if (attacker === i && !special && enemy(defender)) sum += gain;
    if (defender === i && enemy(attacker)) sum += damage * gains.damageTaken;
  };
  for (const e of events) {
    switch (e.type) {
      case 'Hit':
        blow(e.attacker, e.defender, e.damage, e.whirlwind || e.dash ? 0 : gains.hit);
        break;
      case 'KickLanded':
      case 'PunchLanded':
        blow(e.attacker, e.defender, e.damage, gains.light);
        break;
      case 'DaggerHit':
        blow(e.thrower, e.defender, e.damage, cast(e) ? 0 : gains.light);
        break;
      case 'ShockHit':
      case 'Slam':
      case 'WallSlam':
        blow(e.attacker, e.defender, e.damage, 0);
        break;
      case 'ChainKnockdown':
        blow(e.source, e.fighter, e.damage, 0);
        break;
      case 'Block':
        if (e.defender === i && !e.broken && enemy(e.attacker)) sum += gains.block;
        break;
      case 'DaggerBlocked':
        if (e.defender === i && enemy(e.thrower)) sum += gains.block;
        break;
      case 'Chamber':
        if (e.chamberer === i && enemy(e.attacker)) sum += gains.chamber;
        break;
      case 'Death': {
        const last = lastBlow(events, e.fighter);
        if (!special && enemy(e.fighter) && last?.by === i && !cast(last.blow)) sum += gains.kill;
        break;
      }
    }
  }
  return sum;
}

/**
 * Every metered Fighter's Rage after a fighting Tick: spent on its Special (`paid`) and filled by the Tick's `events`. Emits `RageDenied` on
 * the Tick its Player presses for a Special it cannot pay for, and `RageReady` when it can pay for one more, past what is owed. A fallen Fighter's stands still, but for what it did as it fell.
 */
export function stepRage(before: readonly FighterState[], after: readonly FighterState[], intents: readonly Intent[], events: readonly SimEvent[], tuning: TuningData, emit: Emit): FighterState[] {
  const { max } = tuning.rage;
  // What the Deaths and blows of this Tick were, before any `RageDenied` joins them.
  const seen = events.slice();
  return after.map((f, i) => {
    if (!f.rage) return f;
    const spent = paid(before[i]!, i, seen, tuning);
    const rage = spent > 0 ? { ...f.rage, points: Math.max(0, f.rage.points - spent) } : f.rage;
    if (!inDuel(f)) return spent > 0 ? { ...f, rage } : f;
    const cost = specialOf(f, tuning)?.cost ?? null;
    const held = intents[i]?.special === true;
    if (effectOn(f, tuning)) return { ...f, rage: { points: rage.points, ...(held ? { held: true as const } : {}) } };
    if (held && !rage.held && cost !== null && f.rage.points < cost) emit({ type: 'RageDenied', fighter: i });
    let { points } = rage;
    if (cost !== null) {
      const owed = owedRage(f, tuning);
      // How many times over it could pay before this Tick's gains: one broken off gives back what it owed, and may so earn a charge too.
      const could = Math.floor(Math.max(0, points - (spent > 0 ? owed : owedRage(before[i]!, tuning))) / cost);
      const gain = earned(i, before, after, seen, tuning) * rageGainOf(f);
      points = Math.min(max, points + gain);
      const charges = Math.floor(Math.max(0, points - owed) / cost);
      if (charges > could) emit({ type: 'RageReady', fighter: i, charges });
    }
    return { ...f, rage: { points, ...(held ? { held: true as const } : {}) } };
  });
}
