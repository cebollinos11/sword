/**
 * Footsteps (docs/plans/footsteps.md): how one footfall is heard. Its pace sets how loud it is and how far it carries (`audio.steps`, a
 * shorter Hearing than the fight's); a scuff (a turn in place, a shuffle) is quieter; the listener's own steps play quietly, centred and dry,
 * and an ally's under an enemy's, so the steps that tell the Player something stand out. Pure, so it is tested headlessly; the WebAudio player
 * applies it.
 */
import { inSight, type BattleMap, type Vec3 } from '../sim';
import type { StepHearing } from '../tuning';
import type { FootstepCue } from './cues';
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
