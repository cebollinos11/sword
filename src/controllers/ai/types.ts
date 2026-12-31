/**
 * The rule-based AI's types: what it sees (`Sighting`, `Observation`), its plans and rolls, and its memory (`AiMemory`).
 * See `controllers/ai.ts` for how it plays.
 */
import type { Action, Direction, Vec2 } from '../../sim';
import type { AiDifficulty, Size } from '../../tuning';

/** What the AI saw of one Fighter on one Tick. */
export interface Sighting {
  readonly position: Vec2;
  /** Height of its feet. */
  readonly y: number;
  /** How it moved since the Tick before (m per Tick), and how its feet rose (m per Tick, up positive). */
  readonly velocity: Vec2;
  readonly rise: number;
  readonly action: Action;
  /** The playhead of its Motion (how far along its Wind-up is, as its pose shows). */
  readonly motionTick: number;
  readonly crouch: number;
  readonly airborne: boolean;
  readonly hp: number;
  readonly weapon: string;
  /** Its Size, when it is not the standard body. */
  readonly size?: Size;
  /** How much longer its Attack Wind-ups last (its `windUp` Mod, the Slow Quirk's), when it is not 1: anyone can see it wind up slowly. */
  readonly windUp?: number;
  readonly team: number;
  /** Out of the Duel (`inDuel`): fallen, or a Benched slot. */
  readonly fallen: boolean;
  /** Which way its body faces. */
  readonly facing: number;
  /** Where it looks (radians, up positive): its torso leans with it (`applyLook`). */
  readonly pitch: number;
  /** Its feet moved since the Tick before (walking, or being pushed). */
  readonly moving: boolean;
  /** The Tick its current Attack became visible (identifies one Attack), or null when not attacking. */
  readonly attackStart: number | null;
  /** The Tick it was first seen off the ground this time (identifies one Jump or fall), or null when on the ground. */
  readonly airStart: number | null;
  /** Its Weapon is in its slot (on its hip or back, for anyone to see). */
  readonly sheathed: boolean;
  /** It has no Weapon at all (`weaponless`): its hands and its slots are empty for anyone to see. Absent when it has one. */
  readonly noWeapon?: true;
  /** The Throwable it carries (anyone can see a Spear or a Fuma on it), when it is not the Throwing Knives. */
  readonly throwable?: string;
  /** The Special it has switched on (a Primed Blade, or an effect running), by name, as its glow shows anyone; `fading` in an effect's last second, which flickers. Absent without one. */
  readonly special?: { readonly name: string; readonly fading?: true };
}

/** An enemy throw the AI means to Block (`react`) or let be, rolled once per throw. */
export interface ThrowPlan {
  readonly thrower: number;
  /** The enemy Throw's `startTick` (identifies one Throw; its dagger's `thrownAt` is on or after it). */
  readonly startTick: number;
  readonly react: boolean;
  /**
   * Against a Throwable it cannot Block (`shieldOnly`, without a shield of its own): the side it sidesteps to, across the line from the
   * thrower (1 its right as it faces the thrower, -1 its left). Absent when it Blocks.
   */
  readonly side?: 1 | -1;
  /** The side it would rather Cartwheel to, off the Throwable's path (`cartwheelRate`; as `side`). Absent when it does not, or once it has, or has let the moment go. */
  readonly wheel?: 1 | -1;
}

/** What the AI saw of every Fighter on one Tick (its own Fighter included, unused). */
export interface Observation {
  readonly tick: number;
  readonly fighters: readonly Sighting[];
}

/**
 * The ways a Defence plan meets an Attack (`DefencePlan.kind`). The one list: the resync validator (`src/net/messages.ts`)
 * reads it too, so a new kind cannot be left out there.
 */
export const DEFENCE_KINDS = ['Block', 'Duck', 'Chamber', 'Outpace', 'Back', 'None', 'Soak'] as const;

export type DefenceKind = (typeof DEFENCE_KINDS)[number];

