# Map Editor v2: shapes beyond boxes, a better look, a faster workflow

> Status: proposed (2026-11-30). Nothing built. Replaces the idea of forking AiWorldEd (see Decisions).

## Context
The Map Editor (`docs/plans/map-editor.md`, Stages 0 to 6 done) edits a **Map Source** of axis-aligned **Brushes** on a 0.5 m grid in a 2D top view, and a pure compiler (`compileMap`) turns it into a Battle map checked by `parseBattleMap` and `walkCheck`. It is deterministic and the game can never be handed a map it refuses.

The user wants three things it lacks: **shapes beyond boxes**, a better **look and texturing**, and a faster **workflow**. They looked at [AiWorldEd](https://github.com/Henry00IS/AiWorldEd) (MIT, Three.js + TypeScript, about 460k lines in 4,360 files, written by AI under a house style of snake_case files, 20-line functions and no inline comments).

## Decisions
- **Port ideas, not the code base** (the user's call, 2026-11-30). AiWorldEd is a free-form CSG mesh editor; the game's contract is Walk Surfaces and Walls. Forking it would mean keeping a 460k-line editor, in a different style and on bun and TypeScript 7, in step with this game, and then writing the same bridge anyway. The Map Editor's session, undo, mirror mode, checks, play-test and Lobby stay.
- **The game already allows more than the editor draws.** A `WalkSurface` is any planar, convex, non-vertical polygon, and a `WallSegment` is any segment on the ground (`src/tuning/arena.ts`). Only the compiler's grid raster (rectangles, four compass sides) limits the shapes. So "beyond boxes" is a compiler and editor change, not a Simulation one.
- **Keep the Map Source as the saved truth, and keep the compiler pure and deterministic.** New Brushes are added to it (versioned, old sources compile to the same bytes), not a baked mesh.
- **Take AiWorldEd's ideas that fit**, listed under Stages. Anything copied keeps its MIT notice (`LICENSE` text in the file header and in `docs/third-party.md`).

## Progress
- [ ] Stage 0: spike, polygon floors and angled walls in the compiler (pure, no UI)
- [ ] Stage 1: 3D editing in the viewport (select, move, resize with gizmos and snapping)
- [ ] Stage 2: shape generators (stairs, arch, column, circle and polygon room, curved wall)
- [ ] Stage 3: the look (texture per face, UV tweak, imported props)
- [ ] Stage 4: workflow (multi-select, copy and paste, align and distribute, snap to other Brushes, clip plane)

## Stage 0: polygons and angles in the compiler
**Model**: Opus (geometry).
- A **Polygon** Brush: a convex floor at a height (corners on the grid, in order), and a **Slab** Brush for a polygon Platform. Non-convex input is split into convex parts by a pure ear-clip then Hertel-Mehlhorn merge, tie-broken by corner order.
- Walls and Rails take any two grid points (not only axis-aligned); Enclosures may be rotated by 45 degrees first.
- The raster is kept for axis-aligned Brushes (so every current source compiles to the same bytes); a polygon is clipped against the raster output by exact integer arithmetic on the grid, never floats, so neighbouring edges still share corners exactly (the navmesh needs it).
- **Done**: tests for an octagonal room, a diagonal corridor and a circle-ish pit; each passes `walkCheck`; a whole AI Battle runs on a sample using them; every existing source compiles to identical JSON.
- Open question for the spike: how the face rule (Walls where the ground beside a floor is a step higher) generalises to polygon edges.

## Stage 1: 3D editing
**Model**: Sonnet. Today `view3d.ts` shows the map; the top view edits it.
- Pick and drag Brushes in the 3D view with a translate, scale and rotate gizmo, snapped to `grid.step` (AiWorldEd's `transform/gizmo`, `snap` modules are the reference).
- Height is editable by dragging a face up or down, snapping to `levels`.
- Top view stays; both write through `MapEditorSession`.
- **Done**: the sample source can be rebuilt in the 3D view alone.

## Stage 2: shape generators
**Model**: Sonnet. Each generator emits ordinary Brushes (so the compiler needs nothing new beyond Stage 0).
- Stairs (a run of Platforms or a stepped Ramp that matches `stairCount`), arch (two Platforms and a lintel), column, circle or n-gon room, curved wall (a polyline of Walls), spiral stair. AiWorldEd's `generator` and stairs/arch/column tools are the reference.
- **Done**: each is one click, undoes as one step, and its output compiles and passes `walkCheck`.

## Stage 3: the look
**Model**: Sonnet. Render-only, never in the compiled map or the Tuning Data hash (as Stage 5 of the first plan).
- A texture per Brush face, not only per Brush (`material` stays as the default), with a small UV offset, scale and rotation panel (AiWorldEd's `texture/uv` is the reference).
- Import a GLB prop (a pillar, a statue) as a render-only prop beside trees and crates.
- **Done**: a map can be given a hand-painted look and the generated model and the Blender-free path both still work.

## Stage 4: workflow
**Model**: Sonnet.
- Multi-select, copy and paste (mirror mode keeps twins), align and distribute, snap to another Brush's edges and corners, a clip plane that splits a Brush in two, a vertex-snap ruler.
- Keyboard shortcuts matching AiWorldEd's where they do not clash with the Map Editor's.
- **Done**: a usability pass by the user, who names what is still clumsy.

## What is not here
- CSG Union, Subtract and Intersect on arbitrary meshes. Hole already cuts a Platform; free-form mesh booleans would need a mesh-to-Walk-Surface baker and lose the Brush source. Revisit only if Stage 0 to 2 leave a shape they cannot make.
- Real-time collaboration, an MCP server, FBX and OBJ import and export, terrain. Not needed for the game.

## Working rules
As `docs/plans/map-editor.md`: pure and deterministic where it feeds the Simulation, no `Math.random` or trig on coordinates in the compiler, `npm run typecheck` and `npm test` clean at the end of each Stage, a `/code-review` before the commit, and stop at each Stage's "Done" for a playtest.
