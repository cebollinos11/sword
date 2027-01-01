/**
 * Tuning Data: all Editor-authored data, stored as JSON files in `data/`.
 *
 * This module owns the typed shape and validation on load (and, later, the
 * content hash used for the peer compatibility check).
 */
import fighterJson from '../../data/fighter.json';
import arenaJson from '../../data/arena.json';
import skeletonJson from '../../data/skeleton.json';
import hitZonesJson from '../../data/hitZones.json';
import aiJson from '../../data/ai.json';
import chamberJson from '../../data/chamber.json';
import kickJson from '../../data/kick.json';
import disarmJson from '../../data/disarm.json';
import formsJson from '../../data/forms.json';
import giantJson from '../../data/giant.json';
import punchJson from '../../data/punch.json';
import whirlwindJson from '../../data/whirlwind.json';
import rageJson from '../../data/rage.json';
import specialsJson from '../../data/specials.json';
import daggerJson from '../../data/dagger.json';
import throwablesJson from '../../data/throwables.json';
import projectilesJson from '../../data/projectiles.json';
import blockJson from '../../data/block.json';
import matchJson from '../../data/match.json';
import gaitJson from '../../data/gait.json';
import swayJson from '../../data/sway.json';
import audioJson from '../../data/audio.json';
import cameraJson from '../../data/camera.json';
import fallJson from '../../data/fall.json';
import dungeonJson from '../../data/dungeon.json';
import delverJson from '../../data/delver.json';
import relicsJson from '../../data/relics.json';
import consumablesJson from '../../data/consumables.json';
import upgradesJson from '../../data/upgrades.json';
import battleJson from '../../data/battle.json';
import { parseArena, parseArenaSelection, type ArenaGeometry, type ArenaSelection } from './arena';
export { MAX_FLOOR_TROOPS };
export { MAX_LOOT_SPOTS, parseDungeon, RANDOM_PICK, type DungeonLoot, type DungeonTuning } from './dungeon';
import { parseDungeon, RANDOM_PICK, type DungeonTuning } from './dungeon';
import { MAX_FLOOR_TROOPS, parseDelver, type DelverBoss, type DelverFloorTuning, type DelverNames, type DelverPrefab, type DelverTier, type DelverTuning, type DelverVariant, type TraitorTuning, type WarbandTemplate } from './delver';
export { eliteRelicSets, fieldedIn, floorTroopCount, MAX_PREFABS, ordinaryVariant, rarityPrefabs, regularPrefab, TROOP_RARITIES, troopRarity, type TroopRarity, type WarbandRow } from './delver';
export { parseDelver, type DelverBoss, type DelverFloorTuning, type DelverNames, type DelverPrefab, type DelverTier, type DelverTuning, type DelverVariant, type TraitorTuning, type WarbandTemplate };
import { parseRelicEffects, parseRelics, type RelicEffects, type RelicTuning } from './relics';
import { parseConsumables, type ConsumableTuning } from './consumables';
import { noUpgrades, parseUpgrades, type UpgradesTuning } from './upgrades';
import { parseBattle, type BattleTuning } from './battle';
import { parseRage, type RageTuning } from './rage';
import { holdMotions, parseSpecials, specialMotions, weaponSpecialNames, type SpecialsTuning, type SpecialTuning, type StompSpecial } from './specials';
export { type RageGains, type RageTuning } from './rage';
export { holdMotions, slamsDown, specialMotions, weaponSpecialNames, type CastDash, type CastShock, type CastShots, type CastSpecial, type CastStomp, type StompSpecial, type EffectFlags, type EffectSpecial, type HoldMotions, type HoldSpecial, type PrimedSpecial, type SpecialKind, type SpecialsTuning, type SpecialTuning, type WaveSpecial, type WhirlwindSpecial } from './specials';
import { parseGait, type GaitTuning } from './gait';
import { parseSway, type SwayTuning } from './sway';
import { parseVoices, type VoiceTuning } from './voices';
import { parseFooting, type FootingTuning } from './footing';
import { parseKit, type Kit } from './kit';
import { linksIdle, parseMotion, motionFileName, type Motion, type PoseKey, type PoseKeyChannel } from './motion';
import type { Vec3 } from '../sim/vec';
import { type FormsTuning, parseForms } from './forms';
import { type GiantTuning, parseGiant } from './giant';
import { DAGGER_RULES, delveKillCount, parseProjectiles, parseThrowables, THROWING_KNIVES, type ProjectileTuning, type ThrowableTuning } from './throwables';
export type { GiantTuning } from './giant';

