# Delver XP: Kills Earn XP, Spent on Upgrades at a Fire

> Status: scope agreed with the user (2026-12-01); Stages 1 to 4 done (Stage 4: the Boss kill 150 → 100 XP; costs and the rest kept). Builds on the Delver Run (`docs/plans/delver.md`: Warbands, Stealth, Rest fires, the Inventory and Consumables), the Relics and Mods (`docs/plans/dungeon.md`, `src/sim/mods.ts`) and Loot Rarity (`docs/plans/loot-rarity.md`). Each Stage ends with a `### Result`, as in the other plans.

## Context
A Delver Run rewards fighting only through loot, and a Warband drops loot only when its last Soldier falls (`warbandDrops`). A party that fights half a Warband and then breaks off gets nothing. A party that sneaks past every Warband to the Stairs loses little. So the best play is usually to avoid fights.

We want killing to pay, kill by kill, so the loop becomes: **fight while healthy, sneak (Stealth, `docs/plans/delver.md`) while hurt**, and keep what you earned either way.

## Decisions (the user's answers, 2026-12-01)
- **XP is earned by kills and shared.** Each enemy that falls to a party Fighter's blow (a Player's or an AI ally's) earns the party XP. **Every Player earns the same amount**, whoever landed the blow.
- **No levels.** XP is a currency. Each Player spends their own XP on **Upgrades** for their own Fighter, so builds can differ while progress stays even.
- **Upgrades are bought only at a Rest fire** (within `delver.fireRadius` of a fire on the current Floor), from a menu.
- **The menu is an Upgrades tab on the inventory screen (I).** It can always be opened, read and priced. Away from a fire, the Buy buttons are greyed with the reason.
- **The same Upgrade can be bought several times.** Each rank costs more than the one before.
- **Fires stay as they are: one per even Floor** (`delver.restEvery` 2), so a 9-Floor Run has four of them (Floors 2, 4, 6, 8). Each is a meaningful stop to rest and shop. XP earned after Floor 8's fire is never spent; the results screen shows it.
- **Relic equip slots start at 3, as now** (`dungeon.inventory.equippedRelics`), and Upgrades raise them from there.
- **Weapon slots stay at 3** (`dungeon.inventory.weapons`). No Upgrade changes them.
- **The Upgrades** (starting numbers, to be tuned in Stage 4):

  | Upgrade | Per rank | Max ranks | Cost per rank (XP) |
  |---|---|---|---|
  | Relic Slot | +1 equipped Relic (3 → 5) | 2 | 250, 600 |
  | Pack Slot | +1 Relic/Consumable slot (6 → 9) | 3 | 80, 140, 220 |
  | Strength | +10% damage (`damage`) | 5 | 100, 160, 250, 380, 560 |
  | Toughness | −10% damage taken (`damageTaken`) | 4 | 100, 160, 250, 380 |
  | Vigour | +10% max HP (`maxHp`) | 5 | 80, 130, 200, 300, 450 |
  | Dagger Belt | +1 Throwing Dagger (`daggers`) | 3 | 60, 110, 180 |
  | Bloodthirst | heal 5 HP on a kill (`healOnKill`) | 3 | 90, 160, 260 |

