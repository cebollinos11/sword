import { describe, expect, it } from 'vitest';
import { lineupMatch } from '../controllers';
import { createMatch, TICK_RATE } from '../sim';
import { createMemoryTransportPair } from '../net';
import { loadTuningData, THROWING_DAGGERS } from '../tuning';
import { join, lobbyLineup, newLobby, setFormat, setSeat, updateMember } from './lobby';
import { parseLobbyMessage } from './messages';
import { GuestLobby, HostLobby } from './sync';

/** Each Player's and each AI Seat's Throwable in the Lobby (docs/plans/throwables.md, Stage 3). */

const tuning = loadTuningData();
const weapon = Object.keys(tuning.weapons)[0]!;
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const lobby = (online = false, throwable?: string) =>
  newLobby({ host: { name: 'Host', weapon, body: 'monk', ...(throwable ? { throwable } : {}) }, settings: { arena: 'circle', bestOf: 3 }, online, ai: { difficulty: 'Normal', weapon } });

describe('Throwables in the Lobby', () => {
  it("carries a Member's and an AI Seat's Throwable into the Lineup and the Match", () => {
    const withAi = setSeat(lobby(false, SPEAR), { team: 1, index: 0 }, { kind: 'AI', difficulty: 'Normal', weapon, throwable: FUMA });
    const { lineup, weapons } = lobbyLineup(withAi);
    expect(lineup.map((s) => s.throwable)).toEqual([SPEAR, FUMA]);
    const match = createMatch(tuning, lineupMatch(tuning, lineup, weapons, { bestOf: 1 }));
    expect(match.duel.fighters.map((f) => [f.throwable, f.daggers])).toEqual([
      [SPEAR, tuning.throwables[SPEAR]!.count],
      [FUMA, tuning.throwables[FUMA]!.count],
    ]);
  });

  it('keeps the Throwing Daggers out of the state and the Lineup, as before', () => {
    expect('throwable' in lobby(false, THROWING_DAGGERS).members[0]!).toBe(false);
    const armed = updateMember(lobby(), 0, { throwable: SPEAR });
    expect(armed.members[0]!.throwable).toBe(SPEAR);
    // Another patch keeps it; picking the daggers drops it.
    expect(updateMember(armed, 0, { weapon }).members[0]!.throwable).toBe(SPEAR);
    for (const back of [THROWING_DAGGERS, undefined]) {
      const daggers = updateMember(armed, 0, { throwable: back });
      expect('throwable' in daggers.members[0]!).toBe(false);
      expect('throwable' in lobbyLineup(daggers).lineup[0]!).toBe(false);
    }
  });

  it("leaves a Run's and a Battle's Lineup without them (Stage 5 picks a Run's)", () => {
    const armed = updateMember(lobby(), 0, { throwable: SPEAR });
    const gauntlet = setFormat(armed, 'Gauntlet', 'gen:greybox:1');
    expect(lobbyLineup(gauntlet).lineup.every((s) => s.throwable === undefined)).toBe(true);
    const battle = setFormat(armed, 'Battle', 'gen:greybox:1');
    expect(lobbyLineup(battle).lineup.every((s) => s.throwable === undefined)).toBe(true);
  });

  it('is checked on the wire', () => {
    const ok = { type: 'join', protocol: 1, tuningHash: 'x', name: 'a', weapon, body: 'monk', throwable: SPEAR };
    expect(parseLobbyMessage(ok)).not.toBeNull();
    expect(parseLobbyMessage({ ...ok, throwable: '' })).toBeNull();
    expect(parseLobbyMessage({ ...ok, throwable: 3 })).toBeNull();
    const member = { type: 'member', seq: 1, name: 'a', weapon, body: 'monk', throwable: FUMA, ready: true, seat: null };
    expect(parseLobbyMessage(member)).not.toBeNull();
    expect(parseLobbyMessage({ ...member, throwable: null })).toBeNull();
    expect(join(lobby(true), { id: 1, name: 'g', weapon, body: 'monk', throwable: FUMA, ready: false })!.members[1]!.throwable).toBe(FUMA);
  });

  it("a guest's pick reaches the host and back, and an unknown one is refused", () => {
    const host = new HostLobby(tuning, { host: { name: 'Ana', weapon, body: 'monk' }, settings: { arena: 'circle', bestOf: 3 }, online: true, ai: { difficulty: 'Normal', weapon } });
    const link = createMemoryTransportPair({ latencyMs: 30 });
    host.addGuest(link.a);
    const guest = new GuestLobby(link.b, tuning, { name: 'Bo', weapon, body: 'snake', throwable: SPEAR });
    let now = 0;
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += 1000 / TICK_RATE) {
        now += 1000 / TICK_RATE;
        link.advance(1000 / TICK_RATE);
        host.pump(now);
        guest.pump(now);
      }
    };
    run(1000);
    expect(host.state.members[1]!.throwable).toBe(SPEAR);
    guest.setMine({ throwable: FUMA });
    run(1000);
    expect(host.state.members[1]!.throwable).toBe(FUMA);
    expect(guest.state!.members[1]!.throwable).toBe(FUMA);
    guest.setMine({ throwable: 'Boomerang' });
    run(1000);
    expect(host.state.members[1]!.throwable).toBe(FUMA);
    guest.setMine({ throwable: undefined });
    run(1000);
    expect('throwable' in host.state.members[1]!).toBe(false);
    expect(JSON.stringify(guest.state)).toBe(JSON.stringify(host.state));
  });
});
