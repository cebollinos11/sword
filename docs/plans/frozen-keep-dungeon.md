# Frozen keep: the tier 3 Floors as a prison swallowed by ice

> Status: done (2026-12-28). "What was built" says what differs from the Design, and why. Pictures: `delver-rooms/keep-halls.jpg`, `delver-rooms/keep-rooms.jpg`.

A third theme for the Delver, for Floors 7 to 9: the stronghold of an order that kept the Wraith Lord in ice, until he broke out and his cold took the place. It needs a complete kit for every generated Hall and Passage, and 23 rooms modelled in Blender. Tiers 1 and 2 must not change.

## Decisions (the user's, from the interview)

**Story and mood**

1. **An order of wardens built it as a prison** and kept the Wraith Lord sealed in ice under it. About 300 years ago the seal cracked, and his cold rose from below. He is the Boss of Floor 9, as now.
2. **The cold is a curse, and magic is rare**: blue flames, wardens caught in mid-step inside the ice, seals that glow near the Boss. Nothing floats, no crystals.
3. **As dark as the other tiers.** Ice-blue cursed flame by default. Only a Rest has real orange fire. Treasure is pale gold, Boss violet-white; Empty has dead lamps and faint aurora green through the ice.
4. **The building is a heavy monolith vault**: slanted walls and square doorways of near-black slabs, inlaid with silver seals. **Ice has swallowed it.** No round arches, vaults or buttresses.
5. **Half building, half ice, rising by Floor**: Floor 7 mostly building, 8 half, 9 mostly ice.
6. **The order's people** are seen hooded or masked inside the ice in some Halls, with their masks, staffs, seal tablets, bells and chains about.
7. **In the air**: slow glittering frost in place of the warm dust, low mist over black water, falling snow only where a roof has broken.
8. **Avoid**: a Christmas or toy look (candy blue, snowflake patterns, round snowballs, cheerful sparkle), and real-world religion (crosses, scripture, known holy symbols).

**Play**

9. **Ice is only looks.** No change to the Simulation, the AI or online play.
10. **Lava is black water under broken ice**: just under the rim, with pale ice and mist on it, a thick jagged white rim and a thin glowing blue line. It is lava in every rule.

**Halls and Passages**

11. Each kind is a working part of the prison (table below). **A Fight Hall has eight looks**, dealt in turn so that a Floor shows them all.
12. **Passages are black corridors split by ice**: a line of silver at hip height, a square stone frame every few metres, ice bursting from one side, now and then a warden's shape in it, a blue flame at each turn.
13. **Doors** are black iron plates with a silver seal split down the middle; the **cage** thick iron bars with icicles; **braziers** square black stone bowls; **lamps** iron box lanterns. Same sizes, swing and reach.

**Rooms**

14. **23 new modelled rooms**, 19 ordinary and 4 Boss rooms: the starred ones of the list shown. **No existing room** appears here.
15. **5 of a Floor's 20 Halls**, as today, plus the Boss room on Floor 9.

**Maps, sound, texts**

16. The maps draw black water a cold bright blue. A death there gets a cold splash made from the game's sounds. Texts that name lava also fit freezing water.

## What differs from what the user picked (needs their eye)

- **No 28 m rooms.** Measured on 60 seeds with empty rooms: a 28 × 28 m Boss room fits 3% of Floor 9s and a 26 × 26 m one 52%, but a 24 × 24 m one 98%. (This is why the old `throne` was never met.) So all four Boss rooms are 24 × 24, the snow court is 26 × 26, and the fallen gate, the icefall and the split hall are 24 × 24.
- **The High ward has stairs on three sides**, its back to the wall. The rules want 8 × 8 m of clear floor for the Boss to stand on, and four stairs leave no room for it. So the Boss starts at its foot, not on the altar.
- **The Oubliettes have eight wells.** The ninth, in the middle, is shut by an iron lid, for the same reason.
- **The Procession's gaps**: one in the middle of the ice wall, and round both its ends.
- **The Fallen bell's and Watch wheel's middles** stand a little off the room's centre.
- **Drifting floes are small.** A big pale floe on the water would look like somewhere to stand, and would kill. So what drifts is slush and shards under 0.5 m, tilted and half sunk. A floe that can be stood on is always level with the floor, thick, and has the white rim.

