/**
 * Which sound each Simulation event triggers. Audio lives outside the
 * Simulation and only listens to its events (ADR 0001); this mapping is
 * pure, so it is tested headlessly.
 *
 * Most sounds come from a Tick's events; a Duel starting and the Match
 * ending come from the Match's own events.
 */
import { arenaTheme, pitLook, type PitLook } from '../render/themeLook';
import type { UiCue } from './ui';
import { clamp } from '../math';
import { CHASE, fuseOf, lostWeaponAt, sinceBeat, TICK_SECONDS, whirlwindTimings, type CrowdState, type DaggerState, type DeathCause, type Direction, type FighterState, type MatchEvent, type SimEvent, type SimState, type StepPace, type Vec3 } from '../sim';
import { projectileTuning, spinUpChargeTicks, throwableTuning, weaponByName, whirlTurns, type EffectFlags, type HitZone, type ProjectileLook, type ThrowableLook, type TroopTuning, type TuningData } from '../tuning';
import { CHEST } from './spatial';

/**
 * A cue one Fighter or Soldier voices (its Voice line: docs/plans/voices.md): the Body it is drawn as, which picks its Voice. Never set by
 * `soundCues` or `crowdCues` (the Simulation does not know Bodies): `SimAudio` fills it in from what the game draws. Absent: a bare Skeleton,
 * or not known, which speaks with the default Voice.
 */
export interface Voiced {
  readonly body?: string;
  /** The Crowd Soldier the speaker is, also when it speaks as the Fighter it is promoted into: `SimAudio` fills it in, so it is one speaker either way. */
  readonly soldier?: number;
}

/**
 * Where in the world a sound happens (`at`, metres), so it is heard from there: quieter and muffled far off,
 * panned to the side it comes from. Absent, it plays as if at the ears (a sound with no place, or no Fighter to find).
 */
export interface Placed {
  readonly at?: Vec3;
  /** `at`'s height is not known (a Soldier in the Crowd): it is heard by its distance over the ground. */
  readonly flat?: boolean;
}

/** What a floor is made of, for jumps and landings. */
export type Surface = 'wood' | 'stone' | 'metal' | 'snow';

/** The swing sound: an Attack entered Release. `weight` is 0 (a light sword) to 1 (a polearm), from the Weapon's length. */
export interface SwingCue extends Placed {
  readonly sound: 'Swing';
  readonly fighter: number;
  readonly direction: Direction;
  readonly weight: number;
}

/** An Attack was Blocked by rule: steel on steel. `strength` is 0..1, from the Blade Speed; `weight` is the attacker's Weapon's. */
export interface BlockCue extends Placed {
  readonly sound: 'Block';
  readonly defender: number;
  readonly strength: number;
  readonly weight: number;
  /** The attacker's Weapon is a flail: its chain rattles too. Absent for every other Weapon. */
  readonly chain?: true;
  /** The defender's Weapon bears a shield, which took the blow. Absent for a Block with a blade or shaft. */
  readonly shield?: true;
}

/**
 * A Spin-up's ball whirled past a whole turn this Tick (`whirlTurns` of the state Tick and the charge, the angle the Renderer draws it at): one
 * whoosh. `charge` is 0..1, the Spin-up's share of full: the whoosh is higher and louder the more it is charged.
 */
export interface WhirlCue extends Placed {
  readonly sound: 'Whirl';
  readonly fighter: number;
  readonly charge: number;
}

/** A Whirlwind's hold began (its Wind-up): the Fighter starts to charge it. `SimAudio` cuts it off if the hold ends without a Spin. */
export interface WhirlwindChargeCue extends Placed {
  readonly sound: 'WhirlwindCharge';
  readonly fighter: number;
}

/** A Whirlwind's hold became armed (letting go now Spins), or a Primed Blade was switched on: a bright shimmer of steel. */
export interface WhirlwindArmedCue extends Placed {
  readonly sound: 'WhirlwindArmed';
  readonly fighter: number;
}

/** A Fighter's Rage came to pay for its Special (`charges` times over): a flame catching and a rising ring. Only its own Player hears it. */
export interface RageReadyCue {
  readonly sound: 'RageReady';
  readonly fighter: number;
  readonly charges: number;
}

/** What a running effect is about, of its flags the one heard: each starts with a sound of its own. */
export type EffectSound = 'ward' | 'fire' | 'drain' | 'quick' | 'grow' | 'shrink';
const effectSound = ({ invulnerable, unblockable, lifeSteal }: EffectFlags): EffectSound => (invulnerable ? 'ward' : unblockable ? 'fire' : lifeSteal !== undefined ? 'drain' : 'quick');

/** A Fighter's timed effect, or its Form (`of` 'grow' or 'shrink'), began (`on`: `of` says how it sounds) or is over: a dying fall. */
export interface EffectCue extends Placed {
  readonly sound: 'Effect';
  readonly fighter: number;
  readonly on: boolean;
  readonly of: EffectSound;
}

/** A blow broke on an invulnerable Fighter: a golden bell, and no cry. */
export interface AbsorbCue extends Placed {
  readonly sound: 'Absorb';
  readonly defender: number;
}

/**
 * A wave (a Special of kind `wave`): armed in a Weapon (`lit`), humming there while it is held (`hum`, every `HUM_TICKS`), let go by a swing (`sent`),
 * singing as it flies (`fly`, every `WAVE_SONG_TICKS`), cutting someone (`cut`), and breaking on a Wall or a shield (`broken`).
 */
export interface WaveCue extends Placed {
  readonly sound: 'Wave';
  readonly of: 'lit' | 'hum' | 'sent' | 'fly' | 'cut' | 'broken';
  /** A side of it shorn off, the rest flying on: smaller. */
  readonly small?: true;
}

/** A Hit healed its Fighter (an effect's `lifeSteal`): a wet pull inwards and a heartbeat. */
export interface DrainCue extends Placed {
  readonly sound: 'Drain';
  readonly fighter: number;
}

/** A cast began to wind up: the ground groaning under its wielder (`of` its shock), cards fanned out in the hand (its shots), or a blade drawn back (`dash`), which then tears through the air as its wielder runs (`dashed`). Or a hold with a tell did (`hook`): steel drawn back, rising to a ping. */
export interface CastCue extends Placed {
  readonly sound: 'Cast';
  readonly fighter: number;
  readonly of: 'shock' | 'shots' | 'hook' | 'dash' | 'dashed';
}

/** A cast shook the ground: a deep boom, and stone breaking. */
export interface QuakeCue extends Placed {
  readonly sound: 'Quake';
  readonly fighter: number;
  /** A thrown body coming down: the same, much smaller. Absent for a cast's. */
  readonly small?: true;
}

/** A hold caught someone (`by` its hands: a slap of cloth and a grunt of weight; its Weapon: the hook biting), or heaves it away. */
export interface GrabCue extends Placed {
  readonly sound: 'Grab';
  readonly fighter: number;
  readonly by: 'hands' | 'weapon' | 'offHand';
}
export interface HeaveCue extends Placed {
  readonly sound: 'Heave';
  readonly fighter: number;
}

/** A press for a Special the Fighter lacks the Rage for: a dull, dead knock. Only its own Player hears it (`onMatchTick`). */
export interface RageDeniedCue {
  readonly sound: 'RageDenied';
  readonly fighter: number;
}

/** A Whirlwind's hold was let go and its Spin began: the Fighter's battle cry (one of the Crowd's war cries, at random). */
export interface WhirlwindCryCue extends Placed, Voiced {
  readonly sound: 'WhirlwindCry';
  readonly fighter: number;
}

