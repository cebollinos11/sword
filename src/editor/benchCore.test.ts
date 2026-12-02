import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { benchFighters, meleeMatch } from './benchCore';

const tuning = loadTuningData();

describe('Big Battle bench (smoke: the measurements run, at tiny sizes)', () => {
  it('builds an n-Fighter melee past MAX_TEAM_SIZE without touching the Simulation', () => {
    const { match, ais } = meleeMatch(tuning, 12);
    expect(match.duel.fighters).toHaveLength(12);
    expect(match.config.teams.filter((t) => t === 0)).toHaveLength(6);
    expect(ais).toHaveLength(12);
  });

  it('times Ticks and 15-Tick Rollbacks, which re-simulate to the same hash', () => {
    const r = benchFighters(tuning, 8, 40, 10);
    expect(r.tick.samples).toBe(40);
    expect(r.rollback.samples).toBeGreaterThan(0);
    expect(r.deterministic).toBe(true);
  });
});
