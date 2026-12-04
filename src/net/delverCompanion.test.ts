/**
 * The Companion online (docs/plans/prisoner.md, Stage 3): two peers over the memory transport (40 ms ± 20 latency) on a Delver Run, a Companion
 * freed into its slot on one Tick (the same edit on every peer and in the offline replay: a Run's first Floor has no Prisoner Hall). A guest
 * forced to diverge is resynced by the host with the Companion's state (through the message check), and stays in step; a Player who leaves is
 * taken over while the Companion fights on, every peer in step with the Run replayed offline.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TuningData } from '../tuning';
import { companionFighter, companionSlot, prisonerTroop, runSeed, stepMatch, type MatchState } from '../sim';
import { arenaTuning, floorOf } from '../sim/delver';
import { flatFloors } from '../sim/delver/flat.testdata';
import type { SessionEvent } from './session';
import { expectChecksums, MATCH, offline, startRun, type Peer, type Step } from './coopHarness';

afterEach(() => vi.restoreAllMocks());

const DELVER = { tune: (t: TuningData): TuningData => flatFloors({ ...t, delver: { ...t.delver, tiers: 1, floorsPerTier: 3 } }) };

/** The Tick the Companion is freed. */
const FREE = 20;
/** A Delver Run's Tick, with a Companion freed on Tick FREE beside the Entrance's spawns, as a cage frees one (the Run's state and its mirror). */
const freeing: Step = (m, intents, t) => {
  const next = stepMatch(m, intents, t);
  if (next.tick !== FREE) return next;
  const ft = arenaTuning(t, next.arena);
  const spawn = floorOf(t, next.arena)!.plan.markers.spawns[3]!;
  const troop = prisonerTroop(ft, runSeed(next.config.arena), 2);
  const slot = companionSlot(next.config);
  const fighter = companionFighter(ft, next.arena, troop, { position: { x: spawn.x, z: spawn.z }, y: spawn.y, facing: 0 });
  const companion = { troop };
  return { ...next, delver: { ...next.delver!, companion }, duel: { ...next.duel, fighters: next.duel.fighters.map((f, i) => (i === slot ? fighter : f)), delver: { ...next.duel.delver!, companion } } };
};

const companionOf = (m: MatchState | null) => (m ? { run: m.delver?.companion, hp: m.duel.fighters[companionSlot(m.config)]!.hp, team: m.duel.fighters[companionSlot(m.config)]!.team } : null);

describe('a Companion online', () => {
  it('a guest forced to diverge on the Companion is resynced with it by the host, and stays in step', () => {
    // On the guest only: at one Tick, the Companion's HP drifts by 1.
    let driftAt: number | null = null;
    const drift: Step = (m, intents, t) => {
      const next = freeing(m, intents, t);
      driftAt ??= next.tick >= 120 ? next.tick : null;
      if (next.tick !== driftAt) return next;
      const slot = companionSlot(next.config);
      return { ...next, duel: { ...next.duel, fighters: next.duel.fighters.map((f, i) => (i === slot ? { ...f, hp: f.hp - 1 } : f)) } };
    };
    const r = startRun({ players: 2, delver: DELVER, step: (k) => (k === 1 ? drift : freeing) });
    const guest = r.guests[0]!;
    r.until(() => guest.events.some((e) => e.type === 'Resynced') && r.confirmed() >= (driftAt ?? 0) + 300, undefined, 900);
    const resynced = guest.events.find((e) => e.type === 'Resynced') as Extract<SessionEvent, { type: 'Resynced' }> | undefined;
    expect(driftAt, 'the guest diverged').not.toBeNull();
    expect(resynced, 'the host sent its state with the Companion, and the guest took it').toBeDefined();
    expect(guest.events.filter((e) => e.type === 'Desync')).toHaveLength(1);
    expect(r.host.events.filter((e) => e.type === 'Desync')).toEqual([]);
    expect(guest.session.status).toBe('Running');
    const host = companionOf(r.host.session.state);
    expect(host?.run).toBeDefined();
    expect(host?.team).toBe(0);
    // From the resync on, the checksums are the host's again.
    let compared = 0;
    for (const [tick, sum] of r.host.sums) {
      if (tick <= resynced!.tick) continue;
      const other = guest.sums.get(tick);
      if (other === undefined) continue;
      expect(other, `@${tick}`).toBe(sum);
      compared++;
    }
    expect(compared).toBeGreaterThan(5);
  }, 120_000);

  it('a Player who leaves is taken over while the Companion fights on, in step with the offline replay', () => {
    const r = startRun({ players: 2, delver: DELVER, step: () => freeing });
    const leaver = r.guests[0]!;
    r.until(
      () => leaver.gone && r.confirmed() >= 450,
      () => {
        if (!leaver.gone && r.host.session.currentTick >= 150) {
          leaver.session.close();
          leaver.gone = true;
        }
      },
      900,
    );
    expect(leaver.gone).toBe(true);
    const upTo = r.confirmed();
    const awayFrom = (p: Peer): number | null => {
      for (let t = 1; t <= upTo; t++) if (p.trace.get(t)?.delver?.away?.includes(1)) return t;
      return null;
    };
    const from = awayFrom(r.host);
    expect(from, 'the host marked the Player away').not.toBeNull();
    const expected = offline(r.host.tuning, r.lineup, r.peers, upTo, [{ player: 1, from: from! }], { ...r.replay, match: MATCH });
    expect(expected.state.delver!.away).toEqual([1]);
    expect(expected.state.delver!.companion).toBeDefined();
    expect(companionOf(r.host.session.state)?.run).toEqual(expected.state.delver!.companion);
    expect(expectChecksums('host', r.host, expected.hashes)).toBeGreaterThan(5);
  }, 120_000);
});
