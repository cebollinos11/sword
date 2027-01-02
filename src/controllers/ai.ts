/**
 * The rule-based AI Controller.
 *
 * Fairness rules (spec #7, story 25/26):
 *  - It only observes what a human could see of the other Fighters: position
 *    and how it is moving, height, crouch, HP bar, Weapon, team, whether they
 *    have fallen, and the visible Action and pose (the Wind-up pose reveals the
 *    Direction, and how far along it is). Never anyone's Intents.
 *  - It acts on the others only as seen `reactionTime` ago (its Reaction
 *    Time), or a little longer when it notices an Attack late (`reactionJitter`).
 *    Its own Fighter it knows up to date.
 *  - With several enemies it fights its focus: the nearest one (or with
 *    `teamwork` the one its allies leave free), kept until another is clearly
 *    nearer, or one that swings or Kicks at it, kept for a while (`chooseFocus`).
 *    It defends against whichever enemy Attack nearest to it can reach it (see `intent`).
 *  - It fights only on the same level (feet within LEVEL of each other's).
 *    To reach an enemy on another Walk Surface it follows the navmesh
 *    (`findPath`, `steer`), re-planning when either moves to another surface
 *    or every REPATH_TICKS; the route is part of its memory. It follows jump
 *    Links held no longer than its `jumpNav`, and shortcut ones (up onto a
 *    floor it could walk to the long way) at any hold (none without one): it lines up
 *    behind the takeoff, runs in, presses Jump there and holds it for the
 *    Link's hold (`takeJump`, `flying`; the run is in its memory too), giving
 *    up on a Link it cannot get airborne on in time. With no way to its enemy
 *    it goes only as near as it safely can. Fighting, it never steps off a
 *    ledge or onto Lava or Water (`safeMove`): it turns aside, or holds its
 *    ground. On a Delver Floor with Lava, whatever it walks (a step in, a route's corner, the waiting ring, or no walk at all while other
 *    bodies push it) it keeps EDGE_KEEP from the Lava and steps inboard when nearer (`edgeKeep`). It only Jumps where the Simulation's own arc, made a little
 *    off every way, lands safely (`jumpIsSafe`).
 *
 * How it fights (each part scaled by its difficulty preset, `AiDifficulty`):
 *  - Defence: against an Attack it Blocks in the Direction that meets it; or
 *    Crouches under a Left or Right (`duckRate`: a Crouch lets both pass over);
 *    or tries a Chamber, attacking into it timed off how far along its Wind-up
 *    was (`chamberRate`; its press off by up to `CHAMBER_SLOP` × `mistakeRate` Ticks); or, when its own Wind-up will land first, swings on
 *    (`preempt`; and, with `pressAhead`, always when it is clearly ahead). A wrong-Direction Block is the mistake (`mistakeRate`,
 *    rolled once per opponent Attack). An Attack Feint is a new Attack to plan for.
 *  - Footwork (`footwork`): it hovers just outside the longer of the two
 *    Weapons' reach (inside its own if its Weapon is the longer), circling its
 *    opponent, switching sides now and then or when the way is unsafe.
 *  - Tactics: Neutral (spacing and probing), Pressure (`pressure`: closing in,
 *    attacking and Chaining more, more likely when ahead on HP) and Disengage
 *    (`caution`: backing out of reach after being hit, or when low on HP;
 *    shuffling back out of a Blocked recoil, and stepping away in Recovery).
 *  - Attacking: from its spacing it steps in and swings into the Attack,
 *    holding the Wind-up while it closes; it keeps walking through the
 *    Release. It aims (pitch) at its opponent's chest, so it reaches one
 *    crouched or lying down. It picks a Direction around a raised Block,
 *    Overhead or Thrust against a Crouch, Thrust at long range; a mistake is
 *    a random one. It punishes openings (`punish`, rolled once per opening):
 *    Recovery, a Blocked or Chambered recoil, a hard Landing, a Knockdown,
 *    a whiffed Kick; with `punishFits` (rolled with it) only one its own
 *    Wind-up (Tempo included) Releases inside, as the seen playhead says how
 *    much is left of it (counted as seen: the opponent takes as long to see
 *    the punish coming), and otherwise it spaces out. It meets an opponent
 *    walking into its reach with an
 *    Attack already on the way (`preempt`), leaps in with a jumping Overhead (Left or Right too, at `leapSides`)
 *    from out of reach, or down off a ledge (`jumpAttackRate`; held for the
 *    shortest hold up to its `jumpNav` whose arc brings it within reach of where
 *    the opponent will be), now and then Cartwheels in past its side and swings in the flight
 *    (`cartwheelAttackRate`; Skilled and Expert, and a Showoff at every tier), Chains a second Attack while
 *    its opponent is still in reach (`chainRate`), Feints at `feintRate` (and
 *    Feints away from a Block it sees raised against its Wind-up), and now and
 *    then swings from out of range (the mistake). With `whiffCheck` (rolled
 *    once per Attack) it does not swing at a target it sees backing out of
 *    reach: about to Release, it holds the Wind-up while it may close in, or
 *    Feints into a Block.
 *  - Sweeping legs (`legSweepRate`): with a Weapon whose Hits knock down only from a side swing on the legs (the Quarterstaff,
 *    `heavyBlow.legSweep`), it picks a Left or Right that often, and looks down at the legs through its Wind-up and Release (`aim`).
 *  - Reading a low swing (`lowSwingRead`, rolled once per Attack it defends):
 *    a Left or Right from an attacker seen looking down (pitch below
 *    `ai.duckMaxPitch`; the torso leans with the look) hits a Crouch, so it
 *    Blocks it rather than Duck, re-checking every Tick of the Wind-up.
 *  - Breaking a held Wind-up (`holdBreak`, rolled once per Wind-up held
 *    HOLD_BREAK_TICKS past its held pose): it stops turtling, backs out of
 *    the attacker's reach with its Block kept, Kicks an attacker walking
 *    after it (a mover is knocked down), and from just outside baits the
 *    Release, stepping in under its Block and back, to punish the Recovery.
 *  - Jumps: an opponent seen in the air, it predicts the Landing from what it
 *    saw (`jumpArcFrom`, as moving, with no more boost: it cannot see Jump held),
 *    and at `landingPunish` (rolled once per Jump) stands just inside its reach
 *    of it and times an Overhead to Release as the opponent lands. Disengaging
 *    near a jump Link away from its opponent, onto another Walk Surface, it takes
 *    it (`jumpEscapeRate`), and holds its ground up there while it Disengages.
 *  - Kicks: it Kicks an opponent within `kickRange` who was last seen moving
 *    (a Kick knocks down anyone who gives movement input, ADR 0007), at
 *    `kickRate` per Tick, far more readily with a drop, Lava or Water behind
 *    them; `mistakeRate` makes it lose the chance, or Kick from just out of
 *    reach. One lying in a Knockdown it never Kicks so, but Stomps at
 *    `stompRate` (once per Knockdown, `ai/stomp.ts`), walking up to the body.
 *  - Rear Stabs: free to Attack with an enemy behind it, near enough and not guarding against a Thrust, it stabs back at
 *    it (`rearStabRate` per Tick, `ai/rear.ts`; only Skilled and Expert), never through a teammate.
 *  - Throws: an Idle AI with daggers left throws one (at `throwRate`; `mistakeRate` makes it lose the
 *    chance and spoils its aim) at an enemy on its level beyond its reach, within `throwRange`, in line of
 *    sight and last seen walking away (or, at `throwStanding`, not). Kiting (`kite`: rolled as it picks its tactic, with
 *    daggers left and the target within its reach + DISENGAGE_MARGIN), it Disengages and throws only from DISENGAGE_MARGIN / 2
 *    beyond the target's reach; out of daggers, the kite ends. It leads the target (its walk over the flight and Reaction Time) and
 *    offsets for its left hand (the dagger leaves the left hand, parallel to the facing).
 *  - Against a Throw Wind-up or Release aimed at it, it turns to the thrower and raises a Block, and keeps it
 *    raised while that dagger is still on its way. Its Reaction Time means it raises it after the Wind-up began,
 *    which is what a Block needs to stop a dagger (a Block held from before does not: it lets go and raises it
 *    again; with `humanMistakes`, a dagger or a hook only once it has seen it leave the hand, Reaction Time later). `mistakeRate` is the chance, rolled once per throw, that it fails to. At `cartwheelRate` (rolled once per throw, Skilled,
 *    Expert and any Showoff) it Cartwheels off its path as it leaves the hand instead, where there is safe, clear ground to its side.
 *  - Whirlwind (`whirlwindRate`, Skilled and Expert only; `whirlwindRead`, answering one). Using it: an Idle,
 *    grounded, drawn AI level with its focus and with the Whirlwind for its Special, begins the hold at `whirlwindRate` per Tick when two or
 *    more enemies stand within its reach + WHIRL_NEAR (or its focus does, down or Staggered, or, at `whirlwindAlone`, standing), no ally within its reach +
 *    WHIRL_ALLY of any point of its drive, and the whole drive toward its focus is safe ground (`pathIsSafe`: no drop, Lava, Water or Wall). It holds
 *    until armed and lets go (a Spin), always standing: never a Crouch or a Jump in its own Whirlwind. In the Spin it steers
 *    toward the enemies within SPIN_LOOK and away from allies (`spinSteer`), keeping a steer only if SPIN_AHEAD m of it is safe.
 *    A hold it began is committed, before any defence. Its Recovery is played as any.
 *    Answering one (`whirlwindRead`: the chance, rolled once per enemy hold and once per enemy Spin it sees, that it answers that
 *    phase; Skilled and Expert only, Beginner and the legacy tiers never), from what it saw Reaction Time ago, as an Idle or Blocking
 *    AI: seeing a hold, it hits before it arms when its own blow lands in time (`answerWhirlwind`), else backs out beyond the
 *    spinner's reach + WHIRL_CLEAR; seeing a Spin, it interrupts it with a Thrust or a thrown dagger when that lands before the
 *    blade can reach it, else Blocks the mirrored side facing the spinner once the blade is within WHIRL_BLOCK, else steps away.
 *    It never Jumps or Crouches against a Whirlwind.
 *  - Specials (docs/plans/specials.md, Stage 5): whichever it has, by one table of kinds and flags, never by name (`ai/specialTable.ts`).
 *    Using it (`ai/special.ts`: `specialRate` for an effect, a cast or a hold, `whirlwindRate` and `primeRate` for the other two; Skilled and Expert, and any
 *    Showoff): at the chance per Tick its rate makes of how right the moment is, once it has rested (`aiRestSeconds`, partly over as a Duel begins). Under an effect
 *    of its own it presses; without Recovery it swings on and on (`flurry`); invulnerable it answers no blow. With someone in its hold (`ai/hold.ts`) it looks
 *    for a hazard or the victim's friends to throw at, and carries it there.
 *    Answering one (`specialRead`, rolled once per use it sees, Reaction Time late; an effect it missed again each second, or as it feels it): off an effect until
 *    its last second (`standOff`), no Block for a blade none stops, no blow for one it would not hurt, cover from blows too quick to see (`takesCover`); a cast or a hold it hits first, Jumps, steps out of or Blocks (`ai/specialAnswer.ts`); a Holder with a friend up it
 *    goes for. One in a hold it never fights.
 *  - Against a Kick Wind-up or Release within `kickRange` it stands still (a
 *    Kick only knocks down a mover), and Blocks only if a blade threatens too.
 *    With `kickBrace` (rolled once per Kick) it does so in time, from anywhere in the Kick's reach (`bracesForKick`).
 *    A Kick in Recovery is an opening, like an Attack's.
 *  - Teamwork (`teamwork`), by what it sees of its allies as it sees everyone, Reaction Time ago (their place, how
 *    they move and their Action; never their plans), so the team shares no memory and every peer agrees:
 *    - Flank slots (rolled as it picks its circling side): the team on its target (each ally seen nearer it than
 *      any other enemy), ranked by Fighter index, takes slots around it (FLANKS: two at ±70°, three at 0° and ±115°, four at ±45° and ±135°
 *      of their mean bearing), and it circles to its own instead of at random; it steers clear of any ally within CROWD.
 *    - Turns (rolled once per Attack of its own): it starts no Attack from its spacing while an ally on its target is
 *      seen swinging, and otherwise only in its own turn window (TURN_TICKS, by rank), pressing as often there as the
 *      team would between them; it swings at once at a back turned on an ally, and punishes an opening as ever.
 *    - No friendly fire (the same roll): it never lets a Wind-up go with an ally in its swing line (`keepClear`:
 *      wide for a Left or Right, narrow for an Overhead or a Thrust), picks an Overhead or a Thrust with an ally beside
 *      its line, and tries no Chamber or Outpace with one near it.
 *    - Target spread (rolled as it picks an enemy): it fights the enemy its team leaves free (`spreadPick`), unless
 *      the one they share is low on HP (LOW_HP) or the last standing.
 *    - Ganging up (`gangUp`, rolled as it picks an enemy, before the spread): it takes the enemy most of its allies are
 *      seen facing (`gangPick`, of those within SPREAD_RANGE of its nearest), and follows the pack from then on; an enemy
 *      swinging at it no longer takes its focus (it still defends).
 *  - Feel (the human touches, each rolled as below; none changes what it sees, only when and how it acts on it):
 *    - Rhythm (`rhythm`, rolled once per Attack from its spacing): instead of a coin flip every Tick, it swings on a beat,
 *      the pace the coin flip would have pressed at summed up to a bell-shaped need (`Beat`), now and then after a pause,
 *      now and then as a double threat (step in, swing, Chain).
 *    - Reaction jitter (`reactionJitter`, rolled once per enemy Attack it sees coming): noticed 1 to half its Reaction Time
 *      late (at most JITTER_MAX), it acts on the Tick before it saw it until then (`sight`; it keeps that much more of what it saw).
 *      With `humanMistakes`, one from the edge of its sight (beyond `ai.focusSight`) is noticed at least as late as it is far round.
 *    - Human mistakes (`humanMistakes`, rolled once per Attack it defends): its mistake is a Block raised a few Ticks late,
 *      or one beside the right Direction, a little likelier just after its own Attack or being hit (`shaken`).
 *    - Idle life (`idleLife`, rolled with its circling side): a spacing of its own, no circling for a while, a short pause.
 *    - Jump steps (`jumpStep`, rolled with its circling side, one hop each): a tapped Jump out of a pincer, or round to its
 *      flank slot when the walk round is blocked (`hopStep`). A hop is no quicker than a walk and cannot Block, so never
 *      with an enemy Attack or Kick seen coming in reach (as seen Reaction Time ago, jitter or not), and only where
 *      `jumpIsSafe` says it lands safely, its arc out of every enemy's reach.
 *    - Keeping enemies in view (`keepInView`, rolled once per circling side, as it first sees one): an enemy near it seen wide of its focus, it
 *      steps out of the pincer, back and away from the two, until both are in front (`pincerOf`, `unpinch`): circling, under a Block,
 *      in a recoil, swinging in close and in its Recovery.
 *  - A shield (the Sword and Shield, `ai/shield.ts`): it keeps its shield raised while its focus stands in reach (`guardUp`),
 *    lowering it to swing (attack held through the lowering, `pendingSwing`); it counters as its shield stops a blow (`counterSwing`);
 *    its mistake is a shield raised too late, never a wrong Direction; it never Chambers or Ducks; it meets a Kick by lowering the
 *    shield and swinging. Against a shield in a Block it never Feints, Kicks it standing still more readily, spins a Flail all the
 *    way up, and with `shieldFlank` circles harder and swings at a shield turned away.
 *  - Sheathe and Draw: it never Sheathes. Its own Fighter Sheathed (after an AI
 *    Takeover), it Draws once an enemy on its level is
 *    near (it never Punches), and a Block it means raises once the Draw is done. An enemy it sees
 *    Sheathed, Sheathing or Drawing cannot Block (`defenceless`): rolled once at
 *    `punish`, it skips spacing and Feints and closes in to swing. A Punch it does
 *    not swing into it steps back from (`PUNCH_WATCH`), as no Block stops one.
 *  - With a Weapon that has a shaft behind its Head it keeps the distance the Head lands at through its own swing (`headKeep`, `ai/head.ts`); with
 *    the Quarterstaff it now and then sweeps legs where that suits (`legSweepRate`, `ai/sweep.ts`).
 *  - With no Weapon at all (`weaponless`: an unarmed Delver Troop, or a Player it took over that lost its Weapons), it fights with its
 *    fists, in close (`ai/unarmed.ts`).
 *  - Disarmed (`FighterState.lost`, docs/plans/disarm.md), it runs to its Weapon and takes it up (`ai/fetch.ts`), boxing or going round an enemy in
 *    its way; back in its slot by itself, it Draws it as any Sheathed one does. The share `disarmRate` of its own Chambers it presses early
 *    enough to Disarm (`chamberPress`).
 *  - In a Battle, as a promoted Soldier (`FighterState.soldier.role`): holding an Attack Slot it chases without giving
 *    up (never Disengages); Waiting (no Attack Slot) it fights only promoted allies, never a Player, and with none on it
 *    walks to its spot on the waiting ring (`waitAtRing`) and stands there facing the Player.
 *    On a Delver Floor, where it stays a Fighter while it waits, it sees the party there and defends itself, but starts no Attack or throw.
 *
 * A Style (Tuning Data `ai.styles`) scales its difficulty's chances (`skillOf`); the default Style changes nothing.
 *
 * With every optional parameter left out it walks straight in, attacks at
 * `ai.aggression` from `ai.attackRange`, backs off inside `ai.retreatRange`
 * and always punishes an opening: the plain AI the tests drive.
 *
 * Deterministic given the seeded generator in state: it holds no generator of
 * its own. Each Tick it draws from a generator derived from the Simulation's
 * `state.rng` (which the Simulation advances every Tick) and its Fighter index,
 * so scrubbing back or re-simulating the same state gives the same Intents
 * given the same memory (`save`/`load`). It only draws for the parts of its
 * repertoire its difficulty uses.
 *
 * Cost: what does not depend on which AI asks is worked out once per Tick for all the AIs of a Duel, not once each: the
 * Observation of every Fighter (`observation`), and how near each ally's nearest enemy is (`nearestOf`). Only shortcuts:
 * every AI decides exactly as it would working it all out alone, so its Intents and its memory are the same either way.
 */
