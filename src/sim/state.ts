import type { SimEvent } from './events';
import type { GaitState } from './gait';
import type { PoseTargets, UpperBody } from './motion';
import type { Direction, Sight } from './intent';
import type { Inventory, Item } from './inventory';
import type { Pickup } from './pickups';
import type { StoredMods } from './mods';
import type { RngState } from './rng';
import type { BladeTransform, JointName, KickLeg } from './skeleton';
import type { CrowdState } from './crowd';
import type { DoorState } from './delver/doors';
import type { Size } from '../tuning';
import type { Vec3 } from './vec';
import type { TraitorState } from './delverTraitors';
import type { CompanionState } from './delverPrisoner';
import type { MirrorState } from './delverMirror';

/** Ground-plane vector (metres): x/z, with y up. Heights are kept apart (`FighterState.y`). */
export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** The three phases of an Attack, in order. */
export const ATTACK_PHASES = ['Wind-up', 'Release', 'Recovery'] as const;
export type AttackPhase = (typeof ATTACK_PHASES)[number];

export interface IdleAction {
  readonly kind: 'Idle';
}

export interface AttackAction {
  readonly kind: 'Attack';
  readonly direction: Direction;
  readonly phase: AttackPhase;
  /** True once this Attack's Blade Sweep has connected; an Attack lands at most once. */
  readonly landed: boolean;
  /** Ticks the Weapon stays lodged in the victim after a Hit: the Attack's Motion holds still until it runs out. */
  readonly lodge?: number;
  /**
   * Present while attack is held during Recovery (a Chain): the pose blends straight toward the next Attack's Wind-up
   * instead of back to guard. `tick` is the Recovery's own playhead, which still decides when Recovery ends; the Motion
   * playback meanwhile shows the next Attack's Motion. `direction` is the Direction it was held in.
   */
  readonly chain?: AttackChain;
  /**
   * Present on the first Tick of Recovery when attack was pressed again during Release (a Whiff Chain): the Direction
   * it was held in as Release ended. If the swing still landed nothing and attack is still held, the next Attack starts
   * on the following Tick, skipping the Recovery.
   */
  readonly whiffChain?: Direction;
  /**
   * Fighters that pressed a Chamber against this Attack inside its Chamber window, in the order they did: each
   * Chamber lands only if the Blade Sweep then reaches that Fighter's Weapon or body (see `src/sim/chamber.ts`).
   */
  readonly chamberedBy?: readonly number[];
  /**
   * Those of `chamberedBy` that pressed early enough to Disarm (`chamber.disarmSeconds`), in the order they did: when that Chamber lands, the
   * attacker also loses its Weapon (`src/sim/disarm.ts`). Absent when none did, so any other Attack hashes as it always did.
   */
  readonly chamberedEarly?: readonly number[];
  /**
   * The Spin-up's charge (whole Ticks), present only for a Weapon with a Spin-up (the Flail): 0 as the Attack starts, one
   * more each Wind-up Tick up to full (`spinUpChargeTicks`), then frozen through Release and Recovery. It scales the
   * Blade Speed at contact (`spinUpSpeed`). An Attack Feint carries it on; anything else that ends the Attack drops it.
   */
  readonly charge?: number;
  /**
   * True when a dual Weapon's (the Twin Swords') off (left) hand swings it (`attackOffHand`): it plays its Motion's mirror image and its
   * blade is the off sword. Absent for the sword hand, and for every other Weapon, so their state hashes as it always did.
   */
  readonly offHand?: true;
  /**
   * True for a Rear Stab: attack pressed with back held and an enemy behind (`rearEnemy`), driving the blade straight back past the ribs
   * while the Fighter keeps facing forward. It plays the `RearStab` Motion, its Direction is always Thrust (so a Thrust Block stops it and a
   * Thrust Chambers it), and it is quick and committed: its Wind-up never holds, and it cannot Feint, Chain or Whiff Chain. Absent for
   * every other Attack, so their state hashes as it always did.
   */
  readonly rear?: true;
  /**
   * How long its Wind-up lasts, as a share of its usual, for being a Riposte: its Weapon's `riposte.windUp`, kept to its end as `pace` is. Absent for any
   * other Attack, so they hash as they always did.
   */
  readonly riposte?: number;
  /**
   * How many times as fast it plays, every phase alike (`paceTuning`): the `swingSpeed` of the effect its Fighter had running as it started. It is
   * kept to its end, so the playhead never jumps when the effect ends. Absent at the Weapon's own pace, so other Attacks hash as they always did.
   */
  readonly pace?: number;
  /**
   * The `windUp` Mod it goes by, its Fighter's as it began: present only when that changed in the middle of it (a Form begun or over, `transform.ts`), so the
   * playhead never jumps. Absent otherwise, so other Attacks hash as they always did.
   */
  readonly windUp?: number;
  /** Present on a wave's charged swing (`src/sim/wave.ts`), from the press of the Special button to its end. */
  readonly wave?: WaveCharge;
}

/** What a swing that charges and sends a wave carries. */
export interface WaveCharge {
  /** The Special it is of, by name. */
  readonly name: string;
  /** Ticks the button has been held, up to those it takes to be armed (`waveArmTicks`), where it stays. */
  readonly ticks: number;
  /** Where its Player looks, the latest while it was held: the wave flies at what that meets. Absent for an AI's, which flies along its facing and pitch. */
  readonly sight?: Sight;
}

/** A Chain: attack held during Recovery (see AttackAction.chain). */
export interface AttackChain {
  readonly direction: Direction;
  readonly tick: number;
  /** The hand the Chained Attack will swing with, as `AttackAction.offHand`. */
  readonly offHand?: true;
}

/** Holding a Block in one Direction for as long as block is held. Stops matching Attacks by rule (ADR 0002). */
export interface BlockAction {
  readonly kind: 'Block';
  readonly direction: Direction;
  /** Ticks since the Block was raised; until `block.correctionWindow` (Tuning Data) runs out, the Intent's Direction can still change it. */
  readonly age: number;
}

/**
 * Why a Fighter Staggers: it was hit, its Attack was Blocked (the attacker recoils), its Attack was Chambered, it Landed hard from a fall, or its
 * Weapon was wrenched from its hand (a Bind).
 */
export type StaggerCause = 'Hit' | 'Blocked' | 'Chambered' | 'Landed' | 'Disarmed';

