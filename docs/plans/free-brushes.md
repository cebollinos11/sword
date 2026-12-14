# Free Brushes: polygon, rotated and curved shapes for Delver Floors

Status: **agreed** (2026-12-10, the user's answers below). Stage 0 done (2026-12-10). Stage 1, 1b, 2, 3 and 4 done (2026-12-10). Stage 5 done (2026-12-10), Stage 6, 7 and 8 done (2026-12-14).

## Progress
Part A, the compiler and editor:
- [x] Stage 0: spike (the Simulation on free geometry) and the compiler's design
- [x] Stage 1: free Walls and Rails (polylines and arcs); Walk the AI round free-standing Walls left open (see its Result)
- [x] Stage 1b: the camera (collider from the drawn model, a lookup grid, several rays, the near Fighter faded)
- [x] Stage 2: polygon floors (Floor, Deck, Hazard, Hole), and free-standing Walls cut the floor
- [x] Stage 3: polygon Platforms and the faces along slanted edges
- [x] Stage 4: free Ramps (rotated and curved)

Part B, free features inside rectangular Halls (Level 1):
- [x] Stage 5: free Brushes in drawn rooms
- [x] Stage 6: angled cover and octagonal pillars
- [x] Stage 7: round and winding lava
- [x] Stage 8: curved Ramps and round daises in Halls (ring galleries and round pits left for later; see its Result)

Part C, free Hall shapes (Level 2):
- [ ] Stage 9: polygon Enclosures
- [ ] Stage 10: the Floor Map and minimap draw outlines
- [ ] Stage 11a: octagonal Halls from the planner
- [ ] Stage 11b: round Halls
- [ ] Stage 11c: irregular (cavern) Halls
- [ ] Stage 12: angled Passages

## Context
**The goal is better Delver Floors**: rooms that look like places rather than boxes, and fights shaped by the room: knocking enemies into lava, sneaking round cover, fighting on slopes and rings. The Delver is the game's main mode. Battle maps get free Brushes too, but nothing in this plan is done for them alone.

Every Delver Floor today is built from axis-aligned rectangles: each Hall and each Passage is a rectangular Enclosure (`src/sim/delver/source.ts`), every feature inside a Hall (lava, pillars, notches, steps, daises, galleries) is a rectangle, and every Ramp slopes north, east, south or west. The drawn rooms (`data/delver/rooms/`) are built from the same rectangles.

The Simulation does not need this. A Walk Surface is any planar, convex, non-vertical polygon (`checkSurface`, `src/tuning/arena.ts`), and a Wall is any segment. The hand-made Duel Arenas already have non-axis floors (`circle`, `summit`, `ship`, `chamber`). The limit lives in three places:
- **The Map Compiler is a raster.** `compileDraft` (`src/map/compile.ts`) paints each Brush's cells into one grid per level, merges each Brush's cells into rectangles for the Walk Surfaces, and finds Walls by comparing a cell's height with its neighbour's. Nothing in it can stand an edge that is not on a cell side.
- **The Map Editor draws, drags and resizes rectangles** (`session.ts`, `ui/topView.ts`). Its Wall and Rail tools already draw any segment.
- **The planner and judge** (`src/sim/delver/`) read a Brush's `rect` in about 144 places, and the Floor Map draws each Hall and Passage as a rect (`DelverMapRect`, `src/play/floorMap.ts`).

**Why Part B before Part C.** Drawn rooms are about 1.3 of a Floor's 20 or more Halls (463 kept over 360 Floors), so free Brushes in drawn rooms alone change about one room a Floor. The planner builds the rest. Part B gives the planner free features inside its rectangular Halls, which reaches most Halls while keeping the Hall's walls, doorways, Passages, Floor Map and judge rules as they are. Part C changes the Halls themselves, which touches all of those.

What is unproven in the Simulation:
- **No shipped map has a diagonal Wall.** `pushOutOfWalls` (`src/sim/ground.ts`) pushes a body out of each Wall once, in file order. That is enough at a 90° corner. At a sharp corner one pass may leave the body inside the first Wall.
- **The navmesh's build pairs every edge with every edge** (`buildNavMesh`, `src/sim/nav.ts`): O(E²). A round Hall of 24 pieces adds many edges, and a Floor's build must fit the fade (0.6 to 0.8 s mean, 2 s cap).
- **The Crowd walks on 2 m dots** (`delver.flowCell`). A diagonal path 2 m wide holds no connected row of dots: `walkCheck` would pass it while every Warband stops at its mouth.
- **The third-person camera** (`CameraCollider`, `src/render/cameraCollider.ts`) casts one ray from the pivot over the Fighter's shoulder to where the eye wants to be, against a mesh of the Arena's Walls (only those 1.5 m tall or more) and its Walk Surfaces (both sides, and a slab's underside 0.45 m under each). On a hit it pulls the eye in to 0.45 m short of the face, more at a glancing angle (up to 1.8 m). See "The camera" below.

## Decisions
- **No two Floor elements overlap seen from above, ever.** This is the 2026-11-14 decision, and it holds for free shapes too: no Hall over a Hall, no bridge over a Passage, no round Hall's outline crossing a Passage. Free shapes inside a Hall (a ring gallery, a spiral ramp, a bridge over lava) stay inside its outline, as galleries and Decks do now. The planner's no-overlap test becomes a polygon test (Stage 11a).
- **A free Brush is an existing Brush kind with a new shape, not a new kind.** A Floor, Deck, Hazard, Hole, Platform or Enclosure carries either `rect` (as now) or `outline`: a **convex** polygon (its corners in order, at least 3). A concave shape (an L, a cavern's bulge) is several Brushes edge to edge, which the planner and the scripts that write drawn rooms do without trouble; the compiler then needs no decomposition (the user's call, 2026-12-10). An Enclosure's outline is the exception in Stage 11c, decided there. A Wall or Rail may carry `via` (its corners between `a` and `b`: a polyline; Stage 1). A Ramp may be `rect` with `up` (as now), a **rotated Ramp** (4 corners plus its foot edge) or a **curved Ramp** (below). A Block stays `rect` only.
- **Curves are stored as corners, never as arcs.** The editor's tools, and the planner, work out the corners and save them. The compiler only sees corners, so its rule "no trig on coordinates" stands. **The planner may not use trig either**: every peer plans a Floor from the seed, so a round Hall's corners come from a fixed table of unit-circle corners (exact numbers, stored in the code), scaled by whole metres.
- **Free corners snap to 1/16 m** (`grid.vertexStep`, 0.0625). A circle on the 0.5 m grid is lumpy under about 8 m radius. 1/16 m is exact in binary, so corners stay exact numbers as the grid's are. **The step costs nothing at run time**: the Simulation never sees a grid, only corners, so a corner at 3.0625 costs what a corner at 3 does. Octagons need no fine step at all: cut corners of whole metres keep every corner on the metre grid.
- **The cost is the number of sides, so it is capped.** Every side is an edge in the navmesh's pairing, a Wall to push out of and a face to draw. The caps (Tuning, measured in Stage 0): a pillar 8 sides, a lava pit 12, a round Hall 16, a curved Ramp's slice at most every 22.5° (16 to a full turn), and a budget of free sides per Floor that the planner keeps under: about one 16-sided Hall with a 12-slice spiral (Stage 0: the navmesh's jump search on a spiral's slices is the cost) until Stage 4 makes that search cheaper. Octagons first (Stage 11a) are the cheap end: 8 sides, 4 of them the rect's.
- **The compiler is a hybrid, so old sources compile to the same bytes.** The raster stays as it is for rect Brushes. Free Brushes are compiled as vectors on top of it:
  1. The raster paints and merges the rect Brushes into rectangles as now. Each rectangle becomes a **piece**: a convex polygon at a level, owned by its Brush, with that Brush's place in the paint order.
  2. The free Brushes are applied in paint order. A free Brush at place k **cuts** every piece at its level owned by an earlier Brush, then adds its own convex pieces. A rect piece owned by a later Brush cuts it in turn.
  3. **A cut uses half-planes only, radially** (Stage 0). A convex piece minus a convex cutter is at most n convex pieces, one per cutter edge: the part outside that edge and between the rays from the cutter's middle through the edge's ends (`subtractRadial`). Neighbours share whole edges, so no piece is a thin wedge, as the plain fan (outside each edge and inside every edge before it) leaves round a many-sided cutter. Several Brushes of one feature (a curved Ramp's slices) cut once, by their hull. No polygon library is used, only `+ − × ÷` on doubles, so it is deterministic on every peer. Each new edge lies exactly on a cutter's line, so the navmesh's walk Links find them (its collinearity tolerance is 1 mm). **An edge a Link must cross is at least 0.7 m long** (2 × `fighter.radius`): the navmesh makes no walk Link across a shorter one.
  4. **Faces (Walls under raised edges) are found from the pieces**, not the cells, wherever a free Brush touches. A piece edge that no piece at its own level shares is a boundary. Along it, the piece beyond at another level decides: higher by more than a step stands a face owned by the higher Brush, a floor that continues under it (a Deck) stands nothing, and nothing beyond warns "open edge over nothing". The raster's faces stay along every cell side no free Brush touches.
  5. A source with no free Brush never enters steps 2 to 4. Every drawn room, every generated Floor and the ported Fort compile to the same bytes, and `DELVER_VERSION` moves only when a Stage puts free shapes on Floors.
- **Slivers are merged, not dropped.** Cutting can leave pieces a few centimetres wide. The compiler merges a sliver into a neighbour at its level wherever the union is convex, and warns of any piece under `levels.ts`'s trace step (0.25 m) across that it cannot merge.
- **The Simulation is unchanged.** Push-out holds at 90° and fails under it (Stage 0), so **two Walls that meet at under 90° (seen from where a body stands) are refused** by the compiler, and so are two that come within 0.7 m of each other at under 90°. No Delver shape needs one. Push-out and ADR 0006 stay as they are.
- **Every AI path is at least 2 m wide on the axes and 3 m on a diagonal.** A path at θ to the axes holds a joined row of 2 m dots from 2 m × (|sin θ| + |cos θ|): 2.45 m at 15°, 2.73 m at 30°, 2.83 m at 45° (Stage 0). A new check, **"Warbands reach every destination"** (the fields' dots are connected wherever `walkCheck` says the Floor is), runs in the editor, in Check room and in the judge.
- **Curved Ramps are triangle strips.** A slice of a ring rising between its two radial edges is not planar (its edges are horizontal at different heights and not parallel), so each slice is two triangles. `stairs` is set on each, as on a straight Ramp. Open sides get the step-high skirt and no rail, as the Delver's "Ramps have no side walls" asks.
- **Mirror mode and room frames take free Brushes as they are.** A half turn negates both coordinates and a room frame negates and swaps, so free corners stay exact.
- **The judge reads a free feature by its bounding rectangle in Part B**, which is the safe side of every keep-away rule (lava from the centre, from doorways, from markers and drop spots; pillars from walls). Part C replaces it with true outlines where the box is too coarse (a round Hall's box holds corners that are not floor).

## The camera
The camera must never show the inside of a solid or see through a Wall. Free shapes make that harder in five ways, and today's collider has one cost to fix first. Measured 2026-12-10 (Node, this container) on generated Floors:

| Floor | Walk Surfaces | Walls | Collider triangles | One ray |
|---|---|---|---|---|
| seed 1, Floor 1 | 114 | 218 | 776 | 33 µs |
| seed 5, Floor 5 | 147 | 370 | 1,192 | 37 µs |
| seed 9, Floor 9 | 232 | 555 | 1,750 | 53 µs |
| seed 3, Floor 9 | 310 | 719 | 2,344 | 72 µs |

A ray tests every triangle of the Floor (three.js has no lookup structure here), and a frame casts two (the pivot under a low ceiling, then the eye). That is about 0.15 ms a frame now, and it grows with the Floor.

What can go wrong, and the decision for each:
1. **Cost.** Round Halls, curved Ramps, octagonal pillars and round pits add triangles, and the fixes below cast more rays. **Decision:** bucket the collider's triangles into a 2D grid (as `ground.ts` buckets Walk Surfaces) and test only the cells the ray crosses, so a ray costs about the same on any Floor. Render-only: no hash change, and no new dependency.
2. **Low solids are invisible to it.** Walls under 1.5 m are left out so the camera looks over balustrades, but that also leaves out a Ramp's side (its skirt is steps of at most 0.35 m), a dais's 1 m face and a pit's step faces. A ray coming in low from the side can pass into the drawn wedge or dais. Spiral Ramps, round daises and stepped pits make this common. **Decision:** the collider is built from what is drawn (`mapModel`'s solids: Ramp wedges, Platform and dais faces, Wall boxes at their drawn thickness, slabs), not from the Simulation's Walls, for every Arena the Map Compiler made (every Delver Floor). Rails and Walls under 1.5 m stay see-through: they are drawn as rails, not solids. Duel Arenas with a `.glb` keep today's collider.
3. **One ray, a wide lens.** The ray is the view's centre. The near plane's corners can still enter a Wall the centre clears, more often along slanted and curved Walls. **Decision:** cast five rays (the centre and the near plane's four corners) and keep the shortest. The grid (1) pays for it.
4. **Popping along round Walls.** The pull-in depends on the angle of the face hit, and a 16-sided wall turns 22.5° at each corner, so a camera sliding along it jumps at each one. **Decision:** the eye moves in at once (it must never be behind a Wall) but moves back out eased, over about 0.2 s.
5. **Tight spaces.** A spiral Ramp round a pillar, a ring gallery and a cavern's narrows pull the eye in to the Fighter's body. Today nothing hides the Fighter, so the screen fills with its back or its inside. **Decision:** the near Fighter fades as the eye comes within about 1 m of the pivot, and is hidden under 0.5 m (render-only; the numbers in `camera.json`).
6. **The drawn Walls differ from the Simulation's.** An Enclosure's Walls are drawn outside its line and 0.6 m thick, and `MARGIN` is set for that. A polygon Enclosure's Walls must be drawn outside the outline with closed corners (mitred), or light and the next Hall show through each corner's gap (Stage 9).

**The camera check** (new, `src/mapEditor/cameraCheck.ts`, `npm run camera-check`, and a Checks folder entry in the Map Editor): along every leg of the AI walk, every 2 m, the camera is placed as play places it (`placeThirdPersonCamera` with the collider, 16 yaws and 3 pitches, the camera Tuning's distance) and tested against the drawn model: the eye or a near-plane corner inside a solid, or a solid between the eye and the Fighter, is a **clip**, listed with its place, yaw and a Map Editor link that frames it. Deterministic and headless (no WebGL: the model's solids are boxes and triangles), like the AI walk. Stage 0 runs a first version on today's Floors as the baseline, since some clips (Ramp wedges, dais faces) likely exist now.

## Glossary (proposed, for `CONTEXT.md` with the code that makes it true)
- **Free Brush**: a Brush shaped by an `outline` (a polygon), a `via` (a polyline) or a curved Ramp's slices, rather than by a `rect` on the grid. _Avoid_: custom brush, shape.
- **Outline**: a free Brush's corners in order, a convex polygon seen from above; in Part C, also a Hall's or Passage's. _Avoid_: polygon (for the data), points.
- **Piece**: a convex polygon at one level, owned by a Brush, as the compiler cuts and joins them before they become Walk Surfaces. _Avoid_: cell, chunk (a cell is the raster's).

## How it fits the existing code
- `src/map/source.ts`: `outline`, `via`, the rotated and curved Ramp forms, `grid.vertexStep`, and their parse rules (a convex polygon, corners on the vertex step, inside the field, no zero-length edge). `MAP_SOURCE_VERSION` stays 1: every new key is optional.
- `src/map/pieces.ts` (new, pure): the half-plane cut, sliver merging, and the boundary walk for faces. Outlines are convex, so there is no decomposition.
- `src/map/compile.ts`: after `paint` and `walkSurfaces`, if any Brush is free, hand the rectangles to `pieces.ts` and rebuild the Walk Surfaces and the faces where free Brushes touch.
- `src/render/mapModel.ts`: already draws any Walk Surface polygon and any Wall line. It gains Platform sides and Deck slab edges along slanted lines, and a curved Ramp's wedge.
- `src/mapEditor/`: corner editing, rotate, and the Polygon, Circle, Arc Wall and Curved Ramp tools (`session.ts`, `ui/topView.ts`); the Warbands-reach, sharp-corner and sliver checks (`checks.ts`).
- `src/sim/delver/geometry.ts` (Part B): one table of unit-circle corners (8, 12, 16 and 24 sides) and helpers that scale and place them on the vertex step. Used by every planner step that draws a curve.
- `src/sim/delver/planner/*` and `judge.ts` (Part B): each new feature is an option in an existing picker (lava, pillars, verticality), with its own weight in `data/delver.json`, so a weight of 0 gives the old Floors. **Free shapes grow with depth** (the user's call, 2026-12-10), as lava does: each weight is per tier (`[t1, t2, t3]`), so the first tier stays mostly square and the third is the most free.
- Part C: `planner/shapes.ts` and `grow.ts` (Hall outlines), `passages.ts` (angled Passages), `judge.ts` (outline tests), `play/floorMap.ts` and `render/minimap.ts` (drawing outlines), `reveal.ts` (unchanged: one bit per Hall and Passage).

## Working rules for every Stage
- **Deterministic and pure where it feeds the Simulation.** No trig in the compiler or the planner, no `Math.random`, every tie broken by Brush order then corner order.
- **Byte-identity until a Stage says otherwise.** Every existing source (every drawn room, the Delver golden Floors, `docs/plans/map-editor/fortport.source.json`) compiles to the same bytes at the end of Stages 0 to 5. From Stage 6 on, a Stage that puts free shapes on Floors bumps `DELVER_VERSION` and re-pins the golden tables, as Delver Stages do.
- **Check with the AI, not by playing** (`CLAUDE.md`): the Map Editor, Walk the AI, Check room, and `npm run ai-walk -- --seeds 1-20 --floors 1,5,9` with the Stage's feature forced (`--piece`) where it has one; then the 500-Floor soak.
- **Check the camera the same way.** From Stage 1b on, every Stage's Done includes `npm run camera-check` on the same seeds and Floors with no clip that the Stage adds (and none at all once Stage 1b has fixed the baseline).
- **Gates.** `npm run typecheck` and `npm test` clean at the end of every Stage, plus `npm run test:slow` from Stage 5 on.
- **Style.** Match the repo's comment style (domain words from `CONTEXT.md`).

## How to run each Stage
As `delver.md`: one fresh chat per Stage. A Stage starts by writing its `#### Design` (with the user's answers of that day) and ends with its `### Result`. `/code-review` at `high` before the commit, then tick it under Progress, push, and stop for a playtest. Opus for Stages 0, 2, 3, 4, 9, 11a and 11c (geometry); Sonnet for the others.

## Part A: the compiler and editor

### Stage 0: spike and the compiler's design
Measure what the Simulation does with free geometry before building on it. Nothing ships.
- **Sharp corners.** Hand-written Arenas with two Walls meeting at 90°, 60°, 45° and 30°. Fighters run into the corner at walk and sprint, and are thrown into it by a Kick's push and a Knockdown's Slide. Soldiers run into it on a layered map. Record whether any body ends up on the far side. Decide between the "no corner under 90°" rule and a push-out change.
- **Navmesh budget.** Build the navmesh for a generated Floor with a 24-sided round Hall and a 32-slice curved Ramp added. Compare with the Delver's build budget. If the O(E²) pairing is the cost, bucket edges by line (the Links come out the same, so no hash change).
- **Fields on diagonals.** Diagonal paths at 2, 2.5, 3 and 4 m wide, at 45° and at 30°. Find where the dots stay connected. That sets the diagonal path width.
- **The cut.** Prototype `pieces.ts`: a round lava pool cut into a rect Hall floor, and a 12-sided Hall with a rect Passage's doorway. Count pieces and slivers. Check `navProbe` and `walkCheck`.
- **The camera baseline.** A first `cameraCheck.ts` (single ray, today's collider) on seeds 1 to 20, Floors 1, 5 and 9: how many clips there are now and where (Ramp sides, daises, pits, doorways). The ray's cost on a Floor with a round Hall and a spiral Ramp added.
- **Done**: a `### Result` with the corner verdict, the measured costs (navmesh and camera), the diagonal width, the piece counts and the camera baseline.

#### Design
Measure tests, skipped in the normal suite (`MEASURE_FREE=1 npx vitest run <file> --silent=false`), as `jumpReach.measure.test.ts` is, so the numbers can be taken again:
- `src/sim/freeCorners.measure.test.ts`: two Walls meeting at 90°, 75°, 60°, 45°, 30° and 15° on open floor, in both file orders, approached head on and at four slants. Fighters walk, run (Sheathed), slide (a Knockdown's Slide, and two harder ones), are Kicked into a Knockdown, and crowd in six at a time. Each cell is the least distance any body's centre came to a Wall's line.
- `src/map/pieces.ts`: the prototype of the cut (half-planes only), sliver joining and a convex hull. Nothing calls it yet. `pieces.test.ts` covers it.
- `src/map/freeShapes.testdata.ts`: regular polygons on the vertex step (made with trig, which is fine for test data), and a round Hall with a spiral Ramp round a pillar, built with `pieces.ts`.
- `src/map/freeBrushes.measure.test.ts`: lava pools cut into Hall floors, a 12-sided Hall with a rect Passage, round Halls alone (walkCheck and the navmesh probe on each), the navmesh build with round Halls added to generated Floors, and the Crowd's fields along straight paths at 0°, 15°, 30° and 45°.
- `src/render/cameraBaseline.measure.test.ts`: the first camera check (see "The camera"), and one ray's cost with round Halls added.

Times are this container's (Node). The delver plan reads its times as about 3× slower on a laptop.

### Result
Done 2026-12-10. Nothing in the game changed.

**Sharp corners: the compiler rule, no push-out change.** The least distance (m) a Fighter's centre came to a Wall's line (`fighter.radius` 0.35; negative: through it), worst over both file orders and the approaches that start a radius clear of both Walls (n/a: none does, the corner being too narrow):

| Corner | Walk | Run | Knockdown Slide (1.5 m / 24 Ticks) | Slide 3 m / 12 | Slide 6 m / 12 | Kicked down | 6 walking | 6 running |
|---|---|---|---|---|---|---|---|---|
| 90° | 0.350 | 0.350 | 0.350 | 0.350 | 0.350 | 0.350 | 0.350 | 0.350 |
| 75° | 0.341 | 0.328 | 0.336 | 0.309 | 0.301 | 0.340 | 0.341 | 0.329 |
| 60° | 0.329 | 0.299 | 0.315 | 0.261 | 0.235 | 0.323 | 0.329 | 0.304 |
| 45° | 0.311 | 0.255 | 0.282 | 0.188 | 0.152 | 0.293 | 0.312 | 0.282 |
| 30° | 0.280 | 0.179 | 0.219 | 0.077 | **−0.490** | 0.232 | 0.290 | 0.240 |
| 15° | 0.195 | **−0.350** | n/a | **−0.483** | **−0.540** | n/a | n/a | n/a |

- At 90° one pass of `pushOutOfWalls` holds exactly. Under 90° a body sinks into the Wall (its capsule overlaps the Wall: up to 0.12 m at 60° and 0.2 m at 45°, which shows). At 30° a hard Slide goes through, and at 15° a run does.
- **Decision: two Walls that meet at under 90° (seen from the side a body stands on) are refused**, as planned. The Simulation and ADR 0006 stay as they are. No Delver shape needs a sharp corner: an octagon's corners are 135°, a 16-sided Hall's 157.5°, and a pillar's corners seen from the room are over 180°. Stage 1 should also refuse two Walls that come within a body's width (0.7 m) of each other at under 90° without touching, since a body wedges there just the same.
- **Soldiers never cross a Wall, at any angle.** On a Floor (a map of several levels) each Soldier's step goes through `walkTo`, which refuses any step whose line crosses a Wall (`levels.ts`, `walled`), and slides along x or z. A Soldier's centre can stand on a Wall's line, as it can now. (On a map of one level the Crowd only keeps out of `blocks`, but every Floor is layered: 150 of 150 of the soak's (seed, Floor) pairs.)

**The cut: radial, and a group cut by its hull.** A pool or a set of cutters taken out of the raster's floor rectangles, then the pieces joined wherever two share a whole edge and their union is convex (`joinAll`):

| Case | Fan cut: pieces, joined, thinnest | Radial cut: pieces, joined, thinnest | walkCheck and navmesh probe |
|---|---|---|---|
| 8-sided pool r 4 in one floor rect | 8, 8, 1.5 m | 8, 8, 5.8 m | ok |
| 12-sided pool r 4 in one floor rect | 12, 12, 0.65 m | 12, 12, 4.9 m | ok |
| 12-sided pool, floor in 3 strips | 22, 12, 0.65 m | 20, 12, 4.9 m | ok |
| 12-sided pool on the cross of 4 rects | 23, 13, 0.65 m | 16, 12, 5.1 m | ok |
| 12-sided pool 1/16 m off a strip's edge | 19, 14, 0.43 m | 15, 13, 0.63 m | ok |
| 16-sided pool r 5, floor in 3 strips | 29, 17, 0.40 m | 24, 16, 3.8 m | ok |
| 12-sided Hall with a 3 m rect Passage at a doorway | no cut: 4 pieces | | ok |

| Round Hall (radius 12), spiral Ramp round a pillar (radius 3 to 6) | Floor pieces cut | joined | slivers | Walk Surfaces | Walls | Checks |
|---|---|---|---|---|---|---|
| 16 sides, 12 slices over 270°, fan | 63 | 29 | 0 | 55 | 43 | ok |
| same, radial per cutter | 39 | 17 | 1 | 43 | 43 | ok |
| same, the hull of Ramp and pillar cut once, radially | 15 | 14 | 0 | 40 | 43 | ok |
| 24 sides, 32 slices over 315°, fan | 227 | 62 | 13 | 128 | 91 | **fails**: walkCheck, and 27 floor pieces the navmesh never reaches |
| same, radial per cutter | 94 | 38 | 1 | 104 | 91 | ok |
| same, hull | 35 | 34 | 0 | 100 | 91 | ok |

- **The plan's cut (step 3 of the compiler decision) makes a fan**: the piece outside each cutter edge and inside every edge before it. Round a many-sided cutter, the fan's pieces are long thin wedges whose shared edges are often under 0.7 m. **The navmesh makes no walk Link across a shared edge under 2 × `fighter.radius`** (`buildNavMesh`), so the AI cannot cross floor the Soldiers can.
- **Decision: the cut is radial** (`subtractRadial`): one piece per cutter edge, the part outside that edge between the rays from the cutter's middle through the edge's ends. Still three half-planes per piece, so still `+ − × ÷` only. Neighbours share the whole ray between them, and the thinnest piece goes from 0.4 to 0.65 m (fan) to 0.6 to 5.8 m.
- **Decision: a feature made of several Brushes (a Ramp's slices and its pillar) cuts the floor once, by their hull, radially**, and the floor inside the hull that none of them covers is put back as pieces. It leaves the fewest pieces (15 against 63). How the compiler knows a group (a curved Ramp is one Brush, so its slices are one group; a pillar beside it is not) is Stage 2's and Stage 4's Design.
- **Every edge a Link must cross is at least 0.7 m long.** A 32-slice Ramp's inner side at radius 3 is 0.51 m a slice, so no Link crosses it: a curved Ramp is left by its foot and its head, never by its curved sides, unless the slices there are long enough. The slice cap (22.5°) gives 1.17 m at radius 3.
- Slivers (a piece under 0.25 m across): one left after joining in each radial-per-cutter case, none with the hull and none in any pool. Stage 2 keeps the warning for those it cannot join.

**Navmesh: the jump search is the cost, not the pairing.** `navMesh` (ms, median of 3) of generated Floors, then with round Halls added beside the Floor (each cell: with jump Links, then without):

| Floor | Walk Surfaces / edges / Walls | as built | + 16-sided Hall, 12-slice Ramp | + 24-sided Hall, 32-slice Ramp | + four 24/32 Halls |
|---|---|---|---|---|---|
| seed 1, Floor 1 | 114 / 456 / 218 | 180, 28 | 344, 31 | 508, 45 | 1,700, 134 |
| seed 5, Floor 5 | 147 / 588 / 370 | 150, 28 | 389, 45 | 508, 61 | 2,029, 254 |
| seed 9, Floor 9 | 232 / 928 / 555 | 191, 73 | 419, 69 | 550, 82 | 2,069, 244 |
| seed 3, Floor 9 | 310 / 1,240 / 719 | 462 to 780, 66 | 673, 90 | 1,030, 141 | 2,665, 397 |

- The O(E²) pairing of walk Links is 30 to 140 ms on a Floor as built and stays under 0.4 s with four big round Halls: **edge bucketing is not needed yet**.
- The jump Link search is 60 to 90 % of a Floor's build, and a round Hall's own cost is nearly all jump Links on and off its spiral's slices. Alone, a 16-sided Hall with a 12-slice spiral builds in 181 ms with 92 jump Links, 4 ms without jumps and 3 ms without the Ramp (24/32: 285 ms, 124 jump Links, 8 ms, 6 ms).
- The navmesh is built in `warmArena` at the start of the Floor before, in one go, so its cost is a hitch in one frame. Seed 3 Floor 9 is already 0.46 to 0.78 s here (1.4 to 2.3 s on a laptop).
- **Decision: a Floor's budget of free sides is about one 16-sided Hall with a 12-slice spiral** (about 40 Walk Surfaces and 160 edges), until the jump search is cheaper. Stage 4 (curved Ramps) looks at the jump search on Ramp slices: a shortcut onto a slice of a Ramp that walking already climbs saves little, so the slices could be one target, or none. Measure it against the 2 s cap there.

**Diagonal paths: 3 m, as planned.** A straight path 30 m long, Walls along both sides, on a map of two levels, at 32 offsets against the 2 m grid. How many offsets join its far dot to its near dot:

| Width | 0° | 15° | 30° | 45° |
|---|---|---|---|---|
| 2 m | 32 | 0 | 0 | 15 |
| 2.4 m | 32 | 21 | 0 | 23 |
| 2.5 m | 32 | 32 | 0 | 25 |
| 2.6 m | 32 | 32 | 9 | 27 |
| 2.7 m | 32 | 32 | 23 | 29 |
| 2.75 m | 32 | 32 | 32 | 29 |
| 2.8 m | 32 | 32 | 32 | 29 |
| 2.83 m | 32 | 32 | 32 | 32 |

- walkCheck passes on every one of them: it is the Crowd's fields that break, as feared. The fields join two dots only by a straight step, and a diagonal step only where both its straight parts go, so a path needs a staircase of dots: about 2 m × (|sin θ| + |cos θ|) wide. That is 2.45 m at 15°, 2.73 m at 30°, 2.83 m at 45°.
- **Decision: every AI path off the axes is at least 3 m wide**, as planned. The "Warbands reach every destination" check stays: it is what catches a path narrowed by a feature.

**The camera.** One ray of today's `CameraCollider` (it tests every triangle):

| Floor | as built | + one 24-sided Hall, 32-slice Ramp | + four |
|---|---|---|---|
| seed 1, Floor 1 | 28 µs (776 triangles) | 43 µs (1,328) | 92 µs (2,984) |
| seed 3, Floor 9 | 95 µs (2,344) | 95 µs (2,896) | 163 µs (4,552) |

About 30 ns a triangle, as the plan's table found. A round Hall with a spiral adds about 550 triangles. Stage 1b's grid is the fix, as planned.

**The camera baseline** (`cameraBaseline.measure.test.ts`, a first version of the camera check). Seeds 1 to 20, Floors 1, 5 and 9: 24,237 places every 2 m along the AI probe's routes from the start to every target (one per metre square), 16 yaws × 3 pitches (−0.6, 0, 0.9) each, 1,163,376 views. A view clips when a face of the drawn model (`mapModel`, no seam shade) stands between the pivot over the shoulder and the eye or one of the near plane's corners.
- **3.06 % of views clip (35,588), at 27.7 % of places.** 287 of them by the eye only, **5,073 by a near-plane corner only**: the five rays of Stage 1b are needed.
- What they hit: a Hall's or Passage's wall or another face 40 %, a floor, Deck or roof slab 31 %, a Platform (a dais or rim) 18 %, a Ramp 10 %, Blocks and Rails under 0.5 %. Platforms and Ramps are the low solids the collider leaves out (decision 2).
- How far past the first face crossed the eye (or corner) stands: over 0.3 m in 72 %, over 1 m in 17 %. Two kinds stand out in the examples it prints:
  - Looking down (pitch −0.6) beside a 3 m wall, the eye rises just over the wall's top, and the wall's drawn box (0.6 m thick, outside the line the collider knows) cuts the line to the shoulder. Seed 1 Floor 1 at (−3.5, 14, −15.8); seed 2 Floor 1 at (28.5, 12, 45.1).
  - At a doorway's jamb, side on, the eye ends up to 1 m beyond a Hall's wall: seed 1 Floor 5 at (−76.4, −8, 25.4), yaw 90°. Stage 1b starts there.
- The check takes about 6 s a Floor here with its own 2 m triangle grid (`TriGrid`), which is also the shape of Stage 1b's collider grid.

**What Stage 1 and 2 take from this.** Stage 1: the sharp-corner rule (and the near-miss case). Stage 2: the radial cut, the hull of a group, and the 0.7 m shortest Link edge as a check. Stage 4: the jump search on curved Ramps. Stage 1b: the baseline above to explain or fix.

### Stage 1: free Walls and Rails
- `via` on Wall and Rail: a polyline, one segment per leg (`WALL_<brush>_<n>`).
- Editor: polyline drawing, the Arc Wall tool (centre, radius, two angles, segments), corner handles, rotate.
- The sharp-corner rule (or the push-out change) from Stage 0.
- Render: Wall boxes along slanted lines, closed at the polyline's corners.
- **Done**: a test map with an angled wall and a round wall around open floor passes the checks and Walk the AI.

#### Design
- **`via`, not `path`.** A Wall or Rail keeps `a` and `b`, its ends, and may carry `via`: the corners between them, in order (`a → via… → b`). A plain segment is written exactly as now, and every reader of a segment's ends keeps them; whatever reads its shape (its bounds, its distance from a point, its half turn, a room's shift) reads `segmentCorners(b)`. Absent `via`, the Wall compiles to `WALL_<brush>` as now; with it, one Wall a leg, `WALL_<brush>_<n>` (n from 0), so old sources compile to the same bytes. No two corners in a row are the same point.
- **The vertex step is a constant**, `VERTEX_STEP` (1/16 m) in `source.ts`, not a source setting: nothing needs another. A Wall's and a Rail's corners (all of them, `a` and `b` included) lie on it, which every corner on the grid's step already does. Rect Brushes keep the grid's step. The editor still snaps a drawn corner to the grid; only the Arc and turn tools make finer corners.
- **The sharp-corner rule** (`sharpCorners`, `compile.ts`): after the walk check's draft is built, every pair of compiled Walls (Blocks' sides included) whose heights overlap, at least one of them off the axes, is looked at. Two that touch (an end on the other, or two ends together) at under 90°, or that come within 2 × `fighter.radius` of each other at under 90° (their lines not parallel), are refused (`MapCompileError`, naming both Brushes) when a body can stand in the wedge: a probe point 0.25 m in from where they meet (along the bisector), or halfway across the gap, lies over a Walk Surface whose height both Walls overlap (`wallOverlaps`, as push-out reads it). A wedge filled by a Platform or Block (no floor there at that height) passes. Axis-aligned pairs never meet at under 90°, so no source without a slanted Wall is looked at, and no existing source is refused.
- **Render**: a polyline's legs are drawn as boxes on their lines, each lengthened at an inner corner by the mitre's reach, `thick/2 × tan(turn/2)`, so the outer corner closes (render-only; the overlap inside is hidden in the box).
- **Editor**:
  - Corner handles: a segment's handles are `a`, `b` and `c<k>` (the k-th of `via`); each drags as an end does.
  - **Extend**: with the Wall or Rail tool, a drag that starts on an end of the selected Wall or Rail of that kind adds a leg there (`extendSegment`). The right-click menu on a segment adds a corner where it was clicked (`addCorner`), and takes away the corner under the click (`removeCorner`).
  - **Arc tool** (`C`): press at the centre, drag to where the arc starts, let go: an arc Wall (or Rail, as the Arc tool folder sets) from that point clockwise as the top view draws it through the sweep set there (default 90°; negative anticlockwise), in the sides set there (default 4; at most 16 to a full turn, the round Hall's cap, `arcSidesCap`). The editor's session may use no trig (a test holds `src/map/` and `src/mapEditor/` to it), so the corners are worked out in the UI (`ui/arc.ts`, `arcCorners`) and laid by `addPolyline`, which snaps them to the vertex step.
  - **Turn**: the quarter turn stays (Q); a segment also turns by 15°, 30° or 45° either way (right-click, `turnSegment`), about its bounds' middle, its corners snapped to the vertex step. Whole 15° steps only, from an exact table of square roots (no trig).
  - The panel shows a segment's ends as now (a polyline's middle corners are edited by their handles).
- **Drawn rooms**: `via` is refused there until Stage 5 (the room parser's even-metre rule).
- **Test map**: `src/mapEditor/freeWalls.testdata.ts`, the blank field with an angled Wall (a V opening at about 120°), a round Wall of 13 sides over 300° round open floor, a Rail zigzag and a slanted plain Wall; `freeWalls.test.ts` runs the checks, the navmesh probe and Walk the AI on it (fast suite, about a second).

### Result
Done 2026-12-10, except Walk the AI on the test map (below). Every existing source compiles to the same bytes (no `via`, no slanted Wall: the new code is not entered).
- `via` on Wall and Rail, `VERTEX_STEP`, `segmentCorners`, `segmentBounds`, `reversedSegment`, `withCorners` (`source.ts`); one Wall a leg (`WALL_<brush>_<n>`); the half turn, the mirror checks, a room's shift and frames, the judge's and the room parser's bounds read every corner. A drawn room refuses `via` until Stage 5.
- **The sharp-corner rule** (`sharpCorners`, `compile.ts`) as designed: refused at 45° and 60° (an L, a T), passed at 90° slanted, 135°, between Walls at different heights, and in a wedge a Block fills; two Walls 0.5 m apart at 45° refused, 1 m apart passed.
- Render: polyline legs mitred at each corner (`mitred`, `mapModel.ts`).
- Editor: corner handles, extend from an end, add and remove a corner, the Arc tool and its folder, turn by 15° steps; checked in the browser (draw, extend, arc, the right-click menu). The panel's tool list now holds every tool: it had only the Brush kinds, so choosing Lava (K) fell back to Select.
- **Walk the AI fails on the test map, and on any Wall standing inside a floor.** The navmesh knows a Wall only where it stands across a Walk Surface's edge (its portals); a Wall standing inside one big floor is not in it, so a Fighter walks straight into it and is stuck. This is not new: a plain Wall on the axes across the blank field (as `navProbe.test.ts`'s `walled` map) gets the walk stuck at it the same way. The navmesh probe passes (it does not see the Wall either). `freeWalls.test.ts` holds it as an expected failure (`it.fails`). Delver Floors stand every Wall on a floor's edge, so they never met it. **To decide**: free-standing Walls cut the floor they stand on along their line (Stage 2's vector pass, `pieces.ts`: each leg's line splits the pieces it crosses, so it lies on Walk Surface edges and the navmesh's portal probe sees it), or the navmesh learns Walls inside a surface (a Simulation change). The first is the plan's own machinery and keeps "the Simulation is unchanged". **Decided (the user, 2026-12-10): the floor cut, folded into Stage 2.**

### Stage 1b: the camera
Before any free floor or Ramp, so every later Stage is checked against the camera it will ship with.
- The collider built from `mapModel`'s drawn solids for compiled Arenas (decision 2), bucketed in a 2D grid (1), five rays (3), eased letting out (4), and the near Fighter faded (5).
- `npm run camera-check` and the Map Editor's camera check, as above.
- **Done**: the Stage 0 baseline's clips are fixed or explained (a clip the game accepts is listed as a note, not a warning); a ray costs no more on seed 3, Floor 9 than on seed 1, Floor 1; a frame's camera costs under 0.2 ms with five rays.

#### Design
- **The collider holds triangles, bucketed** (`CameraCollider`, `cameraCollider.ts`): one flat array of triangles and a 2D grid of 2 m cells over x and z (each cell lists the triangles whose bounds touch it). A segment tests only the triangles in the cells its bounds cover, each once (a stamp per triangle, no Set), by Möller–Trumbore on doubles, both sides. three.js's `Raycaster` and the Mesh go. Built two ways:
  - **From the drawn solids** (`cameraSolids`, `mapModel.ts`), for every Arena drawn from `mapModel` in the game: Delver Floors and Duel rooms (`floorModelOf`, `roomModelOf`, `stage.ts`). `mapModel` lays, beside its meshes, the triangles the camera stops at: every floor polygon as drawn and the slabs (a Deck's, a roof's), the banks, every Wall box at its drawn thickness and place (an Enclosure's outside its line, polyline legs mitred, over lava down to it) **except** Rails, a Ramp's rail and a Wall Brush under 1.5 m (see-through, as now), every Block, and a Ramp's wedge: its two sides up to the slope, its head and foot ends, and its slope as a plane in place of the stairs (the treads stand up to a riser, 0.25 m, over the slope, so a feet-up ray from 0.3 m over the slope never starts inside one). Not the props, the clutter, the sconces, the seam shade or the ground beyond the field. Kept off `userData` (it would be written into a `.glb`): a `WeakMap` from the model's root, read with `cameraSolidsOf(model)`.
  - **From the Arena's geometry** (as now: Walls 1.5 m and taller, Walk Surfaces both sides, a slab's underside), for every other Arena: the hand-made Duel Arenas, kits and greyboxes, and Map Editor maps drawn from a `.glb` (a saved map, or a play-test's draft), whose solids are not in the file.
- **Margin.** The drawn solids hold a Wall's true faces, so the eye stops `DRAWN_MARGIN` (0.2 m) short of what it hits (from the Arena's geometry, still 0.45 m: its Walls are lines inside drawn boxes). Both scaled by the hit's angle as now.
- **Five rays** (`pullEye`): the eye's ray from the pivot, and one to each corner of the near plane round where the eye would be (the camera's `near`, `fov` and `aspect`, looking where `placeThirdPersonCamera` will look). Each gives how far along its own ray it may go; the eye goes the least share of the way. The pivot's own pull (feet to shoulder, under a low ceiling) and the shot and orbit cameras keep one ray.
- **Eased letting out.** The collider keeps the share of the way the eye stood at last frame and when. The eye goes in at once; out, it gains at most the whole way in `EASE_OUT` (0.2 s). Nearer the pivot along a clear ray is always clear, so easing never shows a clip. A gap over 0.5 s (a new Floor, a pause) starts afresh. The clock is the collider's (`performance.now`, render-only); the camera check turns easing off.
- **The near Fighter fades** (`Renderer`): the local player's Fighter (not in first person) is dithered (`setDitherFade`, as a slot fading out is) by the camera's distance from its shoulder (its feet plus `lookHeight`): whole from `camera.fadeNear` (1 m) out, hidden from `camera.hideNear` (0.5 m) in, between them in proportion. Two new keys in `data/camera.json` (presentation only, not hashed).
- **The camera check** (`src/render/cameraCheck.ts`: it builds the drawn model, so it is three.js code, which `src/mapEditor/`'s pure part may not import): as Stage 0's baseline, over the AI probe's routes from the start to every target (one place every 2 m, one per metre square), 16 yaws × 3 pitches, the camera placed by `placeThirdPersonCamera` with the game's collider for that map (the drawn solids), easing off. The solids it tests are the collider's (with the stairs as drawn: see the Result): what a player sees, less what is see-through by design (Rails, low Walls) and what is not a solid (props, clutter). A view clips when a solid of the drawn model stands between the pivot and the eye or a near-plane corner. Reported grouped by place (a place is listed once, with how many of its views clip, the worst one's yaw and pitch, and what it hits). Severity: a clip deeper than 0.1 m past the face is a warning; shallower, a note. Run by:
  - `npm run camera-check -- [--seeds 1-20] [--floors 1,5,9]` (`tools/camera-check/camera-check.mjs`, as `ai-walk`), printing a summary and the worst places with Map Editor links; exits 1 on a warning.
  - The Map Editor's Checks folder, **Check the camera**, on the map open (its targets as Walk the AI's), its clips listed under the view, each framing its place.
- **Tests**: `cameraCollider.test.ts` keeps today's cases and adds the grid (a hit in a far cell, a triangle in many cells), the five rays (a jamb the centre clears and a corner does not), easing (in at once, out over 0.2 s, afresh after a gap), and the drawn solids (a dais's 1 m face stops it; a Rail does not). `cameraCheck.test.ts`: a small map with a known clip and none once fixed; one generated Floor's check runs in the fast suite.

### Result
Done 2026-12-10. Render-only: no hash, no source and no Floor changed.
- **The collider** (`cameraCollider.ts`) holds triangles in a 2 m grid and tests a segment by Möller–Trumbore on the cells its bounds cover; three.js's `Raycaster` is gone. For a Delver Floor and a Duel room it is built from `mapModel`'s drawn solids (`cameraSolidsOf`, `stage.ts` `colliderOf`); every other Arena keeps the geometry proxy (and its 0.45 m margin). **Changed from the Design:** the collider takes a Ramp's stairs as drawn, not its slope as a plane: a tread stands at most a riser (0.25 m) over the slope, under the pivot's pull from 0.3 m, and the slope left the treads and the stairs' sides poking through the eye (most of the first run's clips). The least share of the way the eye keeps is 1 % (was 5 %): pressed to a face, it now stands at the pivot, where the fade hides the Fighter.
- **Five rays** (`pullEye`): the centre and the near plane's corners, each tried from where the eye will stand and turned as the camera will look from there, once more after the first pull.
- **Eased letting out** (`EASE_OUT` 0.2 s, afresh after 0.5 s) and **the near Fighter's fade** (`fadeNear` 1 m, `hideNear` 0.5 m in `data/camera.json`; `Renderer.nearFade`), as designed. Not seen in play yet: the playtest's.
- **The camera check** in `src/render/cameraCheck.ts` (it builds the drawn model: three.js, which the Map Editor's pure part may not import), `npm run camera-check` (`cameraCheckCli.ts`) and the Map Editor's **Check the camera** (its clips listed with the AI's, each framing its place; checked in the browser). A place where no body could stand (within 0.9 × `fighter.radius` of a Wall it would bump: a route's corners lie on the Walls' lines) is not checked.

**The baseline, again** (seeds 1 to 20, Floors 1, 5 and 9; 24,192 places, 1,161,216 views):

| | Clipped views | Places | Deeper than 0.1 m |
|---|---|---|---|
| Stage 0 (one ray, the Simulation's tall Walls and Walk Surfaces) | 35,588 (3.06 %) | 27.7 % | most (72 % over 0.3 m) |
| Stage 1b | 130 (0.011 %) | 16 (0.07 %) | none (the deepest 0.07 m) |

The 130 left are notes, not warnings: at each the pivot itself stands within centimetres of a drawn face (the end of a jamb's Wall box, or a Platform's face drawn 0.15 m proud of its line, where the Fighter's own body overlaps the drawn box). The eye is pulled to the pivot (the Fighter is hidden) and a near-plane corner touches the face by up to 7 cm. By what: Platform 48 views, a Hall's or Passage's wall 42, Ramp 40.

**The cost** (`cameraCost.measure.test.ts`; Node, this container):

| Floor | Triangles | One ray | A frame (pivot + five rays) | The proxy with four 24/32 round Halls: one ray |
|---|---|---|---|---|
| seed 1, Floor 1 | 2,508 | 0.6 µs | 3.6 µs | 0.4 µs |
| seed 5, Floor 5 | 4,688 | 0.9 µs | 5.0 µs | 0.7 µs |
| seed 9, Floor 9 | 8,926 | 0.9 µs | 5.7 µs | 0.6 µs |
| seed 3, Floor 9 | 10,890 | 1.3 µs | 4.8 µs | 0.8 µs |

One ray was 28 to 95 µs (Stage 0). The drawn solids are 3 to 5 times the proxy's triangles, and a ray still costs about the same on any Floor; a frame is about 5 µs against the 0.2 ms budget. The check takes about 0.5 s a Floor (Stage 0's: 6 s), 1 minute for the 60.

**For later Stages**: `npm run camera-check` with no warning is part of every Done. A Map Editor map saved as a `.glb` still gets the proxy in the game (its solids are not in the file) while Check the camera tests the drawn collider; no Delver Floor is drawn that way.

### Stage 2: polygon floors
- `outline` on Floor, Deck, Hazard and Hole (convex). `pieces.ts`: the cut, slivers. The vector pass for these four kinds.
- Editor: the Polygon tool (refuses a concave outline), the Octagon and Circle tools (sides capped) and rotate (a rect Brush becomes an outline). Corner editing.
- Checks: slivers and Warbands-reach.
- **Free-standing Walls cut the floor they stand on** (the user's call, 2026-12-10, from Stage 1's Result): each leg of a Wall or Rail that stands inside a Walk Surface splits the pieces it crosses along its line, so it lies on Walk Surface edges and the navmesh's portal probe sees it. A Wall on the axes inside a rect floor is cut too (the raster's rectangles become pieces there), so this pass is entered for any source with one: decide in the Design whether that may change old sources' bytes (Battle maps with free-standing Walls) or is kept to slanted and polyline Walls until a `DELVER_VERSION` bump. `freeWalls.test.ts`'s expected failure then passes.
- **Done**: Walk the AI goes round every Wall of Stage 1's test map; an octagonal and a 12-sided lava pool (a Hole plus its Hazard, as a room's rect pool is), a diagonal Deck, and an L of two convex floors. Byte-identity holds.

#### Design
- **`outline` beside `rect`.** A Floor, Deck, Hazard or Hole may carry `outline`: 3 to 24 corners (`OUTLINE_CAP`, the unit-circle table's largest), each on `VERTEX_STEP` and inside the field, strictly convex (every corner turns the same way, so no three in a line), stored anticlockwise as `pieces.ts` winds (the parser turns a clockwise one round). The file holds `outline` and no `rect`; the parser fills `rect` with the outline's bounds, so every reader of a Brush's `rect` (picking, the judge, the room checks) reads its bounding rectangle, as "The judge reads a free feature by its bounding rectangle" decides, and nothing outside the compiler, the editor and the half turn needs to know. `withOutline(b, corners)` sets both; `isFree(b)` says whether a Brush has an outline. A drawn room refuses `outline` until Stage 5 (as `via`).
- **Refused in Stage 2**: a free Hole over a Platform's top (a rect Hole there brings the ground back under it: Stage 3's), and a free Brush laying floor in a Ramp's way (`checkRampsClear`'s rule, on polygons).
- **When the vector pass runs.** Only when a Brush has an outline or a Wall or Rail is free (a slanted leg, or `via`). A source with neither compiles exactly as now: so do every drawn room, every Floor and the Fort port, and Battle maps whose plain Walls stand inside a floor keep today's Walk Surfaces (their cut waits for a `DELVER_VERSION` bump, if ever: the Delver stands no Wall inside a floor). Once the pass runs, every Wall and Rail cuts, axis ones too, so a map is treated one way throughout.
- **The pass** (`compile.ts` `vectorPass`, on `pieces.ts`):
  1. Each raster rectangle (`walkSurfaces`'s merge, before ids) becomes a piece: its corners, level, owner Brush.
  2. The free Brushes in paint order. A free Brush at place k at level y cuts radially (`subtractRadial`) every piece at y owned by a Brush before it, then adds its outline (a Hole adds nothing), itself cut by every later cutter at y: a later Brush laying floor at y or a Hole at y (rect or outline), a later Platform whose top is over y; and by every Ramp whose wedge holds y (`lo ≤ y < hi`) and every Block, whatever their order, as the raster's `cutBelow`. Each cutter cuts once, by its rect or outline (a group cut by its hull waits for Stage 4's curved Ramp).
  3. **Free-standing Walls cut the floor.** Each leg of a Wall or Rail splits along its line every piece whose inside it crosses, at each level it stands over (`bottom < y + height`, `top > y + stepUp`: push-out's test). The line is carried across the whole piece; step 4 joins back what lies beyond the leg's ends.
  4. **Join**: a Brush's pieces at one level join wherever two share a whole edge, the union is convex and no Wall leg lies along the shared edge (`joinAll` with a test), thinnest first, so slivers go into a neighbour.
  5. Walk Surfaces from the pieces, `WALK_<brush>_<n>` numbered per Brush in piece order; a Ramp's quad as now.
  6. **Faces from the pieces** (`pieceFaces`) in place of `floorFaces`, on the same rules: each edge of a piece not deadly, cut where any other piece's, Ramp's or Block's edge meets its line, is looked across at its middle, 1 mm out. A floor within a step of its height there: no face. Else the lowest floor above it there, not an Enclosure's roof over the body's own Enclosure, stands a face owned by its Brush, from a metre under; nothing (and no Block) warns "open edge over nothing". A Ramp beyond counts only across its foot or head (as `lo` or `hi`); across its long side the face is `rampSides`'s, which now reads the floors beside a Ramp the same way (at each cell's middle, just beyond the side). A Ramp's foot and head look out as floors at `lo` and `hi`. Faces merge along a line per owner and heights; ids `WALL_<brush>_<side><n>`, `side` n, e, s or w on the axes as now and `f` off them.
- **Warnings**: a piece under 0.25 m across (`levels.ts`'s trace step) that could not join ("a sliver"), and a piece whose every edge it shares with its level is under 0.7 m (the navmesh crosses no shorter edge); "lays no floor" and "Hole takes nothing away" read the pieces.
- **Warbands-reach** (`checks.ts`, so the Map Editor and Check room): the Crowd's destination fields are built for the map (as a Battle or Floor builds them), and every group of dots that cannot walk to the dot nearest Team 0's Base is a warning, at its dots' middle (rooted at the Base, not "all but the largest group": a drop is one way, so the groups are not symmetric, and the Base is what a Warband must reach): "Warbands cannot walk from here to the rest of the map (a path under 2 m on the axes or 3 m on a diagonal)". A map of one level has no layered field: the check needs none there (its fields ignore Walls). Not in the judge until Part B.
- **Editor**:
  - Three tools, each laying the kind chosen in its folder (Floor, Deck, Hazard, Hole, or a lava pool: a Hole and lava `LAVA_DEPTH` under it, as the Lava tool): **Polygon** (G: click corners, close on the first or with Enter; a concave or crossed outline is refused), **Octagon** (N, as O is taken by Objective: drag a box; its corners cut by the nearest whole grid steps to 0.29 of the shorter side, so every corner stays on the grid) and **Circle** (I: press at the centre, drag out the radius; sides from the folder, 6 to 16 (`CIRCLE_SIDES_CAP`), corners from trig in the UI, `ui/arc.ts`, snapped by the session as the Arc tool's).
  - An outline's handles are its corners (`c<k>`, as a polyline's); a drag that would make it concave is refused. Move and the quarter turn carry the outline. The 15°-step turn (`turnSegment`, now `turnFree`) turns a Floor, Deck, Hazard or Hole too, and a rect one becomes an outline.
  - Drawn as its outline in the top view (fill and edge) and the 3D view (which draws Walk Surfaces already).
- **Render**: nothing new. `mapModel` draws each Walk Surface as its polygon, a Deck's slab under each piece and a bank along any edge, so a free Deck and a pool draw as they are; Stage 3 adds Platform sides.
- **Test maps**: `src/mapEditor/freeFloors.testdata.ts`: the blank field with an octagonal and a 12-sided lava pool, a diagonal Deck (a parallelogram at 2 m between two Platforms reached by Ramps), and an L of two convex floors (an island in a lava lake, joined to the ground at one end). `freeFloors.test.ts`: parse and write back, the cut, the faces, the warnings, compiled byte-identity of every existing source, the checks, the navmesh probe and Walk the AI on it; and `freeWalls.test.ts`'s expected failure passes.

### Result
Done 2026-12-10. Every existing source compiles to the same bytes (the golden Delver hashes, every drawn room, the Floors): the vector pass is entered only for an outline or a free Wall or Rail (`vectorNeeded`), and forced on, it gives the raster's floors, faces and Ramp sides on all 19 drawn rooms and Floor 2 of seed 5 (a test).
- **Source**: `outline` beside `rect` as designed (`OUTLINE_CAP`, `outlineFault`, `normalOutline`, `withOutline`, `isFree`, `brushPolygon`); the file holds no `rect` for one. The half turn, a room's shift and the drawn rooms' refusal read it.
- **Compiler**: `vector.ts` (`vectorPass`, `pieceFaces`, `mergeVectorFaces`) on `pieces.ts` (new `intersect`, `crosses`, `split`, `inside`, and `joinAll` with a test). `compileDraft`'s two branches are `rasterFloors` and `vectorFloors`. Found in review and fixed: a free floor in a Ramp's way is refused only where the wedge has not cut it (as `checkRampsClear` after `cutBelow`); a later Platform cuts a free floor but where a later rect Hole takes its top away (a doorway leaves the ground under it); the Block checks read free floors by their outlines (a free Deck over a Block is refused); a rect Hole's "takes nothing away" reads a free floor's outline, not its bounds; and **a mirrored map** is pieced east of the centre line and turned for the west (`twinOf`, when every Brush's twin is its half turn), as cut in paint order the two halves were pieced differently.
- **Free-standing Walls cut the floor** (step 3), so Walk the AI goes round them: `freeWalls.test.ts`'s expected failure passes and is a plain test now.
- **Warnings**: slivers (under 0.25 m, `SLIVER`) and a piece met only across edges under 0.7 m (`LINK_EDGE`). **Warbands-reach** (`warbandsReach`, `checks.ts`; the Map Editor's checks and Check room) for sources the vector pass compiles: dots on roofs and deadly ground are left out (lava is not a place to walk to), and it is rooted at the dot nearest Team 0's Base, not "all but the largest group" (a drop is one way). An island on a 1.5 m causeway warns; on a 6 m one it does not.
- **Editor**: Polygon (G), Octagon (N, O being Objective's) and Circle (I) in a Shape folder (what they lay, a lava pool too; the Circle's sides, 6 to 16); corner handles `c<k>` (a drag that makes it concave is not taken); the 15°-step turn is `turnFree` and turns a Floor, Deck, Hazard or Hole, a rect one becoming an outline; the panel keeps an outline (its x0 and z0 move it). A refused Polygon keeps its corners; another tool drops them. Checked in the browser: all three tools draw, no checks fire, no console errors.
- **Test map** (`freeFloors.testdata.ts`): an octagonal and a 12-sided lava pool, a diagonal Deck between two Platforms reached by Ramps, and an L of two convex floors in a lava lake. It passes the checks (but for the lava's own "deadly" drops, as any 1 m lava pool), the navmesh probe and Walk the AI. `freeFloors.test.ts`: 18 tests.
- `npm run typecheck` and `npm test` clean; `npm run camera-check`: 60 Floors, none with a clip deeper than 0.1 m (unchanged, as the Floors are).
- **For later Stages**: a mirrored map whose twins are not all each other's half turn is pieced in paint order (the mirror check warns of it already). A centre line seam: on a mirrored vector map no piece is joined across x = 0.

### Stage 3: polygon Platforms and slanted faces
- `outline` on Platform: its top is a piece at its level, it cuts the floors under it, and faces stand along its slanted sides. The boundary walk wherever free pieces meet rect pieces and each other.
- Render: Platform sides and Deck slab edges along slanted lines.
- **Done**: an octagonal Platform, a raised diagonal causeway and a stepped round dais pass the checks and Walk the AI. No body walks under a raised edge (a test for each free-against-rect case).

#### Design
- **`outline` on Platform**, as on the Stage 2 kinds: parsed, written, turned half round, shifted, moved and turned in the editor the same way (`OutlineBrush`, `OUTLINE_KINDS` gain Platform). A drawn room still refuses it (Stage 5).
- **What a Platform is, kept.** In the raster a Platform takes away every floor laid before it under its top (at its top too), and lays its top; a later Hole at its top takes the Platform away wholly there, so the ground under it comes back (a pit through a dais). The vector pass does the same with polygons: a free Platform's **solid** is its outline less every later Hole at its top (rect or free; `platformSolid`). At place k it cuts radially every piece at or under its top owned by a Brush before it, and puts back the part of that piece under each later Hole (the piece ∩ outline ∩ Hole, less the Holes before that one), then lays its solid as its top, cut by later Brushes as a free floor is (`own`).
- **A rect Platform with a free Hole later at its top becomes free** before painting (`freePlatforms`, `compile.ts`: its outline its rect's corners), so the hole's ground-back rule is the vector pass's alone, and Stage 2's refusal goes. Only a source the vector pass compiles has a free Hole, so no other source changes.
- **A free Hole's "takes nothing away"** also reads the earlier Platforms at its level (it took their top when they were laid).
- **The checks that read rects read the outline**: a Platform through a Ramp (`checkBrushes`), and the Block rules (`paint`): a Block over a free Platform stands on its top, and the floors a free Platform takes away under its solid are not under the Block (read at each cell's middle).
- **Faces.** Nothing new in the pass: `pieceFaces` already stands a face owned by the higher floor along any piece edge, slanted or not, wherever free and rect pieces meet. Stage 3 tests it on every pairing (a free Platform on a rect Floor and on a free Floor, a rect Platform on a free Floor, a free Platform over a rect one, a stepped dais, a pit through a free Platform and through a rect one): **no raised edge without a Wall** (`raisedEdges`, a test helper: every Walk Surface edge, every 0.25 m, looked across; a floor beyond higher by more than a step and lower than a body's height, with none within a step, must have a Wall on the edge that a body there meets).
- **Render.** A face is a box 0.3 m thick centred on its line, so two meeting at a slanted corner leave a notch outside. A face owned by a free Brush, or off the axes, is lengthened at each end it shares with another of its owner's faces by the mitre's reach (`mitreFace`, as `mitred` does a polyline's legs). A Deck's slab edges already follow its pieces (Stage 2).
- **Editor.** The Shape folder lays a Platform too (its top the level over the one edited, a level added when there is none, as the Platform tool's); the 15°-step turn and the right-click Turn by take a Platform.
- **Test map** (`freePlatforms.testdata.ts`): an octagonal Platform at 2 m reached by a Ramp, a raised diagonal causeway at 1 m between two rect Platforms (a parallelogram at 45°, 4.2 m across), a stepped round dais (16-sided Platforms at 0.25, 0.5 and 0.75 m, walked up), a free Platform with a rect notch to the ground and a rect Platform with a free one. `freePlatforms.test.ts`: parse, the solid and the Holes, the Ramp and Block rules, `raisedEdges` on each pairing, the checks, the navmesh probe and Walk the AI (byte-identity stays `freeFloors.test.ts`'s: no existing source enters the vector pass).

### Result
Done 2026-12-10. Every existing source compiles to the same bytes: a free Platform, like any outline, is only met by the vector pass, which no existing source enters (`freeFloors.test.ts`).
- **Source**: `outline` on Platform (`OutlineBrush`, `OUTLINE_KINDS`); parsed, written, turned and shifted as the Stage 2 kinds.
- **Compiler**: `platformSolid` (`vector.ts`): a Platform's shape less every later Hole at its top. A free Platform cuts the pieces at or under its top owned by earlier Brushes, puts back their part under each later Hole, and lays its solid. `freePlatforms` (`compile.ts`) makes a rect Platform free when a later free Hole bites its top, so Stage 2's refusal is gone. A free Hole that bit an earlier Platform no longer warns "takes nothing away". The Ramp overlap check reads a free Platform's outline; the Block rules read its solid (a Block stands on its top; the floors it takes away under itself, painted or free, are not under the Block).
- **Faces**: nothing new in `pieceFaces`. `raisedEdges` (the test's) finds no raised edge without a Wall on any pairing: a free Platform on a rect Floor and on a free one (an island in lava, across its slanted edge too), a rect Platform on a free Floor, a free Platform over and under a rect one, a free Deck beside and over a free Platform, and the test map.
- **Render**: `mitreFace` (`mapModel.ts`) lengthens a face at each end where another of its owner's faces turns off it, for a free Brush and for any Brush with a slanted face (a rect Platform a free Hole bites). The camera check names a free Brush by its outline, not its bounds.
- **Editor**: the Shape folder lays a Platform (its top as the Platform tool's, a level added on a map of one), and Turn by takes a Platform. Checked in the browser: an octagonal Platform laid, drawn raised in 3D, no console errors.
- **Test map**: the causeway's Platforms are as wide as its ends: a Platform's side running on past the causeway made a 45° corner, which the sharp-corner rule rightly refused. Every Wall stands off the Crowd's 4 m dots (the centre check). It compiles with no warning, passes every check, and the navmesh probe and Walk the AI reach every target (the octagon, the causeway, the far Platform, the dais's top, each notch).
- `npm run typecheck` and `npm test` clean; `npm run camera-check`: 60 Floors, none with a clip deeper than 0.1 m (unchanged, 130 notes).

### Stage 4: free Ramps
- **Rotated Ramp**: one planar quad at any angle. **Curved Ramp**: centre, inner and outer radius, from-angle, to-angle, `lo`, `hi` and segments, saved as corners with the settings beside them; each slice two triangles.
- Skirts per segment. `checkBrushes`'s overlap rules (Ramp with Ramp, Block with Ramp, Platform through a Ramp) on pieces, not rects.
- Render: wedges under rotated and curved Ramps.
- **Done**: a spiral of at least 270° around a Platform and a diagonal ramp up a wall. Walk the AI goes up and down both, the Warbands-reach check passes, a Fighter's feet stand on the treads, and the camera check finds no clip on either (going up and coming down the spiral, the eye stays out of the turn above and the wedge below).

#### Design
- **One shape for both: a strip.** A free Ramp carries `left` and `right` in place of `rect`, `up` and `rails`: its two sides' corners from its foot to its head (left and right as seen walking up), the same count each, 2 to 17 (`RAMP_SLICE_CAP`, 16 slices: a full turn at 22.5°). Slice i is the quad `left[i]`, `right[i]`, `right[i+1]`, `left[i+1]`; corner pair i stands at `lo + (hi − lo) × i / n` (an equal rise a slice, `+ − × ÷` only). A **rotated Ramp** is a strip of one slice; a **curved Ramp** many. Corners on `VERTEX_STEP`, inside the field. Each slice strictly convex and anticlockwise (the parser swaps the sides of a strip drawn the other way round), no two slices overlapping seen from above (a spiral over a full turn stands over itself and is refused).
- **Walk Surfaces**: a slice whose head is parallel to its foot is planar: one quad. Any other slice is two triangles (`left[i] right[i] right[i+1]`, `left[i] right[i+1] left[i+1]`), as "Curved Ramps are triangle strips" decides. `stairs` on each. `stairHeight` reads each surface's own lowest and highest corner, so a twisted slice's two triangles give one tread only if the slice rises one step: **a slice off parallel rises at most `STEP_RISE`** (0.25 m), refused else (12 slices take a spiral up 3 m). Ids `WALK_<ramp>_<n>`, in slice order.
- **Settings are not stored.** The plan asked for the curve's settings beside its corners; they would be a second truth beside the corners the compiler reads. The Curved Ramp tool's folder holds them (centre by the press, outer radius and start by the drag; width, sweep, slices and turning way in the folder) and makes the corners; to change the sweep, draw it again. Corner handles edit it after.
- **Type**: `RampBrush` is `RectRamp | FreeRamp` (`isFreeRamp`), so every reader of `up` is found by the type checker. A free Ramp's `rect` is its corners' bounds (as an outline's), its `rails` empty (refused: "Ramps have no side walls"; its open sides get skirts). The half turn negates its corners (left stays left); a room's shift moves them; a drawn room refuses it until Stage 5.
- **Compiler.** A free Ramp enters the vector pass (`vectorNeeded`); the raster never paints it.
  - **Its wedge cuts by its hull**, after every free Brush is laid (step 2b), whatever its order, as a rect Ramp's wedge cuts after painting: each piece at a level `lo ≤ y < hi` loses the strip's hull (radially), and the part of it inside the hull that no slice covers is put back (Stage 0's decision: a spiral's 63 pieces become 15).
  - **In its way**: a floor left at `lo ≤ y ≤ hi + height` over a slice is refused (`checkRampsClear`'s rule). The overlap rules read slices: Ramp with Ramp, Block with Ramp, a Platform through a Ramp.
  - **Ends**: its foot (`left[0]` to `right[0]`) and head look out as floors at `lo` and `hi`, as a rect Ramp's do (`pieceFaces`); a floor's edge on a slice's long side leaves the face to the Ramp's sides.
  - **Sides** (`freeRampSides`, `vector.ts`): each slice's leg on each side is looked across, 1 mm out, in steps of at most a step's rise (`ceil(rise / stepUp)` along it, as `rampSides`'s skirt): a floor beyond higher than the slope there (at the sample's low end: a pillar beside a slice is faced over the whole slice) by more than a step stands a face owned by it from `lo − 1`; else, where the slope's top there stands over the lowest floor beyond by more than a step, a skirt `WALL_<ramp>_k<n>` from under that floor to the top. Faces and skirts merge with the others.
- **Render**: each slice drawn as stairs (its steps between its two legs, as a rect Ramp's between its two sides), its legs' sides down to the floor beneath (`wedgeBottom` per leg), the foot's and head's ends. A free Ramp's skirts and faces it owns are not drawn (the wedge stands there).
- **Editor**: the **Curved Ramp** tool (U): press at the centre, drag to the foot's outer corner; its folder sets the width, sweep (90° to 345°: a full turn puts its head on its foot, refused), slices (2 to 16) and the turning way (the sweep's sign); it rises from the level edited to the next (a level added on a map of one, as the Ramp tool). The 15°-step turn takes a Ramp (a rect one becomes a strip of one slice; a railed one is refused, its rails to be taken off first); the quarter turn and Move carry a strip. Handles `c<k>`: the left corners, then the right; a drag that breaks a rule is not taken. Drawn in the top view as its slices, an arrow up its middle. The steepness check reads each slice by its shorter leg.
- **Test map** (`freeRamps.testdata.ts`): a 270° spiral of 12 slices from 0 to 3 m round a 14-sided pillar (radius 3 to 6), a landing at its head; a rotated Ramp at 45°, 3 m wide, up to an octagonal Platform's slanted side at 2 m. `freeRamps.test.ts`: parse and write back, the half turn, the refusals, the Walk Surfaces and treads (`stairHeight` on each slice's triangles), the cut, the sides, `raisedEdges`, the checks, the navmesh probe and Walk the AI. The navmesh's build time on it and on a Floor with it added, against Stage 0's jump-search cost.

### Result
Done 2026-12-10. Every existing source compiles to the same bytes: a free Ramp, like any free Brush, is only met by the vector pass, which no existing source enters (`freeFloors.test.ts`).
- **Source**: `RampBrush` is `RectRamp | FreeRamp`; a free Ramp is `left`, `right`, `lo`, `hi` (its `rect` their bounds, `rails` empty). `stripFault` (`source.ts`) holds the rules: as many corners a side, 1 to 16 slices, each strictly convex (the sides swapped for a strip drawn clockwise), a twisted slice rising at most `TWISTED_RISE` (`STEP_RISE`), no two slices overlapping, and no two that are not neighbours meeting along an edge (a full turn's head on its foot: no floor could reach its foot). Parsed, written, turned half round, shifted with a room; a drawn room and the Delver geometry refuse or skip it.
- **Compiler**: `WALK_<ramp>_<n>`, a quad for a parallel slice, else two triangles, each with `stairs`. Step 2b (`vector.ts`): every piece from `lo` to under `hi` loses the strip's hull, radially, and gets back what no slice covers; a floor left in its way is refused. Its foot and head look out as floors in `pieceFaces` (an end matches an edge only where the edge lies on that end's own segment: a half turn's foot and head share one line, and the foot hid the head's face, found by review). `freeRampSides` stands the higher floor's faces and skirts `WALL_<ramp>_k<n>` along each leg. `checkBrushes` reads slices for Ramp with Ramp, Block with Ramp and a Platform through a Ramp; the steepness check reads each slice by its shorter leg.
- **Render**: each slice its stairs, legs' sides down to the floor and the foot's and head's ends (`mapModel.ts`); its skirts are not drawn. The camera check names a free Ramp by its slices.
- **Camera check**: `cameraPlaces` put a place under a Ramp where a route ran straight from its foot to past its head (nothing below the line, so the line's height stood). It now takes the floor just above. The two shallow notes beside the diagonal Ramp were that, and so were most of the 60 Floors' notes under rect Ramps: 130 places with notes before, 7 now (all Hall or Passage walls).
- **Editor**: the Curved Ramp tool (U) and its folder (width, sweep to 345°, slices; the sweep's sign the turning way), rising from the level edited to the next (a level added on a map of one). Turn by and the 15° turn take a Ramp (a railed one refused). Handles `c<k>`, the quarter turn and Move carry a strip. The top view draws and outlines its slices. Checked in the browser: a curved Ramp drawn, its preview while dragging, its handles, its stairs in 3D, no console errors.
- **Test map** (`freeRamps.testdata.ts`): a 270° spiral of 12 slices from 0 to 3 m round a 14-sided pillar (radius 3 to 6) onto a landing Deck at 3 m (a Deck keeps the ground under it: a Platform there left a sliver); an octagonal Platform at 2 m and a Ramp at 45°, 5.7 m across, up to its slanted side, moved off the Crowd's 4 m dots. It compiles with no warning and passes every check (Warbands reach every destination). The navmesh probe and Walk the AI reach every target and come down again from the pillar and the octagon. A foot stands on each slice's one tread. `raisedEdges`, with the slopes read, finds no raised edge without a Wall. The camera check finds no clip (318 places, 15264 views).
- **Navmesh build** (the jump search on Ramp slices): the test map alone 30 ms. The spiral, its pillar and landing added beside a Floor (seeds 1/1, 5/5, 9/9, 3/9), and a 16-slice 315° spiral likewise, change the build by less than the noise between runs: the Floors build in 180 to 900 ms, and the same with the spiral added, up or down by up to 130 ms. A spiral at the slice cap is within the 2 s cap, so the slices stay jump targets.
- `npm run typecheck` and `npm test` clean; `npm run camera-check`: 60 Floors, none with a clip deeper than 0.1 m (7 places with notes, was 130).

## Part B: free features inside rectangular Halls (Level 1)
A Hall stays a rectangle: its walls, doorways, Passages, Floor Map and minimap are unchanged. What stands inside it may be free. The judge reads each free feature by its bounding rectangle.

### Stage 5: free Brushes in drawn rooms
- The room parser (`src/tuning/delverRooms.ts`) allows free Brushes, with corners on the vertex step. Its even-metre rule stays for rect Brushes and for the room's walls and doorways.
- The judge reads them by their bounding rectangles. Check room and `ai-walk` run the Warbands-reach check.
- Room mode in the Map Editor gets the free tools.
- Two new drawn rooms as the showcase, one of them Boss-preferred (for example a round arena with a spiral ramp to a ring gallery, and a round throne dais over a lava moat).
- **Done**: `npm run room-check -- --all` clean, `npm run ai-walk -- --seeds 1-12 --floors 1,5,9 --piece room` 0 problems, the soak passes.

#### Design
- **The room file** (`parseRoom`): a Platform, Hole or lava Hazard may carry an `outline`, a Rail or Wall a `via`, a Ramp `left` and `right`; their corners on `VERTEX_STEP` (the Map Source's own parser). A Block stays a rect. The even-metre rule holds for every rect Brush and every one-segment Rail or Wall, and for the room's walls and doorways; a free Brush's corners are on the vertex step only. A free Ramp: `lo` at or above the floor, whole metres, each slice at most `MAX_SLOPE` by its shorter leg (as the editor's steepness check reads it). A lava pool is a Hole and its Hazard on one shape (the same rect, or the same outline). Every keep-away (the centre's `CENTRE_CLEAR`, lava from the centre and the doorways' lanes or aprons, Blocks and Walls out of the lanes) reads a free Brush by its bounding rectangle, the safe side.
- **`roomFloorAt`** reads outlines and slices: a point strictly inside an outline; on a free Ramp, inside a slice (or on the edge between two), its height from the slice's two triangles, as the compiler's Walk Surfaces.
- **Frames**: an outline is turned corner by corner and stored again (`withOutline` winds it anticlockwise); a mirrored free Ramp swaps its sides (left becomes right seen walking up), so its slices still wind anticlockwise.
- **Placing** (`roomFeature`): every Brush moved by `shiftBrush` (moved from `map/room.ts` to `map/source.ts`, beside `withOutline`, so the planner reads it without the editor's module). A rect Brush is moved as before (the same bytes). `steps` holds the rect Ramps only; `lava` each pool's bounding rect.
- **The judge**: a drawn room's free lava pools are read by their bounding rects for the keep-aways, as the room file does; the grid rules (an edge off the dots, `LAVA_MIN` across, no two rects overlapping) skip them, as their boxes overlap and leave the grid by design.
- **Check room**: a free Platform's target is its corners' mean (inside, as it is convex), a free Ramp's top half a metre down its last slice's middle. It runs the Warbands-reach check on a room with free Brushes (already).
- **`ai-walk`** adds `checkMap`'s Warbands-reach warnings (only on a Floor the vector pass compiles, so other Floors pay nothing).
- **Room mode**: the free tools already lay corners on the vertex step whatever the snap; nothing refuses them now but the room's own rules. Checked in the browser.
- **The showcase rooms**, written by a script (`tools/rooms/free-rooms.mjs`: trig for the corners, snapped to 1/16 m, as the editor's tools do):
  - `rotunda` (Boss-preferred, 26 × 26 m): a round floor (16 sides, 10 m) inside a ring gallery 2 m up that fills the corners, broken at the n and s doorways (at the floor); the e and w doorways open onto the gallery. Two curved Ramps (half turns of each other) climb along the round wall to landings on the gallery.
  - `throne` (28 × 28 m): a round dais 1 m up (12 sides) in the room's north half, in a lava moat, and a rotated Ramp up onto it across a gap in the moat from the south; the centre in the south half.
- **Hash**: room files are in the Tuning Data hash, but the golden pins run without drawn rooms (`noRooms`; `DELVER_VERSION` 27), so committing a room moves no pin and `DELVER_VERSION` stays.

### Result
Done 2026-12-10. Every existing source compiles to the same bytes: no rect room enters the vector pass (`freeFloors.test.ts` now asserts it room by room, and that the two showcase rooms do), and the golden pins (on `noRooms`) did not move.
- **Room file**: as designed. `roomFloorAt` reads a free Ramp by its slices' triangles. A mirrored frame turns a twisted slice's diagonal the other way, so its height there differs by up to `TWISTED_RISE / 2` from the unmirrored frame's (the compiler's Walk Surfaces split it the same way, so the game and the room's own rules agree).
- **Placing**: `roomFeature` moves free Brushes corner by corner. The clutter keeps off a free Ramp's bounds (it read only `steps`, found by review).
- **Judge**: free pools read by their boxes for the keep-aways; the grid rules skip them, but a rect pool may not overlap a free one's box (found by review).
- **Maps**: a drawn room's free lava pool was drawn as its box on the minimap and the Floor Map (the throne's moat painted its dais orange, found by review). `lavaShapesOf` (`plan.ts`) gives each pool's polygon, and both maps fill it (`fillPolygon`, `parchment.ts`); a rect pool draws as before. Stage 10 still owns outlined Halls. The lava light still hangs over the largest pool's box centre (near enough over a moat piece).
- **Check room**: targets as designed; a Platform under a free Ramp's slices has no target (it tested rect Ramps only, found by review).
- **CLIs**: `ai-walk` and `camera-check` take `--room <name>` with `--piece room` (one drawn room on every Hall that takes it), as the Map Editor's choice; an unknown name is refused (`onlySetPiece`). `camera-check` takes `--piece`.
- **Editor**: room mode reads the Floor's tuning (`floorTuning`) for its checks, as Check room's Floors do, not the battle's 4 m flow cell. The editing stub still shows one Warbands warning at (8, 8) on a room whose wall lands on an even metre; Check room and the Floors pass.
- **The showcase rooms** (`tools/rooms/free-rooms.mjs`):
  - `rotunda`: 26 × 26 m (at 28 it never fit a Boss Hall). The curved Ramps' inner side is one straight line (a bend stood two skirt Walls at a sharp corner), and the landing's inner corner lies on it.
  - `throne`: as designed. The moat's outer corners lie exactly on the lines from the dais's centre through its corners.
- **Slivers**: a convex cutter cuts the floor with rays from its corners' mean through each corner. Where two cutters share a corner on the floor's edge, their two rays leave a thin wedge of floor between them. The throne's first moat left a 3 cm one that nothing reached; the rotunda left one 0.4 m wide against the gallery's face, which the navmesh could leave but not enter (its probe crossed the face). The fix is in the shapes: a shared corner on the line both cuts run along (the throne's moat), or a cut that runs along the floor's own edge (the rotunda's chord w0 to w1 now lies on the gallery strip's ray). Stage 8's ring galleries will meet this; a compiler fix (merging a wedge into its neighbour) is worth weighing there.
- **The sharp-corner rule** refuses two Walls within 0.7 m that are neither parallel nor square, though they turn only 16° (the rotunda's ramp skirt and landing face): it does not measure the angle of Walls that do not touch. Worked round here (the landing's corner on the skirt's line); Stage 8 should loosen it.
- **Checks**: `npm run room-check -- --all` 21 rooms, 0 errors (rotunda 96 of 96 legs, throne 33 of 33). `npm run ai-walk -- --seeds 1-12 --floors 1,5,9 --piece room` 36 Floors, 0 problems, 529 legs. With the room forced: `--room throne` (Floors 1, 5, 8) 36 Floors, 0 problems, 541 legs; `--room rotunda` (Boss Floors 3, 6, 9) 36 Floors, 0 problems, 533 legs. `npm run camera-check` with `--piece room` 36 Floors, no clip (14775 places); `--room rotunda` none deeper than 0.1 m (37 shallow views at 5 places, all Hall or Passage walls). `npm run typecheck`, `npm test` and `npm run test:slow` (the soak) clean (4437 tests). The soak passes run alone (slowest passing attempt 1.3 s); run beside the full suite and the checks it went over its 2 s cap once (3.3 s), the machine loaded.

### Stage 6: angled cover and octagonal pillars
First in Part B (the user's call, 2026-12-10). For stealth: cover at odd angles gives blind spots that the 120° view cones leave.
- Octagonal pillars (8 sides, the round pillar's cap), rotated square pillars, and short angled wall pieces (broken walls, a Rail or a waist-high Wall) as options in the pillar and cover pickers (`planner/features.ts`).
- `WALL_GAP`, `MARKER_KEEP` and the doorway lanes on the bounding rectangle.
- A measure of the effect on stealth: over a set of Floors, how much of each Hall is outside every guard's view cone, before and after.
- Per-tier weights: few on the first tier, most on the third.
- **Done**: `ai-walk` 0 problems, the sight measure recorded, the soak passes.

#### Design
- **Where**: the pillars are picked in `planner/shapes.ts` (step 7c), not `features.ts`; the new options go there. A pillared Hall keeps its layout's spots and squares (2 × 2 m, edges on odd metres), so `WALL_GAP`, `MARKER_KEEP`, the doorway lanes, the judge's `shapes` rule, the clutter and the torches all read the same squares (the bounding rectangle, the safe side).
- **Pillar shapes**: square (a Block, as now), **octagon** (the square with each corner cut `OCTAGON_CUT` 9/16 m, near a regular octagon) or **diamond** (the square turned 45°: corners on its sides' middles). Picked per Hall by per-tier weights (`pillars.shapes`, `{ square: [6, 3, 2], octagon: [1, 2, 3], diamond: [1, 2, 3] }`); every pillar of a Hall has one shape. `DelverHall.pillarShape` (absent: square).
- **A free pillar is a free Platform up to its Hall's ceiling** (the plan keeps "a Block stays rect only"). One compiler rule makes it stand as a Block there does: a Platform in an Enclosure to its ceiling (`ceilingRoom`, shared with the Block rule) takes away the floors under its top, leaves the roof whole and lays no top of its own; the faces round it are found from the pieces (`pieceFaces`), from under the floor to its top. Without the rule its top was an island of floor in the roof that `walkCheck` refused, and cutting the roof doubled the pieces (an octagon 18 Walk Surfaces, 10 with the rule).
- **Cover** in place of pillars (`layout: 'cover'`): `pillars.cover.percent` per tier ([10, 25, 40]) of pillared Halls. On the grid's spots moved 1 m along z (an even x and an odd z), a Wall corner to corner of a 3 × 3 m square (`COVER_HALF` 1.5), so 4.24 m long at 45°, its line (x − z or x + z odd) 0.7 m off every dot. Neighbours lean apart (a checkerboard, turned by a pick). Each is waist high (`COVER_LOW` 1.25 m: it hides a body from the Warbands' sight, which any Wall over a step stops, and the camera looks over it) or tall (`COVER_HIGH` 3 m, a broken wall), `highPercent` 40. A free-standing Wall, as Stage 2 cut the floor for. No Rail: a Rail is drawn see-through but stops sight, which would read as a cheat.
- **Judge**: a cover piece's square must lie in its Hall's rect clear of the solids (it may cross a shaped Hall's band rects), and its line must keep 0.5 m off the dots (in place of the odd-metre rule).
- **Byte-identity**: `shapes` and `cover` are optional; absent, or at 0 for the tier, no pick is made, so `noFreePillars` (now inside `noRooms`, so every golden table) gives the old Floors byte for byte. The shipped Tuning moves `DELVER_VERSION` to 28; new pins (`freePillars.test.ts`) on Floors that hold each.
- **Checks**: `ai-walk` and `camera-check` take `--pillars square|octagon|diamond|cover` (`onlyPillars`: every Hall that may take pillars takes them, of that kind).
- **The measure** (`cover.measure.test.ts`): for each Fight Hall's guard post, the share of the Hall's floor within `sight` hidden from it by Walls (shadow), and hidden or out of the cone (mean of 8 facings).

### Result
Done 2026-12-14. `DELVER_VERSION` 28. With `shapes` and `cover` off (`noFreePillars`, inside `noRooms`) every golden table holds byte for byte; `freePillars.test.ts` pins five shipped Floors that hold octagonal, diamond and cover Halls.
- **The pillar rule in the compiler**: as designed, and found by review, as a Block's it holds whatever the order: a pillar cuts the rect floors of Brushes after it, a free floor laid after it is cut under its top, and floor of another storey under its Hall's floor beneath it is refused (only the abyss may lie there). Cost on a Floor: an octagon adds about 10 Walk Surfaces, a diamond about 1; a cover piece cuts the floor along its line (Stage 2). Floors forced all octagon, all diamond and all cover build and their navmesh builds in the same time as forced square pillars, within the noise (0.8 to 1.0 s mean in this container, a worst of 2.1 to 2.8 s for every mode, the square included, with the machine loaded), and reroll the same Floors.
- **Cover**: `COVER_LOW` is 1.25 m, not 1.2 (exact in binary, as every height is).
- **The judge**: as designed. `describeFloor` names the shapes and counts cover pieces apart from pillars.
- **The sight measure** (`cover.measure.test.ts`, 20 seeds × Floors 1, 2, 4, 5, 7 and 8). Forced on every Hall that may take pillars, over the 29 Fight Halls with a post pillared in every mode:

  | Mode | Shadow (Walls) | Unseen (cone, 8 facings) |
  |---|---|---|
  | none | 0.0% | 66.5% |
  | square | 17.5% | 73.1% |
  | octagon | 13.5% | 71.6% |
  | diamond | 14.9% | 72.0% |
  | cover | 19.9% | 73.8% |

  Cover hides the most (a 4.24 m Wall, waist high or tall, against a 2 m square); octagons and diamonds hide less than squares, being smaller in the same square. Shipped against Stage 6 off, over every Fight Hall with a post: tier 1 shadow 4.3% → 4.2%, tiers 2 and 3 3.8% → 3.8%; the unseen share 68% before and after. Few post Halls are pillared at all (`pillars.percent` 40 of the plain Halls, and 14 of 476 tier 3 post Halls took a free shape or cover over these seeds), so on a Floor the change is in the look, not yet in stealth. **For the playtest**: if cover should matter, raise `pillars.cover.percent` or `pillars.percent` (a Tuning change, a new `DELVER_VERSION`), or let cover stand in Halls that have no pillar pick (a later Stage).
- **Checks**: `ai-walk` and `camera-check` take `--pillars` (the Map Editor link they print deals the Floor as a Run does, without it). `npm run ai-walk -- --seeds 1-20 --floors 1,5,9` with `--pillars octagon`, `diamond` and `cover`, and shipped: 60 Floors, 0 problems, 1105 legs arrived each. `npm run camera-check` on the same Floors, with each `--pillars` and shipped: none with a clip deeper than 0.1 m (37 to 39 shallow views at 6 places, all Hall or Passage walls, as before). `npm run typecheck` and `npm test` clean (4455 tests). `npm run test:slow`: the Warband soak's Block watcher tested each pillar's square, so it flagged a Fighter on open floor inside a cover piece's square; it now tests a free pillar's outline and skips cover (a Wall, which push-out holds). With that, the soak passes (24 of 24).

### Stage 7: round and winding lava
For knockback fights: an enemy kicked or Slid near a curved bank has no corner to brace against.
- Octagonal and round lava pits (8 or 12 sides), lava rivers that bend (a polyline with width), and curved edge troughs, as new options in `planner/lava.ts` beside the rect ones.
- Bridges and causeways may cross a river on the diagonal (at least the diagonal path width).
- The judge's lava rules (`LAVA_KEEP`, `LAVA_CENTRE`, aprons, lanes) on the bounding rectangle at first. If that leaves too little lava, test the true outline instead.
- **Done**: `ai-walk --piece cross` and `--piece lava` (whatever the Stage names it) 0 problems; the share of lava per Hall measured against the rect lava's.

#### Design
The user was not available; these are the calls made, consistent with the Decisions above.
- **Where**: all in `planner/lava.ts`'s rolled lava (`hallLava`); the Lava Bridge (`cross`) and a drawn room's pools are untouched. `DelverLava` gains `shape`, `outlines` (one polygon per entry of `rects`, or [] for a plain rect) and `slants` (a diagonal river's bridges). **`rects` stay each piece's bounding rectangle**, so every keep-away (`LAVA_KEEP`, `LAVA_CENTRE`, aprons, lanes, markers, drop and revive spots, clutter, the Warband homes) reads the same boxes as before, the safe side, and the judge's rules on the box come first (the plan's "bounding rectangle at first").
- **One pick**: `lava.free = { percent: [t1, t2, t3], roundPercent, diagonalPercent }` in `data/delver.json` (shipped `[15, 40, 60]`, 50, 50: free shapes grow with depth). A rolled Hall makes the pick `SALT.lavaFree`; a taken free shape then picks its form with `lavaRound` (a pit: 12-sided round or octagon) or `lavaDiagonal` (a river: diagonal bridges or a bend); a trough has one form. **Absent or 0, no pick is made**, so `noFreeLava` (inside `noRooms`, so every golden table) gives the old Floors byte for byte. A free shape that does not fit falls back to the plain rect shape of the same kind on the same side (so the Floor has the lava it had).
- **Pits**: the pit's rect (still ringed by `LAVA_BAND` bands) becomes an **octagon** (corners cut 30% of the shorter side, whole metres, so every corner is on the metre grid) or a **round** pit (12 sides from a fixed unit-circle table in `geometry.ts`, scaled by the rect's half extents and snapped to 1/16 m: an ellipse in a non-square rect). Under 6 m across it stays a rect. 8 and 12 sides are the caps of the Decisions.
- **Bending rivers**: the band keeps its width and lies `RIVER_BEND` (2 m) further from the Hall's centre along every second run: the floor spans (bridges, a wall-end gap) and each wall a run touches are stations, alternately at offset 0 and 2, and a run is the band between two stations, a **parallelogram** (convex, four corners; its bridge ends stay square so every bridge stays straight and a doorway bridge's rule is unchanged). The bank rule is read at the shifted band (`RIVER_BANK` from the bank wall), and so are the lanes' keep-away.
- **Diagonal bridges**: each free bridge (4 m wide, holding no doorway, not at a wall end) is slanted by half the band's width (1 m over a 2 m band, 2 m over a 4 m one), all one way (`SALT.lavaSlant`), so its runs are **trapezoids** and its floor a parallelogram **3.58 m wide across** (4 m × cos 26.6°), over the diagonal path width of 3 m (`DIAGONAL_PATH`, Stage 0). A bridge stays straight if its run would be left under `LAVA_MIN` along its far edge. A doorway's bridge never slants, so the doorway rule (its span inside one bridge) holds as it is.
- **Curved troughs**: each trough run's two inner corners are cut (half the trough's depth, 1 m on a short run), a hexagon whose lava edge is one 135° bend at each end instead of two square corners; the lane cuts' ends are what is rounded, and they stay on odd metres at the wall.
- **Judge** (`lava` rule): each outline is convex, on the vertex step and has its rect as bounds; the shape fits the kind; a free piece skips only the grid rules (odd edges) and keeps `LAVA_MIN`, the overlap rule and every keep-away on its box. A free river's tiling rule becomes: every bridge spans the whole band (its bounds, a bend's shift included), the runs do not overlap, a doorway lies inside a bridge less its slant; and a slanted bridge is at least `DIAGONAL_PATH` wide across, compared squared (no root). `lavaWalk` probes a free piece at its corners' mean (a bent run's box centre may be dry).
- **Source**: a free piece is a Hole and a lava Hazard on one outline (Stage 2's polygon Hole and Hazard); the compiler is unchanged.
- **Checks**: `onlyLava` and `--lava rect|octagon|round|bend|diagonal|curved` on `ai-walk` and `camera-check` force every Hall that may hold lava to hold the kind that takes that shape, always free. `freeLava.test.ts` pins shipped Floors that hold each shape; `freeLava.measure.test.ts` measures the lava share (area) per Hall against the rect lava's.
- **Version**: `DELVER_VERSION` 29; the golden tables run on `noRooms` (now with `noFreeLava`), so they hold.
- **Left out**: a river that bends on both sides of the Hall's centre line, a free Lava Bridge (`cross`) and free pools in the Lava Bridge's arms; the true outline in the keep-aways (Stage 11a needs it anyway).

### Result
Done 2026-12-14. `DELVER_VERSION` 29. With `lava.free` absent or at 0 (`noFreeLava`, inside `noRooms`, so every golden table) every Floor is the one before byte for byte (`freeLava.test.ts` asserts it plan by plan); `freeLava.test.ts` pins five shipped Floors, one for each shape.
- **As designed**, with these calls made on the way: a free piece's outline is wound anticlockwise by the planner (the plan's JSON and the Map Source agree); the bend's shift is 2 m, the diagonal bridge's slant half the band's width (a 4 m bridge then crosses 3.58 m wide, over the 3 m of Stage 0), checked by the judge squared (no root); the lava light and the judge's `lavaWalk` probe a free piece at its corners' mean; the minimap and the Floor Map fill every free pool by its outline (found by review: a rolled free pit was drawn as its box).
- **Lava share** (`freeLava.measure.test.ts`: seeds 1 to 20, Floors 1, 2, 4, 5, 7, 8, every Hall forced to one kind, free against rects on the same Halls and sides; share of the Hall's rect):

  | Shape | Halls | Free lava | Its boxes (what every keep-away reads) | Rect lava | Free / rect |
  |---|---|---|---|---|---|
  | octagonal pit | 76 | 14.7% | 16.0% | 16.0% | 92% |
  | round pit | 76 | 12.0% | 16.0% | 16.0% | 75% |
  | bending river | 51 | 5.9% | 10.1% | 5.9% | 100% |
  | diagonal river | 69 | 6.3% | 6.9% | 6.3% | 100% |
  | curved trough | 270 | 11.5% | 12.1% | 12.1% | 94% |

  A bending river keeps its lava but its keep-aways read a box 4 m wider, so it holds back more floor than a plain river does (10.1% against 5.9%); an octagon or round pit gives up a quarter of its box at most. The box reading is enough for now; true outlines are Stage 11a's.
- **Shipped**: `lava.free` percent `[15, 40, 60]`, half of free pits round, half of free rivers diagonal. Over 12 seeds and Floors 1, 4 and 7 about 40% of the rolled pits and 25% of the rolled rivers took a free shape (the rest too small, or short of a free bridge or the bank width: they stay rects).
- **Checks**: `npm run ai-walk -- --seeds 1-20 --floors 1,5,9` with `--lava octagon`, `round`, `bend`, `diagonal`, `curved` and shipped: 60 Floors each, 0 problems, 1105 legs arrived each. `npm run camera-check` on the same: no clip deeper than 0.1 m in any (`bend`, `diagonal`, `curved` and shipped: 37 shallow views at 6 places; `octagon` and `round`: 45 at 7 places, one more Hall or Passage wall place than shipped, no lava solid among them). `npm run typecheck` clean, `npm test` 4477 passed, `npm run test:slow` 78 passed (27 files).
- **Found by the slow suite**: `lavaScenes.slow.test.ts`'s "an edge held" took the first pit's and river's rect as the lava's (its distance and its corner were the box's), so an octagonal pit failed it. It now reads each free piece's true outline, and holds an Expert 0.1 m inboard of the longest slanted edge of the first free pit (octagon, round), diagonal river and curved trough for 20 s: all four hold.
- **Open: a bending river's long edge.** Shoved for 20 s along a bend run's 11° edge, an Expert is walked down it and into the lava at the run's end (after 14 s; plain rivers, the pit, the diagonal river and the curved trough hold). `edgeKeep` reads eight compass directions, which a shallow edge leaves it reading badly while it circles its foe. The test keeps that case apart and expects it to still fail, so the day the AI holds it the test says so. Playtest: if bends feel like AI traps, set `lava.free.diagonalPercent` to 100 (a Tuning change and a new `DELVER_VERSION`) or fix `edgeKeep` (an AI change, Stage 8 or later).
- **Left**: the Map Editor's links from `ai-walk` and `camera-check` deal the Floor as a Run does, without `--lava`, as `--pillars`'s; a free Lava Bridge and free pools in a drawn room's lava are not part of this Stage.

### Stage 8: curved Ramps, ring galleries and round daises
For fights on slopes and rings.
- A spiral ramp around a pillar up to a gallery Deck, a ring gallery along a round inner wall (where the Hall's corners are filled), round and stepped round daises, and round pits with a curved step, as options in the verticality pickers (`planner/daises.ts`, `galleries.ts`, `levels.ts`).
- The Jump shortcut rule (`JUMP_SHORTCUT_CAP`) holds: a ring Deck's open edge is a 2 m drop and a shortcut up.
- **Done**: `ai-walk` 0 problems (Walk the AI climbs every curved Ramp), the build time within budget, the soak passes.

#### Design
The user was not available; these are the calls made, consistent with the Decisions above. **Scope**: the round daises (two shapes) and the spiral to a gallery's Deck land here; the ring gallery and the round pit with a curved step are left for later (see the end).
- **Daises** (`planner/daises.ts`). The side is found as now (the rect dais and its step must fit); then, with `features.daisFree` (`{ percent: [t1, t2, t3], roundPercent }`, shipped `[30, 50, 70]`, 50), the dais may take a free shape (`SALT.daisFree`, then `SALT.daisRound`). **Absent or 0, no pick is made**, so the Floor is the one before byte for byte. `DelverDais` gains `shape`, `outline` (the top's corners) and `rings`; `rect` stays the bounds of all of it, which every keep-away reads (lanes, the centre, markers on the floor 1 m off, the clutter).
  - **`octagon`** (a Boss's or a Treasure Hall's): the rect dais with its two inner corners cut `DAIS_CHAMFER` (1 m, 45°). Its step is as now: the front edge left (8 m) holds the 6 m step with 1 m each side, so every corner a body meets is 90° or 135° and the step's skirt keeps a body's width from each cut (a 1.5 m cut left 0.5 m, which the compiler's sharp-corner rule refuses). A 1 m cut keeps each chamfer's line (x ± z on an odd metre) off the fields' 2 m dots.
  - **`round`** (a Boss's or a Treasure Hall's: Boss Halls almost always hold a Boss-preferred drawn room, so a Boss-only round dais would hardly reach a Floor): a **stepped** half disc against the wall, centred on the wall's line at the dais's middle: its top at 1 m a half 12-gon of radius `ROUND_DAIS` (5.5 m: the Treasure Hall's pedestals, 3 m along and 3 m in, stand 1 m inside it), and three rings under it, each 0.25 m lower and `DAIS_TREAD` (0.75 m) wider (6.25, 7, 7.75 m), corners from Stage 7's unit 12-gon table, snapped to the vertex step. Every rise is 0.25 m, under a body's step (0.35), so it is walked up from any side and **has no step Ramp** (`steps` is []) and no Wall (no face stands under a step). Its bounds (15.5 × 7.75 m) must fit as the rect dais and step do (in the Hall, clear of every lane and the centre square); else the dais is an octagon.
  - **Source**: each ring a free Platform (`<hall>-dais-ring<n>`, outermost first, so each is cut by the next), then the top (`<hall>-dais`, an outline), then the step.
- **The spiral to a gallery** (`planner/galleries.ts`, 7b). With `galleries.spiralPercent` (per tier, shipped `[20, 45, 70]`; absent or 0: no pick, `SALT.gallerySpiral`), a gallery's straight Ramp becomes a **half-turn curved Ramp round a core**:
  - The Deck is `SPIRAL_DECK` (3 m) deep, not `GALLERY_DEPTH` (4), so the half turn in front of it keeps `CENTRE_CLEAR` from the centre of a Hall 12 m deep across a half (at 4 m none fit), and shorter at its Ramp end. The core's centre C is on the Deck's front line, `SPIRAL_POCKET` (8 m) from the far corner along the wall: an odd metre, so C is off the fields' 2 m dots (at 7 m C sat on a dot, and the Ramp's 4.5 m outer side grazed the dot 4.47 m off, leaving a sliver of floor the navmesh never reached: found by `ai-walk`); the strip beyond is the Hall's floor (the pocket). A gallery with wraps (Decks on the side walls) takes no spiral.
  - The Ramp: 8 slices over 180° (22.5° each, 0.25 m each: one step, as a twisted slice must rise), from radius `SPIRAL_CORE` (1.5 m) to 4.5 m (3 m wide: `DIAGONAL_PATH`), corners from a unit 16-gon table (exact numbers in `geometry.ts`, snapped). Its foot lies on the strip's front line beside the pocket (entered from the pocket, which stays open to the Hall 3.5 m wide beyond the Ramp's foot), it swings out into the Hall and its head lies on the Deck's front edge, rising onto it. The inner side is 4.7 m long a half turn, so no slice is steeper than 0.43 (`MAX_SLOPE` 0.5) even on its shorter leg.
  - **The core**: a free Platform at the Deck's height on the Ramp's inner corners (a half 16-gon, its flat side on the Deck's front line), as Stage 4's test map's pillar. Its top is part of the gallery: a 2 m ledge, within `JUMP_SHORTCUT_CAP` as the Deck's front is.
  - **The pier**: a rect Platform at the Deck's height from the wall to the Deck's front, under the Ramp's head and the core's flat side (6 m along); the Deck stops where it starts. The Deck's front is 3 m in, an even metre (the Hall's walls are on odd ones), so a face standing on it (the core's flat side or the Ramp's head over the floor under the Deck) would run through the fields' 2 m dots; the pier's faces stand on half metres. Found by `source.test.ts`'s dots check.
  - **It fits** when the Deck (to the pier) still covers every doorway on its wall with a metre each side and is at least `DECK_MIN` long, and the Ramp and core's bounds (9 × 4.5 m in front of the Deck) lie in the Hall, apart from every held doorway's lane and the centre square (`CENTRE_CLEAR`), and the strip passes Stage 4's `stripFault`. Else the gallery keeps its straight Ramp (the pick is made either way, so a Floor's later picks do not hang on the fit).
  - `DelverGallery` gains `spiral` (`left`, `right`: the Ramp's sides from its foot, as the Map Source keeps them; `core`: the core's corners); `ramp` becomes the bounds of the Ramp and core (what the clutter keeps off), `up` stays the way the old Ramp rose (the Deck post's facing reads it). The source writes the core (`<hall>-core`) and the free Ramp (`<hall>-ramp`).
- **Compiler** (found on the way): the sharp-corner rule (`sharpCorners`, a gap under a body's width between two Walls' ends) refused the core: its short faces end within 0.7 m of the Deck's front face. Such a gap that a third Wall at those heights closes (crosses it, or holds its middle) is no gap a body can stand in, so the rule now passes it. A loosening only: no Floor that compiled changes.
- **Judge**: a free dais's rules read its outline: convex, on the vertex step, inside its rect (the bounds), against its wall; the odd-metre rule and the step count (0 for a round one) skip what is free; a marker on a free dais stands 1 m inside its top's outline (in place of the rect shrunk by 1 m). A spiral gallery: its Ramp and core inside the Hall, clear of every doorway's lane and of the centre square, and its Deck still covering the doorways on its wall. The `galleries` and `tiers` field rules (a Deck's and a dais's top reached from the Entrance) already test the climb.
- **Byte-identity**: `noFreeVerticals` (`flat.testdata.ts`, inside `noRooms`, so every golden table) takes `daisFree` and `spiralPercent` away. The shipped Tuning moves `DELVER_VERSION` to 30; `freeVerticals.test.ts` pins shipped Floors that hold each shape and asserts the old Floors with the options off.
- **Checks**: `onlyDais(tuning, 'rect' | 'octagon' | 'round')` (every Boss and Treasure Hall that may take a dais takes one of that shape; a round one that does not fit is an octagon) and `onlyGallery(tuning, 'straight' | 'spiral')` (every Hall with room takes a gallery, each with a spiral where it fits), and `--dais` and `--gallery` on `ai-walk` and `camera-check`.
- **Left out** (for later): **ring galleries** along a round inner wall: a ring needs the Hall's corners filled, and it fits a round Hall's wall (Stage 11b), where it belongs; **round pits with a curved step**: the pit's rims are its floor's walls and doorway floors, so a round pit changes the rims, the doorways' floor and the judge's rim rules together, more than this Stage's other shapes; and a round dais with a straight step (its front is a corner, or a face too narrow for the step).

### Result
Done 2026-12-14. `DELVER_VERSION` 30. With `daisFree` and `spiralPercent` absent (`noFreeVerticals`, inside `noRooms`, so every golden table) every Floor is the one before byte for byte (`freeVerticals.test.ts` asserts it plan by plan with the picks off or at 0); `freeVerticals.test.ts` pins six shipped Floors, two of each shape.
- **Landed**: octagonal and stepped round daises (Boss and Treasure Halls) and the half-turn spiral Ramp round a core up to a gallery's Deck. **Left for later**, as the Design says: ring galleries (Stage 11b's round Halls), round pits with a curved step, a round dais with a straight step.
- **Calls made on the way** (the Design above is updated to them): the octagon's cut is 1 m (a 1.5 m cut left the step's skirt 0.5 m from it, which the sharp-corner rule refuses); round daises are for Treasure Halls too (Boss Halls nearly always hold a Boss-preferred drawn room), so the top is 5.5 m round and the rings 0.75 m treads; the spiral's Deck is 3 m deep (at 4 m no half turn kept off the centre square) and none goes with a wrap; a **pier** (a rect Platform under the Ramp's head and the core's flat side) stands where the Deck stops, so no face stands on the Deck's even-metre front line through the fields' dots (`source.test.ts`'s dots check found it); the core's centre is 8 m from the far corner, an odd metre, off the dots, and the outer side's end corners are squared, both because a sliver of floor beside the Ramp's head was walked to by Soldiers but never reached by the navmesh (found by `ai-walk`). The Fight Hall's Deck post stands at the middle of the Deck's depth (1.5 m in on a spiral's, 2 m as before on a straight one: found by review).
- **Compiler**: the sharp-corner rule passes a gap a third Wall closes, one that crosses the gap inside its ends or runs along it and stands over the floor there as both Walls do (the core's small faces beside the pier). Review found the first cut too loose (a polyline's next leg meeting the gap's end, a kerb or a Wall overhead closed it); `freeWalls.test.ts` now refuses those. A loosening only: no Floor that compiled before changes.
- **Shipped** (seeds 1 to 20, Floors 1 to 9): 61 daises, 21 octagonal and 14 round; 478 galleries, 5 spirals. A spiral needs a Hall deep enough that its half turn keeps off the centre square, and a Deck still long enough beside the pocket, so few take one. **For the playtest**: if spirals should be common, a later Stage can let the half turn stand off the centre line in deeper Halls, or narrow `CENTRE_CLEAR` for it.
- **Checks**: `npm run ai-walk -- --seeds 1-20 --floors 1,5,9` with `--dais octagon` and `round` (1120 legs arrived each), `--gallery spiral` (1108) and shipped (1105): 60 Floors each, 0 problems. The AI walked from each forced spiral's pocket up its Ramp to its Deck on every one over seeds 1 to 20 and Floors 1 to 9: 26 of 26 arrived, each through the Ramp's middle heights, in 2.4 to 3.1 s (about 0.9 of its route's time). `npm run camera-check` on the same Floors: no clip deeper than 0.1 m in any (octagon, round and shipped 37 shallow views at 6 places, spiral 32 at 6, all Hall or Passage walls, as before). Build and navmesh, 30 Floors each forced: straight galleries 0.64 s mean (worst 1.76), spiral 0.64 (1.53); rect daises 0.67 (1.89), octagon 0.64 (1.82), round 0.65 (2.06): within the noise. `npm run typecheck` clean, `npm test` 4493 passed, `npm run test:slow` 78 passed (27 files) once the Warband soak's Platform watcher read a free dais's outline and its rings (it tested the dais's rect, so it flagged a Fighter on the floor beside an octagon's cut corner); the soak alone then passes (24 of 24).

## Part C: free Hall shapes (Level 2)
Halls and Passages themselves stop being rectangles. Still no overlap seen from above.

### Stage 9: polygon Enclosures
- `outline` on Enclosure: its floor and roof are the outline's pieces, and a Wall stands on each edge. `doors` is keyed by edge index (a doorway centred on the edge, as on a rect's side) as well as by side.
- Shared Walls where two Enclosures' edges lie on one line, as rect Enclosures share them now. A rect Passage meets a polygon Hall at a doorway on an axis-aligned edge (Stage 11 keeps one there), so Stages 9 to 11c need no angled Passage.
- Render: Enclosure walls drawn outside an outline (`outsideEnclosure`), mitred at every corner so no gap shows, and roofs over outlines. The camera collider takes the same drawn walls.
- **Done**: in the Map Editor, a 16-sided room with four doorways and an octagonal room joined to rect Passages pass the checks and Walk the AI.

### Stage 10: the Floor Map and minimap draw outlines
- `DelverMapRect` grows an optional outline, and `floorMapView.ts` and `minimap.ts` draw it (rects still draw as now). Reveal is unchanged: one bit per Hall and Passage.
- Done before any Floor has a polygon Hall, so Stage 11a ships with its map.
- **Done**: the map draws a hand-built Floor of polygon Halls correctly in every reveal state.

### Stage 11a: octagonal Halls from the planner
- A new Hall shape in `planner/shapes.ts` beside the rect, notched and ring shapes: the octagon, a rect with its four corners cut by whole metres (every corner stays on the metre grid). Its four straight sides keep their lattice doorways, so Passages and the lattice are unchanged. The cut corners are Walls, so the Hall is one convex Enclosure outline.
- The judge on outlines: a feature, marker, drop spot or post inside the outline, with keep-aways measured to the outline's edges, not its box. The planner's no-overlap test on outlines.
- Features inside an octagonal Hall take its inscribed rectangle at first (the rect between its cut corners). Fitting them to the outline is Later.
- Per-tier weight (`shapes.weights`), as Part B's.
- **Done**: `ai-walk` 0 problems; the soak passes; the build within budget.

### Stage 11b: round Halls
- Round Halls of up to 16 sides (the cap), corners from the unit-circle table. The four sides facing the lattice are kept straight and axis-aligned for the doorways.
- What 11a built on outlines carries over. The ring gallery and spiral Ramp of Stage 8 fit a round Hall's wall.
- **Done**: as 11a, and the build time measured against 11a's.

### Stage 11c: irregular (cavern) Halls
- Cavern outlines: a rough ring of convex pieces built from a seeded walk around the centre (no trig: offsets from the corner table), still with straight doorway sides. A concave cavern is several convex Enclosure pieces whose shared edges carry no Wall, so Stage 11c decides how the compiler joins them (an Enclosure group, or open sides) in its Design.
- Third tier only at first (the per-tier weight), as depth asks.
- **Done**: as 11a; Warbands' Formations walk every cavern (`warbandSoak`).

### Stage 12: angled Passages
- A Passage may run on a diagonal between two Halls whose lattice cells are diagonal neighbours, or bend at an angle other than 90°. It is at least the diagonal path width wide.
- A Hall then needs a doorway on an angled edge: a round or octagonal Hall's diagonal edges take doorways.
- No Passage crosses another or any Hall, seen from above.
- **Done**: `ai-walk` 0 problems; Warbands (Formations narrowing to file) walk every angled Passage (`warbandSoak`); the soak passes.

## Risks
- **Sharp corners let bodies through Walls.** Stage 0 measures it. The fallback is the compiler rule (no corner under 90°), which no Delver shape needs: a round Hall's corners are obtuse.
- **Build time.** Round Halls, curved Ramps and round pits add pieces and edges to the O(E²) navmesh pairing, on every Floor, inside the fade. Stage 0 measures it, and edge bucketing is the fix.
- **Warbands on diagonals.** Formations already narrow to one file on 2 m paths. Angled Passages and diagonal causeways must be wide enough for the dots, or Warbands stop at them. The Warbands-reach check catches it and the soak proves it.
- **The faces where raster and vector meet.** The hardest part of the compiler, and the most likely place for a missing Wall (a body walking under a raised floor) or a doubled one. Stage 3 is Opus, with a test per case.
- **The camera.** One ray and a collider of tall Walls only were enough for boxes. Free shapes bring slanted and curved Walls, low solids (wedges, daises) and tight spaces. Stage 1b rebuilds the collider before any of them, and the camera check runs every Stage, as the AI walk does.
- **The judge's bounding rectangles are too coarse.** A round lava pit's box holds floor that the keep-aways then refuse, so Part B may place less lava or cover than wanted. Measured in Stages 6 and 7; true outlines are the fix (Stage 11a needs them anyway).
- **The planner's size.** Part C touches shapes, growth, Passages, the judge and the map: the largest change to the planner since Stage 7. It is split into four Stages for that reason, and Part B may show that Level 1 is enough for a while.

## Answered questions (2026-12-10)
1. **The vertex step's cost.** The user worried that 1/16 m costs performance. It does not: the Simulation only sees corners, and a corner costs the same wherever it lies. What costs is the number of sides, so sides are capped (8 for a pillar, 12 for a pit, 16 for a round Hall) with a budget a Floor, measured in Stage 0. Octagons need only whole metres.
2. **Concave outlines: no.** Outlines are convex. A concave shape is several Brushes, which AI-written rooms and the planner make as easily, and the compiler stays simpler.
3. **Part B's order: cover first**, then lava, then curved Ramps.
4. **Hall shapes: octagonal, then round, then irregular** (Stages 11a, 11b, 11c).
5. **Free shapes grow with depth**, as lava does: per-tier weights, caverns on the third tier first.
6. **No two Floor elements overlap seen from above, ever** (restated for free shapes).
