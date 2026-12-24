# Rage and Specials

The Whirlwind was free and unlimited, which made it too strong in a Player's hands. A Player now earns **Rage** by fighting and spends it on
the **Special** of the Weapon it wields. The Arming Sword's is the Primed Blade (docs/plans/primed-blade.md), every other Weapon's the Whirlwind; unblockable blows and so on come later.

## Rules

- **Who:** human Players only, in every Format (traitors too). An AI's Special is free, as is that of an AI that takes over from a Player who left.
- **Button:** G / R1 does the Weapon's Special (`special` in `data/weapons/*.json`). The Flail has none yet: G does nothing, the meter is hidden, and
  Rage neither fills nor drains while it is wielded.
- **Meter:** 0 to 100. The Whirlwind costs 50, so a full meter holds two.
- **Spending:** the hold needs the cost in hand; it is spent on the Tick the Spin begins. A hold cancelled or interrupted costs nothing.
- **Drain:** after 8 s with no gain it drains (a full meter in 30 s), but only while it is below the Special's cost: a Special earned is never lost.
- **Reset:** empty in a new Match, Run or Rematch. Carried over Duels, Floors, revives and the Soldiers a Player takes over.

| Gain (`data/rage.json`) | Rage |
|---|---|
| Kill of a full Fighter (a Crowd Soldier gives nothing) | 4 |
| Chamber | 2 |
| Weapon Hit | 1 |
| Block (a Block Break gives nothing) | 1 |
| Kick, Punch or Throwable Hit | 0.5 |
| Damage taken from an enemy, per HP | 0.2 |

About 10 to 12 an enemy, so a Whirlwind every 4 or 5; losing 100 HP alone gives 20. Nothing counts between teammates, a fall gives nothing, and the
Whirlwind's own Hits and kills give nothing.

## Simulation

- `MatchConfig.metered` lists the Players' Fighters (`lineupMatch`). They, and only they, carry `FighterState.rage` (`{ points, idle, held? }`); a Special
  asks only whether the Fighter has it (`hasRageFor`), so the Simulation never asks who is human. `takeOverFighter` removes it.
- `stepRage` (`src/sim/rage.ts`) runs last in `step`, from the Tick's events. It emits `RageDenied` once per press and `RageReady` when a gain earns a charge.

## Feedback

- HUD (`RageBar`, `src/play/rageBar.ts`; in Battles too): at the bottom centre, the Weapon's Special by name (and its key) over a bar with a notch
  at the cost. It heats up as it fills: the red brightens and a pixel fire (`rageFire.ts`) climbs along it, gold from the cost on (the key bobs), white-hot
  and `×2` when full. A gain flashes and jolts the bar, a charge earned bursts, a spend burns off.
- A denied press shakes the bar, blinks the missing part up to the notch and says "Not enough Rage", with a dull knock. A charge earned
  (`RageReady`) sounds a flame catching and a rising ring. Only the Player whose Rage it is hears either.
- A Player who asks their system for less motion gets no fire, shaking or bobbing.

## Adding a Special

Add its name to `SPECIALS` (`src/tuning/weapon.ts`), its label to `SPECIAL_LABELS` (`src/play/rageBar.ts`), its cost to `data/rage.json`, name it in the Weapons that have it, start it from the Intent's
`whirlwind` (the Special button) when the Weapon's `special` says so, and have `stepRage` spend it on the Tick it takes effect.

## Not yet

- A Special for the Flail.
- A touch pad for the Special (touch never had one for the Whirlwind).
