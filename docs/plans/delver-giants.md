# Giants in the great Halls

Now and then a great Hall of a Delver Floor is guarded by one giant, 2 or 3 times the size of a man, instead of its Warband.

## What was found first

- **Height is limited by the doors.** A door's lintel is a real Wall at 3 m, a Passage's roof is at 4 m. On six Floors, bodies up to ×1.65 reached every Hall and from ×1.7 at most one. Width alone is no such limit.
- So a giant lives in one Hall and never leaves it.
- ×2 and ×3 fight about as usual under the AI. ×4 does so poorly, so 3 is the most (`MAX_GIANT`).
- A giant's kicks go over a man's head, hence the Giant Quirk (with NoThrow, so it throws nothing either).

## How it works

- **The giants** are Variants with `giant: true` in `delver.troops`: Bone Giant, Ogre and Croc Giant (×2), Iron Giant and Frost Giant (×3). They fill no template row and have no elite copies. A Player's Size keeps its range (0.7 to 1.4).
- **How often**: `delver.giants`, one entry per tier, `{ percent, troops }`. `percent` is the chance that a Floor rolls a giant; it stands only where a great Hall has a plain guard and room for it (`giantFits`), so fewer Floors get one. With 60, 70 and 75: 35 giants over 24 Runs of 9 Floors, about 1.5 a Run, and 19 of the 24 Runs had at least one.
- **Confined**: its Warband never sets foot outside its Hall. When its quarry leaves, it halts and watches, then goes home (`src/sim/warband.ts`). This comes from the Soldier's Size, so there is no new state.
- **Unmovable**: it cannot be grabbed or carried; a hook knocks it down but does not pull it.
- **Bigger parties**: +50% HP for each party Fighter after the first, instead of more Soldiers.
- **Drops** what an elite Warband does, its own Weapon counted as a rare enemy's.
- Protocol 114: an old peer would deal other Floors.

## Balance

12 Duels each of a plain Skilled and a plain Expert AI (100 HP, no Upgrades, Potions or Relics) against the Troop at its tier's HP:

| Troop | Tier | Skilled wins | Expert wins |
| --- | --- | --- | --- |
| Warden (Boss) | 1 | 0 | 4 |
| Bone Giant | 1 | 2 | 12 |
| Ogre | 1 | 2 | 10 |
| Grand Duelist (Boss) | 2 | 0 | 0 |
| Ogre | 2 | 0 | 3 |
| Croc Giant | 2 | 0 | 1 |
| Iron Giant | 2 and 3 | 0 | 0 |
| Frost Giant | 3 | 0 | 0 |

AI duelists do not play round a giant as a person does, so the ×3 giants' numbers are a guess until playtested.

## To try

`npm run dev`, then `/sword/?dev=1&giant=1&atGiant=1&immortal=1&delverStart=7`, Fight. `giant=1` rolls a giant on every Floor (solo only), `atGiant=1` starts in front of it when the Floor has one; not every Floor does. Seeds that do: 13 (Floor 1, Ogre), 2 (Floor 5, Croc Giant), 4 (Floor 7, Iron Giant), 5 (Floor 7, Frost Giant).

In a Duel: `?dev=1`, Duels, More options, and pick one marked "(Giant)" as an AI's Troop (the Floor tier beside it scales its HP).

Known: up close, the camera sees a ×2 giant's belt and not its head.
