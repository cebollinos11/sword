/** Where a Weapon's Head lands by its numbers (`headBand`) against where the Simulation lands it. */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type Size } from '../../tuning';
import { attack, attackTimings, type Direction, DIRECTIONS, type HitEvent, runDuel, wait } from '../../sim';
import { headBand } from './head';

const tuning = loadTuningData();
const SHAFTED = ['Halberd', 'Sledge Hammer'];
const size = (height: number): Size | undefined => (height === 1 ? undefined : { height, thick: 1 });

/** What a swing at a Fighter of the same Size, standing still `distance` away, lands with; null for a miss. */
function lands(weapon: string, direction: Direction, height: number, distance: number): 'head' | 'shaft' | null {
  const ticks = attackTimings(tuning, weapon, direction).end + 5;
  const run = runDuel(tuning, { distance, weapons: [weapon, 'Arming Sword'], sizes: [size(height), size(height)], a: [...attack(direction), ...wait(ticks)] });
  const hit = run.events.find((e): e is typeof e & HitEvent => e.type === 'Hit');
  return hit ? (hit.head ? 'head' : 'shaft') : null;
}

describe('headBand: where the Head of a Weapon with a shaft lands', () => {
  for (const weapon of SHAFTED) {
    // One test per Size: each is dozens of duels per Direction, and all the Sizes together can outlast the timeout on CI.
    for (const height of [0.8, 1, 1.2, 1.4]) {
      it(`${weapon} at Size ${height}: its Head lands from the middle of the band, and from no more than 0.2 m off either end, by Direction`, () => {
        for (const direction of DIRECTIONS) {
          const label = `${direction} at Size ${height}`;
          const band = headBand(tuning, { weapon, size: size(height) }, direction)!;
          expect(lands(weapon, direction, height, (band.lo + band.hi) / 2), label).toBe('head');
          const at: number[] = [];
          for (let d = 0.5; d < 3.7; d += 0.05) if (lands(weapon, direction, height, d) === 'head') at.push(d);
          expect(Math.abs(at[0]! - band.lo), `${label}: near end`).toBeLessThan(0.2);
          expect(Math.abs(at[at.length - 1]! - band.hi), `${label}: far end`).toBeLessThan(0.2);
        }
      });
    }
  }

  it('at a metre a Halberd lands its shaft in every swing, and its Head in a Thrust, drawn back past the hip', () => {
    for (const direction of DIRECTIONS) expect(lands('Halberd', direction, 1, 1.0), direction).toBe(direction === 'Thrust' ? 'head' : 'shaft');
  });

  it('is null for a Weapon whose whole length is its Head, and for the Flail (which has its own rule)', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      for (const direction of DIRECTIONS) expect(headBand(tuning, { weapon }, direction) !== null, `${weapon} ${direction}`).toBe(SHAFTED.includes(weapon));
    }
  });
});