import * as DMath from '../detMath';
import { pow } from '../math';
import { type Action, arenaOf, bubblePlayer, canThrow, createRng, drawnTakeOffShare, type FighterState, IDLE_INTENT, type Intent, jumpArc, jumpIsSafe, type JumpLink, navMesh, poiseLeft, rightOf, roundIn, type RollSide, type RollWay, rollWay, secondsToTicks, type SimState, TICK_SECONDS, type Vec2, weaponless } from '../sim';
import { arenaTuning } from '../sim/delver';
import { type AiDifficulty, type AiQuirk, type AiStyle, DEFAULT_STYLE, hasShield, isGiant, type TuningData } from '../tuning';
import type { Controller } from './controller';
import type { AiMemory, Ally, Enemy, Mode, Observation, Sighting, TeamView, Turn } from './ai/types';
import { DEFEND_LEVEL, HOVER_MARGIN, LEVEL, SWING_IN, THREAT_REACH, ZERO } from './ai/constants';
import { aiDifficulty, aiQuirk, aiStyle, controllerSkill } from './ai/skill';
import { type AiContext, chance, aimedAt, defenceless, inSight, isGiantStomp, isKickThreat, isPunchThreat, isThreat, guardOf, lungeReach, type Memory, random, swingReach, tickRng, unit, world } from './ai/context';
import { forget, landsInTime, NEUTRAL, NO_STRAFE, observe, sight } from './ai/sight';
import { bodyTurnsToLava, edgeKeep, lungeIsSafe, lungeKeep, pathIsSafe, retreat, safeMove, sidestep } from './ai/safety';
import { chooseFocus, narrowLine, teamView, turnOf } from './ai/team';
import { kites, shunLodged, throwAim, toss } from './ai/throwing';
import { aim, footwork, idleLife, keepClear, pincerOf, unpinch, waitAtRing } from './ai/footwork';
import { beatOf, chooseSwing, goesFor, kicks, playFeint, pressOn, startAttack } from './ai/attack';
import { approach, escapeLink, flying, holdForLanding, holdingJump, hopStep, jumpFirst, leapAttack, leapRange, meetLanding, newJumpRun, routesOnNavMesh, takeJump, walledOff } from './ai/jumping';
import { cartwheelAttack, cartwheelPull, cartwheelSwing, cartwheelTurn } from './ai/cartwheel';
import { answerWhirlwind, ownWhirlwind } from './ai/whirlwind';
import { beginSpecial, flurry, keepRest, leaping, ownCast, ownEffect, shrugsOff, switchOn, ownCharge } from './ai/special';
import { answerSpecial, answerStomp, shoves } from './ai/specialAnswer';
import { dodgeWave } from './ai/wave';
import { answerTo, committedFor, keepsBack, readSpecials, worthFighting } from './ai/specialSeen';
import { ownHold } from './ai/hold';
import { stabBack } from './ai/rear';
import { stompDowned } from './ai/stomp';
import { answersKick, bracesForKick, defend, dodgeThrow, kicksAt, swingsAt, takesCover } from './ai/defence';
import { FETCH_STOP, fetchWeapon } from './ai/fetch';
import { boxing, fleeWhirlwind, kickAt, pressFists, slip } from './ai/unarmed';
import { answerKickWithShield, counterSwing, guardUp, pendingSwing, shieldOf, swingsAtFlank } from './ai/shield';
export { DEFENCE_KINDS, type DefenceKind, MODES, JUMP_STAGES, type Skill } from './ai/types';
export { aiDifficulty, aiStyle, aiQuirk, quirkSkill, controllerSkill, skillOf } from './ai/skill';
export { stepIsSafe, pathIsSafe } from './ai/safety';

