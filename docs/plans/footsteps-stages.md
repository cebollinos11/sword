# Footsteps: the stages left

The remaining work of `docs/plans/footsteps.md`, written to be picked up by a fresh session. Read that plan first: its sections 1 to 6 are
the agreed design, and its "Stage N Result" sections say what was actually built (a Result overrides anything older in the plan).

Status (2026-12-03): Stages 1 to 4 are done and pushed on branch `ccr-da14f2ea-y7kpou`:
1. Fighters' steps by pace (crouch, walk, run, and scuffs), with their own Hearing (`audio.steps`).
2. A Delver Floor's unpromoted Warband Soldiers' steps, made up from how far they walk (`crowdSteps`).
3. Steps past a Wall or from another level, quieter and duller (`stepOcclusion`).
4. The user's recorded footfalls, one pack per Body (`audio.steps.footing`), armour, Size and ducking.

Stage 4 (the recorded clips, and how each Body sounds underfoot) and Stage 5 (the dev view, see its Result in the plan) are done too. Left: tuning `audio.steps` by ear with the view on, and the view in the Map Editor (no editor mode runs a Floor's Warbands yet).

Decided along the way (do not reopen):
- **Audio only.** Warbands do not hear the party; crouching changes only how the Player's steps sound. Simulated noise is section 8 of the
  plan, a later, separate piece of work.
- **No floor materials.** A step sounds the same on any floor. Jumps and landings keep their Arena surfaces (`arenaSurface`) as before.
- **The clips came from the user**, mapped to Bodies like the Voice Packs (not to paces). The wraith steps like anyone.

## Stage 4: done

See "Stage 4 Result" in `docs/plans/footsteps.md`: the user's clips, one step pack per Body (like the Voice Packs), the armour layer, Size,
and the steps ducking under the fight. The wraith steps like anyone.

## Stage 5: the dev view

### What it adds
A toggle in dev mode (`?dev=1`), next to **Show View Cones** in the menu (`src/play/menu.ts`), **Show Footsteps**: each footstep that plays
is drawn where it fell, as a ring on the ground that fades out over about a second.
- Colour by pace (crouch, walk, run; a scuff paler), size or opacity by its heard gain (after `footstepHearing`), and dashed or greyed when it
  was `occluded` (`'wall'` or `'level'`).
- A small readout: Crowd footfalls played per second against `audio.steps.crowd.perSecond`, and how many were dropped by the budget.
- Render only: it draws what the audio played, never anything the Simulation reads. `src/render/viewCones.ts` is the model to follow
  (built from the Floor's map, drawn only while its toggle is on).

### How the audio tells the view
The view needs each footstep the player actually played, with where it was and how it was heard. Add a small optional observer to the audio
(for example `SimAudio.onFootstep(listener)`, or a `SoundPlayer` wrapper that records `Footstep` cues and their placement) rather than having
the renderer recompute the rules. The WebAudio player's budget (`take('CrowdStep', ...)`) decides what plays, so the observer must report
from after that check, with the dropped ones counted separately.

This also closes a Stage 2 gap: the per-second budget lives in the WebAudio player and has no test. Move the decision into something pure
(or test the player's `take` directly) while adding the observer.

### Where to use it
Per `CLAUDE.md`, test on a real Floor from the **Map Editor** (its spectate view, `src/mapEditor/ui/spectateOverlays.ts`) rather than by
playing a Run: it is much faster. Walk a patrol past a doorway and up a level, and tune `audio.steps` (`far`, `reach`,
`crowd.range`/`perWarband`/`mass`/`perSecond`, `occluded`) by ear with the rings in view.

### Tests
- The observer reports every played Footstep once, with its placement, and none from a re-simulated Tick.
- The budget: past `perSecond` in a second, the rest are dropped (nearest first kept), and counted.
- The view's rings: one per reported step, coloured by pace, gone after their fade (pure parts headless, as `viewCones.test.ts` does).

### Done when
The toggle works in a Run and in the Map Editor's spectate view, and the numbers in `audio.steps` have been tuned with it. Write a
"Stage 5 Result" into `docs/plans/footsteps.md`, then commit and push.

## Known gaps (not scheduled; mention them, do not fix them unasked)
- Occlusion uses the straight line, not the walk: a Warband just round a doorway's jamb counts as past a Wall.
- Crowd steps are not timed to the impostors' drawn feet (inaudible at the distances they are heard from).
- Open question: is the allies' share (`audio.steps.ally`, 0.6) quiet enough that AI allies never mask an enemy?
