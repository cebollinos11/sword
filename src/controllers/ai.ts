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
 *    the opponent will be), Chains a second Attack while
 *    its opponent is still in reach (`chainRate`), Feints at `feintRate` (and
 *    Feints away from a Block it sees raised against its Wind-up), and now and
 *    then swings from out of range (the mistake). With `whiffCheck` (rolled
 *    once per Attack) it does not swing at a target it sees backing out of
 *    reach: about to Release, it holds the Wind-up while it may close in, or
 *    Feints into a Block.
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
 *    reach. It never Kicks an opponent lying in a Knockdown.
 *  - Throws: an Idle AI with daggers left throws one (at `throwRate`; `mistakeRate` makes it lose the
 *    chance and spoils its aim) at an enemy on its level beyond its reach, within `throwRange`, in line of
 *    sight and last seen walking away (or, at `throwStanding`, not). Kiting (`kite`: rolled as it picks its tactic, with
 *    daggers left and the target within its reach + DISENGAGE_MARGIN), it Disengages and throws only from DISENGAGE_MARGIN / 2
 *    beyond the target's reach; out of daggers, the kite ends. It leads the target (its walk over the flight and Reaction Time) and
 *    offsets for its left hand (the dagger leaves the left hand, parallel to the facing).
 *  - Against a Throw Wind-up or Release aimed at it, it turns to the thrower and raises a Block, and keeps it
 *    raised while that dagger is still on its way. Its Reaction Time means it raises it after the Wind-up began,
 *    which is what a Block needs to stop a dagger (a Block held from before does not: it lets go and raises it
 *    again). `mistakeRate` is the chance, rolled once per throw, that it fails to.
 *  - Whirlwind (`whirlwindRate`, Skilled and Expert only; `whirlwindRead`, answering one). Using it: an Idle,
 *    grounded, drawn AI level with its focus and with a Weapon that can, begins the hold at `whirlwindRate` per Tick when two or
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
 *  - Against a Kick Wind-up or Release within `kickRange` it stands still (a
 *    Kick only knocks down a mover), and Blocks only if a blade threatens too.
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
 *    - Human mistakes (`humanMistakes`, rolled once per Attack it defends): its mistake is a Block raised a few Ticks late,
 *      or one beside the right Direction, a little likelier just after its own Attack or being hit (`shaken`).
 *    - Idle life (`idleLife`, rolled with its circling side): a spacing of its own, no circling for a while, a short pause.
 *    - Jump steps (`jumpStep`, rolled with its circling side, one hop each): a tapped Jump out of a pincer, or round to its
 *      flank slot when the walk round is blocked (`hopStep`). A hop is no quicker than a walk and cannot Block, so never
 *      with an enemy Attack or Kick seen coming in reach (as seen Reaction Time ago, jitter or not), and only where
 *      `jumpIsSafe` says it lands safely, its arc out of every enemy's reach.
 *  - Sheathe and Draw: it never Sheathes. Its own Fighter Sheathed (after an AI
 *    Takeover), it Draws (pressing attack Draws) once an enemy on its level is
 *    near, and a Block it means raises once the Draw is done. An enemy it sees
 *    Sheathed, Sheathing or Drawing cannot Block (`defenceless`): rolled once at
 *    `punish`, it skips spacing and Feints and closes in to swing.
 *  - In a Battle, as a promoted Soldier (`FighterState.soldier.role`): holding an Attack Slot it chases without giving
 *    up (never Disengages); Waiting (no Attack Slot) it fights only promoted allies, never a Player, and with none on it
 *    walks to its spot on the waiting ring (`waitAtRing`) and stands there facing the Player.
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
import { type Action, type Airborne, arenaOf, type AttackTimings, attackTimings, battlefieldOf, blockedAt, bubblePlayer, createRng, deadlyGround, type Direction, type FighterState, findPath, groundBelow, IDLE_INTENT, inDuel, type Intent, JITTER_POS, JUMP_HOLDS, jumpArc, jumpArcFrom, jumpIsSafe, type JumpLink, kickTimings, levelJump, mirrorDirection, navMesh, navPolygon, type PathOptions, secondsToTicks, type SimState, staggerMotionName, steer, throwTimings, TICK_SECONDS, type Vec2, whirlwindTimings, windUpOf, windUpTuning } from '../sim';
import { arenaTuning, parseFloorArena } from '../sim/delver';
import { atan2Angle } from '../math';
import { type AiDifficulty, type AiQuirk, type AiStyle, type ArenaGeometry, attackDirection, canWhirlwind, DEFAULT_STYLE, type Size, spinUpChargeTicks, type TuningData, weaponByName, weaponMotion } from '../tuning';
import type { Controller } from './controller';
import type { AiMemory, Ally, AttackPlan, Beat, DefencePlan, Enemy, JumpRun, Mode, Observation, Sighting, Strafe, TeamView, Turn, Waypoint } from './ai/types';
import { AGGRO_TICKS, AIM_ERROR, AIM_HEIGHT, ALLY_AHEAD, ALLY_ASIDE, ALLY_CLEAR, BACKING_OUT, BAIT_FIRST, BAIT_HALF, BAIT_INSIDE, BEAT, BEAT_DOUBLE, BEAT_PAUSE, BEAT_ROLLS, BESIDE, CHAMBER_AT, CHAMBER_SLOP, CROWD, DEFEND_LEVEL, DEG, DISENGAGE_MARGIN, DROP_HOLD_AT, EDGE_DIRS, EDGE_KEEP, EDGE_NEAR, EDGE_NUDGE, ESCAPE_NEAR, FEINT_DELAY_MIN, FEINT_DELAY_SPREAD, FLANKS, FLEEING, FREE, GANG_FACING, HAND_HEIGHT, HOLD_BREAK_TICKS, HOP_CLEAR, HOP_SLOT, HOP_THREAT, HOVER_MARGIN, JUMP_PATIENCE, JUMP_RETRY, LANDING_CLEAR, LANDING_INSIDE, LAPSE, LATE_MIN, LATE_SHARE, LATE_SPREAD, LEFT_HAND, LEVEL, LIFE_PAUSE, LIFE_STILL, LINE_CLOSE, LINE_HOLD, LINE_MARGIN, LINE_NARROW, LINE_SLACK, LINE_WIDE, LINED_UP, LOW_HP, LYING_AIM, NEUTRAL, NO_STRAFE, PAUSE_TICKS, PINCER, PINCER_NEAR, PRESS_AHEAD_LEAD, REPATH_TICKS, RING_ARRIVE, RUNUP, SAFETY_MARGIN, SAFETY_PROBE, SIGHT_SPACING, SPACING_IN, SPACING_OUT, SPIN_AHEAD, SPIN_BALL, SPIN_LOOK, SPIN_OUT, SPIN_PATIENCE, SPIN_WAIT, SPREAD_RANGE, SWING_IN, SWING_IN_HOLD, SWITCH_MARGIN, TAKEOFF_SHORT, THREAT_REACH, THRUST_REACH, TURN_OPEN, TURN_TICKS, WALKING_AFTER, WAY_AHEAD, WAY_CLEAR, WHIRL_ALLY, WHIRL_BLOCK, WHIRL_CLEAR, WHIRL_NEAR, WHIRL_WATCH, ZERO } from './ai/constants';
import { aiDifficulty, aiQuirk, aiStyle, controllerSkill } from './ai/skill';
import { type AiContext, aimedAt, attacksOf, chance, defenceless, guardOf, isKickThreat, isThreat, type Memory, pick, random, randomAttack, randomDirection, swingReach, tickRng, unit, world } from './ai/context';
export { DEFENCE_KINDS, type DefenceKind, MODES, JUMP_STAGES, type Skill } from './ai/types';
export { aiDifficulty, aiStyle, aiQuirk, quirkSkill, controllerSkill, skillOf } from './ai/skill';

/** A jumping Attack at an enemy on its level is launched from at least this far (m) beyond its reach. */
const JUMP_FROM = 0.2;

const LAPSE_TICKS = 45;

/** A late notice (`reactionJitter`) is at most this many Ticks (0.1 s): more, on a slow Reaction Time, and it Blocks almost nothing in time. */
const JITTER_MAX = 6;

/** Is this visible Action a Throw whose dagger is not out of the hand yet or has just left it (Wind-up or Release)? */
const isThrowThreat = (a: Action): a is Extract<Action, { kind: 'Throw' }> => a.kind === 'Throw' && a.phase !== 'Recovery';

/**
 * A visible opening: the opponent is committed (Recovery, of an Attack or a
 * Kick), recoiling from a Block or a Chamber (the defender's earned timing
 * advantage), crouched from a hard Landing, or lying in a Knockdown. A
 * Stagger from being hit is not one: after a Trade both Fighters Stagger
 * together, and punishing it would just make two AIs Trade again in lockstep.
 */
const isOpening = (a: Action): boolean =>
  (a.kind === 'Stagger' && a.cause !== 'Hit') || ((a.kind === 'Attack' || a.kind === 'Kick') && a.phase === 'Recovery') || (a.kind === 'Knockdown' && a.phase !== 'Rising');

/** What is seen of every Fighter in `state`, by one who saw `prev` the Tick before (nothing, when undefined). */
function sightings(prev: Observation | undefined, state: SimState): Observation {
  const fighters = state.fighters.map((o, i): Sighting => {
    // A slot back in the Duel (a Battle's Pool slot bound to a new Soldier) is someone new: it was not seen moving there.
    const last = prev?.fighters[i];
    const before = last?.fallen && inDuel(o) ? undefined : last;
    // An Attack Feint (a new Direction mid-Wind-up) is a new Attack to plan a defence for.
    const sameAttack = o.action.kind === 'Attack' && before?.action.kind === 'Attack' && before.action.direction === o.action.direction;
    const attackStart = o.action.kind !== 'Attack' ? null : sameAttack && before ? before.attackStart : state.tick;
    const velocity = before ? { x: o.position.x - before.position.x, z: o.position.z - before.position.z } : ZERO;
    const rise = before ? o.y - before.y : 0;
    const airStart = o.air === undefined ? null : before?.airborne && before.airStart !== null ? before.airStart : state.tick;
    const moving = velocity.x !== 0 || velocity.z !== 0;
    return {
      position: o.position,
      y: o.y,
      velocity,
      rise,
      action: o.action,
      motionTick: o.motion.tick,
      crouch: o.crouch,
      airborne: o.air !== undefined,
      hp: o.hp,
      weapon: o.weapon,
      ...(o.size && { size: o.size }),
      ...(windUpOf(o) !== 1 && { windUp: windUpOf(o) }),
      team: o.team,
      fallen: !inDuel(o),
      facing: o.facing,
      pitch: o.pitch,
      moving,
      attackStart,
      airStart,
      sheathed: o.sheathed,
    };
  });
  return { tick: state.tick, fighters };
}

/**
 * Observations already made of a Tick's Fighters, so the AIs of one Duel share them instead of each making its own
 * (a Sighting of every Fighter, for every AI, every Tick). An Observation depends only on the Fighters seen and on what
 * its AI saw the Tick before, so those who shared the last one share the next; and one who saw something else before
 * (it began watching later: an AI Takeover, a Promotion, memory from a resync) joins the others as soon as what it sees
 * is the same. Only a shortcut: every AI gets exactly the Observation it would have made itself, and none is ever changed.
 * Kept with the Fighters observed and no longer (not with the Observation before, which would keep every later one
 * alive; nor through a WeakRef, which holds its target until the running job ends: a whole headless Match).
 */
const sighted = new WeakMap<readonly FighterState[], { readonly prev: Observation | undefined; readonly seen: Observation }[]>();

/** Whether two Observations of the same Fighters on the same Tick say the same: only what comes from the Tick before can differ. */
function sameSightings(a: Observation, b: Observation): boolean {
  if (a.fighters.length !== b.fighters.length) return false;
  for (let i = 0; i < a.fighters.length; i++) {
    const p = a.fighters[i]!;
    const q = b.fighters[i]!;
    if (!Object.is(p.velocity.x, q.velocity.x) || !Object.is(p.velocity.z, q.velocity.z) || !Object.is(p.rise, q.rise) || p.attackStart !== q.attackStart || p.airStart !== q.airStart) return false;
  }
  return true;
}

/** The Observation of `state` for an AI that saw `prev` the Tick before (`sightings`), shared with every AI it is the same for. */
function observation(prev: Observation | undefined, state: SimState): Observation {
  let made = sighted.get(state.fighters);
  // The same Fighters on another Tick (a state that kept its array): nothing made of them then is of use now.
  if (made?.[0]?.seen.tick !== state.tick) sighted.set(state.fighters, (made = []));
  for (const m of made) if (m.prev === prev) return m.seen;
  const own = sightings(prev, state);
  const seen = made.find((m) => sameSightings(m.seen, own))?.seen ?? own;
  made.push({ prev, seen });
  return seen;
}

/** `v` turned by `a` radians about the vertical (same sense as facing). */
const rotate = (v: Vec2, a: number): Vec2 => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), z: -v.x * Math.sin(a) + v.z * Math.cos(a) });

/**
 * For the Fighters of one Team in one Observation: how far (in 3D) each one's nearest enemy is (NaN until asked: `nearest`),
 * whether another enemy is exactly as near (`tied`), and how many enemies (seen standing, of another Team) there are.
 */
interface Nearest {
  readonly enemies: number;
  readonly dist: number[];
  readonly tied: boolean[];
}

/** Per Observation and Team (`nearestOf`): kept only as long as the Observation is. */
const nearestSeen = new WeakMap<Observation, Map<number, Nearest>>();

function nearestOf(seen: Observation, team: number): Nearest {
  let byTeam = nearestSeen.get(seen);
  if (!byTeam) nearestSeen.set(seen, (byTeam = new Map()));
  let near = byTeam.get(team);
  if (!near) {
    let enemies = 0;
    for (const o of seen.fighters) if (!o.fallen && o.team !== team) enemies++;
    near = { enemies, dist: new Array<number>(seen.fighters.length).fill(NaN), tied: new Array<boolean>(seen.fighters.length).fill(false) };
    byTeam.set(team, near);
  }
  return near;
}

/** Fill in `near` for Fighter `i` of `team` as seen: its nearest enemy's distance, and whether two are exactly that near. */
function nearest(seen: Observation, team: number, i: number, near: Nearest): void {
  const o = seen.fighters[i]!;
  let best = Infinity;
  let tied = false;
  for (const e of seen.fighters) {
    if (e.fallen || e.team === team) continue;
    const d = Math.hypot(e.position.x - o.position.x, e.position.z - o.position.z, e.y - o.y);
    if (d < best) {
      best = d;
      tied = false;
    } else if (d === best) tied = true;
  }
  near.dist[i] = best;
  near.tied[i] = tied;
}

/** Scratch for `spreadPick` (never read between calls): per enemy, how many took it and how far it is. */
let spreadTaken = new Int32Array(16);

let spreadFar = new Float64Array(16);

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
}

/**
 * Whether it answers the Kick of `kicker` it sees coming: always at `defendRate` 1 (drawing nothing, keeping no roll); else rolled once
 * per Kick (`kickRead`, kept while a Kick of that kicker is seen coming in reach).
 */
function answersKick(ctx: AiContext, kicker: number): boolean {
  if (ctx.skill.defendRate >= 1) return true;
  if (ctx.memory.kickRead?.kicker !== kicker) ctx.memory.kickRead = { kicker, defend: chance(ctx, ctx.skill.defendRate) };
  return ctx.memory.kickRead.defend;
}

function forget(ctx: AiContext): void {
  ctx.memory.defencePlan = null;
  ctx.memory.feintPlan = null;
  ctx.memory.attackPlan = null;
  ctx.memory.throwPlan = null;
  ctx.memory.route = null;
  ctx.memory.opening = null;
  ctx.memory.landing = null;
  ctx.memory.whirlReads = [];
  ctx.memory.kickRead = null;
  // A Jump already in the air is carried through.
  if (ctx.memory.jumpRun?.stage !== 'Fly') ctx.memory.jumpRun = null;
}

function observe(ctx: AiContext, state: SimState): void {
  if (state.tick <= ctx.memory.lastTick) {
    // A new Duel: forget what was seen.
    ctx.memory.seen = [];
    forget(ctx);
    ctx.memory.jumpRun = null;
    ctx.memory.failedJumps = [];
    ctx.memory.tactic = NEUTRAL;
    ctx.memory.strafe = NO_STRAFE;
    ctx.memory.lastHp = -1;
    ctx.memory.focus = null;
    ctx.memory.turn = null;
    ctx.memory.lineHold = -1;
    ctx.memory.beat = null;
    ctx.memory.jitter = null;
    ctx.memory.shaken = -1;
  }
  ctx.memory.lastTick = state.tick;
  ctx.memory.seen.push(observation(ctx.memory.seen[ctx.memory.seen.length - 1], state));
  if (ctx.memory.seen.length > ctx.reactionTicks + ctx.jitterTicks + 1) ctx.memory.seen.shift();
}

/**
 * Standing still instead of `move` while it is at the edge of the drop Link its route takes next and a Fighter still settling on the
 * ground below it (in the air, or Staggered by its own Landing) is close to where it would land: a body dropping onto another
 * pushes it hard, and a team funnelled down a ledge too small for two lands on the one before it and shoves it off the ground
 * (into an Abyss, from a pad of a Hall's far side). It goes on once they have cleared the landing.
 */
function holdForLanding(ctx: AiContext, state: SimState, self: FighterState, fighter: number, move: Vec2): Vec2 {
  const link = ctx.memory.route?.links?.[0];
  if (link === undefined || self.air || (move.x === 0 && move.z === 0)) return move;
  const { tuning: tn, arena } = world(ctx, state);
  const l = navMesh(arena, tn).links[link]!;
  if (l.kind !== 'drop') return move;
  const toEdge = (p: Vec2): number => {
    const e = { x: l.right.x - l.left.x, z: l.right.z - l.left.z };
    const t = Math.max(0, Math.min(1, ((p.x - l.left.x) * e.x + (p.z - l.left.z) * e.z) / (e.x * e.x + e.z * e.z || 1)));
    return Math.hypot(l.left.x + e.x * t - p.x, l.left.z + e.z * t - p.z);
  };
  if (toEdge(self.position) > DROP_HOLD_AT) return move;
  const settling = state.fighters.some(
    (o, i) => i !== fighter && inDuel(o) && o.y < self.y - ctx.tuning.fall.stepUp && (o.air !== undefined || o.action.kind === 'Stagger') && toEdge(o.position) <= LANDING_CLEAR,
  );
  return settling ? ZERO : move;
}

