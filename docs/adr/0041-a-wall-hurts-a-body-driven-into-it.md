# 0041 — A Wall hurts a body driven into it

## Status

Accepted (the user's rule, 2026-12-28).

## Context

A push stops at the first Wall on its way (ADR 0035), and until now that was all: a Wall behind an enemy saved it part of a Knockdown's Slide. Lava and ledges made a push worth aiming; Walls, which are nearly everywhere, did not.

## Decision

- **One rule for every push** (`resolveWallSlams`, `src/sim/wallSlam.ts`), read from the bodies after they have moved and not from what pushed them: in a Knockdown, still pushed (`knockedBy`, or a rope's `hookedBy`), against a Wall. So a new way of knocking someone down slams with no code of its own.
- **The speed straight into the Wall decides** (`kick.wallSlamSpeed`), not the push's own: sliding along a Wall, or reaching it as the push dies, costs nothing. The damage (`kick.wallSlamDamage`) is flat, so that it can be read, and Grades of `kickPush` reach further Walls but do not hit harder.
- **The Wall takes the push**: the Slide ends, and a body in the air drops down the Wall's face. A Knockdown is slammed once (`KnockdownAction.slammed`): a Whirlwind pushes whoever it has down again every turn, and would have slammed one against a Wall five times.
- It is a blow of whoever started the push, kill and all; none to a teammate. A thrown body still pays for its Landing.

## Consequences

- A body stopped at a Wall no longer keeps its Slide pressing into it, as ADR 0035 had it, when it was fast enough to slam.
- The round Arena's edge and the side of a higher floor with no Wall on it are no Walls: they stop a body, and do not hurt it.
- The AI Kicks more readily at one with a Wall behind it, and takes a Wall for a good place to throw at.
- Matches in which someone is knocked into a Wall play differently: `PROTOCOL_VERSION` 90.
