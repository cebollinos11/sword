# Interface sounds

The menus and the Delve inventory make sounds, like the fight does. Audio
only: the Simulation never hears them, and they are not in the Tuning Data
hash.

## What sounds

| Sound | When | Clip |
|---|---|---|
| hover | The mouse comes onto a menu control, or onto an item in the inventory | Kenney rollover |
| click | Any other button | Kenney click |
| back | A Back button, or Esc in the menu | The click, lower |
| toggle | A setting turned on or off, a picker changed, a Body card picked | Kenney switch |
| tick | A slider dragged (volume, sensitivity, Size) | Kenney switch, short |
| start | A main button (Fight, Start Run, Start Match, Create Room, Ready) | Click and a blade drawn |
| join / leave | Someone comes into or leaves your online Room | A latch, higher or lower |
| error | Back on the online screen with a message (joining failed, the Room closed); an item let go where it cannot go | A low buzz |
| open / close | The inventory opened or closed | A leather bag |
| tab | Items ⇄ Upgrades | A page turned |
| grab / place | An item lifted, set down in a slot (or back where it was), or put in a Combine slot | The item's material (below), lifted lighter and higher |
| drop | An item dragged to Drop | Leather dropped |
| destroy | An item dragged to Destroy | A chop, then coins |
| take | You take up an item off the floor (`ItemTaken`) | The item's material |
| use | You use a Consumable, by right-click or a belt key (`ItemUsed`) | Drunk (Health Potion), a page (Map), a revival (Resurrection Stone) |
| buy | You buy an Upgrade (`UpgradeBought`) | Coins and a fanfare |
| xp | The party gets XP from a kill (`XpGained`) | Coins, quiet |

An item's material: a Weapon or a Throwable is metal, a Relic a gem; a
Consumable by its icon (a potion glass, a map a page, a stone a gem).

The Combine has its own sounds already (the forge, `ForgeCue`); wielding with
1 / 2 has the Draw and Sheathe cues.

## How

`src/audio/ui.ts` maps each `UiCue` to its clips (`uiClips`), pure and tested.
The `WebAudioPlayer` plays them dry and centred, never slowed by slow motion
and never synthesised: until a clip has loaded it is silent. They go through
the Sound Effects volume.

`UiSounds` spaces out the sounds a mouse can fire in a stream (hover, a slider's
tick, a drag, XP from many kills at once: `UI_GAP`). The game makes one and
hands it to the `Menu` (which listens to its own DOM, so every control and the
Lobby's have them), the `InventoryScreen`, and each Match Tick
(`matchUiCues`, the local Player's own pickups, uses and Upgrades).

The clips are credited in `public/sfx/CREDITS.md`: Kenney's UI Audio and RPG
Audio (CC0), Flare's inventory sounds (CC BY-SA 3.0) and one C-Dogs SDL
clip (CC0).
