# 0007 — A Kick lands physically; the defender's movement decides what it does

## Status

Accepted

## Context

A Kick gives a Fighter a way to punish an opponent who is moving, without the blade. Like an Attack it has to be a fair, readable contact that lives inside the deterministic Tick (ADR 0001, 0003), and the question is both how it connects and what it does.

## Decision

The contact is physical, as the Blade Sweep is (ADR 0002): during Release the kicking leg (right knee to toe) is swept from last Tick's position to this Tick's against the defender's Hit Zones. A Kick lands at most once and ignores Blocks and Weapon capsules, so it is the answer to a Block, and a Block does not decide its outcome.

The outcome is not geometric but ruled by the defender's movement Intent on the contact Tick: any movement input (strafing included) is a Knockdown (more damage, a long Slide, the victim falls and is interrupted); none (Idle, Attacking, Blocking) is a Shove (little damage, a short Slide, the victim's Action untouched). A Fighter already in Knockdown is only Shoved. So a Kick punishes walking into or away from the kicker, and its risk is the kicker's own commitment and the long Recovery of a miss.

The pose supports this with two Pose Key channels: `kickFoot` (the Motion owns the right ankle, so the Gait leaves that foot alone) and `body` (a whole-body tilt and drop, for lying down).

## Consequences

- Rollback needs the Tick's Intents at contact resolution, and each Fighter's kicking leg recorded in its state, as the blade is.
- Slides are simulated (decelerating, colliding with bodies and edges), so a Kick can push a Fighter off a ledge (ADR 0006).
- Tuning the Kick's Motion changes its reach and timing, never the Knockdown/Shove rule.

## Note: a Kick on a raised shield (2026-12, ADR 0031)

~~A shield-bearer that gives no movement input behind a raised shield facing the kicker is **Bashed** (a Stagger).~~ Superseded (2026-12-06, docs/plans/sword-and-shield.md): a Kick on a shield-bearer is always a **Knockdown**, moving or not, raised shield or not. The Bash, its `StaggerCause` and its `KickLanded` outcome are gone. A Kick is still the shield's counter, now a harder one; a shield-bearer answers it by backing out of the Kick's reach, or by hitting the Kick's long Wind-up.

## Note: a Kick follows its aim (2026-12)

A Kick used to hold the facing it started with, so one aimed straight at a strafing Fighter never landed: by Release, 0.3 s later, it had strafed about 0.75 m. It now turns with the kicker's aim until the leg has landed or its Release is over, with an aim assist onto the nearest enemy close to that aim (`kick.assistAngle`, `kick.assistRange`; `kickAim` in `step.ts`), and its step forward is longer and quicker. The contact stays the physical leg sweep, and the outcome rule above is unchanged. The assist is a rule of the Simulation, so an AI's Kick has it too.

## Note: a Kick at a Fighter lying down is a Stomp (2026-12)

A Kick started at an enemy already lying down is a **Stomp**: decided on the press, from last Tick's Fighters (`stompSpot`), and kept in the Action (`KickAction.stomp`), so it is rolled back like the rest. It still lands by the physical leg sweep. On a Fighter in a Knockdown its outcome is `Stomp`: its own damage, no push, the Knockdown untouched. On anyone else the leg meets, the rule above holds. A lying Fighter's position is where its feet are, so a Stomping one steps in over them: the two bodies do not collide until the Stomp is over, and it steps back clear as it recovers.

The Kick itself became a push kick to the chest, the foot flexed (`kickFoot.flex`) and the hips behind it. A miss no longer freezes the leg in the air: `kick.whiffRecovery` slows the Recovery down instead, for the same total Ticks.
