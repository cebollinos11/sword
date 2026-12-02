# Refactor: structure and code smells — staged plan

## Progress
- [x] Stage 0: the Floor dimensions and `runPick` in leaf modules, the import layering test (`src/layering.test.ts`)
- [x] Stage 1: no runtime import cycles (`sim/ground.ts`, `src/map/`, `sim/warbandAware.ts`, `actions/start.ts`, `play/statsText.ts`; the cycle guard)
- [x] Stage 2: one copy of each small thing (2a, the bench prototype; 2b, `src/math.ts`)
- [x] Stage 3: one validation toolkit (`src/validate.ts`; the Lobby, replay and wire checks ported)
- [x] Stage 4: `planFloor` as a builder (`sim/delver/planner/`, `lattice.ts`, `geometry.ts`)
- [x] Stage 5: `startGame` as an explicit Screen state (`play/screen.ts`, `duelScreen`, `floorScreen`, `battleMatch`, `lobbyFlow`, `menuScene`)
- [x] Stage 6: `RuleAi` split by concern (`controllers/ai/`, `AiContext`, `decide` in phases)
- [x] Stage 7: `startMapEditor` split by panel (`mapEditor/ui/`: `editorUi`, `checks`, `files`, `menus`, `folders`)
- [ ] Stage 8: hygiene (long parameter lists, other long functions, stage comments, test fixtures). Ongoing; done so far: the
  determinism test, `controllers/testFixtures.ts`, `killXp` and `warbandDrops`, and the long Simulation, generator and Tuning
  Data functions split by phase (`thinkWarband`, `parseTuningData`, `parseDelver`, `parseBattle`, `compileDraft`, `stepBubbles`,
  `stepCrowd`, `stepSquads`, `stepDelver`, `judgeFields`, `placeLava`, `jumpLinks`); `solveSkeleton` and `thinkWarband` stay whole on
  purpose (see the stage), and no other Simulation, generator or Tuning Data function is over 200 lines

## Context
The code base has strict TypeScript, almost no `any`, a deterministic Simulation and little copy-paste. Its debt is in its
shape: three functions over 1,000 lines each, a 2,165-line AI class, import cycles through the Simulation, and a few
helpers written several times. This plan pays that down in stages. Each stage can ship alone and leaves the behaviour
exactly as it was.

**Rules for every stage**
- **No behaviour change.** Every stage is a move, a rename or a split. The Tuning Data hash, `PROTOCOL_VERSION`,
  `DELVER_VERSION` and `GENERATOR_VERSION` stay as they are. If a stage needs to bump one, it is not a refactor: stop and
  split that change out.
- **Determinism (ADR 0001).** Code in `sim/` keeps its exact floating-point operations in the same order. Merge two
  helpers only if they are the same expression; otherwise keep both and say why.
- **Rollback.** Anything `RuleAi` keeps between Ticks stays in what `save()`/`load()` copy (`AiMemory`). The new modules
  are stateless functions.
- **Tests stay as they are.** A stage may move a test with its code, but never edits an expectation. The golden tests
  (`sim/delver/golden.test.ts`, the arena and AI ones) are the proof that nothing changed.
- **Generator stages** (1, 4) are also checked in the Map Editor and with the AI check (CLAUDE.md,
  "Testing the generator" in `docs/plans/delver.md`).
- Each stage extends `src/layering.test.ts` so the shape it reaches cannot slip back.

---

## Stage 1: no runtime import cycles
Four cycles are left after Stage 0. In order of size:

### 1a. The Arena registry (12 files)
`sim/arena.ts` does two jobs. It holds the geometry lookups that every walker uses (`groundBelow`, `surfaceHeight`,
`surfacesAt`, `onSurface`, `deadly`, `deadlyGround`, `blockedAt`, `ceilingAbove`, `pushOutOfWalls`). It also holds the
registry that turns an Arena name into geometry, which loads every Arena kind (`arenaGen/named`, `battlefield`,
`roomArena`). Those kinds load the lookups back, through `levels`, `nav`, `jumpArc`, `air` and `collision`.
- Move the lookups into `sim/ground.ts`, which loads only `tuning` types. `arena.ts` keeps the registry and re-exports
  the lookups for one stage, so outside callers do not change yet.
- Point `collision`, `air`, `jumpArc`, `nav`, `levels`, `battlefield`, `roomArena` and `arenaGen/judge` at `./ground`.
- Then remove the re-export and update the remaining callers.

### 1b. The map format out of the Map Editor
`mapEditor/source.ts` (the Map Source format), `compile.ts` (its compiler, ADR 0023), `mirror.ts` and `room.ts` are
what the Simulation and the Tuning Data build Arenas from. They are not editor code.
- Move them to `src/map/` (`source`, `compile`, `mirror`, `room`) with `git mv`, so history follows them.
- `mapEditor/` keeps the editing session, the checks and the UI, and loads `map/`.
- Layering rule: `sim/` and `tuning/` never load `mapEditor/`. `map/` never loads `mapEditor/`.

### 1c. The small cycles
| Cycle | Fix |
|---|---|
| `sim/crowd ↔ sim/warband` (`crowd` uses `soldierUnaware`) | Move `soldierUnaware` and `warbandUnaware` into `sim/warbandAware.ts`, which takes Crowd and Warband types only. |
| `sim/actions/fall ↔ actions/index` (`fall` calls `startAction`) | Move `startAction` out of `index.ts` into `actions/start.ts`. `index.ts` stays the public face and re-exports it. |
| `play/styles → battleHud → hud → styles` | Move `statsText` from `hud.ts` into `play/statsText.ts`. |

### Guard
Add a "no runtime import cycles" check to `src/layering.test.ts`: strongly connected components over the same import
graph the test already builds, expected to be empty.

### Verify
Typecheck, `npm test`, `npm run test:slow`, the Map Editor opens and compiles a Battle map and a Delver Floor, and the
AI check.

**Done.** As planned, with these differences:
- 1a went in one step: `arena.ts` does not re-export the lookups; every caller imports them from `ground.ts`, and
  `arena.test.ts` moved with them (`ground.test.ts`). With 1a alone the 12-file cycle was gone: `mapEditor/compile` was
  in it only through `roomArena`.
- 1b: `compile.test.ts` moved with the compiler. Its purity scan read its own folder, so it now reads both `map/` and
  `mapEditor/`, the same files as before.