- **Left out (the user's call):** Steadier Block (`blockImpactTaken`) and any Weapon slot Upgrade.
- **Claude's calls, flagged for the user:**
  - **Upgrades are never lost or refunded.** There's no respec, no selling back, and an Upgrade's rank never falls, so no slot ever shrinks.
  - **Buying Vigour heals the HP it adds** (the new max HP minus the old), so it is not wasted on a hurt Fighter. Today's Mods seam (`setMods`) keeps HP when max HP rises, so the buy step adds it.
  - **Buying asks what an equip asks**: the Fighter is Idle, on the ground and alive (`canChangeInventory`), so its Mods never change mid-Attack. A fire is not a safe zone, so a Player who shops while a Warband closes in takes the risk; the screen never takes the Fighter's keys.
  - **Strength adds per rank (×1.1, ×1.2, … ×1.5); Toughness multiplies per rank (×0.9, ×0.81, … ×0.66)**, so damage taken can never reach 0. Both fold with the Relics' Mods as one more entry.
  - **Only Players buy.** AI allies have no Inventory and take nothing, as now. A Player an AI Takeover has taken keeps its Upgrades but buys no more (the AI never sends `buy`).
  - **A traitor (Team 1) earns and spends nothing.** A traitor's Soldier felled by the party earns XP like any Soldier.
  - **Pack Slot past the sixth Relic slot:** the number keys 4 to 9 reach the first six Relic slots only. Slots 7 to 9 are reached from the inventory screen (and Shift and a number key cannot select them). The HUD's slot strip grows to draw them.

## How it works

**1. Tuning Data** (`data/upgrades.json`, new; `src/tuning/upgrades.ts`, new):
```json
{
  "xp": { "kill": { "Plain": 10, "Elite": 25, "Boss": 100 }, "tier": [1, 2, 3] },
  "upgrades": [
    { "name": "Relic Slot", "slot": "equippedRelics", "perRank": 1, "costs": [250, 600] },
    { "name": "Pack Slot", "slot": "relics", "perRank": 1, "costs": [80, 140, 220] },
    { "name": "Strength", "effect": "damage", "perRank": 0.1, "costs": [100, 160, 250, 380, 560] },
    { "name": "Toughness", "effect": "damageTaken", "perRank": 0.1, "costs": [100, 160, 250, 380] },
    { "name": "Vigour", "effect": "maxHp", "perRank": 0.1, "costs": [80, 130, 200, 300, 450] },
    { "name": "Dagger Belt", "effect": "daggers", "perRank": 1, "costs": [60, 110, 180] },
    { "name": "Bloodthirst", "effect": "healOnKill", "perRank": 5, "costs": [90, 160, 260] }
  ]
}
```
- An Upgrade has a `slot` (`equippedRelics` or `relics`, never `weapons`) or an `effect` from the Relic vocabulary, never both. Its max rank is `costs.length`.
- The parser refuses the following:
  - a cost that is not a whole number above 0, or costs that do not strictly rise;
  - a `slot` of `weapons`, or a `perRank` that is not a whole number on a `slot` or a count (`RELIC_COUNTS`);
  - a pace effect (`walkSpeed`, `windUp`), left out on purpose (they let a Fighter outrun a Warband, and change the AI's reads);
  - a good-below-1 effect whose last rank, `(1 − perRank)^ranks`, is at most 0;
  - a `tier` length other than `delver.tiers`, or a duplicate name.
- Loaded with the rest of Tuning Data, so it is in the Tuning Data hash and both peers must hold the same file.

**2. Earning XP** (`src/sim/delverRun.ts`):
- `RunState.xp: number`: the XP the party earned over the whole Run. One number, because every Player earns the same. Hashed and snapshotted with the Run, so a resync keeps it.
- Each Tick, beside `countStats`, each `Death` of a Fighter not on Team 0 (in `before`) whose `killerOf` is a Team 0 Fighter earns `xp.kill[rank] × xp.tier[tier]`:
  - **rank** is `Boss` for the Boss Soldier (the `boss` index `countStats` already takes), else its Warband's rank: `Elite` for an elite Warband and for the Boss Warband's other Soldiers, else `Plain`;
  - **tier** is the Floor's (`tierOf`).
- An enemy that dies to no party blow (`killerOf` −1) earns nothing.
- Event `XpGained { amount, total, at }` (render only: a floating "+25 XP" over the fallen, and the HUD number).

**3. Upgrades held** (`src/sim/inventory.ts`):
- `Inventory.upgrades?: readonly number[]`: the rank bought of each Upgrade, in `upgrades` file order. Absent while nothing is bought, so an Inventory with no Upgrades hashes exactly as today and no Delver golden moves.
- `xpSpent(tuning, inv)`: the sum of the costs of the ranks held. A Player's balance is `run.xp − xpSpent`, so spending needs no counter of its own.
- `slotSizes(tuning, inv)`: `dungeon.inventory` with the `slot` Upgrades' ranks added. `equipItem`, `addItem`, `takePickups` and the inventory screen read this instead of `dungeon.inventory`.
- `upgradeEffects(tuning, inv): RelicEffects`: each `effect` Upgrade at rank n:
  - a factor good above 1 → `1 + perRank × n`;
  - a factor good below 1 (`RELIC_GOOD_LOW`) → `(1 − perRank)` multiplied n times, by a loop (not `**`), so every peer gets the same bits;
  - a share or count → `perRank × n`.
- `inventoryMods` folds it last, after the Weapon's Rarity damage, so its fixed order is: equipped Relics, Weapon effects, Weapon Rarity damage, Upgrades. Rank 0 adds nothing, and a Fighter with no Upgrades folds bit-for-bit as now.

**4. Buying** (`src/sim/intent.ts`, `src/sim/delverRun.ts`):
- `Intent.buy?: number`: the index of the Upgrade to buy one rank of. It is sent only from the menu's Buy button (no key).
- Acted on in `stepDelver` after the Inventory's `equip` and `drop` and before the Consumables, in Fighter order. It is refused (and nothing changes) unless all of these hold:
  - the Run is Exploring;
  - the Fighter is a present Player's (`presentPlayers`) and `canChangeInventory`;
  - it stands within `delver.fireRadius` of one of the Floor's fires (`standsWithin`, as the fire's heal reads it);
  - the Upgrade's rank is below its max;
  - the balance covers the next rank's cost.
- An accepted buy raises the rank and goes through `holdInventory`, the one Mods seam, so max HP, daggers and slots follow at once. Vigour then adds the max HP gained to HP.
- Event `UpgradeBought { fighter, upgrade, rank, cost }`.
- A fire's buys are not limited per visit: a Player may buy, walk away, come back and buy again on the same Floor.

**5. Online** (`src/net/messages.ts`):
- `isIntent` accepts `buy` (a whole number); `isInventory` accepts `upgrades` (an array of whole numbers, each 0 or more); the Run snapshot carries `xp`.
- `PROTOCOL_VERSION` 43 → 44. `DELVER_VERSION` stays: no Floor, Warband or loot pick moves.

**6. Shown** (render only, ADR 0001):
- **The Upgrades tab** of the inventory screen (`src/play/inventoryView.ts`, `inventoryScreen.ts`):
  - a header with the Player's XP balance;
  - one row per Upgrade: icon, name, what one rank gives in words (the Relic effect words, `src/play/loot.ts`), rank `2 / 5`, what the next rank makes the total (e.g. "+20% → +30% damage"), and its cost;
  - a Buy button that sends `buy`, greyed with its reason when `stepDelver` would refuse it: "Rest at a fire to spend XP", "Not enough XP (need 160, have 90)", "Maxed", "Not while fighting, in the air or fallen";
  - the inventory tab's numbers count the Upgrades in, and its "Relics equipped 2 / 4" reads `slotSizes`.
- **The HUD**: the XP balance on the Floor line; "+N XP" floating over a fallen enemy; at a fire, a hint "I: spend XP" while the Player has enough XP for any Upgrade.
- **The results screen**: each Player's Build adds its Upgrades (icon and rank), and the XP earned and left unspent.
- **`CONTEXT.md`** gains **XP** and **Upgrade** (_Avoid_: level, perk, talent, skill; skill is already a Troop's).

## Stages
- [x] Stage 1: XP earned
- [x] Stage 2: Upgrades bought at a fire
- [x] Stage 3: the Upgrades tab, HUD and results
- [x] Stage 4: tuning XP and costs

### Stage 1: XP earned
- `data/upgrades.json` with `xp` (the `upgrades` list may be empty in this Stage), its parser and tests.
- `RunState.xp`, earned per kill by rank and tier as in How it works, 2; `XpGained`.
- The HUD shows the number, so a playtest can see it climb.
- **Done**:
  - unit tests: a Plain, Elite, Boss-escort and Boss Soldier kill on each tier; an AI ally's kill earns; a death to no party blow earns nothing; a Team 0 death earns nothing;
  - a Rollback test that `xp` rolls back and resyncs;
  - the existing Delver suites green.

### Result
- `data/upgrades.json` ships `xp` (`kill` Plain 10, Elite 25, Boss 150; `tier` [1, 2, 3]) and an empty `upgrades` list. `src/tuning/upgrades.ts` parses both, the Upgrades already by every rule of How it works, 1, so Stage 2 adds data and the Simulation only. Tuning Data without the file's key parses to no XP and no Upgrades (as the Consumables do), so a hand-built raw Tuning Data still loads. `xp.kill` values are whole numbers ≥ 0; a `tier` factor is any number above 0, so Stage 4 may pick 1.5.
- `killXp` (`src/sim/delverRun.ts`) is the rule of How it works, 2, pure and unit tested beside `countStats`; `stepDelver` sums it into `RunState.xp` (0 at the Run's start, carried across Floors) and pushes one `XpGained` per kill. A traitor's Fighter is ranked by the Warband its record says it left.
- The HUD's Floor line ends in "· N XP" (`delverScore`).
- The net validator accepts `xp` (a finite number ≥ 0) on a Run and refuses one missing; the Run is hashed whole, so `xp` is in every checksum. `PROTOCOL_VERSION` waits for Stage 2's bump (43 → 44): a Stage 1 peer refuses a resync from an older build, which the Tuning Data hash (the new file) already keeps apart.
- Tests: `src/sim/delverXp.test.ts` (the parser; Plain, Elite, Boss escort and Boss on each tier; an AI ally's kill; no party blow; a Team 0 death; a traitor; a Player striking down a promoted Soldier in a real Run, its `XpGained`, a snapshot round trip and a replay with the same hashes) and a resync case in `src/net/delverMessages.test.ts`. The fast suite is green.

### Stage 2: Upgrades bought at a fire
- The `upgrades` list, `Inventory.upgrades`, `xpSpent`, `slotSizes`, `upgradeEffects` folded in `inventoryMods`.
- `Intent.buy`, acted on in `stepDelver`; `UpgradeBought`.
- The net validators and `PROTOCOL_VERSION` 44.
- **Done**:
  - unit tests: each Upgrade's fold at ranks 0, 1 and max; Toughness never reaches 0; a Fighter with no Upgrades folds bit-for-bit as today;
  - buy tests: refused away from a fire, mid-Attack, in the air, fallen, maxed, short of XP, by an away Player, while Descending; accepted at a fire, twice in a row;
  - Vigour heals what it adds; Dagger Belt gives the dagger at once; Relic Slot lets a 4th Relic equip; Pack Slot lets a 7th item be taken;
  - a two-peer Rollback test of a buy;
  - the existing Delver goldens unchanged.

### Result
- `data/upgrades.json` lists the seven Upgrades of the Decisions table; the parser refuses every case of How it works, 1 (and an Upgrade with no ranks, and a `healOnClear` whose last rank passes 1).
- `src/sim/inventory.ts`: `Inventory.upgrades` (absent until the first buy), `upgradeRank`, `xpSpent`, `slotSizes` and `upgradeEffects`, folded last in `inventoryMods` only when `upgrades` is present. `useInventory`'s equip, `takePickups`, the Delver pilot's room check and the inventory screen read `slotSizes`. Two Upgrades of one effect would fold as one entry (multipliers multiply, additions add); none of the shipped ones share an effect.
- `src/sim/delverRun.ts`: `buyRefusal` says why a buy is refused (`phase`, `player`, `upgrade`, `busy`, `fire`, `maxed`, `xp`, checked in that order) so Stage 3's greyed reasons read the same rule the Simulation does; `buyUpgrade` raises the rank through `holdInventory` and then adds the max HP gained to HP. `stepDelver` acts on `Intent.buy` after the equips and drops and before the Consumables, in Fighter order, and pushes `UpgradeBought`. The buys come before the fires in the Tick, so a Vigour buy on the Tick a fire heals is healed by both, never past the new max HP.
- `src/net/messages.ts`: `buy` and `upgrades` validated; `PROTOCOL_VERSION` 44.
- Tests: `src/sim/delverXp.test.ts` (the parser, every fold at ranks 0, 1 and max, Toughness above 0, the bit-for-bit fold without Upgrades, every refusal through `stepMatch` and through `buyRefusal`, two buys in a row and a buy after walking away and back, Vigour's heal, Dagger Belt's dagger, a 4th Relic equipped, a 7th item taken, Upgrades kept on the next Floor, a snapshot replay), `src/net/delverUpgrades.test.ts` (two peers buying at a fire, a Rollback over a buy, in step with the offline replay, no resync) and the validator cases in `src/net/messages.test.ts`. The fast suite and `delverCoop.slow` are green; no golden moved.

### Stage 3: the Upgrades tab, HUD and results
- As in How it works, 6, and the `CONTEXT.md` entries.
- **Done**:
  - `inventoryView` tests of every greyed reason and the next-rank words;
  - a screenshot of the Upgrades tab at a fire and away from one, in this plan's folder (`docs/plans/delver-xp/`);
  - the HUD slot strip with 9 Relic slots fits at phone width.

### Result
- **The Upgrades tab** (`src/play/inventoryView.ts`, `inventoryScreen.ts`): the inventory screen has two tabs, Items and "Upgrades · N XP", and keeps the one shown while it closes and opens. `upgradesView` gives the balance (the Run's XP less `xpSpent`), and per Upgrade its icon, name, one rank in words ("+10% damage", "+1 Relic equipped", "+1 Relic slot"), its rank ("2 / 5"), the next rank's total ("+20% → +30% damage", "3 → 4 Relics equipped", "heal 5 → 10 HP on a kill"; maxed, the total) and its price. The words come from the Simulation's own folds (`upgradeEffects`, `slotSizes`, with only that Upgrade held) and the Relic words (`relicWords`); `arrowWords` says the words two totals share once. Toughness reads "-10% → -19% damage taken", as it multiplies.
- **The Buy buttons** are greyed by `buyRefusal` itself: `delverContextOf(match, tuning, me)` now carries the Run's XP and one `buyRefusal` per Upgrade for the local Fighter (the `DelverContext` gained `xp` and `buy`). The reasons in words: `fire` "Rest at a fire to spend XP", `xp` "Not enough XP (need 160, have 90)", `maxed` "Maxed", `busy` "Not while fighting, in the air or fallen", `phase` "Not while descending", `player` (a Player an AI Takeover holds) "Only a Player at the keys can buy", outside a Run "Only in a Run". A reason that greys every Buy alike (`fire`, `busy`, `phase`, `player`) is said once on the tab's status line; a short balance or a max stays on its row. The tab opens and reads anywhere.
- **Sending `buy`**: a Buy calls `LocalController.buyClick(k)`, which sends `Intent.buy` on one Tick (as a click's `equip`). `buy` joined the Rollback session's `PRESS_FIELDS` (`src/net/session.ts`), which Stage 2 had missed: a growing Input Delay could otherwise have repeated a buy.
- **The HUD** (`src/play/hud.ts`): the Floor line ends in the local Player's balance (`xpBalance`; none for a Fighter with no inventory). Under it, "I: spend XP" shows while the Player is present, the Run Exploring, it stands at a fire (`fireAt`) and its balance covers the next rank of an Upgrade not maxed (`canSpendXp`). Each `XpGained` floats a green "+N XP" 1.6 m over where the fallen lay (`xpNumbersFor`, `DamageNumbers`), shown even with Damage Numbers off.
- **The HUD slot strip**: the HUD has none (as Loot Rarity found, `docs/plans/loot-rarity.md`); a Fighter's slots are drawn by the inventory screen's grids, which size by `slotSizes`, so Pack Slot's ranks add slots 7 to 9 there. With 9 Relic slots the screen fits at phone width (390 px portrait: no horizontal overflow of the page or the panel; 844 × 390 landscape: the denser three-column panel, scrolling). The number keys still reach Relic slots 1 to 6 only (`EQUIP_KEYS`, tested); slots 7 to 9 are clicked, and X drops the one clicked.
- **The results screen** (`src/play/runBuilds.ts`, `hud.ts`): with Tuning Data, `runBuilds` adds each Player's Upgrades held (name, rank of max, in file order) and the XP earned and left unspent; the Build draws them under the Relics, each with its icon, then "1234 XP earned · 56 unspent".
- **Icons**: `upgradeIcon(name)` (`src/play/icons.ts`) draws each Upgrade its own (a ring, a satchel, a fist, a kite shield, a heart with a plus, a dagger belt, a blood drop), none a Relic's; an unknown name gets a generic arrow. No Tuning Data field was added, so the Tuning Data hash did not move.
- **`CONTEXT.md`**: **XP** and **Upgrade**, and the **Build** entry names its Upgrades and XP.
- **Dev harness**: `?dev=1&xp=N&atFire=1` (`devRunXp`, `withRunStart` in `src/play/driver.ts`) starts a solo Run with N XP and the player by the start Floor's first fire (with `delverStart` on an even Floor), offline only, as `immortal` does: the Simulation's rules and the Tuning are untouched.
- **Tests**: `src/play/inventoryView.test.ts` (each Upgrade's one-rank words, the next-rank words of every Upgrade, prices and a maxed row, the balance, every greyed reason in words, the shared reason on the status line, the redraw key, `arrowWords`; and on a real Floor that each Buy is greyed exactly as `buyRefusal` says and an offered one is bought by `stepMatch`), `hud.test.ts` (`xpBalance`, `canSpendXp`), `damageNumbers.test.ts` (`xpNumbersFor`), `runBuilds.test.ts`, `inventoryKeys.test.ts` (a Buy sends `buy` on one Tick; no key reaches past the sixth Relic slot, a click does), `icons.test.ts`, `devMode.test.ts` and `driver.test.ts`.
- **In the game** (`npm run dev`, a headless browser, `?dev=1&delver=1&delverStart=2&xp=1500&atFire=1&immortal=1&relics=…`, solo Gauntlet; screenshots in `docs/plans/delver-xp/`, all looked at): at the fire the Floor line reads "· 1500 XP" with "I: spend XP" under it (`hud-at-fire.png`); the tab offers every Buy (`upgrades-at-fire.png`); three Pack Slots and two Strengths bought through the buttons left "800 XP" on the tab and the Floor line, Pack Slot "3 / 3" Maxed and 9 Relic slots on the Items tab (`upgrades-bought.png`, `items-9-slots.png`; a goblin of the fire's Warband reached the Fighter meanwhile, so the status line there reads "Not while fighting, in the air or fallen"). Away from a fire (`upgrades-away.png`) the tab reads the balance, rows and prices, the status line says "Rest at a fire to spend XP" and every Buy is greyed. At phone width, with three Pack Slots bought: `phone-items-9-slots.png` (390 × 844, the panel scrolled to its end: the ninth slot, no horizontal overflow of the page or the panel), `phone-upgrades.png` (Pack Slot Maxed) and `landscape-items-9-slots.png` (844 × 390, three columns). The Floor line with its XP ran off a 390 px screen (since Stage 1 added the XP), so below 640 px it now wraps (`phone-hud.png`).

### Stage 4: tuning XP and costs
- Count the kills a fighting all-AI party makes per Floor (the all-AI party of Stage 8a), and set `xp.kill` and `xp.tier` so that by Floor 8's fire:
  - a party that fights what it meets has bought about 12 to 15 ranks;
  - a party that mostly sneaks has about half that.
- The numbers here are starting values, so this Stage changes data only.
- **Done**: the counts and the chosen numbers written in its Result.

### Result
- **How it was counted**: a throwaway slow test (not kept: this Stage changes data only) played full 9-Floor Runs offline on the shipped Tuning, five Run seeds (`gen:greybox:` 4242, 101, 777, 31337, 2026, the Warband soak's), Match seed 7. The party: a Player's Fighter on the Delver pilot (Hard) and two Expert Ally AIs. Offline this stands in for Stage 8a's all-AI party (two Expert allies), which a Match fields only beside a traitor; the pilot fights every promoted enemy near and walks through Warbands, so it is the party that "fights what it meets". It counted each `XpGained` by Floor, rank and tier, and read the Run's XP when the pilot first stood at each fire (`fireAt`).
- **The party had to be immortal** (`withImmortalParty`, after each step). Mortal, the same party fell on Floor 4 to 6 on every seed (tier 2's Warbands, with no Upgrades bought, no Consumables used and no Relics chosen), which is a balance question for the Run, not this Stage's. Immortal, every seed won in 31 to 41 minutes.
- **Kills a Floor** (Plain / Elite / Boss, immortal, the five seeds):

  | Floor (tier) | 1 (1) | 2 (1) | 3 (1, Boss) | 4 (2) | 5 (2) | 6 (2, Boss) | 7 (3) | 8 (3) | 9 (3, Boss) |
  |---|---|---|---|---|---|---|---|---|---|
  | Plain | 5–11 | 2–6 | 0–6 | 0–15 | 2–12 | 8–15 | 6–19 | 0–10 | 6–16 |
  | Elite | 0–3 | 0–3 | 2 | 0–3 | 0–2 | 2 | 0–3 | 0–3 | 3 |
  | Boss | 0 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 1 |

  About 9 to 14 kills on a tier-1 Floor, 12 to 18 on tiers 2 and 3 (out of 9 to 38 Soldiers). Each Boss Floor's Boss Warband (the Boss and two Elite escorts) is always wiped: its Stairs are gated.
- **The starting numbers** (Boss 150) gave the fighting party 1605 to 2710 XP at Floor 8's fire (median 1915): 13 to 17 ranks, bought cheapest first. But the two Boss Warbands a sneaking party cannot avoid (Floors 3 and 6, `(150 + 2 × 25) × tier` = 200 + 400) were already 600 XP, 7 ranks: with any other kill, a sneaking party passed half.
- **Chosen**: `xp.kill` Plain 10, Elite 25, **Boss 100**; `xp.tier` [1, 2, 3]; every Upgrade's costs as in the Decisions table. On the five seeds, the XP at each fire (re-run on the new numbers):

  | Seed | Floor 2 | Floor 4 | Floor 6 | Floor 8 | ranks by Floor 8's fire | Run total |
  |---|---|---|---|---|---|---|
  | 4242 | 125 | 485 | 925 | 1890 | 14 | 2865 |
  | 101 | 195 | 420 | 920 | 1750 | 14 | 2980 |
  | 777 | 205 | 415 | 615 | 1455 | 12 | 2655 |
  | 31337 | 90 | 355 | 795 | 1765 | 14 | 2590 |
  | 2026 | 60 | 675 | 1005 | 2560 | 17 | 3265 |

  - **A fighting party**: 12 to 17 ranks, median 14, in the 12 to 15 asked for. The ranks are counted cheapest first (25 ranks sorted by cost: 60, 80, 80, 90, 100, 100, 110, 130, … so 14 ranks cost 1750), the most XP can buy; a Player saving for Strength or a Relic Slot buys a rank or two fewer.
  - **A sneaking party**: the Boss Warbands of Floors 3 and 6 now give `(100 + 2 × 25) × tier` = 150 + 300 = 450 XP, 5 ranks. A party that also fights a fifth of what the fighting party does (about 260 XP more, median) has about 710: 7 ranks, half of 14. There is no sneaking pilot, so this is reckoned from the counts, not played.
  - The tier factors stay [1, 2, 3]: tier 3's Floors 7 and 8 earn about half of what is spent at Floor 8's fire, so the last fire is the big shop, and Floor 9's XP (about 700 to 1000) is never spent (the results screen's "unspent").
- **Tests**: `src/sim/delverXp.test.ts` pinned the shipped `xp` (Boss 100 now); its rank-and-tier case reads the shipped kill values and tier factors instead of repeating them. The fast suite is green (3859 passed), and typecheck. No golden moved.

### Later Upgrades: Fury and Special Power (2026-12-30)
Asked for by the user, once Rage and the Specials were in:

| Upgrade | Per rank | Max ranks | Cost per rank (XP) |
|---|---|---|---|
| Fury | +15% Rage gained (`rageGain`) | 4 | 100, 160, 250, 380 |
| Special Power | +15% Special damage and duration (`specialPower`) | 3 | 120, 200, 320 |

- `specialPower` is a new sparse Mod. It multiplies what `specialShare` and `effectSeconds` give (`src/sim/special.ts`): the damage of a Whirlwind, a wave, a cast and a hold's
  throw, and the seconds of Flurry, Life Link, Aegis and Hellfire. It does nothing for the Primed Blade, which has neither.
- An AI ally may be bought Special Power, but not Fury: it has no Rage (`buyRefusal`: `rage`).
- Every rank together now costs 7180 XP against the about 6600 a solo Run earns, so a Player can no longer buy them all.
- Protocol 105. The numbers are first guesses, still to be judged in a playtest.

## Later
- **Bonus XP for an Unaware kill** (a promoted Soldier of a Warband that has not spotted the party), so Stealth and killing reward each other.
- **Stealth Upgrades** (e.g. Warbands spot you later): new effects, not in the Relic vocabulary.
- **Choosing one of three Upgrades on a pickup or a Boss**, like the Treasure pedestals.
