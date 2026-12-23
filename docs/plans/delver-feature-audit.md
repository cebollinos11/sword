# Audit of the dungeon's features

Date: 2026-12-23, at `DELVER_VERSION` 39. The question: keep, improve or drop what we have, and what to add, for interesting visuals and gameplay. Nothing here is built.

## In short
We have enough features. They rarely touch the fight, and they are hard to see. Put the fights on them and light them before adding more.

## What was measured
- **Census**: the plans of 200 seeds on each of Floors 2, 5 and 8 (first attempts).
- **Fights**: AI Runs on Floors 4, 5, 7 and 8 (three Hard AIs against the Floor's Warbands, the party unkillable by blows), 14 Floor starts, about 80 minutes of play. Every half second each enemy within 4 m of the party was sampled (about 25,600 samples), and every death and Kick logged. These are AIs: a player will use an edge more, so read the numbers as what the rooms ask of a fight, not as what a player can do.
- **Looks**: two Floors in the real game renderer, the camera placed in the Halls (`delver-audit/in-game.jpg`).

## What was found
### 1. The fights miss the features
| Of all fight samples | |
|---|---|
| With lava within 2.5 m | 2% |
| With a drop over 1.5 m within 2.5 m | 6% |
| Party and enemy 0.8 m or more apart in height | 0.5% |
| Enemy deaths by lava or a fall | 0 of 237 |

- In a gallery Hall, 22 samples of 7,843 had the enemy above.
- **Cause: the centre is kept clear and the enemy is put there.** `LAVA_CENTRE` holds lava 6 m from the Hall's centre and `CENTRE_CLEAR` holds the rest 4 m off. Nearly every Warband stands at the centre, and 63% of the fighting in Fight Halls was within 6 m of it. A Knockdown slides 1.5 m.
- **What brings the edge in**: the split (48% of its fighting beside a drop) and the Lava Bridge (87%).
- **A 2 m fall is weak.** Only a Knockdown Landing hurts (ADR 0015): about 18 HP from 2 m, about 106 from 4 m.

### 2. The features are hard to see
- **Darkness.** A flame lights 12 m and eight are lit at once, while a Hall is 14 to 28 m across and a great hall more. The far half, where the feature often is, is black. Taller ceilings (version 39) fade out too.
- **Lava hides.** It lies 4 m under the floor (`LAVA_DEPTH`), so from eye height you see a lit trench wall, not lava, until you are at the edge.
- **One look for most Halls.** Fight and Empty Halls are brown stone under orange light. The Treasure Hall (gold, chequered) and the Stairs Hall (blue) show what a colour does: both are known at a glance.

### 3. Plain Halls and lost rooms
- 34, 27 and 23% of Halls (Floors 2, 5, 8) have no feature.
- Four of the 36 drawn rooms (`bastion`, `crucible`, `rafters`, `colonnade`) are 42% of all placed. `throne` was never placed in 600 Floors: it needs a Hall 28 m square. (Seven more are kept for Boss Halls, which these Floors do not have.)

## Verdicts
Share is of the Halls of Floor 8. Gameplay and looks are judged from the numbers above, the rules and the pictures.

| Feature | Share | Gameplay | Looks | Verdict |
|---|---|---|---|---|
| Lava Bridge | 3% | the best: every fight at an edge | strong | **Keep**, more often |
| Split level | 9% | good: half its fighting at a drop | a plain step | **Keep**; make some 4 m, lava below some |
| Drawn rooms | 9% | varied | the best we have | **Keep**; even out the weights, fix `throne` |
| Gallery | 20% | weak: a walkway few fight on | fair | **Improve**: throwers on it, a reason to climb. Fewer plain straight ones |
| Lava trough | 7% | weak: along the wall, far from the fight | fair, hidden | **Improve**: nearer, shallower |
| Lava river | 2% | could be the best chokepoint, but nobody holds the bridge | good up close | **Improve**: the Warband on the bridge or the far bank |
| Lava pit | 2% | weak: the fight stands beside it | good up close | **Improve**: fight round it |
| Pit, square or round | 6% | fair, the fight is on the pit's floor | fair | **Improve**: Warband below, party arriving on the rim; throwers on the rim |
| Spiral, Uphill | 7% | getting there is fun, the fight is not on them | strong shape | **Improve**: a guard on the way up |
| Pillars, cover | 5% | useful against throwers and view cones, but few throwers make use of it | good | **Keep**; pair with throwers, more of them |
| Dais | 1.5% | none | good frame for loot and Boss | **Keep** as a frame |
| Octagon, round, cavern | 9% | none in themselves | good, more so the cavern | **Keep** as shells for other things |
| L, T, cross, ring | 2% | corners to be surprised at, unused | plain | **Improve**: a guard out of sight round the corner. T could go |
| Plain Hall | 23% | none | none | **Cut to about 10%** |

## What I would do, in order
Items 1 to 3 were built on 2026-12-23: `docs/plans/delver-ground.md`. Item 4 and the new features below are open.

1. **Warbands take the ground.** Each feature names its posts in place of the centre: on the bridge, on the split's upper tier with their backs to the drop, on the far bank, throwers on the Deck, one round the L's corner. The largest gain for the least: no new geometry.
2. **Edges come to the fight.** `LAVA_CENTRE` from 6 m to about 4 m in Fight and Empty Halls (the Stairs keep theirs), wider lava, some splits 4 m high. Check: the AI walk, and party deaths to lava.
3. **Light the features.** Lava about 1.5 m down in place of 4 (its rule needs another way to keep Soldiers out: today the depth does it), a glow on the ceiling over it, a brazier at each feature (bridge ends, Deck corners, dais, pit rim), and a dim fill so that the far wall reads.
4. **Even out the mix.** Plain Halls to about 10%, drawn-room weights evened, `throne` made to fit.

Then new features, each something the fight can use:

| New | What it does | Looks | Cost |
|---|---|---|---|
| **Collapsing or swinging hazards** (a pendulum over a bridge, spikes from the floor) | timing; Kick a foe into it | moving things, which the dungeon has none of | high: new simulated state, the AI must know it |
| **Braziers to kick over** | a patch of fire that closes a doorway for some seconds | fire, light | medium to high |
| **Sluice Hall** (water; the rules know it) | a deadly pool like lava, but cold and quiet | blue, reflective, a relief from orange | medium: the lava rules and render widened to water |
| **Murder hole**: a Deck over the doorway you enter by | attacked from above and behind | a dark arch, then an open Hall | low: a gallery on the entry wall, with posts |
| **Broken bridge**: a gap to jump, with a long way round | a shortcut for the brave; Kicks at the gap | strong | medium: today no jump may be needed, and none would be |
| **Balcony view**: a window over a lower Hall | see the treasure or the guards first | the best view a dungeon gives | high: Halls may not overlap |

I would pick the murder hole and the Sluice Hall first.

## How we would know
Run the same fight sampling again. Aim for lava or a drop beside a third of the fighting, height between the sides in 10%, and one enemy death in ten by the room. Then play it: the numbers cannot say whether it is fun.
