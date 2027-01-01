/**
 * What every part of the rule-based AI works on (`AiContext`): its Tuning Data, its Skill, this Tick's generator and its
 * memory. Each part (`ai/sight.ts`, `ai/team.ts`, ...) is functions of `(ctx, ...)` that read and write `ctx.memory`, never
 * module state, so `RuleAi.save` and `load` still copy all it keeps between Ticks (ADR 0005: the AI runs on every peer).
 * Here too: its rolls (`chance`, `random`, `pick`), its reach, and the small helpers on what it sees that every part uses.
 */
import * as DMath from '../../detMath';
import { type Action, arenaOf, createRng, type Direction, DIRECTIONS, type FighterState, nextFloat, type RngState, type SimState, type Vec2, weaponless } from '../../sim';
import { arenaTuning } from '../../sim/delver';
import { atan2Angle } from '../../math';
import { type ArenaGeometry, defaultWeaponName, type Size, type TuningData, weaponByName } from '../../tuning';
import type { AttackPlan, Beat, DefencePlan, FailedJump, FeintPlan, Focus, Jitter, JumpRun, KickBrace, KickRead, LandingRoll, Observation, OpeningRoll, Pinch, Route, Sighting, Skill, SpecialPlan, SpecialRead, StompRoll, Strafe, Tactic, TeamView, ThrowPlan, WheelPlan, WhirlRead } from './types';
import type { Answer } from './specialTable';
import { LUNGE_SHARE, THRUST_REACH, ZERO } from './constants';

/** `AiMemory` as `RuleAi` keeps it while it plays: what the parts of the AI read and write. */
export interface Memory {
  seen: Observation[];
  lastTick: number;
  defencePlan: DefencePlan | null;
  feintPlan: FeintPlan | null;
  attackPlan: AttackPlan | null;
  throwPlan: ThrowPlan | null;
  aimError: number;
  route: Route | null;
  jumpRun: JumpRun | null;
  failedJumps: readonly FailedJump[];
  landing: LandingRoll | null;
  tactic: Tactic;
  strafe: Strafe;
  opening: OpeningRoll | null;
  lastHp: number;
  focus: Focus | null;
  turn: boolean | null;
  lineHold: number;
  beat: Beat | null;
  jitter: Jitter | null;
  shaken: number;
  whirlReads: readonly WhirlRead[];
  specialReads: readonly SpecialRead[];
  /** Its rest from its own Special (only with a rate to use one at), or null. */
  special: SpecialPlan | null;
  /** Its `defendRate` roll for the Kick it sees coming (only with `defendRate` below 1), or null. */
  kickRead: KickRead | null;
  /** Its `kickBrace` roll for the Kick coming at it, or null. */
  kickBrace: KickBrace | null;
  /** Its `stompRate` roll for the enemy lying down, or null. */
  stomp: StompRoll | null;
  /** The Cartwheel Attack it is about (only with `cartwheelAttackRate`), or null. */
  wheelPlan: WheelPlan | null;
}

/** One AI Controller's context: what it plays by, this Tick's generator, and its memory. */
export interface AiContext {
  readonly tuning: TuningData;
  /** Its own Skill, and that with `ai.quirks.Giant` on top, which it plays while a Form has made it a giant. */
  readonly skills: { readonly own: Skill; readonly giant: Skill };
  /** The one it plays this Tick. */
  skill: Skill;
  readonly reactionTicks: number;
  /** The most Ticks late it may notice an Attack (`reactionJitter`): half its Reaction Time, at most JITTER_MAX, or 0 without the knob. */
  readonly jitterTicks: number;
  /**
   * The most Ticks late it notices an Attack in the edge of its sight (beyond `ai.focusSight`; `sight`): as many as `jitterTicks` would be,
   * whether it has `reactionJitter` or not; 0 without `humanMistakes` or with no edge.
   */
  readonly edgeTicks: number;
  /**
   * Wary (`AiControllerOptions.wary`): fighting on a Delver Floor, it keeps a Knockdown's Slide from Lava (`edgeKeep`); and it never Kicks an
   * enemy into a mate behind it (`kicks`, `allyBehind`).
   */
  readonly wary: boolean;
  /** This Tick's generator (derived from state each call, never carried between Ticks). */
  rng: RngState;
  /** Observations of every Fighter, oldest first (only the last reactionTicks + the more of jitterTicks and edgeTicks + 1 are kept), and its plans. */
  readonly memory: Memory;
  /** Worked out once from its Tuning Data and difficulty (never memory): its jumping Attacks' holds and longest carry, and the default Weapon's length. */
  holds: readonly number[] | undefined;
  leapFar: number | undefined;
  standardLength: number | undefined;
  /** This Tick's view of its team around its target, and the way to it and how far it is (flat, m) (`decide` sets it; never carried between Ticks). */
  view: { readonly team: TeamView; readonly toward: Vec2; readonly dist: number } | null;
  /** This Tick's pincer, if it is in one and keeps its enemies in view (`pincerOf`; `decide` sets it; never carried between Ticks). */
  pinch: Pinch | null;
  /** How it fights each enemy whose Special it has read, this Tick (`readSpecials`; `decide` sets it; never carried between Ticks). */
  answers: Map<Sighting, Answer> | null;
}

