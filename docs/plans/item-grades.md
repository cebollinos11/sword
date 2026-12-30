# Item Grades: open-ended item power (replaces the three Rarities)

Status: all six Stages done (1 Grade in place of Rarity, 2 unbounded scaling, 3 sockets, 4 drops, 5 visuals, 6 tuning pass; see "Tuning results"). Supersedes the tier model of `docs/plans/loot-rarity.md` (Common / Rare / Legendary).

## Why

Rarity is three hard-coded names (`RARITIES` in `src/tuning/rarity.ts`). Everything keys off the name: the effect and damage multipliers, the odds rows (exactly
three weights), `enchantCap` (index + 1), `raiseRarity` (capped at Legendary), the colours (`RARITY_COLOUR`), the net validators, and the combine rule (two
identical copies; Legendary cannot combine). An item stops improving at Legendary, and adding a tier means touching every one of those places.

## The model in one paragraph

Every Weapon, Relic and Throwable (Throwables follow exactly the Weapons' Grade rules: combining, the damage step and the strikes' window) has a **Grade**: a whole number from 1 with no upper bound (Consumables and Keys are always Grade 1). There are no tier names;
the UI shows the number as "+N" after the name (e.g. "Longsword +7", and a "+7" badge on the icon; Grade 1 shows no suffix, as a Common item
shows no word today). Power grows **linearly** with Grade. Two Items **of the same name, at any Grades**,
combine into one at **the higher Grade + 1**. The chance that a combine fails (and loses both) **rises linearly with the target Grade, up to a cap**. A Weapon
holds **one Relic per Grade**. A Relic set in a Weapon can be raised **in its socket**. Drops come at a **base Grade by depth plus a weighted bonus**, climbing past the tier table. Colour walks a
**ramp** by Grade, and glow strength grows with it, within limits.

## Glossary

- **Grade** (new, replaces Rarity): how good a found Weapon, Relic or Throwable is, a whole number from 1. _Avoid_: Level (a Floor's, XP's, an Upgrade's and a Variant's
  glossary entries all avoid it), Rarity (the old three-tier model), tier (a Dungeon tier), rank (an Upgrade's or a Warband's), quality.
- **Combine** stays the word for merging two Items; **enchant** stays the word for setting a Relic into a Weapon.
- **Troop Rarity** (common/uncommon/rare Prefabs) is unrelated and keeps its name.

## Rules

### Power by Grade (linear)

Tuning Data `dungeon.loot.grade`:

```jsonc
"grade": {
  "effectStep": 0.5,   // effect multiplier m(g) = 1 + effectStep * (g - 1)   -> 1, 1.5, 2, 2.5, ...
  "damageStep": 0.15,  // weapon/throwable own-Hit damage = 1 + damageStep * (g - 1) -> 1, 1.15, 1.3, 1.45, ...
  ...
}
```

Grades 1, 2 and 3 reproduce today's Common, Rare and Legendary exactly (×1/1.5/2 and ×1/1.15/1.3).

**Fix needed in `scaleEffects` (`src/sim/mods.ts`).** It scales a "lower is better" multiplier (`damageTaken`, `blockImpactTaken`, `knockdownTaken`, …)
as `1 − (1 − v)·m`. With no cap on `m` that goes negative: a 0.85 `damageTaken` at Grade 13 (m = 7) gives −0.05, so the holder would heal from hits. Chances are
floored at 0 today, which is also wrong when unbounded (a Relic that makes the holder immune). Proposal: scale downward effects **geometrically**, `v^m`. This gives
0.85, 0.785, 0.72 for Grades 1 to 3 (today: 0.85, 0.775, 0.70), close enough for the early Grades, and it never reaches 0. Upward multipliers (`1 + (v − 1)·m`),
additive effects (`v·m`) and counts (`round(v·m)`) stay linear. Decide per effect in the vocabulary whether any other effect needs a ceiling
(e.g. a percentage chance that must stay ≤ 100%).

### Combining

- Two Items of the **same name**, at **any Grades**, combine into one at `max(a, b) + 1`. Consumables and Keys never combine. The existing slot rules stay
  (not both Weapon slots, and so on).
- (Superseded by "Hammer strikes" below: a combine is won by timing, not rolled.) **Fail chance** (whole percent, rolled from the Run seed as today):
  `fail(g) = min(failCap, failBase + failPerGrade * g)`, where `g` is the **resulting** Grade.
  Suggested: `failBase 5, failPerGrade 4, failCap 75` → G2 13%, G5 25%, G10 45%, G15 65%, G18+ 75%.
- On a fail, **both Items are lost** (as today). There is no protection; the rising chance is the brake. Because any same-name copy works as fodder, raising a
  Grade costs one copy of the item plus the risk.

### Weapon Relic sockets