- 1c: `warbandAware.ts` also holds the Warband modes (`GUARD`, `PATROL`, `CHASE`, `RETURN`), which `warbandUnaware`
  reads; `warband.ts` re-exports them.
- The guard adds three tests: no runtime cycles (Tarjan over the test's import graph), `sim/`, `tuning/` and `map/`
  never load `mapEditor/`, and `sim/ground` loads only the Tuning Data.
- Checked: typecheck, `npm test`, `npm run test:slow`, the Map Editor (a Delver Floor with the AI walk, the Stage 0
  example Battle map, a drawn room: no errors), and `npm run ai-walk -- --seeds 1-4 --floors 1,5,9 --json`, byte for
  byte the same as before Stage 1.

---

## Stage 2: one copy of each small thing

### 2a. The Stage 0 bench prototype
`editor/benchCore.ts` calls its Crowd half "a throwaway prototype of Stage 1's Crowd step".
`editor/benchSquads.ts` builds on it. Both still carry near copies of what is now `sim/crowd.ts` (the flow field's
breadth-first search, the neighbour-cell scan: 25 matching 10-line blocks between them). The real Crowd exists and has
its own soak tests, so the prototype measures code that no longer runs in the game.
**Done.** `benchSquads.ts`, the Crowd half of `benchCore.ts` and their tests are deleted, along with the bench page's
Crowd and Squads scenes. The page keeps Fighters (the full-Fighter and Rollback timing) and Render, which measure the
real code. The Stage 0 numbers stay in `docs/plans/big-battle.md` and `docs/plans/battle-objectives.md`, and the code
is in the git history.

### 2b. Math helpers
Number helpers are written again in many files:
- `clamp`: 7 times (`audio/cues`, `audio/spatial`, `audio/volume`, `controllers/lookSensitivity`, and in `sim/`:
  `delverRun`, `delverLoot`, `tempo`).
- A number `lerp`: 4 times (`render/flailChain`, `render/flailSwing`, `render/delverClutter`, `play/playerTags`).
  `sim/vec.ts` has one only for `Vec3`.
- Angle wrapping by hand: `controllers/ai` (5×), `controllers/local`, `sim/crowd`, `play/finalBlow`,
  `render/flailChain`, `render/impostor`.
- Add `src/math.ts` (`clamp`, `lerp`, `wrapAngle`, `angleBetween`). The leaf rule in the layering test applies to it.
- Replace the copies outside `sim/` freely.
- Inside `sim/`, replace a copy only where it is the same expression. If one wraps with `atan2(sin, cos)` and another
  with a loop, they can differ in the last bit. Leave those, with a comment pointing at this rule.

### Verify
Typecheck and `npm test`. For 2a, the bench page still runs (`#/bench`).

**2b done.** `src/math.ts` has `clamp`, `lerp`, `wrapAngle` (floor-based, (-π, π]), `atan2Angle` (`atan2(sin, cos)`)
and `angleBetween`; the layering test holds it a leaf. What changed and what stayed:
- `clamp`: `audio/cues`, `audio/spatial`, `sim/delverLoot`, `sim/tempo` (its `min(max(v, lo), hi)` is the same value:
  `Math.min` and `Math.max` are symmetric in their arguments, signed zeros and NaN included). The two settings
  (`audio/volume`, `controllers/lookSensitivity`) keep their own `valid`, which also maps NaN to 1, built on `clamp`.
  Kept: `sim/delverRun`'s, which gives the middle of an empty range (commented).
- `lerp`: `play/playerTags` (numbers); `render/flailSwing` and `render/delverClutter` use `sim/vec`'s `Vec3` one (and
  `flailSwing` its `add`, `sub`, `scale`). Kept: `render/flailChain`'s, which clamps `t`.
- Angles: the floor wraps in `controllers/local` and `sim/actions/whirlwind` (`wrapYaw`) are one expression, now
  `wrapAngle`. The `atan2(sin, cos)` ones (`controllers/ai` ×5, `render/flailChain`, `sim/crowd`) are `atan2Angle`,
  never `wrapAngle`. `play/finalBlow`'s is `angleBetween`. Kept: `render/impostor`'s `turn`, which wraps into [0, 2π).

---

## Stage 3: one validation toolkit
There are four sets of type checks for untrusted input:
- `net/messages.ts` (~970 lines of `isX` guards for the wire messages),
- `lobby/messages.ts` and `editor/replay.ts` (their own `isObject`, `isNum`, `isString`),
- `tuning/validate.ts` (`record`, `array`, `finiteNumber`, `positiveNumber`, … which throw `TuningDataError` with a path).

The `isX` guards say only yes or no. When a peer sends a bad message, nothing says which field was wrong.
- Grow `tuning/validate.ts` into `src/validate.ts`. Its building blocks parse and return the typed value, or fail with
  a path (`intents[2].tick: expected a whole number`). Keep a thin `tuning/validate.ts` that re-exports it, so the
  Tuning Data parsers do not change in this stage.
- Port `lobby/messages.ts` and `editor/replay.ts` first (small, well tested). Then `net/messages.ts`, one message type
  at a time, keeping `parseNetMessage`'s signature. `net/messages.test.ts` and `delverMessages.test.ts` must pass at
  each step.
- No change to what is accepted. A message valid before is valid after, byte for byte: `PROTOCOL_VERSION` stays 44.
- Not in scope: a schema library dependency. If the hand-written building blocks turn out too verbose, decide that
  separately.

### Verify
`npm test`, then an online Duel, a Battle and a Delver Run between two browser tabs (host and guest).

**Done.** As planned, with these differences:
- `src/validate.ts` is new rather than `tuning/validate.ts` moved: its blocks take the value and its path (`v.count(x, 'intents.tick')`),
  and the Tuning Data's keyed helpers (`finiteNumber(obj, key, where)`) stay in `tuning/validate.ts`, built on them. `TuningDataError`
  and `ReplayError` extend `ValidationError`. The Tuning Data's messages are as before (a long value is now cut short).
- A block returns the value it was given, never a copy: a resync's state is hashed as it came.
- Each port keeps its guard (`parseNetMessage`, `parseLobbyMessage`, `isAiMemory`, `isPoolAiMemory`, `isQuirkList`, `isTroopRef`) and
  adds the check behind it (`readNetMessage`, `readLobbyMessage`, `aiMemory`, …), which throws a `ValidationError` naming the field:
  `resync.state.duel.fighters[1].gait.left.y must be a finite number, got null`. `whyInvalid` gives the message.
