# 0040 — A hook's rope is held at both ends

## Status

Accepted. Extends ADR 0008 and ADR 0032 (Throwables), and follows ADR 0039 (a hold).

## Context

The Grappling Hook (docs/plans/hook.md) keeps its thrower busy while it flies, then moves another Fighter across the Arena, over ground that would kill it. Either may be struck, killed or stopped by a Wall on the way, and the pair lives in a state that is hashed, rolled back and sent to peers.

## Decision

- **A Throwable by data.** It is one more `onHit` with a `tether`: flight, Homing, Blocks, Poise, Crowd Hits, refills and loot are the rules there were.
- **No new Actions.** The thrower stays in its Throw's Release with a `rope`; the victim is in an ordinary Knockdown with `hookedBy`. Unlike a held Fighter it can still be struck, so a friend of the thrower may hit what is being dragged.
- **Both ends name each other, and one place ends it.** `resolveHooks`, last in the Tick, asks whether both ends still hold and lets go otherwise. Peers refuse half a rope.
- **The rope moves the victim, not a push.** It is drawn a step a Tick toward where the thrower now stands, outside body collision, held up over drops and deadly ground. Its `slide` is only set to that velocity, so that Chain Knockdown works unasked.
- **Let go, it is a thrown body** (`thrown`, no damage of its own), so a fall into lava is credited to the thrower as after a hold.

## Consequences

- A victim over lava is safe until the rope goes: hitting the thrower may kill whom you meant to save.
- The victim's time lying waits for the drag to end, so a long drag is no advantage to it.
