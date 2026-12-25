# Rage and Specials

The Whirlwind was free and unlimited, which made it too strong in a Player's hands. A Player now earns **Rage** by fighting and spends it on
the **Special** of the Weapon it wields. Which Weapon has which: docs/plans/specials.md.

## Rules

- **Who:** human Players only, in every Format (traitors too). An AI's Special is free, as is that of an AI that takes over from a Player who left:
  it rests between uses instead (`aiRestSeconds` of `data/specials.json`; docs/plans/specials.md, Stage 5).
- **Button:** Q / R1 does the Weapon's Special (`special` in `data/weapons/*.json`, one of `data/specials.json`). With no Weapon in hand it does the Suplex (`unarmed`), from the
  same Rage. With a Weapon that names none, Q does nothing, the meter is hidden, and
  Rage neither fills nor drains while it is wielded.
- **Meter:** 0 to 100. The Whirlwind costs 50, so a full meter holds two.
- **Spending:** the hold needs the cost in hand; it is spent on the Tick the Spin begins. A hold cancelled or interrupted costs nothing. An effect
  (Flurry, Life Link, Aegis, Hellfire) is paid as it starts; while it runs Rage neither fills nor drains, and a press is ignored. A Crescent Wave
  is paid as it leaves its swing: switching it on and off is free, and what it cuts earns nothing. A cast
  is paid as its Wind-up starts, and lost if it is stopped (Fan of Knives). A cast or a hold with a `startCost` (`data/specials.json`; Earthshaker, Hook and Fling
  and Suplex: 10 of their 50) takes only that as it starts, and the rest as it comes off: a slam as it lands, felling someone or not, a hold as it catches someone. Missed,
  or stopped before (a blow, a Death), the rest is kept. It starts only with the whole cost in hand, and what it is still owed neither drains
  nor counts as a charge. A hold without a `startCost` would be paid whole as it catches.
- **Drain:** after 8 s with no gain it drains (a full meter in 30 s), but only while it is below the Special's cost: a Special earned is never lost.
- **Reset:** empty in a new Match, Run or Rematch. Carried over Duels, Floors, revives and the Soldiers a Player takes over.
- **Traitors:** a Delver Run's traitor has at least 45 / 75 / 90 Rage by tier each time it takes over a Soldier (`delver.traitor.startRage`); more it had is kept.
  Its 8 s before the drain start anew then.

| Gain (`data/rage.json`) | Rage |
|---|---|
| Kill of a full Fighter (a Crowd Soldier gives nothing) | 4 |
| Chamber | 2 |
| Weapon Hit | 1 |
| Block (a Block Break gives nothing) | 1 |
| Kick, Punch or Throwable Hit | 0.5 |
| Damage taken from an enemy, per HP | 0.2 |

About 10 to 12 an enemy, so a Whirlwind every 4 or 5; losing 100 HP alone gives 20. Nothing counts between teammates, a fall gives nothing, and the
Whirlwind's and a cast's own Hits and kills give nothing.

A Relic, the **Wreath of Wrath**, multiplies every gain (`rageGain`: ×1.4 at Grade 1, ×1.6 at 2, ×1.8 at 3; two multiply). It changes neither the drain nor
a Special's cost, and does nothing for a Fighter without a meter (every AI's).

## Simulation

- `MatchConfig.metered` lists the Players' Fighters (`lineupMatch`). They, and only they, carry `FighterState.rage` (`{ points, idle, held? }`); a Special
  asks only whether the Fighter has it (`hasRageFor`, by the Special it has: `specialOf`), so the Simulation never asks who is human. `takeOverFighter` removes it.
- What a Special under way is owed is read off its Action (`owedRage`), so it needs no state of its own.
- `stepRage` (`src/sim/rage.ts`) runs last in `step`, from the Tick's events. It emits `RageDenied` once per press and `RageReady` when a gain earns a charge.

## Feedback

- HUD (`RageBar`, `src/play/rageBar.ts`; in Battles too): at the bottom centre, the Weapon's Special by name (and its key) over a bar with a notch
  at the cost. It heats up as it fills: the red brightens and a pixel fire (`rageFire.ts`) climbs along it, gold from the cost on (the key bobs), white-hot
  and `×2` when full. A gain flashes and jolts the bar, a charge earned bursts, a spend burns off.
- While an effect runs, the time it has left drains over the bar in the effect's colour, with the seconds beside its name; the last second blinks.
- A denied press shakes the bar, blinks the missing part up to the notch and says "Not enough Rage", with a dull knock. A charge earned
  (`RageReady`) sounds a flame catching and a rising ring. Only the Player whose Rage it is hears either.
- A Player who asks their system for less motion gets no fire, shaking or bobbing.

## Adding a Special

Give it an entry in `data/specials.json` (its `kind`, `cost` and numbers) and name it in the Weapons that have it. That is all for a kind there already is.

A new kind of Special (docs/plans/specials.md) is a member of `SpecialTuning` (`src/tuning/specials.ts`), with its parser and the Motions its wielder plays. Start it from the
Intent's `special` (the Special button) when `specialOf(f, tuning)` is of that kind, have `stepRage` spend it on the Tick it takes effect, and play it in
`src/sim/special.test.ts` (which does not compile without). One that stays on for a while says so in `FighterState.special`.

The Editor's sandbox can give any Weapon any Special: "Tuning Data", Weapons, "Special (Q)".

## Not yet

- A touch pad for the Special (touch never had one for the Whirlwind).
