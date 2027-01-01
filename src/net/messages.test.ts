import { describe, expect, it } from 'vitest';
import { loadTuningData, MAX_WIRE_GRADE, withWeapon, type TuningData } from '../tuning';
import { swordWhirls } from '../sim/whirlwindWeapons.testdata';
import { attack, createInitialState, createMatch, duelPlacements, hold, wait, walk, type SimState, IDLE_INTENT, MAX_TEAM_SIZE, NO_MODS, runDuel, storedMods, stepMatch, throwTimings, withThrowable, type Intent, type MatchState } from '../sim';
import { aiDifficulty, createAiController, FLOOR_DIFFICULTY, lineupAis, lineupMatch, runControllers, scriptedController, type Controller, type Lineup } from '../controllers';
import { resolveTroop } from '../sim/delver';
import { isPoolAiMemory, isQuirkList, MAX_QUIRKS, parseNetMessage, PROTOCOL_VERSION } from './messages';

const tuning = swordWhirls(loadTuningData());

/** A real, mid-Duel Match state, as a host would send it in a resync. */
function matchState(): MatchState {
  let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
  for (let t = 0; t < 40; t++) m = stepMatch(m, [{ ...IDLE_INTENT, attack: t === 0 }, IDLE_INTENT], tuning);
  return JSON.parse(JSON.stringify(m)) as MatchState;
}

/** A Match state caught mid-Kick (a Recovery that has whiffed for a few Ticks), as a host would send it. */
function kickingMatchState(): MatchState {
  let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
  for (let t = 0; t < 40; t++) m = stepMatch(m, [{ ...IDLE_INTENT, kick: t === 0 }, IDLE_INTENT], tuning);
  return JSON.parse(JSON.stringify(m)) as MatchState;
}

/** A Match state caught mid-Whirlwind, held until armed, as a host would send it. */
function whirlingMatchState(): MatchState {
  let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
  const held = Math.ceil(tuning.whirlwind.armSeconds * 60) + 4;
  for (let t = 0; t < held; t++) m = stepMatch(m, [{ ...IDLE_INTENT, special: true }, IDLE_INTENT], tuning);
  return JSON.parse(JSON.stringify(m)) as MatchState;
}

/** A Match state caught mid-Throw, with a dagger spent, as a host would send it. */
function throwingMatchState(): MatchState {
  let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
  // A few Ticks past Release: the dagger is in flight and the Throw is still on.
  const released = throwTimings(tuning, m.duel.fighters[0]!).windUpEnd + 4;
  for (let t = 0; t < released; t++) m = stepMatch(m, [{ ...IDLE_INTENT, throw: t === 0 }, IDLE_INTENT], tuning);
  return JSON.parse(JSON.stringify(m)) as MatchState;
}

const resync = (state: unknown, ai: unknown[] = [null, null]) => ({ type: 'resync', tick: 40, state, ai, streams: [{ player: 0, from: 38, intents: [IDLE_INTENT, IDLE_INTENT, IDLE_INTENT] }] });
/** An Intents message carrying one Player's stream. */
const intents = (list: unknown[], extra: object = {}) => ({ type: 'intents', tick: 3, streams: [{ player: 1, from: 1, intents: list }], acks: [2, 0], ...extra });

