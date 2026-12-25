# Delver variety: Floors that differ from each other

> Status: part 3 is the user's choice and its main part is built (2026-12-22, `DELVER_VERSION` 38; see its Result). Themes are shelved: the interest now is gameplay. The other parts are proposals.

The user's complaint: many features and drawn rooms, yet the Floors feel samey. This is a design pass over the generator (`src/sim/delver/`), its dressing (`src/render/delver*.ts`) and the Warbands' placing.

## What was measured
A plan-only census of 200 seeds a Floor on the shipped Tuning Data (first attempts, before the judge), plus Floors looked at in the Map Editor and in a Feature Run.

| | Floor 1 | Floor 5 | Floor 8 |
|---|---|---|---|
| Halls | 7 | 10 | 20 |
| Halls with a rectangular outline | 87% | 86% | 86% |
| Halls with a 6 or 8 m ceiling | 91% | 91% | 90% |
| Passages that are straight | 78% | 73% | 72% |
| Mean Passage length, all 3 m wide | 22 m | 23 m | 23 m |
| Halls with a gallery | 23% | 20% | 23% |
| Halls with a split level | 6% | 7% | 10% |
| Drawn rooms a Floor | 0.8 | 1.1 | 1.9 |

## Why it feels samey
1. **Every Floor is the same mix.** Each Hall rolls its feature on its own from one table. A Floor is therefore an average of everything, and the averages barely move from Floor 1 to Floor 8. More features make each Floor more mixed, not more different. This is the main cause, and why adding rooms has not helped enough.
2. **Every Floor has the same skeleton.** A box, a 3 m corridor, a box. Halls never touch, so you never see one room from another.
3. **A Hall is a box with one thing in it.** Gallery, split, pit, dais and lava exclude each other, and all but a few exclude shapes and pillars. The feature also ignores what the Hall is for: a Fight Hall and an Empty Hall differ in floor texture and a Warband.
4. **The look follows the Hall's kind, not the place.** Every Fight and Prisoner Hall (60% of Floor 8) is `dungeon` stone on all nine Floors. Every Passage is `stone`. Every Floor has the `crypt` light, the same torches (coloured only at the Stairs, Boss and Treasure) and the same four kinds of clutter. Of 20 materials, 7 dress Halls, and `obsidian`, `mossy`, `onyx`, `keep` and `iron` appear only in drawn rooms.
5. **Fights ignore the room.** Nearly every guard Warband stands at its Hall's centre. A bridge, a balcony or a colonnade does not change where the enemy is.
6. **There is no rhythm.** Nothing stops two similar Halls in a row, and 12 to 16% of Floors 8 and 9 repeat a drawn room.

## Proposal
In the order I would build it. Each part stands alone.

### 1. Floor themes (do this first)
A Floor picks a **theme** by seed: an overlay on `delver.floor`, plus a look. A theme gets its character from what it **leaves out**.

| Theme | Layout and features | Look | Leaves out |
|---|---|---|---|
| **Catacomb** | small tight L, T and cross Halls, close together, turning Passages | `dungeon`, bone heaps, few dim torches | lava, galleries, great halls |
| **Keep** | straight Passages, pillars, galleries, ramparts | `keep`, wood, banners, bright torches | lava, caverns |
| **Foundry** | lava rivers and pits in most Halls, bridges, lava rooms | `obsidian`, `iron`, `ember` light | splits, round Halls |
| **Cavern** | cavern and round Halls, angled Passages | `basalt`, `dirt`, rubble, light mostly from lava | pillars, squares, straight lines |
| **Sunken temple** | pits, splits, daises, round Halls, spirals | `mossy`, `marble`, cold light | lava, turning Passages |

- **Where**: `floorTuningOf` already returns a Floor's own tuning. The `only*` functions in `plan.ts` show that overlays work.
- **Look**: `HALL_MATERIAL` becomes a table per theme, with a Passage material. The Stairs, Boss, Rest and Treasure Halls keep a signature colour so they still read at a glance. Sconce colour and spacing, haze, clutter mix and calm music follow the theme.
- **Drawn rooms** get optional `themes`, so `caldera` turns up in the Foundry and `nave` in the temple.
- **Troops** may lean by theme (`floorPrefabs`).
- **Order**: no theme twice in a row in a Run. Tier 1 deals the calmer ones.
- **Tier 3's 20 Halls** can hold two themes, split by depth, so the Floor changes halfway down.

