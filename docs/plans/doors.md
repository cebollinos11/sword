# Delver: Doors

> Status: design agreed with the user and built, 2026-12-23. Not playtested by a person yet. ADR 0037.

## Decisions
- **Push only** (the user's call): a Door opens by walking into it. No button, and no kicking it in.
- **One the party opened stands open** (the user's call) until an enemy shuts it: a patrol on its round or a Warband going home that walks through it takes it as its own, and it shuts behind them. One that chases leaves it open. The AI allies and the Companion count as the party.
- **One an enemy opened shuts by itself**, `holdSeconds` (3 s) after the last living body left `near` (2.5 m). An aware enemy keeps it open from farther (`fight`, 6 m), so it never shuts in the middle of a fight.
- **It swings away from whoever opened it** (the user's call), into the Passage or into the Hall. Drawn only. A torch its leaves would meet stands a little farther along the Passage (`sconcesOf`).
- **Routes run through Doors as if they stood open.** Anyone can open any Door, so no enemy is ever stuck behind one.
- **A shut Door hides**: view cones and the sense disc stop at it. A Warband's shout (`hearing`) still carries, as it does through Walls.

## How each enemy meets a Door
- **Patrols and chases** open it as they reach it: an Unaware or fighting promoted Soldier by walking into it, a Soldier of the Crowd by being about to walk through (`stepDoors`' `coming`: no Door stops it, so it must be open in time).
- **Guards** stroll on their Hall's own floor, and a Door stands in its Passage, so they open none until alerted.
- **In a fight**, an aware enemy within 2 m of a shut Door opens it when an opponent stands within 4 m on the other side, so nobody swings at a Door for long. The AI allies do the same.
- **Losing them**: a chasing Warband follows and opens the Door. A Door the party ran through stands open, so it breaks no line of sight; only one an enemy opened and that has shut again does.

## Where they stand (`floorDoors`)
At most one a Passage: only a flat one whose end is 3 m wide and 3 m long, 0.5 m in from the Hall, never on the Entrance's Passages. A Boss Hall's only way in goes by `percent.boss` alone (100; asked for by the user), its Door at the Boss Hall; it may slope farther on, and be 2.5 m long at that end. The chance is by the Hall it leads to (`delver.doors.percent`): Treasure, Prisoner and Rest Halls 100, any other 70 (raised from 70 and 25 at the user's asking: about 4.5 Doors a Floor, not 2.6, of the 6.2 that could stand). None in the Set Piece Gallery.

## Code
- `src/sim/delver/doors.ts`: the picks, the rules and `doorBetween`. `withDoors` in `ground.ts`; `floorStep` in `delverRun.ts` steps them after the Crowd; a `DoorMoved` event carries the sound.
- `src/render/doorView.ts`: how a Door looks: strapped boards on a timber frame under the Passage's stone, in the Floor's own textures and baked glow; drawn by `DelverMarks` (`triplanar.ts`, its `local` projection, so the texture turns with the leaf). Heard as Kenney's CC0 door recordings (`door-open`, `door-close` in `src/audio/stock.ts`), the closing knock as the leaves meet.
- Tuning: `delver.doors` in `data/delver.json`; without it a Floor has no Doors.
- Tests: `src/controllers/doors.test.ts`.

## Fixed: a patrol that circled (older than Doors)
On `gen:greybox:2026` Floor 2, a patrol circled near (-48, 24) for the rest of the Floor; the Warband soak met it once Doors changed its party's timing. No Door was near. The Floor's destination field led straight through a gauntlet room's slanted baffle: `trace` (`src/sim/levels.ts`) tests for Walls only as a walk steps off a Walk Surface, and one step ended on the edge the surface shares with the Wall, a rounding error past both, so the next began beyond the Wall and never met it. The patrol could not follow. `trace` now tests the sliver just behind such a step too (2026-12-23). Of 48 Floors compared, 12 lost 1 to 4 joins; the four Battle maps kept every one. Tests: `src/controllers/patrolLoop.test.ts`.

## Later
- Doors on the minimap and the Floor Map, and in the Map Editor (they are no part of the Map Source, so the editor does not show them).
- Locked Doors with Keys (needs routes and the judge to know of them, ADR 0037).
