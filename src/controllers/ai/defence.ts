/**
 * Defence: how it meets an enemy Attack (`planDefence`, `defend`: Block, Duck, Chamber, Outpace, Back, or a Soak while armoured), breaking a
 * held Wind-up (`breakHold`), Kicks (`answersKick`, `bracesForKick`) and Throwables (`dodgeThrow`: a Block, a sidestep from one only a shield Blocks, or now
 * and then a Cartwheel).
 */
import * as DMath from '../../detMath';
import { type Action, BACKFLIP_MAX_CROUCH, chamberWindowTicks, type DaggerState, type Direction, disarmTicks, type FighterState, type Intent, mirrorDirection, poiseLeft, rightOf, type SimState, throwTimings, TICK_SECONDS, type Vec2, weaponless } from '../../sim';
import { attackDirection, isGiant, throwableTuning, weaponByName } from '../../tuning';
import { atan2Angle } from '../../math';
import type { DefencePlan, Enemy, Sighting, TeamView, ThrowPlan } from './types';
import { CHAMBER_AT, CROWD, DEG, HOVER_MARGIN, LEVEL, ZERO } from './constants';
import { type AiContext, aimedAt, blend, carriedReach, chance, circling, closeStep, inSight, isGiantStomp, isKickThreat, pick, random, randomDirection, swingReach, unit, thrustReach } from './context';
import { ownTimings, seenTimings } from './sight';
import { retreat, safeMove } from './safety';
import { allyInLine, LINE_CLOSE, LINE_MARGIN, LINE_NARROW, LINE_WIDE, teamRoll } from './team';
import { startAttack } from './attack';
import { wheelIsClear } from './cartwheel';
import { flipIsClear } from './cartwheel';
import { ballBand, readSpin, spinUnder } from './spin';
import { raiseTicks, shieldOf } from './shield';
import { unpinch } from './footwork';
import { answerTo } from './specialSeen';

/** Its own Wind-up Releasing at least this many Ticks before an attacker's is clearly ahead (`pressAhead`): it swings on. */
const PRESS_AHEAD_LEAD = 10;

/**
 * The Chamber timing error, part of the human feel (only with `humanMistakes`, so Easy, Normal and Hard play as they did): a
 * planned Chamber's press moves by up to this many Ticks × `mistakeRate`, either way (rounded to whole Ticks; never onto the
 * Tick it is planned on or before). Rolled once per Chamber planned, and only when the error can round to a Tick
 * (`CHAMBER_SLOP × mistakeRate` above 0.5), so an Expert, or an AI that never Chambers, draws nothing for it.
 */
const CHAMBER_SLOP = 4;

/** A blade no Block stops, or not all of (a wave's), it Ducks (a Left or a Right) at least this often; that one, and one without Recovery, it Chambers at least this often. */
const NO_BLOCK_DUCK = 0.5;
const NO_BLOCK_CHAMBER = 0.3;

/**
 * Out of the reach of a blade no Block stops, or of one that swings on faster than it can see, it Backflips (at this × its `footwork`, rolled once per Attack), up to
 * FLIP_SPREAD Ticks after it saw it and no later than FLIP_LATE after that: walking backward it is only walked down.
 */
const FLIP_RATE = 0.75;
/** Off a giant's line it steps round it on foot, at this × its `footwork`, rolled before the Backflip; what does neither Blocks, and is thrown down. */
const GIANT_ROUND = 0.8;
/** How much of its step round a giant goes in toward it. */
const GIANT_IN = 0.15;
const FLIP_SPREAD = 4;
const FLIP_LATE = 8;

/** A spin that is full from its first Tick is let go of at any moment, not on the first it could be: it presses its Chamber this many Ticks later, not to Disarm by accident. */
const FULL_SPIN_LATER = 2;

/** Under a Block it means, it slips across the line at this share of its `closeFootwork` (of a walk). */
const BLOCK_SIDESTEP = 0.5;

/** A Wind-up held this many Ticks past its held pose is one it may break (`holdBreak`). */
const HOLD_BREAK_TICKS = 15;

/** How far (m) a Kick is one to brace for (`kickBrace`): one walked in with reaches a Fighter standing still at about 2.45 m. */
const KICK_REACH = 2.5;

/** Bracing, it reads a Kick this many Ticks after it began (or its Reaction Time, if sooner): the leg lands 19 Ticks in at the earliest. */
const KICK_READ_TICKS = 12;

/** Breaking a hold, it backs out for this many Ticks, then baits: this many Ticks stepping in under its Block, as many back out. */
const BAIT_FIRST = 30;
const BAIT_HALF = 30;

/** Baiting, it steps this far (m) inside the attacker's reach. */
const BAIT_INSIDE = 0.15;

/** An enemy closing on it faster than this fraction of walk speed is walking after it. */
const WALKING_AFTER = 0.3;

/**
 * Human mistakes: at LATE_SHARE a mistake is a Block raised LATE_MIN Ticks late (plus up to LATE_SPREAD more), else one in a
 * Direction BESIDE the right one (never its opposite); for LAPSE_TICKS after its own Attack or being hit they are LAPSE times as likely.
 */
const LATE_SHARE = 0.6;
const LATE_MIN = 3;
const LATE_SPREAD = 6;
const LAPSE = 1.5;

const BESIDE: Readonly<Record<Direction, readonly Direction[]>> = { Overhead: ['Left', 'Right'], Thrust: ['Left', 'Right'], Left: ['Overhead', 'Thrust'], Right: ['Overhead', 'Thrust'] };

/** Reading a spin, it keeps its Block up until this far (m, × the spinner's Size) beyond where the spinner's ball lands, and backs out to twice that. */
const SPIN_OUT = 0.15;

/** Is this visible Action a Throw whose dagger is not out of the hand yet or has just left it (Wind-up or Release)? Not one that hauls in whom its hook caught. */
const isThrowThreat = (a: Action): a is Extract<Action, { kind: 'Throw' }> => a.kind === 'Throw' && a.phase !== 'Recovery' && a.rope?.with === undefined;

