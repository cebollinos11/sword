import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type TuningData } from '../tuning';
import { attack, createInitialState, createMatch, duelPlacements, hashValue, hold, IDLE_INTENT, stepMatch, TICK_RATE, wait, type MatchState } from '../sim';
import { createAiController, scriptedController, type Controller } from '../controllers';
import { createSandboxSession, duelSandbox, matchSandbox, type Sandbox } from './sandboxSession';
import { compareReplay, parseReplay, recordingSandbox, recordReplay, ReplayError, runReplay, serializeReplay } from './replay';

const tuning = loadTuningData();

/** Play a sandbox session through a recorder to the end (or `ticks`) and record it as a replay. */
function playAndRecord<S extends object>(sandbox: Sandbox<S>, initial: S, controllers: Controller[], ticks: number) {
  const recorder = recordingSandbox(sandbox);
  const session = createSandboxSession(recorder, initial, controllers);
  while (!session.over && session.frontier < ticks) session.advance();
  return { session, replay: recordReplay(tuning, session.history as never, recorder.intentsOf(session.history)) };
}

/** The Exchange-style scripted Duel at 1.3 m: an Overhead Blocked, then an Overhead landing through a Block in the wrong Direction. */
function scriptedDuel(t: TuningData = tuning) {
  const a = [...wait(20), ...attack('Overhead'), ...wait(101), ...attack('Overhead')];
  const b = [...hold(105, { block: true, direction: 'Overhead' as const }), ...wait(5), ...hold(100, { block: true, direction: 'Left' as const })];
  return playAndRecord(duelSandbox(t), createInitialState(t, 1, duelPlacements(1.3)), [scriptedController(a), scriptedController(b)], 300);
}

const aiMatch = () =>
  playAndRecord(matchSandbox(tuning), createMatch(tuning, { arena: 'circle', bestOf: 1, seed: 11 }), [createAiController(tuning, 'Hard'), createAiController(tuning, 'Normal')], TICK_RATE * 60 * 5);

describe('Recording a sandbox Duel', () => {
  it('captures the seed, the starting placements and one Intent per Fighter per Tick', () => {
    const { session, replay } = scriptedDuel();
    expect(replay.setup).toEqual({ kind: 'Duel', seed: 1, placements: [
      { position: { x: 0, z: -0.65 }, facing: 0 },
      { position: { x: 0, z: 0.65 }, facing: Math.PI },
    ], weapons: ['Arming Sword', 'Arming Sword'], teams: [0, 1] });
    expect(replay.ticks).toBe(session.frontier);
    expect(replay.ticks).toBe(300);
  });

  it('records the outcome that happened: one Block, one Hit by Fighter 0, no winner yet', () => {
    const { replay } = scriptedDuel();
    expect(replay.outcome.winner).toBe('Undecided');
    expect(replay.outcome.hits).toHaveLength(1);
    expect(replay.outcome.hits[0]).toMatchObject({ attacker: 0, defender: 1 });
    expect(replay.outcome.damageDealt[0]).toBeGreaterThan(20);
    expect(replay.outcome.damageDealt[1]).toBe(0);
  });
});