/** A short forced Action in which the Fighter cannot act; it lasts as long as the Stagger Motion. */
export interface StaggerAction {
  readonly kind: 'Stagger';
  readonly cause: StaggerCause;
  /**
   * A blade Hit only: the side the blow came from, from the Fighter's own view (the attacker's Direction mirrored for
   * Left and Right, as a Block names it), which picks its hit reaction.
   */
  readonly from?: Direction;
  /**
   * A blade Hit only: how many times as fast the Attack that landed played (`AttackAction.pace`). The Stagger ends that much sooner, so a Flurry's victim
   * may answer its next swing. Absent for a Hit at the Weapon's own pace.
   */
  readonly pace?: number;
}

/**
 * A Kick: the right leg winds up, snaps forward in Release (the only phase in which it can land) and recovers, driven by the Kick Motion's
 * `windUpEnd` / `releaseEnd` markers like an Attack. Committed: no moving, Blocking, Attacking or cancelling, but the Fighter can turn.
 */
export interface KickAction {
  readonly kind: 'Kick';
  readonly phase: AttackPhase;
  /** True once this Kick's leg sweep has connected; a Kick lands at most once. */
  readonly landed: boolean;
  /**
   * What is left (Ticks, not whole) of the extra Recovery (`kick.whiffRecovery`) of a Kick that landed nothing, once it is in Recovery; absent until
   * then. It is spread over the Recovery, which plays slower: the playhead's Ticks left and these are always the whole Ticks still to go.
   */
  readonly whiff?: number;
  /** Present (true) on a Stomp: a Kick started at an enemy lying in a Knockdown, the foot brought down on it (the `Stomp` Motion). */
  readonly stomp?: true;
  /** Present (true) on a giant's, always the Stomp others have for a Special (`src/sim/groundStomp.ts`), at whoever is nearest, standing or lying: it shakes the ground where it lands. */
  readonly giant?: true;
}

/** One of a Fighter's hands. */
export type Hand = 'left' | 'right';

/**
 * A Punch: a bare fist, thrown by a Fighter with no Weapon in hand (a Sheathed one). Its phases are its Motion's, like an Attack's, and its
 * Wind-up holds while attack is held; only in Release can it land. No Block or Chamber stops it (ADR 0036).
 */
export interface PunchAction {
  readonly kind: 'Punch';
  /** The fist it is thrown with; the left plays the Motion's mirror image. */
  readonly hand: Hand;
  readonly phase: AttackPhase;
  /** True once the fist has connected; a Punch lands at most once. */
  readonly landed: boolean;
}

/** What Punching does to a Sheathed Fighter's run (`advancePunchSlow`): eased down to the drawn speed, held there, then eased back up. */
export interface PunchSlow {
  /** Ticks' worth it is slowed, up to `punch.slowSeconds` (all the way to its drawn speed). */
  readonly slowed: number;
  /** Ticks without a Punch still to go (from `punch.restSeconds`) before it speeds up again. */
  readonly rest: number;
}

/** The phases of a Whirlwind, in order: the held coil, the Spin, the Recovery. */
export const WHIRLWIND_PHASES = ['Wind-up', 'Spin', 'Recovery'] as const;
export type WhirlwindPhase = (typeof WHIRLWIND_PHASES)[number];
/** The side a Whirlwind coils to (and spins toward). */
export type WhirlwindDirection = 'Left' | 'Right';

/**
 * A Whirlwind: the Fighter holds the Special button to coil (the Wind-up, armed after `whirlwind.armSeconds`), letting go armed Spins it
 * for `whirlwind.turns` turns and then Recovers; letting go earlier cancels. Committed: it ignores attack, block, kick, throw, sheathe and
 * Direction changes; the Wind-up walks slowly, the Spin cannot walk, and all three can turn.
 */
export interface WhirlwindAction {
  readonly kind: 'Whirlwind';
  readonly phase: WhirlwindPhase;
  /** Fixed when the hold starts. */
  readonly direction: WhirlwindDirection;
  /** Ticks since the phase began (the starting Tick of each phase is 0). */
  readonly ticks: number;
  /** Wind-up: held for `armTicks`. Stays true through Spin and Recovery. */
  readonly armed: boolean;
  /** Spin: `floor(ticks / turnTicks)`, 0..turns-1; 0 in the Wind-up, turns-1 kept in Recovery. */
  readonly turn: number;
  /**
   * The yaw (`facing`'s convention, in (-π, π]) the Spin drives along, set to the Fighter's facing on the Tick the Spin begins and steered
   * by `intent.face` apart from the spinning facing. Present in Spin and Recovery, absent in the Wind-up.
   */
  readonly heading?: number;
  /**
   * Whom this Whirlwind's blade has met (Hit, Blocked or pushed aside as an ally) in the turn `turn`, in the order met: a Fighter met once in a
   * turn is not met again until the next. Absent until the first contact (so a Whirlwind that meets nobody is as it was before contacts).
   */
  readonly met?: { readonly turn: number; readonly fighters: readonly number[] };
  /** The enemies its blade is passing over as they duck (`src/sim/duck.ts`). Absent when there are none. */
  readonly ducking?: readonly number[];
}

/**
 * A Throw: the off (left) hand takes a Throwing Knife by its point, draws it back behind the head and throws it, driven by the Throw Motion's
 * `windUpEnd` / `releaseEnd` markers like an Attack. Like an Attack's, its Wind-up holds at its held pose while throw is held (up to
 * `dagger.maxHoldTicks`). The dagger leaves the hand on the first Tick of Release. The Fighter can still walk, turn and crouch, but not Attack,
 * Block, Kick, Feint or cancel. A Throwable on a rope (a `tether`: the Grappling Hook) keeps it in its Release for as long as the rope is out (`src/sim/hook.ts`).
 */
export interface ThrowAction {
  readonly kind: 'Throw';
  readonly phase: AttackPhase;
  /** The Tick (`SimState.tick`) on which this Throw's Wind-up started (identifies one Throw). */
  readonly startTick: number;
  /** Ticks the Wind-up has been held at its held pose so far; absent until it is held. */
  readonly held?: number;
  /** The thrower's latest Intent `sight` during this Throw (a Player's), which it is thrown at; absent: along its facing and pitch. */
  readonly sight?: Sight;
  /** Present from the Release on while the hook it threw is out on its rope: in flight, or (`with`) fast in the Fighter it drags in. */
  readonly rope?: Rope;
}

