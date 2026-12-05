import { afterEach, describe, expect, it } from 'vitest';
import { effectsVolume, MUSIC_VOLUME_DEFAULT, musicVolume, volumeGain } from './volume';

afterEach(() => {
  effectsVolume.set(1);
  musicVolume.set(MUSIC_VOLUME_DEFAULT);
});

describe('volumes', () => {
  it('Sound Effects start full, and are clamped to 0..1 (nonsense is the default)', () => {
    expect(effectsVolume.get()).toBe(1);
    effectsVolume.set(1.5);
    expect(effectsVolume.get()).toBe(1);
    effectsVolume.set(-0.2);
    expect(effectsVolume.get()).toBe(0);
    effectsVolume.set(Number.NaN);
    expect(effectsVolume.get()).toBe(1);
  });

  it('Music starts a little under full, and nonsense is its default', () => {
    expect(musicVolume.get()).toBe(MUSIC_VOLUME_DEFAULT);
    musicVolume.set(Number.NaN);
    expect(musicVolume.get()).toBe(MUSIC_VOLUME_DEFAULT);
  });

  it('plays at the square of the slider, so its middle sounds like half', () => {
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(0.5)).toBe(0.25);
    expect(volumeGain(1)).toBe(1);
  });

  it('the two are independent: each tells only its own listeners, until they unsubscribe', () => {
    const effects: number[] = [];
    const music: number[] = [];
    const offEffects = effectsVolume.listen((g) => effects.push(g));
    const offMusic = musicVolume.listen((g) => music.push(g));
    effectsVolume.set(0.5);
    musicVolume.set(0.2);
    expect(effectsVolume.get()).toBe(0.5);
    expect(musicVolume.get()).toBe(0.2);
    offEffects();
    offMusic();
    effectsVolume.set(0.8);
    expect(effects).toEqual([0.25]);
    expect(music).toHaveLength(1);
    expect(music[0]).toBeCloseTo(0.04);
  });
});