describe('Replaying with unchanged Tuning Data', () => {
  it('reproduces a scripted Duel exactly', () => {
    const { replay } = scriptedDuel();
    const report = compareReplay(parseReplay(serializeReplay(replay)), tuning);
    expect(report.tuningChanged).toBe(false);
    expect(report.differences).toEqual([]);
    expect(report.identical).toBe(true);
    expect(report.replayed).toEqual(replay.outcome);
  });

  it('reproduces an AI vs AI Match from the recorded Intents alone, without the AI', () => {
    const { session, replay } = aiMatch();
    expect(session.over).toBe(true);
    expect(replay.setup).toEqual({ kind: 'Match', seed: 11, config: { bestOf: 1, distance: 2, spacing: 1.5, interDuelTicks: 210, weapons: ['Arming Sword', 'Arming Sword'], teams: [0, 1], arena: 'circle' } });
    expect(replay.outcome.winner).not.toBe('Undecided');
    expect(replay.outcome.hits.length).toBeGreaterThan(0);
    const run = runReplay(parseReplay(serializeReplay(replay)), tuning);
    expect(run.outcome).toEqual(replay.outcome);
  }, 30_000);

  it("keeps each Fighter's Throwable in a recorded Match (docs/plans/throwables.md, Stage 3)", () => {
    const start = createMatch(tuning, { arena: 'circle', bestOf: 1, seed: 11, distance: 7, throwables: ['Throwing Spear', 'Fuma Shuriken'] });
    const { replay } = playAndRecord(matchSandbox(tuning), start, [createAiController(tuning, 'Hard'), createAiController(tuning, 'Normal')], TICK_RATE * 20);
    const parsed = parseReplay(serializeReplay(replay));
    expect(parsed.setup.kind === 'Match' && parsed.setup.config.throwables).toEqual(['Throwing Spear', 'Fuma Shuriken']);
    expect(runReplay(parsed, tuning).outcome).toEqual(replay.outcome);
  }, 30_000);

  it('a replay file keeps a throw, a held throw and a Sheathe press', () => {
    const t = [...wait(5), ...hold(1, { throw: true }), ...hold(20, { throwHeld: true }), ...wait(80), ...hold(1, { sheathe: true }), ...wait(60)];
    const { replay } = playAndRecord(duelSandbox(tuning), createInitialState(tuning, 1, duelPlacements(6)), [scriptedController(t), scriptedController([])], 170);
    const pressed = (r: typeof replay) => r.intents.flatMap((l, k) => [l[0]!.throw && `throw ${k}`, l[0]!.throwHeld && `held ${k}`, l[0]!.sheathe && `sheathe ${k}`].filter(Boolean));
    const parsed = parseReplay(serializeReplay(replay));
    expect(pressed(replay).length).toBe(22);
    expect(pressed(parsed)).toEqual(pressed(replay));
    expect(runReplay(parsed, tuning).outcome).toEqual(replay.outcome);
  });

  it('records the Intents actually fed after a scrub-back and a different branch', () => {
    const recorder = recordingSandbox(duelSandbox(tuning));
    let pressing = false;
    const toggle: Controller = { intent: () => ({ ...IDLE_INTENT, attack: pressing }) };
    const session = createSandboxSession(recorder, createInitialState(tuning, 1, duelPlacements(1.3)), [toggle, scriptedController([])]);
    for (let t = 0; t < 120; t++) session.advance();
    session.seek(10);
    pressing = true;
    session.advance();
    pressing = false;
    for (let t = 0; t < 100; t++) session.advance();
    const intents = recorder.intentsOf(session.history);
    expect(intents).toHaveLength(111);
    expect(intents[10]![0]!.attack).toBe(true);
    const replay = recordReplay(tuning, session.history, intents);
    expect(replay.outcome.hits).toHaveLength(1);
    expect(compareReplay(replay, tuning).identical).toBe(true);
  });
});

describe('Replaying after a Tuning Data change', () => {
  it('reports the changed damage and hits', () => {
    const { replay } = scriptedDuel();
    const stronger: TuningData = withWeapon(tuning, { damage: tuning.weapons['Arming Sword']!.damage * 2 });
    const report = compareReplay(replay, stronger);
    expect(report.tuningChanged).toBe(true);
    expect(report.identical).toBe(false);
    expect(report.replayed.damageDealt[0]).toBeCloseTo(replay.outcome.damageDealt[0]! * 2, 6);
    expect(report.differences.some((d) => d.startsWith('Damage dealt by Fighter 0'))).toBe(true);
    expect(report.differences.some((d) => d.startsWith('Hit 1'))).toBe(true);
  });

  it('reports a changed winner', () => {
    const { replay } = scriptedDuel();
    const lethal: TuningData = withWeapon(tuning, { damage: 10_000 });
    const report = compareReplay(replay, lethal);
    expect(report.replayed.winner).toBe(0);
    expect(report.differences).toContain('Winner: Undecided → Fighter 0');
  });

  it('reports a hit that no longer lands (the Hit Zones shrank to nothing)', () => {
    const { replay } = scriptedDuel();
    const tiny = Object.fromEntries(Object.entries(tuning.hitZones).map(([k, z]) => [k, { ...z, radius: 0.0001 }]));
    const report = compareReplay(replay, { ...tuning, hitZones: tiny as TuningData['hitZones'] });
    expect(report.replayed.hits.length).toBeLessThan(replay.outcome.hits.length);
    expect(report.differences).toContain(`Hits: ${replay.outcome.hits.length} → ${report.replayed.hits.length}`);
  });
});