- **Speed.** A path string per field made a 2.9 MB Battle resync 10 times slower to check (its AI memories hold a Sighting per Fighter
  per remembered Tick). So the entry points run a check quietly first (`at` builds no path, `fail` throws one shared error) and run it
  again with paths only when it fails. In a production build a Battle resync takes 1.6 ms to check, against 0.55 ms before and 12 ms to
  `JSON.parse`; an `intents` message 5 µs, against 1 µs.
- `net/messages.ts` is longer (about 1,340 lines, against 970): a field per line, where it was an `&&` chain. The hand-written blocks
  are not too verbose to keep; no schema library.
- **Same acceptance, checked.** Besides the unchanged tests, the old and new checks were run side by side on 23,000 messages captured
  from the net, Lobby and Controller tests, and on mutants of them (each field of each message kind set to wrong types, bounds, extra
  keys, short and long arrays): no difference. `PROTOCOL_VERSION` stays 44.
- The guard: no file but `validate.ts` writes its own `isObject` (`src/layering.test.ts`).
- Not done (a behaviour change, so not here): the session and the Lobby still drop a bad message silently. Logging
  `readNetMessage`'s reason in dev mode is a small follow-up.

---

## Stage 4: `planFloor` as a builder
`planFloor` (`sim/delver/plan.ts:861`, 1,518 lines) is one function with about 80 inner helpers that all
share the same arrays (`occupied`, `reserved`, `halls`, `feat`, `gal`, `roomAt`, `crossRes`, …). None of its steps can
be tested alone, and `!` appears on most lines (`halls[h]!.slots…`).