/** The rope of a thrown hook (`src/sim/hook.ts`), and the Fighter on the end of it once it has caught one. */
export interface Rope {
  readonly with?: number;
}

/**
 * A cast (`src/sim/actions/cast.ts`): a Special that is a moment, a shock of the ground or a fan of cards, driven by its own Motion's `windUpEnd` / `releaseEnd`
 * markers. The moment is the first Tick of Recovery. Committed, but for walking slowly and turning.
 */
export interface CastAction {
  readonly kind: 'Cast';
  readonly phase: AttackPhase;
  /** The Special being cast, by name (Tuning Data `specials`). */
  readonly name: string;
  /** Of a cast with a dash: whom it has run through, in the order it did, each once. Absent until the first. */
  readonly struck?: readonly number[];
  /** Of a cast with shots: the wielder's latest Intent `sight` (a Player's) until the last of them leave, which they are thrown at; absent: along its facing and pitch. */
  readonly sight?: Sight;
}

/**
 * A Sheathe: the sword hand puts the Weapon away in its slot (the hip or the back, Weapon `sheathe.slot`), driven by the slot's Sheathe
 * Motion. The Weapon leaves the hand at the Motion's `swap` marker, and from that Tick on the Fighter is Sheathed (`FighterState.sheathed`).
 * Committed: the Fighter can walk (speeding up evenly from its drawn speed to its Sheathed speed, reached as it ends), turn and crouch, but not Jump, Kick, Throw, Attack, Block or cancel.
 */
export interface SheatheAction {
  readonly kind: 'Sheathe';
}

/** A Draw: the reverse of a Sheathe, by the slot's Draw Motion. The Weapon is back in the hand from its `swap` marker on. Committed like a Sheathe, but it walks at the drawn speed from its first Tick. */
export interface DrawAction {
  readonly kind: 'Draw';
}

/** The phases of a Knockdown, in order: the fall, lying, a Recovery Roll (only if it asks for one while lying), the Get-up. */
export type KnockdownPhase = 'Falling' | 'Down' | 'Roll' | 'Rising';

/** A side, from the Fighter's own view (its facing): of a Recovery Roll or a Cartwheel. */
export type RollSide = 'Left' | 'Right';

/** The way a Recovery Roll goes: to a side, or straight back over the shoulders (away from where the Fighter faces). */
export type RollWay = RollSide | 'Back';

/**
 * A Knockdown: the Fighter falls flat on its back, lies for `kick.knockdownTicks` (or until it asks for a Recovery Roll) and gets up. It can
 * guard only from halfway through the Get-up, and cannot turn, move, Attack, Kick or Jump, and it can be hit normally (ADR 0007).
 */
export interface KnockdownAction {
  readonly kind: 'Knockdown';
  readonly phase: KnockdownPhase;
  /** Ticks spent lying so far while Down (counting up to `kick.knockdownTicks`); 0 in the other phases. */
  readonly ticks: number;
  /** The Direction of the guard it is holding (it Blocks like a Block in that Direction), or null when it holds none. */
  readonly guard: Direction | null;
  /** In the Roll phase, the way it rolls; absent in every other phase. */
  readonly side?: RollWay;
  /** A Wall has slammed it in this Knockdown (`src/sim/wallSlam.ts`): none does again. Absent otherwise. */
  readonly slammed?: true;
}

/** In the air after a Jump, or after `fall.fallDelay` airborne. After a ledge or push it cannot Attack or Block until it lands; after a Jump it can. */
export interface FallAction {
  readonly kind: 'Fall';
}

/** The phases of a Backflip, in order: the flight, then the Landing's Recovery. */
export type BackflipPhase = 'Flip' | 'Recovery';

/**
 * A Backflip: Jump pressed with back held (Intent `backflip`), from Idle on the ground. The Fighter leaps straight backwards at
 * `fall.backflipBackSpeed` and up at `fall.backflipUpSpeed` (no boost, no air steering) and turns a full somersault back (the Backflip
 * Motion, played over the flight), then lands and Recovers for the BackflipLand Motion. Committed throughout: no walking, turning,
 * crouching, Jumping, Attacking, Blocking, Kicking, Throwing, Sheathing or Whirlwind. Hit in the flight it is knocked down, as anyone
 * in the air is (ADR 0012); hit in Recovery it Staggers as usual. It lands unhurt, as a Jump does.
 */
export interface BackflipAction {
  readonly kind: 'Backflip';
  readonly phase: BackflipPhase;
}

/** The phases of a Cartwheel, in order: the flight, then the Landing's Recovery. */
export type CartwheelPhase = 'Wheel' | 'Recovery';

/**
 * A Cartwheel: Jump pressed with left or right alone held (Intent `cartwheel`), from Idle on the ground (in an Attack's Wind-up the
 * Fighter flies and turns the same, but the Attack stays its Action: `Airborne.wheel`). The Fighter leaps straight to that
 * `side` of its facing at `fall.cartwheelSideSpeed` and up at `fall.cartwheelUpSpeed` (no boost, no air steering) and turns a whole
 * cartwheel (the CartwheelLeft or CartwheelRight Motion, played over the flight), then lands and Recovers for the CartwheelLand Motion.
 * Committed throughout, and hit, as a Backflip is: in the flight it is knocked down (ADR 0012), in Recovery it Staggers. It lands unhurt.
 */
export interface CartwheelAction {
  readonly kind: 'Cartwheel';
  readonly phase: CartwheelPhase;
  readonly side: RollSide;
}

/**
 * Two blades locked together by a Primed Blade or an early Chamber (`src/sim/bind.ts`): the `Wrench` sweeps its point round to tear the Weapon from the hand of
 * the `Caught`. Committed for both, each held facing the other; how far along it is, is its Motion's playhead.
 */
export interface BindAction {
  readonly kind: 'Bind';
  readonly role: 'Wrench' | 'Caught';
  /** The other Fighter's index. */
  readonly with: number;
  /** The Direction of the Block, or of the chamberer's Attack, that caught the blade: it sets which way the circle turns and the Weapon flies. */
  readonly direction: Direction;
  /** True when it is a dual Weapon's off sword that is bound, as `AttackAction.offHand`. */
  readonly offHand?: true;
  /** A Wrench's only: an early Chamber began it, not its Primed Blade, so it spends none. */
  readonly chamber?: true;
  /** A Wrench's only: the Weapon is torn away, and it follows through. */
  readonly torn?: true;
}