/**
 * Whether it answers the Kick of `kicker` it sees coming: always at `defendRate` 1 (drawing nothing, keeping no roll); else rolled once
 * per Kick (`kickRead`, kept while a Kick of that kicker is seen coming in reach).
 */
export function answersKick(ctx: AiContext, kicker: number): boolean {
  if (ctx.skill.defendRate >= 1) return true;
  if (ctx.memory.kickRead?.kicker !== kicker) ctx.memory.kickRead = { kicker, defend: chance(ctx, ctx.skill.defendRate) };
  return ctx.memory.kickRead.defend;
}

/**
 * Whether it braces for an enemy Kick aimed at it (`kickBrace` × `defendRate`, rolled once per Kick and kept while it is coming): it stops
 * moving, so the Kick only Shoves it. It reads the leg going up KICK_READ_TICKS after the Kick began rather than its Reaction Time (a
 * Beginner's is longer than the whole Wind-up), and from as far as a Kick reaches, not only within `ai.kickRange`. Drawing nothing and
 * keeping no roll at 0. Never a shield-bearer: any Kick knocks it down, so it backs away instead (`answerKickWithShield`).
 */
export function bracesForKick(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[]): boolean {
  if (ctx.skill.kickBrace <= 0 || ctx.skill.defendRate <= 0 || shieldOf(ctx, self)) return false;
  const at = state.tick - Math.min(ctx.reactionTicks, KICK_READ_TICKS);
  const seen = ctx.memory.seen.find((o) => o.tick === at);
  const kicker = enemies.find(({ i }) => {
    const o = seen?.fighters[i];
    if (!o || o.fallen || isGiantStomp(o.action) || !isKickThreat(o.action) || Math.abs(o.y - self.y) >= LEVEL) return false;
    return DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= KICK_REACH && inSight(ctx, self, o) && kicksAt(ctx, self, o);
  });
  if (!kicker) {
    ctx.memory.kickBrace = null;
    return false;
  }
  if (ctx.memory.kickBrace?.kicker !== kicker.i) ctx.memory.kickBrace = { kicker: kicker.i, brace: chance(ctx, ctx.skill.kickBrace * ctx.skill.defendRate) };
  return ctx.memory.kickBrace.brace;
}

/**
 * Whether the enemy Attack of `o`, `flat` (m) away, is meant for it, or its blade could plausibly reach it: aimed at it (`aimedAt`), or
 * it stands where the blade sweeps, as `allyInLine` reasons about its own (within LINE_MARGIN beyond `o`'s reach, a Thrust's a little
 * further, and LINE_WIDE of `o`'s facing for a Left or Right, LINE_NARROW for an Overhead or a Thrust; within CROWD, LINE_CLOSE and
 * LINE_WIDE). It errs toward defending: a Left at the ally beside it sweeps through it too. Part of the human feel, so only with
 * `humanMistakes` (Easy, Normal and Hard defend against any Attack in reach, as they did): a swing at its ally it lets be, and keeps its turn.
 */
export function swingsAt(ctx: AiContext, self: FighterState, seen: Sighting, flat: number): boolean {
  // A Rear Stab goes out behind its Fighter, so it is judged as if that faced the other way.
  const o = seen.action.kind === 'Attack' && seen.action.rear ? { ...seen, facing: seen.facing + Math.PI } : seen;
  if (ctx.skill.humanMistakes <= 0 || aimedAt(o, self)) return true;
  if (o.action.kind !== 'Attack') return false;
  const direction = o.action.direction;
  if (flat > swingReach(ctx, o) + (direction === 'Thrust' ? thrustReach(ctx, o) : 0) + LINE_MARGIN) return false;
  const sweeps = direction === 'Left' || direction === 'Right';
  const wide = flat < CROWD ? (sweeps ? LINE_CLOSE : LINE_WIDE) : sweeps ? LINE_WIDE : LINE_NARROW;
  const off = DMath.atan2(self.position.x - o.position.x, self.position.z - o.position.z) - o.facing;
  return Math.abs(atan2Angle(off)) <= wide;
}

/**
 * Whether the enemy Kick of `o` is meant for it (`aimedAt`): a Kick at its ally it does not freeze for. Only with `humanMistakes`
 * (Easy, Normal and Hard stand still for any Kick in reach, as they did).
 */
export function kicksAt(ctx: AiContext, self: FighterState, o: Sighting): boolean {
  return ctx.skill.humanMistakes <= 0 || aimedAt(o, self);
}

/**
 * An enemy Throw aimed at it, or its Throwable still on its way: turn to the thrower and Block, or, against one only a shield Blocks (a
 * Spear or a Fuma: `shieldOnly`) and no shield of its own, sidestep out of its path (`sidestep`): it never Blocks one of those without a
 * shield. At `cartwheelRate` (rolled once per throw it answers) it Cartwheels off the path of either kind instead (`wheelAway`). Whether it answers at all is rolled once per throw (`defendRate`; `mistakeRate` says no). A Block already up from before the
 * Throwable left the hand does not stop it, so once it is out it lets that go for a Tick and raises it again. (With `humanMistakes`, a dagger or a hook it must first see out, Reaction Time after it left.) Null when there is nothing to answer. With `humanMistakes` it sees a Throw only from a thrower within `ai.sight` of where it faces
 * (`inSight`): one from behind it lets be, as a person would, unless it turns and sees the Wind-up while it is still aimed at it.
 */
