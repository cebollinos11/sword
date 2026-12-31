# Delver Troops: Prefabs and Variants

> Status: done (2026-11-17); a new roster on 2026-12-27 ("The roster by rarity"). Agreed with the user the same day. The Delver gets its own roster, so Battles keep their four Troops. Each Floor fields a few of the roster's kinds, so the impostor bake stays small. Builds on the Delver (`docs/plans/delver.md`, Stages 3 and 4: Warbands, elites, Bosses) and the Big Battle's impostors (`docs/plans/big-battle.md`, Stage 2).

## Context
A Delver Floor used the Battles' Troops (Levy, Halberdier, Swordsman, Brute). Each tier's Boss and its elites were added on top. That is fine for a Battle, but a dungeon should be more varied, both in how the enemies fight and in how they look.

Looks cost. Every Body and Weapon pair is baked into an impostor atlas when the Crowd is first drawn:
- **Renders:** 36 frames from 5 directions, so 180 renders into two textures of 1792 × 1664 with mipmaps.
- **Memory:** about 30 MB of GPU memory per atlas.
- **Time:** about 0.8 s per look under software GL.

A Run baked 10 atlases at its start. Four of them were Team 0 looks (templar and wraith) that no Delver Soldier wears, because every Delver Soldier is on Team 1. Adding kinds the same way would make the load grow with the roster.

