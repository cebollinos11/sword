# 0001 — Deterministic fixed-tick simulation, built for rollback

## Status

Accepted

## Context

Hits are decided physically by the Blade Sweep, and the Blade Sweep comes out of procedurally solved Motions. So Motion is simulation, not decoration. Player vs Player runs peer-to-peer over PeerJS with no server, and melee duels are very sensitive to latency.

Alternatives considered:

- **Host-authoritative**: simple, but the guest feels lag on every Attack and Block.
- **Lockstep with input delay**: fair, but adds 50–100 ms to every input.
- **Rollback (GGPO-style)**: best feel, but needs a deterministic simulation that is cheap to snapshot.

## Decision

The combat simulation runs at a fixed Tick rate, separate from rendering. It is a pure function of (previous state, both Fighters' Intents, Tuning Data), and its state can be snapshotted and restored. Motion is solved with Pose Keys plus IK inside the Tick, never with a physics engine or with render-time animation. Rollback itself is implemented in the Player vs Player phase, but every system is written to these constraints from day one.

## Consequences

- No `Math.random()`, wall-clock time or render state inside the simulation; randomness comes from a seeded generator held in the state.
- AI vs AI and the Editor get frame-stepping, scrubbing and replays (just Intents) for free.
- JavaScript floating point is not guaranteed identical across browsers. We use ordinary float math rather than fixed-point (which would make IK and trig painful), and peers exchange a periodic state checksum; on divergence the host's state wins and the guest resyncs. It did show up (the same seeded Duel differed within 30 Ticks between two versions of V8): see the next addendum.
- Both peers must hold identical Tuning Data, checked by hash when they connect.

## Addendum: what crosses between peers

Intents are the only gameplay data the peers send each other. Besides them, only three things cross the wire, all owned by the Rollback session:

- the connect handshake: the protocol version, the Tuning Data hash and (from the host) the Match options and the Lineup (ADR 0005);
- the host's periodic state checksums;
- after a checksum mismatch, the host's confirmed Match state and its AI Controllers' memory then (ADR 0005), with the host's Intents up to it, which the guest adopts to resync.

Every incoming message is validated in full before use; a malformed one is ignored.

## Addendum: three and four Players (ADR 0010)

With more than one guest, a guest's Intents reach the other guests relayed by the host, and the host's Intents messages also list the Players who left (each with the Tick its AI Takeover starts). The host's hello carries every Player's Weapon pick and which Player the guest is. Only the host sends checksums and resyncs, to each guest on its own link.

## Addendum: our own math functions

The language pins `+ - * /` and (in every engine) `Math.sqrt` to the bit, but leaves `Math.sin`, `exp`, `hypot` and the like to the engine, and they differ in the last bit between browsers and their versions. A Match amplifies that bit within a second, so two such peers diverged and resynced for as long as they played. Everything that feeds the Simulation or the AI on any peer therefore uses `src/detMath.ts` (fdlibm's methods, in pinned operations only) and `pow` from `src/math.ts`; `detMath.test.ts` fails on any other use in `sim/`, `controllers/`, `tuning/` and `map/`. Rendering and sound may use `Math`. It costs no measurable time. The checksum and resync stay, for what else may differ.
