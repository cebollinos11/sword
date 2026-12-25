# Animation & feel polish: hit reactions, follow-through, impact feel, soft landing

> Status: Stages 1–4 done. Stages 1–4 below are independent; do them in order, one commit (or more) per Stage. Mark each Stage done here (with a short Result) when it lands.
>
> **Stage 1 done.** Result: a blade Hit's Stagger carries `from`, the side the blow came from as the defender sees it, so it is the Hit's Direction mirrored for Left and Right (a Left swing lands on the right and plays `StaggerRight`). The plan first said to pass the Hit's Direction unchanged; that would have flinched the body toward the blade. `StaggerLeft`/`StaggerRight`/`StaggerOverhead`/`StaggerThrust` are 0.5 s each, like `Stagger`. The Halberd and Sledge Hammer inherit them, and the Tuning Data hash covers them. Every blade Hit lands on the same Tick and Staggers for the same number of Ticks as before (checked against a Tuning Data with the reactions removed).
>
> **Stage 2 done.** Result: `left`, `right`, `overhead` and `thrust` each get one follow-through key after `releaseEnd` (0.12 s after it, or 0.57 s for the Thrust), and nothing at or before `releaseEnd` moved. Left and Right carry on gently (`easeInOut`), since their Release already slows into `releaseEnd`. Overhead and Thrust arrive at full speed, so their overshoot keeps that speed and slows (`easeOut`). There are no Attack overrides under `halberd/` or `sledge-hammer/` (only Sheathe and Draw), so every Weapon gets the defaults. Checked first: the Blade Sweep is live only through Release and the one Tick that enters Recovery, and that Tick ends exactly on the `releaseEnd` key, so the follow-through never sweeps. `followThrough.test.ts` proves it: for every Weapon and Direction, every pose up to `releaseEnd` and every Hit, Block and Wall Strike is the same as with the key removed. The `bladeTrack` hash tests only compare a load with itself, so they could not prove it. **The Thrust step-in is not done.** Its foot keys do leave the blade alone, but the Gait would step the lead leg about 0.2 m forward and sink the hips during Release. That moves the attacker's own Hit Zones in the window where Trades land, which is a Release-window gameplay change.
>
> **Stage 3 done.** Result: `src/render/cameraShake.ts` has `shakeFor(events, me)`, which turns a Tick's events into shake amounts (0..1). A Hit taken gives 0.6, a Hit dealt 0.3, a Heavy Blow taken 0.9 and dealt 0.5. A Kick's Knockdown on `me` and a Landing that hurts `me` each give 0.6. `CameraShake` adds these up, capped at 1, and the shake dies away at 1.6 per second. The sway is the shake squared × 0.2 m sideways and up, plus 0.05 rad of roll, times `camera.shake`. The wobble is a fixed sum of two sines with no `Math.random`, and each Tick shakes once, so a Rollback re-simulation does not shake again. The plan had `shakeFor` take the Tuning Data. Instead `camera.shake` scales the sway in `apply`, so an edit in the tuning panel takes effect immediately, even mid-shake. `shakeFor` needs no Tuning Data. `game.ts` feeds it next to `ImpactEffects` and resets it when the Final Blow Shot starts or ends. It sways the third-person camera, and also the orbit camera after a fall, so the felling blow still jolts the view. The Final Blow Shot never shakes. The Editor's Player vs AI run shakes its third-person camera the same way, for the red Fighter, so the shake can be seen and tuned there. A Heavy Blow's Hit bursts as `Heavy`: twice the particles, flung harder, under a bigger and hotter flash.
>
> **Stage 4 done.** Result: a soft Landing that ends a Fall plays `LandSoft` (0.25 s). Its first key is all `"idle"`, the hips reach 0.86 m with a 7° lean at 0.08 s, and it eases back to `"idle"`. The hands and feet stay on `"idle"` throughout. A Sheathed Fighter lands straight in `SheathedIdle`. `updateIdle` lets `LandSoft` play out, then switches to Idle at the Tick Idle would have reached had it started on the Landing, so the Idle's sway stays in step. **The plan was wrong that this costs nothing in gameplay**: the Motion drives the hips and torso, so the lander's Hit Zones dip too. The user chose to accept that. Checked against the code without `LandSoft`, in a single Jump on level ground with 1296 enemy Attacks timed around the Landing: the landing Tick is identical, and only the next 22 Ticks differ (`LandSoft` plus the Motion blend into Idle). In 13 of the scenarios a Hit changes zone or Tick, every one of them with contact inside that window. Every state after it is identical. Starting Idle from its first frame instead would have shifted its sway for good. An Attack pressed on the landing Tick, or on any Tick of `LandSoft`, starts at once with the same phase timing as from a standing Idle. The air and fall tests are unchanged.

