/**
 * Buying Upgrades online (docs/plans/delver-xp.md, Stage 2): two peers over the memory transport (40 ms ± 20 latency) on a Delver Run, both Players set
 * down at the Floor's first fire with XP to spend, each sending `buy` on a Tick the other only learns of later, so a Rollback session predicts it wrong and
 * rolls back. Both peers end holding the same Upgrades, in step with the Run replayed offline from the Intents sent, with no Desync and no resync.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TuningData } from '../tuning';
import { IDLE_INTENT, stepMatch, type Intent } from '../sim';
import { floorOf } from '../sim/delver/world';
import { flatFloors } from '../sim/delver/flat.testdata';
import { CHECKSUM_INTERVAL } from './session';
import { expectChecksums, offline, startRun, type Step } from './coopHarness';

afterEach(() => vi.restoreAllMocks());

const tune = (t: TuningData): TuningData => flatFloors({ ...t, delver: { ...t.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } });

/** The Tick the party is set down at the first fire with 1000 XP (the same edit on every peer and in the replay). */
const SET_DOWN = 2;
const atFire: Step = (m, intents, t) => {
  const next = stepMatch(m, intents, t);
  if (next.tick !== SET_DOWN) return next;
  const fire = floorOf(t, next.arena)!.plan.markers.fires[0]!;
  const party = next.config.teams.length;
  const fighters = next.duel.fighters.map((f, i) => (i < party ? { ...f, position: { x: fire.x + i * 0.6, z: fire.z }, y: fire.y } : f));
  return { ...next, duel: { ...next.duel, fighters }, delver: { ...next.delver!, xp: 1000 } };
};

describe('buying Upgrades online', () => {
  it('two Players buy at a fire on Ticks a peer predicts wrong, and both peers agree with the offline replay', () => {
    // Player 0 buys Strength (2) on Ticks 20 and 22, Player 1 Vigour (4) on Tick 21; idle otherwise, so each stays at the fire.
    const buys: Record<number, Record<number, number>> = { 0: { 20: 2, 22: 2 }, 1: { 21: 4 } };
    const intent = (player: number, _: unknown, tick: number): Intent => {
      const k = buys[player]?.[tick];
      return k === undefined ? IDLE_INTENT : { ...IDLE_INTENT, buy: k };
    };
    const r = startRun({ players: 2, delver: { tune }, step: () => atFire, intent });
    r.until(() => r.confirmed() >= 120, undefined, 300);
    const upTo = r.confirmed();
    expect(upTo).toBeGreaterThanOrEqual(120);
    for (const p of r.peers) {
      const state = p.session.state!;
      expect(state.duel.fighters[0]!.inventory!.upgrades?.[2], `peer ${p.player}: Player 0's Strength`).toBe(2);
      expect(state.duel.fighters[1]!.inventory!.upgrades?.[4], `peer ${p.player}: Player 1's Vigour`).toBe(1);
      expect(p.events.filter((e) => e.type === 'Desync'), `peer ${p.player}`).toEqual([]);
      expect(p.session.stats.resyncs, `peer ${p.player}`).toBe(0);
    }
    // A buy was predicted wrong somewhere: a peer rolled back over it.
    expect(r.peers.reduce((n, p) => n + p.session.stats.rollbacks, 0), 'rollbacks').toBeGreaterThan(0);
    const expected = offline(r.host.tuning, r.lineup, r.peers, upTo, [], r.replay);
    for (const p of r.peers) expect(expectChecksums(`peer ${p.player}`, p, expected.hashes)).toBeGreaterThan(upTo / CHECKSUM_INTERVAL / 2);
  }, 120_000);
});