1. **Pull out the pure helpers first.** Those that read only the lattice (`cellAt`, `inside`, `stepCell`, `cellRect`,
   `greatRect`, `lineOfCell`, `endWall`, `cutsAt`, the odd-metre snaps that copy `dims.ts`'s) take a
   `Lattice { cols, rows, X, Z, … }` and move to `sim/delver/lattice.ts`. Drop the local `oddUp`/`oddDown`, which repeat
   `dims.ts`.
2. **Make the shared state one object.** `class FloorBuilder` (or a `PlanState` record and plain functions) holds the
   arrays, the seed's `pick` and the tuning.
3. **One module per step**, in the order `planFloor` runs them:
   `placeHalls` (the walk and the great halls) → `joinPassages` (tree, loops, turns) → `chooseKinds` →
   `placeSetPieces` (cross, uphill, spiral, room) → `cutTiers` (splits, pits, daises, lava) → `placeGalleries` →
   `drawPatrols` → `placeMarkers`. Each takes the builder and returns nothing, or a small result.
4. `planFloor` itself becomes the list of steps, about 50 lines.
5. `plan.ts` keeps the types and `planFloor`. Every current export stays, so no caller changes.

Each step moves code without editing it. A helper that crosses steps goes to the builder, not into two copies.

### Verify
- `golden.test.ts`, `plan.test.ts` and `delverGen.slow.test.ts` pass unchanged at every step: they pin the Floors seed
  for seed.
- Map Editor: open a few Delver Floors (each set piece kind; the Gallery Floor) and compare against `main`.
- The AI check, as CLAUDE.md asks for generator changes.

**Done.** As planned, with these differences:
- **Three new homes, not one.** `sim/delver/lattice.ts` holds the lattice (`Lattice`, `latticeOf`, `cellAt`, `inside`, `stepCell`,
  `lineOfCell`, `limX`, `limZ`, `offDots`, `endWall`, `cutsAt`, `spiralWall`, the sides). `cellRect` and `greatRect` read the seed's picks
  and the tuning, so they are not pure: `cellRect` is on the builder, `greatRect` in the growth step. The cuts that were already
  top-level functions in `plan.ts` (the set pieces' frames, `uphillGeometry`, `spiralGeometry`, `roomFeature`, `passagePieces`,
  `floorRects`, `dijkstra`, `apartBy`, …) moved to `sim/delver/geometry.ts`, and `SALT` and `attemptSeed` to `planner/salt.ts`: the
  steps need them at runtime, and loading them from `plan.ts`, which loads the steps, would be an import cycle. `plan.ts` re-exports
  them all. The local `oddUp`/`oddDown` are gone (`dims.ts`'s are the same expressions).
- **A class.** `planner/builder.ts`'s `FloorBuilder` holds the lattice, the work Halls and Passages, each step's picks and results (one
  array per Hall, filled by the step that makes it) and the helpers more than one step calls (`reachHall`, `join`, `turnsFrom`,
  `turnClear`, `lift`, `raised`, `doorLevel`, `plainOf`, `planOf`, `hy`, …). They are arrow fields, so a step takes them out of the
  builder (`const { halls, join } = b`) and the moved code calls them as before. A helper one step uses stays in that step's module.
- **The steps are the ones `planFloor` ran, in its order**, which interleaves picks and cuts more than the list above:
  `placeHalls` (3) → `placeSetPieces` (3a') → `pickGalleries` (3b) → `pickFeatures` (3b') → `setLevels` (3c) → `joinLoops` (4) →
  `cutPassages` (5) → `chooseEnds` (7, 6: the Entrance, the Stairs or Boss Hall and its growth) → `cutGalleries` (7b) → `cutFeatures`
  (7b') → `chooseKinds` (in line, Rests, Treasure, Fight and Empty) → `placeDaises` (7c') → `placeLava` (7d', 7d'') → `shapeHalls`
  (7c) → `drawPatrols` (8) → `countSetPieceDrops` → `placeMarkers` (9) → `finishHalls`. One module each in `sim/delver/planner/`, but
  a pick and its cut share one (`galleries.ts`, `features.ts`, `kinds.ts`, `markers.ts`). `planFloor` is 25 lines.
- `plan.ts` is 539 lines (types, the gallery and set piece helpers, `planFloor`), from 2,379. The `!`s stay: the code moved unedited.
- The guard: the Tuning Data never loads `planner/`, `lattice` or `geometry`; `planFloor` stays at most 50 lines; `lattice` loads only
  `dims` (`src/layering.test.ts`).
- Checked: typecheck, `npm test`, `delverGen.slow.test.ts`; `planFloor` over 3,375 inputs (seeds 1 to 25, Floors 1 to 9, attempts 0
  to 2, the Boss flag flipped and other tiers on some, the Set Piece Gallery, and each set piece kind by `onlySetPiece`), plans and
  `SetPieceDrops` hashed: the same as before; `npm run ai-walk -- --seeds 1-4 --floors 1,5,9 --json`, byte for byte the same; the Map
  Editor opens Delver Floors (seed 3 Floor 5, seed 7 Floor 9, seed 2 Floor 1 with the AI walk) with no errors, no checks and no AI
  problems.

---

## Stage 5: `startGame` as an explicit Screen state
`startGame` (`game.ts:166`, 1,134 lines; the most-changed file in the recent history) keeps 38 `let` variables in
one closure. Many of them only mean something on one screen, and together they say which screen is showing:
`battleOn`, `lobbyShown`, `floorCrowdLoading`, `floorCrowdSettled`, `inShot`, `duelWarm`, and the nullable `battle`,
`lobby`, `skirmish`, `galleryLobby`, `room`, `invite`, `attempt`, `driver`. Nothing stops two of them being set at
once.

1. **Write down the screens.** List every combination the current code reaches (menu, lobby, Duel, Battle, Delver
   Floor, Gallery, a result banner, paused) and which variables each one uses. Put the list at the top of the new
   module. This is the specification for steps 2 and 3.
2. **One state type.** `type Screen = { kind: 'menu' } | { kind: 'lobby'; lobby: Lobby; … } | { kind: 'duel';
   driver: MatchDriver; … } | { kind: 'battle'; battle: BattleScreen; … } | { kind: 'floor'; floorCrowd: … }`.
   Replace the booleans with checks of `screen.kind`, one at a time, each with its own commit.
3. **One module per screen**, the way `play/battlePlay.ts` and `play/battleSpectator.ts` already are:
   `play/duelScreen.ts` (`beginMatch`, `warmDuel`, `present`, the result banner), `play/floorScreen.ts`
   (`drawFloorCrowd`, `dropFloorCrowd`, `delverContext`, `delverMarksOf`, `crateTops`), and the lobby and room flow
   (`createRoom`, `joinByCode`, `onLobbyChange`, `adopt`, `leave`) in `play/lobbyFlow.ts`. Each exposes
   `enter`/`frame`/`leave`.
4. `startGame` keeps the frame loop (`runFrame`, the fixed Tick accumulator), the pointer lock and the pause, and hands
   each frame to the current screen.

### Verify
There is little automated coverage here, so test by hand on each step: a Duel against the AI, a Battle, a Delver Run
to the second Floor, an online Duel and a Battle (host and guest), the map toggle, the pause, the inventory, and
leaving each screen back to the menu.

**Risk:** this is the stage most likely to break something no test sees. Keep the steps small, and do not combine
this stage with any feature work in `game.ts`.

**Done.** As planned, with these differences:
- **The list** is the top of `play/screen.ts`. Five screens: `menu`, `loading` (a Match the Lobby started, being built behind
  its loading bar), `duel`, `floor` (a Delver Run) and `battle`. The in-game menu, the Floor map and the inventory are
  overlays on a Match screen, not screens: the Match draws on under them.
- **One combination the old code reached**, fixed in its own commit before the split: a restart left the old Match running
  while the new one was built behind its bar. An old Run started building a Floor Crowd for its own Floor (a second bar)
  and handed it to the new Run; an old Battle drew through the Duel's path. Now `launch` stops the old Match first (the
  `loading` screen). A Battle's deferred start also checks that the player has not left meanwhile, as a Duel's did.
- **One `Screen` value, in one commit** rather than a boolean per commit: `battleOn`, `battle`, `driver`, `inShot`,
  `duelWarm` and the Floor Crowd's flags each lived in one screen, so they moved into it whole. `startGame`'s only
  `let`s are now `screen` and the loop's clock (`prev`, `curr`, `accumulator`, `last`, `pausedAt`, `lastFailure`).
- **The modules.** A Match screen implements `MatchScreen` (`start`, `held`, `tick`, `settle`, `draw`, `leave`), the plan's
  `enter`/`frame`/`leave`. `startGame` keeps the services (`Shell`), the frame loop, the Tick accumulator, the pointer lock,
  the pause, the map and inventory toggles and the dev hooks (421 lines, from 1,360).
  - `play/duelScreen.ts`: `beginDuel` (the old `beginMatch`: the driver, against the AI or a Rollback session),
    `DuelScreen` (`present`, the Final Blow Shot, the result banner, the Run's results, the draw) and `DuelWarm`.
  - `play/floorScreen.ts`: `FloorScreen`, which a Run's `DuelScreen` holds: the Crowd view (`drawCrowd`), `crateTops`,
    `marks`, the party's name tags and the followed party Fighter. `delverContext` was one call (`delverContextOf`), now
    made in the draw.
  - `play/battleMatch.ts`: `beginBattle` and `BattleMatch`, around `BattleScreen` (still loaded on demand).
  - `play/lobbyFlow.ts`: `LobbyFlow`, the Lobby and the Room (`adopt`, `leave`, `onLobbyChange`, `launch`, `createRoom`,
    `joinByCode`, the remembered choices) and what the menus do with them. It makes the Match screens and hands them to the
    loop through `FlowHost`.
  - `play/menuScene.ts`: the scene behind the menus; `play/framing.ts`: `fighterBodies`, `fightCentre`, `lerpPosition`.
- `Game.play` and `MatchPresentation` are gone: nothing outside `game.ts` called them. `startGame` returns nothing.
- A Battle's start aims the local Fighter as before; the "Duel 1" banner it also set, on a HUD hidden at once, is not set.
- The guard: `startGame`'s `let`s are exactly the list above, the screen modules never load `game.ts`, and they load
  `BattleScreen` and `FloorCrowd` only on demand (`src/layering.test.ts`).
- Checked: typecheck, `npm test`, a production build (the Battle and Floor Crowd views still their own chunks), and in a
  headless browser, before and after: a Duel against the AI with the first-person toggle, the pause, Restart Match and
  Quit; a Delver Run on the Delver pilot to Floor 3 with the map, the inventory, the pause, Restart and Quit; a Battle on
  the Battle pilot played 20,000 Ticks; the Set Piece Gallery; and online through a local PeerJS broker (host and guest
  pages) a Duel, a Run and a Battle, each started, restarted by the host, ended with Back to Lobby, and left by the guest.
  No errors, and the same screens as before.

---

## Stage 6: `RuleAi` split by concern
`controllers/ai.ts` is 3,287 lines: about 130 constants and types, then `RuleAi` (2,165 lines, 92 methods, `decide`
alone 251 lines). The methods already fall into groups:

| Module | Methods (current names) |
|---|---|
| `ai/sight.ts` (what it sees, Reaction Time ago) | `observe`, `sight`, `forget`, `sightings`, `observation`, `seenTimings`, `ownTimings`, `landsInTime` |
| `ai/team.ts` (allies and focus) | `chooseFocus`, `gangPick`, `spreadPick`, `teamView`, `turnOf`, `narrowLine`, `teamRoll`, `allyInLine`, `clearLine` |
| `ai/defence.ts` | `defend`, `planDefence`, `guard`, `lowLook`, `breakHold`, `chamberSlop`, `answersKick`, `dodgeThrow` |
| `ai/attack.ts` | `startAttack`, `chooseDirection`, `chooseFeint`, `feint`, `pressOn`, `goesFor`, `openingLeft`, `beatOf`, `kick` |
| `ai/movement.ts` (footwork and safety) | `footwork`, `spacing`, `aim`, `walkTo`, `sidestep`, `keepClear`, `safe`, `safeMove`, `edgeKeep`, `airKeep`, `retreat`, `backOut`, `backingOut`, `hazardBehind`, `walkBlocked`, `waitAtRing`, `idleLife` |
| `ai/jumping.ts` | `routeTo`, `jumpFirst`, `approach`, `takeJump`, `newJumpRun`, `escapeLink`, `meetLanding`, `giveUpJump`, `flying`, `holdForLanding`, `leap*`, `hopStep`, `holdingJump` |
| `ai/spin.ts` (Flail and Whirlwind) | `spinMoment`, `driveClear`, `ownWhirlwind`, `answerWhirlwind`, `spinSteer`, `spinAim`, `spinOn`, `ballBand`, `spinRoom`, `spinUnder`, `readSpin` |
| `ai/throwing.ts` | `kites`, `toss`, `throwAim` |

1. Move the types and constants first, into `ai/types.ts` and `ai/constants.ts`, each constant beside the group that
   uses it.
2. Define `AiContext`: the Fighter's index, the observation of this Tick, its skill (`Skill`), its RNG roll
   (`chance`, `random`), the tuning and arena, and its `AiMemory`. Each group becomes functions of `(ctx, …)`. They
   read and write `ctx.memory`, never module state, so `save()`/`load()` still copy everything.
3. Move one group per commit, starting with the leaves (`sight`, `throwing`, `spin`) and ending with `defence` and
   `attack`, which the others call.
4. `RuleAi` keeps `constructor`, `save`, `load`, `intent` and `decide`. Split `decide` into its phases (observe,
   commitments in progress, defence, mode choice, attack, movement) as private functions in the same file.
5. `controllers/ai.ts` stays the public entry point (`createAiController`, `prepareAi`, `skillOf`, …), so nothing
   outside it changes.

### Verify
`ai.test.ts`, `warbandSoak.slow.test.ts` and the AI-vs-AI tests pass unchanged. A seeded AI-vs-AI Duel and a Battle
give the same hash at the end as on `main` (the AI runs on both peers, ADR 0005: a difference would be a desync).

**Done.** As planned, with these differences:
- **The groups call each other both ways** as the table has them (`pressOn` → `spinOn` and `answerWhirlwind` →
  `startAttack`; `footwork` → `ballBand` and `spinOn` → `safeMove`; `defend` → `backOut` → `guard`), and the Stage 1
  guard forbids runtime import cycles. So the modules are layers, each loading only those before it:
  `context` ← `sight`, `safety`, `team` ← `throwing`, `spin` ← `footwork` ← `attack` ← `jumping`, `whirlwind`, `defence`
  ← `controllers/ai.ts`.
  - `ai/spin.ts` is the Flail's Spin-up only (`spinAim`, `ballBand`, `spinRoom`, `spinOn`, `spinUnder`, `readSpin`); the
    Whirlwind is `ai/whirlwind.ts` (`spinMoment`, `driveClear`, `ownWhirlwind`, `answerWhirlwind`, `spinSteer`).
  - Movement is two modules: `ai/safety.ts` (`safe`, `safeMove`, `retreat`, `edgeKeep`, `airKeep`, `hazardBehind`,
    `sidestep`, and `stepIsSafe`, `pathIsSafe`) and `ai/footwork.ts` (`footwork`, `spacingOf`, `aim`, `keepClear`,
    `waitAtRing`, `idleLife`).
  - Moved to where their callers are: `openingLeft` to `sight`, `backingOut` to `attack`, `backOut` to `defence`,
    `walkBlocked` and `holdForLanding` to `jumping`.
  - `ai/context.ts` holds what every part uses: `AiContext`, the rolls (`random`, `chance`, `pick`, `randomDirection`,
    `randomAttack`), `swingReach`, `world`, `attacksOf`, `aimedAt`, `tickRng`, and the small helpers on what it sees
    (`isThreat`, `defenceless`, `guardOf`, `unit`, ...). `ai/skill.ts` holds the Skill (`skillOf`, `quirkSkill`,
    `controllerSkill`, `aiDifficulty`, `aiStyle`, `aiQuirk`). `ai/constants.ts` holds only the constants more than one
    module reads; the rest sit beside their module.
- **`AiContext`** is what `RuleAi` held: the Tuning Data, the Skill, `reactionTicks`, `jitterTicks`, this Tick's
  generator (`rng`), `memory` (the working copy of `AiMemory`, which `save()`/`load()` copy as before), the caches worked
  out once (`holds`, `leapFar`, `standardLength`) and this Tick's `view`. The Fighter's index and the Tick's Observation
  stay parameters, as they were: putting them in the context would have changed every signature for no gain.
  Functions that never used `this` (`gangPick`, `spreadPick`, `teamView`, `airKeep`, `aimedAt`, `guard`) take no context.
- **Five renames**, where a local of the same name called the method: `reach` → `swingReach`, `kick` → `kicks`,
  `leap` → `leapAttack`, `feint` → `playFeint`, `spacing` → `spacingOf`.
- **`RuleAi`** keeps `constructor`, `save`, `load`, `intent` and `walkTo` (the Ally AI's entry point, which loads
  `jumping` and `safety`, so it cannot live in a part below them). `decide` is its phases in `controllers/ai.ts`
  (744 lines, from 3,287): `lookAround` (enemies, allies, teammates), `orient` (the focus, `think`'s tactic, the team
  view), its own Whirlwind (committed), `defence`, `inProgress` (a Feint, or its Action), and from Idle `fromIdle`:
  `getThere` (a Landing, another level, a Jump on the way), the Chain, Kick, throw and Whirlwind chances, `attack`,
  `reposition`, `fromSpacing`, and footwork. The phases share one `Moment` and one `Odds`, made fresh each Tick.
- **The commits.** The context, then one module per commit in layer order, then `decide`. All but the last were made by
  a script from the pre-Stage 6 file (methods to functions of `ctx`, then moved by group), so each is a move.
- The guard: `RuleAi`'s methods are exactly the five above, the only top-level `let`s in `controllers/ai.ts` and
  `controllers/ai/` are `spreadPick`'s scratch arrays, and no part loads `controllers/ai.ts` (`src/layering.test.ts`).
- Checked at every commit: typecheck, the AI golden test, the layering test, and a seeded hash of the Match at every Tick
  and of every AI's saved memory at the end, the same as before Stage 6, for AI-vs-AI Duels (every difficulty on a 1 v 1,
  a 2 v 2, a 1 v 3 and a 3 v 3, with Flails; every Style; every Quirk; a walk-only AI) and a Battle on the bridge map with
  the Battle pilot. At the end: `npm test`, `npm run test:slow`, and `npm run ai-walk -- --seeds 1-4 --floors 1,5,9
  --json`, byte for byte the same as before Stage 6.

---

## Stage 7: `startMapEditor` split by panel
`startMapEditor` (`mapEditor/ui/index.ts:202`, 1,608 lines, 35 `let` variables) mixes four jobs. `roomMode.ts` and
`topView.ts` already show the target shape: one module per job, taking the editor's session.
- `ui/checks.ts`: `checkTuning`, `runChecks`, `scheduleChecks`, `drawChecks`, `showIssues`, `focusIssue`,
  `measureNavmesh`, `walkAi`, `stopWalk`, `buildProbe`, `quickCheckNow`.
- `ui/files.ts`: `openRaw`, `save`, `draftOf`, `draftNow`, `modelFile`, `openDelverFloor`, `discardOk`, `playtest`.
- `ui/scene.ts` (the 3D view): `buildMap`, `buildBrush`, `buildProp`, `buildLevels`, `buildClearance`, `syncMap`,
  `lookModel`, `rebuild`.
- `ui/menus.ts` (toolbar and context menu): `toolbarState`, `brushItems`, `markerItems`, `hereItems`, `levelItems`,
  `menuAt`, `swatch`, and the `set*` toggles.
- `startMapEditor` keeps the layout (`layoutViews`, `panelPx`), the key bindings and `sync`.

Shared state goes into one `EditorUi` object passed to each module, like Stage 5's screens.

### Verify
By hand in the Map Editor: open, edit, mirror, copy and paste, undo, save, playtest, run the checks and walk the AI on a
Battle map, a Room and a Delver Floor.

**Done.** As planned, with these differences:
- **`EditorUi`** (`ui/editorUi.ts`) is what the parts share: the session, the Tuning Data, the views, the pane, the panel's
  values (`panelState`), the overlays, the three mutable fields (`syncing`, `panelShown`, `toolbar`), and the services every
  part calls (`say`, `refreshPane`, `sync`, `rebuild`, `settingsEdit`, `withSelection`, `layoutViews`, `checkTuning`,
  `panelPx`). Each part is a function `add*(editor, ...)` that adds its folders and returns what the others call. The parts
  call each other both ways (the checks need the files' room mode and draft, the files need the checks' result), so, as in
  Stage 6, none loads another: what one calls of another it is handed when made, lazily (`{ draftNow: () => files.draftNow() }`)
  where it is made later. `startMapEditor` makes them in the panel's order, so the folders and the overlays stack as before.
- **The names.** The plan's `ui/scene.ts` is `ui/folders.ts`: `buildMap`, `buildBrush`, `buildProp`, `buildLevels` and
  `syncMap` build panel folders, not the 3D view. It also holds the Edit and Look folders, the tool, and the Brush props
  (`BrushProps`, `propsOf`, `brushFromProps`).
- **Moved to where they are used:** `buildClearance` and `lookModel` to `ui/checks.ts` (the checks' state, drawn by
  `drawChecks`), with the Checks folder and its legend (`swatch`), the open Delver Floor's set pieces (`floorOpened`, Frame
  next set piece) and the Quick check's box. `ui/menus.ts` holds the commands the panel, toolbar, menu and keys share (copy,
  paste, delete, turn, unlink, `levelEdit`, the `set*` toggles), the toolbar and the key sheet. `ui/files.ts` holds the File
  and Play-test folders and makes the room mode (`roomMode.ts`). `rebuild` stays with `sync` in `startMapEditor`.
