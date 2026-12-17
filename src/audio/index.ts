/**
 * Audio: listens to Simulation events and plays synthesised sounds and stock clips. Lives outside the Simulation (ADR 0001); the Simulation never
 * imports it.
 */
import type { AudioTuning, TuningData } from '../tuning';
import { SimAudio } from './listener';
import { StepGate } from './stepGate';
import { WebAudioPlayer } from './synth';
import { MusicDirector, matchMood } from './musicState';
import { MusicPlayer } from './music';
import type { MatchState } from '../sim';

export { arenaSurface, matchCues, soundCues, type SoundCue, type Surface } from './cues';
export { SimAudio, type Bodies, type SoundPlayer } from './listener';
export { matchUiCues, namedItemSound, UiSounds, type ItemSound, type UiCue, type UiSound } from './ui';
export { CHEST, placement, type Ears, type Placement } from './spatial';
export { footstepHearing } from './footsteps';
export { footstepsEnabled, setFootstepsEnabled } from './footstepsSetting';
export { StepGate, type HeardStep } from './stepGate';
export { effectsVolume, musicVolume, volumeGain, type VolumeSetting } from './volume';
export { WebAudioPlayer } from './synth';
export { MusicDirector, matchMood, sceneMood, type MusicScene } from './musicState';
export { MusicPlayer } from './music';

/**
 * A SimAudio playing through WebAudio, unlocked by the first click or key press on the page; `hearing` places its sounds in the world,
 * and `tuning` (the Simulation's Tuning Data) tells the Weapons apart by their look.
 */
export function createBrowserAudio(hearing?: AudioTuning, tuning?: TuningData): SimAudio {
  return browserSound(hearing, tuning).audio;
}

/** A Delver Run's background music (docs/plans/music.md): call it every frame with the Match on screen (null: none), and it plays the mood it calls for. */
export type BrowserMusic = (match: MatchState | null, tuning: TuningData) => void;

/** `createBrowserAudio`, and the Run's music through the same WebAudio context. */
export function createBrowserSound(hearing: AudioTuning, tuning: TuningData): { audio: SimAudio; music: BrowserMusic } {
  const { audio, player } = browserSound(hearing, tuning);
  const music = new MusicPlayer(hearing.music, () => player.audioContext());
  const director = new MusicDirector(hearing.music);
  return { audio, music: (match, t) => music.update(director.update(match ? matchMood(match, t) : null, performance.now() / 1000)) };
}

function browserSound(hearing?: AudioTuning, tuning?: TuningData): { audio: SimAudio; player: WebAudioPlayer } {
  const player = new WebAudioPlayer(hearing);
  player.unlockOn(window);
  // The footsteps' budget and the dev view's watcher sit in front of the player.
  return { audio: new SimAudio(hearing ? new StepGate(player, hearing.steps) : player, tuning), player };
}
