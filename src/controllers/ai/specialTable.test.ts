import { describe, expect, it } from 'vitest';
import { loadTuningData, type EffectFlags } from '../../tuning';
import { answerFor, effectWorth, GOOD_THROW, holdWorth, type Look, shockWorth, shotsWorth, throwScore, USE_RATE, type WaveLook, WAVE_TO, waveWorth } from './specialTable';

const { specials } = loadTuningData().specials;
/** Facing one standing enemy a step out of reach, unhurt. */
const calm: Look = { hp: 1, gap: 1.5, blocks: false, shields: false, closing: false, near: 0, bigBlow: false, spins: false };
const worth = (flags: EffectFlags, look: Partial<Look> = {}) => effectWorth(flags, { ...calm, ...look });

describe('when a Special is worth using, by its kind and its flags', () => {
  it('no Flurry into a raised shield, but Hellfire is', () => {
    const { Flurry, Hellfire } = specials as Record<string, EffectFlags>;
    const shield = { gap: 0, blocks: true, shields: true };
    expect(worth(Flurry!, { gap: 0 })).toBe(1);
    expect(worth(Flurry!, shield)).toBe(0);
    expect(worth(Hellfire!, shield)).toBeGreaterThan(0.5);
  });

  it('has a rate for every kind of Special there is', () => {
    for (const special of Object.values(specials)) expect(USE_RATE[special.kind], special.name).toBeDefined();
  });

  it('switches nothing on with nobody near, whatever the flags', () => {
    for (const special of Object.values(specials)) if (special.kind === 'effect') expect(worth(special), special.name).toBe(0);
  });

  it('a faster swing, or one without Recovery: with someone in reach', () => {
    for (const flags of [{ swingSpeed: 1.8 }, { noRecovery: true }] as const) {
      expect(worth(flags, { gap: 0 })).toBe(1);
      expect(worth(flags, { gap: 1 })).toBe(0);
    }
  });

  it('healing by Hits: only wounded, and about to fight', () => {
    expect(worth({ lifeSteal: 0.5 }, { gap: 0 })).toBe(0);
    expect(worth({ lifeSteal: 0.5 }, { gap: 0, hp: 0.5 })).toBe(1);
    expect(worth({ lifeSteal: 0.5 }, { gap: 3, hp: 0.5 })).toBe(0);
  });

  it('invulnerable: in danger, from a big blow, low HP or several of them', () => {
    const aegis = { invulnerable: true } as const;
    expect(worth(aegis, { gap: 0, near: 1 })).toBe(0);
    expect(worth(aegis, { near: 1, hp: 0.3 })).toBe(1);
    expect(worth(aegis, { near: 0, hp: 0.3 })).toBe(0);
    expect(worth(aegis, { near: 1, hp: 0.7, bigBlow: true })).toBe(1);
    expect(worth(aegis, { near: 2, hp: 0.6 })).toBe(1);
    expect(worth(aegis, { near: 3 })).toBeGreaterThan(0);
  });

  it('unblockable: at one that Blocks, or as the two close in; a full Spin-up only with a Weapon that spins', () => {
    expect(worth({ unblockable: true }, { gap: 0, blocks: true })).toBe(1);
    expect(worth({ unblockable: true }, { gap: 0.8, closing: true })).toBeGreaterThan(0);
    expect(worth({ unblockable: true }, { gap: 0 })).toBe(0);
    expect(worth({ fullSpinUp: true }, { gap: 0.8, closing: true })).toBe(0);
    expect(worth({ fullSpinUp: true }, { gap: 0.8, closing: true, spins: true })).toBeGreaterThan(0);
  });

  it('a mix of flags is worth the most any of them is', () => {
    expect(worth({ lifeSteal: 0.5, unblockable: true }, { gap: 0, blocks: true })).toBe(1);
    expect(worth({ lifeSteal: 0.5, unblockable: true }, { gap: 0, hp: 0.4 })).toBe(1);
  });

  it('a wave: at several in a line, one that flees or is busy; at a lone one free to dodge it, now and then from near, readily from afar, and never from too far off', () => {
    const look = { gap: 2, dist: 4, line: 1, flees: false, busy: false };
    const w = (more: Partial<WaveLook> = {}) => waveWorth({ ...look, ...more });
    expect(w()).toBeGreaterThan(0);
    expect(w()).toBeLessThan(0.5);
    for (const more of [{ line: 2 }, { flees: true }, { busy: true }]) expect(w(more)).toBe(1);
    for (const dist of [8, 15, WAVE_TO - 0.5]) expect(w({ dist, gap: dist - 2 })).toBeGreaterThan(0.5);
    expect(w({ dist: WAVE_TO + 0.1 })).toBe(0);
    expect(w({ dist: WAVE_TO - 0.5, flees: true })).toBe(1);
    expect(w({ dist: WAVE_TO + 0.1, flees: true, line: 3 })).toBe(0);
    expect(w({ line: 0 })).toBe(0);
    // In reach there is no time to charge one.
    expect(w({ gap: -0.2, dist: 1.4 })).toBe(0);
  });

  it('a shock: at several, or at one that is busy; at one free to Jump it, now and then', () => {
    expect(shockWorth(0, false)).toBe(0);
    expect(shockWorth(2, false)).toBe(1);
    expect(shockWorth(1, true)).toBe(1);
    expect(shockWorth(1, false)).toBeGreaterThan(0);
    expect(shockWorth(1, false)).toBeLessThan(0.5);
  });

  it('shots: at a group or one that flees, neither too near nor too far', () => {
    expect(shotsWorth(4, 2, false)).toBe(1);
    expect(shotsWorth(4, 1, true)).toBe(1);
    expect(shotsWorth(4, 1, false)).toBe(0);
    expect(shotsWorth(1, 3, true)).toBe(0);
    expect(shotsWorth(8, 3, true)).toBe(0);
  });

  it('a hold: on one that is busy, and the more so with a hazard to throw it into', () => {
    expect(holdWorth(true, false)).toBeGreaterThan(holdWorth(false, false));
    expect(holdWorth(false, true)).toBeGreaterThan(holdWorth(false, false));
  });

  it('a throw: a hazard before friends of its victim, friends before nothing, and its own friends never', () => {
    const at = (l: Partial<Parameters<typeof throwScore>[0]>) => throwScore({ deadly: false, wall: false, foes: 0, mates: 0, ...l });
    expect(at({ deadly: true })).toBeGreaterThan(at({ foes: 1 }));
    expect(at({ foes: 1 })).toBeGreaterThanOrEqual(GOOD_THROW);
    expect(at({})).toBeLessThan(GOOD_THROW);
    expect(at({ deadly: true, foes: 2, mates: 1 })).toBeLessThan(at({}));
    // A Wall in the way: it never gets there.
    // A Wall slams it, but keeps it from what is beyond.
    expect(at({ wall: true })).toBeGreaterThanOrEqual(GOOD_THROW);
    expect(at({ deadly: true, wall: true })).toBeLessThan(at({ deadly: true }));
    expect(at({ wall: true, mates: 1 })).toBeLessThan(at({}));
  });
});

describe('how a running Special is answered', () => {
  it('each flag has its answer, and a mix has them all', () => {
    const effect = (flags: EffectFlags) => answerFor({ kind: 'effect', name: 'Test', cost: 50, aiRestSeconds: 0, seconds: 5, ...flags });
    expect(effect({ noRecovery: true })).toEqual({ back: true, noOpening: true });
    expect(effect({ invulnerable: true })).toEqual({ back: true, spare: true });
    expect(effect({ unblockable: true })).toEqual({ back: true, noBlock: true });
    expect(effect({ lifeSteal: 0.5, unblockable: true })).toEqual({ back: true, noTrade: true, noBlock: true });
  });

  it('a Primed Blade it Feints at, a wave it Ducks and Chambers rather than Block; a cast, a hold and a Whirlwind are answered as they come', () => {
    for (const special of Object.values(specials)) {
      if (special.kind === 'primed') expect(answerFor(special)).toEqual({ feint: true });
      else if (special.kind === 'wave') expect(answerFor(special)).toEqual({ through: true });
      else if (special.kind === 'effect') expect(answerFor(special)?.back, special.name).toBe(true);
      else expect(answerFor(special), special.name).toBeNull();
    }
  });
});
