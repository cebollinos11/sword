# Castle dungeon: the whole Floor looks like the themed rooms

> Status: done (2026-12-27). "What was built" says what differs from the Design, and why.

The user likes how the themed rooms look (`room-art.md`) and wants the whole dungeon to look like the castle ones, **gaol** and **crypt**. Rewriting parts of the generator, and adding or removing rooms and code, is allowed.

## Why the rest looks plain

- A Run of 9 Floors has about 111 Halls. About 32 are drawn rooms, of which about 2 are gaol or crypt. The rest are generated, as are all Passages.
- `mapModel` draws a generated Hall as flat walls, box pillars and slabs, one material per Hall kind (`HALL_MATERIAL`, `src/sim/delver/source.ts`), and `delverClutter.ts` scatters small things on it. Nothing marks a wall's foot, a corner, a pillar's head, a doorway, a ledge or the line where wall meets ceiling. Those are what gaol and crypt have.

## Decisions (the user's)

1. **A kit plus showpieces.** Castle parts modelled in Blender are fitted by code onto every generated Hall and Passage, and some rooms are modelled whole.
2. **One theme per tier.** Castle is for tier 1 (Floors 1 to 3). Until the other tiers have a theme, castle covers all nine Floors. Only castle is built now, but nothing may assume it is the only theme.
3. **Old drawn rooms**: the kit dresses them all, and those that still do not suit a castle are taken out of Runs. **New layouts that fit the theme** are added.
4. **New showpiece rooms**, all four groups: great hall and throne; cell block and torture room; chapel and catacombs; armoury, forge and cellars.
5. **Layout**: the Floor plan, Passages, levels and dangers stay. Sizes, pillar spacing and ceiling heights may change so that vaults and arches fit, and a feature that cannot look good may go.
6. **Lava on a castle Floor** kills exactly as it does now but is drawn as something of a castle: a spiked pit or a black chasm.
7. **The light stays as dark as it is**: the lantern, the 8 nearest flames, the fog and `DELVER_LOOK` do not change.
8. **All in one go**: no stops for approval. The user sees the finished result.

## Assumptions (not asked; say so in the final report)

- The palace, cave and hell rooms leave Runs until a tier has their theme, by decision 2. They stay as Duel maps and in the Set Piece Gallery.
- A room taken out of Runs keeps its file and stays a Duel map if it was one.

## Design

**The Brushes stay the truth.** The Simulation, the AI and the camera read Brushes, never art (`room-art.md`). The kit's placing is render-only, pure and seeded from the Floor's plan, as `clutterOf` is.

**Theme, in the Simulation's data.** The deal must know a room's theme, so it belongs in the room's file (it is in `data/delver/roomArt.json` now, which only the render reads). The Tuning gives a theme by tier. A Hall's material comes from its theme, then its kind. Both move `DELVER_VERSION`.

**The kit** (`art/build_castle_kit.py`, on `art/room_kit.py`): one `.glb` with a named node a part, and variants so that a wall does not repeat. At least:
- wall: a plinth, a string course, a buttress with its corbel, a bay with an arch or a niche, inner and outer corners;
- pillar for each pillar shape kept, and dressed cover;
- doorway: the arch and jambs of `castle_door`, and wall fillings (hearth, barred window, lancet, banner);
- ceiling: vault ribs and transverse arches for the bay sizes the generator makes, bosses, chandeliers;
- levels: a ledge's edge and face, stair cheeks, a gallery's rail, posts and underside, a bridge's parapet;
- Passage: ribs or arches at intervals, jambs, a junction at a turn, a sloped length, for each width;
- props by Hall kind: shackles, tombs, casks, racks, a gibbet, straw, a well.

**Fitting** (a new `src/render/themeKit.ts` or the like): from the plan and the compiled map, it reads wall runs less their doorways, corners, Blocks, ledges, Passage pieces and the ceiling, and returns placements. Lay parts out by bays from a run's middle and stretch only plain lengths, never carved parts. Every Hall kind should be told apart by its dressing, not by its wall colour alone.

**Shapes.** The parts must suit L, T, cross and ring Halls, octagonal and round ones, and bent and diagonal Passages. A rock **cavern** is no castle: castle Floors should not roll it. Diamond pillars and the like go if they cannot look good. If vaults need it, snap Hall sizes and pillar spacing to a bay (say 4 m).

**Danger.** A chasm does not glow, and the light stays dark, so its edge must read from 6 m by lantern: a pale broken kerb, chains, spikes catching light. Look for everything that says lava to the Player: the baked `lavaGlow`, `delverLava.ts`, `lavaMaterial.ts`, the death effect and sound, the maps' marks, texts. The Simulation, the AI and `cause: 'Lava'` do not change.

**Cost.** A dressed room is 13,000 to 29,000 triangles and a Floor has up to 20 Halls and their Passages. Do not draw them all: keep the art by Hall and Passage, and hide what lies past the fog or behind. Aim for no more than 150,000 triangles and 120 draw calls in view, and measure frame time before and after. Laying the kit must not hold up a Floor's start.

