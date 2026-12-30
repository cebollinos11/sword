/**
 * Footsteps (docs/plans/footsteps.md): how one footfall is heard. Its pace sets how loud it is and how far it carries (`audio.steps`, a
 * shorter Hearing than the fight's); a scuff (a turn in place, a shuffle) is quieter; the listener's own steps play quietly, centred and dry,
 * and an ally's under an enemy's, so the steps that tell the Player something stand out. Pure, so it is tested headlessly; the WebAudio player
 * applies it.
 */
import { inSight, type BattleMap, type Vec3 } from '../sim';
import { footingOf, type StepHearing } from '../tuning';
import type { FootstepCue, SoundCue } from './cues';
import { CHEST, placement, UNPLACED, type Ears, type Placement } from './spatial';

/** How `cue` is heard from `ears`: its placement, with its pace's level (and the own, ally and scuff shares) folded into `gain`. */
export function footstepHearing(cue: FootstepCue, ears: Ears | null, steps: StepHearing): Placement {
  let level = steps.levels[cue.pace] * (cue.level ?? 1);
  if (cue.stride < steps.scuff) level *= steps.scuffLevel;
  let place: Placement;
  if (!ears) place = UNPLACED;
  else if (cue.fighter !== undefined && cue.fighter === ears.fighter) {
    // One's own step: as if at the ears, with no room on it.
    place = UNPLACED;
    level *= steps.own;
  } else {
    place = placement(cue.at, ears, { ...steps, far: steps.far * steps.reach[cue.pace] }, cue.flat);
    if (ears.team !== undefined && cue.team === ears.team) level *= steps.ally;
  }
  const oc = cue.occluded && ears ? steps.occluded : null;
  if (!oc) return { ...place, gain: place.gain * level };
  return {
    ...place,
    gain: place.gain * level * oc.gain,
    cutoff: Math.min(place.cutoff ?? oc.muffle, oc.muffle),
    wet: Math.min(1, place.wet + (cue.occluded === 'level' ? oc.wet : 0)),
  };
}

/**
 * Whether a step at `at` is heard from `ears` past a Wall (`'wall'`: the Floor's Walls stand across the line between them, the same test a
 * Warband sees by, `inSight`) or from another level (`'level'`, on a map of several levels: their feet `levelHeight` or more apart, as the Crowd tells levels apart), or
 * in the open (null). `flat`: `at`'s height is not known, so only the Walls on the ground plan count. The ears are a Fighter's chest; its
 * feet are `CHEST` below.
 */
export function stepOcclusion(map: BattleMap, ears: Ears, at: Vec3, flat: boolean, levelHeight: number): 'wall' | 'level' | null {
  const feet = ears.position.y - CHEST;
  const [ey, sy] = flat ? [NaN, NaN] : [feet, at.y];
  if (!inSight(map.fields, ears.position.x, ears.position.z, at.x, at.z, 0, ey, sy)) return 'wall';
  // Only a map of several levels has levels: on the open field a hillside is not another floor.
  if (!flat && map.fields.levels && Math.abs(at.y - feet) >= levelHeight) return 'level';
  return null;
}

/** One footfall's recorded sound (Stage 4): which clips, and how, before its placement and the player's random variation. */
export interface StepSound {
  /** The Body's pack: one of them plays, never the same twice running. */
  readonly clips: readonly string[];
  /** Playback rate (pitch and speed), before slow motion. */
  readonly rate: number;
  /** Loudness against the clip's own (the pace's level and distance are the placement's, `footstepHearing`). */
  readonly level: number;
  /** Its own low-pass (Hz), or null: a crouched or scuffing foot is softer. */
  readonly muffle: number | null;
  /** The armour layer over it, for an armoured Body's walk or run. */
  readonly armour: { readonly clips: readonly string[]; readonly rate: number; readonly level: number } | null;
}

/** The left foot comes down a shade higher than the right, so a walk has a gait to it, not a drum. */
const LEFT_FOOT = 1.02;

/**
 * How `cue` sounds in its stepper's footing (`audio.steps.footing`): its Body's pack at its Body's pitch and volume, each pace's rate and
 * muffle on top, a scuff softer still, a bigger Size lower and louder, and the armour layer over an armoured Body's walk or run. Null when
 * the pack has no clips: the step stays synthesised.
 */
export function stepSound(cue: FootstepCue, steps: StepHearing): StepSound | null {
  const f = steps.footing;
  const footing = footingOf(f, cue.body);
  const clips = f.packs[footing.pack] ?? [];
  if (clips.length === 0) return null;
  const scuff = cue.stride < steps.scuff;
  const bulk = cue.bulk ?? 1;
  const rate = footing.pitch * f.rate[cue.pace] * (scuff ? f.scuffRate : 1) * (cue.foot === 'left' ? LEFT_FOOT : 1) * bulk ** -f.size.pitch;
  const muffles = [f.muffle[cue.pace], scuff ? f.scuffMuffle : 0].filter((m) => m > 0);
  const armoured = footing.armour && !scuff && cue.pace !== 'crouch' && f.armour.clips.length > 0;
  return {
    clips,
    rate,
    level: footing.volume * bulk ** f.size.level,
    muffle: muffles.length > 0 ? Math.min(...muffles) : null,
    armour: armoured ? { clips: f.armour.clips, rate: f.armour.rate * footing.pitch, level: f.armour.level } : null,
  };
}

/** The fight's sounds that duck the steps for a moment (`audio.steps.duck`): steel meeting steel or flesh. */
export const DUCKS_STEPS: ReadonlySet<SoundCue['sound']> = new Set(['Hit', 'Quake', 'Grab', 'Block', 'Resist', 'Chamber', 'WallStrike', 'CrowdBlow', 'FumaStrike', 'Firework', 'Disarm', 'Bind', 'Effect', 'SpecialHit']);