describe('Peer message validation', () => {
  it('accepts well-formed messages of every type', () => {
    const valid = [
      { type: 'hello', protocol: 1, tuningHash: 'abcd1234' },
      { type: 'hello', protocol: 1, tuningHash: 'abcd1234', match: { bestOf: 3, distance: 2, interDuelTicks: 60, seed: 9 } },
      { type: 'hello', protocol: 1, tuningHash: 'abcd1234', weapon: 'Halberd', match: { bestOf: 3, weapons: ['Halberd', 'Longsword'] } },
      { type: 'hello', protocol: 1, tuningHash: 'abcd1234', weapon: 'Halberd', match: { bestOf: 3 }, weapons: ['Halberd', 'Longsword', 'Halberd'], player: 2 },
      { type: 'refuse', reason: 'TuningDataMismatch', tuningHash: 'abcd1234' },
      intents([IDLE_INTENT, { ...IDLE_INTENT, move: { x: 1, z: 0 }, direction: 'Left', attack: true, face: 1.5 }, { ...IDLE_INTENT, kick: true, crouch: false }]),
      { type: 'intents', tick: 9, streams: [{ player: 0, from: 5, intents: [IDLE_INTENT] }, { player: 2, from: 4, intents: [] }], acks: [9, 7, 6, 0], dropped: [{ player: 3, tick: 8 }] },
      { type: 'intents', tick: 0, streams: [], acks: [] },
      { type: 'checksum', tick: 30, hash: 'abcd1234' },
      { type: 'resyncRequest', tick: 30 },
      { type: 'ping', sent: 12.5 },
      { type: 'pong', sent: 12.5 },
      { type: 'pong', sent: 12.5, lag: 3.2 },
      resync(matchState()),
      resync(kickingMatchState()),
      resync(throwingMatchState()),
    ];
    for (const m of valid) expect(parseNetMessage(m), JSON.stringify(m).slice(0, 80)).toEqual(m);
  });

  it('refuses a hello whose Match options are malformed', () => {
    for (const match of [{}, { bestOf: 0 }, { bestOf: 2.5 }, { bestOf: 3, distance: 'far' }, { bestOf: 3, interDuelTicks: 0 }, { bestOf: 3, seed: 'x' }, { bestOf: 3, weapons: [] }, { bestOf: 3, weapons: [1, 2] }]) {
      expect(parseNetMessage({ type: 'hello', protocol: 1, tuningHash: 'abcd1234', match })).toBeNull();
    }
    expect(parseNetMessage({ type: 'hello', protocol: 1, tuningHash: 'abcd1234', weapon: 7 })).toBeNull();
  });

  it('refuses a hello naming a Player or picks beyond four Players', () => {
    const hello = { type: 'hello', protocol: 1, tuningHash: 'abcd1234' };
    for (const extra of [{ player: 4 }, { player: -1 }, { player: 1.5 }, { weapons: [] }, { weapons: ['a', 'b', 'c', 'd', 'e'] }, { weapons: [1, 2] }]) {
      expect(parseNetMessage({ ...hello, ...extra }), JSON.stringify(extra)).toBeNull();
    }
  });

  it('refuses malformed Intents streams, acks and dropped Players', () => {
    for (const extra of [
      { streams: [{ player: 4, from: 1, intents: [] }] },
      { streams: [{ player: 1, from: -1, intents: [] }] },
      { streams: [{ player: 1, from: 1, intents: [] }, { player: 1, from: 2, intents: [] }] },
      { streams: null },
      { acks: [1, 2, 3, 4, 5] },
      { acks: [-1] },
      { acks: undefined },
      { tick: 'now' },
      { dropped: [{ player: 1, tick: 0 }] },
      { dropped: [{ player: 9, tick: 3 }] },
      { dropped: {} },
    ]) {
      expect(parseNetMessage({ ...intents([IDLE_INTENT]), ...extra }), JSON.stringify(extra)).toBeNull();
    }
  });

  it('refuses an Intent whose kick is not a boolean', () => {
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, kick: 'yes' }]))).toBeNull();
  });

  it('carries the Kick Action and the kicking leg through a resync', () => {
    const state = kickingMatchState();
    expect(state.duel.fighters[0]!.action.kind).toBe('Kick');
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
  });

  it('refuses an Intent whose special is not a boolean, and accepts one that holds the Special button', () => {
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, special: 1 }]))).toBeNull();
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, special: true }]))).toEqual(intents([{ ...IDLE_INTENT, special: true }]));
  });

  it('carries a Whirlwind Action held until armed through a resync', () => {
    const state = whirlingMatchState();
    const action = state.duel.fighters[0]!.action;
    expect(action.kind).toBe('Whirlwind');
    expect(action.kind === 'Whirlwind' && action.armed).toBe(true);
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
  });

  it('carries a wave charging and one in flight through a resync, and refuses malformed ones', () => {
    const t = withWeapon(tuning, { special: 'Crescent Wave' });
    let m = createMatch(t, { bestOf: 3, distance: 6, seed: 3 });
    const caught = (intent: Partial<Intent>, kept: (m: MatchState) => boolean): MatchState => {
      for (let n = 0; n < 90 && !kept(m); n++) m = stepMatch(m, [{ ...IDLE_INTENT, ...intent }, IDLE_INTENT], t);
      expect(kept(m)).toBe(true);
      return JSON.parse(JSON.stringify(m)) as MatchState;
    };
    const sight = { from: { x: 0, y: 2, z: 0 }, dir: { x: 0, y: 0, z: 1 } };
    const charging = caught({ special: true, sight }, (s) => { const a = s.duel.fighters[0]!.action; return a.kind === 'Attack' && a.wave?.ticks === 60; });
    const flying = caught({}, (s) => s.duel.daggers.length === 1);
    for (const state of [charging, flying]) expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const but = (more: object) => {
      const copy = JSON.parse(JSON.stringify(flying)) as { duel: { daggers: { wave: object }[] } };
      Object.assign(copy.duel.daggers[0]!.wave, more);
      return parseNetMessage(resync(copy));
    };
    expect(but({ span: [0, 3] })).not.toBeNull();
    for (const more of [{ swing: 'Overhead' }, { span: [3, 1] }, { span: [0] }, { span: [0, 1, 2] }, { span: [-1, 2] }, { span: [0, 1.5] }]) expect(but(more), JSON.stringify(more)).toBeNull();
  });

  it('carries a card stuck in a Fighter through a resync, and refuses a malformed one', () => {
    let m = createMatch(tuning, { bestOf: 3, distance: 4, seed: 3, throwables: ['Explosive Ace', null] });
    for (let n = 0; n < 300 && !m.duel.lodged; n++) m = stepMatch(m, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning);
    const state = JSON.parse(JSON.stringify(m)) as MatchState;
    expect(state.duel.lodged![0]!.on).toMatchObject({ fighter: 1 });
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const but = (more: object) => parseNetMessage(resync({ ...state, duel: { ...state.duel, lodged: [{ ...state.duel.lodged![0]!, ...more }] } } as MatchState));
    for (const more of [{ since: -1 }, { dagger: {} }, { on: {} }, { on: { fighter: 1, joint: 'tail', offset: { x: 0, y: 0, z: 0 } } }, { on: { fighter: 1 } }]) expect(but(more), JSON.stringify(more)).toBeNull();
  });

  it('carries a cast, its cards in flight and their own Slow through a resync, and refuses malformed ones', () => {
    const t = withWeapon(tuning, { special: 'Royal Flush' });
    let m = createMatch(t, { bestOf: 3, distance: 6, seed: 3 });
    const [a, b] = m.duel.fighters.map((f) => f.position) as [{ x: number; z: number }, { x: number; z: number }];
    const sight = { from: { x: a.x, y: 1.3, z: a.z }, dir: { x: (b.x - a.x) / 6, y: 0, z: (b.z - a.z) / 6 } };
    const caught = (kept: (m: MatchState) => boolean): MatchState => {
      for (let n = 0; n < 90 && !kept(m); n++) m = stepMatch(m, [{ ...IDLE_INTENT, special: true, sight }, IDLE_INTENT], t);
      expect(kept(m)).toBe(true);
      return JSON.parse(JSON.stringify(m)) as MatchState;
    };
    const casting = caught((s) => s.duel.fighters[0]!.action.kind === 'Cast');
    expect(casting.duel.fighters[0]!.action).toEqual({ kind: 'Cast', phase: 'Wind-up', name: 'Royal Flush', sight });
    const flying = caught((s) => s.duel.daggers.length === 5);
    const slowed = caught((s) => s.duel.fighters[1]!.slow !== undefined);
    expect(slowed.duel.fighters[1]!.slow).toHaveProperty('factor');
    for (const state of [casting, flying, slowed]) expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const bad = (state: MatchState, change: (s: { duel: { fighters: Record<string, unknown>[]; daggers: Record<string, unknown>[] } }) => void) => {
      const copy = JSON.parse(JSON.stringify(state));
      change(copy);
      return parseNetMessage(resync(copy));
    };
    for (const more of [{ name: '' }, { name: undefined }, { phase: 'Spin' }, { heading: 1 }, { sight: 1 }]) expect(bad(casting, (s) => Object.assign(s.duel.fighters[0]!.action as object, more)), JSON.stringify(more)).toBeNull();
    for (const shot of [-1, 0.5, '1', null]) expect(bad(flying, (s) => (s.duel.daggers[0]!.shot = shot)), `shot ${shot}`).toBeNull();
    // A later round says when the first left.
    const later = caught((s) => s.duel.daggers.some((d) => d.castAt !== undefined));
    expect(parseNetMessage(resync(later))).toEqual(resync(later));
    for (const castAt of [-1, 0.5, '1', null]) expect(bad(later, (s) => (s.duel.daggers[0]!.castAt = castAt)), `castAt ${castAt}`).toBeNull();
    for (const factor of [0, 1.1, -1, '0.5', null]) expect(bad(slowed, (s) => (s.duel.fighters[1]!.slow = { ticks: 5, factor })), `factor ${factor}`).toBeNull();
  });

  it('carries whom a Flèche has run through, and a Riposte open and one thrust, through a resync, and refuses malformed ones', () => {
    const play = (distance: number, weapons: string[], intents: (m: MatchState) => Partial<Intent>[], kept: (m: MatchState) => boolean): MatchState => {
      let m = createMatch(tuning, { bestOf: 3, distance, seed: 3, arena: 'circle', weapons });
      for (let n = 0; n < 200 && !kept(m); n++) m = stepMatch(m, intents(m).map((i) => ({ ...IDLE_INTENT, ...i })), tuning);
      expect(kept(m)).toBe(true);
      return JSON.parse(JSON.stringify(m)) as MatchState;
    };
    const bad = (state: MatchState, change: (f: Record<string, unknown> & { action: Record<string, unknown> }) => void) => {
      const copy = JSON.parse(JSON.stringify(state));
      change(copy.duel.fighters[0]);
      return parseNetMessage(resync(copy));
    };
    const through = play(3, ['Rapier', 'Longsword'], () => [{ special: true }, {}], (m) => { const a = m.duel.fighters[0]!.action; return a.kind === 'Cast' && a.struck !== undefined; });
    expect(through.duel.fighters[0]!.action).toMatchObject({ struck: [1] });
    // It Blocks until a blade meets its Block, then thrusts.
    const guard = (m: MatchState): Partial<Intent>[] => [m.duel.fighters[0]!.riposte === undefined ? { block: true, direction: 'Overhead' } : { attack: m.duel.tick % 2 === 0, direction: 'Thrust' }, { attack: m.duel.tick === 0, direction: 'Overhead' }];
    const open = play(1.4, ['Rapier', 'Longsword'], guard, (m) => m.duel.fighters[0]!.riposte !== undefined);
    const thrust = play(1.4, ['Rapier', 'Longsword'], guard, (m) => { const a = m.duel.fighters[0]!.action; return a.kind === 'Attack' && a.riposte !== undefined; });
    for (const state of [through, open, thrust]) expect(parseNetMessage(resync(state))).toEqual(resync(state));
    for (const struck of [1, [-1], [0.5], ['1'], null]) expect(bad(through, (f) => (f.action.struck = struck)), `struck ${struck}`).toBeNull();
    for (const riposte of [-1, 0.5, '1', null]) expect(bad(open, (f) => (f.riposte = riposte)), `open ${riposte}`).toBeNull();
    for (const riposte of [0, -1, '1', null]) expect(bad(thrust, (f) => (f.action.riposte = riposte)), `thrust ${riposte}`).toBeNull();
  });

  it('carries a Rear Stab through a resync, and refuses a malformed one', () => {
    const m = createMatch(tuning, { bestOf: 3, distance: 3, seed: 3, arena: 'circle' });
    const withRear = (rear: unknown) => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, action: { kind: 'Attack', direction: 'Thrust', phase: 'Wind-up', landed: false, rear } } : f)) } }) as unknown as MatchState;
    expect(parseNetMessage(resync(withRear(true)))).toEqual(resync(withRear(true)));
    for (const rear of [false, 1, 'true', null]) expect(parseNetMessage(resync(withRear(rear))), `rear ${rear}`).toBeNull();
  });

  it('carries both ends of a hook\'s rope through a resync, and refuses half a rope or a malformed one', () => {
    let m = createMatch(tuning, { bestOf: 3, distance: 9, seed: 3, arena: 'circle', throwables: ['Grappling Hook', 'Throwing Knives'] });
    const until = (kept: (m: MatchState) => boolean): MatchState => {
      for (let n = 0; n < 200 && !kept(m); n++) m = stepMatch(m, [{ ...IDLE_INTENT, throw: true }, IDLE_INTENT], tuning);
      expect(kept(m)).toBe(true);
      return JSON.parse(JSON.stringify(m)) as MatchState;
    };
    const rope = (s: MatchState) => (s.duel.fighters[0]!.action.kind === 'Throw' ? s.duel.fighters[0]!.action.rope : undefined);
    const flying = until((s) => rope(s) !== undefined);
    const hauling = until((s) => rope(s)?.with !== undefined);
    for (const state of [flying, hauling]) expect(parseNetMessage(resync(state))).toEqual(resync(state));
    expect(hauling.duel.fighters[1]!.hookedBy).toBe(0);
    const edited = (state: MatchState, i: number, edit: (f: { action: Record<string, unknown>; hookedBy?: unknown }) => void) => {
      const copy = JSON.parse(JSON.stringify(state)) as { duel: { fighters: { action: Record<string, unknown> }[] } };
      edit(copy.duel.fighters[i]!);
      return parseNetMessage(resync(copy));
    };
    for (const bad of [{ with: 0 }, { with: 7 }, { with: 1.5 }, { with: '1' }, { with: 1, stray: 1 }, {}, 'x']) expect(edited(hauling, 0, (f) => (f.action.rope = bad)), JSON.stringify(bad)).toBeNull();
    for (const bad of [1, 7, -1, 'x', undefined]) expect(edited(hauling, 1, (f) => (f.hookedBy = bad)), String(bad)).toBeNull();
    expect(edited(flying, 1, (f) => (f.hookedBy = 0))).toBeNull();
  });

  it('carries both sides of a hold and a thrown body through a resync, and refuses half a hold or a malformed one', () => {
    const t: TuningData = withWeapon(tuning, { special: 'Suplex' });
    let m = createMatch(t, { bestOf: 3, distance: 1, seed: 3, arena: 'circle' });
    const caught = (kept: (m: MatchState) => boolean): MatchState => {
      for (let n = 0; n < 400 && !kept(m); n++) m = stepMatch(m, [{ ...IDLE_INTENT, special: true }, IDLE_INTENT], t);
      expect(kept(m)).toBe(true);
      return JSON.parse(JSON.stringify(m)) as MatchState;
    };
    const phase = (s: MatchState, p: string) => s.duel.fighters[0]!.action.kind === 'Hold' && 'phase' in s.duel.fighters[0]!.action && s.duel.fighters[0]!.action.phase === p;
    const [reaching, lifting, carrying, throwing] = ['Wind-up', 'Lift', 'Carry', 'Throw'].map((p) => caught((s) => phase(s, p))) as [MatchState, MatchState, MatchState, MatchState];
    const flying = caught((s) => s.duel.fighters[1]!.thrown !== undefined);
    for (const state of [reaching, lifting, carrying, throwing, flying]) expect(parseNetMessage(resync(state))).toEqual(resync(state));
    expect(flying.duel.fighters[1]!.thrown).toEqual({ by: 0, damage: 30, from: 0 });
    const bad = (state: MatchState, i: number, more: object) => {
      const copy = JSON.parse(JSON.stringify(state)) as { duel: { fighters: { action: object }[] } };
      Object.assign(copy.duel.fighters[i]!.action, more);
      return parseNetMessage(resync(copy));
    };
    // The Holder's: a name, a phase, someone just while it has them, a count just while it carries.
    for (const more of [{ name: '' }, { role: 'Both' }, { phase: 'Spin' }, { with: undefined }, { with: 1.5 }, { with: 0 }, { with: 7 }, { with: '1' }, { carried: undefined }, { carried: -1 }, { phase: 'Lift' }, { stray: 1 }]) expect(bad(carrying, 0, more), JSON.stringify(more)).toBeNull();
    expect(bad(reaching, 0, { with: 1 })).toBeNull();
    expect(bad(reaching, 0, { carried: 1 })).toBeNull();
    // Whom its reach is passing over as they duck.
    expect(bad(reaching, 0, { ducking: [1] })).not.toBeNull();
    for (const ducking of [1, [-1], ['1'], null]) expect(bad(reaching, 0, { ducking }), `ducking ${ducking}`).toBeNull();
    // The held one's, and one that does not answer the other.
    for (const more of [{ with: 1 }, { with: undefined }, { phase: 'Lift' }, { name: 'Hook and Fling' }, { role: 'Holder', phase: 'Lift' }]) expect(bad(carrying, 1, more), JSON.stringify(more)).toBeNull();
    for (const i of [0, 1]) {
      const half = JSON.parse(JSON.stringify(carrying)) as { duel: { fighters: { action: object }[] } };
      half.duel.fighters[i]!.action = { kind: 'Idle' };
      expect(parseNetMessage(resync(half)), `without Fighter ${i}'s side`).toBeNull();
    }
    for (const thrown of [{ by: 1, damage: 1, from: 0 }, { by: 5, damage: 1, from: 0 }, { by: 0, damage: -1, from: 0 }, { by: 0, damage: 1 }, { by: 0, damage: 1, from: 0, more: 1 }, null]) {
      const copy = JSON.parse(JSON.stringify(flying)) as { duel: { fighters: { thrown?: unknown }[] } };
      copy.duel.fighters[1]!.thrown = thrown;
      expect(parseNetMessage(resync(copy)), JSON.stringify(thrown)).toBeNull();
    }
    expect(flying.duel.fighters[1]!.bowled).toBe(true);
    for (const more of [{ bowled: false }, { knockedBy: undefined }]) {
      const copy = JSON.parse(JSON.stringify(flying)) as { duel: { fighters: object[] } };
      Object.assign(copy.duel.fighters[1]!, more);
      expect(parseNetMessage(resync(copy)), JSON.stringify(more)).toBeNull();
    }
  });

  it("carries a Player's plain inventory through a resync, and refuses one that is not plain or not a Player's", () => {
    const m = createMatch(tuning, { bestOf: 3, seed: 3, metered: [0] });
    const state = () => JSON.parse(JSON.stringify(m)) as { duel: { fighters: { inventory?: { plain?: boolean } }[] } };
    expect(parseNetMessage(resync(state() as unknown as MatchState))).not.toBeNull();
    const rich = state();
    delete rich.duel.fighters[0]!.inventory!.plain;
    expect(parseNetMessage(resync(rich as unknown as MatchState))).toBeNull();
    const ai = state();
    ai.duel.fighters[1]!.inventory = ai.duel.fighters[0]!.inventory!;
    expect(parseNetMessage(resync(ai as unknown as MatchState))).toBeNull();
  });

  it("carries a Player's Rage through a resync, and refuses it malformed or on a Fighter that is not metered", () => {
    const m = stepMatch(createMatch(tuning, { bestOf: 3, seed: 3, metered: [0] }), [{ ...IDLE_INTENT, special: true }, IDLE_INTENT], tuning);
    const state = () => JSON.parse(JSON.stringify(m)) as { config: { metered?: number[] }; duel: { fighters: { rage?: unknown }[] } };
    expect(state().duel.fighters[0]!.rage).toEqual({ points: 0, held: true });
    expect(parseNetMessage(resync(state()))).toEqual(resync(state()));
    for (const rage of [{ points: -1 }, {}, { points: 1, idle: 0 }, { points: 1, held: false }, null]) {
      const bad = state();
      bad.duel.fighters[0]!.rage = rage;
      expect(parseNetMessage(resync(bad)), JSON.stringify(rage)).toBeNull();
    }
    const other = state();
    other.duel.fighters[1]!.rage = { points: 1 };
    expect(parseNetMessage(resync(other))).toBeNull();
  });

  it('carries a Whirlwind Spin with its heading through a resync, and refuses a Spin or Recovery without one', () => {
    let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
    const held = Math.ceil(tuning.whirlwind.armSeconds * 60) + 2;
    for (let t = 0; t < held + 10; t++) m = stepMatch(m, [{ ...IDLE_INTENT, special: t < held }, IDLE_INTENT], tuning);
    const state = JSON.parse(JSON.stringify(m)) as MatchState;
    const action = state.duel.fighters[0]!.action;
    expect(action.kind === 'Whirlwind' && action.phase).toBe('Spin');
    expect(action.kind === 'Whirlwind' && typeof action.heading).toBe('number');
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const without = JSON.parse(JSON.stringify(state)) as MatchState;
    const a = without.duel.fighters[0]!.action as { heading?: number };
    delete a.heading;
    expect(parseNetMessage(resync(without))).toBeNull();
    a.heading = Number.NaN;
    expect(parseNetMessage(resync(without))).toBeNull();
  });

  it('carries a Whirlwind\'s hit set through a resync, and refuses a malformed one', () => {
    let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
    const held = Math.ceil(tuning.whirlwind.armSeconds * 60) + 2;
    for (let t = 0; t < held + 10; t++) m = stepMatch(m, [{ ...IDLE_INTENT, special: t < held }, IDLE_INTENT], tuning);
    const state = JSON.parse(JSON.stringify(m)) as MatchState;
    expect(state.duel.fighters[0]!.action.kind === 'Whirlwind' && state.duel.fighters[0]!.action.phase).toBe('Spin');
    // The Simulation's own hit set is checked in whirlwindContact.test.ts; here only that the wire carries one (and only a sound one).
    (state.duel.fighters[0]!.action as { met?: unknown }).met = { turn: 0, fighters: [1] };
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const bad = (met: unknown): unknown => {
      const copy = JSON.parse(JSON.stringify(state)) as MatchState;
      (copy.duel.fighters[0]!.action as { met?: unknown }).met = met;
      return parseNetMessage(resync(copy));
    };
    const turn = (state.duel.fighters[0]!.action as { turn: number }).turn;
    expect(bad({ turn, fighters: [1] })).not.toBeNull();
    // The hit set belongs to a turn the Whirlwind has reached, never a later one.
    expect(bad({ turn: turn + 1, fighters: [1] })).toBeNull();
    expect(bad({ turn, fighters: [1, 1] })).toBeNull();
    expect(bad({ turn, fighters: [-1] })).toBeNull();
    expect(bad({ turn: 1.5, fighters: [1] })).toBeNull();
    expect(bad({ turn, fighters: 1 })).toBeNull();
    expect(bad({ fighters: [1] })).toBeNull();
    expect(bad(3)).toBeNull();
  });

  it('refuses a Whirlwind Action with an Overhead direction or a bad phase', () => {
    const state = whirlingMatchState();
    const withAction = (patch: object): unknown => {
      const copy = JSON.parse(JSON.stringify(state)) as MatchState;
      (copy.duel.fighters[0] as { action: unknown }).action = { ...copy.duel.fighters[0]!.action, ...patch };
      return resync(copy);
    };
    expect(parseNetMessage(withAction({ direction: 'Overhead' }))).toBeNull();
    expect(parseNetMessage(withAction({ phase: 'Release' }))).toBeNull();
  });

  it('refuses a Whirlwind hit set in the Wind-up, which has no turn to meet anyone in', () => {
    const state = whirlingMatchState();
    const copy = JSON.parse(JSON.stringify(state)) as MatchState;
    (copy.duel.fighters[0] as { action: unknown }).action = { ...copy.duel.fighters[0]!.action, phase: 'Wind-up', met: { turn: 0, fighters: [1] } };
    expect(parseNetMessage(resync(copy))).toBeNull();
  });

  it('refuses an Intent whose throw is not a boolean', () => {
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, throw: 1 }]))).toBeNull();
  });

  it('refuses an Intent whose sheathe is not a boolean, and accepts one that Sheathes', () => {
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, sheathe: 'yes' }]))).toBeNull();
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, sheathe: true }]))).toEqual(intents([{ ...IDLE_INTENT, sheathe: true }]));
  });

  it('carries the Throw Action and the dagger count through a resync', () => {
    const state = throwingMatchState();
    expect(state.duel.fighters[0]!.action.kind).toBe('Throw');
    expect(state.duel.fighters[0]!.daggers).toBe(tuning.dagger.count - 1);
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
  });

  it('carries a Sheathe, and then a Sheathed Fighter, through a resync', () => {
    let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
    for (let t = 0; t < 10; t++) m = stepMatch(m, [{ ...IDLE_INTENT, sheathe: t === 0 }, IDLE_INTENT], tuning);
    const sheathing = JSON.parse(JSON.stringify(m)) as MatchState;
    expect(sheathing.duel.fighters[0]!.action.kind).toBe('Sheathe');
    expect(parseNetMessage(resync(sheathing))).toEqual(resync(sheathing));
    for (let t = 0; t < 120; t++) m = stepMatch(m, [IDLE_INTENT, IDLE_INTENT], tuning);
    const sheathed = JSON.parse(JSON.stringify(m)) as MatchState;
    expect(sheathed.duel.fighters[0]!.sheathed).toBe(true);
    expect(parseNetMessage(resync(sheathed))).toEqual(resync(sheathed));
  });

  it('carries a dagger in flight through a resync, and refuses a malformed one', () => {
    const state = throwingMatchState();
    const [dagger] = state.duel.daggers;
    expect(dagger).toBeDefined();
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const withDaggers = (daggers: unknown) => resync({ ...state, duel: { ...state.duel, daggers } });
    for (const bad of [undefined, 'one', [{ ...dagger, owner: -1 }], [{ ...dagger, team: 2 }], [{ ...dagger, position: { x: 0 } }], [{ ...dagger, velocity: undefined }], [{ ...dagger, ticks: 1.5 }], [{ ...dagger, thrownAt: 'now' }]])
      expect(parseNetMessage(withDaggers(bad))).toBeNull();
  });

  it('carries a Knockdown through a resync, and refuses a malformed one', () => {
    const state = matchState();
    const down = (action: unknown) => ({ ...state, duel: { ...state.duel, fighters: [{ ...state.duel.fighters[0]!, action }, ...state.duel.fighters.slice(1)] } });
    for (const good of [
      { kind: 'Knockdown', phase: 'Falling', ticks: 0, guard: null },
      { kind: 'Knockdown', phase: 'Down', ticks: 12, guard: 'Left' },
      { kind: 'Knockdown', phase: 'Rising', ticks: 0, guard: 'Thrust' },
    ]) expect(parseNetMessage(resync(down(good)))).toEqual(resync(down(good)));
    for (const bad of [
      { kind: 'Knockdown', phase: 'Lying', ticks: 0, guard: null },
      { kind: 'Knockdown', phase: 'Down', ticks: -1, guard: null },
      { kind: 'Knockdown', phase: 'Down', ticks: 1, guard: 'Sideways' },
      { kind: 'Knockdown', phase: 'Down', ticks: 1 },
    ]) expect(parseNetMessage(resync(down(bad)))).toBeNull();
  });

  it("carries a blade Hit's Stagger and the side it came from through a resync, and refuses a malformed one", () => {
    const state = matchState();
    const staggered = (action: unknown) => ({ ...state, duel: { ...state.duel, fighters: [{ ...state.duel.fighters[0]!, action }, ...state.duel.fighters.slice(1)] } });
    for (const good of [
      { kind: 'Stagger', cause: 'Hit', from: 'Left' },
      { kind: 'Stagger', cause: 'Hit', from: 'Thrust' },
      { kind: 'Stagger', cause: 'Hit' },
      { kind: 'Stagger', cause: 'Blocked' },
    ]) expect(parseNetMessage(resync(staggered(good)))).toEqual(resync(staggered(good)));
    for (const bad of [
      { kind: 'Stagger', cause: 'Hit', from: 'Sideways' },
      { kind: 'Stagger', cause: 'Hit', from: null },
      { kind: 'Stagger', cause: 'Blocked', from: 'Left' },
    ]) expect(parseNetMessage(resync(staggered(bad)))).toBeNull();
  });

  it('carries a Slide through a resync, and refuses a malformed one', () => {
    const state = matchState();
    const slide = (v: unknown) => ({ ...state, duel: { ...state.duel, fighters: [{ ...state.duel.fighters[0]!, slide: v }, ...state.duel.fighters.slice(1)] } });
    const sliding = slide({ vx: 1.5, vz: -2, ticks: 7 });
    expect(parseNetMessage(resync(sliding))).toEqual(resync(sliding));
    expect(parseNetMessage(resync(slide({ vx: 1.5, vz: -2 })))).toBeNull();
    expect(parseNetMessage(resync(slide({ vx: 'fast', vz: 0, ticks: 3 })))).toBeNull();
    expect(parseNetMessage(resync(slide({ vx: 0, vz: 0, ticks: -1 })))).toBeNull();
  });

  it('carries a Slow through a resync, and refuses a malformed one', () => {
    const state = matchState();
    const slow = (v: unknown) => ({ ...state, duel: { ...state.duel, fighters: [{ ...state.duel.fighters[0]!, slow: v }, ...state.duel.fighters.slice(1)] } });
    const slowed = slow({ ticks: 120 });
    expect(parseNetMessage(resync(slowed))).toEqual(resync(slowed));
    expect(parseNetMessage(resync(slow({})))).toBeNull();
    expect(parseNetMessage(resync(slow({ ticks: -1 })))).toBeNull();
    expect(parseNetMessage(resync(slow({ ticks: 'long' })))).toBeNull();
  });

  it("carries a Death's cut through a resync, and refuses a malformed one", () => {
    // A real cutting Death (a killing Overhead), on Fighter 1 of a real Match state.
    const felled = runDuel(withWeapon(tuning, { damage: 10_000 }), { distance: 1.3, a: attack('Overhead'), b: [] }).final.fighters[1]!;
    const m = matchState();
    const state = JSON.parse(JSON.stringify({ ...m, duel: { ...m.duel, fighters: [m.duel.fighters[0], { ...m.duel.fighters[1]!, hp: 0, death: felled.death }] } })) as MatchState;
    const death = state.duel.fighters[1]!.death!;
    expect(death.blow!.cut).toBeDefined();
    expect(parseNetMessage(resync(state))).toEqual(resync(state));
    const cut = death.blow!.cut!;
    const withCut = (c: unknown) => ({ ...state, duel: { ...state.duel, fighters: [state.duel.fighters[0], { ...state.duel.fighters[1]!, death: { ...death, blow: { ...death.blow, cut: c } } }] } });
    for (const bad of [
      null,
      {},
      { ...cut, hilt: undefined },
      { ...cut, tip: { x: 0, y: 'up', z: 0 } },
      { ...cut, tip: cut.hilt },
      { ...cut, travel: { x: 0, y: 0, z: 0 } },
      { ...cut, travel: { x: 2, y: 0, z: 0 } },
    ]) expect(parseNetMessage(resync(withCut(bad)))).toBeNull();
    const thrust = { ...state, duel: { ...state.duel, fighters: [state.duel.fighters[0], { ...state.duel.fighters[1]!, death: { ...death, blow: { ...death.blow, direction: 'Thrust' } } }] } };
    expect(parseNetMessage(resync(thrust))).toBeNull();
  });

  it('refuses a resync whose Match state is malformed', () => {
    const good = matchState();
    const fighter = good.duel.fighters[0]!;
    const withFighter = (f: unknown) => ({ ...good, duel: { ...good.duel, fighters: [f, good.duel.fighters[1]] } });
    const broken: unknown[] = [
      {},
      null,
      { ...good, tick: 'late' },
      { ...good, score: [1] },
      { ...good, arena: undefined },
      { ...good, arena: '' },
      { ...good, config: { ...good.config, bestOf: -1 } },
      { ...good, config: { ...good.config, weapons: undefined } },
      { ...good, config: { ...good.config, weapons: ['Halberd'] } },
      { ...good, status: { status: 'Paused' } },
      { ...good, duel: { ...good.duel, fighters: [fighter] } },
      { ...good, duel: { ...good.duel, rng: {} } },
      { ...good, duel: { ...good.duel, duel: { status: 'Over' } } },
      withFighter({ ...fighter, hp: '100' }),
      withFighter({ ...fighter, weapon: undefined }),
      withFighter({ ...fighter, position: { x: 0 } }),
      withFighter({ ...fighter, action: { kind: 'Dance' } }),
      withFighter({ ...fighter, action: { kind: 'Attack', direction: 'Overhead', phase: 'Twirl', landed: false } }),
      withFighter({ ...fighter, action: { kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false, charge: -1 } }),
      withFighter({ ...fighter, action: { kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false, charge: 2.5 } }),
      withFighter({ ...fighter, action: { kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false, charge: '90' } }),
      withFighter({ ...fighter, action: { kind: 'Stagger', cause: 'Tired' } }),
      withFighter({ ...fighter, action: { kind: 'Punch', hand: 'both', phase: 'Release', landed: false } }),
      withFighter({ ...fighter, action: { kind: 'Punch', hand: 'left', phase: 'Release' } }),
      withFighter({ ...fighter, punchSlow: { slowed: 3 } }),
      withFighter({ ...fighter, punchSlow: { slowed: 3, rest: -1 } }),
      withFighter({ ...fighter, action: { kind: 'Kick', phase: 'Twirl', landed: false } }),
      withFighter({ ...fighter, action: { kind: 'Kick', phase: 'Release' } }),
      withFighter({ ...fighter, action: { kind: 'Kick', phase: 'Recovery', landed: false, whiff: -1 } }),
      withFighter({ ...fighter, action: { kind: 'Throw', phase: 'Twirl', startTick: 3 } }),
      withFighter({ ...fighter, action: { kind: 'Throw', phase: 'Release' } }),
      withFighter({ ...fighter, action: { kind: 'Throw', phase: 'Release', startTick: -1 } }),
      withFighter({ ...fighter, daggers: undefined }),
      withFighter({ ...fighter, sheathed: undefined }),
      withFighter({ ...fighter, sheathed: 'yes' }),
      withFighter({ ...fighter, daggers: -1 }),
      withFighter({ ...fighter, daggers: 1.5 }),
      withFighter({ ...fighter, kickLeg: undefined }),
      withFighter({ ...fighter, kickLeg: { knee: { x: 0, y: 0, z: 0 } } }),
      withFighter({ ...fighter, motion: { name: 'Idle', tick: -1 } }),
      withFighter({ ...fighter, blade: { hilt: { x: 0, y: 0, z: 0 } } }),
      withFighter({ ...fighter, gait: undefined }),
      withFighter({ ...fighter, gait: { left: fighter.gait.left } }),
      withFighter({ ...fighter, gait: { ...fighter.gait, left: { planted: { x: 0 }, step: null } } }),
      withFighter({ ...fighter, gait: { ...fighter.gait, right: { planted: { x: 0, z: 0 }, step: { tick: -1, target: { x: 0, z: 0 } } } } }),
      withFighter({ ...fighter, gait: { ...fighter.gait, right: { planted: { x: 0, z: 0 }, step: { tick: 2, target: 'there' } } } }),
    ];
    for (const state of broken) expect(parseNetMessage(resync(state)), JSON.stringify(state)?.slice(0, 120)).toBeNull();
    // A spinning Flail's Attack carries its Spin-up charge, a whole number of Ticks.
    const spinning = withFighter({ ...fighter, action: { kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false, charge: 40 } });
    expect(parseNetMessage(resync(spinning))).toEqual(resync(spinning));
    expect(parseNetMessage({ ...resync(good), streams: [{ player: 0, from: 1, intents: [{}] }] })).toBeNull();
  });
});