/**
 * A Whirlwind's Spin began a turn (its entering Tick, then each turn's start): one whoosh. `turn` is 0..`of`-1 and `of` the turns of the Spin: the whoosh
 * rises in pitch and level turn by turn. `weight` is 0 (a light sword) to 1 (a polearm), as for a Swing: a heavier Weapon sounds lower.
 */
export interface WhirlwindTurnCue extends Placed {
  readonly sound: 'WhirlwindTurn';
  readonly fighter: number;
  readonly turn: number;
  readonly of: number;
  readonly weight: number;
}

/**
 * Something wounded a Fighter. `strength` is 0..1, from the damage dealt. `by` is what landed: a blade's
 * cutting Head, a flail's spiked ball or a hammer's head (its Head), wood (a halberd's or hammer's haft behind the Head, or any of a
 * quarterstaff), any other shaft, a Kick (or a Punch), a Throwing Knife, a Throwing Spear or a Fuma Shuriken.
 */
export interface HitCue extends Placed, Voiced {
  readonly sound: 'Hit';
  readonly defender: number;
  readonly zone: HitZone;
  readonly strength: number;
  readonly by: 'Edge' | 'Ball' | 'Hammer' | 'Wood' | 'Shaft' | 'Kick' | 'Dagger' | 'Spear' | 'Fuma';
}

/** An Attack was Chambered: a ringing clash, the counter's blade sliding along the other's. */
export interface ChamberCue extends Placed {
  readonly sound: 'Chamber';
  readonly chamberer: number;
}

/** A Feint: the Wind-up is pulled back, a quick flick of cloth. */
export interface FeintCue extends Placed {
  readonly sound: 'Feint';
  readonly fighter: number;
}

/** A Kick or a Punch entered Release: the leg or fist snaps out. */
export interface KickCue extends Placed {
  readonly sound: 'Kick';
  readonly fighter: number;
}

/** A Kick or a Heavy Blow knocked a Fighter down: a heavy shove, before the body hits the floor (see BodyFallCue). */
export interface KnockdownCue extends Placed {
  readonly sound: 'Knockdown';
  readonly fighter: number;
}

/**
 * A blow that would have knocked a Fighter down did not (Buckler Rim's `KnockdownResisted`): a bright ring of a shield's rim and the boots set
 * firm, heard over the blow itself. Its Knockdown thud is not played.
 */
export interface ResistCue extends Placed {
  readonly sound: 'Resist';
  readonly fighter: number;
}

/** A Special went over a Fighter who ducked it (`Ducked`): a quick whiff and two bright notes rising, so both sides hear that it missed, and why. */
export interface DuckedCue extends Placed {
  readonly sound: 'Ducked';
  readonly fighter: number;
}

/** A body hit the floor: flat on its back in a Knockdown, or a fallen Fighter crumpling. */
export interface BodyFallCue extends Placed {
  readonly sound: 'BodyFall';
  readonly fighter: number;
  readonly surface: Surface;
}

/**
 * A Fighter's foot came down (docs/plans/footsteps.md), heard from where it landed. No floor material: a step sounds the same on any floor.
 * How loud and how far it carries is its `pace`'s (`audio.steps`), quieter for the listener's own steps and its allies' (`footstepHearing`).
 */
export interface FootstepCue extends Placed {
  readonly sound: 'Footstep';
  /** Whose foot: a Fighter's (from its Gait's `Step`), or a Crowd Soldier's (`crowdSteps`, which have no Gait). */
  readonly fighter?: number;
  /** The Warband Soldier stepping, in the Crowd or promoted (then `fighter` too): its steps count in the Crowd's budget. */
  readonly soldier?: number;
  /** The stepper's Team, to tell an ally's steps from an enemy's; absent when not known. */
  readonly team?: number;
  /** A further multiple of its level: a big Warband's few heard steps, or a chasing one's (`crowdSteps`). Absent: 1. */
  readonly level?: number;
  readonly foot: 'left' | 'right';
  readonly pace: StepPace;
  /** How far (m) the foot moved: under `audio.steps.scuff` it is a scuff (a turn in place, a shuffle). */
  readonly stride: number;
  /** Heard past a Wall, or from another level, from where the ears were (`stepOcclusion`): quieter and duller. Absent: in the open. */
  readonly occluded?: 'wall' | 'level';
  /** The stepper's bulk: its Size's height × thickness (1, or absent: the standard body). A bigger body steps lower and louder. */
  readonly bulk?: number;
  /** The Body the stepper is drawn as, for its footing (`audio.steps.footing`): filled in by `SimAudio`, like a Voice's. */
  readonly body?: string;
}

/** A Fighter jumped. */
export interface JumpCue extends Placed {
  readonly sound: 'Jump';
  readonly fighter: number;
  readonly surface: Surface;
}

/** A Fighter landed from a Jump or a fall: a thud. `strength` is 0..1, from the height it dropped. */
export interface LandCue extends Placed {
  readonly sound: 'Land';
  readonly fighter: number;
  readonly strength: number;
  readonly surface: Surface;
}

/** What a pit drawn as `look` is heard as in place of lava, if anything. */
const pitHeard = (look: PitLook): Pick<DeathCue, 'pit'> => (look === 'spikes' || look === 'water' ? { pit: look } : {});

/** A Fighter fell (its Death): its death cry, and a hiss of Lava (or the bite of a pit's spikes, or black water closing) or a splash of Water (with no cry recorded, a deep, final blow). */
export interface DeathCue extends Placed, Voiced {
  readonly sound: 'Death';
  readonly fighter: number;
  readonly cause: DeathCause;
  /** Present where the lava is drawn as a pit of spikes, or as freezing black water (`themeLook.ts`): that is heard in its place. */
  readonly pit?: 'spikes' | 'water';
}

/** The looks of what is thrown that sound unlike a dagger. (A wave has cues of its own: `WaveCue`.) */
export type FlungLook = Exclude<ProjectileLook, 'dagger' | 'crescent'>;

/**
 * A Fireworks Cannon's: its fuse spitting (every `FUSE_TICKS` of the Wind-up), its rocket fizzing and whistling through the air (every `FUSE_TICKS` of its flight, both read
 * from the state alone, as a Whirr is), and its shell going off, a boom and then a long crackle.
 */
export interface FireworkCue extends Placed {
  readonly sound: 'Firework';
  readonly of: 'fuse' | 'fly' | 'burst';
}

/** A card stuck somewhere beats out its countdown (`sinceBeat`, read from the state alone): a beep, quicker and higher as it runs out. */
export interface CountdownCue extends Placed {
  readonly sound: 'Countdown';
  /** How much of its countdown is gone (0 to 1). */
  readonly gone: number;
}

/** A Throw entered Release: the dagger whooshes out of the hand; a Spear (`look`) with a heavier, lower whoosh, a Fuma with a whirl, a hook as a Spear, a rocket with the thump of its cannon. */
export interface ThrowCue extends Placed {
  readonly sound: 'Throw';
  readonly fighter: number;
  /** Present for a cast's shots: how many left the hand at once. */
  readonly shots?: number;
  /** The Throwable's look; absent for a dagger. */
  readonly look?: FlungLook;
}

/**
 * A Fuma Shuriken in flight passed another whirr of its spin: a short fluttering hum where it is, every `WHIRR_TICKS` of its flight, so
 * the whirr loops while it flies and stops where it does. Read from the state alone, so a Rollback, a scrub or a replay hears the same.
 */
export interface WhirrCue extends Placed {
  readonly sound: 'Whirr';
  /**
   * Present while the Fuma still spins up in its thrower's hand through a Throw's Wind-up (0 still … 1 at its flight's spin): the same whirr,
   * lower and slower, rising as it speeds up, so its opponent hears the throw coming. Absent in flight.
   */
  readonly spinUp?: number;
}

/**
 * A Sheathe reached its swap: steel sliding into its slot, ending in a soft seat. `weight` is the Weapon's
 * (0 light … 1 heavy), as for a Swing.
 */