/**
 * `move` turned aside (about 50°, away from it, else towards it, onto safe ground) when the nearest other Fighter in the
 * Duel on its level stands in its way: ahead along `move`, within WAY_AHEAD and less than two Fighters wide off its line.
 * Else (or with no safe side) `move`.
 */
function sidestep(ctx: AiContext, state: SimState, self: FighterState, fighter: number, move: Vec2): Vec2 {
  if (move.x === 0 && move.z === 0) return move;
  const wide = 2 * ctx.tuning.fighter.radius + WAY_CLEAR;
  let nearest = Infinity;
  let across = 0;
  for (let i = 0; i < state.fighters.length; i++) {
    const o = state.fighters[i]!;
    if (i === fighter || !inDuel(o) || Math.abs(o.y - self.y) >= LEVEL) continue;
    const d = { x: o.position.x - self.position.x, z: o.position.z - self.position.z };
    const ahead = d.x * move.x + d.z * move.z;
    const off = move.x * d.z - move.z * d.x;
    if (ahead > 0 && ahead < wide + WAY_AHEAD && Math.abs(off) < wide && ahead < nearest) [nearest, across] = [ahead, off];
  }
  if (nearest === Infinity) return move;
  // Perpendicular to `move`, away from the side the Fighter in the way stands on (one way for a head-on one); that side
  // onto a ledge (the edge of a ramp), the other side; both, `move` itself, pushing past along its own route. Never a
  // wider turn: on a narrow ramp the only safe ones point back, and two Fighters there swapped ends every Tick.
  const side = across >= 0 ? 1 : -1;
  const aside = (k: number) => unit({ x: move.x + k * move.z * 1.2, z: move.z - k * move.x * 1.2 });
  return [aside(side), aside(-side)].find((m) => safe(ctx, state, self, m)) ?? move;
}

/**
 * Played as one of a team (its Attack's roll, or for a Chamber its next one's), it never lets a Wind-up go with an ally
 * in its swing line (for the Wind-up's Direction), whichever plan pressed it: it holds the Wind-up for LINE_HOLD Ticks (until the ally stands
 * LINE_SLACK clear beyond the line), then Feints into a Block.
 */
function keepClear(ctx: AiContext, tick: number, self: FighterState, intent: Intent): Intent {
  const a = self.action;
  if (a.kind !== 'Attack' || a.phase !== 'Wind-up') {
    ctx.memory.lineHold = -1;
    return intent;
  }
  const v = ctx.view;
  if (!v || self.air || intent.block || !(ctx.memory.attackPlan?.team ?? ctx.memory.turn)) return intent;
  const holding = ctx.memory.lineHold >= 0;
  const reach = swingReach(ctx, self) + (a.direction === 'Thrust' ? THRUST_REACH : 0) + (holding ? LINE_SLACK : 0);
  if (!allyInLine(ctx, self, v.team, v.toward, reach, a.direction)) return intent;
  if (!holding) ctx.memory.lineHold = tick + LINE_HOLD;
  return tick < ctx.memory.lineHold ? { ...intent, attack: true, direction: a.direction } : { ...intent, attack: false, block: true, direction: a.direction };
}

/**
 * The Observation it acts on this Tick: everyone as seen Reaction Time ago, or null before it has seen that far back. With
 * `reactionJitter`, each enemy Attack it sees coming (newer than any it rolled for) is rolled once to be noticed late, by 1
 * to `jitterTicks` Ticks: until then it acts on what it saw the Tick before it noticed it, as if nothing had changed.
 */
function sight(ctx: AiContext, state: SimState, fighter: number): Observation | null {
  if (ctx.jitterTicks === 0) {
    const seen = ctx.memory.seen[0];
    return seen && seen.tick === state.tick - ctx.reactionTicks ? seen : null;
  }
  const now = ctx.memory.seen.find((o) => o.tick === state.tick - ctx.reactionTicks);
  if (!now) return null;
  const self = state.fighters[fighter]!;
  const reach = THREAT_REACH * ctx.tuning.ai.attackRange;
  let newest = -1;
  now.fighters.forEach((o, i) => {
    if (i === fighter || o.fallen || o.team === self.team || !isThreat(o.action) || o.attackStart === null || Math.abs(o.y - self.y) >= DEFEND_LEVEL) return;
    if (Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= reach) newest = Math.max(newest, o.attackStart);
  });
  if (newest >= 0 && newest > (ctx.memory.jitter?.from ?? -1)) {
    const late = chance(ctx, ctx.skill.reactionJitter) ? 1 + Math.floor(random(ctx) * ctx.jitterTicks) : 0;
    ctx.memory.jitter = { from: newest, until: state.tick + late, at: now.tick - 1 };
  }
  const j = ctx.memory.jitter;
  if (!j || state.tick >= j.until) return now;
  return ctx.memory.seen.find((o) => o.tick === j.at) ?? now;
}

/** What it would do this Tick, before a Jump it is in the air on has its say (`flying`). */
function decide(ctx: AiContext, state: SimState, fighter: number): Intent {
  const seen = sight(ctx, state, fighter);
  if (!seen) return IDLE_INTENT;

  const self = state.fighters[fighter]!;
  // A Battle's promoted Fighter: what it holds in its Bubble (a Waiting one fights promoted allies only, and a Player's Fighter an AI took over, never a Player).
  const role = state.crowd ? self.soldier?.role : undefined;
  // Its allies as seen (only with `teamwork`: without it, it never looks at them).
  const enemies: Enemy[] = [];
  const allies: Ally[] = [];
  const teamwork = ctx.skill.teamwork > 0;
  for (let i = 0; i < seen.fighters.length; i++) {
    const o = seen.fighters[i]!;
    if (i === fighter || o.fallen) continue;
    if (o.team === self.team) {
      if (teamwork) allies.push({ o, i });
      continue;
    }
    if (role === 'Waiting' && bubblePlayer(state, i)) continue;
    const flat = Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    const up = o.y - self.y;
    enemies.push({ o, i, flat, level: Math.abs(up) < LEVEL, dist: Math.hypot(flat, up), near: Math.abs(up) < DEFEND_LEVEL });
  }
  enemies.sort((a, b) => a.dist - b.dist || a.i - b.i);
  const nearest = enemies[0];
  if (!nearest) {
    forget(ctx);
    ctx.memory.focus = null;
    return role === 'Waiting' ? waitAtRing(ctx, state, self) : IDLE_INTENT;
  }
  const aimAt = (o: Sighting, flat: number): Intent => ({ ...IDLE_INTENT, face: Math.atan2(o.position.x - self.position.x, o.position.z - self.position.z), pitch: aim(ctx, self, o, flat) });

  const reach = THREAT_REACH * ctx.tuning.ai.attackRange;
  const focused = chooseFocus(ctx, state, self, fighter, enemies, reach, allies);

  think(ctx, state.tick, self, focused.o, role === 'Attack');
  const team = allies.length > 0 ? teamView(seen, self, fighter, focused, enemies, allies) : null;
  if (team) ctx.view = { team, toward: unit({ x: focused.o.position.x - self.position.x, z: focused.o.position.z - self.position.z }) };

  // Every teammate as seen (not only with `teamwork`): it never spins through one.
  const mates: Ally[] = [];
  seen.fighters.forEach((o, i) => {
    if (i !== fighter && !o.fallen && o.team === self.team) mates.push({ o, i });
  });

  // A Whirlwind of its own is committed: hold it until armed, steer the Spin, nothing else (before any defence).
  const own = ownWhirlwind(ctx, state, self, focused, aimAt, enemies, mates);
  if (own) {
    ctx.memory.feintPlan = null;
    ctx.memory.defencePlan = null;
    ctx.memory.attackPlan = null;
    return own;
  }

  const threat = enemies.find(({ o, i, flat, near }) => near && isThreat(o.action) && o.attackStart !== null && (i === focused.i || flat <= reach));
  if (threat && isThreat(threat.o.action) && threat.o.attackStart !== null) {
    const feint = ctx.memory.feintPlan;
    ctx.memory.feintPlan = null;
    const defended = defend(ctx, state, self, threat.i, threat.o, threat.flat, aimAt(threat.o, threat.flat), team);
    if (defended) return defended;
    // Not defending it (`defendRate`): it keeps its None plan for this Attack, and its own plans.
    ctx.memory.feintPlan = feint;
  } else ctx.memory.defencePlan = null;

  // A dagger coming: face the thrower and Block it (raised after the throw began, or it does not count).
  const dodge = dodgeThrow(ctx, state, self, enemies, aimAt);
  if (dodge) {
    ctx.memory.feintPlan = null;
    return dodge;
  }

  // An enemy Whirlwind (a hold or a Spin) it reads: hit it before it arms, interrupt the Spin, Block it, or step out of its way.
  const answer = answerWhirlwind(ctx, state, self, seen, enemies, aimAt, team);
  if (answer) return answer;

  // A Kick coming: stand still (it only knocks down a mover), and do not start anything else.
  const kickReach = ctx.tuning.ai.kickRange;
  const kicker = enemies.find(({ o, flat, level }) => level && isKickThreat(o.action) && flat <= kickReach);
  if (kicker && answersKick(ctx, kicker.i)) {
    ctx.memory.feintPlan = null;
    return aimAt(focused.o, focused.flat);
  }
  if (!kicker) ctx.memory.kickRead = null;

  const { o: target, i: targetIndex, flat: dist, level } = focused;
  const base = aimAt(target, dist);
  const toward: Vec2 = dist > 0 ? { x: (target.position.x - self.position.x) / dist, z: (target.position.z - self.position.z) / dist } : ZERO;
  const away: Vec2 = { x: -toward.x, z: -toward.z };
  const feint = playFeint(ctx, state.tick, self.action, base);
  if (feint) return feint;

  switch (self.action.kind) {
    case 'Attack':
      return pressOn(ctx, state, self, target, dist, toward, base, team);
    case 'Fall':
      // In the air with nothing to swing: keep the line it leapt on.
      return { ...base, move: self.air ? unit({ x: self.air.vx, z: self.air.vz }) : ZERO };
    case 'Stagger':
      // Its Attack was Blocked: shuffle back out of reach through the recoil, if it is minded to.
      if (self.action.cause === 'Blocked' && (ctx.skill.caution > 0 || ctx.skill.footwork > 0)) return { ...base, move: safeMove(ctx, state, self, away) };
      return base;
    case 'Idle':
      break;
    case 'Throw':
      // Its dagger still in the hand: keep the aim on the target as it moves.
      return level ? { ...base, ...throwAim(ctx, self, target, dist) } : base;
    default:
      return base; // let go of a Block; finish what it is doing
  }

  // An enemy in the air coming down on its level: meet the Landing.
  const meet = meetLanding(ctx, state, self, target, targetIndex, seen.tick, base);
  if (meet) return meet;

  // Disengaging from an enemy on another level (it got away up there, or the enemy did): hold its ground.
  if (!level && ctx.memory.tactic.mode === 'Disengage' && !ctx.memory.jumpRun && !target.airborne) return base;

  // An enemy on lower ground in reach of a jumping Attack: leap down at it.
  const below = target.y < self.y - LEVEL && (target.action.kind === 'Idle' || target.action.kind === 'Block');
  if (below && !ctx.memory.jumpRun && dist <= swingReach(ctx, self) + leapRange(ctx) && chance(ctx, ctx.skill.jumpAttackRate)) {
    const leap = leapAttack(ctx, state, self, target, dist, toward, base);
    if (leap) return leap;
  }

  if (!level || ctx.memory.jumpRun || jumpFirst(ctx, state, self, target)) {
    // Another level, or a Jump on the way: find the way there, looking where it walks (and starting nothing on the way).
    const way = approach(ctx, state, self, target);
    const { move } = way;
    return { ...IDLE_INTENT, ...way, face: move.x === 0 && move.z === 0 ? base.face : Math.atan2(move.x, move.z) };
  }

  // A Chain it held through Recovery: the next Attack starts now.
  const chained = ctx.memory.attackPlan;
  if (chained?.chain && chained.chainHeld) return startAttack(ctx, state.tick, self, target, dist, base, { direction: chained.chain });
  ctx.memory.attackPlan = null;

  const kick = kicks(ctx, state, target, dist, toward);
  if (kick) return { ...base, kick: true };

  if (toss(ctx, state, self, target, dist, toward)) return { ...base, ...throwAim(ctx, self, target, dist), throw: true };

  const spin = spinMoment(ctx, state, self, focused, enemies, mates, toward, base);
  if (spin) return spin;

  const myReach = swingReach(ctx, self);
  const theirReach = swingReach(ctx, target);
  const turn = turnOf(ctx, state.tick, self, team, toward, myReach);
  // Taking turns, it presses as often in its own window as the team would between them.
  const turns = ctx.memory.turn === true && team !== null ? team.on.length : 1;
  const aggression = ctx.skill.aggression * turns * (ctx.memory.tactic.mode === 'Pressure' ? 2.5 : ctx.memory.tactic.mode === 'Disengage' ? 0.2 : 1);

  if (ctx.skill.aggression > 0 && level) {
    // Its own Weapon Sheathed (it took over a Sheathed Fighter): Draw it (pressing attack Draws) once the enemy is near.
    if (self.sheathed && dist <= Math.max(myReach, theirReach) + SWING_IN + 1.5) return { ...base, attack: true, direction: 'Overhead' };
    // An enemy who cannot Block: no spacing or Feints, close in and swing (rolled once, like an opening, at `punish`).
    if (defenceless(target) && !turn.line && goesFor(ctx, targetIndex, seen.tick)) {
      if (dist <= myReach) return startAttack(ctx, state.tick, self, target, dist, base);
      if (dist <= myReach + SWING_IN) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true });
      return { ...base, ...approach(ctx, state, self, target) };
    }
  }

  // An opening, near enough to step in on: punish it (unless the AI never attacks, aggression 0).
  if (ctx.skill.aggression > 0 && isOpening(target.action) && dist <= myReach + SWING_IN && !turn.line && goesFor(ctx, targetIndex, seen.tick)) {
    const punish = { ...base, move: dist > myReach ? toward : ZERO };
    if (!ctx.memory.opening!.fits) return startAttack(ctx, state.tick, self, target, dist, punish, { swingIn: dist > myReach });
    // Only an opening its own Wind-up Releases inside; else space out, out of the counter.
    const direction = chooseDirection(ctx, self, target, dist, narrowLine(ctx, self));
    if (landsInTime(ctx, self, target, dist, direction)) return startAttack(ctx, state.tick, self, target, dist, punish, { swingIn: dist > myReach, direction });
    return { ...base, move: footwork(ctx, state, self, dist, toward, myReach, theirReach, team) };
  }

  // Its target's back turned on an ally: swing at it now (stepping in, if need be).
  if (turn.back && ctx.skill.aggression > 0 && level && dist <= myReach + SWING_IN) {
    return startAttack(ctx, state.tick, self, target, dist, dist > myReach ? { ...base, move: toward } : base, { swingIn: dist > myReach });
  }

  if (ctx.skill.footwork <= 0) {
    // The plain AI: walk straight in, attack in range, back off when crowded.
    if (dist > myReach) {
      // Mistimed Attack: swinging from out of range.
      if (!turn.wait && chance(ctx, aggression * ctx.skill.mistakeRate)) return startAttack(ctx, state.tick, self, target, dist, base);
      return { ...base, ...approach(ctx, state, self, target) };
    }
    if (dist < ctx.tuning.ai.retreatRange) return { ...base, move: retreat(ctx, state, self, away) };
    if (!turn.wait && chance(ctx, aggression)) return startAttack(ctx, state.tick, self, target, dist, base);
    return base;
  }

  // A hop to reposition: out of a pincer, round to its flank slot, or to its spacing.
  const hop = hopStep(ctx, state, self, enemies, focused, team, base);
  if (hop) return hop;

  // Far off: close in along the navmesh.
  const longer = Math.max(myReach, theirReach);
  if (dist > longer + SWING_IN + 1.5) return { ...base, ...approach(ctx, state, self, target) };

  // Meet an opponent walking into reach with an Attack already on the way.
  const closing = -(target.velocity.x * toward.x + target.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  if (target.action.kind === 'Idle' && closing > 0.5 && dist > myReach && dist <= myReach + SWING_IN && !turn.wait && chance(ctx, ctx.skill.preempt * 0.3)) {
    return startAttack(ctx, state.tick, self, target, dist, base, { swingIn: true });
  }

  // Leap in with an Overhead from out of reach.
  const notBusy = target.action.kind === 'Idle' || target.action.kind === 'Block';
  if (!self.air && notBusy && dist >= myReach + JUMP_FROM && dist <= myReach + leapRange(ctx) && !turn.wait && chance(ctx, ctx.skill.jumpAttackRate * (ctx.memory.tactic.mode === 'Disengage' ? 0.2 : 1))) {
    const leap = leapAttack(ctx, state, self, target, dist, toward, base);
    if (leap) return leap;
  }

  // Disengaging near a jump Link away from its enemy: take it, onto ground the enemy must Jump after it to.
  if (ctx.memory.tactic.mode === 'Disengage' && !self.air && !ctx.memory.jumpRun && ctx.skill.jumpEscapeRate > 0) {
    const escape = escapeLink(ctx, state, self, target);
    if (escape !== null && chance(ctx, ctx.skill.jumpEscapeRate)) {
      const { tuning: tn, arena } = world(ctx, state);
      const link = navMesh(arena, tn).links[escape] as JumpLink;
      ctx.memory.jumpRun = newJumpRun(ctx, state.tick, self, escape, link, true);
      const way = takeJump(ctx, state, self, escape, link);
      return { ...base, ...way, face: Math.atan2(way.move.x, way.move.z) };
    }
  }

  // Disengaging and crowded: hop back out of reach.
  if (ctx.memory.tactic.mode === 'Disengage' && !self.air && dist < theirReach + 0.2 && notBusy && chance(ctx, ctx.skill.jumpAttackRate * 0.5)) {
    const { tuning: tn, arena } = world(ctx, state);
    if (jumpIsSafe(arena, tn, { at: self.position, y: self.y, heading: away, holdTicks: 0 })) return { ...base, move: away, jump: true };
  }

  // From its spacing: step in and swing (or swing from where it stands, in reach), on its beat (`rhythm`) or at a coin flip every Tick.
  if (!turn.wait) {
    const beat = ctx.skill.rhythm > 0 ? beatOf(ctx) : null;
    if (beat?.timed) {
      // The pace the coin flip would press at here: its aggression in reach, less stepping in, none beyond.
      const pace = dist <= myReach ? aggression : dist <= myReach + SWING_IN ? aggression * 0.6 : 0;
      const done = beat.done + pace;
      ctx.memory.beat = { ...beat, done };
      // Its beat come, it swings (only this uses the beat up: an Attack for another reason keeps the pace it has spent).
      if (done >= beat.need && (pace > 0 || (beat.wild && chance(ctx, aggression)))) {
        ctx.memory.beat = null;
        if (dist <= myReach) return startAttack(ctx, state.tick, self, target, dist, base, { double: beat.double });
        if (dist <= myReach + SWING_IN) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true, double: beat.double });
        return startAttack(ctx, state.tick, self, target, dist, base);
      }
    } else {
      if (dist <= myReach && chance(ctx, aggression)) return startAttack(ctx, state.tick, self, target, dist, base);
      if (dist <= myReach + SWING_IN && chance(ctx, aggression * 0.6)) return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward }, { swingIn: true });
      if (dist > myReach + SWING_IN && chance(ctx, aggression * ctx.skill.mistakeRate)) return startAttack(ctx, state.tick, self, target, dist, base);
    }
  }

  return { ...base, move: footwork(ctx, state, self, dist, toward, myReach, theirReach, team) };
}

