/**
 * Fighting with its fists (`weaponless`: an unarmed Delver Troop, or a Player an AI took over with no Weapon left). It cannot Block, a Punch
 * interrupts nothing (ADR 0036), and a blade outreaches it; but no Block stops a fist, and it runs until it Punches. Backing off only gives the
 * blade its distance back (it loses that fight), so it gets in and stays in:
 *  - it runs in and Punches as soon as that run reaches (`boxing`, `strikeReach`), one Punch into the next (`pressFists`);
 *  - it aims at, and runs to, where a moving target is by now, not where it was seen (`led`);
 *  - an Attack coming it slips: it steps across the swing, still Punching (`slip`);
 *  - now and then it takes a breather (less readily at a higher `chainRate`), circling out of its own reach, which an opening ends (`fistOpening`);
 *  - from a Whirlwind it runs (`fleeWhirlwind`).
 * A Disarmed Fighter fights so too, while it does not go for its Weapon (`ai/fetch.ts`).
 * Its plans are kept in the memory an armed AI uses (`defencePlan`, `attackPlan`), so nothing new is saved.
 */
import * as DMath from '../../detMath';
import { type Action, type FighterState, IDLE_INTENT, type Intent, kickTimings, mirrorDirection, punchSlowed, punchTimings, secondsToTicks, type SimState, TICK_SECONDS, type Vec2 } from '../../sim';
import type { AttackPlan, Enemy, Sighting, TeamView, Turn } from './types';
import { ZERO } from './constants';
import { type AiContext, blend, chance, defenceless, random, swingReach, unit, thrustReach } from './context';
import { safeMove } from './safety';
import { goesFor } from './attack';
import { footwork } from './footwork';
import { answerTo } from './specialSeen';

/** It treats an enemy's Attack as able to reach it this far (m) beyond the enemy's reach: a step taken into the swing. */
const CLEAR = 0.45;

/** It walks into its Punch until this near (m) its target. */
const IN_CLOSE = 0.85;

/** Slipping an Attack, it still steps in this much for each step across. */
const SLIP_IN = 0.4;

/** Running off, it outruns an Attack while at least this share of its way leads away from the attacker. */
const OUTRUNS = 0.3;

/** Ticks into a Punch's Release at which the fist reaches out in front. */
const FIST_OUT = 5;

/** It never takes a target to have come nearer than this (m), nor to have gone further round it than this (radians). */
const TOUCHING = 0.6;
const MOST_ROUND = 3;

/** It holds a Punch's Wind-up for its target to come into reach at most this many Ticks past its press. */
const HOLD = 30;

/** Its chance per Punch of a breather after it, at a `chainRate` of 0 (none at 1). */
const BREATHERS = 0.4;
/** A breather lasts this many Ticks, plus up to as many more. */
const BREATHER = 20;
/** How far (m) from its target it circles through a breather. */
const BREATHE_AT = 1.5;
/** The share of its speed it circles at then. */
const DANCE = 0.55;

/** A Whirlwind it keeps this far (m) beyond the reach of. */
const SPIN_CLEAR = 1.2;

/** What `ai.ts` works out for a Tick, as far as the fists need it. */
export interface Bout {
  readonly state: SimState;
  readonly self: FighterState;
  readonly seen: { readonly tick: number };
  readonly target: Sighting;
  readonly targetIndex: number;
  readonly dist: number;
  readonly base: Intent;
  readonly toward: Vec2;
  readonly team: TeamView | null;
}

/**
 * `b` with its target led: where it is by now (it is seen `reactionTicks` late), if it went on as it was seen moving, round this Fighter and
 * toward or away from it. Without it, one that only keeps walking is never where the fist goes.
 */
function led(ctx: AiContext, b: Bout): Bout {
  const { target, toward, dist } = b;
  const { x, z } = target.velocity;
  if ((x === 0 && z === 0) || dist < 1e-6) return b;
  const ticks = ctx.reactionTicks;
  const out = Math.max(Math.min(dist, TOUCHING), dist + (x * toward.x + z * toward.z) * ticks);
  const round = Math.max(-MOST_ROUND, Math.min(MOST_ROUND, ((x * toward.z - z * toward.x) * ticks) / Math.max(dist, TOUCHING)));
  const c = DMath.cos(round);
  const s = DMath.sin(round);
  const to = { x: toward.x * c + toward.z * s, z: toward.z * c - toward.x * s };
  return { ...b, dist: out, toward: to, base: { ...b.base, face: DMath.atan2(to.x, to.z) } };
}

/** How far (m) it runs in over the next `ticks` Ticks from now, Punching from the first: the Punch slows it as it goes (`punchSlowed`). */
function runIn(ctx: AiContext, self: FighterState, ticks: number): number {
  const { walkSpeed, sheathedWalkFactor } = ctx.tuning.fighter;
  const slowing = 1 / secondsToTicks(ctx.tuning.punch.slowSeconds);
  const slowed = punchSlowed(self, ctx.tuning);
  let far = 0;
  for (let k = 0; k < ticks; k++) far += 1 + (sheathedWalkFactor - 1) * (1 - Math.min(1, slowed + k * slowing));
  return far * walkSpeed * (self.mods?.walkSpeed ?? 1) * TICK_SECONDS;
}