**One effect on the castle**: with tier 3 gone from it, a Run meets about 6 castle rooms (Floors 1 to 3), not about 23. The nine modelled castle rooms, the great hall among them, are met less often than now. This plan leaves it so, because tier 1 must not change.

## Assumptions (not asked; to be said in the final report)

- The theme's name in code is `frostkeep`: `keep` is already a material.
- Ice is drawn opaque. A warden "in" it is a dark, simplified shape under pale facets, on the wall's face. See-through ice would cost a second pass and could suggest that one can shoot or see through it.
- Faces are never modelled: hood, metal mask, or nothing. No wounds.
- The seals are plain geometry: rings, spokes and notches. No letters.
- No new music, voices or enemies. No breath from Fighters.
- No rock caverns or diamond pillars, as in the other two themes.
- Broken roofs are painted under the real ceiling, as the palace's domes are, so no height and no collision changes.
- The light, fog and lantern keep `DELVER_LOOK`'s numbers. Only colours change.
- The rooms are Duel maps only with `?dev=1`, as the other modelled rooms are. A Duel in one is drawn at Floor 8's share of ice.

## Design

### Tiers 1 and 2 must not change

Before any code changes, a script outside the repo writes down, for 20 seeds of Floors 1 to 6: a hash of the plan, of the compiled map and of every kit piece, sconce, brazier, litter piece and light; and pictures from fixed cameras. They are compared after each step that touches shared code, and at the end; pictures may differ by their flames only. Also written down: frame times, triangles, draw calls and start times of Floors 7 to 9 as they are now, for the "before".

The deal is safe already: a new room's number comes from its name (`dealNumber`), and each theme deals only its own rooms. The castle keeps `dealt: 9` though it now has three Floors, or tier 1 would be dealt again.

### Making the code take any theme

The places that ask "is it the palace?" are replaced by data, not by a third case:

| Now | Becomes |
|---|---|
| `dressesRooms(theme)` is `theme === 'palace'` | A field of the theme's kit row: whether it lays the shell of modelled rooms. |
| `fittingsOf(theme) === 'palace'` in `stage.ts`, `delverMarks.ts` | One `Fittings` record a theme, passed to `DoorsView`, `PrisonerCage`, `sconceMeshes`, the braziers and the litter: shapes and colours, no true or false. |
| `PitLook` and its tables (`lava`, `spikes`, `oil`) | One record a look: surface, depth drawn, light, map colour, death sound, extra mesh. |
| `asHall` and `moodOf` from `palaceKit.ts` | Each kit gives its own `moodOf`; `themeLook.ts` stops importing one theme's kit. |
| Room shells in `ROOM_STYLES` (palace) | Each kit owns its table; a test checks that every modelled room of a kit that lays shells has a row. |

`KitFloor` gains the Floor's place in its tier (1 to 3), which the ice share reads.

### Theme in the data

`delver.floor.themes` becomes `["castle", "palace", "frostkeep"]`; `FLOOR_THEMES.frostkeep` has `dealt: 3`. `DELVER_VERSION` moves once. New Map materials, each a wall, a floor and a ceiling: black slab (default), rest, treasure, Boss, bare cell, and rimed (Empty). New textures from `art/build_room_textures.py`: a black slab with worn joints, a silver seal band, rough pale ice, frosted flagstones.

### Does the kit lay the rooms' shells? Yes

As in the palace: walls, doorways, ledges, stairs, kerbs, ceiling, lamps and wall ice of the 23 rooms come from the kit, in a style of their own. A Blender model brings its Blocks and what makes the room itself. Rooms and Halls stay alike, a fix to the kit fixes every room, and a room costs about a third of a castle one to model.

### The kit

`art/build_frostkeep_kit.py`, on `art/room_kit.py`, writes `public/models/kits/frostkeep.glb` and `data/delver/frostkeepKit.json`; `src/render/frostkeepKit.ts` lays it. About 130 parts. **Its layout is its own**: the castle works in bays carried by buttresses and the palace in framed panels; the keep works in **tall leaning slabs and dark slots, with ice breaking across them where it likes**.

