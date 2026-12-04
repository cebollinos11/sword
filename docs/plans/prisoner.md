# Delver: the Prisoner Hall and the Companion

> Status: scope agreed with the user (2026-12-04). Stage 1 done (2026-12-04): the Prisoner Hall and its cage in the generator, shipped off. Builds on the Delver Run (`docs/plans/delver.md`: the Floor generator, Warbands, elites, Rest fires, the Ally AI), its traitors' reserved Pool slot (Stage 8a, `delverTraitors.ts`) and Delver XP (`docs/plans/delver-xp.md`). Each Stage ends with a `### Result`, as in the other plans.

## Context
A Delver Run's party is fixed when the Run starts: the Lineup's Team 0 Fighters, Players and AI allies, in Pool slots 0 to 3. Nothing found on a Floor changes who fights for the party.

We want a rare side room where the party can win a new fighter: a **Prisoner Hall**, with a fighter locked in a cage against one wall and a Warband guarding it. When the party wipes the guard Warband, the cage opens and the prisoner joins the party as an AI ally, a **Companion**, until it dies.

## Decisions (the user's answers, 2026-12-04)
- **The prisoner is a Troop of the tier, turned.** It is picked by seed from the Troops the Floor's tier may field (`minTier`). It keeps that Troop's Body, Weapon, Style, Mods and Quirks, but its max HP is **100**, not the Troop's. Its **Size follows the 100 HP** by `delver.sizeHp`, as a Soldier's follows its own HP, so a Companion is a little big.
- **The guards are one Warband with the Soldiers of two**: the units of one **elite** Encounter (the tier's `elite` pool, with their Relics) and of one **Guard** Encounter (the tier's `guard` pool), merged into a single Warband at a single post. It drops loot (as an elite Warband) and gives XP as usual. The cage opens once it is wiped, wherever its last Soldier falls (a chase out of the Hall still counts). (Changed 2026-12-04, the user's call: it was two Warbands.)
- **The caged prisoner is untouchable.** The cage is solid. Until it opens the prisoner is no Fighter, only a figure drawn inside it, **static in the last pose of `KnockdownWall`** (`data/motions/knockdownwall.json`: slumped, sitting with its back against a Wall), its back to the cage's rear bars, facing the door. (The user's call, 2026-12-04.) When the cage opens, the Companion steps out as a full Team 0 Fighter.
- **The party can grow past four, up to one Companion at a time.** The Companion takes a Pool slot of its own, past the party's and the traitors'.
- **When a Companion is already alive**, a Prisoner Hall still appears and its guards still fight. When they are wiped, the prisoner stays caged and the cage **drops one extra item per Player** instead.
- **The Companion stays until it dies.** It goes down the Stairs with the party, Floor after Floor. **It heals at a fire** like a Player (`dungeon.restHeal`; today AI allies do not). **It is never revived**: not by a fire, not by the Stairs. Once it falls it is gone for the Run, and a later Prisoner Hall can give a new one.
- **Rare: about one Floor in three** has a Prisoner Hall. It is never on Floor 1 or a Boss Floor.
- **Off the main path**, as a Treasure Hall is: a side Hall the party chooses to go to.