/** How fast (m per Tick) it was seen to move away. */
const leavingOf = (b: Bout): number => Math.max(0, b.target.velocity.x * b.toward.x + b.target.velocity.z * b.toward.z);

/** How far off (m) its target will be when a Kick pressed now reaches out, and which way. */
export function kickAt(ctx: AiContext, b: Bout): { readonly dist: number; readonly toward: Vec2 } {
  const l = led(ctx, b);
  return { dist: l.dist + leavingOf(l) * kickTimings(ctx.tuning, b.self.weapon).windUpEnd, toward: l.toward };
}

/** How far off (m) a target may stand for a Punch pressed now, run in, to reach it, if it goes on moving as it was seen to. */
function strikeReach(ctx: AiContext, b: Bout): number {
  const { self } = b;
  const ticks = punchTimings(ctx.tuning, self.weapon).windUpEnd + FIST_OUT;
  return swingReach(ctx, self) + runIn(ctx, self, ticks) - leavingOf(b) * ticks;
}

/** How far (m) `o`'s Attack reaches. */
const theirReachOf = (ctx: AiContext, o: Sighting): number => swingReach(ctx, o) + (o.action.kind === 'Attack' && o.action.direction === 'Thrust' ? thrustReach(ctx, o) : 0);

const swinging = (a: Action): a is Extract<Action, { kind: 'Attack' }> => a.kind === 'Attack' && a.phase !== 'Recovery';

/** Whether a fist may go in on `target` as seen: it is committed to something else, or Blocks (nothing stops a Punch), or has let go a swing that `dist` (m) is clear of. */
export function fistOpening(ctx: AiContext, target: Sighting, dist: number): boolean {
  const a = target.action;
  switch (a.kind) {
    case 'Attack':
      return a.phase === 'Recovery' || (a.phase === 'Release' && dist > theirReachOf(ctx, target) + CLEAR);
    case 'Kick':
    case 'Punch':
      return a.phase === 'Recovery';
    case 'Whirlwind':
    case 'Cast':
      return a.phase === 'Recovery';
    case 'Knockdown':
      return a.phase !== 'Rising';
    case 'Block':
    case 'Stagger':
    case 'Throw':
      return true;
    default:
      // Its Weapon on its body or on the way: nothing to be kept off by (another Fighter with no Weapon either is met on even terms).
      return defenceless(target) && !target.noWeapon;
  }
}

/**
 * The Attack of `attacker`, which it cannot Block: it slips it, stepping across as it goes on Punching. Null when it is clear of it, or lets it be
 * (`defendRate`, `mistakeRate`: rolled once per Attack, as a `DefencePlan`: `Back` slips it, `None` stands in it). On its way `going` (a Disarmed one,
 * to its Weapon: `fetchWeapon`), it runs on if that leads it away from the attacker, and else steps across to the side it was going.
 */
export function slip(ctx: AiContext, b: Bout, attacker: Enemy, fight: () => Intent, going: Vec2 | null = null): Intent | null {
  const { o, i, flat } = attacker;
  if (!swinging(o.action) || o.attackStart === null || flat < 1e-6 || flat > theirReachOf(ctx, o) + CLEAR) return null;
  let plan = ctx.memory.defencePlan;
  if (plan?.attacker !== i || plan.attackStart !== o.attackStart) {
    const slips = chance(ctx, ctx.skill.defendRate) && !chance(ctx, ctx.skill.mistakeRate);
    plan = ctx.memory.defencePlan = { attacker: i, attackStart: o.attackStart, kind: slips ? 'Back' : 'None', direction: mirrorDirection(o.action.direction), pressAt: -1 };
  }
  if (plan.kind === 'None') return null;
  const x = (o.position.x - b.self.position.x) / flat;
  const z = (o.position.z - b.self.position.z) / flat;
  if (going) {
    if (going.x * x + going.z * z < -OUTRUNS) return fight();
    const across = going.x * z - going.z * x >= 0 ? 1 : -1;
    return { ...fight(), move: safeMove(ctx, b.state, b.self, { x: z * across, z: -x * across }) };
  }
  // Across it: from a Left to one side, from any other to the other (measured: the sides it is hit least on).
  const side = o.action.direction === 'Left' ? 1 : -1;
  const inward = flat > IN_CLOSE && i === b.targetIndex ? SLIP_IN : 0;
  return { ...fight(), move: safeMove(ctx, b.state, b.self, unit({ x: x * inward + z * side, z: z * inward - x * side })) };
}

