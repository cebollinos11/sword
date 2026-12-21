# Item Grades: open-ended item power (replaces the three Rarities)

Status: design, not started. Supersedes the tier model of `docs/plans/loot-rarity.md` (Common / Rare / Legendary).

## Why

Rarity is three hard-coded names (`RARITIES` in `src/tuning/rarity.ts`). Everything keys off the name: the effect and damage multipliers, the odds rows (exactly
three weights), `enchantCap` (index + 1), `raiseRarity` (capped at Legendary), the colours (`RARITY_COLOUR`), the net validators, and the combine rule (two
identical copies; Legendary cannot combine). An item stops improving at Legendary, and adding a tier means touching every one of those places.

## The model in one paragraph

Every Weapon, Relic and Throwable has a **Grade**: a whole number from 1 with no upper bound (Consumables and Keys are always Grade 1). There are no tier names;
the UI shows the number (e.g. a "7" badge on the icon, "Longsword · Grade 7"). Power grows **linearly** with Grade. Two Items **of the same name, at any Grades**,
combine into one at **the higher Grade + 1**. The chance that a combine fails (and loses both) **rises linearly with the target Grade, up to a cap**. A Weapon
holds **one Relic per Grade**. A Relic set in a Weapon can be raised **in its socket**. Drops come at a **base Grade by depth plus a small roll**. Colour walks a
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
- **Fail chance** (whole percent, rolled from the Run seed as today):
  `fail(g) = min(failCap, failBase + failPerGrade * g)`, where `g` is the **resulting** Grade.
  Suggested: `failBase 5, failPerGrade 4, failCap 75` → G2 13%, G5 25%, G10 45%, G15 65%, G18+ 75%.
- On a fail, **both Items are lost** (as today). There is no protection; the rising chance is the brake. Because any same-name copy works as fodder, raising a
  Grade costs one copy of the item plus the risk.

### Weapon Relic sockets

- `enchantCap(g) = g`: a Grade 1 Weapon holds 1 Relic, Grade 7 holds 7 (today's 1/2/3 for G1–G3).
- **Enchanting** (Weapon + Relic) works as today. Its fail chance is `enchantFail(g)`, the same linear-capped shape with its own `enchantFailBase`,
  `enchantFailPerGrade` and `enchantFailCap`, where `g` is the Weapon's Grade (the more sockets used, the riskier).
- **Raising a set Relic in place:** combining a Relic with a Weapon that already holds a Relic **of that name** combines it into that socket
  (`max + 1`, using the Relic combine fail chance) instead of using a new socket. **Open question:** on a fail, does it lose the Weapon too ("both Items" read
  literally), or only the two Relics? Recommendation: only the two Relics. The Weapon was not a party to the combine, and losing a Grade 12 Weapon to a socket
  roll would feel punishing.
- **Combining two enchanted Weapons:** the result has `max + 1` sockets. It keeps the main Weapon's Relics first, then fills free sockets with the fodder's
  Relics, highest Grade first. **Relics that don't fit go to the bag**, and if the bag is full they are **dropped as pickups** at the Fighter's feet
  (shared, like any drop). The combine preview on the inventory screen lists what will overflow before the player confirms.
- An enchanted Weapon's label stops naming its enchantments ("Enchanted" / "Runed" / "Mythic" by count) and shows the count instead, e.g. "3/7 Relics".

### Drops

Replace the `odds` rows (three weights per tier) with a base Grade and a roll per tier:

```jsonc
"drop": {
  "base":  [1, 2, 3],          // per Dungeon tier (the last reused past the end, so deeper/endless Runs keep climbing:
  "perTierPast": 1,            //   past the table, base grows by perTierPast per extra tier)
  "bonus": [70, 22, 8]          // weights of +0, +1, +2 on top of base
},
"eliteTierStep": 1,             // as today: an Elite rolls as one tier deeper
"bossMinBonus": 1,              // a Boss drop is at least base + 1  (replaces bossMin: "Rare")
"pedestalMinBonus": 1,          // a Treasure pedestal likewise (replaces pedestalMin)
"carried": [1, 2, 3],           // Grade of the Relic an Elite carries, per tier (same extension rule)
"bossCarriedStep": 1,           // as today
"enchanted": [0, 5, 12]         // as today: chance a dropped Weapon comes with one Relic (at the drop's own roll)
```

Check against today's odds (tier 1 is 80/18/2 Common/Rare/Legendary): base 1 with bonus 70/22/8 is close to it. Tune both rows together in the AI check.

### Visuals (render only, from the simulated inventory, as today)

- `RARITY_COLOUR` becomes a **colour ramp** in render data: stops by Grade (e.g. G1 none/steel, G2 blue, G3 orange, G5 violet, G8 crimson, G12 white-gold…),
  interpolated between stops. Past the last stop, hold its colour (or slowly cycle the hue; to decide while building).
- **Intensity** grows with Grade and **is clamped**: emissive tint amount (`TINT`, today 0.55), the pickup ring and light radius, and the enchant motes (count ∝
  sockets used, up to a cap). Grade 1 looks as Common does today.
- CSS: replace the `rarity-rare` and `rarity-legendary` classes with a CSS custom property set inline from the ramp (`--grade-colour`).
- Pickups and labels show the Grade number in its colour.

## What changes where

| Area | Today | Change |
|---|---|---|
| `src/tuning/rarity.ts` | `RARITIES`, `Rarity`, `risingTable`, `oddsRow`, `enchantCap`, `raiseRarity`, `atLeast`, `carriedRarity` | Becomes `grade.ts`: `Grade = number`, `effectMultiplier(g)`, `damageMultiplier(g)`, `combineFail(g)`, `enchantFail(g)`, `enchantCap(g)`, `dropGrade(tier, roll)`, `carriedGrade`. Validators for the new keys. |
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
   still requires equal Grades and is still capped at 3. Pure refactor; all existing tests are green after renaming their fixtures.
2. **Unbounded scaling.** Remove the cap; any-Grade combine at `max+1`; linear-capped fail curves; `enchantCap = g`; the geometric `scaleEffects` fix.
3. **Sockets.** Raising a Relic in its socket; overflow of a two-Weapon combine to the bag or floor; the combine preview.
4. **Drops.** Base + roll by tier, extending past the table; boss/pedestal/elite/carried rules.
5. **Visuals.** Colour ramp, clamped intensity, Grade badges, CSS custom property.
6. **Tuning pass.** AI check and soak tests over a long Run; adjust the step values, the fail curves and the drop rows.

## Open questions

1. A failed socket raise: lose only the two Relics (recommended), or the Weapon too?
2. Past the last colour stop: hold the last colour, or cycle the hue?
3. Should Throwables use the same Grade rules (combining, damage step) as Weapons, or stay simpler?
4. Enemy scaling: Grades are unbounded within a Run, so if Runs get longer, enemy HP and damage per tier need a matching curve, or player power outruns the
   Floors. Out of scope here, but it is the counterweight to linear power.
5. UI wording: "Grade 7", "G7", "+7", or a badge only?
