/**
 * The set-up the Controller tests share: a Tuning Data in which nobody dies, a Delver party's lineup, a Gauntlet Match of
 * that lineup and its Controllers, and an edit of one Fighter of a Match. Tests only; nothing in the game loads this.
 */
import { createMatch, MAX_TEAM_SIZE, type FighterState, type MatchOptions, type MatchState } from '../sim';
import type { TuningData } from '../tuning';
import type { Controller } from './controller';
import { lineupAis, type Lineup } from './lineup';

/** `tuning` with a Fighter's HP so high that nobody dies, so every run lasts its whole length. */
export const immortal = (tuning: TuningData): TuningData => ({ ...tuning, fighter: { ...tuning.fighter, maxHp: 1e9 } });

/** A Delver party: the Player (Fighter 0), an AI ally of each of `allies`' difficulties, then the Gauntlet's Team 1 slots. */
export const partyLineup = (allies: readonly string[]): Lineup => [
  { team: 0, pilot: { kind: 'Player', player: 0 } },
  ...allies.map((difficulty) => ({ team: 0, pilot: { kind: 'AI' as const, difficulty } })),
  ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'AI' as const, difficulty: 'Floor' } })),
];

/** A one-Player Gauntlet Match of `lineup` on `arena` (seed 7), with `extra` options (a seed, a Floor to start on). */
export const gauntlet = (tuning: TuningData, arena: string, lineup: Lineup, extra: Partial<MatchOptions> = {}): MatchState =>
  createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena, teams: lineup.map((s) => s.team), humans: 1, players: [0], ...extra });

/** The Controllers of a Gauntlet `lineup` (seed 7): the Player's slot is `player`. */
export const gauntletControllers = (tuning: TuningData, lineup: Lineup, player: Controller): Controller[] =>
  lineupAis(tuning, lineup, 'Gauntlet', { seed: 7 }).map((c) => c ?? player);

/** `m` with Fighter `i` replaced by `f` of it. */
export const editFighter = (m: MatchState, i: number, f: (x: FighterState) => FighterState): MatchState => ({
  ...m,
  duel: { ...m.duel, fighters: m.duel.fighters.map((x, k) => (k === i ? f(x) : x)) },
});
