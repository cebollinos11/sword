# Footsteps

Status: Stages 1 to 5 done (2026-12-03); the numbers in `audio.steps` still wait to be tuned by ear (Stage 5 Result). Audio only for now: Warbands do not hear the party (section 8 stays later).

Footsteps for every Fighter and for a Delver Floor's Crowd Soldiers, in three paces (**crouch**, **walk**, **run**) and with no floor
materials. They serve two modes:

- **Duel**: feel. Your footwork and the opponent's, quiet under the clash of steel.
- **Run (Delve)**: information. A stealthy party must be able to hear a Warband walking nearby (where, how far, how many, through a Wall
  or not) *before* it is seen.

Audio only, like the Voices (`docs/plans/voices.md`): never in the Simulation, nor the Tuning Data hash (ADR 0001). The single exception is
two fields added to an existing Simulation event (below), which change no outcome.

## What exists today

- The Gait already emits a `Step` event (`src/sim/gait.ts`) on every footfall of a full Fighter: walking, turning in place, being pushed,
  and running (`runGait`). `soundCues` ignores it on purpose ("steps are silent", `src/audio/cues.test.ts`); it has never played.
- A Fighter's `crouch` (0..1, eased) and `sheathed` are in its state. Only a Sheathed Fighter reaches `gait.runSpeed` (3.2 m/s).
- A Crowd Soldier has **no Gait** and emits no `Step`: it is plain data (`x`, `z`, `vx`, `vz`, `surface`, `slot`, `squad`) drawn as an
  impostor whose walk clip loops on render time while its speed is at least `WALK_SPEED_MIN` (0.4 m/s, `src/render/impostor.ts`).
- Promoted Soldiers, Unaware ones included, are full Fighters: they have a Gait and emit `Step` like anyone.
- `placement()` (`src/audio/spatial.ts`) places a sound by straight-line distance with a `Hearing` (near, far, rolloff, muffle, pan). It
  ignores Walls and levels.
- `crowdCues` diffs the Crowd Tick to Tick for blows, falls and the Warband's "Spotted" call; the player thins them by rate.
- `synth.ts` has a `footfall(surface)` used by Jump and Land. Jump and Land keep their surfaces; footsteps do not use them.