/** A shield-bearer answers a Kick from this far (m) beyond `ai.kickRange`: a Kick's leg reaches that far. */
const KICK_WATCH = 0.25;

/** It steps back from a Punch thrown from within this far (m). */
const PUNCH_WATCH = 1.6;

/** An AI with a Weapon fights with it: any Attack it presses while Sheathed (a plan of a Fighter it took over) is a Draw, never a Punch. */
const drawFirst = (self: FighterState, intent: Intent): Intent => (self.sheathed && intent.attack && !weaponless(self) ? { ...intent, attack: false, sheathe: true } : intent);

/** A jumping Attack at an enemy on its level is launched from at least this far (m) beyond its reach. */
const JUMP_FROM = 0.2;

/** Human mistakes (`humanMistakes`): lapses are likelier for this many Ticks after its own Attack or being hit (`shaken`). */
const LAPSE_TICKS = 45;

/** A late notice (`reactionJitter`, or an Attack in the edge of its sight) is at most this many Ticks (0.1 s): more, on a slow Reaction Time, and it Blocks almost nothing in time. */
const JITTER_MAX = 6;

/**
 * A visible opening: the opponent is committed (Recovery, of an Attack or a
 * Kick), recoiling from a Block or a Chamber (the defender's earned timing
 * advantage), held in a Bind (with another), crouched from a hard Landing, lying in a Knockdown, or with a hook out on its rope. A
 * Stagger from being hit is not one: after a Trade both Fighters Stagger
 * together, and punishing it would just make two AIs Trade again in lockstep.
 */
const isOpening = (a: Action): boolean =>
  a.kind === 'Bind' || (a.kind === 'Throw' && a.rope !== undefined) || (a.kind === 'Stagger' && a.cause !== 'Hit') || ((a.kind === 'Attack' || a.kind === 'Kick') && a.phase === 'Recovery') || (a.kind === 'Knockdown' && a.phase !== 'Rising');

/** Whether `o` stands open to it: `isOpening`, less what it has read of its Special (`noOpening`: a swing that has no Recovery; `spare`: no blow does anything); and, for one that reads Specials, after a cast or a missed hold, or with someone in its hold. */
const open = (ctx: AiContext, o: Sighting): boolean => {
  const answer = answerTo(ctx, o);
  if (answer?.spare || (answer?.noOpening && o.action.kind === 'Attack')) return false;
  return isOpening(o.action) || (ctx.skill.specialRead > 0 && committedFor(ctx, o) !== null);
};

/** The AI Controller: a Controller with memory that can also just walk somewhere (`walkTo`, for the Ally AI). */
export interface AiController extends Controller {
  save(): unknown;
  load(saved: unknown): void;
  /**
   * Instead of `intent`: walk to `to` (a spot on the ground) the way it closes on an enemy, along the navmesh and
   * through its jump Links, looking where it walks, and stand once within `stop` m of it across the ground, on its level. It steps
   * round a Fighter in its way, unless `shove`: then it walks on and the bodies push past each other.
   */
  walkTo(state: SimState, fighter: number, to: { readonly x: number; readonly y: number; readonly z: number }, stop: number, shove?: boolean): Intent;
  /**
   * Instead of `intent`: keep a place on its ground, `step` the walk to it (`unawareStep`'s), facing its focus: it meets what comes at it and throws its
   * Throwable, at an enemy above or below it too, but neither closes in nor steps off.
   */
  guard(state: SimState, fighter: number, step: { readonly x: number; readonly z: number; readonly face: number | null }): Intent;
}

/**
 * What `decide` works from on a Tick it has an enemy to fight: what it sees (`lookAround`), whom it fights and how it
 * stands to them (`orient`). Made fresh each Tick, never kept.
 */
interface Moment {
  readonly state: SimState;
  readonly fighter: number;
  readonly self: FighterState;
  readonly seen: Observation;
  /** The enemies it sees, nearest first. */
  readonly enemies: readonly Enemy[];
  /** Every teammate as seen (not only with `teamwork`): it never spins through one. */
  readonly mates: readonly Ally[];
  /** Besides its focus's, it defends against any enemy Attack from within this far (m): THREAT_REACH × `ai.attackRange`. */
  readonly threatReach: number;
  readonly focused: Enemy;
  /** What it sees of its team around its focus (`teamView`), with `teamwork` and allies standing; else null. */
  readonly team: TeamView | null;
  /** Standing, facing `o` and looking at it, seen `flat` m away. */
  readonly aimAt: (o: Sighting, flat: number) => Intent;
  /** Its focus as seen, its Fighter index, how far it is (flat) and whether it is on its level. */
  readonly target: Sighting;
  readonly targetIndex: number;
  readonly dist: number;
  readonly level: boolean;
  /** Standing, facing its focus; and the way (unit) to it and away from it. */
  readonly base: Intent;
  readonly toward: Vec2;
  readonly away: Vec2;
  /** Disarmed: its way to its Lost Weapon this Tick (`fetchWeapon`); null when it has none lost, or boxes instead. */
  readonly fetch: Intent | null;
}

/** How it may attack its focus this Tick from Idle (`fromIdle`): its reaches, its team's turn (`turnOf`), and how readily it presses. */
interface Odds {
  readonly myReach: number;
  /** How far it strikes from where it stands: `myReach`, or its lunge's (`WeaponTuning.lunge`) where that is safe and its target does not guard against it. */
  readonly strike: number;
  /** How far off it may start an Attack at all, stepping in through the Wind-up. */
  readonly startAt: number;
  readonly theirReach: number;
  readonly turn: Turn;
  readonly aggression: number;
}

/**
 * What it would do this Tick, before a Jump it is in the air on has its say (`flying`), in phases: what it sees
 * (`lookAround`), whom it fights and its tactic (`orient`), a Whirlwind of its own it is committed to, defence
 * (`defence`), what it is in the middle of (`inProgress`), and from Idle (`fromIdle`): getting to its target, attacking,
 * and footwork. Each phase is null when it leaves the Tick to the next.
 */