export function dodgeThrow(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent): Intent | null {
  const { throwRange } = ctx.tuning.ai;
  const aimed = enemies.find(({ o, flat, near }) => near && flat <= throwRange && isThrowThreat(o.action) && aimedAt(o, self));
  const aimedThrow = aimed && isThrowThreat(aimed.o.action) ? aimed.o.action : null;
  const newThrow = aimed && aimedThrow && (ctx.memory.throwPlan?.thrower !== aimed.i || ctx.memory.throwPlan.startTick !== aimedThrow.startTick);
  if (newThrow && !inSight(ctx, self, aimed.o)) {
    // A Throw from behind it (beyond `ai.sight`): unseen, so nothing to answer. It plans nothing yet (it may turn and see it in time), and
    // a plan kept for an earlier Throw of the same thrower must not answer this one.
    if (ctx.memory.throwPlan?.thrower === aimed.i) ctx.memory.throwPlan = null;
  } else if (aimed && aimedThrow && newThrow) {
    // Whether it defends at all (`defendRate`, drawing nothing at 1), then whether it errs.
    const react = chance(ctx, ctx.skill.defendRate) && !chance(ctx, ctx.skill.mistakeRate);
    // One it cannot Block (the thrower's kind, as anyone can see it in the hand, or any with no Weapon to Block with): the side it will step to.
    const dodges = react && (weaponless(self) || throwableTuning(ctx.tuning, aimed.o.throwable).shieldOnly) && shieldOf(ctx, self) === undefined;
    const wheels = react && chance(ctx, ctx.skill.cartwheelRate);
    const side = dodges || wheels ? dodgeSide(ctx, self, aimed.o) : undefined;
    ctx.memory.throwPlan = { thrower: aimed.i, startTick: aimedThrow.startTick, react, ...(dodges && { side }), ...(wheels && { wheel: side }) };
  }
  const plan = ctx.memory.throwPlan;
  if (!plan?.react) return null;
  const coming = state.daggers.find(
    (d) => d.owner === plan.thrower && d.thrownAt >= plan.startTick && (self.position.x - d.position.x) * d.velocity.x + (self.position.z - d.position.z) * d.velocity.z > 0,
  );
  const onItsWay = coming !== undefined;
  const thrower = enemies.find((e) => e.i === plan.thrower);
  // Its Throw still coming: a sidestep keeps on even once the thrower's aim is seen off it (it may yet turn to lead it).
  const throwing = thrower !== undefined && isThrowThreat(thrower.o.action) && thrower.o.action.startTick === plan.startTick;
  const aimedNow = plan.side !== undefined ? throwing : aimed !== undefined && aimed.i === plan.thrower && aimedThrow?.startTick === plan.startTick;
  if (!thrower || !(onItsWay || aimedNow)) return null;
  const own = self.action;
  const base = aimAt(thrower.o, thrower.flat);
  if (plan.wheel !== undefined) {
    const wheel = wheelAway(ctx, state, self, thrower, plan, plan.wheel, base);
    if (wheel !== undefined) return wheel;
  }
  if (plan.side !== undefined) return sidestep(ctx, state, self, thrower, plan.side, coming, base);
  if (own.kind === 'Block' && coming && state.tick - own.age < coming.thrownAt) {
    // It sees a dagger or a hook leave the hand only Reaction Time later, and holds the Block it has until then: from close enough, it is hit first.
    // (A shield meets what only a shield Blocks at once. Part of the human feel: Easy, Normal and Hard raise a fresh one at once, as they did.)
    const unseen = ctx.skill.humanMistakes > 0 && !throwableTuning(ctx.tuning, thrower.o.throwable).shieldOnly && state.tick - coming.thrownAt < ctx.reactionTicks;
    if (!unseen) return base;
  }
  return { ...base, block: true, direction: own.kind === 'Block' ? own.direction : 'Overhead' };
}

/** Against a Throwable it cannot Block, it starts its sidestep once the thrower's Release is at most this many Ticks off (as it reads the Wind-up). */
const DODGE_LEAD = 18;

/**
 * It Cartwheels off a Throwable's path from this many Ticks before the thrower's Release (as it reads the Wind-up): the thrower's aim is
 * then all but set, and the Throwable (which turns after its target a little) flies past. Much sooner the thrower turns with it, later it is hit.
 */
const WHEEL_LEAD = 5;

/** Off a Throwable's path by less than this (m), it keeps to the side it planned rather than read which side of the path it is on. */
const DODGE_EDGE = 0.1;

/**
 * The side it plans to sidestep a Throwable it cannot Block (1 its right as it faces `thrower`, -1 its left): the side of the thrower's
 * aim line it already stands on, or, standing on it, the side it circles.
 */
function dodgeSide(ctx: AiContext, self: FighterState, thrower: Sighting): 1 | -1 {
  const toward = unit({ x: thrower.position.x - self.position.x, z: thrower.position.z - self.position.z });
  const off = lineSide(self.position, thrower.position, { x: DMath.sin(thrower.facing), z: DMath.cos(thrower.facing) }, toward);
  return Math.abs(off) > DODGE_EDGE ? (off > 0 ? 1 : -1) : ctx.memory.strafe.sign >= 0 ? 1 : -1;
}

/**
 * How far (m) `at` stands off the line through `from` along `along`, measured across `toward` (positive to the right of one facing along
 * `toward`: right = (-toward.z, toward.x), as `blend` steps).
 */
function lineSide(at: Vec2, from: Vec2, along: Vec2, toward: Vec2): number {
  const a = unit(along);
  const wx = at.x - from.x;
  const wz = at.z - from.z;
  const k = wx * a.x + wz * a.z;
  return (wx - a.x * k) * -toward.z + (wz - a.z * k) * toward.x;
}

/**
 * Sidestepping a Throwable it cannot Block, facing the thrower: a juke. From DODGE_LEAD Ticks before the Release it reads coming, it walks
 * across the line to `side`; from the Release (as it reads it) it cuts back the other way, off the line a thrower leading its walk aims at;
 * once it has seen the Throwable out (Reaction Time after it left the hand), away from the side of its path it stands on (the way it is
 * already going while it stands on the path). It raises no Block (none stops it). Before all that, Idle, it holds its ground rather than
 * walk in (the nearer it stands, the shorter the flight it has to clear), unless it can close and land a blow first (`closesFirst`): it
 * then carries on (null), as it does in any other Action.
 */