describe('Peer message validation: a swing in a Cartwheel', () => {
  it('accepts a Fighter Cartwheeling with its Wind-up held, and refuses a side, a Motion or a playhead it does not know', () => {
    const swing: Intent = { ...IDLE_INTENT, attack: true, direction: 'Left' };
    let m = createMatch(tuning, { bestOf: 1, seed: 1, distance: 4 });
    const { facing } = m.duel.fighters[0]!;
    for (let t = 0; t < 40; t++) m = stepMatch(m, [t === 30 ? { ...swing, jump: true, cartwheel: true, move: { x: Math.cos(facing), z: -Math.sin(facing) } } : swing, IDLE_INTENT], tuning);
    const state = JSON.parse(JSON.stringify(m));
    const f = state.duel.fighters[0];
    expect([f.action.phase, f.air.wheel, f.motion.wheel?.name]).toEqual(['Wind-up', expect.any(String), expect.any(String)]);
    const send = (fighter: unknown) => parseNetMessage(resync({ ...state, duel: { ...state.duel, fighters: [fighter, state.duel.fighters[1]] } }, [null, null]));
    expect(send(f)).not.toBeNull();
    for (const bad of [{ ...f, air: { ...f.air, wheel: 'Up' } }, { ...f, motion: { ...f.motion, wheel: { ...f.motion.wheel, name: 'Nope' } } }, { ...f, motion: { ...f.motion, wheel: { name: f.motion.wheel.name, tick: 'x' } } }]) expect(send(bad)).toBeNull();
  });
});

