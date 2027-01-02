# Voices: each Fighter speaks with its Body's Voice Pack

> **Status:** v1 built. The female and monster packs are recorded (ElevenLabs, free plan: see `public/sfx/CREDITS.md`). The male pack
> still uses the stand-in clips (today's recordings) for `spotted`, `death` and `cry`; its `pain` and `revive` lines are ElevenLabs' Roger. Each Body's pitch applies.

## Why
Every Fighter cried out in the same voice: the goblin, the vampiress and the templar sounded alike. Each Body now speaks with one of three
**Voice Packs**, at its own pitch, so a monster sounds like a monster and two goblins can still differ from an ork.

## Agreed design (from the design interview: do not re-litigate)
- **Three Voice Packs:** `male`, `female`, `monster`.
- **Which Body uses which:**
  - `monster`: goblin, uruk (the ork), croc, wraith.
  - `female`: female, librarian, brawler, vampiress, duelist.
  - `male`: every other Body (monk, prince, snake, asturian, templar, tinman, ranger) and the bare Skeleton.
- **Each Body has its own multipliers** on top of its pack: `pitch` and `volume`. Pitch and speed are one knob: WebAudio plays a clip faster
  and higher together, so there is no separate speed setting.
- **v1 lines:** `spotted` (a Delver Warband calling out as it gives chase), `death` (falling), `pain` (being hit) and `cry` (letting go
  into a Whirlwind's Spin).
- **Lines added since:** `fuma` (starting the Wind-up of a Fuma Shuriken's Throw), `pickup` (taking up an item: only one in every `pickupEvery`, counted per
  Fighter, its 4th, 8th…) and `freed` (a Prisoner stepping out of its cage, said by the Prisoner). Each has a clip in every pack.
  `revive` (a fallen Fighter brought back by a fire, a beaten Boss or a Resurrection Stone, said by the one revived, over the revive sound; of
  several brought back together only the first speaks). Only the male pack has clips, so the others borrow them. Taking the Stairs also brings
  the fallen back, but with no `Revived` event, so nobody speaks then.
  `earth` and `shaker` are the two halves of an Earthshaker's yell: "EEEEEARTH...!" as the cast begins, "SHAKER!!" as its blow strikes the ground,
  whether or not it fells anyone. `shaker` cuts off what is left of `earth`; a cast broken off never gets to it. A Stomp yells neither. Only the
  male pack has clips.
- **No per-enemy Voices.** An Elite or a Boss sounds like any other Fighter wearing its Body.

## How it works
- **The data** is Tuning Data `audio.voices` (`data/audio.json`). Audio is presentation only, so it is left out of the Tuning Data hash and
  peers need not agree on it.
  - `packs.<pack>.<line>` is the list of clips for that line: file names under `public/sfx/` without `.mp3`. One plays at random, never the
    same one twice running.
  - **A pack with no clips for a line borrows the male pack's**, at its own Body's pitch. So nothing goes silent while a pack is still being
    recorded. A line with no clips in any pack is not heard at all.
  - `bodies.<body>` is `{ pack, pitch?, volume? }`. A Body not listed speaks male at pitch 1.
  - `levels.<line>` is how loud each line plays. `painMin` is the weakest Hit (0 to 1, the Hit sound's strength) that draws a groan.
    Only one in every `painEvery` of those Hits is groaned at, counted over everyone in earshot together.
    `painGap` is the seconds before the same Fighter can groan again. `pickupEvery` is how many items a Fighter takes up per `pickup` line.
- **Who is speaking:** `SimAudio` fills in each voiced cue's `body` from what the game draws (`SimAudio.setBodies`, set in `game.ts`).
  - A Fighter's Body comes from `Renderer.bodyOf`, so an AI's random Body speaks as it looks.
  - The Companion's comes from its Troop (`companionBody`): it speaks on the Tick it is freed, before it is first drawn.
  - A Crowd Soldier's comes from its Troop (`soldierBody`, or on a Delver Floor `floorBodyOf`).
  - The Simulation knows nothing of this: its events stay the same and every peer hears the same pack.
- **The Warband's call** comes from the Soldier its Spotted Mark is over (`warbandSpotter`: its Boss while it lives, else its most skilled Soldier, the one nearest
  the Fighter it chases among those), in that Soldier's Voice and from where it
  stands. The `spottedGap` rule still applies: Warbands spotting together call out once.
- **One line per speaker at a time** (`WebAudioPlayer.speak`):
  - A new line (a death, a cry) cuts off what the speaker was saying, with a short fade.
  - A death always cuts off what the dead one was saying, also when its death cry is not played (too far off, or over the Crowd's rate). A Soldier
    is one speaker in the Crowd and as the Fighter it is promoted into, so killing the Fighter cuts off what it called out from the Crowd.
  - A groan of pain waits its turn: it is not played while the speaker is still saying something, or within `painGap` of its last groan.
- **Death:** the cry replaces the synthesised boom for a fall from a blow or a height. Lava's hiss and Water's splash play under the cry.
- **A Crowd Soldier's death cry** plays quieter and varies more in pitch than a Fighter's, so a Battle's falls are not all one voice. The
  Crowd's existing rate limit on cries still applies.
- **Not voiced:** the Crowd's background din of war cries keeps using the shared `shout` clips.

## Making clips with ElevenLabs
`tools/voice-clips/voice.mjs` generates lines with ElevenLabs text to speech and does every step of "Adding recordings" below. Two steps, so
that a person listens before anything enters the game:

1. `npm run voice -- make male pain "[grunts in pain] Argh!"` writes takes to `tools/voice-clips/takes/` (not in git). Sounds and
   moods go in square brackets. It makes two takes unless `--takes` says otherwise.
2. `npm run voice -- keep male-pain-take-0 male-pain-take-2` moves the chosen ones into the game. Then run `npm test`.

**New lines are made with Roger (the `male` pack), two takes each,** unless the author asks for another pack: the other packs borrow them.

**Each pack has one fixed voice, chosen by the game's author. Use no other:** male is Roger (Laid-Back), female is Aria (Sultry Villain),
monster is Crazy Eddie. Aria and Crazy Eddie are Voice Library voices: ElevenLabs refuses them over the API on its free plan.

The key: in a Claude Code cloud session it is a network secret for `api.elevenlabs.io` on the environment (header `xi-api-key`), added to
requests by the proxy. Elsewhere set `ELEVENLABS_API_KEY`. Never commit it. It needs only the Text to Speech permission.

## Adding recordings
1. Process each clip like the existing ones: mono, leading and trailing silence trimmed, peak-normalised, saved as mp3.
2. Name it `voice-<pack>-<line>-<n>.mp3` (e.g. `voice-monster-death-0.mp3`) and put it in `public/sfx/`.
3. Credit it in `public/sfx/CREDITS.md`, with a row that names its set, e.g. `` `voice-monster-death-0`…`voice-monster-death-3` ``.
4. List it in `data/audio.json` under `voices.packs.<pack>.<line>`. Once you add a pack's own clips for a line, they replace the borrowed
   male ones for that line.
5. To give the male pack new recordings, replace its stand-ins (`death-*`, `spotted-*`, `shout-*`) in its lists.
6. Run `npm test`. `src/audio/voices.test.ts` checks that every listed clip exists and is credited.

Aim for at least 3 `spotted`, 3 to 5 `death`, 5 to 8 `pain` and 3 `cry` clips per pack. More variants mean less repetition.

## Tuning a Body's Voice
Change `pitch` (above 1 higher and quicker, below 1 deeper and slower) and `volume` under `voices.bodies` in `data/audio.json`.

Starting values:

| Body | Pack | Pitch |
|---|---|---|
| goblin | monster | 1.25 |
| uruk | monster | 0.85 |
| croc | monster | 0.75 |
| wraith | monster | 1.1 |
| brawler | female | 0.94 |
| vampiress | female | 1.05 |

Every other Body plays at pitch 1.

## Later (not in v1)
- **More lines:** an effort grunt on a Kick or Heavy Blow, a Knockdown grunt, a victory taunt.
- **Size changing pitch:** a taller Fighter sounding deeper.
- **A filter setting:** a `tone` per Body (darker or thinner), and extra reverb for the wraith.
- **The player's own voice:** hearing your own groans quieter in first person.
