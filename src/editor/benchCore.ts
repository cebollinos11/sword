/**
 * The Big Battle bench's measurements (docs/plans/big-battle.md, Stage 0), with no DOM and no three.js, so they also
 * run under Node (benchCore.test.ts smoke-tests them at tiny sizes). The page (bench.ts) runs them at full size.
 *
 * - Fighters: N full Fighters, each driven by a Beginner AI Controller, in a melee on the Editor's flat Arena,
 *   stepped through `stepMatch`. `MAX_TEAM_SIZE` (4 a side) is only checked by `createMatch`, so the bench builds
 *   a 1 v 1 Match and swaps in an N-Fighter Duel and config (nothing in sim/ changes). Each Tick is also measured
 *   as the Rollback session runs it (a snapshot and every AI's `save()` after it), and every few Ticks a 15-Tick
 *   Rollback is timed: restore, `load()`, then 15 Ticks re-simulated with their snapshots and saves.
 *
 * Timing reads `performance.now()`: the bench measures the Simulation, it is not part of it.
 */
import { createInitialState, createMatch, hashValue, restore, snapshot, stepMatch, type Intent, type MatchState, type Placement, type Snapshot } from '../sim';
import { DEFAULT_STYLE, type TuningData } from '../tuning';
import { createAiController, type Controller } from '../controllers';

/** The plan's Rollback window (net/session.ts ROLLBACK_WINDOW), re-simulated in full by each timed Rollback. */
export const BENCH_ROLLBACK_TICKS = 15;

export interface Stats {
  readonly mean: number;
  readonly p99: number;
  readonly max: number;
  readonly samples: number;
}

/** Mean, 99th percentile and max of a set of millisecond samples. */
export function stats(samples: readonly number[]): Stats {
  if (samples.length === 0) return { mean: 0, p99: 0, max: 0, samples: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  return { mean, p99: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))]!, max: sorted[sorted.length - 1]!, samples: sorted.length };
}

/** Two Teams of n/2 in ranks of five, 1.2 m apart, the front ranks 3 m apart across the Arena centre, facing each other. */
export function meleePlacements(n: number): { placements: Placement[]; teams: number[] } {
  const placements: Placement[] = [];
  const teams: number[] = [];
  const perTeam = [Math.ceil(n / 2), Math.floor(n / 2)];
  for (const team of [0, 1]) {
    for (let k = 0; k < perTeam[team]!; k++) {
      const rank = Math.floor(k / 5);
      const file = k % 5;
      const side = team === 0 ? -1 : 1;
      placements.push({ position: { x: (file - 2) * 1.2, z: side * (1.5 + rank * 1.2) }, facing: team === 0 ? 0 : Math.PI });
      teams.push(team);
    }
  }
  return { placements, teams };
}

/** A Match of one Duel between n Fighters (bypassing MAX_TEAM_SIZE by building the Duel directly) and its n Beginner AIs. */
export function meleeMatch(tuning: TuningData, n: number, seed = 1): { match: MatchState; ais: Controller[] } {
  const { placements, teams } = meleePlacements(n);
  const base = createMatch(tuning, { bestOf: 99, seed, arena: tuning.arena.editor });
  const weapons = teams.map(() => base.config.weapons[0]!);
  const duel = createInitialState(tuning, seed, placements, weapons, teams, tuning.arena.editor);
  const match: MatchState = { ...base, config: { ...base.config, teams, weapons }, duel };
  const ais = teams.map(() => createAiController(tuning, 'Beginner', DEFAULT_STYLE));
  return { match, ais };
}

export interface FighterBench {
  readonly n: number;
  /** Intents + `stepMatch`, per Tick. */
  readonly tick: Stats;
  /** The AI Controllers' share of `tick`: every Fighter's `intent()`. */
  readonly ai: Stats;
  /** A Tick as the Rollback session runs it: Intents + `stepMatch` + a snapshot + every AI's `save()`. */
  readonly onlineTick: Stats;
  /** One 15-Tick Rollback: restore + `load()` + 15 online Ticks. */
  readonly rollback: Stats;
  /** `hashValue` of the whole MatchState (the host's periodic checksum). */
  readonly hash: Stats;
  /** Fighters still standing at the end (a melee thins out, which makes later Ticks cheaper). */
  readonly alive: number;
  /** Every timed Rollback re-simulated to the hash it had the first time. */
  readonly deterministic: boolean;
}

/** Run an n-Fighter melee for `ticks` Ticks, timing every Tick, and a 15-Tick Rollback every `rollbackEvery` Ticks. */
export function benchFighters(tuning: TuningData, n: number, ticks: number, rollbackEvery = 10, now: () => number = () => performance.now()): FighterBench {
  let { match, ais } = meleeMatch(tuning, n);
  const tickMs: number[] = [];
  const aiMs: number[] = [];
  const onlineMs: number[] = [];
  const rollbackMs: number[] = [];
  const hashMs: number[] = [];
  /** The last ROLLBACK_TICKS + 1 states' snapshots and AI memories, by Tick. */
  const history = new Map<number, { snap: Snapshot<MatchState>; memory: unknown[] }>();
  const intentsOf = (m: MatchState): Intent[] => ais.map((c, i) => c.intent(m.duel, i));
  const save = () => ais.map((c) => c.save?.());
  history.set(match.tick, { snap: snapshot(match), memory: save() });
  let deterministic = true;

  for (let k = 0; k < ticks; k++) {
    let t0 = now();
    const intents = intentsOf(match);
    aiMs.push(now() - t0);
    const next = stepMatch(match, intents, tuning);
    const t1 = now();
    const snap = snapshot(next);
    const memory = save();
    const t2 = now();
    tickMs.push(t1 - t0);
    onlineMs.push(t2 - t0);
    match = next;
    history.set(match.tick, { snap, memory });
    history.delete(match.tick - BENCH_ROLLBACK_TICKS - 1);

    if (k % rollbackEvery === 0) {
      t0 = now();
      const h = hashValue(match);
      hashMs.push(now() - t0);
      const from = history.get(match.tick - BENCH_ROLLBACK_TICKS);
      if (from) {
        t0 = now();
        let m = restore(from.snap);
        ais.forEach((c, i) => c.load?.(from.memory[i]));
        for (let r = 0; r < BENCH_ROLLBACK_TICKS; r++) {
          m = stepMatch(m, intentsOf(m), tuning);
          snapshot(m);
          save();
        }
        rollbackMs.push(now() - t0);
        if (hashValue(m) !== h) deterministic = false;
      }
    }
  }
  const alive = match.duel.fighters.filter((f) => !f.death).length;
  return { n, tick: stats(tickMs), ai: stats(aiMs), onlineTick: stats(onlineMs), rollback: stats(rollbackMs), hash: stats(hashMs), alive, deterministic };
}