/**
 * How it means to meet one enemy Attack (rolled once, so a mistake sticks): Block it in `direction`, Crouch
 * under it (Duck), attack into it on Tick `pressAt` (Chamber), swing on with its own faster Attack (Outpace), step
 * out of a spin's reach (Back), or not at all (None: its `defendRate` missed, so it carries on with its own plan; Soak: its armour's Poise
 * would outlast the Hit, so it swings back into it, re-planned once the Poise no longer would).
 */
export interface DefencePlan {
  readonly attacker: number;
  readonly attackStart: number;
  readonly kind: DefenceKind;
  readonly direction: Direction;
  readonly pressAt: number;
  /** It rolled to read the attacker's look (`lowSwingRead`): a Duck switches to a Block while the look is low. */
  readonly reads?: boolean;
  /** Whether it breaks this Wind-up's hold (`holdBreak`, rolled once it is held long enough), and the Tick it began to. */
  readonly holdBreak?: { readonly go: boolean; readonly at: number };
  /** A late Block (`humanMistakes`): it raises it no sooner than this Tick. */
  readonly raiseAt?: number;
  /**
   * Whether it read this Attack's Spin-up as a Heavy Blow coming (`spinRespect`, rolled once the charge it sees reaches
   * `ai.spinThreat` of full; absent before then). Read, its plan is to hit first (Outpace), Chamber, or step out of reach (Back).
   */
  readonly spinRead?: boolean;
}

/** An Attack the AI means to Feint: hold the Wind-up in `from`, then switch to `into` on Duel Tick `at`. */
export interface FeintPlan {
  readonly from: Direction;
  readonly into: Direction;
  readonly at: number;
}

/** How it means to play out its own current Attack. */
export interface AttackPlan {
  /** The Direction of the Attack this plan is for. */
  readonly direction: Direction;
  /** It may hold the Wind-up while it closes in (swinging into the Attack) until this Tick. */
  readonly holdUntil: number;
  /** A jumping Attack timed to its fall: it holds the Wind-up until this Tick, in reach or not (absent: none). */
  readonly releaseAt?: number;
  /** Whether it has rolled to Feint away from a Block raised against this Attack. */
  readonly reFeintRolled: boolean;
  /** Whether it has rolled to Chain, and the Direction it Chains into (null: no Chain). */
  readonly chainRolled: boolean;
  readonly chain: Direction | null;
  /** It held attack for the Chain last Tick: the next Attack starts on the Idle Tick. */
  readonly chainHeld: boolean;
  /** A jumping Attack: it keeps Jump held while in the air before this Tick (-1: not one). */
  readonly holdJumpUntil: number;
  /** It rolled to check for a whiff (`whiffCheck`): it does not Release at a target seen backing out of reach. */
  readonly whiff: boolean;
  /** It rolled to play this Attack as one of a team (`teamwork`): it holds the Wind-up while an ally is in its swing line (`keepClear`), and takes its turn without a Chain. */
  readonly team: boolean;
  /** A double threat (`rhythm`): it Chains this Attack whatever its `chainRate`. */
  readonly double?: boolean;
  /**
   * With a Spin-up (`spinHold`): the charge (Ticks) it spins this Attack up to while it has room, and the Tick it stops
   * waiting for a target to come into the ball's reach (`spinOn`). Absent: it swings the Attack like any other.
   */
  readonly spin?: number;
  readonly spinUntil?: number;
  /** Pressed from its own shield Block or while lowering it (`shield.lowerSeconds`): it holds attack until the Attack starts (`pendingSwing`). */
  readonly lowering?: true;
  /** It charges its wave with this swing (`ai/wave.ts`), to send it this high: for a low one it crouches through the Wind-up. */
  readonly wave?: 'high' | 'low';
  /** A leg sweep (`legSweepRate`): it swings this Left or Right at its target's legs (`aim`). */
  readonly sweep?: true;
  /** A Rear Stab pressed from its shield Block (`ai/rear.ts`): it holds back with the attack while the shield comes down. */
  readonly rear?: true;
}