/** The phases of a hold's Holder: it reaches out as an Attack does (the Release catches), and with a victim caught it lifts it, carries it and throws it. A Recovery ends either. */
export const HOLD_PHASES = ['Wind-up', 'Release', 'Lift', 'Carry', 'Throw', 'Recovery'] as const;
export type HoldPhase = (typeof HOLD_PHASES)[number];

/**
 * The Fighter that grabs (`src/sim/hold.ts`). Committed, but for walking slowly and turning while it reaches out or carries. How far along a phase is, is its
 * Motion's playhead.
 */
export interface HolderAction {
  readonly kind: 'Hold';
  readonly role: 'Holder';
  /** The Special it is, by name (Tuning Data `specials`). */
  readonly name: string;
  readonly phase: HoldPhase;
  /** The Fighter it holds: present in Lift, Carry and Throw, and only then. */
  readonly with?: number;
  /** Ticks it has carried its victim; only in Carry. */
  readonly carried?: number;
  /** The enemies its reach is passing over as they duck (`src/sim/duck.ts`). Absent when there are none. */
  readonly ducking?: readonly number[];
}

/** The Fighter that is held: its Holder moves it, and nothing strikes it, until it is thrown or dropped. */
export interface HeldAction {
  readonly kind: 'Hold';
  readonly role: 'Held';
  readonly name: string;
  /** Its Holder, whose `with` is this Fighter. */
  readonly with: number;
}

export type HoldAction = HolderAction | HeldAction;

/**
 * What a Fighter is doing right now; exactly one at a time. A tagged union of
 * plain data: add a member here and a handler in `actions/index.ts`.
 */
export type Action = IdleAction | AttackAction | BlockAction | KickAction | PunchAction | WhirlwindAction | ThrowAction | CastAction | SheatheAction | DrawAction | KnockdownAction | StaggerAction | FallAction | BackflipAction | CartwheelAction | BindAction | HoldAction;
export type ActionKind = Action['kind'];

/** A Fighter off the ground (walked off a ledge, pushed off, or jumped): its velocity (m/s) and the top of its arc. */
export interface Airborne {
  readonly vx: number;
  readonly vz: number;
  /** Vertical speed, up positive. */
  readonly vy: number;
  /** The highest its feet have been since it left the ground: a Landing's drop is measured from here. */
  readonly peakY: number;
  /** Ticks since it left the ground. */
  readonly ticks: number;
  /** Whether it left the ground by jumping. */
  readonly jumped: boolean;
  /** Ticks of Jump boost left: while Jump stays held it is pushed up at `fall.jumpBoost`. Absent once let go or spent (it never comes back). */
  readonly boost?: number;
  /** The height it jumped from (a Jump only): the drop a Jump's Landing reports is measured from no higher than a plain Jump's top above it (a Jump lands without fall damage anyway). */
  readonly launchY?: number;
  /**
   * The side of the Cartwheel this flight is. It outlasts the Cartwheel Action, so a Fighter that Attacks out of one (or takes off in a Wind-up) flies on unsteered,
   * still turning (`MotionPlayback.wheel`). Absent for every other flight.
   */
  readonly wheel?: RollSide;
}

/** A push along the floor, decelerating to a stop: its current velocity (m/s) and the Ticks it has left (see `slide.ts`). */
export interface Slide {
  readonly vx: number;
  readonly vz: number;
  readonly ticks: number;
}

/** The Slow a dagger Hit leaves: walking and air steering run at `dagger.slowFactor` (or its own `factor`) for these many more Ticks (never stored as zero). */
export interface Slow {
  readonly ticks: number;
  /** The share of its speed the Fighter keeps, for a projectile with a Slow of its own (`ProjectileTuning.slow`). Absent for a Throwing Knife's, so it hashes as it always did. */
  readonly factor?: number;
}

/**
 * What an armoured Fighter's Poise has soaked (`src/sim/poise.ts`): `spent` points of its `poise` Mod, the last on Tick `tick` (all of them
 * once a Hit broke it, on that Hit's Tick). It is full again (as if absent) once `fighter.poise.resetSeconds` pass from `tick`.
 */
export interface PoiseSpent {
  readonly spent: number;
  readonly tick: number;
}

/**
 * A Fighter's Weapon struck from its hand (`src/sim/disarm.ts`, ADR 0038), both Twin Swords or a sword's shield with it: flying from where it
 * left the hand to where it lies, then lying there. Where it is on a Tick is `lostWeaponAt`'s to say.
 */
export interface LostWeapon {
  /** Where it left the hand. */
  readonly from: Vec3;
  /** Where on the ground it lies once it has flown. */
  readonly at: Vec3;
  /** The Tick (`SimState.tick`) it was struck away. */
  readonly tick: number;
  /** True when it was wrenched away in a Bind: it flies higher (`disarm.bind.arcHeight`). */
  readonly wrenched?: true;
}

/** A Player's Rage (`src/sim/rage.ts`): what it has earned toward its Special (`specialOf`). */
export interface RageState {
  /** From 0 to `rage.max`. */
  readonly points: number;
  /** Present while its Player holds the Special button, so one press is denied once. */
  readonly held?: true;
}

/** A Special a Fighter has switched on, or an effect it has running. */
export interface SpecialState {
  /** Its name in the Tuning Data (`specials`). */
  readonly name: string;
  /** An effect's only (`src/sim/effect.ts`): the last Tick (`SimState.tick`) it runs. Hit-stop does not stretch it. */
  readonly until?: number;
  /** An effect's only: the Weapon it came from, which it ends with. Absent for one of the bare hands' own (`specials.unarmed`). */
  readonly weapon?: string;
}

