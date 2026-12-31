# AI behaviour: new tiers × Styles, in four playtestable Stages

> Status: Stages 1 and 2 done and their playtests passed. Stage 3 (Feel) done, waiting for its playtest; Stage 4 (Adapt) is next. Stages run in order (1 Styles, 2 Team, 3 Feel, 4 Adapt); stop for a playtest after each.
> Every Stage first reads this file, `CONTEXT.md`, ADRs 0001, 0005 and 0007, `src/controllers/ai.ts` and `src/controllers/ai.test.ts`. A Stage ends when `npm run typecheck` and `npm test` pass and the work is committed; then mark it done below and add its Result.
> The Gauntlet named below (`data/gauntlet.json`, `src/tuning/gauntlet.ts`, `floorRoster`, the Floor AI) was replaced by the Dungeon (`docs/plans/dungeon.md`): an enemy's `style` (or `"random"`) is now an Encounter's in `data/dungeon.json`, resolved by `hallRoster` and played by the Hall AI.

## Progress
- [x] Stage 1: Styles, new tiers, exploit fixes
- [x] Stage 2: Team coordination
- [x] Stage 3: Feel
- [ ] Stage 4: Adaptation

## Context
The AI (`src/controllers/ai.ts`, a single rule-based `AiController` tuned by `data/ai.json`) feels robotic and random, can be exploited, and plays badly in group fights. Exploits the user reported:
- **Bait then punish:** stepping in and out of reach makes it whiff, and you punish the Recovery.
- **Duck vs a low swing:** it Crouches under a Left or Right swing even when the attacker looks down, and a low-aimed swing hits a Crouch.
- **Held Wind-up:** hold an Attack's Wind-up and it stands there Blocking forever.

Weaknesses in the code:
- It attacks on a per-Tick coin flip (`aggression` is about 0.02 per Tick at 60 Hz).
- It reads nothing of the opponent's habits.
- Defence is all-or-nothing after a fixed Reaction Time.
- Each AI just fights its nearest enemy.
- Its play ignores the Weapon apart from reach.
- Every AI of a difficulty plays alike.

User decisions:
- Leave **Easy / Normal / Hard exactly as they are**. Add new presets, and phase the old ones out later.
- Offer **both** new difficulty tiers and a separately chosen **Style** (difficulty × Style).
- Stage order: **Style → team → feel → adapt**.
- No measurement harness: judge by playtesting.

## Ground rules for every Stage
- **Old presets stay bit-identical.** Every new knob is optional in `AiDifficulty` (`src/tuning/index.ts:256`), and `skillOf` (`ai.ts`) defaults it to off. New code draws randomness only through `chance()`, which never draws at 0 or 1, so old presets consume the same RNG stream. A **golden test**, recorded before any change, keeps them honest: AI vs AI Matches (Easy/Normal/Hard, 1 v 1 library, 2 v 2 generated arena, 1 v 3 chamber) with the `hashValue` checked at every Tick. The same technique was used in the Gauntlet Stage 1.
- **Fairness** (header of `ai.ts`): the AI uses only what a human could see, delayed by its Reaction Time.
- **Determinism and Rollback** (ADR 0001, 0005): new memory is plain data added to `AiMemory`, `save()` and `load()`, and kept small because it is copied every Tick.
- Reuse the existing helpers: `chance`, `safeMove`, `stepIsSafe`, `attackTimings`, `reach`, `aimedAt`, `goesFor`, `startAttack`, `chooseDirection`, and the test helpers in `ai.test.ts` (`vsAi`, `scriptedController`, `runControllers`, `duel`).
- This file carries the Stages and gets a Result per Stage. Add terms to `CONTEXT.md`: Style, AI tier names. Write an ADR only if Styles cross the wire in a non-obvious way.
- After each Stage, stop for a playtest.

## Stage 1: Styles, new tiers, exploit fixes
**New behaviour knobs** (old presets leave them off):
- `lowSwingRead`: Sightings gain `pitch` (it leans the torso, so it is visible: `pose.ts` `applyLook`). It never Ducks a Left or Right when the attacker's seen pitch is below `ai.duckMaxPitch`, and it re-checks the Duck plan every Tick, switching to Block if the pitch drops mid-Wind-up. Derive the threshold from the Simulation with a test that sweeps pitch against a Crouched dummy, not a guess.
- `holdBreak`: against a Wind-up held past its `windUpEnd` for more than N Ticks, it stops turtling:
  - It backs out of the attacker's reach while keeping its Block, using `safeMove`.
  - If the attacker walks after it while holding, it Kicks. They are moving, so the Kick is a Knockdown (ADR 0007).
  - Once it is out of reach, a held Wind-up is no longer a threat to sit and Block. It hovers just outside and baits (steps in and back) to draw the Release, then punishes the Recovery.
- `whiffCheck` (the bait-then-punish fix): rolled once per own Attack. In its Wind-up, if the target seen backing out of reach will be beyond reach at Release, it holds the Wind-up (closing in, as `holdUntil` already allows) or Feints into a Block instead of swinging at air.
- `pressAhead` (added later; 1 on Beginner, Skilled and Expert, absent on Easy, Normal and Hard): rolled once per Attack it defends from its own Wind-up. If its Wind-up Releases at least 10 Ticks before the attacker's can, it swings on (Outpace) whatever `preempt` rolls, rather than Feint into a Block and give up a hit it would land first. Closer calls still go to the `preempt` roll (with its 6-Tick margin).
- `punishFits` (weapon-aware): it punishes an opening only if its own Wind-up for the chosen Direction (`attackTimings`, Tempo included) lands before the opening's remaining Ticks, as read from the seen `motionTick`. Otherwise it spaces out. This stops a Sledge Hammer from "punishing" a short Recovery into a counter.

**Styles:** Tuning Data `ai.styles` in `data/ai.json`. Each Style holds multipliers on the difficulty's chances plus values for new knobs. A starting set:
- **Balanced**: no change; this is the default.
- **Aggressive**: more aggression, pressure and Chains; fewer Feints; less caution.
- **Counter**: waits for your move and punishes it, with more footwork, punish, Chambers and `whiffCheck`, and less aggression.
- **Tricky**: more Feints, Kicks, jumping Attacks and Throws.
- **Defensive**: more caution, Ducks, Chambers and `holdBreak`; less pressure.

Merge the Style into the Skill in `skillOf`, clamping chances to 0..1. Pass it as `createAiController(tuning, difficulty, style?)`.

**New tiers:** add `Beginner`, `Skilled` and `Expert` to `ai.difficulties`, the new counterparts of Easy, Normal and Hard: the same strength ladder, with every new knob on.

