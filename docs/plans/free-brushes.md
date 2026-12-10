# Free Brushes: polygon, rotated and curved shapes in the Map Editor

Status: **proposed** (2026-12-10). Not started. The open questions at the end need the user's answers before Stage 0.

## Progress
- [ ] Stage 0: spike (the Simulation on free geometry) and the compiler's design
- [ ] Stage 1: free Walls and Rails (polylines and arcs)
- [ ] Stage 2: polygon floors (Floor, Deck, Hazard, Hole)
- [ ] Stage 3: polygon Platforms and the faces along slanted edges
- [ ] Stage 4: free Ramps (rotated and curved)
- [ ] Stage 5: polygon Enclosures (round and angled rooms)
- [ ] Stage 6: free Brushes in drawn rooms (Delver)

## Context
Every map the Map Editor makes is built from axis-aligned rectangles on a 0.5 m grid (`src/map/source.ts`), and Ramps slope along one axis in one of four directions. So every room is a box, every corridor runs north-south or east-west, and there are no round towers, angled walls, diagonal bridges or spiral stairs.

The Simulation does not need this. A Walk Surface is any planar, convex, non-vertical polygon (`checkSurface`, `src/tuning/arena.ts`), and a Wall is any segment. The hand-made Duel Arenas already have non-axis floors: `circle` is one 8 m polygon, and `summit`, `ship` and `chamber` each have a few. The limit lives in the Map Compiler and the editor:
- **The compiler is a raster.** `compileDraft` (`src/map/compile.ts`) paints each Brush's cells into one grid per level, merges each Brush's cells into rectangles for the Walk Surfaces, and finds Walls by comparing a cell's height with its neighbour's (`floorFaces`, `rampSides`, `mergeFaces`). Nothing in it can stand an edge that is not on a cell side.
- **The editor draws, drags and resizes rectangles** (`session.ts`, `ui/topView.ts`). Its Wall and Rail tools already draw any segment, snapped to the grid at each end.

What is unproven:
- **No shipped map has a diagonal Wall.** Every one of the 79 + 52 + 36 Walls in the Arenas above is axis-aligned, and so is every Wall the compiler stands. `pushOutOfWalls` (`src/sim/ground.ts`) pushes a body out of each Wall once, in file order. At a 90° corner one pass is enough. At a sharp corner (two Walls meeting at under 90°) one pass may leave the body inside the first Wall.
- **The navmesh's build pairs every edge with every edge** (`buildNavMesh`, `src/sim/nav.ts`): O(E²). A round room made of 24 small pieces adds many edges.
- **The Crowd walks on 2 m dots** (`battle.crowd.flowCell`, `delver.flowCell`). A diagonal corridor 2 m wide holds no connected row of dots. `walkCheck` would pass it (it traces Walk Surfaces, not dots) while every Squad stops at its mouth.
- **On a one-level map the Crowd stops only at Blocks**, which are axis-aligned boxes (`WallBlock`, `pushOutOfBlocks`). A rotated solid there would let Soldiers walk through it.

## Decisions (proposed)
- **A free Brush is an existing Brush kind with a new shape, not a new kind.** A Floor, Deck, Hazard, Hole, Platform or Enclosure carries either `rect` (as now) or `outline`: a simple polygon (its corners in order, at least 3, no edge crossing another). A concave outline is allowed and the compiler splits it into convex pieces. A Wall or Rail may carry `path` (a polyline) as well as `a`/`b`. A Ramp may be `rect` with `up` (as now), a **rotated Ramp** (`outline` of 4 corners plus the edge that is its foot), or a **curved Ramp** (below). A Block stays `rect` only (see the one-level rule).
- **Curves are stored as corners, never as arcs.** The editor's Circle, Arc and Curved Ramp tools work out the corners with trig and save them. The compiler only sees corners, so its rule "no trig on coordinates" stands and every peer compiles a drawn room to the same bytes. To redraw a circle at another size, the editor keeps the tool's settings beside the corners (`arc: { centre, radius, from, to, segments }`, render-only), as it keeps a material.
- **Free corners snap to a finer step than the grid: 1/16 m** (`grid.vertexStep`, default 0.0625). A circle snapped to 0.5 m is lumpy under about 8 m radius. 1/16 m is exact in binary, so corners stay exact numbers as the grid's are. Rect Brushes keep `grid.step`.
- **The compiler is a hybrid, so old sources compile to the same bytes.** The raster stays exactly as it is for rect Brushes. Free Brushes are compiled as vectors on top of it:
  1. The raster paints and merges the rect Brushes into rectangles as now. Each rectangle becomes a **piece**: a convex polygon at a level, owned by its Brush, with that Brush's place in the paint order.
  2. The free Brushes are applied in paint order. A free Brush at place k **cuts** every piece at its level owned by a Brush before k, then adds its own convex pieces. A rect piece owned by a Brush after k cuts it in turn.
  3. **A cut is half-planes only.** A convex piece minus a convex cutter is at most n convex pieces (one per cutter edge: the piece, outside that edge, inside every edge before it). No polygon library, only `+ − × ÷` on doubles, so it is deterministic on every peer. Each new edge lies exactly on the cutter's edge line, so the navmesh's walk Links find them (its collinearity tolerance is 1 mm).
  4. **Faces (Walls under raised edges) are found from the pieces**, not the cells, wherever a free Brush touches. Each piece edge that no piece at its own level shares is a boundary. Along it, the piece beyond at another level decides: higher by more than a step stands a face owned by the higher Brush, a floor beyond that continues under it (a Deck) stands nothing, and nothing beyond warns "open edge over nothing". The raster's faces stay along every cell side no free Brush touches.
  5. A source with no free Brush never enters steps 2 to 4, so the ported Fort's source, every drawn room and every generated Delver Floor compile to the same bytes. `DELVER_VERSION` does not move until a drawn room uses a free Brush.