function decide(ctx: AiContext, state: SimState, fighter: number, posted = false): Intent {
  const seen = sight(ctx, state, fighter);
  if (!seen) return IDLE_INTENT;

  const self = state.fighters[fighter]!;
  // Disarmed, or its Weapon in hand (or back in its slot) again, this Tick: what it planned it planned to do as the other.
  const last = ctx.memory.seen[ctx.memory.seen.length - 2]?.fighters[fighter];
  if (last && (last.noWeapon === true) !== weaponless(self)) ctx.memory.defencePlan = ctx.memory.attackPlan = null;
  // A Battle's promoted Fighter: what it holds in its Bubble (a Waiting one fights promoted allies only, and a Player's Fighter an AI took over, never a Player).
  const role = state.crowd ? self.soldier?.role : undefined;
  // On a Delver Floor it stays a Fighter while it waits, before the party: it sees them all, and defends itself (below).
  const onRing = role === 'Waiting' && state.crowd?.warbands !== undefined;
  const { enemies, allies, mates } = lookAround(ctx, state, seen, fighter, onRing ? undefined : role);
  keepRest(ctx, state.tick, self);
  readSpecials(ctx, state, self, seen, enemies);
  // A hold of its own is committed: whom it holds is no enemy to it while it does, so before anything else.
  const holding = ownHold(ctx, state, self, enemies, mates);
  if (holding) {
    dropPlans(ctx);
    return holding;
  }
  if (enemies.length === 0) {
    if (self.lost) {
      dropPlans(ctx);
      return fetchWeapon(ctx, state, self, enemies, IDLE_INTENT) ?? IDLE_INTENT;
    }
    forget(ctx);
    ctx.memory.focus = null;
    return role === 'Waiting' ? waitAtRing(ctx, state, self) : IDLE_INTENT;
  }
  const around = orient(ctx, state, seen, fighter, role, enemies, allies, mates);
  const m: Moment = { ...around, fetch: posted ? null : fetchWeapon(ctx, state, self, enemies, around.base) };

  // A Whirlwind of its own is committed: hold it until armed, steer the Spin, nothing else (before any defence).
  const own = ownWhirlwind(ctx, state, self, m.focused, m.aimAt, enemies, mates);
  if (own) {
    ctx.memory.feintPlan = null;
    ctx.memory.defencePlan = null;
    ctx.memory.attackPlan = null;
    return own;
  }
  // So is the charge of a wave, until it lets go.
  const charge = ownCharge(ctx, m);
  if (charge) {
    ctx.memory.feintPlan = null;
    ctx.memory.defencePlan = null;
    return charge;
  }
  // So is a cast of its own, until its moment, or the last round of its shots.
  if (self.action.kind === 'Cast' && (self.action.phase !== 'Recovery' || roundIn(self, ctx.tuning) !== null)) {
    dropPlans(ctx);
    return ownCast(ctx, m);
  }
  // And a Jump it took to slam the ground out of: it begins the cast in the air.
  const slam = leaping(ctx, m);
  if (slam) {
    dropPlans(ctx);
    return slam;
  }
  // Posted with its Weapon back in its slot (it was Disarmed): it Draws it where it stands.
  if (posted && self.sheathed && self.action.kind === 'Idle' && !weaponless(self)) return { ...m.base, sheathe: true };
  if (posted) return recoveryRoll(ctx, m) ?? shieldSwing(ctx, m) ?? defence(ctx, m) ?? inProgress(ctx, { ...m, level: true }) ?? tossFrom(ctx, m, true) ?? m.base;
  // Waiting on a Floor: it meets what comes at it and finishes what it is doing, but starts nothing; else it keeps its spot on the ring, on guard.
  if (onRing) {
    const did = recoveryRoll(ctx, m) ?? shieldSwing(ctx, m) ?? defence(ctx, m) ?? inProgress(ctx, m);
    if (did) return did;
    // (Not its defence plan: what it means to do about a blow it rolls once.) A Jump in the air is carried through.
    ctx.memory.attackPlan = ctx.memory.throwPlan = ctx.memory.route = null;
    if (ctx.memory.jumpRun?.stage !== 'Fly') ctx.memory.jumpRun = null;
    return m.fetch ?? { ...m.base, move: waitAtRing(ctx, state, self).move };
  }
  // Swinging without Recovery it swings on, whatever comes; invulnerable, it lets it come.
  return switchOn(ctx, m, recoveryRoll(ctx, m) ?? flurry(ctx, m) ?? shieldSwing(ctx, m) ?? (shrugsOff(ctx, state, self) ? null : defence(ctx, m)) ?? inProgress(ctx, m) ?? fromIdle(ctx, m));
}

/**
 * With a shield: an Attack it pressed from its Block, held while it lowers the shield (`pendingSwing`; before any defence, or it would raise
 * the shield again at the blow it has just stopped, as it still sees it), or a counter as its shield stops a blow (`counterSwing`).
 */
function shieldSwing(ctx: AiContext, m: Moment): Intent | null {
  const { state, self, target, dist, base } = m;
  return pendingSwing(ctx, self, base) ?? counterSwing(ctx, self, dist, () => startAttack(ctx, state.tick, self, target, dist, base));
}

/**
 * The chance per Tick of lying that gives `perKnockdown` over a whole Knockdown's `ticks` lying (`kick.knockdownTicks`): 1 − (1 − p)^(1/ticks).
 * 0 and 1 stay 0 and 1, so neither draws.
 */
export const rollRateTick = (perKnockdown: number, ticks: number): number => (perKnockdown <= 0 ? 0 : perKnockdown >= 1 ? 1 : 1 - pow(1 - perKnockdown, 1 / Math.max(1, ticks)));

/** Below this share of a unit vector sideways from its facing, its focus is straight ahead or behind: either side rolls away. */
const ROLL_EITHER = 0.2;
/** How often it rolls back rather than to a side from a focus straight ahead. */
const ROLL_BACK = 0.5;

/**
 * Lying knocked down on the ground with its push over, not propped up against a Wall, bearing no shield (a shield-bearer cannot roll): at `rollRateTick` (so that `rollRate` is its chance over a
 * whole Knockdown's time lying), a Recovery Roll away from its focus (the side `away` leans
 * to from its facing; with its focus straight ahead, back at ROLL_BACK, else, as with it behind, either side at random), onto the other side if that one is not safe ground
 * for the whole roll, back if neither is (not with its focus behind), and not at all if none is. Null when it does not roll this Tick. Draws only when it could roll.
 */
function recoveryRoll(ctx: AiContext, m: Moment): Intent | null {
  const { state, self, away, base } = m;
  const a = self.action;
  if (a.kind !== 'Knockdown' || a.phase !== 'Down' || self.air || self.slide || (self.motion.wall ?? 0) > 0 || (hasShield(ctx.tuning, self.weapon) && !self.sheathed) || !chance(ctx, rollRateTick(ctx.skill.rollRate, ctx.tuning.kick.knockdownTicks))) return null;
  const right = rightOf(self.facing);
  const lean = away.x * right.x + away.z * right.z;
  const first: RollSide = Math.abs(lean) < ROLL_EITHER ? (random(ctx) < 0.5 ? 'Left' : 'Right') : lean > 0 ? 'Right' : 'Left';
  const sides: readonly RollWay[] = [first, first === 'Left' ? 'Right' : 'Left'];
  const behind = { x: -DMath.sin(self.facing), z: -DMath.cos(self.facing) };
  const ahead = away.x * behind.x + away.z * behind.z > 0;
  const ways: readonly RollWay[] = !ahead ? sides : Math.abs(lean) < ROLL_EITHER && random(ctx) < ROLL_BACK ? ['Back', ...sides] : [...sides, 'Back'];
  const { tuning, arena } = world(ctx, state);
  const { rollDistance, rollBackDistance } = tuning.kick;
  for (const way of ways) {
    const dir = way === 'Back' ? behind : way === 'Right' ? right : { x: -right.x, z: -right.z };
    if (pathIsSafe(arena, tuning, self.position, self.y, dir, way === 'Back' ? rollBackDistance : rollDistance)) return { ...base, roll: true, move: dir };
  }
  return null;
}

/** `intent` without its Recovery Roll if keeping off Lava (`edgeKeep`) turned it from a side to back, or from back to a side, off the way it `meant`: it chose that one for where its enemy is. */
const keepsRoll = (self: FighterState, meant: Intent, intent: Intent): Intent =>
  intent.roll && (rollWay(self, meant) === 'Back') !== (rollWay(self, intent) === 'Back') ? { ...intent, roll: false } : intent;

/**
 * The others as seen: the enemies (nearest in 3D first; a Battle's Waiting Fighter leaves the Players out, a Floor's does not), its allies
 * (only with `teamwork`: without it, it never looks at them) and every teammate standing.
 */
function lookAround(ctx: AiContext, state: SimState, seen: Observation, fighter: number, role: string | undefined): { enemies: Enemy[]; allies: Ally[]; mates: Ally[] } {
  const self = state.fighters[fighter]!;
  const enemies: Enemy[] = [];
  const allies: Ally[] = [];
  const mates: Ally[] = [];
  const teamwork = ctx.skill.teamwork > 0;
  for (let i = 0; i < seen.fighters.length; i++) {
    const o = seen.fighters[i]!;
    // One in a hold nothing strikes (`canBeStruck`): neither an enemy to fight, nor a mate to mind.
    if (i === fighter || o.fallen || (o.action.kind === 'Hold' && o.action.role === 'Held')) continue;
    if (o.team === self.team) {
      if (teamwork) allies.push({ o, i });
      mates.push({ o, i });
      continue;
    }
    if (role === 'Waiting' && bubblePlayer(state, i)) continue;
    const flat = DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    const up = o.y - self.y;
    enemies.push({ o, i, flat, level: Math.abs(up) < LEVEL, dist: DMath.hypot(flat, up), near: Math.abs(up) < DEFEND_LEVEL });
  }
  enemies.sort((a, b) => a.dist - b.dist || a.i - b.i);
  return { enemies, allies, mates };
}

/** Whom it fights (`chooseFocus`), its tactic and circling side (`think`), and what it sees of its team on that enemy (`teamView`). */
function orient(ctx: AiContext, state: SimState, seen: Observation, fighter: number, role: string | undefined, enemies: readonly Enemy[], allies: readonly Ally[], mates: readonly Ally[]): Omit<Moment, 'fetch'> {
  const self = state.fighters[fighter]!;
  const aimAt = (o: Sighting, flat: number): Intent => ({ ...IDLE_INTENT, face: DMath.atan2(o.position.x - self.position.x, o.position.z - self.position.z), pitch: aim(ctx, self, o, flat) });
  const threatReach = THREAT_REACH * ctx.tuning.ai.attackRange;
  const focused = chooseFocus(ctx, state, self, fighter, worthFighting(ctx, enemies), threatReach, allies);

  think(ctx, state.tick, self, focused.o, role === 'Attack');
  const team = allies.length > 0 ? teamView(seen, self, fighter, focused, enemies, allies) : null;
  if (team) ctx.view = { team, toward: unit({ x: focused.o.position.x - self.position.x, z: focused.o.position.z - self.position.z }), dist: focused.flat };

  const { o: target, i: targetIndex, flat: dist, level } = focused;
  const toward: Vec2 = dist > 0 ? { x: (target.position.x - self.position.x) / dist, z: (target.position.z - self.position.z) / dist } : ZERO;
  const away: Vec2 = { x: -toward.x, z: -toward.z };
  ctx.pinch = pincerOf(ctx, self, target, enemies, team);
  return { state, fighter, self, seen, enemies, mates, threatReach, focused, team, aimAt, target, targetIndex, dist, level, base: aimAt(target, dist), toward, away };
}

