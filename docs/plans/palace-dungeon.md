# Palace dungeon: the tier 2 Floors as a sultan's palace at night

> Status: done (2026-12-28). "What was built" says what differs from the Design, and why.

The user wants a second theme for the Delver, for Floors 4 to 6: a sultan's palace out of the Arabian Nights, indoors, at night. It needs a complete kit that dresses every generated Hall and Passage, and custom rooms modelled in Blender, as the castle has (`castle-dungeon.md`). Tier 1 must not change.

## Decisions (the user's, from the interview)

**Mood and light**

1. **Rich and lived in, at night.** Warm lamplight on sand stucco, green tiles and gold where people live; blue moonlight through lattices where it is quiet.
2. **A few wonders.** Magic is scenery, rare, and only in special places: a djinn's smoke, a carpet in the air, floating lamps in one custom room.
3. **As dark as now, in other colours.** The darkness, the fog and the lantern's reach stay. Only the flames' colours change.
4. **Never** a cartoon or a toy, and never the castle repainted: no buttresses, vault ribs, shackles or portcullises.

**Kit**

5. **Arches, all three by place.** Red and white striped horseshoes frame every doorway. Scalloped pale ones run between pillars in warm Halls. Pointed keel arches with a gold edge stand in moonlit Halls and Passages.
6. **Ceilings, all three by rank.** Painted timber beams in ordinary Halls and Passages; a dome of stars over the middle of moonlit and large Halls; honeycomb plaster in Treasure and Boss Halls.
7. **Pillars, two looks by seed.** A tiled pier with a slender marble column at each corner and gilded heads, or a round shaft of spiral-cut marble on a tiled drum. Eight-sided pillars wear star tiles to the top.
8. **Floors by place.** Warm Halls: worn checkered marble and carpets. Moonlit Halls and Passages: dark slate-blue tiles with patterns of moonlight. Rest: boards under carpets. Boss: black and dark red marble.
9. **Levels.** Ledges have tiled faces with a row of blind arches under a pale marble lip. Stairs are marble, wide ones with a runner. Galleries are dark carved wood with star-pattern rails and small lamps under them.
10. **Passages are moonlit galleries**: night-blue tiles, white keel arches, lattice windows on one side that throw moonlight on the floor, a lamp at each turn.
11. **Doors** are dark carved wood with a star pattern and brass studs: same size, swing and sound.
12. **Litter is the palace's own**: cushions, fruit, coins, broken vases, petals, scrolls, by Hall. No bones or chains; a few cobwebs in Empty Halls only.

**Each kind of Hall**

| Hall | Light | What it has |
|---|---|---|
| Entrance | warm | Sand stucco, green tiles, tall vases, a doorkeeper's bench, a pair of great lamps. |
| Fight | warm, or moonlit for the library | One of four themes by seed: **guardroom** (curved swords, round shields, drums), **lounge** (divans, cushions, carpets, tea tables, instruments), **library and observatory** (scrolls, star globes, astrolabes, a star map), **stores and kitchens** (oil jars, spice sacks, copper pots, stacked rugs). |
| Rest | warm, low | Blue tiles, cushions, carpets, a water pipe, a tea table by the fire. |
| Treasure | gold | White marble, honeycomb ceiling, chests, plate, a carpet hanging in the air. |
| Prisoner | dim | Bare plaster, carved wood screens as bars, one small lamp. No chains or skeletons. |
| Boss | ruby | Dark red and black marble, gold, honeycomb ceiling, a djinn's smoke. |
| Stairs | moonlit | Dome of stars, white arches, a star mosaic round the way down. |
| Empty | moonlit | Sheeted furniture, a dry fountain, dead lamps, moonlight on the floor. |

**Danger**

13. **Lava is burning oil**: a black surface with blue and gold flames, in a tiled basin behind a raised marble kerb with a gold line. It kills exactly as now.
14. **Harmless water is never like it**: a thin channel or a star basin flush with the floor, dark blue-green, with petals on it. No Hall has both.

**Rooms**

15. **Ten new modelled rooms**: bath house, library, observatory, forty jars, garden court, screened galleries, oil causeway, menagerie, and two Boss rooms, the throne and the lamp.
16. **divan and alcazar keep their floor plans and fights**; their look is remade to match the kit. The alcazar's throne end becomes a sultan's bed or balcony.
17. **Ten old plain rooms are also dealt in the palace**, dressed by its kit, and stay in the castle where they are dealt there: colonnade, sunken, terraces, summit, crossing, aqueduct, labyrinth (as carved screens), and three that are out of Runs: pinwheel, brink, throne. Each is judged on a screenshot, and dropped if it does not work.
18. **Three drawn rooms a palace Floor**, as tier 2 has now, plus the Boss room.

**Scope**

