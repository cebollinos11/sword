/**
 * Footsteps (docs/plans/footsteps.md): how one footfall is heard. Its pace sets how loud it is and how far it carries (`audio.steps`, a
 * shorter Hearing than the fight's); a scuff (a turn in place, a shuffle) is quieter; the listener's own steps play quietly, centred and dry,
 * and an ally's under an enemy's, so the steps that tell the Player something stand out. Pure, so it is tested headlessly; the WebAudio player
 * applies it.
 */
import type { StepHearing } from '../tuning';
import type { FootstepCue } from './cues';
import { placement, UNPLACED, type Ears, type Placement } from './spatial';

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
  return { ...place, gain: place.gain * level };
}
