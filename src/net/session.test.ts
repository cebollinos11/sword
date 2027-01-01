import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultWeaponName, loadTuningData, tuningDataHash, withWeapon, type TuningData } from '../tuning';
import { createMatch, DIRECTIONS, hashValue, IDLE_INTENT, stepMatch, TICK_RATE, type Intent } from '../sim';
import { createMemoryTransportPair, type MemoryTransportOptions } from './memoryTransport';
import { CHECKSUM_INTERVAL, createRollbackSession, BATTLE_INPUT_DELAY, BATTLE_MAX_INPUT_DELAY, DUEL_MAX_INPUT_DELAY, ROLLBACK_WINDOW, targetInputDelay, type SessionEvent } from './session';
import { PROTOCOL_VERSION } from './messages';

const repoTuning = loadTuningData();
/** One clean hit decides a Duel, so Matches move through several Duels quickly. */
const tuning: TuningData = withWeapon(repoTuning, { damage: 10_000 });
const TICK_MS = 1000 / TICK_RATE;
/** Directions with an Attack Motion in the repo data (all four once every Direction is authored). */
const PLAYABLE = DIRECTIONS.filter((d) => tuning.motions[d]);
const MATCH = { bestOf: 3, distance: 1.3, interDuelTicks: 30, seed: 5 };

function connect(net: MemoryTransportOptions = {}, guestTuning: TuningData = tuning) {
  const pair = createMemoryTransportPair(net);
  const hostEvents: SessionEvent[] = [];
  const guestEvents: SessionEvent[] = [];
  const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH });
  const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning: guestTuning });
  host.onEvent((e) => hostEvents.push(e));
  guest.onEvent((e) => guestEvents.push(e));
  return { pair, host, guest, hostEvents, guestEvents };
}

/** One wall-clock frame: the network moves, then each session runs one Tick with its local Intent. */
function frame(
  s: ReturnType<typeof connect>,
  hostIntent: (tick: number) => Intent = () => IDLE_INTENT,
  guestIntent: (tick: number) => Intent = () => IDLE_INTENT,
) {
  s.pair.advance(TICK_MS);
  const h = s.host.tick(hostIntent(s.host.currentTick + 1));
  const g = s.guest.tick(guestIntent(s.guest.currentTick + 1));
  return { h, g };
}

/**
 * The host starts a hop before the guest (it waits for the guest's pick), and time sync evens that out
 * over a few seconds. To compare the two at one Tick, let the peer behind catch up alone.
 */
function level(s: { pair: { advance(ms: number): void }; host: { currentTick: number; tick(i: Intent): unknown }; guest: { currentTick: number; tick(i: Intent): unknown } }) {
  for (let i = 0; i < 200 && s.host.currentTick !== s.guest.currentTick; i++) {
    s.pair.advance(TICK_MS);
    if (s.host.currentTick < s.guest.currentTick) s.host.tick(IDLE_INTENT);
    else s.guest.tick(IDLE_INTENT);
  }
  // Deliver what is in flight; the next joint Tick takes it in (rolling back where needed).
  s.pair.advance(200);
  expect(s.host.currentTick).toBe(s.guest.currentTick);
}

describe('Rollback session: connect', () => {
  it('connects two peers with identical Tuning Data and starts the host-configured Match', () => {
    const s = connect({ latencyMs: 40 });
    for (let i = 0; i < 20; i++) frame(s);
    expect(s.host.status).toBe('Running');
    expect(s.guest.status).toBe('Running');
    expect(s.guestEvents).toContainEqual({ type: 'Connected' });
    expect(s.guest.state!.config).toEqual(s.host.state!.config);
    expect(s.host.localFighter).toBe(0);
    expect(s.guest.localFighter).toBe(1);
  });

  it('refuses a guest with other Tuning Data; the host plays on with the AI in its place', () => {
    const other: TuningData = withWeapon(tuning, { length: tuning.weapons['Arming Sword']!.length + 0.1 });
    const s = connect({ latencyMs: 40 }, other);
    for (let i = 0; i < 30; i++) frame(s);
    expect(s.guest.status).toBe('Refused');
    expect(s.guestEvents).toContainEqual(expect.objectContaining({ type: 'Refused', reason: 'TuningDataMismatch' }));
    expect(s.guest.currentTick).toBe(0);
    expect(s.hostEvents).toContainEqual({ type: 'PlayerLeft', player: 1, tick: 1 });
    expect(s.host.status).toBe('Running');
    expect(s.host.currentTick).toBeGreaterThan(0);
  });
});

/** Busy, reproducible Intents: a new random Intent every 6 Ticks, so predictions keep missing. */
function randomIntents(seed: number): (tick: number) => Intent {
  return (tick) => {
    let h = Math.imul(seed ^ Math.floor(tick / 6), 0x9e3779b1) >>> 0;
    const next = () => {
      h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
      return (h >>> 0) / 4294967296;
    };
    const r = next();
    return {
      move: { x: next() < 0.3 ? next() * 2 - 1 : 0, z: next() < 0.5 ? next() * 2 - 1 : 0 },
      direction: PLAYABLE[Math.floor(next() * PLAYABLE.length)]!,
      attack: r < 0.35 && tick % 2 === 0,
      block: r > 0.8,
      face: next() < 0.2 ? next() * 2 * Math.PI - Math.PI : null,
    };
  };
}

const HOST_INTENTS = randomIntents(11);
const GUEST_INTENTS = randomIntents(23);

