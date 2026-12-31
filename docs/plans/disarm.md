# Disarm: losing the Weapon mid-fight

A Fighter can have its Weapon struck from its hand. The Weapon flies a few metres, lies on the ground, and its owner fights with its fists
until it takes the Weapon up again. It works in every mode (Duels, Runs, Battles), for Players and AIs alike. There is no Inventory in a Duel:
only the lying Weapon was wanted from the Run (agreed with the user).

## Rules

| # | Decision |
|---|---|
| State | `FighterState.lost?: LostWeapon { from: Vec3; at: Vec3; tick: number }`: where the Weapon left the hand, where it lies (or will land), and the Tick it was struck away. **It lives on its owner**, not in a list of pickups: only the owner may take it, it cannot be lost for good, and it is hashed, snapshotted and rolled back with the Fighter. Absent otherwise, so every other state hashes as it always did. |
| Weaponless | `weaponless(f)` is also true while `lost` is there, and `sheathed` is true all that time: the Fighter Punches, runs, cannot Block or Draw, and the AI boxes. `weapon` stays its Weapon's name (and names its Motions). |
| Who | Only a Fighter with its Weapon in hand can be Disarmed (not Sheathed, not Weaponless, in the Duel, alive). The whole Weapon goes: both Twin Swords, the sword with its shield. |
| Flight | A closed form of the Tick, no physics: from the hand to `at` over `disarm.flightSeconds`, in an arc `disarm.arcHeight` high, turning as it goes (`lostWeaponAt`, for the Renderer). It touches nobody. |
| Landing spot | **Over the striker's shoulder** (see below): `disarm.distance` (5 m) from its owner, `disarm.shoulderAngle` (150 degrees) round from straight away from the striker. A Left sends it over the striker's right shoulder and a Right over its left, the way the blade travels; any other blow over its right. Shortened to as far as the owner can walk straight there: up to the first Wall, step too high or too low, ledge, lava, water or abyss; at worst its own feet. So it can always be walked to. |
| Taking it up | Automatic: once it has landed, the owner standing within `disarm.reach` (0.6 m) of it on the ground and Idle has it **in hand** (drawn) that Tick. |
| Coming back | After `disarm.returnSeconds` (10 s) it is back in its slot, **Sheathed**: the owner still has to Draw it. A new Duel, a new Floor and a revive start armed as ever; a Soldier demoted to the Crowd is armed again. |
| Run | The Weapon stays in its Inventory slot, with its Grade and enchantments, and is no pickup. While it is lost, nothing may change a Weapon slot: `wield`, and a `place` or `combine` that touches an equipped Weapon slot, are refused. |
| Events | `Disarmed { fighter, by, point, at }`; `WeaponRecovered { fighter, returned: boolean }` (`returned`: it came back by itself). |
| Tuning | `data/disarm.json`, validated like `data/punch.json`. |

## Over the shoulder

It first flew 3 m straight away from the striker, and a Disarm had no payoff: the owner is free about 0.35 s after the striker, runs at 6 m/s where
the striker walks at 2.5, and running for its Weapon was running from the striker. A longer flight alone did not help. Behind the striker, the owner
has to get past it, box it, or wait for the Weapon to come back. Measured with Primed Blades (four Weapons, all Directions, the owner running straight for its
Weapon), the share the striker hit before it was taken up, by how late (s) it reacted:

| | 0 | 0.15 | 0.3 | Taken up after |
|---|---|---|---|---|
| Straight away, 3 m | 45% | 0% | 0% | 1.0 s |
| Straight away, 5 m | 45% | 0% | 0% | 1.4 s |
| Over the shoulder, 5 m | 93% | 95% | 98% | 2.2 s |

The way there passes beside the striker, not through it. Where a Wall, a ledge or deadly ground cuts the flight short, it goes over the shoulder it gets
farther over. If it gets a metre past the striker over neither (its back to a Wall), it goes wherever is farthest: over a shoulder, or straight away.

## The trigger: an early Chamber

A Chamber pressed in the first `chamber.disarmSeconds` (0.05 s; the Chamber window is 0.15 s) of the Attack's Release begins a Bind (below) when
the blades meet, and wrenches the attacker's Weapon away, 5 m. The chamberer's own Attack ends in it, so it deals no damage. It is decided at the press, and kept on the Attack with the pending Chamber. A later one is a
Chamber as it always was. 0 turns it off. A Whirlwind and a Throwable are never Chambered, so they never Disarm.

## The other trigger: a Primed Blade

The Arming Sword's Special (docs/plans/primed-blade.md): switched on, its next Block of a blade (a Player's: the next blade it meets, attacking or defending, with no Block needed) begins a Bind that wrenches it away, the Weapon flying `disarm.primedDistance` (5 m).

## The Bind

Both triggers Disarm by the same move, with the same timing (agreed with the user), not by a sword that just flies off. `src/sim/bind.ts`; numbers in
`data/disarm.json` `bind`.

