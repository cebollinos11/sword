# The Grappling Hook

> Status: built. Decisions are the user's answers and are fixed; items marked _(default)_ are Claude's proposals, accepted with the scope. Numbers are starting values (`data/throwables.json`, "Grappling Hook").

A Throwable on a rope: hook an enemy and drag it to your feet. Rules in `src/sim/hook.ts`; why the rope is shaped as it is in ADR 0040.

## Decisions

- **Thrown with the off hand**, which keeps the rope. 15 m of reach, 5 damage (times the Hit Zone).
- **While it is out** the thrower only turns and walks slowly (`tether.walkFactor`): no Attack, Block, Kick, Special or Jump. A miss frees it at once.
- **Blocked as a Throwing Dagger is**: by any Weapon, raised after it left the hand.
- **Held back** for `tether.chargeSeconds` (1 s) once its Wind-up is drawn, it is charged: no Block stops it, not even a shield's. Poise, a Buckler Rim and a sidestep still do what they do. It gathers fire as it is whirled, flares as it is charged, and trails fire in flight (Hellfire's orange: unblockable). An AI neither charges one nor answers a charged one otherwise.
- **A Hit** knocks down and drags the victim to the thrower's feet. The rope carries it over lava, water and pits; it falls in only where it is let go.
- **Any wounding blow on the thrower** loses the hook, in flight or mid-drag. The victim drops on the spot, still down.
- **Poise resists it** as it does the Spear: the damage is done and 2 Poise spent, and only a broken one is dragged.
- **Bystanders are bowled over** (Chain Knockdown); the thrower's teammates fall unhurt.
- **A Crowd Soldier** only takes the damage; the hook is spent.
- **Everywhere**: the Lobby, Delver loot, and the AI throws it, strikes who it dragged in, and defends against it.
- One per Duel, back with a kill; in a Delve, four kills.
- _(default)_ It stops at Walls and shut Doors; a victim that comes up against one is let go there. It passes through teammates. It catches those in the air or lying down. The thrower may act the moment the victim arrives, whose time lying starts then. A shield or Twin Swords wielder throws it only Sheathed.
- _(default)_ Up a ledge the rope lifts the victim. A drop into deadly ground is the thrower's kill.

## The AI

It throws at standing targets too (as the Spear), from within 13.5 m, down a line clear of its mates, and never with a second enemy within 4 m. A thrower with its rope out is an opening to every AI that sees it.

Against one it raises its Block at the Wind-up, as against a dagger; that Block is too old to stop the hook, and it raises a fresh one only once it has seen the hook leave the hand, its Reaction Time later (Beginner, Skilled and Expert; Easy, Normal and Hard at once, as ever). So a hook from close beats the Block (within about 6 m of a Skilled AI, 4 m of an Expert), and one from further off is Blocked.

## Try it

Editor, Duel sandbox: "yellow throws" Grappling Hook, script "Throw". Script "Charged hook" throws one that is Blocked, then a charged one that is not.
