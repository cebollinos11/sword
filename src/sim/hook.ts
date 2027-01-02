/**
 * The Grappling Hook (docs/plans/hook.md; ADR 0040): a Throwable on a rope (its kind's `tether`), which its thrower keeps hold of. It is thrown, flies, Hits and is
 * Blocked as any other (`dagger.ts`, `resolveDaggers`); here is what the rope does:
 *
 * - **Out** (`ThrowAction.rope`): from the Release on the thrower does nothing but turn and walk slowly, till the hook is gone: stuck, Blocked, spent on a Soldier in the
 *   Crowd, or at the end of its rope. Then it is Idle at once.
 * - **The charge** (`hookCharge`): its Wind-up held for `tether.chargeSeconds`, it flies `unblockable`: no Block stops it.
 * - **The catch** (`catchOnHook`): a Hit that would knock its victim down (armour's Poise and a Buckler Rim may resist it, as a Spear's) hooks it: the rope names the
 *   victim (`with`), and the victim its thrower (`hookedBy`).
 * - **The drag** (`hauled`): the victim, in its Knockdown, is drawn to the thrower's feet, wherever those go. It follows the floor, but the rope holds it up over any drop, lava
 *   or water on the way; up a ledge it is lifted. It bowls over whoever it runs into, as any pushed body does (a Chain Knockdown: `slide`, `knockedBy`).
 * - **The end** (`resolveHooks`): at the thrower's feet, at a Wall, or on any wounding blow to the thrower, the victim is let go where it is. Whatever ground is there has
 *   it: over a drop it falls, and lava or water under it is its thrower's kill (`thrown`, `resolveSlams`).
 */
import * as DMath from '../detMath';
import { isGiant, sizedTuning, throwableTuning, projectileTuning, type ArenaGeometry, type TetherTuning, type TuningData } from '../tuning';
import { IDLE_ACTION, idleMotionFor, ropeOut } from './actions';
import { secondsToTicks, TICK_SECONDS } from './constants';
import { inDuel } from './duel';
import { hurt, type Emit, type SimEvent } from './events';
import { blockedAt, ceilingAbove, deadlyGround, groundBelow, pushOutOfWalls, sweepOutOfWalls } from './ground';
import { fighterTuning } from './mods';
import { followMotion } from './motion';
import { withPose } from './pose';
import type { DaggerState, FighterState, SimState, ThrowAction, Vec2 } from './state';
import type { Vec3 } from './vec';

/** A victim this near (m) where the rope stops it has arrived. */
const ARRIVED = 0.01;
/** Drawn less than this share of its way along in a Tick, it is up against something. */
const HELD_UP = 0.2;

/** The rope of the hook Fighter `f` throws, if that is what it carries. */
export const tetherOf = (f: Pick<FighterState, 'throwable'>, tuning: Pick<TuningData, 'dagger' | 'throwables'>): TetherTuning | undefined => throwableTuning(tuning, f.throwable).tether;

/** How far (0 to 1, charged: no Block stops it) Fighter `f` has charged the hook it throws, by holding its Wind-up `held` Ticks; 0 for anything else. */
export function hookCharge(f: Pick<FighterState, 'action' | 'throwable'>, tuning: Pick<TuningData, 'dagger' | 'throwables'>, held = f.action.kind === 'Throw' ? (f.action.held ?? 0) : 0): number {
  const tether = f.action.kind === 'Throw' ? tetherOf(f, tuning) : undefined;
  return tether ? Math.min(1, Math.max(0, held) / secondsToTicks(tether.chargeSeconds)) : 0;
}