/** The Stomp a giant's Kick is (`giant.stomp`; that it is one is checked on loading: `checkSpecials`). */
export const giantStomp = (tuning: Pick<TuningData, 'giant' | 'specials'>): StompSpecial => tuning.specials.specials[tuning.giant.stomp] as StompSpecial;
export { THROWABLE_LOOKS, THROWABLE_ON_HIT, THROWING_KNIVES, type ArcTuning, type BlastTuning, type TetherTuning, type ProjectileLook, type ProjectileTuning, type ThrowableLook, type ThrowableOnHit, type ThrowableTuning } from './throwables';
import { parseWeapon, weaponFileName, type WeaponShield, type WeaponTuning } from './weapon';
import { secondsToTicks, TICK_SECONDS } from '../sim/constants';
import { array, finiteNumber, nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

export { TuningDataError } from './validate';
export type { FormsTuning, FormTuning } from './forms';
export { clampBody, clampSize, isBodySize, isGiant, isSize, isStandardSize, MAX_DOOR_SIZE, MAX_GIANT, MAX_SIZE, MIN_BODY, MIN_SIZE, SIZE_STEP, sizedTuning, STANDARD_SIZE, storedSize, type Size } from './size';
export { GAIT_FIELDS, type GaitTuning } from './gait';
export { SWAY_FIELDS, type SwayTuning } from './sway';
export { DEFAULT_VOICE, voiceClips, voiceOf, VOICE_LINES, VOICE_PACKS, type Voice, type VoiceLine, type VoicePack, type VoiceTuning } from './voices';
export { allFootingClips, footingOf, type Footing, type FootingTuning } from './footing';
export { tuningDataHash } from './hash';
export type { RelicEffect, RelicEffects, RelicSight, RelicTuning } from './relics';
export { PACE_MODS, parseRelicEffects, parseRelics, RELIC_ADDITIONS, RELIC_COUNTS, RELIC_EFFECTS, RELIC_CHANCES, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, RELIC_SIGHTS, SCALED_LIMITS, SPARSE_MODS } from './relics';
export { atLeast, carriedGrade, combinedGrade, damageMultiplier, dropBase, dropBonusRow, effectMultiplier, enchantCap, gradeAt, isGrade, MAX_STRIKE_WINDOW, MAX_WIRE_GRADE, parseGrade, pastTable, strikeWindow, type DropTuning, type Grade, type GradeTuning, type StrikeTuning } from './grade';
export type { ConsumableEffect, ConsumableTuning } from './consumables';
export { CONSUMABLE_EFFECTS, parseConsumables } from './consumables';
export type { UpgradeSlot, UpgradesTuning, UpgradeTuning, XpRank, XpTuning } from './upgrades';
export { destroyXp, noUpgrades, parseUpgrades, UPGRADE_SLOTS, XP_RANKS } from './upgrades';
export { applyBattleKnobs, armySizeCap, BATTLE_KNOB_KEYS, battleMapPicked, LOBBY_KEYS, parseMapLobby, bubbleSlots, MAX_MAP_NAME, standardArmySize, deployLayout, MAX_OBJECTIVES, MAX_SQUAD_PLACES, maxArmySize, maxEngageReach, MAX_TROOPS, parseBattle, parseBattleMap, parseBattleKnobs, squadSizes, startingTickets, troopBodies, type BattleKnobs, type BattleMapLobby, type BattleMapTuning, type BattleTuning, type BattlefieldTuning, type BubbleSlots, type BubbleTuning, type CommanderTuning, type CrowdTuning, type DeployLayout, type DeployTuning, type LevelsTuning, type ObjectiveSite, type ObjectivesTuning, type RingTuning, type RoutTuning, type SlotsTuning, type SoldierTuning, type SquadTuning, type TicketsTuning, type TroopTuning, type WallBlock } from './battle';
export type { ArenaGeometry, ArenaPoint, ArenaSelection, SpawnPoint, WalkSurface, WallSegment } from './arena';
export { parseArena, stairCount, stairHeight, STEP_RISE, surfacePlane } from './arena';
export type { Connector, Kit, Piece, PieceId, PieceSurface, PieceWall, Side, Skirt } from './kit';
export { parseKit, PIECE_IDS } from './kit';
export type { BodyTarget, Ease, FootPlant, HandTarget, HipTarget, KickFootTarget, Motion, OffHandTarget, Path, PoseKey, PoseKeyChannel, TorsoTarget } from './motion';
export { EASES, PATHS, POSE_KEY_CHANNELS, linksIdle, motionFileName, parseMotion, serializeMotion } from './motion';
export type { OffHandGrip, SheatheSlot, WeaponBlockImpact, WeaponGrip, WeaponHeavyBlow, WeaponLoot, WeaponLook, WeaponSheathe, WeaponShield, WeaponSpinUp, WeaponTempo, WeaponTuning } from './weapon';
export { attackDirection, isHeavyBlow, isHeavyHit, NO_HEAVY_BLOW, parseWeapon, serializeWeapon, SHEATHE_SLOTS, spinUpChargeTicks, spinUpSpeed, UNIT_TEMPO, WHIRL_TURNS_PER_SECOND, whirlTurns, WEAPON_GRIPS, WEAPON_LOOKS, weaponFileName } from './weapon';

export interface FighterTuning {
  /** Starting HP of a Fighter. */
  readonly maxHp: number;
  /** Walk speed in metres per second. */
  readonly walkSpeed: number;
  /** Collision capsule radius in metres. */
  readonly radius: number;
  /** Standing height in metres. */
  readonly height: number;
  /** How fast a Fighter turns toward its Intent's `face`, in degrees per second. */
  readonly turnSpeed: number;
  /** Seconds over which the pose crossfades whenever the Motion changes (e.g. Block → Idle), so poses never snap. */
  readonly motionBlend: number;
  /** How much larger (a multiplier) the Hit Zones of a Fighter in Knockdown are to a blade or dagger, so a flat body is not a sliver to hit. 1 = as they are standing. */
  readonly lyingHitFactor: number;
  /** How far (degrees) a Fighter may look up or down from level (Intent `pitch`). */
  readonly lookPitchMax: number;
  /** The share of its look pitch a Fighter leans its torso by (0 = upright; 1 = as far as it looks). */
  readonly lookLean: number;
  /** How far (m) the hips move back as the torso leans fully forward (forward as it leans back), scaled by the lean's sine. */
  readonly lookHipShift: number;
  /** How far (m) a fully crouched Fighter's hips and hands drop; its feet stay planted, so the knees bend. */
  readonly crouchDepth: number;
  /** How fast (per second) the crouch amount moves between standing (0) and fully crouched (1). */
  readonly crouchSpeed: number;
  /** The share of `walkSpeed` a fully crouched Fighter walks at (blends in with the crouch amount). */
  readonly crouchWalkFactor: number;
  /** How many times `walkSpeed` a Sheathed Fighter walks at on the ground (not in a Jump: ADR 0017). Multiplies with crouch, Slow and a Throw's walk. */
  readonly sheathedWalkFactor: number;
  /** The share of speed a Fighter keeps walking straight backwards (relative to its facing); it blends in with the backward part of the move, so strafing is unaffected. Multiplies with the other walk factors. */
  readonly backwardWalkFactor: number;
  /** How far a cut reaches through a body it fells (Dismemberment). Render-only: it never changes an outcome. */
  readonly dismember: DismemberTuning;
  /** Hit-stop: Ticks the attacker and the defender of a blow freeze for. Absent: no Hit-stop. */
  readonly hitStop?: HitStopTuning;
  /** Cleave: a blade's Hit that fells its victim does not end the Attack; the blade carries on through and can hit another Fighter. Absent: off. */
  readonly cleave?: boolean;
  /**
   * The bounds a blade's speed ratio (Blade Speed over its Weapon's reference speed, before any Spin-up) is held within for its
   * damage (ADR 0034): a slow contact deals at least `min` of the Weapon's damage, a fast one at most `max`. Absent: unbounded.
   */
  readonly speedDamage?: SpeedDamageTuning;
  /** How an armoured Fighter's Poise (its `poise` Mod) soaks Hits and comes back (`src/sim/poise.ts`). Absent: no Poise, every Hit Staggers. */
  readonly poise?: PoiseTuning;
  /** When an Attack pressed with back held is a Rear Stab: where an enemy must stand behind the Fighter. Absent: no Rear Stab. */
  readonly rearStab?: RearStabTuning;
}

/** The Rear Stab (data/fighter.json `rearStab`): the room behind a Fighter where an enemy turns an Attack with back held into one. */
export interface RearStabTuning {
  /** How far (m) past the Weapon's length the near side of an enemy's body may be from the Fighter's centre. */
  readonly reach: number;
  /** How far (degrees) off straight behind the Fighter's facing an enemy may stand. */
  readonly cone: number;
}

/** Poise (data/fighter.json `poise`): how armour soaks Hits that would Stagger. */
/** Tuning Data `fighter.speedDamage`: the bounds of a blade's speed ratio for its damage (ADR 0034). */
export interface SpeedDamageTuning {
  /** The least share of its Weapon's damage a slow blade deals (before Hit Zone, shaft and Spin-up). */
  readonly min: number;
  /** The most share of its Weapon's damage a fast blade deals (before Hit Zone, shaft and Spin-up). */
  readonly max: number;
}

export interface PoiseTuning {
  /** Seconds with no Hit after which a Fighter's Poise is full again. */
  readonly resetSeconds: number;
  /** Poise points a Heavy Blow spends (a plain blade or dagger Hit spends 1). */
  readonly heavyCost: number;
}

/** Hit-stop (data/fighter.json `hitStop`): how many Ticks a blow freezes its attacker and defender for. */
export interface HitStopTuning {
  /** A Hit that is not a Heavy Blow. */
  readonly hit: number;
  /** A Heavy Blow's Hit, or a Block Break. */
  readonly heavy: number;
  /** A Block (a Heavy Blow's too, unless it breaks the Block). */
  readonly block: number;
}

/** Dismemberment (data/fighter.json `dismember`): which bones the cut recorded in a Death severs. */
export interface DismemberTuning {
  /** How far (m) the blade carries on through the body from where it struck, at a Blade Speed of `speed`; in proportion to the Blade Speed otherwise. */
  readonly carry: number;
  /** The Blade Speed (m/s) at which the blade carries `carry`. */
  readonly speed: number;
  /** The most bones one cut severs (the nearest to the contact first). */
  readonly maxCuts: number;
}

/** A cut's reach when `fighter.dismember` is absent from the Tuning Data. */
export const DEFAULT_DISMEMBER: DismemberTuning = { carry: 0.25, speed: 22, maxCuts: 3 };

function parseDismember(raw: unknown): DismemberTuning {
  if (raw === undefined) return DEFAULT_DISMEMBER;
  const d = record(raw, 'fighter.dismember');
  const maxCuts = positiveNumber(d, 'maxCuts', 'fighter.dismember');
  if (!Number.isInteger(maxCuts)) throw new TuningDataError('fighter.dismember: "maxCuts" must be a whole number');
  return { carry: positiveNumber(d, 'carry', 'fighter.dismember'), speed: positiveNumber(d, 'speed', 'fighter.dismember'), maxCuts };
}

function parseHitStop(raw: unknown): HitStopTuning {
  const h = record(raw, 'fighter.hitStop');
  return { hit: wholeTicks(h, 'hit', 'fighter.hitStop'), heavy: wholeTicks(h, 'heavy', 'fighter.hitStop'), block: wholeTicks(h, 'block', 'fighter.hitStop') };
}

/** Height, falling and jumping (data/fall.json): how Fighters stand on, step between and fall onto Walk Surfaces. */
export interface FallTuning {
  /** Downward acceleration (m/s²) of an airborne Fighter. */
  readonly gravity: number;
  /** Upward speed (m/s) a Jump starts with. */
  readonly jumpSpeed: number;
  /** Upward acceleration (m/s², against gravity) while Jump stays held after a Jump. 0 = no boost. */
  readonly jumpBoost: number;
  /** How long (s) Jump must stay held before the boost starts, so a tap is a plain hop. */
  readonly jumpBoostDelay: number;
  /** The longest (s) a held Jump keeps boosting, after `jumpBoostDelay`. */
  readonly jumpBoostTime: number;
  /** How fast (m/s²) an airborne Fighter can steer its horizontal velocity toward where its Intent walks. */
  readonly airControl: number;
  /**
   * The same for a Player in its own Jump (an AI's stays at `airControl`, which its jump Links are worked out with). Such a Jump also takes
   * off with the whole walk it had, a Sheathed run included, and loses what is over the drawn walk speed at `airControl`.
   */
  readonly playerAirControl: number;
  /** Seconds airborne (without jumping) before the Fall Action takes over, so a step off a low ledge does not. */
  readonly fallDelay: number;
  /** The highest drop (m, from the top of the arc to the ground) that lands softly. */
  readonly safeHeight: number;
  /** Damage per metre dropped beyond `safeHeight`. */
  readonly damagePerMetre: number;
  /** What fall damage is multiplied by when the Fighter lands in Knockdown (Jump or not). */
  readonly knockdownDamageFactor: number;
  /** The highest rise (m) a walking Fighter steps up onto. Higher ground is a wall. */
  readonly stepUp: number;
  /** The deepest drop (m) a walking Fighter follows down (down a ramp, off a step). Deeper, it goes airborne. */
  readonly snapDown: number;
  /** Upward speed (m/s) a Backflip starts with (no boost follows): with `gravity` it sets how long the flip flies on level ground, and the Backflip Motion is played over that time. */
  readonly backflipUpSpeed: number;
  /** Speed (m/s) a Backflip carries the Fighter straight backwards (away from its facing), held for the whole flight: no air steering. */
  readonly backflipBackSpeed: number;
  /** Upward speed (m/s) a Cartwheel starts with (no boost follows): with `gravity` it sets how long it flies on level ground, and the Cartwheel Motion is played over that time. */
  readonly cartwheelUpSpeed: number;
  /** Speed (m/s) a Cartwheel carries the Fighter straight to its side (left or right of its facing), held for the whole flight: no air steering. */
  readonly cartwheelSideSpeed: number;
}

/**
 * Chamber timing: countering an incoming Attack by attacking in its Direction.
 * A press counts when it falls within the first `windowSeconds` seconds of the incoming
 * Attack's Release (see `src/sim/chamber.ts` for the full rule).
 */
export interface ChamberTuning {
  /** Length of the Chamber window, seconds from the first Tick of the incoming Release. */
  readonly windowSeconds: number;
  /** A Chamber pressed within this many seconds from the same Tick also Disarms the attacker (docs/plans/disarm.md). 0: none does. */
  readonly disarmSeconds: number;
}

/** Losing the Weapon (data/disarm.json, docs/plans/disarm.md): how it flies, and how it is had back. Distances in metres. */
export interface DisarmTuning {
  /** Seconds a struck Weapon flies before it lies on the ground. */
  readonly flightSeconds: number;
  /** How high its flight arcs above the straight line from the hand to where it lies. */
  readonly arcHeight: number;
  /** How far from its owner it lies, with nothing in the way. */
  readonly distance: number;
  /** The same, wrenched away by a Primed Blade (docs/plans/primed-blade.md). */
  readonly primedDistance: number;
  /** How far round (degrees, 0 to 180) from straight away from the striker it flies: over 90, back past one of the striker's shoulders. */
  readonly shoulderAngle: number;
  /** The Bind a Primed Blade's Block begins (`src/sim/bind.ts`). */
  readonly bind: {
    /** How long the blades stay locked where they met. */
    readonly lockSeconds: number;
    /** How long the circle that tears the Weapon away takes. */
    readonly wrenchSeconds: number;
    /** How long the winner's blade follows through before it can act again. */
    readonly followSeconds: number;
    /** The circle's radius (m), where the blades cross. */
    readonly radius: number;
    /** How high (m) the Weapon torn away flies. */
    readonly arcHeight: number;
    /** How far (m), and over how long, the Disarmed Fighter stumbles back. */
    readonly pushDistance: number;
    readonly pushSeconds: number;
  };
  /** How near its owner must stand to take it up. */
  readonly reach: number;
  /** Seconds after which it is back in its owner's slot by itself. */
  readonly returnSeconds: number;
}

/** The Punch (data/punch.json): the bare fist's blow, thrown with no Weapon in hand. Its timing is its Motion's. */
export interface PunchTuning {
  /** Damage of a Punch, before the Hit Zone multiplier. */
  readonly damage: number;
  /** Radius (m) of the fist when its path is swept against Hit Zones. */
  readonly fistRadius: number;
  /** Seconds over which a Punch slows a running (Sheathed) Fighter to its drawn walk speed, and back up to its run once it may (`restSeconds`). */
  readonly slowSeconds: number;
  /** Seconds without Punching before a Fighter that Punched starts back up to its run. */
  readonly restSeconds: number;
}

/** The Kick (data/kick.json): what it does on contact and how long a miss costs. Damage in hp, distances in metres, times in Ticks. */
export interface KickTuning {
  /** Damage of a Knockdown (the defender gave movement input on the contact Tick). */
  readonly knockdownDamage: number;
  /** Damage of a Shove (no movement input, or already in Knockdown). */
  readonly shoveDamage: number;
  /** How far (m) a Knockdown slides the defender away from the kicker. */
  readonly knockdownSlide: number;
  /** How far (m) a Shove slides the defender. */
  readonly shoveSlide: number;
  /** Ticks the Knockdown Slide lasts. */
  readonly knockdownSlideTicks: number;
  /** Ticks the Shove Slide lasts. */
  readonly shoveSlideTicks: number;
  /** Ticks a knocked-down Fighter lies (the Down phase) before the Get-up. */
  readonly knockdownTicks: number;
  /** What a Wall costs a knocked-down Fighter driven into it (`src/sim/wallSlam.ts`), whatever pushed it. */
  readonly wallSlamDamage: number;
  /** ...and how fast (m/s), straight into the Wall, it must still be going. */
  readonly wallSlamSpeed: number;
  /** Extra Recovery Ticks a Kick that landed nothing takes: its Recovery Motion plays that much slower. */
  readonly whiffRecovery: number;
  /** Padding (m) around the kicking leg's segment when it is swept against Hit Zones. */
  readonly legRadius: number;
  /** How far (m) a Recovery Roll carries a knocked-down Fighter sideways, over its Motion (a Slide). */
  readonly rollDistance: number;
  /** How far (m) a Recovery Roll back carries it, over its Motion. */
  readonly rollBackDistance: number;
  /** Seconds into the GetUp Motion a Recovery Roll hands over at: the roll's last pose is the Get-up's there, so it rises from where it rolled to. */
  readonly rollRiseFrom: number;
  /** The same for a Recovery Roll back, which ends in a crouch on its feet, further into the GetUp Motion. */
  readonly rollBackRiseFrom: number;
  /** Share of its walk a Fighter keeps when it starts a Kick on the ground, carried on as a Slide that eases to a stop (0: it stops dead). */
  readonly carryFactor: number;
  /** Ticks that carried walk (`carryFactor`) takes to ease to a stop. */
  readonly carrySlideTicks: number;
  /** How far (m) a grounded Kick steps its Fighter forward, along its facing, as the leg extends (a Slide from Release's first Tick; 0: none). */
  readonly lungeDistance: number;
  /** Ticks that step forward (`lungeDistance`) takes, easing to a stop. */
  readonly lungeTicks: number;
  /** Aim assist: a kicking Fighter turns onto the nearest enemy within this many degrees either side of its aim (0: none, it follows its aim alone). */
  readonly assistAngle: number;
  /** ...and no further away than this (m, pelvis to pelvis along the ground). */
  readonly assistRange: number;
  /** Damage of a Stomp (a Kick started at an enemy lying in a Knockdown). */
  readonly stompDamage: number;
  /** How far away (m, along the ground) the body of an enemy lying down is Stomped rather than Kicked. */
  readonly stompRange: number;
  /** The furthest (m) a Stomp steps in, as the foot comes down, to land it on the body. */
  readonly stompStep: number;
  /** How far ahead of the Fighter (m) the Stomp Motion brings the foot down: it steps in until the body is this close. */
  readonly stompReach: number;
  /** The height (m) the ankle of a Stomp that landed rests at, on top of the body instead of through it. */
  readonly stompRest: number;
}

/**
 * The Whirlwind (data/whirlwind.json): the held Wind-up, the Spin and its Recovery. Every key of the whole move is parsed up front, even those
 * only later Stages read. Times in seconds, distances in metres, speeds in m/s, angles in degrees, `*Ticks` in Ticks.
 */
export interface WhirlwindTuning {
  /** Seconds the Wind-up must be held before it is armed (letting go earlier cancels). */
  readonly armSeconds: number;
  /** Share of the walk speed a holding Fighter keeps (0..1). */
  readonly holdWalkFactor: number;
  /** Turns in a Spin (a whole number, at least 1). */
  readonly turns: number;
  /** Seconds one turn takes. */
  readonly turnSeconds: number;
  /** Speed (m/s) a spinning Fighter drives along its heading. */
  readonly driveSpeed: number;
  /** How fast (degrees per second) the Fighter's input steers the drive heading. */
  readonly steerSpeed: number;
  /** Share of a Hit's damage a Whirlwind blow does. */
  readonly damageFactor: number;
  /** How far (m) a Whirlwind Knockdown slides the victim. */
  readonly knockdownSlide: number;
  /** Ticks that Slide lasts. */
  readonly knockdownSlideTicks: number;
  /** How far (m) a Blocked Whirlwind blow pushes the defender back (the spinner is not Staggered). */
  readonly blockSlide: number;
  /** Ticks that Slide lasts. */
  readonly blockSlideTicks: number;
  /** How far (m) a blow on a teammate slides it. */
  readonly allySlide: number;
  /** Ticks that Slide lasts. */
  readonly allySlideTicks: number;
  /** Seconds of Recovery after the last turn. */
  readonly recoverySeconds: number;
}

/**
 * The Throwing Knife (data/dagger.json), the default Throwable: its numbers as any Throwable's (its rules are `DAGGER_RULES`), and the
 * Throw's own settings every Throwable shares (the hold, the walk) and the Slow, which only a dagger leaves.
 */
export interface DaggerTuning extends ThrowableTuning {
  /** Share of normal walking speed a Slowed Fighter keeps. */
  readonly slowFactor: number;
  /** Ticks a Slow lasts (a new dagger Hit restarts it). */
  readonly slowTicks: number;
  /** Share of its walking speed a Fighter keeps while it throws (any Throwable). */
  readonly throwWalkFactor: number;
  /** Ticks a Throw's Wind-up can be held at its held pose before it leaves the hand by itself (any Throwable). */
  readonly maxHoldTicks: number;
}

/** The coarse regions of the Skeleton a Blade Sweep can hit. */
/** The Block rule's facing check (also used by Chambers), and the Block Impact a stopped Attack leaves on the defender. */
export interface BlockTuning {
  /** How far (degrees either side of straight ahead, 0 < a <= 180) the attacker may be from the defender's facing: "roughly faces the attacker". */
  readonly facingHalfAngle: number;
  /** Radius (m) of the blade a Blocking defender presents to an Attack it Blocks: the Block lands where the blades meet. */
  readonly bladeRadius: number;
  /** Block Impact: how far (m) the sword hand gives at the first peak of a blow at the Weapon's reference Blade Speed. */
  readonly impactDistance: number;
  /** Block Impact: how far (degrees) the blade tips back at that peak. */
  readonly impactTilt: number;
  /** Block Impact: how far (degrees) the torso leans back at that peak. */
  readonly impactLean: number;
  /** Block Impact: how fast (Hz) the hand bounces back and forth while it settles. */
  readonly impactFrequency: number;
  /** Block Impact: seconds until the bounce has died out (and ends). */
  readonly impactDuration: number;
  /** Seconds after a Block is raised during which changing the Intent's Direction re-aims it (a late flick still counts). */
  readonly correctionWindow: number;
  /** Share (0..1) of its Weapon's `walkCarry` (how its hands go with its steps in Idle) a Fighter's hands keep while it holds a Block. */
  readonly walkCarry: number;
}

/** How far one kind of sound carries from where it happens to the Player's ears. */
export interface Hearing {
  /** Within this distance (m) a sound plays at full level. */
  readonly near: number;
  /** At and beyond this distance (m) a sound is silent (and not played at all). */
  readonly far: number;
  /** How steeply the level falls from `near` to `far` (1 = straight, higher = quieter sooner). */
  readonly rolloff: number;
  /** A sound at `far` is low-passed down to this frequency (Hz); a near one is not muffled. */
  readonly muffle: number;
  /** How much more of a sound at `far` goes into the room's reverb (0..1), so distant blows sound further off. */
  readonly farWet: number;
  /** How far (0..1) a sound fully to one side pans to that speaker. */
  readonly pan: number;
}

/**
 * The Crowd's sound in a Battle: a din of the fighting Soldiers (war cries from where they fight), the blows landing on Soldiers near the Player, and the cries of the Soldiers that fall.
 * Its own Hearing carries further than a Fighter's.
 */
export interface CrowdHearing extends Hearing {
  /** How many fighting Soldiers, each counted by how loud it is heard, make the din about two thirds of its full level. */
  readonly full: number;
  /** Blows landing on Soldiers within this distance (m) each sound. */
  readonly blowRange: number;
  /** At most this many of those blows a second. */
  readonly blows: number;
  /** At most this many falling Soldiers' cries a second. */
  readonly cries: number;
  /** War cries a second in the din at full, each from a fighting Soldier. */
  readonly shouts: number;
}

/** A footfall's pace (the Simulation's `StepPace`): crouched, walking or running. */
export type StepPaceName = 'crouch' | 'walk' | 'run';
export const STEP_PACES: readonly StepPaceName[] = ['crouch', 'walk', 'run'];

/**
 * Footsteps (docs/plans/footsteps.md): how far they carry (their own Hearing, shorter than the fight's), how loud each pace is and how much
 * further or nearer it carries, and how a Fighter's own and its allies' steps sit under its enemies'.
 */
export interface StepHearing extends Hearing {
  /** Each pace's loudness (before distance). */
  readonly levels: Readonly<Record<StepPaceName, number>>;
  /** Each pace's reach: a multiple of `far` (`near` stays), so a run carries further than a walk and a crouch hardly at all. */
  readonly reach: Readonly<Record<StepPaceName, number>>;
  /** The listener's own steps play at this share of their level, centred and dry: for the feel of moving, not to tell anyone where. */
  readonly own: number;
  /** An ally's steps (a Fighter of the listener's Team) play at this share, so they never mask an enemy's. */
  readonly ally: number;
  /** Of the listener's moving allies, only this many nearest are heard (0: none): a party following you is not a patter of feet. */
  readonly allies: number;
  /** A step that moved the foot less than this (m) is a scuff (a turn in place, a shuffle): played at `scuffLevel` of its pace. */
  readonly scuff: number;
  readonly scuffLevel: number;
  /** Of each stepper's audible steps, only every this-many-th plays (1: all, 2: half): fewer steps, every walker still heard. */
  readonly every: number;
  /** A Fighter's step plays only while its body moves: not a turn in place, the feet settling after a stop, or footwork under a blow. */
  readonly moving: StepMoving;
  /** A Delver Floor's unpromoted Warband Soldiers' steps (docs/plans/footsteps.md, Stage 2). */
  readonly crowd: CrowdStepHearing;
  /** A step behind a Wall or on another level from the ears (Stage 3): quieter and duller, so the next room sounds like the next room. */
  readonly occluded: StepOcclusion;
  /** Which recorded footfalls each Body steps with, and how a pace and a Size change them (Stage 4). */
  readonly footing: FootingTuning;
  /** A clash or a Hit ducks the steps for a moment, so in a fight the fight is heard (Stage 4). */
  readonly duck: StepDuck;
}

/**
 * A Fighter's step is heard only if its body moved at least `speed` (m/s, over the ground) over the last `seconds`; in a fighting action (an
 * Attack, a Block, a Stagger, a Kick…) at least `fighting`, so the feet shifting under a blow are not heard, a lunge or a stride in is.
 */
export interface StepMoving {
  readonly speed: number;
  readonly fighting: number;
  readonly seconds: number;
}

/** How the steps duck under the fight: to `gain` of their level at once, back over about `seconds`. */
export interface StepDuck {
  readonly gain: number;
  readonly seconds: number;
}

/** How a step heard past a Wall, or from another level, is changed. */
export interface StepOcclusion {
  /** Its level is multiplied by this. */
  readonly gain: number;
  /** It is low-passed to this frequency (Hz) at most, however near. */
  readonly muffle: number;
  /** From another level (above or below), this much more of it goes into the room's reverb: dull and roomy. */
  readonly wet: number;
}

/** How a Delver Floor's Crowd Soldiers, which have no Gait, are given footsteps, and how few of them are heard. */
export interface CrowdStepHearing {
  /** A Soldier's foot comes down each time it walks this far (m): a Fighter's at the Crowd's walk speed. */
  readonly stride: number;
  /** Only Soldiers within this distance (m, flat) of the ears step. */
  readonly range: number;
  /** Of each Warband, only this many of its moving Soldiers nearest the ears step. */
  readonly perWarband: number;
  /** A Warband moving more Soldiers than `perWarband` steps louder, up to this multiple: a big patrol sounds heavier, not like a crowd. */
  readonly mass: number;
  /** At most this many Crowd footfalls a second over the whole Floor, the nearest first. */
  readonly perSecond: number;
  /** A chasing Warband's steps sound as a run (its reach too) and this much louder: a hunt, not a patrol. */
  readonly hurry: number;
}

/**
 * How the fight's sounds carry from where they happen to the Player's ears (the Fighter's position, the
 * camera's facing): a Fighter's, and the Crowd's. Presentation only, like the camera: left out of the Tuning Data hash.
 */
export interface AudioTuning extends Hearing {
  readonly crowd: CrowdHearing;
  /** Seconds after a Warband's "I found you" call in which another Warband's is not played, so two spotting at once call out once. */
  readonly spottedGap: number;
  /** Which Voice Pack each Body speaks with, and each pack's clips. */
  readonly voices: VoiceTuning;
  /** Footsteps: how far each pace carries and how loud it is. */
  readonly steps: StepHearing;
  /** A Delver Run's background music (docs/plans/music.md). */
  readonly music: MusicTuning;
}

/** The moods of a Delver Run's music (docs/plans/music.md): exploring, in the Mirror Hall (docs/plans/mirror.md), fighting a Warband, fighting the mirror's Reflections, fighting the Boss. */
export const MUSIC_MOODS = ['calm', 'mirror', 'combat', 'mirrorFight', 'boss'] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

/** One of the Run's music tracks (`MusicTuning.tracks`). */
export interface MusicTrack {
  readonly file: string;
  readonly level: number;
  readonly gapless: boolean;
}

/** A Delver Run's background music (docs/plans/music.md). Presentation only: left out of the Tuning Data hash. */
export interface MusicTuning {
  /**
   * Each mood's track: its file under `public/`, how loud it plays (0..1, to even the tracks out), and whether it is `gapless`: decoded whole
   * and looped sample for sample (for a short track made to loop seamlessly; a long one is streamed, its loop a moment's gap).
   * `mirror` and `mirrorFight` may be absent: `calm` and `combat` play in their place.
   */
  readonly tracks: Readonly<Record<Exclude<MusicMood, 'mirror' | 'mirrorFight'>, MusicTrack>> & { readonly mirror?: MusicTrack; readonly mirrorFight?: MusicTrack };
  /** Seconds a crossfade from one track to the next takes. */
  readonly fade: number;
  /** Seconds of quiet (no Warband chasing, no traitor near) before a fight's track gives way to a calmer one. */
  readonly calmAfter: number;
  /** A traitor's Fighter within this many metres of a party Fighter is a fight. */
  readonly traitorRange: number;
}

/**
 * Where the game camera sits. Presentation only: it never reaches the simulation,
 * so it is left out of the Tuning Data hash and peers may differ.
 */
export interface CameraTuning {
  /** Third-person camera: metres behind the Fighter. */
  readonly back: number;
  /** Third-person camera: metres to the Fighter's right (over the shoulder; negative = left). */
  readonly shoulder: number;
  /** Third-person camera: height (m) above the floor. */
  readonly eyeHeight: number;
  /** Third-person camera: the point looked at is this far (m) ahead of the Fighter... */
  readonly ahead: number;
  /** ...at this height (m). */
  readonly lookHeight: number;
  /** Orbit camera (a fallen Fighter watching the fight): distance (m) back from the fight's centre. */
  readonly orbitDistance: number;
  /** Orbit camera: height (m) above the floor. */
  readonly orbitHeight: number;
  /** Fall Shot: how long (s) the camera stays with the player's own fallen Fighter before it goes on to watch the others, and the cards to choose whom to come back as stay off it (0: not at all). */
  readonly fallSeconds: number;
  /** Final Blow Shot: seconds of the Duel shown before the last Fighter falls... */
  readonly finalBlowLead: number;
  /** ...and after it. */
  readonly finalBlowTail: number;
  /** Final Blow Shot: how fast the Duel plays (1 = real time). */
  readonly finalBlowSpeed: number;
  /** Final Blow Shot: the camera's distance (m) from the fallen Fighter... */
  readonly finalBlowDistance: number;
  /** ...its height (m) above the floor there... */
  readonly finalBlowHeight: number;
  /** ...and how fast it spins around it (radians per second, + anticlockwise seen from above). */
  readonly finalBlowSpin: number;
  /** Bind Shot (the player's own Fighter in a Bind): the camera's distance (m) from the middle of the two (0: no shot, the camera stays behind)... */
  readonly bindDistance: number;
  /** ...its height (m) above their feet... */
  readonly bindHeight: number;
  /** ...and how far round (degrees) from behind the player's Fighter it swings: 90 is square to the side. */
  readonly bindAngle: number;
  /** FOV Shift: degrees the player's vertical field of view narrows while its Fighter aims (a Throw, a wave, a Whirlwind's coil...; 0: not at all)... */
  readonly fovAim: number;
  /** ...while it is in a Bind... */
  readonly fovBind: number;
  /** ...and degrees it widens on a burst of power (a Whirlwind's Spin, an Earthshaker). */
  readonly fovPower: number;
  /** How hard the third-person camera shakes on a Hit, a Kick's Knockdown or a hurting Landing (1 = as designed, 0 = off). */
  readonly shake: number;
}

/** How a Match is paced. */
export interface MatchTuning {
  /** Distance (m) between the Fighters at the start of every Duel. */
  readonly duelDistance: number;
  /** Pause (s) between a Duel ending and the next one starting. */
  readonly interDuelSeconds: number;
  /** Distance (m) between teammates standing side by side in their team's line at the start of every Duel. */
  readonly lineSpacing: number;
}

export const HIT_ZONES = ['head', 'torso', 'limbs', 'legs'] as const;
export type HitZone = (typeof HIT_ZONES)[number];

export interface HitZoneTuning {
  /** Damage multiplier for a hit on this Hit Zone. */
  readonly multiplier: number;
  /** Radius (metres) of the capsules built on this Hit Zone's bones. */
  readonly radius: number;
}

/** Bone lengths of the primitive-built Skeleton, metres. */
export interface SkeletonTuning {
  /** Rest height of the pelvis above the floor. */
  readonly pelvisHeight: number;
  /** Distance between the two hip joints. */
  readonly hipWidth: number;
  readonly thigh: number;
  readonly shin: number;
  /** Height of the ankle joint above a planted foot. */
  readonly ankleHeight: number;
  /** Pelvis to the base of the neck. */
  readonly spine: number;
  /** Distance between the two shoulder joints. */
  readonly shoulderWidth: number;
  readonly neck: number;
  readonly headRadius: number;
  readonly upperArm: number;
  readonly forearm: number;
}

/** One AI difficulty preset: Reaction Time and mistake rate, and how much of the AI's repertoire (footwork, pressure, jumps, ducks, Chambers...) it uses. */
export interface AiDifficulty {
  /** Reaction Time in seconds: the AI only acts on what it saw of its opponent this long ago. */
  readonly reactionTime: number;
  /** Chance (0..1) of a mistake per decision: a wrong-Direction Block, or a mistimed Attack. */
  readonly mistakeRate: number;
  /** Chance (0..1) that one of its Attacks is a deliberate Feint: it holds the Wind-up, then switches Direction (or away from a Block it sees raised against it). */
  readonly feintRate: number;
  /** Overrides `ai.aggression` for this preset: chance (0..1) per Tick of starting an Attack from its spacing. */
  readonly aggression?: number;
  /** Overrides `ai.kickRate` for this preset. */
  readonly kickRate?: number;
  /** Overrides `ai.throwRate` for this preset. */
  readonly throwRate?: number;
  /** 0..1: how much it circles its opponent and keeps its spacing (hovering just outside reach) rather than walking straight in. 0 = it walks straight in. */
  readonly footwork?: number;
  /** 0..1: how often it switches to pressing the attack (closing in, Chaining, more Attacks), more so when ahead on HP. */
  readonly pressure?: number;
  /** 0..1: chance it disengages (backs off out of reach for a while) after being hit, and how wary it is when low on HP. */
  readonly caution?: number;
  /** 0..1: chance it punishes a visible opening (Recovery, a Blocked recoil, a hard Landing, a Knockdown). Default 1. */
  readonly punish?: number;
  /** 0..1: chance it Chains another Attack while its own is in Recovery and the opponent is still in reach. */
  readonly chainRate?: number;
  /** 0..1: chance per Tick that it meets an opponent walking into its reach with an Attack already on the way, or out-speeds a slower Wind-up. */
  readonly preempt?: number;
  /** 0..1: chance per Tick, from just beyond reach, that it leaps in with an Overhead (a jumping Attack). */
  readonly jumpAttackRate?: number;
  /** 0..1: chance it Crouches under a Left or Right Attack rather than Blocking it. */
  readonly duckRate?: number;
  /** 0..1: chance it tries to Chamber an Attack (attacking into it, timed to its Release) rather than Blocking it. */
  readonly chamberRate?: number;
  /**
   * 0..1: the share of its Chambers it presses early, within `chamber.disarmSeconds` of the Release, so they Disarm (docs/plans/disarm.md).
   * The rest it presses just after that, still inside the Chamber window. 0 = it never means to Disarm.
   */
  readonly disarmRate?: number;
  /** 0..1: chance, rolled once per Jump an enemy makes, that it meets the Landing: it predicts where the enemy comes down, stands in reach of it and times an Attack to it. */
  readonly landingPunish?: number;
  /** 0..1: chance per Tick, Disengaging near a jump Link away from its enemy, that it takes it (onto ground its enemy must Jump after it to). */
  readonly jumpEscapeRate?: number;
  /** The longest hold (Ticks of Jump held) of a jump Link it follows to reach an enemy: 0 = taps only, -1 (the default) = it never follows jump Links. */
  readonly jumpNav?: number;
  /**
   * 0..1: chance, rolled once per Attack it defends, that it reads the attacker's look: it never Ducks a Left or Right seen
   * pitched below `ai.duckMaxPitch` (a low swing hits a Crouch), and switches a Duck to a Block if the look drops mid-Wind-up.
   */
  readonly lowSwingRead?: number;
  /**
   * 0..1: chance, rolled once per Wind-up held past its held pose, that it stops turtling: it backs out of reach keeping its
   * Block, Kicks an attacker walking after it, and from just outside baits the Release to punish the Recovery.
   */
  readonly holdBreak?: number;
  /** 0..1: chance, rolled once per Attack of its own, that it holds the Wind-up (or Feints into a Block) rather than swing at a target backing out of reach. */
  readonly whiffCheck?: number;
  /** 0..1: chance, rolled once per opening, that it punishes it only if its own Wind-up lands before the opening ends, and otherwise spaces out. */
  readonly punishFits?: number;
  /**
   * 0..1: chance it fights as one of a team, by what it sees of its allies (never what they mean to do): rolled as it picks its
   * circling side, it takes a flank slot around the target its allies share and steers clear of allies close by; rolled once per
   * Attack of its own, it waits while an ally on its target swings, takes turns with them, swings at a back turned on an ally,
   * and never swings through an ally; rolled as it picks an enemy, it spreads out rather than pile onto one.
   */
  readonly teamwork?: number;
  /**
   * 0..1: chance, rolled once per Attack of its own from its spacing, that it times it by a rhythm rather than a coin flip
   * every Tick: a rolled beat (bell-shaped about its aggression's pace) with the odd pause, and now and then a fast double
   * threat (step in, Attack, Chain).
   */
  readonly rhythm?: number;
  /** 0..1: chance, rolled once per enemy Attack it sees coming, that it notices it late: by up to half its Reaction Time more (at most 0.1 s). */
  readonly reactionJitter?: number;
  /**
   * 0..1: chance, rolled once per Attack it defends, that its mistake (at `mistakeRate`) is a human one: a Block raised a few
   * Ticks late, or in a Direction beside the right one, a little likelier just after its own Attack or being hit.
   */
  readonly humanMistakes?: number;
  /** 0..1: chance, rolled as it picks its circling side, that it varies its spacing, stops circling for a while, or takes a short pause. */
  readonly idleLife?: number;
  /**
   * 0..1: chance, rolled as it picks its circling side, that it may hop (a tapped Jump) to reposition: out from between two
   * enemies, or round to its flank slot when the walk there is blocked. Never with an enemy Attack in reach, and only where
   * `jumpIsSafe` says it lands safely.
   */
  readonly jumpStep?: number;
  /**
   * 0..1: chance, rolled once per Attack it defends from its own Wind-up, that it swings on when its Wind-up clearly lands first
   * (Releasing at least 10 Ticks before the attacker can), whatever `preempt` says, rather than Feint into a Block.
   */
  readonly pressAhead?: number;
  /**
   * 0..1: with a Weapon that has a Spin-up (the Flail), how much of the full charge it aims for when it has room (its target
   * out of its reach, Staggered, knocked down, Sheathed or busy with an ally). It lets go early when an enemy Wind-up it sees
   * would Release inside its remaining spin, or when the target steps into the ball's reach open, and spins only where the
   * ball lands. 0 = it swings a Flail like any Weapon.
   */
  readonly spinHold?: number;
  /**
   * 0..1: chance, rolled once per Attack it defends when the attacker's Spin-up charge it sees reaches `ai.spinThreat` of full,
   * that it reads the spin: it hits first if its own Wind-up lands before the spin can, Chambers it if it can time it, or steps
   * out of reach, rather than stand and Block a Heavy Blow.
   */
  readonly spinRespect?: number;
  /** 0..1: the chance, each Tick the moment is right (two enemies near, or one down or Staggered), that it begins a Whirlwind hold. 0 = it never Whirlwinds. */
  readonly whirlwindRate?: number;
  /**
   * 0..1: the chance, each Tick it stands Idle near its target with a Weapon that has the Primed Blade and it off, that it switches it on
   * and rested (docs/plans/primed-blade.md; its rest, `aiRestSeconds`, spaces them out). 0 = it never does.
   */
  readonly primeRate?: number;
  /** 0..1: the chance, rolled once per enemy Whirlwind phase it sees (one hold, one Spin), that it answers it. 0 = it answers none. */
  readonly whirlwindRead?: number;
  /**
   * 0..1: the chance, each Tick the moment is as right as can be for its Special (`src/controllers/ai/specialTable.ts`) and it is rested (`aiRestSeconds`), that it uses
   * it: an effect, a cast or a hold (a Whirlwind is `whirlwindRate`'s, a Primed Blade `primeRate`'s). 0 = it uses none.
   */
  readonly specialRate?: number;
  /** 0..1: the chance, rolled once per use it sees of an enemy's effect, cast, hold or Primed Blade (an effect it missed: again each second), that it plays round it. 0 = it plays on as if it had none. */
  readonly specialRead?: number;
  /** 0..1: the chance, rolled once per jumping Attack, that it swings Left or Right (or Overhead) in the air instead of always Overhead. 0 = always Overhead. */
  readonly leapSides?: number;
  /**
   * 0..1: the chance, rolled once per moment a Whirlwind could start at its focus standing alone in its reach (no second enemy
   * near, its focus not down), that it spins anyway (a Showoff). 0 = it spins only at two or more, or a focus down.
   */
  readonly whirlwindAlone?: number;
  /** 0..1: the chance, rolled once per throw, that it throws a dagger at a target not walking away (a Skirmisher). 0 = only at one walking away. */
  readonly throwStanding?: number;
  /**
   * 0..1: the chance, rolled as it picks its tactic with daggers left and its target within that target's reach plus the
   * Disengage margin, that it Disengages to throw from out there (it kites). Out of daggers, a kite ends and it plays Neutral.
   */
  readonly kite?: number;
  /**
   * 0..1: the chance, rolled as it picks an enemy with allies about, that it takes the one most of its allies fight (each
   * ally on its nearest enemy, as seen), of those near its own nearest, rather than spread out (a Pack Hunter).
   */
  readonly gangUp?: number;
  /**
   * 0..1: how much it moves across the line in close (a share of a walk, times each move's own share): stepping into the
   * cut through its own Wind-up and Release, slipping sideways under a Block it means, and veering off the line as it backs
   * out of Recovery. It steps the side it circles (`footwork`), so it needs `footwork` too. 0 = it stays on the line.
   */
  readonly closeFootwork?: number;
  /**
   * 0..1: chance, over a whole Knockdown's time lying on the ground (`kick.knockdownTicks`), that it makes a Recovery Roll (spread evenly
   * over that time as a chance per Tick, so it rolls sooner or later in it): away from its focus's side,
   * onto safe ground (no drop, Lava, Water or Wall within `kick.rollDistance`, or `kick.rollBackDistance` for one back), rising sooner. 0 = it lies its Knockdown out.
   */
  readonly rollRate?: number;
  /**
   * 0..1: against a shield-bearer (the Sword and Shield): how much of a walk it circles at around a shield seen in a Block (at least its
   * `footwork`), and, times one half, the chance per Tick that it swings at once at a shield it sees turned away from it (beyond the
   * Block's arc), in its reach. 0 = it circles a shield as anyone.
   */
  readonly shieldFlank?: number;
  /**
   * 0..1: the chance, rolled once per enemy throw it means to answer, that it Cartwheels off the Throwable's path as it leaves the hand,
   * rather than Block or sidestep it: only from Idle, and to a side with safe, clear ground for the whole of it. 0 = it never Cartwheels.
   */
  readonly cartwheelRate?: number;
  /**
   * 0..1: chance per Tick, from its spacing just out of its reach, that it Cartwheels in past its target's side and swings in the flight:
   * only where the swing would meet the target, on safe, clear ground (such moments are few, mostly as they close in). A fifth of it Disengaging. 0 = it never Attacks out of a Cartwheel.
   */
  readonly cartwheelAttackRate?: number;
  /**
   * 0..1: the chance, rolled once per Cartwheel Attack it begins, that it does not wait for its team's turns (`teamwork`) to make it (a
   * Showoff); above 0 it also Cartwheels in at a Staggered target. It still never swings where it sees a teammate. 0 = it takes its turn.
   */
  readonly cartwheelSolo?: number;
  /**
   * 0..1: chance, rolled as it picks its circling side, that it keeps every enemy near it in front of it (a skilled fighter is
   * hard to flank): with an enemy on its level within reach (and a little more) seen wide of the line to its focus, it steps out of the
   * pincer (back and away from the two) as it circles, Blocks and swings, until both are in front. Never off a flank slot it holds
   * with allies. 0 = it circles as ever.
   */
  readonly keepInView?: number;
  /**
   * 0..1: the chance, rolled once per enemy Kick aimed at it in the Kick's reach, that it braces: it stops moving before the leg arrives, so
   * the Kick only Shoves it, however slow its Reaction Time. A miss (or 0) = it stands still only for one it sees within `ai.kickRange`, as
   * late as its Reaction Time makes it. No use to a shield-bearer, which any Kick knocks down.
   */
  readonly kickBrace?: number;
  /**
   * 0..1: the chance, rolled as it picks an Attack's Direction, that with a Weapon that knocks down only by a leg sweep
   * (`heavyBlow.legSweep`, the Quarterstaff) it swings a Left or a Right at the legs, when a sweep suits (`ai/sweep.ts`: an enemy near, on
   * its feet, and with no opening too short for one). Every other swing it aims at the chest. 0 = it never sweeps.
   */
  readonly legSweepRate?: number;
  /**
   * 0..1: how well it keeps the distance the Head of a Weapon with a shaft (the Halberd, the Sledge Hammer) lands at through its own Wind-up and
   * Release: this share of the way there from the metre it otherwise walks in to, stepping back when too near. Also the chance, rolled as
   * it picks an Attack's Direction, that it picks one whose Head lands from where it stands. 0 = it walks in to a metre with any Weapon.
   */
  readonly headKeep?: number;
  /**
   * 0..1: the chance, rolled once per Knockdown of its target it has the time and room to, that it Stomps it (`ai/stomp.ts`). 0 = it never
   * does. A Style only multiplies it, so a tier at 0 Stomps in no Style.
   */
  readonly stompRate?: number;
  /**
   * 0..1: the chance per Tick, free to Attack with an enemy behind it near enough (`fighter.rearStab`), that it stabs back at it (a Rear Stab,
   * `ai/rear.ts`) rather than turn round. 0 = it never does. A Style only multiplies it, so a tier at 0 never does in any Style.
   */
  readonly rearStabRate?: number;
  /**
   * 0..1: the chance, rolled once per enemy Attack, Kick, throw and Whirlwind phase it would answer, that it defends at all
   * (default 1). On a miss it plans nothing for it and carries on with its own plan. Not a mistake: the mistake roll still runs
   * when it does defend. Only a Quirk sets it (Dumb, 0); a difficulty never does.
   */
  readonly defendRate?: number;
  /**
   * How much (0..1) of its Special's rest (`SpecialTuning.aiRestSeconds`) is still to go as a fight begins (default 0.5; 0: ready at once). Only a
   * Quirk sets it (`AI_QUIRK_KEYS`): the Eager one's.
   */
  readonly startRest?: number;
}

/** The optional AI difficulty parameters (each a chance 0..1), in the order the Editor shows them. */
export const AI_DIFFICULTY_EXTRAS = ['aggression', 'kickRate', 'throwRate', 'footwork', 'pressure', 'caution', 'punish', 'chainRate', 'preempt', 'jumpAttackRate', 'duckRate', 'chamberRate', 'disarmRate', 'landingPunish', 'jumpEscapeRate', 'lowSwingRead', 'holdBreak', 'whiffCheck', 'punishFits', 'teamwork', 'rhythm', 'reactionJitter', 'humanMistakes', 'idleLife', 'jumpStep', 'pressAhead', 'spinHold', 'spinRespect', 'whirlwindRate', 'primeRate', 'whirlwindRead', 'specialRate', 'specialRead', 'leapSides', 'whirlwindAlone', 'throwStanding', 'kite', 'gangUp', 'closeFootwork', 'rollRate', 'shieldFlank', 'cartwheelRate', 'cartwheelAttackRate', 'cartwheelSolo', 'keepInView', 'kickBrace', 'legSweepRate', 'headKeep', 'stompRate', 'rearStabRate'] as const satisfies readonly (keyof AiDifficulty)[];

/** The parts of a difficulty preset a Style scales: its chances, never its Reaction Time, mistake rate or `jumpNav` (a Style is how it fights, not how well). */
export const AI_STYLE_KEYS = ['feintRate', ...AI_DIFFICULTY_EXTRAS] as const satisfies readonly (keyof AiDifficulty)[];
export type AiStyleKey = (typeof AI_STYLE_KEYS)[number];

/**
 * One Style entry, kept in the form it was written in: a multiplier (0 or more) on a preset's chance, or that multiplier
 * with a minimum, `{ mul, min }` (`mul` 0 or more, default 1; `min` 0..1): the result is at least `min`, so a Style's
 * signature move is in use at every tier. Every Style key is a chance, so `min` is one too.
 */
export type AiStyleEntry = number | { readonly mul?: number; readonly min: number };

/** A Style: an entry (`AiStyleEntry`) on each of a difficulty preset's chances it names; the result is clamped to 0..1 (`skillOf`). */
export type AiStyle = Readonly<Partial<Record<AiStyleKey, AiStyleEntry>>>;

/** A Style entry's multiplier and minimum, whichever form it was written in: a plain multiplier `m` is `{ mul: m, min: 0 }`. */
export function styleParts(entry: AiStyleEntry): { mul: number; min: number } {
  return typeof entry === 'number' ? { mul: entry, min: 0 } : { mul: entry.mul ?? 1, min: entry.min };
}

/** The short form of a Style entry: the plain multiplier when `min` is 0, else `{ mul, min }` (the inverse of `styleParts`). */
export function styleEntry(mul: number, min: number): AiStyleEntry {
  return min === 0 ? mul : { mul, min };
}

/**
 * The AI settings a Quirk's `ai` part may name: every optional chance of a difficulty (`AI_DIFFICULTY_EXTRAS`), `defendRate`, `startRest` and
 * `jumpNav`. Never Reaction Time or the mistake rate.
 */
export const AI_QUIRK_KEYS = [...AI_DIFFICULTY_EXTRAS, 'defendRate', 'startRest', 'jumpNav'] as const satisfies readonly (keyof AiDifficulty)[];
export type AiQuirkKey = (typeof AI_QUIRK_KEYS)[number];

/**
 * One entry of a Quirk's `ai` part, kept as written: a number sets the setting (a chance 0..1; on `jumpNav` a whole number of Ticks,
 * -1 or more); `{ mul?, min }` adjusts a chance as a Style entry does (`clamp(max(min, v × mul), 0, 1)`); on `jumpNav` only `{ min }`
 * (whole Ticks, 0 or more), which gives `max(min, jumpNav)`.
 */
export type AiQuirkEntry = AiStyleEntry;

/**
 * A Quirk (docs/plans/enemy-behaviours.md): a hard rule on top of an AI's difficulty and Style. Its `ai` part changes AI settings after
 * the Style (so a Quirk always wins); its `body` part is Mods, folded in after a Troop's Relics; its `sight` replaces `ai.sight` for its
 * AI. All optional.
 */
export interface AiQuirk {
  readonly ai?: Readonly<Partial<Record<AiQuirkKey, AiQuirkEntry>>>;
  readonly body?: RelicEffects;
  /** How far (degrees, either side of where it faces, above 0 and at most 180) its AI sees, in place of `ai.sight` (the last Quirk naming one wins). */
  readonly sight?: number;
}

import { DEFAULT_STYLE, QUIRK_ALIASES, quirkName } from './style';
export { DEFAULT_STYLE, QUIRK_ALIASES, quirkName };

/** The rule-based AI Controller's behaviour and its difficulty presets. */
export interface AiTuning {
  /** Distance (m) to the opponent within which the AI attacks; further away it walks in. */
  readonly attackRange: number;
  /** Closer than this (m) the AI backs off. */
  readonly retreatRange: number;
  /** Distance (m) to the opponent within which the AI Kicks it when it was last seen moving, and within which it stands still against a Kick. */
  readonly kickRange: number;
  /** Chance (0..1) per Tick that an Idle AI Kicks a moving opponent in `kickRange`. 0 = it never Kicks. */
  readonly kickRate: number;
  /** Distance (m) to the opponent within which an Idle AI with daggers left may throw one at it, when it is moving away. */
  readonly throwRange: number;
  /** Chance (0..1) per Tick that an Idle AI throws a dagger at an opponent moving away in range. 0 = it never throws. */
  readonly throwRate: number;
  /** Chance (0..1) per Tick that an unthreatened, in-range, Idle AI starts an Attack (it always punishes an opening). 0 = it never attacks. */
  readonly aggression: number;
  /** A Left or Right swung by a Fighter looking down more than this (degrees, negative: down) hits a Crouch (`lowSwingRead`). */
  readonly duckMaxPitch: number;
  /** The share (0..1) of a full Spin-up charge, as seen, from which an AI with `spinRespect` reads a spin as a Heavy Blow coming. Absent: 1 (only a full one). */
  readonly spinThreat?: number;
  /**
   * How far (degrees, either side of where it faces) an AI with `humanMistakes` (Beginner, Skilled, Expert) sees: an enemy further round,
   * behind it, it does not see Attack, Kick or Throw, so it neither turns to it nor defends (it may yet, if it turns and sees the Wind-up in
   * time). Absent: 180 (it sees all round).
   */
  readonly sight?: number;
  /**
   * How far (degrees, either side of where it faces) the same AI sees sharply: an enemy Attack from further round, in the edge of its sight
   * (up to `ai.sight`, or its Quirk's), it notices late, the later the further round (`sight` in `src/controllers/ai/sight.ts`). Absent, or
   * at least its sight: no edge, it notices every Attack it sees at once.
   */
  readonly focusSight?: number;
  /** Difficulty presets by name (e.g. Easy, Normal, Hard), in file order. */
  readonly difficulties: Readonly<Record<string, AiDifficulty>>;
  /** Styles by name, in file order: how an AI fights, chosen apart from its difficulty. DEFAULT_STYLE is the identity. */
  readonly styles: Readonly<Record<string, AiStyle>>;
  /** Quirks by name, in file order (`ai.quirks`; absent: none): hard rules a Troop or an AI Seat adds on top of its Style. */
  readonly quirks: Readonly<Record<string, AiQuirk>>;
}

export interface TuningData {
  readonly fighter: FighterTuning;
  /** Which Arena a Match, and the Editor, use. */
  readonly arena: ArenaSelection;
  /** Every Arena, keyed by name (data/arenas/<name>.json). */
  readonly arenas: Readonly<Record<string, ArenaGeometry>>;
  /** Every Kit a Generated Arena can be assembled from, keyed by name (data/kits/<name>.json). */
  readonly kits: Readonly<Record<string, Kit>>;
  /** Height, falls and jumps. */
  readonly fall: FallTuning;
  /** The Weapon roster, keyed by name, in file order; the first is the default Weapon. */
  readonly weapons: Readonly<Record<string, WeaponTuning>>;
  readonly hitZones: Readonly<Record<HitZone, HitZoneTuning>>;
  readonly chamber: ChamberTuning;
  readonly kick: KickTuning;
  readonly disarm: DisarmTuning;
  readonly punch: PunchTuning;
  /** How a giant fights: what its blade and its Stomp do (`src/tuning/giant.ts`). */
  readonly giant: GiantTuning;
  /** The Forms a Fighter may be turned into for a while, by name (data/forms.json, docs/plans/forms.md). */
  readonly forms: FormsTuning;
  readonly whirlwind: WhirlwindTuning;
  readonly rage: RageTuning;
  /** Every Special, and who has it with no Weapon in hand (data/specials.json): docs/plans/specials.md. */
  readonly specials: SpecialsTuning;
  readonly dagger: DaggerTuning;
  /** Every Throwable but the Throwing Knives (data/throwables.json), keyed by name: docs/plans/throwables.md. Read any with `throwableTuning`. */
  readonly throwables: Readonly<Record<string, ThrowableTuning>>;
  /** What is thrown but never carried (data/projectiles.json), keyed by name: a cast's `shots` (docs/plans/specials.md). Read anything in flight with `projectileTuning`. */
  readonly projectiles: Readonly<Record<string, ProjectileTuning>>;
  readonly block: BlockTuning;
  readonly match: MatchTuning;
  /** What a Run keeps across its Floors: the Stairs and the fade, the fires' heal and revive, the Inventory, the loot (docs/plans/delver.md). */
  readonly dungeon: DungeonTuning;
  /** A Delver Run's Floor generator (data/delver.json): the lattice of rooms, passages and kinds, and the Floors' flow cell (docs/plans/delver.md). */
  readonly delver: DelverTuning;
  /** Every Relic, in file order (data/relics.json); an Encounter's enemies name theirs. */
  readonly relics: readonly RelicTuning[];
  /** Every Consumable, in file order (data/consumables.json, docs/plans/delver.md Stage 10): used once from a Relic slot. */
  readonly consumables: readonly ConsumableTuning[];
  /** What a kill earns the party (XP) and the Upgrades XP buys at a fire (data/upgrades.json, docs/plans/delver-xp.md). */
  readonly upgrades: UpgradesTuning;
  /** A Battle's armies, Battlefield, Crowd and Rout (data/battle.json): docs/plans/big-battle.md. */
  readonly battle: BattleTuning;
  readonly skeleton: SkeletonTuning;
  readonly ai: AiTuning;
  /** How feet step whenever the body moves (the Gait). */
  readonly gait: GaitTuning;
  /** How much a drawn body moves of its own accord (presentation only; not hashed). */
  readonly sway: SwayTuning;
  /** Where the game camera sits (presentation only; not hashed). */
  readonly camera: CameraTuning;
  /** How far the fight's sounds carry (presentation only; not hashed). */
  readonly audio: AudioTuning;
  /** Every default Motion, keyed by name. Always contains `Idle`. */
  readonly motions: Readonly<Record<string, Motion>>;
  /**
   * Motion overrides: per Weapon name, the Motions that Weapon plays instead of
   * the default of the same name. Look Motions up with `weaponMotion`.
   */
  readonly motionOverrides: Readonly<Record<string, Readonly<Record<string, Motion>>>>;
  /**
   * Set only on the Tuning Data of a Fighter that is not the standard Size (`sizedTuning`): its Size, and the standard Skeleton the
   * Motions are authored for, which their targets are scaled from. Never in a loaded file, and not hashed.
   */
  readonly size?: { readonly height: number; readonly thick: number; readonly skeleton: SkeletonTuning };
}

/** A Throwable by name (default: the Throwing Knives). Throws on an unknown name. */
export function throwableTuning(tuning: Pick<TuningData, 'dagger' | 'throwables'>, name: string = THROWING_KNIVES): ThrowableTuning {
  if (name === THROWING_KNIVES) return tuning.dagger;
  const t = tuning.throwables[name];
  if (!t) throw new Error(`Unknown Throwable "${name}"`);
  return t;
}

/**
 * What flies under `name` (default: a Throwing Knife): a Throwable, or one of `projectiles`, which nobody carries. Whatever asks about something in
 * flight, or something that flew (an event's `kind`), asks this; whatever asks about what a Fighter carries asks `throwableTuning`. Throws on an unknown name.
 */
export function projectileTuning(tuning: Pick<TuningData, 'dagger' | 'throwables' | 'projectiles'>, name?: string): ProjectileTuning {
  return (name !== undefined && tuning.projectiles[name]) || throwableTuning(tuning, name);
}

/** Every Throwable's name: the Throwing Knives first, then data/throwables.json in file order. */
export const throwableNames = (tuning: Pick<TuningData, 'throwables'>): string[] => [THROWING_KNIVES, ...Object.keys(tuning.throwables)];

/** The default Weapon: the first in the roster. */
export function defaultWeaponName(tuning: Pick<TuningData, 'weapons'>): string {
  return Object.keys(tuning.weapons)[0]!;
}

/** A Weapon of the roster by name. Throws on an unknown name. */
export function weaponByName(tuning: Pick<TuningData, 'weapons'>, name: string): WeaponTuning {
  const w = tuning.weapons[name];
  if (!w) throw new Error(`Unknown Weapon "${name}" (have: ${Object.keys(tuning.weapons).join(', ')})`);
  return w;
}

/** The shield a Fighter wielding `weapon` carries (the Sword and Shield's), or undefined: every Shield Block rule asks this (docs/plans/sword-and-shield.md). */
export function hasShield(tuning: Pick<TuningData, 'weapons'>, weapon: string): WeaponShield | undefined {
  return weaponByName(tuning, weapon).shield;
}

/** `tuning` with some fields of one Weapon changed (default: the default Weapon), e.g. for tests and experiments. */
export function withWeapon(tuning: TuningData, patch: Partial<WeaponTuning>, name = defaultWeaponName(tuning)): TuningData {
  return { ...tuning, weapons: { ...tuning.weapons, [name]: { ...weaponByName(tuning, name), ...patch } } };
}

/**
 * The Motion a Fighter wielding `weapon` plays for `name`: the Weapon's override
 * if it has one, otherwise the default. Every Motion lookup goes through here.
 */
export function weaponMotion(tuning: Pick<TuningData, 'motions' | 'motionOverrides'>, weapon: string, name: string): Motion | undefined {
  if (name.endsWith(MIRROR_SUFFIX)) {
    const base = weaponMotion(tuning, weapon, name.slice(0, -MIRROR_SUFFIX.length));
    return base && mirroredMotion(base, guardKey(tuning, weapon));
  }
  return tuning.motionOverrides[weapon]?.[name] ?? tuning.motions[name];
}

/**
 * The suffix that names a Motion's mirror image (`OverheadMirror`): the Motion as `weapon` plays it, left for right, so the off hand
 * does what the sword hand did. Never a file: made from the Motion it names when asked for (`mirroredMotion`). The Twin Swords' off
 * hand swings with it (docs/plans/twin-swords.md).
 */
export const MIRROR_SUFFIX = 'Mirror';

/** The Motion `name` names: itself, or the Motion it mirrors. */
export const unmirroredName = (name: string): string => (name.endsWith(MIRROR_SUFFIX) ? name.slice(0, -MIRROR_SUFFIX.length) : name);

/** `name`'s mirror image (`mirror` true), or `name` itself. */
export const mirrorName = (name: string, mirror: boolean): string => (mirror ? name + MIRROR_SUFFIX : name);

/**
 * `motion` mirrored left for right, as a Weapon with `guard` plays it: a channel linked to the guard stays linked (a hand's link moving
 * to the other hand with it), so the mirror starts and ends on the guard itself and a guard need not be its own mirror image; the
 * rest swap: the hands swap sides, x mirrored (a hand's rotation is written for
 * the mirror image already: see `OffHandTarget`), the torso twists the other way, the pelvis shifts to the other side and a body rolls the
 * other way. The feet stay where they are, so a Fighter alternating hands never steps for it. Pure: the same Motion and guard always give
 * the same mirror (remembered, by the very objects, as Tuning Data is never changed in place).
 */
export function mirroredMotion(motion: Motion, guard: PoseKey): Motion {
  let byGuard = mirrors.get(motion);
  if (!byGuard) mirrors.set(motion, (byGuard = new WeakMap()));
  let mirrored = byGuard.get(guard);
  if (!mirrored) byGuard.set(guard, (mirrored = mirrorMotion(motion, guard)));
  return mirrored;
}

const mirrors = new WeakMap<Motion, WeakMap<PoseKey, Motion>>();

function mirrorMotion(motion: Motion, guard: PoseKey): Motion {
  const flip = (v: Vec3): Vec3 => ({ x: -v.x, y: v.y, z: v.z });
  const poseKeys = motion.poseKeys.map((k): PoseKey => {
    // A channel linked to the guard stays linked: the mirror starts and ends on the guard itself, not on its mirror image.
    const linked = (c: PoseKeyChannel) => k.idle?.includes(c) === true;
    const own = (c: PoseKeyChannel) => (linked(c) ? undefined : k[c]) as never;
    const right = own('rightHand') as PoseKey['rightHand'];
    const left = own('leftHand') as PoseKey['leftHand'];
    const torso = own('torso') as PoseKey['torso'];
    const hip = own('hip') as PoseKey['hip'];
    const body = own('body') as PoseKey['body'];
    const kickFoot = own('kickFoot') as PoseKey['kickFoot'];
    const leftRotation = left?.rotation ?? guard.leftHand?.rotation ?? right?.rotation ?? guard.rightHand?.rotation ?? { x: 0, y: 0, z: 0 };
    // Each hand's link goes with the hand: the hand that plays the other's channel is linked where that one was.
    const swap: Partial<Record<PoseKeyChannel, PoseKeyChannel>> = { rightHand: 'leftHand', leftHand: 'rightHand' };
    const idle = k.idle?.map((c) => swap[c] ?? c);
    return {
      time: k.time,
      ease: k.ease,
      ...(k.path && { path: k.path }),
      ...(idle && { idle }),
      ...(left && { rightHand: { position: flip(left.position), rotation: leftRotation } }),
      ...(right && { leftHand: { position: flip(right.position), rotation: right.rotation } }),
      ...(torso && { torso: { twist: -torso.twist, lean: torso.lean } }),
      ...(hip && { hip: { ...flip(hip), ...(hip.twist !== undefined && { twist: -hip.twist }) } }),
      ...(k.hipTurn !== undefined && { hipTurn: 0 - k.hipTurn }),
      ...(k.leftFoot && { leftFoot: k.leftFoot }),
      ...(k.rightFoot && { rightFoot: k.rightFoot }),
      ...(kickFoot && { kickFoot }),
      ...(body && { body: { ...body, ...(body.roll !== undefined && { roll: -body.roll }), ...(body.side !== undefined && { side: -body.side }) } }),
    };
  });
  return { ...motion, name: motion.name + MIRROR_SUFFIX, poseKeys };
}

/** The guard of a Fighter wielding `weapon`: the first Pose Key of its Idle (its override, or the default). Linked channels take their value from it. */
export function guardKey(tuning: Pick<TuningData, 'motions' | 'motionOverrides'>, weapon: string): PoseKey {
  return weaponMotion(tuning, weapon, 'Idle')!.poseKeys[0]!;
}

/**
 * Check every channel linked to the guard against every Weapon that plays it: an Idle links nothing, and each
 * Weapon's guard sets every channel a Motion it plays links. Throws TuningDataError naming the path.
 */
export function checkIdleLinks(tuning: Pick<TuningData, 'weapons' | 'motions' | 'motionOverrides'>): void {
  const idles = [tuning.motions.Idle, ...Object.values(tuning.motionOverrides).map((own) => own.Idle)];
  for (const idle of idles) if (idle && linksIdle(idle)) throw new TuningDataError(`motions/Idle: the Idle Motion cannot link a channel to "idle"`);
  for (const weapon of Object.keys(tuning.weapons)) {
    const guard = guardKey(tuning, weapon);
    for (const name of Object.keys(tuning.motions)) {
      const motion = weaponMotion(tuning, weapon, name)!;
      motion.poseKeys.forEach((k, i) => {
        for (const c of k.idle ?? []) {
          if (guard[c] === undefined) {
            const at = tuning.motionOverrides[weapon]?.[name] ? `motionOverrides/${weapon}/${name}` : `motions/${name}`;
            throw new TuningDataError(`${at}.poseKeys[${i}].${c} is linked to "idle", but ${weapon}'s Idle does not set ${c} in its first Pose Key`);
          }
        }
      });
    }
  }
}

/** The Special `name`. Throws on an unknown name. */
export function specialByName(tuning: Pick<TuningData, 'specials'>, name: string): SpecialTuning {
  const special = tuning.specials.specials[name];
  if (!special) throw new Error(`Unknown Special "${name}"`);
  return special;
}

/**
 * Check that every Special a Weapon names (`special`), and the one of bare hands (`specials.unarmed`), exists, and that whoever has it can play it:
 * each Motion it plays (`specialMotions`) is there for the Weapon, its own override or the default. Every cast's and hold's Motions (with their markers) and
 * a cast's projectile must exist, had by anyone or not, and so must the Stomp a giant's Kick is (`giant.stomp`). Throws TuningDataError naming the Weapon.
 */
export function checkSpecials(tuning: Pick<TuningData, 'weapons' | 'motions' | 'motionOverrides' | 'specials' | 'projectiles' | 'giant'>): void {
  const { unarmed, specials } = tuning.specials;
  const check = (name: string, weapon: string, at: string) => {
    const special = specials[name];
    if (!special) throw new TuningDataError(`${at} must be one of ${Object.keys(specials).join(', ')}, got ${JSON.stringify(name)}`);
    const missing = specialMotions(special).find((motion) => !weaponMotion(tuning, weapon, motion));
    if (missing) throw new TuningDataError(`${at}: the ${name} plays the Motion "${missing}", which ${weapon} has not`);
  };
  for (const special of Object.values(specials)) {
    const at = `specials.specials.${special.name}`;
    const plays = (name: string, markers: readonly string[] = []) => {
      const motion = tuning.motions[name];
      if (!motion) throw new TuningDataError(`${at}.motion: no Motion "${name}" in data/motions/`);
      for (const marker of markers) if (motion.markers[marker] === undefined) throw new TuningDataError(`${at}.motion: the Motion "${name}" needs a ${marker} marker`);
    };
    if (special.kind === 'hold') {
      const { reach, lift, throw: thrown, heldLift, heldCarry, heldThrow } = holdMotions(special);
      plays(reach, ['windUpEnd', 'releaseEnd']);
      plays(thrown, ['releaseEnd']);
      for (const name of [lift, heldLift, heldThrow, ...(heldCarry === undefined ? [] : [heldCarry])]) plays(name);
    }
    if (special.kind === 'wave' && !tuning.projectiles[special.projectile]?.arc) throw new TuningDataError(`${at}.projectile: no projectile "${special.projectile}" with an arc in data/projectiles.json`);
    if (special.kind !== 'cast') continue;
    plays(special.motion, ['windUpEnd', 'releaseEnd']);
    if (special.shots && !tuning.projectiles[special.shots.projectile]) throw new TuningDataError(`${at}.shots.projectile: no projectile "${special.shots.projectile}" in data/projectiles.json`);
    const { rounds = 1, roundTicks = 0 } = special.shots ?? {};
    for (const motion of [tuning.motions[special.motion]!, ...Object.values(tuning.motionOverrides).flatMap((own) => own[special.motion] ?? [])]) {
      const last = secondsToTicks(motion.markers.releaseEnd!) + (rounds - 1) * roundTicks;
      if (last >= secondsToTicks(motion.duration)) throw new TuningDataError(`${at}.shots.rounds: the last leaves on Tick ${last}, after the Motion "${special.motion}" is over`);
    }
  }
  for (const [weapon, { special }] of Object.entries(tuning.weapons)) {
    if (special !== undefined && special === unarmed) throw new TuningDataError(`weapons/${weapon}.special: the ${special} is the bare hands' alone (specials.unarmed)`);
    if (special !== undefined) check(special, weapon, `weapons/${weapon}.special`);
    // With no Weapon in hand a Fighter still plays its Weapon's Motions.
    if (unarmed !== undefined) check(unarmed, weapon, 'specials.unarmed');
  }
  const stomp = specials[tuning.giant.stomp];
  if (stomp?.kind !== 'cast' || !stomp.stomp) throw new TuningDataError(`giant.stomp must be a cast with a stomp in data/specials.json, got ${JSON.stringify(tuning.giant.stomp)}`);
}

/**
 * Check a Motion override against the default it replaces: it must have the
 * same name as an existing default and keep every marker the default has (the
 * markers its Action needs). Throws TuningDataError naming the path.
 */
export function checkMotionOverride(defaults: Readonly<Record<string, Motion>>, weapon: string, motion: Motion): void {
  const at = `motionOverrides/${weapon}/${motion.name}`;
  const base = defaults[motion.name];
  if (!base) throw new TuningDataError(`${at}: there is no default Motion "${motion.name}" to override`);
  for (const marker of Object.keys(base.markers)) {
    if (motion.markers[marker] === undefined) throw new TuningDataError(`${at}.markers.${marker} is required (the default Motion has it)`);
  }
}

const SKELETON_KEYS = [
  'pelvisHeight',
  'hipWidth',
  'thigh',
  'shin',
  'ankleHeight',
  'spine',
  'shoulderWidth',
  'neck',
  'headRadius',
  'upperArm',
  'forearm',
] as const satisfies readonly (keyof SkeletonTuning)[];

function fraction(obj: Record<string, unknown>, key: string, where: string): number {
  const v = finiteNumber(obj, key, where);
  if (v < 0 || v > 1) throw new TuningDataError(`${where}.${key} must be between 0 and 1, got ${v}`);
  return v;
}

function wholeTicks(obj: Record<string, unknown>, key: string, where: string): number {
  const v = positiveNumber(obj, key, where);
  if (!Number.isInteger(v)) throw new TuningDataError(`${where}.${key} must be a whole number of Ticks, got ${v}`);
  return v;
}

function parseDisarm(raw: unknown): DisarmTuning {
  const d = record(raw, 'disarm');
  const b = record(d.bind, 'disarm.bind');
  const shoulderAngle = nonNegativeNumber(d, 'shoulderAngle', 'disarm');
  if (shoulderAngle > 180) throw new TuningDataError(`disarm.shoulderAngle must be at most 180 degrees, got ${shoulderAngle}`);
  return {
    flightSeconds: positiveNumber(d, 'flightSeconds', 'disarm'),
    arcHeight: nonNegativeNumber(d, 'arcHeight', 'disarm'),
    distance: nonNegativeNumber(d, 'distance', 'disarm'),
    primedDistance: nonNegativeNumber(d, 'primedDistance', 'disarm'),
    shoulderAngle,
    bind: {
      lockSeconds: positiveNumber(b, 'lockSeconds', 'disarm.bind'),
      wrenchSeconds: positiveNumber(b, 'wrenchSeconds', 'disarm.bind'),
      followSeconds: positiveNumber(b, 'followSeconds', 'disarm.bind'),
      radius: nonNegativeNumber(b, 'radius', 'disarm.bind'),
      arcHeight: nonNegativeNumber(b, 'arcHeight', 'disarm.bind'),
      pushDistance: nonNegativeNumber(b, 'pushDistance', 'disarm.bind'),
      pushSeconds: positiveNumber(b, 'pushSeconds', 'disarm.bind'),
    },
    reach: positiveNumber(d, 'reach', 'disarm'),
    returnSeconds: positiveNumber(d, 'returnSeconds', 'disarm'),
  };
}

function parsePunch(raw: unknown): PunchTuning {
  const p = record(raw, 'punch');
  return {
    damage: nonNegativeNumber(p, 'damage', 'punch'),
    fistRadius: positiveNumber(p, 'fistRadius', 'punch'),
    slowSeconds: positiveNumber(p, 'slowSeconds', 'punch'),
    restSeconds: nonNegativeNumber(p, 'restSeconds', 'punch'),
  };
}

function parseKick(raw: unknown): KickTuning {
  const k = record(raw, 'kick');
  return {
    knockdownDamage: finiteNumber(k, 'knockdownDamage', 'kick'),
    shoveDamage: finiteNumber(k, 'shoveDamage', 'kick'),
    knockdownSlide: finiteNumber(k, 'knockdownSlide', 'kick'),
    shoveSlide: finiteNumber(k, 'shoveSlide', 'kick'),
    knockdownSlideTicks: wholeTicks(k, 'knockdownSlideTicks', 'kick'),
    shoveSlideTicks: wholeTicks(k, 'shoveSlideTicks', 'kick'),
    knockdownTicks: wholeTicks(k, 'knockdownTicks', 'kick'),
    wallSlamDamage: nonNegativeNumber(k, 'wallSlamDamage', 'kick'),
    wallSlamSpeed: positiveNumber(k, 'wallSlamSpeed', 'kick'),
    whiffRecovery: wholeTicks(k, 'whiffRecovery', 'kick'),
    legRadius: positiveNumber(k, 'legRadius', 'kick'),
    rollDistance: positiveNumber(k, 'rollDistance', 'kick'),
    rollBackDistance: positiveNumber(k, 'rollBackDistance', 'kick'),
    rollRiseFrom: finiteNumber(k, 'rollRiseFrom', 'kick'),
    rollBackRiseFrom: finiteNumber(k, 'rollBackRiseFrom', 'kick'),
    carryFactor: finiteNumber(k, 'carryFactor', 'kick'),
    carrySlideTicks: wholeTicks(k, 'carrySlideTicks', 'kick'),
    lungeDistance: nonNegativeNumber(k, 'lungeDistance', 'kick'),
    lungeTicks: wholeTicks(k, 'lungeTicks', 'kick'),
    assistAngle: nonNegativeNumber(k, 'assistAngle', 'kick'),
    assistRange: nonNegativeNumber(k, 'assistRange', 'kick'),
    stompDamage: nonNegativeNumber(k, 'stompDamage', 'kick'),
    stompRange: nonNegativeNumber(k, 'stompRange', 'kick'),
    stompStep: nonNegativeNumber(k, 'stompStep', 'kick'),
    stompReach: positiveNumber(k, 'stompReach', 'kick'),
    stompRest: nonNegativeNumber(k, 'stompRest', 'kick'),
  };
}

function parseWhirlwind(raw: unknown): WhirlwindTuning {
  const w = record(raw, 'whirlwind');
  const turns = positiveNumber(w, 'turns', 'whirlwind');
  if (!Number.isInteger(turns)) throw new TuningDataError(`whirlwind.turns must be a whole number, got ${turns}`);
  // A phase that rounds to no Ticks would never run (armTicks, turnTicks and recoveryTicks are `secondsToTicks` of these).
  const seconds = (key: string): number => {
    const v = positiveNumber(w, key, 'whirlwind');
    if (secondsToTicks(v) < 1) throw new TuningDataError(`whirlwind.${key} must be at least one Tick (${TICK_SECONDS} s), got ${v}`);
    return v;
  };
  return {
    armSeconds: seconds('armSeconds'),
    holdWalkFactor: fraction(w, 'holdWalkFactor', 'whirlwind'),
    turns,
    turnSeconds: seconds('turnSeconds'),
    driveSpeed: nonNegativeNumber(w, 'driveSpeed', 'whirlwind'),
    steerSpeed: nonNegativeNumber(w, 'steerSpeed', 'whirlwind'),
    damageFactor: nonNegativeNumber(w, 'damageFactor', 'whirlwind'),
    knockdownSlide: nonNegativeNumber(w, 'knockdownSlide', 'whirlwind'),
    knockdownSlideTicks: wholeTicks(w, 'knockdownSlideTicks', 'whirlwind'),
    blockSlide: nonNegativeNumber(w, 'blockSlide', 'whirlwind'),
    blockSlideTicks: wholeTicks(w, 'blockSlideTicks', 'whirlwind'),
    allySlide: nonNegativeNumber(w, 'allySlide', 'whirlwind'),
    allySlideTicks: wholeTicks(w, 'allySlideTicks', 'whirlwind'),
    recoverySeconds: seconds('recoverySeconds'),
  };
}

function parseDagger(raw: unknown): DaggerTuning {
  const d = record(raw, 'dagger');
  return {
    count: wholeTicks(d, 'count', 'dagger'),
    delveKills: delveKillCount(d, 'dagger'),
    speed: positiveNumber(d, 'speed', 'dagger'),
    gravity: finiteNumber(d, 'gravity', 'dagger'),
    loft: finiteNumber(d, 'loft', 'dagger'),
    homingCone: finiteNumber(d, 'homingCone', 'dagger'),
    homingRange: finiteNumber(d, 'homingRange', 'dagger'),
    homingTurn: finiteNumber(d, 'homingTurn', 'dagger'),
    radius: positiveNumber(d, 'radius', 'dagger'),
    maxTicks: wholeTicks(d, 'maxTicks', 'dagger'),
    damage: finiteNumber(d, 'damage', 'dagger'),
    slowFactor: positiveNumber(d, 'slowFactor', 'dagger'),
    slowTicks: wholeTicks(d, 'slowTicks', 'dagger'),
    throwWalkFactor: positiveNumber(d, 'throwWalkFactor', 'dagger'),
    maxHoldTicks: wholeTicks(d, 'maxHoldTicks', 'dagger'),
    blockImpact: finiteNumber(d, 'blockImpact', 'dagger'),
    ...DAGGER_RULES,
  };
}

/**
 * One `ai.styles` entry: a multiplier (a number 0 or more), kept a number, or `{ mul?, min }` (`mul` 0 or more, `min`
 * 0..1), kept as written (so the Tuning Data hash of a Style written as before is as before).
 */
function parseStyleEntry(m: Record<string, unknown>, key: string, where: string): AiStyleEntry {
  const v = m[key];
  if (typeof v === 'number') return nonNegativeNumber(m, key, where);
  const at = `${where}.${key}`;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new TuningDataError(`${at} must be a multiplier (a number) or { mul, min }, got ${JSON.stringify(v)}`);
  const e = v as Record<string, unknown>;
  for (const k of Object.keys(e)) if (k !== 'mul' && k !== 'min') throw new TuningDataError(`${at}.${k}: a Style entry is a multiplier or { mul, min }`);
  if (e.min === undefined) throw new TuningDataError(`${at}: an object entry needs a min (0..1); write a plain multiplier as a number`);
  const min = fraction(e, 'min', at);
  return e.mul === undefined ? { min } : { mul: nonNegativeNumber(e, 'mul', at), min };
}

function parseAi(raw: unknown): AiTuning {
  const ai = record(raw, 'ai');
  const d = record(ai.difficulties, 'ai.difficulties');
  const names = Object.keys(d);
  if (names.length === 0) throw new TuningDataError('ai.difficulties must define at least one difficulty');
  const difficulties = Object.fromEntries(
    names.map((name) => {
      const where = `ai.difficulties.${name}`;
      const p = record(d[name], where);
      const reactionTime = finiteNumber(p, 'reactionTime', where);
      if (reactionTime < 0) throw new TuningDataError(`${where}.reactionTime must be >= 0, got ${reactionTime}`);
      const extras = Object.fromEntries(AI_DIFFICULTY_EXTRAS.filter((k) => p[k] !== undefined).map((k) => [k, fraction(p, k, where)]));
      let jumpNav: { jumpNav?: number } = {};
      if (p.jumpNav !== undefined) {
        const n = finiteNumber(p, 'jumpNav', where);
        if (!Number.isInteger(n) || n < -1) throw new TuningDataError(`${where}.jumpNav must be a whole number of Ticks, -1 or more, got ${n}`);
        jumpNav = { jumpNav: n };
      }
      return [name, { reactionTime, mistakeRate: fraction(p, 'mistakeRate', where), feintRate: fraction(p, 'feintRate', where), ...extras, ...jumpNav }];
    }),
  );
  const st = record(ai.styles, 'ai.styles');
  const styles = Object.fromEntries(
    Object.keys(st).map((name) => {
      const where = `ai.styles.${name}`;
      if (name === RANDOM_PICK) throw new TuningDataError(`${where}: "${RANDOM_PICK}" names a random Style, not a Style`);
      const m = record(st[name], where);
      for (const k of Object.keys(m)) {
        if (!(AI_STYLE_KEYS as readonly string[]).includes(k)) throw new TuningDataError(`${where}.${k}: a Style scales only ${AI_STYLE_KEYS.join(', ')}`);
      }
      const style: AiStyle = Object.fromEntries(AI_STYLE_KEYS.filter((k) => m[k] !== undefined).map((k) => [k, parseStyleEntry(m, k, where)]));
      return [name, style];
    }),
  );
  if (!styles[DEFAULT_STYLE] || Object.keys(styles[DEFAULT_STYLE]).length > 0) throw new TuningDataError(`ai.styles.${DEFAULT_STYLE} must be present and empty: it is the default Style, which changes nothing`);
  const quirks = ai.quirks === undefined ? {} : parseQuirks(ai.quirks);
  return {
    attackRange: positiveNumber(ai, 'attackRange', 'ai'),
    retreatRange: positiveNumber(ai, 'retreatRange', 'ai'),
    kickRange: positiveNumber(ai, 'kickRange', 'ai'),
    kickRate: fraction(ai, 'kickRate', 'ai'),
    throwRange: positiveNumber(ai, 'throwRange', 'ai'),
    throwRate: fraction(ai, 'throwRate', 'ai'),
    aggression: fraction(ai, 'aggression', 'ai'),
    duckMaxPitch: finiteNumber(ai, 'duckMaxPitch', 'ai'),
    ...(ai.spinThreat !== undefined && { spinThreat: fraction(ai, 'spinThreat', 'ai') }),
    ...(ai.sight !== undefined && { sight: sight(ai) }),
    ...(ai.focusSight !== undefined && { focusSight: sight(ai, 'ai', 'focusSight') }),
    difficulties,
    styles,
    quirks,
  };
}

/** A `sight` (`ai.sight`, `ai.focusSight`, a Quirk's): degrees, above 0 and at most 180. */
function sight(m: Record<string, unknown>, where = 'ai', key = 'sight'): number {
  const v = positiveNumber(m, key, where);
  if (v > 180) throw new TuningDataError(`${where}.${key}: at most 180 (degrees either side of its facing)`);
  return v;
}

/** The Quirk named `name` (an old name, `QUIRK_ALIASES`, reads as its new one), or undefined when Tuning Data has none of that name. */
export function quirkByName(tuning: Pick<TuningData, 'ai'>, name: string): AiQuirk | undefined {
  return Object.hasOwn(tuning.ai.quirks, quirkName(name)) ? tuning.ai.quirks[quirkName(name)] : undefined;
}

/** `ai.quirks`: name → `{ ai?, body? }` (`AiQuirk`). */
function parseQuirks(raw: unknown): Readonly<Record<string, AiQuirk>> {
  const q = record(raw, 'ai.quirks');
  return Object.fromEntries(
    Object.keys(q).map((name) => {
      const where = `ai.quirks.${name}`;
      if (name === RANDOM_PICK) throw new TuningDataError(`${where}: "${RANDOM_PICK}" is not a Quirk name`);
      if (name in QUIRK_ALIASES) throw new TuningDataError(`${where}: "${name}" is an old name, now "${QUIRK_ALIASES[name]}"`);
      const m = record(q[name], where);
      for (const k of Object.keys(m)) if (k !== 'ai' && k !== 'body' && k !== 'sight') throw new TuningDataError(`${where}.${k}: a Quirk has only an ai part, a body part and a sight`);
      let ai: Partial<Record<AiQuirkKey, AiQuirkEntry>> | undefined;
      if (m.ai !== undefined) {
        const at = `${where}.ai`;
        const a = record(m.ai, at);
        for (const k of Object.keys(a)) if (!(AI_QUIRK_KEYS as readonly string[]).includes(k)) throw new TuningDataError(`${at}.${k}: a Quirk changes only ${AI_QUIRK_KEYS.join(', ')}`);
        ai = Object.fromEntries(AI_QUIRK_KEYS.filter((k) => a[k] !== undefined).map((k) => [k, k === 'jumpNav' ? parseQuirkJumpNav(a, at) : parseQuirkChance(a, k, at)]));
      }
      const body = m.body === undefined ? undefined : parseRelicEffects(m.body, `${where}.body`);
      const quirk: AiQuirk = { ...(ai && { ai }), ...(body && { body }), ...(m.sight !== undefined && { sight: sight(m, where) }) };
      return [name, quirk];
    }),
  );
}

/** A Quirk's entry on a chance: a number sets it (0..1), `{ mul?, min }` adjusts it as a Style entry does (`parseStyleEntry`). */
function parseQuirkChance(a: Record<string, unknown>, key: string, where: string): AiQuirkEntry {
  return typeof a[key] === 'number' ? fraction(a, key, where) : parseStyleEntry(a, key, where);
}

/** A Quirk's `jumpNav`: a whole number of Ticks, -1 or more, sets it; `{ min }` (whole Ticks, 0 or more) raises it to at least that. */
function parseQuirkJumpNav(a: Record<string, unknown>, where: string): AiQuirkEntry {
  const v = a.jumpNav;
  const at = `${where}.jumpNav`;
  if (typeof v === 'number') {
    if (!Number.isInteger(v) || v < -1) throw new TuningDataError(`${at} must be a whole number of Ticks, -1 or more, got ${v}`);
    return v;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.keys(v).length !== 1 || !('min' in v)) throw new TuningDataError(`${at} must be a whole number of Ticks or { min } (jumpNav takes no multiplier), got ${JSON.stringify(v)}`);
  const min = (v as { min: unknown }).min;
  if (typeof min !== 'number' || !Number.isInteger(min) || min < 0) throw new TuningDataError(`${at}.min must be a whole number of Ticks, 0 or more, got ${JSON.stringify(min)}`);
  return { min };
}

function parseHearing(au: Record<string, unknown>, where: string): Hearing {
  const near = nonNegativeNumber(au, 'near', where);
  const far = positiveNumber(au, 'far', where);
  if (far <= near) throw new TuningDataError(`${where}.far (${far}) must be beyond ${where}.near (${near})`);
  const farWet = nonNegativeNumber(au, 'farWet', where);
  const pan = nonNegativeNumber(au, 'pan', where);
  if (farWet > 1) throw new TuningDataError(`${where}.farWet must be at most 1, got ${farWet}`);
  if (pan > 1) throw new TuningDataError(`${where}.pan must be at most 1, got ${pan}`);
  return { near, far, rolloff: positiveNumber(au, 'rolloff', where), muffle: positiveNumber(au, 'muffle', where), farWet, pan };
}

function parseAudio(au: Record<string, unknown>): AudioTuning {
  const cr = record(au.crowd, 'audio.crowd');
  const crowd: CrowdHearing = {
    ...parseHearing(cr, 'audio.crowd'),
    full: positiveNumber(cr, 'full', 'audio.crowd'),
    blowRange: nonNegativeNumber(cr, 'blowRange', 'audio.crowd'),
    blows: nonNegativeNumber(cr, 'blows', 'audio.crowd'),
    cries: nonNegativeNumber(cr, 'cries', 'audio.crowd'),
    shouts: nonNegativeNumber(cr, 'shouts', 'audio.crowd'),
  };
  return { ...parseHearing(au, 'audio'), crowd, spottedGap: nonNegativeNumber(au, 'spottedGap', 'audio'), voices: parseVoices(au.voices), steps: parseSteps(au.steps), music: parseMusic(au.music) };
}

function parseMusic(raw: unknown): MusicTuning {
  const mu = record(raw, 'audio.music');
  const tr = record(mu.tracks, 'audio.music.tracks');
  const track = (mood: MusicMood): MusicTrack => {
    const where = `audio.music.tracks.${mood}`;
    const t = record(tr[mood], where);
    if (typeof t.file !== 'string' || t.file === '') throw new TuningDataError(`${where}.file must be a file name, got ${JSON.stringify(t.file)}`);
    if (t.gapless !== undefined && typeof t.gapless !== 'boolean') throw new TuningDataError(`${where}.gapless must be true or false, got ${JSON.stringify(t.gapless)}`);
    return { file: t.file, level: fraction(t, 'level', where), gapless: t.gapless === true };
  };
  return {
    tracks: { calm: track('calm'), ...(tr.mirror === undefined ? {} : { mirror: track('mirror') }), combat: track('combat'), ...(tr.mirrorFight === undefined ? {} : { mirrorFight: track('mirrorFight') }), boss: track('boss') },
    fade: positiveNumber(mu, 'fade', 'audio.music'),
    calmAfter: nonNegativeNumber(mu, 'calmAfter', 'audio.music'),
    traitorRange: positiveNumber(mu, 'traitorRange', 'audio.music'),
  };
}

function parseSteps(raw: unknown): StepHearing {
  const st = record(raw, 'audio.steps');
  const hearing = parseHearing(st, 'audio.steps');
  const perPace = (key: string, positive: boolean): Record<StepPaceName, number> => {
    const r = record(st[key], `audio.steps.${key}`);
    const out = {} as Record<StepPaceName, number>;
    for (const pace of STEP_PACES) out[pace] = positive ? positiveNumber(r, pace, `audio.steps.${key}`) : nonNegativeNumber(r, pace, `audio.steps.${key}`);
    return out;
  };
  const reach = perPace('reach', true);
  for (const pace of STEP_PACES) {
    if (hearing.far * reach[pace] <= hearing.near) throw new TuningDataError(`audio.steps: a ${pace} step's reach (far × ${reach[pace]}) must be beyond near (${hearing.near})`);
  }
  return {
    ...hearing,
    levels: perPace('levels', false),
    reach,
    own: nonNegativeNumber(st, 'own', 'audio.steps'),
    ally: nonNegativeNumber(st, 'ally', 'audio.steps'),
    allies: wholeSteps(st, 'allies'),
    scuff: nonNegativeNumber(st, 'scuff', 'audio.steps'),
    scuffLevel: nonNegativeNumber(st, 'scuffLevel', 'audio.steps'),
    every: Math.max(1, wholeSteps(st, 'every')),
    moving: parseStepMoving(record(st.moving, 'audio.steps.moving')),
    crowd: parseCrowdSteps(record(st.crowd, 'audio.steps.crowd')),
    occluded: parseStepOcclusion(record(st.occluded, 'audio.steps.occluded')),
    footing: parseFooting(st.footing),
    duck: parseStepDuck(record(st.duck, 'audio.steps.duck')),
  };
}

function wholeSteps(st: Record<string, unknown>, key: string): number {
  const n = nonNegativeNumber(st, key, 'audio.steps');
  if (!Number.isInteger(n)) throw new TuningDataError(`audio.steps.${key} must be a whole number, got ${n}`);
  return n;
}

function parseStepMoving(m: Record<string, unknown>): StepMoving {
  const where = 'audio.steps.moving';
  return { speed: nonNegativeNumber(m, 'speed', where), fighting: nonNegativeNumber(m, 'fighting', where), seconds: positiveNumber(m, 'seconds', where) };
}

function parseStepDuck(d: Record<string, unknown>): StepDuck {
  const where = 'audio.steps.duck';
  const gain = nonNegativeNumber(d, 'gain', where);
  if (gain > 1) throw new TuningDataError(`${where}.gain must be at most 1 (it only quietens), got ${gain}`);
  return { gain, seconds: positiveNumber(d, 'seconds', where) };
}

function parseStepOcclusion(oc: Record<string, unknown>): StepOcclusion {
  const where = 'audio.steps.occluded';
  const gain = nonNegativeNumber(oc, 'gain', where);
  const wet = nonNegativeNumber(oc, 'wet', where);
  if (gain > 1) throw new TuningDataError(`${where}.gain must be at most 1 (it only quietens), got ${gain}`);
  if (wet > 1) throw new TuningDataError(`${where}.wet must be at most 1, got ${wet}`);
  return { gain, muffle: positiveNumber(oc, 'muffle', where), wet };
}

function parseCrowdSteps(cr: Record<string, unknown>): CrowdStepHearing {
  const where = 'audio.steps.crowd';
  const perWarband = positiveNumber(cr, 'perWarband', where);
  if (!Number.isInteger(perWarband)) throw new TuningDataError(`${where}.perWarband must be a whole number, got ${perWarband}`);
  const mass = positiveNumber(cr, 'mass', where);
  if (mass < 1) throw new TuningDataError(`${where}.mass must be at least 1, got ${mass}`);
  return {
    stride: positiveNumber(cr, 'stride', where),
    range: nonNegativeNumber(cr, 'range', where),
    perWarband,
    mass,
    perSecond: nonNegativeNumber(cr, 'perSecond', where),
    hurry: positiveNumber(cr, 'hurry', where),
  };
}

/** Each of `list` parsed (`where` `key[i]`), by name: a second of one name is an error. */
function byName<T extends { readonly name: string }>(list: readonly unknown[], key: string, noun: string, parse: (raw: unknown, where: string) => T): Record<string, T> {
  const out: Record<string, T> = {};
  list.forEach((raw, i) => {
    const item = parse(raw, `${key}[${i}]`);
    if (out[item.name]) throw new TuningDataError(`${key}: duplicate ${noun} name "${item.name}"`);
    out[item.name] = item;
  });
  return out;
}

/** The per-Weapon Motion overrides (`motionOverrides`, optional): each of a Weapon in the roster, overriding a Motion of `motions`. */
function parseMotionOverrides(raw: unknown, weapons: Readonly<Record<string, WeaponTuning>>, motions: Readonly<Record<string, Motion>>): Record<string, Record<string, Motion>> {
  const motionOverrides: Record<string, Record<string, Motion>> = {};
  const rawOverrides = raw === undefined ? {} : record(raw, 'motionOverrides');
  for (const weapon of Object.keys(rawOverrides)) {
    if (!weapons[weapon]) throw new TuningDataError(`motionOverrides: no Weapon "${weapon}" in the roster`);
    const own: Record<string, Motion> = {};
    array(rawOverrides[weapon], `motionOverrides.${weapon}`).forEach((m, i) => {
      const motion = parseMotion(m, `motionOverrides.${weapon}[${i}]`);
      if (own[motion.name]) throw new TuningDataError(`motionOverrides/${weapon}: duplicate Motion name "${motion.name}"`);
      checkMotionOverride(motions, weapon, motion);
      own[motion.name] = motion;
    });
    if (Object.keys(own).length > 0) motionOverrides[weapon] = own;
  }
  return motionOverrides;
}

/** The Tuning Data's `fighter` section, from its record. */
function parseFighter(f: Record<string, unknown>): TuningData['fighter'] {
  return {
    maxHp: positiveNumber(f, 'maxHp', 'fighter'),
    walkSpeed: positiveNumber(f, 'walkSpeed', 'fighter'),
    radius: positiveNumber(f, 'radius', 'fighter'),
    height: positiveNumber(f, 'height', 'fighter'),
    turnSpeed: positiveNumber(f, 'turnSpeed', 'fighter'),
    motionBlend: positiveNumber(f, 'motionBlend', 'fighter'),
    lookPitchMax: positiveNumber(f, 'lookPitchMax', 'fighter'),
    lookLean: finiteNumber(f, 'lookLean', 'fighter'),
    lookHipShift: finiteNumber(f, 'lookHipShift', 'fighter'),
    crouchDepth: finiteNumber(f, 'crouchDepth', 'fighter'),
    crouchSpeed: positiveNumber(f, 'crouchSpeed', 'fighter'),
    crouchWalkFactor: positiveNumber(f, 'crouchWalkFactor', 'fighter'),
    sheathedWalkFactor: positiveNumber(f, 'sheathedWalkFactor', 'fighter'),
    backwardWalkFactor: positiveNumber(f, 'backwardWalkFactor', 'fighter'),
    lyingHitFactor: positiveNumber(f, 'lyingHitFactor', 'fighter'),
    dismember: parseDismember(f.dismember),
    ...(f.hitStop === undefined ? {} : { hitStop: parseHitStop(f.hitStop) }),
    ...(f.cleave === undefined ? {} : { cleave: parseCleave(f.cleave) }),
    ...(f.poise === undefined ? {} : { poise: parsePoise(f.poise) }),
    ...(f.speedDamage === undefined ? {} : { speedDamage: parseSpeedDamage(f.speedDamage) }),
    ...(f.rearStab === undefined ? {} : { rearStab: parseRearStab(f.rearStab) }),
  };
}

/** The Tuning Data's `fighter.speedDamage`, from its raw value. */
function parseSpeedDamage(raw: unknown): SpeedDamageTuning {
  const r = record(raw, 'fighter.speedDamage');
  const min = positiveNumber(r, 'min', 'fighter.speedDamage');
  const max = positiveNumber(r, 'max', 'fighter.speedDamage');
  if (min > max) throw new TuningDataError(`fighter.speedDamage.min (${min}) must not exceed max (${max})`);
  return { min, max };
}

/** The Tuning Data's `fighter.rearStab`, from its raw value. */
function parseRearStab(raw: unknown): RearStabTuning {
  const r = record(raw, 'fighter.rearStab');
  const cone = positiveNumber(r, 'cone', 'fighter.rearStab');
  if (cone > 180) throw new TuningDataError(`fighter.rearStab.cone must be at most 180 degrees, got ${cone}`);
  return { reach: finiteNumber(r, 'reach', 'fighter.rearStab'), cone };
}

/** The Tuning Data's `fighter.cleave`, from its raw value. */
function parseCleave(raw: unknown): boolean {
  if (typeof raw !== 'boolean') throw new TuningDataError(`fighter.cleave must be true or false, got ${JSON.stringify(raw)}`);
  return raw;
}

/** The Tuning Data's `fighter.poise`, from its raw value. */
function parsePoise(raw: unknown): PoiseTuning {
  const p = record(raw, 'fighter.poise');
  const heavyCost = p.heavyCost;
  if (typeof heavyCost !== 'number' || !Number.isInteger(heavyCost) || heavyCost < 1) throw new TuningDataError(`fighter.poise.heavyCost must be a whole number, at least 1, got ${JSON.stringify(heavyCost)}`);
  return { resetSeconds: positiveNumber(p, 'resetSeconds', 'fighter.poise'), heavyCost };
}

/** The Tuning Data's `fall` section, from its record. */
function parseFall(fa: Record<string, unknown>): TuningData['fall'] {
  return {
    gravity: positiveNumber(fa, 'gravity', 'fall'),
    jumpSpeed: positiveNumber(fa, 'jumpSpeed', 'fall'),
    jumpBoost: finiteNumber(fa, 'jumpBoost', 'fall'),
    jumpBoostDelay: finiteNumber(fa, 'jumpBoostDelay', 'fall'),
    jumpBoostTime: finiteNumber(fa, 'jumpBoostTime', 'fall'),
    airControl: finiteNumber(fa, 'airControl', 'fall'),
    playerAirControl: finiteNumber(fa, 'playerAirControl', 'fall'),
    fallDelay: finiteNumber(fa, 'fallDelay', 'fall'),
    safeHeight: finiteNumber(fa, 'safeHeight', 'fall'),
    damagePerMetre: finiteNumber(fa, 'damagePerMetre', 'fall'),
    knockdownDamageFactor: finiteNumber(fa, 'knockdownDamageFactor', 'fall'),
    stepUp: finiteNumber(fa, 'stepUp', 'fall'),
    snapDown: finiteNumber(fa, 'snapDown', 'fall'),
    backflipUpSpeed: positiveNumber(fa, 'backflipUpSpeed', 'fall'),
    backflipBackSpeed: finiteNumber(fa, 'backflipBackSpeed', 'fall'),
    cartwheelUpSpeed: positiveNumber(fa, 'cartwheelUpSpeed', 'fall'),
    cartwheelSideSpeed: finiteNumber(fa, 'cartwheelSideSpeed', 'fall'),
  };
}

/** The Tuning Data's `camera` section, from its record. */
function parseCamera(cam: Record<string, unknown>): TuningData['camera'] {
  return {
    back: finiteNumber(cam, 'back', 'camera'),
    shoulder: finiteNumber(cam, 'shoulder', 'camera'),
    eyeHeight: positiveNumber(cam, 'eyeHeight', 'camera'),
    ahead: finiteNumber(cam, 'ahead', 'camera'),
    lookHeight: finiteNumber(cam, 'lookHeight', 'camera'),
    orbitDistance: positiveNumber(cam, 'orbitDistance', 'camera'),
    orbitHeight: positiveNumber(cam, 'orbitHeight', 'camera'),
    fallSeconds: nonNegativeNumber(cam, 'fallSeconds', 'camera'),
    finalBlowLead: finiteNumber(cam, 'finalBlowLead', 'camera'),
    finalBlowTail: positiveNumber(cam, 'finalBlowTail', 'camera'),
    finalBlowSpeed: positiveNumber(cam, 'finalBlowSpeed', 'camera'),
    finalBlowDistance: positiveNumber(cam, 'finalBlowDistance', 'camera'),
    finalBlowHeight: finiteNumber(cam, 'finalBlowHeight', 'camera'),
    finalBlowSpin: finiteNumber(cam, 'finalBlowSpin', 'camera'),
    bindDistance: nonNegativeNumber(cam, 'bindDistance', 'camera'),
    bindHeight: finiteNumber(cam, 'bindHeight', 'camera'),
    bindAngle: nonNegativeNumber(cam, 'bindAngle', 'camera'),
    fovAim: nonNegativeNumber(cam, 'fovAim', 'camera'),
    fovBind: nonNegativeNumber(cam, 'fovBind', 'camera'),
    fovPower: nonNegativeNumber(cam, 'fovPower', 'camera'),
    shake: nonNegativeNumber(cam, 'shake', 'camera'),
  };
}

/**
 * Validate raw (parsed JSON) Tuning Data. Throws TuningDataError when invalid.
 * `motions` is a list of raw Motions (one per file).
 */
export function parseTuningData(raw: unknown): TuningData {
  const root = record(raw, 'tuning');
  const f = record(root.fighter, 'fighter');
  const relics = parseRelics(root.relics);
  const consumables = root.consumables === undefined ? [] : parseConsumables(root.consumables, relics.map((r) => r.name), Object.keys(record(root.forms ?? {}, 'forms')));
  const dungeon = parseDungeon(root.dungeon);
  const arenas = byName(Array.isArray(root.arenas) ? root.arenas : Object.values(record(root.arenas, 'arenas')), 'arenas', 'Arena', parseArena);
  const kits = root.kits === undefined ? {} : byName(Array.isArray(root.kits) ? root.kits : Object.values(record(root.kits, 'kits')), 'kits', 'Kit', parseKit);
  const fa = record(root.fall, 'fall');
  const s = record(root.skeleton, 'skeleton');
  const hz = record(root.hitZones, 'hitZones');
  const ch = record(root.chamber, 'chamber');
  const bl = record(root.block, 'block');
  const ma = record(root.match, 'match');
  const cam = record(root.camera, 'camera');
  const au = root.audio === undefined ? audioJson : record(root.audio, 'audio');
  const facingHalfAngle = positiveNumber(bl, 'facingHalfAngle', 'block');
  if (facingHalfAngle > 180) throw new TuningDataError(`block.facingHalfAngle must be at most 180, got ${facingHalfAngle}`);
  const walkCarry = nonNegativeNumber(bl, 'walkCarry', 'block');
  if (walkCarry > 1) throw new TuningDataError(`block.walkCarry must be at most 1, got ${walkCarry}`);
  const hitZones = Object.fromEntries(
    HIT_ZONES.map((zone) => {
      const where = `hitZones.${zone}`;
      const z = record(hz[zone], where);
      return [zone, { multiplier: positiveNumber(z, 'multiplier', where), radius: positiveNumber(z, 'radius', where) }];
    }),
  ) as Record<HitZone, HitZoneTuning>;
  const skeleton = Object.fromEntries(SKELETON_KEYS.map((k) => [k, positiveNumber(s, k, 'skeleton')])) as unknown as SkeletonTuning;

  const motions = byName(array(root.motions, 'motions'), 'motions', 'Motion', parseMotion);
  if (!motions.Idle) throw new TuningDataError('motions: an "Idle" Motion is required');

  const weapons = byName(array(root.weapons, 'weapons'), 'weapons', 'Weapon', parseWeapon);
  if (Object.keys(weapons).length === 0) throw new TuningDataError('weapons: the roster must hold at least one Weapon');

  const motionOverrides = parseMotionOverrides(root.motionOverrides, weapons, motions);
  checkIdleLinks({ weapons, motions, motionOverrides });
  const rage = parseRage(root.rage);
  const specials = parseSpecials(root.specials, rage.max);
  const throwables = parseThrowables(root.throwables, Object.keys(motions));
  const throwableList = throwableNames({ throwables });
  const projectiles = parseProjectiles(root.projectiles, throwableList);
  const giant = parseGiant(root.giant);
  const forms = parseForms(root.forms ?? {}, Object.keys(specials.specials));
  checkSpecials({ weapons, motions, motionOverrides, specials, projectiles, giant });
  const ai = parseAi(root.ai);
  const battle = parseBattle(root.battle, Object.keys(weapons), Object.keys(ai.difficulties), AI_STYLE_KEYS, throwableList, weaponSpecialNames(specials));
  const delver = parseDelver(root.delver, battle.field.size, battle, {
    weapons: Object.keys(weapons),
    difficulties: Object.keys(ai.difficulties),
    styles: Object.keys(ai.styles),
    quirks: Object.keys(ai.quirks),
    relics: relics.map((r) => r.name),
    throwables: throwableList,
    specials: weaponSpecialNames(specials),
    // Raw Tuning Data without Consumables has no names to check a Troop's potion against.
    ...(consumables.length > 0 ? { potions: consumables.filter((c) => c.effect === 'transform').map((c) => c.name) } : {}),
  });
  // The Dungeon is parsed before the Delver, so the Grade's per-tier tables are checked against the tier count here.
  const { drop, carried } = dungeon.loot.grade;
  if (drop.base.length !== delver.tiers) throw new TuningDataError(`dungeon.loot.grade.drop.base must have ${delver.tiers} Grades (one per delver tier), got ${drop.base.length}`);
  if (drop.bonus.length !== delver.tiers) throw new TuningDataError(`dungeon.loot.grade.drop.bonus must have ${delver.tiers} rows (one per delver tier), got ${drop.bonus.length}`);
  if (carried.length !== delver.tiers) throw new TuningDataError(`dungeon.loot.grade.carried must have ${delver.tiers} Grades (one per delver tier), got ${carried.length}`);

  return {
    fighter: parseFighter(f),
    arena: parseArenaSelection(root.arena, arenas),
    arenas,
    kits,
    fall: parseFall(fa),
    weapons,
    hitZones,
    chamber: { windowSeconds: positiveNumber(ch, 'windowSeconds', 'chamber'), disarmSeconds: nonNegativeNumber(ch, 'disarmSeconds', 'chamber') },
    disarm: parseDisarm(root.disarm),
    kick: parseKick(root.kick),
    punch: parsePunch(root.punch),
    giant,
    forms,
    whirlwind: parseWhirlwind(root.whirlwind),
    rage,
    specials,
    dagger: parseDagger(root.dagger),
    throwables,
    projectiles,
    block: {
      facingHalfAngle,
      bladeRadius: positiveNumber(bl, 'bladeRadius', 'block'),
      impactDistance: positiveNumber(bl, 'impactDistance', 'block'),
      impactTilt: positiveNumber(bl, 'impactTilt', 'block'),
      impactLean: positiveNumber(bl, 'impactLean', 'block'),
      impactFrequency: positiveNumber(bl, 'impactFrequency', 'block'),
      impactDuration: positiveNumber(bl, 'impactDuration', 'block'),
      correctionWindow: positiveNumber(bl, 'correctionWindow', 'block'),
      walkCarry,
    },
    match: {
      duelDistance: positiveNumber(ma, 'duelDistance', 'match'),
      interDuelSeconds: positiveNumber(ma, 'interDuelSeconds', 'match'),
      lineSpacing: positiveNumber(ma, 'lineSpacing', 'match'),
    },
    dungeon,
    relics,
    consumables,
    upgrades: root.upgrades === undefined ? noUpgrades(delver.tiers) : parseUpgrades(root.upgrades, delver.tiers),
    delver,
    battle,
    skeleton,
    ai,
    gait: parseGait(root.gait),
    sway: parseSway(root.sway),
    camera: parseCamera(cam),
    audio: parseAudio(au),
    motions,
    motionOverrides,
  };
}

/** Raw Motion files bundled from `data/motions/`, keyed by repo path. */
const motionFiles = import.meta.glob<unknown>('../../data/motions/*.json', { eager: true, import: 'default' });
/** Raw Motion override files, `data/motions/<Weapon file stem>/<Motion file>`, keyed by repo path. */
const overrideFiles = import.meta.glob<unknown>('../../data/motions/*/*.json', { eager: true, import: 'default' });
/** Raw Weapon files bundled from `data/weapons/`, keyed by repo path. */
const weaponFiles = import.meta.glob<unknown>('../../data/weapons/*.json', { eager: true, import: 'default' });
/** Raw Arena files bundled from `data/arenas/`, keyed by repo path. */
const arenaFiles = import.meta.glob<unknown>('../../data/arenas/*.json', { eager: true, import: 'default' });
/** Raw Battle map files bundled from `data/battlemaps/`, keyed by repo path: not the Map Sources beside them (`<map>.source.json`, the Map Editor's, not Tuning Data). */
const battleMapFiles = import.meta.glob<unknown>(['../../data/battlemaps/*.json', '!../../data/battlemaps/*.source.json'], { eager: true, import: 'default' });
/** Raw drawn room files bundled from `data/delver/rooms/` (docs/plans/delver.md, Stage 7g), keyed by repo path. */
const roomFiles = import.meta.glob<unknown>('../../data/delver/rooms/*.json', { eager: true, import: 'default' });
/** Raw Kit files bundled from `data/kits/`, keyed by repo path. */
const kitFiles = import.meta.glob<unknown>('../../data/kits/*.json', { eager: true, import: 'default' });

/** Bundled files in file (path) order. */
const inFileOrder = (files: Record<string, unknown>) => Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** A Motion file's raw Motion, checked to be named after its Motion. */
function namedMotionFile(path: string, raw: unknown): unknown {
  const repoPath = path.replace('../../', '');
  const file = path.slice(path.lastIndexOf('/') + 1);
  const name = record(raw, repoPath).name;
  if (typeof name === 'string' && motionFileName(name) !== file) {
    throw new TuningDataError(`${repoPath}: Motion "${name}" must live in ${motionFileName(name)}`);
  }
  return raw;
}

/**
 * Load and validate the Tuning Data bundled from the repo's `data/` folder. `battleMapFiles` adds raw Battle map files beside the bundled
 * ones, keyed by path as the glob keys them (`../../data/battlemaps/<map>.json`), and read by the same rules: a test reads a map the Map
 * Editor saves as the game will once it is in `data/battlemaps/`.
 */
export function loadTuningData({ battleMapFiles: added = {}, roomFiles: addedRooms = {} }: { readonly battleMapFiles?: Readonly<Record<string, unknown>>; readonly roomFiles?: Readonly<Record<string, unknown>> } = {}): TuningData {
  const motions = inFileOrder(motionFiles).map(([path, raw]) => namedMotionFile(path, raw));
  // Weapon files are named after their Weapon; override folders after their Weapon's file.
  const weaponByStem = new Map<string, string>();
  const weapons = inFileOrder(weaponFiles).map(([path, raw]) => {
    const file = path.slice(path.lastIndexOf('/') + 1);
    const name = record(raw, `data/weapons/${file}`).name;
    if (typeof name === 'string') {
      if (weaponFileName(name) !== file) throw new TuningDataError(`data/weapons/${file}: Weapon "${name}" must live in ${weaponFileName(name)}`);
      weaponByStem.set(file.replace(/\.json$/, ''), name);
    }
    return raw;
  });
  const motionOverrides: Record<string, unknown[]> = {};
  for (const [path, raw] of inFileOrder(overrideFiles)) {
    const stem = path.split('/').at(-2)!;
    const weapon = weaponByStem.get(stem);
    if (!weapon) throw new TuningDataError(`${path.replace('../../', '')}: no Weapon in data/weapons/ lives in ${stem}.json`);
    (motionOverrides[weapon] ??= []).push(namedMotionFile(path, raw));
  }
  return parseTuningData({
    fighter: fighterJson,
    arena: arenaJson,
    arenas: inFileOrder(arenaFiles).map(([path, raw]) => {
      const file = path.slice(path.lastIndexOf('/') + 1);
      const name = record(raw, `data/arenas/${file}`).name;
      if (typeof name === 'string' && `${name}.json` !== file) throw new TuningDataError(`data/arenas/${file}: Arena "${name}" must live in ${name}.json`);
      return raw;
    }),
    kits: inFileOrder(kitFiles).map(([path, raw]) => {
      const file = path.slice(path.lastIndexOf('/') + 1);
      const name = record(raw, `data/kits/${file}`).name;
      if (typeof name === 'string' && `${name}.json` !== file) throw new TuningDataError(`data/kits/${file}: Kit "${name}" must live in ${name}.json`);
      return raw;
    }),
    fall: fallJson,
    weapons,
    hitZones: hitZonesJson,
    chamber: chamberJson,
    disarm: disarmJson,
    kick: kickJson,
    punch: punchJson,
    giant: giantJson,
    forms: formsJson,
    whirlwind: whirlwindJson,
    rage: rageJson,
    specials: specialsJson,
    dagger: daggerJson,
    throwables: throwablesJson,
    projectiles: projectilesJson,
    block: blockJson,
    match: matchJson,
    dungeon: dungeonJson,
    // Each drawn room file (docs/plans/delver.md, Stage 7g), named after its room, read as `delver.floor.drawnRooms` (`addedRooms`, keyed as the glob keys them, adds to or replaces them).
    delver: {
      ...delverJson,
      floor: {
        ...delverJson.floor,
        drawnRooms: inFileOrder({ ...roomFiles, ...addedRooms }).map(([path, raw]) => {
          const file = path.slice(path.lastIndexOf('/') + 1);
          const name = record(raw, `data/delver/rooms/${file}`).name;
          if (typeof name !== 'string' || `${name}.json` !== file) throw new TuningDataError(`data/delver/rooms/${file}: a room must live in <its name>.json`);
          return raw;
        }),
      },
    },
    relics: relicsJson,
    consumables: consumablesJson,
    upgrades: upgradesJson,
    battle: {
      ...battleJson,
      maps: Object.fromEntries(
        inFileOrder({ ...battleMapFiles, ...added }).map(([path, raw]) => {
          const file = path.slice(path.lastIndexOf('/') + 1);
          const name = record(raw, `data/battlemaps/${file}`).name;
          if (typeof name !== 'string' || `${name}.json` !== file) throw new TuningDataError(`data/battlemaps/${file}: a Battle map must live in <its name>.json`);
          return [name, raw];
        }),
      ),
    },
    skeleton: skeletonJson,
    ai: aiJson,
    gait: gaitJson,
    sway: swayJson,
    camera: cameraJson,
    audio: audioJson,
    motions,
    motionOverrides,
  });
}
