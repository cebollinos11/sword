/** A Kick pressed a moment too early waits in the Local Controller until its Fighter can start it, run against the real Simulation. */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createInitialState, kickTimings, secondsToTicks, step, type SimState } from '../sim';
import { KICK_QUEUE_SECONDS, LocalController } from './local';

const tuning = loadTuningData();
const QUEUE = secondsToTicks(KICK_QUEUE_SECONDS);

/** One Fighter alone, driven by a Local Controller; `before(t)` feeds it input before Tick t is sampled. The Ticks a Kick started on. */
function kicksStarted(ticks: number, before: (local: LocalController, t: number) => void): number[] {
  const local = new LocalController();
  let s: SimState = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }]);
  const at: number[] = [];
  for (let t = 0; t < ticks; t++) {
    before(local, t);
    s = step(s, [local.intent(s, 0)], tuning);
    if (s.events.some((e) => e.type === 'KickPhase' && e.phase === 'Wind-up')) at.push(t);
  }
  return at;
}

const tap = (local: LocalController): void => {
  local.keyDown('KeyF');
  local.keyUp('KeyF');
};

/** A Block held to Tick 30, F tapped at Tick `f`, and whatever `more` does. */
const outOfBlock = (f: number, more: (local: LocalController, t: number) => void = () => {}): number[] =>
  kicksStarted(200, (local, t) => {
    if (t === 0) local.buttonDown('block');
    if (t === 30) local.buttonUp('block');
    if (t === f) tap(local);
    more(local, t);
  });

describe('Kick queue', () => {
  it('starts at once from Idle, and only once', () => {
    expect(kicksStarted(200, (local, t) => t === 5 && tap(local))).toEqual([5]);
  });

  it('a press late in a Block Kicks as soon as the Block is over, once', () => {
    const started = outOfBlock(25);
    expect(started).toHaveLength(1);
    expect(started[0]).toBeGreaterThanOrEqual(30);
    expect(started[0]).toBeLessThanOrEqual(25 + QUEUE);
  });

  it('a press too long before is dropped', () => {
    expect(outOfBlock(30 - QUEUE - 5)).toEqual([]);
  });

  it('another Action pressed after it takes its place', () => {
    expect(outOfBlock(25, (local, t) => t === 27 && local.buttonDown('attack'))).toEqual([]);
  });

  it('a second press late in a Kick follows it with another', () => {
    const end = kickTimings(tuning, 'Arming Sword').end + tuning.kick.whiffRecovery;
    const started = kicksStarted(end * 2, (local, t) => (t === 0 || t === end - 5) && tap(local));
    expect(started).toHaveLength(2);
    expect(started[1]! - end).toBeLessThanOrEqual(2);
  });

  it('letting go of everything (focus lost) drops it', () => {
    expect(outOfBlock(25, (local, t) => t === 26 && local.releaseAll())).toEqual([]);
  });
});