function sidestep(ctx: AiContext, state: SimState, self: FighterState, thrower: Enemy, side: 1 | -1, coming: DaggerState | undefined, base: Intent): Intent | null {
  const action = thrower.o.action;
  const left = action.kind === 'Throw' && action.phase === 'Wind-up' ? throwTimings(ctx.tuning, state.fighters[thrower.i]!).windUpEnd - thrower.o.motionTick - ctx.reactionTicks : 0;
  if (left > DODGE_LEAD) return closesFirst(ctx, self, thrower.flat, left) || self.action.kind !== 'Idle' ? null : { ...base, move: ZERO };
  const toward = unit({ x: thrower.o.position.x - self.position.x, z: thrower.o.position.z - self.position.z });
  let dir = left > 0 ? side : -side;
  if (coming !== undefined && state.tick - coming.thrownAt >= ctx.reactionTicks) {
    const off = lineSide(self.position, coming.position, { x: coming.velocity.x, z: coming.velocity.z }, toward);
    if (Math.abs(off) > DODGE_EDGE) dir = off > 0 ? 1 : -1;
  }
  // No Block: let one go that is up (a shield-less Block only slows it).
  return { ...base, move: self.air ? ZERO : safeMove(ctx, state, self, blend(toward, 0, dir)) };
}

/**
 * Meaning to Cartwheel off a Throwable's path (`ThrowPlan.wheel`, to `side`, else to the other): until WHEEL_LEAD before the Release it reads
 * coming it holds its ground as it does before a sidestep (or carries on, null), then it goes. Undefined when it cannot (it is
 * not Idle, faces away, is too near the thrower, saw the Throwable leave the hand, or has no safe side): it drops the idea, as soon as it
 * would start a sidestep, and answers as it would without.
 */
function wheelAway(ctx: AiContext, state: SimState, self: FighterState, thrower: Enemy, plan: ThrowPlan, side: 1 | -1, base: Intent): Intent | null | undefined {
  const { wheel: _, ...without } = plan;
  const action = thrower.o.action;
  const left = action.kind === 'Throw' && action.phase === 'Wind-up' ? throwTimings(ctx.tuning, state.fighters[thrower.i]!).windUpEnd - thrower.o.motionTick - ctx.reactionTicks : -1;
  if (left > DODGE_LEAD) return closesFirst(ctx, self, thrower.flat, left) || self.action.kind !== 'Idle' ? null : { ...base, move: ZERO };
  const room = WHEEL_RANGE + 2 * throwableTuning(ctx.tuning, thrower.o.throwable).radius;
  if (left >= 0 && self.action.kind === 'Idle' && !self.air && self.crouch <= BACKFLIP_MAX_CROUCH && thrower.flat >= room) {
    const toward = unit({ x: thrower.o.position.x - self.position.x, z: thrower.o.position.z - self.position.z });
    const right = rightOf(self.facing);
    const facing = DMath.sin(self.facing) * toward.x + DMath.cos(self.facing) * toward.z > WHEEL_FACING;
    // Still turning to the thrower, it has until WHEEL_LEAD.
    if (!facing && left > WHEEL_LEAD) return { ...base, move: ZERO };
    const way = facing ? [side, -side].map((k) => ({ x: right.x * k, z: right.z * k })).find((d) => wheelIsClear(ctx, state, self, d)) : undefined;
    if (way && left > WHEEL_LEAD) return { ...base, move: ZERO };
    if (way) {
      ctx.memory.throwPlan = without;
      return { ...base, move: way, jump: true, cartwheel: true };
    }
  }
  ctx.memory.throwPlan = without;
  return undefined;
}

/**
 * It Cartwheels only from at least this far (m) from the thrower, and twice the Throwable's own radius more (a Fuma is wide): nearer, the
 * Throwable is on it before it is clear of the path.
 */
const WHEEL_RANGE = 3;

/** It Cartwheels only facing the thrower to within about 45 degrees (the cosine): the Cartwheel goes to its side as it stands. */
const WHEEL_FACING = 0.7;

/**
 * Whether, `dist` from a thrower whose Release it reads `left` Ticks off, it stands in its swing reach, or could walk into it and Release a
 * blow before its juke would have to start (DODGE_LEAD before that Release). Further, walking in only shortens the flight it must clear.
 */
