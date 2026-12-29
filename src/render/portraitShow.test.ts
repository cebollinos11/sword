import { describe, expect, it } from 'vitest';
import { createMatch, DIRECTIONS, IDLE_INTENT, stepMatch, TICK_SECONDS } from '../sim';
import { loadTuningData } from '../tuning';
import { SHOW_SECONDS, showIntent } from './portraitShow';

const tuning = loadTuningData();

describe("the portrait's show", () => {
  it.each(Object.keys(tuning.weapons))('walks and swings the %s, unhurt, and ends a round about where it began', (weapon) => {
    const yaw = Math.PI / 2;
    const directions = tuning.weapons[weapon]!.attacks ?? DIRECTIONS;
    let match = createMatch(tuning, { bestOf: 1, arena: tuning.arena.editor, weapons: [weapon, weapon] });
    const start = match.duel.fighters[0]!;
    let far = 0;
    let swings = 0;
    let swinging = false;
    for (let tick = 0; tick * TICK_SECONDS < SHOW_SECONDS; tick++) {
      match = stepMatch(match, [showIntent(tick * TICK_SECONDS, directions, yaw, tuning.fighter.backwardWalkFactor, tuning.weapons[weapon]!.lunge?.distance, tuning.fighter.walkSpeed), IDLE_INTENT], tuning);
      const f = match.duel.fighters[0]!;
      far = Math.max(far, f.position.x - start.position.x);
      const now = f.action.kind === 'Attack' && f.action.phase === 'Release';
      if (now && !swinging) swings++;
      swinging = now;
    }
    const end = match.duel.fighters[0]!;
    expect(far).toBeGreaterThan(3);
    expect(swings).toBeGreaterThanOrEqual(3);
    expect(end.action.kind).toBe('Idle');
    expect(end.hp).toBe(start.hp);
    expect(match.duel.fighters[1]!.hp).toBe(start.hp);
    expect(Math.abs(end.position.x - start.position.x)).toBeLessThan(0.3);
  });
});
