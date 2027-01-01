# Throwables: the Throwing Spear and the Fuma Shuriken

> A fourth Throwable, the Grappling Hook, came later: `hook.md`; a fifth, the Fireworks Cannon: `fireworks-cannon.md`; a sixth, the Explosive Ace: `explosive-ace.md`; and a seventh, the Boulder: `delver-giants.md`.

> Status: built (Stages 1 to 6, 2026-12-08); the hands-on playtest and its tuning are left to the user. Scope agreed with the user (2026-12-08), open points settled the same day. Decisions under **Decisions** are the user's answers and are fixed. Items marked _(default)_ are Claude's proposals the user has not ruled on: change them here before Stage 1 if they are wrong. Numbers are starting values for tuning.

> The roster named here (Uruk, Bruiser, Squire, Revenant and others) was replaced on 2026-12-27: docs/plans/delver-troops.md, "The roster by rarity".

## Context

The ask: support different thrown weapons. Today every Fighter carries Throwing Daggers (ADR 0008, `src/sim/dagger.ts`, `data/dagger.json`). Add two more, each with its own rules:

- **Throwing Spear**: less homing, unblockable, always knocks down, no Slow, a slower Wind-up but a faster flight.
- **Fuma Shuriken** (a big four-bladed throwing star): less homing, unblockable, cuts through Fighters and stops only at a Wall or Walk Surface, a slower Wind-up.

A Fighter carries exactly one kind. Duels pick it per Fighter, beside the melee Weapon. In a Run the Players start with Throwing Daggers and find the others as loot. The AI learns to throw each one and to dodge each one.

### Name

**Throwable** _(default)_: the kind of thrown weapon a Fighter carries (Throwing Daggers, Throwing Spear, Fuma Shuriken). It is not a **Weapon**: a Weapon is what a Fighter wields in melee, and a Fighter has one of each. CONTEXT.md's **Throw** Action stays the one Action for all three, and **Throwing Dagger** stays the name of the default one. Code: `throwable` on the Fighter, `SimState.daggers` becomes `SimState.thrown` (`ThrownState` with a `kind`).

## Decisions (the user's answers, 2026-12-08)

- **Ammo**: few, with one back on each kill, as daggers work today. Spear 2 and Fuma 1 per Duel, each a tunable `count`. No picking a thrown one up off the floor.
- **Unblockable, except by a shield**: a sword (or any Weapon) Block does nothing against a Spear or a Fuma, and neither does a Chamber. They are dodged by moving out of the path: a sidestep, a Jump, a Crouch, cover. **A shield (the Sword and Shield) Blocks both**, by the dagger's rule (facing the thrower, raised after it left the hand: ADR 0008), since a shield already Blocks every Direction (ADR 0031).
- **A shield Blocks a Spear cleanly**: no damage, no Knockdown, only a strong Block Impact.
- **The Fuma hits everyone it passes through, teammates included** (friendly fire), each Fighter at most once per throw. Only the thrower is never hit by its own Fuma.
- **Delve: a new Throwable slot.** Each Player's Fighter has exactly one Throwable equipped, Throwing Daggers to begin with. A Spear or a Fuma is a new Item kind that drops as loot and is carried in the Relic and Consumable bag. Equipping one swaps it with the equipped Throwable; the Throwing Daggers are always there to go back to (they are never an Item, never dropped). Its Rarity scales its damage, as a Weapon's does (`loot.rarity.weaponDamage`).
- **AI Fighters' Throwable is assignable** in all three places:
  - a Duel's **AI Seat** in the Lobby (beside its Weapon, Style and Quirks);
  - a **Delver Prefab**, which a **Variant** may override (`data/delver.json`);
  - a **Battle Troop** (`battle.troops`).