function closesFirst(ctx: AiContext, self: FighterState, dist: number, left: number): boolean {
  const walk = Math.ceil(Math.max(0, dist - swingReach(ctx, self)) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
  return walk === 0 || Math.max(ownTimings(ctx, self, 'Overhead').windUpEnd, walk) + DODGE_LEAD <= left;
}

/**
 * Stepping out of a spin it read (`readSpin`): it backs out to twice SPIN_OUT beyond where the spinner's ball lands, its Block
 * up until it is SPIN_OUT beyond it; out there it stands Idle (ready to punish the whiff), and lets a Release seen from there go by.
 */
function backOut(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, base: Intent, meets: Direction): Intent {
  const own = self.action;
  const shield = shieldOf(ctx, self) !== undefined;
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const theirReach = ballBand(ctx, seen, atk.direction).hi;
  const out = SPIN_OUT * (seen.size?.height ?? 1);
  // Its Block stays up until it stands clear of the ball's edge (which the measured band only roughly gives).
  const inReach = flat <= theirReach + out;
  if (atk.phase === 'Release') return inReach ? guard(own, base, meets, shield) : base;
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  const radial = Math.max(-1, Math.min(0, (flat - theirReach - 2 * out) * 2.5));
  const move = radial > -0.15 ? ZERO : safeMove(ctx, state, self, { x: toward.x * radial, z: toward.z * radial });
  // In its reach, or with a Wind-up of its own that would Release at nothing out there: its Block (a Block Feint) up.
  if (inReach || (own.kind === 'Attack' && own.phase === 'Wind-up')) return { ...guard(own, base, meets, shield), move: otherBlock(own, meets, shield) ? ZERO : move };
  return { ...base, move: own.kind === 'Block' ? ZERO : move };
}

/**
 * Meet the seen Attack as planned for it (rolled once per Attack): Block it in the Direction that meets it
 * (unless the roll made it a mistake), Crouch under a Left or Right, Chamber it, or swing on when its own
 * Wind-up lands first (neither of those, played as one of a team, with an ally where its blade would sweep). Null when its plan
 * for it is None (`defendRate`).
 */
export function defend(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, base: Intent, team: TeamView | null): Intent | null {
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const attackStart = seen.attackStart!;
  const meets = mirrorDirection(atk.direction);
  // A Soak is re-planned the Tick its armour would no longer hold this Hit (another Hit spent it).
  const fresh = ctx.memory.defencePlan?.attacker !== attacker || ctx.memory.defencePlan.attackStart !== attackStart || (ctx.memory.defencePlan.kind === 'Soak' && !soaks(ctx, state, self));
  // Its own spin under way: spin on through an Attack that Releases after it, or let it go first.
  const spun = fresh ? spinUnder(ctx, state, self, attacker, seen, flat, base, team) : null;
  if (spun) return spun;
  if (fresh) {
    // Played as one of a team, it swings into no Attack (a Chamber, an Outpace) with an ally in its swing line.
    const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
    const swings = team === null || !teamRoll(ctx) || !allyInLine(ctx, self, team, toward, flat, swingReach(ctx, self), 'Left');
    ctx.memory.defencePlan = planDefence(ctx, state, self, attacker, seen, flat, attackStart, meets, swings);
    const kind = ctx.memory.defencePlan.kind;
    ctx.memory.attackPlan = kind === 'Outpace' || kind === 'None' || kind === 'Soak' ? ctx.memory.attackPlan : null;
  }
  // It does not defend this Attack (`defendRate`): nothing to do here, it carries on with its own plan.
  if (ctx.memory.defencePlan!.kind === 'None') return null;
  // Its armour takes it (`soaks`): within reach and free, it swings back into the Attack (the trade its Poise wins); else on with its plan.
  if (ctx.memory.defencePlan!.kind === 'Soak') {
    if (self.action.kind === 'Idle' && !self.air && !self.sheathed && flat <= swingReach(ctx, self)) return startAttack(ctx, state.tick, self, seen, flat, base, { timed: true });
    return null;
  }
  // No Block stops its blade (`unblockable`), and it has read that: whatever it does, it does not end in one.
  // (Nor any Block a giant's, without being thrown down: what it did not mean to Block it does not fall back on Blocking either.)
  const noBlock = answerTo(ctx, seen)?.noBlock === true || (isGiant(seen.size) && ctx.memory.defencePlan!.kind !== 'Block');
  // (Under Hellfire every swing is a full spin: were each Chamber an early one, the first would Disarm it. `disarmRate` says how often.)
  if (atk.charge !== undefined) readSpin(ctx, state, self, seen, flat, meets, team, noBlock ? () => chamberPress(ctx, FULL_SPIN_LATER) : undefined);
  const own = self.action;
  const shield = shieldOf(ctx, self) !== undefined;
  const broken = noBlock || ctx.memory.defencePlan!.kind === 'Back' ? null : breakHold(ctx, state, self, seen, flat, base, meets);
  if (broken) return broken;
  let plan = ctx.memory.defencePlan!;
  switch (plan.kind) {
    case 'Back':
      // A Backflip it means (`pressAt`): let go of a Block for it first. Its moment gone by, or no room left behind it: on foot, or into a Block that helps.
      if (plan.pressAt >= 0 && state.tick <= plan.pressAt + FLIP_LATE && !self.air && (own.kind === 'Idle' || own.kind === 'Block') && flipIsClear(ctx, state, self)) {
        return own.kind === 'Idle' && state.tick >= plan.pressAt ? { ...base, move: { x: -DMath.sin(self.facing), z: -DMath.cos(self.facing) }, jump: true, backflip: true } : base;
      }
      if (noBlock && plan.raiseAt !== undefined && state.tick < plan.raiseAt) return base;
      if (!noBlock && plan.pressAt >= 0) {
        plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
        break;
      }
      if (noBlock) return stepOut(ctx, state, self, seen, flat, base);
      return backOut(ctx, state, self, seen, flat, base, meets);
    case 'Duck':
      // Reading the look: a Left or Right swung looking down hits a Crouch, so Block it instead.
      if (!plan.reads || !lowLook(ctx, seen)) return { ...base, crouch: true };
      if (noBlock) return stepOut(ctx, state, self, seen, flat, base);
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    case 'Outpace':
      // Its own Wind-up lands first: let it go (it may already have Released).
      if (own.kind === 'Attack') return base;
      if (noBlock) return stepOut(ctx, state, self, seen, flat, base);
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    case 'Chamber': {
      if (state.tick < plan.pressAt) return own.kind === 'Idle' || noBlock ? base : { ...base, block: true, direction: meets };
      if (state.tick === plan.pressAt && (own.kind === 'Idle' || (own.kind === 'Fall' && self.air?.jumped))) return { ...base, attack: true, direction: meets };
      // Pressed: let its Attack run until it can see whether it met the Release, then on while that Release lasts (the
      // Chamber lands only when the blades meet) and once it has (the attacker Staggers, Chambered): its counter swings.
      // Still threatened by a Wind-up held past the press, Block (a Block Feint).
      const took = seen.action.kind === 'Stagger' && seen.action.cause === 'Chambered';
      if (own.kind === 'Attack' && (state.tick <= plan.pressAt + ctx.reactionTicks + 2 || atk.phase === 'Release' || took)) return base;
      if (noBlock) return stepOut(ctx, state, self, seen, flat, base);
      plan = ctx.memory.defencePlan = { ...plan, kind: 'Block', direction: meets };
      break;
    }
    case 'Block':
      // Planned before it read that no Block stops this blade.
      if (noBlock) return stepOut(ctx, state, self, seen, flat, base);
      // A late Block (a human mistake, or a shield's timing mistake: `planDefence`): not raised yet.
      if (plan.raiseAt !== undefined && state.tick < plan.raiseAt && !(own.kind === 'Block' && (shield || own.direction === plan.direction))) return base;
      break;
  }
  const guarded = guard(own, base, plan.direction, shield);
  // Its Block up as it means it, or its own Attack's recoil off a Block, in a pincer (`keepInView`): it steps out of it, keeping its distance to its target.
  const pinch = ctx.pinch;
  const steps = (own.kind === 'Block' && !otherBlock(own, plan.direction, shield)) || (own.kind === 'Stagger' && own.cause === 'Blocked');
  const out = pinch && steps && !self.air ? unpinch(ctx, state, self, DMath.hypot(pinch.target.position.x - self.position.x, pinch.target.position.z - self.position.z), ctx.skill.footwork) : null;
  if (out) return { ...guarded, move: out };
  if (own.kind !== 'Block' || otherBlock(own, plan.direction, shield) || self.air) return guarded;
  // Else it slips across the line under it, the side it circles (`closeFootwork`, BLOCK_SIDESTEP of it).
  const side = circling(ctx) * BLOCK_SIDESTEP * closeStep(ctx, team !== null);
  if (side === 0) return guarded;
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  return { ...guarded, move: safeMove(ctx, state, self, blend(toward, 0, side)) };
}

/** How far (m) beyond the reach of one that swings on faster than it can see it still crouches under its guard. */
const COVER_MARGIN = 0.3;

/**
 * In the reach of one whose blade comes round again (`noOpening`, a Flurry) sooner than its own Reaction Time: any Block it raises at what it sees is late. It crouches
 * under a high guard instead, which leaves a Left and a Right to pass over it and stops an Overhead: only a Thrust, or a swing aimed low, gets through. Stopped so, the
 * other Staggers, and it comes up and strikes. Null: it can see the blows coming, or has a shield, that stops them all.
 */
export function takesCover(ctx: AiContext, self: FighterState, enemies: readonly Enemy[], aimAt: (o: Sighting, flat: number) => Intent): Intent | null {
  const { kind } = self.action;
  if (weaponless(self) || self.sheathed || self.air || shieldOf(ctx, self) || (kind !== 'Idle' && kind !== 'Block' && kind !== 'Stagger' && kind !== 'Knockdown')) return null;
  const swift = enemies.find(({ o, flat, near }) => near && answerTo(ctx, o)?.noOpening === true && o.action.kind !== 'Stagger' && o.action.kind !== 'Knockdown' && flat <= swingReach(ctx, o) + COVER_MARGIN && aimedAt(o, self));
  if (!swift) return null;
  const { action } = swift.o;
  // (From what it sees of the swing under way; between two, of the last kind it can be sure of.)
  if (seenTimings(ctx, swift.o, action.kind === 'Attack' ? action.direction : 'Overhead', action.kind === 'Attack' && action.rear).windUpEnd > ctx.reactionTicks) return null;
  ctx.memory.attackPlan = ctx.memory.feintPlan = ctx.memory.defencePlan = null;
  // (A Block in another Direction it lets go of first.)
  return { ...aimAt(swift.o, swift.flat), crouch: true, ...(!(kind === 'Block' && self.action.direction !== 'Overhead') && { block: true, direction: 'Overhead' as const }) };
}

/** Out of the reach of a blade no Block stops: straight back (round a giant, that turns too slowly to follow and is beside itself once it has swung), a Wind-up of its own let go first (through a Block, from which it is free the Tick after). */
function stepOut(ctx: AiContext, state: SimState, self: FighterState, seen: Sighting, flat: number, base: Intent): Intent {
  if (self.action.kind === 'Attack' && self.action.phase === 'Wind-up') return { ...base, block: true, direction: self.action.direction };
  const away = flat > 1e-6 ? { x: (self.position.x - seen.position.x) / flat, z: (self.position.z - seen.position.z) / flat } : ZERO;
  if (isGiant(seen.size)) return { ...base, move: safeMove(ctx, state, self, blend({ x: -away.x, z: -away.z }, GIANT_IN, circling(ctx) >= 0 ? 1 : -1)) };
  return { ...base, move: retreat(ctx, state, self, away) };
}

/**
 * Raise (or keep) a Block in `direction`: a Block's Direction is fixed on press, so one in another Direction is dropped for a Tick first. Mid-Wind-up,
 * pressing block Feints into the Block. A `shield` Block guards every Direction: it keeps whichever it holds (dropping it would start the raise over).
 */
function guard(own: Action, base: Intent, direction: Direction, shield: boolean): Intent {
  if (own.kind === 'Block' && shield) return { ...base, block: true, direction: own.direction };
  if (own.kind === 'Block' && own.direction !== direction) return base;
  return { ...base, block: true, direction };
}

/** Whether `own` is a Block other than one in `direction` (one it would drop to raise that): never a `shield` Block, which guards every Direction. */
const otherBlock = (own: Action, direction: Direction, shield: boolean): boolean => own.kind === 'Block' && own.direction !== direction && !shield;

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
  const theirReach = swingReach(ctx, seen) + (atk.direction === 'Thrust' ? thrustReach(ctx, seen) : 0);
  if (atk.phase === 'Release') return plan.holdBreak?.go && flat > theirReach + 0.1 ? base : null;
  const { windUpEnd } = seenTimings(ctx, seen, atk.direction, atk.rear);
  const held = state.tick - ctx.reactionTicks - plan.attackStart - windUpEnd;
  if (atk.phase !== 'Wind-up' || held < HOLD_BREAK_TICKS) return null;
  if (!plan.holdBreak) plan = ctx.memory.defencePlan = { ...plan, holdBreak: { go: chance(ctx, ctx.skill.holdBreak), at: state.tick } };
  if (!plan.holdBreak!.go) return null;
  const own = self.action;
  const shield = shieldOf(ctx, self) !== undefined;
  const toward = unit({ x: seen.position.x - self.position.x, z: seen.position.z - self.position.z });
  // Walking after it while holding: let it come on under its Block, and Kick it once in range (a mover is knocked
  // down, unless a giant), letting the Block go for a Tick first.
  const closing = -(seen.velocity.x * toward.x + seen.velocity.z * toward.z) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS);
  if (closing > WALKING_AFTER && !isGiant(seen.size)) {
    // Where it is by now, carrying on as seen.
    const lead = ctx.reactionTicks;
    const gap = DMath.hypot(seen.position.x + seen.velocity.x * lead - self.position.x, seen.position.z + seen.velocity.z * lead - self.position.z);
    if (gap <= ctx.tuning.ai.kickRange && self.crouch < 0.5) {
      if (own.kind === 'Idle') return { ...base, kick: true };
      if (own.kind === 'Block') return base;
    }
    return guard(own, base, meets, shield);
  }
  const k = state.tick - plan.holdBreak!.at;
  const baiting = k >= BAIT_FIRST && Math.floor((k - BAIT_FIRST) / BAIT_HALF) % 2 === 0;
  const spacing = baiting ? theirReach - BAIT_INSIDE : theirReach + HOVER_MARGIN;
  const radial = Math.max(-1, Math.min(1, (flat - spacing) * 2.5));
  const move = Math.abs(radial) < 0.15 ? ZERO : safeMove(ctx, state, self, { x: toward.x * radial, z: toward.z * radial });
  // Its Block up while in its reach; out of it, Idle, ready to punish.
  if (flat <= theirReach + 0.1 || baiting) return { ...guard(own, base, meets, shield), move: otherBlock(own, meets, shield) ? ZERO : move };
  return { ...base, move: own.kind === 'Block' ? ZERO : move };
}