19. **Tier 3 stays castle**, as today, until it gets a theme of its own.
20. **Nothing else changes but what the oil needs**: a death in it keeps lava's hiss, the maps draw it amber, and texts that name lava or spikes also fit oil. No new music, enemies or voices.

## Assumptions (not asked; say so in the final report)

- No script, prayer niche, minaret or crescent is modelled. The user did not rule them out, but they add a meaning nobody asked for.
- People are absent: nobody is modelled but the djinn's smoke. The menagerie's animals are still.
- No rock caverns and no diamond pillars, as in the castle.
- The Rest's fire, the Stairs, the pedestals, the caches and the cage work as now. The cage's bars are drawn as a carved screen; where one can be seen and struck through does not change.
- The oil is drawn nearer the rim than the lava's real floor, so that it is seen from afar. A Fighter sinks through it and dies at the depth, and on the Tick, it does now.
- Oil gives light as lava does, through the same few lights and no more of them.
- `throne` (the old room, a disc ringed by lava) keeps its name; the new Boss room is `sultan`.
- A palace room is a Duel map only with `?dev=1`, as the castle's modelled rooms are. A shared room's Duel keeps the look it has now.
- The Battle map called palace (`art/palace_*.py`, `data/battlemaps/palace.json`) is another thing and is not touched.

## Design

### Tier 1 must not change

Two parts of the code would change it by accident:

- **The deal numbers a room by its place in the file list** (`dealtRooms`, `planner/setPieces.ts`). A new file moves every room after it, and every Floor is dealt again. Rooms that exist today keep the number they have today; a new room's number comes from its name. A test pins it.
- **`themeKit.ts` is the castle's layout and the general reading of a Floor in one file.** It is split: what reads a Floor (walls, runs, doorways, ledges) and what lays a part go to a file any theme uses; the castle's choices move out unchanged.

Before any code changes, a script outside the repo writes down, for 20 seeds of Floors 1 to 3 and 7 to 9: the plan's hash, the map's hash and a hash of every kit piece laid. It is compared after each step. Screenshots from fixed cameras are compared pixel by pixel, less what moves (flames, dust).

### Theme in the data