**Tried**: Catacomb, Keep, Foundry and Cavern as bare tuning overlays, 14 seeds each at Floor 5's size. All 56 Floors passed the judge on the first attempt, building in about the time of today's Floors. 46% of Cavern's Halls were caverns and another 15% round; today's Floor 5 has no caverns and 3% round Halls. Not tried: the AI walk, the looks, and Sunken temple.

### 2. Rooms with a purpose (the parked Stage 7e)
Replace the independent rolls with **archetypes**: recipes that pick several features to work together, chosen by Hall kind and theme.

| Archetype | Made from |
|---|---|
| Throne room | great hall, colonnade, dais, gallery down each side |
| Bridge hold | lava river, bridge, raised far bank with the Warband on it |
| Fighting pit | round pit, ring gallery, pillars on the rim |
| Crypt | low ceiling, rows of tomb cover, alcoves |
| Guard post | small room, balcony over the door the party comes by |
| Shrine | cavern, stepped round dais, dark but for the fire |

- Start with four pairs, not free mixing: gallery + pillars, split + lava trough, dais + colonnade, river + raised bank.
- The Fight, Rest, Treasure and Empty Halls each draw from their own list. An Empty Hall becomes a *place* (a collapsed hall, a store room, a view over lava).
- Vary the ceiling: 4 m in a crypt, 12 m in a throne room.
- **Cost**: the largest part. The judge's `features`, `shapes` and `lava` rules assume one feature a Hall, and each pair needs its own.

### 3. A different skeleton
- **Suites**: Halls that share a wall and a wide opening, with no corridor. A big Hall with two or three side rooms is the most useful one. Enclosures already take a doorway of any width, and a `group` drops the wall between pieces at one floor and ceiling height.
- **Passages with character**: 3 to 6 m wide, some with pillars, alcoves, a lava strip or a guard's niche, others short enough to be a doorway. 3 m stays the least.
- **Floor shapes**: a seeded growth rule in `placeHalls`: a spine with side rooms, a hub with wings, a ring, or a branching warren. Today there is one rule.
- **Size contrast**: closets of 8 to 10 m beside great halls. Today the smallest Hall is 14 m.
- **Views**: a wide opening across lava shows the treasure or the Stairs before the way there is known.

**Result (2026-12-22).** Built in `planner/skeleton.ts` and `planner/grow.ts`, tuned by `delver.floor.skeleton`; without that block a Floor is the old one byte for byte (`noSkeleton`, and every old golden pin holds).
- **Growth**: a Floor grows as a warren (the old rule), a spine with branches, or a hub with wings (the hub a great hall when the Floor has one to spare), weighted 1, 2, 2. The Set Piece Gallery stays as it was. No separate ring: loops already close rings.
- **Suites**: 65% of the straight tree Passages between neighbours have both Halls grown toward each other.
- **Side rooms**: 60% of the dead ends that qualify are 10 to 14 m a side and stand 4 m from their neighbour.
- **Widths**: 95% of the Archways (at most 6 m long) go as wide as both Halls have room for, up to a picked 5, 7, 9 or 11 m; 40% of the longer straight Passages are 5 m. A gallery's wall, a drawn room, a Spiral, an Uphill and a cavern keep their 3 m doorway, and so does any doorway whose lane would meet lava, a pillar or a feature.
- **Measured** (Floor 8, 30 seeds each way): Passages at most 6 m long rose from 44 of 660 to 216 of 650; the build time did not move. Floors 1 to 3 reroll more (about 1.2 attempts, was 1.0): a hub on a great hall is often all on one level, since a great hall's long sides are flat, and the `levels` rule refuses it.
- **Round pits**: the AI check found a Fighter stuck at the foot of a curved step in pits of 16 x 10 m, on 2 of 8 such Floors. A pit squashed under two thirds now stays square, with straight steps.
- **The hub's cap (2026-12-25, `DELVER_VERSION` 42).** The user found the early Floors often one big Hall with every other joined to it. A great hall has 6 doorways and Floors 1 to 3 have 7 Halls, so a hub filled its own doorways and nothing was left for wings: 24% of Floor 1's layouts and 28% of Floor 2's (120 seeds, past the judge). A hub now takes at most a quarter of the Floor's Halls as it grows, at least 3 (`hubCap`, `planner/grow.ts`), and the rest go on its wings, 60% of the steps off a wing's middle (`WING_BRANCH`), the others on its end: none of 150 seeds has such a hub now, and Floor 1's main path went from 4.5 to 5.1 Halls. A 20-Hall Floor's hub takes 5. Loops may still join the hub after. Wings that only grew at their ends left too few dead ends for a Prisoner Hall (13% of Floor 2s held one, was 32%), so they branch, and a hub's Floor rolled for one keeps three leaves plain, not two (`KEPT_LEAVES_HUB`): 29% again.
- **Not on a Boss Floor without great halls** (its Boss Hall may still grow): no suites or side rooms there. The shipped Tuning has great halls, so its Boss Floors have them.
- **Not built**: Halls that share a wall with no Passage at all, Passages with pillars, alcoves or lava in them, and views across lava to a place not yet reached.