export interface FighterState {
  /** Position on the ground plane, centre of the Arena is the origin. */
  readonly position: Vec2;
  /** Height (m) of its feet: the Walk Surface it stands on, or where it is in the air. */
  readonly y: number;
  /** Present while it is off the ground; absent while it stands on a Walk Surface. */
  readonly air?: Airborne;
  /** Yaw in radians; 0 faces +z. */
  readonly facing: number;
  /** Where it looks: radians up (+) or down (-) from level. Leans the torso and hips (Intent `pitch`). */
  readonly pitch: number;
  /** How crouched it is, 0 (standing) to 1 (fully): lowers its hips and hands (and so its Hit Zones and blows) and slows its walk (Intent `crouch`). */
  readonly crouch: number;
  /** Its team (0 or 1), fixed for the Match. Teammates' blades Stagger but never wound each other. */
  readonly team: number;
  readonly hp: number;
  /** Its max HP: `fighter.maxHp`, or in a Gauntlet Run an enemy's scaled one (docs/plans/gauntlet.md). HP never rises above it. */
  readonly maxHp: number;
  /**
   * Its equipped Relics folded into one record (`foldMods`): every Hit, Throwing Knife, Kick, Block Impact, heal and its max HP read the
   * Fighter's own. Absent while they are `NO_MODS` (see `modsOf`), set only by `setMods`, at a Hall's start or on an equip.
   */
  readonly mods?: StoredMods;
  /**
   * What it holds (Weapons and Relics, equipped or carried): present only on a Player's Fighter in a Run (a Team 0 one the Lineup gave to a
   * human), absent on every other Fighter, which holds nothing, so a Duel's state hashes as it always did. Set when a Floor starts and
   * changed by the Intent's `equip`, `drop` and `use` while Exploring (`useInventory`, `useConsumables`); a Fighter that falls keeps it. Its wielded Weapon is
   * `weapon` (with none wielded, `weapon` is the last one it held), and `mods` is the fold of its equipped Relics.
   */
  readonly inventory?: Inventory;
  /**
   * The key bag of a Run's AI Fighter (docs/plans/keys.md): an AI ally, a taken-over Player or the Companion, which holds no `inventory` to put a Key
   * in, carries the Exit Key it fetched here (Common Key Items, `isKey`). Absent while it holds none, so every other state hashes as it always did.
   * A Fighter that falls drops it; the Key is spent at the lock.
   */
  readonly keyBag?: readonly Item[];
  /** The name of the Weapon it wields (Tuning Data `weapons`), chosen when the Match is created and kept across Duels. */
  readonly weapon: string;
  /**
   * The last Tick on which an Attack it begins is a Riposte (its Weapon's `riposte`), since its Block stopped a blade. Absent with none to make: gone once
   * that Tick is past or it begins an Attack.
   */
  readonly riposte?: number;
  /**
   * The hand a dual Weapon's (the Twin Swords') last Attack was swung by (`AttackAction.offHand`): after the sword hand's, its next Overhead
   * or Thrust takes the off hand, and after the off hand's the sword hand. Absent until it first Attacks (its first Overhead or Thrust is
   * the sword hand's), and for every other Weapon. A Punch sets it too, with any Weapon: the fist it was thrown with (`punchHand`).
   */
  readonly lastHand?: Hand;
  /** How tall and thick it is, fixed for the Match but for a Form's (`form`); absent for the standard body (Tuning Data `sizedTuning` scales everything it affects). */
  readonly size?: Size;
  /** Present while it has a Form (`src/sim/form.ts`: made a giant by a potion), and while it changes back. Absent otherwise, so every other state hashes as it always did. */
  readonly form?: FormState;
  /**
   * The potion of a Form (a Consumable's name) a promoted Soldier carries from its Troop (docs/plans/forms.md), until it drinks it. It holds no inventory: its
   * Intent's `use` drinks this, whatever slot it names. Absent on every other Fighter.
   */
  readonly potion?: string;
  readonly action: Action;
  /** The Motion animating the current Action and its playhead. */
  readonly motion: MotionPlayback;
  /**
   * The blade this Tick, solved from the Motion by IK. Last Tick's blade bounds the Blade Sweep. With a dual Weapon it is the sword that
   * swings: the off sword while the off hand Attacks or spins a Whirlwind (`swingsOffHand`), the sword hand's otherwise.
   */
  readonly blade: BladeTransform;
  /** A dual Weapon's other sword this Tick (the one not swinging), which a Block or Chamber meets as well. Absent for every other Weapon. */
  readonly offBlade?: BladeTransform;
  /** The kicking (right) leg this Tick, solved from the Skeleton. Last Tick's leg bounds the Kick's sweep, as last Tick's blade bounds the Blade Sweep. */
  readonly kickLeg: KickLeg;
  /**
   * The Throwable it carries (Tuning Data `throwables`, docs/plans/throwables.md): absent for the Throwing Knives, every Fighter's unless
   * it is given another, so a Fighter with daggers hashes as it always did. Fixed for the Match, or in a Run changed by an equip.
   */
  readonly throwable?: string;
  /**
   * Present on a Fighter whose Throwable slot is empty: it carries no Throwable at all, so it cannot Throw (`canThrow`) and a kill gives it none back.
   * Its `throwable` is then absent, and its `daggers` and `throwKills` wait, unseen, for the next one it equips (so emptying the slot is never a refill).
   * Absent on every other Fighter, so its state hashes as it always did.
   */
  readonly noThrowable?: true;
  /**
   * The Special its Weapon has in place of its kind's (docs/plans/specials.md, "A Weapon's own Special"): its wielded Item's (`Item.special`), or its
   * Troop's. Absent when it is its kind's, so a Fighter with an ordinary Weapon hashes as it always did. Read through `specialOf`.
   */
  readonly weaponSpecial?: string;
  /** Throwables (of its `throwable` kind) left to throw this Duel; refilled to the kind's `count` (plus its `daggers` Mod) when a Duel starts. */
  readonly daggers: number;
  /**
   * In a Delve, the kills made toward the next Throwable back (`delveKills` of its kind give one): absent at 0, so a state without one hashes
   * as it always did. A kill while the count is full adds nothing; a fresh Fighter (a new Floor, a revive) starts at 0; a swap keeps it.
   */
  readonly throwKills?: number;
  /**
   * Whether its Weapon is put away in its slot (Sheathed): it walks faster, Punches instead of Attacking, and cannot Block. It flips at a Sheathe's or Draw's
   * `swap` marker, so an interrupted one keeps whatever already happened. False when a Duel starts, and always true with no Weapon at all (`weaponless`: a
   * Player in a Run that unequipped or lost its Weapons, an unarmed Troop, or a Disarmed Fighter). The sheathed Weapon is render-only (ADR 0017).
   */
  readonly sheathed: boolean;
  /**
   * Present on a Fighter fielded with no Weapon at all (`disarmed`: a Soldier of an `unarmed` Delver Prefab): `weaponless`, so it is always
   * Sheathed, Punches and has nothing to Draw. Its `weapon` only names the Motions it plays. A Player that lost its Weapons has an `inventory`
   * that says so instead. Absent on every other Fighter, so its state hashes as it always did.
   */
  readonly noWeapon?: true;
  /**
   * Present on a Disarmed Fighter: its Weapon lies on the ground (or flies there), until it takes it up or it comes back. It is `weaponless`
   * and Sheathed meanwhile; its `weapon` stays its own. Absent otherwise, so a state without one hashes as it always did.
   */
  readonly lost?: LostWeapon;
  /**
   * Present while it has a Special switched on (`src/sim/special.ts`): a Primed Blade (`src/sim/primed.ts`), waiting for the next enemy blade it
   * Blocks (a Player's: meets), or an effect running (`src/sim/effect.ts`). Absent otherwise, so every other state hashes as it always did.
   */
  readonly special?: SpecialState;
  /** Present while a Fighter whose Special is a switch, or a cast or hold it has begun, holds the Special button, so one press switches or casts once. */
  readonly specialHeld?: true;
  /** The feet: each one's planted world position and any step in progress (the Gait, ADR 0003). */
  readonly gait: GaitState;
  /** Present while a Kick's push is carrying the Fighter along the floor (a Slide); absent otherwise, and while airborne. */
  readonly slide?: Slide;
  /**
   * Present while it is in a Knockdown and still being pushed (its Slide, or its flight) by the blow that knocked it down (a Kick's
   * Knockdown, a Heavy Blow, a Hit in the air, or a Chain Knockdown): the Fighter whose blow started the chain. Any other Fighter but
   * that one it runs into while pushed is knocked down too (a Chain Knockdown). Absent otherwise, so a state without one hashes as it always did.
   */
  readonly knockedBy?: number;
  /** Present beside `knockedBy` while the push goes back to a hold's throw: the thrown body in the air and as it skids on, and whomever it bowls over (their `ChainKnockdown` says `thrown`, and earns no Rage). */
  readonly bowled?: true;
  /** Present on a Fighter in a Knockdown caught by a hook, while it is dragged in (`src/sim/hook.ts`): the thrower, whose `rope` names it back. Absent otherwise. */
  readonly hookedBy?: number;
  /** Present on a Fighter thrown by a hold, or let go of by a hook over a drop, until it lands (`src/sim/hold.ts`): whose throw it is, and what the Landing costs it on top of the fall. Absent otherwise. */
  readonly thrown?: Thrown;
  /** Present while a dagger Hit's Slow lasts; absent once it has run out. A new dagger Hit restarts it at the same strength. */
  readonly slow?: Slow;
  /** Present from a Punch until the Fighter can run at full speed again; absent otherwise, so a state without one hashes as it always did. */
  readonly punchSlow?: PunchSlow;
  /**
   * Present on a shield-bearer whose Block ended lately: the Tick it ended on. No Attack starts until `shield.lowerSeconds` after it
   * (the shield is lowered first); stripped once that has passed, so a state without one hashes as it always did.
   */
  readonly shieldLoweredAt?: number;
  /** Present while a Blocked blow is still shaking the sword hand (Block Impact); absent once it has settled. */
  readonly blockImpact?: BlockImpact;
  /**
   * Present once an armoured Fighter (a `poise` Mod) has soaked a Hit without Staggering: what its Poise has spent and when. Absent while its
   * Poise is untouched or was broken, and on every Fighter without a `poise` Mod, so a state without armour hashes as it always did.
   */
  readonly poise?: PoiseSpent;
  /**
   * Its Rage (`src/sim/rage.ts`), present only on a Player's Fighter (`MatchConfig.metered`): its Special costs it. Absent on an AI's, whose Special
   * is free, and removed when an AI takes a Player's over.
   */
  readonly rage?: RageState;
  /**
   * Present while a Hit or Block it took part in (as attacker or defender) holds it frozen (Hit-stop): the Ticks it still stays
   * frozen. A frozen Fighter is not stepped at all (no Action, movement, Gait or pose), so it holds the pose of the blow. Absent otherwise.
   */
  readonly hitStop?: Slow;
  /** Present once the Fighter has fallen (its HP reached zero). It is no longer simulated, hits and is hit by nothing, and no longer blocks bodies: its state stays as it was on that Tick. */
  readonly death?: Death;
  /**
   * Present on an enemy slot a Gauntlet Floor leaves empty (Benched), set only when the Floor starts: 0 HP and no `death`, standing at its
   * slot's spawn, out of the Duel (`inDuel`): not stepped, hits and is hit by nothing, blocks no bodies, never a target, not counted by the Duel's end.
   */
  readonly benched?: true;
  /**
   * In a Battle, present on a Fighter Pool slot bound to a Soldier (docs/plans/big-battle.md, Stage 3): the Soldier it was promoted
   * from (its index in the Crowd) and the Tick of its Promotion. Absent on a Player's Fighter, on an unbound slot (which is Benched),
   * and in every Duel and Run, so their state hashes as it always did.
   */
  readonly soldier?: SoldierBinding;
}