describe('Peer message validation: a Disarmed Fighter', () => {
  const good = JSON.parse(JSON.stringify(matchState())) as MatchState;
  const [f, other] = good.duel.fighters as [MatchState['duel']['fighters'][number], MatchState['duel']['fighters'][number]];
  const send = (fighter: unknown) => parseNetMessage(resync({ ...good, duel: { ...good.duel, fighters: [fighter, other] } } as unknown as MatchState));
  const lost = { from: { x: 0, y: 1.2, z: 0.4 }, at: { x: 0, y: 0, z: -3 }, tick: 12 };

  it('carries its Lost Weapon, and refuses a malformed one or one of a Fighter that is not Sheathed', () => {
    const disarmed = { ...f, sheathed: true, lost };
    expect(send(disarmed)).toMatchObject({ state: { duel: { fighters: [{ lost }, {}] } } });
    for (const bad of [null, true, {}, { ...lost, tick: -1 }, { ...lost, tick: 1.5 }, { ...lost, at: { x: 0, z: 0 } }, { ...lost, from: undefined }, { ...lost, from: { x: 0, y: '1', z: 0 } }, { ...lost, by: 1 }])
      expect(send({ ...disarmed, lost: bad }), JSON.stringify(bad)).toBeNull();
    expect(send({ ...disarmed, sheathed: false })).toBeNull();
    expect(send({ ...disarmed, noWeapon: true })).toBeNull();
  });

  it('carries a Bind and a Weapon wrenched away through a resync, and refuses a malformed one', () => {
    const bind = { kind: 'Bind', role: 'Wrench', with: 1, direction: 'Left', chamber: true, torn: true };
    expect(send({ ...f, action: bind })).toMatchObject({ state: { duel: { fighters: [{ action: bind }, {}] } } });
    expect(send({ ...f, sheathed: true, lost: { ...lost, wrenched: true } })).not.toBeNull();
    for (const bad of [{ role: 'Other' }, { with: -1 }, { direction: 'Up' }, { offHand: false }, { chamber: false }, { role: 'Caught', torn: true }]) expect(send({ ...f, action: { ...bind, ...bad } }), JSON.stringify(bad)).toBeNull();
    expect(send({ ...f, sheathed: true, lost: { ...lost, wrenched: false } })).toBeNull();
  });

  it('carries a Primed Blade and a held Special button through a resync, and refuses either malformed', () => {
    const special = { name: 'Primed Blade' };
    expect(send({ ...f, special, specialHeld: true })).toMatchObject({ state: { duel: { fighters: [{ special, specialHeld: true }, {}] } } });
    for (const bad of [false, null, 1]) expect(send({ ...f, specialHeld: bad }), `specialHeld ${bad}`).toBeNull();
    for (const bad of [true, null, 'Primed Blade', {}, { name: 1 }, { name: '' }, { ...special, on: true }]) expect(send({ ...f, special: bad }), JSON.stringify(bad)).toBeNull();
  });

  it('carries a running effect, with its end, its Weapon and the pace of an Attack, through a resync, and refuses any malformed', () => {
    const special = { name: 'Flurry', until: 420, weapon: 'Twin Swords' };
    const swing = (p: object) => ({ ...f, special, action: { kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false, ...p } });
    expect(send(swing({ pace: 1.8 }))).toMatchObject({ state: { duel: { fighters: [{ special, action: { pace: 1.8 } }, {}] } } });
    expect(send({ ...f, special: { name: 'Flurry', until: 420 } })).not.toBeNull();
    for (const bad of [{ until: 1.5 }, { until: -1 }, { until: '9' }, { until: null }, { weapon: '' }, { weapon: 3 }, { until: undefined }]) expect(send({ ...f, special: { ...special, ...bad } }), JSON.stringify(bad)).toBeNull();
    for (const pace of [0, -1, '2', null, Infinity]) expect(send(swing({ pace })), `pace ${pace}`).toBeNull();
    expect(send({ ...f, action: { kind: 'Stagger', cause: 'Hit', from: 'Left', pace: 1.8 } })).not.toBeNull();
    for (const bad of [{ cause: 'Blocked' }, { pace: 0 }]) expect(send({ ...f, action: { kind: 'Stagger', cause: 'Hit', pace: 1.8, ...bad } })).toBeNull();
  });

  it('carries which of the chamberers pressed early, and refuses one that is no chamberer', () => {
    const swing = (p: object) => send({ ...f, action: { kind: 'Attack', direction: 'Left', phase: 'Release', landed: false, ...p } });
    expect(swing({ chamberedBy: [1], chamberedEarly: [1] })).not.toBeNull();
    expect(swing({ chamberedBy: [1] })).not.toBeNull();
    for (const bad of [{ chamberedEarly: [1] }, { chamberedBy: [1], chamberedEarly: [] }, { chamberedBy: [1], chamberedEarly: [0] }, { chamberedBy: [1], chamberedEarly: 1 }, { chamberedBy: [1], chamberedEarly: ['1'] }])
      expect(swing(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('Peer message validation: AI memory in a resync', () => {
  /** A real AI Controller's memory after watching 40 Ticks of a 1 v 2, as the host would send it. */
  function aiMemory(): unknown {
    const ai = createAiController(tuning, 'Normal');
    let m = createMatch(tuning, { bestOf: 1, teams: [0, 1, 1], seed: 3 });
    for (let t = 0; t < 40; t++) m = stepMatch(m, [{ ...IDLE_INTENT, attack: t === 0 }, ai.intent(m.duel, 1)], tuning);
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it('accepts a real AI memory, or null for a Player', () => {
    const m = resync(matchState(), [null, aiMemory()]);
    expect(parseNetMessage(m)).toEqual(m);
  });

  it('refuses malformed AI memory', () => {
    const good = aiMemory() as Record<string, unknown>;
    for (const bad of [42, {}, { ...good, lastTick: 'x' }, { ...good, seen: [{ tick: 1, fighters: [{}] }] }, { ...good, defencePlan: { attacker: 1 } }, { ...good, attackPlan: { direction: 'Overhead' } }, { ...good, tactic: { mode: 'Panic', until: 0 } }, { ...good, feintPlan: { from: 'Up' } }]) {
      expect(parseNetMessage(resync(matchState(), [null, bad])), JSON.stringify(bad).slice(0, 80)).toBeNull();
    }
    expect(parseNetMessage({ ...resync(matchState()), ai: undefined })).toBeNull();
  });
});

describe('Peer message validation: AI Styles and the Stage 1 AI memory (docs/plans/ai-behaviour.md)', () => {
  const withStyle = (style: unknown) => ({
    type: 'hello',
    protocol: 1,
    tuningHash: 'abcd1234',
    match: { bestOf: 3, seed: 4 },
    lineup: [
      { team: 0, pilot: { kind: 'Player', player: 0 } },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Expert', style }, weapon: 'Halberd' },
    ],
    weapons: ['Halberd'],
    player: 0,
  });

  it("a hello's Lineup carries each AI's Style, a string (Tuning Data judges it)", () => {
    for (const style of ['Counter', 'random']) expect(parseNetMessage(withStyle(style))).toEqual(withStyle(style));
    for (const style of [3, null, { name: 'Counter' }]) expect(parseNetMessage(withStyle(style)), JSON.stringify(style)).toBeNull();
  });

  /** An Expert's memory after it broke a held Wind-up (its plans carry the new rolls), as the host would send it. */
  function expertMemory(): Record<string, unknown> {
    const ai = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), holdBreak: 1, whiffCheck: 1, punishFits: 1, lowSwingRead: 1 }, 'Defensive');
    let m = createMatch(tuning, { bestOf: 1, seed: 3, distance: 1.3 });
    for (let t = 0; t < 120; t++) m = stepMatch(m, [{ ...IDLE_INTENT, attack: t >= 10, direction: 'Overhead' }, ai.intent(m.duel, 1)], tuning);
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it('accepts a real Expert memory with its hold-break roll, and refuses malformed new fields', () => {
    const good = expertMemory();
    expect((good.defencePlan as { holdBreak?: unknown }).holdBreak).toEqual({ go: true, at: expect.any(Number) });
    expect(parseNetMessage(resync(matchState(), [null, good]))).toEqual(resync(matchState(), [null, good]));
    const plan = good.defencePlan as Record<string, unknown>;
    const seen = good.seen as { tick: number; fighters: Record<string, unknown>[] }[];
    for (const bad of [
      { ...good, defencePlan: { ...plan, holdBreak: { go: 'yes', at: 3 } } },
      { ...good, defencePlan: { ...plan, reads: 1 } },
      { ...good, seen: seen.map((o) => ({ ...o, fighters: o.fighters.map((f) => ({ ...f, pitch: 'down' })) })) },
    ]) {
      expect(parseNetMessage(resync(matchState(), [null, bad]))).toBeNull();
    }
  });

  it("accepts a real team-playing Expert's memory (AI Stage 2) and refuses malformed team rolls", () => {
    const ai = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), teamwork: 1 });
    const ally = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), teamwork: 1 });
    let m = createMatch(tuning, { bestOf: 1, seed: 3, teams: [1, 0, 0] });
    for (let t = 0; t < 150; t++) m = stepMatch(m, [IDLE_INTENT, ai.intent(m.duel, 1), ally.intent(m.duel, 2)], tuning);
    const good = JSON.parse(JSON.stringify(ai.save!())) as Record<string, unknown>;
    expect((good.strafe as { flank: unknown }).flank).toBe(true);
    expect(parseNetMessage(resync(matchState(), [null, good]))).toEqual(resync(matchState(), [null, good]));
    const { lineHold: _lineHold, ...noLineHold } = good;
    for (const bad of [
      { ...good, strafe: { ...(good.strafe as object), flank: 'yes' } },
      { ...good, focus: { ...(good.focus as object), spread: 1 } },
      { ...good, turn: 'maybe' },
      noLineHold,
    ]) {
      expect(parseNetMessage(resync(matchState(), [null, bad]))).toBeNull();
    }
  });
});

