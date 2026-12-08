# Throwables: implementation prompt

Paste this into a new session once per Stage of `docs/plans/throwables.md`. It does the next unfinished Stage, then stops for a playtest.

```
Implement the next Stage of docs/plans/throwables.md. Read the whole plan first, including the
Results of earlier Stages (they override anything older in the plan), then CONTEXT.md (Throwing
Dagger, Throw, Slow, Knockdown, Block, Block Impact, Motion, Motion override, Pose Key, Guard,
Weapon, Relic, Item, Inventory, Troop, Style, Quirk, Reaction Time) and ADRs 0001, 0005, 0008,
0012, 0017, 0031 and 0032.

Then read the code the Stage builds on. Always: src/tuning/throwables.ts, data/throwables.json,
data/dagger.json, src/sim/dagger.ts, src/sim/combat.ts (findDaggerContacts, resolveDaggers),
src/sim/actions/throw.ts, src/sim/mods.ts (daggerCapacity, withThrowable), src/sim/state.ts
(FighterState.throwable, DaggerState) and src/sim/throwables.test.ts. Per Stage:
- Stage 2 (looks and Motions): src/render/daggerView.ts (in hand, in flight, stuck, Blocked and
  deflected, embedded in a body), src/render/fighterView.ts and renderer.ts, data/motions/throw.json,
  throwspear.json, throwfuma.json, src/editor/ (how Motions are authored, saved and previewed in the
  sandbox), src/play/hud.ts (the dagger pips), src/play/icons.ts, src/audio/cues.ts and synth.ts.
- Stage 3 (Duel selection): src/play/menu.ts, src/controllers/lineup.ts, src/sim/match.ts
  (MatchConfig, how a Fighter's Weapon and Size reach createInitialState and each Duel's start),
  src/net/messages.ts and session.ts (the Lobby, hello, Lineup), src/editor/sandbox.ts.
- Stage 4 (AI): src/controllers/ai.ts, ai/throwing.ts, ai/defence.ts (dodgeThrow), ai/whirlwind.ts,
  ai/jumping.ts, ai/team.ts (clearLine), data/ai.json (Quirks, Styles), aiQuirks.test.ts,
  aiWhirlwind.test.ts and the AI golden test.
- Stage 5 (Delve and Troops): src/sim/inventory.ts, src/sim/delverLoot.ts, src/tuning/dungeon.ts,
  src/tuning/delver.ts and data/delver.json (Prefabs, Variants), src/tuning/battle.ts and
  data/battle.json (Troops), src/sim/delverRun.ts, src/play/inventoryView.ts, inventoryScreen.ts and
  loot.ts, docs/plans/delver-troops.md and loot-rarity.md, and CLAUDE.md's note on testing the
  Delver generator in the Map Editor and the AI check.

1. Find the next Stage: the first unticked box under Progress in the plan. Do only that Stage.
2. The Decisions in the plan are fixed (the user's answers). Items marked (default) may be changed
   only for a good reason, written down in the Stage's Result. If the Stage cannot be built as
   written, take the smallest deviation that keeps the Decisions and note it; if it would change a
   Decision, stop and ask.
3. Nothing may change for a Fighter carrying Throwing Daggers: its state carries no new field, no
   hash moves, the AI draws no new random number unless a Spear or a Fuma is in play, and every
   existing test passes unchanged (the AI golden test above all). Everything drawn or heard is a
   pure function of the Simulation's state (no Math.random, no wall-clock time, nothing kept between
   frames that a Rollback or scrubbing would leave wrong), as daggerView.ts already does.
4. Build the pure parts test-first. Reuse what exists before writing new code (the dagger's views,
   sounds, AI reads), and match the repo's comment style and domain words (CONTEXT.md: Throwable is
   the kind a Fighter carries; internal names stay `daggers`, per ADR 0032).
5. Stage 2 specifics: the Spear is a wooden shaft with an iron head, flying point first and pitching
   down along its arc; the Fuma a four-bladed star around a ring, flying flat and spinning fast;
   both built from primitives. Each shows in the off hand from the Wind-up's start, as the dagger
   does. Author real poses for ThrowSpear (an overhand javelin throw: the shaft held back level over
   the shoulder, a step into it) and ThrowFuma (a wide side-arm whirl, the star held flat by the
   hip): keep the 1.2 s Wind-up and the markers, keep the Guard links, and keep it the off (left)
   hand that throws. The HUD pips show the carried kind. Sounds: reuse and pitch the dagger's (a
   heavier whoosh and thunk for the Spear, a looping whirr for the Fuma while it flies).
6. Run `npm run typecheck` and `npm test` until both are clean, and `npm run test:slow` if the Stage
   touched src/sim, src/net or src/controllers. The fast suite takes about 8 minutes: run it in the
   background.
7. For a Stage that draws or sounds something: run `npm run dev` and, with Playwright, open the
   Editor's sandbox with a Fighter carrying each Throwable. Throw each at a standing, a walking and
   a Blocking target, a shield-bearer, and (the Fuma) a line of three. Screenshot on
   `?body=skeleton` and at least two Body models, at Size 0.6 and 1.4, and look at them: the
   Throwable in the hand through the Wind-up, its flight, stuck in a Wall and the floor, embedded
   in a body, the Spear's Knockdown, the Fuma cutting on through, the same picture at the same Tick
   when scrubbed. Fix what looks wrong before going on.
8. Run /code-review at high effort on the diff against the plan. Fix what it finds.
9. Update docs/plans/throwables.md: tick the Stage under Progress, and add the Stage's
   "### Stage N result" (what was built, deviations and why, the numbers worth tuning, what to
   playtest). Add or amend the CONTEXT.md terms the code made true (Stage 6 does the full pass).
10. Commit ("Throwables Stage N: ...") and push to the working branch. Do not open a pull request.
    Then stop and tell me what to playtest. Do not start the next Stage.
```