/**
 * Whether its armour would soak a Hit now (docs/plans/poise.md): standing on the ground, with Poise left over even if the Hit is a
 * Heavy Blow (`fighter.poise.heavyCost`; whether a swing lands heavy it cannot tell in advance). So it never lets a Hit break its Poise on
 * purpose: on its last points it defends as ever. Its own Poise it knows at once: no Reaction Time.
 */
export function soaks(ctx: AiContext, state: SimState, self: FighterState): boolean {
  const rule = ctx.tuning.fighter.poise;
  if (!rule || self.air) return false;
  return poiseLeft(self, state.tick, ctx.tuning) > rule.heavyCost;
}

function planDefence(ctx: AiContext, state: SimState, self: FighterState, attacker: number, seen: Sighting, flat: number, attackStart: number, meets: Direction, swings: boolean): DefencePlan {
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const plan = (kind: DefencePlan['kind'], direction = meets, pressAt = -1): DefencePlan => ({ attacker, attackStart, kind, direction, pressAt });
  // Whether it defends at all (`defendRate`, a Quirk's: Dumb never does). Not a mistake: at 1 it draws nothing.
  if (!chance(ctx, ctx.skill.defendRate)) return plan('None');
  // Armoured (docs/plans/poise.md): while its Poise outlasts this Hit, it lets the armour take it and fights on (a trade it wins).
  // Not one that heals by its Hits (`noTrade`).
  if (soaks(ctx, state, self) && !answerTo(ctx, seen)?.noTrade && !answerTo(ctx, seen)?.spare) return plan('Soak');
  // A human mistake (`humanMistakes`): likelier while shaken; usually a late Block, else one beside the right Direction.
  const human = chance(ctx, ctx.skill.humanMistakes);
  const rate = human && state.tick < ctx.memory.shaken ? Math.min(1, ctx.skill.mistakeRate * LAPSE) : ctx.skill.mistakeRate;
  const shield = shieldOf(ctx, self);
  const answer = answerTo(ctx, seen);
  const noBlock = answer?.noBlock === true;
  // A giant's blade throws down whoever Blocks it: that saves the wound, but anything else is better.
  const giant = isGiant(seen.size);
  if (random(ctx) < rate) {
    // Knowing that no Block stops it, its mistake is to be late out of its way, never a Block.
    if (noBlock) return { ...plan('Back'), raiseAt: state.tick + LATE_MIN + Math.floor(random(ctx) * (LATE_SPREAD + 1)) };
    // With a shield no Direction can be wrong: its mistake is the timing, a shield raised too late to count against this blow.
    if (shield) return { ...plan('Block'), raiseAt: lateShield(ctx, state, seen, raiseTicks(shield)) };
    if (!human) return plan('Block', randomDirection(ctx, meets));
    if (random(ctx) < LATE_SHARE) return { ...plan('Block'), raiseAt: state.tick + LATE_MIN + Math.floor(random(ctx) * (LATE_SPREAD + 1)) };
    return plan('Block', pick(ctx, BESIDE[meets]));
  }
  const own = self.action;
  const theirs = seenTimings(ctx, seen, atk.direction, atk.rear);
  // How many Ticks until their Release, if they let go as soon as they can (as far as their pose shows).
  const theirRelease = atk.phase === 'Wind-up' ? Math.max(0, theirs.windUpEnd - seen.motionTick - ctx.reactionTicks) : 0;
  if (swings && own.kind === 'Attack' && own.phase === 'Wind-up' && flat <= carriedReach(ctx, self, own.direction)) {
    const mine = ownTimings(ctx, self, own.direction);
    const lead = theirRelease - Math.max(0, mine.windUpEnd - self.motion.tick);
    // Clearly ahead (`pressAhead`): it swings on rather than give up the hit it would land first.
    if (lead >= PRESS_AHEAD_LEAD && chance(ctx, ctx.skill.pressAhead)) return plan('Outpace');
    if (lead > 6 && chance(ctx, ctx.skill.preempt)) return plan('Outpace');
  }
  // Against a blade no Block stops it Ducks and Chambers more readily (NO_BLOCK_DUCK, NO_BLOCK_CHAMBER), and else steps out of its reach.
  const eager = noBlock || giant || (answer?.through === true && (atk.direction === 'Left' || atk.direction === 'Right'));
  // One that swings on without Recovery it Chambers more readily too: there is no other opening.
  const chamberRate = eager || answer?.noOpening ? Math.max(NO_BLOCK_CHAMBER, ctx.skill.chamberRate) : ctx.skill.chamberRate;
  // Out of the reach of it altogether, off one it cannot Block, or cannot see fast enough to (a shield stops that one whatever its Direction).
  const flips = (): boolean => (noBlock || giant || (answer?.noOpening === true && !shield)) && (own.kind === 'Idle' || own.kind === 'Block') && !self.air && !self.sheathed && self.crouch <= BACKFLIP_MAX_CROUCH && flipIsClear(ctx, state, self) && chance(ctx, FLIP_RATE * ctx.skill.footwork);
  if (!noBlock && !giant && flips()) return plan('Back', meets, state.tick);
  // A shield guards a Left or Right already: it never Ducks one.
  if ((atk.direction === 'Left' || atk.direction === 'Right') && !self.air && (!shield || noBlock || giant) && chance(ctx, eager ? Math.max(NO_BLOCK_DUCK, ctx.skill.duckRate) : ctx.skill.duckRate)) {
    // Reading the look: never Duck a swing seen coming low (it would hit the Crouch).
    if (!chance(ctx, ctx.skill.lowSwingRead)) return plan('Duck');
    return lowLook(ctx, seen) ? { ...plan('Block'), reads: true } : { ...plan('Duck'), reads: true };
  }
  // Sheathed, its press would only Draw: no Chamber. Nor in a Direction its Weapon lacks (a Flail against a Thrust): the press would Attack Overhead.
  // A shield-bearer never Chambers (its Attack goes on as a Trade or a Hit).
  const canChamber = !shield && attackDirection(weaponByName(ctx.tuning, self.weapon), meets) === meets;
  if (atk.phase === 'Wind-up' && seen.motionTick < theirs.windUpEnd && own.kind === 'Idle' && !self.air && !self.sheathed && swings && canChamber && chamberRate > 0) {
    // Their first Release Tick is seen.tick + (windUpEnd + 1 - motionTick); press so the Chamber is made CHAMBER_AT Ticks into it, or later (`chamberPress`).
    const release = state.tick - ctx.reactionTicks + theirs.windUpEnd - 1 - seen.motionTick;
    if (release + CHAMBER_AT > state.tick && chance(ctx, chamberRate)) return plan('Chamber', meets, Math.max(state.tick + 1, release + chamberPress(ctx)));
  }
  // A giant's wind-up is long enough to step round it on foot (`stepOut`).
  if (giant && chance(ctx, GIANT_ROUND * ctx.skill.footwork)) return plan('Back', meets);
  if ((noBlock || giant) && flips()) return plan('Back', meets, state.tick + Math.floor(random(ctx) * (FLIP_SPREAD + 1)));
  return plan(noBlock ? 'Back' : 'Block');
}

