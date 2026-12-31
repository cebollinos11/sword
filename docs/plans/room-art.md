# Room art: drawn rooms modelled in Blender

> Status: done (2026-12-27). Eight themed rooms, two to a theme; ten more of a palace came with `palace-dungeon.md`; twenty-three of a frozen keep with `frozen-keep-dungeon.md`; seven more of a castle came with `castle-dungeon.md`, which also keeps the other themes' rooms out of Runs until a tier has their theme.

The user asked for custom rooms modelled in Blender for the Delver, for more variety: a medieval castle's dungeon, an Arabian palace, a magical cave and the pits of hell.

## The rooms

| Theme | Room | Size (m) | What it is |
|---|---|---|---|
| Castle | **gaol** | 24 × 24 | Four barred cells round a vaulted crossing, with a drain in its floor. |
| Castle | **crypt** | 26 × 26 | A ribbed vault on four columns, and a choir 2 m up with tombs in its face. |
| Castle | **greathall** | 26 × 26 | A Boss room: a throne under a canopy on its dais, laid tables, banners. |
| Castle | **cells** | 24 × 24 | Barred cells on two storeys, two galleries 2 m up that face each other. |
| Castle | **torture** | 20 × 20 | A floor sunk under two ledges: a hearth for the irons, a rack, a wheel, cages. |
| Castle | **chapel** | 20 × 26 | Pews to fight round, coloured glass, the altar on a choir 2 m up. |
| Castle | **catacombs** | 24 × 24 | Lanes 2 m wide between walls of the dead, two crypts up a stair. |
| Castle | **armoury** | 24 × 24 | A forge as wide as a gate, a loft round and behind it, racks of arms. |
| Castle | **cellars** | 20 × 20 | Barrel vaults on squat piers, great tuns, casks: short sight lines. |
| Palace | **divan** | 26 × 26 | A pavilion of scalloped arches under drawn silk, daises 1 m up in two corners. |
| Palace | **alcazar** | 20 × 26 | Two-tiered arches beside a water channel, and a stair up to a sultan's bed 2 m up. |
| Palace | **sultan** | 26 × 26 | A Boss room: a throne under a tail of gold feathers, an arcade down either side. |
| Palace | **lamp** | 26 × 26 | A Boss room: a gold lamp as big as a boat on an island in burning oil. |
| Palace | **bathhouse** | 24 × 24 | An eight-sided floor and its warm slab between tiled ledges, a dome of stars. |
| Palace | **library** | 24 × 24 | Lanes between tall bookcases by moonlight, a reading floor 2 m up. |
| Palace | **observatory** | 20 × 20 | A globe of the night in brass rings, lamps that float. |
| Palace | **jars** | 20 × 20 | Racks of man-high oil jars, rolled carpets and sacks to vault. |
| Palace | **garden** | 26 × 26 | Four raised beds with orange trees and palms round a star of water. |
| Palace | **screens** | 24 × 24 | Two galleries behind carved screens, silk hung over a great carpet. |
| Palace | **causeway** | 20 × 26 | A marble way and two islands over burning oil. |
| Palace | **menagerie** | 24 × 24 | A tiger and birds in gilded cages, a keeper's walk 2 m up. |
| Frozen keep | **gatefall** | 24 × 24 | The round seal door fallen against its ledge: its face is the ramp. |
| Frozen keep | **killyard** | 24 × 24 | Two walks 2 m up over a drain, cages hung between. |
| Frozen keep | **snowcourt** | 26 × 26 | The roof gone: aurora, stars and drifts round a sunken court. |
| Frozen keep | **bellfall** | 24 × 24 | The great bell where it fell, cracked, his light in the crack. |
| Frozen keep | **lastsupper** | 20 × 26 | Two laid tables and a high one, all under a skin of ice. |
| Frozen keep | **frozenbath** | 24 × 24 | A pool frozen with those who were in it, the fall stopped over it. |
| Frozen keep | **tablets** | 24 × 24 | Racks of stone tablets set slantwise, the laws hung on chains. |
| Frozen keep | **maskhall** | 20 × 20 | Four piers, each a pair of giant masks and a wall of small ones. |
| Frozen keep | **watchwheel** | 26 × 26 | A watch post under an iron wheel, slab walls of cells round it. |
| Frozen keep | **oubliettes** | 24 × 24 | Eight wells of black water, cages let down into them, the ninth shut. |
| Frozen keep | **wardstones** | 24 × 24 | Six leaning stones in a silver ring, two more fallen. |
| Frozen keep | **chainbridge** | 20 × 26 | A bridge hung on chains, a hole in its middle. |
| Frozen keep | **bellchapel** | 20 × 26 | Seven bells over a ledge, low walls to kneel at. |
| Frozen keep | **procession** | 20 × 26 | Two walls of ice with a line of wardens walking in them. |
| Frozen keep | **sealstair** | 26 × 26 | A stair round a frozen shaft with a seal in it. |
| Frozen keep | **icefall** | 24 × 24 | Three terraces, ice run down over every edge. |
| Frozen keep | **floes** | 26 × 26 | A lake of floes, four stone wardens waist deep in it. |
| Frozen keep | **colossus** | 24 × 24 | A fallen statue: its head, a hand, an arm, its chest. |
| Frozen keep | **splithall** | 24 × 24 | A rent of water through the hall, three ways over. |
| Frozen keep | **brokenseal** | 24 × 24 | A Boss room: the lock he broke, as wide as the hall, water in its cracks. |
| Frozen keep | **emptyprison** | 24 × 24 | A Boss room: his block of ice, burst, his shape still in it. |
| Frozen keep | **highward** | 24 × 24 | A Boss room: a stepped mound to the altar he was bound on. |
| Frozen keep | **councilring** | 24 × 24 | A Boss room: a sunken ring under twelve judges frozen in their seats. |
| Cave | **geode** | 26 × 26 | Giant crystals, a rock shelf 2 m up along the north side. |
| Cave | **grotto** | 24 × 24 | Glowing mushrooms as big as trees, two mounds 2 m up. |
| Hell | **maw** | 26 × 26 | Inside a dead titan: its ribs, its spine, its skull drooling lava into a pool. |
| Hell | **brimstone** | 26 × 26 | Spires, lavafalls into two pools, caged bones and a burning seal. |

