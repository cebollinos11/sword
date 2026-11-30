import { describe, expect, it } from 'vitest';
import { attack, createInitialState, duelPlacements, trackLength, wait, type Direction, type Track } from '../sim';
import { loadTuningData, type AiRubberband, type TuningData } from '../tuning';
import { createAiController, humansAt, onRubberbandMark, runControllers, scriptedController, type HumanCheck, type RubberbandMark } from './index';

const repo = loadTuningData();

/** A Wall that only stands and Blocks, perfectly; and the Sieve it drops to, which never defends. */
const WALL = { reactionTime: 0.1, mistakeRate: 0, feintRate: 0, aggression: 0, kickRate: 0, throwRate: 0, punish: 0, pressure: 0, footwork: 0, caution: 0 };
const SIEVE = { ...WALL, defendRate: 0 };

function tuningWith(band: Partial<AiRubberband> = {}): TuningData {
  return {
    ...repo,
    ai: {
      ...repo.ai,
      aggression: 0,
      kickRate: 0,
      throwRate: 0,
      difficulties: { ...repo.ai.difficulties, Wall: WALL, Sieve: SIEVE },
      rubberband: { Wall: { to: 'Sieve', blocks: 3, seconds: 5, decay: 8, ...band } },
    },
  };
}

/** Fighter 0 swings `swings` times, one Attack every `every` Ticks, cycling the Directions. */
function swings(n: number, every = 75): Track {
  const dirs: Direction[] = ['Left', 'Right', 'Overhead', 'Thrust'];
  return Array.from({ length: n }, (_, k) => [...attack(dirs[k % 4]!), ...wait(every - 1)]).flat();
}

/** How each of the Wall's (Fighter 1's) defences of Fighter 0's Attacks went, in order: B (Blocked) or H (Hit). */
function outcomes(tuning: TuningData, track: Track, humans?: HumanCheck): { readonly seq: string; readonly ai: ReturnType<typeof createAiController> } {
  const ai = createAiController(tuning, 'Wall', undefined, humans ? { humans } : {});
  const run = runControllers(tuning, createInitialState(tuning, 1, duelPlacements(1.3)), [scriptedController(track), ai], trackLength(track) + 60);
  let seq = '';
  for (const e of run.events) {
    if (e.type === 'Block' && e.defender === 1) seq += 'B';
    if (e.type === 'Hit' && e.attacker === 0) seq += 'H';
  }
  return { seq, ai };
}

describe('AI rubberbanding (ai.rubberband)', () => {
  it('drops to its easier difficulty after `blocks` Blocks in a row of a human\'s Attacks, until it is hit', () => {
    // Three Blocks, then the Sieve takes the next blow, which ends the downgrade: it Blocks again.
    expect(outcomes(tuningWith(), swings(8), humansAt([0])).seq).toBe('BBBHBBBH');
  });

  it('never rubberbands against an AI (no HumanCheck, or one that says no)', () => {
    expect(outcomes(tuningWith(), swings(8)).seq).toBe('BBBBBBBB');
    expect(outcomes(tuningWith(), swings(8), humansAt([2])).seq).toBe('BBBBBBBB');
  });

  it('a difficulty without an entry never rubberbands', () => {
    const t = tuningWith();
    expect(outcomes({ ...t, ai: { ...t.ai, rubberband: {} } }, swings(8), humansAt([0])).seq).toBe('BBBBBBBB');
  });

  it('the downgrade runs out after `seconds`', () => {
    // A 1 s downgrade: three Blocks, a 2.5 s pause, and it Blocks the fourth again.
    const track = [...swings(3), ...wait(150), ...swings(1)];
    expect(outcomes(tuningWith({ seconds: 1 }), track, humansAt([0])).seq).toBe('BBBB');
  });

  it('the streak is forgotten after `decay` seconds without a Block', () => {
    // A 1 s decay with an Attack every 1.25 s: the streak never builds.
    expect(outcomes(tuningWith({ decay: 1 }), swings(8), humansAt([0])).seq).toBe('BBBBBBBB');
    // ...while at 1.5 s it does.
    expect(outcomes(tuningWith({ decay: 1.5 }), swings(4), humansAt([0])).seq).toBe('BBBH');
  });

  it('keeps its streak and downgrade in its memory, so a Rollback replays the same Intents', () => {
    const tuning = tuningWith();
    const track = swings(8);
    const humans = humansAt([0]);
    const a = createAiController(tuning, 'Wall', undefined, { humans });
    const b = createAiController(tuning, 'Wall', undefined, { humans });
    const initial = createInitialState(tuning, 1, duelPlacements(1.3));
    // b is reloaded from a fresh copy of its own memory every Tick, as a Rollback session restores it.
    const reloaded = { intent: (s: Parameters<typeof b.intent>[0], i: number) => {
      const saved = JSON.parse(JSON.stringify(b.save())) as unknown;
      const fresh = createAiController(tuning, 'Wall', undefined, { humans });
      fresh.load(saved);
      const intent = fresh.intent(s, i);
      b.load(fresh.save());
      return intent;
    } };
    const one = runControllers(tuning, initial, [scriptedController(track), a], trackLength(track));
    const two = runControllers(tuning, initial, [scriptedController(track), reloaded], trackLength(track));
    expect(two.final).toEqual(one.final);
  });

  it('tells its listeners each change, for drawing: down at the streak, reset at a Hit or decay, up when the downgrade runs out', () => {
    const heard = (band: Partial<AiRubberband>, track: Track) => {
      const marks: RubberbandMark[] = [];
      const off = onRubberbandMark((m) => marks.push(m));
      try {
        outcomes(tuningWith(band), track, humansAt([0]));
      } finally {
        off();
      }
      expect(marks.every((m) => m.fighter === 1)).toBe(true);
      return marks.map((m) => m.kind).join(' ');
    };
    expect(heard({}, swings(8))).toBe('down reset down reset');
    expect(heard({ seconds: 1 }, [...swings(3), ...wait(150), ...swings(1)])).toBe('down up');
    // Two Blocks, then a pause past the 2 s decay: the streak resets.
    expect(heard({ decay: 2 }, [...swings(2), ...wait(240)])).toBe('reset');
  });
});
