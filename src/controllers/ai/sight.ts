/**
 * What the AI sees, Reaction Time ago: its Observations of every Fighter (`sightings`, shared between the AIs of a
 * Duel: `observation`), the one it acts on this Tick (`sight`, with a late notice: `reactionJitter`), and the timings of
 * Attacks as seen.
 */
import { type AttackTimings, attackTimings, bindTicks, type Direction, type FighterState, inDuel, kickTimings, type SimState, staggerTicks, secondsToTicks, TICK_SECONDS, weaponless, effectOn, paceOf, swingTuning, windUpOf } from '../../sim';
import { atan2Angle } from '../../math';
import type { Observation, Sighting, Strafe, Tactic } from './types';
import { DEFEND_LEVEL, THREAT_REACH, ZERO } from './constants';
import { committedFor } from './specialSeen';
import { throwableTuning } from '../../tuning';
import { type AiContext, chance, carriedReach, isThreat, random } from './context';

/** An effect's glow flickers for this many Ticks before it ends: its last second. */
const FLICKER = secondsToTicks(1);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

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
    const windUp = windUpOf(o);
    // (Every Fighter, every Tick: what is only there at times is put in where there is some, which costs far less than spreading it in.)
    const s: Mutable<Sighting> = {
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
      team: o.team,
      fallen: !inDuel(o),
      facing: o.facing,
      pitch: o.pitch,
      moving,
      attackStart,
      airStart,
      sheathed: o.sheathed,
    };
    if (o.size) s.size = o.size;
    if (windUp !== 1) s.windUp = windUp;
    if (weaponless(o)) s.noWeapon = true;
    if (o.throwable !== undefined) s.throwable = o.throwable;
    if (o.special) s.special = { name: o.special.name, ...(o.special.until !== undefined && o.special.until - state.tick <= FLICKER && { fading: true as const }) };
    return s;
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

export const NEUTRAL: Tactic = Object.freeze({ mode: 'Neutral', until: -1 });
export const NO_STRAFE: Strafe = Object.freeze({ sign: 1, until: -1, flank: false, spacing: 0, still: false, pause: -1, hop: false, view: null });

export function forget(ctx: AiContext): void {
  ctx.memory.defencePlan = null;
  ctx.memory.feintPlan = null;
  ctx.memory.attackPlan = null;
  ctx.memory.throwPlan = null;
  ctx.memory.route = null;
  ctx.memory.opening = null;
  ctx.memory.landing = null;
  ctx.memory.whirlReads = [];
  ctx.memory.specialReads = [];
  ctx.memory.kickRead = null;
  ctx.memory.kickBrace = null;
  ctx.memory.wheelPlan = null;
  // A Jump already in the air is carried through.
  if (ctx.memory.jumpRun?.stage !== 'Fly') ctx.memory.jumpRun = null;
}

export function observe(ctx: AiContext, state: SimState): void {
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
    ctx.memory.special = null;
  }
  ctx.memory.lastTick = state.tick;
  ctx.memory.seen.push(observation(ctx.memory.seen[ctx.memory.seen.length - 1], state));
  if (ctx.memory.seen.length > ctx.reactionTicks + Math.max(ctx.jitterTicks, ctx.edgeTicks) + 1) ctx.memory.seen.shift();
}

/**
 * How many Ticks late it notices an Attack by `o`, for where `o` stands round from its facing: none within `ai.focusSight`, then
 * more the further round, up to `edgeTicks` at the edge of its sight (`ai.sight`, or its Quirk's). None beyond its sight: an Attack it
 * does not see it does not answer anyway (`inSight`), and should it turn to it, it sees it at once. Draws nothing.
 */
function edgeLate(ctx: AiContext, self: FighterState, o: Sighting): number {
  if (ctx.edgeTicks === 0) return 0;
  const focus = ctx.tuning.ai.focusSight ?? 180;
  const edge = ctx.skill.sight ?? ctx.tuning.ai.sight ?? 180;
  const dx = o.position.x - self.position.x;
  const dz = o.position.z - self.position.z;
  if (Math.hypot(dx, dz) < 1e-6) return 0;
  const off = Math.abs(atan2Angle(Math.atan2(dx, dz) - self.facing)) * (180 / Math.PI);
  if (off <= focus || off > edge) return 0;
  return Math.ceil((ctx.edgeTicks * (off - focus)) / (edge - focus));
}

/**
 * The Observation it acts on this Tick: everyone as seen Reaction Time ago, or null before it has seen that far back. With
 * `reactionJitter`, each enemy Attack it sees coming (newer than any it rolled for) is rolled once to be noticed late, by 1
 * to `jitterTicks` Ticks: until then it acts on what it saw the Tick before it noticed it, as if nothing had changed. With
 * `humanMistakes`, one in the edge of its sight (`edgeLate`) is noticed at least that late, the roll or not.
 */
