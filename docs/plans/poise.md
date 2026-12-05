# Poise: armoured Fighters that keep swinging through a Hit

Normally a Hit Staggers its victim and cancels whatever it was doing. Poise lets armoured enemies and Bosses soak a few Hits and keep
fighting, so they feel heavy and cannot be stun-locked, while still giving the party a goal: keep the pressure on and the armour breaks.

## The rule

- A Fighter's `poise` Mod is how many points of Poise it has (0: none, every Hit Staggers as before).
- A blade or Throwing Dagger Hit that wounds it, on the ground and standing, spends **1** point. A Heavy Blow spends
  `fighter.poise.heavyCost` (**2**).
- While the Hit leaves at least one point, it is **soaked**: the damage (and a dagger's Slow) lands, but the Fighter carries on with its
  Action, and a Heavy Blow does not knock it down.
- The Hit that spends the last point **breaks** the Poise: that Hit Staggers (a Heavy Blow knocks down) as any Hit does, and the Poise is
  full again.
- The Poise is also full again after `fighter.poise.resetSeconds` (**8 s**) with no Hit on it. Each Hit restarts that timer, so breaking it
  takes a sustained exchange, not hits spread out over a fight.
- A teammate's blade never Staggers an armoured Fighter and spends nothing (a teammate's Whirlwind still pushes it aside).
- Unchanged: a Kick, a Block Break, a Chamber, a Recoil (its own Attack Blocked or stopped by a Wall), a Hit in the air or on a Fighter lying
  down, a Whirlwind's Knockdown, a Landing and a Hit that fells it.

## Who has it

| Source | Poise |
|---|---|
| Armored Quirk (`ai.quirks`): the Tin Man and the Flagellant | 3 |
| Juggernaut Quirk: every Boss Variant (Warden, Duelist, Wraith Lord) | 5 |
| Iron Pauldron Relic (`data/relics.json`), for Players | 1 (Rare and Legendary: 2, a count rounded after the Rarity scales it) |

A Quirk's `body` part folds its `poise` into the Fighter's Mods like any Relic effect, so a Variant, an elite's Relics and a Duel AI Seat's
Quirks all reach it. Two sources add up.

## Simulation

- `poise` is a Relic effect (a count), and a **sparse Mod**: a Fighter stores it only while it is not 0 (as the pace Mods only while not
  1), so every state without armour hashes and sends as before (`SPARSE_MODS`, `storedMods`).
- `FighterState.poise` (`{ spent, tick }`) is present only once armour has soaked a Hit; a break removes it. Whether the Poise has come back
  is a closed form of the Tick (`poiseLeft`): nothing steps it, so rollback and replays need nothing more.
- The rule is `spendPoise` (`src/sim/poise.ts`), called from the blade Hit and the dagger Hit in `src/sim/combat.ts`. It emits a `Poise`
  event (`left`, `max`, `broken`, the Hit's `point`) right after the Hit.
- Tuning Data: `data/fighter.json` `poise: { resetSeconds, heavyCost }`. Absent, there is no Poise rule and every Hit Staggers.

## Feedback (render and audio only)

- A soaked Hit keeps the usual body flash and shudder (the "shrug"), and adds steel sparks at the contact point and a Block-like clang
  (0.6 strength). A break sparks and clangs at full strength.
- A soaked Heavy Blow plays no Knockdown thud.
- The Sandbox's event log shows each `Poise`.

## Not yet

- A longer, distinct Stagger on a break (needs its own Motion).
- The AI does not read an enemy's Poise: it still trades into an armoured enemy as if a Hit would interrupt it. A later stage could have it
  read `poiseLeft` (Reaction Time ago) and Block or Chamber instead.
- A HUD or over-head cue of how much Poise is left.
