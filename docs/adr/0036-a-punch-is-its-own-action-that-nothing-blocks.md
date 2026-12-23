# 0036 — A Punch is its own Action, that nothing Blocks and that interrupts nothing

## Status

Accepted. Changes ADR 0017 (a Sheathed Fighter now has an Attack of its own) and the Sheathe plan's rule that attack Draws.

## Context

A Sheathed Fighter could only run, Kick and Throw: pressing attack Drew its Weapon. It should be able to fight with its fists, and so should a Fighter with no Weapon at all, if the game ever has one. An Attack in this game is a Weapon's: its Blade Sweep, Directions, Block rule (ADR 0002), Chamber (ADR 0018), Tempo and damage all come from the blade, and nothing about a sheathed Weapon may touch the Simulation (ADR 0017).

## Decision

- **Its own Action.** `Punch` stands beside `Kick`, not inside `Attack`, and there is no "Fists" Weapon in the roster: a Weapon would show up in the menu, loot and inventory, and every rule about Attacks would need an exception. `unarmed(f)` says who Punches; it is `sheathed`, as a Fighter with no Weapon at all (`weaponless`, a Player in a Run or a Soldier of an unarmed Troop) always is.
- **No Direction.** The gesture picks the fist (`punchHand`), not a line to defend: a fist cannot be Blocked, Chamber or be Chambered.
- **Damage only.** No Stagger, Knockdown, push, Hit-stop or Poise spent. Something nobody can Block must not also interrupt, or it would beat every defence.
- **The Weapon in its slot gives nothing.** The damage reads the Relics and Upgrades but not the Weapon's Grade, effects or enchantments (`bareMods`).
- **The fist's path is swept** from last Tick's solved hand to this Tick's, against Hit Zones, as a dagger's is. Both hands are solved from state, so nothing about the fist is stored but the Action.
- **It slows a runner** evenly to the drawn speed (`punch.slowSeconds`), and holds it there until `punch.restSeconds` (1 s) after its last Punch, then lets it ease back up as evenly. It is kept on the Fighter (`punchSlow`), not in the Action: when it ended with the Punch, sprinting between single Punches was too strong.

## Consequences

- Block is the button that Draws; attack no longer does. The AI never Punches while it has a Weapon: it Draws with sheathe. A Weaponless one (an unarmed Troop, or a Player's it took over) fights with its fists alone (`src/controllers/ai/unarmed.ts`).
- An Attack always beats a Punch that trades with it, so a Punch is for whiffs, runners and Blocks held too long.
- With only fists, keeping away loses: every step back gives the blade its distance again. Measured AI against AI (2026-12-23), staying in close, Punching without a break and stepping across each swing wins most bouts at equal HP; hitting and running loses nearly all.
- A crouched Fighter ducks a level Punch; the puncher must look down.
