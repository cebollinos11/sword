# The Explosive Ace

> Status: built. Decisions are the user's answers and are fixed; items marked _(default)_ are Claude's proposals. Numbers are starting values (`data/throwables.json`, "Explosive Ace").

A Throwable that is a playing card: slow, homing hard, it sticks where it lands and explodes a while later. Rules in `src/sim/lodged.ts` (`BlastTuning.fuse`) and `src/sim/blast.ts`.

## Decisions

- **The flight**: a spinning ace of hearts (the Royal Flush's model), 9 m/s, no drop. It turns up to 150° a second toward an enemy within 70° of its heading, so it follows a sidestep, but does not come back once past.
- **The Hit** does 5 (times the Hit Zone), with no Stagger. The card stays in the victim, who cannot take it out, and goes wherever they go, dead or alive.
- **The countdown**: 2.5 s from the moment it sticks. It beeps and flashes on the same beats (`sinceBeat`), quicker toward the end.
- **The explosion**: 20 to everyone within 2 m, all knocked down away from it: the bearer, the thrower and both teams. A Wall shelters.
- **A Wall or the floor**: it lodges there and explodes after the same countdown.
- **A Block** raised since it left the hand stops it as it stops a dagger: it flutters off and never explodes.
- **A shield's Block**: it sticks in the shield instead and explodes as usual, its bearer in it. If the bearer starts to Sheathe, takes up another Weapon or is Disarmed, it explodes at once.
- **Who has it**: the Lobby, Delver loot, and two enemies: the Fortune Teller and the Duelist (so the Grand Duelist too).
- 1 carried (asked for after the first version, which had 2); it comes back with a kill, or with 3 in a Delve. Several may be stuck in one body, each with its own countdown.
- _(default)_ It flies past the thrower's teammates; only the explosion spares nobody. Out of Ticks in mid-air (3 s, 27 m), it explodes there.
- _(default)_ An invulnerable Fighter takes no harm from the card, but carries it. Poise does not soak the explosion, as with the cannon.
- _(default)_ It sticks in a Crowd Soldier as well, and stays with it through a Promotion.

## The AI

It throws with no ally near the target, however close the target is (`blastSafe`). It Blocks one coming as it does a dagger. In the last 1.7 s, when Idle, it walks away from its allies if it bears a card, and away from any other card near it (`shunLodged`).

## Try it

Editor, Duel sandbox: "yellow throws" Explosive Ace, script "Throw".