/** Once a Tick: notice being hit, and pick its tactic (and circling side) as the old one runs out. */
/**
 * The enemy it fights (`enemies` nearest first, never empty): one that swings or Kicks at it from within `reach`
 * becomes its focus for AGGRO_TICKS (the nearest such, if several); else it keeps its focus while that enemy is
 * standing and no other is SWITCH_MARGIN nearer, and otherwise takes its nearest. With `allies` and more than one
 * enemy, it rolls as it picks a new one (`teamwork`) to spread out: it takes the enemy its allies leave free
 * (`spreadPick`) instead of the nearest, and keeps it while none is SWITCH_MARGIN nearer than that one. Before that, it rolls
 * to gang up (`gangUp`): it takes the enemy most of its allies fight (`gangPick`) and follows the pack from then on, even
 * while another enemy swings at it.
 */
function chooseFocus(ctx: AiContext, state: SimState, self: FighterState, fighter: number, enemies: readonly Enemy[], reach: number, allies: readonly Ally[]): Enemy {
  const tick = state.tick;
  const spread = ctx.memory.focus?.spread ?? false;
  const attacker = enemies.find(({ o, flat, near }) => near && flat <= reach && (isThreat(o.action) || isKickThreat(o.action)) && aimedAt(o, self));
  // Ganging up, it stays on the pack's enemy (it still defends against any Attack that can reach it: `planDefence`).
  if (attacker && !ctx.memory.focus?.gang) {
    ctx.memory.focus = { fighter: attacker.i, until: tick + AGGRO_TICKS, spread };
    return attacker;
  }
  const nearest = enemies[0]!;
  const gang = ctx.memory.focus?.gang ?? false;
  const pick = gang ? gangPick(enemies, allies, ctx.memory.focus!.fighter) : spread ? spreadPick(state, self, fighter, enemies, allies) : nearest;
  const kept = ctx.memory.focus && enemies.find(({ i }) => i === ctx.memory.focus!.fighter);
  // Ganging up, it follows the pack: it keeps its focus only while that is the pack's (`gangPick` prefers it on a tie).
  if (kept && (tick < ctx.memory.focus!.until || (gang ? pick === kept : kept.dist <= pick.dist + SWITCH_MARGIN))) return kept;
  if (gang && kept) {
    ctx.memory.focus = { ...ctx.memory.focus!, fighter: pick.i };
    return pick;
  }
  const many = allies.length > 0 && enemies.length > 1;
  // Ganging up (`gangUp`) comes before spreading out, and draws nothing without it.
  if (many && chance(ctx, ctx.skill.gangUp)) {
    const chosen = gangPick(enemies, allies);
    ctx.memory.focus = { fighter: chosen.i, until: -1, spread: false, gang: true };
    return chosen;
  }
  const go = many && chance(ctx, ctx.skill.teamwork);
  const chosen = go ? spreadPick(state, self, fighter, enemies, allies) : nearest;
  ctx.memory.focus = { fighter: chosen.i, until: -1, spread: go };
  return chosen;
}

/**
 * The enemy to fight ganging up (`gangUp`): of `enemies` within SPREAD_RANGE of its own nearest, the one most of its `allies`
 * fight. An ally (as seen) fights the enemy it faces: the one whose bearing from it is nearest its facing, within GANG_FACING.
 * On a tie, `current` (its focus) if it is one of them, else the nearest.
 */
function gangPick(enemies: readonly Enemy[], allies: readonly Ally[], current = -1): Enemy {
  const on = new Map<number, number>();
  for (const { o } of allies) {
    let best = -1;
    let bestOff = GANG_FACING;
    for (const e of enemies) {
      const bearing = Math.atan2(e.o.position.x - o.position.x, e.o.position.z - o.position.z);
      const off = Math.abs(atan2Angle(bearing - o.facing));
      if (off < bestOff) {
        best = e.i;
        bestOff = off;
      }
    }
    if (best >= 0) on.set(best, (on.get(best) ?? 0) + 1);
  }
  const near = enemies[0]!.dist + SPREAD_RANGE;
  const count = (e: Enemy) => on.get(e.i) ?? 0;
  let chosen = enemies.find((e) => e.i === current && e.dist <= near) ?? enemies[0]!;
  for (const e of enemies) if (e.dist <= near && count(e) > count(chosen)) chosen = e;
  return chosen;
}

/**
 * The enemy to fight spreading out: its team (itself and `allies`, as seen) is shared out over `enemies` in Fighter-index
 * order, each taking, of the enemies within SPREAD_RANGE of its nearest, the one the fewest before it took (nearest
 * first on a tie). An enemy below LOW_HP of its max HP (its HP bar shows it), or the last standing, counts as free
 * however many took it. The same sharing for every one of the team, so each takes its own.
 */
function spreadPick(state: SimState, self: FighterState, fighter: number, enemies: readonly Enemy[], allies: readonly Ally[]): Enemy {
  const n = enemies.length;
  // Per enemy (as `enemies` orders them): how many of the team before it took it (-1: free, never counted), and how far this member is from it.
  const taken = n <= spreadTaken.length ? spreadTaken : (spreadTaken = new Int32Array(n * 2));
  const far = n <= spreadFar.length ? spreadFar : (spreadFar = new Float64Array(n * 2));
  for (let j = 0; j < n; j++) taken[j] = n === 1 || enemies[j]!.o.hp < LOW_HP * state.fighters[enemies[j]!.i]!.maxHp ? -1 : 0;
  /** The pick of a member standing at (`at`, `y`): of the enemies within SPREAD_RANGE of its nearest, the least taken, then the nearest, then the lowest index. */
  const pickOf = (at: Vec2, y: number): number => {
    let closest = Infinity;
    for (let j = 0; j < n; j++) {
      const e = enemies[j]!.o;
      const d = (far[j] = Math.hypot(e.position.x - at.x, e.position.z - at.z, e.y - y));
      if (d < closest) closest = d;
    }
    let best = -1;
    for (let j = 0; j < n; j++) {
      if (!(far[j]! <= closest + SPREAD_RANGE)) continue;
      if (best < 0) {
        best = j;
        continue;
      }
      const order = Math.max(0, taken[j]!) - Math.max(0, taken[best]!) || far[j]! - far[best]! || enemies[j]!.i - enemies[best]!.i;
      if (order < 0) best = j;
    }
    return best;
  };
  // In Fighter-index order (as `allies` is): only those before it have taken theirs when its own turn comes.
  for (const { o, i } of allies) {
    if (i > fighter) break;
    const best = pickOf(o.position, o.y);
    if (taken[best]! >= 0) taken[best]!++;
  }
  return enemies[pickOf(self.position, self.y)]!;
}

/**
 * Its team around `focused` as seen: the allies on it (each nearer it than any other enemy, in 3D, the lower index
 * on a tie), its own flank slot among them (FLANKS, ranked by Fighter index, about the mean bearing of the team from
 * the target), whether an ally on it is seen swinging, and whether the target faces one of them and not itself.
 */
function teamView(seen: Observation, self: FighterState, fighter: number, focused: Enemy, enemies: readonly Enemy[], allies: readonly Ally[]): TeamView {
  const t = focused.o;
  const nearestEnemy = (o: Sighting) => {
    let best = -1;
    let bestDist = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.o.position.x - o.position.x, e.o.position.z - o.position.z, e.o.y - o.y);
      if (d < bestDist) {
        best = e.i;
        bestDist = d;
      }
    }
    return best;
  };
  // How near each ally's nearest enemy is, is the same for every AI of the team acting on this Observation: worked out
  // once for them all (`nearestOf`), when its enemies are all of them as seen (not a Waiting Fighter's fewer).
  const shared = nearestOf(seen, self.team);
  const near = shared.enemies === enemies.length ? shared : null;
  const onIt = allies.filter(({ o, i }) => {
    if (!near) return nearestEnemy(o) === focused.i;
    if (Number.isNaN(near.dist[i]!)) nearest(seen, self.team, i, near);
    // Its target is the ally's nearest when none is nearer; where several are exactly as near, the first as it orders them.
    if (Math.hypot(t.position.x - o.position.x, t.position.z - o.position.z, t.y - o.y) !== near.dist[i]) return false;
    return !near.tied[i] || nearestEnemy(o) === focused.i;
  });
  const on = [fighter, ...onIt.map(({ i }) => i)].sort((a, b) => a - b);
  const rank = on.indexOf(fighter);
  let slot: number | null = null;
  if (on.length > 1) {
    const bearings = [self.position, ...onIt.map(({ o }) => o.position)].map((p) => Math.atan2(p.x - t.position.x, p.z - t.position.z));
    const mean = Math.atan2(bearings.reduce((a, b) => a + Math.sin(b), 0), bearings.reduce((a, b) => a + Math.cos(b), 0));
    // More than MAX_TEAM_SIZE on one target (a Big Battle's Fighter Pool): spaced evenly round it.
    slot = mean + (FLANKS[on.length]?.[rank] ?? ((rank + 0.5) / on.length - 0.5) * 2 * Math.PI);
  }
  const attacking = onIt.some(({ o }) => isThreat(o.action));
  const exposed = onIt.some(({ o }) => aimedAt(t, o)) && !aimedAt(t, self);
  return { allies, on, rank, slot, attacking, exposed };
}

/**
 * Whether its team lets it start an Attack this Tick. With allies standing, it rolls (`teamRoll`) to play its next
 * Attack as one of a team: then
 * it waits while an ally is in its swing line or an ally on its target is seen swinging; swings at once at a back
 * turned on an ally; and otherwise starts one from its spacing only in its own turn window (TURN_TICKS).
 */
function turnOf(ctx: AiContext, tick: number, self: FighterState, team: TeamView | null, toward: Vec2, myReach: number): Turn {
  if (!team || !teamRoll(ctx)) return FREE;
  const line = allyInLine(ctx, self, team, toward, myReach);
  const n = team.on.length;
  if (line) return { wait: true, line: true, back: false };
  if (team.attacking) return { wait: true, line: false, back: false };
  if (team.exposed) return { wait: false, line: false, back: true };
  const mine = n < 2 || (tick % TURN_TICKS < TURN_OPEN && Math.floor(tick / TURN_TICKS) % n === team.rank);
  return mine ? FREE : { wait: true, line: false, back: false };
}

/** Played as one of a team with an ally beside its line (where a Left or Right would sweep), it cuts along the line (an Overhead or a Thrust), not across it. */
function narrowLine(ctx: AiContext, self: FighterState): boolean {
  const v = ctx.view;
  return ctx.memory.turn === true && v !== null && allyInLine(ctx, self, v.team, v.toward, swingReach(ctx, self), 'Left');
}

/** Whether it plays its next Attack as one of a team: rolled at `teamwork` (once, kept in `turn` until it starts one). Only asked with allies standing. */
function teamRoll(ctx: AiContext): boolean {
  if (ctx.memory.turn === null) ctx.memory.turn = chance(ctx, ctx.skill.teamwork);
  return ctx.memory.turn;
}

/**
 * Whether an ally (where it is by now, carrying on as seen, or where it was seen: it may have stopped or turned back
 * since) stands where its blade would sweep in `direction` (any Direction: the narrowest, an Overhead's): within
 * LINE_MARGIN beyond `myReach`, and LINE_WIDE (a Left or Right, LINE_CLOSE for an ally within CROWD) or LINE_NARROW
 * (an Overhead or a Thrust, LINE_WIDE for an ally within CROWD: that close, one step puts it in the blade's way) of
 * the line `toward` its target.
 */
function allyInLine(ctx: AiContext, self: FighterState, team: TeamView, toward: Vec2, myReach: number, direction?: Direction): boolean {
  const sweeps = direction === 'Left' || direction === 'Right';
  const inLine = (x: number, z: number) => {
    const d = Math.hypot(x, z);
    const cos = Math.cos(d < CROWD ? (sweeps ? LINE_CLOSE : LINE_WIDE) : sweeps ? LINE_WIDE : LINE_NARROW);
    return d <= myReach + LINE_MARGIN && (d < 1e-6 || (x * toward.x + z * toward.z) / d > cos);
  };
  return team.allies.some(({ o }) => {
    const x = o.position.x - self.position.x;
    const z = o.position.z - self.position.z;
    return inLine(x + o.velocity.x * ctx.reactionTicks, z + o.velocity.z * ctx.reactionTicks) || inLine(x, z);
  });
}

/**
 * Whether it kites this tactic (`kite`): with daggers left and `target` within its own reach plus DISENGAGE_MARGIN, rolled
 * as it picks its tactic. Draws nothing without `kite`, daggers, or the target that close.
 */
function kites(ctx: AiContext, self: FighterState, target: Sighting): boolean {
  if (ctx.skill.kite <= 0 || self.daggers <= 0) return false;
  const flat = Math.hypot(target.position.x - self.position.x, target.position.z - self.position.z);
  return flat <= swingReach(ctx, target) + DISENGAGE_MARGIN && chance(ctx, ctx.skill.kite);
}

/** With `chase` (a Battle's Fighter holding an Attack Slot) it never Disengages: it keeps after its target. */
function think(ctx: AiContext, tick: number, self: FighterState, target: Sighting, chase = false): void {
  const { caution, pressure, footwork } = ctx.skill;
  const hurt = ctx.memory.lastHp >= 0 && self.hp < ctx.memory.lastHp;
  ctx.memory.lastHp = self.hp;
  // Just hit, or in its own Recovery: shaken, it lapses more readily for a while.
  if (ctx.skill.humanMistakes > 0 && (hurt || (self.action.kind === 'Attack' && self.action.phase === 'Recovery'))) ctx.memory.shaken = tick + LAPSE_TICKS;
  // Kiting with no daggers left: it closes in.
  if (ctx.memory.tactic.kite && self.daggers <= 0) ctx.memory.tactic = NEUTRAL;
  if (hurt && !chase && chance(ctx, caution)) {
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
    ctx.memory.strafe = { sign, until, flank, ...idleLife(ctx, tick), hop: chance(ctx, ctx.skill.jumpStep) };
  }
}

/**
 * A Battle's Waiting Fighter (no Attack Slot) with no promoted ally to fight: it walks to its spot on the waiting ring
 * round the nearest enemy Player's Fighter (`battle.ring.radius` out, on its own bearing from it), facing it, and stands
 * there until it is given a slot or demotes.
 */
function waitAtRing(ctx: AiContext, state: SimState, self: FighterState): Intent {
  let player: FighterState | null = null;
  let near = Infinity;
  for (const [i, o] of state.fighters.entries()) {
    if (!inDuel(o) || o.team === self.team || !bubblePlayer(state, i)) continue;
    const d = Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    if (d < near) [player, near] = [o, d];
  }
  if (!player) return IDLE_INTENT;
  const from = near > 1e-6 ? { x: (self.position.x - player.position.x) / near, z: (self.position.z - player.position.z) / near } : { x: 0, z: -1 };
  const { radius } = ctx.tuning.battle.ring;
  const to = { x: player.position.x + from.x * radius - self.position.x, z: player.position.z + from.z * radius - self.position.z };
  const face = Math.atan2(player.position.x - self.position.x, player.position.z - self.position.z);
  return { ...IDLE_INTENT, face, move: Math.hypot(to.x, to.z) > RING_ARRIVE ? (hasLava(world(ctx, state).arena) ? safeMove(ctx, state, self, unit(to)) : unit(to)) : ZERO };
}

/** Idle life for its next while of circling (`idleLife`, rolled with the side): a spacing of its own, maybe no circling, maybe a short pause first. */
function idleLife(ctx: AiContext, tick: number): Pick<Strafe, 'spacing' | 'still' | 'pause'> {
  if (!chance(ctx, ctx.skill.idleLife)) return { spacing: 0, still: false, pause: -1 };
  const spacing = random(ctx) * (SPACING_IN + SPACING_OUT) - SPACING_IN;
  const still = random(ctx) < LIFE_STILL;
  const pause = random(ctx) < LIFE_PAUSE ? tick + PAUSE_TICKS + Math.floor(random(ctx) * (PAUSE_TICKS + 1)) : -1;
  return { spacing, still, pause };
}

/**
 * When its next Attack from its spacing comes (`rhythm`, rolled once per Attack): the pace it needs, bell-shaped about
 * the coin flip's mean wait (BEAT_ROLLS uniforms), now and then with a pause first (BEAT_PAUSE), or as a double threat
 * (BEAT_DOUBLE); whether it swings from out of reach when it comes is the mistake. Not timed, the coin flip it was.
 */
function beatOf(ctx: AiContext): Beat {
  if (ctx.memory.beat) return ctx.memory.beat;
  if (!chance(ctx, ctx.skill.rhythm)) return (ctx.memory.beat = { timed: false, need: 0, done: 0, double: false, wild: false });
  let sum = 0;
  for (let k = 0; k < BEAT_ROLLS; k++) sum += random(ctx);
  let need = (sum / BEAT_ROLLS) * 2 * BEAT;
  if (random(ctx) < BEAT_PAUSE) need += BEAT * (1 + random(ctx));
  const double = random(ctx) < BEAT_DOUBLE;
  return (ctx.memory.beat = { timed: true, need, done: 0, double, wild: chance(ctx, ctx.skill.mistakeRate) });
}

/** Whether to go for the opening it sees on `fighter` (rolled once per opening, at `punish`). */
function goesFor(ctx: AiContext, fighter: number, seenTick: number): boolean {
  const o = ctx.memory.opening;
  const same = o && o.fighter === fighter && o.seen >= seenTick - 1;
  const go = same ? o.go : chance(ctx, ctx.skill.punish);
  const fits = same ? o.fits : chance(ctx, ctx.skill.punishFits);
  ctx.memory.opening = { fighter, seen: seenTick, go, fits };
  return go;
}

