# The Fireworks Cannon

> Status: built. Decisions are the user's answers and are fixed; items marked _(default)_ are Claude's proposals. Numbers are starting values (`data/throwables.json`, "Fireworks Cannon").

A Throwable that is a rocket launcher: a rocket flies straight, blows up on whatever it meets, and knocks everyone near it down, outwards. Rules in `src/sim/blast.ts` (`ThrowableTuning.blast`).

## Decisions

- **The rocket** flies dead straight at 20 m/s: no drop, no homing. It blows up on a Fighter, a Crowd Soldier, a shield, a Wall or the ground, or in mid-air after 1.5 s (30 m).
- **The direct hit** does 40 (times the Hit Zone); everyone else within 2.5 m of the explosion takes 18. The one struck takes only the first.
- **Everybody caught is knocked down away from the explosion** (2.5 m): enemies, the thrower's teammates, and the thrower. Whoever was struck goes on along the rocket's flight.
- **A shield softens it**: one raised in time and facing it takes the direct hit; the rocket still blows up on it, so its holder takes the 18 and goes down. Any other Block does nothing.
- **Shoulder cannon**: a red and gold tube swung up onto the left shoulder over a 1.2 s Wind-up (the `ThrowCannon` Motion), its fuse spitting sparks.
- **It kicks back hard**: firing throws the shooter 1.6 m back over 20 Ticks (`kickback`; in the air, as much speed added to its flight), off a ledge or into Lava if that is what is behind. The muzzle is flung up, the body rocks back, and the shooter's own camera jolts.
- **Refill as the Fuma's**: 1 carried; back with a kill, or with 6 in a Delve.
- **Everywhere**: the Lobby, Delver loot, and an enemy: the Jester (rare).
- _(default)_ A Wall or a floor between the explosion and a body shelters it. Poise does not soak it; a Buckler Rim may keep its bearer's feet; the invulnerable feel nothing.
- _(default)_ A kill of a teammate, or of oneself, gives nothing back.
- _(default)_ A Soldier still in the Crowd takes the damage and does not fall, as with every Throwable.

## The AI

It fires only from where its target, coming on through the Wind-up as it was seen to (at half a walk at least), stays 1.5 m outside the explosion, and with no ally within 1 m of it, nor on the line there (`blastSafe`). Another enemy beside the target makes it twice as ready. A shield facing it does not put it off. Against one it sidesteps, or raises its shield, as against a Spear. It does not fire with a drop, Lava or Water where the kickback would take it.

## Looks and sounds

`src/render/fireworks.ts`: every spark is a point whose whole flight is written once and played by the graphics card. A shell is a flower of stars in one of six pairs of colours, with a heart of a third, a tilted ring, gold willow streamers, nine small shells crackling after it, then glitter, smoke tinted by it, and red and gold paper that flutters down and lies for some seconds. It sheds no blood.

Sounds are synthesised (`Firework` cues): the fuse, the cannon's thump and whistle, the rocket's fizz, the boom and its crackle.

## Try it

Editor, Duel sandbox: "yellow throws" Fireworks Cannon, script "Throw at a line".
