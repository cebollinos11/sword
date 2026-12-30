# Specials: one for every Weapon, any for any Weapon

> Since 2026-12-29 the Specials that strike are meant to kill an average enemy (60 damage), the Royal Flush only if all three rounds land in full. An AI's (any Fighter without Rage) does `aiDamage` (0.5) of the numbers below: an AI's Special is free, and a Player should survive it. The effects last a Player twice as long as below (Flurry 10 s, Life Link 16, Aegis 8, Hellfire 16), and an AI as long as before (`aiSeconds` 0.5).

Every Weapon gets its own Special (Q / R1, paid for with Rage: docs/plans/rage.md). Which Weapon has which is Tuning Data only, so the design can change
without code.

> Read first: this file, `CONTEXT.md` (**Special**, **Rage**, **Whirlwind**, **Primed Blade**, **Knockdown**, **Chain Knockdown**, **Weaponless**),
> `docs/plans/rage.md`, `docs/plans/primed-blade.md`, `docs/plans/disarm.md`, ADRs 0001, 0007, 0012, 0015, 0016, 0032, 0036, and the Lost Weapon's.
> One Stage per session. A Stage ends with `npm run typecheck` and `npm test` clean. The slow tier (`npm run test:slow`) runs once, after the last Stage.

Status: done, all six Stages built.

## Progress

- [x] Stage 1: the generic base, with today's two Specials moved onto it
- [x] Stage 2: timed effects (Flurry, Life Link, Aegis, Hellfire)
- [x] Stage 3: casts (Earthshaker, Royal Flush)
- [x] Stage 4: holds (Suplex, Hook and Fling)
- [x] Stage 5: the AI uses and answers them
- [x] Stage 6: Crescent Wave, for the Longsword

## The roster (chosen by the user)

| Wielding | Special | What it does | Family |
|---|---|---|---|
| Arming Sword | Primed Blade | The next Block catches the blade in a Bind and Disarms (built) | next blow |
| Longsword | Crescent Wave | Held for a second and let go, a right swing sends a flying arc where you aim, through everyone in line; ducked or jumped | a charge |
| Twin Swords | Flurry | X s of much faster swings with no Recovery between them | timed effect |
| Dagger | Royal Flush | 5 cards thrown in an arc | cast |
| Dagger | Life Link | X s in which the damage its blade does heals its wielder | timed effect |
| Sword and Shield | Aegis | X s in which nothing normal harms it; lava, water and an abyss still kill | timed effect |
| Rapier | Flèche | Dashes 5 m through everyone in line and ends behind them; unblockable, Cartwheeled (added later: docs/plans/rapier.md) | cast |
| Sledge Hammer | Earthshaker | Slams the ground: everyone standing within 4 m falls; jumped | cast |
| Quarterstaff | Whirlwind | As it is | its own Action |
| Halberd | Hook and Fling | Hooks an enemy and heaves it over its head to land behind; it is hurt as it lands | hold |
| Flail | Hellfire | X s with the ball on fire: unblockable, full Spin-up from the first Tick, never lost on a Chain | timed effect |
| No Weapon in hand | Suplex | Grabs an enemy, carries it up to X s, throws it: hurt as it lands, bowling over whoever it meets. Hit while carrying, it drops it | hold |

"Aegis" and "Hellfire" are working names.

## How any Weapon can have any Special

1. **One table.** `data/specials.json` holds every Special by name: its `cost` (moved from `rage.costs`), its `kind` and its numbers. A Weapon file names one
   (`special`), and `unarmed` in the same table names the one for a Fighter with no Weapon in hand.
2. **One question.** `specialOf(f, tuning)` says which Special a Fighter has now: its Weapon's with it in hand, else `unarmed`. Everything (the Actions, Rage,
   the Rage bar, the AI) asks it. No rule ever asks for a Weapon by name.
3. **A few mechanisms, not ten.** Five `kind`s cover the roster. Most new ideas become a new entry with other numbers.

| Kind | What the press does | Specials |
|---|---|---|
| `effect` | Turns on a set of flags for `seconds`. No Action, so it can be pressed mid-swing | Flurry, Life Link, Aegis, Hellfire |
| `primed` | Switches on; the next Block of a blade catches it | Primed Blade |
| `wave` | Held, winds up a right swing; let go once armed, it sends its projectile flying | Crescent Wave |
| `cast` | An Action: Wind-up, one moment where it happens (or a dash through the Release), Recovery | Earthshaker, Royal Flush, Flèche |
| `hold` | An Action that catches a Fighter, moves it and throws it | Hook and Fling, Suplex |

   The Whirlwind stays the Action it is, as a sixth kind.

4. **Effects are flags that mix.** An `effect` lists any of `swingSpeed`, `noRecovery`, `lifeSteal`, `invulnerable`, `unblockable`, `fullSpinUp`. A burning,
   life-stealing Dagger is one line of data. A flag that means nothing to a Weapon does nothing (`fullSpinUp` without a Spin-up).
5. **Motions have defaults.** Each cast and hold plays a default Motion that a Weapon may override, as the Whirlwind does. The loader refuses a Weapon that names a
   Special whose Motions it cannot play.
6. **A test holds us to it.** One test plays every Special with every Weapon from press to end. The Flail may be left out of casts and holds by a list in that
   test; effects must work with it.

Sketch (numbers are first guesses):