/** The Match both peers should agree on: plain stepMatch with the real Intents, Tick by Tick. */
function offlineHashes(ticks: number): Map<number, string> {
  let m = createMatch(tuning, { ...MATCH, metered: [0, 1] });
  const hashes = new Map<number, string>();
  for (let t = 1; t <= ticks; t++) {
    m = stepMatch(m, [HOST_INTENTS(t), GUEST_INTENTS(t)], tuning);
    if (t % CHECKSUM_INTERVAL === 0) hashes.set(t, hashValue(m));
  }
  return hashes;
}

function playUntilConfirmed(s: ReturnType<typeof connect>, ticks: number, limit = 20_000) {
  const results: ReturnType<typeof frame>[] = [];
  for (let i = 0; i < limit && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < ticks; i++) {
    results.push(frame(s, HOST_INTENTS, GUEST_INTENTS));
  }
  expect(Math.min(s.host.confirmedTick, s.guest.confirmedTick)).toBeGreaterThanOrEqual(ticks);
  return results;
}

describe('Rollback session: play', () => {
  const TICKS = 600;
  const expected = offlineHashes(TICKS);

  it.each([
    ['no delay', {}],
    ['latency', { latencyMs: 60 }],
    ['latency + jitter', { latencyMs: 40, jitterMs: 50, seed: 2 }],
    ['latency + jitter + 20% loss', { latencyMs: 50, jitterMs: 40, loss: 0.2, seed: 9 }],
  ])('both peers converge to the same hashes as an offline Match (%s)', (_name, net: MemoryTransportOptions) => {
    const s = connect(net);
    playUntilConfirmed(s, TICKS);
    for (const [tick, hash] of expected) {
      expect(s.host.checksumAt(tick), `host @${tick}`).toBe(hash);
      expect(s.guest.checksumAt(tick), `guest @${tick}`).toBe(hash);
    }
    if (net.latencyMs) expect(s.guest.stats.rollbacks + s.host.stats.rollbacks).toBeGreaterThan(0);
    expect(s.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
  });

  it('both peers cast, late Intents rolling back over slams and cards, and agree with an offline Match', () => {
    // Free of Rage, so that every press casts.
    const free: TuningData = { ...repoTuning, specials: { ...repoTuning.specials, specials: Object.fromEntries(Object.entries(tuning.specials.specials).map(([name, s]) => [name, { ...s, cost: 0 }])) } };
    const t = withWeapon(withWeapon(free, { special: 'Earthshaker' }), { special: 'Royal Flush' }, 'Longsword');
    const match = { ...MATCH, arena: 'circle', weapons: ['Arming Sword', 'Longsword'] };
    const pair = createMemoryTransportPair({ latencyMs: 60, jitterMs: 40, loss: 0.1, seed: 5 });
    const s: ReturnType<typeof connect> = {
      pair,
      host: createRollbackSession({ role: 'host', transport: pair.a, tuning: t, match }),
      guest: createRollbackSession({ role: 'guest', transport: pair.b, tuning: t, weapon: 'Longsword' }),
      hostEvents: [],
      guestEvents: [],
    };
    s.guest.onEvent((e) => s.guestEvents.push(e));
    // Standing where they are, so that they stay in each other's reach.
    const casts = (intents: (tick: number) => Intent, at: number) => (tick: number): Intent => ({ ...intents(tick), move: { x: 0, z: 0 }, ...(tick % 110 >= at && tick % 110 < at + 20 && { special: true, attack: false, block: false }) });
    const [host, guest] = [casts(HOST_INTENTS, 2), casts(GUEST_INTENTS, 60)];
    for (let i = 0; i < 20_000 && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < TICKS; i++) frame(s, host, guest);
    let m = createMatch(t, { ...match, metered: [0, 1] });
    const seen = new Set<string>();
    for (let n = 1; n <= TICKS; n++) {
      m = stepMatch(m, [host(n), guest(n)], t);
      for (const e of m.duel.events) seen.add(e.type);
      if (n % CHECKSUM_INTERVAL) continue;
      expect(s.host.checksumAt(n), `host @${n}`).toBe(hashValue(m));
      expect(s.guest.checksumAt(n), `guest @${n}`).toBe(hashValue(m));
    }
    for (const type of ['Shockwave', 'ShockHit', 'DaggerThrown']) expect([...seen]).toContain(type);
    expect(s.guest.stats.rollbacks + s.host.stats.rollbacks).toBeGreaterThan(0);
    expect(s.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
  });

  it('both peers hook, carry and throw each other, late Intents rolling back over the holds, and agree with an offline Match', () => {
    const free: TuningData = { ...repoTuning, specials: { ...repoTuning.specials, specials: Object.fromEntries(Object.entries(tuning.specials.specials).map(([name, s]) => [name, { ...s, cost: 0 }])) } };
    const t = withWeapon(withWeapon(free, { special: 'Hook and Fling' }), { special: 'Suplex' }, 'Longsword');
    const match = { ...MATCH, arena: 'circle', distance: 1.2, weapons: ['Arming Sword', 'Longsword'] };
    const pair = createMemoryTransportPair({ latencyMs: 60, jitterMs: 40, loss: 0.1, seed: 5 });
    const s: ReturnType<typeof connect> = {
      pair,
      host: createRollbackSession({ role: 'host', transport: pair.a, tuning: t, match }),
      guest: createRollbackSession({ role: 'guest', transport: pair.b, tuning: t, weapon: 'Longsword' }),
      hostEvents: [],
      guestEvents: [],
    };
    s.guest.onEvent((e) => s.guestEvents.push(e));
    // Walking at each other between presses, whoever threw or was thrown.
    const grabs = (at: number, toward: number) => (tick: number): Intent => {
      const k = (tick + at) % 330;
      return { ...IDLE_INTENT, face: toward, ...(k < 40 ? { special: true } : k > 200 ? { move: { x: Math.sin(toward), z: Math.cos(toward) } } : {}) };
    };
    const [host, guest] = [grabs(328, 0), grabs(160, Math.PI)];
    const ticks = TICKS;
    for (let i = 0; i < 20_000 && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < ticks; i++) frame(s, host, guest);
    let m = createMatch(t, { ...match, metered: [0, 1] });
    const seen = new Set<string>();
    for (let n = 1; n <= ticks; n++) {
      m = stepMatch(m, [host(n), guest(n)], t);
      for (const e of m.duel.events) seen.add(e.type);
      if (n % CHECKSUM_INTERVAL) continue;
      expect(s.host.checksumAt(n), `host @${n}`).toBe(hashValue(m));
      expect(s.guest.checksumAt(n), `guest @${n}`).toBe(hashValue(m));
    }
    for (const type of ['Grab', 'HoldEnd', 'Slam']) expect([...seen]).toContain(type);
    expect(s.guest.stats.rollbacks + s.host.stats.rollbacks).toBeGreaterThan(0);
    expect(s.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
  });

  it('never rolls back more than the Rollback window; it stalls instead when the peer falls too far behind', () => {
    const s = connect({ latencyMs: 250, jitterMs: 100, loss: 0.1, seed: 4 });
    const results = playUntilConfirmed(s, 300);
    for (const { h, g } of results) {
      expect(h.rolledBack).toBeLessThanOrEqual(ROLLBACK_WINDOW);
      expect(g.rolledBack).toBeLessThanOrEqual(ROLLBACK_WINDOW);
    }
    expect(Math.max(s.host.stats.maxRollback, s.guest.stats.maxRollback)).toBeLessThanOrEqual(ROLLBACK_WINDOW);
    expect(results.some(({ h }) => h.stalled)).toBe(true);
    expect(results.some(({ g }) => g.stalled)).toBe(true);
    expect(s.host.checksumAt(300)).toBe(expected.get(300));
    expect(s.guest.checksumAt(300)).toBe(expected.get(300));
  });

  it('never runs more than the Rollback window ahead of the confirmed Tick', () => {
    const s = connect({ latencyMs: 400 });
    for (let i = 0; i < 200; i++) {
      frame(s, HOST_INTENTS, GUEST_INTENTS);
      expect(s.host.currentTick - s.host.confirmedTick).toBeLessThanOrEqual(ROLLBACK_WINDOW);
      expect(s.guest.currentTick - s.guest.confirmedTick).toBeLessThanOrEqual(ROLLBACK_WINDOW);
    }
  });
});

describe('Rollback session: ping', () => {
  afterEach(() => vi.restoreAllMocks());

  it('splits the round trip into the network and the two main threads it waited on', () => {
    // performance.now follows the virtual network clock, so the round trip is the transport's 40 + 40 ms.
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const pair = createMemoryTransportPair({ latencyMs: 40 });
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, lag: () => 6 });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning, lag: () => 9 });
    for (let i = 0; i < TICK_RATE * 4; i++) {
      clock += TICK_MS;
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
      guest.tick(IDLE_INTENT);
    }
    for (const ping of [host.ping, guest.ping]) {
      expect(ping).not.toBeNull();
      expect(ping!.cpu).toBeCloseTo(15, 5);
      expect(ping!.network + ping!.cpu).toBeCloseTo(ping!.total, 5);
      expect(ping!.total).toBeGreaterThanOrEqual(80);
      expect(ping!.total).toBeLessThan(80 + 2 * TICK_MS + 1);
    }
  });
});