**Wiring the Style through:**
- `Pilot` AI in `src/controllers/lineup.ts` gains an optional `style` (absent means Balanced). `lineupAis` passes it on. `validateLineup` rejects an unknown Style.
- Lobby and net: the host's Lineup carries the Style. Validate it in `src/lobby/messages.ts`, `src/lobby/sync.ts` and the `src/net` message checks.
- Menu (`src/play/menu.ts`, `lobbyView.ts`): a Style picker beside each AI seat's difficulty, including "Random", which is resolved from the seed so every peer agrees.
- Editor sandbox (`src/editor/sandbox.ts:471`) and the tuning panel: a Style picker and the new knobs (`AI_DIFFICULTY_EXTRAS`).
- Gauntlet (`src/tuning/gauntlet.ts`, `data/gauntlet.json`): an optional `style` per enemy, "random" allowed. Moving the Gauntlet floors to the new tiers is a data change, proposed at the end of Stage 2.
- Tuning validation and the hash (`src/tuning/hash.ts`) cover `ai.styles`.

**Tests:** the golden test; one test per knob (a low-pitched Left hits an Easy AI that Ducks it, while a Beginner reads the look and Blocks it; a held Wind-up no longer pins it; a target stepping out makes it hold or Feint instead of whiffing; a hammer doesn't punish a short Recovery); `save()`/`load()` round-trips; Lineup, lobby and Gauntlet validation with Styles.

## Stage 1, Result
**Built**
- **Golden test** (`src/controllers/aiGolden.test.ts`, fixture `aiGolden.testdata.json`): Easy, Normal and Hard AI vs AI Matches (1 v 1 library, 2 v 2 `gen:greybox:5`, 1 v 3 chamber, mixed Weapons, up to 3000 Ticks each) with the Match hash at every Tick. Recorded in its own commit before `ai.ts` changed; it passes at the end of the Stage. Re-record only for a Simulation change (`RECORD_AI_GOLDEN=1`).
- **Four knobs** in `AiDifficulty` (chances 0..1, in `AI_DIFFICULTY_EXTRAS`, 0 by default in `skillOf`, drawn only through `chance()`):
  - `lowSwingRead`: rolled when it picks a Duck. Sightings carry `pitch`. A Left or Right seen pitched below `ai.duckMaxPitch` gets a Block, and a Duck turns into a Block on any Tick the look drops.
  - `holdBreak`: rolled once a Wind-up is held `HOLD_BREAK_TICKS` (15) past its held pose. It backs out of reach under its Block for 30 Ticks, then baits in 30-Tick halves: in to 0.15 m inside their reach under its Block, then out to 0.25 m beyond it, Idle there. A Release seen from out of reach leaves it Idle, and the normal opening logic punishes the Recovery. An attacker walking after it: it holds its ground under its Block until the attacker is (predicted) within `kickRange`, drops the Block for a Tick and Kicks (a Knockdown).
  - `whiffCheck`: rolled per own Attack. On the last Tick before its held pose, if the target seen backing off (carried on from when it was seen, minus its own walk-in from now) will be beyond reach mid-Release, it holds while `holdUntil` allows, else Feints into a Block.
  - `punishFits`: rolled with the `punish` roll. It punishes only if its Wind-up for the chosen Direction (Tempo included), and any step in, fits in the opening's Ticks left as seen (Recovery, Kick whiff, Stagger Motion; a Knockdown always fits). Otherwise it spaces out with `footwork`.
- **Memory**: the rolls live in the existing plans (`DefencePlan.reads`/`holdBreak`, `AttackPlan.whiff`, `OpeningRoll.fits`), so `save()`/`load()` carry them as before. The resync check (`src/net/messages.ts`) validates them, and `PROTOCOL_VERSION` is now 17.
- **Styles**: `ai.styles` in `data/ai.json` (parsed, validated, in the hash). `skillOf(tuning, difficulty, style)` multiplies the chances a Style names, clamped to 0..1. `createAiController(tuning, difficulty, style?)` takes the Style.
- **Tiers**: Beginner, Skilled and Expert copy Easy, Normal and Hard exactly and add the four knobs at 0.4 / 0.7 / 0.9.
- **Wiring**:
  - Lineup and Lobby: `Pilot.style` and the Lobby AI Seat's `style`, checked by `checkLineup`, the Lobby message check, the guest Lobby's validation and the net Lineup check. `lineupAis(…, match)` resolves `"random"` (`lineupStyle`). The Lobby has a Style picker beside each AI Seat's difficulty, and guests see "Style · Weapon".
  - Gauntlet: an enemy's optional `style` (or `"random"`), resolved in `floorRoster` from the Run seed, Floor and slot. The Floor AI plays it.
  - Editor: red and blue Style pickers in AI vs AI, a Style for Player vs AI, and a Styles folder in the tuning panel. The new knobs show in each preset that sets them.
- **CONTEXT.md**: Style; the new tiers under Reaction Time; Lineup, Seat and Floor now name the Style.

**Decided along the way (asked) and deviations**
- **Knob form**: the knobs are chances, not switches, so Styles can scale them, and all four climb the same ladder (0.4 / 0.7 / 0.9). So a Beginner can still be baited, ducked or pinned more than half the time.
- **Styles on old tiers**: any tier takes a Style, but a Style only multiplies, never sets. Easy, Normal and Hard keep the new knobs at 0 whatever the Style, and no Style touches Reaction Time, mistake rate or `jumpNav`. `Balanced` must be present and empty.
- **Random**: written `"random"` (the Gauntlet's `RANDOM_PICK`). It is resolved when a Match starts, from the Match seed and the Fighter index, so an online automatic Rematch keeps the Styles of the Match before it (its Controllers carry over), and a restart rerolls. The HUD still shows only the tier.
- **punishFits ends counted as seen**: the opponent needs as long to see the punish coming. Every Weapon still has Tempo 1 (21-Tick Wind-ups; a 30-Tick Recovery, a 29-Tick Recoil), so today every Weapon fits every Recovery and Recoil. The knob only bites once a Tempo slows a Wind-up. The test uses a Sledge Hammer at Wind-up ×2.
- **`ai.duckMaxPitch` = −1°**, from the sweep (every Weapon, 1.0 and 1.3 m, the Crouched dummy looking level or up as the AI aims): the steepest look that still hits a Crouch is −1.5° (level dummy) or −2.5° (looking up). So any visibly downward look already hits a Crouch, and an AI attacker re-aiming at a Crouch drops below it within a few Ticks.
- **whiffCheck counts its own walk**: the first version ignored it, and it Feinted at targets its walk-in would still reach.
- **Style multipliers beyond the starting set**: Aggressive also has preempt ×1.3 and footwork ×0.8. Counter has pressure ×0.5, preempt ×1.3 and punishFits ×1.4. Defensive has aggression ×0.8.
- **Defaults unchanged**: the Skirmish's AI Seat, the AI Takeover and the Gauntlet floors are still Normal and the old tiers. The Gauntlet data change waits for Stage 2.
- **Soak, not a harness** (6 seeds, best of 3): Beginner beat Easy 1/6, Skilled beat Normal 3/6, Expert beat Hard 4/6. In the library, Defensive lost to Balanced 0/4 at every tier. These only flag what to watch in the playtest.

**Playtest (`npm run dev`)**
- Skirmish: set the AI Seat to Beginner, Skilled and Expert, each with every Style and Random. Do Aggressive, Counter, Tricky and Defensive feel distinct (pressure and Chains; waiting and Chambers; Feints, Kicks, leaps and throws; backing off and Ducks)? Is Defensive too passive?
- **Bait then punish**: step in and out of reach against Skilled or Expert Counter. It should hold or Feint into a Block instead of swinging at air. Compare Normal, which still whiffs.
- **Duck vs low swing**: against Expert Defensive (most Ducks), look slightly down and swing Left or Right. It should Block. Swing level and it may still Duck. Try dropping the look mid-Wind-up too.
- **Held Wind-up**: hold an Overhead in its face. After about ¼ s plus its Reaction Time it should back out and start stepping in and out. Release while it is out: it should punish your Recovery. Walk after it holding: it should Kick you down.
- Do the new tiers feel fair (Beginner beatable, not trivially exploitable at Skilled or Expert)?
- Editor sandbox: AI vs AI with red and blue Styles, and the tuning panel's Styles folder.
- Online with two tabs: the host sets an AI Seat to a Style and one to Random. The guest's Lobby shows them, and the Match runs with no resyncs.

## Stage 2: Team coordination (`teamwork` knob)
It coordinates by observation only, reading allies' seen positions and Actions, so there is no shared memory and both peers stay in sync.
- **Flank slots:** allies on the same target are ranked by Fighter index and each takes an angle around the target (two allies about ±70°; three allies at 0° and ±115°). `footwork` aims at its slot instead of circling at random.
- **Turns and openings:** it holds its own Attack while an ally is seen in Wind-up or Release on the same target. It attacks when the target faces an ally (its back exposed, using `aimedAt`) or shows an opening.
- **No friendly fire or crowding:** it doesn't swing when an ally stands in its swing line (teammates' blades Stagger each other), and it steers apart from allies within about 1 m.
- **Target spread:** in team fights, it doesn't pile onto one enemy unless that enemy is low on HP or alone.
- Then propose Gauntlet floors on the new tiers with random Styles, as `gauntlet.json` data.
- **Tests:** in a 2 v 1 against a dummy, the two end up on opposite sides; they never Stagger each other in N seeded fights; only one is ever in Wind-up at a time when the target faces both.

## Stage 2, Result
**Built**
- **One knob, `teamwork`** (a chance 0..1 in `AiDifficulty` and `AI_DIFFICULTY_EXTRAS`, 0 in `skillOf`, drawn only through `chance()`). Beginner, Skilled and Expert have it at 0.4 / 0.7 / 0.9. The golden test passes unchanged. With the knob at 0 the AI never even looks at its allies.
- **By observation only.** It reads its allies in the same `seen` Observation as its enemies, Reaction Time ago: position, walk and Action. "Allies on its target" means each ally seen nearer that enemy than any other. It takes no plans from another AI, so humans count as allies too.
- **Flank slots** (rolled with the circling side in `think`, kept in `Strafe.flank`): the team on a target, ranked by Fighter index, takes slots about the mean bearing of the team from the target: two at ±70°, three at 0° and ±115°. `footwork` circles to its slot and stops there, instead of circling at random. It also steers clear of any ally within 1 m.
- **Turns** (rolled once per own Attack, kept in `turn` until it starts one):
  - It starts no Attack from its spacing while an ally on its target is seen in Wind-up or Release.
  - Otherwise it starts one only in its own turn window: 60-Tick windows, one per team member by rank, open for their first 30 Ticks. In its window it presses `n` times as often, so the team keeps the pace of one AI.
  - It swings at once at a target seen facing an ally on it and not itself (`aimedAt`). It still punishes openings at once.
- **No friendly fire** (same roll):
  - `keepClear`, a last check on every Intent whatever plan pressed the Attack: it never lets a Wind-up go with an ally in its swing line. The line reaches its reach + 0.4 m and spans ±90° for a Left or Right (±135° for an ally within 1 m) or ±30° for an Overhead or Thrust. It holds the same way while an ally on its target is seen Kicking it: the Kicker's leg reaches to the target, under the blade, and once the Kick sends the target flying the blade comes down on the leg. It holds the Wind-up up to 30 Ticks, counted from its end (the blow about to Release), until the ally is 0.4 m clearer and its Kick is done, then Feints into a Block. Counted from the Wind-up's start, as it first was, most of the patience went on the Wind-up itself, and in a crowd a quarter of all swings were dropped. An ally right behind the target (more than 0.3 m past it, within 0.6 m of the line) is not in the line: a blow lands once, so the target's body stops the blade.
  - With an ally beside its line it picks an Overhead or Thrust.
  - It waits while an ally is in the narrow line.
  - It tries no Chamber or Outpace with an ally near its line.
  - Played as a team, it does not Chain while others share its target.
- **Target spread** (rolled when it picks a new focus, kept in `Focus.spread`): the team is shared out in Fighter-index order. Each member takes, of the enemies within 3 m of its nearest, the one fewest before it took. An enemy below 35% of its max HP, or the last standing, counts as free.
- **Memory**: `Strafe.flank`, `Focus.spread`, `AttackPlan.team`, `turn` and `lineHold`, all plain booleans or Ticks in `save()` and `load()`. The resync check in `src/net/messages.ts` validates them, and `PROTOCOL_VERSION` is now 18.
- **Tests** (`ai.test.ts`, "AI Stage 2"):
  - The ladder, off on the old tiers, no Style scaling it.
  - 2 v 1 against a dummy: the two end up more than 120° apart in every seed (140° in practice).
  - Never two Wind-ups at once while the target faces them both, and they still land blows.
  - No teammate Hits in 8 seeded 2 v 1 fights against a Skilled enemy (many without the knob).
  - Spread over two dummies, and piling onto a low-HP one.
  - A `save()`/`load()` round trip mid-fight.
  - The resync check accepts a real team memory and refuses malformed rolls (`messages.test.ts`).

**Decided along the way (asked) and deviations**
- **Rolls per situation**, like Stage 1's: the flank slot with the circling side; the turn and swing line once per own Attack; the spread once per focus pick.
- **No Style scales `teamwork`.** It follows the tier only. It is in `AI_STYLE_KEYS`, so a Style could scale it later as data.
- **Every ally counts**, a human too: the AI waits while you swing, never swings through you, and takes the slot opposite yours.
- **Spread**: "low on HP" is below 35% of max HP; "alone" is the last of its Team standing.
- **Beyond the plan**:
  - **Turn windows.** "Hold while an ally is seen swinging" alone cannot stop two AIs starting within one Reaction Time of each other. The windows use only the Duel's Tick, which every peer and Fighter shares.
  - **Pressing `n` times as often in its own window.** Without it a team of two landed about 40% of the blows one AI does.
  - **A swing line that depends on the Direction, with Overhead or Thrust chosen beside an ally.** A single wide line stopped friendly fire but made a team of three lose 6 Matches in 20 to a single Skilled AI: it mostly stopped swinging.
- **Soak, not a harness** (20 seeds, library, Skilled with `teamwork` 1 against Skilled with it 0; teammate Hits with teamwork off → on, then team 0's wins with it on):
  - 2 v 1: friendly hits 32 → 0, won 20/20.
  - 3 v 1: friendly hits 69 → 9, won 20/20.
  - 2 v 2: friendly hits 46 → 10, won 9/20 (7/20 with it off).
  - What still gets through is four bodies in a scrum, where an ally steps into a Release already on its way. Teamwork does not make a team win more. It changes how they fight.
- **Gauntlet** (proposed and approved): the floors move to the new tiers with random Styles (`data/gauntlet.json`): Easy → Beginner, Normal → Skilled, Hard → Expert, every enemy `"style": "random"`, the boss included. Counts, Weapons, Bodies and `hpScale` are unchanged.
- **A Stage 1 test gap, fixed**: the online Gauntlet test (`src/net/gauntlet.test.ts`) built its offline reference AIs without the Match options. Their `"random"` Styles came from the default Arena's seed instead of the Run's, so its reference disagreed with the peers as soon as a Floor named `"random"`. The game was right: every peer agreed with the others, with no Desync. The reference now passes the Match options, as the session does.

**Playtest (`npm run dev`)**
- **1 v 2** (Skirmish, two Skilled or Expert enemies): they should split to either side of you instead of queueing in front. Usually only one swings at a time. The one behind you swings when you turn to the other. Compare two Normal enemies, which crowd in and sometimes hit each other.
- **1 v 3** (three Skilled or Expert): one ahead and two at the sides, taking turns. Does it feel like a group fight and still fair? Is it too passive, or too punishing when you turn your back?
- **Allies**: you plus a Skilled or Expert AI ally against two enemies. Your ally should take the enemy you are not on, keep out of your swings and never swing through you.
- **2 v 2 and 3 v 3 AI vs AI** (the Editor or a Skirmish with AI allies): do teams spread out one-on-one and pile onto a low-HP enemy?
- **The Gauntlet**: Beginner to Expert with random Styles. Floors 2, 4 and 6 are the team fights. Is the difficulty curve still right?
- **Online, two tabs**: the host sets two Expert AIs on the guest's Team, or against both Players. Play a Match with no resyncs; then a Gauntlet Run.

## Stage 3: Feel (`rhythm`, `reactionJitter`, human mistakes, `jumpStep`)
- **Rhythm:** a rolled attack timer replaces the per-Tick coin flip from spacing. The delay is a bell-ish roll (a sum of uniforms) scaled by aggression, with occasional fast double threats (step in, Attack, Chain) and pauses. The timer lives in memory.
- **Reaction jitter:** each new threat gets a rolled extra delay (0..`reactionJitter`), stored in `DefencePlan`. The `seen` buffer grows by the jitter's Ticks.
- **Human mistakes:** a mistake is now usually a *late* Block (it raises the Block a few Ticks too late) or a wrong Direction biased to the one beside the right Block, instead of a uniformly random wrong Direction. Lapses are a little likelier right after its own Attack or after being hit.
- **Idle life:** it varies its spacing, stops circling at times and takes the odd short pause.
- **Jump repositioning (`jumpStep`):** today it jumps only to leap in with an Overhead, to reach another level, or to get out while Disengaging. Circling, spacing and Stage 2's flank slots all walk. With `jumpStep` (rolled when it re-picks its circling side, like `Strafe.flank`) it may also hop to reposition:
  - **To its flank slot:** a hop that carries it most of the way to a slot that is far round the target (say more than 60° off), instead of the long walk round.
  - **Out of a pincer:** two enemies within reach on roughly opposite sides of it: a hop out sideways, so both are in front of it again.
  - **Spacing:** the odd hop in or out to its spacing, instead of a walk.

  Never from inside an enemy's reach while it is seen in Wind-up or Release, since a Fighter in the air cannot Block (a hit in the air is a Knockdown, ADR 0012). Every hop is a tap checked with `jumpIsSafe` first, as every Jump it makes is today. Old presets leave it off. Open questions for the Stage: the tier values (0.4/0.7/0.9 or lower, since hops are showy), and whether a Style scales it (Tricky up, Defensive down).
- **Tests:** with `jumpStep` 1 in a 2 v 1 against a dummy, it reaches its flank slot by a hop sooner than walking does; caught between two enemies it hops out to have both in front; it never hops with an enemy Wind-up in reach, and never where `jumpIsSafe` says no; old presets never hop to reposition (the golden test).

## Stage 3, Result
**Built**
- **Five knobs**, each a chance 0..1 in `AiDifficulty` and `AI_DIFFICULTY_EXTRAS`, 0 in `skillOf`, drawn only through `chance()` (or `random()` behind it). The golden test passes unchanged. With a knob off, the code path is the old one: the coin flip, and a `seen` buffer of Reaction Time + 1.
  - `rhythm` (rolled once per Attack from its spacing): instead of a coin flip every Tick, a beat (`Beat`). Each Tick at its spacing it adds the pace the coin flip would have pressed at (its aggression in reach, 0.6 of it stepping in, none beyond; Pressure, Disengage and taking turns scale it as before). It swings once that adds up to a bell-shaped need (3 uniforms, mean 1). At 0.15 the need has a pause of one to two beats more, at 0.2 the beat is a double threat (step in, swing, always Chain), and the mistake is a swing from out of reach once the beat comes. Only a spacing Attack uses the beat up.
  - `reactionJitter` (rolled once per enemy Attack seen coming in reach, newer than any it rolled for): noticed 1 to half its Reaction Time late, at most 6 Ticks. Until then it acts on the Observation from the Tick before it noticed (`sight`), as if nothing had changed. A Feint is a new Attack, so a late notice of one keeps the old Block a moment. The `seen` buffer grows by those Ticks.
  - `humanMistakes` (rolled once per Attack it defends): a mistake (at `mistakeRate`) is at 0.6 a Block raised 3 to 9 Ticks late (`DefencePlan.raiseAt`), else one in a Direction beside the right one, never its opposite (a Left meets Overhead or Thrust, not Right). For 45 Ticks after its own Recovery or being hit (`shaken`), mistakes are 1.5 times as likely.
  - `idleLife` (rolled with its circling side): a spacing of its own (0.15 m in to 0.35 m out, in Neutral), at 0.3 no circling for that while, and at 0.3 a pause of 15 to 30 Ticks first, never inside the enemy's reach.
  - `jumpStep` (rolled with its circling side, one hop per roll, a tap): out of a pincer (two enemies on its level within their reach + 0.3 m, more than 120° apart as seen from it, hopping sideways off the line between them), or round to its flank slot more than 20° off when the walk round is blocked (the step is unsafe, or an ally stands in the way). It never hops with an enemy Attack or Kick seen within reach + 0.5 m, using its unjittered view (as seen Reaction Time ago, even an Attack it has not noticed yet). Every hop passes `jumpIsSafe`, and on a Delver Floor `bodyTurnsToLava` (as every jumping Attack, slam and Disengage hop does): no body stands in its way, or walks into it as seen, with Lava within 0.5 m of the way on from there. `jumpArc` flies as if alone, and a Soldier held up in the air by a mate was pushed into a trough. The arc (for a pincer, its last quarter) stays 0.1 m beyond every enemy's reach and 0.6 m from every ally.
- **Tiers**: Beginner, Skilled and Expert have `rhythm`, `reactionJitter`, `humanMistakes` and `idleLife` at 0.4 / 0.7 / 0.9, and `jumpStep` at 0.2 / 0.35 / 0.5. **Styles**: Tricky ×2 and Defensive ×0.5 on `jumpStep`, nothing else.
- **Memory**: `beat`, `jitter`, `shaken`, `Strafe.spacing/still/pause/hop`, `DefencePlan.raiseAt` and `AttackPlan.double`, all plain numbers and booleans in `save()`/`load()`. The resync check in `src/net/messages.ts` validates them, and `PROTOCOL_VERSION` is now 19.
- **Tests** (`ai.test.ts`, "AI Stage 3"; `messages.test.ts`): the ladder and Style scaling; rhythm (no spacing Attack before its beat, a double threat always Chains, the coin flip's pace); reactionJitter (the Block 1 to 6 Ticks late, varying per Attack, the longer buffer); humanMistakes (late or beside, never opposite; the old random wrong Direction without it; shaken after its own Attack); idleLife (it stands and varies its spacing more); jumpStep (a hop over a Lava strip blocking its walk reaches the slot in about 60 Ticks where walking takes 111 to 146, and on open ground it walks; caught between two enemies it hops out and lands with both within 100°; no hop with an enemy Attack or Kick seen in reach, over seeded 1 v 1 and 1 v 2 fights; on a pier over Lava it never hops off sideways, while on open ground it does); a `save()`/`load()` round trip mid-beat, mid-late-notice and shaken; the resync check accepting real memory and refusing malformed new fields.

**Decided along the way (asked) and deviations**
- **Stage 2's playtest passed** with no notes.
- **reactionJitter** is a chance, not a size: on the ladder, late by 1 up to half its own Reaction Time. **Capped at 6 Ticks** (asked, after the soak): uncapped, Beginner's notices ran up to 12 Ticks on top of 0.4 s, and Beginner with every feel knob won only 57/160 against its plain self. Leave-one-out pinned it on the jitter.
- **jumpStep** tiers at half the ladder (0.2 / 0.35 / 0.5), Tricky ×2, Defensive ×0.5.
- **No spacing hops** (asked): a tap carries it at walk speed (1.7 m in 41 Ticks), then lands, cannot Block in the air, and the enemy meets its Landing. With them, Expert won 14/40 and Skilled 15/40 against themselves without feel; without them, 23/40 and 22/40.
- **Flank hops only when the walk round is blocked** (asked): on open ground a hop reaches the slot later than walking (81 vs 73 Ticks in a 2 v 1, 127 vs 112 in a 3 v 1), so the plan's "sooner than walking" test holds only where walking is blocked. The test uses a Lava strip.
- **The beat counts pace, not Ticks**: a beat set in Ticks ignored a change of tactic or range on the way, and was reset by any other Attack (a punish, a Chain). It threw away progress a coin flip never has, and Skilled attacked 15% less and won 12/40.
- **The jitter is its own memory (`jitter`), not in `DefencePlan`**: while it is late there is no Attack in its sight, so no plan to carry it.
- **Stage 1 and 2 tests on the new tiers** (lowSwingRead's Beginner, the no-friendly-fire Skilled teams) now turn the feel knobs off (`NO_FEEL`). They test their own knobs. With a feeling enemy, a team of two lets 0 to 3 teammate Hits through in 20 seeds whether its own feel knobs are on or off: the Stage 2 scrum residue.
- **Soak** (library, best of 3, sides alternating; feel on = the tier as shipped, feel off = the same tier with the five knobs at 0):
  - Feel on against feel off: Skilled 44/80, Expert 41/80, Beginner 33/80.
  - Against the old counterpart (feel on / feel off): Expert vs Hard 20/40 / 19/40, Skilled vs Normal 15/40 / 16/40, Beginner vs Easy 75/200 / 90/200.
  - Beginner still trails a little (about 7 points, 1.5 SD). Leaving out each knob in turn (160 seeds vs Easy) lands between 33% and 44%, within noise. No single part does it. If the playtest finds Beginner too weak, lower its `rhythm` or `reactionJitter`.
  - Rhythm alone keeps the coin flip's pace (Skilled 20/40, Beginner 61/120, the same number of Attacks).
  - Hops in team fights: 2 v 2 wins 26 → 28/30; in a 1 v 2 it survived 12% longer.

**Playtest (`npm run dev`)**
- Skirmish against Beginner, Skilled and Expert, each with Balanced and Tricky (most hops) and Defensive (fewest). Does it feel less robotic?
  - **Rhythm and pauses**: its Attacks from spacing should come in uneven beats, sometimes a pause, sometimes a quick step-in swing and Chain, not a steady random drip. Does it still feel threatening?
  - **Late Blocks**: now and then its Block goes up a moment late, or it Blocks the Direction beside yours (never the opposite). Is it likelier just after it swings or is hit? Feint against it: does a late notice sometimes keep the old Block?
  - **Idle life**: it stands still for a moment, stops circling, drifts in and out of its spacing.
- **Hops**: with an AI ally against one Skilled or Expert Tricky enemy, get that enemy between you and your ally: it should hop out sideways so you are both in front of it. In 2 v 1 against you, an AI whose way round to its flank is blocked (a ledge, Lava, an ally) should hop round. It must never hop while you swing at it in reach, and on a Generated Arena with Lava or ledges a hop should never land it in danger.
- **1 v 2 and 1 v 3** with Skilled and Expert: does the feel make group fights more natural, or messier?
- **Beginner** against Easy: is Beginner still beatable but not hopeless, and not weaker than it should be?
- **The Gauntlet**: Beginner to Expert with random Styles. Is the difficulty curve still right?
- **Online, two tabs**: Expert AIs on both Teams, a Match with no resyncs, then a Gauntlet Run.

## Stage 4: Adaptation (`adapt` knob)
- **Habit memory per enemy:** decaying counts of the attack Directions it saw, the Block Directions held, held Wind-ups, and stepping out after it began a Wind-up (baiting). It is kept across the Duels of a Match: the `observe()` new-Duel reset spares it. A Gauntlet's Floor AI carries it from Floor to Floor.
- **Use:**
  - Defence: it Blocks the predicted Direction a little sooner, while still needing to see the Attack.
  - Offence: it favours the Direction the enemy Blocks least.
  - Against a baiter: more `whiffCheck` and less `preempt`.
  - Against a Wind-up holder: it uses `holdBreak` sooner.
- **Tests:** against a scripted always-Overhead attacker, its Block success rises over a Duel; against a scripted always-Block-Left player, its attacks shift away from that Direction.

## Close footwork (`closeFootwork` knob)
Once engaged, the AI used to move only along the line between the two Fighters: it stood still through its own Wind-up and Release in close, held a Block planted, and backed straight out of Recovery. `closeFootwork` (0..1, a share of a walk; Beginner 0.4, Skilled 0.7, Expert 0.9; 0 on Easy, Normal and Hard, so the golden test holds) moves it across the line:
- **Swinging in close** (`swingStep` in `ai/attack.ts`, Wind-up and Release once it no longer walks in): it steps into the cut at `SWING_SIDESTEP` (0.5): a Right sweeps toward its left, so it steps left; a Left, right; an Overhead or Thrust, the side it circles. The body's way adds to the blade's (Blade Speed is world space). Its facing keeps tracking the target, so the swing arcs round it, and a step that would take it past its reach less `REACH_KEEP` (0.15 m) is pulled back in. A flail spin still stands its ground.
- **Under a Block** (`defend`, the plain Block plan, once the Block it means is up and it is on the ground): it slips sideways the side it circles at `BLOCK_SIDESTEP` (0.5). A mover can be Kicked down, which is fair counterplay.
- **Backing out of Recovery** (`caution`): it veers off the line the side it circles at `RECOVERY_SIDESTEP` (0.6).
Each step goes through `safeMove`. It draws no random numbers and keeps no memory, so `save()`/`load()` and the protocol are unchanged.

## Blind spot (`ai.sight`)

Players found an Expert too robotic: dueling one Player, it spun 180° to Block a dagger a second Player threw from behind, then turned back. The AI saw all round. Now, with `humanMistakes` (Beginner, Skilled, Expert), it sees an enemy act only within `ai.sight` (100° either side of where it faces, a 200° view like a person's; `data/ai.json`, an Editor slider in the AI panel). What it does not see it does not answer: an Attack or a Kick from behind neither turns it (`chooseFocus` takes no aggro from it) nor is defended (`defence` in `ai.ts`), and a Throw from behind it neither Blocks nor sidesteps (`dodgeThrow`). If it turns and sees the Wind-up in time, it answers as before. The check is `inSight` (`src/controllers/ai/context.ts`). It draws nothing, and Easy/Normal/Hard see all round as before (golden test unchanged). A Quirk may widen it for its Troop: the Watchful Quirk (`"sight": 160`, a Quirk's own `sight` part) is on every Boss and the Dancing Swords, so only an enemy straight behind them, within 20° of their back, goes unseen. Not covered: an enemy Whirlwind, which it still reads all round. Tests: `aiThrowables.test.ts` ("a Throw it cannot see") and `ai.test.ts` ("an Attack it cannot see").

**The edge of its sight (`ai.focusSight`).** The blind spot had a hard edge: an Attack 99° round was read with full Reaction Time, one 101° round not at all. Now, with `humanMistakes`, it sees sharply only within `ai.focusSight` (60° either side; `data/ai.json`, an Editor slider beside `sight`). An enemy Attack from further round, between that and its sight (`ai.sight`, or its Quirk's), it notices late: by 0 Ticks at 60°, rising evenly to `edgeTicks` at the edge of its sight. `edgeTicks` is what its `reactionJitter` late notice could be at most (half its Reaction Time, at most JITTER_MAX, 6), whether or not it has the knob. The delay rides the late notice in `sight` (`ai/sight.ts`, `edgeLate`): the notice is the later of the jitter's roll and the edge's delay, so it draws nothing new. The angle is taken from where it faces now to where the attacker stood Reaction Time ago, like `inSight`. An Attack beyond its sight gets no delay, as it is not answered anyway (if it turns, it sees it at once). The `seen` buffer keeps `edgeTicks` more Observations when the AI has no jitter. An Expert (Reaction Time 10 Ticks, so 5 at most) Blocks an Overhead from 90° 4 Ticks later than before, a Watchful one 2 later; one within 60° as before. Not covered: Kicks and Throws, which have no late notice to ride. Easy/Normal/Hard are unchanged (golden test). Tests: `ai.test.ts` ("the edge of its sight").

Not seen is not known, for its focus too (`chooseFocus` in `src/controllers/ai/team.ts`). An enemy walking up behind it used to become its focus once SWITCH_MARGIN nearer, and it spun round to face one it could not have seen. Now, with `humanMistakes`, it takes as a new focus (nearest, spreading out or ganging up) only an enemy it sees or hears: within its sight, or within HEAR_RANGE (1.2 m) all round (`known`). Its focus it keeps tracking wherever it walks; if it knows of no enemy at all, it falls back on all of them. And hit from behind (its HP dropped and no enemy it sees could have done it), it turns to look: the enemy it guesses hit it (`unseenHitter`: within that enemy's own reach, or Throwing at it, outside its sight, one swinging, Kicking or Throwing before the nearest) becomes its focus for AGGRO_TICKS. `chooseFocus` runs before `think`, so a cautious Disengage rolled on that Hit backs away from the hitter, not into it. Both draw nothing and keep no new memory (`lastHp` is still last Tick's when `chooseFocus` runs). Tests: `ai.test.ts` ("an enemy it cannot see").

## Not its fight (`swingsAt`, `kicksAt`)

In a 2v2 the AI also answered every enemy Attack within `THREAT_REACH` (and its focus's from anywhere), and froze for every Kick within `kickRange`, whoever it was aimed at: a swing at its partner raised its Block and cost it its own turn. Now, with `humanMistakes` (Beginner, Skilled, Expert), `defence` (`ai.ts`) answers an Attack only if it is meant for it or could reach it (`swingsAt`, `src/controllers/ai/defence.ts`): aimed at it (`aimedAt`, the 0.6 m throw line), or it stands where the blade sweeps, judged as `allyInLine` judges its own swings: within `LINE_MARGIN` (0.4 m) beyond the attacker's `swingReach` (a Thrust's `THRUST_REACH` further), and within 90° of the attacker's facing for a Left or Right, 30° for an Overhead or a Thrust (135° and 90° within `CROWD`). It errs toward defending: a Left at the ally just beside it sweeps through it too, so it Blocks that. The same test holds for its focus's Attack (normally aimed at it anyway); a focus beyond reach still counts when aimed at it, as it steps in. A Kick it freezes for only when aimed at it (`kicksAt`, `aimedAt`): the leg sweeps narrow. It draws nothing, and Easy/Normal/Hard answer every Attack and Kick in reach as before (golden test unchanged). Not changed: the `reactionJitter` roll in `sight` still notices any enemy Attack within `THREAT_REACH`, so a swing at its ally may still make it notice later. Tests: `ai.test.ts` ("an Attack or a Kick at its ally").

## Keeping enemies in view (`keepInView` knob)

With a blind spot, being flanked matters: an enemy at its side or behind it can now hit it unseen. A skilled fighter steps so every enemy near it stays in front. `keepInView` (0..1; Skilled 0.6, Expert 0.9; 0 on Beginner, who realistically gets surrounded, and on Easy, Normal and Hard, so the golden test holds) is rolled once per circling side, the first time it is in a pincer (`Strafe.view`, null until then, so a Duel with one enemy costs no roll and plays as before). A pincer (`pincerOf`, worked out each Tick in `orient` as `ctx.pinch`, never kept) is any enemy other than its focus, on its level and standing, within that enemy's reach plus 2.5 m, seen more than 60° off the line to its focus; holding a flank slot with allies (`teamwork`), it keeps the slot and minds no pincer.

Rolled, it steps out of it (`unpinch`): of 16 ways round that are `safe`, the one that, 12 Ticks on (every enemy carrying on as seen), leaves the enemy seen furthest off the line to its focus least beyond 45° of it, each metre off the distance it means to keep from its focus counting as 0.6 radians (34°) more: in practice back and away from the two, so both end up in front of it, or the second stands behind the first. Its circling side follows the way it steps. No way that does better than standing still, it does what it did before. Circling and an enemy team's flank slots (±70° round their target) used to undo it: the flanker just walked round with it. So, as a good fighter does, it keeps at it through the fight, not only in footwork (which a 2v1 reaches only some 6% of the time), each move still through `safe`/`safeMove`:
- **Footwork** (`footwork`): at its full `footwork` (even in Pressure, a still idle life or a pause), keeping its spacing.
- **Under a Block** (`defend`), and **in its own Attack's recoil off a Block** (a Stagger it can walk through, `defend` and `inProgress`): at its full `footwork`, keeping its distance to its focus (in the recoil with no Attack to defend, its focus's reach plus `HOVER_MARGIN`), instead of slipping across the line or backing straight out.
- **Swinging in close** (`pressOn`, Wind-up and Release once it no longer walks in): at its `closeFootwork`, keeping its focus in its reach less `REACH_KEEP`, instead of `swingStep`.
- **Its Recovery, not Chaining** (`pressOn`): at its full `footwork`, out of its focus's reach, instead of `caution`'s back-out.

An Expert against two Skilled AIs that fight it (1800 Ticks, 12 seeds, the Ticks both stand within 4 m of it) has one of them out of its sight 50% of the time without it and 24% with it (two Experts: 52% and 27%), and starts as many Attacks (about 150 without it, 170 with it) and lands about as many Hits. It draws nothing beyond that one roll. Tests: `aiKeepInView.test.ts`.

## Mistake rates of Skilled and Expert (2026-12-22)

Delver players found fencing too slow and too hard on the last Floors, against enemies that Block and reply too well. So `mistakeRate` went from 0.18 to 0.35 for Skilled and from 0.04 to 0.12 for Expert (the user's numbers). Beginner keeps 0.4. Skilled and Expert no longer share this number with Normal and Hard (0.18 and 0.04), which are unchanged. It holds wherever the tiers play, Duels too, not only on a Floor.

## Bracing for a Kick (`kickBrace` knob, 2026-12-23)

Once Kicks reached further and followed their target (docs/plans/kick-mechanic.md), enemies were knocked down too easily. Two reasons: the AI saw a Kick coming only within `ai.kickRange` (1 m), when one walked in with reaches 2.45 m; and a Beginner's Reaction Time (24 Ticks) is about as long as a Kick takes to land (19 to 31 Ticks).

`kickBrace` (0..1; Beginner 0.4, Skilled 0.6, Expert 0.8; 0 on Easy, Normal and Hard, so the golden test holds) is rolled once per Kick aimed at it within `KICK_REACH` (2.5 m) that it can see. Rolled, it stops moving once the Kick is `KICK_READ_TICKS` (12, or its Reaction Time if sooner) old, so it is only Shoved (`bracesForKick`; memory `kickBrace`). On a miss it does as before. `defendRate` 0 (Dumb) never braces, nor does a shield-bearer, which any Kick knocks down. Tests: `aiKickBrace.test.ts`.

A kicker that walks in and Kicks an AI with a sword from 1.1, 1.5 or 2 m (12 seeds each) knocks it down with this share of its Kicks:

| | before | with `kickBrace` |
|---|---|---|
| Beginner | 88 to 93% | 55 to 66% |
| Skilled | 26 to 53% | 15 to 20% |
| Expert | 22 to 45% | 6 to 9% |

## The Head's distance (`headKeep` knob, 2026-12-25)

`pressOn` walked every Weapon in to a metre through its Wind-up and Release. A Halberd's Head lands on a standing body at 1.6 to 2.1 m from the side, 1.9 to 2.2 Overhead and 1.4 to 2.2 with a Thrust, and a Sledge Hammer's at 1.0 to 1.4, 1.3 to 1.5 and 0.9 to 1.7, so an Expert landed 94% of a Halberd's Hits and half of
a Hammer's with the shaft (0.3 and 0.25 of the damage). `headKeep` (0..1; Beginner 0.3, Skilled 0.75, Expert 0.9; 0 on Easy, Normal and Hard, so the golden test holds) is how well it keeps the Head's distance instead (`ai/head.ts`):
- **The band** (`headBand`), per Direction: from the shaft's end to the tip (`length` and `head`), plus what the arms and the target's body add, the same for every Weapon, times its Size's height. `ai/head.test.ts` checks it against the Simulation. A Weapon that is all Head (every sword, the Dagger, the Quarterstaff) has no band and plays as
  before; the Flail keeps its own rule (`ballBand`).
- **The distance** (`swingAt`): `headKeep` of the way from the old metre to the middle of the band. A poor judge stands too near: a Beginner still lands most of a Halberd's Hits with the shaft.
- **Its steps** (`headStep`): in when too far, back when too near, through its Wind-up and Release, still across the line into the cut (`closeFootwork`). It stands within 0.1 m of its distance and slows as it nears it, so it does not shuffle. From an enemy backing off it reckons where that is by now. It steps back only with room (`roomBehind`): safe ground,
  nothing deadly within a Kick's Slide behind it, no ally close behind; else it stands and swings on. It never holds an Attack or a punish back for being too near.
- **The Direction** (`headLands`): at the chance `headKeep`, one whose Head lands from where it stands, else a Thrust, whose Head lands nearest. A Halberd up close mostly Thrusts.

It draws only as it picks a Direction with such a Weapon, and keeps no memory. Results: docs/plans/specials.md. Tests: `ai/head.test.ts`, `aiHeadKeep.test.ts`.

## Stomping an enemy lying down (`stompRate` knob, 2026-12-28)

`stompRate` (0..1; Beginner 0, Skilled 0.05, Expert 0.25; 0 on Easy, Normal and Hard, so the golden test holds) is rolled once per Knockdown of its target that it could Stomp (`stompDowned`, `ai/stomp.ts`): Idle, the foot lands before the target gets up (counted from what it saw a Reaction Time ago, with the walk there), safe ground up to the body, and no other enemy on its feet near enough to punish it. Rolled, it walks up to the body and Kicks; else it swings at the target as before.

The Styles Aggressive and Tricky double it, Reckless and Showoff triple it. They are plain multipliers with no `min`, so a Beginner Stomps in no Style. The roll is in its memory (`AiMemory.stomp`, protocol 92). Tests: `aiStomp.test.ts`.

## Stabbing back at an enemy behind (`rearStabRate` knob, 2026-12-31)

`rearStabRate` (0..1; Beginner 0, Skilled 0.1, Expert 0.3; 0 on Easy, Normal and Hard, so the golden test holds) is rolled every Tick it is free to Attack with an enemy behind it that a Rear Stab would reach (`stabBack`, `ai/rear.ts`): on its feet and on its level, not guarding against a Thrust nor with a shield toward it, and no teammate in the blade's way. It then presses attack with back held, and the Simulation turns its back onto the enemy; it stands still until the stab is over. No Style gives it to a tier at 0.

The rate is high because the chance is short: in a 1v3 an enemy is behind it for about 15 Ticks at a time, and it is free for only some of them. It draws nothing with no enemy behind it. From behind a raised shield the plan holds the press while the shield comes down (`AttackPlan.rear`, protocol 113). Tests: `aiRearStab.test.ts`.

One side with the knob against one without, both immortal, mixed Weapons, 12 seeds of 40 s: Rear Stabs a minute (landed / made), and damage dealt and taken a minute with it and without:

| | a minute | landed / made | dealt (without) | taken (without) |
| --- | --- | --- | --- | --- |
| Skilled 2v2, 0.1 | 0.5 | 2 / 4 | 397 (388) | 456 (461) |
| Expert 2v2, 0.3 | 1.0 | 2 / 8 | 428 (426) | 453 (420) |
| Skilled 1v3, 0.1 | 2.4 | 5 / 19 | 140 (91) | 660 (623) |
| Expert 1v3, 0.3 | 2.9 | 8 / 23 | 120 (102) | 564 (490) |

None hit a teammate. So few seeds do not tell the damage apart from chance: it is there for how they fight, not to make them stronger.

## Sweeping legs (`legSweepRate` knob, 2026-12-24)

**Changed on 2026-12-25: far fewer sweeps, and only where one suits.** At the rates above an Expert swept with 80% of its Attacks, most of them the punish after a Block, and 8% landed: a side swing takes 29 or 30 Ticks to land and a recoil off a Block lasts 29, so the
enemy was free to Block it (a Thrust takes 23). Now the AI sweeps, at the same `legSweepRate`, only when `sweepOdds` (`ai/sweep.ts`) says one suits: an enemy at most 0.3 m beyond its reach, on its feet and on the ground, that stands free (Idle, or in a Block it swings round),
or is committed (a missed Kick, a cast) for as long as the side swing takes to land, counted from what it saw a Reaction Time ago. Never in a recoil off a Block, nor in a plain Recovery (too short), nor in a Chain. The sweep is part of its plan for the Attack (`AttackPlan.sweep`, protocol 79),
so its other side swings aim at the chest again. Numbers in docs/plans/specials.md. What follows is how it was first built.

The Quarterstaff's Hits knock down only from a Left or Right swing on the legs (`heavyBlow.legSweep`), and the AI aims at the chest, so it all but never knocked anyone down. `legSweepRate` (0..1; Beginner 0.5, Skilled 0.65, Expert 0.8; 0 on Easy, Normal and Hard, so the golden test holds) is rolled as it picks an Attack's Direction (`chooseDirection`): rolled, it picks a Left or a Right the target does not guard. Above 0, every Left or Right it swings from the ground at a standing Fighter looks down at the legs through Wind-up and Release (`aim`, `sweeping`; no memory), but for a Chamber, which must meet the blade. With an ally beside its line it still picks an Overhead or a Thrust. Tests: `aiLegSweep.test.ts`.

A Quarterstaff AI against an Arming Sword AI of its own tier, 40 seeds of 40 s, both immortal, without the knob and at 0.8:

| | Hits | Knockdowns | damage dealt | damage taken |
|---|---|---|---|---|
| Beginner | 312 → 350 | 2 → 146 | 4874 → 4130 | 3551 → 3354 |
| Skilled | 324 → 419 | 5 → 138 | 4923 → 4913 | 4164 → 3445 |
| Expert | 282 → 238 | 1 → 103 | 5168 → 2784 | 5059 → 5295 |

An Expert deals less to an Expert: that one likely reads the low look and Blocks where it would have Ducked into a head Hit (`lowSwingRead`). A rate of 0.4 costs as much, so a lower rate does not win it back.

## Verification (each Stage)
- Run `npm run typecheck` and `npm test` (vitest), including the golden test proving Easy/Normal/Hard unchanged.
- Run the new behaviour tests in `src/controllers/ai.test.ts` (and `floorAi.test.ts` and the lineup and lobby tests where touched).
- Playtest with `npm run dev`:
  - Skirmish against each new tier × Style.
  - Retry the three exploits (Stage 1).
  - Fight 1 v 2 and 1 v 3, and play the Gauntlet (Stage 2).
  - Play online with two tabs to check both peers' AIs agree through Rollbacks.
- Commit and push each Stage to the working branch, then stop for feedback.