/** An enemy Attack, a thrown dagger, an enemy Whirlwind or a Kick coming at it: how it meets it, or null when none (or it lets it be). */
function defence(ctx: AiContext, m: Moment): Intent | null {
  const { state, self, enemies, mates, focused, team, aimAt, threatReach } = m;
  // A wave it reads, coming or about to (`ai/wave.ts`): out of its way, before the swing it came off or anyone's blade further off.
  const wave = dodgeWave(ctx, state, self, enemies, aimAt);
  if (wave) return wave;

  // One that swings faster than it can see: under its guard, before it plans for any one blow.
  const cover = takesCover(ctx, self, enemies, aimAt);
  if (cover) return cover;

  // One it does not see (behind it, beyond `ai.sight`) it does not defend: it is hit as a person would be. Nor one at its ally (`swingsAt`):
  // it keeps its own turn, unless the blade could sweep through it too.
  const threat = enemies.find(({ o, i, flat, near }) => near && isThreat(o.action) && o.attackStart !== null && (i === focused.i || flat <= threatReach) && inSight(ctx, self, o) && swingsAt(ctx, self, o, flat));
  if (threat && isThreat(threat.o.action) && threat.o.attackStart !== null) {
    const feint = ctx.memory.feintPlan;
    ctx.memory.feintPlan = null;
    const facing = aimAt(threat.o, threat.flat);
    const defended = weaponless(self) ? slip(ctx, m, threat, () => m.fetch ?? (self.action.kind === 'Punch' ? pressFists(ctx, m) : self.action.kind === 'Idle' && m.level ? fromIdleUnarmed(ctx, m) : facing), m.fetch && m.fetch.move) : defend(ctx, state, self, threat.i, threat.o, threat.flat, facing, team);
    if (defended) return defended;
    // Not defending it (`defendRate`): it keeps its None plan for this Attack, and its own plans.
    ctx.memory.feintPlan = feint;
  } else ctx.memory.defencePlan = null;

  // A Throwable coming: face the thrower and Block it (raised after the throw began, or it does not count), or sidestep one it cannot Block.
  const dodge = dodgeThrow(ctx, state, self, enemies, aimAt);
  if (dodge) {
    ctx.memory.feintPlan = null;
    return dodge;
  }

  // Something stuck near it, or in it with an ally near, about to go off: it walks clear, facing whom it fights.
  const clear = self.action.kind === 'Idle' && !self.air ? shunLodged(ctx, state, self, mates) : null;
  if (clear) {
    ctx.memory.feintPlan = null;
    return { ...aimAt(focused.o, focused.flat), move: safeMove(ctx, state, self, clear) };
  }

  // An enemy's cast or hold it reads: hit it first, or out of its way (`answerSpecial`).
  const special = answerSpecial(ctx, state, self, enemies, aimAt, team);
  if (special) return special;

  // An enemy Whirlwind (a hold or a Spin) it reads: hit it before it arms, interrupt the Spin, Block it, or step out of its way.
  const answer = weaponless(self) ? fleeWhirlwind(ctx, state, self, enemies) : answerWhirlwind(ctx, state, self, m.seen, enemies, mates, aimAt, team);
  if (answer) return answer;

  // A giant's foot coming down near it: out from under it, or over its shock.
  const stomp = answerStomp(ctx, state, self, enemies, aimAt, team);
  if (stomp) return stomp;

  // A Kick coming that it braces for (`kickBrace`): it stops moving in time, from anywhere in the Kick's reach.
  if (bracesForKick(ctx, state, self, enemies)) {
    ctx.memory.feintPlan = null;
    return aimAt(focused.o, focused.flat);
  }

  // A Kick coming: stand still (it only knocks down a mover), and do not start anything else.
  // With a shield, which any Kick knocks down, it watches a little further (KICK_WATCH), to start backing away sooner.
  const kickReach = ctx.tuning.ai.kickRange + (shieldOf(ctx, self) ? KICK_WATCH : 0);
  // A Kick at its ally (`kicksAt`) it does not freeze for.
  const kicker = enemies.find(({ o, flat, level }) => level && !isGiantStomp(o.action) && isKickThreat(o.action) && flat <= kickReach && inSight(ctx, self, o) && kicksAt(ctx, self, o));
  if (kicker && answersKick(ctx, kicker.i)) {
    if (shieldOf(ctx, self)) {
      // With a shield: standing still does not help (a Kick knocks it down anyway), so it lowers it and backs away from the kicker.
      const base = aimAt(kicker.o, kicker.flat);
      const back = (): Intent => {
        const dx = self.position.x - kicker.o.position.x;
        const dz = self.position.z - kicker.o.position.z;
        const len = DMath.hypot(dx, dz);
        const away = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: -DMath.sin(self.facing), z: -DMath.cos(self.facing) };
        return { ...base, move: retreat(ctx, state, self, away) };
      };
      const answer = answerKickWithShield(ctx, self, base, back);
      if (answer) ctx.memory.feintPlan = null;
      return answer;
    }
    ctx.memory.feintPlan = null;
    return aimAt(focused.o, focused.flat);
  }
  if (!kicker) ctx.memory.kickRead = null;
  return null;
}

/** A Feint it means, or what its own Action in progress asks of it; null when it is Idle. */
function inProgress(ctx: AiContext, m: Moment): Intent | null {
  const { state, self, target, dist, level, base, toward, away } = m;
  const feint = playFeint(ctx, state.tick, self.action, base);
  if (feint) return feint;

  switch (self.action.kind) {
    case 'Punch':
      return m.fetch ?? (self.action.phase === 'Recovery' && level && !keepsBack(ctx, target) ? beginSpecial(ctx, m) : null) ?? pressFists(ctx, m);
    case 'Attack':
      // Its Rear Stab is committed: it stands and lets it go.
      if (self.action.rear) return base;
      return cartwheelPull(ctx, state, self, target, base, m.mates) ?? pressOn(ctx, state, self, target, dist, toward, base, m.team);
    case 'Cartwheel':
      // One it means to Attack out of: the swing. One off a Throwable's path it flies out.
      return cartwheelSwing(ctx, state, self, target, dist, base) ?? base;
    case 'Fall':
      // In the air with nothing to swing: keep the line it leapt on.
      return { ...base, move: self.air ? unit({ x: self.air.vx, z: self.air.vz }) : ZERO };
    case 'Stagger':
      // Its Attack was Blocked: shuffle back out of reach through the recoil, if it is minded to (in a pincer, `keepInView`, out of it too).
      if (self.action.cause === 'Blocked' && (ctx.skill.caution > 0 || ctx.skill.footwork > 0)) return { ...base, move: unpinch(ctx, state, self, swingReach(ctx, target) + HOVER_MARGIN, 1) ?? safeMove(ctx, state, self, away) };
      return base;
    case 'Idle':
      return null;
    case 'Block':
      // Its shield guard (`guardUp`): played from Idle, which keeps it raised or lowers it to swing.
      return shieldOf(ctx, self) ? null : base;
    case 'Throw':
      // Its Throwable still in the hand: keep the aim on the target as it moves.
      return level ? { ...base, ...throwAim(ctx, self, target, dist) } : base;
    default:
      return base; // let go of a Block; finish what it is doing
  }
}

/** Its Throwable thrown at its focus from where it stands, when it does (`toss`). */
function tossFrom(ctx: AiContext, m: Moment, posted = false): Intent | null {
  const { state, self, target, dist, toward, base } = m;
  return toss(ctx, state, self, target, dist, toward, m.enemies, m.mates, posted) ? { ...base, ...throwAim(ctx, self, target, dist), throw: true } : null;
}

/** Idle: get to its target if it is elsewhere, else attack it (`attack`), else footwork around it. */
function fromIdle(ctx: AiContext, m: Moment): Intent {
  const { state, self, target, dist, base, toward, team } = m;
  if (m.fetch) return m.fetch;
  // An enemy at its back: it stabs back at it rather than turn round.
  const back = weaponless(self) || ctx.memory.jumpRun ? null : stabBack(ctx, self, m.enemies, m.mates, base);
  if (back) return back;
  const there = getThere(ctx, m);
  if (there) return there;

  const special = beginSpecial(ctx, m);
  if (special) return special;
  if (keepsBack(ctx, target) && !open(ctx, target)) return standOff(ctx, m);

  const stomp = stompDowned(ctx, state, self, target, m.targetIndex, m.seen.tick, m.enemies);
  if (stomp) {
    ctx.memory.attackPlan = null;
    return stomp;
  }
  if (weaponless(self)) return fromIdleUnarmed(ctx, m);

  // A Chain it held through Recovery: the next Attack starts now.
  const chained = ctx.memory.attackPlan;
  if (chained?.chain && chained.chainHeld) return startAttack(ctx, state.tick, self, target, dist, base, { direction: chained.chain });
  // An Attack pressed from its shield Block: held while it lowers the shield.
  const pending = pendingSwing(ctx, self, base);
  if (pending) return pending;
  ctx.memory.attackPlan = null;

  // A Cartwheel Attack it is turning for.
  const wheel = cartwheelTurn(ctx, state, self, target, base, m.mates, team);
  if (wheel) return wheel;

  const kick = kicks(ctx, state, self, target, dist, toward, m.mates, m.enemies);
  if (kick) return { ...base, kick: true };

  const thrown = tossFrom(ctx, m);
  if (thrown) return thrown;

  const odds = oddsOf(ctx, m);
  const acted = attack(ctx, m, odds) ?? reposition(ctx, m, odds) ?? fromSpacing(ctx, m, odds);
  if (acted) return acted;
  // Footwork; with a shield, its guard up as it goes (`guardUp`).
  const stand = { ...base, move: footwork(ctx, state, self, dist, toward, odds.strike, odds.theirReach, team, target) };
  return guardUp(ctx, self, target, dist, open(ctx, target) || defenceless(target), stand) ?? stand;
}