- `delver.floor.themes` becomes `["castle", "palace", "castle"]`.
- A room file's `theme` may be one name or a list. A Floor deals a room whose list holds its theme. Out of Runs means no theme, as now.
- `dealtRooms` shares a theme's rooms among the Floors that have the theme, so that the palace's three Floors do not repeat a room while others wait. The castle's sharing stays as it is, over nine Floors.
- `FLOOR_THEMES.palace` names the stone of each Hall. New Map materials, each a wall, a floor and a ceiling from the textures in the repo: warm palace (today's `palace`), night, rest, royal (Boss), treasure and bare (Prisoner). `DELVER_VERSION` moves once.
- The Tuning's check "a theme with a drawn room of its own" stays.

### Making the code take any theme

`kitModel.ts` holds one row a theme: its model, its parts' bounds, its layout. `themeLook.ts` gains: the lava's look (`oil`), the flames' colours, the lamps' and braziers' shapes, the Doors' look and the litter. `delverTorches.ts`, `delverBraziers.ts`, `delverClutter.ts`, `doorView.ts` and the cage take it from there; without a theme, or with the castle, they draw what they draw now.

### The palace's kit

`art/build_palace_kit.py`, on `art/room_kit.py`, writes `public/models/kits/palace.glb` and `data/delver/palaceKit.json`. The rules are the castle's: nothing in a Fighter's way under 3.2 m, carved parts keep their size, plain lengths stretch.

**Its layout is not the castle's.** The castle divides a wall into bays by buttresses that carry arches across. The palace works in panels and bands:

- **Walls** are three bands: a tiled dado to about 1.3 m (2.4 m in moonlit places), a stucco field, and a painted frieze under a stepped cornice. The field is divided by thin gold or tiled frames into wide and narrow panels in turn, centred on the wall. A wide panel holds furniture and what hangs over it; a narrow one holds a lattice, a niche or a lamp. A tall wall has a second row of small lattices.
- **Arcades** stand only where pillars are, from pillar to pillar and to the wall, thin and with the wall above them pierced. A Hall without pillars has no arch across it: its ceiling is the show.
- **Ceilings**: timber beams run the short way with painted panels between; a dome is a ring of steps painted night blue, with stars that shine but give no light, set in the largest clear square; honeycomb is a band of hanging cells round the edge and a rosette over the middle. A dome is drawn under the real ceiling, so no height or collision changes.
- **Corners** have a slender engaged column with a gilded head. Outer corners have a marble edge.
- **Moonlight** is a pattern drawn flat on the floor before a lattice, at an angle, and one cold light at some lattices, counted among the eight nearest.
- **Doorways** have the striped horseshoe in a gold frame, the same on every Hall, so a way out is known at a glance.
- **Passages** as decision 10: lattices on one side, chosen by seed, blind panels on the other.

Triangles are kept down by drawing scallops and honeycomb from few large facets, and small patterns from textures.

### The rooms

All are ordinary drawn rooms (`data/delver/rooms/<name>.json`) with a model (`art/build_rooms.py`), as `room-art.md` says. Sizes may move by a metre or two if the room check asks.

| Room | Size (m) | Layout | Its fight |
|---|---|---|---|
| **sultan** (Boss) | 26 × 26 | An open floor between two arcades, a broad stair to a throne 2 m up, side stairs behind it. Ruby lamps, the djinn's smoke behind the throne. | A wide duel with the Boss; the arcades break a rush; the throne can be taken from behind. |
| **lamp** (Boss) | 26 × 26 | A gold-strewn island in burning oil, reached by four causeways; a giant lamp on a low plinth, a djinn's smoke rising to the dome. | Knock the Boss into the oil, or go in. The causeways split a party's enemies. |
| **bathhouse** | 24 × 24 | An eight-sided low floor with a warm marble slab 1 m up in its middle, ledges 2 m up on two sides, a dome pierced with stars, wall basins. | Hold a ledge or the slab; the bottom is a trap. |
| **library** | 24 × 24 | Lanes between tall shelves set at right angles, a reading floor 2 m up at one end. | Short sight lines, ambushes, one height worth taking. |
| **observatory** | 20 × 20 | A brass star globe 4 m across in the middle, a viewing step 2 m up along one side, lamps that float. | Circling: no straight line crosses it. |
| **jars** | 20 × 20 | Rows of man-high oil jars, stacked carpets and sacks low enough to jump on. | Tight and close, cover everywhere. |
| **garden** | 26 × 26 | Four raised beds with orange trees and palms, thin channels between, a star basin, a dome of stars. | Wide and open, low cover to jump. |
| **screens** | 24 × 24 | Two galleries 2 m up that face each other over a carpeted floor, behind carved screens; curtains in the corners. | Two levels, attackers from above. |
| **causeway** | 20 × 26 | A marble way 3 m wide and two side islands over burning oil. | Knock and be knocked in; an island is a refuge and a dead end. |
| **menagerie** | 24 × 24 | Gilded cages round a ring floor, birds and a sleeping tiger in them, a keeper's walk 2 m up with two ways to it. | An arena ring with two ways up. |
| divan, alcazar | as now | Brushes unchanged. | As now. |

`bathhouse` is near `sunken` and `lamp` is near `crossing`. If a pair feels the same in screenshots and plans, the old room of the pair leaves the palace.

A palace Floor deals from 20 rooms (8 new, 2 remade, 10 old). Weights are set so that at least half of those met are modelled.

### Burning oil

- The surface is one plane near the rim, near-black with a slow sheen in blue and gold, and low flames in fixed places that flicker in the shader. The kerb is raised 5 cm, pale marble, with a gold line and a blue tiled inside.
- It must read from 6 m in the game's light at a standing camera, checked on screenshots of a pit, a river and a trough.
- Everything that says lava to the Player is checked: `lavaMaterial.ts`, `delverLava.ts`, the baked glow, the minimap and Floor Map, the death's sound and effect, the Aegis text. The Simulation, the AI and `cause: 'Lava'` do not change.

### Cost

At most 150,000 triangles and 120 draw calls in view (the castle: 130,000 and 48 at most). Frame time and a Floor's start are measured before and after, on the same Floors with the castle and with the palace, on this container's software renderer; no real graphics card is at hand.

## Order

A commit after each step, and tier 1 compared after each.

1. Record tier 1 and 3 as they are. Split `themeKit.ts`, and make the other files take any theme. Nothing looks different.
2. Theme data: `palace` for tier 2, theme lists in room files, the deal, the materials, the version. Tests on hand-found Floors 4 to 6 move to helpers (`flat.testdata.ts`) that keep the palace out.
3. The kit on straight rectangular Halls and straight Passages. Judge dark and brightened, beside the castle's sheet, and correct before going wide.
4. Every other shape, level, ceiling and Passage; burning oil; moonlight; lamps, braziers, Doors, cage, litter; the eight Hall kinds and four Fight themes.
5. The ten old rooms, dressed; judge each and note what was dropped and why.
6. The two Boss rooms, then the eight others, then divan and alcazar.
7. How often each room is met in 30 Runs, and the weights.
8. All checks, docs (`CONTEXT.md`, `room-art.md`, this file), the screenshots `delver-rooms/palace-halls.jpg` and `palace-rooms.jpg`.

## Done when

- No Hall or Passage of a palace Floor shows a bare box pillar, an unframed doorway or a bare wall-to-ceiling edge, and nothing stands in a Fighter's way, on 10 seeds each of Floors 4, 5 and 6 (`KIT_FLOORS=all`).
- Every Hall kind, and each of the four Fight themes, can be named from a screenshot in the game's light without a label.
- The oil's edge reads from 6 m in the game's light, on a pit, a river and a trough.
- The AI walk passes on at least 50 palace Floors, and the room check on every room dealt there.
- At most 150,000 triangles and 120 draw calls in view on every Floor measured, with frame times before and after.
- Tier 1 is shown to be unchanged: the same plans, maps and kit pieces on 20 seeds of Floors 1 to 3, and the same pictures from fixed cameras. Floors 7 to 9 likewise.
- 30 Runs, plans only: a Run meets about 9 different drawn rooms on Floors 4 to 6, at least half of them modelled, and each of the 20 is met.
- typecheck, the fast suite, every slow suite that plays the Delver, and the build pass, or a failure is shown to be older than this work. Known before it starts: the 800 ms build budget in `delverGen.slow`, and one 62 s way home (60 allowed) in `warbandSoak.slow`. No test's bar is lowered.
- The final report has screenshots of Halls, Passages and every new room, what differs from this plan and why, the assumptions, and anything not met.

## What was built

![Palace Halls and Passages](delver-rooms/palace-halls.jpg)

![Palace rooms](delver-rooms/palace-rooms.jpg)

**Theme**: `delver.floor.themes` is castle, palace, castle by tier. **Kit** (`art/build_palace_kit.py`): 121 parts in `public/models/kits/palace.glb`, bounds in `data/delver/palaceKit.json`. `src/render/kitFloor.ts` reads a Floor for any theme's kit; `castleKit.ts` and `palaceKit.ts` each lay their own; `themeLook.ts` holds what else a theme changes. **Rooms**: 21 dealt, of which ten are new, divan and alcazar are remade, and nine are old ones without a model (colonnade, sunken, terraces, summit, crossing, aqueduct, labyrinth, pinwheel, brink).

What differs from the Design:

- **The kit lays the shell of the modelled rooms too** (`dressesRooms`, `ROOM_STYLES`): walls, doorways, ledges, stairs, kerbs, ceiling and wall lamps are the same as next door, in the room's own colours. The Blender model brings only its Blocks and its wonders. So a palace room has no door nodes; `roomArt.test.ts` checks for a `base` and, only where something stands across a wall that may hold a doorway, a `wall_<side>` (the alcazar's bed).
- **A drawn room is shared by an `alsoIn` list** beside its `theme`, not by making `theme` a list: a room still has one theme of its own, which a Duel is drawn in.
- **Stone stays `marble` in the plan** and is drawn in its Hall's material at render, so the plan does not depend on the look.
- **throne left the palace**: its island fits almost no Hall there, and it was never met in 30 Runs. The sultan's room is the palace's throne.
- **Some layouts moved** to keep lanes and doorways free: the bathhouse's slab is 8 m wide with two steps, the garden's beds have steps, the causeway is 4 to 8 m wide.
- **Hiding**: a Hall or modelled room is left out of a drawing by its box (`cullRooms`), not by the sphere three.js tests. The pictures are the same, for every theme.
- **A Prisoner's cage** is one mesh and its door another, not one mesh a bar (over 200 draw calls with the palace's crossed slats). The palace's kit no longer dresses the undrawn Block inside it. The castle's still does, because tier 1 was not to change.

**Checks** (2026-12-28): the kit test on ten seeds of Floors 4, 5 and 6 (`KIT_FLOORS=all`); the AI walk on 54 palace Floors, 784 legs, all arrived; the room check on all 21 rooms, no errors; 30 Runs, plans only: 9.1 different drawn rooms a Run on Floors 4 to 6, 63% modelled, all 21 met (labyrinth and causeway least). 120 castle Floors have the same plans, maps and kit pieces as before, and 17 pictures differ by no more than their flames do.

Older than this work: seed 15's Floor 5 warns of two spots behind a round dais the navmesh misses; the 62 s way home in `warbandSoak.slow`; and `delverGen.slow`, whose 2 s cap on the slowest attempt is passed or missed by chance here (run alone: 2.3 s and a failure on the code before this, a pass on this; mean 700 ms).

**Cost**, in a Run's light, over 591 views (every Hall and Passage of ten seeds of Floors 4 to 6): 67,000 triangles in the middle, 143,000 at most, and 112 draw calls at most. The Doors are not in those; the heaviest of four views taken with them drew 150,000. On this container's software renderer, 800 × 450, four views took 197, 223, 277 and 359 ms a frame; the same places as a castle 172, 315, 218 and 269. A palace Floor takes about 100 ms longer to start.
