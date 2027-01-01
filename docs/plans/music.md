# Music: background music for a Delver Run

> **Status:** built (`src/audio/volume.ts`, `musicState.ts`, `music.ts`; the hook in `src/game.ts`), with the three tracks in `public/music/`:
> `cave.flac` (calm), `flesh.mp3` ("In the Flesh", combat) and `heist.mp3` ("The Heist", boss). Their credits are still to be written down.

## Why
A Run has no music. Three tracks will tell the player, without looking, whether they are exploring, fighting a Warband, or fighting a Boss.

## Agreed design (from the design interview: do not re-litigate)
- **Three tracks**, played only during a Delver Run (the Gauntlet Format). They do not play in a Duel, a Battle or the menus:
  - `calm`: the default, when no fight is going on.
  - `combat`: while some Warband is fighting the party.
  - `boss`: while the Boss Warband is fighting the party.
- **Combat** starts when a Warband spots the party and gives chase. It ends when no Warband with a living Soldier is chasing, either because
  every one was wiped or because the party got away (the Warband gave up and walks home). This is the rule that already locks the Stairs
  (`stairsBlocked` in `src/sim/delverRun.ts`). An aware enemy Fighter near the party (a promoted Soldier of an alerted Warband, or a traitor's)
  also counts.
- **Boss** starts when the Boss Warband (`rank === BOSS`) is alerted, and ends when the whole Boss Warband is wiped, which is when the Stairs
  gate opens. While it plays it overrides combat, even if a plain Warband is also chasing.
- **Priority:** boss > mirrorFight > combat > mirror > calm.
- **Mirror** (2027-01-01, `docs/plans/mirror.md`): while a Player is in the Mirror Hall before its mirror bursts. Its track (`tracks.mirror`, `mirror.flac`) is optional:
  without one `calm` plays.
- **Mirror fight** (2027-01-01): while the Reflections stand. Its track (`tracks.mirrorFight`, `mirror-fight.flac`) is optional too: without one `combat` plays. While the mirror cracks, before it, there is no
  music at all: the Hall's song is cut, its sounds are heard alone, and the fight's song comes in whole as the glass bursts. With the last Reflection down the music goes back at once, with no `calmAfter`.
- **Transitions:** a crossfade of about 2 s. `calm` resumes where it left off; `combat` and `boss` start from the beginning each time.
- **Volume:** two independent sliders. The present "Volume" slider (today a master over everything) becomes **Sound Effects**: it scales
  effects, footsteps and voices only. A new **Music** slider scales only the music. Each slider is 0 to 100% and remembered.

## How it will work
- **Music state** (`src/audio/musicState.ts`): a pure function of the Match state that returns `'calm' | 'combat' | 'boss' | null` (null: no
  Run, or the Run is over). It reads only what the Simulation already holds (`crowd.warbands.mode`, `crowd.alive`, `RunState.wiped`). It is audio
  only: the Simulation never reads it, it is not in the hash, and online each peer works it out from its own state, so nothing is sent.
  - **Hysteresis:** combat and boss come in at once, but the music falls back only after `audio.music.calmAfter` seconds (about 4) of quiet.
    A Warband that loses sight of the party for a moment does not flip the track.
  - The Stairs' fade into the next Floor goes back to `calm`. On the results screen (Victory or Defeat) the music fades out.
- **Player** (`src/audio/music.ts`): one `<audio>` element per track, streamed (not decoded whole: three songs would cost hundreds of MB as
  buffers), each fed through a `MediaElementAudioSourceNode` into its own gain node. Those go into a music bus, which then goes to the
  destination. It does not go through the effects' master gain, so the sliders stay independent. A crossfade ramps the two gains; the
  track that fades out is paused once silent (and `calm`'s position is kept). Each track loops. The music starts with the WebAudio unlock (the
  first click or key press), like the rest of the sound.
- **Volume** (`src/audio/volume.ts`): keep `sword.volume` as the Sound Effects key, so a player's current setting carries over. Add
  `sword.musicVolume` (default maybe 0.6, so it sits under the effects), with the same square-law gain and listener as today's.
- **Menu** (`src/play/menu.ts`): the "Volume" item becomes "Sound Effects", with a "Music" slider beside it.
- **Hook** (`src/game.ts`): each frame, next to `audio.onMatchTick`, ask for the music state and hand it to the player. With no Match, or
  outside a Run, the player fades to silence.
- **Tuning** (`data/audio.json`, `audio.music`): the track files, each track's own level (to even out their loudness), `fade` seconds and
  `calmAfter` seconds. Like the Voices, it stays out of the Tuning Data hash.

## The audio files
- `public/music/cave.flac` (calm): 55 s, made to loop seamlessly, so it is `gapless`: decoded whole (about 20 MB of memory) and looped sample for
  sample. FLAC, not MP3, because an MP3's encoder padding would put a gap in the loop; it is lossless from the WAV it came as, at 3 MB.
- `public/music/flesh.mp3` (combat, 5:51) and `public/music/heist.mp3` (boss, 4:02): streamed, their loop a moment's gap. Flesh fades out at its
  end; the Heist ends at full volume and opens with a hit and about 3 s of near silence, so its loop drops off.
- Their loudness (EBU R128) is about even: cave -22.5, flesh -23.3, heist -23.1 LUFS. The `level`s (0.73, 0.8, 0.78) even them to flesh's.
- A new track: drop it in `public/music/` and point `audio.music.tracks` at it (`gapless: true` only for a short seamless loop).
- Their source and licence go in a `public/music/CREDITS.md`.

## Tests
- Music state: calm on a quiet Floor; combat once a Warband chases; still combat for `calmAfter` after it is wiped, then calm; calm after a
  Warband gives up and returns; boss once the Boss Warband is alerted, even with a plain Warband chasing; calm after the Boss wipe; null outside
  a Run.
- Volume: the music setting is remembered, clamped and defaults correctly, independent of the effects setting.
- `purity.test.ts` already keeps the Simulation from importing audio.

## Stages
1. Volume split and the menu sliders (playable without the files).
2. Music state and its tests.
3. Music player and the `game.ts` hook, with silent placeholders until the files arrive.
4. The files, and each track's level from its measured loudness.