/** Off an enemy whose Special it has read and waits out (`keepsBack`): out of its reach, throwing at it, or, one no blow hurts, Kicking it at a hazard. */
function standOff(ctx: AiContext, m: Moment): Intent {
  const { state, self, target, dist, base, toward, team } = m;
  ctx.memory.attackPlan = null;
  const spare = answerTo(ctx, target)?.spare === true;
  if (spare && shoves(ctx, state, target, dist, toward)) return { ...base, kick: true };
  const thrown = spare ? null : tossFrom(ctx, m);
  if (thrown) return thrown;
  const move = footwork(ctx, state, self, dist, toward, swingReach(ctx, self), swingReach(ctx, target), team, target);
  return guardUp(ctx, self, target, dist, answerTo(ctx, target)?.noBlock === true, { ...base, move }) ?? { ...base, move };
}

/** Idle with no Weapon at all, its target on its level: a Kick, a throw, closing in from far off, or its fists (`boxing`). */
function fromIdleUnarmed(ctx: AiContext, m: Moment): Intent {
  const { state, self, target, dist, base, toward } = m;
  const kick = kickAt(ctx, m);
  if (kicks(ctx, state, self, target, kick.dist, kick.toward, m.mates, m.enemies)) return { ...base, kick: true };
  if (toss(ctx, state, self, target, dist, toward, m.enemies, m.mates)) return { ...base, ...throwAim(ctx, self, target, dist), throw: true };
  const { myReach, theirReach, turn } = oddsOf(ctx, m);
  if (dist > Math.max(myReach, theirReach) + SWING_IN + 1.5) return { ...base, ...approach(ctx, state, self, target) };
  return boxing(ctx, m, turn);
}

/** Its target elsewhere (in the air, on another level, behind a Wall, or a Jump on the way): meet its Landing, hold, leap down at it, or find the way there. */
function getThere(ctx: AiContext, m: Moment): Intent | null {
  const { state, self, target, targetIndex, dist, level, base, toward } = m;
  // An enemy in the air coming down on its level: meet the Landing.
  const fists = weaponless(self);
  const spare = answerTo(ctx, target)?.spare === true;
  const meet = fists || spare ? null : meetLanding(ctx, state, self, target, targetIndex, m.seen.tick, base);
  if (meet) return meet;

  // Disengaging from an enemy on another level (it got away up there, or the enemy did): hold its ground.
  if (!level && ctx.memory.tactic.mode === 'Disengage' && !ctx.memory.jumpRun && !target.airborne) return base;

  // An enemy on lower ground in reach of a jumping Attack: leap down at it.
  const below = target.y < self.y - LEVEL && (target.action.kind === 'Idle' || target.action.kind === 'Block');
  if (below && !fists && !spare && !ctx.memory.jumpRun && dist <= swingReach(ctx, self) + leapRange(ctx) && chance(ctx, ctx.skill.jumpAttackRate)) {
    const leap = leapAttack(ctx, state, self, target, dist, toward, base);
    if (leap) return leap;
  }

  if (!level || ctx.memory.jumpRun || jumpFirst(ctx, state, self, target) || walledOff(ctx, state, self, target)) {
    // Another level, a Wall between them, or a Jump on the way: find the way there, looking where it walks (and starting nothing on the way).
    const way = approach(ctx, state, self, target);
    const { move } = way;
    return { ...IDLE_INTENT, ...way, face: move.x === 0 && move.z === 0 ? base.face : DMath.atan2(move.x, move.z) };
  }
  return null;
}

/** Its reaches and its target's, its turn (`turnOf`, which may roll it), and how readily it presses: its aggression, by its tactic and its team's turns. */
function oddsOf(ctx: AiContext, m: Moment): Odds {
  const myReach = swingReach(ctx, m.self);
  const theirReach = swingReach(ctx, m.target);
  const lunge = lungeReach(ctx, m.self);
  const lunges = lunge !== null && guardOf(m.target.action) !== 'Thrust' && lungeIsSafe(ctx, m.state, m.self, m.toward);
  const strike = lunges ? lunge : myReach;
  const turn = turnOf(ctx, m.state.tick, m.self, m.team, m.toward, m.dist, strike);
  // Taking turns, it presses as often in its own window as the team would between them.
  const turns = ctx.memory.turn === true && m.team !== null ? m.team.on.length : 1;
  const aggression = ctx.skill.aggression * turns * (ctx.memory.tactic.mode === 'Pressure' ? 2.5 : ctx.memory.tactic.mode === 'Disengage' ? 0.2 : 1);
  return { myReach, strike, startAt: Math.max(myReach + SWING_IN, strike), theirReach, turn, aggression };
}

/**
 * An Attack it has a reason for: Drawing its Weapon, an enemy who cannot Block, an opening, a back turned on an ally; and
 * the plain AI's whole game (no `footwork`: walk in, attack in range, back off when crowded).
 */
function attack(ctx: AiContext, m: Moment, { myReach, strike, startAt, theirReach, turn, aggression }: Odds): Intent | null {
  const { state, self, target, targetIndex, dist, level, base, toward } = m;
  if (ctx.skill.aggression > 0 && level) {
    // Its own Weapon Sheathed (it took over a Sheathed Fighter): Draw it once the enemy is near. It never Punches (`drawFirst`).
    if (self.sheathed && dist <= Math.max(myReach, theirReach) + SWING_IN + 1.5) return { ...base, sheathe: true };
    // An enemy who cannot Block: no spacing or Feints, close in and swing (rolled once, like an opening, at `punish`).
    if (defenceless(target) && !turn.line && goesFor(ctx, targetIndex, m.seen.tick)) {
      if (dist <= strike) return startAttack(ctx, state.tick, self, target, dist, base, { swingIn: dist > myReach });
      if (dist <= startAt) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true });
      return { ...base, ...approach(ctx, state, self, target) };
    }
  }
  // A Punch coming that it does not swing into: no Block stops it, so it steps back out of the fist's reach.
  if (ctx.skill.defendRate > 0 && level && !self.air && dist <= PUNCH_WATCH && isPunchThreat(target.action) && aimedAt(target, self)) {
    return { ...base, move: retreat(ctx, state, self, m.away) };
  }

  // An opening, near enough to step in on: punish it (unless the AI never attacks, aggression 0).
  if (ctx.skill.aggression > 0 && open(ctx, target) && dist <= startAt && !turn.line && goesFor(ctx, targetIndex, m.seen.tick)) {
    const punish = { ...base, move: dist > strike ? toward : ZERO };
    if (!ctx.memory.opening!.fits) return startAttack(ctx, state.tick, self, target, dist, punish, { swingIn: dist > myReach });
    // Only an opening its own Wind-up Releases inside; else space out, out of the counter.
    const { direction, sweep } = chooseSwing(ctx, self, target, dist, narrowLine(ctx, self));
    if (landsInTime(ctx, self, target, dist, direction)) return startAttack(ctx, state.tick, self, target, dist, punish, { swingIn: dist > myReach, direction, sweep });
    return { ...base, move: footwork(ctx, state, self, dist, toward, strike, theirReach, m.team, target) };
  }

  // A shield seen turned away from it, in its reach (`shieldFlank`): swing at the open flank now.
  if (ctx.skill.aggression > 0 && level && !turn.line && swingsAtFlank(ctx, self, target, dist)) return startAttack(ctx, state.tick, self, target, dist, base);

  // Its target's back turned on an ally: swing at it now (stepping in, if need be).
  if (turn.back && ctx.skill.aggression > 0 && level && dist <= startAt) {
    return startAttack(ctx, state.tick, self, target, dist, dist > strike ? { ...base, move: toward } : base, { swingIn: dist > myReach });
  }

  if (ctx.skill.footwork <= 0) {
    // The plain AI: walk straight in, attack in range, back off when crowded.
    if (dist > myReach) {
      // Mistimed Attack: swinging from out of range.
      if (!turn.wait && chance(ctx, aggression * ctx.skill.mistakeRate)) return startAttack(ctx, state.tick, self, target, dist, base);
      return { ...base, ...approach(ctx, state, self, target) };
    }
    if (dist < ctx.tuning.ai.retreatRange) return { ...base, move: retreat(ctx, state, self, m.away) };
    if (!turn.wait && chance(ctx, aggression)) return startAttack(ctx, state.tick, self, target, dist, base);
    return base;
  }
  return null;
}

/**
 * A move to a better place: a hop (`hopStep`), closing in from far off, meeting a walk into its reach or leaping in from just
 * out of it, and, Disengaging, a jump Link away or a hop back out of reach.
 */