describe('Peer message validation: the Stage 3 AI memory (docs/plans/ai-behaviour.md)', () => {
  /** An Expert with every feel knob on, against an attacker, as the host would send its memory: a beat, a late notice, its strafe's idle life. */
  function feelMemory(): Record<string, unknown> {
    const ai = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), rhythm: 1, reactionJitter: 1, humanMistakes: 1, idleLife: 1, jumpStep: 1 });
    let m = createMatch(tuning, { bestOf: 1, seed: 3, distance: 1.8 });
    for (let t = 0; t < 900; t++) {
      m = stepMatch(m, [{ ...IDLE_INTENT, attack: t % 60 >= 40, direction: 'Left' }, ai.intent(m.duel, 1)], tuning);
      const memory = ai.save!() as { beat: { timed: boolean } | null; jitter: unknown };
      if (t > 100 && memory.beat?.timed && memory.jitter) break;
    }
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it('accepts a real feel memory (a beat, a jitter, idle life, a shaken Tick) and refuses malformed new fields', () => {
    const good = feelMemory();
    expect(good.beat).toEqual(expect.objectContaining({ timed: true }));
    expect(good.jitter).toEqual(expect.objectContaining({ from: expect.any(Number) }));
    expect(parseNetMessage(resync(matchState(), [null, good]))).toEqual(resync(matchState(), [null, good]));
    const { shaken: _shaken, ...noShaken } = good;
    const strafe = good.strafe as Record<string, unknown>;
    const { spacing: _spacing, ...noSpacing } = strafe;
    for (const bad of [
      { ...good, beat: { ...(good.beat as object), need: 'soon' } },
      { ...good, beat: { timed: true } },
      { ...good, jitter: { ...(good.jitter as object), from: -1 } },
      { ...good, jitter: { from: 3, until: 'later', at: 2 } },
      { ...good, strafe: { ...strafe, hop: 'yes' } },
      { ...good, strafe: { ...strafe, still: 0 } },
      { ...good, strafe: noSpacing },
      { ...good, attackPlan: { direction: 'Left', holdUntil: -1, reFeintRolled: false, chainRolled: false, chain: null, chainHeld: false, whiff: false, team: false, double: 'twice' } },
      { ...good, defencePlan: { attacker: 0, attackStart: 3, kind: 'Block', direction: 'Right', pressAt: -1, raiseAt: 'late' } },
      noShaken,
    ]) {
      expect(parseNetMessage(resync(matchState(), [null, bad])), JSON.stringify(bad).slice(0, 80)).toBeNull();
    }
  });
});

describe('Peer message validation: the Flail AI memory (docs/plans/flail.md, Stage 4)', () => {
  /** Fighter 0 (`weapons[0]`) holds an Overhead Wind-up from Tick 10 and Fighter 1, an Expert AI (`weapons[1]`), watches it from 1.9 m. */
  function memoryFacing(weapons: [string, string], until: (memory: Record<string, any>) => boolean): Record<string, unknown> {
    const ai = createAiController(tuning, 'Expert');
    let m = createMatch(tuning, { bestOf: 1, seed: 1, distance: 1.9, weapons });
    for (let t = 0; t < 400; t++) {
      m = stepMatch(m, [{ ...IDLE_INTENT, attack: t >= 10, direction: 'Overhead' }, ai.intent(m.duel, 1)], tuning);
      if (until(ai.save!() as Record<string, any>)) break;
    }
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it("accepts an AI's memory as it steps back from a spin it reads (a Back plan), and refuses a Defence kind it does not know", () => {
    const good = memoryFacing(['Flail', 'Arming Sword'], (mem) => mem.defencePlan?.kind === 'Back');
    expect(good.defencePlan).toEqual(expect.objectContaining({ kind: 'Back', spinRead: true }));
    expect(parseNetMessage(resync(matchState(), [null, good]))).toEqual(resync(matchState(), [null, good]));
    const plan = good.defencePlan as Record<string, unknown>;
    for (const bad of [{ ...good, defencePlan: { ...plan, kind: 'Flee' } }, { ...good, defencePlan: { ...plan, spinRead: 'yes' } }]) {
      expect(parseNetMessage(resync(matchState(), [null, bad])), JSON.stringify(bad.defencePlan)).toBeNull();
    }
  });

  it("accepts a spinning Flail AI's memory (its aim and deadline), and refuses malformed ones", () => {
    const ai = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), cartwheelAttackRate: 0 });
    let m = createMatch(tuning, { bestOf: 1, seed: 1, distance: 2.8, weapons: ['Arming Sword', 'Flail'] });
    for (let t = 0; t < 200 && (ai.save!() as { attackPlan: { spin?: number } | null }).attackPlan?.spin === undefined; t++) m = stepMatch(m, [IDLE_INTENT, ai.intent(m.duel, 1)], tuning);
    const good = JSON.parse(JSON.stringify(ai.save!())) as Record<string, unknown>;
    const plan = good.attackPlan as Record<string, unknown>;
    expect(plan).toEqual(expect.objectContaining({ spin: expect.any(Number), spinUntil: expect.any(Number) }));
    expect(parseNetMessage(resync(matchState(), [null, good]))).toEqual(resync(matchState(), [null, good]));
    const { spin: _spin, ...noSpin } = plan;
    for (const bad of [{ ...plan, spin: 'full' }, { ...plan, spin: 1.5 }, { ...plan, spin: 0 }, { ...plan, spin: -5 }, { ...plan, spinUntil: null }, noSpin]) {
      expect(parseNetMessage(resync(matchState(), [null, { ...good, attackPlan: bad }])), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('Peer message validation: the AI memory load() reads (docs/plans/flail.md, Stage 6)', () => {
  type Memory = Record<string, any>;
  /**
   * The memory of `ai` (Fighter `slot` of `initial`, the other Fighters played by `others`) on the first Tick `until` holds,
   * as JSON (as a resync carries it). `drive` stands in for the AI's own Intent (its memory is still the AI's).
   */
  function memoryWhen(t: TuningData, initial: SimState, ai: Controller, others: Controller[], slot: number, until: (m: Memory) => boolean, ticks = 600, drive?: (i: Intent) => Intent): Memory {
    const self: Controller = { intent: (s, i) => (drive ?? ((x: Intent) => x))(ai.intent(s, i)) };
    const controllers = [...others];
    controllers.splice(slot, 0, self);
    let s = initial;
    for (let k = 0; k < ticks; k++) {
      s = runControllers(t, s, controllers, 1).final;
      const m = ai.save!() as Memory;
      if (until(m)) return JSON.parse(JSON.stringify(m)) as Memory;
    }
    throw new Error('the memory never held what was looked for');
  }
  const accepted = (m: Memory) => parseNetMessage(resync(matchState(), [null, m]));
  const refuses = (bads: Memory[]) => {
    for (const bad of bads) expect(accepted(bad), JSON.stringify(bad).slice(0, 160)).toBeNull();
  };
  const sharp = { reactionTime: 0.1, mistakeRate: 0, feintRate: 0 };
  const omit = (o: Memory, key: string): Memory => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

  it("a leaping Attack's holdJumpUntil", () => {
    const eager: TuningData = { ...tuning, fighter: { ...tuning.fighter, maxHp: 1e9 }, ai: { ...tuning.ai, kickRate: 0 } };
    const ai = createAiController(eager, { ...sharp, footwork: 0.5, aggression: 0, jumpAttackRate: 0.05 });
    const good = memoryWhen(eager, createInitialState(eager, 3, duelPlacements(3.5)), ai, [scriptedController(wait(1))], 1, (m) => (m.attackPlan?.holdJumpUntil ?? -1) >= 0);
    expect(accepted(good)).not.toBeNull();
    const plan = good.attackPlan as Memory;
    refuses([{ ...good, attackPlan: { ...plan, holdJumpUntil: '9' } }, { ...good, attackPlan: { ...plan, holdJumpUntil: 1.5 } }, { ...good, attackPlan: omit(plan, 'holdJumpUntil') }]);
  });

  it("a throw it means to meet (throwPlan)", () => {
    const catcher: TuningData = { ...tuning, ai: { ...tuning.ai, aggression: 0, kickRate: 0, throwRate: 0 } };
    const initial = createInitialState(catcher, 1, [{ position: { x: -0.2, z: 0 }, facing: 0 }, { position: { x: 0, z: 8 }, facing: Math.PI }]);
    const good = memoryWhen(catcher, initial, createAiController(catcher, sharp), [scriptedController([...wait(10), ...hold(1, { throw: true }), ...wait(200)])], 1, (m) => m.throwPlan !== null, 200);
    expect(accepted(good)).not.toBeNull();
    const plan = good.throwPlan as Memory;
    refuses([
      { ...good, throwPlan: { ...plan, thrower: -1 } },
      { ...good, throwPlan: { ...plan, startTick: 'now' } },
      { ...good, throwPlan: omit(plan, 'react') },
      { ...good, throwPlan: 'yes' },
    ]);
  });

  it("a Spear it means to sidestep (throwPlan.side), and the thrower's Throwable as seen", () => {
    const catcher: TuningData = { ...tuning, ai: { ...tuning.ai, aggression: 0, kickRate: 0, throwRate: 0 } };
    const start = createInitialState(catcher, 1, [{ position: { x: -0.2, z: 0 }, facing: 0 }, { position: { x: 0, z: 8 }, facing: Math.PI }]);
    const initial = { ...start, fighters: start.fighters.map((f, i) => (i === 0 ? withThrowable(f, 'Throwing Spear', catcher) : f)) };
    const good = memoryWhen(catcher, initial, createAiController(catcher, sharp), [scriptedController([...wait(10), ...hold(1, { throw: true }), ...wait(200)])], 1, (m) => m.throwPlan !== null, 200);
    expect(accepted(good)).not.toBeNull();
    const plan = good.throwPlan as Memory;
    expect([1, -1]).toContain(plan.side);
    const seen = good.seen as Memory[];
    const last = seen[seen.length - 1]!;
    expect((last.fighters as Memory[])[0]!.throwable).toBe('Throwing Spear');
    const sighting = (throwable: unknown): Memory => ({ ...good, seen: [...seen.slice(0, -1), { ...last, fighters: (last.fighters as Memory[]).map((f, i) => (i === 0 ? { ...f, throwable } : f)) }] });
    refuses([{ ...good, throwPlan: { ...plan, side: 0 } }, { ...good, throwPlan: { ...plan, side: '1' } }, { ...good, throwPlan: { ...plan, wheel: 0 } }, sighting(3)]);
  });

  it("its own throw's aimError", () => {
    const thrower: TuningData = { ...tuning, ai: { ...tuning.ai, aggression: 0, kickRate: 0, throwRate: 0.5 } };
    const initial = createInitialState(thrower, 7, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 5 }, facing: Math.PI }]);
    const ai = createAiController(thrower, { ...sharp, mistakeRate: 0.3, throwRate: 0.5 });
    const good = memoryWhen(thrower, initial, ai, [scriptedController(walk(400, { x: 0, z: 1 }))], 0, (m) => m.aimError !== 0, 240);
    expect(accepted(good)).not.toBeNull();
    refuses([{ ...good, aimError: null }, { ...good, aimError: '0.1' }, omit(good, 'aimError')]);
  });

  /** A Normal AI on the summit plateau chasing an enemy up on the containers (it takes a jump Link). */
  const summit = () => createInitialState(tuning, 1, [[0, 2, -8], [3, 2.5, -4.1]].map(([x, y, z]) => ({ position: { x: x!, z: z! }, y: y!, facing: 0 })), [], [0, 1], 'summit');

  it('a Cartwheel Attack it is about (wheelPlan), and the Tick it lets the swing go (attackPlan.releaseAt)', () => {
    const wheeler = { ...sharp, footwork: 0.5, aggression: 0, cartwheelAttackRate: 1 };
    const good = memoryWhen(tuning, createInitialState(tuning, 3, duelPlacements(3)), createAiController(tuning, wheeler), [scriptedController(wait(1))], 1, (m) => m.wheelPlan?.releaseAt !== undefined, 400);
    expect(accepted(good)).not.toBeNull();
    const plan = good.wheelPlan as Memory;
    refuses([{ ...good, wheelPlan: { ...plan, side: 0 } }, { ...good, wheelPlan: { ...plan, face: 'x' } }, { ...good, wheelPlan: { ...plan, direction: 'Up' } }, { ...good, wheelPlan: { ...plan, releaseAt: 1.5 } }, { ...good, wheelPlan: { ...plan, solo: 1 } }, { ...good, wheelPlan: omit(plan, 'until') }]);
    const swinging = memoryWhen(tuning, createInitialState(tuning, 3, duelPlacements(3)), createAiController(tuning, wheeler), [scriptedController(wait(1))], 1, (m) => m.attackPlan?.releaseAt !== undefined, 400);
    expect(accepted(swinging)).not.toBeNull();
    refuses([{ ...swinging, attackPlan: { ...(swinging.attackPlan as Memory), releaseAt: 'now' } }]);
  });

  it('a jump Link it is carrying out (jumpRun)', () => {
    const good = memoryWhen(tuning, summit(), createAiController(tuning, 'Normal'), [scriptedController(wait(1))], 0, (m) => m.jumpRun !== null, 600);
    expect(accepted(good)).not.toBeNull();
    const run = good.jumpRun as Memory;
    refuses([
      { ...good, jumpRun: { ...run, stage: 'Swim' } },
      { ...good, jumpRun: { ...run, link: -1 } },
      { ...good, jumpRun: { ...run, deadline: 1.5 } },
      { ...good, jumpRun: { ...run, flew: 'never' } },
      { ...good, jumpRun: omit(run, 'escape') },
    ]);
  });

  it('a jump Link it gave up on (failedJumps)', () => {
    // Held where it stands, it never gets airborne and gives the Link up at its deadline.
    const good = memoryWhen(tuning, summit(), createAiController(tuning, 'Normal'), [scriptedController(wait(1))], 0, (m) => m.failedJumps.length > 0, 1200, () => IDLE_INTENT);
    expect(accepted(good)).not.toBeNull();
    const [gave] = good.failedJumps as Memory[];
    refuses([
      { ...good, failedJumps: null },
      { ...good, failedJumps: gave },
      { ...good, failedJumps: [{ ...gave, at: 'then' }] },
      { ...good, failedJumps: [{ ...gave, link: 1.5 }] },
      omit(good, 'failedJumps'),
    ]);
  });

  it("an enemy's Landing it rolled to meet (landing), and what it saw of it in the air", () => {
    const tough: TuningData = { ...tuning, fighter: { ...tuning.fighter, maxHp: 1e9 }, ai: { ...tuning.ai, kickRate: 0, throwRate: 0 } };
    const toward = { x: 0, z: -1 };
    const jumper = scriptedController([...wait(40), { ticks: 1, intent: { ...IDLE_INTENT, move: toward, jump: true } }, { ticks: 30, intent: { ...IDLE_INTENT, move: toward } }, ...wait(60)]);
    const initial = createInitialState(tough, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 4 }, facing: Math.PI }]);
    const ai = createAiController(tough, { ...aiDifficulty(tuning, 'Hard'), throwRate: 0, kickRate: 0 });
    const good = memoryWhen(tough, initial, ai, [jumper], 0, (m) => m.landing !== null, 130);
    expect(accepted(good)).not.toBeNull();
    const landing = good.landing as Memory;
    refuses([
      { ...good, landing: { ...landing, fighter: -1 } },
      { ...good, landing: { ...landing, airStart: 'up' } },
      { ...good, landing: omit(landing, 'go') },
      omit(good, 'landing'),
    ]);
    // The Sightings it keeps: the airborne one's airStart, and every Sighting's rise, facing and sheathed.
    const seen = good.seen as Memory[];
    const at = seen.findIndex((o) => o.fighters[1].airStart !== null);
    expect(at).toBeGreaterThanOrEqual(0);
    const withSighting = (change: (f: Memory) => Memory): Memory => ({
      ...good,
      seen: seen.map((o, k) => (k === at ? { ...o, fighters: o.fighters.map((f: Memory, i: number) => (i === 1 ? change(f) : f)) } : o)),
    });
    refuses([
      withSighting((f) => ({ ...f, airStart: 'up' })),
      withSighting((f) => omit(f, 'airStart')),
      withSighting((f) => ({ ...f, rise: null })),
      withSighting((f) => ({ ...f, facing: 'north' })),
      withSighting((f) => omit(f, 'sheathed')),
      withSighting((f) => ({ ...f, size: 'huge' })),
    ]);
  });
});