export interface SheatheCue extends Placed {
  readonly sound: 'Sheathe';
  readonly fighter: number;
  readonly weight: number;
}

/** A Draw reached its swap (or a Disarmed Fighter has its Weapon back): steel sliding out of its slot, brighter than a Sheathe, ending in a ring. */
export interface DrawCue extends Placed {
  readonly sound: 'Draw';
  readonly fighter: number;
  readonly weight: number;
}

/** A body dragged along the floor on a hook's rope: a short scrape, every `DRAG_TICKS` of it. */
export interface DragCue extends Placed {
  readonly sound: 'Drag';
  readonly fighter: number;
}

/** A thrown dagger was Blocked by rule: a light clink; a Spear or a Fuma (`look`) on a shield, a heavier clang; a card, a slap of paper. */
export interface ClinkCue extends Placed {
  readonly sound: 'Clink';
  readonly defender: number;
  /** The defender's Weapon bears a shield, which took it. Absent for a Block with a blade or shaft. */
  readonly shield?: true;
  /** The Throwable's look; absent for a dagger. */
  readonly look?: FlungLook;
}

/**
 * A Fuma Shuriken struck a Wall or the floor at `point`, with a shower of sparks: bounced off it, steel spanging off and whirring away; or, `lodge`,
 * driven in for good, the same strike heavier and deeper, quivering where it stands.
 */
export interface FumaStrikeCue extends Placed {
  readonly sound: 'FumaStrike';
  readonly point: Vec3;
  readonly surface: Surface;
  readonly lodge?: true;
}

/** A Blocked dagger tumbling away: a fading, fluttering whirr of a spinning blade. */
export interface RicochetCue extends Placed {
  readonly sound: 'Ricochet';
  readonly defender: number;
}

/**
 * A Blocked dagger landed on the floor at `point`: a light clatter of steel. Render-only (the Simulation has dropped it), so the Renderer sends it.
 * Or, with a `weight`, a Weapon struck from the hand landed there (read from the state, `soundCues`).
 */
export interface ClatterCue extends Placed {
  readonly sound: 'Clatter';
  readonly point: Vec3;
  readonly surface: Surface;
  /** A whole Weapon's clatter, longer and fuller: its weight (0 light … 1 heavy), as for a Swing. Absent for a dagger. */
  readonly weight?: number;
}

/** A Weapon was struck from its Fighter's hand (Disarmed): a ringing clang of steel sent flying. `weight` is the Weapon's (0 light … 1 heavy), as for a Swing. */
export interface DisarmCue extends Placed {
  readonly sound: 'Disarm';
  readonly fighter: number;
  readonly weight: number;
}

/** How long a Bind grinds when no Tuning Data is given to say. */
const BIND_SECONDS = 0.45;

/** Two blades locked in a Bind: steel grinding on steel, rising as one is wrenched round the other, for `seconds`. */
export interface BindCue extends Placed {
  readonly sound: 'Bind';
  readonly fighter: number;
  readonly weight: number;
  readonly seconds: number;
}

/** A thrown dagger stuck in a Wall or the floor at `point`: a short thunk; a Spear's (`look`) deeper and heavier, a Fuma's ringing, a card's a mere tick. */
export interface ThunkCue extends Placed {
  readonly sound: 'Thunk';
  readonly point: Vec3;
  readonly surface: Surface;
  /** The Throwable's look; absent for a dagger. */
  readonly look?: FlungLook;
}

/** A blade stopped by an Arena Wall: a dull knock with a short ring. `strength` is 0..1, from the Blade Speed. */
export interface WallStrikeCue extends Placed {
  readonly sound: 'WallStrike';
  readonly strength: number;
  readonly surface: Surface;
  /** The Weapon is a flail: its chain rattles too. Absent for every other Weapon. */
  readonly chain?: true;
}

/**
 * A Hit's blood spray struck the floor or a Wall at `point` (where its first droplet landed): a wet splatter. `strength`
 * is 0..1, as the spray's. Render-only (the droplets are the Renderer's), so the Renderer sends it.
 */
export interface SplatterCue extends Placed {
  readonly sound: 'Splatter';
  readonly point: Vec3;
  readonly strength: number;
}

/** A Duel began: blades drawn and a drum. `duelNumber` is 1-based. */
export interface DuelStartCue {
  readonly sound: 'DuelStart';
  readonly duelNumber: number;
}

/** A Duel ended without ending the Match: a gong. `winner` is a team, or null for a draw. */
export interface DuelEndCue {
  readonly sound: 'DuelEnd';
  readonly winner: number | null;
}

/** The Match is won: a fanfare. */
export interface MatchEndCue {
  readonly sound: 'MatchEnd';
  readonly winner: number;
}

/** A Battle's Player fell and now flies to the ally they will take over: a rush of air swelling over the flight's `seconds`, landing as it ends (from the view, not the Simulation). */
export interface TakeoverCue {
  readonly sound: 'Takeover';
  readonly seconds: number;
}

/**
 * A Player combined two identical items (`ItemCombined`) where it stands: a hammer on an anvil and a bright shimmer rising, or with `failed`, the same
 * strike and the item cracking apart.
 */
export interface ForgeCue extends Placed {
  readonly sound: 'Forge';
  readonly failed: boolean;
}

/**
 * A hammer strike in the inventory screen's forge, before a combine's result is shown (`InventoryScreen`, from the view, not the Simulation): a knock and an
 * anvil ring that tell nothing of the result. `power` (0 to 1) rises strike by strike: louder, higher and longer.
 */
export interface ForgeStrikeCue {
  readonly sound: 'ForgeStrike';
  readonly power: number;
}

/**
 * The forge's round of strikes starting over because a ring was let by (`ForgeShow`, from the view, not the Simulation): two light taps calling the new
 * round, and with `lost` (strikes already landed are to be struck again) the hot metal quenched first, its note sinking.
 */
export interface ForgeRestartCue {
  readonly sound: 'ForgeRestart';
  readonly lost: boolean;
}

/** A Fighter was healed (a fire's Rest, a Health Potion, a beaten Boss): a soft rising chime and a warm shimmer, heard from where it stands. */
export interface HealCue extends Placed {
  readonly sound: 'Heal';
  readonly fighter: number;
}

/** A fallen Fighter was brought back (a fire, a beaten Boss, a Resurrection Stone): a low swell, a bright rising chord and a shimmer, heard from where it rises. */
export interface ReviveCue extends Placed {
  readonly sound: 'Revive';
  readonly fighter: number;
}

/** A blow landed on a Soldier fighting in the Crowd (its HP fell this Tick): steel on steel or on a body, if near enough to hear apart from the din. */
export interface CrowdBlowCue extends Placed {
  readonly sound: 'CrowdBlow';
}

/** A Soldier fell in the Crowd: its cry. */
export interface CrowdFallCue extends Placed, Voiced {
  readonly sound: 'CrowdFall';
  readonly soldier: number;
}

/**
 * A Delver Warband saw the party and gave chase: one of its Soldiers calls out (once for the Warband, not for each Soldier), so the Player
 * knows they are spotted. `soldier` is the one calling (`warbandSpotter`, the one its Spotted Mark is over), -1 if none is found (it is then
 * heard from the Warband's anchor).
 */
export interface SpottedCue extends Placed, Voiced {
  readonly sound: 'Spotted';
  readonly warband: number;
  readonly soldier: number;
}

/** A Fighter began winding up a Throw of a Fuma Shuriken: it calls out. */
export interface FumaCryCue extends Placed, Voiced {
  readonly sound: 'FumaCry';
  readonly fighter: number;
}