/** The Form a Fighter has (`FighterState.form`). */
export interface FormState {
  /** Its name in Tuning Data's `forms`. */
  readonly name: string;
  /** The Tick it is over. */
  readonly until: number;
  /** The Size its Fighter was born with, which it goes back to; absent for the standard body. */
  readonly base?: Size;
  /** Its change of Size under way: the Size it began from (absent for the standard body), and the Tick before it did, moved on by every Tick it had to wait. */
  readonly from?: Size;
  readonly since: number;
  /** The Mods of a Fighter without an inventory to fold them from (a promoted Soldier) as they are without the Form; absent for none. */
  readonly mods?: StoredMods;
  /** Present once it is over: its Fighter goes by its rules no more, and is only changing back. */
  readonly over?: true;
}

/** A throw still in the air (`FighterState.thrown`). */
export interface Thrown {
  /** The Fighter that threw it. */
  readonly by: number;
  /** What the Landing costs it, whatever it falls. */
  readonly damage: number;
  /** The height its thrower stood at: the fall counts from there, not from over its head, so a throw on level ground costs no more than `damage`. */
  readonly from: number;
}

/** A Fighter Pool slot's Soldier (`FighterState.soldier`). */
export interface SoldierBinding {
  /** The Soldier's index in the Crowd. */
  readonly index: number;
  /** The Tick (`SimState.tick`) of its Promotion: the first Tick it was stepped as a full Fighter. */
  readonly since: number;
  /** What it holds in its Bubble (docs/plans/big-battle.md, Stage 4; `SoldierRole`). */
  readonly role: SoldierRole;
}

