/**
 * Footing (Tuning Data `audio.steps.footing`, docs/plans/footsteps.md): which recorded footfalls each Body steps with, like the Voices
 * (`voices.ts`). A Body steps with one of the step packs at its own pitch and volume, with an armour layer for the armoured ones; a bigger
 * Size steps a little lower and louder. Presentation only, like the rest of `audio`: left out of the Tuning Data hash.
 */
import { finiteNumber, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';
import type { StepPaceName } from './index';

const PACES: readonly StepPaceName[] = ['crouch', 'walk', 'run'];

/** How one Body steps: its pack, multipliers that set it apart from other Bodies on the same pack, and whether its armour jingles. */
export interface Footing {
  readonly pack: string;
  /** Playback rate: above 1 lighter and quicker, below 1 heavier and slower. */
  readonly pitch: number;
  /** Loudness against the pack's own. */
  readonly volume: number;
  /** A walk or a run (never a crouch or a scuff) carries the armour layer over the step. */
  readonly armour: boolean;
}

export interface FootingTuning {
  /** Each step pack's clips: file names under `public/sfx/` without `.mp3`, one footfall each. */
  readonly packs: Readonly<Record<string, readonly string[]>>;
  /** How a Body not named in `bodies` (and the bare Skeleton) steps. */
  readonly default: Footing;
  /** Each Body's footing, by Body name. */
  readonly bodies: Readonly<Record<string, Footing>>;
  /** Each pace's playback rate on top of the Body's pitch (a run a little harder and quicker, a crouch slower). */
  readonly rate: Readonly<Record<StepPaceName, number>>;
  /** Each pace's own low-pass (Hz; 0: none): a crouched foot rolls down softly. */
  readonly muffle: Readonly<Record<StepPaceName, number>>;
  /** A scuff (`audio.steps.scuff`) plays at this rate and with this low-pass (Hz), on top of its pace's. */
  readonly scuffRate: number;
  readonly scuffMuffle: number;
  /** Random variation each footfall: ±this share of rate, and ±this many dB of level, so a stride is never a drum. */
  readonly jitter: number;
  readonly levelJitter: number;
  /** The armour layer: its clips, its rate and its level against the step's. */
  readonly armour: { readonly clips: readonly string[]; readonly rate: number; readonly level: number };
  /** A Body's bulk (height × thickness, 1 the standard body) raised to `-pitch` scales the rate, to `level` the level. */
  readonly size: { readonly pitch: number; readonly level: number };
}

/** The footing a Body steps with (`body` undefined: a bare Skeleton, or one not known). */
export function footingOf(footing: FootingTuning, body: string | undefined): Footing {
  return (body !== undefined && Object.hasOwn(footing.bodies, body) ? footing.bodies[body] : undefined) ?? footing.default;
}

/** Every clip a footfall may play (every pack's and the armour layer's), once each, to load up front. */
export function allFootingClips(footing: FootingTuning): string[] {
  return [...new Set([...Object.values(footing.packs).flat(), ...footing.armour.clips])];
}

const CLIP_NAME = /^[a-z0-9][a-z0-9-]*$/;
const FOOTING_KEYS = ['pack', 'pitch', 'volume', 'armour'];

function clipList(raw: unknown, where: string): string[] {
  if (!Array.isArray(raw) || raw.some((c) => typeof c !== 'string' || !CLIP_NAME.test(c))) {
    throw new TuningDataError(`${where} must be a list of clip names (files in public/sfx/ without .mp3), got ${JSON.stringify(raw)}`);
  }
  return raw as string[];
}

export function parseFooting(raw: unknown, where = 'audio.steps.footing'): FootingTuning {
  const f = record(raw, where);
  const rawPacks = record(f.packs, `${where}.packs`);
  const packs: Record<string, string[]> = {};
  for (const [name, clips] of Object.entries(rawPacks)) packs[name] = clipList(clips, `${where}.packs.${name}`);
  const parseOne = (entry: unknown, at: string): Footing => {
    const b = record(entry, at);
    for (const key of Object.keys(b)) if (!FOOTING_KEYS.includes(key)) throw new TuningDataError(`${at}.${key} is not a footing setting (${FOOTING_KEYS.join(', ')})`);
    if (typeof b.pack !== 'string' || !Object.hasOwn(packs, b.pack)) {
      throw new TuningDataError(`${at}.pack must be one of the step packs (${Object.keys(packs).join(', ')}), got ${JSON.stringify(b.pack)}`);
    }
    if (b.armour !== undefined && typeof b.armour !== 'boolean') throw new TuningDataError(`${at}.armour must be true or false, got ${JSON.stringify(b.armour)}`);
    return {
      pack: b.pack,
      pitch: b.pitch === undefined ? 1 : positiveNumber(b, 'pitch', at),
      volume: b.volume === undefined ? 1 : nonNegativeNumber(b, 'volume', at),
      armour: b.armour === true,
    };
  };
  const rawBodies = record(f.bodies, `${where}.bodies`);
  const bodies: Record<string, Footing> = {};
  for (const [body, entry] of Object.entries(rawBodies)) bodies[body] = parseOne(entry, `${where}.bodies.${body}`);
  const perPace = (key: string, positive: boolean): Record<StepPaceName, number> => {
    const r = record(f[key], `${where}.${key}`);
    return Object.fromEntries(PACES.map((p) => [p, positive ? positiveNumber(r, p, `${where}.${key}`) : nonNegativeNumber(r, p, `${where}.${key}`)])) as Record<StepPaceName, number>;
  };
  const jitter = nonNegativeNumber(f, 'jitter', where);
  if (jitter >= 0.5) throw new TuningDataError(`${where}.jitter must be under 0.5 (a share of the rate), got ${jitter}`);
  const ar = record(f.armour, `${where}.armour`);
  const sz = record(f.size, `${where}.size`);
  const size = { pitch: finiteNumber(sz, 'pitch', `${where}.size`), level: finiteNumber(sz, 'level', `${where}.size`) };
  // Footing, not Size, tells the Troops apart: across the whole Size range a step moves at most a few semitones and a few dB.
  if (Math.abs(size.pitch) > 0.5 || Math.abs(size.level) > 0.5) throw new TuningDataError(`${where}.size: pitch and level must be within ±0.5, got ${size.pitch}, ${size.level}`);
  return {
    packs,
    default: parseOne(f.default, `${where}.default`),
    bodies,
    rate: perPace('rate', true),
    muffle: perPace('muffle', false),
    scuffRate: positiveNumber(f, 'scuffRate', where),
    scuffMuffle: nonNegativeNumber(f, 'scuffMuffle', where),
    jitter,
    levelJitter: nonNegativeNumber(f, 'levelJitter', where),
    armour: { clips: clipList(ar.clips, `${where}.armour.clips`), rate: positiveNumber(ar, 'rate', `${where}.armour`), level: nonNegativeNumber(ar, 'level', `${where}.armour`) },
    size,
  };
}
