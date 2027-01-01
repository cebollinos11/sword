# The AI allies' inventories

> Status: built (2026-12-29). Agreed with the user in two rounds of questions; still to be judged in a playtest (the balance, see below).

A Player manages the inventory and equipment of the friendly AI Fighters of a Run: gives them Items, takes them back, equips them, and buys their Upgrades. ADR 0043.

## Decided by the user

- **Who**: the AI allies picked in the Lobby and the freed Prisoner (the Companion), in Delver Runs.
- **Screen**: side by side, at any distance. The inventory screen (`I`) has a tab per ally; its slots stand beside your belt and bag, and Items are dragged between them wherever the two are on the Floor.
- **You equip, it uses**: an ally never changes its own equipment. It drinks its potions when hurt, uses a Resurrection Stone when a Player has fallen, and throws its Throwable in fights.
- **Co-op**: any Player manages any ally. Two on one Item in the same Tick: the first Player in Fighter order wins.
- **A fallen Prisoner** leaves everything it held where it fell, for any Player. Gear left lying is lost at the Stairs, as any pickup is.
- **The Prisoner's kit**: its Weapon is a normal Item, to swap or take. Its Troop's own Mods stay whatever it holds; Relics add on top.
- **Slots**: a Player's (2 Weapons, 3 Relics, 1 Throwable, 3 belt, 8 bag).
- **Economy**: no extra loot. A Player may spend their own XP on an ally's Upgrades at a fire.

## Rules

- **A bag slot may change any time; an equipped slot follows its own holder's rule** (`canChangeSlots`): alive, on the ground, Idle. A move between two Fighters asks it of both, each for its own slot (`canHandOver`).
- **The screen waits for the move to end**: a drop on an equipped slot, refused only because one of the two is mid-move, is held up to 6 seconds and sent once it may be (`waitsToPlace`). An ally in a fight is seldom Idle for long.
- **Which of its two Weapons it holds** is the Player's pick (a right-click on it). It never switches by itself.
- **It drinks its healing potions**, from the belt first, then the bag, at half its max HP or less (`DRINK_AT`), while Exploring. A Player may use any Consumable it holds, from its tab; the effect is the ally's.
- **It uses a Resurrection Stone it holds** once a Player has lain fallen for 5 seconds (`STONE_WAIT_SECONDS`) and is still down, while Exploring, in a fight too. A fallen AI ally alone does not make it, but rises with the Player. Of several allies with one, one Stone is spent. A Stone a fallen Player holds is out of reach: give it to an ally first. A Map it leaves to the Players.
- **A fallen Lobby ally keeps its gear**, locked until it is revived. A fallen Player manages nobody.
- **Dropping** lays the Item at the ally's feet. **Destroying** pays the Player who asked.
- **Upgrades**: the Player or the ally must be at a Rest fire. The cost counts against the Player's XP (`Inventory.gifted`). Fury is not for sale to them: an AI has no Rage. What was spent on a Prisoner is lost with it.
- **The forge** combines only Items in your own inventory.
- **Starting gear**: a Lobby ally holds the Weapon picked for it and nothing else. That Weapon gives its Delver effects, as a Player's does, which it did not before.
- **A Player taken over by an AI** (a guest who left) is an ally like the others: the rest manage its inventory.
- **An ally still takes no pickup** and earns no loot. Everything it holds, a Player gave it.

## How it is built

- **Intent**: `InventoryRef.of` names whose slot a `place` or `use` means (absent: one's own); `wieldFor` and `buyFor` name the ally a `wield` or `buy` is for. `PROTOCOL_VERSION` 103.
- **Simulation**: `src/sim/allyItems.ts` (`managesAlly`, `manageAllies`, `dropAll`), called by `delverRun.ts` after each Player's own moves. `handOver` in `inventory.ts` moves one Item between two Fighters. `Inventory.born` holds a Companion's Mods and max HP by birth, folded first by `inventoryMods`.
- **AI**: `potionAsked` and `stoneAsked` in `src/controllers/allyAi.ts`.
- **Screen**: `src/play/allyView.ts` (who is listed, and which drags the Simulation would take, with the reason when not) and `InventoryScreen`. Your slots stand in a brown box edged in gold, the ally's in a teal one, each titled with whose it is; the tabs wear the same colours, and a drag lights the other box when it takes the item (2027-01-01).

## To judge in a playtest

- Allies are a little stronger from the start (their Weapon's effects), and much stronger once geared. The enemies were not changed.
- Whether half HP is the right moment to drink.

**To try**: `npm run dev`, open `/sword/?dev=1&prisoner=1&delverStart=5&atCage=1&immortal=1&xp=500`, add an ally to the party with `+`, Fight, press `I`.