/**
 * Whether its own Attack in `direction` on `target`'s opening, pressed now (stepping in first if `dist` is beyond its
 * reach), Releases before the opening ends (`openingLeft`). The ends are counted as it saw the opening, Reaction Time
 * ago: the opponent needs as long to see its Wind-up coming as it took to see the opening.
 */
/** The phases of its own Attack in `direction`: its Weapon's, its Wind-up stretched by its `windUp` Mod (the Slow Quirk's). */
function ownTimings(ctx: AiContext, self: FighterState, direction: Direction): AttackTimings {
  return attackTimings(windUpTuning(ctx.tuning, windUpOf(self)), self.weapon, direction);
}

/** The phases of a seen Fighter's Attack in `direction`: its Weapon's, its Wind-up stretched by its `windUp` (a Slow enemy's or ally's). */
function seenTimings(ctx: AiContext, o: Sighting, direction: Direction): AttackTimings {
  return attackTimings(windUpTuning(ctx.tuning, o.windUp ?? 1), o.weapon, direction);
}

function landsInTime(ctx: AiContext, self: FighterState, target: Sighting, dist: number, direction: Direction): boolean {
  const { windUpEnd } = ownTimings(ctx, self, direction);
  const walk = Math.ceil(Math.max(0, dist - swingReach(ctx, self)) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
  return Math.max(windUpEnd, walk) <= openingLeft(ctx, target);
}

/** Ticks `o`, as seen, has left of its opening before it can act again, as its playhead shows (a Knockdown: long enough). */
function openingLeft(ctx: AiContext, o: Sighting): number {
  const a = o.action;
  if (a.kind === 'Attack') return seenTimings(ctx, o, a.direction).end - (a.chain?.tick ?? o.motionTick);
  if (a.kind === 'Kick') return kickTimings(ctx.tuning, o.weapon).end - o.motionTick + (a.landed ? 0 : (a.whiff ?? ctx.tuning.kick.whiffRecovery));
  if (a.kind === 'Stagger') {
    const motion = weaponMotion(ctx.tuning, o.weapon, staggerMotionName(ctx.tuning, o.weapon, a.cause, a.from));
    return (motion ? secondsToTicks(motion.duration) : 0) - o.motionTick;
  }
  return Infinity;
}

/**
 * Where to stand, circling: hovering at its spacing for the tactic, along the side it circles, never stepping somewhere
 * unsafe. Rolled to take a flank slot (`Strafe.flank`) with `team` on its target, it circles to its slot and stops
 * there instead, and it steers clear of any ally within CROWD.
 */
function footwork(ctx: AiContext, state: SimState, self: FighterState, dist: number, toward: Vec2, myReach: number, theirReach: number, team: TeamView | null = null): Vec2 {
  const { mode } = ctx.memory.tactic;
  // Pressing with a spin (`spinHold`), it keeps out of the range where only its shaft lands.
  const floor = spinAim(ctx, self) > 0 ? Math.max(...attacksOf(ctx, self).map((d) => ballBand(ctx, self, d).lo)) : 0;
  const spacing = spacingOf(ctx, myReach, theirReach, floor);
  // Idle life: a short pause, out of their reach.
  if (mode === 'Neutral' && state.tick < ctx.memory.strafe.pause && dist > theirReach) return ZERO;
  const radial = Math.max(-1, Math.min(1, (dist - spacing) * 2.5));
  let side = ctx.memory.strafe.still ? 0 : ctx.memory.strafe.sign * ctx.skill.footwork * (mode === 'Pressure' ? 0.5 : 1);
  const tangent = (s: number): Vec2 => ({ x: -toward.z * s, z: toward.x * s });
  const flank = team !== null && ctx.memory.strafe.flank;
  if (flank && team.slot !== null) {
    // To its slot: a positive side turns its bearing from the target up.
    const off = team.slot - Math.atan2(-toward.x, -toward.z);
    side = Math.max(-1, Math.min(1, atan2Angle(off) * 2));
    if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) side = 0;
  } else if (side !== 0 && !safe(ctx, state, self, unit(tangent(side)))) {
    side = -side;
    ctx.memory.strafe = { ...ctx.memory.strafe, sign: -ctx.memory.strafe.sign };
  }
  const t = tangent(side);
  const m = { x: toward.x * radial + t.x, z: toward.z * radial + t.z };
  if (flank) {
    for (const { o } of team.allies) {
      const dx = self.position.x - o.position.x;
      const dz = self.position.z - o.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6 && d < CROWD) {
        m.x += (dx / d) * (1 - d / CROWD) * 2;
        m.z += (dz / d) * (1 - d / CROWD) * 2;
      }
    }
  }
  const len = Math.hypot(m.x, m.z);
  if (len < 0.15) return ZERO;
  return safeMove(ctx, state, self, len > 1 ? { x: m.x / len, z: m.z / len } : m);
}

/** How far (m) from its target it hovers, for its tactic (and in Neutral, its idle life's spacing). */
function spacingOf(ctx: AiContext, myReach: number, theirReach: number, floor = 0): number {
  const { mode } = ctx.memory.tactic;
  const longer = Math.max(myReach, theirReach);
  // Outreached by its own Weapon, it stands in its reach and out of theirs; else just outside the longer reach.
  const poke = myReach > theirReach + 0.2 ? myReach - 0.1 : longer + HOVER_MARGIN;
  if (mode === 'Pressure') return Math.max((ctx.tuning.ai.retreatRange + myReach) / 2, floor);
  return mode === 'Disengage' ? longer + DISENGAGE_MARGIN : ctx.memory.strafe.spacing === 0 ? poke : poke + ctx.memory.strafe.spacing;
}

/** Where it pitches its look: at the chest of `o` (lower when it crouches, the floor when it lies in a Knockdown), so its blows reach it. */
function aim(ctx: AiContext, self: FighterState, o: Sighting, flat: number): number {
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  const theirs = o.action.kind === 'Knockdown' ? LYING_AIM * (o.size?.height ?? 1) : AIM_HEIGHT * (o.size?.height ?? 1) * (1 - crouchDrop * o.crouch);
  const mine = AIM_HEIGHT * (self.size?.height ?? 1) * (1 - crouchDrop * self.crouch);
  return Math.atan2(o.y + theirs - (self.y + mine), Math.max(flat, 0.5));
}

/**
 * Its route to `target` (Links, from where it stands), re-planned when either changes surface or every REPATH_TICKS;
 * null when they share a Walk Surface, either is off the navmesh, it is in the air, or there is no way. It follows jump
 * Links held no longer than its `jumpNav` (none while Slowed, as a Slowed Jump falls short), except one it just gave up on.
 * A Battle's open field (it has a Crowd and no Walls) has no ledges or Links: it walks straight there, and never builds a navmesh
 * for the field's thousands of Walk Surfaces. A hand-built Battle map (Walls, no jump Links) is routed like any Arena.
 */
function routeTo(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint): readonly number[] | null {
  if (!routesOnNavMesh(ctx.tuning, state)) {
    ctx.memory.route = null;
    return null;
  }
  const { tuning: tn, arena } = world(ctx, state);
  const me = { x: self.position.x, z: self.position.z, y: self.y };
  const it = { x: target.position.x, z: target.position.z, y: target.y };
  const from = navPolygon(arena, tn, me);
  const to = navPolygon(arena, tn, it);
  if (from < 0 || to < 0 || from === to || self.air) {
    if (from === to) ctx.memory.route = null;
    return null;
  }
  const r = ctx.memory.route;
  if (!r || r.from !== from || r.to !== to || state.tick - r.at >= REPATH_TICKS) {
    ctx.memory.failedJumps = ctx.memory.failedJumps.filter((f) => state.tick - f.at < JUMP_RETRY);
    const { jumpNav } = ctx.skill;
    const options: PathOptions = { jumps: jumpNav >= 0 && !self.slow, maxJumpHold: jumpNav, exclude: ctx.memory.failedJumps.map((f) => f.link) };
    ctx.memory.route = { from, to, at: state.tick, links: findPath(arena, tn, me, it, options) };
  }
  return ctx.memory.route!.links;
}

/** Whether the next Link of its route to `target` is a jump Link. */
function jumpFirst(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint): boolean {
  const first = routeTo(ctx, state, self, target)?.[0];
  if (first === undefined) return false;
  const { tuning: tn, arena } = world(ctx, state);
  return navMesh(arena, tn).links[first]!.kind === 'jump';
}

/**
 * Which way to walk to `target` (and when to Jump): straight at it on the same Walk Surface (or off the navmesh),
 * else towards the next corner of its route there, or through the jump Link its route takes next (`takeJump`); with
 * no way there, as near as it safely can.
 */
function approach(ctx: AiContext, state: SimState, self: FighterState, target: Waypoint): Pick<Intent, 'move' | 'jump' | 'jumpHeld'> {
  const { tuning: tn, arena } = world(ctx, state);
  const run = ctx.memory.jumpRun;
  if (run?.escape && run.stage !== 'Fly') return takeJump(ctx, state, self, run.link, navMesh(arena, tn).links[run.link] as JumpLink);
  const links = routeTo(ctx, state, self, target);
  const first = links?.[0] === undefined ? undefined : navMesh(arena, tn).links[links[0]]!;
  if (first?.kind === 'jump') {
    // Its enemy in the air may be on its way here: wait to see where it lands, rather than both taking the Links at once
    // and swapping levels, again and again. The wait does not count against the run.
    if (target.airborne) {
      if (run && run.link === links![0]) ctx.memory.jumpRun = { ...run, deadline: run.deadline + 1 };
      return { move: ZERO };
    }
    return takeJump(ctx, state, self, links![0]!, first);
  }
  if (ctx.memory.jumpRun?.stage !== 'Fly') ctx.memory.jumpRun = null;
  const goal = links ? steer(arena, tn, links, self.position, target.position) : target.position;
  const move = unit({ x: goal.x - self.position.x, z: goal.z - self.position.z });
  // No way there it can take: go as near as it safely can, never off a ledge or into Lava or Water.
  return { move: ctx.memory.route && !ctx.memory.route.links ? safeMove(ctx, state, self, move) : move };
}

/**
 * Carry out jump Link `id` (`link`): walk to the run-up point RUNUP behind its takeoff, then run in along its heading
 * and press Jump as it reaches the takeoff (holding it while it flies: `flying`). Pushed off the line (or past the
 * takeoff), it lines up again; not airborne in time, it gives up on the Link (`giveUpJump`).
 */
function takeJump(ctx: AiContext, state: SimState, self: FighterState, id: number, link: JumpLink): Pick<Intent, 'move' | 'jump' | 'jumpHeld'> {
  const { takeoff, heading } = link;
  const runup = { x: takeoff.x - heading.x * RUNUP, z: takeoff.z - heading.z * RUNUP };
  const toRunup = { x: runup.x - self.position.x, z: runup.z - self.position.z };
  let run = (ctx.memory.jumpRun?.link === id && ctx.memory.jumpRun.stage !== 'Fly' ? ctx.memory.jumpRun : null) ?? newJumpRun(ctx, state.tick, self, id, link, false);
  if (state.tick > run.deadline) {
    giveUpJump(ctx, state.tick, id);
    return { move: ZERO };
  }
  const off = { x: self.position.x - takeoff.x, z: self.position.z - takeoff.z };
  const along = off.x * heading.x + off.z * heading.z;
  const across = Math.abs(off.x * heading.z - off.z * heading.x);
  if (run.stage === 'RunIn' && (along > JITTER_POS || across > LINED_UP)) run = { ...run, stage: 'LineUp' };
  if (run.stage === 'LineUp') {
    if (Math.hypot(toRunup.x, toRunup.z) > LINED_UP) {
      ctx.memory.jumpRun = run;
      return { move: unit(toRunup) };
    }
    run = { ...run, stage: 'RunIn' };
  }
  if (along >= -TAKEOFF_SHORT) {
    ctx.memory.jumpRun = { ...run, stage: 'Fly', flew: state.tick };
    return { move: heading, jump: true, jumpHeld: link.holdTicks > 0 };
  }
  ctx.memory.jumpRun = run;
  return { move: heading };
}

/** A new run at jump Link `id`, from lining up: it has until it could have walked to the run-up point, and JUMP_PATIENCE more, to get airborne. */
function newJumpRun(ctx: AiContext, tick: number, self: FighterState, id: number, link: JumpLink, escape: boolean): JumpRun {
  const { takeoff, heading } = link;
  const far = Math.hypot(takeoff.x - heading.x * RUNUP - self.position.x, takeoff.z - heading.z * RUNUP - self.position.z);
  return { link: id, stage: 'LineUp', deadline: tick + Math.ceil(far / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS)) + JUMP_PATIENCE, flew: -1, escape };
}

/**
 * A jump Link out of the Walk Surface it stands on to get away from `target` by (an id), or null: held no longer
 * than its `jumpNav`, onto another Walk Surface than the target's, taking off within ESCAPE_NEAR, further from the
 * target than it stands and heading away from it. The nearest takeoff; ties go to the lower id.
 */
function escapeLink(ctx: AiContext, state: SimState, self: FighterState, target: Sighting): number | null {
  // No Battle has jump Links: the open field has no Links at all (`routeTo`), a Battle map no jump Links (`jumpLinks: false`).
  if (state.crowd) return null;
  const { tuning: tn, arena } = world(ctx, state);
  const mesh = navMesh(arena, tn);
  const from = navPolygon(arena, tn, { x: self.position.x, z: self.position.z, y: self.y });
  if (from < 0) return null;
  const theirs = navPolygon(arena, tn, { x: target.position.x, z: target.position.z, y: target.y });
  const fromThem = (p: Vec2) => Math.hypot(p.x - target.position.x, p.z - target.position.z);
  let best: number | null = null;
  let bestDist = Infinity;
  for (const id of mesh.out[from]!) {
    const l = mesh.links[id]!;
    if (l.kind !== 'jump' || l.holdTicks > ctx.skill.jumpNav || l.to === theirs || ctx.memory.failedJumps.some((f) => f.link === id)) continue;
    const d = Math.hypot(l.takeoff.x - self.position.x, l.takeoff.z - self.position.z);
    const away = l.heading.x * (l.takeoff.x - target.position.x) + l.heading.z * (l.takeoff.z - target.position.z) > 0;
    if (d > ESCAPE_NEAR || !away || fromThem(l.takeoff) <= fromThem(self.position) || d >= bestDist) continue;
    best = id;
    bestDist = d;
  }
  return best;
}

/**
 * Meet the Landing of `target` seen in the air (rolled once per time in the air, at `landingPunish`): predict where
 * it comes down from what was seen of it (`jumpArcFrom`, carrying on as it moved, with no more boost), and if that is
 * on its level and it can walk to LANDING_INSIDE within its reach of it before then, go there facing it and press
 * an Overhead timed to Release as the target lands. Null when it does not.
 */
function meetLanding(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, targetIndex: number, seenTick: number, base: Intent): Intent | null {
  if (!target.airborne || target.airStart === null || ctx.skill.landingPunish <= 0 || self.air) return null;
  if (ctx.memory.landing?.fighter !== targetIndex || ctx.memory.landing.airStart !== target.airStart) {
    ctx.memory.landing = { fighter: targetIndex, airStart: target.airStart, go: chance(ctx, ctx.skill.landingPunish) };
  }
  if (!ctx.memory.landing.go) return null;
  const { walkSpeed } = ctx.tuning.fighter;
  const air = { vx: target.velocity.x / TICK_SECONDS, vz: target.velocity.z / TICK_SECONDS, vy: target.rise / TICK_SECONDS, peakY: target.y, ticks: 0, jumped: true };
  const { tuning: tn, arena } = world(ctx, state);
  const arc = jumpArcFrom(arena, tn, { at: target.position, y: target.y, air, move: { x: air.vx / walkSpeed, z: air.vz / walkSpeed } });
  const lands = arc.lands;
  if (!lands || Math.abs(lands.y - self.y) >= LEVEL) return null;
  const landTick = seenTick + arc.ticks;
  const windUp = ownTimings(ctx, self, 'Overhead').windUpEnd;
  const pressAt = landTick - windUp - 1;
  if (state.tick > landTick) return null;
  const face = Math.atan2(lands.x - self.position.x, lands.z - self.position.z);
  const toward = { x: Math.sin(face), z: Math.cos(face) };
  const flat = Math.hypot(lands.x - self.position.x, lands.z - self.position.z);
  const stand = swingReach(ctx, self) - LANDING_INSIDE;
  const spot = { x: lands.x - toward.x * stand, z: lands.z - toward.z * stand };
  const walk = Math.hypot(spot.x - self.position.x, spot.z - self.position.z) / (walkSpeed * TICK_SECONDS);
  if (state.tick < pressAt && walk > landTick - state.tick) return null;
  const aimed = { ...base, face, pitch: aim(ctx, self, { ...target, position: lands, y: lands.y, airborne: false }, Math.max(flat, stand)) };
  if (state.tick >= pressAt && self.action.kind === 'Idle') return startAttack(ctx, state.tick, self, target, flat, aimed, { direction: 'Overhead', timed: true });
  const step = Math.abs(flat - stand) < 0.05 ? ZERO : unit({ x: spot.x - self.position.x, z: spot.z - self.position.z });
  return { ...aimed, move: safeMove(ctx, state, self, step) };
}

/** Give up on jump Link `id` on Tick `tick`: forget it, and leave it out of its routes for a while. */
function giveUpJump(ctx: AiContext, tick: number, id: number): void {
  ctx.memory.jumpRun = null;
  ctx.memory.route = null;
  ctx.memory.failedJumps = [...ctx.memory.failedJumps.filter((f) => tick - f.at < JUMP_RETRY), { link: id, at: tick }];
}

/**
 * In the air on a jump Link: keep walking along its heading and hold Jump for its hold, starting nothing (it may still
 * Block). Back on the ground it is done, and re-plans from wherever it landed; if the press never took it off, it gives up on the Link.
 */
function flying(ctx: AiContext, state: SimState, self: FighterState, intent: Intent): Intent {
  const run = ctx.memory.jumpRun;
  if (!run || run.stage !== 'Fly' || state.tick === run.flew) return intent;
  if (!self.air) {
    if (state.tick === run.flew + 1) giveUpJump(ctx, state.tick, run.link);
    else {
      ctx.memory.jumpRun = null;
      ctx.memory.route = null;
    }
    return intent;
  }
  const { tuning: tn, arena } = world(ctx, state);
  const link = navMesh(arena, tn).links[run.link] as JumpLink;
  return { ...intent, move: link.heading, jump: false, jumpHeld: state.tick - run.flew < link.holdTicks, attack: false, kick: false, throw: false };
}

