# 0044 — A Reflection is a Fighter of no Soldier, behind a Door that truly locks

## Status

Accepted (the user's answers, 2027-01-01; `docs/plans/mirror.md`). Amends ADR 0037, which said a Door that truly bars the way cannot be built its way.

## Context

The magic mirror breaks into a copy of each party Fighter, and the party may not leave until they are beaten. Every other enemy of a Floor is a Soldier of the Crowd, which a Fighter Pool slot takes up when a Player comes near and gives back (an impostor) when they part.

- **Copies as Soldiers of a new Warband**: a Soldier is its Troop and a few numbers. It cannot hold an inventory, Upgrades or a Body by choice, so each demotion would lose the copy; and a Crowd's length is fixed for the Floor.
- **Copies as Fighters only**: nothing to lose, but the Bubble must leave them their slots.

## Decision

- **A Reflection is a Team 1 Fighter in a Pool slot with no Soldier behind it.** It is never demoted, has no Warband, and is known by `MirrorState.reflections` (its slot, and whose copy it is).
- **The Pool is theirs while the Door is locked**: as the mirror cracks every promoted Soldier goes back to the Crowd at once (`clearBubble`), and until the last Reflection falls every slot is reserved, so nobody else is promoted.
- **The Pool AI plays it** as it plays a Soldier, its memory bound to the original's index, so no memory format is new.
- **The Mirror Hall's Door locks.** Routes still run through it as if it stood open (ADR 0037). That is safe here because the Hall is a dead end with one way in, no guard, no patrol and nothing in it, the whole living party is inside when it locks, and it starts only with no Warband chasing: nobody has a route through it to follow. The generator keeps the Hall so and the judge checks it.

## Consequences

- A locked Door anywhere else still needs what ADR 0037 says.
- A Player revived outside the Hall while the others are locked in waits outside, and no Soldier near them is promoted until the Door opens.
- The Stairs of a mirror's Floor are locked until the Exit Key the last Reflection drops is brought to them (`PROTOCOL_VERSION` 118), so the AIs break the mirror alone once no Player lives.
- `PROTOCOL_VERSION` 117, `DELVER_VERSION` 52: every Floor 5 is another than before.
