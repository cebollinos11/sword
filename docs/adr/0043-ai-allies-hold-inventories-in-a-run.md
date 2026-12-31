# 0043 — The AI allies of a Run hold inventories, which the Players manage

## Status

Accepted (the user's answers, 2026-12-29). Replaces "AIs hold none, as in a Run" of ADR 0042 for a Run; Duels and Battles stay as it says.

## Context

A Run's AI allies and its freed Prisoner had fixed gear all Run, while the Players' grew. The user wanted to give them Items and equip them (`docs/plans/ally-inventory.md`).

## Decision

- **Every party Fighter of a Run holds the same kind of `Inventory`.** One rule set moves, equips and folds Items for all of them; nothing about an ally's gear is a special case but who may ask.
- **A Player's own Intent does it**, naming the ally (`InventoryRef.of`, `wieldFor`, `buyFor`). The ally's Controller is not asked, so the change rolls back and replays like any other, and no new message is needed.
- **The Simulation decides who may** (`managesAlly`): a living, present Player over an AI ally that is up. A Player's inventory is never another's to touch.
- **A Companion's nature is state of its own** (`Inventory.born`), apart from what it holds, so its gear can change without losing its Troop's Mods.
- **An ally's Controller uses, and never rearranges**: it asks to drink a potion, or to use a Resurrection Stone for a fallen Player, with the same `use` Intent a Player sends.

## Consequences

- AI allies start slightly stronger: the Weapon picked for them now gives its Delver effects.
- XP spent on an ally is recorded on the Player who paid (`Inventory.gifted`), as the ally may be gone.
- `PROTOCOL_VERSION` 103: an older build cannot join a newer one.