/** Its tactics (`Tactic.mode`); the resync validator reads the list too. */
export const MODES = ['Neutral', 'Pressure', 'Disengage'] as const;

export type Mode = (typeof MODES)[number];

/** Its current tactic, until Duel Tick `until`. */
export interface Tactic {
  readonly mode: Mode;
  readonly until: number;
  /** A Disengage taken to throw from out of reach (`kite`): it ends once it has no daggers left. */
  readonly kite?: true;
}

/** Which way it circles (+1 or -1, around its opponent), until Duel Tick `until`. */
export interface Strafe {
  readonly sign: number;
  readonly until: number;
  /** It rolled to take a flank slot (`teamwork`) rather than circle: it steers to its slot around a target allies share, and clear of allies close by. */
  readonly flank: boolean;
  /** Idle life (`idleLife`, rolled with the side): how much (m) further out than its spacing it hovers, whether it stops circling, and the Tick a short pause ends (-1: none). */
  readonly spacing: number;
  readonly still: boolean;
  readonly pause: number;
  /** It rolled to hop to reposition (`jumpStep`): the next hop it finds a reason and a safe way for, it takes (once). */
  readonly hop: boolean;
  /**
   * Whether it keeps every enemy near it in front of it (`keepInView`): it steps out of a pincer (`pincerOf`, `unpinch`). Rolled the
   * first time it is in one while circling this side (null until then), so a lone enemy costs no roll.
   */
  readonly view: boolean | null;
}

/**
 * When its next Attack from its spacing comes (`rhythm`, rolled once per such Attack; not `timed`, the old coin flip every Tick):
 * once the pace it has spent (`done`: each Tick from its spacing, what the coin flip would have pressed at) reaches `need`;
 * as a double threat (`double`: it Chains it); and whether, out of reach when it comes, it swings at air anyway (`wild`, the mistake).
 */
export interface Beat {
  readonly timed: boolean;
  readonly need: number;
  readonly done: number;
  readonly double: boolean;
  readonly wild: boolean;
}

/** The newest enemy Attack it rolled a jitter for (`reactionJitter`; its `attackStart`), and the Tick it notices it on: until then it acts on the Tick before it saw it. */
export interface Jitter {
  readonly from: number;
  readonly until: number;
  readonly at: number;
}

/** Whether it goes for the opening it last saw (`fighter`'s, seen up to Tick `seen`). */
export interface OpeningRoll {
  readonly fighter: number;
  readonly seen: number;
  readonly go: boolean;
  /** It rolled to punish it only if its Wind-up Releases in time (`punishFits`). */
  readonly fits: boolean;
}

/** The way to its target on another Walk Surface: Links (`findPath`, null if there is none) planned on Tick `at` from surface `from` to `to`. */
export interface Route {
  readonly from: number;
  readonly to: number;
  readonly at: number;
  readonly links: readonly number[] | null;
}

/** The stages of a jump it carries out (`JumpRun.stage`); the resync validator reads the list too. */
export const JUMP_STAGES = ['LineUp', 'RunIn', 'Fly'] as const;

/**
 * A jump Link of its route it is carrying out (`link`, its id): walking to the run-up point behind the takeoff
 * (LineUp), running in along the heading (RunIn), or in the air since it pressed Jump on Tick `flew` (Fly). Not airborne by
 * Tick `deadline`, it gives up on it.
 */
export interface JumpRun {
  readonly link: number;
  readonly stage: (typeof JUMP_STAGES)[number];
  readonly deadline: number;
  readonly flew: number;
  /** Taken to get away from its enemy (`escapeLink`), not as part of a route: it carries it out whatever its route says. */
  readonly escape: boolean;
}

/** Whether it meets the Landing of `fighter`'s time in the air that began on Tick `airStart` (rolled once, at `landingPunish`). */
export interface LandingRoll {
  readonly fighter: number;
  readonly airStart: number;
  readonly go: boolean;
}

