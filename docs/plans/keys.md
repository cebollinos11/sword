# Delver: Keys for the Boss gate and the Prisoner cage

> Status: scope agreed with the user (2026-12-17), built in one go the same day. Builds on the Delver Run (`docs/plans/delver.md`: the Boss Floor's gate, pickups, the Ally AI) and the Prisoner Hall (`docs/plans/prisoner.md`).

## Context
Two events of a Delver Floor used to happen by themselves:
- Wiping a Boss Floor's Boss Warband opened its gate. The Stairs counted at once, and the party was healed in full, with the fallen revived at the Stairs.
- Wiping a Prisoner Hall's guard Warband opened its cage (or, with a Companion alive, dropped one item per Player instead).

Now each Warband drops a **Key**, and its lock opens only when a party Fighter brings the Key to it.

## Decisions (the user's answers, 2026-12-17)
- **The Boss drops the Exit Key, the cage's guards drop the Cell Key.** Each is a shared pickup lying where the Warband's last Soldier fell (`dropSpots`, after its loot's spots).
- **A Key goes in the bag, like any item.** It takes a bag slot, and a full bag leaves it lying.
- **A Key may be dropped, never destroyed** (nor combined or enchanted).
- **A Key is used by walking up with it.** The holder stands in the Stairs zone, or at the cage's exit (within `CAGE_REACH`, 1.5 m), and the Key is spent. After that the Stairs work as before: the whole living party stands in the zone to go down.
- **A holder that falls drops its Keys where it fell, on the closest safe floor** (`dropSpots`: inside its Hall or Passage, off lava, pillars and Blocks).
- **The Boss's heal and revive move to the unlock.** Using the Exit Key heals the living party in full and stands the fallen up at the Stairs (`unlockStairs`). The wipe only drops the Key (and `BossBeaten` still fires there).
- **With a Companion alive, the Cell Key still drops**, and using it makes the cage drop its loot instead of freeing the Prisoner.
- **The friendly AI fetches the Exit Key only, and only with no Player alive.** Any party AI Fighter (an AI ally, a taken-over Player or the Companion) may take it. The one nearest the Key walks to it (`keyFetcher`), the rest go to the Stairs, and the holder carries it into the zone.
- **AI allies get a bag that holds only Keys** (`FighterState.keyBag`): they have no Inventory.
- **A Cell Key left in a bag carries over** to the next Floors and may open a later cage, its guard alive or not. Once the cage has opened, its guard's wipe drops no Cell Key.
- **On screen:** a Key lying glows gold (a ring and a pooled light, always lit first) and stands in a pulsing beam of light. A key glyph marks it on the minimap and the Floor Map while it lies (revealed Hall or not). Standing at locked Stairs past a beaten Boss shows "Locked: the exit key is needed". No new announcements; the old "Boss beaten — the Stairs are open" now reads "Boss beaten".

## Claude's calls, flagged for the user
- **Only a Boss Floor's Stairs are locked**, and since 2027-01-01 the mirror Floor's, whose Reflections drop the Exit Key (`docs/plans/mirror.md`). Other Floors' Stairs need no Key, as before.
- **The dev autopilot** (`DelverPilot`) takes Keys as it takes loot. When a Key lies and its bag is full, it destroys a bag item that is no Key to make room. It does not go to the cage with a Cell Key.
- **The AI takes the Exit Key in the Simulation** (`aiTakeKeys`), by the same standing-on-it rule as a Player's pickup. A Player's `ItemTaken` and `ItemDropped` events are reused for Keys; a new `KeyUsed` event marks a Key spent.
- **Protocol 56**: Key pickups (`kind: 'key'`, always Common, `KEY_NAMES` only), `keyBag` on a Fighter, `RunState.unlocked` (mirrored on `SimDelver.unlocked`).

## How it fits the code
- `src/sim/inventory.ts`: `ItemKind` gains `key`; `EXIT_KEY`, `CELL_KEY`, `isKey`. `addItem` puts a Key in the bag only; `placeItem` refuses to destroy one; `combineRefusal` gives `key`.
- `src/sim/delverKeys.ts` (new, pure): `keysOf`, `holdsKey`, `spendKey`, `keyPickup`, `dropFallenKeys`, `aiTakeKeys`, `keyHolderAt`, `atCage`.
- `src/sim/delverRun.ts`: `wipeWarbands` lays the Key; `dropKeys`, then `openCage` (Cell Key at the exit), the items (with `aiTakeKeys`), then `unlockStairs` (Exit Key in the zone: `unlocked`, `KeyUsed`, the heal and the revive). `gateOpen(plan, crowd, unlocked)`.
- `src/controllers/allyAi.ts`: `keyFetcher`; `delverPilot.ts`: room for a Key.
- Render and HUD: `pickupView.ts` (`key`), `pickupMarks.ts` (glow, beam), `keyGlyph.ts` and the map marks, `iconArt.ts` (`KEY_ART`), `inventoryView.ts` (Key words, refusals), `hud.ts` (`stairsHint`).

### Result
Done 2026-12-17. Tests: `src/sim/delverKeys.test.ts` (the bag rules, a fallen holder's drop, the AI's take and unlock, a Cell Key carried to Floor 4's cage); `delverBoss.test.ts` and `delverPrisoner.test.ts` now unlock with the Keys; `delverAi.test.ts` plays an Ally AI fetching the Exit Key after the Player fell; `delverMessages.test.ts` the wire. Not playtested by a person yet.