## Decisions (the user's answers, 2026-11-17)
- **Only what exists now**: the Weapons, Bodies, AI difficulties, Styles, Size and Relics. No new behaviours and no new art.
- **A Prefab is one Body and one Weapon**, so one atlas. A Prefab has **Variants**, which change everything that is not drawn: HP, AI difficulty, Style, Relics, Mods and the Crowd stats.
- **Size is set per Troop.** A Prefab or a Variant names its Size as `size: [height, thick]` (a Variant's over its Prefab's; absent: the standard body, `[1, 1]`). Every Soldier of it is that size whatever its HP. The Goblins and the Hamster are 0.7, the Ork and Crusader 0.9, the Uruk and Tin Man 1.1, the Bosses 1.2. (It once followed the Soldier's final HP, `delver.sizeHp`; that is gone.)
- **Tint follows skill** (replaced 2026-12-30 by a tint per Troop, see "A tint per Troop") (the AI difficulty): grey for Beginner, red for Skilled, black for Expert (`delver.skillTints`). It is worn on the team-coloured part, by the impostor and by the promoted full model alike.
- **Mixed pool, a few per Floor.** Each Floor fields `delver.prefabsPerFloor` (8) Prefabs, all different, picked from the Run seed and the Floor. A Prefab may come back on the next Floor. A Boss Floor's Boss's Prefab comes on top.
- **Low Floors are weaker** (2026-11-17, after review): `delver.tierHp` is `[0.6, 1, 1.5]`, so tier 1's Soldiers have 60% of their Variant's HP. A Prefab may name a `minTier` (default 1): it is fielded in template rows only from that tier on. Bruiser and Uruk, the heaviest, have `minTier` 2. A Prefab's Boss Variant is its tier's Boss whatever its `minTier` (the Warden, tier 1's Boss, is an uruk with a Flail).
- **Troop Rarity and `maxTier`** (2026-11-27): a Prefab may name a `maxTier` (default `tiers`): it is fielded in template rows only up to that tier, so weak enemies leave the deep Floors. A Prefab has a Troop Rarity (`rarity`: `common`, `uncommon` or `rare`; default common). A template row may name one (`{ skill, count, rarity }`): its Soldiers are then of the Floor's Prefabs of that rarity, else of the nearest rarity the Floor drew (a step away, the commoner first: a rare row with no rare Prefab takes uncommon, then common), so a row is always filled (`rarityPrefabs`). A row naming none takes any of the Floor's Prefabs, as before. The parser refuses a row of a rarity its tier fields no Prefab of. A Floor's draw follows `delver.rarityMix` (3 common, 3 uncommon, 2 rare of the 8): each rarity's count is taken first from that rarity's Prefabs in the seeded order, and the slots left (a rarity its tier fields too few of) from the rest (`floorPrefabs`). The templates are tagged by role (the user's answers, 2026-11-27): a template's rank and file common, its leader (its highest-skill row, when it has more than one) uncommon, an elite's leader rare and its rank and file common, and a Boss's guard uncommon. Since tier 1's only common Prefab is the Goblin and tier 3's the Ork, their rank and file are mostly Goblins and Orks (the user agreed). The Goblin, Ranger, Tin Man and Ork join the roster (below). (2026-12-03) The Goblin Halberdier joins too: the Goblin with a Halberd (common, `maxTier` 2), so tier 1 fields two common Prefabs; the mix becomes 3 common, 3 uncommon, 2 rare of 8.
- **Templates name skills.** A Warband template row is `{ skill, count }`, not a Troop. Each Soldier is a Variant of that skill of one of the Floor's Prefabs.
- **Chromebooks matter, phones do not.**
- **`delver.troops` is the Delver's own list.** The Bosses and the elites are in it too: a Boss is a Variant flagged `boss` that its tier names, and an elite is an ordinary Variant wearing the elite template's Relics too.
- **The starting roster is written by Claude**, with every Body and every Weapon used at least once.

## The roster by rarity (data/delver.json, 2026-12-27)
Agreed with the user, who asked for a new roster now that there are more Bodies, Throwables and a Special for every Weapon. It replaces the first roster (below, kept for its history).

- **Troop Rarity decides everything.** A Prefab has one Variant, of its rarity's skill, so a template row names only a rarity and a count (`{ "count": 2, "rarity": "common" }`; a `skill` is still taken).
  - **Common** (7): Beginner, dies in seconds, never throws (NoThrow), and hardly ever uses its Weapon's Special (the Dabbler Quirk).
  - **Uncommon** (12): Skilled, an even fight, with its Weapon's own Special.
  - **Rare** (17; the Slickman and the Pugilist since 2026-12-31): Expert, one hand-picked Weapon that fits its Body, with a Special that is **not** its Weapon's own. The Pugilist, unarmed, keeps the bare hands' Suplex: an unarmed Prefab can name no other.
- **The same enemy with other Weapons** is another Prefab (one Body and one Weapon per atlas): three Goblins, two Old Bones, two of the mercenary, two Orks.
- **Height and thickness** tell them apart from afar: Goblins 0.7, the Snowman 1.25 × 1.4, the Bosses 1.3 to 1.4.
- **Warbands stay random by rarity.** Rares lead only elites in tier 1, some Warbands in tier 2 and most in tier 3. A template's first row, which a bigger party adds to, is never the rare one. `rarityMix` is 2 common, 3 uncommon, 3 rare.
- **Each theme has its own Troops** (2026-12-29): see "Themed Troops" below.
- **A freed Prisoner is always a rare** (`prisonerTroop`).

### Themed Troops (2026-12-29)
The user asked for Troops that go with the Floors' themes, sure to be met on each Floor. A Prefab may name a `theme` (`castle`, `palace`, `frostkeep`; `delver.floor.themes` gives each tier's):

| Theme | Common | Uncommon |
|---|---|---|
| Castle (Floors 1 to 3) | Old Bones or Old Bones Guard | Crusader or Flagellant (the templars) |
| Palace (4 to 6) | Sultan's Guard | Palace Dancer |
| Frozen keep (7 to 9) | Keep Warden | Gaoler |