**The showpieces** (each a drawn room with a model, as gaol is; sizes are suggestions):

| Room | Size (m) | Idea |
|---|---|---|
| great hall | 26 × 26 | A Boss room: long tables, banners, hearths, a raised throne. |
| cell block | 24 × 24 | Cells on two levels round a gallery. |
| torture room | 20 × 20 | A sunken floor, racks, cages, a brazier. |
| chapel | 20 × 26 | A nave with stained glass, pews as cover, an altar on steps. |
| catacombs | 24 × 24 | Bone niches, narrow lanes, tombs, a lower level. |
| armoury and forge | 24 × 24 | Weapon racks, a working forge, a gantry over it. |
| cellars | 20 × 20 | Barrel vaults, rows of casks, short sight lines. |

Rooms of 20 to 24 m are placed about three times as often as 26 m ones, whatever their `weight`. Each needs its own fight, not only its own look.

## What was built

**Theme** (`src/sim/delver/theme.ts`): `delver.floor.themes` names a theme by tier (the last one named covers the tiers after it), a room file has a `theme`, and a themed Floor deals only its own theme's rooms. A Hall's stone is its theme's, by its kind. Castle Floors roll no caverns and no diamond pillars. `DELVER_VERSION` 46.

**Kit** (`art/build_castle_kit.py`): 72 parts in `public/models/kits/castle.glb`, and their bounds in `data/delver/castleKit.json`. `src/render/themeKit.ts` lays it (pure, seeded from the plan), `kitModel.ts` builds its meshes, `themeLook.ts` holds what else a theme changes: its stones and what Lava is drawn as.

What differs from the Design:

- **No size or pillar spacing was snapped to a bay.** The kit is laid along the walls as compiled, so it fits any length: carved parts keep their size and only plain lengths stretch. Floors keep their shapes.
- **Stone is changed as it is drawn**, not in the room files (`madeOver`): the same file serves a Duel map and, later, another theme. Timber stays for Decks; a wooden Rail or Ramp is drawn in stone.
- **A Hall's kit is at most four meshes** (stone surfaces, plain, glowing), its colours in the vertices: 20 to 50 draw calls in a Run's light rather than one a material.
- **Hiding**: each Hall and Passage has its own meshes and bounds, and the camera's far plane already follows the fog, so nothing past it is drawn. No other hiding was needed.
- **Danger is a spiked pit**, not a chasm: the spikes catch the lantern. Pale broken kerbs mark its edge, its floor is nearly black, and it gives no light. A death there sounds and bleeds as spikes do, the maps draw it dark, and the Aegis text names spikes.
- **The knight** in the kit is a little flatter than the crypt's, and the nine modelled castle rooms bring their own trim: the kit is not laid in them.
- **The gantry** is a walkway behind the forge, 2 m up, and the catacombs' **lower level** is the lanes, with two crypts 2 m over them: a drawn room may hold no Deck and no floor under its doorways' lowest.
- **Tables, pews, tombs, the rack and the anvil** stand on a Rail, which stops a Fighter and can be jumped; `roomArt.test.ts` now counts a Rail as solid.

**Rooms taken out of Runs**, judged on screenshots. The kit dressed each of them soundly, and still they read as shapes, not as parts of a castle:

| Room | Why |
|---|---|
| helix | A ramp curled round a drum in an open floor. |
| crescent | A half-moon ramp that leads round to nothing a castle has. |
| pinwheel | Four triangular pits turned about a middle. |
| fault | Zigzag cracks: a cave's, not masonry. |
| throne | A bare disc in the largest room; the great hall replaces it. |
| brink | Star-shaped causeways under a low roof. Still a Duel map. |

The six palace, cave and hell rooms are out until a tier has their theme. All twelve stay in the Set Piece Gallery.

**How often** (30 Runs, plans only): 18 to 27 different drawn rooms a Run (mean 23), 32 in all, of which 14 are modelled (2 before). `setPieces.rooms` did not need to change; the modelled rooms' weights went up and bastion's and rafters' down.

**Checks**: `src/render/themeKit.test.ts` holds the kit to "Done when" on four Floors: framed doorways, dressed pillars, a plinth and a cornice in every Hall and Passage, nothing in a Fighter's way. `KIT_FLOORS=all npx vitest run --project fast src/render/themeKit.test.ts` does so on Floors 1, 5 and 9 of ten seeds.

**What it looks like**: `delver-rooms/castle-halls.jpg` (generated) and `delver-rooms/castle-rooms.jpg` (the seven rooms), each in a Run's light and brightened.

**Cost**, in a Run's light: 37,000 to 130,000 triangles and 21 to 48 draw calls in view (25,000 and 15 to 20 before). On this container's software renderer, 800 × 450, a frame of seed 1's Floor 1 went from about 235 ms to 360 ms; no real graphics card was at hand. Laying the kit adds 150 to 200 ms to a Floor's start.

**What did not pass**:

- `delverGen.slow` misses its 800 ms build budget (837 ms). It is older: the code before this work took 866 ms on the same machine.
- `warbandSoak.slow`, the 5 Runs: one Warband's way home took 62 s, over the 60 s allowed. It is not stuck. The Player's Fighter falls, so the Warband turns for home, while its three promoted Fighters go on fighting the two allies in the `gauntlet`, an even fight. Other Runs: at most 47 s in 36 on the old code, 53 s in 24 on the new. The bar was left as it was.
- The AI walk: 119 of 120 Floors. Seed 15's Floor 5 warns of two slivers of floor (1 × 0.3 m) at the faces of octagonal pillars, which the navmesh leaves out. Every leg on it arrives, and the old compiler and navmesh give the same warning for that Hall.

## What the last session learned

- **Doorway levels** in a room file are steps of 2 m (`LEVEL_RISE`), not metres. A room is placed in 8 frames and shifted up to 1 m, so its doorway frame is a node of its own.
- **Nothing in a Fighter's way**: under 3.2 m over the floor, nothing over 0.45 m out from a wall, a Block or a ledge. `src/render/roomArt.test.ts` checks it and found many faults by eye unseen. Give the kit the same test over generated Floors.
- **Arches must land on something.** The first ones hung in the air between their columns.
- **Look at it brightened as well as in the game's light.** Faults do not show in the dark. The last session used a throwaway page that made a `Stage`, called `setArena(floorArenaName(seed, floor), tuning)`, set the camera, and took a screenshot with Playwright; `--bright` moved the fog out and added a hemisphere light. Commit no such page.
- **A room of even half size** (24 m) stands 1 m off the origin as a Duel map.
- **Changing the rooms re-deals every Floor**, and suites built on hand-found seeds then fail with "expected 0 to be greater than 0" or the like. `flat.testdata.ts` holds helpers that keep later content out (`noThemedRooms`, `noRoomCount`, ...). Before calling a failure a seed's, show that the same thing happens on old Floors. Never lower a bar to pass.
- **Test times here (4 cores)**: the fast suite 17 to 20 minutes; `delverGen.slow` 7; `warbandSoak.slow` over 45 as one process, about 20 split by `-t` into its `describe` blocks. Run other files side by side, but the timing ones alone.
- `delverGen.slow` missed its 800 ms build budget in that container (814 ms) with every other check in it passing. The themed rooms were not the cause (749 ms with them, 775 without, on the same 38 Floors).

## Order

1. Theme in the data and the deal; materials; caverns off castle Floors; the version.
2. The kit and its fitting on straight rect Halls and straight Passages. Look at a real Floor, dark and brightened, beside gaol and crypt, and correct the look before going wide.
3. Every other shape, Passage, level and feature; the danger's new look; hiding what is not seen.
4. The old rooms, dressed. Judge each on a screenshot; take out of Runs those that do not suit, and note why.
5. The showpieces.
6. How often each room is met in 30 Runs, then weights and `setPieces.rooms`. A Run should still show at least 15 different drawn rooms (20 before the themed ones).
7. All checks, docs, screenshots.

## Done when

- No Hall or Passage of a castle Floor shows a bare box pillar, an unframed doorway or a bare wall-to-ceiling edge, on 10 seeds of Floors 1, 5 and 9.
- The AI walk passes on at least 50 Floors, and the room check on every room in Runs.
- typecheck, the fast suite, every slow suite that plays the Delver, and the build pass, or a failure is shown to be older than this work.
- The final report has screenshots of generated Halls, Passages and showpieces, the rooms taken out and why, and frame times before and after.

## Prompt

```
Implement docs/plans/castle-dungeon.md in cebollinos11/sword: make the Delver's whole dungeon look
like the castle rooms gaol and crypt. Do it all in one go, in the plan's order; don't stop for my
approval.

Start from the branch claude/dreamy-johnson-5vf421 if it is not merged into the default branch yet:
it holds the themed rooms this builds on.

Read first: the whole plan, docs/plans/room-art.md, CLAUDE.md, CONTEXT.md (Hall, Passage, Themed
room, Lava) and "Testing the generator" in docs/plans/delver.md. Look at
docs/plans/delver-rooms/themed-rooms.jpg: the top row is the look to match. Then read
art/room_kit.py, art/build_rooms.py (gaol, crypt, castle_door, castle_shut), src/render/roomArt.ts
and its test, src/render/stage.ts (floorModelOf), src/render/mapModel.ts, delverClutter.ts,
delverTorches.ts, src/sim/delver/plan.ts, source.ts, and planner/setPieces.ts.

The Decisions are mine and fixed. The Design is a proposal: change it where the code or a
screenshot shows better, and record why in the plan. The Assumptions are not mine: follow them,
and list them in your final report.

Collision, AI and the camera must keep reading Brushes only. Judge the look on screenshots from the
real renderer, dark and brightened, and correct it; don't trust that code which runs looks right.
Commit after each step, and don't open a pull request unless I ask.

Finish when "Done when" holds. If a point can't be met, say which and why. Report briefly, with
screenshots.
```