/**
 * The moment for a Whirlwind of its own (`whirlwindRate`): Idle on the ground, drawn, level with its focus, with a Weapon that
 * can, two or more enemies within its reach + WHIRL_NEAR (or its focus there, down or Staggered), no ally within its reach +
 * WHIRL_ALLY of any point of the straight drive (a teammate in the way would be Staggered), and safe ground along the whole drive toward its focus
 * (along its facing when the focus stands on its spot: `driveClear`). Then, at `whirlwindRate` per Tick, it begins the hold, to a
 * side drawn once. With only its focus standing in reach, it spins at it too, at `whirlwindAlone` (rolled once that moment
 * comes, after `whirlwindRate`). No random number is drawn before the last tests, so an AI that never Whirlwinds draws nothing.
 */
function spinMoment(ctx: AiContext, state: SimState, self: FighterState, focused: Enemy, enemies: readonly Enemy[], mates: readonly Ally[], toward: Vec2, base: Intent): Intent | null {
  if (ctx.skill.whirlwindRate <= 0 || self.action.kind !== 'Idle' || self.air || self.sheathed || !focused.level || !canWhirlwind(ctx.tuning, self.weapon)) return null;
  const myReach = swingReach(ctx, self);
  const within = myReach + WHIRL_NEAR;
  const down = focused.flat <= within && (focused.o.action.kind === 'Knockdown' || focused.o.action.kind === 'Stagger');
  // A lone enemy standing in reach: only a Showoff spins at it (`whirlwindAlone`, rolled after the rest).
  const alone = !down && enemies.filter((e) => e.level && e.flat <= within).length < 2;
  if (alone && (ctx.skill.whirlwindAlone <= 0 || focused.flat > within)) return null;
  // With its focus on its own spot it has no direction: the drive goes along its facing.
  const dir = toward.x === 0 && toward.z === 0 ? { x: Math.sin(self.facing), z: Math.cos(self.facing) } : toward;
  if (!driveClear(ctx, state, self, dir, mates)) return null;
  if (!chance(ctx, ctx.skill.whirlwindRate)) return null;
  if (alone && !chance(ctx, ctx.skill.whirlwindAlone)) return null;
  return { ...base, whirlwind: true, direction: random(ctx) < 0.5 ? 'Left' : 'Right' };
}

/**
 * Whether a Whirlwind driving along `dir` (a unit vector) for its whole length is clear: safe ground all the way (`pathIsSafe`)
 * and no teammate (`mates`) within its reach + WHIRL_ALLY of any point of the straight drive.
 */
function driveClear(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2, mates: readonly Ally[]): boolean {
  const drive = ctx.tuning.whirlwind.driveSpeed * whirlwindTimings(ctx.tuning).spinTicks * TICK_SECONDS;
  const allyWithin = swingReach(ctx, self) + WHIRL_ALLY;
  for (const { o } of mates) {
    const rx = o.position.x - self.position.x;
    const rz = o.position.z - self.position.z;
    const along = Math.min(drive, Math.max(0, rx * dir.x + rz * dir.z));
    if (Math.hypot(rx - dir.x * along, rz - dir.z * along) <= allyWithin) return false;
  }
  const { tuning: tn, arena } = world(ctx, state);
  return pathIsSafe(arena, tn, self.position, self.y, dir, drive);
}

/**
 * Its own Whirlwind, once begun (null when it has none, or in its Recovery, which it plays as any). Wind-up: it checks its drive
 * along its facing (`driveClear`) every Tick, as the Spin's heading is its facing on the Tick it lets go. Unarmed and not clear, it
 * lets go (the hold is cancelled). Armed and clear, it lets go (a Spin). Armed and not clear, it keeps holding and turns to the first
 * of its focus, a quarter turn either way and back whose drive is clear (none: its focus), letting go anyway after SPIN_WAIT Ticks
 * armed. It never Attacks, Blocks, Kicks, throws, Crouches or Jumps. Spin: it steers (`spinSteer`) and does nothing else.
 */
function ownWhirlwind(ctx: AiContext, state: SimState, self: FighterState, focused: Enemy, aimAt: (o: Sighting, flat: number) => Intent, enemies: readonly Enemy[], mates: readonly Ally[]): Intent | null {
  const a = self.action;
  if (a.kind !== 'Whirlwind') return null;
  if (a.phase === 'Wind-up') {
    const dist = focused.flat;
    const toward: Vec2 = dist > 0 ? { x: (focused.o.position.x - self.position.x) / dist, z: (focused.o.position.z - self.position.z) / dist } : ZERO;
    const aim = aimAt(focused.o, dist);
    // Unarmed, it is still turning to its focus: judge the drive it will face (its focus bearing), not the bearings it sweeps past.
    const facing = a.armed ? self.facing : (aim.face ?? self.facing);
    const clear = driveClear(ctx, state, self, { x: Math.sin(facing), z: Math.cos(facing) }, mates);
    if (!a.armed) {
      return clear ? { ...aim, whirlwind: true, move: dist > swingReach(ctx, self) ? safeMove(ctx, state, self, toward) : ZERO } : { ...aim, whirlwind: false };
    }
    if (clear || a.ticks - whirlwindTimings(ctx.tuning).armTicks >= SPIN_WAIT) return { ...aim, whirlwind: false, move: dist > swingReach(ctx, self) ? safeMove(ctx, state, self, toward) : ZERO };
    const bearing = aim.face ?? self.facing;
    const turn = [bearing, bearing + Math.PI / 2, bearing - Math.PI / 2, bearing + Math.PI].find((f) => driveClear(ctx, state, self, { x: Math.sin(f), z: Math.cos(f) }, mates));
    return { ...aim, whirlwind: true, face: turn ?? bearing };
  }
  if (a.phase === 'Spin') return { ...IDLE_INTENT, face: spinSteer(ctx, state, self, a.heading ?? 0, enemies, mates) };
  return null;
}

/**
 * An enemy Whirlwind it answers (`whirlwindRead`), as seen Reaction Time ago, while it is Idle or Blocking: the nearest enemy
 * on a near level holding one within its reach + WHIRL_CLEAR + 1, or Spinning within its reach + WHIRL_WATCH, rolled once per
 * phase (`whirlReads`). Seeing a hold, it Attacks if that lands before it can arm, else backs out beyond reach + WHIRL_CLEAR.
 * Seeing a Spin, it interrupts it with a Thrust or a dagger that lands before the blade can reach it, else Blocks the mirrored
 * side once the blade is within WHIRL_BLOCK, else steps away. Never a Jump or a Crouch. Played as one of a team it rolls its turn
 * as any Attack does (`turnOf`), so `keepClear` guards its swing, and it starts no Attack with an ally in the swing line.
 * Null: nothing to answer.
 */
function answerWhirlwind(ctx: AiContext, state: SimState, self: FighterState, seen: Observation, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent, team: TeamView | null): Intent | null {
  if (ctx.skill.whirlwindRead <= 0 || self.sheathed || (self.action.kind !== 'Idle' && self.action.kind !== 'Block')) return null;
  // A roll is kept only while its spinner is still in a Whirlwind (as seen).
  if (ctx.memory.whirlReads.length > 0) {
    ctx.memory.whirlReads = ctx.memory.whirlReads.filter((r) => {
      const a = seen.fighters[r.fighter]?.action;
      return a?.kind === 'Whirlwind' && a.phase !== 'Recovery';
    });
  }
  const spinner = enemies.find(({ o, flat, near }) => {
    const a = o.action;
    if (!near || a.kind !== 'Whirlwind') return false;
    const reach = swingReach(ctx, o);
    return a.phase === 'Wind-up' ? flat <= reach + WHIRL_CLEAR + 1 : a.phase === 'Spin' && flat <= reach + WHIRL_WATCH;
  });
  if (!spinner || spinner.o.action.kind !== 'Whirlwind') return null;
  const spin = spinner.o.action;
  if (spin.phase !== 'Wind-up' && spin.phase !== 'Spin') return null;
  const since = seen.tick - spin.ticks;
  const rolled = ctx.memory.whirlReads.find((r) => r.fighter === spinner.i);
  let read = rolled?.read ?? false;
  if (rolled?.phase !== spin.phase || rolled.since !== since) {
    // It reads it (`whirlwindRead`) and defends at all (`defendRate`, drawing nothing at 1).
    read = chance(ctx, ctx.skill.whirlwindRead) && chance(ctx, ctx.skill.defendRate);
    ctx.memory.whirlReads = [...ctx.memory.whirlReads.filter((r) => r.fighter !== spinner.i), { fighter: spinner.i, phase: spin.phase, since, read }].sort((x, y) => x.fighter - y.fighter);
  }
  if (!read) return null;

  ctx.memory.feintPlan = null;
  const { o, flat: dist } = spinner;
  const R = swingReach(ctx, o);
  const myReach = swingReach(ctx, self);
  const base = aimAt(o, dist);
  const toward: Vec2 = dist > 0 ? { x: (o.position.x - self.position.x) / dist, z: (o.position.z - self.position.z) / dist } : ZERO;
  const away: Vec2 = { x: -toward.x, z: -toward.z };

  if (spin.phase === 'Wind-up') {
    // Ticks from now before it can arm: its Attack must Release (about half through) before that. `timed`: no Feint to spoil it.
    const left = whirlwindTimings(ctx.tuning).armTicks - spin.ticks - ctx.reactionTicks;
    const direction = chooseDirection(ctx, self, o, dist, narrowLine(ctx, self));
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
    const walk = Math.ceil(Math.max(0, dist - myReach) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
    if (Math.max(windUpEnd, walk) + Math.ceil((releaseEnd - windUpEnd) / 2) < left && !turnOf(ctx, state.tick, self, team, toward, myReach).line) {
      return startAttack(ctx, state.tick, self, o, dist, dist > myReach ? { ...base, move: toward } : base, { swingIn: dist > myReach, direction, timed: true });
    }
    if (dist <= R + WHIRL_CLEAR) return { ...base, move: retreat(ctx, state, self, away) };
    return base;
  }

  // A Spin: how many Ticks before the blade can reach it, the spinner driving along its heading (less than full speed when not at it).
  const heading = spin.heading ?? 0;
  const closing = Math.max(0.3, Math.sin(heading) * -toward.x + Math.cos(heading) * -toward.z);
  const reachIn = dist <= R ? 0 : (dist - R) / (ctx.tuning.whirlwind.driveSpeed * TICK_SECONDS * closing);
  if (attacksOf(ctx, self).includes('Thrust') && dist <= myReach + THRUST_REACH && dist > R && !turnOf(ctx, state.tick, self, team, toward, myReach + THRUST_REACH).line) {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, 'Thrust');
    if (windUpEnd + Math.ceil((releaseEnd - windUpEnd) / 2) + ctx.reactionTicks < reachIn) return startAttack(ctx, state.tick, self, o, dist, base, { direction: 'Thrust', timed: true });
  }
  // A dagger only from an AI that throws at all (`throwRate` above 0: the NoDaggers Quirk sets it to 0).
  if (ctx.skill.throwRate > 0 && self.daggers > 0 && dist > R + 1 && dist <= ctx.tuning.ai.throwRange && clearLine(ctx, state, self, o) && throwTimings(ctx.tuning, self.weapon).windUpEnd + ctx.reactionTicks < reachIn) {
    ctx.memory.aimError = 0;
    return { ...base, ...throwAim(ctx, self, o, dist), throw: true };
  }
  if (dist <= R + WHIRL_BLOCK) return { ...base, block: true, direction: mirrorDirection(spin.direction) };
  return { ...base, move: retreat(ctx, state, self, away) };
}

/**
 * Where a Spin steers its drive (a yaw): toward the enemies on its level within SPIN_LOOK (each weighted by 1 / its distance, at
 * least 1 m) and away from the allies there (1.5 times as hard); no pull keeps the `heading`. A steer is kept only if the ground
 * SPIN_AHEAD along it is safe; else the first safe of the heading, a quarter turn either way, and back (none: the heading).
 */
function spinSteer(ctx: AiContext, state: SimState, self: FighterState, heading: number, enemies: readonly Enemy[], mates: readonly Ally[]): number {
  let x = 0;
  let z = 0;
  const pull = (o: Sighting, flat: number, k: number) => {
    const u = unit({ x: o.position.x - self.position.x, z: o.position.z - self.position.z });
    x += (k * u.x) / Math.max(1, flat);
    z += (k * u.z) / Math.max(1, flat);
  };
  for (const e of enemies) if (e.level && e.flat <= SPIN_LOOK) pull(e.o, e.flat, 1);
  for (const al of mates) {
    const flat = Math.hypot(al.o.position.x - self.position.x, al.o.position.z - self.position.z);
    if (flat <= SPIN_LOOK && Math.abs(al.o.y - self.y) < LEVEL) pull(al.o, flat, -1.5);
  }
  const chosen = Math.hypot(x, z) < 1e-6 ? heading : Math.atan2(x, z);
  const { tuning: tn, arena } = world(ctx, state);
  for (const f of [chosen, heading, heading + Math.PI / 2, heading - Math.PI / 2, heading + Math.PI]) {
    if (pathIsSafe(arena, tn, self.position, self.y, { x: Math.sin(f), z: Math.cos(f) }, SPIN_AHEAD)) return f;
  }
  return heading;
}

/** Whether a step along `dir` (a unit vector) keeps it on safe ground: no ledge, no Lava or Water, no higher ground in the way. */
function safe(ctx: AiContext, state: SimState, self: FighterState, dir: Vec2): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  return stepIsSafe(arena, tn, self.position, self.y, dir);
}

/**
 * `intent` with the last guard against Lava, on a Delver Floor that has some, for every path that returns a raw walk (a step in on
 * its target, a route's corner, the waiting ring) and against what moves a body that gives no move at all (the other Fighters'
 * capsules push it apart): on the ground, within EDGE_KEEP of Lava its move loses the part that goes toward it, and
 * within EDGE_NEAR it steps inboard. In the air (`airKeep`) it steers its flight off a deadly landing. Not in a jump Link's run-up or flight.
 * Elsewhere (a Battle, a Duel, a Floor with no Lava) the intent is returned as it is: a Duel's edges are the fight.
 */
function edgeKeep(ctx: AiContext, state: SimState, self: FighterState, intent: Intent): Intent {
  if (ctx.memory.jumpRun || !parseFloorArena(state.arena)) return intent;
  const { tuning: tn, arena } = world(ctx, state);
  if (!hasLava(arena)) return intent;
  if (self.air) return airKeep(arena, tn, self, self.air, intent);
  const { stepUp } = tn.fall;
  const deadlyAt = (x: number, z: number): boolean => {
    const g = groundBelow(arena, x, z, self.y + stepUp);
    return g !== null && deadlyGround(arena, x, z, g.y) === 'Lava';
  };
  const ring = (r: number): Vec2 | null => {
    let hx = 0;
    let hz = 0;
    for (const [dx, dz] of EDGE_DIRS) {
      if (deadlyAt(self.position.x + dx * r, self.position.z + dz * r)) {
        hx += dx;
        hz += dz;
      }
    }
    const len = Math.hypot(hx, hz);
    return len < 1e-9 ? null : { x: hx / len, z: hz / len };
  };
  const away = ring(EDGE_KEEP);
  if (!away) return intent;
  let { x, z } = intent.move;
  const out = x * away.x + z * away.z;
  if (out > 0) {
    x -= away.x * out;
    z -= away.z * out;
  }
  const near = ring(EDGE_NEAR);
  if (near) {
    x -= near.x * EDGE_NUDGE;
    z -= near.z * EDGE_NUDGE;
  }
  if (x === intent.move.x && z === intent.move.z) return intent;
  return { ...intent, move: { x, z } };
}

/**
 * In the air (a hop, a leap, a walk or a shove off a ledge): when its flight, steered along `intent.move`, comes down deadly (on
 * Lava, or never landing), the move steered along the first of these that lands safely instead: its flight's own heading, then each
 * of EDGE_DIRS nearest `intent.move` first. A Fighter that stopped steering mid-hop to Block came down short in a lava river. Its
 * other inputs (a Block, an Attack) it keeps. With no safe way, `intent` as it is.
 */
function airKeep(arena: ArenaGeometry, tn: TuningData, self: FighterState, air: Airborne, intent: Intent): Intent {
  const lands = (move: Vec2) => !jumpArcFrom(arena, tn, { at: self.position, y: self.y, air, move }).deadly;
  if (lands(intent.move)) return intent;
  const m = intent.move;
  const flight = Math.hypot(air.vx, air.vz) > 1e-6 ? [unit({ x: air.vx, z: air.vz })] : [];
  const dirs = EDGE_DIRS.map(([x, z]) => ({ x, z })).sort((a, b) => b.x * m.x + b.z * m.z - (a.x * m.x + a.z * m.z));
  for (const d of [...flight, ...dirs]) if (lands(d)) return { ...intent, move: d };
  return intent;
}

/** `m` if it walks onto safe ground, else the nearest safe heading turned up to 135° aside (keeping its speed), else standing still. */
function safeMove(ctx: AiContext, state: SimState, self: FighterState, m: Vec2): Vec2 {
  const len = Math.hypot(m.x, m.z);
  if (len === 0) return m;
  const dir = { x: m.x / len, z: m.z / len };
  for (const a of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, (-3 * Math.PI) / 4]) {
    const d = a === 0 ? dir : rotate(dir, a);
    if (safe(ctx, state, self, d)) return { x: d.x * len, z: d.z * len };
  }
  return ZERO;
}

/** Back off along `away`, unless that steps off a ledge: then strafe (left, else right), or hold its ground. */
function retreat(ctx: AiContext, state: SimState, self: FighterState, away: Vec2): Vec2 {
  return [away, { x: -away.z, z: away.x }, { x: away.z, z: -away.x }].find((m) => safe(ctx, state, self, m)) ?? ZERO;
}

/** The holds (Ticks) a jumping Attack may use, shortest first: up to its `jumpNav`, or a tap without one. */
function leapHolds(ctx: AiContext): readonly number[] {
  return (ctx.holds ??= JUMP_HOLDS.filter((h) => h <= Math.max(0, ctx.skill.jumpNav)));
}

/** How far (m) its longest jumping Attack carries it on level ground. */
function leapRange(ctx: AiContext): number {
  const holds = leapHolds(ctx);
  return (ctx.leapFar ??= levelJump(ctx.tuning, holds[holds.length - 1]!).distance);
}

/**
 * A jumping Attack at `target`: an Overhead with a Jump along `toward`, held for the shortest of its holds whose arc
 * (`jumpArc`) brings it within its reach (in 3D) of where the target will be (as seen, carried on at the walk it was seen at)
 * as its blade comes down (the second half of its Release, which starts once it is in
 * reach or can hold its Wind-up no longer), and that lands safely (`jumpIsSafe`). It never Feints it: the
 * arc was picked for this Release. Null when none does. It covers leaping down onto lower ground too.
 */
