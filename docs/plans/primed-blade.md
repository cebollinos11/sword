# Primed Blade: the Arming Sword's Special

Every Weapon's Special was the Whirlwind. The Arming Sword gets its own, an easier Disarm (docs/plans/disarm.md) paid for with Rage (docs/plans/rage.md).

| # | Decision |
|---|---|
| Switch | Q / R1 turns it on or off (agreed with the user). No Action, no cooldown: it can be pressed at any time, mid-swing too, and counts from the next Tick. |
| Effect | On, the next enemy blade the Fighter Blocks (a Player's: meets, below) is caught in a Bind (below), wrenched from its wielder's hand, and flies `disarm.primedDistance` (5 m, as an early Chamber's does). A Whirlwind's turn counts, and ends the Spin. Then it is off. |
| Rage | 40 (50 at first), spent only by that Disarm. Turning it on needs the 40 in hand (else "Not enough Rage"); turning it off is free. Rage never drains, so it can stay on. |
| A Player's, either way | Players found it underwhelming: they had to Block by hand first. So a Player's (a Fighter with a Rage meter: `primesEitherWay`) works the next time blades meet, by itself. **Defending**, it parries the next enemy blade that comes from in front (as wide as a Block's facing), whatever its Direction, while Idle, Blocking the wrong way or mid-Attack (`parries`). **Attacking**, an enemy that Blocks its swing is caught in the Bind and Disarmed. A swing that lands is a Hit and spends nothing. |
| An AI's | Keeps the first rule, a party's AI too: only what it Blocks itself, in the right Direction. Otherwise swinging at a glowing Goblin would cost a Player its Weapon. |
| Beaten by | A blow from behind, a Kick, a Punch, a Throwable, an unblockable blade (Hellfire); or by being mid-Kick, mid-throw, Staggered or Sheathed. Of two that meet, the Blocker's catches the other. |
| Not spent by | An AI's Block in the wrong Direction (it is a Hit), a Chamber, a Kick, a Punch, a Throwable, a teammate's blade. |
| Goes off | Spent, or with the Weapon (Disarmed, unequipped, changed for one without it). Sheathed it stays on, but cannot Block. A new Duel, Floor or revive starts it off. |
| Seen | The steel glows blue for everyone, so an opponent can hold back, Feint, Kick or throw. A shimmer sounds as it comes on. The Rage bar reads "Primed Blade: on" or ": off". |
| AI | Skilled and Expert switch it on at `primeRate` a Tick (0.008 and 0.02) while Idle near their target. It is free for them as any Special, so its rest (`aiRestSeconds`, 4 s) is what spaces their Disarms. Round an enemy's glow they Feint far more (docs/plans/specials.md, Stage 5). |

State: `FighterState.special` (`{ name }`, of a Special of kind `primed`; any Weapon may name one), `FighterState.specialHeld` (one press, one switch). Events: `Primed { fighter, on }`; `Bind { fighter, caught, point }`; `Disarmed` has `primed` when it did it, which
is what `stepRage` charges for.

The Arming Sword no longer has the Whirlwind, for Players and AIs alike.

## The Bind

The Block does not just knock the sword away: the blades lock and it is wrenched out, as an early Chamber's is. See docs/plans/disarm.md, "The Bind".
A Player whose swing is Blocked by a blade too short to reach the crossing (a Dagger, from the end of a sword's reach) steps in as the blades lock, unless over a drop or lava (`stepIn`).
Broken before the Weapon tears free, the Primed Blade stays on and no Rage is spent.

## Dev

In a local Match with `?dev=1`, **J** fills the Player's Rage (`devRageKey`, `withFullRage`), beside the Disarm keys (docs/plans/disarm.md).