/** An enemy Whirlwind (its hold or its Spin) near enough to reach it: it runs, as nothing it has stops one. Null with none. */
export function fleeWhirlwind(ctx: AiContext, state: SimState, self: FighterState, enemies: readonly Enemy[]): Intent | null {
  if (ctx.skill.defendRate <= 0) return null;
  const spinner = enemies.find(({ o, flat, near }) => near && o.action.kind === 'Whirlwind' && o.action.phase !== 'Recovery' && flat <= swingReach(ctx, o) + SPIN_CLEAR);
  if (!spinner || spinner.flat < 1e-6) return null;
  const move = safeMove(ctx, state, self, { x: (self.position.x - spinner.o.position.x) / spinner.flat, z: (self.position.z - spinner.o.position.z) / spinner.flat });
  return { ...IDLE_INTENT, move, face: move.x === 0 && move.z === 0 ? null : DMath.atan2(move.x, move.z) };
}

/** Press a Punch at `target`, `dist` (m) off, running in. */
function strike(ctx: AiContext, b: Bout): Intent {
  ctx.memory.turn = null;
  const plan: AttackPlan = { direction: 'Overhead', holdUntil: b.state.tick + HOLD, reFeintRolled: false, chainRolled: false, chain: 'Overhead', chainHeld: false, holdJumpUntil: -1, whiff: false, team: false };
  ctx.memory.attackPlan = plan;
  // (An Overhead is the other fist from the last: left, right, left.)
  return { ...b.base, attack: true, direction: 'Overhead', move: stepIn(ctx, b) };
}

/** Its step in on its target through a Punch. */
const stepIn = (ctx: AiContext, b: Bout): Vec2 => (b.dist > IN_CLOSE ? safeMove(ctx, b.state, b.self, b.toward) : ZERO);

/** Its Punch under way: held while it runs into reach, let go there, and followed by another, or by a breather. */
export function pressFists(ctx: AiContext, seen: Bout): Intent {
  const b = led(ctx, seen);
  const { state, self, dist, base } = b;
  const a = self.action as Extract<Action, { kind: 'Punch' }>;
  let plan = ctx.memory.attackPlan;
  if (a.phase === 'Wind-up') {
    const { windUpEnd } = punchTimings(ctx.tuning, self.weapon);
    const far = dist > swingReach(ctx, self) + runIn(ctx, self, FIST_OUT) - leavingOf(b) * FIST_OUT;
    const hold = self.motion.tick >= windUpEnd - 1 && far && plan !== null && state.tick < plan.holdUntil;
    return { ...base, attack: hold, direction: 'Overhead', move: stepIn(ctx, b) };
  }
  if (a.phase === 'Release') return { ...base, move: stepIn(ctx, b) };
  // It goes on, unless it takes a breather (rolled once per Punch).
  if (plan && !plan.chainRolled) {
    const on = !chance(ctx, BREATHERS * (1 - Math.min(1, ctx.skill.chainRate)));
    plan = ctx.memory.attackPlan = { ...plan, chainRolled: true, chain: on ? 'Overhead' : null, holdUntil: on ? plan.holdUntil : state.tick + BREATHER + Math.floor(random(ctx) * BREATHER) };
  }
  if (self.motion.tick + 1 >= punchTimings(ctx.tuning, self.weapon).end) return boxing(ctx, seen, null);
  return { ...base, move: plan?.chain === null ? breathe(ctx, b) : stepIn(ctx, b) };
}

/** Its feet through a breather: round its target, from just out of its own reach. */
const breathe = (ctx: AiContext, b: Bout): Vec2 => safeMove(ctx, b.state, b.self, blend(b.toward, Math.max(-1, Math.min(1, (b.dist - BREATHE_AT) * 2.5)), ctx.memory.strafe.sign * DANCE));

/**
 * Free to act, its target on its level: it closes in at a run and Punches as soon as that reaches, over and over. In a breather it circles instead,
 * until it is over or an opening comes (`fistOpening`). Waiting its turn (`turn`), it keeps its spacing (`footwork`) until there is an opening.
 */
export function boxing(ctx: AiContext, seen: Bout, turn: Turn | null): Intent {
  const b = led(ctx, seen);
  const { state, self, target, dist, base, toward } = b;
  const { attackPlan } = ctx.memory;
  const resting = attackPlan !== null && attackPlan.chain === null && state.tick < attackPlan.holdUntil;
  const waits = turn !== null && turn.wait && !turn.line;
  if (ctx.skill.aggression > 0 && !answerTo(ctx, target)?.spare && ((!resting && !waits) || (fistOpening(ctx, target, dist) && goesFor(ctx, b.targetIndex, b.seen.tick)))) {
    return dist <= strikeReach(ctx, b) ? strike(ctx, b) : { ...base, move: stepIn(ctx, b) };
  }
  if (resting && !waits) return { ...base, move: breathe(ctx, b) };
  return { ...base, move: footwork(ctx, state, self, dist, toward, swingReach(ctx, self), theirReachOf(ctx, target), b.team, target) };
}