function leapAttack(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, base: Intent): Intent | null {
  const { tuning: tn, arena } = world(ctx, state);
  const reach = swingReach(ctx, self);
  const direction = leapDirection(ctx, self, target);
  const { windUpEnd: windUp, releaseEnd } = ownTimings(ctx, self, direction);
  const release = releaseEnd - windUp;
  for (const hold of leapHolds(ctx)) {
    const plan = { at: self.position, y: self.y, heading: toward, holdTicks: hold };
    const arc = jumpArc(arena, tn, plan);
    if (!arc.lands) continue;
    /** Where it is `k` Ticks after the press (on the ground where it lands, once down), and how far from where the target will be then. */
    const at = (k: number) => arc.path[Math.min(k, arc.ticks) - 1]!;
    const off = (k: number) => {
      const p = at(k);
      const lead = ctx.reactionTicks + k;
      return Math.hypot(target.position.x + target.velocity.x * lead - p.x, target.position.z + target.velocity.z * lead - p.z);
    };
    // It Releases as it comes within its reach (as `pressOn` does), or once it can hold the Wind-up no longer...
    let natural = windUp;
    while (natural < SWING_IN_HOLD && off(natural) > reach - 0.05) natural++;
    // ...and its blade comes down in the second half of the Release: it must be within reach all through it, counting the height between them.
    const meets = (released: number) => {
      for (let k = released + Math.ceil(release / 2); k <= released + release; k++) if (Math.hypot(off(k), target.y - at(k).y) > reach) return false;
      return true;
    };
    // Coming down too soon (a quick Wind-up, still high above the target): it holds the Wind-up on, as long as it could anyway, to time the fall.
    let released = natural;
    while (!meets(released) && released < SWING_IN_HOLD) released++;
    if (!meets(released) || !jumpIsSafe(arena, tn, plan)) continue;
    const releaseAt = released > natural ? state.tick + released : undefined;
    return startAttack(ctx, state.tick, self, target, dist, { ...base, move: toward, jump: true, jumpHeld: hold > 0 }, { direction, swingIn: true, holdJump: hold, timed: true, releaseAt });
  }
  return null;
}

/**
 * The Direction of a jumping Attack: an Overhead, Left or Right (never a Thrust), around the Direction the target guards;
 * an Overhead only against a Crouch or a Fighter in the air, or with an ally beside its line. A random one on a mistake.
 * An Overhead when its Weapon Attacks in none of them.
 */
function leapDirection(ctx: AiContext, self: FighterState, target: Sighting): Direction {
  let options = attacksOf(ctx, self).filter((d) => d !== 'Thrust');
  if (options.length === 0 || ctx.skill.leapSides <= 0 || !chance(ctx, ctx.skill.leapSides)) return 'Overhead';
  if (chance(ctx, ctx.skill.mistakeRate)) return pick(ctx, options);
  const guard = guardOf(target.action);
  const open = options.filter((d) => guard === null || mirrorDirection(d) !== guard);
  if (open.length > 0) options = open;
  if (narrowLine(ctx, self) || target.crouch > 0.5 || target.airborne || target.action.kind === 'Knockdown') {
    const high = options.filter((d) => d === 'Overhead');
    if (high.length > 0) options = high;
  }
  return pick(ctx, options);
}

/**
 * A hop to reposition (`jumpStep`: rolled with its circling side, taken once), a tapped Jump. A hop is no quicker than a
 * walk (it carries on at walk speed, then lands) and cannot Block, so it hops only where walking does worse: out from
 * between two enemies on its level within reach (PINCER_NEAR) seen more than PINCER apart, sideways so both are in front;
 * or round its target to its flank slot (`team`) more than HOP_SLOT off when the walk round is blocked (`walkBlocked`),
 * landing as far from the target as it stands (or straight along its way round). Never with an enemy Attack or Kick
 * seen coming within its reach and HOP_THREAT of where it takes off, and only a hop `jumpIsSafe` lands safely, whose arc
 * (a pincer's last quarter) stays HOP_CLEAR beyond every enemy's reach and ALLY_CLEAR from every ally (each where it
 * will be, carrying on as seen). Null when it does not hop.
 */
function hopStep(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], focused: Enemy, team: TeamView | null, base: Intent): Intent | null {
  if (!ctx.memory.strafe.hop || self.air || self.slow || ctx.memory.jumpRun || self.action.kind !== 'Idle') return null;
  // The longest it could reach: Thrusting, if its Weapon has a Thrust.
  const reachOf = (o: Sighting) => swingReach(ctx, o) + (attacksOf(ctx, o).includes('Thrust') ? THRUST_REACH : 0);
  // As seen Reaction Time ago, even an Attack it has yet to notice (`reactionJitter`): in the air it could not Block it.
  const fresh = ctx.memory.seen.find((o) => o.tick === state.tick - ctx.reactionTicks)!;
  const coming = enemies.some(({ i }) => {
    const o = fresh.fighters[i];
    return o !== undefined && (isThreat(o.action) || isKickThreat(o.action)) && Math.abs(o.y - self.y) < DEFEND_LEVEL && Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= reachOf(o) + HOP_THREAT;
  });
  if (coming) return null;
  const { tuning: tn, arena } = world(ctx, state);
  const at = self.position;
  const t = focused.o.position;
  const tries: { heading: Vec2; pincer: boolean }[] = [];
  // Out of a pincer: sideways off the line between the two, its circling side first.
  const close = enemies.filter(({ o, flat, level }) => level && flat <= reachOf(o) + PINCER_NEAR);
  const bearing = (p: Vec2) => Math.atan2(p.x - at.x, p.z - at.z);
  for (let a = 0; a < close.length && tries.length === 0; a++) {
    for (let b = a + 1; b < close.length && tries.length === 0; b++) {
      const d = bearing(close[a]!.o.position) - bearing(close[b]!.o.position);
      if (Math.abs(atan2Angle(d)) <= PINCER) continue;
      const u = unit({ x: close[b]!.o.position.x - close[a]!.o.position.x, z: close[b]!.o.position.z - close[a]!.o.position.z });
      const side = { x: -u.z * ctx.memory.strafe.sign, z: u.x * ctx.memory.strafe.sign };
      tries.push({ heading: side, pincer: true }, { heading: { x: -side.x, z: -side.z }, pincer: true });
    }
  }
  // Round to its flank slot, its walk there blocked: a chord of the circle it stands on, as far round as a hop carries it, or straight along its way round.
  if (team && team.slot !== null && ctx.memory.strafe.flank) {
    const mine = Math.atan2(at.x - t.x, at.z - t.z);
    const off = atan2Angle(team.slot - mine);
    const r = focused.flat;
    const round = unit({ x: (at.z - t.z) * Math.sign(off), z: -(at.x - t.x) * Math.sign(off) });
    if (Math.abs(off) > HOP_SLOT && r > 0.5 && walkBlocked(ctx, state, self, team, round)) {
      const turn = Math.sign(off) * Math.min(Math.abs(off), 2 * Math.asin(Math.min(1, levelJump(ctx.tuning, 0).distance / (2 * r))));
      const land = { x: t.x + Math.sin(mine + turn) * r, z: t.z + Math.cos(mine + turn) * r };
      tries.push({ heading: unit({ x: land.x - at.x, z: land.z - at.z }), pincer: false }, { heading: round, pincer: false });
    }
  }
  const lead = ctx.reactionTicks;
  for (const { heading, pincer } of tries) {
    const plan = { at, y: self.y, heading, holdTicks: 0 };
    const arc = jumpArc(arena, tn, plan);
    if (!arc.lands) continue;
    let clear = true;
    for (let k = pincer ? Math.ceil((arc.ticks * 3) / 4) : 1; k <= arc.ticks && clear; k++) {
      const p = arc.path[k - 1]!;
      const off = (o: Sighting) => Math.hypot(o.position.x + o.velocity.x * (lead + k) - p.x, o.position.z + o.velocity.z * (lead + k) - p.z);
      clear = enemies.every(({ o }) => off(o) > reachOf(o) + HOP_CLEAR) && (team?.allies ?? []).every(({ o }) => off(o) > ALLY_CLEAR);
    }
    if (!clear || !jumpIsSafe(arena, tn, plan)) continue;
    ctx.memory.strafe = { ...ctx.memory.strafe, hop: false };
    return { ...base, move: heading, jump: true };
  }
  return null;
}

/** Whether its walk `round` (a unit vector) to its flank slot is blocked: the step is unsafe, or an ally (where it is by now, carrying on as seen) stands in the way. */
function walkBlocked(ctx: AiContext, state: SimState, self: FighterState, team: TeamView, round: Vec2): boolean {
  if (!safe(ctx, state, self, round)) return true;
  const lead = ctx.reactionTicks;
  return team.allies.some(({ o }) => {
    const x = o.position.x + o.velocity.x * lead - self.position.x;
    const z = o.position.z + o.velocity.z * lead - self.position.z;
    const along = x * round.x + z * round.z;
    return along > 0 && along < ALLY_AHEAD && Math.abs(x * round.z - z * round.x) < ALLY_ASIDE;
  });
}

/** Keep Jump held through a jumping Attack's hold, while in the air. */
function holdingJump(ctx: AiContext, tick: number, self: FighterState, intent: Intent): Intent {
  const plan = ctx.memory.attackPlan;
  return plan && self.air && tick < plan.holdJumpUntil ? { ...intent, jumpHeld: true } : intent;
}

/**
 * Whether to Kick `target` this Tick: at `kickRate`, when it was last seen moving and is within `kickRange`
 * (the chance is lost at `mistakeRate`), four times as readily with a drop, Lava or Water behind it; a
 * mistimed Kick from just beyond it, within `attackRange`, is the mistake. Never at an opponent in a
 * Knockdown. Draws from the generator only when a Kick is possible.
 */
function kicks(ctx: AiContext, state: SimState, target: Sighting, dist: number, toward: Vec2): boolean {
  const { kickRange, attackRange } = ctx.tuning.ai;
  const { kickRate, mistakeRate } = ctx.skill;
  if (kickRate <= 0 || !target.moving || target.action.kind === 'Knockdown' || dist > attackRange) return false;
  if (dist > kickRange) return random(ctx) < kickRate * mistakeRate;
  const ringOut = ctx.skill.footwork > 0 && hazardBehind(ctx, state, target, toward);
  return random(ctx) < Math.min(1, kickRate * (1 - mistakeRate) * (ringOut ? 4 : 1));
}

/**
 * Whether to throw a dagger at `target` this Tick: it has daggers left, the target is beyond its reach and
 * within `throwRange`, in line of sight, and was last seen walking away (or, at `throwStanding`, not). At `throwRate`
 * per Tick, lost at `mistakeRate`. Rolls the aim error for the throw. Draws from the generator only when a throw is possible.
 */
