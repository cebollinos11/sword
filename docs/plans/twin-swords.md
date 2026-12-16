# Twin Swords

A Weapon held one in each hand: two one-handed swords (`data/weapons/twin-swords.json`, Grip `dual`). Done in one stage.

## Design (decided with the owner)

- **Tempo**: the Longsword's, 1 on every phase.
- **One sword at a time.** A Right is always swung by the sword (right) hand, a Left always by the off (left) hand. An Overhead or a
  Thrust takes the other hand from the Fighter's last Attack, so a Right then an Overhead is right then left. The memory lasts (it is
  not reset by standing in Idle); a fresh Fighter's first Overhead or Thrust is the sword hand's. A Chain and a Whiff Chain alternate like
  any Attack; a Feint into an Overhead or a Thrust keeps the hand it was winding up with, a Feint into a Left or a Right takes that
  side's hand. A Chamber uses the hand its Attack would.
- **The other sword never hits.** It is simulated (it is drawn where it is, its arm's Hit Zones are where the arm is) and a Block or a
  Chamber meets it as well as the swinging one, but only the swinging sword's Blade Sweep is live.
- **Blocks**: a Left Block is the Right Block mirrored (the off sword); an Overhead Block crosses both swords in an X above the head,
  a Thrust Block in an X before the chest. The rule (ADR 0002) is unchanged: only the look and where the blades meet change.
- **Whirlwind**: it spins the sword of its side (Left: the off sword, the Right's Motions mirrored); the other is held up, point
  skyward, and never hits.
- **No Throwing Daggers**: the off hand is full (`canThrow`); the AI never tries, a Skirmisher just closes in.
- **Sheathed**: one on each hip, the off sword in the mirror image of the hip slot; the Sheathe and Draw cross-draw both at once.
- **Stats**: 0.9 m blades (the Arming Sword's), 30 damage, Block Impact taken 1.1. Loot effect: `windUp` 0.92. Both cut.
- **AI**: no changes beyond `canThrow`: it reads Attacks by Direction, which the hand does not change.

## How it works

- **Mirror** (`weaponMotion(…, '<name>Mirror')`, `src/tuning/index.ts`): any Motion's mirror image, made on demand from the Motion as
  the Weapon plays it (its override), cached by object. Channels linked to the Guard stay linked (a hand's link moving to the other
  hand), so a mirrored Motion starts and ends on the Guard itself and the Guard need not be symmetric. Hands swap sides with x
  mirrored, the torso twist and the pelvis's x flip, a body's roll flips, the feet stay. The off hand's Pose Key `rotation` is written for the mirror image, so a
  hand's rotation carries across unchanged. Markers, and so Tempo and the Attack's timings, are its Motion's (`motionTempo` reads
  through the suffix).
- **Motion names**: `attackMotionName(direction, weapon, offHand)` (a dual Left is `RightMirror`), `blockMotionName(direction,
  weapon)` (a dual Left is `BlockRightMirror`), `whirlwind*Motion(direction, dual)` (a dual Left is `WhirlwindHoldRightMirror` …).
- **State**: `AttackAction.offHand` and `AttackChain.offHand` (the hand it swings with), `FighterState.lastHand` (the last Attack's
  hand, absent before the first), `FighterState.offBlade` (the sword not swinging). All absent for every other Weapon, so their state hashes as before.
- **Solve** (`solveSkeleton`): a dual Weapon solves the off sword from the left hand and its rotation (`SkeletonPose.offBlade`).
  `bladeAndLeg` records the swinging sword as the Fighter's `blade` (`swingsOffHand`), so every Blade Sweep, contact and trail works
  unchanged; `weaponCapsules` gives a Block both swords.
- **Render**: a second sword mesh in the left hand, the body model's left hand gripping it; sheathed, the mirrored hip slot
  (`sheathedPose`); in a Death Ragdoll the off sword stays in the left hand (`offSwordIn`). Trails, whirls and blood follow the swinging
  sword (`swingingBlade`).
- **Motion overrides** (`data/motions/twin-swords/`): a staggered Guard (the off sword low and forward over the lead left foot, the
  sword hand's cocked high by the right shoulder, the torso turned a little), the Right, Overhead and Thrust with the off hand moving
  against the swing (it pushes forward to cover while the swing winds up, then draws back to the hip, its blade trailing behind, as the
  swing lands), the Right Block with the off sword braced across beside the sword hand's, the crossed Overhead (high, above the head)
  and Thrust (before the chest) Blocks,
  the Idle breathing with the swords drifting (the rear point circling slowly), the Whirlwinds to the Right with the off sword raised, the cross-draw Sheathe and Draw, and the Fall (both swords held up
  and out for balance) and hard Land (both swords flung out low). Each sword is held square to its forearm in the Guard, the Fall and the Land. All editable in the Motion Editor
  (the off hand's rotation shows as `off sword rot°` where a key sets one).

- **Walk carry** (`walkCarry` in the Weapon file, `carriedTargets` in `src/sim/pose.ts`): while it plays Idle, the hands ride the
  pelvis's step bob and sway (`bob`, a share) and swing against the stride (`swing` m, the hand opposite the leading foot forward,
  its point dipping by `tilt`°), by `carryShare`: fully in Idle, none in any other Motion, and across a Motion Blend between
  them, eased as the blend is. A blend records how carried the pose it leaves was (`MotionBlend.carry`, only for a Weapon with a
  `walkCarry`), so an Action started mid-stride fades the carry out with the blend instead of dropping it. It moves the arms' Hit Zones
  a little while walking in Idle (nothing swings then).

## Not done

- Blood marks from either sword are drawn on the sword hand's.
- The Motion Editor lists no Mirror (it is never a file): edit the Motion it mirrors.

Tests: `src/sim/twinSwords.test.ts`.
