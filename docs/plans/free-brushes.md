# Free Brushes: polygon, rotated and curved shapes for Delver Floors

Status: **agreed** (2026-12-10, the user's answers below). Not started.

## Progress
Part A, the compiler and editor:
- [ ] Stage 0: spike (the Simulation on free geometry) and the compiler's design
- [ ] Stage 1: free Walls and Rails (polylines and arcs)
- [ ] Stage 1b: the camera (collider from the drawn model, a lookup grid, several rays, the near Fighter faded)
- [ ] Stage 2: polygon floors (Floor, Deck, Hazard, Hole)
- [ ] Stage 3: polygon Platforms and the faces along slanted edges
- [ ] Stage 4: free Ramps (rotated and curved)

Part B, free features inside rectangular Halls (Level 1):
- [ ] Stage 5: free Brushes in drawn rooms
- [ ] Stage 6: angled cover and octagonal pillars
- [ ] Stage 7: round and winding lava
- [ ] Stage 8: curved Ramps, ring galleries and round daises in Halls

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
- **A free Brush is an existing Brush kind with a new shape, not a new kind.** A Floor, Deck, Hazard, Hole, Platform or Enclosure carries either `rect` (as now) or `outline`: a **convex** polygon (its corners in order, at least 3). A concave shape (an L, a cavern's bulge) is several Brushes edge to edge, which the planner and the scripts that write drawn rooms do without trouble; the compiler then needs no decomposition (the user's call, 2026-12-10). An Enclosure's outline is the exception in Stage 11c, decided there. A Wall or Rail may carry `path` (a polyline). A Ramp may be `rect` with `up` (as now), a **rotated Ramp** (4 corners plus its foot edge) or a **curved Ramp** (below). A Block stays `rect` only.
- **Curves are stored as corners, never as arcs.** The editor's tools, and the planner, work out the corners and save them. The compiler only sees corners, so its rule "no trig on coordinates" stands. **The planner may not use trig either**: every peer plans a Floor from the seed, so a round Hall's corners come from a fixed table of unit-circle corners (exact numbers, stored in the code), scaled by whole metres.
- **Free corners snap to 1/16 m** (`grid.vertexStep`, 0.0625). A circle on the 0.5 m grid is lumpy under about 8 m radius. 1/16 m is exact in binary, so corners stay exact numbers as the grid's are. **The step costs nothing at run time**: the Simulation never sees a grid, only corners, so a corner at 3.0625 costs what a corner at 3 does. Octagons need no fine step at all: cut corners of whole metres keep every corner on the metre grid.
- **The cost is the number of sides, so it is capped.** Every side is an edge in the navmesh's pairing, a Wall to push out of and a face to draw. The caps (Tuning, measured in Stage 0): a pillar 8 sides, a lava pit 12, a round Hall 16, a curved Ramp's slice at most every 22.5° (16 to a full turn), and a budget of free sides per Floor that the planner keeps under. Octagons first (Stage 11a) are the cheap end: 8 sides, 4 of them the rect's.
- **The compiler is a hybrid, so old sources compile to the same bytes.** The raster stays as it is for rect Brushes. Free Brushes are compiled as vectors on top of it:
  1. The raster paints and merges the rect Brushes into rectangles as now. Each rectangle becomes a **piece**: a convex polygon at a level, owned by its Brush, with that Brush's place in the paint order.
  2. The free Brushes are applied in paint order. A free Brush at place k **cuts** every piece at its level owned by an earlier Brush, then adds its own convex pieces. A rect piece owned by a later Brush cuts it in turn.
  3. **A cut uses half-planes only.** A convex piece minus a convex cutter is at most n convex pieces (one per cutter edge: the piece outside that edge and inside every edge before it). No polygon library is used, only `+ − × ÷` on doubles, so it is deterministic on every peer. Each new edge lies exactly on the cutter's edge line, so the navmesh's walk Links find them (its collinearity tolerance is 1 mm).
  4. **Faces (Walls under raised edges) are found from the pieces**, not the cells, wherever a free Brush touches. A piece edge that no piece at its own level shares is a boundary. Along it, the piece beyond at another level decides: higher by more than a step stands a face owned by the higher Brush, a floor that continues under it (a Deck) stands nothing, and nothing beyond warns "open edge over nothing". The raster's faces stay along every cell side no free Brush touches.
  5. A source with no free Brush never enters steps 2 to 4. Every drawn room, every generated Floor and the ported Fort compile to the same bytes, and `DELVER_VERSION` moves only when a Stage puts free shapes on Floors.
- **Slivers are merged, not dropped.** Cutting can leave pieces a few centimetres wide. The compiler merges a sliver into a neighbour at its level wherever the union is convex, and warns of any piece under `levels.ts`'s trace step (0.25 m) across that it cannot merge.
- **The Simulation is unchanged unless Stage 0 shows it must change.** If push-out at sharp corners fails, the first answer is a compiler rule: **two Walls that meet at under 90° (seen from inside) are refused.** Only if that costs shapes the Delver needs, push-out changes (push out until nothing moves), which needs an amendment to ADR 0006 and a Tuning Data hash change.
- **Every AI path is at least 2 m wide on the axes and 3 m on a diagonal.** A diagonal path holds a connected row of 2 m dots only from about 2.83 m (2 m × √2). Stage 0 measures the exact width. A new check, **"Warbands reach every destination"** (the fields' dots are connected wherever `walkCheck` says the Floor is), runs in the editor, in Check room and in the judge.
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
- **Free Brush**: a Brush shaped by an `outline` (a polygon), a `path` (a polyline) or a curved Ramp's slices, rather than by a `rect` on the grid. _Avoid_: custom brush, shape.
- **Outline**: a free Brush's corners in order, a convex polygon seen from above; in Part C, also a Hall's or Passage's. _Avoid_: polygon (for the data), points.
- **Piece**: a convex polygon at one level, owned by a Brush, as the compiler cuts and joins them before they become Walk Surfaces. _Avoid_: cell, chunk (a cell is the raster's).

## How it fits the existing code
- `src/map/source.ts`: `outline`, `path`, the rotated and curved Ramp forms, `grid.vertexStep`, and their parse rules (a convex polygon, corners on the vertex step, inside the field, no zero-length edge). `MAP_SOURCE_VERSION` stays 1: every new key is optional.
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

### Stage 1: free Walls and Rails
- `path` on Wall and Rail: a polyline, one segment per leg (`WALL_<brush>_<n>`).
- Editor: polyline drawing, the Arc Wall tool (centre, radius, two angles, segments), corner handles, rotate.
- The sharp-corner rule (or the push-out change) from Stage 0.
- Render: Wall boxes along slanted lines, closed at the polyline's corners.
- **Done**: a test map with an angled wall and a round wall around open floor passes the checks and Walk the AI.

### Stage 1b: the camera
Before any free floor or Ramp, so every later Stage is checked against the camera it will ship with.
- The collider built from `mapModel`'s drawn solids for compiled Arenas (decision 2), bucketed in a 2D grid (1), five rays (3), eased letting out (4), and the near Fighter faded (5).
- `npm run camera-check` and the Map Editor's camera check, as above.
- **Done**: the Stage 0 baseline's clips are fixed or explained (a clip the game accepts is listed as a note, not a warning); a ray costs no more on seed 3, Floor 9 than on seed 1, Floor 1; a frame's camera costs under 0.2 ms with five rays.

### Stage 2: polygon floors
- `outline` on Floor, Deck, Hazard and Hole (convex). `pieces.ts`: the cut, slivers. The vector pass for these four kinds.
- Editor: the Polygon tool (refuses a concave outline), the Octagon and Circle tools (sides capped) and rotate (a rect Brush becomes an outline). Corner editing.
- Checks: slivers and Warbands-reach.
- **Done**: an octagonal and a 12-sided lava pool (a Hole plus its Hazard, as a room's rect pool is), a diagonal Deck, and an L of two convex floors. Byte-identity holds.

### Stage 3: polygon Platforms and slanted faces
- `outline` on Platform: its top is a piece at its level, it cuts the floors under it, and faces stand along its slanted sides. The boundary walk wherever free pieces meet rect pieces and each other.
- Render: Platform sides and Deck slab edges along slanted lines.
- **Done**: an octagonal Platform, a raised diagonal causeway and a stepped round dais pass the checks and Walk the AI. No body walks under a raised edge (a test for each free-against-rect case).

### Stage 4: free Ramps
- **Rotated Ramp**: one planar quad at any angle. **Curved Ramp**: centre, inner and outer radius, from-angle, to-angle, `lo`, `hi` and segments, saved as corners with the settings beside them; each slice two triangles.
- Skirts per segment. `checkBrushes`'s overlap rules (Ramp with Ramp, Block with Ramp, Platform through a Ramp) on pieces, not rects.
- Render: wedges under rotated and curved Ramps.
- **Done**: a spiral of at least 270° around a Platform and a diagonal ramp up a wall. Walk the AI goes up and down both, the Warbands-reach check passes, a Fighter's feet stand on the treads, and the camera check finds no clip on either (going up and coming down the spiral, the eye stays out of the turn above and the wedge below).

## Part B: free features inside rectangular Halls (Level 1)
A Hall stays a rectangle: its walls, doorways, Passages, Floor Map and minimap are unchanged. What stands inside it may be free. The judge reads each free feature by its bounding rectangle.

### Stage 5: free Brushes in drawn rooms
- The room parser (`src/tuning/delverRooms.ts`) allows free Brushes, with corners on the vertex step. Its even-metre rule stays for rect Brushes and for the room's walls and doorways.
- The judge reads them by their bounding rectangles. Check room and `ai-walk` run the Warbands-reach check.
- Room mode in the Map Editor gets the free tools.
- Two new drawn rooms as the showcase, one of them Boss-preferred (for example a round arena with a spiral ramp to a ring gallery, and a round throne dais over a lava moat).
- **Done**: `npm run room-check -- --all` clean, `npm run ai-walk -- --seeds 1-12 --floors 1,5,9 --piece room` 0 problems, the soak passes.

### Stage 6: angled cover and octagonal pillars
First in Part B (the user's call, 2026-12-10). For stealth: cover at odd angles gives blind spots that the 120° view cones leave.
- Octagonal pillars (8 sides, the round pillar's cap), rotated square pillars, and short angled wall pieces (broken walls, a Rail or a waist-high Wall) as options in the pillar and cover pickers (`planner/features.ts`).
- `WALL_GAP`, `MARKER_KEEP` and the doorway lanes on the bounding rectangle.
- A measure of the effect on stealth: over a set of Floors, how much of each Hall is outside every guard's view cone, before and after.
- Per-tier weights: few on the first tier, most on the third.
- **Done**: `ai-walk` 0 problems, the sight measure recorded, the soak passes.

### Stage 7: round and winding lava
For knockback fights: an enemy kicked or Slid near a curved bank has no corner to brace against.
- Octagonal and round lava pits (8 or 12 sides), lava rivers that bend (a polyline with width), and curved edge troughs, as new options in `planner/lava.ts` beside the rect ones.
- Bridges and causeways may cross a river on the diagonal (at least the diagonal path width).
- The judge's lava rules (`LAVA_KEEP`, `LAVA_CENTRE`, aprons, lanes) on the bounding rectangle at first. If that leaves too little lava, test the true outline instead.
- **Done**: `ai-walk --piece cross` and `--piece lava` (whatever the Stage names it) 0 problems; the share of lava per Hall measured against the rect lava's.

### Stage 8: curved Ramps, ring galleries and round daises
For fights on slopes and rings.
- A spiral ramp around a pillar up to a gallery Deck, a ring gallery along a round inner wall (where the Hall's corners are filled), round and stepped round daises, and round pits with a curved step, as options in the verticality pickers (`planner/daises.ts`, `galleries.ts`, `levels.ts`).
- The Jump shortcut rule (`JUMP_SHORTCUT_CAP`) holds: a ring Deck's open edge is a 2 m drop and a shortcut up.
- **Done**: `ai-walk` 0 problems (Walk the AI climbs every curved Ramp), the build time within budget, the soak passes.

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
