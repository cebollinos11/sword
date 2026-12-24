# Specials: one for every Weapon, any for any Weapon

Every Weapon gets its own Special (G / R1, paid for with Rage: docs/plans/rage.md). Which Weapon has which is Tuning Data only, so the design can change
without code.

> Read first: this file, `CONTEXT.md` (**Special**, **Rage**, **Whirlwind**, **Primed Blade**, **Knockdown**, **Chain Knockdown**, **Weaponless**),
> `docs/plans/rage.md`, `docs/plans/primed-blade.md`, `docs/plans/disarm.md`, ADRs 0001, 0007, 0012, 0015, 0016, 0032, 0036, and the Lost Weapon's.
> One Stage per session. A Stage ends with `npm run typecheck` and `npm test` clean. The slow tier (`npm run test:slow`) runs once, after the last Stage.

Status: Stages 1 to 3 built.

## Progress

- [x] Stage 1: the generic base, with today's two Specials moved onto it
- [x] Stage 2: timed effects (Flurry, Life Link, Aegis, Hellfire)
- [x] Stage 3: casts (Earthshaker, Fan of Knives)
- [ ] Stage 4: holds (Suplex, Hook and Fling)
- [ ] Stage 5: the AI uses and answers them
- [ ] Stage 6: Crescent Wave (only if wanted: see Open questions)

## The roster (chosen by the user)

| Wielding | Special | What it does | Family |
|---|---|---|---|
| Arming Sword | Primed Blade | The next Block catches the blade in a Bind and Disarms (built) | next blow |
| Longsword | Crescent Wave (undecided) | The next side swing sends a flying arc through everyone in line; ducked or jumped | next blow |
| Twin Swords | Flurry | X s of much faster swings with no Recovery between them | timed effect |
| Dagger | Fan of Knives | 5 knives thrown in an arc | cast |
| Dagger | Life Link | X s in which the damage its blade does heals its wielder | timed effect |
| Sword and Shield | Aegis | X s in which nothing normal harms it; lava, water and an abyss still kill | timed effect |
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
3. **A few mechanisms, not ten.** Four `kind`s cover the roster. Most new ideas become a new entry with other numbers.