- **Walls**: slabs 2 to 4 m wide, uneven, their foot 0.4 m out and leaning back to the wall at 3.2 m, with narrow slots between. One silver line runs at 1.1 m round the whole Hall; a large seal is cut in every third or fourth slab. No string course, no cornice: slabs go up into the dark, and a heavy square lintel band closes the wall at the ceiling.
- **Ice** is a second layer over the slabs, not a repeat of them. Each Hall has one or two **sources** (a corner, a slot, a broken ceiling); frozen falls are thickest there and thin out along the walls. The share of wall under ice is about 25% on Floor 7, 50% on 8 and 70% on 9. Doorways and their frames are always clear of it. Ice stands at most 0.45 m out below 3.2 m, and may swell above.
- **Pillars**: a slanted black pier with silver edges, or one with a frozen fall down one side; eight-sided ones are bound in iron bands with chains.
- **Doorways**: two leaning jambs and a huge flat lintel with a seal, its inlay glowing faintly, the same on every Hall, so that a way out is known at a glance.
- **Ceilings**: a grid of deep square beams with black between; over a source, a break in it with hanging ice (over 3.2 m) and, in Empty Halls, faint aurora.
- **Levels**: a ledge has a black slab face under a pale worn lip; stairs are broad slabs with frost in the corners; a gallery stands on iron brackets with chain rails, posts at the Rail's own line.
- **Floor**: dark flagstones, rimed near the ice. Snow lies flat (a few cm) along wall feet and in corners, never as a heap in a Fighter's way.
- **Passages**: decision 12. Square frames where the castle has ribs; the ice keeps to one side, chosen by seed.

| Hall | Light | What it has |
|---|---|---|
| Entrance | blue | Gatehouse: a great round seal door frozen half open on the wall, winches, keys as long as an arm, warden's hooks. |
| Rest | orange, the only one | Wardens' hearth: furs, benches, drying cloaks, wood stacks, meltwater running down bare stone; hardly any ice. |
| Treasure | pale gold | Reliquary: gold and relics in niches behind pale ice, silver slabs. |
| Prisoner | one dim blue lamp | An ice cell: barred slots, a frozen bunk, scratched tally marks. |
| Stairs | blue, bright below | A sinking shaft: rings of seals in the floor round the way down, chains running into it. |
| Boss (a generated one) | violet-white | The broken seal: slabs burst outward, cracked glowing inlay, torn chains. |
| Empty | aurora green, lamps dead | Snowed in: drifts, fallen beams along the walls, thickest rime. |

| Fight look | What tells it at a glance |
|---|---|
| Ward hall | Leaning seal stones on the walls, heavy chains between them. |
| Armoury | Halberds, tower shields, rows of iron masks. |
| Scriptorium | Racks of stone tablets, slanted desks, frozen ink. |
| Cell row | Barred slots, dark inmates in ice behind them. |
| Chapel | Bells in rows, kneeling stones, hooded wardens. |
| Stores | Crates, barrels, hanging carcasses, all frosted. |
| Bathhouse | Pale slabs, basins, water frozen as it fell. |
| Workshop | Anvil, chains and masks half made, a dead furnace. |

### Black water

- One plane 0.5 m under the rim, near-black with a slow cold sheen; slush and shards on it, thicker at the edge; mist to knee height that thins with distance. A shader and one mesh, no light of its own but the edge line.
- **The edge is what warns**: a jagged pale rim flush with the floor (5 cm at most), 0.5 m wide, and under its lip a thin glowing blue line that is always lit. No other place in the keep has a pale rim with a glowing line. Frozen, harmless pools are pale and opaque.
- Judged on a pit, a river and a trough from 6 m in the game's light, and from the far side of the largest lake.
- Also changed with it: the light's colour, the two maps, the death's sound, the Floor Map and Aegis texts. `cause: 'Lava'` stays.

### Cost

At most 150,000 triangles and 120 draw calls in view with Doors and a cage drawn. These Floors have twice the palace's Halls, but the fog ends at 34 m, so what is *in view* is alike; what grows is what is *built*. Measures ready if the numbers ask for them: frozen falls from few large facets; the slabs' inlay as texture, not geometry; and laying the kit nearest Hall first, the rest over the next frames behind the fog, if a Floor starts more than 0.5 s later than today. The 23 models are read only when a Floor holds them.