/**
 * A promoted Fighter's place in its Bubble: `Attack`, an enemy of the Bubble's Player holding one of its Attack Slots (it
 * fights the Player and their allies); `Ally`, an ally of the Player holding an ally slot (it fights the Bubble's enemies);
 * `Waiting`, an enemy holding no Attack Slot (it lost its slot to a promoted ally engaging it): it fights only promoted
 * allies, never a Player, and with none on it waits at the ring until it takes a free slot again or demotes (on a Delver Floor it stays
 * there, defending itself, while its Warband chases and the Pool has room); `Unaware`, on a Delver
 * Floor, an enemy of a Warband that has not spotted the party (`warbandUnaware`), or stands on its ground (`warbandStands`): it fights no one and keeps its place in its Warband's
 * Formation, until the Warband is alerted (it then waits, `Waiting`, for an Attack Slot) or it is hurt (which alerts its Warband).
 */
export type SoldierRole = 'Attack' | 'Ally' | 'Waiting' | 'Unaware';

/**
 * How a Fighter fell. The Simulation only records it; the Death Ragdoll is
 * drawn from it outside the Tick, so it never changes an outcome.
 */
export interface Death {
  /** The Duel Tick on which it fell. */
  readonly tick: number;
  /** What felled it: a Hit, fall damage or an Abyss (Fall), or landing in lava or water. */
  readonly cause: DeathCause;
  /** The Hit that felled it, or null if none is known. */
  readonly blow: DeathBlow | null;
}

export type DeathCause = 'Hit' | 'Fall' | 'Lava' | 'Water';

export interface DeathBlow {
  /** World-space contact point. */
  readonly point: Vec3;
  /** Blade Speed at contact, m/s. */
  readonly bladeSpeed: number;
  readonly direction: Direction;
  /** Where the attacker stood on that Tick (the blow drives the body away from it). */
  readonly from: Vec2;
  /**
   * How far along the ground the blow was still to carry the whole body as it fell (m, x and z): what was left of its Slide, or of its
   * knocked-down flight (a Kick, a Chain Knockdown, a Heavy Blow). Absent when it was not pushed, so a Death without one hashes as it always did.
   */
  readonly push?: Vec2;
  /**
   * The cut (Dismemberment): present only when the blow was an Overhead, Left or Right that landed with the Head of a
   * Weapon that `cuts`. The Simulation only records it; which parts it severs is drawn outside the Tick (ADR 0024).
   */
  readonly cut?: Cut;
}

/** The blade at the moment it struck, and which way it was going: where a killing blow cut through the body. */
export interface Cut {
  /** The blade (main hand to tip) at the contact, between last Tick's blade and this Tick's. */
  readonly hilt: Vec3;
  readonly tip: Vec3;
  /** Unit direction the contact point of the blade was moving. */
  readonly travel: Vec3;
}

/**
 * The give and bounce of a Blocked blow on the defender: the sword hand is
 * knocked back along the Attack and springs back, settling over
 * `block.impactDuration` (Tuning Data). Cosmetic in outcome (ADR 0002), but
 * part of the simulation, so the pose it moves is the pose the Hit Zones use.
 */
export interface BlockImpact {
  /** The Direction of the Block that stopped the blow (which way the hand is knocked). */
  readonly direction: Direction;
  /**
   * How hard the blow was: its Blade Speed over the attacker's Weapon's reference speed, clamped,
   * times the attacker's Weapon's `blockImpact.dealt` and the defender's `blockImpact.taken`.
   */
  readonly strength: number;
  /** Ticks since the blow. */
  readonly tick: number;
}

/** A thrown Throwable in flight (ADR 0008; any kind, docs/plans/throwables.md). Ordered in `SimState.daggers` by when it was thrown. */
export interface DaggerState {
  /** Its kind (Tuning Data `throwables`, or `projectiles` for what is never carried): absent for a Throwing Knife, so a dagger hashes as it always did. */
  readonly kind?: string;
  /** A charged hook's (`tether.chargeSeconds`): no Block stops it. Absent for all else. */
  readonly unblockable?: true;
  /** Which it is of several thrown at once (a cast's `shots`), 0 the leftmost. Absent for one thrown alone. */
  readonly shot?: number;
  /**
   * A piercing one's (the Fuma's): the Fighters it has already cut, each once, in the order it reached them. One of several with a `perVictim`: whom the
   * others of its throw have met, once for each that did. Absent until there is one.
   */
  readonly struck?: readonly number[];
  /** A piercing one's: the Soldiers in the Crowd it has already cut (`resolveSoldierHits`), each once, in the order it reached them. Absent until it cuts one. */
  readonly cut?: readonly number[];
  /** How many times it has bounced off a Wall or a Walk Surface (its kind's `bounces` at most). Absent until it bounces. */
  readonly bounced?: number;
  /** The Fighter that threw it (it passes through that Fighter). */
  readonly owner: number;
  /** The thrower's team (it passes through the thrower's teammates). */
  readonly team: number;
  /** The Tick (`SimState.tick`) it left the hand (the first Tick of its Throw's Release): a Block only stops it if it was raised on or after it (or `castAt`). */
  readonly thrownAt: number;
  /** Of a later round of a cast's `shots`: the Tick its first left the hand. A Block raised since stops every round. Absent for all else. */
  readonly castAt?: number;
  /** Where it is. */
  readonly position: Vec3;
  /** Its velocity (m/s), up positive. */
  readonly velocity: Vec3;
  /** Ticks it has flown. */
  readonly ticks: number;
  /** A wave's (one of a kind with an `arc`: `src/sim/wave.ts`), whose `position` is its middle. Absent for anything thrown. */
  readonly wave?: WaveState;
  /** The enemies one of a Special's (Tuning Data `projectiles`) is passing over as they duck (`src/sim/duck.ts`). Absent when there are none. */
  readonly ducking?: readonly number[];
}

/** A thrown one stuck where it landed, counting down to its explosion (`src/sim/lodged.ts`). Ordered in `SimState.lodged` by when it lodged. */
export interface LodgedState {
  /** What was thrown: as it flew, but where it is now. */
  readonly dagger: DaggerState;
  /** The Tick it lodged: it blows up its kind's `blast.fuse` Ticks later. */
  readonly since: number;
  /** Who carries it about. Absent in a Wall or the floor, and once its bearer is gone. */
  readonly on?: LodgedOn;
}

