/**
 * Rage (docs/plans/rage.md): what a Player's Fighter earns by fighting and spends on the Special it has (`specialOf`: the Whirlwind, the Primed Blade). A Fighter with
 * `FighterState.rage` is metered: its Special starts only with the Special's cost in hand, and the cost is spent on the Tick the Spin begins,
 * so a hold let go early or interrupted costs nothing; the Primed Blade's (`primed.ts`) is spent by the Block that Disarms, an effect's (`effect.ts`) and a cast's (`actions/cast.ts`) as it starts. One without `rage` (every AI's) uses its Special freely.
 *
 * It fills from the Tick's own events (`rage.gains`), enemies' only. A Whirlwind's own Hits and kills give nothing, nor do a cast's. With no gain for
 * `drainAfterSeconds` it drains, a full meter in `drainSeconds`, but not while it holds the Special's cost: a Special earned is kept. With no
 * Special, or an effect running (which so never pays for its own next use), it stands still. It carries over Duels, Floors and new bodies, and a fresh Match starts it empty.
 */
import type { TuningData } from '../tuning';
import { secondsToTicks, TICK_RATE } from './constants';
import { inDuel } from './duel';
import { lastBlow, type Emit, type SimEvent } from './events';
import type { Intent } from './intent';
import { effectOn, specialOf } from './special';
import type { FighterState, RageState } from './state';

/** An empty meter. */
export const NO_RAGE: RageState = { points: 0, idle: 0 };

/** Whether `f` may start its Special (`specialOf`): it is not metered, or holds the Special's cost. (Whether it has one is the Special's own rule.) */
export function hasRageFor(f: Pick<FighterState, 'weapon' | 'sheathed' | 'rage'>, tuning: Pick<TuningData, 'weapons' | 'specials'>): boolean {
  return f.rage === undefined || f.rage.points >= (specialOf(f, tuning)?.cost ?? 0);
}

/** `f` without a meter (an AI has taken it over): its Special is free from now on. */
export function unmetered(f: FighterState): FighterState {
  if (f.rage === undefined) return f;
  const { rage: _gone, ...rest } = f;
  return rest;
}

/**
 * `fighters` at the start of a Duel or a Floor, the Players' (`players`, Fighter indices; absent: none) metered: with the Rage they had in
 * `before`, or empty for the first (`before` null). One without a meter in `before` (taken over by an AI) stays without.
 */
export function withRage(fighters: readonly FighterState[], players: readonly number[] | undefined, before: readonly FighterState[] | null): readonly FighterState[] {
  if (!players?.length) return fighters;
  return fighters.map((f, i) => {
    if (!players.includes(i)) return f;
    const had = before ? before[i]?.rage : NO_RAGE;
    return had ? { ...f, rage: { points: had.points, idle: 0 } } : f;
  });
}

/** Whether `f` is doing its Special: a Whirlwind past its Wind-up, a cast past its moment, or a hold with someone in it. */
const usingSpecial = (f: FighterState): boolean => (f.action.kind === 'Whirlwind' && f.action.phase !== 'Wind-up') || (f.action.kind === 'Cast' && f.action.phase === 'Recovery') || (f.action.kind === 'Hold' && f.action.role === 'Holder' && f.action.with !== undefined);

/** The Rage Fighter `i` earns by this Tick's `events`. `before` and `after` are the Fighters around the Tick. */
function earned(i: number, before: readonly FighterState[], after: readonly FighterState[], events: readonly SimEvent[], tuning: TuningData): number {
  const { gains } = tuning.rage;
  const team = after[i]!.team;
  const enemy = (k: number) => after[k] !== undefined && after[k]!.team !== team;
  // What it deals while its Special runs is the Special's own: it gives nothing (the Hits say so themselves, a kill does not). So is what its cast threw, or whom its hold threw, whenever it lands.
  const special = usingSpecial(before[i]!) || usingSpecial(after[i]!);
  const cast = (e: SimEvent) => e.type === 'ShockHit' || e.type === 'Slam' || (e.type === 'ChainKnockdown' && e.thrown === true) || (e.type === 'DaggerHit' && e.kind !== undefined && e.kind in tuning.projectiles);
  let sum = 0;
  const blow = (attacker: number, defender: number, damage: number, gain: number) => {
    if (damage <= 0) return;
    if (attacker === i && !special && enemy(defender)) sum += gain;
    if (defender === i && enemy(attacker)) sum += damage * gains.damageTaken;
  };
  for (const e of events) {
    switch (e.type) {
      case 'Hit':
        blow(e.attacker, e.defender, e.damage, e.whirlwind ? 0 : gains.hit);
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
 * Every metered Fighter's Rage after a fighting Tick: spent if its Spin or its cast began, its hold caught someone or its Primed Blade Disarmed, filled by the Tick's `events`, else drained. Emits `RageDenied` on
 * the Tick its Player presses for a Special it cannot pay for, and `RageReady` when a gain earns one. A fallen Fighter's stands still.
 */
export function stepRage(before: readonly FighterState[], after: readonly FighterState[], intents: readonly Intent[], events: readonly SimEvent[], tuning: TuningData, emit: Emit): FighterState[] {
  const { max, drainAfterSeconds, drainSeconds } = tuning.rage;
  // What the Deaths and blows of this Tick were, before any `RageDenied` joins them.
  const seen = events.slice();
  return after.map((f, i) => {
    const { rage } = f;
    if (!rage || !inDuel(f)) return f;
    const cost = specialOf(f, tuning)?.cost ?? null;
    const held = intents[i]?.special === true;
    if (effectOn(f, tuning)) return { ...f, rage: { points: rage.points, idle: rage.idle, ...(held ? { held: true as const } : {}) } };
    if (held && !rage.held && cost !== null && rage.points < cost) emit({ type: 'RageDenied', fighter: i });
    let { points, idle } = rage;
    if (cost !== null) {
      // What was used is the Special it had: it may have lost its Weapon by the same Tick.
      if (seen.some((e) => (e.type === 'WhirlwindPhase' && e.fighter === i && e.phase === 'Spin') || (e.type === 'CastPhase' && e.fighter === i && e.phase === 'Wind-up') || (e.type === 'Grab' && e.fighter === i) || (e.type === 'Disarmed' && e.by === i && e.primed))) points = Math.max(0, points - (specialOf(before[i]!, tuning)?.cost ?? cost));
      const gain = earned(i, before, after, seen, tuning);
      if (gain > 0) {
        const charges = Math.floor(points / cost);
        points = Math.min(max, points + gain);
        if (Math.floor(points / cost) > charges) emit({ type: 'RageReady', fighter: i, charges: Math.floor(points / cost) });
        idle = 0;
      } else {
        // Counted no further than it matters, so a meter at rest stops changing.
        idle = Math.min(idle + 1, secondsToTicks(drainAfterSeconds));
        if (idle >= secondsToTicks(drainAfterSeconds) && points < cost) points = Math.max(0, points - max / (drainSeconds * TICK_RATE));
      }
    }
    return { ...f, rage: { points, idle, ...(held ? { held: true as const } : {}) } };
  });
}