describe('Rollback session: Input Delay', () => {
  const DELAY = 3;
  const TICKS = 600;
  /** The Match with each peer's Intents played `DELAY` Ticks after the Tick they were made on (idle before the first). */
  function delayedHashes(hostDelay: number, guestDelay: number): Map<number, string> {
    let m = createMatch(tuning, { ...MATCH, metered: [0, 1] });
    const hashes = new Map<number, string>();
    for (let t = 1; t <= TICKS; t++) {
      m = stepMatch(m, [t > hostDelay ? HOST_INTENTS(t - hostDelay) : IDLE_INTENT, t > guestDelay ? GUEST_INTENTS(t - guestDelay) : IDLE_INTENT], tuning);
      if (t % CHECKSUM_INTERVAL === 0) hashes.set(t, hashValue(m));
    }
    return hashes;
  }
  function connectDelayed(net: MemoryTransportOptions, hostDelay: number, guestDelay: number) {
    const pair = createMemoryTransportPair(net);
    const guestEvents: SessionEvent[] = [];
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, inputDelay: hostDelay });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning, inputDelay: guestDelay });
    guest.onEvent((e) => guestEvents.push(e));
    return { pair, host, guest, hostEvents: [] as SessionEvent[], guestEvents };
  }

  it.each([
    ['latency', { latencyMs: 60 }, DELAY, DELAY],
    ['latency + jitter + 20% loss', { latencyMs: 50, jitterMs: 40, loss: 0.2, seed: 9 }, DELAY, DELAY],
    ['each peer its own delay', { latencyMs: 40, jitterMs: 50, seed: 2 }, 2, 5],
  ])('each Intent plays its delay later on both peers, as in the offline Match (%s)', (_name, net: MemoryTransportOptions, hostDelay: number, guestDelay: number) => {
    const s = connectDelayed(net, hostDelay, guestDelay);
    playUntilConfirmed(s, TICKS);
    const expected = delayedHashes(hostDelay, guestDelay);
    for (const [tick, hash] of expected) {
      expect(s.host.checksumAt(tick), `host @${tick}`).toBe(hash);
      expect(s.guest.checksumAt(tick), `guest @${tick}`).toBe(hash);
    }
    expect(s.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
  });

  it('Intents that arrive within the delay are never rolled back, and the peers do not wait on each other for it', () => {
    // 20 ms each way is under two Ticks; with the Tick a message waits to be read, well inside three.
    const s = connectDelayed({ latencyMs: 20 }, DELAY, DELAY);
    playUntilConfirmed(s, TICKS);
    // Only the host's first Ticks roll back, while it still runs a hop ahead of the guest (time sync evens that out).
    const startUp = s.host.stats.rollbacks + s.guest.stats.rollbacks;
    expect(startUp).toBeLessThan(20);
    playUntilConfirmed(s, 2 * TICKS);
    expect(s.host.stats.rollbacks + s.guest.stats.rollbacks).toBe(startUp);
    expect(s.host.stats.stalls + s.guest.stats.stalls).toBe(0);
    // Time sync still only evens out the guest's late start: the delay itself is not read as a lead.
    expect(s.host.stats.waits + s.guest.stats.waits).toBeLessThan(10);
    const plain = connect({ latencyMs: 20 });
    playUntilConfirmed(plain, 2 * TICKS);
    expect(plain.host.stats.rollbacks + plain.guest.stats.rollbacks).toBeGreaterThan(100);
  });
});

