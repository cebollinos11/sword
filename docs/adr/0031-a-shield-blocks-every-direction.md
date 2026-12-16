# 0031 — A shield Blocks every Direction once raised

## Status

Accepted (built in docs/plans/sword-and-shield.md, Stage 2). Extends ADR 0002.

## Context

A Block stops an Attack by rule (ADR 0002): the defender Blocks in the Direction mirrored from the Attack's and roughly faces the attacker. Defending is a read (which Direction is coming, through Feints) and a timing.

The Sword and Shield (docs/plans/sword-and-shield.md) is a one-handed sword with a round shield on the off forearm. A shield covers the whole front, so asking its bearer to aim a Block would be both unrealistic and unreadable: every Block Motion holds the shield in the same place, so the pose cannot show a Direction.

## Decision

- **The Shield Block.** The Block rule is unchanged except that a shield-bearer's guard matches every Direction (`guardsAgainst`, `src/sim/actions/block.ts`). The facing check stays as for every Block (`block.facingHalfAngle`): the front is covered, the flanks and back are not.
- **Raise time.** A shield Block counts only once it has been held `shield.raiseSeconds` (Weapon Tuning Data). The read is gone, so the shield pays in timing: raised too late, the blow lands. A Knockdown's guard, which is up only from halfway through the Get-up, guards every Direction at once.
- **No Block Correction.** A shield Block is never re-aimed: it guards every Direction already, and its raise time is never restarted by a Direction change.
- **Where it lands** (ADR 0002's amendment). When the rule says a shield-bearer Blocks the Attack, its shield is a set of capsules (chords across the disc, as thick as the shield) the Blade Sweep can reach as well as its Weapon and its Hit Zones, and whichever it reaches first is where the Block lands. The shield's place is `shieldFrame` of the solved Skeleton, the same the Renderer draws. As ever, the geometry only decides when, never whether.
- **Block Impact.** It knocks back the off hand, with the shield, not the sword hand, along the mirror of the Attack's Direction (the Block a directional guard would have needed), so the shield gives along the blow that arrived. A pose effect only.
- A Whirlwind's turn and a Throwing Dagger follow from the same rules: a raised shield Blocks every turn it faces; the dagger Block already ignores Direction.

## Consequences

- Feints do nothing against a shield, and an AI's skill at reading Directions no longer helps it defend with one: its difficulty moves to timing.
- The shield must pay back in timing, position and offence, and be countered (the plan's Stages 3 and 4: Block walk, lowering, no Chamber, no Throw, the Kick, Heavy Blows and the Block Break).
- A shield that is not Blocking is no obstacle: an Attack on an Idle or attacking shield-bearer goes to its Hit Zones.
- Hashes and the AI golden change only in Matches with a shield-bearer.
