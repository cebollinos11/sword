# 0038 — A Lost Weapon lives on its owner

## Status

Accepted. Extends ADR 0018 (an early Chamber does more than cancel) and ADR 0036 (a Disarmed Fighter Punches).

## Context

With bare fists worth fighting with, a Weapon can be lost in the middle of a fight: struck from the hand, lying on the ground, to be taken up again. A Run already has things lying on the ground (`Pickup`, in `RunState`), with an Inventory to take them into. A Duel and a Battle have neither, and only the lying Weapon was wanted there, not an Inventory. Whatever holds it must be hashed, sent in a resync and rolled back, and a Fighter must never be left without its Weapon for good by a bug, a wall or a pit.

## Decision

- **On the Fighter, not in a list.** `FighterState.lost` holds where the Weapon left the hand, where it lies and the Tick it was struck. Only its owner takes it, so nothing else ever needs to look for it, and it goes wherever its owner's state goes: snapshots, Rollback, a taken-over ally. It is absent for everyone else, whose state hashes as it always did.
- **Lost is Weaponless.** `weaponless(f)` is true and `sheathed` stays true while it is there, so every rule about a Fighter without a Weapon holds unasked: it Punches, runs, cannot Block or Draw. `weapon` stays its Weapon's name, which names the Motions it plays, and in a Run the Item stays in its slot, which nothing may change meanwhile (`canChangeSlots`).
- **The flight is a closed form.** Where it lands is decided the Tick it is struck; the way there is a function of the Tick (`lostWeaponAt`) for the Renderer alone. No physics, no contacts, nothing stepped, and nothing in the state changes until it is taken up.
- **It lands where its owner can walk.** The spot is found by walking there from the owner's feet in small steps, ending at the first Wall, ledge or deadly ground, so it needs no search, never lies out of reach and at worst lies at its owner's feet.
- **It always comes back.** Taken up by standing on it, it is in hand at once; after `disarm.returnSeconds` it is back in its slot, Sheathed. The clock is the Tick's, not a counter, so Hit-stop does not stretch it.
- **The first trigger is an early Chamber**, judged at the press and kept on the Attack (`chamberedEarly`) until the blades meet, as the Chamber itself is. Disarms are resolved after all of the Tick's contacts, so a Trade's order in the list does not matter, and one felled that Tick keeps its Weapon.

## Consequences

- Nobody can steal a lying Weapon, and none lies in an Arena from the start. Either would need the list this decision avoids.
- `disarmFighter` asks nothing about why: a new trigger only has to call it.
- A Soldier Disarmed and demoted to the Crowd is armed again: the Crowd knows only its Troop's Weapon.
- The Weapon is gone from the hand on one Tick, and back in it on one Tick. Only a Chamber's Stagger lets a two-handed Weapon's off hand go smoothly.