describe('Rollback session: adaptive Input Delay', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks for no delay on a LAN, a Tick or two on a near link, and more as the round trip and its jitter grow', () => {
    expect(targetInputDelay(2, 0.5)).toBe(0);
    expect(targetInputDelay(25, 3)).toBe(1);
    expect(targetInputDelay(80, 10)).toBe(3);
    expect(targetInputDelay(200, 30)).toBeGreaterThan(DUEL_MAX_INPUT_DELAY);
  });

  /** The host's busy Intents, with a Jump pressed (on one Tick only) every 37th. */
  const hostIntent = (made: number): Intent => ({ ...HOST_INTENTS(made), ...(made % 37 === 0 ? { jump: true } : {}) });

  /**
   * An adaptive Duel on a link that turns bad (latencyMs one way) for `badTicks`, then good again. performance.now follows the
   * virtual clock, so the pings measure the link. The guest records the Intent each Tick finally played for the host's Fighter.
   */
  function adaptiveDuel(bad: { latencyMs: number; jitterMs: number }, badTicks: number, goodTicks: number, delay = { min: 0, max: DUEL_MAX_INPUT_DELAY }) {
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const pair = createMemoryTransportPair({ ...bad, seed: 4 });
    const played = new Map<number, Intent>();
    const step: typeof stepMatch = (state, intents, t) => {
      played.set(state.tick + 1, intents[0]!);
      return stepMatch(state, intents, t);
    };
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, inputDelay: delay.min, maxInputDelay: delay.max });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning, inputDelay: delay.min, maxInputDelay: delay.max, step });
    const guestEvents: SessionEvent[] = [];
    guest.onEvent((e) => guestEvents.push(e));
    let made = 0;
    let resimulated = 0;
    let jumps = 0;
    let jumpsBy = 0;
    const delays: { host: number; guest: number }[] = [];
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        clock += TICK_MS;
        pair.advance(TICK_MS);
        const intent = hostIntent(made + 1);
        const h = host.tick(intent);
        if (h.advanced) {
          made++;
          if (intent.jump) jumps++;
        }
        resimulated += h.rolledBack + guest.tick(GUEST_INTENTS(guest.currentTick + 1)).rolledBack;
        delays.push({ host: host.inputDelay, guest: guest.inputDelay });
      }
    };
    run(badTicks);
    const badDelay = { host: host.inputDelay, guest: guest.inputDelay };
    pair.retune({ latencyMs: 1, jitterMs: 0 });
    run(goodTicks);
    // Settle: everything the host made reaches the guest and is confirmed there.
    jumpsBy = jumps;
    const last = made + host.inputDelay;
    for (let i = 0; i < 600 && guest.confirmedTick < last; i++) run(1);
    return { host, guest, guestEvents, played, badDelay, delays, resimulated, jumps: jumpsBy, confirmedTo: Math.min(guest.confirmedTick, last) };
  }

  it('grows the delay on a bad link, a Tick at a time, and gives it back once the link is good again', () => {
    const r = adaptiveDuel({ latencyMs: 45, jitterMs: 25 }, TICK_RATE * 12, TICK_RATE * 20);
    expect(r.badDelay.host).toBeGreaterThanOrEqual(2);
    expect(r.badDelay.guest).toBeGreaterThanOrEqual(2);
    expect(Math.max(r.badDelay.host, r.badDelay.guest)).toBeLessThanOrEqual(DUEL_MAX_INPUT_DELAY);
    // (The memory transport hands a message over on the next frame, so even a 1 ms link measures a round trip of two Ticks: a Tick of delay.)
    expect(r.host.inputDelay).toBeLessThanOrEqual(1);
    expect(r.guest.inputDelay).toBeLessThanOrEqual(1);
    for (let i = 1; i < r.delays.length; i++) {
      expect(Math.abs(r.delays[i]!.host - r.delays[i - 1]!.host)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.delays[i]!.guest - r.delays[i - 1]!.guest)).toBeLessThanOrEqual(1);
    }
    // The peers still agree on every confirmed Tick, while the delay changed under them.
    expect(r.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
    for (let t = CHECKSUM_INTERVAL; t <= r.confirmedTo; t += CHECKSUM_INTERVAL) {
      expect(r.guest.checksumAt(t), `@${t}`).toBe(r.host.checksumAt(t));
    }
  });

  it('never loses or repeats a press while the delay grows and shrinks', () => {
    const r = adaptiveDuel({ latencyMs: 45, jitterMs: 25 }, TICK_RATE * 12, TICK_RATE * 12);
    const played = [...r.played].filter(([t]) => t <= r.confirmedTo);
    expect(r.jumps).toBeGreaterThan(10);
    expect(played.filter(([, i]) => i.jump).length).toBe(r.jumps);
  });

  it('in a Battle or a Run, adapts above its fixed delay and never comes down below it', () => {
    const range = { min: BATTLE_INPUT_DELAY, max: BATTLE_MAX_INPUT_DELAY };
    const r = adaptiveDuel({ latencyMs: 70, jitterMs: 30 }, TICK_RATE * 12, TICK_RATE * 20, range);
    expect(r.badDelay.host).toBeGreaterThan(BATTLE_INPUT_DELAY);
    expect(r.badDelay.guest).toBeGreaterThan(BATTLE_INPUT_DELAY);
    for (const d of r.delays) {
      expect(Math.min(d.host, d.guest)).toBeGreaterThanOrEqual(BATTLE_INPUT_DELAY);
      expect(Math.max(d.host, d.guest)).toBeLessThanOrEqual(BATTLE_MAX_INPUT_DELAY);
    }
    expect(r.host.inputDelay).toBe(BATTLE_INPUT_DELAY);
    expect(r.guest.inputDelay).toBe(BATTLE_INPUT_DELAY);
    expect(r.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
    expect([...r.played].filter(([t, i]) => t <= r.confirmedTo && i.jump).length).toBe(r.jumps);
  });

  it.each([
    ['a middling link', { latencyMs: 30, jitterMs: 15 }],
    ['a bad one', { latencyMs: 45, jitterMs: 25 }],
  ])('re-simulates far fewer Ticks than a Duel with no delay on %s', (_name, net) => {
    const adaptive = adaptiveDuel(net, TICK_RATE * 20, 0);
    const plain = connect({ ...net, seed: 4 });
    let resimulated = 0;
    for (let i = 0; i < TICK_RATE * 20; i++) {
      const { h, g } = frame(plain, hostIntent, GUEST_INTENTS);
      resimulated += h.rolledBack + g.rolledBack;
    }
    expect(adaptive.resimulated).toBeLessThan(resimulated / 3);
  });
});

