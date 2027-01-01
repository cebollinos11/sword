import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch, IDLE_INTENT, stepMatch, type MatchState } from '../sim';
import { readLobbyMessage } from '../lobby/messages';
import { ValidationError, whyInvalid } from '../validate';
import { negativeZeros, parseNetMessage, readNetMessage, restoreNegativeZeros, type WirePath } from './messages';

const tuning = loadTuningData();

/** A real, mid-Duel Match state, as a host would send it in a resync. */
function matchState(): MatchState {
  let m = createMatch(tuning, { bestOf: 3, distance: 1.3, seed: 3 });
  for (let t = 0; t < 40; t++) m = stepMatch(m, [{ ...IDLE_INTENT, attack: t === 0 }, IDLE_INTENT], tuning);
  return JSON.parse(JSON.stringify(m)) as MatchState;
}

const intents = (list: unknown[]) => ({ type: 'intents', tick: 3, streams: [{ player: 1, from: 1, intents: list }], acks: [2, 0] });

describe('a refused message says which field was wrong', () => {
  it('names the path of the bad field, what it must be and what came', () => {
    expect(whyInvalid(() => readNetMessage(intents([IDLE_INTENT, { ...IDLE_INTENT, move: { x: 1, z: 'far' } }])))).toBe('intents.streams[0].intents[1].move.z must be a finite number, got "far"');
    expect(whyInvalid(() => readNetMessage({ type: 'checksum', tick: -1, hash: 'ab' }))).toBe('checksum.tick must be a whole number >= 0, got -1');
    expect(whyInvalid(() => readNetMessage({ type: 'shout' }))).toMatch(/^message\.type must be a message type/);
    expect(whyInvalid(() => readNetMessage({ type: 'refuse', reason: 'Tired', tuningHash: 'ab' }))).toBe('refuse.reason must be one of "TuningDataMismatch", "ProtocolMismatch", got "Tired"');
  });

  it('checks what each Player does on its inventory screen', () => {
    const doing = (activities: unknown) => ({ ...intents([IDLE_INTENT]), activities });
    expect(parseNetMessage(doing([{ player: 1, activity: 'Moving' }, { player: 2, activity: 'Items' }]))).not.toBeNull();
    expect(whyInvalid(() => readNetMessage(doing([{ player: 1, activity: 'Dancing' }])))).toMatch(/^intents\.activities\[0\]\.activity must be one of/);
    expect(parseNetMessage(doing([{ player: 9, activity: 'Items' }]))).toBeNull();
    expect(parseNetMessage(doing([{ player: 1, activity: 'Items' }, { player: 1, activity: 'Moving' }]))).toBeNull();
  });

  it('deep in a resync', () => {
    const state = matchState();
    (state.duel.fighters[1]!.gait.left as { y: unknown }).y = null;
    const m = { type: 'resync', tick: 40, state, ai: [null, null], streams: [] };
    expect(parseNetMessage(m)).toBeNull();
    expect(whyInvalid(() => readNetMessage(m))).toBe('resync.state.duel.fighters[1].gait.left.y must be a finite number, got null');
  });

  it('throws a ValidationError, and returns the message itself when it is valid', () => {
    const good = intents([IDLE_INTENT]);
    expect(readNetMessage(good)).toBe(good);
    expect(() => readNetMessage({ type: 'resyncRequest' })).toThrow(ValidationError);
    expect(() => readNetMessage({ type: 'resyncRequest' })).toThrow('resyncRequest.tick must be a whole number >= 0, got undefined');
  });

  it("a Lobby message's too", () => {
    expect(whyInvalid(() => readLobbyMessage({ type: 'member', seq: 1, name: 'Ann', weapon: 'Halberd', body: 'male', ready: true, seat: { team: 2, index: 0 } }))).toBe(
      'member.seat.team must be a whole number from 0 to 1, got 2',
    );
    expect(whyInvalid(() => readLobbyMessage({ type: 'join', protocol: 1, tuningHash: 'ab', name: 'x'.repeat(65), weapon: 'Halberd', body: 'male' }))).toMatch(/^join\.name must be a string of at most 64 characters/);
  });
});

describe('The -0s of a resync (`negativeZeros`)', () => {
  it('names every one, and puts them back as they were', () => {
    const value = { a: -0, b: [0, -0, { c: -0, d: null }], e: 'x' };
    const sent = JSON.parse(JSON.stringify({ value, paths: negativeZeros(value) })) as { value: unknown; paths: WirePath[] };
    expect(sent.paths).toEqual([['a'], ['b', 1], ['b', 2, 'c']]);
    restoreNegativeZeros(sent.value, sent.paths);
    expect(sent.value).toStrictEqual(value);
  });

  it('changes nothing by a path that leads to no 0 of its own', () => {
    const value = { a: 1, b: [0] };
    restoreNegativeZeros(value, [['a'], ['a', 'x'], ['b', 7], ['nope', 'deep'], ['__proto__', 'x'], ['constructor'], []]);
    expect(value).toStrictEqual({ a: 1, b: [0] });
  });
});
