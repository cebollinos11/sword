/**
 * The Simulation: a pure, deterministic, fixed-Tick step from
 * (state, Intents, Tuning Data) to the next state (ADR 0001).
 *
 * Rules for everything under src/sim:
 *   - no wall-clock time, no Math.random (use ./rng, held in state)
 *   - no DOM, no three.js, no rendering
 *   - never mutate an input state
 * The purity test (purity.test.ts) enforces the first two mechanically.
 */
export { daggerCapacity, withThrowable, withoutThrowable, fighterTuning, foldMods, isNoMods, kickPushOf, knockdownTakenOf, MODS_KEYS, modsOf, NO_MODS, paceOf, poiseOf, rageGainOf, setMods, specialPowerOf, storedMods, swingTuning, walkSpeedOf, windUpOf, type Mods, type PaceMod, type SparseMod, type StoredMods } from './mods';
export { secondsToTicks, TICK_RATE, TICK_SECONDS } from './constants';
export type { Direction, Intent, InventoryCombine, InventoryPlace, InventoryRef, InventoryTarget, Sight, SlotArea } from './intent';
export { isAlly, managesAlly } from './allyItems';
export { addItem, consumableSeconds, grows, allItems, canHandOver, crossesFighters, CELL_KEY, EXIT_KEY, isKey, KEY_NAMES, keySlot, areaSize, areaSlots, bagOnly, canChangeInventory, canChangeSlots, canUseConsumable, combineWindow, combineItems, combineRefusal, consumableOf, gradeOneItem, enchantsOf, isEnchant, enchantParts, mainSlot, mergedEnchants, raisedSocket, specialChoice, withEnchants, equippedRelics, fits, holdInventory, inventoryMods, inventorySees, isConsumable, isSlot, itemAt, itemKind, placeItem, slotSizes, upgradeEffects, upgradeRank, xpSpent, spendConsumable, startingInventory, STARTING_CONSUMABLE, consumableCapacity, consumableHp, keepConsumable, potionPour, moveItems, plainInventory, useCombine, useInventory, wieldSlot, withStartingRelics, wieldedItem, wieldedWeapon, type Combined, type CombineRefusal, type CombineUse, type Dropped, type Inventory, type InventoryUse, type Item, type ItemKind, type Pour, type Slot, type SlotSizes } from './inventory';
export { DIRECTIONS, IDLE_INTENT, mirrorDirection } from './intent';
export type {
  Action,
  ActionKind,
  Airborne,
  AttackAction,
  AttackPhase,
  BindAction,
  BlockAction,
  BlockImpact,
  DaggerState,
  Death,
  DeathBlow,
  DeathCause,
  DrawAction,
  FallAction,
  DuelState,
  FighterState,
  IdleAction,
  Hand,
  KickAction,
  PunchAction,
  KnockdownAction,
  LostWeapon,
  KnockdownPhase,
  RollSide,
  RollWay,
  MotionPlayback,
  SimState,
  SimDelver,
  DelverPhase,
  SoldierBinding,
  SoldierRole,
  SheatheAction,
  Slide,
  PoiseSpent,
  Slow,
  PunchSlow,
  StaggerAction,
  StaggerCause,
  ThrowAction,
  Vec2,
  CastAction,
  WhirlwindAction,
  WhirlwindDirection,
  WhirlwindPhase,
} from './state';
export { ATTACK_PHASES, HOLD_PHASES, WHIRLWIND_PHASES } from './state';
export type { AttackPhaseEvent, BindEvent, BlockEvent, ChainKnockdownEvent, CastPhaseEvent, ChamberEvent, DeathEvent, DisarmedEvent, EffectEvent, FormEvent, LifeStealEvent, PrimedEvent, DuckedEvent, DuelEndEvent, FeintEvent, HitEvent, DaggerBlockedEvent, DaggerBouncedEvent, DaggerHitEvent, DaggerStuckEvent, DaggerThrownEvent, DrawnEvent, JumpEvent, KickLandedEvent, KickPhaseEvent, KnockdownPhaseEvent, KnockdownResistedEvent, LandEvent, PoiseEvent, PunchLandedEvent, PunchPhaseEvent, SheathedEvent, ShockHitEvent, ShockwaveEvent, SimEvent, SoldierHitEvent, StaggerEvent, StepEvent, StepPace, WallStrikeEvent, WaveBrokenEvent, WaveChargeEvent, WeaponRecoveredEvent, WhirlwindArmedEvent, WhirlwindPhaseEvent } from './events';
export type { Foot, FootState, GaitState } from './gait';
export { armoured, poiseLeft } from './poise';
export { hasRageFor, NO_RAGE, owedRage } from './rage';
export { bornSize, evades, formByName, formOn, formSize, grownSize } from './form';
export { canTransform, takeForm } from './transform';
export { effectOn, effectSeconds, isSwitch, specialOf, specialOn, switchedOn, withoutSpecial, withWeaponSpecial } from './special';
export { waveLineCount, waveOffset } from './wave';
export { canBeStruck } from './duel';
export { fuseOf, placeOn, sinceBeat } from './lodged';
export type { LodgedOn, LodgedState } from './state';
export { catchable, grabbable, gripOf, holdPoint, holdReach, throwDistance } from './hold';
export { shockGround, shockRay, shockReaches } from './shock';
export { footfall, stompReaches } from './groundStomp';
export { DASH_HEIGHT } from './dash';
export { absorbs } from './wound';
export { bindPoint } from './bind';
export { CROUCHED } from './gait';
export { arenaOf } from './arena';
export { blockedAt, deadlyGround, groundBelow, headroom, lowestGround, onSurface, surfaceHeight, surfacesAt, wallsAround, WALLS_AROUND, wallCrossing, wallHit, type Ground } from './ground';
export { JITTER_HEADING, JITTER_HOLD, JITTER_POS, jumpArc, jumpArcFrom, jumpHolds, jumpIsSafe, ledgeReach, levelJump, MAX_AIR_TICKS, type LevelJump, type ArcPoint, type FlightPlan, type JumpPlan, type JumpResult } from './jumpArc';
export {
  assembleArena,
  DEFAULT_GEN_PARAMS,
  DEFAULT_JUDGE_RULES,
  generateArena,
  generatedName,
  GENERATOR_VERSION,
  ARENA_SEED_RANGE,
  isArenaName,
  nextArenaName,
  nextArenaSeed,
  parseGeneratedName,
  withGeneratedArena,
  generateLayout,
  GREYBOX_KIT,
  judgeArena,
  MAX_ATTEMPTS,
  turnPoint,
  type GeneratedArena,
  type GenParams,
  type Judgement,
  type JudgeRules,
  type JudgeStats,
  type Kit,
  type Layout,
  type Piece,
  type PieceId,
  type PlacedPiece,
} from './arenaGen';
export { corners, DROP_DAMAGE_LIMIT, findPath, JUMP_HOLDS, JUMP_RUNUP, navMesh, navPolygon, roundWalls, steer, type DropLink, type JumpLink, type NavLink, type NavMesh, type NavPoint, type PathOptions, type WalkLink } from './nav';
export type { RngState } from './rng';
export { createRng, nextFloat } from './rng';
export { CENTRE_PLACEMENT, createInitialState, defaultTeam, drawnTakeOffShare, duelPlacements, standingFighter, step, teamPlacements } from './step';
export { backflipFlightTicks, cartwheelFlightTicks, ticksToLand } from './air';
export {
  attackMotionName,
  attackTimings,
  type AttackTimings,
  blockMotionName,
  blocksAttack,
  BACKFLIP_MAX_CROUCH,
  FALL_MOTION,
  GET_UP_MOTION,
  GUARD_FROM_GET_UP,
  KICK_MOTION,
  STOMP_MOTION,
  kickForm,
  PUNCH_MOTION,
  punchHand,
  punchSlowed,
  punchMotionName,
  punchTimings,
  KNOCKDOWN_MOTION,
  rightOf,
  ROLL_MOTIONS,
  rollWay,
  kickTimings,
  groundStompOf, lyingSpot, stompMeasures, stompSpot,
  lyingTick,
  type KickTimings,
  spinFacing,
  spinSign,
  steerHeading,
  whirlwindDirection,
  whirlwindHoldMotion,
  whirlwindLowMotion,
  whirlwindSpinMotion,
  whirlwindSweepLive,
  whirlwindTimings,
  WHIRLWIND_HOLD_MOTIONS,
  WHIRLWIND_LOW_MOTIONS,
  WHIRLWIND_SPIN_MOTIONS,
  type WhirlwindTimings,
  THROW_MOTION,
  throwMotionName,
  throwTimings,
  canThrow,
  ropeOut,
  type ThrowTimings,
  idleMotionFor,
  offHandFree,
  castOf,
  dashOf,
  castsNow,
  nextRound,
  roundIn,
  castTimings,
  slamWaits,
  holdOf,
  holdTimings,
  type CastTimings,
  weaponless,
  SHEATHED_IDLE_MOTION,
  SHEATHED_RUN_MOTION,
  sheatheMotionName,
  sheatheTimings,
  type SheatheKind,
  type SheatheTimings,
  LAND_MOTION,
  RECOIL_MOTION,
  STAGGER_MOTION,
  staggerMotionName,
  staggerTicks,
} from './actions';
export { advanceDaggers, launchDagger, sightTarget, throwVelocity, type DaggerSweep } from './dagger';
export { hitDamage } from './combat';
export { hookCharge, tetherOf } from './hook';
export { bindTicks, waveArmTicks, waveSpecialOf } from './actions';
export { chamberWindowTicks, disarmTicks } from './chamber';
export { canBeDisarmed, disarmFighter, lostWeaponAt, type DisarmBlow, type LostWeaponPose } from './disarm';
export { HIT_ZONE_BONES, hitZoneCapsules, type HitCapsule } from './hitZones';
export {
  attack,
  hold,
  intentAt,
  runDuel,
  runScript,
  scriptIntents,
  SETTLE_TICKS,
  trackLength,
  wait,
  walk,
  type DuelScript,
  type ScriptRun,
  type ScriptSegment,
  type TimedEvent,
  type Track,
} from './script';
export { hashState, hashValue } from './hash';
export { inDuel } from './duel';
export type { Vec3 } from './vec';
export type { BladeTransform, JointName, KickLeg, Placement, SkeletonPose } from './skeleton';
export { armRaise, armTrail, BONES, JOINT_NAMES, kickLegOf, RAISED_POLE, TRAILING_POLE } from './skeleton';
export { shieldFrame, type ShieldFrame } from './shield';
export { disarmed, fighterPose, motionPose, playbackPose, swingingBlade } from './pose';
export { channelValue, ease, motionTime, restTargets, sampleMotion, type PoseTargets } from './motion';
export { authoredSeconds, motionTempo, paceTuning, playedSeconds, windUpTuning } from './tempo';
export { rotateEuler, rotateX, rotateY } from './vec';
export type { Snapshot } from './snapshot';
export { snapshot, restore } from './snapshot';
export {
  checkRunTeams,
  checkTeams,
  createMatch,
  stairsTicksNeeded,
  duelsToWin,
  MATCH_FORMATS,
  MAX_TEAM_SIZE,
  teamMembers,
  stepMatch,
  type DuelStartEvent,
  type DuelTroop,
  type DroppedItem,
  type ItemDroppedEvent,
  type ItemDestroyedEvent,
  type ItemCombinedEvent,
  type ItemTakenEvent,
  type ItemUsedEvent,
  type PotionPouredEvent,
  placeDrop,
  takeOverFighter,
  type MatchConfig,
  type MatchEndEvent,
  type MatchEvent,
  type MatchFormat,
  type MatchOptions,
  type MatchState,
  type MatchStatus,
  type RestedEvent,
  type RevivedEvent,
  type StairsTakenEvent,
  type RunEndEvent,
} from './match';
export { buyRefusal, descendTicks, enterFloor, fireAt, floorDuel, gated, gateOpen, inStairs, stairsBlocked, stepDelver, type BuyRefusal, type RunState, type RestUse } from './delverRun';
export { canChooseTraitorPrefab, freshTraitors, soldierPrefab, traitorCandidates, traitorChoosable, traitorFallback, traitorOf, traitorPick, traitorPrefabCounts, traitorPrefabPicks, traitorSlot, traitorTarget, type TraitorState } from './delverTraitors';
export { cageDrops, cageExit, companionFighter, companionSlot, companionStands, COMPANION_HP, prisonerTroop, PRISONER_DIFFICULTY, type CageState, type CompanionState } from './delverPrisoner';
export { beforeMirror, glassOf, mirrorBlocked, mirrorDoor, mirrorLocks, reflectedInventory, reflectionAt, reflectionsWake, type MirrorState, type Reflection } from './delverMirror';
export { aiTakeKeys, atCage, CAGE_REACH, dropFallenKeys, holdsKey, keyHolderAt, keyPickup, keysOf, spendKey } from './delverKeys';
export { PICKUP_RADIUS, pickupVisibleTo, rollGrade, takePickups, type LootSource, type Pickup, type PickupAt, type Taken } from './pickups';
export { runPick, runSeed } from './dungeon';
export { presentPlayers, runPlayers, stairsCounters, ZONE_HEIGHT } from './party';
export { routTicks, stepBattle, type BattleEndEvent, type RoutEvent } from './battle';
export { battleArenaName, battlefieldHeight, battlefieldOf, blockWalls, groundHeight, groundOf, soldierHeight, battleMapName, battleNameFor, heightfield, inBlock, isBattleName, OPEN_FIELD, parseBattleName, pushOutOfBlocks, type Battlefield, type Heightfield, type MapObjective, type MapPoint } from './battlefield';
export { duelRoomOf, duelRooms, isRoomArena, parseRoomArena, roomArenaName, roomArenaOf, withEveryRoomDuel, type BuiltRoomArena } from './roomArena';
export { inView, seesBody, type SightBody } from './sight';
export { alertWarband, BOSS, CHASE, GUARD, PATROL, RETURN, soldierUnaware, stepWarbands, unawareStep, warbandBrain, warbandStands, warbandUnaware, type WarbandState } from './warband';
export { ATTACK, brainTicks, closeRanks, COLUMN, DEFEND, deploySquads, FALL, formationNarrow, formationSpot, LINE, LOOSE, orderSpot, placeOffset, RESPAWN, squadDue, squadNarrows, squadsPerTeam, stepSquads, walkAnchors, type Spawned, type SquadState, type SquadStep } from './squad';
export { battleMapOf, clearanceAt, clearanceBelow, descend, destinationFields, distanceTo, fieldDistance, fieldToward, FIELDS_KEPT, inSight, oneField, lineClear, steerToward, toward, type BattleMap, type DestinationFields, type FieldLevels } from './destinations';
export { groundNear, probeEdges, sameLevel, trace, walkCheck, walkTo } from './levels';
export { captureTicks, createObjectives, drainDue, drainTickets, limitLoser, limitTicks, owned, planTicks, respawnTicks, stepObjectives, type ObjectiveState } from './objectives';
export { planOrders } from './commander';
export { createCrowd, crowdAlive, crowdDue, floorRingSpots, FRESH_PLAYER, ringSpots, routs, soldierBody, soldierSize, soldierSizes, soldierTroops, stepCrowd, troopOf, walkDistance, walkField, type BattlePlayer, type CrowdFighter, type CrowdState, type Rout, type SquadBrain } from './crowd';
export { bubblePlayer, canChooseTroop, isBound, stepBubbles, takeoverSpawns, takeoverTarget, takeoverTroops, unboundSlot } from './bubble';