/** A Fighter's Earthshaker, yelled in two halves: `earth` as it begins the cast, `shaker` as the blow strikes the ground (whoever it fells, if anyone). */
export interface EarthshakerCryCue extends Placed, Voiced {
  readonly sound: 'EarthshakerCry';
  readonly fighter: number;
  readonly half: 'earth' | 'shaker';
}

/** A Fighter took up an item: one in every `audio.voices.pickupEvery` of its takes is spoken of (`SimAudio` drops the rest). */
export interface PickUpCue extends Placed, Voiced {
  readonly sound: 'PickUp';
  readonly fighter: number;
}

/** A Prisoner stepped out of its cage as the Companion, Fighter `fighter`: it speaks. */
export interface PrisonerFreedCue extends Placed, Voiced {
  readonly sound: 'PrisonerFreed';
  readonly fighter: number;
}

/** A fallen Fighter is back on its feet and says so, over the `Revive` sound. Of those brought back together only the first speaks, so they do not all say the same line at once. */
export interface ReviveCryCue extends Placed, Voiced {
  readonly sound: 'ReviveCry';
  readonly fighter: number;
}

/** A Door of a Delver Floor creaks open, or falls shut. */
export interface DoorCue extends Placed {
  readonly sound: 'Door';
  readonly opens: boolean;
}

/** A magic mirror (docs/plans/mirror.md) cracks, or bursts. */
export interface MirrorCue extends Placed {
  readonly sound: 'Mirror';
  readonly bursts: boolean;
}

export type SoundCue =
  | DoorCue
  | MirrorCue
  | FireworkCue
  | CountdownCue
  | SwingCue
  | BlockCue
  | WhirlCue
  | CastCue
  | QuakeCue
  | WaveCue
  | GrabCue
  | HeaveCue
  | WhirlwindChargeCue
  | WhirlwindArmedCue
  | RageDeniedCue
  | EffectCue
  | AbsorbCue
  | DrainCue
  | RageReadyCue
  | WhirlwindCryCue
  | WhirlwindTurnCue
  | HitCue
  | ResistCue
  | DuckedCue
  | ChamberCue
  | FeintCue
  | KickCue
  | KnockdownCue
  | BodyFallCue
  | FootstepCue
  | JumpCue
  | LandCue
  | DeathCue
  | ThrowCue
  | WhirrCue
  | SheatheCue
  | DrawCue
  | DragCue | ClinkCue
  | RicochetCue
  | FumaStrikeCue
  | ClatterCue
  | DisarmCue
  | BindCue
  | ThunkCue
  | WallStrikeCue
  | SplatterCue
  | DuelStartCue
  | DuelEndCue
  | MatchEndCue
  | TakeoverCue
  | ForgeCue
  | ForgeStrikeCue
  | ForgeRestartCue
  | HealCue
  | ReviveCue
  | CrowdBlowCue
  | CrowdFallCue
  | SpottedCue
  | FumaCryCue
  | EarthshakerCryCue
  | PickUpCue
  | PrisonerFreedCue
  | ReviveCryCue
  | UiCue;

/** The Special whose name its caster yells (`EarthshakerCry`): told by name, since the yell is that name. */
const EARTHSHAKER = 'Earthshaker';
/** Damage at which a Hit sound plays at full strength (about a head hit with repo Tuning Data). */
const FULL_STRENGTH_DAMAGE = 45;
/** A blade meeting a Wall at this Blade Speed (m/s) or faster knocks at full strength. */
const FULL_STRENGTH_WALL_SPEED = 10;
/** A Block at this Blade Speed (m/s) or faster clangs at full strength. */
const FULL_STRENGTH_BLOCK_SPEED = 12;
/** A Landing from this high (m) thuds at full strength; one from lower than LAND_QUIET makes no sound. */
const FULL_STRENGTH_DROP = 5;
const LAND_QUIET = 0.2;
/** Weapon lengths (m, sword hand to tip) at which a swing is lightest (0) and heaviest (1). */
const LIGHT_LENGTH = 0.9;
const HEAVY_LENGTH = 1.5;

/** The floor of each Arena (by Tuning Data name); any other is stone. */
const ARENA_SURFACE: Readonly<Record<string, Surface>> = {
  library: 'wood',
  ship: 'wood',
  chamber: 'metal',
  train: 'metal',
  summit: 'snow',
};

export function arenaSurface(arena: string | undefined): Surface {
  return (arena !== undefined && ARENA_SURFACE[arena]) || 'stone';
}

const hitStrength = (damage: number) => clamp(damage / FULL_STRENGTH_DAMAGE, 0.2, 1);

/** 0 (light) to 1 (heavy), from how long the Fighter's Weapon is this Tick; 0.3 when unknown. */
function weaponWeight(fighter: FighterState | undefined): number {
  if (!fighter) return 0.3;
  const { hilt, tip } = fighter.blade;
  const length = Math.hypot(tip.x - hilt.x, tip.y - hilt.y, tip.z - hilt.z);
  return clamp((length - LIGHT_LENGTH) / (HEAVY_LENGTH - LIGHT_LENGTH), 0, 1);
}

/** A soaked Hit clangs at this share of a full Block. */
const POISE_SOAK_STRENGTH = 0.6;

/** Whether Fighter `i`'s armour soaked a Hit among `events` (a Poise that did not break). */
const soaked = (events: readonly SimEvent[], i: number): boolean => events.some((e) => e.type === 'Poise' && e.fighter === i && !e.broken);

/**
 * The sounds triggered by one Tick, in event order, then each Spin-up's whirl and each Whirlwind turn's whoosh. `now` is the state the Tick produced: it gives
 * the Weapons and the floor (without it, a middling Weapon on stone). `tuning` tells the Weapons apart by their look (a flail's
 * blows and its whirl); without it every Weapon sounds as a plain blade.
 */