- **Slivers are merged, not dropped.** Cutting can leave pieces a few centimetres wide where a cutter's edge passes close to a cell corner. The compiler merges a sliver into a neighbour at the same level whenever the union is convex, and warns of any piece under `levels.ts`'s trace step (0.25 m) across that it cannot merge.
- **The Simulation is unchanged unless Stage 0 shows it must change.** If push-out at sharp corners fails, the fix (push out until nothing moves, at most a few passes) changes outcomes, so it needs an amendment to ADR 0006 and a Tuning Data hash change. Rather than allow every angle, the first answer is a compiler rule: **two Walls that meet at under 90° (seen from inside) are refused.** Stage 0 decides which.
- **The one-level rule:** a free Brush that stands a solid (a polygon Platform, a free Wall or Rail meant to stop Soldiers) needs a map with levels, as a Platform already makes one. A Block stays a rectangle. Soldiers on one-level maps pass through Walls exactly as they do today; this plan does not change that.
- **Crowd paths:** the editor's checks gain **"Squads can reach every destination"**: the destination fields' dots are connected wherever `walkCheck` says the map is. A free corridor at an angle needs about 3 m (a 2 m cell × √2) to hold a connected row of dots. This is a check, not a compiler rule, so a map may still be drawn and looked at before it passes.
- **Curved Ramps are triangle strips.** A slice of a ring rising between its two radial edges is not planar (its two edges are horizontal at different heights and not parallel). So each slice is two triangles, each planar. `stairs` is set on each as on a straight Ramp. Its open sides get the stepped skirt as a straight Ramp's do (per segment), and none has a rail unless the Brush asks for one (the Delver's "Ramps have no side walls" stands).
- **Mirror mode and room frames take free Brushes as they are.** A half turn negates both coordinates and a room frame negates and swaps, so free corners stay exact and twins stay twins.
- **The Delver generator stays rectangular.** Round Halls from the planner are out of scope (144 places in the planner and judge read a Brush's `rect`). Drawn rooms may use free Brushes (Stage 6), and the judge reads each by its bounding rectangle, which is the safe side for every keep-away rule (lava from the centre, from doorways, from markers).

## Glossary (proposed, for `CONTEXT.md` with the code that makes it true)
- **Free Brush**: a Brush shaped by an `outline` (a polygon), a `path` (a polyline) or a curved Ramp's slices, rather than by a `rect` on the grid. _Avoid_: custom brush, shape.
- **Outline**: a free Brush's corners in order, a simple polygon seen from above. _Avoid_: polygon (for the data), points.
- **Piece**: a convex polygon at one level, owned by a Brush, as the compiler cuts and joins them before they become Walk Surfaces. _Avoid_: cell, chunk (a cell is the raster's).

## How it fits the existing code
- `src/map/source.ts`: `outline`, `path`, the rotated and curved Ramp forms, `grid.vertexStep`, and their parse rules (simple polygon, corners on the vertex step, inside the field, at least 3 corners, no zero-length edge). `MAP_SOURCE_VERSION` stays 1: every new key is optional.
- `src/map/pieces.ts` (new, pure): convex decomposition of a simple polygon (ear clipping, then merging neighbours while convex, every tie by corner index), the half-plane cut, sliver merging, and the boundary walk for faces. Unit-tested on its own.
- `src/map/compile.ts`: after `paint` and `walkSurfaces`, if any Brush is free, hand the rectangles to `pieces.ts` and rebuild the Walk Surfaces and the faces where free Brushes touch. Ids stay readable: `WALK_<brush>_<n>` as now, `WALL_<brush>_e<n>` for a face along a free edge.
- `src/render/mapModel.ts`: already draws any Walk Surface polygon and any Wall line. Changes: a Platform's side and a Deck's slab along a slanted edge, and a curved Ramp's wedge.
- `src/mapEditor/session.ts`: edits on corners (move a corner, add one on an edge, remove one), rotate a Brush (a rect Brush turned by any angle becomes an outline), and the arc settings. Each edit is one undo step and goes through `parseMapSource` as now.
- `src/mapEditor/ui/topView.ts`: the Polygon, Circle, Arc Wall and Curved Ramp tools, corner handles, and a snap readout showing which step is in use.
- `src/mapEditor/checks.ts`: the Squads-reach check, sharp corners, and slivers.
- `src/tuning/delverRooms.ts` (Stage 6): the room parser's even-metre rule applies to rect Brushes. A free corner snaps to the vertex step, and the room's doorways and walls are unchanged.

## Working rules for every Stage
- **Deterministic and pure where it feeds the Simulation.** No trig in the compiler, no `Math.random`, every tie broken by Brush order then corner order. The same source always compiles to the same bytes.
- **Byte-identity.** Every existing source (`docs/plans/map-editor/fortport.source.json`, every drawn room, and the Delver golden Floors) compiles to the same bytes at the end of every Stage. A test pins it.
- **Check with the AI, not by playing.** For each Stage's showcase map: the editor's checks, **Walk the AI** (`navWalk.ts`), and the Squads-reach check. For drawn rooms (Stage 6): `npm run room-check -- --all` and `npm run ai-walk -- --piece room`.
- **Gates.** `npm run typecheck` and `npm test` clean at the end of every Stage, plus `npm run test:slow` where a Stage touches Battles or Delver Floors.
- **Style.** Match the repo's comment style (domain words from `CONTEXT.md`).

## How to run each Stage
As `map-editor.md`: one fresh chat per Stage, `/code-review` at `high` on the Stage's diff before its commit, stop at the Stage's "Done", write its `### Result`, tick it under Progress, push, and stop for a playtest. Opus for Stages 0, 2, 3 and 4 (geometry); Sonnet for 1, 5's editor work and 6.

## Stage 0: spike and the compiler's design
Measure what the Simulation does with free geometry before building on it. Nothing ships.
- **Sharp corners.** Hand-write Arenas with two Walls meeting at 90°, 60°, 45° and 30°. Run Fighters into the corner at walk, sprint, a Kick's push and a Knockdown's Slide. Run Soldiers into it on a layered Battle map. Record whether any body ends up on the far side. Decide between the compiler's "no corner under 90°" rule and a push-out change (an ADR 0006 amendment).
- **Navmesh budget.** Build the navmesh for a 24-sided round room (24 pieces), a 32-slice curved Ramp and a field of 200 free pieces. Compare with ADR 0014's 250 ms and the Delver's build budget. If the O(E²) pairing is the cost, bucket edges by line (the Links come out the same, so no hash change).
- **Fields on diagonals.** Diagonal corridors at 2, 2.5, 3 and 4 m, at 45° and at 30°. Find where the dots stay connected. That sets the width the Squads-reach check expects.
- **The cut.** Prototype `pieces.ts` on a circle over a rect floor and on a Hole cut through a circle. Count pieces and slivers. Check that the navmesh joins every piece (`navProbe`) and that `walkCheck` passes.
- **Done**: a `### Result` with the corner verdict, the measured costs, the corridor width and the cut's piece counts, and the open questions answered.

## Stage 1: free Walls and Rails
Cheapest first. The source already takes a diagonal Wall, so this is the editor plus the Stage 0 verdict.
- `path` on Wall and Rail: a polyline, compiled to one segment per leg (`WALL_<brush>_<n>`).
- Editor: the Wall and Rail tools draw polylines (click per corner, double-click to end). An **Arc Wall** tool takes a centre, a radius, two angles and a segment count. Corner handles, and a rotate handle on any segment Brush.
- The sharp-corner rule (or the push-out change) from Stage 0.
- Render: Wall boxes along a slanted line, with closed joints at the polyline's corners.
- **Done**: a showcase map with an angled curtain wall and a round tower's wall (open floor inside) passes the checks and Walk the AI.

## Stage 2: polygon floors
- `outline` on Floor, Deck, Hazard and Hole. `pieces.ts`: decomposition, the half-plane cut, slivers. The compiler's vector pass for these four kinds (they stand no faces of their own but cut each other and rect floors).
- Editor: the Polygon tool (click corners, close on the first), the Circle tool (centre, radius, segments) and rotate (a rect Brush becomes an outline). Corner editing.
- Checks: slivers, and the Squads-reach check.
- **Done**: a round lava pool, a diagonal bridge Deck and a hexagonal courtyard floor on the showcase map. Byte-identity holds.

## Stage 3: polygon Platforms and slanted faces
- `outline` on Platform: its top is a piece at its level, it cuts the floors under it, and faces stand along its slanted sides. The boundary walk for faces where free pieces meet rect pieces and each other.
- Render: Platform sides and Deck slab edges along slanted lines.
- **Done**: an octagonal tower base (a Platform), a raised diagonal causeway and a stepped round dais pass the checks and Walk the AI, with no body walking under a raised edge.

## Stage 4: free Ramps
- **Rotated Ramp**: 4 corners (a rectangle at any angle) and its foot edge. One planar quad.
- **Curved Ramp**: a centre, inner and outer radius, from-angle, to-angle, `lo`, `hi` and a segment count, saved as its slices' corners with the settings beside them. Each slice is two triangles.
- Stepped skirts and optional rails per segment. The "Ramps overlap" and "Platform through a Ramp" rules (`checkBrushes`) tested on outlines (any piece overlapping), not rects.
- Render: wedges under rotated and curved Ramps.
- **Done**: a spiral stair round a tower (a curved Ramp of at least 270°) and a diagonal ramp up a wall pass Walk the AI up and down. The Crowd climbs both (the Squads-reach check), and a Fighter's feet stand on the treads.

## Stage 5: polygon Enclosures
- `outline` on Enclosure: its floor and roof are the outline's pieces, and a Wall stands on each outline edge. `doors` is keyed by edge index (the edge's middle, as a rect's side is), instead of `n`/`e`/`s`/`w`.
- Shared Walls between Enclosures edge to edge where their edges lie on one line, as rect Enclosures share them now.
- **Done**: a round room (16 sides) with two doorways and an angled corridor joining two rect rooms pass the checks and Walk the AI.

## Stage 6: free Brushes in drawn rooms (Delver)
- The room parser allows free Brushes. Their corners are on the vertex step, and frames transform them exactly.
- The planner and judge read a free Brush by its bounding rectangle. A free lava pool is a free Hole plus its Hazard on the same outline (the rule a rect pool has today).
- Room mode in the editor: the free tools work there.
- One new drawn room as the showcase (a round arena with a spiral ramp to a ring gallery, for example). It is weighted in like any room.
- `DELVER_VERSION` moves only if a shipped room uses a free Brush.
- **Done**: `npm run room-check -- --all` is clean, `npm run ai-walk -- --seeds 1-12 --floors 1,5,9 --piece room` has 0 problems, and the 500-Floor soak passes.

## Risks
- **Sharp corners let bodies through Walls.** Stage 0 measures it. The fallback is a compiler rule (no corner under 90°), which costs some shapes (a V-shaped wall end) but changes no Simulation rule.
- **Navmesh build time.** A round room's 24 pieces and a curved Ramp's 64 triangles add edges to an O(E²) pairing. Delver Floors are built in the fade (0.6 to 0.8 s mean, 2 s cap). Bucketing edges is the fix and keeps Links identical.
- **Crowd dots on diagonals.** A free corridor can pass `walkCheck` and still stop every Squad. The Squads-reach check catches it in the editor. Free Brushes in drawn rooms need it before they ship.
- **Slivers.** Cutting can make tiny pieces. Merging handles most. The warning catches the rest, and `navProbe` shows whether anything became unreachable.
- **The faces where raster and vector meet.** This is the hardest part of the compiler and the most likely place for a missing Wall (a body walking under a raised floor) or a doubled one. Stage 3 is Opus and is tested with the existing "nobody walks under a raised floor" checks plus a test per free-against-rect case.

## Open questions
1. **What is it for first?** Battle maps, Delver drawn rooms, or both? If drawn rooms matter most, Stage 6's room-mode work could come right after Stage 2.
2. **Round rooms (Stage 5): wanted?** Polygon Enclosures with doorways on any edge are the biggest single change to the editor's room model.
3. **Smoothness:** is a 1/16 m vertex step right, or are corners on the 0.5 m grid enough? The coarser step is simpler but makes small circles lumpy.
4. **Concave outlines:** allowed and split by the compiler (proposed), or convex only (simpler, and an L-shape is two Brushes)?
5. **The generator:** should round or angled Halls from the planner itself come after this plan (a later Delver Stage), or are drawn rooms enough?
