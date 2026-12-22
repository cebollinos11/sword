# 0035 — A push stops at the first Wall on its way

## Status

Accepted (docs/plans/item-grades.md, the wall finding).

## Context

A Fighter moves a Tick at a time: its walk, its Slide (a Kick's Shove or Knockdown, a Heavy Blow's, a Block Break's, a Throwing Spear's, a Recovery Roll, a Kick's carry and lunge) or its flight (a Jump, a Backflip, a Hit in the air) carries it from where it stood to a new point, and only there was it pushed out of the Walls (`pushOutOfWalls`, by body collision). A Wall is a segment with no thickness (a Delver Floor's rooms share one between them, a Map Source's Walls and Rails are single segments), and a body is pushed out to the side its centre is on. So a move that carried the centre past a Wall's line in one Tick was pushed out on the far side: the Fighter went through. A Kick's Knockdown did so from about 3 times `kickPush` (a Grade 3 Steel Boot), a Shove from about 4; Steel Boots' `kickPush` has no cap (Stage 6), so higher Grades went through any Wall.

The options were to cap every push's speed (it does not fix the Grades already shipped, and a flight has no cap), to step every Fighter in small steps every Tick (the cost of several wall pushes for every Fighter every Tick, and every walk would hash differently), or to test only the moves that can go through.

## Decision

- **A Fighter's own move this Tick is swept against the Walls** (`sweepOutOfWalls` in `ground.ts`, at the start of `settleBodies` in `step.ts`, before body collision). Only a move longer than `SWEEP_STEP` (half the body's radius, its Size's) whose centre's path crosses a Wall standing at the body's height there is swept: it is cut into equal steps no longer than that, pushed out of the Walls after each. A body pushed out stands a radius from every Wall, so no such step carries its centre across one, however thin. The body stops at the Wall's face and slides along it, as one pushed out at the end does.
- **Every other move is left exactly as it was**: a walk, a slow push, a fast one through the open. The cost is one segment test per nearby Wall for a move longer than the step (a Knockdown's first Ticks), and the steps themselves only for a move into a Wall.
- **The fallback that slides a body along whichever axis still has ground** (`settleGround` in `air.ts`, when no ground is under it) sweeps each axis from where the body stood too, so a long push sliding off a floor's edge cannot step past a Wall that way.
- The Whirlwind's blade still passes through Walls (ADR 0029); its body is swept as any Fighter's.

## Consequences

- No push, at any strength, carries a Fighter through a Wall (`src/sim/wallTunnel.test.ts`: a Kick's Knockdown and Shove at ×1 to ×100 `kickPush`, and Slides and flights up to 5000 m/s, head on and at a slant). The chain rules of ADR 0027 and the Wall Lean are unchanged; a body stopped at a Wall keeps its Slide pressing into it, as before.
- A move that went through a Wall now ends at its face, so Matches in which one did play differently: `PROTOCOL_VERSION` 62. Matches with none hash as before.
- Body collision between Fighters still pushes after the sweep, by at most the overlap it finds; a body pushed by another is not swept. Soldiers in a Crowd are not Fighters: they take no pushes, and on a map of several levels their steps are already traced against the Walls (`walkTo`); on one level they are kept out of solid Blocks by the side they entered.
- Throwables were already swept (`wallHit` from their last point to the next).