describe('Rollback session: time sync', () => {
  /**
   * Each peer on its own wall clock, as in two browsers: a steady 60 fps desktop and a phone with uneven
   * frames that freezes for 400 ms once (a GC pause, a notification). Returns the frames each peer stalled
   * in after it had time to recover.
   */
  function freeRunning(withHiccup: boolean) {
    const s = connect({ latencyMs: 100, jitterMs: 40, seed: 3 });
    let r = 7;
    const uneven = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const peers = [
      { session: s.host, intents: HOST_INTENTS, next: 0, acc: 0, frameMs: (_now: number) => 1000 / 60, stalledFrames: 0 },
      {
        session: s.guest,
        intents: GUEST_INTENTS,
        next: 37,
        acc: 0,
        frameMs: (now: number) => (withHiccup && now >= 5000 && now < 5100 ? 400 : 16.7 + (uneven() < 0.2 ? 17 : 0) + uneven() * 4),
        stalledFrames: 0,
      },
    ];
    for (let now = 1; now <= 20_000; now++) {
      s.pair.advance(1);
      for (const p of peers) {
        if (now < p.next) continue;
        const ms = p.frameMs(now);
        p.next = now + ms;
        p.acc += Math.min(ms, 8 * TICK_MS);
        let stalled = false;
        for (; p.acc >= TICK_MS; p.acc -= TICK_MS) stalled = p.session.tick(p.intents(p.session.currentTick + 1)).stalled || stalled;
        if (stalled && now > 8000) p.stalledFrames++;
      }
    }
    return { s, host: peers[0]!.stalledFrames, guest: peers[1]!.stalledFrames };
  }

  it('after one peer hiccups, the peer left ahead waits a few Ticks and both play on without stalling', () => {
    const { s, host, guest } = freeRunning(true);
    expect(s.host.stats.waits + s.guest.stats.waits).toBeGreaterThan(0);
    expect(host).toBe(0);
    expect(guest).toBe(0);
    expect(Math.abs(s.host.currentTick - s.guest.currentTick)).toBeLessThanOrEqual(3);
    expect(s.guestEvents.some((e) => e.type === 'Desync')).toBe(false);
  });
});

describe('Rollback session: checksum resync', () => {
  it('detects an injected divergence on the guest by checksum and resyncs it to the host state', () => {
    const pair = createMemoryTransportPair({ latencyMs: 50, jitterMs: 20, loss: 0.1, seed: 6 });
    // A "floating-point difference" on the guest only: every time it simulates Tick 100, Fighter 0 loses 1 HP.
    const driftingStep: typeof stepMatch = (m, intents, t) => {
      const next = stepMatch(m, intents, t);
      if (next.tick !== 100) return next;
      const fighters = next.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: f.hp - 1 } : f));
      return { ...next, duel: { ...next.duel, fighters } };
    };
    const s = {
      pair,
      host: createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH }),
      guest: createRollbackSession({ role: 'guest', transport: pair.b, tuning, step: driftingStep }),
      hostEvents: [] as SessionEvent[],
      guestEvents: [] as SessionEvent[],
    };
    s.guest.onEvent((e) => s.guestEvents.push(e));
    const TICKS = 600;
    const expected = offlineHashes(TICKS);
    playUntilConfirmed(s, TICKS);

    const desync = s.guestEvents.find((e) => e.type === 'Desync');
    expect(desync).toMatchObject({ type: 'Desync', tick: 120 });
    expect(s.guestEvents).toContainEqual(expect.objectContaining({ type: 'Resynced' }));
    expect(s.guest.stats.resyncs).toBeGreaterThan(0);
    for (const [tick, hash] of expected) {
      if (tick < 200) continue; // after the resync
      expect(s.guest.checksumAt(tick), `guest @${tick}`).toBe(hash);
      expect(s.host.checksumAt(tick), `host @${tick}`).toBe(hash);
    }
  });
});