## The rooms

Each character is 2 × 2 m, north at the top.

`.` floor · `1` `2` `4` floor that many metres up · `^ v < >` stair, pointing uphill · `#` solid to the ceiling · `=` low wall to vault · `|` tall thin wall · `~` black water. Doors: the wall, and how far up its doorway stands.

**Fallen gate** (`gatefall`) · 24 × 24 m · doors N 2 m, E, S, W. The round seal door has fallen against the ledge and is the ramp up to it; its two gate posts still stand. You fight on the face of the door that failed.

```
222222222222
222222222222
.##.^^^^.##.
....^^^^....
............
............
............
.==......==.
............
............
............
............
```

**Killing yard** (`killyard`) · 24 × 24 m · doors N, E 2 m, S, W 2 m. Two walks, each with its stair at the other's far end. Rushed from below, knocked off from above.

```
22..........
22........vv
22........vv
22.#......22
22........22
22........22
22........22
22........22
22......#.22
^^........22
^^........22
..........22
```

**Snow court** (`snowcourt`) · 26 × 26 m · doors N, E, S, W. The roof is gone: aurora, falling snow, hard drifts as ramps onto two ruins.

```
2222.........
2222.........
2222<<....#..
2222<<....#..
.............
.............
.............
.............
.........vvvv
.==......vvvv
.........2222
.........2222
.........2222
```

**Fallen bell** (`bellfall`) · 24 × 24 m · doors N, E, S, W. A cracked bell 5 m across, its broken beams to vault. A ring fight; it hides whoever is behind it.

```
............
............
............
.==..##..==.
.....##.....
............
............
............
............
.==......==.
............
............
```

**Last supper** (`lastsupper`) · 20 × 26 m · doors E, S, W. The wardens' meal, still laid, under ice. Two tables to vault, the high table 1 m up.

```
111====111
1111111111
1^^1111^^1
..........
..........
..........
..........
..........
..........
...=...=..
...=...=..
...=...=..
..........
```

**Frozen baths** (`frozenbath`) · 24 × 24 m · doors N 2 m, E 2 m, S, W 2 m. Steps down to a pool frozen in mid-splash. The bottom is a trap; the ledges are the prize.

```
222222222222
222222222222
22111^^11122
221..^^..122
221......122
221......122
221......122
221......122
221......122
22^......^22
^^........^^
^^........^^
```

**Tablet library** (`tablets`) · 24 × 24 m · doors N 2 m, E, S, W. Racks of seal tablets set at 45 degrees (free Blocks), a reading ledge 2 m up. No view runs along a wall.

```
222222222222
222222222222
^^........^^
^^.|...|..^^
....|...|...
............
............
............
..|......|..
...|......|.
............
............
```

**Hall of masks** (`maskhall`) · 20 × 20 m · doors N, E, S, W. Four piers 4 m thick, each a giant mask. A thousand faces, and four corners to lose someone round.

```
..........
.##....##.
.##....##.
..........
..........
..........
..........
.##....##.
.##....##.
..........
```

**Watch wheel** (`watchwheel`) · 26 × 26 m · doors N, E, S, W. A round guard post 2 m up, cells like wedges round it. Whoever holds the post sees every cell.

```
...|......|..
...|.vvv.|...
|....vvv....|
.|..2222...|.
....22222....
....22222....
....22222....
....2222.....
.............
||.........||
.............
...|.....|...
...|......|..
```

**Oubliettes** (`oubliettes`) · 24 × 24 m · doors N, E, S, W. Eight round wells of black water; the ninth, in the middle, is shut by an iron lid. Every push matters.

```
............
.~~..~~..~~.
.~~..~~..~~.
............
............
.~~......~~.
.~~......~~.
............
............
.~~..~~..~~.
.~~..~~..~~.
............
```

**Ward stones** (`wardstones`) · 24 × 24 m · doors N, E, S, W. A ring of leaning seal stones, two fallen and low enough to vault. Sight lines open and shut as you move.

```
............
............
.........==.
.|.|....|...
............
............
............
............
...|....|.|.
.==.........
............
............
```

