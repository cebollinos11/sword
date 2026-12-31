# The Rapier

A one-handed Weapon that only thrusts: two lines of attack instead of four, a lunge, a Riposte, and a dash for its Special. The other Weapons fight over which side
the blade comes from; the Rapier fights over distance and timing.

> Read first: this file, `CONTEXT.md` (**Weapon**, **Lunge**, **Riposte**, **Flèche**, **Cast**, **Block**), `docs/plans/specials.md`.

Status: built.

## What the user chose

- No side Attacks. A press to the side is a high thrust (`attackDirection` falls back to Overhead, as it does for the Flail's Thrust).
- **High thrust** (the Overhead input): a quick poke, stopped by an Overhead Block. Aimed level it meets the chest; the head takes aiming up. It reaches a Goblin (Size 0.7)
  2 m off with the crosshair on it, as it does a man; aimed level it passes over one, so the player looks down at it.
- **Low thrust** (the Thrust input): stopped by a Thrust Block. It always carries its wielder forward (**Lunge**), held or not. Its long Recovery is the price.
- **Riposte**: just after it Blocks a blade, its next thrust winds up in half the time.
- **Flèche**: a dash through everyone in line. Nothing Blocks it; the AI learns to Cartwheel off its line.
- Every other Special still works on it, the Crescent Wave's side swing too.

It cannot Chamber a side swing (a Chamber needs the mirrored Direction), only Block it, and heavy Weapons break its Block as they do the Dagger's.

## How it is built

- **Data.** `data/weapons/rapier.json`: `attacks`, `lunge {distance, ticks}`, `riposte {seconds, windUp}`, `cuts: false` (its Overhead is a thrust, so it takes no
  limbs). Its Motions are in `data/motions/rapier/`: `overhead` and `thrust` are the two thrusts, the hand high beside the head or low at the hip, so the Wind-ups
  tell them apart. Any Weapon may be given either field.
- **Damage.** One `damage` for both thrusts. The reference `speed` is low, so the lunge, the faster blade in the world, does more of it than the poke.
- **Lunge.** `thrustLungeSlide` (`step.ts`): a Slide as the Release begins, on the ground, dropped as the point meets someone (`planted`, `combat.ts`).
- **Riposte.** A Block that stops a blade (an Attack's or a Whirlwind's, but not one that is broken) sets `FighterState.riposte`, the last Tick it holds. An Attack
  begun by then carries `AttackAction.riposte`, the factor on its Wind-up, which `windUpOf` hands to everything that asks how long a Wind-up is.
- **Flèche.** A `cast` with a `dash` (`data/specials.json`). `drive` moves it through the Release at a steady pace, bodies let it by (`settleBodies`), and
  `resolveDashes` (`dash.ts`) runs each enemy on the line through once (`CastAction.struck`). It spends its Rage as it starts. Its Motions come from each Weapon's own Thrust
  (`npm run motions:casts`).
- **Crescent Wave.** `startAttack` takes the wave's Right as given (`asGiven`), whatever the Weapon lists.

## The AI

- It counts most of a lunge as reach, its own and an enemy's (`thrustReach`), and thrusts low from beyond a poke's reach; within it, three times in four the poke (`LUNGE_POKE`), whose Recovery is
  far shorter.
- It fights at the lunge's distance: it keeps its spacing, starts its Attacks, punishes an opening (`landsInTime`) and swings on through an enemy's Wind-up (`planDefence`) by the lunge's reach
  (`Odds.strike`, `carriedReach`), and winding one up walks no nearer than it needs (`LUNGE_KEEP`). Not where the lunge is unsafe, or into a Block held against it. Enemies do not widen their own
  spacing for it: they still hover inside it.
- It never lunges off safe ground (`lungeKeep`, `safety.ts`): there it makes the high thrust instead.
- It needs no rule for the Riposte: it already attacks at the opening of one it has just Blocked (`punish`), and a Riposte makes that blow land in time.
- It dashes (`dashMoment`) at two or more in line, or one busy or in a Block, only where the dash ends on safe ground.
- It answers a Flèche it reads (`specialRead`) by striking first if it can, else by a Cartwheel to the side late in the Wind-up, or a step aside where there is no
  room (`fromDash`, `specialAnswer.ts`).

## Balance

AI against AI, 200 Duels against each other Weapon: the Rapier wins 79 % on Hard and 59 % on Expert (72 % and 52 % before the AI fought at the lunge's distance; most of the gain is the
poke picked in close). On Hard it beats the slow heavy Weapons and loses to the Dagger (21 %); on Expert its worst is the Flail (23 %). On Hard, over 50 Duels each, the Dagger wins 88 %, the Longsword 75 %, the
Arming Sword 57 %. Lunges let go from beyond a poke's reach are 10 % of its low thrusts on Hard and 24 % on Expert (1 % or less before), and four in ten of them land.

Measured before that change: on Expert it Ripostes after 6 Blocks in 10 and is Cartwheeled off about half its Flèches. A Riposte made at once always lands (the Blocked attacker recoils for 29 Ticks); on the poke that costs little HP.
