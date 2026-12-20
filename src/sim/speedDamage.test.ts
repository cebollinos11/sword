import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { hitDamage, speedFactor } from './combat';

/** The bounded speed factor (ADR 0034): a Hit's damage follows its Blade Speed only within `fighter.speedDamage`. */
describe('speedDamage', () => {
  const tuning = loadTuningData();
  const sword = tuning.weapons['Arming Sword']!;
  const flail = tuning.weapons['Flail']!;
  const { min, max } = tuning.fighter.speedDamage!;

  it('is bounded in the Tuning Data at 0.75 to 1', () => {
    expect(tuning.fighter.speedDamage).toEqual({ min: 0.75, max: 1 });
  });

  it('holds a slow contact at min and a fast one at max, and leaves one between as it is', () => {
    expect(speedFactor(tuning, 0.1)).toBe(min);
    expect(speedFactor(tuning, 3)).toBe(max);
    expect(speedFactor(tuning, 0.9)).toBe(0.9);
    expect(hitDamage(tuning, sword, 'torso', sword.speed * 0.05)).toBeCloseTo(sword.damage * min, 9);
    expect(hitDamage(tuning, sword, 'torso', sword.speed * 2)).toBeCloseTo(sword.damage * max, 9);
    expect(hitDamage(tuning, sword, 'torso', sword.speed)).toBeCloseTo(sword.damage, 9);
  });

  it('keeps the Hit Zone and the shaft multipliers on top', () => {
    const slow = sword.speed * 0.2;
    expect(hitDamage(tuning, sword, 'head', slow)).toBeCloseTo(sword.damage * min * tuning.hitZones.head.multiplier, 9);
    const halberd = tuning.weapons['Halberd']!;
    expect(hitDamage(tuning, halberd, 'limbs', slow, false)).toBeCloseTo(halberd.damage * min * tuning.hitZones.limbs.multiplier * halberd.shaftDamage, 9);
  });

  it("bounds a Flail's own swing and multiplies its Spin-up on top", () => {
    const spin = flail.spinUp!.to;
    // A fast swing, fully spun: the swing is held at max and the Spin-up still adds its share.
    expect(hitDamage(tuning, flail, 'torso', flail.speed * 1.2 * spin, true, spin)).toBeCloseTo(flail.damage * max * spin, 9);
    // A slow swing, unspun (below 1): held at min, then the weaker Spin-up.
    const from = flail.spinUp!.from;
    expect(hitDamage(tuning, flail, 'torso', flail.speed * 0.3 * from, true, from)).toBeCloseTo(flail.damage * min * from, 9);
  });

  it('is unbounded where the Tuning Data has none', () => {
    const { speedDamage: _, ...fighter } = tuning.fighter;
    const free: TuningData = { ...tuning, fighter };
    expect(hitDamage(free, sword, 'torso', sword.speed * 0.1)).toBeCloseTo(sword.damage * 0.1, 9);
    expect(hitDamage(free, sword, 'torso', sword.speed * 1.5)).toBeCloseTo(sword.damage * 1.5, 9);
  });
});