/** A jump Link it gave up on, on Tick `at`: left out of its routes for JUMP_RETRY Ticks, so it does not try it again straight away. */
export interface FailedJump {
  readonly link: number;
  readonly at: number;
}

/** The AI Controller's memory (what it has seen and its plans), saved and loaded by the Editor sandbox and the Rollback session. */
export interface AiMemory {
  readonly seen: readonly Observation[];
  readonly lastTick: number;
  readonly defencePlan: DefencePlan | null;
  readonly feintPlan: FeintPlan | null;
  readonly attackPlan: AttackPlan | null;
  readonly throwPlan: ThrowPlan | null;
  /** The error (radians) it rolled for its current throw's aim. */
  readonly aimError: number;
  readonly route: Route | null;
  readonly jumpRun: JumpRun | null;
  readonly failedJumps: readonly FailedJump[];
  readonly landing: LandingRoll | null;
  readonly tactic: Tactic;
  readonly strafe: Strafe;
  readonly opening: OpeningRoll | null;
  /** Its own HP last Tick (-1 before its first), to notice being hit. */
  readonly lastHp: number;
  readonly focus: Focus | null;
  /** Whether it plays its next Attack as one of a team (`teamwork`, rolled once per Attack once allies come into it), or null before the roll. */
  readonly turn: boolean | null;
  /** Holding its Wind-up for an ally in its swing line, it Feints into a Block on this Tick (-1: not holding for one). */
  readonly lineHold: number;
  /** When its next Attack from its spacing comes (`rhythm`), or null before the roll. */
  readonly beat: Beat | null;
  /** The enemy Attack it is (or was last) late to notice (`reactionJitter`). */
  readonly jitter: Jitter | null;
  /** Lapses are likelier until this Tick (`humanMistakes`): just after its own Attack or being hit (-1: none). */
  readonly shaken: number;
  /** Whether it answers each enemy Whirlwind phase it sees (`whirlwindRead`), one entry per spinner, in Fighter order; absent while empty, so a memory that never met one is as it was. */
  readonly whirlReads?: readonly WhirlRead[];
  /** Whether it answers each enemy Special it sees in use (`specialRead`), one entry per Fighter using one, in Fighter order; absent while empty, so a memory that never met one is as it was. */
  readonly specialReads?: readonly SpecialRead[];
  /** Its rest from its own Special (`ai/special.ts`); absent while it uses none, so a memory without one is as it was. */
  readonly special?: SpecialPlan;
  /** Whether it answers the Kick it sees coming (`defendRate`, only below 1); absent while none, so a memory without one is as it was. */
  readonly kickRead?: KickRead;
  /** Whether it braces for the Kick coming at it (`kickBrace`); absent while none, so a memory without one is as it was. */
  readonly kickBrace?: KickBrace;
  /** Whether it Stomps the enemy it sees lying down (`stompRate`); absent while none, so a memory without one is as it was. */
  readonly stomp?: StompRoll;
  /** The Cartwheel Attack it is about (`cartwheelAttackRate`); absent while none, so a memory without one is as it was. */
  readonly wheelPlan?: WheelPlan;
}

/**
 * A Cartwheel Attack it means: it turns to `face`, its shoulder to its target, by Tick `until`, Cartwheels to `side` (1 its right, -1 its
 * left), and swings in `direction` in the flight. `releaseAt`, set as it takes off, is the Tick it lets the swing go.
 */
export interface WheelPlan {
  readonly side: 1 | -1;
  readonly face: number;
  readonly direction: Direction;
  readonly until: number;
  readonly releaseAt?: number;
  /** It rolled not to wait for its team's turns (`cartwheelSolo`). */
  readonly solo?: true;
}

/** The `defendRate` roll for the Kick of `kicker` it sees coming: `defend` is whether it answers it (stands still). */
export interface KickRead {
  readonly kicker: number;
  readonly defend: boolean;
}