function toss(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2): boolean {
  const { throwRange } = ctx.tuning.ai;
  const { throwRate, mistakeRate } = ctx.skill;
  if (throwRate <= 0 || self.daggers <= 0 || dist <= swingReach(ctx, self) || dist > throwRange) return false;
  // Kiting, it backs off before it throws: from at least half the Disengage margin beyond the target's reach.
  if (ctx.memory.tactic.kite && dist < swingReach(ctx, target) + DISENGAGE_MARGIN / 2) return false;
  const walkingAway = (target.velocity.x * toward.x + target.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  // A target not walking away: only at `throwStanding` (a Skirmisher), rolled once the throw is.
  const standing = walkingAway < FLEEING;
  if ((standing && ctx.skill.throwStanding <= 0) || !clearLine(ctx, state, self, target)) return false;
  if (!chance(ctx, throwRate * (1 - mistakeRate))) return false;
  if (standing && !chance(ctx, ctx.skill.throwStanding)) return false;
  ctx.memory.aimError = mistakeRate > 0 ? (random(ctx) * 2 - 1) * AIM_ERROR * mistakeRate : 0;
  return true;
}

/** Whether no ground rises in the way between it and `target` (sampled along the line). */
function clearLine(ctx: AiContext, state: SimState, self: FighterState, target: Sighting): boolean {
  const { tuning: tn, arena } = world(ctx, state);
  const dx = target.position.x - self.position.x;
  const dz = target.position.z - self.position.z;
  const steps = Math.ceil(Math.hypot(dx, dz) / SIGHT_SPACING);
  for (let k = 1; k < steps; k++) {
    if (blockedAt(arena, self.position.x + (dx * k) / steps, self.position.z + (dz * k) / steps, self.y, tn)) return false;
  }
  return true;
}

/**
 * The facing and pitch that put a dagger on `target`: aimed at where it will be when the dagger gets there (its
 * last seen walk over Reaction Time, the Wind-up still to run and the flight), from the left hand, with the
 * arc's drop made up and the loft taken off, plus the error rolled for this throw.
 */
function throwAim(ctx: AiContext, self: FighterState, target: Sighting, dist: number): Pick<Intent, 'face' | 'pitch'> {
  const { speed, gravity, loft } = ctx.tuning.dagger;
  const windUpEnd = throwTimings(ctx.tuning, self.weapon).windUpEnd;
  const windUp = self.action.kind === 'Throw' ? Math.max(0, windUpEnd - self.motion.tick) : windUpEnd;
  const ticks = ctx.reactionTicks + windUp + dist / speed / TICK_SECONDS;
  const x = target.position.x + target.velocity.x * ticks;
  const z = target.position.z + target.velocity.z * ticks;
  // Aim from the left hand (it sits left of the facing, which is (cos, -sin)); one pass settles the heading.
  const rough = Math.atan2(x - self.position.x, z - self.position.z);
  const hx = self.position.x + Math.cos(rough) * LEFT_HAND;
  const hz = self.position.z - Math.sin(rough) * LEFT_HAND;
  const flat = Math.max(Math.hypot(x - hx, z - hz), 0.5);
  const flight = flat / speed;
  const crouchDrop = ctx.tuning.fighter.crouchDepth / ctx.tuning.fighter.height;
  const rise = target.y + AIM_HEIGHT * (target.size?.height ?? 1) * (1 - crouchDrop * target.crouch) - (self.y + HAND_HEIGHT * (self.size?.height ?? 1)) + 0.5 * gravity * flight * flight;
  return { face: Math.atan2(x - hx, z - hz) + ctx.memory.aimError, pitch: Math.atan2(rise, flat) - loft * DEG };
}

/**
 * An enemy Throw aimed at it, or its dagger still on its way: turn to the thrower and Block. Whether it
 * does is rolled once per throw (`mistakeRate` says no). A Block already up from before the dagger left the hand does
 * not stop it, so once the dagger is out it lets that go for a Tick and raises it again. Null when there is nothing to Block.
 */
function dodgeThrow(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent): Intent | null {
  const { throwRange } = ctx.tuning.ai;
  const aimed = enemies.find(({ o, flat, near }) => near && flat <= throwRange && isThrowThreat(o.action) && aimedAt(o, self));
  const aimedThrow = aimed && isThrowThreat(aimed.o.action) ? aimed.o.action : null;
  if (aimed && aimedThrow && (ctx.memory.throwPlan?.thrower !== aimed.i || ctx.memory.throwPlan.startTick !== aimedThrow.startTick)) {
    // Whether it defends at all (`defendRate`, drawing nothing at 1), then whether it errs.
    ctx.memory.throwPlan = { thrower: aimed.i, startTick: aimedThrow.startTick, react: chance(ctx, ctx.skill.defendRate) && !chance(ctx, ctx.skill.mistakeRate) };
  }
  const plan = ctx.memory.throwPlan;
  if (!plan?.react) return null;
  const coming = state.daggers.find(
    (d) => d.owner === plan.thrower && d.thrownAt >= plan.startTick && (self.position.x - d.position.x) * d.velocity.x + (self.position.z - d.position.z) * d.velocity.z > 0,
  );
  const onItsWay = coming !== undefined;
  const aimedNow = aimed !== undefined && aimed.i === plan.thrower && aimedThrow?.startTick === plan.startTick;
  const thrower = enemies.find((e) => e.i === plan.thrower);
  if (!thrower || !(onItsWay || aimedNow)) return null;
  const own = self.action;
  const base = aimAt(thrower.o, thrower.flat);
  if (own.kind === 'Block' && coming && state.tick - own.age < coming.thrownAt) return base;
  return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
}

/** Whether a Knockdown's Slide along `dir` would carry `target` off a ledge, or into Lava or Water. */
function hazardBehind(ctx: AiContext, state: SimState, target: Sighting, dir: Vec2): boolean {
  const { arena } = world(ctx, state);
  const { stepUp } = ctx.tuning.fall;
  for (const k of [0.8, 1.6, 2.4]) {
    const x = target.position.x + dir.x * k;
    const z = target.position.z + dir.z * k;
    const g = groundBelow(arena, x, z, target.y + stepUp);
    if (g === null || target.y - g.y > ctx.tuning.fall.safeHeight * 0.5 || deadlyGround(arena, x, z, g.y)) return true;
  }
  return false;
}

/**
 * The Direction to attack `target` in: around the Direction it guards, Overhead or Thrust against a Crouch or
 * a Fighter in the air (or `narrow`, with an ally beside its line), often a Thrust (the longest reach) from the edge of
 * its reach; a random one on a mistake.
 */
function chooseDirection(ctx: AiContext, self: FighterState, target: Sighting, dist: number, narrow = false): Direction {
  if (chance(ctx, ctx.skill.mistakeRate)) return randomAttack(ctx, self);
  const guard = guardOf(target.action);
  let options = attacksOf(ctx, self).filter((d) => guard === null || mirrorDirection(d) !== guard);
  if (narrow || target.crouch > 0.5 || target.airborne || target.action.kind === 'Knockdown') {
    const high = options.filter((d) => d === 'Overhead' || d === 'Thrust');
    if (high.length > 0) options = high;
  }
  if (options.includes('Thrust') && dist > swingReach(ctx, self) - 0.1 && random(ctx) < 0.6) return 'Thrust';
  return pick(ctx, options);
}

/**
 * Press attack: in `direction`, or one chosen against the target's guard. With `swingIn` it may hold the
 * Wind-up while it closes in. At `feintRate` it plans to Feint this Attack into another Direction, unless it is
 * `timed` (its Release must come when it was pressed for) or the target cannot Block anyway (`defenceless`).
 */
function startAttack(ctx: AiContext, tick: number, self: FighterState, target: Sighting, dist: number, base: Intent, opts: { direction?: Direction; swingIn?: boolean; holdJump?: number; timed?: boolean; double?: boolean; releaseAt?: number } = {}): Intent {
  const direction = opts.direction ?? chooseDirection(ctx, self, target, dist, narrowLine(ctx, self));
  if (!opts.timed && !defenceless(target) && chance(ctx, ctx.skill.feintRate)) {
    const at = tick + FEINT_DELAY_MIN + Math.floor(random(ctx) * (FEINT_DELAY_SPREAD + 1));
    ctx.memory.feintPlan = { from: direction, into: chooseFeint(ctx, self, target, direction), at };
  }
  const whiff = !opts.timed && chance(ctx, ctx.skill.whiffCheck);
  const team = ctx.memory.turn === true;
  ctx.memory.turn = null;
  const spin = opts.timed ? 0 : spinAim(ctx, self);
  const planned = opts.swingIn || ctx.skill.chainRate > 0 || ctx.skill.feintRate > 0 || whiff || team || opts.double || spin > 0;
  const holdJumpUntil = opts.holdJump === undefined ? -1 : tick + opts.holdJump;
  ctx.memory.attackPlan = planned
    ? {
        direction,
        holdUntil: opts.swingIn ? tick + SWING_IN_HOLD : -1,
        ...(opts.releaseAt !== undefined ? { releaseAt: opts.releaseAt } : {}),
        reFeintRolled: false,
        chainRolled: false,
        chain: null,
        chainHeld: false,
        holdJumpUntil,
        whiff,
        team,
        ...(opts.double ? { double: true } : {}),
        ...(spin > 0 ? { spin, spinUntil: tick + spin + SPIN_PATIENCE } : {}),
      }
    : null;
  return { ...base, attack: true, direction };
}

/** The Direction to Feint `from` into: one its Weapon Attacks in, around the target's guard, never `from` itself. */
function chooseFeint(ctx: AiContext, self: FighterState, target: Sighting, from: Direction): Direction {
  const guard = guardOf(target.action);
  const options = attacksOf(ctx, self).filter((d) => d !== from && (guard === null || mirrorDirection(d) !== guard));
  return options.length > 0 ? pick(ctx, options) : randomAttack(ctx, self, from);
}

/**
 * Its own Attack under way. Wind-up: hold it while it closes in (swinging into the Attack), Feint away
 * from a Block it sees raised against it, else let it Release. Release: walk on into it. Recovery: Chain
 * another Attack while the target is still in reach, or step back out of reach. Played as one of a team
 * (`AttackPlan.team`), it takes its turn without a Chain when others share its target or an ally is in its swing line.
 */
function pressOn(ctx: AiContext, state: SimState, self: FighterState, target: Sighting, dist: number, toward: Vec2, base: Intent, team: TeamView | null): Intent {
  const a = self.action as Extract<Action, { kind: 'Attack' }>;
  const tick = state.tick;
  let plan = ctx.memory.attackPlan;
  if (plan && plan.direction !== a.direction && !plan.chain) plan = ctx.memory.attackPlan = { ...plan, direction: a.direction };
  const myReach = swingReach(ctx, self) + (a.direction === 'Thrust' ? THRUST_REACH : 0);
  const closeIn = dist > Math.max(1.0, ctx.tuning.ai.retreatRange + 0.1) ? toward : ZERO;
  const inLine = plan?.team === true && team !== null && allyInLine(ctx, self, team, toward, myReach);
  if (a.phase === 'Wind-up') {
    const guard = guardOf(target.action);
    if (plan && !plan.reFeintRolled && guard === mirrorDirection(a.direction)) {
      const go = chance(ctx, Math.min(1, ctx.skill.feintRate * 2));
      plan = ctx.memory.attackPlan = { ...plan, reFeintRolled: true };
      if (go) {
        const into = chooseFeint(ctx, self, target, a.direction);
        ctx.memory.attackPlan = { ...plan, direction: into };
        return { ...base, attack: true, direction: into, move: closeIn };
      }
    }
    const spun = plan?.spin !== undefined ? spinOn(ctx, state, self, a, plan, target, dist, toward, base, team) : null;
    if (spun) return spun;
    if (plan?.releaseAt !== undefined && tick < plan.releaseAt) return { ...base, attack: true, direction: a.direction, move: self.air ? toward : safeMove(ctx, state, self, toward) };
    if (plan && tick < plan.holdUntil && dist > myReach - 0.05) return { ...base, attack: true, direction: a.direction, move: self.air ? toward : safeMove(ctx, state, self, toward) };
    // About to Release at a target seen backing out of reach: hold on while it may close in, else Feint into a Block.
    if (plan?.whiff && !self.air && backingOut(ctx, self, target, dist, toward, a.direction, myReach)) {
      if (tick < plan.holdUntil) return { ...base, attack: true, direction: a.direction, move: safeMove(ctx, state, self, toward) };
      return { ...base, block: true, direction: a.direction };
    }
    return { ...base, move: self.air ? toward : safeMove(ctx, state, self, closeIn) };
  }
  // A spin pays only at the ball's reach: it stands its ground through the Release rather than walk on into shaft range.
  const spinning = plan?.spin !== undefined && dist <= ballBand(ctx, self, a.direction).hi;
  if (a.phase === 'Release') return { ...base, move: self.air ? toward : spinning ? ZERO : safeMove(ctx, state, self, closeIn) };
  // Recovery.
  if (plan && (ctx.skill.chainRate > 0 || plan.double)) {
    if (!plan.chainRolled) {
      // A double threat always Chains.
      const p = plan.double ? 1 : ctx.skill.chainRate * (ctx.memory.tactic.mode === 'Pressure' ? 1.5 : 1) * (a.landed ? 1.2 : 1);
      const chain = chance(ctx, Math.min(1, p)) ? chooseDirection(ctx, self, target, dist) : null;
      plan = ctx.memory.attackPlan = { ...plan, chainRolled: true, chain };
    }
    const myTurn = !plan.team || team === null || (team.on.length < 2 && !inLine);
    if (plan.chain && myTurn && dist <= swingReach(ctx, self) + SWING_IN * 0.5 && target.action.kind !== 'Knockdown') {
      ctx.memory.attackPlan = { ...plan, chainHeld: true };
      return { ...base, attack: true, direction: plan.chain, move: safeMove(ctx, state, self, closeIn) };
    }
    ctx.memory.attackPlan = { ...plan, chainHeld: false };
  }
  // Not Chaining: step back out of a counter, if it is cautious.
  if (ctx.skill.caution > 0 && (ctx.memory.tactic.mode !== 'Pressure' || !a.landed) && dist < swingReach(ctx, target) + 0.2) {
    return { ...base, move: safeMove(ctx, state, self, { x: -toward.x * ctx.skill.caution, z: -toward.z * ctx.skill.caution }) };
  }
  return base;
}

/** The charge (Ticks) it spins an Attack of its own up to (`spinHold` of full), or 0: no Spin-up, or no knob. */
function spinAim(ctx: AiContext, self: FighterState): number {
  if (ctx.skill.spinHold <= 0) return 0;
  return Math.round(ctx.skill.spinHold * spinUpChargeTicks(weaponByName(ctx.tuning, self.weapon)));
}

/**
 * Its own Wind-up with a Spin-up planned (`AttackPlan.spin`), no enemy Attack coming (`spinUnder` has those). Short of
 * its aim, it spins on (holds the Wind-up) while it has room (`spinRoom`), and while the target stands behind a Block that
 * meets it; a target open in the ball's reach, it lets go. It never stands spinning where only the shaft lands: it backs out
 * to the ball's reach (or, with no safe way back, lets go). Spun up, it walks in and Releases at the ball's reach; a target
 * still out of reach SPIN_PATIENCE Ticks after, it lets the spin go into a Block rather than swing at air. Null: Release (or
 * whatever `pressOn` does next).
 */
function spinOn(ctx: AiContext, state: SimState, self: FighterState, a: Extract<Action, { kind: 'Attack' }>, plan: AttackPlan, target: Sighting, dist: number, toward: Vec2, base: Intent, team: TeamView | null): Intent | null {
  if (self.air || plan.spin === undefined || plan.spinUntil === undefined) return null;
  const { lo, hi } = ballBand(ctx, self, a.direction);
  const hold = (move: Vec2): Intent => ({ ...base, attack: true, direction: a.direction, move });
  // Spun as long as it will: it lets the spin go into a Block rather than swing at air or with the shaft.
  if (state.tick >= plan.spinUntil) return dist > hi || dist < lo ? { ...base, block: true, direction: a.direction } : null;
  // Where only the shaft lands: back out to the ball's reach (with no safe way back, let go).
  if (dist < lo) {
    const back = safeMove(ctx, state, self, { x: -toward.x, z: -toward.z });
    return back.x === 0 && back.z === 0 ? null : hold(back);
  }
  const charge = a.charge ?? 0;
  if (charge >= plan.spin) return dist > hi ? hold(safeMove(ctx, state, self, toward)) : null;
  if (dist > hi) return hold(dist > hi + SWING_IN ? safeMove(ctx, state, self, toward) : ZERO);
  if (spinRoom(ctx, self, a, plan.spin - charge, target, team)) return hold(ZERO);
  return guardOf(target.action) === mirrorDirection(a.direction) ? hold(ZERO) : null;
}

/** Where its ball lands in `direction` (`SPIN_BALL`), as distances (m) from its target. */
function ballBand(ctx: AiContext, self: { readonly weapon: string; readonly size?: Size | undefined }, direction: Direction): { lo: number; hi: number } {
  const reach = swingReach(ctx, self);
  const k = self.size?.height ?? 1;
  return { lo: reach + SPIN_BALL[direction].lo * k, hi: reach + SPIN_BALL[direction].hi * k };
}

/**
 * Whether `target`, in its reach, leaves it room to spin `left` Ticks more and still land: Staggered for longer than that and
 * the Release's way to contact, lying in a Knockdown (not yet Rising), Sheathed (or Sheathing, Drawing), or facing an ally
 * on it and not itself.
 */
function spinRoom(ctx: AiContext, self: FighterState, a: Extract<Action, { kind: 'Attack' }>, left: number, target: Sighting, team: TeamView | null): boolean {
  const t = target.action;
  if (t.kind === 'Stagger') {
    const { windUpEnd, releaseEnd } = ownTimings(ctx, self, a.direction);
    return openingLeft(ctx, target) > left + Math.ceil((releaseEnd - windUpEnd) / 2);
  }
  return (t.kind === 'Knockdown' && t.phase !== 'Rising') || defenceless(target) || team?.exposed === true;
}

/**
 * Its own spin under way (`AttackPlan.spin`) against `seen`'s Attack coming: one busy with an ally (not aimed at it), or
 * whose Release (as far as its pose shows) comes after its spin is done, it spins on through; one that would Release inside
 * what is left of its spin, it lets go at once if it is at its held pose with the attacker in its reach (an Outpace). Null:
 * defend as ever (it may still Outpace, or Feint into a Block, which drops the spin).
 */
function spinUnder(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, base: Intent, team: TeamView | null): Intent | null {
  const own = self.action;
  const plan = ctx.memory.attackPlan;
  if (own.kind !== 'Attack' || own.phase !== 'Wind-up' || plan?.spin === undefined || plan.spinUntil === undefined || self.air || state.tick >= plan.spinUntil) return null;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  if (atk.phase !== 'Wind-up') return null;
  const left = plan.spin - (own.charge ?? 0);
  const theirs = seenTimings(ctx, seen, atk.direction);
  const theirRelease = Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks);
  const mine = ownTimings(ctx, self, own.direction);
  // Each blow lands about half its Release after it lets go: its own after the spin it has left, theirs after their Release.
  const myContact = Math.ceil((mine.releaseEnd - mine.windUpEnd) / 2);
  const theirContact = Math.ceil((theirs.releaseEnd - theirs.windUpEnd) / 2);
  if (left > 0 && (theirRelease + theirContact > left + myContact || !aimedAt(seen, self))) return { ...base, attack: true, direction: own.direction };
  if (self.motion.tick < mine.windUpEnd || flat > ballBand(ctx, self, own.direction).hi) return null;
  // Played as one of a team, it lets no spin go with an ally in its swing line.
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  if (team !== null && teamRoll(ctx) && allyInLine(ctx, self, team, toward, swingReach(ctx, self), own.direction)) return null;
  ctx.memory.defencePlan = { attacker, attackStart: seen.attackStart!, kind: 'Outpace', direction: mirrorDirection(atk.direction), pressAt: -1 };
  return base;
}

/**
 * Reading the spin of `seen`'s Attack (a Weapon with a Spin-up): once the charge it sees reaches `ai.spinThreat` of full in
 * the Wind-up, it rolls once (`spinRespect`) to read it. Read, rather than stand and Block a Heavy Blow, it hits first if its
 * own Wind-up Releases before the spin could land (Outpace), Chambers a Wind-up still rising to its held pose (a spin Feinted
 * into a new Direction) if its Weapon can answer it, and otherwise steps out of the spinner's reach (Back).
 */
function readSpin(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, meets: Direction, team: TeamView | null): void {
  const plan = ctx.memory.defencePlan!;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  if (plan.spinRead !== undefined || ctx.skill.spinRespect <= 0 || atk.phase !== 'Wind-up') return;
  const full = spinUpChargeTicks(weaponByName(ctx.tuning, seen.weapon));
  if (full === 0 || (atk.charge ?? 0) < (ctx.tuning.ai.spinThreat ?? 1) * full) return;
  if (!chance(ctx, ctx.skill.spinRespect)) {
    ctx.memory.defencePlan = { ...plan, spinRead: false };
    return;
  }
  const { raiseAt: _late, ...rest } = plan;
  const read = (kind: DefencePlan['kind'], pressAt = -1): void => {
    ctx.memory.defencePlan = { ...rest, kind, direction: meets, pressAt, spinRead: true };
    if (kind !== 'Outpace') ctx.memory.attackPlan = null;
  };
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  const swings = team === null || !teamRoll(ctx) || !allyInLine(ctx, self, team, toward, swingReach(ctx, self), 'Left');
  const theirs = seenTimings(ctx, seen, atk.direction);
  const theirRelease = Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks);
  const own = self.action;
  if (swings && own.kind === 'Attack' && own.phase === 'Wind-up' && flat <= swingReach(ctx, self) + (own.direction === 'Thrust' ? THRUST_REACH : 0)) {
    // The spin lands no sooner than its Release's way to contact, and its walk into reach.
    const walk = Math.max(0, flat - ballBand(ctx, seen, atk.direction).hi) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
    const lands = theirRelease + Math.ceil((theirs.releaseEnd - theirs.windUpEnd) / 2) + walk;
    // Its own blow lands its Wind-up's rest and about half its Release from now.
    const mine = ownTimings(ctx, self, own.direction);
    if (Math.max(0, mine.windUpEnd - self.motion.tick) + Math.ceil((mine.releaseEnd - mine.windUpEnd) / 2) < lands) return read('Outpace');
  }
  const canChamber = attackDirection(weaponByName(ctx.tuning, self.weapon), meets) === meets;
  if (seen.motionTick < theirs.windUpEnd && own.kind === 'Idle' && !self.air && !self.sheathed && swings && canChamber) {
    const pressAt = state.tick - ctx.reactionTicks + theirs.windUpEnd + CHAMBER_AT - 1 - seen.motionTick;
    if (pressAt > state.tick) return read('Chamber', pressAt);
  }
  read('Back');
}

/**
 * Stepping out of a spin it read (`readSpin`): it backs out to twice SPIN_OUT beyond where the spinner's ball lands, its Block
 * up until it is SPIN_OUT beyond it; out there it stands Idle (ready to punish the whiff), and lets a Release seen from there go by.
 */
function backOut(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, base: Intent, meets: Direction): Intent {
  const own = self.action;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const theirReach = ballBand(ctx, seen, atk.direction).hi;
  const out = SPIN_OUT * (seen.size?.height ?? 1);
  // Its Block stays up until it stands clear of the ball's edge (which the measured band only roughly gives).
  const inReach = flat <= theirReach + out;
  if (atk.phase === 'Release') return inReach ? guard(own, base, meets) : base;
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  const radial = Math.max(-1, Math.min(0, (flat - theirReach - 2 * out) * 2.5));
  const move = radial > -0.15 ? ZERO : safeMove(ctx, state, self, { x: toward.x * radial, z: toward.z * radial });
  // In its reach, or with a Wind-up of its own that would Release at nothing out there: its Block (a Block Feint) up.
  if (inReach || (own.kind === 'Attack' && own.phase === 'Wind-up')) return { ...guard(own, base, meets), move: own.kind === 'Block' && own.direction !== meets ? ZERO : move };
  return { ...base, move: own.kind === 'Block' ? ZERO : move };
}

/**
 * Whether its own Wind-up in `direction` is about to Release (its last Tick before the held pose, or held) at `target`
 * seen backing off, and the target, carrying on as seen (since it was seen) while it walks on after it from now (as
 * `pressOn` does from beyond a metre), will be beyond `myReach` by the middle of the Release.
 */
function backingOut(ctx: AiContext, self: FighterState, target: Sighting, dist: number, toward: Vec2, direction: Direction, myReach: number): boolean {
  const { windUpEnd, releaseEnd } = ownTimings(ctx, self, direction);
  if (self.motion.tick < windUpEnd - 1) return false;
  const step = ctx.tuning.fighter.walkSpeed * TICK_SECONDS;
  const away = target.velocity.x * toward.x + target.velocity.z * toward.z;
  if (away <= BACKING_OUT * step) return false;
  const after = dist > Math.max(1.0, ctx.tuning.ai.retreatRange + 0.1) ? step : 0;
  // It saw the target Reaction Time ago; its own walk from now on.
  const ticks = 1 + Math.ceil((releaseEnd - windUpEnd) / 2);
  return dist + away * (ctx.reactionTicks + ticks) - after * ticks > myReach;
}

/** While a planned Feint's Wind-up runs: hold attack, then switch Direction (the Feint) and let the new Attack Release. */
function playFeint(ctx: AiContext, tick: number, self: Action, base: Intent): Intent | null {
  const plan = ctx.memory.feintPlan;
  if (!plan) return null;
  if (self.kind !== 'Attack' || self.phase !== 'Wind-up' || self.direction !== plan.from) {
    ctx.memory.feintPlan = null;
    return null;
  }
  if (tick < plan.at) return { ...base, attack: true, direction: plan.from };
  ctx.memory.feintPlan = null;
  if (ctx.memory.attackPlan) ctx.memory.attackPlan = { ...ctx.memory.attackPlan, direction: plan.into };
  return { ...base, attack: true, direction: plan.into };
}

/**
 * Meet the seen Attack as planned for it (rolled once per Attack): Block it in the Direction that meets it
 * (unless the roll made it a mistake), Crouch under a Left or Right, Chamber it, or swing on when its own
 * Wind-up lands first (neither of those, played as one of a team, with an ally where its blade would sweep). Null when its plan
 * for it is None (`defendRate`).
 */