describe('Peer message validation: a Gauntlet Run (docs/plans/delver.md)', () => {
  const RUN = 'gen:greybox:4242';
  const lineup: Lineup = [
    { team: 0, pilot: { kind: 'Player', player: 0 } },
    { team: 0, pilot: { kind: 'Player', player: 1 } },
    ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } }) as const),
  ];
  const hello = (match: unknown) => ({ type: 'hello', protocol: 1, tuningHash: 'abcd1234', match, lineup, weapons: ['Halberd', 'Halberd'], player: 1 });

  /** A real Run 40 Ticks in, with its Pool AIs' memory, as the host would send it in a resync. */
  function runResync(): { state: MatchState; ai: unknown[] } {
    const ais = lineupAis(tuning, lineup, 'Gauntlet');
    let m = createMatch(tuning, lineupMatch(tuning, lineup, ['Halberd', 'Halberd'], { bestOf: 1, arena: RUN, seed: 3, format: 'Gauntlet' }));
    for (let t = 0; t < 40; t++) m = stepMatch(m, m.duel.fighters.map((_, i) => ais[i]?.intent(m.duel, i) ?? IDLE_INTENT), tuning);
    return JSON.parse(JSON.stringify({ state: m, ai: ais.map((a) => a?.save?.() ?? null) })) as { state: MatchState; ai: unknown[] };
  }

  it("accepts a Run's start message: the Format and its humans in the Match options", () => {
    for (const match of [
      { bestOf: 1, arena: RUN, format: 'Gauntlet', humans: 2 },
      { bestOf: 1, arena: RUN, format: 'Gauntlet', humans: 4 },
      { bestOf: 1, arena: RUN, format: 'Gauntlet' },
      // An all-AI party with traitors (docs/plans/delver.md, Stage 8a).
      { bestOf: 1, arena: RUN, format: 'Gauntlet', humans: 0 },
      { bestOf: 3, arena: 'library', format: 'Duels' },
      { bestOf: 3, arena: 'library' },
    ]) {
      expect(parseNetMessage(hello(match)), JSON.stringify(match)).toEqual(hello(match));
    }
  });

  it('refuses a Format it does not know, a Gauntlet on a hand-made Map, and humans a Run cannot field', () => {
    for (const match of [
      { bestOf: 1, arena: RUN, format: 'Survival' },
      { bestOf: 1, arena: RUN, format: 7 },
      { bestOf: 1, arena: RUN, format: null },
      { bestOf: 1, arena: 'library', format: 'Gauntlet' },
      { bestOf: 1, format: 'Gauntlet' },
      { bestOf: 1, arena: 'gen:greybox:x', format: 'Gauntlet' },
      { bestOf: 1, arena: RUN, format: 'Gauntlet', humans: 5 },
      { bestOf: 1, arena: RUN, format: 'Gauntlet', humans: 1.5 },
    ]) {
      expect(parseNetMessage(hello(match)), JSON.stringify(match)).toBeNull();
    }
  });

  it("carries a Run through a resync: its progress, its Floor and the Pool AIs' memory", () => {
    const { state, ai } = runResync();
    expect(state.delver).toMatchObject({ floor: 1, phase: 'Exploring' });
    expect(state.config.players).toEqual([0, 1]);
    expect(parseNetMessage(resync(state, ai))).toEqual(resync(state, ai));
    // A Duels state carries no Run.
    const duels = matchState();
    expect(parseNetMessage(resync({ ...duels, delver: state.delver }))).toBeNull();
    expect(parseNetMessage(resync({ ...duels, duel: { ...duels.duel, delver: state.duel.delver } }))).toBeNull();
    // No retired Hall, nor the retired `delver` flag: a stray key would be hashed, a lasting desync.
    const hall = { floor: 1, row: 0, index: 0, kind: 'Fight', phase: 'Fighting' };
    expect(parseNetMessage(resync({ ...state, duel: { ...state.duel, hall } } as never, ai))).toBeNull();
    expect(parseNetMessage(resync({ ...state, config: { ...state.config, delver: true } } as never, ai))).toBeNull();
  });

  it('accepts a Fighter with Mods, and one without', () => {
    const state = matchState();
    const armed = { ...state, duel: { ...state.duel, fighters: state.duel.fighters.map((f, i) => (i === 0 ? { ...f, mods: storedMods({ ...NO_MODS, damage: 1.1, daggers: 1 }) } : f)) } };
    expect(parseNetMessage(resync(armed))).not.toBeNull();
    expect(parseNetMessage(resync(state))).not.toBeNull();
  });

  it('accepts a Fighter with an inventory, and refuses a malformed one', () => {
    const { state, ai } = runResync();
    const item = (name: string, grade: unknown = 1) => ({ name, grade });
    const inventory = { weapons: [item('Halberd'), item('Longsword', 2)], relics: [item('Whetstone'), null, item('Vital Charm')], weapon: 1, belt: [null, item('Map')], bag: [item('Iron Plate', 3)] };
    const stock = (inv: unknown) => ({ ...state, duel: { ...state.duel, fighters: state.duel.fighters.map((f, i) => (i === 0 ? { ...f, inventory: inv } : f)) } }) as MatchState;
    const stocked = stock(inventory);
    expect(parseNetMessage(resync(stocked, ai))).toEqual(resync(stocked, ai));
    // Upgrades bought (docs/plans/delver-xp.md): a rank per Upgrade, each 0 or more; and XP got back by destroying.
    const upgraded = stock({ ...inventory, upgrades: [0, 1, 5, 0], salvage: 24 });
    expect(parseNetMessage(resync(upgraded, ai))).toEqual(resync(upgraded, ai));
    // No Weapon at all: slot 0 is the one named.
    const bare = stock({ ...inventory, weapons: [], weapon: 0 });
    expect(parseNetMessage(resync(bare, ai))).toEqual(resync(bare, ai));
    // An equipped Throwable (docs/plans/throwables.md, Stage 5), and one carried in the bag; the wielded Weapon in the secondary slot, the main empty.
    const thrown = stock({ ...inventory, weapons: [null, item('Longsword')], bag: [...inventory.bag, item('Fuma Shuriken')], throwable: item('Throwing Spear', 2) });
    expect(parseNetMessage(resync(thrown, ai))).toEqual(resync(thrown, ai));
    for (const bad of [
      { ...inventory, throwable: 'Throwing Spear' },
      { ...inventory, throwable: item('Throwing Spear', 1000) },
      { ...inventory, upgrades: [-1] },
      { ...inventory, upgrades: [1.5] },
      { ...inventory, upgrades: 'x' },
      { ...inventory, upgrades: [null] },
      { ...inventory, salvage: -1 },
      { ...inventory, weapons: [item('Halberd'), item('Longsword', 0)] },
      { ...inventory, weapons: ['Halberd', 'Longsword'] },
      { ...inventory, weapons: [item('Halberd'), null] },
      { ...inventory, weapons: [null, item('Halberd')], weapon: 0 },
      { ...inventory, weapons: [], weapon: 1 },
      { ...inventory, relics: [item('Whetstone'), 'Iron Plate'] },
      { ...inventory, relics: [item('Whetstone'), { name: 'Iron Plate' }] },
      { ...inventory, bag: [item('Whetstone'), null] },
      { ...inventory, belt: undefined },
      { ...inventory, bag: 'x' },
    ])
      expect(parseNetMessage(resync(stock(bad), ai)), JSON.stringify(bad)).toBeNull();
  });

  it('takes any whole Grade from 1 to MAX_WIRE_GRADE (999), an Item\'s and an enchantment\'s, and refuses 0, 1000 and 2.5 (docs/plans/item-grades.md, Stage 2)', () => {
    const { state, ai } = runResync();
    const stock = (inv: unknown) => ({ ...state, duel: { ...state.duel, fighters: state.duel.fighters.map((f, i) => (i === 0 ? { ...f, inventory: inv } : f)) } }) as MatchState;
    const withGrade = (grade: unknown) => stock({ weapons: [{ name: 'Halberd', grade }], relics: [{ name: 'Whetstone', grade }], weapon: 0, belt: [], bag: [{ name: 'Halberd', grade: 7, enchants: [{ name: 'Iron Plate', grade }] }] });
    expect(MAX_WIRE_GRADE).toBe(999);
    for (const g of [1, 2, 3, 4, 7, 50, 998, 999]) expect(parseNetMessage(resync(withGrade(g), ai)), String(g)).toEqual(resync(withGrade(g), ai));
    for (const g of [0, 1000, 2.5, -1, '3', null]) expect(parseNetMessage(resync(withGrade(g), ai)), String(g)).toBeNull();
  });

  it('accepts an Intent that wields, places, uses a Consumable, buys an Upgrade, combines or chooses a Troop, refuses malformed ones, and the protocol is 123', () => {
    expect(PROTOCOL_VERSION).toBe(123);
    const bag = { kind: 'bag', slot: 0 };
    for (const extra of [{ wield: 1 }, { wield: 0 }, { wield: 1, wieldFor: 2 }, { buy: 0, buyFor: 2 }, { use: { ...bag, of: 2 } }, { place: { from: { ...bag, of: 2 }, to: bag } }, { place: { from: bag, to: { ...bag, of: 4 } } }, { place: { from: bag, to: { kind: 'relic', slot: 2 } } }, { place: { from: { kind: 'weapon', slot: 1 }, to: 'drop' } }, { place: { from: bag, to: 'destroy' } }, { place: { from: { kind: 'throwable', slot: 0 }, to: { kind: 'belt', slot: 1 } } }, { troop: 2 }, { troop: -1 }, { soldier: 7 }, { soldier: -1 }, { use: { kind: 'belt', slot: 1 } }, { use: bag }, { buy: 0 }, { buy: 6 }, { combine: { a: bag, b: { kind: 'relic', slot: 1 } } }, { combine: { a: bag, b: { kind: 'relic', slot: 1 }, missed: true } }, { combine: { a: bag, b: { kind: 'weapon', slot: 0 }, special: 'b' } }, { wield: 0, place: { from: bag, to: bag }, use: { kind: 'belt', slot: 0 } }]) {
      const m = intents([{ ...IDLE_INTENT, ...extra }]);
      expect(parseNetMessage(m), JSON.stringify(extra)).toEqual(m);
    }
    for (const bad of [
      { wield: 'sword' },
      { wield: 0, wieldFor: -1 },
      { buy: 0, buyFor: 'ally' },
      { use: { ...bag, of: -1 } },
      { place: { from: { ...bag, of: 1.5 }, to: bag } },
      { combine: { a: { ...bag, of: 2 }, b: { kind: 'bag', slot: 1 } } },
      { wield: null },
      { wield: -1 },
      { wield: 1.5 },
      { wield: 99 },
      { use: 0 },
      { use: { kind: 'potion', slot: 0 } },
      { use: { kind: 'bag', slot: -1 } },
      { place: { from: bag } },
      { place: { from: bag, to: 'trash' } },
      { place: { from: 'drop', to: bag } },
      { place: { from: { kind: 'sword', slot: 0 }, to: bag } },
      { place: { from: bag, to: { kind: 'bag', slot: Number.NaN } } },
      { place: true },
      { combine: { a: bag } },
      { combine: { a: bag, b: bag, missed: 1 } },
      { combine: { a: bag, b: bag, special: 'Flurry' } },
      { combine: { a: bag, b: { kind: 'drop', slot: 0 } } },
      { place: [] },
      { troop: 1.5 },
      { troop: 'Brute' },
      { troop: null },
      { soldier: -2 },
      { soldier: 0.5 },
      { soldier: null },
      { buy: -1 },
      { buy: 1.5 },
      { buy: 'Strength' },
      { buy: null },
    ]) {
      expect(parseNetMessage(intents([{ ...IDLE_INTENT, ...bad }])), JSON.stringify(bad)).toBeNull();
    }
  });

  it('accepts a Duels state with the new fields absent, as before', () => {
    const duels = matchState() as unknown as Record<string, unknown> & MatchState;
    const { run: _run, ...noRun } = duels;
    const { format: _format, humans: _humans, ...config } = duels.config;
    const fighters = duels.duel.fighters.map(({ maxHp: _maxHp, ...f }) => f);
    const old = { ...noRun, config, duel: { ...duels.duel, fighters } };
    expect(parseNetMessage(resync(old))).toEqual(resync(old));
  });
});

