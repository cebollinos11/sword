# Footsteps: the stages left

The remaining work of `docs/plans/footsteps.md`, written to be picked up by a fresh session. Read that plan first: its sections 1 to 6 are
the agreed design, and its "Stage N Result" sections say what was actually built (a Result overrides anything older in the plan).

Status (2026-12-03): Stages 1 to 3 are done and pushed on branch `ccr-da14f2ea-y7kpou`:
1. Fighters' steps by pace (crouch, walk, run, and scuffs), with their own Hearing (`audio.steps`).
2. A Delver Floor's unpromoted Warband Soldiers' steps, made up from how far they walk (`crowdSteps`).
3. Steps past a Wall or from another level, quieter and duller (`stepOcclusion`).

Left: **Stage 4** (the recorded clips, and how each Body sounds underfoot) and **Stage 5** (a dev view to tune it all on a real Floor).

Decided along the way (do not reopen):
- **Audio only.** Warbands do not hear the party; crouching changes only how the Player's steps sound. Simulated noise is section 8 of the
  plan, a later, separate piece of work.
- **No floor materials.** A step sounds the same on any floor. Jumps and landings keep their Arena surfaces (`arenaSurface`) as before.
- **The clips come from the user** (below), not from a sourced pack.

> ## ⚠ Before Stage 4: the user will provide the footstep clips
>
> The user will supply **different footstep clips** (for the paces, and possibly scuffs and an armour layer) before Stage 4 starts. **Do
> not start Stage 4 until they have been provided**, and do not source or generate clips in their place. Until then the synthesised stand-in
> (`WebAudioPlayer.footstep`, `src/audio/synth.ts`) keeps playing.
>
> When they arrive, fit the clip sets to what was actually provided: the names below (`step-walk`, `step-run`, `step-crouch`, `step-scuff`,
> `step-armour`) are the plan's, not a requirement on the user. If a pace has no clip, it keeps the synthesised sound. Ask the user for the
> credit line of each set for `public/sfx/CREDITS.md` if it did not come with the clips.
>
> Stage 5 does not need the clips: it may be done first.

## Stage 4: the clips, and how each Body sounds underfoot

### What it adds
1. **The recorded clips.** Each provided set goes into `public/sfx/` as `<set>-<n>.mp3`, gets an entry in `STOCK_CLIPS`
   (`src/audio/stock.ts`: its `count` and `level`) and a line in `public/sfx/CREDITS.md` (`stock.test.ts` checks both: every variant exists
   and every set is credited). A `'Footstep'` case in `stockFor` picks the set by `pace`, or the scuff set when `stride < audio.steps.scuff`
   (`stockFor` has no Tuning Data today: pass the scuff threshold in, or mark the scuff on the cue in `SimAudio`).
   - The level and place still come from `footstepHearing` (it is folded into the player's placement before `sound` runs), so the clip's
     own `level` is only its loudness against the other sets. Keep the synth as the fallback until a clip has loaded, as for every cue.
   - Variety: the player already never plays the same variant twice running per set (`lastVariant`) and varies the rate ±4%. Add a level
     variation of about ±2 dB for steps (a stride of identical levels sounds mechanical), and if the clips have distinct heel and toe
     takes, alternate them by `foot`.
2. **Footing**, a table in `data/audio.json` (`audio.steps.footing`), by Body, like `audio.voices.bodies` (`voiceOf`,
   `src/tuning/voices.ts`): `light`, `normal` (the default), `heavy`, `armoured` or `silent`. A starting table, to check against the Bodies
   in CONTEXT.md (Body):
   ```json
   "footing": { "goblin": "light", "snake": "light", "wraith": "silent", "uruk": "heavy", "croc": "heavy",
                "tinman": "armoured", "templar": "armoured" }
   ```
   - `light`: quieter, a little higher. `heavy`: louder, lower, more low end. Each footing's level and rate in the Tuning Data, parsed and
     validated like the rest of `audio.steps` (`parseSteps`, `src/tuning/index.ts`).
   - `armoured`: the armour layer (`step-armour`, or the existing `armor` clips pitched up, or a synthesised jingle) over walk and run steps;
     never over a crouch or a scuff.
   - `silent`: no step at all. Open question, ask the user before building: the wraith fully silent, or a faint cloth whisper so it is
     not unfair?
   - The Body is filled in by `SimAudio`, as for the Voices (`Bodies`, `voiced()` in `src/audio/listener.ts`): a Fighter's by its index, a
     Crowd Soldier's by its own (`soldier`). The Simulation never knows Bodies. A cue with no Body known plays `normal`.
3. **Weight from Size.** A Fighter's `size` (`FighterState.size`: height and thickness, absent for the standard body) and a Crowd Soldier's
   (`CrowdState.sizeHeight`, `sizeThick`) give a `weight`: a bigger body's steps are a little lower and louder, a smaller one's lighter.
   Keep it subtle (a few semitones and a couple of dB across the whole Size range) so footing, not Size, is what tells the Troops apart.
4. **Ducking** (left over from Stage 1): a clash, a Hit or a Block ducks the steps for a moment (a short sidechain on a steps bus in the
   WebAudio player), so in a fight the fight is heard and in a quiet Hall the steps are the loudest thing. The duck's depth and length in
   `audio.steps`.

### Tests
- `stockFor`: each pace picks its set; a scuff picks the scuff set; a pace with no set stays synthesised.
- Footing: each footing's level and rate; `silent` plays nothing (no cue reaches the player, or `footstepHearing` gives gain 0); an unknown
  Body is `normal`; `armoured` adds the layer on walk and run only.
- `SimAudio` fills in a Fighter's and a Soldier's Body on their Footstep cues (as `voices.test.ts` does for voiced cues).
- Weight: a bigger Size is heavier, the standard body is neutral, and the whole Size range stays inside the bounds.
- Tuning: `audio.steps.footing` refuses an unknown footing name; footing levels and the duck are validated.

### Done when
The clips play in a Duel and on a Floor (check in the browser, not only in tests); a goblin patrol, an Ork's and a templar's sound different
by ear; the wraith follows the user's answer; steps duck under a clash. Write a "Stage 4 Result" into `docs/plans/footsteps.md`, update the
Footstep entry in `CONTEXT.md`, then commit and push.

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