function defend(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, base: Intent, team: TeamView | null): Intent | null {
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const attackStart = seen.attackStart!;
  const meets = mirrorDirection(atk.direction);
  const fresh = ctx.memory.defencePlan?.attacker !== attacker || ctx.memory.defencePlan.attackStart !== attackStart;
  // Its own spin under way: spin on through an Attack that Releases after it, or let it go first.
  const spun = fresh ? spinUnder(ctx, state, self, attacker, seen, flat, base, team) : null;
  if (spun) return spun;
  if (fresh) {
    // Played as one of a team, it swings into no Attack (a Chamber, an Outpace) with an ally in its swing line.
    const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
    const swings = team === null || !teamRoll(ctx) || !allyInLine(ctx, self, team, toward, swingReach(ctx, self), 'Left');
    ctx.memory.defencePlan = planDefence(ctx, state, self, attacker, seen, flat, attackStart, meets, swings);
    ctx.memory.attackPlan = ctx.memory.defencePlan.kind === 'Outpace' || ctx.memory.defencePlan.kind === 'None' ? ctx.memory.attackPlan : null;
  }
  // It does not defend this Attack (`defendRate`): nothing to do here, it carries on with its own plan.
  if (ctx.memory.defencePlan!.kind === 'None') return null;
  if (atk.charge !== undefined) readSpin(ctx, state, self, seen, flat, meets, team);
  const own = self.action;
  const broken = ctx.memory.defencePlan!.kind === 'Back' ? null : breakHold(ctx, state, self, seen, flat, base, meets);
  if (broken) return broken;
  let plan = ctx.memory.defencePlan!;
  switch (plan.kind) {
    case 'Back':
      return backOut(ctx, state, self, seen, flat, base, meets);
    case 'Duck':
      // Reading the look: a Left or Right swung looking down hits a Crouch, so Block it instead.
      if (!plan.reads || !lowLook(ctx, seen)) return { ...base, crouch: true };
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    case 'Outpace':
      // Its own Wind-up lands first: let it go (it may already have Released).
      if (own.kind === 'Attack') return base;
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    case 'Chamber': {
      if (state.tick < plan.pressAt) return own.kind === 'Idle' ? base : { ...base, block: true, direction: meets };
      if (state.tick === plan.pressAt && (own.kind === 'Idle' || (own.kind === 'Fall' && self.air?.jumped))) return { ...base, attack: true, direction: meets };
      // Pressed: let its Attack run until it can see whether it met the Release, then on while that Release lasts (the
      // Chamber lands only when the blades meet) and once it has (the attacker Staggers, Chambered): its counter swings.
      // Still threatened by a Wind-up held past the press, Block (a Block Feint).
      const took = seen.action.kind === 'Stagger' && seen.action.cause === 'Chambered';
      if (own.kind === 'Attack' && (state.tick <= plan.pressAt + ctx.reactionTicks + 2 || atk.phase === 'Release' || took)) return base;
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    }
    case 'Block':
      // A late Block (a human mistake): not raised yet.
      if (plan.raiseAt !== undefined && state.tick < plan.raiseAt && !(own.kind === 'Block' && own.direction === plan.direction)) return base;
      break;
  }
  return guard(own, base, plan.direction);
}

/** Raise (or keep) a Block in `direction`: a Block's Direction is fixed on press, so one in another Direction is dropped for a Tick first. Mid-Wind-up, pressing block Feints into the Block. */
function guard(own: Action, base: Intent, direction: Direction): Intent {
  if (own.kind === 'Block' && own.direction !== direction) return base;
  return { ...base, block: true, direction };
}

/** Whether `o` is seen looking down far enough that its Left or Right would hit a Crouch (`ai.duckMaxPitch`). */
function lowLook(ctx: AiContext, o: Sighting): boolean {
  return o.pitch < ctx.tuning.ai.duckMaxPitch * DEG;
}

/**
 * Break the hold of `seen`'s Wind-up, held HOLD_BREAK_TICKS past its held pose (rolled once per Wind-up, at `holdBreak`),
 * rather than turtle in a Block: Kick it if it walks after it (holding its ground under its Block until it is in
 * `kickRange`), else back out of its reach keeping the Block for
 * BAIT_FIRST Ticks, then bait (BAIT_HALF Ticks stepping BAIT_INSIDE into its reach under the Block, as many back out,
 * Idle out there, ready to punish a Release that whiffs). Its Release seen from out of reach, it stays Idle. Null when it does not.
 */
function breakHold(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, base: Intent, meets: Direction): Intent | null {
  if (ctx.skill.holdBreak <= 0 || self.air) return null;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  let plan = ctx.memory.defencePlan!;
  const theirReach = swingReach(ctx, seen) + (atk.direction === 'Thrust' ? THRUST_REACH : 0);
  if (atk.phase === 'Release') return plan.holdBreak?.go && flat > theirReach + 0.1 ? base : null;
  const { windUpEnd } = seenTimings(ctx, seen, atk.direction);
  const held = state.tick - ctx.reactionTicks - plan.attackStart - windUpEnd;
  if (atk.phase !== 'Wind-up' || held < HOLD_BREAK_TICKS) return null;
  if (!plan.holdBreak) plan = ctx.memory.defencePlan = { ...plan, holdBreak: { go: chance(ctx, ctx.skill.holdBreak), at: state.tick } };
  if (!plan.holdBreak!.go) return null;
  const own = self.action;
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  // Walking after it while holding: let it come on under its Block, and Kick it once in range (a mover is knocked
  // down), letting the Block go for a Tick first.
  const closing = -(seen.velocity.x * toward.x + seen.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  if (closing > WALKING_AFTER) {
    // Where it is by now, carrying on as seen.
    const lead = ctx.reactionTicks;
    const gap = Math.hypot(seen.position.x + seen.velocity.x * lead - self.position.x, seen.position.z + seen.velocity.z * lead - self.position.z);
    if (gap <= ctx.tuning.ai.kickRange && self.crouch < 0.5) {
      if (own.kind === 'Idle') return { ...base, kick: true };
      if (own.kind === 'Block') return base;
    }
    return guard(own, base, meets);
  }
  const k = state.tick - plan.holdBreak!.at;
  const baiting = k >= BAIT_FIRST && Math.floor((k - BAIT_FIRST) / BAIT_HALF) % 2 === 0;
  const spacing = baiting ? theirReach - BAIT_INSIDE : theirReach + HOVER_MARGIN;
  const radial = Math.max(-1, Math.min(1, (flat - spacing) * 2.5));
  const move = Math.abs(radial) < 0.15 ? ZERO : safeMove(ctx, state, self, { x: toward.x * radial, z: toward.z * radial });
  // Its Block up while in its reach; out of it, Idle, ready to punish.
  if (flat <= theirReach + 0.1 || baiting) return { ...guard(own, base, meets), move: own.kind === 'Block' && own.direction !== meets ? ZERO : move };
  return { ...base, move: own.kind === 'Block' ? ZERO : move };
}

function planDefence(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, attackStart: number, meets: Direction, swings: boolean): DefencePlan {
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const plan = (kind: DefencePlan['kind'], direction = meets, pressAt = -1): DefencePlan => ({ attacker, attackStart, kind, direction, pressAt });
  // Whether it defends at all (`defendRate`, a Quirk's: Dumb never does). Not a mistake: at 1 it draws nothing.
  if (!chance(ctx, ctx.skill.defendRate)) return plan('None');
  // A human mistake (`humanMistakes`): likelier while shaken; usually a late Block, else one beside the right Direction.
  const human = chance(ctx, ctx.skill.humanMistakes);
  const rate = human && state.tick < ctx.memory.shaken ? Math.min(1, ctx.skill.mistakeRate * LAPSE) : ctx.skill.mistakeRate;
  if (random(ctx) < rate) {
    if (!human) return plan('Block', randomDirection(ctx, meets));
    if (random(ctx) < LATE_SHARE) return { ...plan('Block'), raiseAt: state.tick + LATE_MIN + Math.floor(random(ctx) * (LATE_SPREAD + 1)) };
    return plan('Block', pick(ctx, BESIDE[meets]));
  }
  const own = self.action;
  const theirs = seenTimings(ctx, seen, atk.direction);
  // How many Ticks until their Release, if they let go as soon as they can (as far as their pose shows).
  const theirRelease = atk.phase === 'Wind-up' ? Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks) : 0;
  if (swings && own.kind === 'Attack' && own.phase === 'Wind-up' && flat <= swingReach(ctx, self)) {
    const mine = ownTimings(ctx, self, own.direction);
    const lead = theirRelease - Math.max(0, mine.windUpEnd - self.motion.tick);
    // Clearly ahead (`pressAhead`): it swings on rather than give up the hit it would land first.
    if (lead >= PRESS_AHEAD_LEAD && chance(ctx, ctx.skill.pressAhead)) return plan('Outpace');
    if (lead > 6 && chance(ctx, ctx.skill.preempt)) return plan('Outpace');
  }
  if ((atk.direction === 'Left' || atk.direction === 'Right') && !self.air && chance(ctx, ctx.skill.duckRate)) {
    // Reading the look: never Duck a swing seen coming low (it would hit the Crouch).
    if (!chance(ctx, ctx.skill.lowSwingRead)) return plan('Duck');
    return lowLook(ctx, seen) ? { ...plan('Block'), reads: true } : { ...plan('Duck'), reads: true };
  }
  // Sheathed, its press would only Draw: no Chamber. Nor in a Direction its Weapon lacks (a Flail against a Thrust): the press would Attack Overhead.
  const canChamber = attackDirection(weaponByName(ctx.tuning, self.weapon), meets) === meets;
  if (atk.phase === 'Wind-up' && seen.motionTick < theirs.windUpEnd && own.kind === 'Idle' && !self.air && !self.sheathed && swings && canChamber && ctx.skill.chamberRate > 0) {
    // Their first Release Tick is seen.tick + (windUpEnd + 1 - motionTick); press so the Chamber lands CHAMBER_AT Ticks into it.
    const pressAt = state.tick - ctx.reactionTicks + theirs.windUpEnd + CHAMBER_AT - 1 - seen.motionTick;
    if (pressAt > state.tick && chance(ctx, ctx.skill.chamberRate)) return plan('Chamber', meets, Math.max(state.tick + 1, pressAt + chamberSlop(ctx)));
  }
  return plan('Block');
}

/** The Chamber timing error (`CHAMBER_SLOP`) for a Chamber just planned, in Ticks: draws only when it can be a whole Tick. */
function chamberSlop(ctx: AiContext): number {
  const most = ctx.skill.humanMistakes > 0 ? CHAMBER_SLOP * ctx.skill.mistakeRate : 0;
  return most > 0.5 ? Math.round((random(ctx) * 2 - 1) * most) : 0;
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
    kickRead: null,
  };
}

class RuleAi implements AiController {
  private readonly ctx: AiContext;

  constructor(tuning: TuningData, difficulty: AiDifficulty, style?: AiStyle, quirks: readonly AiQuirk[] = [], walk = false) {
    const reactionTicks = secondsToTicks(difficulty.reactionTime);
    const skill = controllerSkill(tuning, difficulty, style, quirks, walk);
    const jitterTicks = skill.reactionJitter > 0 ? Math.min(JITTER_MAX, Math.max(1, Math.ceil(reactionTicks / 2))) : 0;
    this.ctx = { tuning, skill, reactionTicks, jitterTicks, rng: createRng(0), memory: newMemory(), holds: undefined, leapFar: undefined, standardLength: undefined, view: null };
  }

  /** All of the Controller's memory, as plain data (observations and plans are immutable, so a shallow array copy is enough). */
  save(): AiMemory {
    const { seen, lastTick, defencePlan, feintPlan, attackPlan, throwPlan, aimError, route, jumpRun, failedJumps, landing, tactic, strafe, opening, lastHp, focus, turn, lineHold, beat, jitter, shaken, whirlReads, kickRead } = this.ctx.memory;
    return { seen: [...seen], lastTick, defencePlan, feintPlan, attackPlan, throwPlan, aimError, route, jumpRun, failedJumps, landing, tactic, strafe, opening, lastHp, focus, turn, lineHold, beat, jitter, shaken, ...(whirlReads.length > 0 ? { whirlReads } : {}), ...(kickRead ? { kickRead } : {}) };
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
    mem.kickRead = m.kickRead ?? null;
  }

  /**
   * Acts on everyone as seen Reaction Time ago: it defends against the nearest
   * enemy Attack that can reach it (its focus's, or any from within
   * THREAT_REACH × `ai.attackRange`, on its level), else closes on and fights its focus
   * (`chooseFocus`; nearest in 3D; ranges are measured flat). Teammates it ignores.
   */
  intent(state: SimState, fighter: number): Intent {
    const { ctx } = this;
    ctx.rng = tickRng(state, fighter);
    ctx.view = null;
    observe(ctx, state);
    const self = state.fighters[fighter]!;
    return edgeKeep(ctx, state, self, flying(ctx, state, self, holdingJump(ctx, state.tick, self, keepClear(ctx, state.tick, self, decide(ctx, state, fighter)))));
  }

  /**
   * Instead of `intent` (the Ally AI in a cleared Hall): walk to `to` the way it closes on an enemy, and stand once
   * within `stop` m of it. A Fighter standing in its way on its level it steps round (`sidestep`), unless `shove`. It keeps
   * watching (so its memory stays as `intent` would keep it) but plans no fight.
   */
  walkTo(state: SimState, fighter: number, to: { readonly x: number; readonly y: number; readonly z: number }, stop: number, shove = false): Intent {
    const { ctx } = this;
    ctx.rng = tickRng(state, fighter);
    ctx.view = null;
    observe(ctx, state);
    ctx.memory.defencePlan = null;
    ctx.memory.feintPlan = null;
    ctx.memory.attackPlan = null;
    ctx.memory.throwPlan = null;
    ctx.memory.focus = null;
    const self = state.fighters[fighter]!;
    const there = Math.hypot(to.x - self.position.x, to.z - self.position.z) <= stop && Math.abs(to.y - self.y) < LEVEL;
    if (there && !ctx.memory.jumpRun) {
      ctx.memory.route = null;
      return edgeKeep(ctx, state, self, flying(ctx, state, self, IDLE_INTENT));
    }
    const way = approach(ctx, state, self, { position: { x: to.x, z: to.z }, y: to.y, airborne: false });
    const move = ctx.memory.jumpRun || shove ? way.move : sidestep(ctx, state, self, fighter, way.move);
    const held = holdForLanding(ctx, state, self, fighter, move);
    return edgeKeep(ctx, state, self, flying(ctx, state, self, { ...IDLE_INTENT, ...way, move: held, face: move.x === 0 && move.z === 0 ? null : Math.atan2(move.x, move.z) }));
  }
}

const lavaArenas = new WeakMap<ArenaGeometry, boolean>();

/** Whether any Walk Surface of the Arena is Lava (once per Arena). */
function hasLava(arena: ArenaGeometry): boolean {
  let has = lavaArenas.get(arena);
  if (has === undefined) lavaArenas.set(arena, (has = arena.walk.some((w) => w.lava === true)));
  return has;
}

/**
 * Whether a step from feet at (`at`, `y`) along `dir` (a unit vector) keeps it on safe ground, looking up to SAFETY_PROBE
 * ahead (at a quarter, a half and all of it: a walk that clips a corner within the first quarter is seen): no ledge (a drop of more than a step), no Lava, Water or Abyss, no higher ground in the way. The ground is looked
 * at SAFETY_MARGIN to either side of each point too, so a walk that cuts an open corner between the points is not safe.
 */
export function stepIsSafe(arena: ArenaGeometry, tuning: TuningData, at: Vec2, y: number, dir: Vec2): boolean {
  if (dir.x === 0 && dir.z === 0) return true;
  const { stepUp } = tuning.fall;
  // Each look ahead is measured from the ground of the one before (the first from its feet), so walking down a slope
  // (a ramp) is a run of small steps down, not one drop off a ledge.
  const solid = (x: number, z: number, from: number) => {
    const g = groundBelow(arena, x, z, from + stepUp);
    return g !== null && from - g.y <= stepUp && !deadlyGround(arena, x, z, g.y) ? g : null;
  };
  let from = y;
  for (const k of hasLava(arena) ? [0.25, 0.5, 1] : [0.5, 1]) {
    const x = at.x + dir.x * SAFETY_PROBE * k;
    const z = at.z + dir.z * SAFETY_PROBE * k;
    const g = solid(x, z, from);
    if (!g || blockedAt(arena, x, z, g.y, tuning)) return false;
    for (const side of [-1, 1]) if (!solid(x + side * dir.z * SAFETY_MARGIN, z - side * dir.x * SAFETY_MARGIN, from)) return false;
    from = g.y;
  }
  return true;
}

/**
 * Whether a path of `length` m from feet at (`at`, `y`) along `dir` (a unit vector) keeps it on safe ground: `stepIsSafe` once per
 * SAFETY_PROBE, each from the ground found under the point before (none: not safe). A Wall in the way is not safe either.
 */
export function pathIsSafe(arena: ArenaGeometry, tuning: TuningData, at: Vec2, y: number, dir: Vec2, length: number): boolean {
  let x = at.x;
  let z = at.z;
  let feet = y;
  for (let covered = 0; covered < length; covered += SAFETY_PROBE) {
    if (!stepIsSafe(arena, tuning, { x, z }, feet, dir)) return false;
    x += dir.x * SAFETY_PROBE;
    z += dir.z * SAFETY_PROBE;
    const g = groundBelow(arena, x, z, feet + tuning.fall.stepUp);
    if (!g) return false;
    feet = g.y;
  }
  return true;
}

/** Whether the AI routes over a navmesh in this Duel's Arena: everywhere but a Battle's open field (a Crowd and no Walls, `routeTo`). */
function routesOnNavMesh(tuning: TuningData, state: SimState): boolean {
  return !(state.crowd && !battlefieldOf(arenaTuning(tuning, state.arena).battle, state.arena)?.heights.walk);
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
}

/** A rule-based AI Controller with the given difficulty, playing `style` (a Style from `tuning.ai.styles`, or explicit multipliers; default DEFAULT_STYLE). */
export function createAiController(tuning: TuningData, difficulty: AiDifficulty | string, style: AiStyle | string = DEFAULT_STYLE, options: AiControllerOptions = {}): AiController {
  const quirks = (options.quirks ?? []).map((q) => (typeof q === 'string' ? aiQuirk(tuning, q) : q));
  return new RuleAi(tuning, typeof difficulty === 'string' ? aiDifficulty(tuning, difficulty) : difficulty, typeof style === 'string' ? aiStyle(tuning, style) : style, quirks, options.walk === true);
}