export function sight(ctx: AiContext, state: SimState, fighter: number): Observation | null {
  if (ctx.jitterTicks === 0 && ctx.edgeTicks === 0) {
    const seen = ctx.memory.seen[0];
    return seen && seen.tick === state.tick - ctx.reactionTicks ? seen : null;
  }
  const now = ctx.memory.seen.find((o) => o.tick === state.tick - ctx.reactionTicks);
  if (!now) return null;
  const self = state.fighters[fighter]!;
  const reach = THREAT_REACH * ctx.tuning.ai.attackRange;
  let newest = -1;
  // How late it notices the newest Attack for where it stands: of two begun on the same Tick, the one it sees sooner.
  let edge = 0;
  now.fighters.forEach((o, i) => {
    if (i === fighter || o.fallen || o.team === self.team || !isThreat(o.action) || o.attackStart === null || Math.abs(o.y - self.y) >= DEFEND_LEVEL) return;
    if (Math.hypot(o.position.x - self.position.x, o.position.z - self.position.z) > reach) return;
    const late = edgeLate(ctx, self, o);
    if (o.attackStart > newest) [newest, edge] = [o.attackStart, late];
    else if (o.attackStart === newest) edge = Math.min(edge, late);
  });
  if (newest >= 0 && newest > (ctx.memory.jitter?.from ?? -1)) {
    const rolled = chance(ctx, ctx.skill.reactionJitter) ? 1 + Math.floor(random(ctx) * ctx.jitterTicks) : 0;
    ctx.memory.jitter = { from: newest, until: state.tick + Math.max(rolled, edge), at: now.tick - 1 };
  }
  const j = ctx.memory.jitter;
  if (!j || state.tick >= j.until) return now;
  return ctx.memory.seen.find((o) => o.tick === j.at) ?? now;
}

/**
 * Whether its own Attack in `direction` on `target`'s opening, pressed now (stepping in first if `dist` is beyond its
 * reach), Releases before the opening ends (`openingLeft`). The ends are counted as it saw the opening, Reaction Time
 * ago: the opponent needs as long to see its Wind-up coming as it took to see the opening.
 */
/** The phases of an Attack of its own begun now in `direction`: its Weapon's, at the pace of the effect it has running, its Wind-up stretched by its `windUp` Mod (the Slow Quirk's). */
export function ownTimings(ctx: AiContext, self: FighterState, direction: Direction): AttackTimings {
  return attackTimings(swingTuning(ctx.tuning, effectOn(self, ctx.tuning)?.swingSpeed ?? 1, windUpOf(self)), self.weapon, direction);
}

/** The phases of a seen Fighter's Attack in `direction` (a Rear Stab's if `rear`): its Weapon's, at the pace of the Attack it is seen making, its Wind-up stretched by its `windUp` (a Slow enemy's or ally's). */
export function seenTimings(ctx: AiContext, o: Sighting, direction: Direction, rear?: boolean): AttackTimings {
  return attackTimings(swingTuning(ctx.tuning, paceOf(o), o.windUp ?? 1), o.weapon, direction, rear);
}

export function landsInTime(ctx: AiContext, self: FighterState, target: Sighting, dist: number, direction: Direction): boolean {
  const { windUpEnd } = ownTimings(ctx, self, direction);
  const walk = Math.ceil(Math.max(0, dist - carriedReach(ctx, self, direction)) / (ctx.tuning.fighter.walkSpeed * TICK_SECONDS));
  return Math.max(windUpEnd, walk) <= openingLeft(ctx, target);
}

/** Ticks `o`, as seen, has left of its opening before it can act again, as its playhead shows (a cast's or a hold's too, `committedFor`; a Knockdown: long enough). */
export function openingLeft(ctx: AiContext, o: Sighting): number {
  const a = o.action;
  if (a.kind === 'Attack') return seenTimings(ctx, o, a.direction, a.rear).end - (a.chain?.tick ?? o.motionTick);
  if (a.kind === 'Kick') return kickTimings(ctx.tuning, o.weapon, a).end - o.motionTick + (a.landed ? 0 : (a.whiff ?? ctx.tuning.kick.whiffRecovery));
  if (a.kind === 'Stagger') return staggerTicks(ctx.tuning, o.weapon, a) - o.motionTick;
  if (a.kind === 'Throw' && a.rope) {
    // About what its hook, or whom that caught, may still have to go.
    const kind = throwableTuning(ctx.tuning, o.throwable);
    return kind.tether ? kind.tether.reach / (a.rope.with === undefined ? kind.speed : kind.tether.haulSpeed) / TICK_SECONDS / 2 : 0;
  }
  if (a.kind === 'Bind') {
    const { lock, wrench, follow } = bindTicks(ctx.tuning);
    return lock + wrench + (a.role === 'Wrench' ? follow : 0) - o.motionTick;
  }
  return committedFor(ctx, o) ?? Infinity;
}
