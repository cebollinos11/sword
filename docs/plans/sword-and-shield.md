# Sword and Shield: staged implementation plan

> Build one Stage per session. The decisions under **Context** are agreed with the user and fixed: if a Stage cannot be built as written, take the smallest deviation that keeps them and note it in the Stage's Result; if it would change them, stop and ask. File and function names below were read from the code when the plan was written; numbers are starting values to tune.

Status: Stages 1 to 5 built.

## Progress

- [x] Stage 1: the Weapon and its shield, drawn (sections 1 and 2): data, parse, look, Motions, icon; no new rules yet
- [x] Stage 2: the Shield Block in the Simulation (section 3) and its ADR
- [x] Stage 3: the costs (section 4): Block walk, raise time, lowering, no Chamber, no Throw
- [x] Stage 4: the counters (section 5): Kick on a raised shield, Heavy Blows, Block Break
- [x] Stage 5: the AI with and against a shield (section 6)
- [ ] Stage 6: docs and a full verification pass (section 7 and Verification)

## Context

The ask: a new Weapon, a one-handed sword with a shield. The shield **Blocks every Direction**, so its wielder never aims a Block.

Why it needs costs: a directional Block asks the defender to **read** the Direction (from the pose, through Feints) and to **time** the Block. The shield removes the read, so Feints stop working against it and an AI's skill at reading Directions no longer matters. It pays that back in **timing, position and offence**, and it has hard counters that already exist in the game.

Decisions taken with the user:

- **Form**: a one-handed sword with a shield on the off arm. Name: **Sword and Shield** (`data/weapons/sword-and-shield.json`).
- **Shield Block**: the Block rule ignores Direction for a shield-bearer, and keeps the facing check at the usual `block.facingHalfAngle` (60°). The front is covered; the flanks and back are not.
- **No Throw**: the off hand holds the shield, so a shield-bearer cannot Throw while its shield is drawn. It carries Throwing Daggers as anyone does, and Throws them while Sheathed (2026-12-07).
- **No shield bash**: the shield is defensive only. No new Action.
- **No shield HP**: the shield never wears out. Heavy Blows and the Block Break are its counter.
- **Arc**: 60°, like every Block, for now.
- **No Recovery Roll** (balance, 2026-12-06): a knocked-down shield-bearer cannot roll while its shield is drawn; it lies its whole `kick.knockdownTicks` (`knockdown.ts`; the AI does not try, `recoveryRoll` in `ai.ts`). Sheathed, it rolls like anyone (2026-12-07).
- **Every Kick knocks it down** (balance, 2026-12-06): a Kick on a shield-bearer is a Knockdown whether it moves or not (`resolveKick`). This replaces the Bash below, which is removed: no `Bashed` Stagger cause or `KickLanded` outcome. The AI follows: with a shield it answers a Kick by backing out of its reach (`answerKickWithShield`), and against one it Kicks a shield-bearer moving or not, `SHIELD_KICK_RATE` (3) times as readily behind a raised shield (`kicks`).

Proposed in the design discussion (not yet confirmed with the user in detail; tune or revisit at playtest):

- **Raise time**: a shield Block counts only once it has been held `shield.raiseSeconds` (≈0.15 s).
- **Block walk**: walking while a shield Block is raised is slower (`shield.blockWalkFactor` ≈0.6).
- **Lowering**: after a shield Block ends, an Attack cannot start for `shield.lowerSeconds` (≈0.1 s).
- **No Chamber**: a shield-bearer's Attack never Chambers.
- **Kick on a raised shield**: Staggers the bearer (new cause `Bashed`) instead of a Shove. Superseded: every Kick now knocks a shield-bearer down (above).
- **Heavy Blows**: push a shield back further (`shield.heavyBlockSlide` multiplier), and the shield has a high `blockImpact.breakAt` that only the fastest Heavy Blows reach.
- **Offence**: shorter and weaker than the Arming Sword.

**Scope**: a full roster Weapon: pickable in the menu and the Lobby, usable by the AI, equippable from a Run's Inventory, playable in a Battle by a Player. Every roster Weapon is Run loot (docs/plans/loot-rarity.md), so it becomes loot automatically. **No** Battle Troop or Delver Prefab carries it yet; ask before adding one.

## 1. Tuning Data: the Weapon and its shield