- `startMapEditor` is 253 lines (from 1,608) and keeps one `let` (`panelShown`, read once at the start); `index.ts` is 306
  lines, from 1,810. The guard: that `let`, the length, and no part loading another or `index.ts` (`src/layering.test.ts`).
- Checked: typecheck, `npm test`, and in a headless browser, before and after, the same script: a new map with a Floor drawn,
  copied, pasted, undone and redone, turned, nudged and reordered; both right-click menus; mirror mode; a level added and a
  Platform on it; a prop placed and deleted; an Objective; the key sheet; the panel hidden; the split view; every overlay;
  Measure navmesh; Walk the AI; an example opened; the Quick check; a play-test and Back; a Delver Floor with a set piece
  (`?aiwalk=1`) and Frame next set piece; and a dungeon room with Check room. The panel, its values, the issue lists, the
  menus and the status were the same at every step (but for timings), and the screenshots the same but for the selection's pulse. No errors.

---

## Stage 8: hygiene
Small and independent. Do each when you are already in that file, or as one sweep.
- **Long parameter lists.** `ik` (11), `warbandDrops` (11), `walkAnchors` (10), `spot` (10), and the 9-argument ones
  (`killXp`, `steerToward`, `walkTo`, `spinOn`, `stain`, `quad`, `hinge`, `handTurned`): pass `{x, z}` points instead of
  loose number pairs, and an options object for the rest. In `sim/` hot loops (`skeleton.ts`), measure first: a new
  object per call can cost more than it saves.
