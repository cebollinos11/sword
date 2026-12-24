/**
 * Rage (docs/plans/rage.md): what a Player's Fighter earns by fighting and spends on its Weapon's Special (the Whirlwind, the Primed Blade). A Fighter with
 * `FighterState.rage` is metered: its Special starts only with the Special's cost in hand, and the cost is spent on the Tick the Spin begins,
 * so a hold let go early or interrupted costs nothing; the Primed Blade's (`primed.ts`) is spent by the Block that Disarms. One without `rage` (every AI's) uses its Special freely.
 *
 * It fills from the Tick's own events (`rage.gains`), enemies' only. A Whirlwind's own Hits and kills give nothing. With no gain for
 * `drainAfterSeconds` it drains, a full meter in `drainSeconds`, but not while it holds the Special's cost: a Special earned is kept. With a
 * Weapon that has no Special it stands still. It carries over Duels, Floors and new bodies, and a fresh Match starts it empty.
 */
import type { TuningData } from '../tuning';
import { weaponByName } from '../tuning';
import { secondsToTicks, TICK_RATE } from './constants';
import { inDuel } from './duel';
import { killerOf, type Emit, type SimEvent } from './events';
import type { Intent } from './intent';
import type { FighterState, RageState } from './state';

/** An empty meter. */
export const NO_RAGE: RageState = { points: 0, idle: 0 };

/** What `f`'s Weapon's Special costs, or null when the Weapon has none. */
export function specialCost(f: Pick<FighterState, 'weapon'>, tuning: Pick<TuningData, 'weapons' | 'rage'>): number | null {
  const { special } = weaponByName(tuning, f.weapon);
  return special ? tuning.rage.costs[special] : null;
}

/** Whether `f` may start its Weapon's Special: it is not metered, or holds the Special's cost. (Whether the Weapon has one is the Special's own rule.) */
export function hasRageFor(f: Pick<FighterState, 'weapon' | 'rage'>, tuning: Pick<TuningData, 'weapons' | 'rage'>): boolean {
  return f.rage === undefined || f.rage.points >= (specialCost(f, tuning) ?? 0);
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

const spinning = (f: FighterState): boolean => f.action.kind === 'Whirlwind' && f.action.phase !== 'Wind-up';

/** The Rage Fighter `i` earns by this Tick's `events`. `before` and `after` are the Fighters around the Tick. */
function earned(i: number, before: readonly FighterState[], after: readonly FighterState[], events: readonly SimEvent[], tuning: TuningData): number {
  const { gains } = tuning.rage;
  const team = after[i]!.team;
  const enemy = (k: number) => after[k] !== undefined && after[k]!.team !== team;
  // What it deals while its Whirlwind runs is the Special's own: it gives nothing (the Hits say so themselves, a kill does not).
  const special = spinning(before[i]!) || spinning(after[i]!);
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
        blow(e.thrower, e.defender, e.damage, gains.light);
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
      case 'Death':
        if (!special && enemy(e.fighter) && killerOf(events, e.fighter) === i) sum += gains.kill;
        break;
    }
  }
  return sum;
}

/**
 * Every metered Fighter's Rage after a fighting Tick: spent if its Spin began or its Primed Blade Disarmed, filled by the Tick's `events`, else drained. Emits `RageDenied` on
 * the Tick its Player presses for a Special it cannot pay for, and `RageReady` when a gain earns one. A fallen Fighter's stands still.
 */
export function stepRage(before: readonly FighterState[], after: readonly FighterState[], intents: readonly Intent[], events: readonly SimEvent[], tuning: TuningData, emit: Emit): FighterState[] {
  const { max, drainAfterSeconds, drainSeconds } = tuning.rage;
  // What the Deaths and blows of this Tick were, before any `RageDenied` joins them.
  const seen = events.slice();
  return after.map((f, i) => {
    const { rage } = f;
    if (!rage || !inDuel(f)) return f;
    const cost = specialCost(f, tuning);
    const held = intents[i]?.whirlwind === true;
    if (held && !rage.held && cost !== null && rage.points < cost) emit({ type: 'RageDenied', fighter: i });
    let { points, idle } = rage;
    if (cost !== null) {
      if (seen.some((e) => (e.type === 'WhirlwindPhase' && e.fighter === i && e.phase === 'Spin') || (e.type === 'Disarmed' && e.by === i && e.primed))) points = Math.max(0, points - cost);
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
