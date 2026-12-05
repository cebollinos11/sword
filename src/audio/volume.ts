/**
 * The player's two volumes, each 0 (silent) to 1, set on the in-game menu and remembered: Sound Effects (every sound but the music: blows,
 * voices, footsteps; full by default) and Music (docs/plans/music.md; a little under full by default, so it sits under the fight). They are
 * independent: neither scales the other. Each slider is linear in what it shows; the sound's gain is its square, so the slider's middle sounds
 * like half.
 */
import { clamp } from '../math';

/** One remembered volume: its value, and who to tell when it changes. */
export interface VolumeSetting {
  /** The volume, 0..1. */
  get(): number;
  /** The gain it plays at (its square). */
  gain(): number;
  /** Sets (and remembers) the volume, clamped to 0..1, and tells every listener at once. */
  set(value: number): void;
  /** Calls `listener` with the new gain whenever the volume changes; returns the unsubscribe. */
  listen(listener: (gain: number) => void): () => void;
}

/** The gain a volume plays at (its square). */
export function volumeGain(volume: number): number {
  return volume * volume;
}

/** A volume remembered under `key`, `fallback` when nothing (or nonsense) is stored. */
export function volumeSetting(key: string, fallback: number): VolumeSetting {
  const valid = (value: number) => (Number.isFinite(value) ? clamp(value, 0, 1) : fallback);
  let current = fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) current = valid(Number(raw));
  } catch {
    // Storage unavailable: the default.
  }
  const listeners = new Set<(gain: number) => void>();
  return {
    get: () => current,
    gain: () => volumeGain(current),
    set(value) {
      current = valid(value);
      try {
        if (current === fallback) localStorage.removeItem(key);
        else localStorage.setItem(key, String(current));
      } catch {
        // Storage unavailable: the choice just isn't remembered.
      }
      for (const listener of listeners) listener(volumeGain(current));
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Kept from when it was the master volume, so a player's setting carries over. */
export const EFFECTS_VOLUME_KEY = 'sword.volume';
export const MUSIC_VOLUME_KEY = 'sword.musicVolume';
export const MUSIC_VOLUME_DEFAULT = 0.6;

/** Sound Effects: every sound but the music. */
export const effectsVolume = volumeSetting(EFFECTS_VOLUME_KEY, 1);
/** Music: the Run's background music only. */
export const musicVolume = volumeSetting(MUSIC_VOLUME_KEY, MUSIC_VOLUME_DEFAULT);