- **Other long functions.** `compileDraft` (423 lines), `stepCrowd` (414), `stepBubbles` (394), `stepWarbands` (338,
  with a 224-line anonymous function inside), `solveSkeleton` (317), `parseDelver`, `parseBattle`, `parseTuningData`
  (~200 each). Split them along their own comments, which already mark the phases. The parsers get shorter after
  Stage 3.
- **"Stage N" comments.** 481 comments outside tests point at a plan stage ("Stage 4a", "Stage 5: …"). Once a plan has
  shipped, the comment should say what the code does and why, and link the plan doc if needed. Rewrite them as files
  are touched. Do not do it as one sweeping change.
- **Test fixtures.** `controllers/warbandSoak.slow.test.ts` is 5,015 lines for 23 tests, with 70 helpers. Move the
  shared Battle and Warband set-up into `controllers/testFixtures.ts` and use it from `warband.test.ts` and
  `ai.test.ts` too.
- **Determinism rule as a test.** Add to `src/layering.test.ts`: no `Math.random`, `Date.now` or `performance.now`
  under `sim/` (today it is only a comment in `sim/index.ts` and `sim/rng.ts`).

**Done so far** (the rest stays as described: do it when you are in that file):
- **Determinism rule:** in `src/layering.test.ts`, with `new Date` too. It reads the code with comments stripped, since
  `sim/index.ts`, `sim/rng.ts` and `sim/crowd.ts` name the forbidden calls in theirs.
