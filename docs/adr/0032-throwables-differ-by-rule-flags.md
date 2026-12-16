# 0032 — Throwables differ by rule flags; only a shield Blocks the heavy ones

## Status

Accepted (docs/plans/throwables.md, Stage 1). Extends ADR 0008.

## Context

Every Fighter carried Throwing Daggers (ADR 0008). The user asked for two more thrown weapons with different rules: a Throwing Spear (less homing, unblockable, always knocks down, no Slow, slower Wind-up, faster flight) and a Fuma Shuriken (less homing, unblockable, cuts through Fighters and stops only at the environment, slower Wind-up). A Fighter carries exactly one kind, chosen per Fighter. The questions were how to fit them into the dagger's projectile without a second projectile system, what "unblockable" means beside a shield (ADR 0031), and whom a Fuma cuts.

## Decision

- **One projectile, one kind field.** A thrown Throwable is still a `DaggerState` in `SimState.daggers`, flown and swept exactly as ADR 0008 says, with an optional `kind` (absent for a dagger, so a dagger hashes as it always did). Each kind's numbers (count, speed, gravity, loft, homing, radius, Ticks, damage, Block Impact share) are Tuning Data: the daggers' in data/dagger.json, every other kind's in data/throwables.json.
- **Rules are flags, not code per kind.** What differs is a handful of flags on the kind: `onHit` (`slow`: Stagger and Slow, the dagger's; `knockdown`: a Knockdown pushed along the flight, on the ground or in the air; `stagger`: a Stagger alone), `shieldOnly`, `pierces` and `friendlyFire`. A new Throwable is data unless it needs a new flag.
- **Unblockable means only a shield Blocks it.** For a `shieldOnly` kind the dagger's Block rule (in a Block, roughly facing the thrower, raised on or after it left the hand) holds only for a shield-bearer; any other Block, and a Chamber, lets it through. A shield's Block is clean: no damage, no Knockdown, only a Block Impact, and the Throwable stops there (a Fuma too, sparing whoever stands behind).
- **Piercing.** A `pierces` kind reaches every Fighter along its Tick's path, in order along the path, each at most once per throw (`DaggerState.struck`), and flies on; it stops only at a Wall, a Walk Surface, a shield's Block or the end of its Ticks.
- **Friendly fire.** A `friendlyFire` kind also wounds the thrower's teammates (never the thrower), for full damage; a teammate it kills rewards its thrower nothing, and counts as no Player's kill.
- **The Wind-up is the kind's Throw Motion.** Each kind names the Throw Motion it is thrown with (`motion`); a slower Wind-up is a longer Motion, so the opponent sees it in the pose, as for any Attack. The hold, the walk and the off hand are every Throw's.
- **Ammo.** A Fighter's count (`FighterState.daggers`) is of its own kind, refilled to the kind's `count` plus its `daggers` Mod; a kill gives back one of its kind.

## Consequences

- Rollback, hashing and the AI's reads of a flight keep working unchanged: a Spear or a Fuma is state like a dagger, and a Duel with daggers only hashes as before.
- A Spear is the shield's weakness turned around: a sword-bearer can only dodge it, a shield-bearer can stand and Block it.
- A Fuma thrown into a melee hurts allies: the AI must check its line for allies, wider than a dagger's.
- Internal names stay `daggers` (the count, the flights, the events `DaggerThrown`, `DaggerHit`, `DaggerBlocked`, `DaggerStuck`) to keep the change small; the events carry the `kind`.
