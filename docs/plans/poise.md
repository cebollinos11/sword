# Poise: armoured Fighters that keep swinging through a Hit

Normally a Hit Staggers its victim and cancels whatever it was doing. Poise lets armoured enemies and Bosses soak a few Hits and keep
fighting, so they feel heavy and cannot be stun-locked, while still giving the party a goal: keep the pressure on and the armour breaks.

## The rule

- A Fighter's `poise` Mod is how many points of Poise it has (0: none, every Hit Staggers as before).
- A blade or Throwable Hit that wounds it, on the ground and standing, spends **1** point (a Throwable that knocks down, the Throwing Spear, spends as a Heavy Blow). A Heavy Blow spends
  `fighter.poise.heavyCost` (**2**).
- While the Hit leaves at least one point, it is **soaked**: the damage (and a Throwing Dagger's Slow) lands, but the Fighter carries on with its
  Action, and a Heavy Blow does not knock it down.
- The Hit that spends the last point **breaks** the Poise: that Hit Staggers (a Heavy Blow knocks down) as any Hit does, and the Poise
  stays **empty** until `fighter.poise.resetSeconds` (**8 s**) pass from the break: meanwhile every Hit Staggers as it would without armour,
  and does not restart the timer.
- Spent but not broken, the Poise is full again after `resetSeconds` with no Hit on it. Each soaked Hit restarts that timer, so breaking it
  takes a sustained exchange, not hits spread out over a fight.
- A teammate's blade never Staggers an armoured Fighter and spends nothing (a teammate's Whirlwind still pushes it aside).
- Unchanged: a Kick, a Block Break, a Chamber, a Recoil (its own Attack Blocked or stopped by a Wall), a Hit in the air or on a Fighter lying
  down, a Whirlwind's Knockdown, a Landing and a Hit that fells it.

## Who has it

| Source | Poise |
|---|---|
| Armored Quirk (`ai.quirks`): the Tin Man and the Flagellant | 3 |
| Juggernaut Quirk: every Boss Variant (Warden, Duelist, Wraith Lord) | 5 |
| Iron Pauldron Relic (`data/relics.json`), for Players | 2 (Rare 3, Legendary 4: a count scaled by the Rarity multiplier and rounded) |

A Quirk's `body` part folds its `poise` into the Fighter's Mods like any Relic effect, so a Variant, an elite's Relics and a Duel AI Seat's
Quirks all reach it. Two sources add up.

## Simulation

- `poise` is a Relic effect (a count), and a **sparse Mod**: a Fighter stores it only while it is not 0 (as the pace Mods only while not
  1), so every state without armour hashes and sends as before (`SPARSE_MODS`, `storedMods`).
- `FighterState.poise` (`{ spent, tick }`) is present only once armour has soaked or broken on a Hit; a break sets it to all spent, on the
  break's Tick. Whether the Poise has come back
  is a closed form of the Tick (`poiseLeft`): nothing steps it, so rollback and replays need nothing more.
- The rule is `spendPoise` (`src/sim/poise.ts`), called from the blade Hit and the Throwable Hit in `src/sim/combat.ts`. It emits a `Poise`
  event (`left`, `max`, `broken`, the Hit's `point`) right after the Hit.
- Tuning Data: `data/fighter.json` `poise: { resetSeconds, heavyCost }`. Absent, there is no Poise rule and every Hit Staggers.

## Feedback (render and audio only)

- A soaked Hit keeps the usual body flash and shudder (the "shrug"), and adds steel sparks at the contact point and a Block-like clang
  (0.6 strength). A break sparks and clangs at full strength.
- A soaked Heavy Blow plays no Knockdown thud.
- The Sandbox's event log shows each `Poise`.
- The HUD (`poiseGauge` in `src/play/hud.ts`): under the local Player's HP bar (none without armour), a steel shield pip per
  point of Poise, dimmed once spent, and a thin bar that fills over `resetSeconds` from the last soaked Hit (or the break) while any is spent
  (all the pips come back together when it is full). A break flashes the pips red; they stay dimmed until the bar fills.

## The armoured AI

An AI reads its **own** Poise (no Reaction Time: it knows its armour) and plays to it:

- **Soak** (a Defence plan, `soaks` in `src/controllers/ai/defence.ts`): against an Attack it sees coming, while its Poise left is more than
  `heavyCost` (so even a Heavy Blow would not break it), it does not defend. Idle and in reach, it swings back into the Attack (a timed
  Attack: no Feint or Whiff Check); otherwise it carries on with its own plan. On its last points it defends as any AI does, so it seldom lets
  its armour break; the Soak is re-planned the Tick another Hit leaves too little. `defendRate` is rolled first: a Dumb AI never defends anyway.
- A Hit its armour soaked (Poise left, not Staggered or down) does not roll `caution` to back off (`think`, `src/controllers/ai.ts`).

So an Armored Troop (3) trades one Hit per Poise cycle and Blocks the next two; a Boss (5) trades three. In 4 × 40 s Expert duels (Balanced
against an armoured Defensive), poise 3: it landed 40 Hits (25 without armour, 32 before the Soak), poise 5: 52 (22 before).

## Not yet

- A longer, distinct Stagger on a break (needs its own Motion).
- The AI does not read an enemy's Poise: it still trades into an armoured enemy as if a Hit would interrupt it. A later stage could have it
  read `poiseLeft` (Reaction Time ago) and Block or Chamber instead.
- An over-head cue of how much Poise an armoured enemy has left (the local Player's own is on the HUD).