| Kind | What the press does | Specials |
|---|---|---|
| `effect` | Turns on a set of flags for `seconds`. No Action, so it can be pressed mid-swing | Flurry, Life Link, Aegis, Hellfire |
| `primed` | Switches on; the next fitting blow triggers it | Primed Blade, Crescent Wave |
| `cast` | An Action: Wind-up, one moment where it happens, Recovery | Earthshaker, Fan of Knives |
| `hold` | An Action that catches a Fighter, moves it and throws it | Hook and Fling, Suplex |

   The Whirlwind stays the Action it is, as a fifth kind.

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
    "Fan of Knives":  { "kind": "cast", "cost": 50, "motion": "FanThrow", "shots": { "projectile": "Fan Knife", "count": 5, "spread": 60 } },
    "Suplex":         { "kind": "hold", "cost": 50, "reach": 1.1, "carrySeconds": 3, "walk": 0.6, "throwForward": 5, "throwUp": 3, "landDamage": 20 },
    "Hook and Fling": { "kind": "hold", "cost": 50, "reach": 2.2, "carrySeconds": 0, "throwForward": -4, "throwUp": 4, "landDamage": 25 }
  }
}
```

## Rules for all of them

| # | Decision (a default unless the user chose it) |
|---|---|
| No Weapon in hand | Weaponless, Disarmed and Sheathed all count. So Sheathing swaps a Player's Special for the Suplex, from the same Rage. |
| Rage spent | An effect: as it starts. Primed: when it triggers. A cast: as it starts. A hold: when it catches someone, so a miss costs its Recovery but no Rage. |
| Rage earned | None from what a cast, a hold or a Whirlwind does itself. An effect's ordinary swings earn as ever, except that no effect can pay for its own next use: nothing is earned while one runs. |
| Pressed again | Ignored while an effect runs. |
| An effect ends | At its time, on death, at a new Duel or Floor, or when its Weapon is lost or changed. Sheathing keeps it running. It is counted by the Tick, so Hit-stop does not stretch it. |
| Seen by all | Every effect shows on the Fighter for everyone, and its last second flickers. The Rage bar shows the time left to its Player. |
| Soldiers in the Crowd | Only knives and the Crescent Wave reach them, as Throwables do. The rest meets full Fighters only, as the Whirlwind. |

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

**Fan of Knives.** Five projectiles at even angles across the spread, thrown like Throwing Daggers but not taken from the Fighter's own. They are a kind of
their own ("Fan Knife"), never offered as a Throwable: no Homing, or all five would turn onto one enemy, and their own damage and Slow (a dagger's nearly
stops its victim for 3 s, too much for five enemies at once).

**Suplex.** A short lunge catches the nearest enemy in front. It ignores Blocks, as a Kick does; dodge it, jump or hit first. The victim lies across the
shoulders; its carrier walks slowly and turns. G or attack throws at once, else it throws when the time is up. Any wounding blow on the carrier drops the
victim, which lands on its feet unhurt.

**Hook and Fling.** The same rules at the Halberd's reach with no carrying: caught, up, over the head, released behind.

**Both holds.** The victim leaves the hold in a Knockdown in the air, marked as pushed by its thrower. So today's rules already make it bowl over whoever it
meets (Chain Knockdown), stop at Walls (ADR 0035), fall off ledges and die in lava.

- **Landing damage is the Special's own `landDamage`**, on top of the fall's. Fall damage alone is capped at 10 of 100 HP (`MAX_FALL_DAMAGE`), too little for a
  full Special. It is dealt once, at the first Landing, and credits the thrower with the kill, which a fall does not do today.
- **Armour:** a Fighter with Poise left cannot be lifted. The attempt spends what a Heavy Blow does. A Buckler Rim resists by its chance. A Boss (Juggernaut) can so
  be thrown only once its Poise is broken.
- A Fighter that is down, held, or holding someone cannot be caught.

**Crescent Wave.** Switched on, the next Left or Right swing sends it. It flies at the height of the swing: high when standing (duck), low when crouched
(jump). It cuts each enemy once and only a shield Blocks it, as the Fuma.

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
- **AI:** neither uses nor answers one. It reads a quickened swing's timings rightly, but takes its Recovery, which never comes, for an opening (`openingLeft`): for Stage 5.
- Protocol 74.

**3. Casts.** The `Cast` Action, Earthshaker, Fan of Knives, their Motions. *The Sledge Hammer changes over.*

Result:

- **The kind:** `CastSpecial { motion, walk, shock?, shots? }` (`src/tuning/specials.ts`). What a cast does is its data, so one with both parts, on any Weapon, is a line of JSON. Projectiles that
  are no Throwables live in `data/projectiles.json`; `projectileTuning(tuning, kind)` finds either.
- **The Action:** `CastAction { name, phase }` (`src/sim/actions/cast.ts`), Wind-up, Release, Recovery by the Motion's markers. `castsNow(was, now)` is the moment: the first Tick of Recovery.
  `CastPhase` events tell its phases. The shock is resolved with the Tick's contacts (`resolveShocks`, `src/sim/shock.ts`), the shots launched where Throwables are (`src/sim/dagger.ts`, `DaggerState.shot`).
- **Starting one** (the plan was silent; as the Whirlwind): from Idle, with the Weapon in hand. Shots may also leave in a Jump; a shock needs the ground. One press is one cast. It cannot be Feinted or
  cancelled and nothing else starts meanwhile; its wielder turns, and walks at `walk`.
- **Rage is paid as it starts** and not given back, so a caster stopped in its Wind-up has lost it. (This plan first said "at its moment".)
- **What stops it:** a Stagger, a Knockdown, a Bind, losing the Weapon, walking off a ledge. Not a Shove, nor a Hit its Poise soaks or its Aegis absorbs.
- **The shock** fells every enemy within `radius` whose feet are under `height`: Blocks, shields and Poise are no help. Aegis absorbs it; a Buckler Rim that keeps its feet Staggers. Fighters lying down, teammates and
  the dead are left alone. It runs along the ground (`shockRay`): a Wall, a shut Door, a gap, or a ledge higher than a step stops it, so it never reaches another storey. (Unlike the Whirlwind's
  blade, which passes Walls.) A blow on the wielder on the same Tick Trades with it. Whom it throws can start Chain Knockdowns, the wielder's.
- **Jumping it:** 42 Ticks (0.7 s) from the press to the moment. A Jump pressed 11 to 34 Ticks after the press clears it, tapped or held, with every Weapon; the last safe one is 8 Ticks before the moment. Someone who takes
  15 Ticks to react has 19 left. A panic jump in the first 10 lands too soon.
- **The knives:** at most `perVictim` (2) meet one Fighter, Hit or Blocked, so point blank is 16 HP, not 40; the rest stop at its body. 8 HP, and a Slow of its own (0.6 for 1.5 s, `SlowState.factor`) that never weakens a stronger one.
  Blocked as Throwing Daggers are. No Homing, no pickups, none of the Fighter's Throwables spent. Soldiers in the Crowd are hit too, with no cap.
- **Rage earned:** none, by either's Hits or kills.
- **Motions:** `Earthshaker` and `FanThrow` with variants per Grip, from `tools/cast-motions/gen.mjs` (the shield's from `tools/shield-motions/gen.mjs`, run after it). All nine Weapons play both; the Flail's ball is on the
  simulated tip through a slam and rests there before it hangs (`flailChain.ts`). No Weapon is on a list.
- **Look:** `src/render/castView.ts`, by what the cast does: the warning ring and the wave end exactly at the radius that fells and follow the same `shockRay`. Its marks come from the `Shockwave` event, so a scrub in the sandbox
  feeds the last `MARK_TICKS` again. The sandbox script "Cast" plays the picked Weapon's. `CameraShake.apply` now does nothing for a Player whose system asks for reduced motion, for every shake.
- **For Stage 4:** a hold's victim falls as a shock's does: `wound`, `absorbs`, then `knockdown` with `knockedBy`. A hold on a caster should break its cast; ask `action.kind === 'Cast'`.
- **For Stage 5:** the AI neither uses a cast nor answers one: a Hammer AI has no Special, and stands in the ring. To answer, `castTimings` gives the Ticks left and `shockReaches` who is in reach. The AI golden test passed as recorded.
- Protocol 75. Whirlwind tests that used the Hammer pin it (`src/sim/whirlwindWeapons.testdata.ts`).

**4. Holds.** Hook and Fling before the Suplex: it has no carrying, so it proves the link first. Then carrying, dropping, throwing. *The Halberd and bare hands change
over.*

**5. The AI.** One table of when to use and how to answer each kind: back off from an effect, jump a shock, keep away from a grab, hit a carrier to free an ally.
An AI pays no Rage, so each Special needs a rest between uses (`aiRestSeconds`, in the AI's memory) or enemies would be invulnerable half the time. Beginner does
neither. Re-record the AI golden test.

**6. Crescent Wave**, if wanted. The flight exists; new are its width (several lines swept as one, cutting each Fighter once) and its look.

**Between Stages 2 and 5** enemies with a changed Weapon have no Special at all, as they lose the Whirlwind and cannot yet use the new one, and they do not
know how to answer a Player's. Styles that lean on the Whirlwind (Showoff) are duller meanwhile.

## Open questions

1. **Dagger:** Fan of Knives or Life Link? Both get built; one button means one at a time. Default: Life Link, since a Dagger wielder already throws knives. Both are built; Fan of Knives is on no Weapon until this is
   decided (the sandbox gives it to any).
2. **Longsword:** Crescent Wave was marked "?". Until it is decided the Longsword keeps the Whirlwind.
3. **Aegis and Kicks:** may a Kick still push an invulnerable Fighter? Default: yes.

## Watch for

- The open Rear Stab pull request (388) also changes how an Attack starts: whichever lands second must re-check the other.
