/**
 * Voices (Tuning Data `audio.voices`): which Voice Pack each Body speaks with, and the clips of each pack. Presentation only, like the rest
 * of `audio`: left out of the Tuning Data hash, so peers may differ. See docs/plans/voices.md.
 */
import { finiteNumber, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

/** The Voice Packs. A Body not named in `bodies` speaks with `male`. */
export const VOICE_PACKS = ['male', 'female', 'monster'] as const;
export type VoicePack = (typeof VOICE_PACKS)[number];

/**
 * What a Voice says: calling out on spotting the party, falling, being hurt, letting go into a Whirlwind's Spin, winding up a Fuma Shuriken's Throw, taking up an
 * item (one in every `pickupEvery`), stepping out of a cage as a freed Prisoner, and
 * getting back up when revived, and the two halves of an Earthshaker's yell: beginning it (`earth`), and its blow striking the ground (`shaker`).
 */
export const VOICE_LINES = ['spotted', 'death', 'pain', 'cry', 'fuma', 'pickup', 'freed', 'revive', 'earth', 'shaker'] as const;
export type VoiceLine = (typeof VOICE_LINES)[number];

/** How one Body speaks: its pack, and multipliers that set it apart from other Bodies on the same pack. */
export interface Voice {
  readonly pack: VoicePack;
  /** Playback rate: above 1 higher and quicker, below 1 deeper and slower (WebAudio cannot change one without the other). */
  readonly pitch: number;
  /** Loudness against the line's own level. */
  readonly volume: number;
}

export interface VoiceTuning {
  /**
   * Each pack's clips per line: file names under `public/sfx/` without `.mp3`. A line with none borrows the `male` pack's (at the Body's own
   * pitch); a line no pack has a clip for is not heard.
   */
  readonly packs: Readonly<Record<VoicePack, Readonly<Record<VoiceLine, readonly string[]>>>>;
  /** How loud each line plays (before the Body's `volume` and distance). */
  readonly levels: Readonly<Record<VoiceLine, number>>;
  /** Each Body's Voice, by Body name; any other Body (and a bare Skeleton) speaks with `DEFAULT_VOICE`. */
  readonly bodies: Readonly<Record<string, Voice>>;
  /** Seconds after a Fighter's pain line before it can cry out in pain again. */
  readonly painGap: number;
  /** A Hit weaker than this (0..1, the Hit sound's strength) draws no pain line. */
  readonly painMin: number;
  /** One in every this many painful Hits in earshot is groaned at, counted over everyone together, so a skirmish of many is not a chorus (1: every one). */
  readonly painEvery: number;
  /** A Fighter speaks of one item in every this many it takes up (its 4th, 8th… at 4). */
  readonly pickupEvery: number;
}

export const DEFAULT_VOICE: Voice = { pack: 'male', pitch: 1, volume: 1 };

/** The Voice a Body speaks with (`body` undefined: a bare Skeleton, or one not known). */
export function voiceOf(voices: VoiceTuning, body: string | undefined): Voice {
  return (body !== undefined && Object.hasOwn(voices.bodies, body) ? voices.bodies[body] : undefined) ?? DEFAULT_VOICE;
}

/** The clips `pack` plays for `line`: its own, or the `male` pack's while it has none. */
export function voiceClips(voices: VoiceTuning, pack: VoicePack, line: VoiceLine): readonly string[] {
  const own = voices.packs[pack][line];
  return own.length > 0 ? own : voices.packs.male[line];
}

const CLIP_NAME = /^[a-z0-9][a-z0-9-]*$/;

export function parseVoices(raw: unknown, where = 'audio.voices'): VoiceTuning {
  const v = record(raw, where);
  const rawPacks = record(v.packs, `${where}.packs`);
  for (const name of Object.keys(rawPacks)) {
    if (!(VOICE_PACKS as readonly string[]).includes(name)) throw new TuningDataError(`${where}.packs.${name} is not a Voice Pack (${VOICE_PACKS.join(', ')})`);
  }
  const packs = Object.fromEntries(
    VOICE_PACKS.map((pack) => {
      const at = `${where}.packs.${pack}`;
      const p = record(rawPacks[pack], at);
      for (const line of Object.keys(p)) {
        if (!(VOICE_LINES as readonly string[]).includes(line)) throw new TuningDataError(`${at}.${line} is not a voice line (${VOICE_LINES.join(', ')})`);
      }
      const lines = Object.fromEntries(
        VOICE_LINES.map((line) => {
          const clips = p[line] ?? [];
          if (!Array.isArray(clips) || clips.some((c) => typeof c !== 'string' || !CLIP_NAME.test(c))) {
            throw new TuningDataError(`${at}.${line} must be a list of clip names (files in public/sfx/ without .mp3), got ${JSON.stringify(clips)}`);
          }
          return [line, clips as string[]];
        }),
      );
      return [pack, lines];
    }),
  ) as Record<VoicePack, Record<VoiceLine, string[]>>;
  const rawLevels = record(v.levels, `${where}.levels`);
  const levels = Object.fromEntries(VOICE_LINES.map((line) => [line, nonNegativeNumber(rawLevels, line, `${where}.levels`)])) as Record<VoiceLine, number>;
  const rawBodies = record(v.bodies, `${where}.bodies`);
  const bodies: Record<string, Voice> = {};
  for (const [body, entry] of Object.entries(rawBodies)) {
    const at = `${where}.bodies.${body}`;
    const b = record(entry, at);
    const pack = b.pack;
    if (typeof pack !== 'string' || !(VOICE_PACKS as readonly string[]).includes(pack)) throw new TuningDataError(`${at}.pack must be one of ${VOICE_PACKS.join(', ')}, got ${JSON.stringify(pack)}`);
    for (const key of Object.keys(b)) if (!['pack', 'pitch', 'volume'].includes(key)) throw new TuningDataError(`${at}.${key} is not a Voice setting (pack, pitch, volume)`);
    bodies[body] = {
      pack: pack as VoicePack,
      pitch: b.pitch === undefined ? 1 : positiveNumber(b, 'pitch', at),
      volume: b.volume === undefined ? 1 : nonNegativeNumber(b, 'volume', at),
    };
  }
  const painMin = finiteNumber(v, 'painMin', where);
  if (painMin < 0 || painMin > 1) throw new TuningDataError(`${where}.painMin must be 0 to 1, got ${painMin}`);
  const every = (key: 'painEvery' | 'pickupEvery'): number => {
    const n = finiteNumber(v, key, where);
    if (!Number.isInteger(n) || n < 1) throw new TuningDataError(`${where}.${key} must be a whole number from 1, got ${n}`);
    return n;
  };
  return { packs, levels, bodies, painGap: nonNegativeNumber(v, 'painGap', where), painMin, painEvery: every('painEvery'), pickupEvery: every('pickupEvery') };
}