describe('Replay files', () => {
  it('rejects a file that is not a replay, naming the problem', () => {
    expect(() => parseReplay('{"format":"something-else"}')).toThrow(ReplayError);
    expect(() => parseReplay('not json')).toThrow(ReplayError);
    const { replay } = scriptedDuel();
    const broken = JSON.parse(serializeReplay(replay));
    broken.intents[0].intents = 'nope';
    expect(() => parseReplay(JSON.stringify(broken))).toThrow(/intents\[0\]/);
  });

  it('round-trips an Intent with the Special button held', () => {
    const a = [...hold(5, { special: true, direction: 'Left' as const }), ...wait(5)];
    const { replay } = playAndRecord(duelSandbox(tuning), createInitialState(tuning, 1, duelPlacements(1.3)), [scriptedController(a), scriptedController(wait(10))], 10);
    const back = parseReplay(serializeReplay(replay));
    expect(back.intents.some((tickIntents) => tickIntents[0]!.special === true)).toBe(true);
    expect(back.intents[0]![0]!).toMatchObject({ special: true });
    expect(back.intents[9]![0]!.special).not.toBe(true);
  });

  it('reads the Special button of a version 2 replay, which called it `whirlwind`', () => {
    const { replay } = playAndRecord(duelSandbox(tuning), createInitialState(tuning, 1, duelPlacements(1.3)), [scriptedController(hold(3, { special: true })), scriptedController(wait(3))], 3);
    const old = JSON.stringify({ ...JSON.parse(serializeReplay(replay)), version: 2 }).replaceAll('"special":true', '"whirlwind":true');
    expect(old).toContain('whirlwind');
    expect(parseReplay(old).intents).toEqual(parseReplay(serializeReplay(replay)).intents);
  });

  it('stores runs of repeated Intents compactly', () => {
    const { replay } = scriptedDuel();
    const file = JSON.parse(serializeReplay(replay));
    expect(file.intents.length).toBeLessThan(40);
  });
});

describe('Replaying a Delver Run', { timeout: 60_000 }, () => {
  const delverTuning: TuningData = { ...tuning, delver: { ...tuning.delver, tiers: 1, floorsPerTier: 2 } };

  it('rebuilds the Run through createMatch and reaches the same final hash', () => {
    let m: MatchState = createMatch(delverTuning, { format: 'Gauntlet', bestOf: 1, seed: 5, arena: 'gen:greybox:99', teams: [0, 0, 1, 1, 1, 1] });
    const history = [m];
    const intents: (typeof IDLE_INTENT)[][] = [];
    for (let k = 0; k < 120; k++) {
      const these = m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, move: { x: 0, z: 1 }, face: k < 60 ? 0 : 1 } : IDLE_INTENT));
      intents.push(these);
      m = stepMatch(m, these, delverTuning);
      history.push(m);
    }
    expect(m.duel.fighters[0]!.position).not.toEqual(history[0]!.duel.fighters[0]!.position);
    const replay = recordReplay(delverTuning, history, intents);
    expect(replay.setup.kind === 'Match' && replay.setup.config.format).toBe('Gauntlet');
    const run = runReplay(parseReplay(serializeReplay(replay)), delverTuning);
    expect(hashValue(run.final)).toBe(hashValue(m));
    // A version 1 Gauntlet replay was a Hall-graph Run: refused, not replayed into a different game. A version 1 Duels replay still plays.
    const v1 = (text: string) => JSON.stringify({ ...JSON.parse(text), version: 1 });
    expect(() => parseReplay(v1(serializeReplay(replay)))).toThrow(/Hall-graph Run/);
    expect(() => parseReplay(v1(serializeReplay(scriptedDuel().replay)))).not.toThrow();
  });
});
