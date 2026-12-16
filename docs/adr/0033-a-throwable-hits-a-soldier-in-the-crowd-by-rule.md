# 0033 — A Throwable hits a Soldier in the Crowd by rule, and its kill counts as any kill

## Status

Accepted. Amends ADR 0020 ("Only full Fighters hit full Fighters") and docs/plans/throwables.md ("A Battle's Crowd is never hit by any Throwable").

## Context

A thrown Throwable flies further than a Bubble promotes (`battle.bubble.promote`), so what a Player aims at from afar is usually a Soldier still in the Crowd, drawn as an impostor. Only full Fighters were tested against a throw's path, so daggers, Spears and Fumas flew straight through impostors, in a Battle and on a Delver Floor alike. The user asked that they hit, and that killing an impostor this way give everything a kill of a full Fighter gives: loot, XP, the Boss gate, the Prisoner's cage and so on.

## Decision

- **By rule, not by Promotion.** A throw's path each Tick is also swept against every living Soldier in the Crowd (`daggerCrowd.ts`): an upright cylinder of its Size on its Walk Surface, padded by the kind's `radius`. Promoting the Soldier on contact was rejected: it would need a free Pool slot mid-Tick, after the Bubbles have stepped, and would spend one on a Soldier only to kill it.
- **The earliest along the path wins.** A kind that does not pierce stops at whichever it meets first, a Fighter or a Soldier; a piercing one cuts each Soldier once (`DaggerState.cut`, beside `struck`) and stops at a shield's Block before anything behind it. Teammates are passed through unless the kind has `friendlyFire`.
- **A Hit is HP only.** Damage is the kind's × the Hit Zone's multiplier (head, torso or legs by the height it meets) × the thrower's `daggerDamage` × the Soldier's Troop's `damageTaken`. A Soldier in the Crowd has no Actions: no Stagger, Knockdown, Slow, Block or Poise. On a Floor a Hit alerts an unaware Warband, chasing the thrower, as hurting one of its promoted Soldiers does.
- **A kill is a kill.** One that takes the last HP kills the Soldier in the Crowd (the impostor's death clip plays) and emits `SoldierHit` with `killed`. Everything that read a Fighter's `Death` reads it too: the thrower's reward (`rewardKill`: a Throwable back, `healOnKill`), a Run's XP by the Soldier's rank and its stats (kills, Bosses), a Battle Player's kill count and its Team's Ticket. Everything that reads the Crowd's `alive` (a Warband's wipe and its drops, the Boss gate and revive, the Prisoner's cage, Morale, the Rout) needs nothing new.
- **The sight meets Soldiers too.** A Player's aimed throw lands on the first Soldier its sight meets, as on a Fighter (`sightTarget`).

## Consequences

- A Fighter now damages a Soldier outside the Bubble, but only by a Throwable; blades, Kicks and the Whirlwind still meet only full Fighters, and a Soldier still never damages a Fighter.
- All of it is Simulation state and events, deterministic and rolled back like any Hit; `DaggerState.cut` is hashed, snapshotted and checked on the wire.
- Homing still turns only toward full Fighters.