describe("Peer message validation: a Run's Players, Inventories, pickups and Mods in a resync", () => {
  const RUN = 'gen:greybox:4242';
  /** A real Run 10 Ticks in: Fighters 0 and 2 human, 1 an AI ally, as a host sends it (with its AIs' memory). */
  function ally(): { state: MatchState; ai: unknown[] } {
    const lineup: Lineup = [
      { team: 0, pilot: { kind: 'Player', player: 0 } },
      { team: 0, pilot: { kind: 'AI', difficulty: 'Expert' }, weapon: 'Halberd' },
      { team: 0, pilot: { kind: 'Player', player: 1 } },
      ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } }) as const),
    ];
    const ais = lineupAis(tuning, lineup, 'Gauntlet');
    let m = createMatch(tuning, lineupMatch(tuning, lineup, ['Halberd', 'Halberd'], { bestOf: 1, arena: RUN, seed: 3, format: 'Gauntlet' }));
    for (let t = 0; t < 10; t++) m = stepMatch(m, m.duel.fighters.map((_, i) => ais[i]?.intent(m.duel, i) ?? IDLE_INTENT), tuning);
    return JSON.parse(JSON.stringify({ state: m, ai: ais.map((a) => a?.save?.() ?? null) })) as { state: MatchState; ai: unknown[] };
  }
  const { state, ai } = ally();
  const ok = (s: unknown, why: string) => expect(parseNetMessage(resync(s, ai)), why).not.toBeNull();
  const refused = (s: unknown, why: string) => expect(parseNetMessage(resync(s, ai)), why).toBeNull();
  const withFighters = (s: MatchState, edit: (f: any, i: number) => any) => ({ ...s, duel: { ...s.duel, fighters: s.duel.fighters.map(edit) } });
  /** `s` with these pickups lying, on the Run and its Duel's mirror alike. */
  const withPickups = (s: MatchState, pickups: unknown[]) => ({ ...s, delver: { ...s.delver, pickups }, duel: { ...s.duel, delver: { ...s.duel.delver, pickups } } });
  const at = { x: 0, y: 0, z: 0 };
  const pickup = (id: number, more: object) => ({ id, kind: 'relic', item: { name: 'Whetstone', grade: 1 }, at, taken: false, owner: null, ...more });

  it('accepts the Run as it is', () => {
    expect(state.config.players).toEqual([0, 2]);
    ok(state, 'the Run');
  });

  it('refuses a pickup whose owner is no Player Fighter of the Run or whose dropper is not of its party, and a pedestal group that is not its own first', () => {
    ok(withPickups(state, [pickup(0, { owner: 2 }), pickup(1, { by: 0 })]), 'owned by Player 2, dropped by Player 0');
    refused(withPickups(state, [pickup(0, { owner: 1 })]), 'owned by an AI ally');
    // A Player empties its AI allies' and the Companion's slots too (docs/plans/ally-inventory.md): what it drops from one lies at the ally's feet.
    ok(withPickups(state, [pickup(0, { by: 1 }), pickup(1, { by: 3 })]), 'dropped by an AI ally, and by the Companion');
    refused(withPickups(state, [pickup(0, { by: 4 })]), 'dropped by a Pool slot past the party');
    refused(withPickups(state, [pickup(0, { owner: 2, by: 0 })]), 'a dropper on an owned pickup');
    ok(withPickups(state, [pickup(0, { owner: 0, group: 0 }), pickup(1, { owner: 0, group: 0 })]), 'a pedestal group');
    refused(withPickups(state, [pickup(0, { owner: 0, group: 0 }), pickup(1, { owner: 2, group: 0 })]), "another owner's group");
    refused(withPickups(state, [pickup(0, { owner: 0, group: 1 }), pickup(1, { owner: 0, group: 1 })]), 'a group whose first comes later');
    ok(withPickups(state, [pickup(0, { group: 0 }), pickup(1, { group: 0 })]), 'a shared pedestal set');
    refused(withPickups(state, [pickup(0, { group: 0 }), pickup(1, { owner: 0, group: 0 })]), 'an owned pedestal in a shared set');
    ok(withPickups(state, [pickup(0, { warband: 3 }), pickup(1, { warband: 3 })]), "a Warband's shared drops");
    refused(withPickups(state, [pickup(0, { owner: 0, warband: 3 })]), "an owned Warband's drop");
    refused(withPickups(state, [pickup(0, { warband: -1 })]), 'a drop of no Warband');
    refused(withPickups(state, [pickup(0, { warband: 3, by: 0 })]), 'a drop of a Warband and a Player at once');
    refused(withPickups(state, [pickup(0, { warband: 3, group: 0 })]), 'a pedestal a Warband dropped');
    // A Throwable lying (docs/plans/throwables.md, Stage 5), of any Grade; never an unknown kind.
    ok(withPickups(state, [pickup(0, { kind: 'throwable', item: { name: 'Throwing Spear', grade: 3 } })]), 'a Throwable');
    refused(withPickups(state, [pickup(0, { kind: 'boomerang' })]), 'an unknown kind');
  });

  it("refuses an inventory on a Fighter outside the Run's party, and in Duels", () => {
    const inventory = state.duel.fighters[0]!.inventory!;
    expect(inventory).toBeDefined();
    // An AI ally holds one (docs/plans/ally-inventory.md); a Companion's names its own nature, a gift its cost.
    const ally = (more: object) => withFighters(state, (f, k) => (k === 1 ? { ...f, inventory: { ...inventory, ...more } } : f));
    for (const more of [{}, { born: { maxHp: 100, mods: storedMods(NO_MODS) } }, { gifted: 40 }]) expect(parseNetMessage(resync(ally(more))), JSON.stringify(more)).toEqual(resync(ally(more)));
    for (const more of [{ born: { maxHp: 0, mods: storedMods(NO_MODS) } }, { born: { maxHp: 100 } }, { born: true }, { gifted: -1 }, { gifted: 'all' }]) refused(ally(more), JSON.stringify(more));
    refused(withFighters(state, (f, k) => (k === 4 ? { ...f, inventory } : f)), 'a Pool slot');
    expect(parseNetMessage(resync(withFighters(matchState(), (f, k) => (k === 0 ? { ...f, inventory } : f)))), 'a Duels Fighter').toBeNull();
  });

  it('refuses a Run whose players are not Team 0 Fighters', () => {
    refused({ ...state, config: { ...state.config, players: [0, 5] } }, 'a Pool slot as a Player');
    refused({ ...state, config: { ...state.config, players: [0, 9] } }, 'a Player past the Fighters');
  });

  it('refuses a Mods number that is not finite', () => {
    for (const bad of [Number.POSITIVE_INFINITY, Number.NaN]) refused(withFighters(state, (f, i) => (i === 0 ? { ...f, mods: { ...NO_MODS, damage: bad } } : f)), String(bad));
  });

  it('accepts the last slot of an Intent place or wield and refuses the one after: the Tuning Data cap (99) is the most a peer can hold', () => {
    const m = intents([{ ...IDLE_INTENT, wield: 98, place: { from: { kind: 'relic', slot: 98 }, to: { kind: 'bag', slot: 98 } } }]);
    expect(parseNetMessage(m)).toEqual(m);
    expect(parseNetMessage(intents([{ ...IDLE_INTENT, place: { from: { kind: 'bag', slot: 99 }, to: 'drop' } }]))).toBeNull();
  });
});