How they look: `delver-rooms/themed-rooms.jpg`, and for the frozen keep `delver-rooms/keep-rooms.jpg`.

## Design

- **The Brushes stay the truth.** Each is an ordinary drawn room (`data/delver/rooms/<name>.json`, Stage 7g of `delver.md`): the Simulation, the AI and the camera read its Brushes and never the model. So the judge, the AI walk and the room check hold as for any room, and nothing about a model can part two peers.
- **The model dresses them** (`src/render/roomArt.ts`). `mapModel` still draws the floor, walls, ceiling, Platforms and Ramps. The model, `public/models/rooms/<name>.glb`, adds what stands on and hangs from them, and draws the room's Blocks in place of plain boxes. Until it has loaded, or if it cannot, the Blocks are plain stone, so nothing solid is unseen.
- **`material`** on a room file: what its walls and roof are made of (absent: its Hall kind's). New Map materials: `palace`, `geode`, `brimstone`.
- **Nodes.** `base` is always drawn. Each wall that may hold a doorway has `door_<side>`, the frame round one in use, and `wall_<side>`, what fills that wall when it is not (a hearth, a lattice window, a geode, a demon's face). They turn, mirror and slide with the room's frame and shift.
- **A palace's rooms** (`palace-dungeon.md`) are dressed by both: the theme's kit lays their walls, doorways, ledges, stairs, kerbs and ceiling as any Hall's, in a style of their own (`ROOM_STYLES`, `src/render/palaceKit.ts`; `dressesRooms`), and the model (`art/palace_rooms.py`) brings its Blocks and what makes the room itself. It has a `base`, and a `wall_<side>` only where something stands across a wall that may hold a doorway.
- **A frozen keep's rooms** (`frozen-keep-dungeon.md`) are dressed the same way (`ROOM_STYLES`, `src/render/frostkeepKit.ts`; `art/frostkeep_rooms.py`), but every wall or Rail that stands in one, low or tall, is its model's to draw (`ownRails`).
- **Lights** are in `data/delver/roomArt.json`, by node, and are lit as any flame is (the eight nearest, `TorchLights`). A dressed Hall has no sconces and no clutter of its own.
- **Cost**: 13,000 to 29,000 triangles and 11 to 26 draw calls with the walls and floor a room, one mesh per material, 190 to 380 kB a file.
- **The rule for a model**: below 3.2 m over the floor under it, nothing stands more than 0.45 m out from a wall, a Block or a Platform's side, but what lies flat on the floor. A Fighter would walk through it. `Room.tuck` (`art/room_kit.py`) draws back what does, and `src/render/roomArt.test.ts` checks every surface.

- **A Rail is solid** to that rule: a table, a pew or a tomb is laid on one.
- **How often**, before castle Floors: about seven a Run (30 Runs of 9 Floors, plans only: castle 2.3, palace 1.8, cave 1.9, hell 1.0). A 26 m room fits fewer Halls than a 24 m or 20 m one whatever its `weight`, so gaol, alcazar and grotto are met most.
- **Build time**: no slower (38 Floors, 749 ms with the rooms, 775 without).

## Changing or adding one

1. Draw the room in the Map Editor's room mode and save it, or edit its file. Run `npm run room-check -- <name>`.
2. Write its function in `art/build_rooms.py` (shapes from `art/room_kit.py`), or change it. It reads the room's file, so a column follows its Block.
3. `<python> art/build_rooms.py <name>` writes the model and its lights. `.claude/skills/make_model_opus56/scripts/setup.sh <folder>` makes a python with Blender in it.
4. `npx vitest run --project fast src/render/roomArt.test.ts`.
5. Look at it: a Delver Floor in the Map Editor's 3D view, the Set Piece Gallery, or a Duel in the room (every drawn room is a Duel map with `?dev=1`).

A room edited by hand in the Map Editor and not rebuilt keeps its old model: its Blocks would no longer be where they are drawn. The Map Editor's room mode itself shows a room's plain Brushes, not its model.

`--save` also writes `art/rooms.blend`, a collection a room, to look at or export in Blender. The script is the source: the next build does not read the `.blend`.