/** The `kickBrace` roll for the Kick of `kicker` coming at it: `brace` is whether it stops moving for it. */
export interface KickBrace {
  readonly kicker: number;
  readonly brace: boolean;
}

/** The `stompRate` roll for one Knockdown of `fighter`, which lies until Tick `until`: `go` is whether it Stomps it. */
export interface StompRoll {
  readonly fighter: number;
  readonly until: number;
  readonly go: boolean;
}

/** The roll for one phase of one enemy Whirlwind: `since` (the Tick the phase began, as seen) identifies it; `read` is whether it answers. */
export interface WhirlRead {
  readonly fighter: number;
  readonly phase: 'Wind-up' | 'Spin';
  readonly since: number;
  readonly read: boolean;
}

/** The roll for one use of a Special (`name`) by one enemy: `read` is whether it answers it. */
export interface SpecialRead {
  readonly fighter: number;
  readonly name: string;
  readonly read: boolean;
}

/** Its rest from its own Special: it uses it no sooner than Tick `rest`. Having pressed for a cast or a hold, it keeps the button down until Tick `press`. */
export interface SpecialPlan {
  readonly rest: number;
  readonly press?: number;
  /** The Jump it is in to come down with a shock (`leapSlam`), absent on the ground: it flies along `heading`, Jump held until Tick `holdUntil`. */
  readonly leap?: { readonly heading: Vec2; readonly holdUntil: number };
}

/** The enemy it fights (`fighter`), kept whatever the others do until Tick `until` (-1: only while none is much nearer). */
export interface Focus {
  readonly fighter: number;
  readonly until: number;
  /** It rolled to spread out (`teamwork`, as it picked this enemy): it fights the enemy its allies leave free (`spreadPick`), not the nearest. */
  readonly spread: boolean;
  /** It rolled to gang up (`gangUp`, as it picked this enemy): it fights the enemy most of its allies fight (`gangPick`), not the nearest. */
  readonly gang?: true;
}

/** A difficulty preset with every optional part filled in. */
/** Its difficulty's settings, every optional one filled in, and how far it sees when a Quirk says (`AiQuirk.sight`; absent: `ai.sight`). */
export type Skill = Required<AiDifficulty> & { readonly sight?: number };

/** An ally (a teammate standing) as the AI sees it this Tick. */
export interface Ally {
  readonly o: Sighting;
  readonly i: number;
}

/** What it sees of its team around its target this Tick (`teamView`). */
export interface TeamView {
  readonly allies: readonly Ally[];
  /** The team on its target, itself included (each ally seen nearer it than any other enemy), by Fighter index, and its own place there. */
  readonly on: readonly number[];
  readonly rank: number;
  /** The bearing (radians, as a facing) from the target of its flank slot; null when it is alone on it. */
  readonly slot: number | null;
  /** An ally on its target is seen in Wind-up or Release. */
  readonly attacking: boolean;
  /** The target is seen facing an ally on it, not itself: its back is turned. */
  readonly exposed: boolean;
}

/** How its team lets it attack this Tick (`turnOf`): wait (another's turn, or an ally in its swing line), or swing at a turned back. */
export interface Turn {
  readonly wait: boolean;
  readonly line: boolean;
  readonly back: boolean;
}

/** An enemy as the AI sees it this Tick. */
/**
 * A pincer it is in (`keepInView`, `pincerOf`): its `target` and the other enemies near it, at least one of them seen wide of the line to
 * its target. Worked out each Tick, never carried between Ticks.
 */
export interface Pinch {
  readonly target: Sighting;
  readonly others: readonly Sighting[];
}

export interface Enemy {
  readonly o: Sighting;
  readonly i: number;
  readonly flat: number;
  readonly level: boolean;
  readonly dist: number;
  readonly near: boolean;
}

/** Where it walks to (`approach`): an enemy as seen, or a spot on the ground (`walkTo`). */
export type Waypoint = Pick<Sighting, 'position' | 'y' | 'airborne'>;
