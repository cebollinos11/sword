# Heal and revive effects

A Fighter healed or brought back is seen and heard by every Player, from where it stands. Render and audio only: the
Simulation never reads them, and they are not in the Tuning Data hash.

| Moment | Event | Sound | Look |
|---|---|---|---|
| A fire's Rest, a Health Potion, a beaten Boss's party heal | `Rested`, `ItemUsed` (`healFull`) | `Heal`: three soft rising bell notes and a warm breath | Green motes rising over a ring on the floor |
| A fire's, a Boss's or a Resurrection Stone's revive | `Revived` | `Revive`: a low swell, a bright chord, a rising shimmer | Gold pillar of light, a wider ring, more motes |

The Health Potion's drink (`ui-drink`) is the user interface sound of its owner; `Heal` is the in-world one.
A Boss clear emits both events for each Fighter, so a fallen Fighter shows the revive and a living one the heal.

## How

- `src/audio/cues.ts`: `matchCues(events, fighters)` makes `Heal` and `Revive` cues placed at the Fighter; `synth.ts` voices them (synthesised, no clips).
- `src/render/restoreEffects.ts`: `restoreBursts` (pure) picks the bursts; `RestoreEffects` draws them. `tickEffects` (`play/screen.ts`) feeds it each new Match Tick.