/**
 * A shield's timing mistake: the Tick it (re)raises its shield, late against the Attack `seen` winds up, so that it has been held fewer
 * than `raise` Ticks (`shield.raiseSeconds`) when the blade arrives, as near as it can tell: a third of the way into the Release, when the
 * attacker lets go as soon as it can. Anywhere from `raise` Ticks short of that to the moment itself (rolled).
 */
function lateShield(ctx: AiContext, state: SimState, seen: Sighting, raise: number): number {
  const atk = seen.action as Extract<Action, { kind: 'Attack' }>;
  const { windUpEnd, releaseEnd } = seenTimings(ctx, seen, atk.direction, atk.rear);
  const release = atk.phase === 'Wind-up' ? Math.max(0, windUpEnd - seen.motionTick - ctx.reactionTicks) : 0;
  const contact = release + Math.ceil((releaseEnd - windUpEnd) / 3);
  return state.tick + Math.max(1, contact - raise + 1 + Math.floor(random(ctx) * raise));
}

/**
 * How many Ticks into the Release (1 = its first) it presses a Chamber just planned, its timing error in it (`chamberSlop`). At `disarmRate` it
 * means to Disarm and presses at CHAMBER_AT (any other `later` Ticks later than it has to), as an AI Chamber ever was; else just after the Ticks that Disarm (`disarmTicks`), no error
 * taking it back into them (nor out of the Chamber window): how often it Disarms is `disarmRate`'s to say. Draws nothing for it at a rate of 0 (or
 * 1), nor with Disarming off (`chamber.disarmSeconds` 0), when every Chamber is pressed at CHAMBER_AT.
 */
function chamberPress(ctx: AiContext, later = 0): number {
  const slop = chamberSlop(ctx);
  const disarms = disarmTicks(ctx.tuning);
  if (disarms < CHAMBER_AT || chance(ctx, ctx.skill.disarmRate)) return CHAMBER_AT + slop;
  const after = disarms + 1 + later;
  return Math.max(after, Math.min(chamberWindowTicks(ctx.tuning), after + slop));
}

/** The Chamber timing error (`CHAMBER_SLOP`) for a Chamber just planned, in Ticks: draws only when it can be a whole Tick. */
function chamberSlop(ctx: AiContext): number {
  const most = ctx.skill.humanMistakes > 0 ? CHAMBER_SLOP * ctx.skill.mistakeRate : 0;
  return most > 0.5 ? Math.round((random(ctx) * 2 - 1) * most) : 0;
}