describe('Rollback session: a resync sends the host state as it truly was', () => {
  it('carries a -0 the host holds, which JSON writes as 0: one resync puts the guest right, and it does not Desync again', () => {
    // A Fighter looking dead level (`pitch`), as an AI or a turn that ends on -0 leaves it, and a guest knocked off course while it stands.
    const level: typeof stepMatch = (m, intents, t) => {
      const next = stepMatch(m, intents, t);
      return next.tick === 50 ? { ...next, duel: { ...next.duel, fighters: next.duel.fighters.map((f) => ({ ...f, pitch: -0 })) } } : next;
    };
    let knocked = false;
    const knock: typeof stepMatch = (m, intents, t) => {
      const next = level(m, intents, t);
      if (knocked || next.tick !== 100) return next;
      knocked = true;
      return { ...next, duel: { ...next.duel, rng: { ...next.duel.rng, seed: next.duel.rng.seed + 1 } } };
    };
    const pair = createMemoryTransportPair({ latencyMs: 30 });
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, step: level });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning, step: knock });
    const events: string[] = [];
    guest.onEvent((e) => events.push(e.type));
    while (host.currentTick < 400) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
      guest.tick(IDLE_INTENT);
    }
    expect(Object.is(guest.state!.duel.fighters[0]!.pitch, -0)).toBe(true);
    expect(events.filter((e) => e === 'Desync' || e === 'Resynced')).toEqual(['Desync', 'Resynced']);
  });

  it('a resync request that reaches the host in the same Tick as the Intents that make it roll back is answered with the state after that Rollback', () => {
    const pair = createMemoryTransportPair({});
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH });
    const heard: unknown[] = [];
    pair.b.onMessage((m) => heard.push(m));
    pair.b.send({ type: 'hello', protocol: PROTOCOL_VERSION, tuningHash: tuningDataHash(tuning), weapon: defaultWeaponName(tuning) });
    // The guest says nothing more: the host plays its window out, predicting the guest idle.
    for (let i = 0; i < 40; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
    }
    expect(host.currentTick).toBeGreaterThanOrEqual(10);
    // Then, in one go, the guest's real Intents (not idle) and a request for the host's state: the host takes both in one Tick.
    const moving: Intent = { ...IDLE_INTENT, move: { x: 1, z: 0 }, face: 0 };
    const guestIntents = Array.from({ length: 10 }, () => moving);
    pair.b.send({ type: 'intents', tick: 10, streams: [{ player: 1, from: 1, intents: guestIntents }], acks: [0, 10] });
    pair.b.send({ type: 'resyncRequest', tick: 0 });
    pair.advance(TICK_MS);
    host.tick(IDLE_INTENT);
    pair.advance(TICK_MS);
    const resync = heard.find((m) => (m as { type?: string }).type === 'resync') as { tick: number; state: unknown } | undefined;
    expect(resync, 'the host answered').toBeDefined();
    let truth = createMatch(tuning, { ...MATCH, metered: [0, 1] });
    for (let t = 1; t <= resync!.tick; t++) truth = stepMatch(truth, [IDLE_INTENT, t <= 10 ? moving : IDLE_INTENT], tuning);
    expect(resync!.tick).toBe(10);
    expect(hashValue(resync!.state)).toBe(hashValue(truth));
  });
});

describe('Rollback session: negative zero', () => {
  it('a local Intent with a -0 (a stick at rest, an AI facing 0) plays as the peers receive it, since JSON has no -0: no Desync', () => {
    // Fighter 1 is told to face -0 for a while (till it has turned to it); the wire carries +0, and a facing the Fighter keeps is hashed bit-exact.
    const negative: Intent = { ...IDLE_INTENT, move: { x: -0, z: -0 }, face: -0 };
    const guestIntent = (tick: number): Intent => (tick >= 10 && tick <= 100 ? negative : IDLE_INTENT);
    const s = connect({ latencyMs: 40, jitterMs: 20, seed: 3 });
    for (let i = 0; i < 400 && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < 150; i++) frame(s, () => IDLE_INTENT, guestIntent);
    expect(s.guest.confirmedTick).toBeGreaterThanOrEqual(150);
    expect(s.guestEvents.filter((e) => e.type === 'Desync')).toEqual([]);
    for (let t = CHECKSUM_INTERVAL; t <= 150; t += CHECKSUM_INTERVAL) expect(s.guest.checksumAt(t), `@${t}`).toBe(s.host.checksumAt(t));
    // The guest's own Fighter faces +0 on both peers.
    expect(Object.is(s.guest.state!.duel.fighters[1]!.facing, -0)).toBe(false);
  });
});