**Chain bridge** (`chainbridge`) · 20 × 26 m · doors N, S. A slab bridge hung on chains, broken half way; a great floe on each side is the way round. The gap makes you choose.

```
..........
..........
..........
~~~~..~~~~
~~......~~
~~..~~...~
~...~~..~~
~~......~~
~~~~..~~~~
..........
..........
..........
..........
```

**Bell chapel** (`bellchapel`) · 20 × 26 m · doors E, S, W. Seven bells over an altar ledge, kneeling stones as low cover, hooded wardens frozen at prayer in the walls.

```
2222222222
2222222222
...^^^^...
...^^^^...
..........
..........
..........
.==....==.
..........
.==....==.
..........
..........
..........
```

**Procession** (`procession`) · 20 × 26 m · doors N, E, S, W. A wall of ice splits the room lengthwise, a line of wardens frozen in it. Ways through: a gap 2 m wide, or round either end.

```
..........
..........
..........
...#......
...#......
...#......
..........
...#......
...#......
...#......
..........
..........
..........
```

**Seal stair** (`sealstair`) · 26 × 26 m · doors E 4 m, S, W 2 m. A stair winds up round a frozen fall: 2 m, then 4 m. One way up, several ways to drop.

```
222>>>>444444
222>>>>444444
222>>>>444444
222..###..444
222..###..444
222..###..444
222..###..444
222.......444
222.......444
^^^..........
^^^..........
.............
.............
```

**Icefall** (`icefall`) · 24 × 24 m · doors N 4 m, E 2 m, S, W 2 m. A frozen waterfall in three terraces, its stairs at opposite ends. Every fight is uphill or downhill.

```
444444444444
444444444444
444444444444
2^^224422222
2^^224422222
222222222222
22222222^^22
22222222^^22
............
............
............
............
```

**Floes** (`floes`) · 26 × 26 m · doors N, E, S, W. A black lake crossed on great floes that touch edge to edge. More water than floor.

```
~~~~....~~~~~
~~....~~~~~~~
~~~...~~~~~.~
~~~~..~~~~..~
~~~~.........
.~~..........
.~~.......~~.
..........~~.
..........~~~
~..~~....~~~~
~.~~~~~...~~~
~~~~~~~....~~
~~~~~....~~~~
```

**Broken colossus** (`colossus`) · 24 × 24 m · doors N, E, S, W. The first warden's statue in pieces: head and hand are cover, the arm a low wall, the chest a hill 2 m up.

```
............
............
..##........
..##....===.
............
............
............
............
........##..
222.....##..
222<<.......
222.........
```

**Split hall** (`splithall`) · 24 × 24 m · doors N, E, S, W. A jagged channel of black water cuts the room in two: a slab, a fallen pillar and a tongue of ice cross it.

```
............
.......~~...
~~.~~..~~.~~
~~.~~..~~.~~
....~..~~...
............
............
............
............
............
............
............
```

**Broken seal** (`brokenseal`) · Boss · 24 × 24 m · doors N, E, S, W. The great seal in the floor has cracked: a round middle, wedges about it, water in the cracks. The floor is the lock he broke.

```
~..........~
.~........~.
..~~....~~..
..~......~..
............
............
............
............
..~......~..
..~~....~~..
.~........~.
~..........~
```

**Empty prison** (`emptyprison`) · Boss · 24 × 24 m · doors E, S, W. His burst block of ice, chained to four anchor pillars. Its hollow, 2 m up, has a broad stair and two side ways.

```
...######...
.>>222222<<.
...#2222#...
.#.#^^^^#.#.
....^^^^....
............
............
............
.#........#.
............
............
............
```

**High ward** (`highward`) · Boss · 24 × 24 m · doors E, S, W. A stepped mound to an altar 4 m up. King of the hill against the last Boss.

```
444444444444
>>>>4444<<<<
>>>>4444<<<<
....4444....
.222^^^^222.
.222^^^^222.
....^^^^....
....^^^^....
............
............
............
............
```

**Council ring** (`councilring`) · Boss · 24 × 24 m · doors N 2 m, E 2 m, S 2 m, W 2 m. A sunken round floor inside tiers with twelve stone seats. Twelve frozen judges look on.