export function soundCues(events: readonly SimEvent[], now?: SimState, tuning?: TuningData): SoundCue[] {
  const cues: SoundCue[] = [];
  const surface = arenaSurface(now?.arena);
  const fighter = (i: number) => now?.fighters[i];
  /** Fighter `i`'s Weapon (known only with the Tuning Data). */
  const weapon = (i: number) => {
    const f = fighter(i);
    return f && tuning ? weaponByName(tuning, f.weapon) : undefined;
  };
  /** Whether Fighter `i` wields a Weapon drawn as a flail. */
  const flail = (i: number): boolean => weapon(i)?.look === 'flail';
  /** Tags a Block by Fighter `i` that its shield took. */
  const shielded = (i: number): { shield?: true } => (weapon(i)?.shield ? { shield: true } : {});
  /** What of Fighter `i`'s Weapon landed: its Head, or the shaft behind it. */
  const landed = (i: number, head: boolean): HitCue['by'] => {
    const look = weapon(i)?.look;
    if (look === 'staff') return 'Wood';
    if (head) return look === 'flail' ? 'Ball' : look === 'hammer' ? 'Hammer' : 'Edge';
    return look === 'hammer' || look === 'polearm' ? 'Wood' : 'Shaft';
  };
  /** The look of what was thrown as a cue tags it: absent for a dagger and a wave (and for any kind without the Tuning Data to tell). */
  const looked = (kind: string | undefined): { look?: FlungLook } => {
    const look = kind !== undefined && tuning && (kind in tuning.throwables || kind in tuning.projectiles) ? projectileTuning(tuning, kind).look : 'dagger';
    return look === 'dagger' || look === 'crescent' ? {} : { look };
  };
  /** Whether what flew is a wave. */
  const waves = (kind: string | undefined): boolean => kind !== undefined && tuning !== undefined && projectileTuning(tuning, kind).arc !== undefined;
  /** What of a thrown kind landed: a rocket as heavily as a hammer, its explosion a dull blow. */
  const flungBy = (e: { readonly kind?: string; readonly splash?: true }): HitCue['by'] => {
    const { look } = looked(e.kind);
    if (e.splash) return 'Kick';
    if (look === 'rocket' || look === 'boulder') return 'Hammer';
    return look === 'spear' ? 'Spear' : look === 'fuma' ? 'Fuma' : waves(e.kind) ? 'Edge' : 'Dagger';
  };
  /** Where a Fighter's sounds come from: its chest. */
  const body = (i: number): Vec3 | undefined => {
    const f = fighter(i);
    return f && { x: f.position.x, y: f.y + CHEST, z: f.position.z };
  };
  // Fighters who kept their feet this Tick: the blow that would have felled them sounds, but not as a Knockdown.
  const resisted = new Set<number>();
  for (const e of events) if (e.type === 'KnockdownResisted') resisted.add(e.fighter);
  for (const e of events) {
    switch (e.type) {
      case 'KnockdownResisted':
        cues.push({ sound: 'Resist', fighter: e.fighter, at: e.point });
        break;
      case 'Ducked':
        cues.push({ sound: 'Ducked', fighter: e.fighter, at: e.point });
        break;
      case 'AttackPhase':
        if (e.phase === 'Release') cues.push({ sound: 'Swing', fighter: e.fighter, direction: e.direction, weight: weaponWeight(fighter(e.fighter)), at: body(e.fighter) });
        break;
      case 'Block':
        cues.push({
          sound: 'Block',
          defender: e.defender,
          strength: clamp(e.bladeSpeed / FULL_STRENGTH_BLOCK_SPEED, 0.3, 1),
          weight: weaponWeight(fighter(e.attacker)),
          at: e.point,
          ...(flail(e.attacker) ? { chain: true as const } : {}),
          ...shielded(e.defender),
        });
        // A Block Break puts the defender on the floor.
        if (e.broken) cues.push({ sound: 'Knockdown', fighter: e.defender, at: body(e.defender) });
        break;
      case 'WallStrike':
        cues.push({
          sound: 'WallStrike',
          strength: clamp(e.bladeSpeed / FULL_STRENGTH_WALL_SPEED, 0.25, 1),
          surface,
          at: e.point,
          ...(flail(e.attacker) ? { chain: true as const } : {}),
        });
        break;
      case 'Hit':
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.defender, at: e.point });
          break;
        }
        cues.push({ sound: 'Hit', defender: e.defender, zone: e.zone, strength: hitStrength(e.damage), by: landed(e.attacker, e.head), at: e.point });
        // A Heavy Blow puts the defender on the floor, unless its armour soaked it (Poise).
        if (e.heavy && !soaked(events, e.defender)) cues.push({ sound: 'Knockdown', fighter: e.defender, at: body(e.defender) });
        break;
      case 'Poise':
        // Steel rings off the armour: a soaked Hit clangs like a Block, a broken Poise at full strength.
        cues.push({ sound: 'Block', defender: e.fighter, strength: e.broken ? 1 : POISE_SOAK_STRENGTH, weight: weaponWeight(fighter(e.fighter)), at: e.point });
        break;
      case 'Chamber':
        cues.push({ sound: 'Chamber', chamberer: e.chamberer, at: e.point });
        break;
      case 'Feint':
        cues.push({ sound: 'Feint', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'KickPhase':
      case 'PunchPhase':
        if (e.phase === 'Release') cues.push({ sound: 'Kick', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'KnockdownPhase':
        if (e.phase === 'Down') cues.push({ sound: 'BodyFall', fighter: e.fighter, surface, at: body(e.fighter) });
        break;
      case 'Death':
        cues.push({ sound: 'Death', fighter: e.fighter, cause: e.cause, ...(e.cause === 'Lava' && now?.arena !== undefined && tuning ? pitHeard(pitLook(arenaTheme(tuning, now.arena))) : {}), at: body(e.fighter) });
        break;
      case 'PunchLanded':
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.defender, at: e.point });
          break;
        }
        cues.push({ sound: 'Hit', defender: e.defender, zone: e.zone, strength: hitStrength(e.damage), by: 'Kick', at: e.point });
        break;
      case 'KickLanded':
        if (e.absorbed) cues.push({ sound: 'Absorb', defender: e.defender, at: e.point });
        cues.push({ sound: 'Hit', defender: e.defender, zone: e.zone, strength: hitStrength(e.damage), by: 'Kick', at: e.point });
        if (e.outcome === 'Knockdown') cues.push({ sound: 'Knockdown', fighter: e.defender, at: body(e.defender) });
        break;
      case 'ChainKnockdown':
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.fighter, at: e.point });
          break;
        }
        cues.push({ sound: 'Hit', defender: e.fighter, zone: 'torso', strength: hitStrength(e.damage), by: 'Kick', at: e.point });
        cues.push({ sound: 'Knockdown', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'ShockHit':
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.defender, at: body(e.defender) });
          break;
        }
        cues.push({ sound: 'Hit', defender: e.defender, zone: 'legs', strength: hitStrength(e.damage), by: 'Kick', at: body(e.defender) });
        cues.push({ sound: 'Knockdown', fighter: e.defender, at: body(e.defender) });
        break;
      case 'Shockwave':
        cues.push({ sound: 'Quake', fighter: e.fighter, at: e.from });
        if (e.name === EARTHSHAKER) cues.push({ sound: 'EarthshakerCry', fighter: e.fighter, half: 'shaker', at: body(e.fighter) });
        break;
      case 'Slam':
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.defender, at: e.point });
          break;
        }
        // (One that fell out of the Arena lands on nothing: its Death sounds.)
        if (e.damage <= 0) break;
        cues.push({ sound: 'Hit', defender: e.defender, zone: 'torso', strength: hitStrength(e.damage), by: 'Kick', at: e.point });
        cues.push({ sound: 'Quake', fighter: e.defender, small: true, at: e.point });
        break;
      case 'WallSlam':
        if (e.absorbed || e.damage <= 0) {
          cues.push(e.absorbed ? { sound: 'Absorb', defender: e.defender, at: e.point } : { sound: 'Knockdown', fighter: e.defender, at: e.point });
          break;
        }
        cues.push({ sound: 'Hit', defender: e.defender, zone: 'torso', strength: hitStrength(e.damage), by: 'Kick', at: e.point });
        cues.push({ sound: 'Quake', fighter: e.defender, small: true, at: e.point });
        break;
      case 'HoldPhase':
        if (e.phase === 'Wind-up') {
          const special = tuning?.specials.specials[e.name];
          if (special?.kind === 'hold' && special.chargeSeconds !== undefined) cues.push({ sound: 'Cast', fighter: e.fighter, of: 'hook', at: body(e.fighter) });
        }
        // The arms (or the Weapon) snatching through the air, whether they catch or not.
        if (e.phase === 'Release') cues.push({ sound: 'Kick', fighter: e.fighter, at: body(e.fighter) });
        else if (e.phase === 'Throw') cues.push({ sound: 'Heave', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'Grab': {
        const special = tuning?.specials.specials[e.name];
        cues.push({ sound: 'Grab', fighter: e.fighter, by: special?.kind === 'hold' ? special.by : 'hands', at: e.point });
        break;
      }
      case 'CastPhase': {
        const special = tuning?.specials.specials[e.name];
        if (e.phase === 'Wind-up' && special?.kind === 'cast') cues.push({ sound: 'Cast', fighter: e.fighter, of: special.dash ? 'dash' : special.shock || special.stomp ? 'shock' : 'shots', at: body(e.fighter) });
        if (e.phase === 'Wind-up' && e.name === EARTHSHAKER) cues.push({ sound: 'EarthshakerCry', fighter: e.fighter, half: 'earth', at: body(e.fighter) });
        if (e.phase === 'Release' && special?.kind === 'cast' && special.dash) cues.push({ sound: 'Cast', fighter: e.fighter, of: 'dashed', at: body(e.fighter) });
        break;
      }
      case 'DaggerThrown':
        cues.push({ sound: 'Throw', fighter: e.thrower, ...(e.shots !== undefined && { shots: e.shots }), ...looked(e.kind), at: body(e.thrower) });
        break;
      case 'DaggerHit': {
        if (e.absorbed) {
          cues.push({ sound: 'Absorb', defender: e.defender, at: e.point });
          break;
        }
        const { look } = looked(e.kind);
        cues.push({ sound: 'Hit', defender: e.defender, zone: e.zone, strength: hitStrength(e.damage), by: flungBy(e), at: e.point });
        if (waves(e.kind)) cues.push({ sound: 'Wave', of: 'cut', at: e.point });
        // A Spear, a hook or an explosion knocks its victim down: a new Knockdown thuds (not one already lying, nor the dead, whose fall is their Death).
        const victim = fighter(e.defender);
        const fresh = !victim || (!victim.death && victim.action.kind === 'Knockdown' && victim.action.phase === 'Falling' && victim.action.ticks === 0);
        if ((look === 'spear' || look === 'hook' || look === 'rocket' || look === 'boulder' || e.splash) && fresh) cues.push({ sound: 'Knockdown', fighter: e.defender, at: body(e.defender) });
        break;
      }
      case 'SoldierHit': {
        // A Soldier in the Crowd has no Fighter to voice its pain.
        cues.push({ sound: 'Hit', defender: -1, zone: e.zone, strength: hitStrength(e.damage), by: flungBy(e), at: e.point });
        if (waves(e.kind)) cues.push({ sound: 'Wave', of: 'cut', at: e.point });
        break;
      }
      case 'WaveCharge':
        if (e.phase === 'Charging') cues.push({ sound: 'WhirlwindCharge', fighter: e.fighter, at: body(e.fighter) });
        else if (e.phase === 'Armed') cues.push({ sound: 'Wave', of: 'lit', at: body(e.fighter) });
        break;
      case 'WaveSent':
        cues.push({ sound: 'Wave', of: 'sent', at: body(e.fighter) });
        break;
      case 'WaveBroken':
        cues.push({ sound: 'Wave', of: 'broken', ...(!e.ended && { small: true as const }), at: e.point });
        break;
      case 'DaggerBlocked':
        if (waves(e.kind)) {
          cues.push({ sound: 'Clink', defender: e.defender, ...shielded(e.defender), at: e.point }, { sound: 'Wave', of: 'broken', at: e.point });
          break;
        }
        cues.push({ sound: 'Clink', defender: e.defender, ...looked(e.kind), ...shielded(e.defender), at: e.point });
        // (A rocket goes off on the shield, a boulder breaks up, and a card flutters off: nothing whirrs away.)
        if (looked(e.kind).look !== 'rocket' && looked(e.kind).look !== 'boulder' && looked(e.kind).look !== 'card') cues.push({ sound: 'Ricochet', defender: e.defender, at: e.point });
        break;
      case 'Blast':
        cues.push(looked(e.kind).look === 'boulder' ? { sound: 'Quake', fighter: e.thrower, at: e.point } : { sound: 'Firework', of: 'burst', at: e.point });
        break;
      case 'DaggerStuck':
      case 'DaggerBounced': {
        const tagged = looked(e.kind);
        if (tagged.look === 'fuma') cues.push({ sound: 'FumaStrike', point: e.point, surface, ...(e.type === 'DaggerStuck' && { lodge: true as const }), at: e.point });
        else cues.push({ sound: 'Thunk', point: e.point, surface, ...tagged, at: e.point });
        break;
      }
      case 'Step': {
        const f = fighter(e.fighter);
        cues.push({
          sound: 'Footstep',
          fighter: e.fighter,
          ...(f && { team: f.team }),
          foot: e.foot,
          pace: e.pace,
          stride: e.stride,
          ...(f?.size && { bulk: f.size.height * f.size.thick }),
          at: f && { x: e.position.x, y: f.y, z: e.position.z },
        });
        break;
      }
      case 'Jump':
        cues.push({ sound: 'Jump', fighter: e.fighter, surface, at: body(e.fighter) });
        break;
      case 'Land':
        if (e.height >= LAND_QUIET) cues.push({ sound: 'Land', fighter: e.fighter, strength: clamp(e.height / FULL_STRENGTH_DROP, 0.15, 1), surface, at: body(e.fighter) });
        break;
      case 'Sheathed':
        cues.push({ sound: 'Sheathe', fighter: e.fighter, weight: weaponWeight(fighter(e.fighter)), at: body(e.fighter) });
        break;
      case 'Drawn':
        cues.push({ sound: 'Draw', fighter: e.fighter, weight: weaponWeight(fighter(e.fighter)), at: body(e.fighter) });
        break;
      case 'Disarmed':
        cues.push({ sound: 'Disarm', fighter: e.fighter, weight: weaponWeight(fighter(e.fighter)), at: e.point });
        break;
      case 'Bind': {
        cues.push({ sound: 'Bind', fighter: e.fighter, weight: weaponWeight(fighter(e.caught)), seconds: tuning ? tuning.disarm.bind.lockSeconds + tuning.disarm.bind.wrenchSeconds : BIND_SECONDS, at: e.point });
        break;
      }
      case 'WeaponRecovered':
        cues.push({ sound: 'Draw', fighter: e.fighter, weight: weaponWeight(fighter(e.fighter)), at: body(e.fighter) });
        break;
      case 'Effect': {
        const special = tuning?.specials.specials[e.name];
        cues.push({ sound: 'Effect', fighter: e.fighter, on: e.on, of: special?.kind === 'effect' ? effectSound(special) : 'quick', at: body(e.fighter) });
        break;
      }
      case 'Form':
        cues.push({ sound: 'Effect', fighter: e.fighter, on: false, of: (tuning?.forms[e.name]?.scale ?? 1) < 1 ? 'grow' : 'shrink', at: body(e.fighter) });
        break;
      case 'LifeSteal':
        cues.push({ sound: 'Drain', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'Primed':
        // Switched on, the same shimmer of steel as an armed Whirlwind; off, nothing.
        if (e.on) cues.push({ sound: 'WhirlwindArmed', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'WhirlwindArmed':
        cues.push({ sound: 'WhirlwindArmed', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'RageReady':
        cues.push({ sound: 'RageReady', fighter: e.fighter, charges: e.charges });
        break;
      case 'RageDenied':
        cues.push({ sound: 'RageDenied', fighter: e.fighter });
        break;
      case 'WhirlwindPhase':
        if (e.phase === 'Wind-up') cues.push({ sound: 'WhirlwindCharge', fighter: e.fighter, at: body(e.fighter) });
        else if (e.phase === 'Spin') cues.push({ sound: 'WhirlwindCry', fighter: e.fighter, at: body(e.fighter) });
        break;
      case 'DuelEnd':
        cues.push({ sound: 'DuelEnd', winner: e.winner });
        break;
    }
  }
  if (resisted.size > 0) {
    const kept = cues.filter((c) => c.sound !== 'Knockdown' || !resisted.has(c.fighter));
    cues.length = 0;
    cues.push(...kept);
  }
  // (A state made up for the ears alone may carry no flights.)
  if (now && tuning) for (const d of now.daggers ?? []) {
    if (whirrs(d, tuning)) cues.push({ sound: 'Whirr', at: d.position });
    if (looked(d.kind).look === 'rocket' && d.ticks % FUSE_TICKS === 1) cues.push({ sound: 'Firework', of: 'fly', at: d.position });
  }
  if (now && tuning) for (const l of now.lodged ?? []) {
    const fuse = fuseOf(l.dagger.kind, tuning);
    if (fuse === undefined) continue;
    const left = l.since + fuse - now.tick;
    if (left > 0 && sinceBeat(left) === 0) cues.push({ sound: 'Countdown', gone: 1 - left / fuse, at: l.dagger.position });
  }
  // A wave's hum in the Weapon and its song in the air, from the state alone as the whirr is.
  if (now && tuning) {
    for (const d of now.daggers ?? []) if (d.wave && d.ticks % WAVE_SONG_TICKS === 1) cues.push({ sound: 'Wave', of: 'fly', at: d.position });
    if (now.tick % HUM_TICKS === 0) now.fighters.forEach((f, i) => f.action.kind === 'Attack' && f.action.wave && f.action.phase === 'Wind-up' && !f.death && cues.push({ sound: 'Wave', of: 'hum', at: body(i) }));
  }
  // A Lost Weapon comes down: read from the state alone, `disarm.flightSeconds` after it was struck away, so a Rollback, a scrub or a replay hears the same.
  if (now && tuning) for (const f of now.fighters) {
    if (f.lost && lostWeaponAt(f.lost, now.tick, tuning).landed && !lostWeaponAt(f.lost, now.tick - 1, tuning).landed) {
      cues.push({ sound: 'Clatter', point: f.lost.at, surface, weight: weaponWeight(f), at: f.lost.at });
    }
  }
  if (now && tuning) now.fighters.forEach((f, i) => {
    if (winding(f, tuning) === 'fuma' && f.action.kind === 'Throw' && f.action.startTick === now.tick) cues.push({ sound: 'FumaCry', fighter: i, at: body(i) });
    if (winding(f, tuning) === 'rocket' && f.action.kind === 'Throw' && now.tick - f.action.startTick >= FUSE_FROM && (now.tick - f.action.startTick) % FUSE_TICKS === 0) cues.push({ sound: 'Firework', of: 'fuse', at: body(i) });
    const spinUp = whirling(f, now.tick, tuning);
    if (spinUp !== undefined) cues.push({ sound: 'Whirr', spinUp, at: body(i) });
    // A body dragged along on a hook's rope scrapes: from the state alone, too.
    if (f.hookedBy !== undefined && !f.death && now.tick % DRAG_TICKS === 0) cues.push({ sound: 'Drag', fighter: i, at: body(i) });
  });
  if (now && tuning) now.fighters.forEach((_, i) => {
    const charge = whirled(now, i, tuning);
    if (charge !== undefined) cues.push({ sound: 'Whirl', fighter: i, charge, at: body(i) });
  });
  if (now && tuning) {
    const { turnTicks } = whirlwindTimings(tuning);
    now.fighters.forEach((f, i) => {
      const a = f.action;
      // Each turn's start, read from the state alone (as the flail's whirl is), so a Rollback, a scrub or a replay hears the same whooshes.
      if (f.death || a.kind !== 'Whirlwind' || a.phase !== 'Spin' || a.ticks % turnTicks !== 0) return;
      cues.push({ sound: 'WhirlwindTurn', fighter: i, turn: a.turn, of: tuning.whirlwind.turns, weight: weaponWeight(f), at: body(i) });
    });
  }
  return cues;
}

/** A Weapon with a wave on hums every this many Ticks, each hum running into the next; a wave in flight sings every this many. */
export const HUM_TICKS = 24;
export const WAVE_SONG_TICKS = 8;

/** A Fuma in flight whirrs once every this many Ticks of its flight (its first on the Tick after it leaves the hand). */
export const WHIRR_TICKS = 6;

/** A fuse, or a rocket in flight, fizzes once every this many Ticks, each fizz running into the next; a fuse from this many into the Wind-up. */
export const FUSE_TICKS = 6;
export const FUSE_FROM = 30;

/** Whether thrown `d` whirrs on this Tick: a Fuma, every `WHIRR_TICKS` of its flight. */
function whirrs(d: DaggerState, tuning: TuningData): boolean {
  return d.kind !== undefined && d.kind in tuning.throwables && throwableTuning(tuning, d.kind).look === 'fuma' && d.ticks % WHIRR_TICKS === 1;
}

/** How long (s) a Fuma in the hand takes to spin up to its flight's spin (as the Renderer draws it, `FUMA_SPIN_UP_SECONDS`). */
const FUMA_SPIN_UP_SECONDS = 0.35;

/** A body dragged on a hook's rope scrapes once every this many Ticks, each scrape running into the next. */
export const DRAG_TICKS = 10;

/** The look of what Fighter `f` winds up to Throw; undefined if it does not, or the Throwing Knives. */
function winding(f: FighterState, tuning: TuningData): ThrowableLook | undefined {
  const a = f.action;
  return !f.death && a.kind === 'Throw' && a.phase === 'Wind-up' && f.throwable !== undefined && f.throwable in tuning.throwables ? throwableTuning(tuning, f.throwable).look : undefined;
}

/**
 * Whether Fighter `f`, winding up a Throw of a Fuma, or whirling a hook on its rope, whirrs on Tick `tick` (every `WHIRR_TICKS` of its Wind-up, from the first after it starts),
 * and if so how far it has spun up (0..1). Read from the state alone, as the flight's whirr is.
 */
function whirling(f: FighterState, tick: number, tuning: TuningData): number | undefined {
  const a = f.action;
  const look = winding(f, tuning);
  if (a.kind !== 'Throw' || (look !== 'fuma' && look !== 'hook')) return undefined;
  const ticks = tick - a.startTick;
  if (ticks <= 0 || ticks % WHIRR_TICKS !== 0) return undefined;
  return Math.min(1, (ticks * TICK_SECONDS) / FUMA_SPIN_UP_SECONDS);
}

/**
 * Whether Fighter `i`'s flail whirled past a whole turn on the Tick that made `now`, and if so its charge (0..1 of full). Each Wind-up
 * Tick adds one to the charge until it is full (an Attack Feint carries it on and adds one too), so last Tick's angle is `whirlTurns` of
 * one Tick and one charge fewer (at full, of the same charge): whether it passed a turn is a function of this state alone, and a
 * Rollback, a scrub or a replay hears the same whooshes on the same Ticks, with no loop left running. A fresh Wind-up (no charge yet)
 * starts the whirl and sounds nothing.
 */
function whirled(now: SimState, i: number, tuning: TuningData): number | undefined {
  const f = now.fighters[i]!;
  const a = f.action;
  if (f.death || a.kind !== 'Attack' || a.phase !== 'Wind-up' || a.charge === undefined || a.charge < 1) return undefined;
  const w = weaponByName(tuning, f.weapon);
  if (w.look !== 'flail') return undefined;
  const full = spinUpChargeTicks(w);
  const before = a.charge < full ? a.charge - 1 : a.charge;
  if (Math.floor(whirlTurns(w, now.tick, a.charge)) <= Math.floor(whirlTurns(w, now.tick - 1, before))) return undefined;
  return Math.min(1, a.charge / Math.max(1, full));
}

/**
 * The sounds of a Match's own events in one Match Tick: a Duel starting, the Match won, an item combined (where its Player stands), a Fighter healed
 * (`Rested`, or a Health Potion's `ItemUsed`), turned into a Form (`ItemUsed`) or revived (`Revived`), one taking up an item (`ItemTaken`), a Prisoner freed (`PrisonerFreed`), a Door opening or shutting (`DoorMoved`), heard from where it stands in `fighters` (at the ears when it is not known).
 */
export function matchCues(events: readonly MatchEvent[], fighters: readonly Pick<FighterState, 'position' | 'y'>[] = [], tuning?: Pick<TuningData, 'consumables' | 'forms'>): SoundCue[] {
  const cues: SoundCue[] = [];
  /** Whether the potion `name` makes its drinker smaller (known only with the Tuning Data). */
  const shrinks = (name: string): boolean => (tuning?.forms[tuning.consumables.find((c) => c.name === name)?.form ?? '']?.scale ?? 1) < 1;
  for (const e of events) {
    if (e.type === 'DuelStart') cues.push({ sound: 'DuelStart', duelNumber: e.duelNumber });
    else if (e.type === 'MatchEnd') cues.push({ sound: 'MatchEnd', winner: e.winner });
    else if (e.type === 'ItemCombined') cues.push({ sound: 'Forge', failed: e.result === null, at: e.at });
    else if (e.type === 'Rested' || (e.type === 'ItemUsed' && e.effect === 'heal')) cues.push({ sound: 'Heal', fighter: e.fighter, ...whereStands(fighters[e.fighter]) });
    else if (e.type === 'ItemUsed' && e.effect === 'transform') cues.push({ sound: 'Effect', fighter: e.fighter, on: true, of: shrinks(e.item.name) ? 'shrink' : 'grow', ...whereStands(fighters[e.fighter]) });
    else if (e.type === 'Revived') {
      const first = !cues.some((c) => c.sound === 'Revive');
      cues.push({ sound: 'Revive', fighter: e.fighter, ...whereStands(fighters[e.fighter]) });
      if (first) cues.push({ sound: 'ReviveCry', fighter: e.fighter, ...whereStands(fighters[e.fighter]) });
    }
    else if (e.type === 'ItemTaken') cues.push({ sound: 'PickUp', fighter: e.fighter, ...whereStands(fighters[e.fighter]) });
    else if (e.type === 'DoorMoved') cues.push({ sound: 'Door', opens: e.opens, at: e.at });
    else if (e.type === 'MirrorCracked' || e.type === 'MirrorBurst') cues.push({ sound: 'Mirror', bursts: e.type === 'MirrorBurst', at: e.at });
    else if (e.type === 'PrisonerFreed') cues.push({ sound: 'PrisonerFreed', fighter: e.fighter, ...whereStands(fighters[e.fighter]) });
  }
  return cues;
}

/** `at` for a cue of a Fighter standing at `f`, or nothing when it is not known. */
const whereStands = (f: Pick<FighterState, 'position' | 'y'> | undefined): { at?: Vec3 } => (f ? { at: { x: f.position.x, y: f.y, z: f.position.z } } : {});

/** Where a Soldier stands, for its sounds: its height is not known here (see `Placed.flat`). */
const soldierAt = (crowd: CrowdState, i: number): Vec3 => ({ x: crowd.x[i]!, y: 0, z: crowd.z[i]! });

/** Where Soldier `i` stands on the ground now: in the Crowd, or as the Fighter it is promoted into. Null once it is gone. */
function soldierGround(crowd: CrowdState, fighters: SimState['fighters'], i: number): { x: number; z: number } | null {
  if (!crowd.alive[i]) return null;
  const slot = crowd.slot[i]!;
  if (slot < 0) return { x: crowd.x[i]!, z: crowd.z[i]! };
  const f = fighters[slot];
  return f ? { x: f.position.x, z: f.position.z } : null;
}

/** How a Soldier's skill (its Troop's AI difficulty) ranks for calling out: the newer tiers level with the legacy ones (CONTEXT.md, Reaction Time). */
const SKILL_RANK: Readonly<Record<string, number>> = { Easy: 0, Beginner: 0, Normal: 1, Skilled: 1, Hard: 2, Expert: 2 };

/** What `warbandSpotter` reads of each Troop (the Floor's `battle.troops`, by `CrowdState.troop`). */
export type SpotterTroop = Pick<TroopTuning, 'difficulty' | 'boss'>;

/**
 * The Soldier of Delver Warband `q` that calls out on spotting the party (and its Spotted Mark is over), among its living Soldiers in the
 * Crowd or promoted: its Boss while the Boss lives, else the one of the highest skill (`SKILL_RANK` of its Troop's difficulty, an unknown
 * one lowest), the one nearest the Fighter it chases among those (nearest its anchor if that Fighter is not found); -1 if it has none.
 * `troops` are the Floor's Troops; without them every Soldier ranks the same. Pure.
 */
export function warbandSpotter(now: CrowdState, fighters: SimState['fighters'], q: number, troops: readonly SpotterTroop[] = []): number {
  const chased = now.warbands?.chased?.[q];
  const quarry = chased === undefined ? undefined : fighters[chased];
  const tx = quarry ? quarry.position.x : now.squads.x[q]!;
  const tz = quarry ? quarry.position.z : now.squads.z[q]!;
  const rank = (i: number): number => {
    const troop = troops[now.troop[i]!];
    if (!troop) return -1;
    return troop.boss ? Infinity : (SKILL_RANK[troop.difficulty] ?? -1);
  };
  let best = -1;
  let bestRank = -Infinity;
  let bestD = Infinity;
  for (let i = 0; i < now.squad.length; i++) {
    if (now.squad[i] !== q) continue;
    const at = soldierGround(now, fighters, i);
    if (!at) continue;
    const r = rank(i);
    const d = (at.x - tx) ** 2 + (at.z - tz) ** 2;
    if (r > bestRank || (r === bestRank && d < bestD)) [best, bestRank, bestD] = [i, r, d];
  }
  return best;
}

/**
 * The Crowd's sounds between two of its states (`prev` the last one heard): a blow for each Soldier in the Crowd whose HP fell,
 * a cry for each that fell there. Soldiers promoted to Fighters are left out (their own events sound), and so is a Soldier
 * given back by a respawn. A Delver Warband that took up the chase since `prev` calls out once, from its spotter (`warbandSpotter`, of
 * `fighters`, the Duel's Fighters now, and `troops`, the Floor's), or its anchor if it has none. Pure: the din's level comes from `crowdFighting`, and the player thins
 * these out by distance and rate.
 */
export function crowdCues(prev: CrowdState | undefined, now: CrowdState | undefined, fighters: SimState['fighters'] = [], troops: readonly SpotterTroop[] = []): SoundCue[] {
  if (!prev || !now || prev.alive.length !== now.alive.length) return [];
  const cues: SoundCue[] = [];
  for (let i = 0; i < now.alive.length; i++) {
    if (!prev.alive[i] || prev.slot[i]! >= 0 || now.slot[i]! >= 0) continue;
    if (!now.alive[i]) cues.push({ sound: 'CrowdFall', soldier: i, at: soldierAt(now, i), flat: true });
    else if (now.hp[i]! < prev.hp[i]!) cues.push({ sound: 'CrowdBlow', at: soldierAt(now, i), flat: true });
  }
  const was = prev.warbands?.mode;
  const is = now.warbands?.mode;
  if (was && is && was.length === is.length) {
    for (let q = 0; q < is.length; q++) {
      if (is[q] !== CHASE || was[q] === CHASE) continue;
      const soldier = warbandSpotter(now, fighters, q, troops);
      const ground = soldier >= 0 ? soldierGround(now, fighters, soldier) : null;
      const at = ground ? { x: ground.x, y: 0, z: ground.z } : { x: now.squads.x[q]!, y: 0, z: now.squads.z[q]! };
      cues.push({ sound: 'Spotted', warband: q, soldier, at, flat: true });
    }
  }
  return cues;
}

/** Where the Crowd is fighting: every living Soldier in it that is engaged with an enemy (its height not known, see `Placed.flat`). */
export function crowdFighting(crowd: CrowdState | undefined): Vec3[] {
  if (!crowd) return [];
  const out: Vec3[] = [];
  for (let i = 0; i < crowd.alive.length; i++) if (crowd.alive[i] && crowd.slot[i]! < 0 && crowd.target[i]! >= 0) out.push(soldierAt(crowd, i));
  return out;
}