- `data/weapons/sword-and-shield.json`, modelled on `arming-sword.json`. Starting values: `grip` oneHanded, `length` 0.8, `gripLength` 0.12, `head` 0.8, `shaftDamage` 1, `damage` 26, `speed` 30, `blockImpact` { dealt 0.8, taken 0.8, breakAt 2.4, breakSlide 0.6, breakSlideTicks 16 }, `tempo` as the Arming Sword's, `sheathe.slot` hip, `look` sword, `loot.effects` { blockImpactTaken 0.75 }. The roster loads by glob (`src/tuning/index.ts`), so the file registers it; the Arming Sword stays first and so the default.
- New optional field `shield` in `src/tuning/weapon.ts` (parse, validate, `serializeWeapon`; omitted from every other Weapon file, so they do not change):
  - `raiseSeconds` (0.15), `lowerSeconds` (0.1), `blockWalkFactor` (0.6), `heavyBlockSlide` (1.5, multiplies an attacker's `heavyBlow.blockSlide` on a shield);
  - `size` { radius 0.3, thickness 0.05 }, and `offset` / `rotation` placing it on the off forearm. It is the capsule or disc Blades meet (section 3).
  - Valid only with `grip` oneHanded.
- A helper `hasShield(tuning, weapon)` beside `weaponByName`, used by every rule below.

## 2. The look: the shield on the off arm, its Motions

- The off hand of a one-handed Weapon follows its own Pose Keys (Grip). The shield's Guard holds the off forearm across the front. Motion overrides in `data/motions/sword-and-shield/`: `idle` (shield forward), and one raised-shield pose used for **all four** `Block*` Motions (`BlockOverhead`, `BlockLeft`, `BlockRight`, `BlockThrust` all hold the same pose, so the Block's Direction never shows). Attacks can use the default Motions with the shield held in; override only if the shield clips the swing. Every override keeps `windUpEnd` / `releaseEnd` and the guard links (`checkMotionOverride`, `checkIdleLinks`).
- Renderer: draw the shield mesh on the off forearm from the solved Skeleton and the `shield` placement (a round or heater shape, wood and iron). When Sheathed, the shield goes on the back (render-only, ADR 0017).
- `src/play/icons.ts`: a Sword and Shield icon.
- The off arm's limb Hit Zones stay as they are; the shield is not a Hit Zone.

## 3. Simulation: the Shield Block (ADR)