describe('Rollback session: malformed peer messages', () => {
  /** Messages a broken or hostile peer might send around Tick `t`; none of them is a valid message. */
  const junk = (t: number): unknown[] => [
    null,
    42,
    'intents',
    [],
    { type: 'intents' },
    { type: 'intents', from: t, intents: [{}], ack: 0 },
    { type: 'intents', from: t, intents: [{ ...IDLE_INTENT, direction: 'Sideways' }], ack: 0 },
    { type: 'intents', from: t, intents: [{ ...IDLE_INTENT, move: null }], ack: 0 },
    { type: 'intents', from: t, intents: [{ ...IDLE_INTENT, move: { x: 'fast', z: 0 } }], ack: 0 },
    { type: 'intents', from: t, intents: [{ ...IDLE_INTENT, attack: 'yes' }], ack: 0 },
    { type: 'intents', from: t, intents: [{ ...IDLE_INTENT, face: 'north' }], ack: 0 },
    { type: 'intents', from: t, intents: [IDLE_INTENT, null], ack: 0 },
    { type: 'intents', from: 'x', intents: 'abc', ack: null },
    { type: 'hello', protocol: 1, tuningHash: 7 },
    { type: 'refuse', reason: 'Bored', tuningHash: 'x' },
    { type: 'checksum', tick: 'x', hash: 5 },
    { type: 'resyncRequest', tick: null },
    { type: 'resync', tick: t, state: {}, intentsFrom: 1, intents: [{}] },
  ];

  it('ignores them without throwing, and both peers still converge to the offline Match', () => {
    const s = connect({ latencyMs: 30 });
    const TICKS = 300;
    const expected = offlineHashes(TICKS);
    for (let i = 0; i < 20_000 && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < TICKS; i++) {
      if (i % 7 === 0) {
        for (const [from, to] of [[s.pair.a, s.guest], [s.pair.b, s.host]] as const) {
          for (let t = to.confirmedTick - 2; t <= to.confirmedTick + 3; t++) for (const m of junk(t)) from.send(m);
        }
      }
      expect(() => frame(s, HOST_INTENTS, GUEST_INTENTS)).not.toThrow();
    }
    expect(s.host.status).toBe('Running');
    expect(s.guest.status).toBe('Running');
    for (const [tick, hash] of expected) {
      expect(s.host.checksumAt(tick), `host @${tick}`).toBe(hash);
      expect(s.guest.checksumAt(tick), `guest @${tick}`).toBe(hash);
    }
  });
});

describe('Rollback session: disconnect', () => {
  it('surfaces the peer closing the connection', () => {
    const s = connect({ latencyMs: 30 });
    for (let i = 0; i < 60; i++) frame(s, HOST_INTENTS, GUEST_INTENTS);
    s.host.close();
    const before = s.guest.currentTick;
    frame(s, HOST_INTENTS, GUEST_INTENTS);
    expect(s.guest.status).toBe('Disconnected');
    expect(s.guestEvents).toContainEqual({ type: 'Disconnected', reason: 'Closed' });
    expect(s.hostEvents).toContainEqual({ type: 'Disconnected', reason: 'Closed' });
    expect(s.guest.currentTick).toBe(before);
  });

  it('a guest that goes silent times out: the AI drives its Fighter and the host plays on', () => {
    const pair = createMemoryTransportPair({ latencyMs: 30 });
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, timeoutTicks: 60 });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning });
    const events: SessionEvent[] = [];
    host.onEvent((e) => events.push(e));
    for (let i = 0; i < 30; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
      guest.tick(IDLE_INTENT);
    }
    expect(host.status).toBe('Running');
    for (let i = 0; i < 70; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT); // the guest's tab froze: it stops ticking and sending
    }
    expect(host.status).toBe('Running');
    expect(events).toContainEqual(expect.objectContaining({ type: 'PlayerLeft', player: 1 }));
    const at = host.currentTick;
    for (let i = 0; i < 10; i++) host.tick(IDLE_INTENT);
    expect(host.currentTick).toBe(at + 10);
  });

  it('a guest still building the Match (before its first Intents) gets the longer connect timeout', () => {
    const pair = createMemoryTransportPair({ latencyMs: 30 });
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, timeoutTicks: 60, connectTimeoutTicks: 600 });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning });
    const events: SessionEvent[] = [];
    host.onEvent((e) => events.push(e));
    // The guest's hello reaches the host (which starts the Match), then the guest's page stalls building it.
    pair.advance(TICK_MS * 3);
    for (let i = 0; i < 300; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
    }
    expect(host.status).toBe('Running');
    expect(events.filter((e) => e.type === 'PlayerLeft')).toEqual([]);
    // It wakes: the Match goes on with it, and from then on the ordinary timeout applies.
    for (let i = 0; i < 60; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
      guest.tick(IDLE_INTENT);
    }
    expect(guest.status).toBe('Running');
    expect(events.filter((e) => e.type === 'PlayerLeft')).toEqual([]);
    // Silent for good: dropped once even the connect timeout runs out.
    const pair2 = createMemoryTransportPair({ latencyMs: 30 });
    const host2 = createRollbackSession({ role: 'host', transport: pair2.a, tuning, match: MATCH, timeoutTicks: 60, connectTimeoutTicks: 600 });
    createRollbackSession({ role: 'guest', transport: pair2.b, tuning });
    const events2: SessionEvent[] = [];
    host2.onEvent((e) => events2.push(e));
    for (let i = 0; i < 650; i++) {
      pair2.advance(TICK_MS);
      host2.tick(IDLE_INTENT);
    }
    expect(events2).toContainEqual(expect.objectContaining({ type: 'PlayerLeft', player: 1 }));
  });

  it('a guest the host has dropped is told so, and its Match ends', () => {
    const s = connect({ latencyMs: 30 });
    for (let i = 0; i < 30; i++) frame(s);
    // Host's view: the guest sent nothing for a long while. Feed the guest the host's verdict directly.
    s.pair.a.send({ type: 'intents', tick: 40, streams: [], acks: [40, 20], dropped: [{ player: 1, tick: 21 }] });
    s.pair.advance(50);
    frame(s);
    expect(s.guest.status).toBe('Disconnected');
    expect(s.guestEvents).toContainEqual({ type: 'Disconnected', reason: 'Dropped' });
  });
});
describe('Rollback session: Weapons', () => {
  function connectArmed(hostWeapon: string, guestWeapon: string) {
    const pair = createMemoryTransportPair({ latencyMs: 30 });
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH, weapon: hostWeapon });
    const guest = createRollbackSession({ role: 'guest', transport: pair.b, tuning, weapon: guestWeapon });
    return { pair, host, guest, hostEvents: [] as SessionEvent[], guestEvents: [] as SessionEvent[] };
  }

  it('each peer picks its own Weapon, and both build the same Match from the exchanged picks', () => {
    const s = connectArmed('Halberd', 'Longsword');
    for (let i = 0; i < 20; i++) frame(s);
    expect(s.host.state!.config.weapons).toEqual(['Halberd', 'Longsword']);
    expect(s.guest.state!.config.weapons).toEqual(['Halberd', 'Longsword']);
    expect(s.guest.state!.duel.fighters.map((f) => f.weapon)).toEqual(['Halberd', 'Longsword']);
    const swing = (t: number): Intent => (t % 90 < 30 ? { ...IDLE_INTENT, attack: true } : IDLE_INTENT);
    for (let i = 0; i < 200; i++) frame(s, swing, swing);
    for (let i = 0; i < 30; i++) frame(s);
    level(s);
    frame(s);
    expect(s.host.currentTick).toBe(s.guest.currentTick);
    expect(hashValue(s.guest.state)).toBe(hashValue(s.host.state));
  });

  it('refuses a guest whose hello carries a Weapon missing from its roster, like a Tuning Data mismatch', () => {
    const pair = createMemoryTransportPair({ latencyMs: 30 });
    const events: SessionEvent[] = [];
    const host = createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH });
    host.onEvent((e) => events.push(e));
    pair.b.send({ type: 'hello', protocol: PROTOCOL_VERSION, tuningHash: tuningDataHash(tuning), weapon: 'Pike' });
    for (let i = 0; i < 10; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
    }
    const refusals: unknown[] = [];
    pair.b.onMessage((m) => refusals.push(m));
    pair.b.send({ type: 'hello', protocol: PROTOCOL_VERSION, tuningHash: tuningDataHash(tuning), weapon: 'Pike' });
    for (let i = 0; i < 10; i++) {
      pair.advance(TICK_MS);
      host.tick(IDLE_INTENT);
    }
    expect(refusals).toContainEqual(expect.objectContaining({ type: 'refuse', reason: 'TuningDataMismatch' }));
    expect(events).toContainEqual({ type: 'PlayerLeft', player: 1, tick: 1 });
    expect(host.state!.config.weapons).toEqual(['Arming Sword', 'Arming Sword']);
  });

  it('refuses to start with a Weapon of its own that is not in the roster', () => {
    const pair = createMemoryTransportPair();
    expect(() => createRollbackSession({ role: 'guest', transport: pair.b, tuning, weapon: 'Pike' })).toThrow(/Pike/);
  });
});