>
> **Stage 5 done (added later: players found walking, swinging and blocking stiff).** Result: `src/render/bodySway.ts` sways each drawn body on top of its Motions, drawn only (the Simulation's Skeleton, Hit Zones and Blade Sweeps do not change, and `data/sway.json` is left out of the Tuning Data hash, like the camera). The torso leans into a start and rocks back at a stop, tips into a strafe or a turn, leaves the chest behind a turn, breathes in Idle, a held Block and a held Wind-up (a heavy Weapon makes it tremble), and springs from a Hit or a Block. It is held within 9° and 3.5 cm of hip dip, keeps the feet and every bone's length, and dies out within 0.08 s of a Release, a Kick, a Knockdown, a Whirlwind, a flip, a hold or a Fall. The hands and Weapon go along by `carry` in Idle, a Block, a Stagger and a Recovery, by at most 8 mm in a Wind-up, and in a Release they stay exactly where the Simulation has them. Its clock is the drawn Tick, so a pause stops it and Hit-stop holds it (a blow's jolt comes out as the Fighter thaws). The Crowd's impostors, menu portraits and thumbnails do not sway. Tune it in the Editor's Duel sandbox under Tuning Data, "Body sway" (strength 0 = off).
>
> **Stage 6 done (livelier Blocks).** Result: a guard comes up over the same 0.15 s as before, 2 to 4 cm and a few degrees past where it holds, with the hips dipping under it, and settles there by 0.35 s (the Block Motions are 0.35 s long now: `BlockLeft`, `BlockRight`, `BlockThrust`, every `BlockOverhead`, the Twin Swords' own, and the Sword and Shield's four, written by `tools/shield-motions/gen.mjs`). It settles braced: hips a little lower and further back, the torso leaning in behind the guard. While walked with, a Block's hands go with the steps by `block.walkCarry` (0.5) of what the Weapon's own `walkCarry` gives in Idle (`carryShare`), blended in and out as before. **No rule reads any of this**: a Block guards from its first Tick (a shield's from `shield.raiseSeconds`), `block.correctionWindow` counts the Block's `age`, letting go ends it on the next Tick, and a Knockdown's guard takes the Motion's end, which is where the guard settles. **The poses are simulated, so contacts move a little.** Settled, every one-handed blade is exactly where it was, the two-handed ones within 1 cm, the shield 2 cm higher (so that blows at its rim still land on it), and the head within 2 cm (3 cm in a two-handed Overhead Block, 6 cm in the Flail's, which used to stand up out of its own guard). Measured over 29,160 scripted blows (every Weapon against every Weapon, Attack Direction, Block Direction, three distances, several timings, standing and strafing): 229 (0.8%) ended differently, nearly all blows at the edge of reach that touched and now miss, or the other way round. No blow that was Blocked became a Hit; one case, a Thrust racing a shield raised a Tick or two before, went from a Hit to a Block. 666 contacts came a Tick (rarely two) sooner or later. Hits through a wrong Block land on the head more often (6% of them, from 4%), and their damage in all rose 0.6%. The AI golden was re-recorded: with the old Block Motions and `block.walkCarry` 0 it still played out as recorded. `blockSettle.test.ts` checks the settle, the grip, the carry and the rules. Peers with other Tuning Data already refuse each other by its hash, and the wire format is the same, so the protocol number stays.

## Context
The Knockdown rework landed on `main` (53fdf98). Looking through the other Motions (`data/motions/*.json`) and the effects code turned up four places that feel stiff or flat. The user picked all four:
1. Every blade Hit plays the same `Stagger` (arm up, lean back), wherever the blow came from.
2. Swings ease linearly from the end of Release back to guard, with no follow-through.
3. A Hit gives only a burst and a sound: no camera reaction.
4. A soft Landing snaps from the Fall pose to Idle, with nothing taking the weight.

Goal: more readable, weightier fights. **Gameplay stays the same**: no timing, damage or Release-window changes. Each Stage is its own commit, in this order, so it can be reviewed bit by bit.

## Stage 1: Directional hit reactions
- New Motions `StaggerLeft`, `StaggerRight`, `StaggerOverhead`, `StaggerThrust` in `data/motions/`, each **0.5 s**, the same length as `Stagger` (the Stagger tests pin this). The body moves away from the blow:
  - Left: the blow comes from the Fighter's left, so the torso twists and leans right and the head snaps away.
  - Overhead: the knees dip and the torso folds forward.
  - Thrust: the torso doubles over at the gut and the hips go back.
  - Right mirrors Left.
- `src/sim/state.ts`: `StaggerAction` gets an optional `from?: Direction` (only for cause `Hit`).
- `src/sim/actions/stagger.ts`: `stagger(cause, hold, from)`. `staggerMotionName(cause, from)` picks `Stagger<from>` when the weapon has that Motion (`weaponMotion`) and falls back to `Stagger` otherwise. `updateStagger` times the Stagger by that same name.
- `src/sim/combat.ts`: `staggerFighter(..., from?)`. The blade-Hit call (around line 362) passes the Hit's `direction`. Dagger Hits (around line 233) stay generic.
- `src/net/messages.ts`: the `Stagger` case also accepts and validates an optional `from` (reuse `isDirection`).
- Check that new Motion files are picked up by the Motion loader (`src/tuning/index.ts`), that the Tuning Data hash covers them, and whether `weaponMotion` lets the Halberd and Sledge Hammer inherit them.

## Stage 2: Attack follow-through
- In `left.json`, `right.json`, `overhead.json` and `thrust.json`, plus the overrides under `data/motions/halberd/` and `data/motions/sledge-hammer/`: **leave every key at or before `releaseEnd` exactly as it is.** Add one follow-through key about 0.1–0.15 s after `releaseEnd`:
  - The blade carries past the line of the swing, the torso over-rotates a little, and the hips settle lower.
  - The final ease back to `"idle"` then starts from that overshoot.
  - `duration` and the markers stay unchanged.
- First confirm in `src/sim/actions/attack.ts` and `src/sim/combat.ts` that Blade Sweeps only hit during Release. If Recovery sweeps can also hit, keep the follow-through hand path out of reach of a target in front (or leave that weapon out).
- Step-in (Thrust only): move the lead foot's home forward during Release with the foot keys. The Gait then steps it in. Hands come only from the Motion, so the blade path is unchanged.

## Stage 3: Impact feel (render only, outside the Simulation; ADR 0001)
- New `src/render/cameraShake.ts`:
  - A pure `shakeFor(events, me, tuning)` turns this Tick's events into impulses:
    - `Hit` with `defender === me`: strong.
    - `Hit` with `attacker === me`: light.
    - A `heavy` Hit: stronger still.
    - A `KickLanded` Knockdown on `me`: strong.
    - A `Land` on `me` with damage: strong.
  - A small `CameraShake` class decays a sum of offsets/rolls each frame (deterministic noise, no `Math.random`, so tests stay stable).
- `src/game.ts` (around line 634, where `placeThirdPersonCamera` is called): feed it the Tick's events the same way `ImpactEffects` gets them, and add the offset after the camera is placed. Don't shake during the final-blow shot camera.
- `src/render/impacts.ts`: a `heavy` Hit gets a bigger, brighter burst.
- Add a camera-shake strength to `data/camera.json`, with 0 meaning off, plus a tuning-panel binding (`src/editor/tuningPanel.ts`) if camera tuning is exposed there.

## Stage 4: Soft landing
- New Motion `LandSoft` (about 0.25 s): the hips dip about 6 cm and the torso leans forward a little, then it returns to `"idle"`.
- `src/sim/step.ts` `land()`: a soft Landing ends the Fall in Idle as now, but plays `LandSoft` instead of `Idle`, unless the Fighter is Sheathed (`SheathedIdle`). In that case use Idle as now, or add a `SheathedLandSoft` if it reads badly.
- `src/sim/actions/index.ts` `updateIdle`: today any Motion that isn't Idle is replaced at once. Let `LandSoft` play out to its end before switching to Idle. Idle still starts any Action over it as normal, so it costs nothing in gameplay.
- Take-off crouch is **not** included: it would delay every Jump, which is a gameplay change. I'll raise it separately if wanted.

## Tests (each Stage ships its own)
- Stagger: a Left blade Hit plays `StaggerLeft` and the Stagger still lasts exactly as long as before. A Dagger Hit plays `Stagger`. A resync message with `from` round-trips, and a bad `from` is refused (`src/net/messages.test.ts`).
- Attacks: the existing `bladeTrack` hash tests (`src/sim/motion.test.ts`) and the hit/feint/chain suites must pass unchanged. That proves Release didn't move.
- Camera shake: unit tests for `shakeFor` (which events shake, and how hard) and for the decay reaching 0.
- Soft landing: a jump on level ground lands, plays `LandSoft`, then Idle. An Attack pressed on the landing Tick starts at once. The air and fall tests still pass.

## Verification
- `npx tsc --noEmit` and `npx vitest run` (the whole suite, currently 1104 passing).
- Stick-figure contact sheets (as for the Knockdown) of each new or changed Motion, from a temporary dump test that is deleted afterwards, rendered to PNG with PIL in the scratchpad and sent to the user.
- Use the `run` skill to launch the game with Playwright and take a few screenshots of a hit reaction and a landing, to check how the skinned body deforms in the new poses.
- Commit each Stage separately on the working branch and push. Only push to `main` when the user asks.
