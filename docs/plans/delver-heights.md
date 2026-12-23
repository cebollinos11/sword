# Heights and feature pairs

Date: 2026-12-23. Status: built (`DELVER_VERSION` 39). From the user's question whether self-imposed rules stifle variety, and their answer to the list: "do both, the heights and the feature pairs". Follows `docs/plans/delver-variety.md`, part 3.

## Rules relaxed
- **Every ceiling the same.** A Hall was 6 m to its ceiling (8 m with a gallery, more over a pit or in a Spiral), however big.
- **One level a Passage.** Two joined Halls were at most 2 m apart.
- **One feature a Hall** (the user's calls of 2026-11-14 and 2026-11-23, `docs/plans/delver.md`). Now the pairs below are allowed, and no others.

## Heights (`delver.floor.heights`)
- **Ceilings**: 70% (`ceilingPercent`) of the Halls that are wide enough stand higher by a picked 2 m or more: one step of 2 m for every 1.5 m the shorter half is over 6 m, at most five, and one more in a great hall. A drawn room keeps its own.
- **Slopes**: 60% (`changePercent`) of the tree Passages that may change level do, in place of `levels.changePercent` (35).
- **Tall climbs**: half of those (`dropPercent`) try for 4 or 6 m (`maxDrop` 3 levels), then each less, and take the first that the Passage's sloped leg is long enough for at 1 in 2. Loops may join doors as far apart on the same terms. A gallery's wall and a great hall's long side stay level.

## Pairs (`delver.floor.pairs`)
- **Gallery and lava** (20, 45, 60% by tier): a trough along the foot of the Deck, so that what falls off it burns, or a river across the Hall. Straight galleries on one wall only. The Hall's Warband guards its centre, not the Deck.
- **Gallery and pillars** (40%), when it has no lava.
- **Dais and pillars** (60%), **lava and pillars** (40%): by the ordinary layouts, cover among them, clear of the steps and the lava's lanes.
- **Pit and columns** (60%): one in each corner of a square pit, from its floor to the ceiling, where no step comes near.

## Kept
No slope over 1 in 2, 3 m of clear way for the AI everywhere, and never a jump that is needed. No Hall over another, no Abyss chasms. A split, an Uphill, a Spiral, a Lava Bridge, a drawn room and a Prisoner Hall stay as they were, alone.

Without `heights` and `pairs` no pick is made, and a Floor is that of version 38 (but for the doorway fix below).

## Result
- **Heights** (150 seeds a Floor, before and after): the span from the lowest to the highest Hall went from 3.1 to 4.7 m on Floor 2, 5.2 to 6.8 on Floor 5 and 7.8 to 9.6 on Floor 8. Passages that slope went from about 15% to 25%, and about 9% climb 4 or 6 m. Halls at the lowest ceiling went from about 70% to 40%; the highest are 18 to 20 m.
- **Pairs a Floor**: about 0.25 on Floor 2, 0.65 on Floor 5 and 1.4 on Floor 8, most often a gallery over a trough.
- **Soak** (500 Floors): all pass, 494 on the first attempt (481 before). The mean of plan, build and judge is 595 ms (569 before).
- **AI check**: 58 Floors, no problems. Camera check: 4 Floors, no clips.
- **A fix for part 3**: a doorway on a river's bank wall could be widened past its bridge, which the judge refused and rerolled. Now it keeps to the bridge.
- **Not checked**: played in a Run.