- **Only at home.** A themed Prefab is fielded in template rows only on a Floor of its theme. It goes by the theme, not the tier: give a tier another theme and its Troops follow. A Tuning with no themes treats it as any other.
- **Always drawn.** Such a Floor fields one themed Prefab of each Troop Rarity its theme has, picked by the seed where it has several (the castle's pairs), and not the other. It is one of the `rarityMix`'s count, so a Floor still has 8 Prefabs (`themedPrefabs`, `floorPrefabs`).
- **At least one Soldier of each.** Being drawn does not put one on the Floor, above all on tier 1's short Floors. Where the picks gave a themed Prefab no Soldier, one Soldier is swapped for it (`themedSwaps`): of a row of the nearest rarity, a rare last, never the only one of the other themed Prefab. A bigger party's extras do not count, so the party's size moves no swap.
- **Equal odds beyond that**: about half of a Floor's commons and a third of its uncommons are themed.
- `PROTOCOL_VERSION` 104. No Floor plan moved.

### A Wind-up per Troop (2026-12-31)
Players found Blocks too hard to make in time: most Attacks leave 330 to 500 ms from the first Tick of the Wind-up. The user asked for longer Wind-ups on the easier Troops only.

- **`windUp`** on a Prefab, and on a Variant to replace it: how many times as long its Attack Wind-ups last (absent: 1). It becomes the Troop's `windUp` Mod, so it multiplies with its Weapon's Tempo and its Quirks (Slow 1.35, Quick 0.85). Release and Recovery are unchanged. A Variant's own `mods` do not drop it.
- **Commons 1.5, uncommons 1.25**, rares and Bosses none. With their Quirks: Sultan's Guard 2.03, Ork Smasher and Gaoler 1.69, Palace Dancer 1.06.
- **Not the Pugilist**: a Punch's Wind-up is its own, no Mod stretches it and no Block stops it. The parser refuses `windUp` on an unarmed Prefab.
- Only a promoted Fighter winds up; the Crowd's blows are as they were.

### A tint per Troop (2026-12-30)
The user asked for it: a Prefab now has one skill, so a tint by skill said little. Each Troop has a colour of its own, to be known and remembered by.

- **`tint`** (`"#rrggbb"`) on a Prefab, and on a Variant to replace it (the Wraith Lord and the Grand Duelist: a Boss does not look like its rare). It replaces `delver.skillTints`. Absent: Team 1's colour. An elite wears its Troop's.
- **All different** (a test holds it). Troops sharing a Body (the Goblins, the Orks, the templars, Old Bones, the mercenary) are far apart in hue, since only the tint and the Weapon tell them apart. None is the party's yellow.
- Render-only: no plan, pick or fight changes.

| Troop | Tint | |
|---|---|---|
| Goblin | red | `#c23b22` |
| Goblin Halberdier | blue | `#2f6fd0` |
| Goblin Knifer | purple | `#8a3fc0` |
| Old Bones | brown | `#8a5a34` |
| Old Bones Guard | teal | `#2f8f88` |
| Sultan's Guard | turquoise | `#12a89a` |
| Keep Warden | ice blue | `#7fc4e8` |
| Sellsword | olive | `#6f8f2a` |
| Mercenary | wine | `#8a2350` |
| Ork Smasher | blood red | `#a01818` |
| Ork | violet | `#5f3a8c` |
| Crusader | white | `#f0ece0` |
| Flagellant | dark crimson | `#7d1420` |
| Acolyte | saffron | `#d0661a` |
| Cutthroat | venom green | `#8ad01f` |
| Halberdier | royal blue | `#2558c8` |
| Ranger | forest green | `#2c7a3c` |
| Pugilist | bright red | `#e02a30` |
| Palace Dancer | magenta | `#e8489c` |
| Gaoler | iron grey | `#33373f` |
| Cinder | ember orange | `#ff5a1a` |
| Jester | bright violet | `#a838e0` |
| Pirate Queen | deep sea teal | `#146a78` |
| Snowman | scarf red | `#d62828` |
| Croc | swamp gold | `#a89a30` |
| Tin Man | copper | `#c8824a` |
| Hamster | black | `#141418` |
| Vampiress | dark red | `#980018` |
| Wizard | grey | `#8e9096` |
| Fortune Teller | cyan | `#10b0b0` |
| Wraith | ghostly mint | `#88e8c0` |
| Wraith Lord (Boss) | crimson | `#c01030` |
| Prince | royal purple | `#6a30b8` |
| Duelist | black | `#24262c` |
| Grand Duelist (Boss) | ivory | `#f4f0e6` |
| Librarian | leather brown | `#7a5230` |
| Slickman | near-black satin | `#2b2d36` |
| Dancing Swords | lavender | `#c8a0ff` |
| Warden (Boss) | black | `#1c1c1c` |

### Common
| Troop | Body, height × thickness | Weapon + Special | Style + Quirks | Throws | HP | Damage | Relics, tiers |
|---|---|---|---|---|---|---|---|
| Goblin | goblin 0.7 × 0.7 | Arming Sword | Tricky + Dumb | no | 25 | ×0.5 |  |
| Goblin Halberdier | goblin 0.7 × 0.7 | Halberd | Tricky + Dumb | no | 25 | ×0.45 |  |
| Goblin Knifer | goblin 0.7 × 0.7 | Dagger | Tricky + Dumb | no | 22 | ×0.45 |  |
| Old Bones | bones 1 × 0.8 | Arming Sword | Aggressive + Dumb | no | 30 | ×0.5 | only the castle |
| Old Bones Guard | bones 1 × 0.8 | Sword and Shield | Defensive | no (its hands are full) | 30 | ×0.5 | only the castle |
| Sultan's Guard | guard 1.15 × 1.15 | Halberd | Defensive + Slow | no | 38 | ×0.5 | only the palace |
| Keep Warden | warden 1 × 1 | Quarterstaff | Defensive | no | 35 | ×0.5 | only the frozen keep |

### Uncommon
| Troop | Body, height × thickness | Weapon + Special | Style + Quirks | Throws | HP | Damage | Relics, tiers |
|---|---|---|---|---|---|---|---|
| Sellsword | female 1 × 1 | Arming Sword | Balanced | Throwing Daggers | 50 | ×0.5 |  |
| Mercenary | female 1 × 1 | Longsword | Balanced | Throwing Daggers | 50 | ×0.5 |  |
| Ork Smasher | uruk 1.05 × 1.15 | Sledge Hammer | Reckless + Slow | no | 75 | ×0.53 |  |
| Ork | uruk 1.05 × 1.15 | Halberd | Aggressive | no | 70 | ×0.46 |  |
| Crusader | templar 1 × 1.1 | Sword and Shield | Defensive + Armored | no (its hands are full) | 60 | ×0.5 | only the castle |
| Flagellant | templar 1 × 0.9 | Flail | Aggressive | no | 60 | ×0.47 | only the castle |
| Acolyte | monk 0.95 × 1 | Quarterstaff | Defensive + Hopper | no | 55 | ×0.5 |  |
| Cutthroat | snake 1 × 0.85 | Dagger | Skirmisher | Fuma Shuriken | 42 | ×0.45 | Throwable Bandolier |
| Halberdier | asturian 1.1 × 1.1 | Halberd | Balanced | Throwing Spear | 60 | ×0.46 | Throwable Bandolier |
| Ranger | ranger 1.05 × 0.9 | Twin Swords | Skirmisher + Watchful | no (its hands are full) | 50 | ×0.5 |  |
| Palace Dancer | dancer 1 × 0.9 | Twin Swords | Showoff + Quick | no (its hands are full) | 42 | ×0.4 | only the palace |
| Gaoler | gaoler 1.15 × 1.2 | Sledge Hammer | Aggressive + Slow, Armored | no | 75 | ×0.53 | only the frozen keep |

### Rare
| Troop | Body, height × thickness | Weapon + Special | Style + Quirks | Throws | HP | Damage | Relics, tiers |
|---|---|---|---|---|---|---|---|
| Pugilist | brawler 1.1 × 1.15 | none (unarmed) + Suplex | Aggressive + Armored | no | 90 | ×0.6 | Steel Boots |
| Cinder | cinder 1.15 × 1.1 | Sledge Hammer + **Hellfire** | Reckless + Armored | no | 95 | ×0.65 |  from tier 2 |
| Jester | jester 0.85 × 0.8 | Dagger + **Royal Flush** | Tricky + Quick, Hopper | Throwing Daggers | 60 | ×0.55 |  |
| Pirate Queen | pirate 1 × 1 | Arming Sword + **Hook and Fling** | Aggressive | Grappling Hook | 80 | ×0.6 |  |
| Snowman | snowman 1.25 × 1.4 | Sledge Hammer + **Royal Flush** | Reckless + Slow, Armored | no | 130 | ×0.95 |  from tier 2 |
| Croc | croc 1.2 × 1.2 | Halberd + **Whirlwind** | Aggressive + Armored | no | 120 | ×0.85 |  from tier 2 |
| Tin Man | tinman 1.2 × 1.3 | Halberd + **Earthshaker** | Defensive + Slow, Armored | no | 130 | ×1.2 |  from tier 2 |
| Hamster | hamster 0.7 × 0.8 | Longsword + **Flurry** | Showoff + Quick, Hopper, Thrower | Fuma Shuriken | 50 | ×0.4 |  |
| Vampiress | vampiress 1.05 × 0.9 | Longsword + **Life Link** | Aggressive | no | 80 | ×0.7 |  |
| Wizard | wizard 1.15 × 0.85 | Quarterstaff + **Crescent Wave** | Skirmisher + Watchful | Throwing Daggers | 80 | ×0.8 | Throwable Bandolier |
| Fortune Teller | seer 0.85 × 1 | Dagger + **Primed Blade** | Counter + Watchful | Explosive Ace | 70 | ×0.5 |  |
| Wraith | wraith 1.15 × 0.85 | Flail + **Hook and Fling** | Pack Hunter | no | 90 | ×0.7 |  |
| Prince | prince 0.95 × 0.9 | Arming Sword + **Aegis** | Defensive | Throwing Daggers | 75 | ×0.6 |  |
| Duelist | duelist 1 × 0.95 | Longsword + **Primed Blade** | Counter | Explosive Ace | 75 | ×0.6 |  |
| Librarian | librarian 1 × 0.9 | Quarterstaff + **Earthshaker** | Chambermaster | no | 85 | ×0.7 |  |
| Slickman | slickman 1.05 × 0.95 | Quarterstaff + **Aegis** | Balanced + Quick | no | 80 | ×0.85 |  |
| Dancing Swords | invisible 1 × 1 | Twin Swords + **Whirlwind** | Showoff + Watchful | no (its hands are full) | 80 | ×0.75 |  |

### Bosses (tiers 1, 2, 3)
| Troop | Body, height × thickness | Weapon + Special | Style + Quirks | Throws | HP | Damage | Relics, tiers |
|---|---|---|---|---|---|---|---|
| Wraith Lord | wraith 1.4 × 1.25 | Flail + **Life Link** | Aggressive + Juggernaut, Watchful | Grappling Hook | 300 | ×0.93 | Heavy Gauntlet |
| Grand Duelist | duelist 1.3 × 1.2 | Longsword + **Flurry** | Counter + Juggernaut, Watchful | Explosive Ace | 250 | ×0.45 |  |
| Warden | uruk 1.3 × 1.35 | Flail + **Earthshaker** | Aggressive + Juggernaut, Watchful | Throwing Spear | 250 | ×0.93 | Throwable Bandolier |

### What was added for it
- **Eager** (Quirk, every rare and Boss): its Special is ready at once. An AI's first Special waits `startRest` of its rest (0.5; a Quirk may set it), so a rare could die before it showed what it does.
- **Quick** (Quirk; the Hamster, the Jester and the Slickman): walks ×1.25, Wind-ups ×0.85.
- **Thrower** (Quirk; the Hamster): throws at an enemy standing its ground too. Only a Skirmisher did so with a Fuma, so the Hamster never threw its own.
- **Dabbler** (Quirk, every common): a `specialRate` of 0.004, where a Beginner has none.
- **Dry Bodies**: the Tin Man, the Snowman and the Dancing Swords no longer bleed.
- **Its own Weapon** (`dungeon.loot.ownWeapon`, percent by rank: Fight 25, Elite 50, Boss 100): the first item a Warband drops is, that often, the Weapon one of its rare Soldiers fought with, with its Special, at the drop's own Grade (`ownWeaponAt`). A Boss's Warband drops the Boss's. It takes the place of an item, so there are no more drops than before.

The Ranger's Twin Swords leave it no hand to throw with (`canThrow`), so its Throwable Bandolier was left out.

### The balance check
`src/controllers/delverTroops.measure.test.ts` fights every Troop (tier 2 HP) against an AI with 100 HP and an Arming Sword, 12 Duels each, once an Expert and once a Skilled one. It is a stand-in for a Player: it says who is out of line, not how hard a Floor is. HP and damage were tuned with it:
- Commons win none, and last 4 to 16 s.
- Uncommons win none against the Expert, and 0 to 5 of 12 against the Skilled one.
- Rares win 0 to 6 of 12 against the Expert, and 6 to 12 against the Skilled one.
- The Bosses win most Duels against the Expert: the Warden is the easiest, and the Grand Duelist wins all 12.

Still to playtest: whole Floors with a party, and how the rares' Specials read on screen.

## The first roster (replaced 2026-12-27)
Fifteen Prefabs (eleven at first; the Goblin, Ranger, Tin Man and Ork since 2026-11-27), one per Body but the croc, and the uruk twice (Uruk and Ork). Each has a Beginner, a Skilled and an Expert Variant.

| Prefab | Body | Weapon | Style | HP (B/S/E) | Notes |
|---|---|---|---|---|---|
| Sellsword | female | Arming Sword | Balanced | 40/50/60 | |
| Bruiser | brawler | Sledge Hammer | Reckless | 60/75/90 | damage ×0.6; Beginner is Dumb |
| Cutthroat | snake | Dagger | Skirmisher | 30/36/42 | damage ×0.45; Expert has Honed Daggers |
| Acolyte | monk | Quarterstaff | Defensive | 45/55/65 | Expert has Buckler Rim |
| Fencer | duelist | Longsword | Counter | 40/50/60 | **Duelist** (Boss, 250 HP, Expert) |
| Halberdier | asturian | Halberd | Balanced | 50/60/70 | engage reach 2.2 |
| Flagellant | templar | Flail | Aggressive | 50/60/70 | Expert has Berserker Mask |
| Lorekeeper | librarian | Quarterstaff | Chambermaster | 35/45/55 | |
| Squire | prince | Arming Sword | Defensive | 45/55/65 | Skilled and Expert are Hoppers; Expert has Iron Plate |
| Revenant | wraith | Longsword | Pack Hunter | 45/55/70 | **Wraith Lord** (Boss, 300 HP, Expert Aggressive, Heavy Gauntlet) |
| Uruk | uruk | Sledge Hammer | Reckless | 80/95/110 | damage ×0.6; Slow |
| Warden | uruk | Flail | Aggressive | Boss only | **Warden** (tier 1 Boss, 250 HP, Skilled, not Slow) |
| Goblin | goblin | Arming Sword | Tricky | 25/32/38 | Beginner is Dumb; `maxTier` 2 |
| Ork | uruk | Arming Sword | Aggressive | 55/70/85 | Beginner is Dumb; `minTier` 2 |
| Ranger | ranger | Longsword | Skirmisher | 40/50/60 | Expert has Honed Daggers |
| Tin Man | tinman | Halberd | Defensive | 70/85/100 | Slow; engage reach 2.2; Expert has Iron Plate; `minTier` 2 |
| Pugilist | brawler | none (`unarmed`) | Aggressive | 55/70/85 | rare (2026-12-23); damage ×1.5; NoThrow |

Troop Rarity (2026-11-27): common are Goblin and Ork; uncommon are Sellsword, Bruiser, Cutthroat, Acolyte, Fencer, Halberdier, Flagellant, Lorekeeper, Squire and Ranger; rare are Revenant, Uruk and Tin Man.

The Styles and Quirks (Dumb, Slow, Hopper) are the roster pass of docs/plans/enemy-behaviours.md (Stage 6, 2026-11-26); the Bosses keep their own Style and no Quirks.

**Unarmed Prefabs** (2026-12-23): a Prefab with `unarmed: true` names no Weapon. Its look is its Body with empty hands, so the Pugilist and the Bruiser may share the brawler. Its Soldiers are Weaponless (`FighterState.noWeapon`): always Sheathed, they run, Punch and Kick, never Block, and nothing they do can be Blocked. `weapon` is then the roster's first, which only names the Motions they play. Their AI is `src/controllers/ai/unarmed.ts`. The Pugilist's Punch does 4 (`punch.damage` 10 × its damage Mod 0.4; lowered from 0.65 on 2026-12-28, as it dealt far more than any other uncommon), before the Hit Zone multiplier.

Every Weapon is used: Arming Sword, Dagger, Flail, Halberd, Longsword, Quarterstaff and Sledge Hammer. A Variant's Mods default to its Prefab's, and then to the generic soldier's half damage (`battle.soldier.mods`). The Bosses wear none, as before. The old templates were mapped to skills: Levy to Beginner, Halberdier to Skilled, Swordsman and Brute to Expert.

## How it works
- **Tuning** (`src/tuning/delver.ts`):
  - `delver.troops` holds the Prefabs and their Variants. An unnamed Variant is called "<Prefab> (<skill>)".
  - New keys: `prefabsPerFloor` and `skillTints`, and a Prefab's or Variant's `size`.
  - A template row is `{ skill, count }`, and a tier's `boss` is `{ troop: <Boss Variant name>, guard }`.
  - The parser refuses two Prefabs of one look, and a Prefab that fills rows but lacks a Variant of a skill some row names. So every row can be filled whichever Prefabs a Floor draws.
- **Floor Troops** (`src/sim/delver/troops.ts`):
  - `floorTroops(delver)` lists every Variant, Prefab by Prefab. Then, for each distinct elite Relic set, it lists every non-Boss Variant again wearing that set too.
  - The list replaces `battle.troops` in a Floor's Battle Tuning, as before. A Troop carries its `prefab` and `tint`.
  - `MAX_FLOOR_TROOPS` is now 256 (the bundled data needed 102 at first: 36 Variants, and 33 non-Boss Variants for each of 2 elite Relic sets; 138 with the 2026-11-27 Prefabs).
  - `floorPrefabs` and `floorLooks` say which Prefabs a Floor fields and draws, and `troopSize` gives a Soldier's Size (its Troop's).