/** `out[caught]` becomes `down`, the Fighter as the hook's Hit knocked it down: on the rope of Fighter `by`, unless a blow this very Tick has broken that, or the Hit killed it. */
export function catchOnHook(out: FighterState[], by: number, caught: number, down: FighterState, point: Vec3, emit: Emit): void {
  // A giant is too heavy for any rope, and a rope would draw it out under a lintel: the hook only hits it.
  if (isGiant(down.size)) {
    out[caught] = down;
    return;
  }
  const { slide: _slide, ...lying } = down;
  out[caught] = lying;
  const h = out[by]!;
  if (lying.hp <= 0 || h.hp <= 0 || !ropeOut(h)) return;
  // Whatever flight it was in ends here: the rope has it now.
  const { air: _air, thrown: _thrown, ...held } = lying;
  out[caught] = { ...held, hookedBy: by };
  out[by] = { ...h, action: { ...(h.action as ThrowAction), rope: { with: caught } } };
  emit({ type: 'Hooked', fighter: by, caught, point });
}

/** How far apart (m) thrower `h` and its victim `f` lie once the rope is in. */
function stopAt(h: FighterState, f: FighterState, tuning: TuningData): number {
  const gap = tetherOf(h, tuning)?.gap ?? 0;
  return sizedTuning(tuning, h.size).fighter.radius + sizedTuning(tuning, f.size).fighter.radius + gap;
}

const flat = (a: Vec2, b: Vec2): number => DMath.hypot(a.x - b.x, a.z - b.z);

/**
 * Hooked Fighter `f`, drawn one Tick nearer thrower `h` (as it stands this Tick) from where it was (`was`): along the floor while there is safe floor within a step under it, else
 * along the straight line of the rope. Where a rise or a low Wall stops it short of a thrower standing higher, the rope lifts it instead.
 */
export function hauled(was: FighterState, f: FighterState, h: FighterState, arena: ArenaGeometry, tuning: TuningData): FighterState {
  const own = sizedTuning(tuning, f.size);
  const { stepUp, snapDown } = own.fall;
  const haulSpeed = tetherOf(h, tuning)?.haulSpeed ?? 0;
  const from = was.position;
  const d = flat(h.position, from);
  const most = haulSpeed * TICK_SECONDS;
  const pull = Math.min(most, Math.max(0, d - stopAt(h, f, tuning)));
  const { slide: _slide, air: _air, ...rest } = f;
  if (pull <= 0) return { ...rest, position: from, y: was.y };
  const ux = (h.position.x - from.x) / d;
  const uz = (h.position.z - from.z) / d;
  // What it runs into is driven the way it is drawn (`resolveChainKnockdowns` reads its Slide).
  const slide = { vx: ux * haulSpeed, vz: uz * haulSpeed, ticks: 2 };
  const to = pushOutOfWalls(sweepOutOfWalls(from, was.y, { x: from.x + ux * pull, z: from.z + uz * pull }, was.y, arena, own), was.y, arena, own);
  const ground = groundBelow(arena, to.x, to.z, was.y + stepUp);
  const line = was.y + ((h.y - was.y) * pull) / d;
  const floor = ground && ground.y >= was.y - snapDown && !deadlyGround(arena, to.x, to.z, ground.y);
  const y = floor ? ground.y : Math.max(line, ground?.y ?? -Infinity);
  const under = y > was.y + 1e-9 && ceilingAbove(arena, to.x, to.z, was.y, y, own) !== null;
  // The side of any floor between its height and its thrower's is solid, however far overhead, and so is the Arena's edge: it is not drawn in under them.
  const rise = groundBelow(arena, to.x, to.z, Math.max(was.y, h.y) + stepUp);
  const barred = !rise || rise.y > was.y + stepUp;
  if (!under && !barred && !blockedAt(arena, to.x, to.z, y, own) && d - flat(h.position, to) >= pull * HELD_UP) return { ...rest, slide, position: to, y };
  // Up against something. Its thrower higher up, it is lifted till it clears it.
  const lifted = Math.min(h.y, was.y + most);
  if (lifted > was.y && ceilingAbove(arena, from.x, from.z, was.y, lifted, own) === null) return { ...rest, slide, position: from, y: lifted };
  return { ...rest, position: from, y: was.y };
}