```json
{
  "unarmed": "Suplex",
  "specials": {
    "Whirlwind":      { "kind": "whirlwind", "cost": 50 },
    "Primed Blade":   { "kind": "primed", "cost": 50 },
    "Flurry":         { "kind": "effect", "cost": 50, "seconds": 5, "swingSpeed": 1.8, "noRecovery": true },
    "Life Link":      { "kind": "effect", "cost": 50, "seconds": 8, "lifeSteal": 0.5 },
    "Aegis":          { "kind": "effect", "cost": 50, "seconds": 4, "invulnerable": true },
    "Hellfire":       { "kind": "effect", "cost": 50, "seconds": 8, "unblockable": true, "fullSpinUp": true },
    "Earthshaker":    { "kind": "cast", "cost": 50, "motion": "Earthshaker", "shock": { "radius": 4, "damage": 10, "height": 0.5 } },
    "Royal Flush":  { "kind": "cast", "cost": 50, "motion": "FanThrow", "shots": { "projectile": "Playing Card", "count": 5, "spread": 60, "rounds": 3, "roundTicks": 23 } },
    "Suplex":         { "kind": "hold", "cost": 50, "motion": "Suplex", "by": "hands", "reach": 1.1, "arc": 45, "lunge": 0.5, "walk": 0.35, "carrySeconds": 3, "throwForward": 5, "throwUp": 3, "landDamage": 20 },
    "Hook and Fling": { "kind": "hold", "cost": 50, "motion": "Hook", "by": "weapon", "reach": 2.2, "arc": 35, "lunge": 0, "walk": 0.4, "carrySeconds": 0, "throwForward": -4, "throwUp": 2, "landDamage": 25 }
  }
}
```

## A Weapon's own Special

Asked for by the user on 2026-12-26. One Weapon may have another Special than its kind's:

- **Loot:** every Weapon found in a Run has another Special than its kind's `dungeon.loot.otherSpecial` percent of the time (50), on every tier, any of A rare enemy may also drop its own Weapon with its Special (`dungeon.loot.ownWeapon`; docs/plans/delver-troops.md, 2026-12-27).
  `data/specials.json` evenly (the Royal Flush too), but never the Suplex: the bare hands' Special (`unarmed`) is theirs alone, and the loader refuses it on
  a Weapon or a Troop. It is on the Item (`Item.special`), absent when it is the kind's.
- **Combining:** two Weapons of different Specials make one that has one of them. Pressing Combine first asks the Player which (`.inv-choice`), and the
  Intent's `combine.special` says whose slot's. An enchant keeps the Weapon's.