/** An enemy throw is aimed at the AI when the line it faces passes within this distance (m) of it. */
const THROW_AIM_MISS = 0.6;

/** Is this visible Action an Attack that can still land (Wind-up or Release)? */
export const isThreat = (a: Action): a is Extract<Action, { kind: 'Attack' }> => a.kind === 'Attack' && a.phase !== 'Recovery';

/** Is this visible Action a Kick whose leg can still land (Wind-up or Release)? */
export const isKickThreat = (a: Action): boolean => a.kind === 'Kick' && a.phase !== 'Recovery';

/** Is this visible Action a giant's Kick, the Stomp (`src/sim/groundStomp.ts`), whose foot is still to land? Standing still is no answer to it, as it is to a Kick. */
export const isGiantStomp = (a: Action): boolean => a.kind === 'Kick' && a.giant === true && !a.landed;

/** Is this visible Action a Punch whose fist can still land (Wind-up or Release)? No Block stops one. */
export const isPunchThreat = (a: Action): boolean => a.kind === 'Punch' && a.phase !== 'Recovery';

/**
 * A Fighter who cannot Block for a while, as anyone can see: Sheathed (its Weapon on its body), or Sheathing or Drawing (committed, its
 * Weapon on the way to or from its slot).
 */
export const defenceless = (o: Sighting): boolean => o.sheathed || o.action.kind === 'Sheathe' || o.action.kind === 'Draw';

/** The Direction a visible Fighter guards in: its Block's, or a Knockdown's guard. */
export const guardOf = (a: Action): Direction | null => (a.kind === 'Block' ? a.direction : a.kind === 'Knockdown' ? a.guard : null);

/** murmur3's 32-bit finaliser: spreads nearby seeds (consecutive Ticks, Fighter indices) over the whole range. */
function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** This Tick's generator for one Fighter's AI, derived from the Simulation's seeded generator in state. */
export function tickRng(state: SimState, fighter: number): RngState {
  return createRng(mix32(state.rng.seed ^ Math.imul(fighter + 1, 0x9e3779b9)));
}

export function unit(v: Vec2): Vec2 {
  const d = DMath.hypot(v.x, v.z);
  return d > 1e-9 ? { x: v.x / d, z: v.z / d } : ZERO;
}

/**
 * A step mixing `radial` along `toward` (its target's way; negative steps back) with `side` across it (positive to the
 * right as it faces its target: right = (-cos f, sin f)), at most a full walk.
 */
export function blend(toward: Vec2, radial: number, side: number): Vec2 {
  const m = { x: toward.x * radial - toward.z * side, z: toward.z * radial + toward.x * side };
  const len = DMath.hypot(m.x, m.z);
  return len > 1 ? { x: m.x / len, z: m.z / len } : m;
}

/** The side it circles (`Strafe.sign`), or 0 when it has no footwork or stands still for the while. */
export function circling(ctx: AiContext): number {
  return ctx.skill.footwork > 0 && !ctx.memory.strafe.still ? ctx.memory.strafe.sign : 0;
}

/**
 * How far across the line it steps in close (`closeFootwork`): 0 while it holds a flank slot with `flanking` allies on its
 * target, where its spot and its turn depend on staying put.
 */
export function closeStep(ctx: AiContext, flanking: boolean): number {
  return flanking && ctx.memory.strafe.flank ? 0 : ctx.skill.closeFootwork;
}

/** The Tuning Data and Arena to read `state`'s Arena under: a Delver Floor's own (`arenaTuning`), resolved once. */
export function world(ctx: AiContext, state: SimState): { tuning: TuningData; arena: ArenaGeometry } {
  const tuning = arenaTuning(ctx.tuning, state.arena);
  return { tuning, arena: arenaOf(tuning, state.arena) };
}

export function random(ctx: AiContext): number {
  const [v, next] = nextFloat(ctx.rng);
  ctx.rng = next;
  return v;
}

/** True at chance `p`; never draws when `p` is 0 or 1, so a part of the repertoire left out costs no randomness. */
export function chance(ctx: AiContext, p: number): boolean {
  if (p <= 0) return false;
  if (p >= 1) return true;
  return random(ctx) < p;
}

export function pick<T>(ctx: AiContext, options: readonly T[]): T {
  return options[Math.min(options.length - 1, Math.floor(random(ctx) * options.length))]!;
}