- **Deploying** (`src/sim/delver/warbands.ts`):
  - Each Soldier's Prefab and Variant are picked by its Warband and place (`runPick` slot `q × 256 + p`), so an elite Warband of another size never moves the next Warband's picks.
  - Each Soldier's HP is its Variant's, times its template's and tier's scales, times its Relics' `maxHp` share. A Boss's HP is its Variant's own, with its Relics.
  - Its look is always 0.
- **Drawing** (`src/play/floorCrowd.ts`, `src/render/crowdView.ts`, `src/render/impostorAtlas.ts`):
  - `FloorCrowd` bakes Prefabs, not a Battle's looks, and only Team 1's.
  - *Later (2026-12-27):* it bakes only the Prefabs with a Soldier on the Floor (`placedLooks`, read from the same `deployWarbands` the Simulation calls), not all of its `floorLooks`: 6.1 a Floor solo and 6.5 for four, not 8.2; 11.2 to 11.6 held at once, not 14.1; 5.1 new a Floor, not 5.9 (15 seeds, 9 Floors). Reading the next Floor's needs it built, which the loading bar or the dark between Floors has done.
  - The first Floor's looks bake behind the loading bar.
  - Once a Floor is shown, the next Floor's new looks bake in the background. `bakeImpostorAtlas` takes a `pace` that hands the renderer back between frames: about 4 ms of baking per frame (`PACE_MS`).
  - On the next Floor, the view is rebuilt from the atlases already baked. If one is not ready, it bakes at full speed while the last view draws what it can.
  - Atlases that neither the shown Floor nor the next one draw are freed, so at most about two Floors' looks are held (18 at most, about 540 MB at worst; usually fewer, since Floors share Prefabs).
  - `CrowdView` takes a tint per instance (`aTint`, from `TroopTuning.tint`, else the Team's colour) and hides a Soldier whose look has no atlas.
  - `drawColours` gives a promoted or traitor-held Soldier's model its Troop's tint.
- **Net:** `PROTOCOL_VERSION` 35, since a Floor's Troop index on the wire may now reach 255.

## Result
Done 2026-11-17.
- **The bake at a Run's start fell from 10 looks to 4 or 5:** the Floor's 4 Prefabs, plus the Boss's on a Boss Floor if it is not one of them. Each later Floor's new looks (0 to 5) bake in the background while the one before is played.
- **Tests:**
  - The fast suite passes.
  - New tests cover parsing the Prefabs, Variants, their `size` and `skillTints`, and the counts allowed under `MAX_FLOOR_TROOPS`.
  - They cover `floorTroops`' order and elite copies, and that `floorPrefabs` is distinct, seeded and varies between Floors.
  - They cover that `floorLooks` adds the Boss, that each Troop has its Variant's Size, and that Warbands pick by skill from the Floor's Prefabs with their Troop's Size.
  - They cover that `FloorCrowd` bakes paced for the next Floor, swaps views and frees atlases, and that `floorAtlases` indexes by Prefab.
- **Not measured yet:** the bake time on a real Chromebook GPU, and how the paced background bake feels in play. The pacing budget (`PACE_MS`) is a guess to tune at the first playtest.