/** The body something is lodged in: a Fighter's, a Soldier's still in the Crowd (only `soldier`), or a Soldier's made a Fighter (both). */
export interface LodgedOn {
  readonly fighter?: number;
  /** The Soldier's index in the Crowd. */
  readonly soldier?: number;
  /** It sits in the shield of this Weapon, borne by `fighter`. */
  readonly shield?: string;
  /** The joint of `fighter` it goes along with. Absent (and no `shield`): its feet. */
  readonly joint?: JointName;
  /** Where it is: from the `joint`, in its bearer's frame (z ahead); on a `shield`, across, up and off its face; from the feet, in the world's. */
  readonly offset: Vec3;
}

/** What a wave in flight has beside its place and speed. */
export interface WaveState {
  /** The swing that sent it, which way it leans. */
  readonly swing: 'Left' | 'Right';
  /** The first and the last of its lines (`waveLines`, from its thrower's left) still flying, once a Wall or the ground has cut some off. Absent while it is whole. */
  readonly span?: readonly [number, number];
}

export interface MotionPlayback {
  /** A Motion name from Tuning Data. */
  readonly name: string;
  /**
   * Playhead in Ticks from the start of the Motion. It advances one per Tick
   * except while an Action holds it (e.g. a held Wind-up stays on its last pose).
   */
  readonly tick: number;
  /**
   * Present while this Motion is crossfading in from the pose the previous one
   * left (Motion Blend, `fighter.motionBlend`): `from` is that pose, `tick`
   * how far into the blend. Absent once the blend is over.
   */
  readonly blend?: MotionBlend;
  /**
   * Present while a Motion holds the Fighter's upper body (torso and hands) where it was,
   * whatever the Motion says: a blocked attacker's recoil freezes its pose from the moment it was blocked. Absent otherwise.
   */
  readonly hold?: UpperBody;
  /**
   * Present (0 to 1, above 0) while a Wall behind a knocked-down Fighter props its body up: how far the Motion is blended toward
   * its Wall variant (`<name>Wall`, sampled at the same playhead), from lying flat (absent) to sitting slumped against it (1).
   * Set each Tick by `propAgainstWall`. Absent otherwise, and ignored for a Motion with no Wall variant.
   */
  readonly wall?: number;
  /**
   * Present while a Cartwheel's turn carries on under another Motion (an Attack made mid-Cartwheel): the Cartwheel Motion and its
   * playhead, which the body's turn, hips and feet are taken from. The torso and hands stay this Motion's.
   */
  readonly wheel?: { readonly name: string; readonly tick: number };
}

/** A crossfade from a frozen pose into the current Motion. */
export interface MotionBlend {
  readonly from: PoseTargets;
  readonly tick: number;
  /** The blend's length in Ticks, when it is not the usual Motion Blend (a Chain blends across the rest of Recovery and the next Wind-up). */
  readonly ticks?: number;
  /**
   * 0..1: how much the pose it blends from had its hands carried by the Gait's steps (a Weapon's `walkCarry`, `carryShare`), so the carry
   * fades out with the blend instead of stopping at once. Absent: none (every Weapon without a `walkCarry`).
   */
  readonly carry?: number;
}

/** Whether the Duel is still being fought. `winner` is a team (0 or 1), or null for a draw (the last of both teams fell on the same Tick). */
export type DuelState =
  | { readonly status: 'Fighting' }
  | { readonly status: 'Over'; readonly winner: number | null; readonly tick: number };

/** A Delver Run's phase: Exploring the Floor, or Descending (the fade after the Stairs, until `nextDuelTick`). */
export type DelverPhase = 'Exploring' | 'Descending';

/** `SimState.delver`: a Delver Run's Floor and phase, mirrored from `MatchState.delver` for the Controllers, which see only SimState. */
export interface SimDelver {
  /** The Floor (1-based). */
  readonly floor: number;
  readonly phase: DelverPhase;
  /** The items lying on the Floor: the Run's `pickups`, the very same array (the pilot reads them here). */
  readonly pickups: readonly Pickup[];
  /** The Players an AI Takeover has taken (ascending), as the Run's `away`; absent while nobody has left. */
  readonly away?: readonly number[];
  /** The traitors' records (docs/plans/delver.md, Stage 8a): the Run's `traitors`, the very same array; absent with none. */
  readonly traitors?: readonly TraitorState[];
  /** The Companion (docs/plans/prisoner.md, Stage 3): the Run's `companion`, the very same object; absent while there is none. */
  readonly companion?: CompanionState;
  /** Whether a Boss or mirror Floor's Stairs were unlocked with the Exit Key (docs/plans/keys.md): the Run's `unlocked`; absent while shut, and on every other Floor. */
  readonly unlocked?: true;
  /** The Floor's Doors (docs/plans/doors.md): the Run's `doors`, the very same array; absent on a Floor with none. */
  readonly doors?: readonly DoorState[];
  /** The Floor's magic mirror (docs/plans/mirror.md): the Run's `mirror`, the very same object; absent while it is whole with nobody before it. */
  readonly mirror?: MirrorState;
}

/**
 * The complete Simulation state. Plain, JSON-like data only: everything that
 * influences the next Tick lives here so snapshot/restore and hashing are exact.
 */
export interface SimState {
  readonly tick: number;
  /** The Arena (a Tuning Data Arena name) the Duel is fought in. */
  readonly arena: string;
  readonly rng: RngState;
  readonly fighters: readonly FighterState[];
  /** Throwing Knives in flight, in the order they were thrown. */
  readonly daggers: readonly DaggerState[];
  /** What has stuck and will explode (`src/sim/lodged.ts`), in the order it did. Absent while there is none, so every other state hashes as it always did. */
  readonly lodged?: readonly LodgedState[];
  readonly duel: DuelState;
  /**
   * In a Delver Run, the Floor this Duel is fought on and its phase (mirroring `MatchState.delver`); absent otherwise, so every other
   * state hashes as it always did. While present, the Duel ends only when Team 0 is wiped out.
   */
  readonly delver?: SimDelver;
  /**
   * In a Battle (docs/plans/big-battle.md), its Soldiers: the Crowd, stepped by `stepMatch` after the Fighters (`stepCrowd`);
   * absent otherwise, so a Duel's state hashes as it always did. `step` carries it through unchanged.
   */
  readonly crowd?: CrowdState;
  /** What happened during the Tick that produced this state (for audio, effects, overlays, tests). */
  readonly events: readonly SimEvent[];
}