describe('Peer message validation: the AI memory of an answered Whirlwind (docs/plans/whirlwind.md, Stage 5)', () => {
  /** A real Skilled AI's memory (no Whirlwind met, so no `whirlReads` key), as the host would send it. */
  function memory(): Record<string, unknown> {
    const ai = createAiController(tuning, 'Skilled');
    let m = createMatch(tuning, { bestOf: 1, teams: [0, 1], seed: 3 });
    for (let t = 0; t < 40; t++) m = stepMatch(m, [IDLE_INTENT, ai.intent(m.duel, 1)], tuning);
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it('accepts a memory with no whirlReads, or valid ones, and refuses a bad phase, a non-boolean read or a duplicate fighter', () => {
    const good = memory();
    expect('whirlReads' in good).toBe(false);
    const read = { fighter: 0, phase: 'Spin', since: 12, read: true };
    for (const ok of [good, { ...good, whirlReads: [] }, { ...good, whirlReads: [read] }, { ...good, whirlReads: [{ ...read, phase: 'Wind-up', read: false }, { ...read, fighter: 2 }] }]) {
      const m = resync(matchState(), [null, ok]);
      expect(parseNetMessage(m)).toEqual(m);
    }
    const bads = [[{ ...read, phase: 'Recovery' }], [{ ...read, read: 1 }], [{ ...read, fighter: -1 }], [{ ...read, since: 1.5 }], [{ ...read, fighter: undefined }], [null], [read, { ...read, phase: 'Wind-up' }], read, null];
    for (const bad of bads) {
      expect(parseNetMessage(resync(matchState(), [null, { ...good, whirlReads: bad }])), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('Peer message validation: the AI memory of the Specials (docs/plans/specials.md, Stage 5)', () => {
  function memory(): Record<string, unknown> {
    const ai = createAiController(tuning, 'Skilled');
    let m = createMatch(tuning, { bestOf: 1, teams: [0, 1], seed: 3 });
    for (let t = 0; t < 40; t++) m = stepMatch(m, [IDLE_INTENT, ai.intent(m.duel, 1)], tuning);
    return JSON.parse(JSON.stringify(ai.save!()));
  }
  const accepted = (m: unknown) => parseNetMessage(resync(matchState(), [null, m])) !== null;

  it('accepts its rest, its reads and the Special it sees on a Fighter, and refuses malformed ones', () => {
    const good = memory();
    expect('specialReads' in good).toBe(false);
    // It is resting: it began partly rested.
    expect(good.special).toEqual({ rest: expect.any(Number) });
    const read = { fighter: 0, name: 'Aegis', read: true };
    for (const specialReads of [[], [read], [read, { ...read, fighter: 1, read: false }]]) expect(accepted({ ...good, specialReads })).toBe(true);
    for (const bad of [[read, read], [{ ...read, name: 5 }], [{ ...read, read: 1 }], [{ ...read, fighter: -1 }], [null], read, null]) expect(accepted({ ...good, specialReads: bad }), JSON.stringify(bad)).toBe(false);
    expect(accepted({ ...good, special: { rest: 90, press: 100 } })).toBe(true);
    expect(accepted({ ...good, special: { rest: 90, leap: { heading: { x: 0, z: 1 }, holdUntil: 100 } } })).toBe(true);
    for (const bad of [{ rest: 1.5 }, {}, { rest: 5, press: 'x' }, { rest: 5, leap: {} }, { rest: 5, leap: { heading: { x: 0, z: 1 }, holdUntil: 1.5 } }, { rest: 5, leap: { heading: { x: 0 }, holdUntil: 1 } }, 5, null]) expect(accepted({ ...good, special: bad }), JSON.stringify(bad)).toBe(false);
    const seen = good.seen as { fighters: Record<string, unknown>[] }[];
    const sees = (special: unknown) => ({ ...good, seen: seen.map((o) => ({ ...o, fighters: o.fighters.map((f) => ({ ...f, special })) })) });
    for (const special of [{ name: 'Aegis' }, { name: 'Aegis', fading: true }]) expect(accepted(sees(special))).toBe(true);
    for (const bad of [{ name: 5 }, {}, { name: 'Aegis', fading: false }, null]) expect(accepted(sees(bad)), JSON.stringify(bad)).toBe(false);
  });
});

describe('Peer message validation: Quirks (docs/plans/enemy-behaviours.md, Stage 4)', () => {
  function memory(): Record<string, unknown> {
    const ai = createAiController(tuning, 'Skilled');
    let m = createMatch(tuning, { bestOf: 1, teams: [0, 1], seed: 3 });
    for (let t = 0; t < 40; t++) m = stepMatch(m, [IDLE_INTENT, ai.intent(m.duel, 1)], tuning);
    return JSON.parse(JSON.stringify(ai.save!()));
  }

  it("an AI memory may hold a None Defence plan and a kickRead (Dumb's rolls), and refuses a malformed kickRead", () => {
    const good = memory();
    expect('kickRead' in good).toBe(false);
    const none = { attacker: 0, attackStart: 12, kind: 'None', direction: 'Left', pressAt: -1 };
    for (const ok of [{ ...good, defencePlan: none }, { ...good, kickRead: { kicker: 0, defend: false } }, { ...good, kickRead: { kicker: 2, defend: true } }]) {
      const m = resync(matchState(), [null, ok]);
      expect(parseNetMessage(m)).toEqual(m);
    }
    for (const bad of [null, { kicker: 0 }, { kicker: -1, defend: true }, { kicker: 0, defend: 1 }, true])
      expect(parseNetMessage(resync(matchState(), [null, { ...good, kickRead: bad }])), JSON.stringify(bad)).toBeNull();
    expect(parseNetMessage(resync(matchState(), [null, { ...good, defencePlan: { ...none, kind: 'Ignore' } }]))).toBeNull();
  });

  it("a hello's Lineup carries an AI's Quirks (1 to MAX_QUIRKS names, each once; Tuning Data judges them), and a Pool AI's memory may name them", () => {
    const hello = (quirks: unknown) => ({
      type: 'hello',
      protocol: 1,
      tuningHash: 'abcd1234',
      match: { bestOf: 3, seed: 4 },
      lineup: [{ team: 0, pilot: { kind: 'Player', player: 0 } }, { team: 1, pilot: { kind: 'AI', difficulty: 'Expert', quirks }, weapon: 'Halberd' }],
      weapons: ['Halberd'],
      player: 0,
    });
    for (const q of [['Dumb'], ['Dumb', 'Hopper'], ['Anything']]) expect(parseNetMessage(hello(q))).toEqual(hello(q));
    for (const q of [[], 'Dumb', ['Dumb', 'Dumb'], [''], [3], Array.from({ length: MAX_QUIRKS + 1 }, (_, k) => `Q${k}`), ['x'.repeat(33)]]) expect(parseNetMessage(hello(q)), JSON.stringify(q)).toBeNull();
    expect(isQuirkList(['Dumb'])).toBe(true);
    const pool = { bound: { index: 3, since: 10, role: 'Attack' }, difficulty: 'Beginner', style: 'Aggressive', memory: memory() };
    expect(isPoolAiMemory(pool)).toBe(true);
    expect(isPoolAiMemory({ ...pool, quirks: ['Dumb', 'Hopper'] })).toBe(true);
    for (const quirks of [[], ['Dumb', 'Dumb'], 'Dumb', null]) expect(isPoolAiMemory({ ...pool, quirks }), JSON.stringify(quirks)).toBe(false);
    expect(isPoolAiMemory({ ...pool, extra: 1 })).toBe(false);
  });
});

describe('Peer message validation: a Delver Troop in a Duel (docs/plans/enemy-behaviours.md, Stage 0)', () => {
  const uruk = { prefab: 'Ork Smasher', variant: 'Ork Smasher (Skilled)' };
  const withTroop = (troop: unknown) => ({
    type: 'hello',
    protocol: 1,
    tuningHash: 'abcd1234',
    match: { bestOf: 3, seed: 4 },
    lineup: [
      { team: 0, pilot: { kind: 'Player', player: 0 } },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Expert' }, weapon: 'Halberd', troop },
    ],
    weapons: ['Halberd'],
    player: 0,
  });

  it("a hello's Lineup carries an AI's Troop ref: a Prefab and a Variant name and an optional whole tier (Tuning Data judges the names)", () => {
    for (const troop of [uruk, { ...uruk, tier: 1 }, { prefab: 'Goblin', variant: 'Anything' }]) expect(parseNetMessage(withTroop(troop))).toEqual(withTroop(troop));
    for (const troop of [null, 'Ork Smasher', { prefab: 'Ork Smasher' }, { ...uruk, variant: '' }, { ...uruk, tier: 0 }, { ...uruk, tier: 1.5 }, { ...uruk, tier: 10 }, { ...uruk, quirks: [] }, { ...uruk, prefab: 'x'.repeat(65) }])
      expect(parseNetMessage(withTroop(troop)), JSON.stringify(troop)).toBeNull();
  });

  it("a resync carries a Duel's Troops (one entry per Fighter, null for none), and refuses a malformed one", () => {
    const troop = resolveTroop(tuning, uruk);
    const state = (troops: unknown) => {
      const m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, troops: [null, { body: troop.body, maxHp: troop.maxHp, mods: troop.mods }] });
      const plain = JSON.parse(JSON.stringify(m)) as MatchState;
      return { ...plain, config: { ...plain.config, troops } };
    };
    const good = state([null, { body: 'uruk', maxHp: troop.maxHp, mods: storedMods(troop.mods) }]);
    expect(parseNetMessage(resync(good))).toEqual(resync(good));
    for (const bad of [[null], [null, null], [null, { body: 'uruk', maxHp: 0 }], [null, { body: '', maxHp: 80 }], [null, { body: 'uruk', maxHp: 80, mods: { damage: 1 } }], [null, { body: 'uruk', maxHp: 80, hp: 3 }]])
      expect(parseNetMessage(resync(state(bad))), JSON.stringify(bad)).toBeNull();
    // Only a Duel fields one.
    expect(parseNetMessage(resync({ ...good, config: { ...good.config, format: 'Gauntlet' } }))).toBeNull();
  });

  it('a resync carries an unarmed Troop and its Fighter with no Weapon, and refuses either marked with anything but true', () => {
    const troop = { body: 'brawler', maxHp: 70, unarmed: true as const };
    const good = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, troops: [null, troop] }))) as MatchState;
    expect(good.duel.fighters.map((f) => f.noWeapon)).toEqual([undefined, true]);
    expect(parseNetMessage(resync(good))).toEqual(resync(good));
    for (const bad of [false, 1, null]) {
      expect(parseNetMessage(resync({ ...good, config: { ...good.config, troops: [null, { ...troop, unarmed: bad }] } } as unknown as MatchState))).toBeNull();
      expect(parseNetMessage(resync({ ...good, duel: { ...good.duel, fighters: good.duel.fighters.map((f, i) => (i === 1 ? { ...f, noWeapon: bad } : f)) } } as unknown as MatchState))).toBeNull();
    }
  });
});

describe('Peer message validation: the pace Mods and a Duel Fighter\'s own Mods (docs/plans/enemy-behaviours.md, Stage 5)', () => {
  const slow = storedMods({ ...NO_MODS, walkSpeed: 0.7, windUp: 1.35 });
  const slowMatch = () => JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, fighterMods: [null, slow] }))) as MatchState;
  const withFighterMods = (m: MatchState, mods: unknown) => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 1 ? { ...f, mods } : f)) } });

  it("a resync carries a Slow Fighter's Mods (each pace Mod only when not 1) and config.fighterMods, and refuses a malformed one", () => {
    const good = slowMatch();
    expect(good.config.fighterMods).toEqual([null, slow]);
    expect(parseNetMessage(resync(good))).toEqual(resync(good));
    // A pace Mod may be left out (1); written as 1, at 0 or below, or not a number, it is refused. An unknown key is refused.
    const { walkSpeed: _w, ...noWalk } = slow;
    expect(parseNetMessage(resync(withFighterMods(good, noWalk)))).not.toBeNull();
    for (const bad of [{ ...slow, walkSpeed: 1 }, { ...slow, windUp: 0 }, { ...slow, windUp: -1 }, { ...slow, walkSpeed: '0.7' }, { ...slow, haste: 2 }, { ...NO_MODS }])
      expect(parseNetMessage(resync(withFighterMods(good, bad))), JSON.stringify(bad)).toBeNull();
    for (const bad of [[slow], [null, null], [null, { ...slow, windUp: 1 }], [null, { damage: 1 }], 'slow'])
      expect(parseNetMessage(resync({ ...good, config: { ...good.config, fighterMods: bad } })), JSON.stringify(bad)).toBeNull();
    // Only a Duel, and never on a Fighter with a Troop (its Troop carries its Mods).
    expect(parseNetMessage(resync({ ...good, config: { ...good.config, format: 'Gauntlet' } }))).toBeNull();
    expect(parseNetMessage(resync({ ...good, config: { ...good.config, troops: [null, { body: 'uruk', maxHp: 80 }] } }))).toBeNull();
  });

  it("a resync carries an armoured Fighter's poise Mod (only when not 0) and what its Poise has spent, and refuses a malformed one", () => {
    const armoured = storedMods({ ...NO_MODS, poise: 3 });
    const m = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, fighterMods: [null, armoured] }))) as MatchState;
    const withPoise = (poise: unknown) => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 1 ? { ...f, poise } : f)) } });
    expect(parseNetMessage(resync(m))).toEqual(resync(m));
    expect(parseNetMessage(resync(withPoise({ spent: 2, tick: 40 })))).toEqual(resync(withPoise({ spent: 2, tick: 40 })));
    for (const bad of [{ spent: 0, tick: 40 }, { spent: 1.5, tick: 40 }, { spent: 1, tick: -1 }, { spent: 1 }, 3])
      expect(parseNetMessage(resync(withPoise(bad))), JSON.stringify(bad)).toBeNull();
    for (const bad of [{ ...armoured, poise: 0 }, { ...armoured, poise: 1.5 }, { ...armoured, poise: -1 }])
      expect(parseNetMessage(resync(withFighterMods(m, bad))), JSON.stringify(bad)).toBeNull();
  });

  it('a resync of a Match without Mods anywhere has no fighterMods key, as before', () => {
    const plain = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 }))) as MatchState;
    expect('fighterMods' in plain.config).toBe(false);
    expect(parseNetMessage(resync(plain))).toEqual(resync(plain));
  });
});

describe("Peer message validation: a Duel's Throwables (docs/plans/throwables.md, Stage 3)", () => {
  const SPEAR = 'Throwing Spear';
  const armed = () => JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, throwables: [SPEAR, null] }))) as MatchState;

  it('a resync carries config.throwables and the Fighters carrying them, and refuses a malformed one', () => {
    const good = armed();
    expect(good.config.throwables).toEqual([SPEAR, null]);
    expect(parseNetMessage(resync(good))).toEqual(resync(good));
    for (const bad of [[SPEAR], [null, null], [SPEAR, ''], [SPEAR, 3], SPEAR])
      expect(parseNetMessage(resync({ ...good, config: { ...good.config, throwables: bad } })), JSON.stringify(bad)).toBeNull();
    // Only a Duel picks them.
    expect(parseNetMessage(resync({ ...good, config: { ...good.config, format: 'Gauntlet' } }))).toBeNull();
  });

  it("a hello's Lineup carries each slot's Throwable", () => {
    const lineup = [
      { team: 0, pilot: { kind: 'Player', player: 0 }, throwable: SPEAR },
      { team: 1, pilot: { kind: 'Player', player: 1 }, throwable: 'Fuma Shuriken' },
    ];
    const hello = { type: 'hello', protocol: 1, tuningHash: 'abcd1234', match: { bestOf: 3 }, lineup, weapons: ['Halberd', 'Longsword'], player: 1 };
    expect(parseNetMessage(hello)).toEqual(hello);
    expect(parseNetMessage({ ...hello, lineup: [{ ...lineup[0], throwable: '' }, lineup[1]] })).toBeNull();
    expect(parseNetMessage({ ...hello, lineup: [{ ...lineup[0], throwable: 7 }, lineup[1]] })).toBeNull();
  });
});

describe("Peer message validation: a hello's Match options never name Throwables", () => {
  it('refuses throwables in hello.match (the Lineup carries them)', () => {
    expect(parseNetMessage({ type: 'hello', protocol: 1, tuningHash: 'abcd1234', match: { bestOf: 3, throwables: ['Throwing Spear', null] } })).toBeNull();
  });

  it('a resync carries a Troop with no Throwable and its Fighter, and refuses either marked with anything but true, or with a Throwable too', () => {
    const troop = { body: 'goblin', maxHp: 70, noThrowable: true as const };
    const good = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3, troops: [null, troop] }))) as MatchState;
    expect(good.duel.fighters.map((f) => f.noThrowable)).toEqual([undefined, true]);
    expect(parseNetMessage(resync(good))).toEqual(resync(good));
    const marked = (over: object) => ({ ...good, duel: { ...good.duel, fighters: good.duel.fighters.map((f, i) => (i === 1 ? { ...f, ...over } : f)) } }) as unknown as MatchState;
    for (const bad of [false, 1, null]) {
      expect(parseNetMessage(resync({ ...good, config: { ...good.config, troops: [null, { ...troop, noThrowable: bad }] } } as unknown as MatchState))).toBeNull();
      expect(parseNetMessage(resync(marked({ noThrowable: bad })))).toBeNull();
    }
    expect(parseNetMessage(resync(marked({ throwable: 'Throwing Spear' })))).toBeNull();
  });
});
