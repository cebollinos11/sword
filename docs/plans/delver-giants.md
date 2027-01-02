# Giants in the great Halls

Now and then a great Hall of a Delver Floor is guarded by one giant, 2 or 3 times the size of a man, instead of its Warband.

## What was found first

- **Height is limited by the doors.** A door's lintel is a real Wall at 3 m, a Passage's roof is at 4 m. On six Floors, bodies up to ×1.65 reached every Hall and from ×1.7 at most one. Width alone is no such limit.
- So a giant lives in one Hall and never leaves it.
- ×2 and ×3 fight about as usual under the AI. ×4 does so poorly, so 3 is the most (`MAX_GIANT`).
- A giant's kicks go over a man's head, so its Kick is a Stomp (below). The Giant Quirk switches off what does not suit its size (Jumps, Ducks, rolls, Cartwheels).

## How it works

- **The giants** are Variants with `giant: true` in `delver.troops`: Bone Giant, Ogre and Croc Giant (×2), Iron Giant and Frost Giant (×3). They fill no template row and have no elite copies. A Player's Size keeps its range (0.7 to 1.4).
- **How often**: never on Floor 1, and at most one in each 3 Floors (1 to 3, 4 to 6, 7 to 9): on the first of them with room (`delver.giantPace`, `giantOn` in `src/sim/delver/warbands.ts`). Room is a great Hall with a plain guard at a post with 2 m clear round it (`giantFits`), which most Floors lack. `delver.giants` has one entry per tier, `{ percent, troops }`; `percent` is the chance that a Floor may have one at all, 100 since the pace came. Over 58 Runs of 9 Floors: 26% of the first threes had one, 71% of the second, 88% of the third; 1.8 a Run, 0 to 3. Read from the seed alone, so models can be loaded ahead.
- **Confined**: its Warband never sets foot outside its Hall. When its quarry leaves, it halts and watches, then goes home (`src/sim/warband.ts`). This comes from the Soldier's Size, so there is no new state.
- **Unmovable**: it cannot be grabbed or carried; a hook knocks it down but does not pull it.
- **No Kick fells it**: a Kick only Shoves a giant, walking, in the air or bearing a shield (`resolveKick`), and AIs do not Kick one to knock it down. Everything else that knocks down still does. Protocol 119.
- **Its fall is felt**: whenever one is knocked down, the camera shakes hard as its body hits the floor, for everyone within 32 m (`giantDown`, `src/render/cameraShake.ts`; drawing only).
- **Bigger parties**: +50% HP for each party Fighter after the first, instead of more Soldiers.
- **Drops** what an elite Warband does, its own Weapon counted as a rare enemy's.
- Protocol 114: an old peer would deal other Floors.

## How it fights

Every distance is per unit of the giant's height, so a ×3 giant's are 1.5 times a ×2 one's. The numbers are in `data/giant.json` unless said otherwise.

- **A hit** is always a Heavy Blow: it knocks down and throws the victim 1.6 (3.2 m from a ×2 giant, 4.8 m from a ×3).
- **A Block** saves the damage only: every Block breaks, a shield's too, and throws the blocker 1.1. So step round it, Duck, Chamber or Backflip.
- **The price**: a long wind-up (0.9 to 1.1 s, each Variant's `windUp`), a quarter of its walk while it swings (`swingWalk`), a slow turn as it winds up (`swingTurn`) and none once it lets go. Without these, a swing could hardly be dodged: a scripted opponent that circles was hit by 54 to 93% of them, and is now hit by 22 to 41%.
- **Stomp**: what its Kick always is, free, at one standing or lying. It is the Special of that name (`giant.stomp`, see below), at the giant's size.
- **Boulder**: the Throwable below. A giant carries 8 where anyone else carries 1 (`giant.moreThrowables`).
- **Hurl**: its Special, below. It takes the place of the Earthshaker and Whirlwind some giants had.

### The three moves are anyone's

Since 2027-01-01 they are data like any other, so any Weapon, Troop or player may have them, and they drop, are offered in the menus and are used and answered by every AI.

- **Stomp** (`data/specials.json`, 30 Rage: 10 as it starts, 20 as the foot lands): a cast with a `stomp` (`src/sim/groundStomp.ts`), with its own slow Motion (`GroundStomp`; `npm run motions:giants`). It steps in once at the nearest enemy in front, standing or lying, and stops turning as the foot starts down. The foot does 32 damage; a shock round it, 0.9 m wide, does 12. Both knock down and no Block helps. A ring on the ground shows where it will land; a Jump in time clears foot and shock. Begun in a Jump it lands with its wielder. Its lengths are for the standard body and grow with its wielder's height. An AI's does half the damage, as every Special of an AI's; a giant's Kick does all of it.
- **Boulder** (`data/throwables.json`): wrenched from the ground, heaved overhead and hurled (40 damage). Only a shield stops it. It breaks up where it lands and knocks down whoever is within 1.8 m (15 damage), its thrower too. One is carried; in a Delve 6 kills give it back. It is drawn 1.6 times as big as the Simulation's `radius`, and bursts into chunks and dust where it breaks (`src/render/boulderBreak.ts`), shaking the camera of whoever is near.
- **Hurl** (`data/specials.json`, 50 Rage: 10 as it starts, 40 as it catches someone): it snatches up an enemy with the left hand, Blocking or not, carries it overhead and throws it about 5 m. A hold by the hands (the Suplex) needs the Weapon put away; this one (`by: "offHand"`) takes only the left hand, so the Weapon stays in the right. Its reach grows with its wielder's height. Duck under it or step out of reach; wounding its wielder makes it let go. Nobody can catch a giant.
- Protocol 116.

## Balance

12 Duels each of a plain Skilled and a plain Expert AI (100 HP, an Arming Sword, no Upgrades, Potions or Relics) against the Troop at its tier's HP (`src/controllers/delverTroops.measure.test.ts`, up to 4 minutes each):

| Troop | Tier | Skilled wins | Expert wins |
| --- | --- | --- | --- |
| Bone Giant | 1 | 2 | 4 |
| Ogre | 1 | 0 | 6 |
| Ogre | 2 | 0 | 2 |
| Croc Giant | 2 | 0 | 0 |
| Iron Giant | 2 and 3 | 0 | 0 |
| Frost Giant | 3 | 0 | 0 |

Before the moves above, an Expert won 12 of 12 against the Bone Giant and 10 of 12 against the Ogre at tier 1, so those two are clearly harder.

AI duelists do not play round a giant as a person can. A scripted opponent that only circles, Jumps each Stomp and strikes back landed 48 hits on the Bone Giant for 8 taken. Against the two with a Halberd, whose reach is longer, it landed 0 (Croc Giant) and 24 (Iron Giant). So the ×3 giants' and the Croc Giant's numbers are a guess until playtested; `hp` and `windUp` in `delver.troops` are what to change.

## To try

`npm run dev`, then `/sword/?dev=1&giant=1&atGiant=1&immortal=1&delverStart=7`, Fight. `giant=1` rolls a giant on every Floor (solo only), `atGiant=1` starts in front of it when the Floor has one; not every Floor does. Seeds that do: 13 (Floor 1, Ogre), 2 (Floor 5, Croc Giant), 4 (Floor 7, Iron Giant), 5 (Floor 7, Frost Giant).

In a Duel: `?dev=1`, Duels, More options, and pick one marked "(Giant)" as an AI's Troop (the Floor tier beside it scales its HP).

Known: up close, the camera sees a ×2 giant's belt and not its head.
