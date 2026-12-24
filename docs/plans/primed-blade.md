# Primed Blade: the Arming Sword's Special

Every Weapon's Special was the Whirlwind. The Arming Sword gets its own, an easier Disarm (docs/plans/disarm.md) paid for with Rage (docs/plans/rage.md).

| # | Decision |
|---|---|
| Switch | G / R1 turns it on or off (agreed with the user). No Action, no cooldown: it can be pressed at any time, mid-swing too, and counts from the next Tick. |
| Effect | On, the next enemy blade the Fighter Blocks is caught in a Bind (below), wrenched from its wielder's hand, and flies `disarm.primedDistance` (5 m; an early Chamber's flies 3 m). A Whirlwind's turn counts, and ends the Spin. Then it is off. |
| Rage | 50, spent only by that Disarm. Turning it on needs the 50 in hand (else "Not enough Rage"); turning it off is free. Rage that pays for a Special never drains, so it can stay on. |
| Not spent by | A Block in the wrong Direction (it is a Hit), a Chamber, a Kick, a Punch, a Throwable, a teammate's blade. |
| Goes off | Spent, or with the Weapon (Disarmed, unequipped, changed for one without it). Sheathed it stays on, but cannot Block. A new Duel, Floor or revive starts it off. |
| Seen | The steel glows blue for everyone, so an opponent can hold back, Feint, Kick or throw. A shimmer sounds as it comes on. The Rage bar reads "Primed Blade: on" or ": off". |
| AI | Skilled and Expert switch it on at `primeRate` a Tick (0.001 and 0.002) while Idle near their target. It is free for them as any Special, so the rate is what spaces their Disarms. They do not yet play round an enemy's glow. |

State: `FighterState.primed`, `FighterState.specialHeld` (one press, one switch). Events: `Primed { fighter, on }`; `Bind { fighter, caught, point }`; `Disarmed` has `primed` when it did it, which
is what `stepRage` charges for.

The Arming Sword no longer has the Whirlwind, for Players and AIs alike.

## The Bind

The Disarm is the Special's showpiece, so it is a move of its own (agreed with the user), not a sword that just flies off. `src/sim/bind.ts`; numbers in
`data/disarm.json` `bind`.

| Beat | Time | What happens |
|---|---|---|
| Impact | 7 Ticks | The Block's own Hit-stop. |
| Lock | 0.15 s | Both turn to face each other and lean in, their blades crossing between them, grinding. |
| Wrench | 0.3 s | The crossing point goes round one whole circle (0.25 m), faster and faster, both blades and arms with it. A Left and a Right turn opposite ways. |
| Fling | 7 Ticks | The Weapon tears free, both frozen again: a burst of sparks, the clang, a camera kick. It flies high (`bind.arcHeight`, 2 m). |
| After | 0.2 s / 0.55 s | The winner follows through; the loser reels back 0.7 m (`StaggerDisarmed`), empty hand flung up. |

- **Both blades always meet.** The bodies play Motions (`BindWrench`, `BindCaught`), but each Tick the sword hands are solved so that both blades run
  through the same moving point (`bindPoint`), so it works with every Weapon, Size and distance, and with either of the Twin Swords. They are written
  as the Motion's `hold`, so the usual Motion Blend carries them in and out.
- **No way out by pressing.** The mistake was made at the Attack. The Special button does nothing in it either.
- **Others can break it.** Damage to the winner, or anything that interrupts it, before the Fling frees the other with its Weapon in hand; the Primed Blade stays on
  and no Rage is spent. Damage to the loser tears its Weapon away at once. Neither is protected from anyone else, and AIs see an opening in both.
- **It is still at once** for an attacker that another blow sent reeling on the very Tick it was Blocked: there is nothing left to hold.
- State: the Action `Bind { role, with, direction, offHand? }`, its clock the Motion's playhead; `LostWeapon.wrenched` for the high flight.

See it in the Editor's sandbox: the script **Bind**, with yellow's Weapon set to the Arming Sword.

Next: a short version for the early Chamber (a brief lock, then the chamberer's own swing rips the Weapon out).

## Dev

In a local Match with `?dev=1`, **J** fills the Player's Rage (`devRageKey`, `withFullRage`), beside the Disarm keys (docs/plans/disarm.md).