So there are two sources to design: **Fighter steps** (events exist, need a pace and a sound) and **Crowd steps** (nothing exists; the
audio must invent footfalls from the Crowd's movement).

## 1. Pace

Three paces, decided where the step is taken, in the Gait:

| Pace | When | Feel |
|---|---|---|
| `crouch` | `crouch ≥ 0.5` when the foot lands | soft scuff and cloth; very short reach |
| `walk` | otherwise, on the walking Gait | heel and toe; the reference |
| `run` | the step came from `runGait` | harder impact, shorter, a little kit rattle; carries furthest |

Add `pace: 'crouch' | 'walk' | 'run'` to `StepEvent`. The Gait is the only place that knows for certain whether a footfall came from the
run or the walk, so the classification lives there once instead of being re-guessed in audio from speeds. The Simulation never reads its
events, so it changes no outcome; but a Tick's events are part of the state `hashState` hashes (and peers compare), so the checksums change:
`PROTOCOL_VERSION` is bumped and the AI golden re-recorded. It also gives a later simulated **noise** mechanic (section 8) the same
classification to read.

A step that barely moves the foot (turning in place, a Shove, settling) is a **scuff**: when its length (from the foot's last plant to
`position`) is under `steps.scuff`, it plays at a fraction of its pace's level. Without this, turning on the spot in a Duel would patter.

A Crowd Soldier never crouches. It runs only if its speed reaches `gait.runSpeed` (the Crowd walks at 2.5 m/s, so today it always walks,
chase included). A chasing Warband still needs to sound different from a patrolling one: see "Hurry" in section 3.

## 2. Fighter steps

`soundCues` maps each `Step` to a cue:

```ts
export interface FootstepCue extends Placed {
  readonly sound: 'Footstep';
  readonly fighter: number;          // or soldier, for the Crowd (section 3)
  readonly pace: 'crouch' | 'walk' | 'run';
  readonly scuff: boolean;
  /** 0 (a goblin) … 1 (a tin man in plate): from Size and the Body's footing (section 5). Filled in by SimAudio, like a Voice's `body`. */
  readonly weight?: number;
  readonly armoured?: boolean;
}
```

Placed at the foot (`position`, `y` from the Fighter's feet), not the chest, so a step under a balcony is heard from below.

**Your own steps.** The ears sit on the local Fighter, so its own steps would play at full level and drown everyone else's. `SimAudio` is
told which Fighter is the listener's (add it to `Ears`, or a `setListener(fighter)`), and plays that Fighter's steps at `steps.own` of
their level (about 0.4), centred, dry. They are for the feel of moving, not information. Allies' steps play at `steps.ally` (about 0.6),
so an AI ally trotting behind you does not mask a Warband ahead. Enemies' steps play at full level.

**Benched and fallen** Fighters emit no steps already (no Gait). A Death Ragdoll is not a Gait either.

**Rollback** needs nothing new: `SimAudio` sounds each Tick once, so a re-simulated Tick stays silent. A remote Fighter's steps play from
the predicted Ticks; a misprediction at worst costs or adds one quiet step.

## 3. Crowd steps (the Delve's unpromoted Warbands)

This is the part that matters for stealth, and the one with no Simulation events to hang off.

### Footfalls from distance travelled

`SimAudio` keeps, per Soldier, the distance walked since its last footfall (`stride[i]`, beside `lastCrowd`). Each Tick, for each living
Soldier not promoted (`slot < 0`), moving at least `WALK_SPEED_MIN`:

- add the distance it moved since the last Tick (positions, so it follows the Crowd's low-rate steps without guessing at `stagger`);
- each time it passes half a stride (`walkLoop / 2`, the impostor's own, about `gait.strideLength`), emit a footfall, `left` and `right` in
  turn.

Each Soldier starts at its own offset into the stride, from its index (the impostor's golden-ratio `phaseOf`), so a Warband in Formation
does not march in lock-step. A faster Soldier steps more often by itself; a Soldier standing (a guard at its post) is silent, so a
**quiet room is information too**.

This is pure (state in, cues out, the accumulators in and out), so it is tested headlessly like `crowdCues`. It reads the Crowd only, never
the render clock, so it does not depend on frame rate. The steps do not line up exactly with the impostor's drawn feet; at the distances
the Crowd is heard from (beyond the Bubble's promote distance) nobody can tell. If it ever shows, the impostor's phase can be derived from
the same accumulator instead.

`seek()` clears the accumulators with `lastCrowd`. A Soldier promoted this Tick hands over to its Fighter's Gait (its `slot` turns
non-negative and it drops out here); a demoted one starts a fresh stride.

### Only the Soldiers that matter, and not too many

A 12-Soldier Warband walking is about 40 footfalls a second; four Warbands in earshot would be noise. The rule:

1. **Range.** Only Soldiers within `steps.crowd.range` of the ears (flat), about the reach of a walk step (section 4).
2. **Per Warband.** Of each Warband, only its `steps.crowd.perWarband` (3) nearest moving Soldiers emit footfalls. The rest of its moving
   Soldiers each add a little to those three's level (`1 + log2(moving / perWarband)` capped), so a big patrol sounds heavier than a small
   one without sounding like a crowd of individuals. A traitor's Soldier is of no Warband: it counts alone.
3. **Budget.** At most `steps.crowd.perSecond` Crowd footfalls a second over the whole Floor, the loudest heard first, as the Crowd's blows
   and cries are throttled today.

In a **Battle**, Crowd footfalls are off (`steps.crowd` applies only on a Delver Floor): the din carries the army, and a Battle's
promoted Fighters still step.

### Hurry

A chasing Warband (`CHASE`) is the one the player most needs to notice, and it walks at the same 2.5 m/s as a patrol. Its footfalls get the
`run` pace's sound and reach (not its rate: the rate stays honest to its speed), and `steps.crowd.hurry` more level. An Unaware Warband
(GUARD, PATROL) walks with plain `walk` steps. The player can then tell, by ear, a patrol passing from a hunt coming.

## 4. How far steps carry (the stealth contract)

Steps get their own `Hearing` (`audio.steps`), shorter and steeper than the fight's (`audio.far` 40 m): steps carry less than steel. Each
pace scales its `far` (`steps.reach`):

| Pace | Reach (×`far`) | With `far` 22 m |
|---|---|---|
| crouch | 0.35 | ~8 m |
| walk | 1 | ~22 m |
| run (and a hurrying Warband) | 1.4 | ~31 m |

The rule that ties it to stealth: **a Warband's walk is heard further than a Warband sees** (`delver.sight` 16 m). So in open ground you hear
a patrol a few metres before it can see you, and its steps are clear well inside `sight`. Guard it with a test that reads both Tuning
files: `steps.far × reach.walk ≥ delver.sight + 4`.

### Walls and levels

`placement()` today hears straight through Walls, which for stealth is misleading in both directions: a Warband on the far side of a thick
Wall sounds as close as one in the doorway, and nothing says "they're in the next room".

Add an **occlusion** step for steps (and later for other sounds): when the straight line from the ears to the step crosses a Wall, or the
two are on different levels (feet more than `battle.levels.height` apart), the step plays at `steps.occluded.gain` (about 0.5) and is
muffled to at most `steps.occluded.muffle` Hz. The line test is the one the Warbands' own sight uses ("in sight past the Floor's Walls",
`src/sim/warband.ts`), read-only from outside the Simulation. It is called only for the few steps that survive the range and Warband caps,
so its cost is small; cache the answer per Soldier for a few Ticks if it shows in a profile.

The player's reading is then: clear and panned, it is in your room; dull, it is behind a Wall; dull and roomy, it is above or below.
(Walking distance through the destination fields would be truer than the straight line, but it costs a field per listener and is not needed
to tell a room from the next one. It is the natural upgrade if noise becomes simulated.)

## 5. The sound itself

**Recorded clips, not the synth.** A step repeats several times a second; the synth's single `footfall` would sound mechanical within a
second. Stock clips like the rest of `public/sfx/` (with a `CREDITS.md` line each), loaded up front:

- `step-walk-0..7`, `step-run-0..5`, `step-crouch-0..5` (soft scuffs), `step-scuff-0..3`, `step-armour-0..5` (a short jingle of mail or plate).
- Round-robin with no clip twice in a row per speaker, rate ±5% and level ±2 dB each time, as the Voices vary theirs.
- Left and right feet alternate clip halves (heel-heavy vs toe-heavy) so a walk has a gait to it, not a drum.

**Weight.** A step's `weight` (0..1) lowers its rate a little and its low-pass a little, and raises its level: from the Fighter's Size
(height × thickness) and its Body's **footing**, a small table in `audio.json` like `audio.voices`:

```json
"footing": { "default": "normal", "goblin": "light", "snake": "light", "wraith": "silent",
             "uruk": "heavy", "croc": "heavy", "tinman": "armoured", "templar": "armoured" }
```

`armoured` adds the armour layer to walk and run steps (not crouch, and not scuffs). `silent` plays nothing: a wraith gliding up on you is
its own kind of stealth tension. A Crowd Soldier's footing comes from its Troop's Body, as its Voice does (`Bodies.soldier`). Like the
Voices, the Body is filled in by `SimAudio` from what the game draws; the Simulation does not know Bodies.

So the player can tell, by ear, a goblin patrol from an Ork's or a templar's.

**In the mix.** Steps sit below everything else: a clash or a Hit ducks them (a short sidechain on the steps bus), so in a fight you hear
the fight. In a quiet Hall nothing ducks them and the Warband's steps are the loudest thing in the room, which is the point.

**Slow motion** (the Final Blow Shot) stretches them with every other sound (`setSpeed`).

## 6. Tuning Data

All in `data/audio.json` (presentation only, out of the hash), parsed by `parseHearing` plus the new fields:

```json
"steps": {
  "near": 2, "far": 22, "rolloff": 1.8, "muffle": 700, "farWet": 0.25, "pan": 0.9,
  "levels": { "crouch": 0.25, "walk": 0.55, "run": 1 },
  "reach":  { "crouch": 0.35, "walk": 1, "run": 1.4 },
  "own": 0.4, "ally": 0.6,
  "scuff": 0.12, "scuffLevel": 0.35, "every": 2,
  "occluded": { "gain": 0.5, "muffle": 600 },
  "crowd": { "range": 30, "perWarband": 3, "perSecond": 16, "hurry": 1.25 },
  "footing": { "default": "normal" }
}
```

Numbers are starting points to tune by ear.

## 7. Stages

1. **Fighter steps.** `StepEvent.pace`, `FootstepCue`, the clips, own/ally levels, scuffs, `audio.steps` with its Hearing. Duels are done
   here. Tests: each pace maps to its cue; a turn in place is a scuff; own steps play at `own`; re-simulated Ticks stay silent.
2. **Crowd steps.** The stride accumulators, the range/per-Warband/budget rules, hurry on CHASE, Delver Floors only. Tests (pure, like
   `crowd.test.ts`): a Soldier walking 10 m steps about 10 / (stride / 2) times; a standing guard is silent; a 12-Soldier Warband plays
   from its 3 nearest; the budget holds; a promoted Soldier hands over without a double step; the walk-beats-sight test.
3. **Occlusion.** Walls and levels muffle steps. Test with a spike Floor: a Warband behind a Wall plays occluded, one in the doorway does not.
4. **Footing and weight.** The `footing` table, armour layer, Size weight, `silent`.
5. **Dev view.** A toggle in `?dev=1` (next to Show View Cones) that rings each footfall that plays, coloured by pace, with its heard level:
   the quickest way to tune `far`, the caps and occlusion on a real Floor from the Map Editor without playing a Run.

Each Stage stands on its own; Stage 2 is the one the stealth needs.

**Stage 5 was written out in `docs/plans/footsteps-stages.md`.**

### Stage 1 Result (2026-12-03)
- `StepEvent` carries `pace` (`StepPace`; crouched from `CROUCHED` = 0.5, `src/sim/gait.ts`) and `stride` (m the foot moved from its last
  plant). Checked: 9 AI Matches of 1200 Ticks hash identically with their events stripped, before and after, so only the events changed.
  `PROTOCOL_VERSION` 44 → 45; `src/controllers/aiGolden.testdata.json` re-recorded.
- `FootstepCue` (`src/audio/cues.ts`), heard by `footstepHearing` (`src/audio/footsteps.ts`): the pace's level, `far × reach`, scuffs, own and
  ally shares. `Ears` carries the listener's Fighter and Team (`earsOf`, `src/game.ts`).
- `audio.steps` in `data/audio.json` (`StepHearing`, parsed with the rest of `audio`, out of the hash).
- The sound is a **synthesised stand-in** (`WebAudioPlayer.footstep`): a heel and toe, a harder strike with kit for a run, a soft roll for a
  crouch, a scrape for a scuff. To swap in the recorded clips: put them in `public/sfx/` as `step-walk-<n>.mp3` (and `step-run-`,
  `step-crouch-`, `step-scuff-` if there are several sets), add each set to `STOCK_CLIPS` and a line to `public/sfx/CREDITS.md`, and add a
  `'Footstep'` case to `stockFor` (`src/audio/stock.ts`) picking the set by `pace` (and scuff by `stride`). The level and place still come
  from `footstepHearing`; the synth stays the fallback until the clip loads.
- Not yet: the mix ducking steps under a clash (section 5).
- Tests: `src/audio/footsteps.test.ts`, the pace cases in `src/sim/gait.test.ts`, the Step case in `src/audio/cues.test.ts`.

### Stage 2 Result (2026-12-03)
- `crowdSteps` (`src/audio/crowdSteps.ts`, pure): per Soldier the distance left to its next footfall and its foot (`CrowdStrides`), carried by
  `SimAudio` beside `lastCrowd` and cleared on `seek`. A Soldier walks only at `CROWD_WALK_MIN` (0.4 m/s, the impostor's walk threshold;
  `audio` may not import `render`). A fallen, promoted or just-demoted Soldier, or one put more than 2 m in a Tick, starts its stride afresh.
- `audio.steps.crowd`: `stride` 0.625 m (a Fighter's footfall spacing at the Crowd's 2.5 m/s, held by a test), `range` 30, `perWarband` 3,
  `mass` 2 (a Warband's level is `1 + log2(moving in range / perWarband)`, at most `mass`), `perSecond` 16 (the player's token bucket,
  `CrowdStep`; the Tick's cues come nearest first), `hurry` 1.25.
- `FootstepCue` takes `soldier` (or `fighter`) and an optional `level`; a Soldier's is `flat` (its height is not known).
- Only on a Delver Floor (`crowd.warbands`); a Battle's Crowd stays the din.
- Checked on a real Floor (`gen:greybox:4242`, full-length): listening 6 m beside a patrolling Warband's anchor for 60 s, 8.2 Crowd footfalls
  a second (7.3 audible), at most 2 in a Tick, 0.006 ms a Tick for `crowdSteps`.
- Not yet: the budget is not tested (it lives in the WebAudio player); the steps are not exactly in step with the impostors' drawn feet.

### Stage 3 Result (2026-12-03)
- `stepOcclusion` (`src/audio/footsteps.ts`, pure): `'wall'` when `inSight` (the Warbands' own sight test, with both feet's heights) fails
  between the ears and the step, `'level'` when, on a map of several levels only (`fields.levels`; a Battle's hillside is not another floor),
  the feet are `battle.levels.height` or more apart, else null. The ears' feet are `CHEST` below them.
- `SimAudio.onMatchTick` builds the Arena's map once (`battleMapOf` of `arenaTuning(...).battle`, kept while the Arena and Tuning Data stay;
  any Arena that is not a Battle's or a Floor's has none, so a Duel hears across its Arena as before) and marks every `Footstep` it plays,
  Fighters' and Soldiers' alike, with `occluded`; never the listener's own.
- `crowdSteps` takes `heightOf`: a Soldier's step is placed at its feet on its Walk Surface (`soldierHeight`), no longer `flat`, so it can be
  told to be on another level.
- `audio.steps.occluded`: `gain` 0.5, `muffle` 600 Hz (the duller of it and the distance's), `wet` 0.2 more for another level.
- Checked on a real full-length Floor (`gen:greybox:4242`): of the 34 pairs of Soldiers within 30 m of each other at its start, 12 are past a
  Wall; 0.007 ms a check. Tests: `src/audio/footstepsOcclusion.test.ts` (on that Floor's map).
- Not yet: the straight line, not the walk (a step round a doorway a metre past the jamb is "past a Wall").

### Stage 4 Result (2026-12-03)
- **The clips**: the user's CC0 recordings, 7 sets of 5 single footfalls named by floor (PavementTiles, Tile, Parquet, Linoleum, Rubber,
  Plastic, BootsLinoleum). Since steps have no floor materials, the user chose to map them **by Body, like the Voice Packs**: each set is a
  step pack (`step-<pack>-<n>.mp3`: mono, 44.1 kHz, high-passed at 30 Hz, trailing silence trimmed, every take matched to the same RMS),
  credited in `public/sfx/CREDITS.md`. They are not in `STOCK_CLIPS`: like voice clips they are named in Tuning Data and loaded up front.
- **Footing** (`audio.steps.footing`, `src/tuning/footing.ts`, parsed like `audio.voices`): the packs, a `default` (pavement: the Skeleton,
  the wraith and any Body not named), and per Body `{ pack, pitch, volume, armour }`: tile (female, duelist, vampiress), parquet (prince,
  librarian), linoleum (goblin), rubber (monk, ranger, snake), plastic (brawler, uruk, croc), boots (asturian, templar, tinman; the last two
  armoured). No `light`/`heavy`/`silent` names: a Body's pitch and volume do that. **The wraith steps like anyone** (the user's answer).
- Per pace a `rate` (crouch 0.94, run 1.06) and a `muffle` (crouch 1800 Hz); a scuff plays at `scuffRate` and `scuffMuffle`; each footfall
  varies ±`jitter` (5%) in rate and ±`levelJitter` (2 dB) in level, never the same take twice running per pack; the left foot 2% higher.
- **Armour**: an armoured Body's walk and run (never a crouch or a scuff) carry the `armor` clips at rate 1.6 and a quarter of the level,
  15 ms after the foot.
- **Size**: the cue's `bulk` (height × thickness: `cues.ts` from `FighterState.size`, `crowdSteps` from `CrowdState.sizeHeight/sizeThick`)
  scales the rate by `bulk^-0.15` and the level by `bulk^0.25`: under 6 semitones and 6 dB across the whole Size range (a test holds it).
- `stepSound` (`src/audio/footsteps.ts`, pure) turns a cue into its clips, rate, level, muffle and armour layer; `SimAudio` fills in the
  stepper's Body (a Fighter's or a Soldier's, as for Voices); `WebAudioPlayer.stepClip` plays it, the synth staying the fallback until the
  clips have loaded.
- **Ducking**: every footstep, recorded or synthesised, goes through a steps bus; a Hit, Block, Chamber, WallStrike or CrowdBlow
  (`DUCKS_STEPS`) ducks it to `audio.steps.duck.gain` (0.35) at once, back over about `seconds` (0.6).
- Checked in Chromium through the dev server: all 40 clips fetched and decoded; each step plays one recorded take at its Body's pitch, the
  armour layer only on a templar's walk and run, and a Hit ducks the bus and it recovers. **Not listened to**: the mapping, pitches and
  levels are a first guess from the clips' spectra, to tune by ear.
- Tests: `src/audio/footing.test.ts`.

### Stage 5 Result (2026-12-03)
- **The gate** (`StepGate`, `src/audio/stepGate.ts`): a `SoundPlayer` in front of the WebAudio player (`createBrowserAudio`) that every
  footstep cue passes through. It drops a step too quiet to hear (`INAUDIBLE`, now in `spatial.ts`), spends the Crowd's budget
  (`audio.steps.crowd.perSecond`, a `TokenBucket` on the page's clock; the WebAudio player's own blow and cry limits use the same bucket on
  its context's clock), and tells a watcher (`SimAudio.watchSteps`) of each audible step: where it fell, pace, scuff, occlusion, heard
  gain, Crowd or not, and whether the budget dropped it. The budget moved out of `WebAudioPlayer.play`, so it is tested now (Stage 2's gap).
  One difference: the gate counts while the browser still keeps sound locked (before the first click), where the player counted nothing.
- **The view** (`FootstepRings`, `src/render/footstepRings.ts`): **Show Footsteps** in the pause menu with `?dev=1` (next to Show View
  Cones; off by default, remembered as `sword.footsteps`). Each step played is a ring where it fell, widening and fading over a second:
  crouch blue, walk green, run red, a scuff paler, grey past a Wall (a little less grey from another level), bigger and brighter the louder
  it was heard. A line under the fps reads out the Crowd's footfalls played in the last second against `perSecond`, and those dropped.
- Checked in Chromium on the Set Piece Gallery with `autopilot=1`: the rings at the Fighters' feet, and the readout counting a Warband's
  steps (3 of 16 a second while one fought).
- **Not in the Map Editor**: no Map Editor mode runs a Delver Floor's Warbands or plays sound (its play-test is Battles only, where Crowd
  steps are off), so the view works in a Run only (a dev Run or the Set Piece Gallery). A Delver spectate in the editor, with audio, would be
  its own piece of work.
- **Not tuned**: the numbers in `audio.steps` are unchanged; tuning them needs someone listening. Turn the view on, walk past a patrol and a
  doorway, and adjust `far`, `reach`, `crowd.*` and `occluded` by ear.
- Tests: `src/audio/stepGate.test.ts` (each step reported once and none on re-simulation, the budget, the bucket),
  `src/render/footstepRings.test.ts` (one ring per step played, colours, fade, readout).

### Fewer steps (2026-12-03, after Stage 5)
The user found too many steps: turning in place stepped, a step came after stopping, and a fight was a clatter. Measured headlessly through
`SimAudio` (the Gait emits a `Step` whenever a foot is out of place, not only while walking):
- Turning on the spot: 3 to 4 steps a turn, strides 0.14 to 0.36 m (over `scuff`, so they played as full walk steps).
- Every stop: one more step after the body halted (the feet settling).
- A 1v1 AI fight: about 4.2 steps a second, ~45% of them with the body still (feet shifting under an Attack, a Block, a Stagger).
- A Delver Run (autopilot, two Hard allies, 240 s on `gen:greybox:4242`): 12.7 steps a second, 7 of them the two allies walking behind; the
  promoted Warband Soldiers' steps skipped their Warband's cap and the Crowd's budget.

What changed (audio only; out of the hash):
- **A step plays only while its body moves** (`audio.steps.moving`): at least `speed` 0.3 m/s over the last `seconds` 0.1, and in a
  fighting action (Attack, Block, Stagger, Kick, Throw, Whirlwind, Backflip, Cartwheel, Knockdown, Fall) at least `fighting` 1 m/s, so a lunge or a
  stride in is heard and the feet shifting under a blow are not. The Simulation keeps no velocity: `BodyMotion` (`src/audio/bodyMotion.ts`)
  remembers the bodies over the last Ticks played. Turns in place and the step after a stop are now silent; a crouched or backward walk
  keeps every step.
- **Allies** (`audio.steps.allies` 1): of the listener's moving allies only the nearest is heard.
- **Promoted Warband Soldiers** count in their Warband's `perWarband` nearest with its Crowd Soldiers (`crowdSteps`'s `heardFighters`),
  at the Warband's level, and in the Crowd's per-second budget (the cue carries its `soldier`).
- Result: the AI fight 4.2 to 1.3 steps a second; the Delver Run 12.7 to 8.1 (own 3.2, the nearest ally 3.5, Warbands 1.3).
- Not changed: a walking Fighter's own cadence (a footfall every 15 Ticks at 2.5 m/s, 4 a second), which matches the drawn feet; a
  Battle's promoted Fighters (no Warbands) are not capped, only thinned by the `fighting` rule.

## 8. Later: noise in the Simulation (not in this plan)

`docs/plans/delver.md` ("Stealth", not done yet) proposes **noise**: Warbands hearing the party. Footsteps are the obvious first noise
source, and this design leaves room for it without doing it:

- the pace is already decided in the Gait, so a Simulation rule can read it;
- the Simulation's own radii (how far a Warband hears a running, walking or crouching Fighter) would be Simulation Tuning Data in
  `data/delver.json` (hashed), *not* `audio.steps`, which stays presentation;
- a test should then hold the fairness rule: **you can hear them at least as far as they can hear you**, pace for pace;
- crouching becomes the sneak walk: slow and almost silent to them as well as to you.

## Open questions

- **Clips**: answered: the user provided them (Stage 4), mapped to Bodies like the Voice Packs.
- **Crouch to Warbands**: answered: audio only for now (section 8 stays later).
- **Allies**: answered in part: only the nearest moving ally is heard (`allies` 1), at `ally` 0.6.
- **Wraith**: answered: it steps like any other unit (no `silent` footing).
