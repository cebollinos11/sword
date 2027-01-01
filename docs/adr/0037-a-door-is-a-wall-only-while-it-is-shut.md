# 0037 — A Door is a Wall only while it is shut, and no route knows of it

## Status

Accepted (`docs/plans/doors.md`). Amends ADR 0019, whose "Walls never change during play" now has this one exception.

## Context

We want Doors in some of a Delver Floor's Passages. An Arena's Walls are static data with an index, a navmesh, destination fields and a judge built from them (ADR 0006, 0028). A Door changes during play, on every peer, through Rollback.

- **Part of the Arena, its routes rebuilt as it moves**: a field costs up to 0.3 ms and a navmesh about 100 ms, again on every Rollback, and an enemy could find itself with no way anywhere.
- **Drawn only**: cheap, but it would hide nothing and stop nothing, and hiding is what a Door is for.
- **Opened with a button**: a new Intent field, a touch control, and AI that knows when to press it.

## Decision

- **Every route runs through a Door as if it stood open.** The plan, the Map Source, the navmesh, the fields, the judge and the Bubble's walking distances know nothing of Doors. Anyone may open any Door, so this is true.
- **While shut (or still opening) a Door is one more Wall for the Tick** (`withDoors`): to bodies, blades, Throwables and the camera, and to the Warbands' eyes (`doorBetween`). A Whirlwind's blade passes it as any Wall (ADR 0029), and a shout carries through it.
- **It opens by being walked into**, as every choice on a Floor is made by walking (ADR 0019). A Soldier of the Crowd is stopped by no Door, so its Door opens before it arrives; an aware enemy opens one between it and the party.
- **It is solid or it is nothing.** The swinging leaves are drawn, never simulated, so they shove no one and catch no blade. One an enemy opened shuts by itself, never on anyone near nor in a fight; one the party opened, only once a calm enemy has walked through.
- **Where Doors stand is a pure pick from the plan** (`floorDoors`). The state holds one `DoorState` a Door (its Ticks, the way it swings, whether the party opened it) (`RunState.doors`), mirrored on `SimDelver.doors`.

## Consequences

- No Floor changes, no reroll and no golden pin; the judge need not know of Doors, which can only hide more.
- A few Walls more are tested each Tick; they share the Arena's index, so nothing is rebuilt.
- A Door that may truly bar the way (a lock) cannot be built this way: routes and the judge would have to know of it. (One does, at a dead end nobody has a route through: the Mirror Hall, ADR 0044.)
- `PROTOCOL_VERSION` 68.