```
2#2#2222#2#2
222222222222
#21..^^.112#
22...^^..122
22........22
22<<....>>22
22<<....>>22
22........22
22...vv..122
#21..vv.112#
222222222222
2#2#2222#2#2
```

Every room obeys the rules of `delverRooms.ts`: 8 × 8 m of clear floor for its Warband or Boss, nothing solid in a doorway's lane, water out of its apron, whole-level doorways. The sketches were checked against these; the room check and the AI walk may still move a thing by a metre or two. Edges drawn here as steps are rounded, slanted or jagged in the room (free Brushes). A Block runs to the ceiling in the rules, so what stands on one is drawn tall, or has a chain or ice above it.

## Order

A commit after each step. Tiers 1 and 2 compared after steps 1, 2, 5 and 9.

1. **Record** tiers 1 and 2, and tier 3's costs. Make the code take any theme. Nothing looks different.
2. **Theme data**: `frostkeep` for tier 3, materials, textures, version. Tests on hand-found Floors 7 to 9 move to helpers that keep the new rooms out (`flat.testdata.ts`); no bar is lowered.
3. **The kit on plain Halls and straight Passages.** Judge dark and brightened, beside the castle's and the palace's, and correct before going wide.
4. **All other shapes**, levels, ceilings and Passages; the ice layer and its share by Floor.
5. **Black water**, then lamps, braziers, Doors, cage, litter, air, sound, maps, texts; the seven Hall kinds and eight Fight looks. Kit judged on ten seeds before any room.
6. **Rooms, five batches**, each drawn, checked, modelled, judged and corrected before the next:
   1. gatefall, killyard, snowcourt, bellfall
   2. lastsupper, frozenbath, tablets, maskhall
   3. watchwheel, oubliettes, wardstones, chainbridge, bellchapel
   4. procession, sealstair, icefall, floes, colossus, splithall
   5. brokenseal, emptyprison, highward, councilring
7. **How often** each is met in 30 Runs; set the weights.
8. **Cost**: triangles, draw calls, frame and start times; trim.
9. **All checks**, docs (`CONTEXT.md`: Theme, Themed room, Black water; `room-art.md`; this file), and the sheets `delver-rooms/keep-halls.jpg` and `keep-rooms.jpg`.

What it takes: two new art scripts and one layout of about the palace's size (800 to 900 lines each), 23 room files and models of 100 to 400 kB, edits to about 15 render files. The longest waits are the slow suites (over an hour here) and the screenshot rounds.

## Risks

| Risk | Answer |
|---|---|
| Black slabs in the dark show nothing. | The lean, the pale lips, the silver line and the ice carry the shapes. Judged first, in step 3. |
| All blue. | Orange, gold, violet and green by Hall (decision 3); black, not blue, stone. |
| Floor 9 reads as an ice cave. | Doorways, pillars, the silver line and the beam grid stay clear of ice on every Floor. |
| Pale ice hides the water's pale rim. | Only the rim has the glowing line; wall ice stops 1 m short of any pit. |
| 26 m rooms fit few Halls (about 3 of 20). | Only four rooms are that large, with a higher weight. |

## Done when

- No Hall or Passage of Floors 7 to 9 shows a bare box pillar, an unframed doorway or a bare wall-to-ceiling edge, and nothing stands in a Fighter's way, on 10 seeds of each Floor (`KIT_FLOORS=all`, with 7 and 8 added).
- Each kind of Hall, and each of the eight Fight looks, can be told from a screenshot in the game's light, and none could be taken for the castle: checked side by side.
- Floors 7, 8 and 9 can be told apart by their ice in the same three views.
- The water's edge is seen from 6 m in the game's light on a pit, a river and a trough, and nothing that drifts on it looks like a place to stand.
- The AI walk passes on at least 50 keep Floors, and the room check on all 23 rooms.
- Over 30 Runs, plans only: every one of the 23 is met, and a Run repeats a room on average less than once. At least 90% of Floor 9s have a Boss room.
- At most 150,000 triangles and 120 draw calls in view, measured with Doors and a Prisoner's cage drawn, over every Hall and Passage of 10 seeds of each Floor. Frame times and a Floor's start time are given before and after.
- Tiers 1 and 2 are shown unchanged: plans, maps, kit pieces, lights and pictures.
- Typecheck, the fast suite, every slow suite that plays the Delver, and the build pass, or a failure is shown to be older than this work. Known before it starts: one 62 s way home (60 allowed) in `warbandSoak.slow`, and `delverGen.slow`'s build times, run alone and compared with the code before.
- The final report has screenshots of Halls, Passages and every room, what differs from this plan and why, the assumptions, and anything not met.