- **Looks**: built from primitives, as the dagger is. The Spear is a shaft with an iron head, flying point first and pitching down along its arc. The Fuma is a four-bladed star around a ring, flying flat and spinning fast. Each has its **own Throw Motion** (Motion override), authored in the Editor: the Spear an overhand javelin throw, the Fuma a wide side-arm whirl.
- **Swapping Throwables in a Run carries the count left over**, capped to the new kind's count, so a swap is never a free refill.
- **Battle Soldiers still never throw**: a Battle Troop may name a Throwable (its promoted Soldier carries it, and a Player who takes the Soldier over throws it), but `battle.soldier.style` keeps `throwRate` 0.
- **Delver Prefabs**: the Cutthroat (snake, uncommon) carries the Fuma; the Spear goes to the uruk-bodied Prefabs that are not common, the Uruk (rare) and the Warden Boss (rare), and to the Halberdier (asturian, uncommon; Claude's pick, as a polearm soldier). **Common Prefabs never throw** (user, 2026-12-08): the Goblin, the Goblin Halberdier and the Ork keep their NoDaggers Quirk (now NoThrow) and their Throwing Daggers, and the parser refuses a common Prefab, or a Variant of one, without NoThrow, so a new common Prefab cannot throw by mistake.
- **The starting numbers below are accepted** as the values to build with, then tuned in play.
- **The Throwing Dagger Relics work for any Throwable**: the Throwable Bandolier gives +1 of whatever is carried and Honed Daggers ×1.4 its damage. Their effect keys (`daggers`, `daggerDamage`) become `throwables` and `throwableDamage`, with the old names still read for saves and data.

## Proposed rules _(default)_

| | Throwing Daggers (today) | Throwing Spear | Fuma Shuriken |
|---|---|---|---|
| Count per Duel | 3 | 2 | 1 |
| Wind-up to the held pose | 0.8 s | 1.2 s | 1.2 s |
| Flight speed | 18 m/s | 28 m/s | 15 m/s |
| Homing turn / cone / range | 60°/s, 25°, 20 m | 20°/s, 15°, 20 m | 20°/s, 15°, 20 m |
| Size (sweep radius) | 0.04 m | 0.05 m | 0.7 m (the star's reach) |
| Damage (× Hit Zone) | 5 | 20 | 30 to each Fighter |
| On a Hit | Stagger + Slow | Knockdown (always, ground or air) | Stagger (Knockdown in the air, as today) |
| Blocked by | any Block raised in time | a shield only | a shield only |
| Stops at | first Fighter, Wall, Walk Surface | first Fighter, Wall, Walk Surface | the 4th Wall or Walk Surface it meets: it bounces off the first 3 (or its range runs out) |
| Gravity | full | full | low (it glides almost flat) |
| Flies at most | 90 Ticks | 90 Ticks | 120 Ticks |

More rules _(default)_:

- **The hand**: all three are thrown with the off (left) hand, so the melee Weapon stays in the sword hand and the Throw stays one Action. The rules on who may Throw stay as they are (`canThrow`): a Twin Swords or Sword and Shield wielder Throws only Sheathed.
- **A Spear's Knockdown** is the ordinary Knockdown (a push away, down, the Get-up), pushed along the Spear's flight; it deals the Spear's damage, not the Kick's 5. A Fighter already down is hit normally (pushed again, not restarted).
- **A Fuma passing through** a Fighter loses no speed. A Fuma Blocked by a shield stops there, like a dagger.
- **Teammates**: the Spear (like the dagger) passes through the thrower's teammates. Only the Fuma has friendly fire.
- **A Battle's Crowd** _(changed, ADR 0033)_: a Throwable Hits a Soldier still in the Crowd by rule (`src/sim/daggerCrowd.ts`): damage only, and a kill of one counts as any kill (the thrower's reward, XP, Run stats, a Battle Player's kills, Tickets, a Warband's wipe). It was first never hit by any Throwable.
- **Kill refund** gives back one of the Fighter's current kind, up to its count (with Bandolier).
- **Delve loot**: Spear and Fuma join the Weapon / Relic / Consumable pool as a fourth kind (`loot.weights.Throwable`, small). Swapping carries the count left over (see Decisions); a new Floor or Duel start refills to the equipped kind's count.
- **Online and Rollback**: the Throwable is part of the Match (the Lineup and the Lobby carry it, like the Weapon) and of the Fighter state, so it is hashed, snapshotted and rolled back like the rest. The thrown objects stay deterministic Simulation state (ADR 0008).

## The AI

- **Throwing**: the same `toss` and `throwAim` (`src/controllers/ai/throwing.ts`), reading the kind's speed, gravity, loft and Wind-up instead of the dagger's. Per kind _(default)_:
  - **Spear**: worth more per throw (a Knockdown opens a free swing), so it throws it at a standing target too and follows up a Knockdown by closing in. It does not throw at a shield facing it.
  - **Fuma**: it throws only when no ally stands near the line, with a margin for the Fuma's size (`clearLine` widened), and prefers a line that passes through two or more enemies.
  - The NoDaggers Quirk becomes **NoThrow** (it never throws any Throwable), with the old name still read.
- **Dodging** (`src/controllers/ai/defence.ts`, `dodgeThrow`):
  - Daggers: unchanged (turn and Block).
  - Spear and Fuma: it does not Block, unless it bears a shield. It reads the throw coming (Reaction Time ago, from the state, as for daggers), predicts the path, and gets out of it: a sidestep across the line, or a Crouch under a Fuma, or a Jump. It never Jumps where the Simulation's own arc says it would land somewhere deadly (as every AI Jump is checked today).
  - How well, by difficulty and mistake rate, as the dagger answer today. Dumb never answers any of them.
- **Whirlwind answers** that use a dagger today may use the Spear (its Knockdown stops a Spin); the Fuma is not used there.

## Out of scope

- Picking a thrown Spear or Fuma back up off the floor; a Fuma that comes back like a boomerang.
- Parrying a thrown weapon blade on blade (ADR 0008 keeps that a separate future concept).
- Blender models (primitives only); new sounds beyond reusing and pitching the dagger's throw, whoosh and hit sounds _(default: a heavier whoosh for the Spear and a looping whirr for the Fuma, if cheap)_.
- New Relics for the Spear or the Fuma.
- Throwables hitting Crowd Soldiers.
- Changing any Battle Troop's Throwable, or any Delver Prefab's beyond the Cutthroat, Uruk, Warden and Halberdier.

## Stages _(default)_

1. **Data and Simulation**: `data/throwables/` (one file each: `dagger.json` moved, `spear.json`, `fuma.json`), parsing and validation, the Throwable on the Fighter and in the Match, `SimState.thrown` with a kind, the per-kind flight, contact (shield-only Block, Spear Knockdown, Fuma pass-through and friendly fire), kill refund, Relic keys renamed. A new ADR for the unblockable, cutting-through throws. Tests beside the dagger's (`daggerFlight`, `daggerContact`, `daggerHoming`).
2. **Looks and Motions**: the Spear and the Fuma drawn from primitives, in the hand and in flight; their Throw Motion overrides, authored in the Editor; HUD count shows the kind; sounds.
3. **Duel selection**: the menu's Throwable pick for each Player, the Lobby's for each AI Seat and for each Member online, carried in the Lineup.
4. **AI**: throwing and dodging per kind, NoThrow; tests in the style of `aiWhirlwind.test.ts` (an AI dodges a Spear and a Fuma a fair share of the time, never Blocks one without a shield, never Fumas an ally).
5. **Delve and Troops**: the Throwable Item kind, the Inventory slot (swaps carry the count over), loot weights, the inventory screen and pickup labels; `throwable` on Delver Prefabs and Variants and on Battle Troops; the Cutthroat's Fuma, the Spears of the Uruk, the Warden and the Halberdier, and the parser rule that a common Prefab has NoThrow; a check in the Map Editor's AI check that they throw.
6. **Docs and playtest**: CONTEXT.md (Throwable, Throw, Throwing Dagger, Slow, Knockdown, Relic, Item, Inventory, Troop, Quirk, Reaction Time), ADR 0008's follow-up, tuning pass.

## Still open

Nothing: all four open points were settled on 2026-12-08 (see Decisions).

## Progress

- [x] Stage 1: data and Simulation
- [x] Stage 2: looks and Motions
- [x] Stage 3: Duel selection
- [x] Stage 4: AI
- [x] Stage 5: Delve and Troops
- [x] Stage 6: docs and playtest (docs and the measured tuning done; the hands-on playtest is the user's)

## Results

### Stage 1 result

Built 2026-12-08. ADR 0032.

- **Tuning Data**: `src/tuning/throwables.ts` (`ThrowableTuning`, `THROWING_DAGGERS`, the rule flags `onHit`, `shieldOnly`, `pierces`, `friendlyFire`, and the Spear's `knockdownSlide`), `data/throwables.json` (the Spear and the Fuma, the table's numbers). `throwableTuning(tuning, name)` reads any kind; `throwableNames` lists them. `DaggerTuning` extends `ThrowableTuning` (its rules are `DAGGER_RULES`), so every Throwable reads alike.
- **Motions**: `ThrowSpear` and `ThrowFuma` (data/motions/throwspear.json, throwfuma.json): for now the dagger's Throw retimed to a 1.2 s Wind-up (Release and Recovery as long as the dagger's). Stage 2 authors their real poses. A kind names its Throw Motion (`motion`); `throwTimings` and the Throw Action play it (`throwMotionName`).
- **Simulation**: `FighterState.throwable` (absent: daggers), `DaggerState.kind` and `struck` (absent for a dagger), so every existing state hashes as before. `withThrowable(f, kind, tuning)` gives a Fighter a kind and a full count. Flight reads the kind's numbers (`kindOf`); `findDaggerContacts` and `resolveDaggers` apply its flags; the events carry `kind`. A Spear's Knockdown is `pushDown` along its flight (so it starts Chain Knockdowns, as a Heavy Blow does). A Fuma kill of a teammate rewards nothing.
- **Online**: the snapshot validator takes `throwable`, `kind` and `struck`.
- **Tests**: `src/sim/throwables.test.ts`.

Deviations from the plan, all to keep the change small (ADR 0032 says the same):
- The daggers stay in data/dagger.json and the other kinds share one file, data/throwables.json, rather than `data/throwables/` with one file each.
- `SimState.daggers`, `FighterState.daggers` and the `Dagger*` events keep their names, now meaning any Throwable; they gain a `kind`.
- The Relic effect keys stay `daggers` and `daggerDamage`: they already apply to whatever Throwable a Fighter carries. Only their wording on screen changes (Stage 5).
- No Fighter carries a Spear or a Fuma yet outside the tests: Stage 3 wires the Duel pick, Stage 5 the Delve.

### Stage 2 result

Built 2026-12-08.

- **Looks**: `src/render/throwableLooks.ts`. The Throwing Spear is a 1.6 m wooden shaft with a socketed iron head (`spearMesh`), held at its centre in the left hand pointing where the Fighter aims, a little up (`heldSpear`), flying point first and pitching down with its arc (`orientAlong` its velocity, lerped between Ticks). The Fuma Shuriken is four swept blades round a ring (`fumaMesh`), held flat by its ring in the left hand, a blade back toward the body (`heldFuma`), flying level with its leading blade along its flight and spinning `FUMA_TURNS_PER_SECOND` (4) turns a second about its ring (`orientFuma`, `fumaSpin`: a pure function of the Throwable's own Ticks). Both show from the first Tick of the Wind-up. `DaggerViews` (src/render/daggerView.ts) draws every kind, each by its `look`, with its own trail (the Spear's an upright edge at its butt, the Fuma's across its width). A Spear in a Fighter is kept in its body frame (`bodyFrame`, `spearEmbed`, `spearInBody`: pelvis to chest, across the shoulders) and follows the drawn body through the Knockdown; it is pulled out as the victim starts Rising (or once it is no longer down). A Fuma never sticks in a body: it cuts on. A stuck Spear or Fuma is driven its leading point in (`stuckCentre`, `STUCK_DEPTH`); a deflected one tumbles (the Spear slower) and lies flat where it lands.
- **Tuning Data**: each kind names its look (`look`: `dagger`, `spear` or `fuma`, `THROWABLE_LOOKS`), so the Renderer, the HUD and the sounds read it, not the kind's name.
- **Motions**: `ThrowSpear` (overhand javelin: the shaft drawn back level over the shoulder, the torso twisted away, weight on the back foot, then the arm whips through as the left foot steps 0.18 m into it) and `ThrowFuma` (spun up high: the star raised across the chest, then held up behind the head, the arm raised gripping its ring, the star standing almost on edge behind the head and back (banked `FUMA_HELD_BANK` 1.2 rad out away from the head: `heldFuma`'s `normal`, render-only), the pelvis turned with a hip `twist` and the shoulders coiled further, feet wide; then whipped forward in an `arc` path with a lunge, leaving the hand still banked the way it was held (`fumaTilt`) and levelling out over 0.3 s (`fumaFlightBank`)). Both keep the 1.2 s Wind-up, the markers (`windUpEnd` 1.2, `releaseEnd` 1.3, 1.65 s long), the left hand as the throwing hand, and the sword hand on the Guard at the start and end (`ThrowSpear` throughout; `ThrowFuma` holds it out to the right as a counterweight through the coil, the blade up, and swings it back on the Release, the same for every Weapon).
- **HUD**: the pips are the carried kind's shape (`throwableLook`, `throwablePipClass`: a thin shaft with a head, a four-point star); `throwableIcon(look)` in src/play/icons.ts.
- **Sounds**: the dagger's cues tagged with the look (`ThrowCue`, `ClinkCue`, `ThunkCue` `look`). The Spear's whoosh, clink and thunk are lower and heavier; its Hit is the heavy hit pitched down, with a Knockdown cue for a fresh fall. The Fuma's are lighter, and while it flies it whirrs every `WHIRR_TICKS` (6) Ticks at its position (`Whirr`, a pure function of its Ticks), so a scrub replays it the same.
- **Sandbox**: a Throwable pick per side (Weapons folder: "yellow throws", "blue throws"), and two scripts: "Throw" (a standing target, a walking one, a shield Block, then a throw into the floor) and "Throw at a line" (three blues in a row, for the Fuma's cut-through). The sandbox draws up to four Fighters.
- **Tests**: `src/render/throwableLooks.test.ts`, and additions to `daggerView.test.ts`, `hud.test.ts`, `icons.test.ts`, `cues.test.ts`, `throwables.test.ts`.

Deviations from the plan:
- The plan put the sandbox's Throwable pick in Stage 3. It is here, to see the looks and Motions without a Duel; Stage 3 still wires the menu and the Lobby.
- A Stage 1 bug fixed: a Spear's Knockdown pushed its victim by the Spear's speed (about 4 m). It is now `knockdownSlide` along its flight (`flightAlong` in src/sim/combat.ts), with a test. Only the Spear's path changed: a dagger-carrier's state and hashes are as before.
- A deflected dagger's tumble was seeded from `Math.random`; it is now seeded from the Tick and the two Fighters (`deflectRandom`), so a deflected dagger also looks a little different from before (render only).
- The Motions were posed in code and checked in the sandbox, not in the Motion Editor.

Numbers to tune:
- The Fuma leaves the hand about 0.96 m up and 0.42 m to the thrower's left of its aim line (the dagger 1.66 m, the Spear about 1.55 m and 0.27 m left), since the Sim launches from the solved left hand. That low, wide launch matters for Stage 4's dodging (a Crouch under it may not work).
- The Fuma's spin (4 turns/s), `WHIRR_TICKS` (6), the Spear's length (1.6 m), how deep it sits in a body (`SPEAR_EMBED_DEPTH` 0.22 m) or a surface (`STUCK_DEPTH`).

Known gaps:
- As for the dagger, the meshes born of an event (a Spear in a body, a stuck or deflected Throwable) are lost on a scrub back or when frames skip Ticks; the held and flying ones are pure functions of the state.
- Not checked against a Wall (the sandbox circle has none); it uses the same planting as the floor.
- A Spear that hits a Fighter already Rising is pulled out at once.

### Stage 3 result

Built 2026-12-08.

- **Match**: `MatchConfig.throwables` (one entry per Fighter: a Throwable name, or null for the Throwing Daggers; absent unless some Fighter carries another, so a Match of daggers has the config and hashes it always had). `createMatch` reads `MatchOptions.throwables` (null, absent or `Throwing Daggers` all mean the daggers), refuses an unknown name, and refuses it in a Run or a Battle. `initialDuel` lays each Fighter's Throwable on it with a full count (`withThrowable`) at every Duel's start and every Rematch's, before a Troop's or a Quirk's Mods.
- **Lineup**: `LineupSlot.throwable` (a Player's pick or an AI's; absent: daggers), checked by `checkLineup`. `lineupMatch` turns it into `throwables` in Duels only. A Troop's slot ignores it until Stage 5 gives Troops a Throwable. Options passed in never set `throwables`: the Lineup is the only source.
- **Lobby**: `Member.throwable` and an AI Seat's `throwable` (absent: daggers; `ownThrowable` keeps `Throwing Daggers` out of the state), sent on `join` and `member`, checked against Tuning Data by the host (an unknown pick is ignored) and the guest. `lobbyLineup` puts them in the slots in Duels only.
- **Online**: the Lineup in the host's hello carries every pick; each peer builds the same `throwables` from it. The hello's Match options may not name `throwables`. A resync must carry the same `config.throwables` and only known Throwables.
- **UI**: the Lobby's loadout has a row of three Throwable buttons under the Weapon, showing each Throwable's icon and name, with a line on what the picked one does (count, what a Hit does, whether it cuts through, what Blocks it). It is shown in Duels only and remembered between sessions (`sword.throwable`). Under More options, each AI Seat has an "AI Throwable" pick. A Seat's line names any Throwable that is not the daggers.
- **Replays**: a recorded Match keeps `config.throwables`, so it plays back with the same Throwables.
- **Tests**: `src/sim/match.test.ts`, `src/controllers/lineup.test.ts`, `src/lobby/throwable.test.ts`, `src/lobby/sync.test.ts` (an online Lobby starts the same Match on both peers), `src/net/messages.test.ts`, `src/editor/replay.test.ts`.

Deviations from the plan:
- The plan carries each Member's pick "in the Lineup". It does, as a Lineup slot field like the Size, rather than as a second list beside `playerWeapons`. So the hello needs no new field.
- The sandbox's Throwable picks were already added in Stage 2.

Known gaps (for Stage 4):
- An AI Seat may now carry a Spear or a Fuma, but the AI still throws and answers them by the dagger's rules: it does not keep a Fuma's line clear of allies and tries to Block a Spear with its sword. Stage 4 teaches it.

The slow suite was not run for this Stage, at the user's request; it is to run once every Stage is in.

### Stage 4 result

Built 2026-12-08.

- **Seeing it**: a Sighting carries the Throwable a Fighter carries (`throwable`, absent for daggers: anyone can see a Spear or a Fuma in a hand), so the AI knows what a Wind-up will throw. The online memory validator takes it.
- **Throwing** (`src/controllers/ai/throwing.ts`): `throwAim` reads the AI's own kind (`ownThrowable`): its speed, gravity and loft, and where its look leaves the hand (`HAND`: the dagger 0.12 m left and 1.65 m up, the Spear 0.27 and 1.55, the Fuma 0.42 and 0.96). `toss`, per kind:
  - a Throwable that knocks down (the Spear) is thrown at a standing target too, at least at `KNOCKDOWN_STANDING` (0.5) of its throws;
  - one only a shield Blocks (the Spear and the Fuma) is never thrown at a shield, raised or not, that faces it (not Sheathed);
  - one that cuts on through Fighters (the Fuma, `pierces`) only down a line no ally stands near (`fumaLine`: within its `radius` plus `FUMA_CLEAR` 0.6 m, from behind it to `FUMA_BEYOND` 6 m past the target, where the ally is and where it will be over Reaction Time), and `FUMA_LINE_BONUS` (2) times as readily with a second enemy along it.
- **Dodging** (`dodgeThrow`, `src/controllers/ai/defence.ts`): a dagger, or anything with a shield of its own, it Blocks as before. A Spear or a Fuma without a shield it never Blocks: rolled once per throw as before (`defendRate`, then `mistakeRate`), it plans a side (`ThrowPlan.side`: the side of the thrower's aim line it stands on, or the side it circles), and jukes (`sidestep`): from `DODGE_LEAD` (18) Ticks before the Release it reads coming it walks across the line to that side, from the Release it cuts back the other way (off the line a thrower leading its walk aims at), and once it has seen the Throwable out (Reaction Time after it left the hand) it steps away from the side of the path it stands on. It keeps on while the thrower's aim is seen off it. `safeMove` keeps it off a ledge.
- **Whirlwind answers**: a Spear may answer a Spin (its Knockdown ends it); a Fuma never does.
- **NoThrow**: the NoDaggers Quirk is now NoThrow (data/ai.json, data/delver.json). The old name still reads everywhere a Quirk is named (`QUIRK_ALIASES`, `quirkName`, `quirkByName`: a Lineup, a Lobby Seat, a Troop, delver.json, which stores it as NoThrow); Tuning Data refuses it as a Quirk's own name.
- **Tests**: `src/controllers/aiThrowables.test.ts` (an Expert sidesteps a Spear and a Fuma most of the time and raises no Block while one comes, a Beginner less often, Dumb never; a close throw is harder to dodge; a shield Blocks both; it hits a still target with each from 4 to 10 m; a Spear at a standing target; never into a facing shield; a Fuma never down a line with an ally on it, before or past the target; two Fuma-carriers a side never wound an ally; NoThrow and NoDaggers throw nothing), additions to `aiWhirlwind.test.ts`, `tuning.test.ts`, `delver.test.ts`, `net/messages.test.ts`; NoDaggers renamed in the older tests.

Measured (an Expert AI thrower, 7 m, 20 seeds a row; share of throws that hit): Spear: Beginner 65%, Normal 28%, Expert 5%, Dumb 95 to 100%; Fuma: Beginner 55%, Normal 15%, Expert 5%, Dumb 100%. From 4 m a Normal is hit by about half the Spears, from 10 m by 15%.

Deviations from the plan:
- It dodges by sidestepping only: no Crouch under a Fuma (it flies at chest height from a hand 0.96 m up, so a Crouch does not clear it) and no Jump (a sidestep already clears both; a Jump's landing check would add much for little).
- The plan kept a shield-facing target off the Spear only; the Fuma is kept off it too, as a shield Blocks it as well and it is the only one carried.
- "Follows up a Knockdown by closing in" needed nothing new: an enemy lying in a Knockdown is already an opening the AI closes on and swings at.

- A bug fixed on the way: a replay file dropped `throw`, `throwHeld` and `sheathe` from the Intents it read back (`parseIntent`, src/editor/replay.ts), so a replayed Match with a throw in it went another way. Stage 3's replay test passed only because its AIs never threw; a Spear-carrier now throws at a standing target, which showed it. Test in `replay.test.ts`.

Numbers to tune (Stage 6): the dodge is strong against an AI thrower, which leads its target's walk; an Expert is hit by about 1 Spear in 20. `DODGE_LEAD`, `KNOCKDOWN_STANDING`, `FUMA_CLEAR`, `FUMA_BEYOND`, `FUMA_LINE_BONUS`.

The slow suite was not run for this Stage, at the user's request.

### Stage 5 result

Built 2026-12-08.

- **Inventory**: `Inventory.throwable` (an Item: a Throwing Spear or a Fuma Shuriken; absent for the Throwing Daggers, which are never an Item, so an inventory without one hashes as before). A Throwable not equipped is carried in a Relic slot (`slotKind` says `throwable`; `isThrowableItem`). `InventoryRef.kind` gains `throwable` (the equipped one, slot 0). `equipItem`: a Throwable in a Relic slot swaps with the one equipped (it takes the slot; with the Throwing Daggers equipped the slot closes up, as a drop's); equipping the `throwable` ref takes it off, back to the Throwing Daggers, into a free Relic slot (refused with none). `dropItem` of the `throwable` ref drops it. `Dropped.kind` gains `throwable`.
- **Count**: `holdInventory` lays the equipped Throwable on its Fighter (`carryThrowable`): the count left is kept, capped to the new kind's (`daggerCapacity` by its Mods), so a swap is never a free refill; its Mods then move it by any change in `mods.daggers` as before. A new Floor (`floorDuel`) and a revive (`reviveFallen`) refill it (`refilled`).
- **Rarity**: `inventoryMods` folds the equipped Throwable's `loot.rarity.weaponDamage` into `daggerDamage` (only with one equipped, so a Fighter with the Throwing Daggers folds as before).
- **Loot**: `dungeon.loot.weights.Throwable` (0.5 against Relic 4, Weapon 1, Consumable 2: about 1 drop in 15); `pickItemAt` draws a Throwable (every one of data/throwables.json, never the Throwing Daggers) after the Weapons, with a Rarity rolled as a Weapon's (salt 54). Adding the weight moves every pick's edges, so Runs drop other items than before for the same seed.
- **Troops**: `TroopTuning.throwable` (absent: the Throwing Daggers). `battle.troops[].throwable` is parsed and checked against the Throwables (no Battle Troop names one: `battle.soldier.style` keeps `throwRate` 0). A Delver Prefab's `throwable` is its Variants' default and a Variant's own replaces it (`throwableOf`); a Variant of a common Prefab without NoThrow is refused. data/delver.json: the Cutthroat carries the Fuma, the Halberdier, the Uruk and the Warden the Spear. A promoted Soldier (`promotedFighter`, the Bubble's `fighterOf`), a Battle ally a Player takes over in a new body (`resized`), a Companion (`companionFighter`) and a Lobby Troop (`resolveTroop`'s `throwable`, laid by `lineupMatch` into `throwables`) carry it, with a full count before its Troop's Mods (as for the daggers).
- **Online**: the validators take the `throwable` ref, a `throwable` pickup and `inventory.throwable`.
- **UI**: the inventory screen has a Throwable section between the Weapons and the Relics (`InventoryView.throwable`): the Throwing Daggers (no actions), or a Spear or a Fuma with Unequip (greyed with every Relic slot taken) and Drop; a Throwable in a Relic slot shows its icon, its rules (`throwableWords`) and its Rarity damage, with Equip. The numbers name the kind carried. Key 0 takes the Throwable off (Shift+0 then X drops it). A pickup's label reads "Rare Throwable · 20 damage" and its rules (`itemInfo` kind `Throwable`); on the floor it is drawn as its icon (`itemIcon`). The results builds list it beside the Weapon. The Relic words say "Throwable" for the Bandolier and Honed Daggers ("+1 Throwable", "+40% Throwable damage"). A Lobby Troop Seat's line names its Throwable.
- **AI check**: `src/mapEditor/throwCheck.ts`. For each Prefab a Floor fields that carries a Spear or a Fuma (its hardest plain Variant) and the tier's Boss on a Boss Floor (`floorThrowers`), one Fighter of the Troop, by its own AI, against a still target at two of the AI's points on one level nearest 7 m apart, on the Floor's own draft: `THROW_TRIES` (5) tries of `THROW_SECONDS` (15 s), counting the tries it threw in. A Troop that never threw is a warning; a Floor with no such pair is a note. It runs after Walk the AI in the editor, and in `npm run ai-walk`.
- **Tests**: `src/sim/throwableDelve.test.ts`, `src/mapEditor/throwCheck.test.ts`, additions to `src/play/inventoryView.test.ts`; updated `lineup.test.ts`, `lobbyView.test.ts`, `inventoryKeys.test.ts`, `loot.test.ts`.

Measured with the throw check (seeds 1 to 8, Floors 3, 5, 8): every Expert Cutthroat, Halberdier and Uruk throws in all 5 tries, its first throw leaving the hand 1.4 to 2.4 s in (the Wind-up is 1.2 s). The Warden (Skilled, Aggressive) throws in 2 of 5 at most spots, after 1.7 to 3.7 s: a Skilled AI's `throwRate` is low and Aggressive closes to melee fast, so it mostly swings.

Deviations from the plan:
- The plan put the Throwable Items "in the Relic and Consumable bag": they are, and the equipped one is its own slot beside it, not a Relic slot.
- The NoThrow rule spares a common Prefab's Boss Variant (a tier's Boss is no common Soldier) and applies only where `ai.quirks` has NoThrow (test data without it is not refused). The Throwables a Prefab names are checked only when the parser is given their names, as `parseBattle`'s are.
- The throw check is a separate pass after the walk, not part of the walk itself; it tries the hardest Variant of each Prefab only (all three share a Throwable), so it is a few hundred ms a Floor.

Numbers to tune (Stage 6): `loot.weights.Throwable` (0.5), whether the Warden should throw more often (a Style or a Variant knob), `THROW_TRIES`.

### Stage 6 result

Built 2026-12-08.

- **CONTEXT.md**: a new **Throwable** entry (the three kinds, their counts, Wind-ups and rule flags, where each is chosen), and **Fighter**, **Reaction Time** (how the AI throws and answers each kind), **Style** (Skirmisher), **Quirk** (NoThrow, the common-Prefab rule, NoDaggers still read), **Stagger**, **Hit Zone**, **Block Break**, **Throwing Dagger** (now the default Throwable; "shuriken" no longer an avoided word), **Throw**, **Slow** (only a dagger's; its factor corrected to the data's 0.05×, the entry said 0.6×), **Knockdown** (a Spear Hit), **Weapon** (a shield Blocks every Throwable), **Death**, **Dismemberment**, **Damage Numbers**, **Relic** (`daggers` and `daggerDamage` act on any Throwable), **Item**, **Rarity**, **Inventory** (the equipped Throwable, swaps carry the count, key 0), **Troop**, **Prefab** and **Variant** (`throwable`).
- **ADR 0008**: its Status names ADR 0032 as its extension and says what of it still holds for the Spear and the Fuma.
- **Tuning, the AI's dodge** (`closesFirst`, src/controllers/ai/defence.ts): measured with the full AI (not the tests' `calm` one), an Expert dodger stood 4 m from an Expert Spear-thrower was hit by 15 Spears in 20 (a Normal by 4): during the 1.2 s Wind-up it walked in to punish the opening, could not swing before the Release, and then had to sidestep a Spear thrown from 1.5 m. Now, before its juke, an Idle AI facing a Spear or a Fuma it cannot Block holds its ground unless it stands in its swing reach or could walk into it and Release a blow DODGE_LEAD before the Throw's Release. Measured after (20 seeds, Spear; Fuma alike):

  | Expert dodger | 1.5 m | 3 m | 4 m | 7 m |
  |---|---|---|---|---|
  | hit by the Spear, before | 4 of 4 thrown | 8 of 10 | 15 of 20 | 1 of 20 |
  | hit by the Spear, after | 5 of 5 | 10 of 15 | 1 of 20 | 1 of 20 |
  | struck the thrower first, before | 17 | 12 | 1 | 0 |
  | struck the thrower first, after | 16 | 5 | 0 | 0 |

  A Normal is unchanged at 4 m and beyond (3 in 20). At 3 m the Expert now rushes in less, and so strikes first less (12 → 5) and is hit about as often; that is the edge of the rule.
- **Tests**: `aiThrowables.test.ts`: a new test (an Expert at 4 m is hit by at most 2 Spears in 10; at 1.5 m it strikes first in at least 6 of 10); "close is harder to dodge" now compares 3 m with 10 m (a calm Normal no longer walks in from 4 m, so 4 m dodges as well as 10 m).

Measured and left as they are:
- The dodge against an AI thrower is as strong as the Block against its daggers: thrown by an Expert from 7 to 10 m, a Throwing Dagger hits a Beginner 48%, a Normal 15%, an Expert 3%; a Spear 58 to 65%, 15 to 28%, 3 to 5%; a Fuma 55%, 15%, 5%. So `DODGE_LEAD` stays 18. How it feels against a human's throws (which do not lead a walk as the AI does) is for the playtest.
- `KNOCKDOWN_STANDING`, `FUMA_CLEAR`, `FUMA_BEYOND`, `FUMA_LINE_BONUS`, `loot.weights.Throwable` (0.5) and `THROW_TRIES` (5): nothing measured here argues for a change.
- The Warden throws in about 2 tries of 5: a Skilled, Aggressive Boss closing to melee. Left so; a Variant `throwRate` knob is the lever if play says it should throw more.

The slow suite, run once for all six Stages: every test passes but two in `warbandSoak.slow.test.ts` ("a chase across a level", "must show: lava ... on a bridge"), which fail on main before the Throwables work too (checked at its merge-base). `delverCompanion.slow.test.ts` failed on the code before this Stage's dodge change (its Companion died on Floor 8, where enemies now throw Fumas) and passes with it. The fast suite passes.

For the playtest (the user): a Duel with each Throwable against each AI tier, a shield against a Spear, a Fuma into a melee with an ally in it, and a Run that finds a Spear or a Fuma and swaps it with a partly spent count.


### Playtest feedback (2026-12-09)

- **The Fuma spins up in the hand**: through its Wind-up the held Fuma speeds up evenly from still to its flight's spin (4 turns a second) over 0.35 s, and keeps whirling while the Wind-up is held (`fumaWindUpSpin`, src/render/throwableLooks.ts). Render-only.
- **The Fuma bounces off the environment 3 times**: a new Throwable rule, `bounces` (data/throwables.json, absent = 0; the dagger and the Spear 0, the Fuma 3). A Throwable with a bounce left that meets a Wall or a Walk Surface is mirrored off it at the same speed (off a Wall's level normal, a sloped floor's normal, or straight back from raised ground it runs into sideways) and set 2 cm clear of it; the next one it meets stops it, as before. Each bounce emits `DaggerBounced` (the stuck Throwable's ringing thunk is its sound). It keeps its `struck` list across bounces, so it still cuts each Fighter once per throw, and still never its thrower. `DaggerState.bounced` counts them. The AI's reading of a Fuma's path does not yet foresee a bounce.
- **Kill refund sized to each kind, in a Delve** (user, 2026-12-09): in a Delve a Throwable comes back every `delveKills` kills (data/dagger.json, data/throwables.json; absent = 1): the Throwing Daggers 2, the Spear 4, the Fuma 6. Duels and Battles keep one back per kill. The kills toward the next one are `FighterState.throwKills` (absent at 0, so every other state hashes as before); `rewardKill` reads it when `step` runs a Delve (`state.delver`). A kill with the count full counts for nothing; a new Floor and a revive start from none (a fresh Fighter); a swap (`carryThrowable`) keeps them, capped one short of the new kind's `delveKills`, so a swap never pays one out. HUD: beside the pips, in a Delve, one small square per kill needed, lit per kill made, shown only while a pip is spent; a pip that comes back pulses once (0.3 s, stepped). Tests: `modsEffects.test.ts`, `throwableDelve.test.ts`, `hud.test.ts`.
- **Combining adds ammo** (user, 2026-12-31): two Throwables combined make one with the higher of their extra ammo + 1 (`Item.ammo`, absent at 0), on top of its kind's `count`. Its Grade alone gives none, so one found at a high Grade holds the plain count. It is folded into `mods.daggers` while equipped. Combining the equipped one puts the ammo gained in hand at once; swapping it out and back never refills it.

### The Throwing Knives as an Item (user, 2026-12-31)

This replaces the Decision that the daggers are "always there to go back to (they are never an Item, never dropped)".

- **The Throwing Daggers are now the Throwing Knives**, so they are not mistaken for the Dagger Weapon. Code still says `dagger` for their numbers (`data/dagger.json`, `FighterState.daggers`).
- **The Throwable slot may be empty**: then there is nothing to Throw (E does nothing), the HUD shows no pips and the character sheet no throwing numbers, and a kill gives nothing back (`FighterState.noThrowable`, absent on every Fighter that carries one). The count left waits for the next Throwable equipped, so emptying the slot is never a refill (nor is it a way to gain a combined one's extra ammo).
- **The Knives are an Item**: equipped at Grade 1 as a Run starts (Players and AI allies) and on every Player in a Duel or a Battle; carried, dropped, handed over and combined like any Throwable; and in the loot pool, picked as often as each other kind (`loot.weights.Throwable` is unchanged, so each kind is a little rarer). A Throwable found while the Knives are equipped goes to the bag.
- **Troops name them**: a Delver Prefab or Variant without a `throwable` carries none. Those that throw and had no other kind name `"Throwing Knives"` (the Sellsword, Mercenary, Ranger, Palace Dancer, Wizard and Prince); those with NoThrow carry none, so neither does a traitor playing one, nor a freed Companion. A Battle Troop that names none still carries the Knives: its Soldiers never throw, but a Player in one may.
