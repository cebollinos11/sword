# 0042 — Every Player holds an inventory, and every Format is shown through one screen

## Status

Accepted (the user's rule, 2026-12-28). In a Run, AI allies hold inventories too since ADR 0043.

## Context

Delver, Duels and Battle looked like three games. Only a Run had an inventory, a corner minimap and a big map; a Battle had a HUD of its own (its own HP bar, minimap, banner, results, Rage bar and camera code), copied from the others and drifting from them. Delver is the main mode, so the others take its interface.

An inventory in Duels could not be a Run's as it is: a Delver Weapon carries `loot.effects` even at Grade 1 (a Longsword's +10% damage), which would have changed the balance of every Duel.

## Decision

- **A Player's Fighter holds an inventory in every Format.** Outside a Run it is **plain** (`Inventory.plain`, `plainInventory`): the Weapon and Throwable it came with, giving no Mods. AIs hold none, as in a Run; `MatchConfig.metered` says who is a Player.
- **One rule moves Items** (`moveItems`): a Run, a Duel and a Battle call it with the same `wield` and `place` Intents, so a Player may put their Weapon in the bag and fight with their fists anywhere. A plain inventory drops, destroys, combines and buys nothing: there is no Floor to drop on and no XP.
- **A Battle's takeover hands over the Soldier's own gear**; the Fighter left behind holds none.
- **One HUD** (`Hud`), camera (`FollowCamera`), corner minimap, big map (M), inventory screen (I), name tags and overlays (`drawOverlays`) for every Format. A Format adds only what it alone has: a Battle's armies (`BattlePanel`) stand where the score does.
- **Delver is the first tab and the one the game opens on.** Its Format is still `Gauntlet` on the wire, in saves and in the code: only its label changed (`FORMAT_LABELS`).

## Consequences

- A Duel or a Battle nobody opens the inventory in plays exactly as before; `plainInventory.test.ts` holds it to that, for every Weapon.
- A plain inventory is state: hashed, rolled back and sent in a resync. `PROTOCOL_VERSION` 93, so an older build cannot join a newer one.
- The Format picked is remembered while the page is open, not between visits.
- Leaving Delver for Duels gives up the Run's Random Map for the default Arena, and a Room's empty Team 1 opens to guests, so a Room opened on Delver can go on to Duels.