- `enchantCap(g) = g`: a Grade 1 Weapon holds 1 Relic, Grade 7 holds 7 (today's 1/2/3 for G1–G3).
- **Enchanting** (Weapon + Relic) works as today. Its fail chance is `enchantFail(g)`, the same linear-capped shape with its own `enchantFailBase`,
  `enchantFailPerGrade` and `enchantFailCap`, where `g` is the Weapon's Grade (the more sockets used, the riskier).
- **Raising a set Relic in place:** combining a Relic with a Weapon that already holds a Relic **of that name** combines it into that socket
  (`max + 1`, using the Relic combine fail chance) instead of using a new socket. **On a fail the whole Weapon explodes:** the Weapon, every Relic set in it
  and the fodder Relic are all lost. This is harsh on purpose: raising a socket in place risks the whole build, so it is a real decision, not a free upgrade.
  The combine preview says so plainly ("x% chance the Weapon and all its Relics are lost"), and the Weapon-slot rule applies as for any combine (a Weapon slot's
  Weapon only while another Weapon slot holds one to fall back on).
- **Combining two enchanted Weapons:** the result has `max + 1` sockets. It keeps the main Weapon's Relics first, then fills free sockets with the fodder's
  Relics, highest Grade first. **Relics that don't fit go to the bag**, and if the bag is full they are **dropped as pickups** at the Fighter's feet
  (shared, like any drop). The combine preview on the inventory screen lists what will overflow before the player confirms.
- An enchanted Weapon's label stops naming its enchantments ("Enchanted" / "Runed" / "Mythic" by count) and shows the count instead, e.g. "3/7 Relics".

### Drops

Replace the `odds` rows (three weights per tier, Grades 1 to 3 only) with a base Grade and a bonus roll per tier:

```jsonc
"drop": {
  "base":  [1, 1, 1],          // per Dungeon tier: the lowest Grade a plain drop rolls to
  "perTierPast": 1,            // past the table, base grows by perTierPast per extra tier (deeper/endless Runs keep climbing)
  "bonus": [[80, 18, 2], [60, 32, 8], [40, 45, 15]]   // per tier: weights of +0, +1, +2, … on top of base (any length; the last row reused past the table)
},
"eliteTierStep": 1,             // as before: an Elite rolls as one tier deeper (past the table by the rule above, not clamped)
"bossMinBonus": 1,              // a Boss drop is at least base + 1  (replaces bossMin)
"pedestalMinBonus": 1,          // a Treasure pedestal likewise (replaces pedestalMin)
"carried": [1, 2, 3],           // Grade of the Relic an Elite carries, per tier (past the table + perTierPast a tier)
"bossCarriedStep": 1,           // a Boss's carried Relic is this much higher, with no cap
"enchanted": [0, 5, 12]         // as before: chance a dropped Weapon comes with one Relic (at the drop's own roll)
```

A drop's Grade is `base(tier) + bonus`, the bonus one `runPick` draw (salt 73, as before) walked along the tier's bonus row; an Elite's tier is
`tier + eliteTierStep`; a Boss's is at least `base(tier) + bossMinBonus`, a pedestal's `base(tier) + pedestalMinBonus`; there is no upper bound.

**Why a bonus row per tier, with base [1, 1, 1].** The plan first proposed one bonus row (`[70, 22, 8]`) over `base [1, 2, 3]`. That moves tiers 1 to 3 a
long way from the old odds (80/18/2, 60/32/8, 40/45/15 over Grades 1/2/3, mean Grade 1.22, 1.48 and 1.75): tier 1 would be 70/22/8 (mean 1.38), tier 2
never Grade 1 (mean 2.38), tier 3 never below Grade 3 (mean 3.38). Base [1, 1, 2] with one wide row cannot give tier 2 a different split from tier 1, and
a fractional base needs a second draw or a rounding rule. A bonus row **per tier** (the last reused past the table) keeps one draw and reproduces tiers 1
to 3 **exactly**: with `base [1, 1, 1]` the rows are the old odds rows, so every plain, Boss and pedestal drop on tiers 1 to 3 rolls the same Grade as
before for the same seed. Past the table the base climbs and the last row stays, so a drop keeps getting better indefinitely.

The tradeoff: the first tier past the table jumps a whole Grade (tier 3 mean 1.75, tier 4 mean 2.75, then +1 a tier), steeper than the +0.26 a tier inside
it. With three tiers (`delver.tiers` 3; `tierOf` never goes past it) only an Elite on tier 3 reaches tier 4 today. A Dungeon with more tiers gets its
own rows (each table is `delver.tiers` long), so the jump only applies past the last one; Stage 6 tunes `perTierPast` and the rows.

### Visuals (render only, from the simulated inventory, as today)

- `RARITY_COLOUR` becomes a **colour ramp** in render data: stops by Grade (G1 none/steel, G2 blue, G3 orange, then a stop a Grade up to G12
  white-gold; Stage 6 replaced the first stops, see "Tuning results"), interpolated between stops. Past the last stop the **hue cycles**: each further
  Grade turns the hue on round the colour wheel (in a pale band of its own), so a very high Grade keeps changing colour rather than settling on one.
- **Intensity** grows with Grade and **is clamped**: emissive tint amount (`TINT`, today 0.55), the pickup ring and light radius, and the enchant motes (count ∝
  sockets used, up to a cap). Grade 1 looks as Common does today.
- CSS: replace the `rarity-rare` and `rarity-legendary` classes with a CSS custom property set inline from the ramp (`--grade-colour`).
- Pickups and labels show the Grade as "+N" in its colour ("Longsword +7"); Grade 1 shows no suffix.

## What changes where

| Area | Today | Change |
|---|---|---|
| `src/tuning/rarity.ts` | `RARITIES`, `Rarity`, `risingTable`, `oddsRow`, `enchantCap`, `raiseRarity`, `atLeast`, `carriedRarity` | Becomes `grade.ts`: `Grade = number`, `effectMultiplier(g)`, `damageMultiplier(g)`, `combineFail(g)`, `enchantFail(g)`, `enchantCap(g)`, `dropBase(tier)`, `dropBonusRow(tier)`, `carriedGrade`. Validators for the new keys. |
| `data/dungeon.json` `loot.rarity` | three-name tables | `loot.grade` as above |
| `src/sim/mods.ts` `scaleEffects` | linear in `m` for everything | geometric for "good low" effects (see above) |
| `src/sim/inventory.ts` `combineItems` | identical name + Rarity, not Legendary | same name, any Grade, `max+1`; socket raising; overflow to bag/floor |
| `Item` | `{ name, rarity, enchants? }` | `{ name, grade, enchants? }` |
| Net (`src/net/messages.ts`) | `oneOf(RARITIES)`, `literal('Common')` | whole number ≥ 1 (with a sanity cap on the wire, e.g. ≤ 999); Consumables/Keys exactly 1; `enchants.length ≤ grade` |
| Hash / snapshot | Rarity string | Grade number (bump the snapshot/hash version) |
| Render (`rarityColours.ts`, `enchantGlow.ts`, `pickupView.ts`, `pickupMarks.ts`, `steel.ts`, `fighterView.ts`, HUD CSS) | colour per name | colour ramp + clamped intensity by Grade |
| `CONTEXT.md` | **Rarity** entry | rewrite as **Grade**; update Item, Relic, Inventory and Build entries that mention Rarity |
| Tests | Rarity fixtures | Grade fixtures; new: unbounded combine, fail curve, socket raise, overflow to bag and floor, `scaleEffects` never crossing 0 |

Migration of fixtures and data: Common → 1, Rare → 2, Legendary → 3.

## Stages

1. **Grade in the sim, same behaviour.** Swap `Rarity` for `Grade` everywhere (Item, net, hash, tuning), with G1–G3 matching today's numbers. Combining
   still requires equal Grades and is still capped at 3. Pure refactor; all existing tests are green after renaming their fixtures. **Done.** Notes:
   - `src/tuning/rarity.ts` is `src/tuning/grade.ts` (`Grade`, `MAX_GRADE = 3`, `isGrade`, `effectMultiplier`, `damageMultiplier`, `enchantCap(g) = g`,
     `raiseGrade`, `atLeast`, `carriedGrade`); `src/render/rarityColours.ts` is `src/render/gradeColours.ts`; `rollRarity` is `rollGrade`.
   - `dungeon.loot.rarity` is `dungeon.loot.grade`, but `multipliers` and `weaponDamage` stay **per-Grade tables** (`[1, 1.5, 2]`, `[1, 1.15, 1.3]`, each
     `MAX_GRADE` long) rather than `effectStep`/`damageStep`: Stage 2 swaps them for the steps. `bossMin`, `pedestalMin` and `carried` are Grade numbers.
   - `upgrades.xp.destroy` (XP for destroying an item, keyed by Rarity) also became a per-Grade table (`[8, 16, 32]`); this plan's table missed it.
   - The wire takes a Grade of 1 to `MAX_GRADE` for now (not the ≤ 999 sanity cap, which comes with Stage 2), Consumables and Keys exactly 1;
     `PROTOCOL_VERSION` 57. The state hash is generic over the state, so it changes only because a field is now a number; RNG draw order is unchanged
     (the Grade roll walks the same odds row with the same single draw and salt).
   - The combine refusal `legendary` is `maxGrade`. Labels keep the old words for now (`gradeWord`: none, "Rare", "Legendary"; "Already Legendary",
     "Legendary!"), and CSS classes are `grade-2` and `grade-3` with `--grade-2` and `--grade-3` tokens; the look and text are unchanged until Stage 5.
2. **Unbounded scaling.** Remove the cap; any-Grade combine at `max+1`; linear-capped fail curves; `enchantCap = g`; the geometric `scaleEffects` fix.
   **Done.** Notes:
   - `MAX_GRADE` is gone: a Grade is any whole number from 1. The wire takes 1 to `MAX_WIRE_GRADE` (999, a sanity cap); `PROTOCOL_VERSION` 58.
   - `dungeon.loot.grade` has `effectStep` 0.5 and `damageStep` 0.15 (finite, >= 0) in place of `multipliers` and `weaponDamage`, and the fail curves
     `failBase`/`failPerGrade`/`failCap` (5/4/75) and `enchantFailBase`/`enchantFailPerGrade`/`enchantFailCap` (**6/4/75**: 10% at Grade 1, as the
     flat 10% before; 14% at Grade 2, 18% at Grade 3, 75% from Grade 18) in place of `combineFail` and `enchantFail`. Each fail key absent means 0 (cap
     100); the retired keys are refused with a pointer here. The parsed `GradeTuning` keeps `combineFail` and `enchantFail` as `{ base, perGrade, cap }`
     curves (`failChance`). The Run's roll is unchanged (one `runPick` per attempt, same salt); only the threshold it is compared with now comes from
     `combineFailChance` (the combine curve at `combinedGrade`, or the enchant curve at the Weapon's Grade). Grades 1 to 3 give exactly the old
     multipliers (×1/1.5/2, ×1/1.15/1.3).
   - `scaleEffects`: good-low multipliers (`damageTaken`, `blockImpactTaken`, `knockdownTaken`, `windUp`) scale as `v^m`. This moves Grades 2 and 3 a
     little (a 0.85 is 0.785 and 0.7225, not 0.775 and 0.70; a Buckler Rim at Grade 3 is 0.25, not immunity). The load-time check that refused a
     good-low effect reaching 0 at the top Grade is gone (it can no longer happen). The rest of the vocabulary, checked for unbounded `m`:
     upward factors, `maxHp` and `healOnKill` grow without bound (harmless: heals stop at max HP). Clamped by `SCALED_LIMITS` (`src/tuning/relics.ts`),
     applied only while scaling and never pulling a data value toward the limit: `windUp` >= 0.5 (a readable Wind-up), `healOnClear` <= 1 (all of
     max HP), `daggers` <= 10 and `poise` <= 10 (absurd counts; armour still breaks), `kickPush` <= 4 and `walkSpeed` <= 2 (a Slide or walk that fast
     skips through walls). Grades 1 to 3 of all shipped data are inside every limit. (After Stage 6 `kickPush` has a soft `knee` of 3 in place of
     the cap: see "Tuning results".)
   - Combining: two Items of the same name at any Grades make `max(a, b) + 1` (`combinedGrade`); the refusal `maxGrade` is gone, `different` is now
     only a differing name. Merging two enchanted Weapons whose enchantments together exceed `enchantCap(max + 1)` is still **refused**
     (`overEnchanted`), as it was; overflow to the bag or floor is Stage 3.
   - Drops are unchanged: `DROP_MAX_GRADE` (3) bounds the odds rows, `bossMin`, `pedestalMin` and `carried`, and `raiseDropGrade` (was `raiseGrade`,
     used by `carriedGrade`) caps at it. Stage 4 removes it.
   - `upgrades.xp.destroy` may have any length (at least 1); past its end the last value is reused (`destroyXp`: 8, 16, 32, 32, …), so combining
     fodder never makes XP from nothing. Stage 6 may tune it.
   - Display: `gradeWord` says "Legendary +N" past Grade 3 ("Legendary +2" for Grade 5); colour, CSS class (`grade-3`) and tint of any Grade above 3
     are Grade 3's (`TOP_LOOK_GRADE`); the forge show's big finish plays for Grade 3 and above. Everything else was already clamped. Stage 5 replaces
     all of it.
3. **Sockets.** Raising a Relic in its socket; overflow of a two-Weapon combine to the bag or floor; the combine preview.
   **Done.** Notes:
   - **Socket raise** (`raisedSocket`, `enchantParts`): a Relic combined with a Weapon holding a Relic of its name always raises that socket (never a
     new one), to `max(socket, relic) + 1`, full Weapon or not, by `combineFail` at that Grade (`combineFailChance`). With two or more of the name, the
     **lowest-Grade** one is raised (the first on a tie): the lowest target Grade, so the lowest fail chance, for the same whole-Weapon stake. A fail
     loses the Weapon, all its Relics and the fodder Relic, as a failed enchant already did; the slot rules are the enchant's (since docs/plans/delver.md, "Weaponless": any equipped Weapon may be risked).
   - **Main Weapon** (`mainSlot`): the one whose slot the result goes to, as before: the equipped one of the two, else the first Combine slot (`a`).
     The fodder is the other. `mergedEnchants`: the main's Relics in order, then the fodder's highest Grade first (ties in the fodder's socket order)
     while sockets last; `overEnchanted` is gone. Overflow goes to the first free bag slots (the fodder's own bag slot is free by then), then is laid
     at the Fighter's feet by `placeDrop` as shared pickups with an `ItemDropped` each, after the `ItemCombined`. Only on success. No new draw: the one
     `runPick` per attempt, same salt. Fold order note: when the main is the second Combine slot (an equipped Weapon), its Relics now come first.
   - **Events**: `ItemCombined` (now `extends Combined`) gains `socket` (a raise) and `bagged`/`dropped` (overflow), each absent when unused. The float
     and the forge read "Raised!" and, on a fail, "The Weapon and all its Relics are lost". `PROTOCOL_VERSION` 59 (events and Simulation rules).
   - **Preview** (`combineOutcome`, `combineNote`, `src/play/inventoryView.ts`): `combineOutcome` runs `combineItems` as a success to name the result:
     verb `Raise` with the Relic's Grade made, or a merge's `bagged`/`dropped`; `combineNote` is the line under the button: "17% chance the Weapon and
     all its Relics are lost" (shown in red), "… · To bag: Thief's Goggles · Rare · To floor: Whetstone".
   - No AI or bot sends `combine` (only the inventory screen does), so nothing there changed.
4. **Drops.** Base + roll by tier, extending past the table; boss/pedestal/elite/carried rules. **Done.** Notes:
   - Data shape: see "Drops" (`drop.base` [1, 1, 1], `drop.perTierPast` 1, `drop.bonus` the old odds rows, `bossMinBonus` and `pedestalMinBonus` 1),
     and why a bonus row per tier rather than one row. `drop.base`, `drop.bonus` and `carried` must each be `delver.tiers` long, as the odds rows and
     `carried` were (`parseTuningData`); a bonus row is any length from 1, whole weights >= 0, not all 0. `odds`, `bossMin` and `pedestalMin` are
     refused with a pointer here.
   - `grade.ts`: `DROP_MAX_GRADE` and `raiseDropGrade` are gone (a carried Grade is plain addition); `pastTable` (a per-tier Grade table, + `perTierPast`
     a tier past its end), `dropBase`, `dropBonusRow` and `carriedGrade` (no cap) are new or rewritten. `rollGrade` (`src/sim/pickups.ts`) makes the
     same single draw with the same salt and the same sum (each bonus row sums as its odds row did), so only the mapping from roll to Grade moved.
   - Shares over 60000 draws per source (`src/sim/gradeDrops.measure.test.ts`, `MEASURE_GRADES=1`), before → after: tiers 1 to 3, every Fight, Boss and
     pedestal drop **unchanged** (tier 1 Fight 80/18/2, tier 2 60/32/8, tier 3 40/45/15; Boss and pedestal 98/2, 92/8, 85/15 over Grades 2/3); an Elite
     on tiers 1 and 2 unchanged (the next tier's row); an Elite on **tier 3** now rolls as tier 4: Grades 2/3/4 at 40/45/15 (mean 2.75, was 1.75).
     Past the table (only reachable by an Elite today): tier 4 Fight 2/3/4 at 40/45/15, tier 5 3/4/5, tier 6 4/5/6; Boss and pedestal one above base
     (tier 4 Grades 3/4 at 85/15). Carried Relics: tier 1 to 3 Elites 1/2/3 as before; a **tier 3 Boss's is Grade 4** (was capped at 3).
   - Enchanted drops: unchanged. The one Relic always fits (`enchantCap(g) = g` >= 1), and it rolls as a drop of the same source, so as good as a Relic
     found beside the Weapon, whatever the Weapon's Grade; a test checks both at every tier and rank.
   - Pinned rolls (`src/sim/gradeRolls.test.ts`, now written as digits): every one kept but tier 3's Elite, now one Grade higher each. The tier 3 Boss's
     carried Relic in `delverLoot.test.ts` and `gradeRolls.test.ts` is Grade 4. `PROTOCOL_VERSION` 60, `DELVER_VERSION` 33 (the loot picks changed).
   - The AI check (`npm run ai-walk`) walks Floors and never reads a drop's Grade, so it was not rerun.
5. **Visuals.** Colour ramp, clamped intensity, Grade badges, CSS custom property. **Done.** Notes:
   - Ramp (`GRADE_STOPS`, `gradeColour`, `src/render/gradeColours.ts`), mixed channel by channel between stops: G1 none, G2 `0x4a9eff` blue and G3
     `0xff8a1f` orange (exactly the old Rare and Legendary), G5 `0xe84ad8` magenta (a pink violet, kept apart from the enchantments' cold violet
     `0xb070ff`), G8 `0xff3348` crimson, G12 `0xffd66e` white-gold. Past G12 the hue turns `360 / GRADE_HUE_CYCLE` degrees a Grade at white-gold's
     saturation and lightness, `GRADE_HUE_CYCLE` = 12, so G24, G36, … are white-gold again. Tested: G2 and G3 exact, a valid 0xRRGGBB for G1 to 1000,
     the cycle repeats.
   - Intensity, each flat at Grades 2 and 3 (as before) and growing from Grade 4 to a cap at Grade 13: the Weapon tint (`gradeTintAmount`) 0.55 + 0.025
     a Grade, at most 0.8; the pickup glow (`gradeGlow`, `glowStrength` in `pickupMarks.ts`: the ring's scale and the light's intensity and reach)
     ×1 + 0.06 a Grade, at most ×1.6 (light 9.6, reach 6.4 m; still `GLOW_LIGHTS` 4 lights). Enchant motes: the shed rate is 4 a second per Relic set
     up to `MAX_MOTE_ENCHANTS` (6), each Relic's style in turn (`moteRate`; capacity sized for 6); the engraving, spiral, trail, flare and glint still
     tell at most `MAX_DRAWN_ENCHANTS` (3) apart.
   - Labels: "+N" after the name (`gradedName`, `itemName`: "Longsword +7", plain at Grade 1); an enchanted Weapon adds its sockets used of
     `enchantCap` (`itemLabel`: "Longsword +7 · 3/7 Relics"); "Enchanted/Runed/Mythic" (`enchantedName`) and `gradeWord` are gone. The pickup's
     info line no longer names the Grade ("Weapon · 22 damage"; the name carries it); Grade damage reads "(+N)". Forge and float titles are the Grade
     made ("+4!"); the big finish still plays from Grade 3 (`BIG_FINISH_GRADE`). The character sheet names the wielded Weapon once, "Longsword +7" (plain at
     Grade 1), on its base line, with its own effects and its Grade damage as sub-lines under it ("↳ +40% damage", "↳ Grade +7: +90% damage");
     its enchanted Relics follow by their own names and Grades. A Throwable's Grade damage is a sub-line of its base line the same way.
   - Badges and CSS (`src/play/gradeLook.ts`): `setGrade` sets the class `graded` and `--grade-colour` inline (nothing at Grade 1);
     `gradeBadgeEl` puts a "+N" badge in the top left of an icon (inventory slots, the Combine slots, the forge's items and result). A Weapon slot's
     pips are "✦3/7" (sockets used of cap) in the top right. The `grade-2`/`grade-3` classes and `--grade-N` tokens are gone.
6. **Tuning pass.** AI check and soak tests over a long Run; adjust the step values, the fail curves and the drop rows. **Done.** Measured, not
   retuned: no gameplay number changed (no drop or roll moved, so no `PROTOCOL_VERSION` or `DELVER_VERSION` bump); only the colour stops did. See
   "Tuning results" for the numbers, the change and what is left to decide.

## Tuning results (Stage 6)

**How it was measured.** `src/sim/itemEconomy.measure.test.ts` (`MEASURE_ECONOMY=1`): 4000 Runs per row, the real loot code and data (`warbandLoot`,
`treasurePickups`, `cageDrops`) over Floors the real generator deals for 24 Run seeds (each Run reuses one structure with its own loot seed; loot never
reads the layout). A Run is 9 Floors (3 tiers of 3); loot is **shared** (one copy for the party), a cage's drops one per Player. The model player always
combines two plain Items of one name, keeps its 3 highest Relics equipped, enchants the rest into the wielded Weapon, and raises a socket, enchants or
merges enchanted Weapons (anything staking the whole Weapon) only while the fail chance is at most a risk X (0, 25, 50, 100% reported; 25% below). With
4 Players a drop goes to whoever holds its name, else round the party. Bag size is not modelled.

**Loot.** About 118 items a Run for the whole party (66 Relics, 20 Weapons, 26 Consumables, 7 Throwables), from 4.5 Warbands on Floor 1 to 12 on
Floors 7 to 9, plus 3 pedestal items and 0 to 2 caches a Floor. The pool is 9 Weapons, 14 Relics, 2 Throwables: a solo Run sees about 4.7 copies of
each Relic name, 2.2 of each Weapon and 3.3 of each Throwable, so Relics climb fastest.

**End of a Run** (risk 25%; tier ends in brackets are the mean best Grade at tiers 1/2/3):

| | 1 Player | 4 Players (each) |
|---|---|---|
| best Weapon Grade | mean 3.56 (2.08/2.71/3.56): G2 15%, G3 34%, G4 25%, G5 22%, G6+ 2% | mean 2.48 (1.50/1.91/2.48): G1 27%, G2 28%, G3 23%, G4 13%, G5+ 8% |
| best Relic Grade | mean 5.41: G4 7%, G5 57%, G6 20%, G7 9%, G8+ 5% | mean 4.08: G3 13%, G4 18%, G5 38%, G6+ 13% |
| combines (failed) | 50.5 (9.9, 19.7%); items lost 33.5 | 12.7 (2.5, 19.9%); items lost 8.6 |
| socket raises (failed) | 8.5 (1.7) | 3.0 (0.6) |
| enchanted Weapons lost (raise, enchant or merge) | 4.96 a Run; 97% of Players lose one | 1.52; 81% |
| sockets used | 3.0 | 1.5 |
| damage × (median, p90) | 1.81, 3.04 (heavy 2.47) | 1.30, 2.12 |
| damageTaken / knockdownTaken (p10) | 0.80 / 0.13 | 0.85 / 0.25 |

Never staking the Weapon (risk 0) ends higher on Grade and about level on damage: solo best Weapon 4.67, Relic 6.83, damage ×1.75 (p90 3.28); 4 Players
3.31, 5.02, ×1.45. Risk 50 or 100 is worse than 25 (solo: Weapon 2.85, 7.5 Weapons lost).

**In fight** (`src/controllers/gradeFight.measure.test.ts`, `MEASURE_GRADE_FIGHT=1`): an Expert AI with a Grade g build (the Weapon and Whetstone, Iron
Plate and Vital Charm at Grade g) against an Expert with a tier 3 Soldier's ×1.5 HP, 1 on 1, 16 seeds, Longsword / Sledge Hammer / Sword and Shield.
Win share: no build 25/13/25%; G1 50/44/56%; G3 81/94/69%; G5 94/100/100%; G8 100% each. Duel length falls from 23/77/47 s at G1 to 12/31/21 s at G8,
and the HP lost in a win from 62–67% to 16–19%. A Delver Fight is a party against a Warband of 3 or more, so this is an upper bound on one Fighter's edge.

**Questions asked of the numbers:**
- **Fail curves.** The targets reached are G2 to G7, at 13 to 33%; about 20% of combines fail and the 75% cap (G18) never comes into play. Harsh, as
  decided, but not blocking: Grades still climb every tier. The whole-Weapon stake is what costs most: 97% of solo Players lose an enchanted Weapon. The
  enchant curve is not the driver: as shipped (6/4/75) solo sockets 3.0 and 4.96 Weapons lost; at 6/2/75 3.6 and 4.37; at the old flat 10% 3.7 and 4.10.
  Socket raises and enchanted merges (the combine curve) are most of it.
- **Steps.** Median power stays moderate (solo ×1.8, 4 Players ×1.3 damage); the tail stacks (Weapon Grade × Whetstone × Glass Cannon: solo p90 ×3.0
  to 3.3). A G8 Weapon is in about 1% of solo Runs.
- **`SCALED_LIMITS`.** Only `kickPush` binds in practice (Steel Boots from G6; 2 to 10% of Players end a Run holding one past it; now a soft knee, see below), and `poise` barely
  (an Iron Pauldron of G10+, 0.1%). `windUp`, `healOnClear`, `daggers` and `walkSpeed` never do.
- **The jump past the table** (`perTierPast` 1: a tier 3 Elite's drops at G2 to 4): with `perTierPast` 0 the Run end moves by under 0.1 Grade (solo best
  Weapon 3.56 → 3.47, Relic 5.41 → 5.40; damage the same). It does not matter in a 3-tier Run.
- **`upgrades.xp.destroy`** [8, 16, 32] (the last reused): a solo Run earns about 6600 XP from kills (6000 to 7300) and every Upgrade rank costs 5650
  (7180 since Fury and Special Power),
  so destroying is small change. Reusing the last value keeps combining from making XP (two G3s destroyed: 64; combined into a G4 and destroyed: 32). Sensible.

**Changed: the colour stops** (`src/render/gradeColours.ts`). Grade 10's salmon (CIEDE2000 12.7 from Grade 3's orange), Grade 20 (8.7 from Grade 5),
and Grades 8 and 9 (6.3 apart) were too alike. Now a stop a Grade: G2 `0x4a9eff` blue and G3 `0xff8a1f` orange (unchanged), G4 `0x3fd46a` green, G5
`0xe84ad8` magenta, G6 `0x22d0d8` cyan, G7 `0xc8e62c` lime, G8 `0xff3348` crimson, G9 `0x3a3fd8` indigo, G10 `0xff6694` rose, G11 `0x0e8f5a` jade,
G12 `0xffd66e` white-gold. Past G12 the hue turns 80° a Grade (`GRADE_HUE_STEP`) from white-gold's + 60°, at full saturation in a pale band
(`GRADE_CYCLE_LIGHTNESS` 0.88), repeating every 9 Grades (`GRADE_HUE_CYCLE`). CIEDE2000, before → after: Grades 1 to 3 apart (2..40) at least 6.3 → 15.0;
any two stops at least 15.9; every cycle Grade against every stop at least 15.6; every stop against the enchant violet at least 13.3. The test
(`gradeColours.test.ts`) holds them above 14, 15, 15 and 12.

**Decided by the user** (after the measurements above):
1. **The whole-Weapon stake stays.** A failed socket raise still destroys the whole Weapon, with every Relic set in it. The user keeps it harsh,
   knowing that about 97% of solo Players lose an enchanted Weapon once a Run and that never enchanting ends a Run with a better Weapon.
2. **Party loot stays shared.** Drops do not scale with party size (each of 4 Players ends with about a quarter of the items).
3. **`damageStep` stays 0.15** (+15% Weapon damage a Grade), the solo p90 of ×3 included.
4. **Steel Boots' `kickPush` scales more slowly instead of stopping at ×4.** `SCALED_LIMITS.kickPush` is now a soft limit, `{ knee: 3 }`: up to the
   knee it scales linearly as before (`1 + (v − 1)·m`), past it only by the logarithm of what it would have gained, `3 + ln(1 + s − 3)` (`s` the
   linear value; a value already past 3 in the data is its own knee). The curve meets the line at the knee with the same slope, rises strictly with
   Grade and never stops, but slowly: ×6.2 at G50, ×9.2 at G999, finite at any Grade. Grades 1 to 3 are unchanged; G4 to G6 push a little less than
   before, G7 and up more. `PROTOCOL_VERSION` 61 (peers on older builds push G4+ Boots differently).

   | Steel Boots Grade | 1 | 2 | 3 | 5 | 8 | 12 | 20 | 50 | 999 |
   |---|---|---|---|---|---|---|---|---|---|
   | `kickPush` before | 2 | 2.5 | 3 | 4 | 4 | 4 | 4 | 4 | 4 |
   | `kickPush` now | 2 | 2.5 | 3 | 3.69 | 4.25 | 4.71 | 5.25 | 6.20 | 9.21 |

   No hard cap is kept. A Slide was moved a Tick at a time and Walls pushed out of without a swept test, so a long push could carry a Fighter past
   a thin (single-segment) Wall: checked against a lone Wall, a Knockdown Slide did so from about ×3 (a Grade 3 Boot's) and the old ×4 cap let
   every start within a metre through; a Shove from about ×4. **Fixed** (ADR 0035): a Fighter's move into a Wall is swept (`sweepOutOfWalls` in
   `src/sim/ground.ts`, from `settleBodies` in `step.ts`), so no push at any `kickPush` goes through (`src/sim/wallTunnel.test.ts`, ×1 to ×100).
   `PROTOCOL_VERSION` 62.
5. **`perTierPast` 1 and `upgrades.xp.destroy` [8, 16, 32] are kept.**

Still open: more Relic names would slow Relic Grades (14 names: about 4.7 copies each a solo Run); the pale cycle colours (G13+) are not yet checked
on a blade in game, as no screenshot was retaken.

## Hammer strikes (2026-12-22)

A combine, an enchant and a socket raise no longer roll to fail: the Player wins or loses them by timing three hammer strikes in the forge.

- **The strikes** (`src/play/forgeShow.ts`, `STRIKES`): once the two items have flown together, a ring closes on the anvil. A click anywhere on the screen,
  or Space (which is then no Jump), while the ring is inside the gold band lands the strike. Three strikes, due 2.1, 3 and 3.75 s into the round, each ring quicker.
  A press before a ring appears is ignored, so a nervous double click costs nothing.
- **No misses allowed:** the first press too early or too late loses what a failed combine always lost (both Items; for a socket raise the whole Weapon,
  its Relics and the fodder). With no press at all nothing is lost: the ring closes to nothing (a press until then is too late), and the round
  starts over from the first strike, so the three must land in one round. Each round, the first too, is announced ("Get ready!") before its first ring; a
  restart is also heard (`ForgeRestart`: two light taps, after a quench when landed strikes were lost).
- **Size:** the forge is drawn over the middle 80% of the inventory panel (`.inv-forge-box`).
- **Difficulty** (`dungeon.loot.grade.strike`, `strikeWindow`): the whole window is `window × shrink ^ (g − 1)` ms, 300 and 0.91: 273 ms for a Grade 2,
  206 at 5, 128 at 10, 60 at 18, 19 at 30, with no lower limit. `g` is the Grade made, or the Weapon's Grade for an enchant (`combineWindow`). The band is
  drawn exactly as wide as the window. The fail curves' keys (`failBase` and the rest) are retired.
- **The Simulation** draws nothing: the Player's own screen judges each press by its event time, so no latency or Rollback moves a strike, and the Intent
  goes out once, after the strikes, as `combine: { a, b, missed? }`. It trusts the peer, as a co-operative Run may. `PROTOCOL_VERSION` 63.
- **Leaving:** closing the screen before the first strike lands costs nothing; after it, in the same round, it is a miss. If the Fighter is hit, or an item moved, while the
  Player strikes (`forgeHolds`), the forge goes cold and nothing is lost: the Run does not pause for it.
- A frame over 200 ms (a hitch, a hidden page) holds the strikes' clock. Reduced motion drops the flight, sparks, flash and jolt, but keeps the ring.
- **Balance** is a model, not a measurement: `itemEconomy.measure.test.ts` takes the presses' error as normal with a guessed spread. At 25 / 40 / 60 ms a
  Player loses 0 / 3 / 24% of Grade 5 combines (25% before), and 1 / 15 / 48% at Grade 8 (37% before). `shrink` is the first number to turn if
  steady Players find it too easy.

## Decisions

The plan's open questions, as decided:

1. **A failed socket raise** loses the whole Weapon, with every Relic set in it, and the fodder Relic (see "Weapon Relic sockets"). Harsh on purpose.
2. **Past the last colour stop** the hue cycles (see "Visuals").
3. **Throwables** follow the same Grade rules as Weapons: combining, the damage step and the strikes' window.
4. **UI wording:** "+N" after the name ("Longsword +7"), and a "+N" badge on the icon; Grade 1 shows no suffix.
5. **Enemy scaling** is out of scope for this plan.
