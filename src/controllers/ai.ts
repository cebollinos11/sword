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
import { type Action, arenaOf, bubblePlayer, createRng, type Direction, type FighterState, IDLE_INTENT, type Intent, jumpIsSafe, type JumpLink, mirrorDirection, navMesh, secondsToTicks, type SimState, throwTimings, TICK_SECONDS, type Vec2, whirlwindTimings } from '../sim';
import { arenaTuning } from '../sim/delver';
import { type AiDifficulty, type AiQuirk, type AiStyle, attackDirection, canWhirlwind, DEFAULT_STYLE, type TuningData, weaponByName } from '../tuning';
import type { Controller } from './controller';
import type { AiMemory, Ally, DefencePlan, Enemy, Mode, Observation, Sighting, TeamView } from './ai/types';
import { BAIT_FIRST, BAIT_HALF, BAIT_INSIDE, BESIDE, CHAMBER_AT, CHAMBER_SLOP, DEFEND_LEVEL, DEG, HOLD_BREAK_TICKS, HOVER_MARGIN, LAPSE, LATE_MIN, LATE_SHARE, LATE_SPREAD, LEVEL, PRESS_AHEAD_LEAD, SPIN_AHEAD, SPIN_LOOK, SPIN_OUT, SPIN_WAIT, SWING_IN, THREAT_REACH, THRUST_REACH, WALKING_AFTER, WHIRL_ALLY, WHIRL_BLOCK, WHIRL_CLEAR, WHIRL_NEAR, WHIRL_WATCH, ZERO } from './ai/constants';
import { aiDifficulty, aiQuirk, aiStyle, controllerSkill } from './ai/skill';
import { type AiContext, aimedAt, attacksOf, chance, defenceless, isKickThreat, isThreat, type Memory, pick, random, randomDirection, swingReach, tickRng, unit, world } from './ai/context';
import { forget, landsInTime, NEUTRAL, NO_STRAFE, observe, ownTimings, seenTimings, sight } from './ai/sight';
import { edgeKeep, pathIsSafe, retreat, safeMove, sidestep } from './ai/safety';
import { allyInLine, chooseFocus, clearLine, narrowLine, teamRoll, teamView, turnOf } from './ai/team';
import { kites, throwAim, toss } from './ai/throwing';
import { ballBand, readSpin, spinUnder } from './ai/spin';
import { aim, footwork, idleLife, keepClear, waitAtRing } from './ai/footwork';
import { beatOf, chooseDirection, goesFor, kicks, playFeint, pressOn, startAttack } from './ai/attack';
import { approach, escapeLink, flying, holdForLanding, holdingJump, hopStep, jumpFirst, leapAttack, leapRange, meetLanding, newJumpRun, routesOnNavMesh, takeJump } from './ai/jumping';
export { DEFENCE_KINDS, type DefenceKind, MODES, JUMP_STAGES, type Skill } from './ai/types';
export { aiDifficulty, aiStyle, aiQuirk, quirkSkill, controllerSkill, skillOf } from './ai/skill';
export { stepIsSafe, pathIsSafe } from './ai/safety';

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