function reposition(ctx: AiContext, m: Moment, { myReach, startAt, theirReach, turn }: Odds): Intent | null {
  const { state, self, target, dist, base, toward, away } = m;
  // A hop to reposition: out of a pincer, round to its flank slot, or to its spacing.
  const hop = hopStep(ctx, state, self, m.enemies, m.focused, m.team, base);
  if (hop) return hop;

  // Far off: close in along the navmesh.
  const longer = Math.max(myReach, theirReach);
  if (dist > longer + SWING_IN + 1.5) return { ...base, ...approach(ctx, state, self, target) };

  // Meet an opponent walking into reach with an Attack already on the way.
  const closing = -(target.velocity.x * toward.x + target.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  if (target.action.kind === 'Idle' && closing > 0.5 && dist > myReach && dist <= startAt && !turn.wait && chance(ctx, ctx.skill.preempt * 0.3)) {
    return startAttack(ctx, state.tick, self, target, dist, base, { swingIn: true });
  }

  // Leap in with an Overhead from out of reach.
  const spare = answerTo(ctx, target)?.spare === true;
  const notBusy = target.action.kind === 'Idle' || target.action.kind === 'Block';
  if (!self.air && !spare && notBusy && dist >= myReach + JUMP_FROM && dist <= myReach + leapRange(ctx) && !turn.wait && chance(ctx, ctx.skill.jumpAttackRate * (ctx.memory.tactic.mode === 'Disengage' ? 0.2 : 1))) {
    const leap = leapAttack(ctx, state, self, target, dist, toward, base);
    if (leap) return leap;
  }

  // Now and then, Cartwheel in past it and swing in the flight (a Showoff far more).
  const open = notBusy || (ctx.skill.cartwheelSolo > 0 && target.action.kind === 'Stagger');
  if (!self.air && !spare && open && dist > myReach && (!turn.wait || ctx.skill.cartwheelSolo > 0) && chance(ctx, ctx.skill.cartwheelAttackRate * (ctx.memory.tactic.mode === 'Disengage' ? 0.2 : 1))) {
    // A Showoff does not wait for its turn, and joins in on a target its team has Staggered (`cartwheelSolo`).
    const solo = chance(ctx, ctx.skill.cartwheelSolo);
    const wheel = turn.wait && !solo ? null : cartwheelAttack(ctx, state, self, target, toward, base, m.mates, solo);
    if (wheel) return wheel;
  }

  // Disengaging near a jump Link away from its enemy: take it, onto ground the enemy must Jump after it to.
  if (ctx.memory.tactic.mode === 'Disengage' && !self.air && !ctx.memory.jumpRun && ctx.skill.jumpEscapeRate > 0) {
    const escape = escapeLink(ctx, state, self, target);
    if (escape !== null && chance(ctx, ctx.skill.jumpEscapeRate)) {
      const { tuning: tn, arena } = world(ctx, state);
      const link = navMesh(arena, tn).links[escape] as JumpLink;
      ctx.memory.jumpRun = newJumpRun(ctx, state.tick, self, escape, link, true);
      const way = takeJump(ctx, state, self, escape, link);
      return { ...base, ...way, face: DMath.atan2(way.move.x, way.move.z) };
    }
  }

  // Disengaging and crowded: hop back out of reach.
  if (ctx.memory.tactic.mode === 'Disengage' && !self.air && dist < theirReach + 0.2 && notBusy && chance(ctx, ctx.skill.jumpAttackRate * 0.5)) {
    const { tuning: tn, arena } = world(ctx, state);
    const plan = { at: self.position, y: self.y, heading: away, holdTicks: 0 };
    if (jumpIsSafe(arena, tn, plan) && !bodyTurnsToLava(ctx, state, self, jumpArc(arena, tn, plan).path)) return { ...base, move: away, jump: true };
  }
  return null;
}

/** From its spacing: step in and swing (or swing from where it stands, in reach), on its beat (`rhythm`) or at a coin flip every Tick. */
function fromSpacing(ctx: AiContext, m: Moment, { myReach, strike, startAt, turn, aggression }: Odds): Intent | null {
  if (turn.wait) return null;
  const { state, self, target, dist, base, toward } = m;
  const beat = ctx.skill.rhythm > 0 ? beatOf(ctx) : null;
  if (beat?.timed) {
    // The pace the coin flip would press at here: its aggression in reach, less stepping in, none beyond.
    const pace = dist <= strike ? aggression : dist <= startAt ? aggression * 0.6 : 0;
    const done = beat.done + pace;
    ctx.memory.beat = { ...beat, done };
    // Its beat come, it swings (only this uses the beat up: an Attack for another reason keeps the pace it has spent).
    if (done >= beat.need && (pace > 0 || (beat.wild && chance(ctx, aggression)))) {
      ctx.memory.beat = null;
      if (dist <= strike) return startAttack(ctx, state.tick, self, target, dist, base, { swingIn: dist > myReach, double: beat.double });
      if (dist <= startAt) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true, double: beat.double });
      return startAttack(ctx, state.tick, self, target, dist, base);
    }
  } else {
    if (dist <= strike && chance(ctx, aggression)) return startAttack(ctx, state.tick, self, target, dist, base, { swingIn: dist > myReach });
    if (dist <= startAt && chance(ctx, aggression * 0.6)) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true });
    if (dist > startAt && chance(ctx, aggression * ctx.skill.mistakeRate)) return startAttack(ctx, state.tick, self, target, dist, base);
  }
  return null;
}

/** Drop its plans and its focus: it has no fight to plan for (its route it keeps). */
function dropPlans(ctx: AiContext): void {
  ctx.memory.defencePlan = null;
  ctx.memory.feintPlan = null;
  ctx.memory.attackPlan = null;
  ctx.memory.throwPlan = null;
  ctx.memory.wheelPlan = null;
  ctx.memory.focus = null;
}

/** With `chase` (a Battle's Fighter holding an Attack Slot) it never Disengages: it keeps after its target. */
function think(ctx: AiContext, tick: number, self: FighterState, target: Sighting, chase = false): void {
  const { caution, pressure, footwork } = ctx.skill;
  const hurt = ctx.memory.lastHp >= 0 && self.hp < ctx.memory.lastHp;
  ctx.memory.lastHp = self.hp;
  // Just hit, or in its own Recovery: shaken, it lapses more readily for a while.
  if (ctx.skill.humanMistakes > 0 && (hurt || (self.action.kind === 'Attack' && self.action.phase === 'Recovery'))) ctx.memory.shaken = tick + LAPSE_TICKS;
  // An effect of its own running, it presses while it lasts.
  if (ownEffect(ctx, self) && self.special?.until !== undefined && ctx.memory.tactic.until !== self.special.until) ctx.memory.tactic = { mode: 'Pressure', until: self.special.until };
  // Kiting with no daggers left: it closes in.
  if (ctx.memory.tactic.kite && !canThrow(self, ctx.tuning)) ctx.memory.tactic = NEUTRAL;
  // A Hit its armour soaked (Poise left, still on its feet) does not make it back off: it fights on (docs/plans/poise.md).
  const soaked = hurt && poiseLeft(self, tick, ctx.tuning) > 0 && self.action.kind !== 'Stagger' && self.action.kind !== 'Knockdown';
  if (hurt && !soaked && !chase && !ownEffect(ctx, self) && chance(ctx, caution)) {
    ctx.memory.tactic = { mode: 'Disengage', until: tick + 40 + Math.floor(random(ctx) * 50) };
  } else if (tick >= ctx.memory.tactic.until && !chase && kites(ctx, self, target)) {
    ctx.memory.tactic = { mode: 'Disengage', until: tick + 60 + Math.floor(random(ctx) * 120), kite: true };
  } else if (tick >= ctx.memory.tactic.until && (pressure > 0 || caution > 0)) {
    const max = self.maxHp;
    const ahead = (self.hp - target.hp) / max;
    const press = Math.min(1, Math.max(0, pressure * (0.7 + ahead * 1.5)));
    const back = caution * (self.hp < 0.35 * max ? 0.45 : 0.08);
    const r = random(ctx);
    const mode: Mode = r < press ? 'Pressure' : r < press + back && !chase ? 'Disengage' : 'Neutral';
    ctx.memory.tactic = { mode, until: tick + 60 + Math.floor(random(ctx) * 120) };
  }
  if (footwork > 0 && tick >= ctx.memory.strafe.until) {
    const sign = random(ctx) < 0.5 ? 1 : -1;
    const until = tick + 40 + Math.floor(random(ctx) * 100);
    const flank = chance(ctx, ctx.skill.teamwork);
    ctx.memory.strafe = { sign, until, flank, ...idleLife(ctx, tick), hop: chance(ctx, ctx.skill.jumpStep), view: null };
  }
}

/** The memory of an AI that has seen nothing yet. */
function newMemory(): Memory {
  return {
    seen: [],
    lastTick: -1,
    defencePlan: null,
    feintPlan: null,
    attackPlan: null,
    throwPlan: null,
    aimError: 0,
    route: null,
    jumpRun: null,
    failedJumps: [],
    landing: null,
    tactic: NEUTRAL,
    strafe: NO_STRAFE,
    opening: null,
    lastHp: -1,
    focus: null,
    turn: null,
    lineHold: -1,
    beat: null,
    jitter: null,
    shaken: -1,
    whirlReads: [],
    specialReads: [],
    special: null,
    kickRead: null,
    kickBrace: null,
    stomp: null,
    wheelPlan: null,
  };
}

/** A Tick begins: its draws are the Tick's own, it sees what there is, and it plays as the body it has: while a Form has made it a giant (docs/plans/forms.md), as giants do. */
function begin(ctx: AiContext, state: SimState, fighter: number): void {
  const self = state.fighters[fighter]!;
  ctx.skill = self.form && isGiant(self.size) ? ctx.skills.giant : ctx.skills.own;
  ctx.rng = tickRng(state, fighter);
  ctx.view = null;
  ctx.pinch = null;
  observe(ctx, state);
}

