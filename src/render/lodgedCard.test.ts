import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { soundCues } from '../audio/cues';
import { createInitialState, duelPlacements, fighterPose, IDLE_INTENT, step, withThrowable, type SimState } from '../sim';
import { loadTuningData, throwableTuning } from '../tuning';
import { DaggerViews, flashOf } from './daggerView';
import { explodes } from './impacts';

/** The Explosive Ace as it is seen and heard (docs/plans/explosive-ace.md). */
const tuning = loadTuningData();
const ACE = 'Explosive Ace';

/** Every state from the throw at one 5 m off until a while after it exploded. */
function run(): SimState[] {
  let s = createInitialState(tuning, 1, duelPlacements(5));
  s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, ACE, tuning) : f)) };
  const all = [s];
  for (let n = 0; n < 300; n++) all.push((s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning)));
  return all;
}

describe('a stuck card', () => {
  const states = run();
  const { fuse } = throwableTuning(tuning, ACE).blast!;

  it('is drawn on its victim for as long as it counts down, flashing as it beeps, and is gone as it explodes', () => {
    const scene = new THREE.Scene();
    const views = new DaggerViews(scene);
    let shown = 0;
    for (let k = 1; k < states.length; k++) {
      const s = states[k]!;
      views.update(states[k - 1]!, s, 1, 1 / 60, s.fighters.map((f) => fighterPose(f, tuning)), undefined, tuning);
      const glows: THREE.Sprite[] = [];
      scene.traverse((o) => void (o instanceof THREE.Sprite && glows.push(o)));
      expect(glows).toHaveLength(s.lodged?.length ?? 0);
      if (!glows[0]) continue;
      shown++;
      const { x, z } = s.fighters[1]!.position;
      expect(Math.hypot(glows[0].position.x - x, glows[0].position.z - z)).toBeLessThan(0.7);
      const beeps = soundCues(s.events, s, tuning).filter((c) => c.sound === 'Countdown').length;
      expect(glows[0].material.opacity > 0.89).toBe(beeps === 1);
    }
    expect(shown).toBe(fuse);
  });

  it('beeps higher and higher, then booms once', () => {
    const cues = states.flatMap((s) => soundCues(s.events, s, tuning));
    const beeps = cues.flatMap((c) => (c.sound === 'Countdown' ? [c.gone] : []));
    expect(beeps.length).toBeGreaterThan(8);
    expect(beeps).toEqual([...beeps].sort((a, b) => a - b));
    expect(cues.filter((c) => c.sound === 'Firework')).toHaveLength(1);
    expect(flashOf(fuse!)).toBe(1);
  });

  it('draws blood as it cuts, but sparks as it explodes', () => {
    const hits = states.flatMap((s) => s.events.filter((e) => e.type === 'DaggerHit'));
    expect(hits.map((e) => explodes(e, tuning))).toEqual([false, true]);
  });
});
