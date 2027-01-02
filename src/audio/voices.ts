/**
 * Voices (docs/plans/voices.md): which voice line a cue is, who says it, and how it sounds in their Voice. Each Body speaks with one of the
 * Voice Packs (male, female, monster) at its own pitch and volume (Tuning Data `audio.voices`). Pure, so it is tested headlessly; the player
 * picks a clip, plays it, and keeps each speaker to one line at a time.
 */
import { voiceClips, voiceOf, type VoiceLine, type VoiceTuning } from '../tuning';
import type { SoundCue } from './cues';

/** One voice line to say. */
export interface Speech {
  readonly line: VoiceLine;
  /** Who says it (`f<fighter>`, or `s<soldier>` for a Soldier, promoted or not): one speaker says one line at a time. */
  readonly speaker: string;
  /** The clips it may play (file names under `public/sfx/` without `.mp3`), one of them at random. */
  readonly clips: readonly string[];
  /** Playback rate (pitch and speed), before the random variation and slow motion. */
  readonly rate: number;
  /** ±this share of random variation in rate each time it plays, so the same clip is never quite the same. */
  readonly jitter: number;
  /** Loudness (before distance). */
  readonly level: number;
  /** Fraction of it sent into the room's reverb. */
  readonly wet: number;
}

/** How each line sits in the mix: its room, its random variation in pitch, and how loud a Soldier in the Crowd says it against a Fighter. */
const DELIVERY: Readonly<Record<VoiceLine, { wet: number; jitter: number }>> = {
  spotted: { wet: 0.25, jitter: 0.03 },
  death: { wet: 0.5, jitter: 0.04 },
  pain: { wet: 0.2, jitter: 0.06 },
  cry: { wet: 0.3, jitter: 0.05 },
  fuma: { wet: 0.25, jitter: 0.04 },
  pickup: { wet: 0.2, jitter: 0.03 },
  freed: { wet: 0.25, jitter: 0.02 },
  revive: { wet: 0.25, jitter: 0.02 },
  earth: { wet: 0.3, jitter: 0.02 },
  shaker: { wet: 0.4, jitter: 0.02 },
};
/** A Crowd Soldier's death cry: quieter than a Fighter's, and varied more, so a Crowd of them are not all one voice. */
const CROWD_LEVEL = 0.75;
const CROWD_JITTER = 0.12;

/** Who Fighter `i` speaks as: the Soldier it is promoted from (one speaker, in the Crowd or out of it), or itself. */
const fighterSpeaker = (i: number, soldier: number | undefined): string => (soldier !== undefined ? `s${soldier}` : `f${i}`);

/** Who `cue` says has just died, so whatever they were saying stops; null for every other cue. */
export function silencedBy(cue: SoundCue): string | null {
  if (cue.sound === 'Death') return fighterSpeaker(cue.fighter, cue.soldier);
  return cue.sound === 'CrowdFall' ? `s${cue.soldier}` : null;
}

/** The voice line `cue` is, who says it and how; null if it is not voiced, too light a Hit to hurt, or its pack has no clip for it. */
export function speechFor(cue: SoundCue, voices: VoiceTuning): Speech | null {
  let line: VoiceLine;
  let speaker: string;
  let level = 1;
  let jitter: number | undefined;
  switch (cue.sound) {
    case 'Death':
      [line, speaker] = ['death', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'Hit':
      if (cue.defender < 0 || cue.strength < voices.painMin) return null;
      [line, speaker] = ['pain', fighterSpeaker(cue.defender, cue.soldier)];
      break;
    case 'WhirlwindCry':
      [line, speaker] = ['cry', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'FumaCry':
      [line, speaker] = ['fuma', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'EarthshakerCry':
      [line, speaker] = [cue.half, fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'PickUp':
      [line, speaker] = ['pickup', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'PrisonerFreed':
      [line, speaker] = ['freed', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'ReviveCry':
      [line, speaker] = ['revive', fighterSpeaker(cue.fighter, cue.soldier)];
      break;
    case 'Spotted':
      [line, speaker] = ['spotted', cue.soldier >= 0 ? `s${cue.soldier}` : `w${cue.warband}`];
      break;
    case 'CrowdFall':
      [line, speaker] = ['death', `s${cue.soldier}`];
      level = CROWD_LEVEL;
      jitter = CROWD_JITTER;
      break;
    default:
      return null;
  }
  const voice = voiceOf(voices, cue.body);
  const clips = voiceClips(voices, voice.pack, line);
  if (clips.length === 0) return null;
  const d = DELIVERY[line];
  return { line, speaker, clips, rate: voice.pitch, jitter: jitter ?? d.jitter, level: level * voices.levels[line] * voice.volume, wet: d.wet };
}

/** Counts the painful Hits in earshot, whoever they hurt, to let one in every `audio.voices.painEvery` be groaned at. */
export class PainCount {
  private hits = 0;
  /** Counts one more; whether it is one to groan at (the `every`th, twice that, …). */
  next(every: number): boolean {
    this.hits = (this.hits + 1) % every;
    return this.hits === 0;
  }
}

/** Every clip any pack plays, once each, to load up front. */
export function allVoiceClips(voices: VoiceTuning): string[] {
  return [...new Set(Object.values(voices.packs).flatMap((pack) => Object.values(pack).flat()))];
}