describe('Rollback session: Sheathe and Draw', () => {
  const TICKS = 420;
  /** The host Sheathes, runs, Jumps while Sheathed, then Draws; the guest only walks about (no Attacks to cut the script short). */
  const hostScript = (tick: number): Intent => ({
    ...IDLE_INTENT,
    move: tick >= 10 && tick < 330 ? { x: 0.4, z: -1 } : { x: 0, z: 0 },
    sheathe: tick === 10 || tick === 300,
    jump: tick === 150,
  });
  const walker = randomIntents(37);
  const guestScript = (tick: number): Intent => ({ ...walker(tick), attack: false, block: false });

  function offline() {
    let m = createMatch(tuning, { ...MATCH, metered: [0, 1] });
    const hashes = new Map<number, string>();
    const seen: string[] = [];
    for (let t = 1; t <= TICKS; t++) {
      m = stepMatch(m, [hostScript(t), guestScript(t)], tuning);
      const f = m.duel.fighters[0]!;
      for (const e of m.duel.events) if ((e.type === 'Sheathed' || e.type === 'Drawn') && e.fighter === 0) seen.push(e.type);
      if (f.sheathed && f.air && !seen.includes('Jumped Sheathed')) seen.push('Jumped Sheathed');
      if (t % CHECKSUM_INTERVAL === 0) hashes.set(t, hashValue(m));
    }
    return { hashes, seen };
  }

  it('a scripted Sheathe, run, Sheathed Jump and Draw gives the same hashes on reruns and on both peers through Rollbacks', () => {
    const a = offline();
    expect(a.seen).toEqual(['Sheathed', 'Jumped Sheathed', 'Drawn']);
    expect(offline().hashes).toEqual(a.hashes);

    const pair = createMemoryTransportPair({ latencyMs: 50, jitterMs: 30, seed: 4 });
    const s = {
      pair,
      host: createRollbackSession({ role: 'host', transport: pair.a, tuning, match: MATCH }),
      guest: createRollbackSession({ role: 'guest', transport: pair.b, tuning }),
    };
    for (let i = 0; i < 20_000 && Math.min(s.host.confirmedTick, s.guest.confirmedTick) < TICKS; i++) {
      pair.advance(TICK_MS);
      s.host.tick(hostScript(s.host.currentTick + 1));
      s.guest.tick(guestScript(s.guest.currentTick + 1));
    }
    expect(Math.min(s.host.confirmedTick, s.guest.confirmedTick)).toBeGreaterThanOrEqual(TICKS);
    expect(s.guest.stats.rollbacks + s.host.stats.rollbacks).toBeGreaterThan(0);
    for (const [tick, hash] of a.hashes) {
      expect(s.host.checksumAt(tick), `host @${tick}`).toBe(hash);
      expect(s.guest.checksumAt(tick), `guest @${tick}`).toBe(hash);
    }
  });
});