- **Test fixtures:** `controllers/testFixtures.ts` holds `immortal` (nobody dies), `partyLineup` (the Player, AI allies, the
  Gauntlet's Team 1 slots), `gauntlet` (a one-Player Gauntlet Match, seed 7), `gauntletControllers` and `editFighter`. They
  replace the copies in `warbandSoak.slow`, `lavaScenes.slow`, `delverAi`, `delverPilot`, `delverLevels`, `delverRun.slow`,
  `ai`, `aiQuirks`, `aiQuirks.slow`, `aiRoster.slow`, `aiStyles.slow` and `aiStyleMoves` (there is no `warband.test.ts` in
  `controllers/`). The soak keeps its watchers and reports: its later describes read totals (`platformTotal`,
  `lavaTotal`) the earlier ones fill, so it is not split into files.
- **Parameter lists:** `killXp` takes the Tick as one `KillTick`, `warbandDrops` the wipe as one `WarbandWipe`. Not
  changed, on purpose: `ik`, `spot`, `handTurned` (`sim/skeleton.ts`), `walkTo` (`sim/levels.ts`), `steerToward` and
  `walkAnchors` are called per Fighter or per Soldier per Tick on the Crowd's struct-of-arrays columns, and `hinge`
  (`render/ragdoll.ts`) per joint per frame on typed arrays: a point object per call would allocate in the hot loop. Measure
  before changing them. `spinOn` and `delverClutter`'s `quad` are each called from one place.
- **Long functions:** `stepWarbands`' 224-line closure is `thinkWarband(step, q, members)` (a `WarbandStep` holds the
  columns and lookups it shares); `stepWarbands` is about 115 lines. `parseTuningData` is 95 lines (from about 200): `byName`
  reads the four named lists (Arenas, Kits, Motions, Weapons) with their duplicate checks, and `parseMotionOverrides`,
  `parseFighter`, `parseFall` and `parseCamera` are its sections, called in the same order. The guard: `stepWarbands`'
  length (`src/layering.test.ts`).
  - `parseDelver` (44 lines) and `parseBattle` (63) call their sections in the same order, so the first error is the same
    (checked on 9,264 inputs, each a key of `delver.json` or `battle.json` removed or made wrong): `parseDelver`'s run shape,
    senses, fill, roster, lattice, tier rooms, route, levels, features, lava, set pieces and great halls (the three per-tier
    percent lists share `tierPercents`); `parseBattle`'s field, Crowd, Squad, army size, Objectives, Commander, Soldier,
    Bubble, slots, ring and maps (it still reads every section's record first, as before).
  - `compileDraft` (60 lines) runs its phases as functions of a `Grid` (the cells and their lookups) and the `Painted`
    grid: `checkBrushes`, `holeMasks`, `paint`, `checkRampsClear`, `walkSurfaces`, `floorFaces`, `rampSides`, `mergeFaces`,
    `listWalls`. Checked on 4,064 compiles (the Battle maps, 240 generated Floors, Brushes dropped or moved: the same
    output and errors), in the Map Editor (a Floor opens with no check or AI problem) and with the AI check (seeds 1-20,
    Floors 1, 5, 9: the same report as before).
  - `stepBubbles` (12 lines) and `stepCrowd` (17) follow `thinkWarband`: a step object built once a Tick (`BubbleStep`, with
    `SlotStep` and `BubbleReach`; `CrowdStep`) holds what the phases share, and nothing in it outlives the Tick. `stepBubbles`:
    `takeOverAllies`, `alertHurtUnaware`, `settleFallen`, `fillBubbles` (`shareAttackSlots`, `fillAttackSlots`, `fillAllies`).
    `stepCrowd`: per due Soldier `senseAround`, `chooseWalk` (`walkToRing`, `walkToPlace`) and `moveSoldier`, then
    `landBlows` and `battleRules`; a Soldier's look and walk go through two objects made once a Tick, so the loop makes no
    object per Soldier, and 1,500 Ticks of a whole Crowd take the same time as before. Checked: every Tick of AI Battles
    (two maps and the open field) and of Delver Runs (solo and with allies) hashes as before.
  - `solveSkeleton` stays one function (318 lines), on purpose. Split into phases (frame, arms, legs, placement) that hand
    their values on through module scratch (as `out*` does), it gave the same 8,512 solves bit for bit but measured 15 to
    20% slower (3.6 to 3.8 us a solve against 2.8 to 3.3, interleaved runs); the legs alone split off cost about 15%. Its
    working values live in locals, and the hot loop pays for moving them to memory. A comment on it says so.
  - `stepSquads` (45 lines) follows `stepCrowd`: `squadThink` builds a `SquadThink` once a Tick that has brains due (the Squads
    as they stood, the next columns, each due Squad's Soldiers, the rally and merge lookups, the scratch), and each due Squad
    runs `thinkSquad`: `countSquad`, then `respawnSquad` when empty, `fallBack` (and its merge) when broken, else
    `contactWith` and `followOrder`. A Squad's count goes into one object of the Tick, so the loop makes no object per Squad
    (`closeRanks`' place edit is now made once a Tick, not once a Squad). Checked: every Tick of the AI Battles and Delver
    Runs, and 6,000 Ticks of a whole Crowd on the open field, the bridge and the platform (39 respawns, 46 merges), hash as
    before, in the same time (interleaved runs).
  - `stepDelver` (23 lines): `nextFloor` once the fade is over; else `floorStep` (traitors, Bubbles, the Duel, XP, the Crowd)
    builds a `DelverStep` (the Duel, the Run, the score, status and next Duel, the events) that the phases carry on: `defeat`,
    then on an Exploring Tick `revealAround`, `wipeWarbands`, `useItems`, `restAtFires`, `climbStairs` (`winRun`). Checked:
    every Tick of the AI Battles and of eight Delver Runs (solo and with one to three allies; two won, one lost, a Boss beaten,
    Stairs taken) hashes as before.
  - `judgeFields` (13 lines) builds a `FieldJudge` once a Floor (the plan and its build, the Halls' centres, the cached fields,
    the markers and Passage ends, the lines found) and runs one function per rule in the old order: `judgeHallsReached`,
    `judgePassageWalk`, `judgeMarkers`, `judgeSight`, `judgeGalleries`, `judgeTiers`, `judgeLavaWalk`, `judgeSetPieceWalk`
    (`judgeSpiralEdges`, `judgeBridgeArms`), `judgeRoomWalk`. The three copies of the doorway point and of the field check are
    `insideDoorway` and `reachesCentre`, and the file's four local `eq` helpers are one (the same expressions). Checked: the same
    verdicts on 1,760 judgings (seeds 1-40 on every Floor, and built Floors judged against plans moved off them, so every
    rule's failure lines run), the same AI check report (seeds 1-20, Floors 1, 5, 9), and in the Map Editor Floors open with no
    check or AI problem.
  - `thinkWarband` stays one function (234 lines), on purpose. Past its count and regroup, its four mode branches (GUARD,
    PATROL, CHASE, RETURN) share the anchor's place and level, `lagging`, `broken`, `team` and six closures over them (`sees`
    and `nearestPoint` remember their answer for the Warband, `arrived`, `walkTo`, `giveUp`, `nearest`): split, every part
    would take all of it in a per-Warband object, which is not a move.
  - `placeLava` (6 lines, `sim/delver/planner/lava.ts`): `roomLava`, `lavaBridges` (`lavaBridge` per reserved Hall), `rolledLava`
    (`hallLava` per picked Hall). A `LavaHall` holds what a Hall's lava kinds share (its rect, the lanes, the band's width, `two`, the
    Passage's half width); `troughs`, `river`, `pit` and their helpers are module functions of it. The three copies of the `z0`-then-`x0`
    sort are one `byZX` (the same expression). Checked: the same FloorPlan, set-piece drops and verdicts on 2,430 plans (seeds 1-40 on
    every Floor, attempts 0-2, shipped and `--piece cross`; the gallery Floors on seeds 1-10), the same AI check report (seeds 1-20,
    Floors 1, 5, 9), and in the Map Editor Floors open with no check or AI problem.
  - `jumpLinks` (6 lines, `sim/nav.ts`): `jumpSearch` builds a `JumpSearch` once a navmesh (the Jump's reach, the walk groups and what
    walking reaches, the checks on a Jump, the Links found), then `ontoTargets` and `offSources` run their tries through `searchEdge`.
    It runs once per Arena build (the navmesh is cached per Arena and Tuning Data), not in a Tick. Checked: the same navmesh on 211
    Arenas (the named ones, the Battle maps and the open field, five Generated Arenas per Kit, the drawn rooms, 108 generated Floors
    and cross, spiral and gallery Floors: 5,491 jump Links), built in the same time (interleaved runs).
  - The guard: each one's length (`src/layering.test.ts`, "the long functions stay split"), `solveSkeleton`'s and
    `thinkWarband`'s at their present length.
  - Still over 200 lines (top-level functions): none in the Simulation, the generator or the Tuning Data but `solveSkeleton` and
    `thinkWarband`, which stay whole on purpose. The UI's: `startSandbox`, `addFolders`, `addMenus`, `addChecks`, `startEditor`,
    `startGame`, `startBattleView`, `addRoomMode`, `addTuningPanels` (and, just over, `startMapEditor`, `startBattleSpectator`,
    `checkMap`, `mapModel`). A possible later step; like Stage 7 they need manual testing in the browser, so they are not split here.
- **"Stage N" comments:** the bare ones in the files touched (`sim/delverLoot.ts`, `tuning/index.ts`, `tuning/delver.ts`,
  `tuning/battle.ts`, `map/compile.ts`, `sim/bubble.ts`, `sim/crowd.ts`, `sim/squad.ts`, `sim/delver/judge.ts`,
  `sim/delver/planner/lava.ts`) now say what the code does; those that link a plan doc and its stage are kept. `sim/skeleton.ts`
  and `sim/nav.ts` have none, and `sim/delverRun.ts`'s all link `delver.md`.

---

## Order and size
| Stage | Size | Risk | Why here |
|---|---|---|---|
| 1 | small–medium | low | Unblocks the rest: modules can be split without dragging the Arena registry along. |
| 2 | small | low | Mostly deleting code. |
| 3 | medium | medium (online) | Better error reports for bad messages; shortens the Tuning Data parsers for Stage 8. |
| 4 | large | low | Well pinned by golden tests. The safest big split. |
| 5 | large | high | The most-changed file; little automated coverage. |
| 6 | large | medium | Well tested, but the AI must stay identical across peers. |
| 7 | medium | medium | Manual testing only. |
| 8 | ongoing | low | |

Stages 4 to 7 do not depend on each other and can go in any order after 1.

## Decisions
- **2a:** delete the Stage 0 bench prototypes. Done.
- **The layering guard:** stays a Vitest test (`src/layering.test.ts`), not ESLint. It needs no new dependency, runs
  with `npm test` (and in the deploy workflow, `npm run test:all`, before every deploy), and can check what ESLint's `no-restricted-imports` cannot: import cycles
  (Stage 1) and the determinism rule (Stage 8). Revisit if the project wants a general style linter anyway.
- **Stage 5:** no two screens are meant to be active together. The `Screen` type may forbid every combination of two.
  If step 1's list finds the current code reaching one, that is a bug to fix in its own commit, not a case to keep.