/** `f` let go of by thrower `by`: lying where it is, or, with no floor within a step under it, falling in its Knockdown. What a drop or deadly ground does to it is the thrower's doing. */
function letGo(f: FighterState, by: number, arena: ArenaGeometry, tuning: TuningData): FighterState {
  const { hookedBy: _by, slide: _slide, ...free } = f;
  if (f.death || f.hp <= 0 || f.action.kind !== 'Knockdown') return free;
  const { x, z } = f.position;
  const { stepUp, snapDown } = sizedTuning(tuning, f.size).fall;
  const ground = groundBelow(arena, x, z, f.y + stepUp);
  const thrown = { by, damage: 0, from: f.y };
  if (ground && ground.y >= f.y - snapDown) return deadlyGround(arena, x, z, ground.y) ? { ...free, y: ground.y, thrown } : { ...free, y: ground.y };
  return { ...free, air: { vx: 0, vz: 0, vy: 0, peakY: f.y, ticks: 0, jumped: false }, thrown };
}

/** `h` with no rope in its hand any more: Idle. */
const freed = (h: FighterState, tuning: TuningData): FighterState => withPose({ ...h, action: IDLE_ACTION, motion: followMotion(fighterTuning(tuning, h), h.weapon, h.motion, { name: idleMotionFor(h), tick: 0 }) }, tuning);

/**
 * The hooks' ropes after a Tick's blows (`events`) and Deaths (`before`: last Tick's Fighters). A thrower that was wounded, or whose hook is gone or whose victim has come to its feet, up against a Wall or off the
 * hook, is Idle; the victim lies free. A hook in flight whose thrower no longer has its rope drops. So no Tick ends with half a rope.
 */
export function resolveHooks(before: readonly FighterState[], fighters: readonly FighterState[], daggers: SimState['daggers'], events: readonly SimEvent[], arena: ArenaGeometry, tuning: TuningData, emit: Emit): { fighters: readonly FighterState[]; daggers: DaggerState[] } {
  const hooks = (d: DaggerState): boolean => projectileTuning(tuning, d.kind).onHit === 'hook';
  if (!fighters.some((f) => ropeOut(f) || f.hookedBy !== undefined) && !daggers.some(hooks)) return { fighters, daggers: [...daggers] };
  const out = fighters.slice();
  fighters.forEach((h, i) => {
    if (!ropeOut(h)) return;
    const caught = (h.action as ThrowAction).rope!.with;
    const wounded = hurt(events, i) || !inDuel(h) || h.hp <= 0;
    if (caught === undefined) {
      if (wounded || !daggers.some((d) => d.owner === i && hooks(d))) out[i] = freed(h, tuning);
      return;
    }
    const f = fighters[caught]!;
    const was = before[caught]!;
    const on = f.hookedBy === i && inDuel(f) && f.hp > 0 && f.action.kind === 'Knockdown';
    const arrived = flat(h.position, f.position) <= stopAt(h, f, tuning) + ARRIVED;
    // Caught before this Tick, free to move, and not moved: the rope can draw it no further.
    const stuck = was.hookedBy === i && !was.hitStop && was.y === f.y && flat(was.position, f.position) === 0;
    if (on && !wounded && !arrived && !stuck) return;
    out[i] = freed(h, tuning);
    if (f.hookedBy !== i) return;
    out[caught] = letGo(f, i, arena, tuning);
    emit({ type: 'HookEnd', fighter: i, released: caught, dropped: !arrived || wounded });
  });
  out.forEach((f, i) => {
    if (f.hookedBy === undefined) return;
    const h = out[f.hookedBy];
    if (h && ropeOut(h) && (h.action as ThrowAction).rope!.with === i) return;
    out[i] = letGo(f, f.hookedBy, arena, tuning);
    emit({ type: 'HookEnd', fighter: f.hookedBy, released: i, dropped: true });
  });
  return { fighters: out, daggers: daggers.filter((d) => !hooks(d) || (out[d.owner] !== undefined && ropeOut(out[d.owner]!) && (out[d.owner]!.action as ThrowAction).rope!.with === undefined)) };
}