## Claude's calls, flagged for the user
- **The prisoner plays its Troop's Expert variant** (its difficulty, Style and Quirks), whatever the tier, since you asked for a skilled AI. Only the variant's HP is replaced by 100. (A Bruiser's Beginner variant is `Dumb`, for one, so the Expert variant also avoids an ally that never defends.)
- **"100 max HP" is final.** The Troop's own `maxHp` Mod (if it has one) and `delver.tierHp` don't change it, but its other Mods (damage, pace) apply.
- **The Companion's Pool slot is always kept for it**, even while there is no Companion, as a traitor's slot is (`traitorSlot`). The Bubble then has one Attack Slot fewer for enemies all Run. That's simpler and safer for Rollback than a slot that changes hands; with 16 slots, one fewer for enemies is a small cost.
- **The cage is geometry that never moves.** The navmesh and the Arena are built once per Floor, so the cage stays a solid Block for the whole Floor. "Opening" it is drawing its door open, with the Companion appearing at a spot just outside the door. Nothing walks into the cage.
- **A Companion takes no pickups and has no Inventory**, like an AI ally. Its kills earn the party XP, as an AI ally's do (`delver-xp.md`). Its standing counts at the Stairs (the whole living party does), and the Ally AI walks it there.
- **The merged Warband is an elite** (its rank, its drop and its loot weights), since half its Soldiers are. Each Soldier keeps its own Encounter's Relics: the elite half has them, the Guard half has none.
- **Its post is the Hall's centre**, between the doorway and the cage (changed in Stage 1: the cage stands against a wall, not at the centre), and it is always filled (no `postFill` roll). It does not count toward `elitePosts`.

## Glossary (proposed, for `CONTEXT.md` with the code that makes it true)
- **Prisoner Hall**: a Hall kind of a Floor with a cage against one wall holding a prisoner, guarded by one Warband made of an elite Encounter's and a Guard Encounter's Soldiers. Its cage opens when that Warband is wiped. _Avoid_: jail, cell (a cell is the lattice's), prison room.
- **Prisoner**: the Troop of the tier held in a Prisoner Hall's cage: drawn only, not a Fighter, slumped in `KnockdownWall`'s last pose. _Avoid_: captive, hostage.
- **Companion**: a freed Prisoner, a Team 0 Fighter driven by the Ally AI in the Companion slot, kept across Floors until it falls. At most one at a time. _Avoid_: follower, pet, mercenary, recruit.

## How it fits the existing code
- **The Hall kind** (`src/sim/delver/plan.ts`, `DelverHallKind`): a new `Prisoner`, picked in step 7 (kinds) after the Treasure Hall and by the same rule (off the path to the Stairs, never the Entrance or an in-line Hall). The roll is per Floor: `delver.floor.prisoners`, a percent per tier, and none on Floor 1 or a Boss Floor. New `SALT` keys go after the last one, so no existing pick moves. `DELVER_VERSION` goes up.
- **The cage** (`planner/prisoners.ts`, written by `source.ts`): the Hall's one solid Block, `CAGE_WIDE` (4 m) along a wall by `CAGE_DEEP` (2 m) out from it, to the ceiling, edges on odd metres, so the AI and the judge see it as a notch of the Hall. It stands against a wall no Passage leaves by, the one opposite the doorway toward the Entrance when it can, clear of every doorway's lane and of the square round the centre (`MARKER_KEEP`). It was first meant for the centre (changed in Stage 1): the Hall's centre is every rule's and the AI's point of the Hall (the reach checks, patrol points, the Reveal), so it stays open floor. The plan's markers gain `prisoners?: { hall, cage, wall, exit, post }[]` (absent with none): the exit is `CAGE_EXIT` (1.5 m) in front of the door's middle, the post the Hall's centre. A Prisoner Hall takes no set piece, gallery, split, pit, dais, lava, shape or pillar, so the cage always stands on the Hall's flat floor.
- **The guards** (`warbands.ts`, `deployWarbands`): the Prisoner post is always filled by one Warband whose rows are an elite template's (picked from `pools.elite`, with its `eliteSet`) followed by a Guard template's (picked from `pools.guard`), with new `WARBAND_SALT` keys. Its rank is `ELITE`. Each Soldier's Relics follow the template it came from, so `Planned` needs a per-row elite set rather than one for the Warband. The deploy records which Warband guards the cage, so the Run can tell when it is in `RunState.wiped`.
- **The prisoner** (a new `src/sim/delverPrisoner.ts`, pure): `prisonerTroop(tuning, seed, floor)` picks the Troop (seeded among the tier's Troops) and its Expert variant. It is derived from the Run seed and the Floor, so no new state is needed to know who sits in the cage.
- **The Companion's state** (`RunState`, hashed and snapshotted): `companion?: { troop: number; hp: number }`, present while one lives. It's set on the Tick the cage opens and cleared when its Fighter falls. `floorDuel` rebuilds the Companion's Fighter in its slot from it at the next Floor's Entrance spawn (HP carried, never revived), as it rebuilds the party from `previous`. `RunState.prisoners`: whether this Floor's cage has opened (or given its loot), so it acts only once.
- **The Companion slot**: `companionSlot(config) = config.teams.length + (config.traitors?.length ?? 0)`, kept out of every Bubble as a traitor's slot is. Out of play (unbound) while there is no Companion.
- **Opening the cage** (a step in the Gauntlet branch of `stepMatch`, after the wipe check): when the guard Warband is wiped and the cage hasn't acted, then
  - with no living Companion: bind the slot as a Team 0 Fighter at the cage's exit, its Body, Weapon, Mods and Quirks from the Troop, 100 max HP, Size by `sizeHp(100)`. Set `RunState.companion` and emit `PrisonerFreed`.
  - with one: drop one item per Player at the exit (as `warbandDrops` does, with its own salt) and emit `PrisonerKept`.
- **Fires** (`restUsed[].healed`): the Companion's slot takes a fire's heal like a Player's. `presentPlayers` and the revive leave it out.
- **The Controller** (`src/controllers/lineup.ts`, `allyAi.ts`): the Companion slot gets an Ally AI whose difficulty, Style and Quirks come from its Troop's Expert variant. It is built when the slot comes into play, from `RunState.companion.troop` alone, so every peer builds the same AI (ADR 0005) and Rollback needs nothing more.
- **Render and HUD**: a cage model (bars round the Block, a door that swings open), the prisoner's Body inside, frozen in `KnockdownWall`'s last pose (the Motion sampled at its end, through the Skeleton and IK as the Fighters' are, once, for a render-only Skeleton) with its back to the rear bars. Render-only: none of it is in the Simulation.
- **No HUD of its own** (the user's call, 2026-12-04). Before it is freed the prisoner shows nowhere but in the world: no minimap or Floor Map icon (the Hall shows as any Hall), no marker, no text. Once freed the Companion looks exactly like any other AI ally: the same HP bar, the same name style, the same everything; no banner, no special line on the results screen.

## Stages
### Stage 1: the Prisoner Hall in the generator
**Model**: Opus. The Hall kind, its roll and placement, the cage Block and its markers, the two posts, `DELVER_VERSION`. Tuning `delver.floor.prisoners` shipped at 0 until the switch.
- **Test in the Map Editor and with the AI check**, not by playing a Run (`delver.md`, "Testing the generator"). Add a `&delverPrisoner=1` editor option (like `delverPiece`) that forces one onto the Floor.
- **Done**: `npm run ai-walk -- --seeds 1-50 --floors 2,5,8` clean with the forced option; the judge's soak shows about one Floor in three with a Prisoner Hall once switched on, none on Floor 1 or Boss Floors, and every one off the path; golden pins updated; a screenshot in the editor.

### Result
Done 2026-12-04. `DELVER_VERSION` 18 → 19; `delver.floor.prisoners.percent` ships [0, 0, 0], and with it every Floor is byte for byte as before (the golden pins pass unchanged, and no new pick is made).
- **The Hall** (`src/sim/delver/planner/prisoners.ts`): `prisonerRolled` (never Floor 1, a Boss Floor or the Set Piece Gallery; else the tier's percent, `SALT.prisoner` 87). `choosePrisoner`, called in `chooseKinds` right after the Treasure: of the kindless Halls off the main path with no gallery, feature or reserved Lava Bridge, the furthest from the main path (ties by `SALT.prisonerPick` 88) whose cage fits. Then `shapeHalls` gives it its cage as its one solid and nothing else. A Floor rolled with no fitting Hall has none (`SetPieceDrops.prisoner`).
- **Kept leaves** (a change found by the probe): at first only 72 % of rolled Floors got one. The cage never failed to fit; every miss was a Floor whose free side Halls had all taken a set piece, gallery, split or pit, which are picked long before the kinds. So `reservePrisoner` (step 3a, before the set pieces) keeps 2 non-great leaves plain on a rolled Floor (`SALT.prisonerKeep` 89), and the pick tries them first. That raised it to 84 % (3 leaves gave 87 %, for more features lost, so 2 were kept). The misses left are mostly Floors with no kindless Hall off the main path at all, nearly all on Floor 2 (a tier-1 Floor of 7 Halls). Stage 5 tunes the percent with this in mind.
- **The judge**: a plan-only `prisoners` rule (at most one, not on Floor 1 or a Boss Floor, off the main path, a plain rect Hall whose one solid is the cage, against a door-free wall, exit 1 m or more in front of it, exit and post on the floor). The exit and post join the markers, so `markers`, `shapes` and `sight` judge them (the post as a post).
- **The editor and the AI check**: the Map Editor's File folder has a **Prisoner Hall** checkbox, and `&delverPrisoner=1` sets it (`devDelverFloor`); `npm run ai-walk -- --prisoner` deals the Floors the same way, and the walk's targets include the cage's exit. The render gives the kind its clutter and torch colour (as a Fight Hall); the maps show it as any Hall.
- **Numbers**: probe over 504 (seed, Floor) pairs with the Prisoner forced, 280 of them eligible: 235 Prisoner Halls (84 %), cage walls even (n 57, e 61, s 58, w 59), no `prisoners` or `shapes` refusal. `npm run ai-walk -- --seeds 1-50 --floors 2,5,8 --prisoner`: 150 Floors, 0 with problems, 2584 legs, all arrived. `npm test`: 3995 passed.
- **Tests**: `src/sim/delver/prisoner.test.ts` (off when shipped; never Floor 1 or a Boss Floor and on over 75 % of the others when forced; the cage, exit and post where the Design puts them; the same plan twice; built Floors pass the judge with the cage a Block to the ceiling; the judge refuses each misplacement), plus the tuning keys and salts in the existing tests.
- **Screenshot**: `docs/plans/prisoner/editor-seed3-floor5.png`: seed 3, Floor 5, `hall4` (top left; the editor's top view is mirrored on x), its cage the 4 × 2 m Block against the wall opposite its doorway. In the editor it reads only as a faint notch; Stage 4 draws the bars.

### Stage 2: the guards
**Model**: Opus. One Warband of an elite and a Guard Encounter's Soldiers deployed at the Prisoner post, recorded as the cage's guard, each Soldier with its own template's Relics. Check its Formation stands clear of the cage, and that it guards, wanders and chases as any Warband does.
- **Done**: `delverWarbands.test.ts` cases; the Set Piece Gallery gets a Prisoner Hall (so it can be played in one go).

### Stage 3: the Companion in the Simulation
**Model**: Opus. `prisonerTroop`, `RunState.companion` and `prisoners`, the Companion slot, opening the cage, the loot instead, carrying it across Floors, the fire's heal, never a revive, its kills' XP. Events `PrisonerFreed` and `PrisonerKept`.
- **Done**: tests for each rule (freed once; loot instead with one alive; a fallen Companion stays gone across the Stairs; healed at a fire, not revived; a later Hall frees a new one after it falls; a chase out of the Hall still opens it), a determinism/hash test, a takeover and resync check online.

### Stage 4: the Controller and presentation
**Model**: Sonnet. The Ally AI for the slot; the cage model and the prisoner figure in `KnockdownWall`'s last pose; the Companion shown as any AI ally (it should take no HUD code of its own beyond counting its slot as an ally).
- **Done**: an `autopilot` Run through Floors 1 to 9 with a forced Prisoner Hall on Floor 2, the Companion fighting and following; a short Run played by the user to judge how it feels.

### Stage 5: the switch and tuning
Ship `delver.floor.prisoners` (starting at about 33 % per tier) and judge, with the user, how strong a Companion is at 100 HP on each tier.

## Open questions
None at present.