### 4. Fights that use the room
Each archetype names its **posts** in place of the centre: throwers on the balcony, a line across the far end of the bridge, a pair flanking the door, sleepers in the alcoves. The Crowd, view cones and throwables already support most of this. The `markers`, `sight` and `lava` judge rules check each post as now.

### 5. Rhythm along the main path
Assign archetypes by place in the walk: a quiet start, a landmark by the third Hall, a tight stretch before a big room, calm before the Boss.
- Neighbours never share an archetype.
- No drawn room twice on a Floor. Over a Run, seen rooms are picked last. Peers can derive this from the seed, but it means planning earlier Floors first, or dealing the rooms to Floors up front.

### 6. Later: more kinds of danger and discovery
- **Water** beside lava. The hazard exists and kills, but the AI's edge care, the lava render and the loot rules know only lava.
- **Set dressing** by archetype: tombs, shelves, tables, statues, cages. There are only five prop kinds.
- **Gates, levers and hidden rooms**, building on the Keys. This gives the loops a use: a shortcut that opens from the far side.

## Small fixes that need no plan
- Stop a drawn room repeating on a Floor (`placeRoom`).
- Rebalance drawn rooms: on Floors 5 and 8 `bastion` is 13% of all placed, while ten rooms or more are under 2% each. Small rooms fit more Halls, so their weights should fall.
- Try the next kind when a rolled one does not fit, instead of leaving the Hall plain. 13 to 17% of Halls are plain boxes, some for this reason.
- Vary the Fight Halls' material by seed or Floor.

## What it runs into
- **Build time.** Floor 8 averaged 1.09 s here over 12 seeds, against an agreed build mean of 900 ms. (That measure includes the judge, and a dev server was running, so it is not like for like.) Themes add nothing. Archetypes and suites may, and need measuring first.
- **Pins.** Any change to the plan moves the golden hashes and `DELVER_VERSION`, so parts are best landed whole.
- **Kept as agreed**: no two Floor elements overlap seen from above, no Abyss chasms, and no low walls or rails splitting lanes.

## Knowing it worked
Turn the census into `npm run floor-census`, reporting per theme:
- how far each theme's mix is from the others';
- repeats between neighbouring Halls;
- plain Halls and repeated drawn rooms.

Then the real test: shown a screenshot, can the user name the theme?

## Questions for the user
1. **Themes per Floor, or per tier?** I would pick per Floor: nine Floors with no neighbours alike.
2. **May a Hall hold more than one feature?** Part 2 reverses the calls of 2026-11-14 and 2026-11-23. I would allow named pairs only.
   Answered 2026-12-23: yes, named pairs (`docs/plans/delver-heights.md`).
3. **Which themes first?** I would start with Catacomb, Foundry and Cavern, which differ most.
