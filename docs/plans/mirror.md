# The Mirror Hall: a magic mirror that breaks into copies of the party

> **Status:** built, with the user's song.

## The user's rules
- A room like the Prisoner Hall, with a big magic mirror. The party stands in front of it: the whole living party, as at the Stairs.
- A small animation, the mirror explodes, and out comes a warband that is a copy of each of the party's Fighters: same Weapon, Relics, Throwable, belt, everything. Always full Fighters, never impostors.
- The Doors are shut: no way out until the last copy is dead.
- The copies are all Expert, and use potions and Specials. The reward is big for that: each Player gets a copy of their Weapon.
- It is no choice any more: Floor 5's Stairs are locked, and killing the copies drops the Key to them, as a Boss does. The Key always drops, and with every Player dead the AIs go and break the mirror.
- Only on Floor 5, always there, with no Prisoner Hall on that Floor. The room is empty, and has a mysterious song of its own.

## Where it stands (`src/sim/delver/planner/mirrors.ts`)
- `delver.floor.mirror.floors` names the Floors (`[5]`). Such a Floor always has one **Mirror Hall** and never a Prisoner Hall; a layout without is rerolled (`mirrorReasons`).
- It is a plain rect dead end off the main path: no guard, patrol, cache or set piece. Up to three dead ends are kept plain for it, reached on the flat and joined by no loop, so that one is there to take (93 % of layouts at the first try; fewer are left to be small side rooms).
- Its one Passage is straight, flat and 3 m wide at its doorway, and always has a Door there (`floorDoors`).
- The mirror is a 4 x 2 m pier, floor to ceiling, against the wall facing the doorway or else another with no Passage (`cageFor`). The zone is 6 x 3.5 m, 1.5 m before the glass (`markers.mirror`).
- The judge's `mirror` rule holds all of that.

## What happens (`src/sim/delverMirror.ts`, `RunState.mirror`)
1. **Whole**: every living party Fighter, AI allies and the Companion too, stands in the zone for `standSeconds` (2 s). It waits while a Warband chases or an enemy is in the Hall. Anyone stepping out starts it over. AI allies walk in once a Player stands there; with no Player alive they go to it by themselves (`mirrorSpot`).
2. **Cracking** (`crackSeconds`, 2.4 s): the Door locks, and the cracks spread.
3. **Burst**: the Reflections step out in a row, each before its original. They stand still for `wakeSeconds` (0.8 s), then fight.
4. **Beaten**: with the last one down the Door swings open and stays open. Once a Floor: the frame stays empty. The **Exit Key** lies where the last one fell.

## The locked Stairs (`gated`, `gateOpen`)
- A Floor with a mirror has the Boss Floor's gate round its Stairs, and the Exit Key works as the Boss's does (`docs/plans/keys.md`): a shared pickup, spent in the Stairs zone, where it heals the living party in full and brings the fallen back.
- The Key drops as the mirror is `Beaten`, whoever lives and however many Reflections stepped out, on clear floor of the Hall (`dropSpots`). A Floor dealt without a mirror (every layout failed) has no gate, so no Run can be stuck.
- With no Player alive the AIs go to the mirror, fight the Reflections, and one fetches the Key to the Stairs (`keyFetcher`). The Stairs' guard is there as before.
- On screen: the gate's bars; "The gate is sealed: break the magic mirror" at the Stairs; "Mirror Room" on the maps once revealed.

## A Reflection
- Its original's Body, Size, Weapon (Grade, Enchantments, Special), Relics, Throwable (full), Upgrades and healing potions, at **full HP**.
- It is **drawn as its original**, Body and colour. From the first crack until the last one falls the party's name tags (name and HP, over the Players' heads) are hidden, so nobody can tell who is who by them (`partyMarkers`). The HUD's bars, the minimap and the Floor Map stay.
- It has no bag, and no Resurrection Stones, Maps or Keys.
- Its AI is `delver.floor.mirror`'s `difficulty` and `style` (Expert, Balanced), and drinks as an AI ally does.
- A Player's copy pays Rage for its Special as the Player does, and starts with what they had. An AI ally's is free, as the ally's own is.
- It gives the XP of an elite's Soldier.
- **Reward**: a present Player's copy drops the Weapon that Player was wielding, just as it was, for that Player alone. An AI ally's or the Companion's drops nothing. A fallen Player has no copy, so no reward.

## Its music
`src/audio/musicState.ts` calls for the mood `mirror` while a Player is in the Mirror Hall with the mirror whole, for none while it cracks (the song is cut, and only the glass is heard), and for `mirrorFight`, at once, against the Reflections; with the last one down the usual music comes back at once. Without these tracks `calm` and `combat` play instead.

The track is `public/music/mirror.flac`, the user's song (2027-01-01; its tags call it "zombietombs", 2013), 62 s, `gapless`. It came as an OGG at -37.9 LUFS, so it was raised 14.9 dB, to the other tracks' loudness, and saved as FLAC.

The fight's is `public/music/mirror-fight.flac`, also the user's ("85_Emerge"), 112 s, `gapless`, loaded while a Player stands in the Hall. It came as an OGG at -10.1 LUFS and was lowered 13 dB.

## To try it
`npm run dev`, then `/sword/?dev=1&delverStart=5&atMirror=1`, Delver, Fight: the party starts a step short of the zone. Add `&immortal=1` to only watch.

## Results (2027-01-01)
- **In the game** (headless Chromium, the link above): `docs/plans/mirror/room.png`.
- **Generator**: 100 of 100 Floor 5s hold a Mirror Hall, in 1.12 layouts on average, 3 at most (1.02 without it), of the 10 allowed.
- **AI check**: `npm run ai-walk -- --seeds 1-50 --floors 5`: every leg arrived, the mirror's zone among them. `npm run camera-check -- --seeds 1-6 --floors 5`: no clip.
- **Tests**: `src/sim/delverMirror.test.ts` (the rules), `src/sim/delver/mirror.test.ts` (the Floors), `src/controllers/delverMirror.test.ts` (the AIs, the resync, the music, the HUD).
