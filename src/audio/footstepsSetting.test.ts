import { afterEach, describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import type { SoundCue } from './cues';
import { footstepsEnabled, setFootstepsEnabled } from './footstepsSetting';
import { SimAudio } from './listener';

afterEach(() => setFootstepsEnabled(true));

describe('footsteps setting', () => {
  it('is on by default and toggles', () => {
    expect(footstepsEnabled()).toBe(true);
    setFootstepsEnabled(false);
    expect(footstepsEnabled()).toBe(false);
    setFootstepsEnabled(true);
    expect(footstepsEnabled()).toBe(true);
  });

  it('off, no footstep reaches the player and other sounds still do', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (c) => played.push(c) }, loadTuningData());
    const step: SoundCue = { sound: 'Footstep', fighter: 0, foot: 'left', pace: 'walk', stride: 0.6, at: { x: 0, y: 0, z: 0 } };
    const play = (cues: SoundCue[]) => (audio as unknown as { play(c: SoundCue[]): void }).play(cues);
    setFootstepsEnabled(false);
    play([step, { sound: 'Jump', fighter: 0, at: { x: 0, y: 0, z: 0 } } as SoundCue]);
    expect(played.map((c) => c.sound)).toEqual(['Jump']);
    setFootstepsEnabled(true);
    play([step]);
    expect(played.map((c) => c.sound)).toEqual(['Jump', 'Footstep']);
  });
});
