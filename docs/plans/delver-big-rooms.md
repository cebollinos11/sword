# Bigger rooms, and height in the big ones

Date: 2026-12-29. Status: built (`DELVER_VERSION` 50). From players' reports: they want sometimes bigger rooms in Delve, and more verticality in the rooms themselves. Follows `docs/plans/delver-heights.md`.

## What was wrong
The biggest rooms were the flattest. A great hall (two lattice cells) could take no gallery, split or pit, only a dais or lava: on Floors 1 and 2, 70% of them held nothing at all, a bare floor of 36 to 44 by 28 m. And nothing was bigger than that.

## What changed (`delver.floor.great`)
- **Vast halls** (`vast`): on 35, 45 and 60% of Floors by tier, where the lattice has room, one great hall stands over 2 x 2 cells, 40 to 52 m a side. One a Floor at most, never the Boss Hall. It has two doorways to a side, one on each cell's line; a hub's Floor may have it for its hub. Every rule for a great hall is its rule too (`great` is true, `cells` has four).
- **Longer great halls**: `half` 20 to 26 (was 18 to 22).
- **Height in them** (`features`): 80% of the great halls (35% of the great Boss Halls, `bossPercent`: one with a feature has no throne) are rolled for one of three; one that does not fit gives way to the next.
  - **Split**: across the short axis only, so it is a causeway down the length over a sunken aisle on one side or both, 2 or 4 m down. The short ends' doorways open on the causeway, the long sides' on the aisles. Its steps keep clear of every doorway. Not in a vast hall, whose doorways are off the centre on every side.
  - **Pit**: 2 or 4 m, its rim holding every doorway, with columns on a grid over its floor. Never a round one: at that size its corner fills are too sharp for the compiler.
  - **Gallery**: turning one corner or two wherever that fits, with pillars on the floor inside. Its strip keeps clear of the doorways near the Hall's corners.
- **Between Halls** (`heights`): `changePercent` 80 (was 60) and `dropPercent` 65 (was 50), so more Passages climb, and more of them 4 or 6 m.

Without `vast` and `features` no pick is made, and a Floor is that of version 49 (`noBigRooms`).

## Both at once, and more Warbands (2026-12-30, `DELVER_VERSION` 51)
Asked for after the first build: vast halls had one feature each and no more enemies than a small Hall.
- **Gallery round a pit** (`vast.both`, 60, 75 and 85% by tier): the Deck stands along one to three walls a level over the pit's rim, the rim runs 4 m wide before it, and the pit lies 2 or 4 m under that with its columns: three heights in one Hall. Its Ramp is straight and its corners square, so the rim stays open. Where the gallery does not fit it is a pit alone. About half the vast halls have both.
- **More Warbands** (`vast.posts`, 0, 1 and 1 by tier; 1, 2 and 2 at first, lowered the same day: too crowded when played): posts beyond the Hall's own in a vast Fight or Stairs Hall, always filled (`postFill` does not thin them), 12 m apart, out of the spawns' sight, each on a height no other Warband of the Hall holds while there is one. One on the Deck, over the way in, takes it as high ground. For a party of three a vast Fight Hall holds about 4, 10 and 9 Soldiers on Floors 2, 5 and 8 (9, 14 and 13 at first; 27 Floors).
- **Vast halls are for fighting**: a Rest or the Treasure goes elsewhere where it can, and one in line with the Entrance is a Fight too, not Empty. About 9 in 10 are Fights.
- `vast.half` is 24 to 26 (was 20 to 26), so a gallery clears the doorways near the corners.

Without `both` and `posts` (and with the old `half`) a Floor is that of version 50 (`noVastBoth`).

## Lava pits (2026-12-30)
The great halls held half the lava pits, and most now hold a feature instead: 72 pits in 500 Floors became 35. `lava.weights.pit` is 3 (was 2), for about 50. A pit fits fewer Halls than a trough or a river does, so `lava.percent` is 22, 58 and 77 (was 20, 55 and 70): as many Halls hold lava as before. Only Tuning Data changed, so `DELVER_VERSION` stays 51 (the data is in the hash peers compare); `rarePits` is the old values, for the pins and found Floors from before.

## Kept
A great hall's long sides stay level (its Passages there do not slope), and so do all four sides of a vast hall. No Hall over another, no slope over 1 in 2, no jump that is needed.