export function randomDirection(ctx: AiContext, except?: Direction): Direction {
  return pick(ctx, DIRECTIONS.filter((d) => d !== except));
}

/** The Directions `f`'s Weapon Attacks in: all four but for a Weapon that lacks one (the Flail's Thrust). */
export function attacksOf(ctx: AiContext, f: { readonly weapon: string }): readonly Direction[] {
  return weaponByName(ctx.tuning, f.weapon).attacks ?? DIRECTIONS;
}

/** A random Direction its own Weapon Attacks in, but `except`: with every Direction, the same draw as `randomDirection`. */
export function randomAttack(ctx: AiContext, self: FighterState, except?: Direction): Direction {
  return pick(ctx, attacksOf(ctx, self).filter((d) => d !== except));
}

/** How far (m) a standing Fighter's Punch reaches. */
const FIST_REACH = 1.1;

/** What tells whether a Fighter, its own or a seen one, has a Weapon (`weaponless`). */
type Arms = Pick<FighterState, 'inventory' | 'noWeapon' | 'lost'>;

/**
 * How far (m) a Fighter reaches with a swing: `ai.attackRange` for the default Weapon, more for a longer one, and in proportion to its height.
 * One with no Weapon reaches as far as its fist.
 */
export function swingReach(ctx: AiContext, f: Arms & { readonly weapon: string; readonly size?: Size | undefined }): number {
  if (weaponless(f)) return FIST_REACH * (f.size?.height ?? 1);
  const { attackRange } = ctx.tuning.ai;
  const standard = (ctx.standardLength ??= weaponByName(ctx.tuning, defaultWeaponName(ctx.tuning)).length);
  return (attackRange + weaponByName(ctx.tuning, f.weapon).length - standard) * (f.size?.height ?? 1);
}

/** How much further (m) than a swing (`swingReach`) a Fighter's Thrust reaches: THRUST_REACH, and most of its Weapon's lunge (the Rapier's). */
export const thrustReach = (ctx: AiContext, f: Arms & { readonly weapon: string }): number =>
  THRUST_REACH + (weaponless(f) ? 0 : LUNGE_SHARE * (weaponByName(ctx.tuning, f.weapon).lunge?.distance ?? 0));

/** How far (m) a Fighter's lunge reaches, if its Weapon has one (`WeaponTuning.lunge`: the Rapier's); null otherwise. */
export const lungeReach = (ctx: AiContext, f: Arms & { readonly weapon: string; readonly size?: Size | undefined }): number | null =>
  weaponless(f) || !weaponByName(ctx.tuning, f.weapon).lunge ? null : swingReach(ctx, f) + thrustReach(ctx, f);

/** How far (m) a Fighter's Attack in `direction` carries it to a target from where it stands: its lunge's reach for a Thrust that lunges, else its swing's. */
export const carriedReach = (ctx: AiContext, f: Arms & { readonly weapon: string; readonly size?: Size | undefined }, direction: Direction): number =>
  (direction === 'Thrust' ? lungeReach(ctx, f) : null) ?? swingReach(ctx, f);

/**
 * Whether it sees `o` act: `o` stands within `ai.sight` of where it faces (or its Quirk's `sight`: the Watchful Quirk's 160). Part of the human feel, so only with `humanMistakes`
 * (Easy, Normal and Hard see all round, as they did); `ai.sight` absent, it sees all round too. Draws nothing. What it does not see
 * it does not answer: an Attack or a Kick it does not turn to or defend (`defence`, `chooseFocus`), a Throw it does not Block (`dodgeThrow`).
 */
export function inSight(ctx: AiContext, self: FighterState, o: Sighting): boolean {
  const sight = ctx.skill.sight ?? ctx.tuning.ai.sight;
  if (ctx.skill.humanMistakes <= 0 || sight === undefined || sight >= 180) return true;
  const dx = o.position.x - self.position.x;
  const dz = o.position.z - self.position.z;
  if (DMath.hypot(dx, dz) < 1e-6) return true;
  return Math.abs(atan2Angle(DMath.atan2(dx, dz) - self.facing)) <= sight * (Math.PI / 180);
}

/** Whether `o`'s facing carries a dagger (or a blow) within THROW_AIM_MISS of `self`. */
export function aimedAt(o: Sighting, self: { readonly position: Vec2 }): boolean {
  const dx = self.position.x - o.position.x;
  const dz = self.position.z - o.position.z;
  const dist = DMath.hypot(dx, dz);
  if (dist < 1e-6) return true;
  const off = DMath.atan2(dx, dz) - o.facing;
  const turn = Math.abs(atan2Angle(off));
  return turn < Math.PI / 2 && dist * DMath.sin(turn) <= THROW_AIM_MISS;
}