| Beat | Time | What happens |
|---|---|---|
| Impact | 7 Ticks | Both frozen, as by any Block. |
| Lock | 0.15 s | Both turn to face each other and lean in, their blades crossing between them, grinding. |
| Wrench | 0.3 s | The crossing point goes round one whole circle (0.25 m), faster and faster, both blades and arms with it. A Left and a Right turn opposite ways. |
| Fling | 7 Ticks | The Weapon tears free, both frozen again: a burst of sparks, the clang, a camera kick. It flies high (`bind.arcHeight`, 2 m). |
| After | 0.2 s / 0.55 s | The winner follows through; the loser reels back 0.7 m (`StaggerDisarmed`), empty hand flung up. |

- **Both blades always meet.** The bodies play Motions (`BindWrench`, `BindCaught`), but each Tick the sword hands are solved so that both blades run
  through the same moving point (`bindPoint`), so it works with every Weapon, Size and distance, and with either of the Twin Swords. They are written
  as the Motion's `hold`, so the usual Motion Blend carries them in and out.
- **No way out by pressing.** The mistake was made at the Attack. The Special button does nothing in it either.
- **Others can break it.** Damage to the winner, or anything that interrupts it, before the Fling frees the other with its Weapon in hand; a Primed Blade stays on
  and no Rage is spent. Damage to the loser tears its Weapon away at once. Neither is protected from anyone else, and AIs see an opening in both.
- **It is still at once** for an attacker that another blow sent reeling on the very Tick it was caught: there is nothing left to hold. A chamberer
  struck on that very Tick holds nothing: a Chamber and no more.
- State: the Action `Bind { role, with, direction, offHand?, chamber?, torn? }`, its clock the Motion's playhead; `LostWeapon.wrenched` for the high flight.

- **The camera.** Neither can walk or turn in it, so the player's camera swings round to the side of the two (the **Bind Shot**, `src/render/bindCamera.ts`,
  `data/camera.json` `bindDistance`, `bindHeight`, `bindAngle`): out in 0.28 s, back in 0.3 s from the Fling, home before the winner can act.
  It takes the side it is on, or the other where a Wall is in the way of the whole swing; with room on neither, as in a Passage, it does not start.
  A blow or a Death that ends the Bind sends it back at once. In real time, as a Match online cannot be slowed.

See it in the Editor's sandbox: the scripts **Bind** (a Primed Blade: set yellow's Weapon to the Arming Sword) and **Bind (early Chamber)**.

## The AI

**Its own Weapon lost** (`src/controllers/ai/fetch.ts`). It goes for it as soon as it has seen where it flies (its Reaction Time), running: Weaponless it
is more than twice as fast as an enemy with its Weapon in hand. It routes there as it does to an enemy (round Walls and lava, by its navmesh), waits on
the spot if it is there first, and keeps no plan or roll for it.

- An enemy standing in the way it boxes for its first 1.5 s without the Weapon, then goes round. One standing on the Weapon it boxes until it moves off
  or the Weapon comes back.
- An Attack coming at it on the way it slips as any with no Weapon does (same rolls), to the side its Weapon lies, or outruns it when it is running away
  from it.
- The party's (wary) AIs leave a Weapon lying within 2.5 m of lava while an enemy is near, and box.
- With no enemy near it (an Ally AI following, a pilot on its route) it takes the Weapon up first (`AiController.walkTo`). Only a Soldier whose Warband
  stands on its ground stays at its post and waits the 10 s.
- Back in its slot, it Draws it as any Sheathed AI does, once an enemy is near.

**An enemy's Weapon lost.** It presses it: a Disarmed enemy is Sheathed, so `defenceless` holds (rolled once, at `punish`): no spacing, no Feints, no
minding a Block. It does not guard the lying Weapon.

**Its Chambers.** `disarmRate` (per difficulty, a Style may scale it: 0 for Easy and Beginner, 0.1 for Normal and Skilled, 0.25 for Hard and Expert) is
the share of its Chambers it presses early (2 Ticks into the Release) to Disarm. The rest it presses on the first Tick that no longer Disarms (the 4th),
its timing error never taking it back. With `chamber.disarmSeconds` 0 there is no roll and every Chamber is pressed as before.

Measured:

| | before | with `disarmRate` |
|---|---|---|
| Planned Chambers that land (`chamberRate` 1), Normal | 69% | 69% |
| Hard | 70% | 65% |
| Skilled | 67% | 64% |
| Expert | 72% | 69% |

AI v AI Duels Disarm rarely, about once in 20 to 30 Duels at Skilled and up, as they Chamber rarely. Struck away on purpose once a Duel, up close
(Longswords, up to 100 Duels a tier, 39 at Expert):

| | Straight away, 3 m: taken up after (median) | Disarmed side won | Over the shoulder, 5 m: taken up after (median) | Disarmed side won |
|---|---|---|---|---|
| Normal | 0.73 s | 53% | 2.70 s | 39% |
| Skilled | 0.75 s | 47% | 2.40 s | 42% |
| Expert | 0.65 s | 59% | 2.68 s | 44% |

So between AIs a Disarm cost a moment, and now costs a good part of the Duel, without deciding it.

## Dev

In a local Skirmish (Duels, a Run or a Battle; never online) with `?dev=1`, **K** strikes the Player's own Weapon away, and **L** its nearest
enemy's (`devDisarmKey`, `withDisarm`). Two keys rather than one with Shift, which Sheathes. The Player's own flies the way it faces.

## Later, if it is fun

Stealing a lying Weapon, Weapons lying in an Arena from the start, a Grip meter worn down by Blocks, a bare-handed catch.