- `src/sim/actions/block.ts`, `blocksAttack`: for a shield-bearer, skip the Direction match. Keep `roughlyFaces`. Add the raise time: a shield Block counts only when `action.age >= secondsToTicks(shield.raiseSeconds)`. The Knockdown's guard (`guardDirection` from halfway through the Get-up) counts in every Direction for a shield-bearer too.
- Where it lands (ADR 0002's amendment): for a shield-bearer, `weaponCapsule` in `src/sim/combat.ts` is joined by the **shield capsule** (from the off forearm and `shield.size`), and the Blade Sweep stops at whichever it reaches first. The rule still decides whether the Attack is Blocked; the geometry only decides when.
- Block Impact: `startBlockImpact` takes the guard Direction from `guardDirection(defender)`. For a shield, pass the mirror of the Attack's Direction, so the hand is knocked back along the blow that arrived. The impact moves the off arm and shield rather than the sword hand (Stage 1 decides which channel; keep it a pose effect only).
- Whirlwind: a shield Blocks every turn it faces, whatever the side, with the usual push back (`whirlwind.blockSlide`).
- Throwing Daggers: no change. The dagger Block rule (`combat.ts`, `DaggerBlocked`) already ignores Direction.
- Block Correction (`block.correctionWindow`) does nothing visible for a shield: every Direction plays the same pose. Changing Direction must not restart the raise time.
- **ADR**: `docs/adr/0031-a-shield-blocks-every-direction.md`, extending ADR 0002: the Block rule is unchanged except that a shield-bearer's guard matches every Direction once raised; facing and the shield capsule follow the existing rule.

## 4. The costs

- **Block walk**: `src/sim/step.ts`, the walk speed product: multiply by `shield.blockWalkFactor` while a shield-bearer's Action is a Block (from the first Tick, not only once raised).
- **Lowering**: after a shield Block ends, `startAttack` (`src/sim/actions/attack.ts`) refuses for `shield.lowerSeconds`. Track the Tick the Block ended on the FighterState (`shieldLoweredAt`), stripped once it expires, like the Slow. Kick, Jump and the rest are not delayed. A Wheel Attack queued in that time waits and starts as the delay ends.
- **No Chamber**: `src/sim/chamber.ts`, `resolveChambers`: a shield-bearer never becomes a chamberer. Its Attack simply goes on: if it meets the incoming blow, it is a Trade or a Hit as usual.
- **No Throw**: `startThrow` (`src/sim/actions/throw.ts`) returns null for a shield-bearer. The shield-bearer carries no Throwing Daggers (count 0 at the start of a Duel; a kill gives none back); the HUD hides the dagger count; `daggers` / `daggerDamage` Relic effects do nothing while a shield is wielded.

## 5. The counters

- **Kick on a raised shield** (`src/sim/combat.ts`, the Kick resolution, ADR 0007): a Kick that touches a Fighter in a **raised** shield Block that roughly faces the kicker, and that gave no movement input, is not a Shove. It Staggers the bearer (new `StaggerCause` `'Bashed'`, `src/sim/state.ts`), deals `kick.shoveDamage` and pushes it `kick.shoveSlide`. A moving bearer is knocked down as usual. Emit `KickLanded` with outcome `'Bashed'`. This gives the loop: an Attack beats a Kick (it hits the Kick's long Wind-up), a Kick beats a raised shield, a shield beats an Attack. Extend ADR 0007 with a note.
- **Heavy Blows**: a Blocked Heavy Blow on a shield pushes the defender `heavyBlow.blockSlide × shield.heavyBlockSlide`.
- **Block Break**: the shield's `blockImpact.breakAt` 2.4 sits above every sword's strongest contact and below the fastest Halberd, Sledge Hammer and spun-up Flail contacts. Measure with `bladeSpeed.measure.test.ts` and tune.
- **Flanking**: the 60° facing check already leaves the sides and back open. Nothing to build; check in a 4-player Duel and a Delver crowd.

## 6. AI

- **With a shield** (`src/controllers/ai/defence.ts`): the AI no longer needs to read the Direction to defend, so its difficulty moves to timing. It raises early by its Reaction Time plus a difficulty error, and has to have started the Block `raiseSeconds` before contact. It answers a Kick by Attacking (`answersKick`), and never tries a Chamber or a Throw (`throwing.ts`).
- **Against a shield** (`attack.ts`): no Feints at a raised shield; Kick a raised, standing shield more often; Skilled and Expert try to circle to the flank; Heavy-Blow Weapons swing at full speed.
- Keep `aiGolden` stable for the other Weapons; add Sword and Shield to `aiRoster.slow.test.ts`.

## 7. Docs

- `CONTEXT.md`: **Weapon** (drop "No shields"; the `shield` field), **Weapon roster** (the Sword and Shield), **Block** (the shield's guard matches every Direction once raised), **Chamber** (a shield-bearer cannot), **Throw** / **Throwing Dagger** (a shield-bearer has none), **Kick** / **Stagger** (the `Bashed` cause), and a new **Shield** entry (_Avoid_: buckler, guard).
- The ADR in section 3 and the notes on ADR 0002 and ADR 0007.

## Stages

1. Sections 1 and 2: the Weapon file, `shield` parsing and validation, the drawn shield, the Motion overrides, the icon. It plays as a plain one-handed sword with a shield drawn on. Tests: the Weapon parses, round-trips through `serializeWeapon`, and the other Weapon files are unchanged.
2. Section 3 and the ADR. Tests (`block.test.ts`, `whirlwind*.test.ts`): a shield Blocks all four Directions from the front; not from beyond 60°; not before `raiseSeconds`; the Blade stops on the shield capsule; a Get-up guard holds every Direction.
3. Section 4. Tests: Block walk speed; an Attack refused during `lowerSeconds`; no Chamber; no Throw, 0 daggers.
4. Section 5 and the ADR 0007 note. Tests (`kick.test.ts`, `heavyBlow.test.ts`, `blockBreak.test.ts`): a Kick on a raised, standing shield Staggers with `Bashed`; on a moving bearer it knocks down; a Heavy Blow's push on a shield; which Weapons can break it.
5. Section 6. AI vs AI runs with each Weapon against Sword and Shield, at every difficulty.
6. Section 7 and Verification.

## Results

_(Add a "Stage N result" here as each Stage is built.)_

### Stage 1 result

The Sword and Shield is in the roster: pickable, playable by the AI, loot in a Run (as every roster Weapon is), and drawn with its shield. It plays as a plain one-handed sword: no rule reads the shield yet, and a Block still needs its Direction.

- **Weapon file** `data/weapons/sword-and-shield.json`: as section 1, except that `blockImpact.breakAt` waits for Stage 4. The Block Break is live code today, so the shield would be breakable before it Blocks anything.
- **`shield` field** (`src/tuning/weapon.ts`, `WeaponShield`): deviation. It holds the shield's geometry only, `radius` 0.3, `thickness` 0.04, `along` 0.1 (back from the off hand along the forearm) and `standoff` 0.04 (from the forearm out to the shield's back), in place of `size`, `offset` and `rotation`. The gameplay fields (`raiseSeconds`, `lowerSeconds`, `blockWalkFactor`, `heavyBlockSlide`) join it in the Stage that reads them, so no field sits unused. One-handed only; written to the file only for a Weapon that has one, so the other Weapon files keep their bytes.
- **Where the shield is**: `shieldFrame` (`src/sim/shield.ts`), a pure function of the solved joints, so Stage 2's Block capsule can use the same geometry the Renderer draws. Its centre is on the off forearm; it faces as near the torso's forward as the forearm lets it (out from the chest when the forearm points straight forward).
- **Off arm** (`src/sim/skeleton.ts`): deviation, needed for the look. A shield-bearer's off elbow bends down and out (`TWO_HANDED_POLE`, mirrored) instead of down and back, so the forearm lies across the chest and the shield faces forward. With the default pole the forearm pointed forward and the shield faced sideways. This is part of the Skeleton solve, so the off arm's Hit Zones move with what is drawn (as ADR 0004 has it for two-handed Weapons); no other Weapon changes.
- **Motions** (`data/motions/sword-and-shield/`, generated by `node tools/shield-motions/gen.mjs`; edit the script and re-run rather than the files): Idle is the Arming Sword's guard with the shield held across the chest; Overhead, Left, Right and Thrust are the defaults with the off hand linked to the guard throughout, so the shield stays in front rather than swinging back as an empty off hand does; all four Blocks raise the shield to one pose (sword on guard), so a Block shows no Direction. Until Stage 2, a Block still lands by the Direction rule: on the body, as the sword no longer moves into the Block.
- **Renderer** (`src/render/fighterView.ts`): a disc painted in the Fighter's colour, an iron rim and a steel boss (tinted by Rarity, like the steel), placed from `shieldFrame` or from the pose's own `shield` (`DrawnPose.shield`). Sheathed, it hangs on the back (`sheathedShield`, `src/render/sheathed.ts`), the sword on the hip; the Editor's Sheathe preview shows it there too. During a Sheathe or Draw it jumps between arm and back at the `swap` marker, as the sword does between hand and slot.
- **Icon** (`src/play/icons.ts`) and **thumbnail** (`public/thumbs/weapons/sword-and-shield.webp`, the shield laid out left of the hilt; the other thumbnails were not redrawn).
- **Tests**: the roster lists (`weapons.test.ts`, `weaponLoot.test.ts`, the Editor's save test); the `shield` field's parse, file round trip and refusals; `shield.test.ts`: the shield is in front of the chest and facing forward on guard, raised to one place by every Block, stays in front through every Attack, and faces out from the chest when the forearm points forward. The fast suite passes (4051 tests).
- **Looked at** in the Editor: guard, raised Block, an Overhead and Sheathed, from the front, side and back.

### Stage 2 result

A shield-bearer's Block guards every Direction once raised, from the front only; the blow lands on the shield. ADR 0031 (and an amendment note on ADR 0002).

- **Rule** (`src/sim/actions/block.ts`): `blocksAttack` = `guardsAgainst` (new) and `roughlyFaces`. `guardsAgainst`: a directional guard matches the mirrored Direction as before; a shield-bearer's matches every Direction, a Block only once its `age` reaches `secondsToTicks(shield.raiseSeconds)`, a Knockdown's guard (up only from halfway through the Get-up) at once.
- **`shield.raiseSeconds`** (0.15) joins the `shield` field (parse, serialize, the Weapon file), and **`hasShield(tuning, weapon)`** sits beside `weaponByName` (`src/tuning/index.ts`).
- **No Block Correction for a shield**: `updateBlock` never re-aims a shield Block (the Direction and Motion stay as raised), so a Direction change neither shows nor restarts the raise.
- **Shield capsules** (`shieldCapsules`, `src/sim/combat.ts`): deviation from "the shield capsule". One capsule cannot stand for a disc, so the shield is parallel chords along the forearm across the whole disc, each `thickness / 2` in radius and spaced so they cover the face (15 for the Sword and Shield's). Joined to the Weapon capsule only when the rule says the Attack is Blocked; placed by `shieldFrame` of the solved pose, as the Renderer draws it. Not scaled by a Fighter's Size (no sized Fighter carries a shield yet; `sizedTuning` leaves `shield` as it is).
- **Block Impact**: `impactDirection` gives a shield the mirror of the Attack's Direction (Whirlwind too); `applyBlockImpact` with `shield` moves the off hand (the shield follows the forearm) and not the sword hand, no tilt (the off hand has no rotation channel). The dagger's light Block Impact keeps the Block's own Direction, as planned.
- **Tests**: `block.test.ts` "Shield Block": every Attack Direction against a shield raised in every Direction; not at 75° nor from behind; hit when raised 2 Ticks short of `raiseSeconds`, Blocked when raised in time (a sword Block raised as late still Blocks); the Block point is on the shield disc in all four Directions; the impact moves the off hand, not the sword hand; no re-aim; the Get-up guard in every Direction; the raise boundary Tick. `whirlwindContact.test.ts`: a shield held Overhead Blocks all five turns of a Right spin, pushed back `whirlwind.blockSlide`. The fast suite passes (4061 tests).

### Stage 3 result

The shield's costs are in: a slow Block walk, a lowering delay before an Attack, no Chamber, no Throw.

- **Tuning**: `shield.lowerSeconds` (0.1) and `shield.blockWalkFactor` (0.6) join the `shield` field (parse, serialize, the Weapon file). `heavyBlockSlide` waits for Stage 4, which reads it.
- **Block walk** (`src/sim/step.ts`, `blockWalkFactor`): multiplies the walk while a shield-bearer's Action is a Block, raised or not. Like the Throw's walk factor, it reads the Action the Fighter had coming into the Tick, so the Tick the Block starts on still walks at full speed; and like it, a Jump taken from a Block takes off at the slowed walk. Air steering is not slowed.
- **Lowering**: `FighterState.shieldLoweredAt` (as planned), the Tick a shield-bearer's Block ended on, whatever ended it (let go, a Stagger, a Fall). `startAttack` refuses while `shieldLowering` holds: the earliest Attack comes `secondsToTicks(lowerSeconds)` (6) Ticks after the one it could have started on otherwise. Stripped in `stepFighter` on the last Tick it still refuses, so a state without one hashes as before; validated in `src/net/messages.ts`. Only `startAttack` reads it, so Kick, Jump, Block and the rest start at once; attack held through the delay (a Wheel Attack's queue too, `WHEEL_QUEUE_SECONDS` 0.5) starts the Attack as it ends.
- **No Chamber** (`resolveChambers`, rule 5): a shield-bearer never becomes a chamberer; its Attack goes on as a Trade or a Hit.
- **No Throw**: `startThrow` refuses a shield-bearer. `daggerCapacity` moved into the Simulation (`src/sim/mods.ts`; `src/play/runBuilds.ts` wraps it) and is 0 for a shield-bearer: a Duel starts with none (`standingFighter`), a kill gives none back (`rewardKill`), and the HUD and Inventory screen show no pips. Taking a shield up from a Run's Inventory (`holdInventory`) drops any daggers held; taking a sword back up does not refill them until the next Duel or Floor, as an equip mid-Hall never refills. The `daggers` and `daggerDamage` Relic effects do nothing with a shield, as nothing reads them without a Throw.
- **Tests**: `shieldCosts.test.ts`: the Block walk ratio (from the first Block Tick, and full speed otherwise); an Attack held after a Block starts `1 + lowerTicks` Ticks after it ends (1 with a sword), a Kick at once; `shieldLoweredAt` kept only while it refuses; a Chamber with a sword, none with a shield; 0 daggers at the start, no Throw even holding daggers, none after an Inventory equip. `runBuilds.test.ts`: `daggerCapacity` is 0 for a shield-bearer, Bandolier or not. `throw.test.ts`'s off-hand check skips the Sword and Shield, which cannot Throw. The fast suite passes (4077 tests).

### Stage 4 result

The shield's counters are in: a Kick Bashes a raised, standing shield (since replaced: every Kick knocks a shield-bearer down); a Heavy Blow pushes a shield back further; the fastest Halberd, Sledge Hammer and spun-up Flail contacts break it.

- **Bashed** (removed 2026-12-06: every Kick now knocks a shield-bearer down) (`resolveKick`, `src/sim/combat.ts`; ADR 0007 note): a Kick on a Fighter that gave no movement input, whose shield is raised (`shieldRaised`, `src/sim/actions/block.ts`: a shield-bearer's Block held `shield.raiseSeconds`, the same test the Shield Block uses) and that roughly faces the kicker, deals `kick.shoveDamage`, pushes `kick.shoveSlide` and Staggers it with the new `StaggerCause` `'Bashed'` (the full `Stagger` Motion; validated in `src/net/messages.ts`). `KickLanded` has the outcome `'Bashed'`. Raised and facing are judged on the state the Tick began with; a shield-bearer already Staggered or knocked down earlier in the Tick is left as it is. A teammate is Bashed too, with no damage, as a Hit on a teammate Staggers it. A moving bearer is knocked down; a shield not yet raised or turned away is only Shoved. The audio, dust and camera treat it as a Shove; a `Bashed` sound or shake can come with playtest.
- **Heavy Blow push**: `shield.heavyBlockSlide` (1.5) joins the `shield` field; a Blocked Heavy Blow on a shield pushes `heavyBlow.blockSlide × heavyBlockSlide`, over the attacker's `blockSlideTicks`.
- **Block Break**: deviation in the number. `blockImpact.breakAt` is **1.47**, not 2.4: the Block Impact strength is clamped at 1.5 × the attacker's `dealt` × the shield's `taken` (0.8), so no contact can pass 2.16 and 2.4 would never break. Measured on a raised shield (`src/sim/shieldBreak.measure.test.ts`, `MEASURE_SHIELD=1`): swords at most 1.21, Dagger 0.59, Quarterstaff 1.43, Sledge Hammer 1.53, Halberd 1.58, Flail tapped 1.15 and fully spun 1.84. 1.47 keeps the plan's line: above every sword and the Quarterstaff, below the fastest Halberd, Sledge Hammer and spun-up Flail. `breakSlide` 0.6 over 16 Ticks, as the Dagger's.
- **Loot shield unbreakable (decided with the user)**: the shield's loot effect `blockImpactTaken` 0.75 (Common; less at higher Rarity) scales every Block Impact on a Player's shield in a Run, so nothing breaks it there (1.84 × 0.75 = 1.38 < 1.47). Kept on purpose: a looted shield is unbreakable. Enemies and the menu Duel read no Weapon effects, so their shields break as above.
- **Flanking**: nothing built; the 60° facing check leaves the sides and back open (the Kick's Bash uses it too). The 4-player and Delver checks are in Verification.
- **Tests**: `shieldCounters.test.ts`: Bashed on a raised, standing shield (outcome, Stagger cause, damage, Slide); a shield raised during the Kick's Release only Shoved; a moving bearer knocked down; a shield turned away and a sword Block only Shoved; a Sledge Hammer's held Heavy Blow pushes a shield `blockSlide × heavyBlockSlide` and a sword Block `blockSlide`; the Weapons that can break a shield are exactly the Flail (spun up only), Halberd and Sledge Hammer; a broken shield is knocked down with no damage, the attacker recoiling.

### Stage 5 result

The AI plays the Sword and Shield and plays against it. The other Weapons' AI is unchanged: everything new reads a shield, so `aiGolden` holds as it was.

- **With a shield** (`src/controllers/ai/shield.ts`, `defence.ts`):
  - **Guard up** (`guardUp`): deviation in how "raises early" is done. Seeing a Wind-up a Reaction Time late, a Beginner (0.4 s) would never have a shield raised `raiseSeconds` before a sword lands, and a Skilled one only just. So, as a shield fighter does, it keeps its shield raised while its focus stands within that focus's reach (a Thrust's) + 0.2 m, and lowers it to swing; out there it walks its spacing at full speed. It is played from Idle: a shield Block is not "something to finish" (`inProgress`).
  - **Timing is its mistake**: no Direction is wrong with a shield, so its `mistakeRate` roll per enemy Attack makes the Block late (`lateShield`: raised up to `raiseSeconds` short of the blow's arrival), and only when its shield is not already up. It never drops a raised shield to re-aim (`guard`, `otherBlock`): that would start the raise over, so Feints get nothing.
  - **Never a Chamber nor a Duck** (the shield guards a Left or Right already); no Throw (no daggers, as Stage 3 left it).
  - **Pressed from its Block** (`AttackPlan.lowering`, validated in `src/net/messages.ts`): attack stays held through the lowering (`pendingSwing`, before any defence), so the Attack starts as `lowerSeconds` ends.
  - **Counter** (`counterSwing`): as its own shield stops a blow (its Block Impact, on the first Tick after the hit-stop; its own state, so no Reaction Time), at `punish`, it lowers the shield and swings. Seeing the recoil a Reaction Time later, the lowering and the Wind-up would come after it.
  - **Kick** (`answerKickWithShield`): it lowers its shield and backs away from the kicker, out of the Kick's reach (any Kick knocks it down, so standing still no longer helps); an Attack already pressed or under way it plays on. Before 2026-12-06 it stood still and swung at the kicker, to be only Shoved. Deviation: a shield-bearer watches for Kicks from `ai.kickRange` + 0.25 m (`KICK_WATCH`): circling with its guard up, it was knocked down by Kicks from just beyond `kickRange`, which still reach. Other Weapons keep `kickRange`.
- **Against a shield** (`attack.ts`, `spin.ts`, `footwork.ts`):
  - **No Feints** at a shield in a Block (planned or re-rolled), and its Direction is picked from all four (no guard to go round).
  - **Kicks** a shield-bearer moving or not, `SHIELD_KICK_RATE` (3) times its `kickRate` behind a raised shield (it was `BASH_RATE`, for a raised shield standing still, until 2026-12-06).
  - **Heavy Blows**: a Flail spins all the way up at a shield-bearer (its `spinHold` elsewhere), and spins on while it stands behind its shield. The Halberd and Sledge Hammer have no Spin-up: they already swing at full speed.
  - **Flank** (new difficulty knob `shieldFlank`: Skilled 0.7, Expert 0.9, none for the others; `AI_DIFFICULTY_EXTRAS`): around a shield in a Block it circles at that share of a walk at least, and swings at once (at half of it per Tick) at a shield it sees turned beyond the Block's arc, in its reach. In a Duel the bearer turns faster than anyone circles (360°/s), so this pays mostly in a crowd.
- **AI against AI** (`src/controllers/aiShield.measure.test.ts`, `MEASURE_AI_SHIELD=1`; 10 seeds, both at the tier, Fighter 0 the shield; the mirror's wins are Fighter 0's). A punish is a Hit within 45 Ticks of the other's Attack being Blocked:

| Tier | Against | Shield wins | Shield punishes / foe Blocked | Foe punishes / shield Blocked |
|---|---|---|---|---|
| Beginner | Arming Sword | 8/10 | 4/44 | 2/20 |
| Beginner | Dagger | 3/10 | 3/13 | 2/14 |
| Beginner | Flail | 0/10 | 2/59 | 3/10 |
| Beginner | Halberd | 10/10 | 2/124 | 4/38 |
| Beginner | Longsword | 3/10 | 3/58 | 5/21 |
| Beginner | Quarterstaff | 3/10 | 2/78 | 6/25 |
| Beginner | Sledge Hammer | 9/10 | 6/49 | 7/25 |
| Beginner | Sword and Shield | 4/10 | 3/77 | 4/72 |
| Skilled | Arming Sword | 1/10 | 2/47 | 17/55 |
| Skilled | Dagger | 1/10 | 5/20 | 18/39 |
| Skilled | Flail | 0/10 | 1/60 | 4/56 |
| Skilled | Halberd | 9/10 | 1/141 | 20/123 |
| Skilled | Longsword | 3/10 | 3/76 | 13/51 |
| Skilled | Quarterstaff | 5/10 | 2/66 | 12/56 |
| Skilled | Sledge Hammer | 6/10 | 1/105 | 15/99 |
| Skilled | Sword and Shield | 6/10 | 6/94 | 4/90 |
| Expert | Arming Sword | 0/10 | 10/40 | 51/72 |
| Expert | Dagger | 2/10 | 13/26 | 28/50 |
| Expert | Flail | 0/10 | 2/37 | 11/47 |
| Expert | Halberd | 9/10 | 17/85 | 62/136 |
| Expert | Longsword | 2/10 | 14/45 | 35/62 |
| Expert | Quarterstaff | 0/10 | 6/51 | 44/75 |
| Expert | Sledge Hammer | 9/10 | 20/86 | 31/100 |
| Expert | Sword and Shield | 3/10 | 26/45 | 59/73 |

  - **Tiers separate**: an Expert shield beat a Beginner with the Arming Sword, Longsword and Halberd 18 of 18; a Beginner shield lost to Skilled and Expert 0 of 36 (6 seeds each).
  - **For playtest (the Risks' "AI difficulty flattening" is fine; the shield is weak, not turtling)**: the shield beats the slow Weapons (Halberd, Sledge Hammer) at every tier, and loses to the quick ones from Skilled up. The last column says why: a shield-bearer's Attack that is Blocked is punished about half the time, because after the recoil its shield needs `raiseSeconds` more before it counts; its own punish after a Block comes `lowerSeconds` later than a sword's and mostly meets a Block. Measured with the shield's numbers changed (Expert, 6 seeds): `lowerSeconds` 0 or `raiseSeconds` 0.05 lift it against the swords only a little. The numbers are the plan's starting values; tune at playtest rather than in the AI.
- **Tests**: `aiShield.test.ts` (fast): a guard held before any Attack and every Direction Blocked with no Hit; an unbroken Block through a Feint; no Chamber or Duck planned (an Expert with a sword plans both); a counter starting within the hit-stop + 1 + `lowerSeconds` + 1 Ticks of the Block; a Kick answered with a Shove (never Bashed) and a Hit on the kicker; no Feint at a shield Block (there are at a sword Block); Kicks at a raised, standing shield and none at a standing sword Block; a Flail spun all the way up at a shield and short of it at a sword. `aiRoster.slow.test.ts`: the shield against every Weapon at every tier (it Blocks, never Chambers or Throws, the Duels end; wins logged), and Expert against Beginner both ways. `ai.test.ts` knows the new knob. Fixed a type error in `shieldCounters.test.ts` (Stage 4's `blocks`).

### Motion pass (2026-12-07)

The shield clipped: through the chest on the Overhead and Thrust (the torso leans 20° to 28° forward into a shield hand held still in the Fighter's frame), through the sword arm on the Left and Right, and into the thighs, hips and arm on every default Motion a shield-bearer played as written (its off hand placed for an empty hand: Kick, Recoil, the Staggers, Land, Knockdowns, rolls, the Whirlwind).

- **The shield hand is carried by the torso** (`tools/shield-motions/gen.mjs`): written in the torso's frame and turned and leaned with the spine of each Motion, sampled into off-hand-only Pose Keys every 1/30 s (and on each of its own keys). The other channels are the defaults'.
- **Attacks**: the shield stays in front where it can and is drawn aside to the left wherever the sword arm crosses the chest: lifted over the opened chest in the Overhead's wind-up and out left on the cut; swung out wide and low on the Left's wind-up (a counterweight under the sword arm), whipped back in front as the sword passes; opened out left like a door on the Right's cut; stepped aside on the Thrust.
- **Blocks**: the sword hand is tucked in behind the raised shield, near the centre line, with the blade upright behind the shield's right half, rather than left on guard (the blade touched its back). On the way up it first draws straight back (`BLOCK_DRAWN`, at 0.05 s), so the blade is out of the rising shield's path. Kept behind the shield, the sword also keeps a blow from the Left landing on the shield (`block.test.ts`, the Blade Sweep stops at the shield capsule); a sword held out to the right takes the blow first. The guard's shield sits 4 cm further left so the guard's blade stays clear of it.
- **Every other Motion with the shield on the arm** is now overridden too (Kick, Recoil, the Staggers, Fall, Land, LandSoft, Backflip, BackflipLand, the Knockdowns, GetUps and recovery rolls, the six Whirlwind Motions, and DrawHip and SheatheHip on the arm's side of their `swap`): the shield held at the guard, out further over the knees as the body crouches over, with keys of its own for the Kick, the Knockdowns, the Left Whirlwind coil and the Draw and Sheathe. Not Throw (no Throw with a shield), the Back Draw and Sheathe, or the Sheathed Motions (the shield is on the back).
- **Found by measuring**: the places come from a search, Tick by Tick, of where the shield's disc keeps clear of the blade, the sword arm and the body's Hit Zone capsules. `src/sim/shieldMotions.test.ts` holds it there: 1 cm of clearance on every Tick of every one of those Motions (the earlier Motions failed it on all nine).
- **The pose is the Simulation's**: the off arm's Hit Zones and the shield's capsules follow the new hand, so a shield-bearer's Duels play out differently from before; the Shield Block's rule is unchanged.

## Verification

- `npm test` (and the slow suites touched: `aiRoster`, `aiStyles`) pass; the Tuning Data hash changes only by the new files.
- Rollback: a two-peer online Duel with a shield-bearer stays in sync (state checksums), including Kicks on a raised shield.
- Playtest, each against Sword and Shield, by a person: Arming Sword, Dagger, Longsword, Halberd, Sledge Hammer, Flail, Quarterstaff. Note who wins and why.
- A 4-player Duel and a Delver Floor: flanking a shield-bearer works.

## Risks to watch while building

- **Turtling**: if a raised shield is too safe, Duels stall. Tune `raiseSeconds`, `lowerSeconds` and the Kick's Stagger length before adding anything new.
- **The Kick becomes the only answer**: if the Kick loop is too strong, every fight against a shield becomes Kick spam. The Kick's miss Recovery (`kick.whiffRecovery`) is the brake.
- **Off-arm pose**: the off hand had no Weapon until now; the shield's pose must not clip the sword's swings or cover the head Hit Zone so much that the drawn shield and the Hit Zones disagree.
- **AI difficulty flattening**: a Beginner with a shield should still be beatable; check that timing error separates the tiers.
