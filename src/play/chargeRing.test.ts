import { describe, expect, it } from 'vitest';
import { createMatch, holdOf, holdTimings, IDLE_INTENT, stepMatch, waveArmTicks, whirlwindTimings, type Intent, type MatchState } from '../sim';
import { loadTuningData } from '../tuning';
import { heldCharge } from './chargeRing';

const tuning = loadTuningData();
const start = (weapon: string): MatchState => createMatch(tuning, { bestOf: 3, arena: 'circle', distance: 9, weapons: [weapon, 'Longsword'] });
const step = (m: MatchState, mine: Partial<Intent>): MatchState => stepMatch(m, [{ ...IDLE_INTENT, ...mine }, IDLE_INTENT], tuning);
const ring = (m: MatchState): number | null => heldCharge(m.duel.fighters[0], tuning);

describe('the charge ring', () => {
  it.each([
    ['Quarterstaff', whirlwindTimings(tuning).armTicks],
    ['Longsword', waveArmTicks(tuning, 'Longsword', { name: 'Crescent Wave' })],
  ])('fills evenly while the %s’s Special is held, is full on the Tick it arms and while held on, and goes as it is let go', (weapon, arm) => {
    let m = step(start(weapon), { special: true });
    for (let k = 0; k <= arm; k++) {
      expect(ring(m)).toBeCloseTo(k / arm);
      if (k < arm) expect(ring(m)).toBeLessThan(1);
      m = step(m, { special: true });
    }
    expect(ring(m)).toBe(1);
    m = step(m, {});
    if (weapon === 'Longsword') while (m.duel.fighters[0]!.action.kind === 'Attack' && ring(m) !== null) m = step(m, {});
    expect(ring(m)).toBeNull();
    expect(m.duel.fighters[0]!.action.kind).not.toBe('Idle');
  });

  it('fills for the Hook and Fling, stays full while it is held on and goes as it is let go, and never shows for a Suplex', () => {
    const { chargeEnd } = holdTimings(tuning, 'Halberd', holdOf({ name: 'Hook and Fling' }, tuning));
    let m = start('Halberd');
    for (let k = 0; k <= chargeEnd + 20; k++) {
      m = step(m, { special: true });
      expect(ring(m), `Tick ${k}`).toBe(Math.min(1, k / chargeEnd));
    }
    m = step(m, {});
    expect(ring(m)).toBeNull();
    expect(m.duel.fighters[0]!.action).toMatchObject({ kind: 'Hold', phase: 'Wind-up' });
    const f = m.duel.fighters[0]!;
    expect(heldCharge({ ...f, action: { kind: 'Hold', role: 'Holder', name: 'Suplex', phase: 'Wind-up' } }, tuning)).toBeNull();
  });

  it('goes when it is let go too soon, and shows for no plain Attack or Throw', () => {
    let m = step(start('Quarterstaff'), { special: true });
    for (let k = 0; k < 5; k++) m = step(m, { special: true });
    expect(ring(m)).toBeGreaterThan(0);
    expect(ring(step(m, {}))).toBeNull();
    for (const held of [{ attack: true }, { throw: true, throwHeld: true }]) {
      let n = start('Longsword');
      for (let k = 0; k < 20; k++) {
        n = step(n, held);
        expect(ring(n)).toBeNull();
      }
      expect(n.duel.fighters[0]!.action.kind).not.toBe('Idle');
    }
  });
});