- **Troops:** a Prefab of `data/delver.json`, any of its Variants (which replaces its Prefab's), or a Troop of `data/battle.json` may name a `special` for its
  Weapon. The Editor's "Delver troops" panel picks a Prefab's and saves the file. An unarmed Prefab has none.
- **In the state:** a Fighter whose Weapon has its own carries it as `weaponSpecial`, which `specialOf` reads first. A running effect ends when its wielder
  changes to a Weapon with another Special, the same kind or not.

## Rules for all of them

| # | Decision (a default unless the user chose it) |
|---|---|
| No Weapon in hand | Weaponless, Disarmed and Sheathed all count. So Sheathing swaps a Player's Special for the Suplex, from the same Rage. |
| Rage spent | An effect: as it starts. Primed: when it triggers. A cast (Royal Flush): as it starts. Earthshaker, Hook and Fling and Suplex: 10 as they start (`startCost`), 40 more as they come off (the slam lands, felling someone or not; the hold catches someone), so a miss or an interruption costs the 10 (the user's rule, 2026-12-24). |
| Rage earned | None from what a cast, a hold or a Whirlwind does itself. An effect's ordinary swings earn as ever, except that no effect can pay for its own next use: nothing is earned while one runs. |
| Pressed again | Ignored while an effect runs. |
| An effect ends | At its time, on death, at a new Duel or Floor, or when its Weapon is lost or changed. Sheathing keeps it running. It is counted by the Tick, so Hit-stop does not stretch it. |
| Seen by all | Every effect shows on the Fighter for everyone, and its last second flickers. The Rage bar shows the time left to its Player. |
| Soldiers in the Crowd | Only cards and the Crescent Wave reach them, as Throwables do. The rest meets full Fighters only, as the Whirlwind. |

## Each Special

**Flurry.** Wind-up and Release play faster. While attack is held it swings again and again in the Direction last aimed, going straight from Release into the
next Wind-up, Hit or miss. A Block still Staggers it: that is the answer to it. The pace is fixed as each swing starts (kept on the Attack), or the
playhead would jump when the effect ends. Damage follows Blade Speed only within bounds (ADR 0034), so it cannot run away.

**Life Link.** Heals `lifeSteal` of the HP its Weapon's Hits really took from enemies (never overkill), up to max HP. Kicks, Punches and Throwables do not count.

**Aegis.** No damage, Stagger, Knockdown, Slow, Disarm, Block Break or hold. An Attack on it lands with a ring of gold and does nothing. Fall damage counts as a
normal source: none. **Kicks still push it**, so an enemy's answer is to kick it into the lava.

**Hellfire.** No Block stops it, a shield's included. A Chamber, ducking, distance and hitting first still work. Every swing starts at full Spin-up.

**Earthshaker.** The Weapon comes down at the end of a Wind-up of about 0.7 s. Every enemy within the radius with its feet on the ground, near the same height
and with no Wall between is knocked down, away from the wielder. In the air on that Tick, it is safe. A Block does not help. Teammates are untouched.
It can be begun in a Jump: the Weapon stays raised in the air and comes down as the wielder lands. Landing before the Wind-up is over, the wielder finishes it on the ground, so
the warning is never shorter. An AI begins one standing or in a Jump: it
leaps at an enemy the slam would not reach from where it stands (or at more of them), and now and then at one it would, and comes down with it (`leapSlam`,
`src/controllers/ai/special.ts`). It reads where and when a jumper's comes down.

**Royal Flush.** (Called Fan of Knives, and its cards knives, until 2026-12-30; it plays the same.) Three rounds (`rounds`) about 0.38 s apart (`roundTicks`, 23), each five projectiles at even angles across the spread, thrown where its wielder aims by then, like
Throwing Daggers but not taken from the Fighter's own. One Block raised as the first round leaves stops all three; a Stagger, a Knockdown or a Disarm stops the rounds still to come. They are a kind of
their own ("Playing Card"), never offered as a Throwable, with their own damage and Slow (a dagger's nearly stops its victim for 3 s, too much for five enemies at once).
A Player's crosshair on no enemy still says which way the fan flies, but it is thrown at the chest height of the nearest enemy within it, or level (`fanVelocity`, `src/sim/dagger.ts`): on the
arc to what lies behind them it passed over their heads. They home a little, in a cone (12 degrees) too narrow for the whole fan (15 degrees between cards) to turn onto one enemy.

**Suplex.** A short lunge catches the nearest enemy in front. It ignores Blocks, as a Kick does; duck under it, step back or hit first. A Jump does not help: it plucks its victim out of the air. The victim lies across the
shoulders; its carrier walks slowly and turns. Q or attack throws at once, else it throws when the time is up. Any wounding blow on the carrier drops the
victim, which lands on its feet unhurt.

**Hook and Fling.** The same rules at the Halberd's reach with no carrying: caught, up, over the head, released behind. Its Wind-up (0.67 s) begins with a tell,
`chargeSeconds` (0.2 s): the Weapon snapped back as for a Crescent Wave and held there, lighting up venom green to a flare (`holdTell`, `src/render/castView.ts`), with a
rising scrape and two pings (cue `Cast`, `hook`).

**Both holds.** The victim leaves the hold in a Knockdown in the air, marked as pushed by its thrower. So today's rules already make it bowl over whoever it
meets (Chain Knockdown), stop at Walls (ADR 0035), hurt by them (a Wall Slam, ADR 0041), fall off ledges and die in lava.

- **Landing damage is the Special's own `landDamage`**, on top of the fall's. Fall damage alone is capped at 10 of 100 HP (`MAX_FALL_DAMAGE`), too little for a
  full Special. It is dealt once, at the first Landing, and credits the thrower with the kill, which a fall does not do today.
- **Armour:** a Fighter with Poise left cannot be lifted. The attempt spends what a Heavy Blow does. A Buckler Rim resists by its chance. A Boss (Juggernaut) can so
  be thrown only once its Poise is broken.
- A Fighter that is held, or holding someone, cannot be caught. One that is down can (the user's rule, 2026-12-28): a friend Kicks one over, and it is hooked into the Lava as it falls.

**Crescent Wave.** Held for a second or more and let go, a right swing sends it where its Fighter aims. It leaves at the height of the swing: high when standing (duck), low
when crouched (jump). It cuts each enemy once and only a shield Blocks it, as the Fuma.

## Juice

What makes a Special pop, over the steady look and sound of each. All of it is Render and audio only, read from the events; the Simulation knows nothing of it.

- **Bursts** (`src/render/specialBursts.ts`): `specialMoments` turns a Tick's events into moments (`unleash`, `armed`, `launch`, `fan`, `quake`, `strike`, `grab`, `slam`), each drawn in
  the Special's own colour (`effectColours.ts`). A Tick bursts at most `MAX_STRIKES` blows. For the Player's own Special the world behind dims for 0.4 s and streaks rush in from the edges
  of the view (not with reduced motion). A quake's rings stop at the shock's radius: nothing drawn may reach further than what hurts.
- **Cost** (`src/render/burstPool.ts`): sparks, smoke, rings and flashes are two instanced draws, moved by the shader; a burst is written once and costs the processor nothing after. Add
  to these pools, never a mesh for each particle (that took a Crescent Wave from 21 draws to 135; it now peaks under 30). `motes.ts` draws the steady glow in one more.
- **The game is drawn 240 lines high**: thin or faint shapes vanish. Few, big and bright beat many and fine.
- **Sound** (`src/audio/synth.ts`): each Special is its synthesised voice, over recorded clips pitched far down (`layer`) and a driven sub-bass punch (`thump`). Each blow one lands adds a
  `SpecialHit` cue, one a Tick. Going off brings its Fighter's battle cry.
- **Camera** (`src/render/cameraShake.ts`): a Special shakes the view of whoever lets it go, and harder that of whoever it lands on.

## In the code

- **State:** `FighterState.special?: { name, until? }` replaces `primed`; `specialHeld` stays. Absent otherwise, so other states hash as they always did. `bind.ts`
  reads and clears `primed` too (`resolveBinds`: a Primed Blade that went off half way tears nothing; an early Chamber's Bind leaves it on).
- **Intent:** `whirlwind` becomes `special`. It is the same button on the wire; bump `PROTOCOL_VERSION`, since the state changes too.
- **Invulnerable** needs one gate. HP is lowered in about eight places (`combat.ts`, `step.ts`), each followed by its own Stagger or Knockdown. First move
  them behind one `wound(...)` helper with no change in behaviour, then add the rule there. A Hit of 0 damage already means a teammate's touch, so events need
  an `absorbed` flag of their own.
- **Flurry** builds on the Slow Quirk's per-Fighter Tempo (`fighterTuning`, `windUpTuning`), and on the Whiff Chain, which already skips Recovery after a miss.
- **Hellfire:** `blocksAttack` is false for an unblockable attacker; `startAttack` begins at `spinUpChargeTicks`.
- **Casts:** one `Cast` Action modelled on the Kick and the Throw, whose `releaseEnd` marker is the moment. Its shock is resolved with the Tick's contacts, its shots
  launched where Throwables are. Projectiles that are not Throwables live in their own table, looked up by the same `kindOf`.
- **Holds** follow the Bind (`src/sim/bind.ts`), which already links two Fighters: one Action with a `role` and `with`, placed after the Actions and before the
  Skeletons are solved (`holdBinds`), ended after the Tick's blows (`resolveBinds`), checked over the wire. A `Hold` Action does the same with the roles
  `Holder` and `Held`. What the Bind does not do, and is new here: it moves a body. Each Tick the victim is put where the holder's pose says, a pure function;
  held, it does not walk, collide or stand on ground. That needs an ADR, and these cases tested: two Fighters grabbing each other, two grabbing one,
  either dying, a holder over a ledge, a Door or low ceiling, a Player leaving online, the Duel ending. A teammate's blow never touches the held one.
- **With the Bind:** a Fighter in a Bind can be caught by a hold: the Bind breaks, no Weapon lost, no Rage spent. A Fighter with Aegis on is never caught in a
  Bind. An unblockable blade is not Blocked, so a Primed Blade does not catch it; an early Chamber still does. The Special button does nothing in a Bind.
- **Rage bar:** labels and on/off come from the table; add the time left.

## Stages

**1. The base.** Table, `specialOf`, Intent and state renamed, Whirlwind and Primed Blade moved over, the
every-Special-with-every-Weapon test, and in the Editor's sandbox a choice of Special for any Weapon. *Done when nothing plays differently, and the sandbox can
give a Halberd the Primed Blade.*

Result:

- `src/tuning/specials.ts` is the table: `SpecialTuning` is a union on `kind` (`whirlwind`, `primed`). A new kind is a member, an entry in `KINDS` (its parser) and in
  `specialMotions` (what its wielder must have; `checkSpecials` refuses a Weapon without, or a name nobody defines). The compiler asks for the first two and for a
  play-through in `src/sim/special.test.ts`. The Whirlwind's and the Bind's own numbers stay in `data/whirlwind.json` and `data/disarm.json`.
- `src/sim/special.ts`: `specialOf(f, tuning)` returns the Special itself (`name`, `kind`, `cost`) or null. No Weapon in hand is `f.sheathed`, which a Weaponless and a
  Disarmed Fighter always is. **While `unarmed` is absent, bare hands go by the Weapon's Special**, as before: its cost, its bar. `unarmed` in the data turns that off by itself
  (Stage 4), and gives the Flail's wielder a meter while Sheathed.
- `weaponSpecial(f, tuning)` is the Weapon's, in hand or not: what keeps a Primed Blade on while Sheathed. `specialOn(f, kind, tuning)` asks what is switched on. An
  effect that Sheathing keeps running (Stage 2) asks these, never `specialOf`.
- State `FighterState.special: { name }`; its wire check (`specialState`, `src/net/messages.ts`) refuses other keys, so an end Tick needs adding there. `stepPrimed` touches only Specials
  of its own kind; `resolveBinds` switches off (`withoutSpecial`) only what tore.
- What was used is paid by the Special the Fighter had as the Tick began (`stepRage`), as it may have been Disarmed by its end.
- The Flail is on no list: it plays both Specials well. It just names none.
- Replays are version 3 (`whirlwind` in older ones is read as `special`), the protocol 73. The AI golden test passed as recorded.

**2. Timed effects.** The `wound` helper alone in its own commit, then the four effects with looks and sounds. *Twin Swords, Sword and Shield, Flail and Dagger
change over.*

Result:

- `src/sim/effect.ts` holds the life of an effect: `stepSwitches` (last in `step`, in place of `stepPrimed`) ends the ones that are over, then answers each fresh press for both kinds that
  live on `FighterState.special`. `endEffects` alone runs once the Duel is over. State: `special: { name, until, weapon? }`; `weapon` is what it ends with, absent for one of the bare hands'.
- **Flags, not names.** `effectOn(f, tuning)` gives the running effect; a rule asks it for its flag. A new flag is a line in `EffectFlags` and in its parser (`src/tuning/specials.ts`), and one
  question where the rule is.
- **It starts** at any time but in a Bind, a Stagger or a Knockdown: it is no way out of a blow already taken (Aegis would be). An invulnerable one shakes off a Slow as it starts.
- **`wound(f, damage, tuning)` and `absorbs(f, tuning)`** (`src/sim/wound.ts`): every blow or fall goes through the first, and asks the second before it Staggers, fells, Slows or pushes. A new
  blow (an Earthshaker, a hold) must do both, and set `absorbed` on its event with `damage: 0`: sound, sparks and camera all read that. An absorbed blow lands (its swing hits it once), stops a Throwable
  that any body stops, freezes nobody, earns no Rage and heals nobody.
- **Aegis and pushes:** a Kick slides it as far as the Knockdown it would have been, on its feet, with its Action going on. A heavy blow on its Block still slides it, never breaks it. A pushed
  body stops at it (no Chain). Its own Attack Blocked or Chambered still recoils: that is no blow. A Primed Blade that Blocks it stays primed, unspent.
- **Flurry:** `AttackAction.pace`, latched in `startAttack`. Ask `swingTuning` (`mods.ts`; `fighterTuning` includes it) for the timings of an Attack, never the bare Tuning Data. With `noRecovery` a
  held attack never holds its Wind-up, and one Tick of Recovery (the last stretch of the Blade Sweep) leads into the next.
- **Beyond the plan:** a Hit from a quickened Attack Staggers as much shorter (`StaggerAction.pace`). Without it the first Hit was the last: the next came before the Stagger's end, five in a row, 100 HP
  in 2.6 s with nothing to do about it. Now the victim gets a few Ticks between Hits, enough for a Block held in the right Direction, which Staggers the Flurry. (Not so for the Dagger, whose swings are shorter
  still: it needs another number before it gets a Flurry.)
- **Hellfire:** most of its swings are Heavy Blows, so it knocks down, through Blocks, for 8 s. The strongest of the four on paper; watch it.
- **Look:** `src/render/effectView.ts`, by flag, pure in the state and the drawn Tick; colours in `effectColours.ts` (the Rage bar's too). Fire is drawn light, not a real one: another light in
  the scene would have every shader compiled again. The sandbox script "Effect" plays the picked Weapon's from start to end.
- **AI:** Stage 5.
- Protocol 74.

**3. Casts.** The `Cast` Action, Earthshaker, Royal Flush, their Motions. *The Sledge Hammer changes over.*

Result:

- **The kind:** `CastSpecial { motion, walk, shock?, shots? }` (`src/tuning/specials.ts`). What a cast does is its data, so one with both parts, on any Weapon, is a line of JSON. Projectiles that
  are no Throwables live in `data/projectiles.json`; `projectileTuning(tuning, kind)` finds either.
- **The Action:** `CastAction { name, phase }` (`src/sim/actions/cast.ts`), Wind-up, Release, Recovery by the Motion's markers. `castsNow(was, now)` is the moment: the first Tick of Recovery.
  `CastPhase` events tell its phases. The shock is resolved with the Tick's contacts (`resolveShocks`, `src/sim/shock.ts`), the shots launched where Throwables are (`src/sim/dagger.ts`, `DaggerState.shot`).
- **Starting one** (the plan was silent; as the Whirlwind): from Idle, with the Weapon in hand. Shots may also leave in a Jump; a shock needs the ground. One press is one cast. It cannot be Feinted or
  cancelled and nothing else starts meanwhile; its wielder turns, and walks at `walk`.
- **Rage is paid as it starts** and not given back, so a caster stopped in its Wind-up has lost it. (Since Stage 5 the Earthshaker takes 10 so, and 40 as it lands: Decisions, "Rage spent".) (This plan first said "at its moment".)
- **What stops it:** a Stagger, a Knockdown, a Bind, losing the Weapon, walking off a ledge. Not a Shove, nor a Hit its Poise soaks or its Aegis absorbs.
- **The shock** fells every enemy within `radius` whose feet are under `height`: Blocks, shields and Poise are no help. Aegis absorbs it; a Buckler Rim that keeps its feet Staggers. Fighters lying down, teammates and
  the dead are left alone. It runs along the ground (`shockRay`): a Wall, a shut Door, a gap, or a ledge higher than a step stops it, so it never reaches another storey. (Unlike the Whirlwind's
  blade, which passes Walls.) A blow on the wielder on the same Tick Trades with it. Whom it throws can start Chain Knockdowns, the wielder's.
- **Jumping it:** 42 Ticks (0.7 s) from the press to the moment. A Jump pressed 11 to 34 Ticks after the press clears it, tapped or held, with every Weapon; the last safe one is 8 Ticks before the moment. Someone who takes
  15 Ticks to react has 19 left. A panic jump in the first 10 lands too soon.
- **The cards** (ten to ace of hearts, `src/render/cards.ts`)**:** at most `perVictim` (1) of a round meets one Fighter, Hit or Blocked, so point blank a round is 20 HP, not 100, and all three 60; the rest stop at its body. 20 HP (8 until 2026-12-29), and a Slow of its own (0.6 for 1.5 s, `SlowState.factor`) that never weakens a stronger one.
  Blocked as Throwing Daggers are. (No Homing at first, and one round; since then three that home a little.) No pickups, none of the Fighter's Throwables spent. Soldiers in the Crowd are hit too, with no cap.
- **Rage earned:** none, by either's Hits or kills.
- **Motions:** `Earthshaker` and `FanThrow` with variants per Grip, from `tools/cast-motions/gen.mjs` (the shield's from `tools/shield-motions/gen.mjs`, run after it). All nine Weapons play both; the Flail's ball is on the
  simulated tip through a slam and rests there before it hangs (`flailChain.ts`). No Weapon is on a list.
- **Look:** `src/render/castView.ts`, by what the cast does: the warning ring and the wave end exactly at the radius that fells and follow the same `shockRay`. Its marks come from the `Shockwave` event, so a scrub in the sandbox
  feeds the last `MARK_TICKS` again. The sandbox script "Cast" plays the picked Weapon's. `CameraShake.apply` now does nothing for a Player whose system asks for reduced motion, for every shake.
- **For Stage 4:** a hold's victim falls as a shock's does: `wound`, `absorbs`, then `knockdown` with `knockedBy`. A hold on a caster should break its cast; ask `action.kind === 'Cast'`.
- Protocol 75. Whirlwind tests that used the Hammer pin it (`src/sim/whirlwindWeapons.testdata.ts`).

**4. Holds.** Hook and Fling before the Suplex: it has no carrying, so it proves the link first. Then carrying, dropping, throwing. *The Halberd and bare hands change
over.*

Result (the why is in ADR 0039):

- **The kind:** `HoldSpecial { motion, by, reach, arc, lunge, walk, carrySeconds, throwForward, throwUp, landDamage }`. `by` is `hands` or `weapon`: what the body hangs from. `motion` names a set of Motions
  (`holdMotions`: `HookReach`, `HookLift`, `HookThrow` and the victim's `HookHeldLift`, `HookHeldThrow`; one that carries has a `HeldCarry` too), from `npm run motions:holds`. One set serves every Weapon and Size, as
  the Simulation puts the body where the hands or the Head are. All nine Weapons play both; no list.
- **Where:** the clocks in `src/sim/actions/hold.ts`, all between the two in `src/sim/hold.ts` (`resolveGrabs`, `placeHeld`, `resolveSlams`, `resolveHolds`). Events `HoldPhase`, `Grab`, `HoldEnd` (`dropped` or not), `Slam`.
- **Seeing it come, in Ticks:** the hook catches from 41 to 48 Ticks after the press (0.67 s of Wind-up, the first 0.2 s its tell), the hands from 22 to 30 (0.36 s). A miss is open for 36 more, with either.
- **Avoiding it:** no Block helps. Both have one answer and one rule (`grabbable`, `src/sim/hold.ts`; the user's, 2026-12-28: until then a Jump cleared them): a Duck, crouched past half (5 Ticks from
  standing) and on the ground for as long as it catches. One in the air is caught, crouching there or not, unless their feet are more than 1.8 m up (a long Jump begun before it). (Measured before the hook had its tell, 12 Ticks shorter:) walking straight back 15 Ticks after the press escapes the hook from 1.9 m on and the hands from 1.25 m on (standing,
  they catch to 2.2 m and 1.55 m, lunge included); stepping aside gains little. Any Hit stops it, but most swings started at the press land just too late: a Thrust begun within 5 Ticks beats the hook, nothing begun after
  the press beats the hands. A Kick stops one that walks in; one that stands is only Shoved, and reaches on.
- **Who:** the nearest enemy within the arc, on the same level, with no Wall or shut Door between. Not teammates, nor whoever is crouched under it, in a Bind or in a hold (this plan first let a hold break a Bind). One that
  swings, casts, reaches out or is Staggered can be caught, which ends what it did. So can one knocked down, in any phase of it: a throw still in the air is then the new Holder's (its first Landing never comes), and a Grappling Hook's rope lets go. Soldiers in the Crowd cannot. Two that reach for each other on the same Ticks both miss, and one that two reach for goes to the nearer.
- **In a Jump** (2026-12-30; only from the ground until then): a hold begins as any Special does. The Holder flies on through the catch, the lift and the throw, its victim with it, and reaches a body's
  height down as well as up. The throw's fall counts from the ground the Jump left. One that walked off a ledge still catches nobody, and drops whom it holds.
- **What keeps its feet:** Poise left (spent as by a Heavy Blow; one that this breaks is lifted), a Buckler Rim by its chance, an Aegis always. Each is a miss for the Holder: Recovery, and no more Rage than its start cost.
- **The Holder:** turns and walks at `walk` while it reaches and carries, stands for the rest. The Suplex walks at 0.35 of a bare-handed run, a bit under a drawn walk (0.6 would have outrun a Fighter with its Weapon out). Q again, or
  attack, throws at once. Nothing else does anything.
- **The Held:** no struggling free, no being struck, no cover for its Holder. In a Duel it is up to 3 s of waiting and 60 HP, which half a Rage bar and a miss's risk are the price of.
- **It is dropped**, upright and unhurt, by any wound of the Holder (one its armour soaked the Stagger of too), its Knockdown, Disarm, Death, or a walk off a ledge. A blow its Aegis absorbs does not, nor a Shove. The Special it began as
  runs to its end whatever effect ends meanwhile.
- **The throw:** 60 HP (25 for the hook and 20 for the Suplex until 2026-12-29) on level ground, no more: the fall counts from the ground the thrower stands on, so only a drop below it adds fall damage (at most 10). Lava, water and an Abyss kill, for the thrower.
  A Wall, a shut Door and an Arena's edge stop the flight. The thrower's own body lets it pass. Its Chain Knockdowns are the thrower's; neither the Landing nor whom it bowls over
  in the air earns Rage.
- **Deviation:** `throwUp` of the hook is 2, not 4: it lets go at 2 m up, and with 4 the body hung in the air. It lands about 3.5 m behind.
- **Cameras:** the follow camera of one held or thrown stays on its Holder's ground (`followHeight`), so its Player sees both; a body swung past the camera fades (`inHoldWith`). The Holder of a hook does not see the Landing, which is behind it: it hears
  and feels it.
- **Motions with a shield** come from `tools/shield-motions/gen.mjs`, run after. The Flail's ball is on the simulated tip while a body hangs from it.
- **Look and sound:** `castView.ts` draws the Landing's cracks and dust as a small shock; `tools/hold-motions/gen.mjs` the Motions; cues `Grab`, `Heave` and a small `Quake`. First person steps out while a hold lasts, for both. Sandbox script "Hold".
- Protocol 76. A Halberd in a Whirlwind test pins it (`src/sim/whirlwindWeapons.testdata.ts`).

**5. The AI.** One table of when to use and how to answer each kind: back off from an effect, jump a shock, keep away from a grab, hit a carrier to free an ally.
An AI pays no Rage, so each Special needs a rest between uses (`aiRestSeconds`, in the AI's memory) or enemies would be invulnerable half the time. Beginner does
neither. Re-record the AI golden test.

Result:

- **The table** (`src/controllers/ai/specialTable.ts`, pure) goes by `kind` and by what the entry's data says, so a mix of flags on any Weapon plays:

| What it does | Used | Answered |
|---|---|---|
| `swingSpeed`, `noRecovery` | someone in reach; then attack held, blow into blow | keep out of reach (or throw); Chamber it; its Recovery is no opening |
| `lifeSteal` | below 65% HP, about to fight | keep out of reach, go in only on an opening, no Trade on armour |
| `invulnerable` | below 35% HP with someone near; a big blow coming; two or more on it | no blow wasted; keep away, Kick it into a hazard; fight another meanwhile |
| `unblockable`, `fullSpinUp` | at one that Blocks, or closing in | Duck, Chamber or step out, never Block |
| `shock` | two or more in the ring, or one busy or Blocking | hit first; else walk out of the ring, or Jump it; then punish |
| `shots` | two or more in the spread, or one that flees, 1.8 to 6 m off | Block as the cards leave the hand, or step across |
| a hold | on one that is busy, Blocks or is knocked down, the more so with a hazard to throw it into | hit first; else step back out of its reach, or Duck; then punish a miss |
| a hold with someone up | aim at lava, water or an Abyss, then at the victim's friends, never at its own; carry it there | a Holder with a friend of its own up is whom it fights |
| `whirlwind`, `primed` | as before (`whirlwindRate`, `primeRate`) | as before (`whirlwindRead`); a Primed Blade is Feinted at |

  An effect is kept away from until its last second, when its flicker shows. A Held enemy is no enemy to anyone until it is thrown.
- **Knobs** (`AiDifficulty`): `specialRate`, the chance per Tick at the best moment (Skilled 0.03, Expert 0.08), and `specialRead`, rolled once per use it sees (0.55, 0.85). Both 0 for Beginner, Easy, Normal and Hard (a Beginner reads 0.25 since the second pass, below).
  Aggressive uses it more, Defensive less, and a Showoff often at every level, as it did the Whirlwind.
- **Rest:** `aiRestSeconds` on every Special (4 to 22 s), counted from the end of a use, for the Whirlwind and the Primed Blade too. Half of it is still to go as a Duel begins. As the rest now spaces them, `primeRate` went up
  (0.001 to 0.008, 0.002 to 0.02).
- **Fair:** all of it is from what it saw a Reaction Time ago (`Sighting.special`, the Action). It knows how long a cast's Wind-up lasts, as a person does, and reads no Intent. An Expert is still caught now and then.
- **Memory:** `special` (its rest) and `specialReads`, both absent while unused. Protocol 77.
- **Modes:** whoever fights by the rule AI has it, by its difficulty and Style as the Whirlwind did: Duels, Teams, the party's AIs, and any Troop of Skilled or better, or a Showoff. A Troop posted on its ground uses none (it did not Whirlwind either),
  nor does the Battle pilot (Hard). A Holder never throws at its own side, so an Ally does not throw at the party.
- **Lava:** a Skilled Halberdier or Brute does throw or shock people into it: 12 Deaths in the Warband soak (`warbandSoak.slow.test.ts`), 10 of them of the party's, which the soak now counts as pushes (causes `throw` and `shock`).
- **The AI golden test passed as recorded:** it plays Easy, Normal and Hard, whose two knobs are 0 and draw no random number, so nothing was re-recorded.
- **To answer or use a new kind** (the Crescent Wave), add a member to `Answer` and `USE_RATE` and its worth to `specialTable.ts`: `shotsWorth` already judges a spread of shots by who stands in it, and `answerSpecial` (`ai/specialAnswer.ts`) is where one in flight is met.
- **Balance** (measured again on 2026-12-25; `MEASURE_AI_SPECIALS=1 SEEDS=16 FROM=9001 npx vitest run src/controllers/aiSpecials.measure.test.ts --silent=false`): Expert against Expert, each Weapon 128 Duels against the other eight, with no Special used or
  answered, and with them. A share is good to about 4 points. Before that day the same seeds gave the Halberd 16% and 23%, the Quarterstaff 20% and 15% and the Sledge Hammer 23% and 23%: they landed their shafts, and swept legs that could Block. The AI now keeps the
  Head's distance (`headKeep`) and sweeps where it suits (docs/plans/ai-behaviour.md), and the Sledge Hammer's Wind-up is 23 Ticks, not 25. The other Weapons' numbers are as they were; they win less only because those three win more, but for the Sword and Shield's damage: 22, as the Arming Sword's, not 18 (with 18 it won 27% and 26%).
  Flurry and Hellfire gain most. The Quarterstaff loses, though it hardly ever Whirlwinds: it meets the others' Specials with none of its own. A grab catches one time in six. The Crescent Wave (rest 10 s) leaves the Longsword where it was: it is made for more than one enemy.

| Weapon | Special | Wins without | Wins with | Change | Uses a Duel |
|---|---|---|---|---|---|
| Arming Sword | Primed Blade | 45% | 46% | +1 | 0.85 |
| Dagger | Life Link | 66% | 65% | -2 | 0.91 |
| Flail | Hellfire | 55% | 72% | +16 | 0.97 |
| Halberd | Hook and Fling | 48% | 47% | -1 | 0.77 |
| Longsword | Crescent Wave | 68% | 66% | -2 | 0.50 |
| Quarterstaff | Whirlwind | 39% | 30% | -9 | 0.05 |
| Sledge Hammer | Earthshaker | 50% | 45% | -5 | 0.58 |
| Sword and Shield | Aegis | 40% | 37% | -3 | 0.83 |
| Twin Swords | Flurry | 36% | 52% | +16 | 1.02 |

  By tier, no Specials (192 Duels each, before and after): the Halberd as a Beginner 21% and 36%, as a Skilled 3% and 42%, as an Expert 13% and 56%, with 38%, 65% and 74% of its Hits by its Head; the Sledge Hammer 22% and 38%, 26% and 49%, 24% and 58%
  (Head 72%, 86%, 89%); the Quarterstaff 65% and 64%, 55% and 44%, 18% and 42%, its sweeps down from 50 to 66% of its swings to 4 to 11%, landing 29 to 42% of them (an Expert's 9% before).
  In groups: 32 Delver Runs by an Expert party of three (Floors 1 and 4, before and after) went down 0.72 and 0.81 Floors a Run, with 100 and 98 party Deaths, 1 and 2 of them in Lava; the Halberd Troops dealt 23 damage a minute both times. In 8 Battles of 5 minutes a promoted Halberd Soldier's went from 33 to
  59 a minute (an Arming Sword's 39, a Longsword's 110).

**6. Crescent Wave**, for the Longsword (decided). The flight exists; new are its width (several lines swept as one, cutting each Fighter once) and its look.

Result:

**Reworked on the user's feedback (2026-12-25)**: no longer a switch. The button winds up a Right Attack and holds it (`src/sim/actions/wave.ts`, `AttackAction.wave`: the Special, the Ticks held and the Player's sight);
let go after `chargeSeconds` (1) the wave leaves with the Release, sooner nothing happens. It is aimed as a Throw is (`sightTarget`, Soldiers in the Crowd too) and flies straight on for 240 Ticks (44 m), no longer
following the ground; its wake is 10 m long, and where it breaks it shatters, with a gash of embers cooling on what it struck (`waveScar`). Protocol 81. The AI charges, aims ahead and lets go when the moment is
right (`chargeOn`), or at once with a blow on its way. What follows is as it is now, but for the balance table, which was measured on the switch.

- **A kind of its own, `wave`** (`src/sim/wave.ts`): `{ "kind": "wave", "cost": 50, "chargeSeconds": 1, "projectile": "Crescent" }`. Any Weapon can charge it, and a projectile of `data/projectiles.json` with an `arc`
  (`width`, `bow`, `tilt`, `high`, `low`) is what flies. All nine Weapons send it, the Flail too. In flight it is a `DaggerState` with a `wave` (its swing, and the `span` still flying); nothing of it is in the state
  unused.
- **Numbers:** 11 m/s for 240 Ticks (44 m), 2.4 m wide, 60 damage (20 until 2026-12-29) wherever it lands (no Hit Zone counts; the `damage` Mod does, `daggerDamage` does not), a Stagger half as long as a blade's.
- **When it leaves:** the first Tick of the charged swing's Release. Low if its Fighter is crouched past half then, else high. It costs its Rage then and there; without the Rage the charge does not begin.

| Case | The wave |
|---|---|
| Let go too soon, or the charge broken off (a Hit, a Kick) | none; nothing spent |
| Attack, block, kick or a Feint while it charges | nothing: the charge goes on |
| A swing Blocked, Chambered or Traded | has left already, and flies on. Whatever becomes of its sender does not matter |
| Swing and wave cut the same one | 88 at the torso, 102 at the head with the Longsword: a kill from full health |
| Holding on | for as long as you like |
| Walls, shut Doors, the ground (a slope or a step too) | end it at its middle, and shear off a side that meets one, the rest flying on. A low Wall stops only a low one |
| A shield held up to it | Blocks it, and all of it ends there |
| A Block without a shield | takes the damage, but the Block holds, so the swing that sent it is still Blocked |
| Aegis, Life Link, Hellfire | absorbed; heals nothing; does not get it past a shield |
| Poise, armour | as any Hit |
| Teammates | it passes through them |
| Crowd Soldiers | each across its width once. A level high one passes over the shortest Levies (under 1.45 m), as over a crouch; a low one takes them all |

- **Time to answer it** (Ticks, 60 a second, after it left; the charge comes before, the blade alight):

| Away | It arrives | Last Duck of a high one | Last tapped Jump of a low one |
|---|---|---|---|
| 3 m | 13 | 7 | 3 |
| 5 m | 24 | 17 | 14 |
| 7 m | 35 | 28 | 25 |

- **Look and sound** (`src/render/waveView.ts`, `src/audio/synth.ts`): the steel burns rose, stronger as it charges, with pulses running out to the tip, a flare as it is armed and a low beating hum. The wave is a white-hot crescent drawn along the same curve that cuts
  (`waveOffset`), with a wake, sparks and its light on the ground; it slices where it cuts and shatters where it dies, its wake and the gash fading after it. The sandbox script is `Wave`.
- **The AI** (`src/controllers/ai/wave.ts`, `waveWorth` in `specialTable.ts`): sends it at two or more in a line, at one out of reach who flees or is busy, at a lone one readily from afar (5 to 25 m; in a Battle from the 15 m it engages at) and now and then from nearer; low at one crouched or too short for a high one, never at a
  shield held up to it. It answers one by stepping off its way while there is time, else with a shield, a Duck or a Jump, by the height it sees. Within the blade's reach it answers the blade.

## The AI, a second pass (2026-12-30)

Asked for by the user: the AI Blocked Hellfire's blows and struck into an Aegis. The table of Stage 5 was right; what kept the AI from playing by it was this:

- **It noticed once or never.** A Beginner, the commonest Troop, read no Special at all, and an effect missed as it began stayed missed for its 8 to 16 s. A Beginner now reads one in four (`specialRead`, `whirlwindRead` 0.25; it still uses none).
  A running effect that was missed is rolled for again each second, and caught on to at 0.75 when it is felt: a blow of its own on an Aegis, or a Hit through its own Block (`catchesOn` in `ai/specialSeen.ts`).
- **It Blocked Hellfire even when it knew.** A mistake was always a wrong Block. Now it is a late step out. Its Chambers and its steps out had no answer to a swing let go of at full spin at once (`readSpin` now runs without a Block too), and it flips back out of one it can clear.
- **Nothing begins at an Aegis it has read:** no swing, leap, Cartwheel attack, throw, Punch, Landing punish or Whirlwind. A Kick into a hazard stays.
- **A Flurry is quicker than a Skilled or a Beginner can see coming.** They crouch behind an Overhead Block before it swings, and strike as one that they stopped Staggers (`takesCover`). An Expert sees each blow in time.
- **Crescent Wave:** it strikes the sender first if it gets there before the wave is armed, and Ducks an armed high one early where it would see it leave too late. A low one from near still catches a slow tier: it can only be Jumped once it flies.
- **Its own use:** under its Hellfire it no longer Feints or swings round a guard, and it presses on through the enemy's Recovery; no Flurry is switched on into a raised shield.

What stands as it was: Easy, Normal and Hard (golden test as recorded), the casts and holds, which were answered well when read, and the rates at which a Special is used. A Beginner still cannot get out of a Flèche: it does not Cartwheel. Protocol 107.

Against an Expert that chases it for the whole effect, each with its own Weapon's Special (16 seeds, before and after; `aiSpecialAnswers.measure.test.ts`, usage in its header):

| | Beginner | Skilled | Expert |
|---|---|---|---|
| Blows that landed on an Aegis, a use | 1.75, 0.50 | 0.63, 0.13 | 0.25, 0 |
| Hellfire's blows it stood in a Block for | 42%, 4% | 26%, 0% | 19%, 0% |
| HP lost to Hellfire | 267, 210 | 161, 103 | 222, 143 |
| HP lost to a Flurry | 247, 228 | 323, 222 | 147, 128 |
| HP lost to a Life Link | 133, 118 | 83, 75 | 72, 75 |

Expert against Expert (`aiSpecials.measure.test.ts`, SEEDS=6, FROM=9001), wins with Specials before and after: Flail 83% and 74%, Sword and Shield 28% and 35%, Twin Swords 54% and 54%, Dagger 67% and 69%.

## Open questions

1. **Dagger:** decided by the user (2026-12-24): it keeps Life Link. Royal Flush stays built, on no Weapon.
2. **Longsword:** decided by the user (2026-12-24): Crescent Wave (Stage 6).
3. **Aegis and Kicks:** may a Kick still push an invulnerable Fighter? Default: yes.

## Watch for

- **Two slow tests fail as the plan closes** (2026-12-25), both on time limits, neither loosened. The "500 Floors" soak misses its wall-clock limits on this machine even alone (slowest attempt 2367 ms of 2000), and did before the Specials (at
  `9bee8241`: mean 884 ms of 800). The immortal party's full Run (`warbandSoak.slow.test.ts`, `gen:greybox:4242`) reaches Victory after 4561 s of its 4500; before the Specials after 3961. That is one Run's luck, not slower fights: over six seeds
  (4242, 101, 777, 5, 6, 7) three missed 4500 s before and four do now, and all six together took 30633 s before and 27853 now (each cut off at 6600). Whoever owns the test must choose: more seeds, or another cap.
- The open Rear Stab pull request (388) also changes how an Attack starts: whichever lands second must re-check the other.