## What was built

**The files.** The kit: `art/build_frostkeep_kit.py` → `public/models/kits/frostkeep.glb`, `data/delver/frostkeepKit.json`, laid by `src/render/frostkeepKit.ts`. The rooms: `data/delver/rooms/`, `art/frostkeep_rooms.py` → `public/models/rooms/`, their shells by `ROOM_STYLES` in the kit's layout. The water: `lavaMaterial.ts`. The air: `keepAir.ts`. What a theme looks like: `themeLook.ts`; no file asks for a theme by name any more.

**What differs from the Design**

- **Rooms' layouts.** The sketches above are drawn from the room files as they are now. The tablet racks and ward stones stand at 45° as thin tall walls; the watch post's eight cell walls are bent slabs, not bars (thin bars vanished in the dark); the ice fall's middle is a tongue of its ledge; the shores of the water rooms are jagged. The last supper and the high ward each got one more low wall: the table and the altar.
- **High ward's side stairs** had a strip 2 m wide behind them that a Fighter could drop into and not leave. The AI walk found it. It is a ledge now, level with the altar.
- **The water stands 0.28 m under the floor**, not 0.5 m: in narrow troughs the deeper water was hidden from 6 m by its own rim.
- **Two palettes for ice.** An Empty Hall's lamps are dead. The two rooms all of ice (`icefall`, `floes`) have an Empty Hall's colours but lamps that burn (`lake`).
- **A keep room's low and tall walls are all drawn by its model** (`ownRails`); the kit's dressing of them stood inside the model's.
- **Two rules of `roomArt.test.ts` were made truer.** A stair's drawn step counts as the floor, and a Rail or a Wall at any angle counts as solid, measured by distance. The limits (0.45 m, 0.06 m) are as they were.

**Measured**

| | Before (castle) | After (keep) | Allowed |
|---|---|---|---|
| Most triangles in view | 175,188 | 147,325 | 150,000 |
| Most draw calls in view | 95 | 111 | 120 |
| Middle view | 100,000 / 38 | 92,000 to 97,000 / 51 | |
| Start of a Floor (seed 1, middle of Floors 7 to 9) | 1.69 to 1.77 s | 1.31 to 1.33 s | |
| Frame, Floor 9, four places (software renderer) | 200 to 232 ms | 210 to 260 ms | |

Ten seeds of each of Floors 7 to 9, 3,788 views, Doors and cage drawn. In 30 Runs all 23 rooms were met, 14 to 16 a Run, and a Run repeated 0.37 rooms on average; no weight had to be moved. A Boss room was dealt on 28 of 30 Floor 9s.

**Not met, and older than this work** (each run on the code from before it, too)

- `warbandSoak.slow`: one Warband takes 86.5 s home on Floor 1 of Run 31337 (60 allowed). The same 86.5 s on the old code.
- `delverGen.slow`: all 500 Floors pass the judge; the build times pass or fail by chance. Run alone, the slowest passing attempt took 2,302 ms, and 2,129 ms on the old code (2,000 allowed).

`delverCompanion.slow` plays one whole Run by a fixed seed. On the new Floors its party was knocked off a generated river's bridge on Floor 7, so it plays another seed now (`CAGE_SEED` 3 to 1), with every assertion as it was. Seeds end like that on the old code too (seed 0, on Floor 6).

**What the session learned**

- Triplanar textures go by a material's name (`triplanar.ts`): `Beam`, `Metal`, `Cloth`, `Glow` and others stay plain. A stone called `WardBeam` was drawn untextured until it became `WardJoist`.
- Test the AI walk on Floors, not only the room check: the check says each leg arrived, the walk also says where one can fall in and not get out.
- `vitest --disable-console-intercept <file>` takes the file for the option's value and runs everything: write `=true`, or the file first.
- Water is seen by its rim. The glowing line is kept for it alone.