class RuleAi implements AiController {
  private readonly ctx: AiContext;
  constructor(tuning: TuningData, difficulty: AiDifficulty, style?: AiStyle, quirks: readonly AiQuirk[] = [], walk = false, wary = false) {
    const reactionTicks = secondsToTicks(difficulty.reactionTime);
    const skill = controllerSkill(tuning, difficulty, style, quirks, walk);
    const late = Math.min(JITTER_MAX, Math.max(1, Math.ceil(reactionTicks / 2)));
    const jitterTicks = skill.reactionJitter > 0 ? late : 0;
    const focus = tuning.ai.focusSight;
    const edgeTicks = skill.humanMistakes > 0 && focus !== undefined && focus < (skill.sight ?? tuning.ai.sight ?? 180) ? late : 0;
    const giant = tuning.ai.quirks.Giant;
    const skills = { own: skill, giant: giant ? controllerSkill(tuning, difficulty, style, [...quirks, giant], walk) : skill };
    this.ctx = { tuning, skills, skill, reactionTicks, jitterTicks, edgeTicks, wary, rng: createRng(0), memory: newMemory(), holds: undefined, leapFar: undefined, standardLength: undefined, view: null, pinch: null, answers: null };
  }

  /** All of the Controller's memory, as plain data (observations and plans are immutable, so a shallow array copy is enough). */
  save(): AiMemory {
    const { seen, lastTick, defencePlan, feintPlan, attackPlan, throwPlan, aimError, route, jumpRun, failedJumps, landing, tactic, strafe, opening, lastHp, focus, turn, lineHold, beat, jitter, shaken, whirlReads, specialReads, special, kickRead, kickBrace, stomp, wheelPlan } = this.ctx.memory;
    return { seen: [...seen], lastTick, defencePlan, feintPlan, attackPlan, throwPlan, aimError, route, jumpRun, failedJumps, landing, tactic, strafe, opening, lastHp, focus, turn, lineHold, beat, jitter, shaken, ...(whirlReads.length > 0 ? { whirlReads } : {}), ...(specialReads.length > 0 ? { specialReads } : {}), ...(special ? { special } : {}), ...(kickRead ? { kickRead } : {}), ...(kickBrace ? { kickBrace } : {}), ...(stomp ? { stomp } : {}), ...(wheelPlan ? { wheelPlan } : {}) };
  }

  load(saved: unknown): void {
    const m = saved as AiMemory;
    const mem = this.ctx.memory;
    mem.seen = [...m.seen];
    mem.lastTick = m.lastTick;
    mem.defencePlan = m.defencePlan;
    mem.feintPlan = m.feintPlan;
    mem.attackPlan = m.attackPlan;
    mem.throwPlan = m.throwPlan;
    mem.aimError = m.aimError;
    mem.route = m.route;
    mem.jumpRun = m.jumpRun;
    mem.failedJumps = m.failedJumps;
    mem.landing = m.landing;
    mem.tactic = m.tactic;
    mem.strafe = m.strafe;
    mem.opening = m.opening;
    mem.lastHp = m.lastHp;
    mem.focus = m.focus;
    mem.turn = m.turn;
    mem.lineHold = m.lineHold;
    mem.beat = m.beat;
    mem.jitter = m.jitter;
    mem.shaken = m.shaken;
    mem.whirlReads = m.whirlReads ?? [];
    mem.specialReads = m.specialReads ?? [];
    mem.special = m.special ?? null;
    mem.kickRead = m.kickRead ?? null;
    mem.kickBrace = m.kickBrace ?? null;
    mem.stomp = m.stomp ?? null;
    mem.wheelPlan = m.wheelPlan ?? null;
  }

  /**
   * Acts on everyone as seen Reaction Time ago: it defends against the nearest
   * enemy Attack that can reach it (its focus's, or any from within
   * THREAT_REACH × `ai.attackRange`, on its level), else closes on and fights its focus
   * (`chooseFocus`; nearest in 3D; ranges are measured flat). Teammates it ignores.
   */
  intent(state: SimState, fighter: number): Intent {
    const { ctx } = this;
    begin(ctx, state, fighter);
    const self = state.fighters[fighter]!;
    const meant = decide(ctx, state, fighter);
    return keepsRoll(self, meant, jumpAtDrawnPace(ctx, self, drawFirst(self, lungeKeep(ctx, state, self, edgeKeep(ctx, state, self, flying(ctx, state, self, holdingJump(ctx, state.tick, self, keepClear(ctx, state.tick, self, meant))), true)))));
  }

  /** Instead of `intent` (a Soldier of a guard that stands on its ground): keep its place, on guard. A Recovery Roll keeps its own way; nothing else moves it off. */
  guard(state: SimState, fighter: number, step: { readonly x: number; readonly z: number; readonly face: number | null }): Intent {
    const { ctx } = this;
    begin(ctx, state, fighter);
    const self = state.fighters[fighter]!;
    const did = decide(ctx, state, fighter, true);
    const { jump: _, jumpHeld: _h, cartwheel: _c, backflip: _b, ...kept } = did;
    ctx.memory.jumpRun = null;
    ctx.memory.route = null;
    return keepsRoll(self, did, lungeKeep(ctx, state, self, edgeKeep(ctx, state, self, did.roll ? did : { ...kept, move: { x: step.x, z: step.z }, face: did.face ?? step.face }, true)));
  }

  /**
   * Instead of `intent` (the Ally AI in a cleared Hall): walk to `to` the way it closes on an enemy (and round a Wall in its way), and stand once
   * within `stop` m of it. A Fighter standing in its way on its level it steps round (`sidestep`), unless `shove`. It keeps
   * watching (so its memory stays as `intent` would keep it) but plans no fight. Disarmed, it walks to its Lost Weapon first, whatever `to`.
   */
  walkTo(state: SimState, fighter: number, to: { readonly x: number; readonly y: number; readonly z: number }, stop: number, shove = false): Intent {
    const { ctx } = this;
    begin(ctx, state, fighter);
    dropPlans(ctx);
    const self = state.fighters[fighter]!;
    // Disarmed, its Weapon comes first.
    if (self.lost) [to, stop] = [self.lost.at, FETCH_STOP];
    const there = DMath.hypot(to.x - self.position.x, to.z - self.position.z) <= stop && Math.abs(to.y - self.y) < LEVEL;
    if (there && !ctx.memory.jumpRun) {
      ctx.memory.route = null;
      return edgeKeep(ctx, state, self, flying(ctx, state, self, IDLE_INTENT));
    }
    const way = approach(ctx, state, self, { position: { x: to.x, z: to.z }, y: to.y, airborne: false }, true);
    const move = ctx.memory.jumpRun || shove ? way.move : sidestep(ctx, state, self, fighter, way.move);
    const held = holdForLanding(ctx, state, self, fighter, move);
    return jumpAtDrawnPace(ctx, self, edgeKeep(ctx, state, self, flying(ctx, state, self, { ...IDLE_INTENT, ...way, move: held, face: move.x === 0 && move.z === 0 ? null : DMath.atan2(move.x, move.z) })));
  }
}

/**
 * Driving a Player's Fighter (an autopilot), it takes off no faster than its drawn walk speed: such a Fighter's Jump carries a Sheathed run,
 * which would overshoot the arc its jump Link or `jumpIsSafe` reckoned (ADR 0017). An AI's own Fighter always takes off so.
 */
function jumpAtDrawnPace(ctx: AiContext, self: FighterState, intent: Intent): Intent {
  if (!intent.jump || intent.cartwheel || self.air) return intent;
  const share = drawnTakeOffShare(self, ctx.tuning);
  return share === 1 ? intent : { ...intent, move: { x: intent.move.x * share, z: intent.move.z * share } };
}

/**
 * Build what the AI would otherwise build the first time it needs a path in this Duel's Arena: its navmesh, which takes up to
 * ~0.1 s on a hand-built Arena. Called as a Match starts, so it does not stall a frame mid-fight (online, every peer's, and its
 * replies to the others with it). Nothing on a Battle's open field, where the AI never routes.
 */
export function prepareAi(tuning: TuningData, state: SimState): void {
  if (routesOnNavMesh(tuning, state)) {
    const t = arenaTuning(tuning, state.arena);
    navMesh(arenaOf(t, state.arena), t);
  }
}

/** How an AI Controller is made beyond its difficulty and Style (`createAiController`). */
export interface AiControllerOptions {
  /** Its Quirks (`ai.quirks` names, or the Quirks themselves), applied in order after its Style. */
  readonly quirks?: readonly (string | AiQuirk)[];
  /** It walks: it follows no jump Link (`jumpNav` -1), whatever its difficulty or Quirks say (applied last). For the Delver and traitor pilots and the AI check's walk-only mode. */
  readonly walk?: boolean;
  /**
   * It is wary of Lava: fighting on a Delver Floor with an enemy near, it keeps a Knockdown's Slide from Lava, not just a step (`edgeKeep`).
   * And of its mates: it never Kicks an enemy into one behind it, whose Chain Knockdown could slide it off a ledge or into Lava (`kicks`).
   * For the party's AIs (the Ally AI, the Companion's, the Delver pilot); enemies keep a step, so the party can still kick them in.
   */
  readonly wary?: boolean;
}

/** A rule-based AI Controller with the given difficulty, playing `style` (a Style from `tuning.ai.styles`, or explicit multipliers; default DEFAULT_STYLE). */
export function createAiController(tuning: TuningData, difficulty: AiDifficulty | string, style: AiStyle | string = DEFAULT_STYLE, options: AiControllerOptions = {}): AiController {
  const quirks = (options.quirks ?? []).map((q) => (typeof q === 'string' ? aiQuirk(tuning, q) : q));
  return new RuleAi(tuning, typeof difficulty === 'string' ? aiDifficulty(tuning, difficulty) : difficulty, typeof style === 'string' ? aiStyle(tuning, style) : style, quirks, options.walk === true, options.wary === true);
}
