/**
 * Camera Shake: the third-person camera jolts when the player's Fighter is hit, lands a Hit,
 * Chambers or is Chambered, is kicked down, lands hard, fires a cannon or is near a boulder breaking up; a Whirlwind's Hits shake too (heavily for its victim, lightly for the spinner), and
 * a giant crashing down shakes everyone near it, harder than anything else. Like impact effects, it lives outside the Simulation and only
 * listens to its events (ADR 0001). Which events shake is pure, and the shake's wobble is a
 * fixed sum of sines rather than random, so the same events always shake the same way.
 */
import type * as THREE from 'three';
import type { FighterState, SimEvent, Vec3 } from '../sim';
import { isGiant, type TuningData } from '../tuning';

/** Shake (0..1, before squaring) for being Hit... */
const HIT_TAKEN = 0.6;
/** ...for landing a Hit... */
const HIT_DEALT = 0.3;
/** ...for a Heavy Blow taken or dealt (instead of the above)... */
const HEAVY_TAKEN = 0.9;
const HEAVY_DEALT = 0.5;
/** ...for being knocked down by a Kick, and for a Landing that hurts. */
const KNOCKED_DOWN = 0.6;
const HURT_LANDING = 0.6;
/** ...for having an Attack Chambered, and (lighter) for Chambering one. */
const CHAMBERED = 0.4;
const CHAMBERING = 0.25;
/** ...for a Whirlwind's blow taken (it knocks down), or an ally pushed aside by one (no damage)... */
const WHIRL_TAKEN = 0.6;
const WHIRL_NUDGED = 0.25;
/** ...and for the spinner's own Whirlwind landing (once a Tick, however many it hits). */
const WHIRL_DEALT = 0.25;
/** ...for having an Attack Blocked, for Blocking one (more when it is a Heavy Blow), and for a Block Break (on the defender). */
const BLOCKED = 0.3;
const BLOCKING = 0.22;
const BLOCKING_HEAVY = 0.45;
const BLOCK_BROKEN = 0.75;
/** ...for having the Weapon wrenched away in a Bind, and for wrenching one. */
const TORN_AWAY = 0.85;
const TEARING = 0.55;
/** ...for a cast's shock: its own slam, being felled by one, and one that shook the ground nearby (at its middle, fading to nothing over `QUAKE_NEAR` m). */
const QUAKE_DEALT = 0.65;
const QUAKE_TAKEN = 0.95;
const QUAKE_FELT = 0.6;
const QUAKE_NEAR = 14;
/** ...for an explosion (a Fireworks Cannon's), at its middle, fading to nothing over this far (m). */
const BLAST_FELT = 0.95;
const BLAST_NEAR = 16;
/** ...for a boulder breaking up: felt whole within `BOULDER_NEAR` m, fading to nothing at `BOULDER_FAR`... */
const BOULDER_FELT = 1;
const BOULDER_NEAR = 4;
const BOULDER_FAR = 20;
/** ...and for the kickback of one's own cannon going off. */
const KICKBACK = 0.9;
/**
 * ...and for a giant knocked down, as its body hits the floor: past a full shake, the only one that goes there. Felt whole within
 * `GIANT_NEAR` m of it, fading to nothing at `GIANT_FAR` (the far side of a great Hall).
 */
const GIANT_FELLED = 1.4;
const GIANT_NEAR = 8;
const GIANT_FAR = 32;
/** How fast the shake dies away: per second, so a full shake lasts this many times less than a second. */
const DECAY = 1.6;
/** At full shake (and strength 1): the camera's sway sideways and up (m) and its roll (radians). */
const MAX_OFFSET = 0.2;
const MAX_ROLL = 0.05;

/** What the Fighters are read for: whose body it is that came down, and where. */
type Shaker = Pick<FighterState, 'action' | 'air' | 'position' | 'size'>;

/** Whether `e` is a knocked-down giant's body hitting the floor: as it goes Down, or, knocked off something, as it lands lying. */
function giantDown(e: SimEvent, fighters: readonly Shaker[]): Shaker | null {
  if (e.type !== 'Land' && !(e.type === 'KnockdownPhase' && e.phase === 'Down')) return null;
  const f = fighters[e.fighter];
  return f && isGiant(f.size) && !f.air && f.action.kind === 'Knockdown' && f.action.phase === 'Down' ? f : null;
}

/** How much each of this Tick's events shakes the camera of the player whose Fighter is `me`, standing `at` (it feels a shock near it), in event order (0..1 each, a giant's fall more). `fighters`: everyone after this Tick. `tuning` tells a boulder's blow from a rocket's. */
export function shakeFor(events: readonly SimEvent[], me: number, at?: { readonly x: number; readonly z: number }, fighters: readonly Shaker[] = [], tuning?: Pick<TuningData, 'throwables'>): number[] {
  const impulses: number[] = [];
  let whirlDealt = false;
  // Kept its feet (a Buckler Rim): the blow shakes as a Hit, not a Knockdown.
  const steadied = events.some((e) => e.type === 'KnockdownResisted' && e.fighter === me);
  for (const e of events) {
    const giant = at && giantDown(e, fighters);
    if (giant) {
      const far = Math.hypot(at.x - giant.position.x, at.z - giant.position.z);
      const felt = Math.min(1, (GIANT_FAR - far) / (GIANT_FAR - GIANT_NEAR));
      if (felt > 0) impulses.push(GIANT_FELLED * felt);
    }
    // A Whirlwind's ally push is its only blow without damage (an enemy Hit dealing 0, from mods, would read as one: accepted).
    if (e.type === 'Hit' && e.whirlwind) {
      if (e.defender === me) impulses.push(e.damage > 0 ? WHIRL_TAKEN : WHIRL_NUDGED);
      else if (e.attacker === me && e.damage > 0 && !whirlDealt) {
        whirlDealt = true;
        impulses.push(WHIRL_DEALT);
      }
      continue;
    }
    // One an invulnerable Fighter absorbs jolts neither: it is no more than a Block to them.
    if (e.type === 'Hit' && e.absorbed) {
      if (e.defender === me || e.attacker === me) impulses.push(e.defender === me ? BLOCKING : BLOCKED);
    } else if (e.type === 'Hit' && e.defender === me) impulses.push(e.heavy ? HEAVY_TAKEN : HIT_TAKEN);
    else if (e.type === 'Hit' && e.attacker === me) impulses.push(e.heavy ? HEAVY_DEALT : HIT_DEALT);
    else if (e.type === 'Block' && e.defender === me) impulses.push(e.broken ? BLOCK_BROKEN : e.heavy ? BLOCKING_HEAVY : BLOCKING);
    else if (e.type === 'Block' && e.attacker === me && !e.whirlwind) impulses.push(BLOCKED);
    else if (e.type === 'Chamber' && e.attacker === me) impulses.push(CHAMBERED);
    else if (e.type === 'Chamber' && e.chamberer === me) impulses.push(CHAMBERING);
    else if (e.type === 'Shockwave') {
      const near = at ? 1 - Math.hypot(at.x - e.from.x, at.z - e.from.z) / QUAKE_NEAR : 0;
      // The one it fells is shaken by its `ShockHit`.
      if (e.fighter === me) impulses.push(QUAKE_DEALT);
      else if (near > 0 && !events.some((h) => h.type === 'ShockHit' && h.defender === me)) impulses.push(QUAKE_FELT * near);
    } else if (e.type === 'Blast') {
      const far = at ? Math.hypot(at.x - e.point.x, at.z - e.point.z) : Infinity;
      const boulder = tuning?.throwables[e.kind]?.look === 'boulder';
      const near = boulder ? Math.min(1, (BOULDER_FAR - far) / (BOULDER_FAR - BOULDER_NEAR)) : 1 - far / BLAST_NEAR;
      if (near > 0) impulses.push((boulder ? BOULDER_FELT : BLAST_FELT) * near);
    } else if (e.type === 'Slam' || e.type === 'WallSlam') {
      const near = at ? 1 - Math.hypot(at.x - e.point.x, at.z - e.point.z) / QUAKE_NEAR : 0;
      if (e.defender === me) impulses.push(e.absorbed ? BLOCKING : QUAKE_TAKEN);
      else if (near > 0) impulses.push(QUAKE_FELT * near);
    } else if (e.type === 'Grab' && (e.fighter === me || e.caught === me)) impulses.push(BLOCKING);
    else if (e.type === 'DaggerThrown' && e.kickback && e.thrower === me) impulses.push(KICKBACK);
    else if (e.type === 'ShockHit' && e.defender === me) impulses.push(e.absorbed ? BLOCKING : QUAKE_TAKEN);
    else if (e.type === 'KickLanded' && e.defender === me && e.outcome === 'Knockdown') impulses.push(KNOCKED_DOWN);
    else if (e.type === 'KickLanded' && e.defender === me && (e.outcome === 'Resisted' || e.outcome === 'Stomp')) impulses.push(HIT_TAKEN);
    else if (e.type === 'KickLanded' && e.attacker === me && e.outcome === 'Stomp') impulses.push(HIT_DEALT);
    else if (e.type === 'PunchLanded' && e.defender === me) impulses.push(HIT_TAKEN);
    else if (e.type === 'PunchLanded' && e.attacker === me) impulses.push(HIT_DEALT);
    else if (e.type === 'ChainKnockdown' && !e.absorbed && e.fighter === me) impulses.push(steadied ? HIT_TAKEN : KNOCKED_DOWN);
    else if (e.type === 'Disarmed' && e.wrenched && e.fighter === me) impulses.push(TORN_AWAY);
    else if (e.type === 'Disarmed' && e.wrenched && e.by === me) impulses.push(TEARING);
    else if (e.type === 'Land' && e.fighter === me && e.damage > 0) impulses.push(HURT_LANDING);
  }
  return impulses;
}

/** Whether the player's system asks for reduced motion. */
export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A smooth wobble in -1..1: two sines at unrelated rates, so it never visibly repeats. */
const wobble = (t: number, phase: number) => 0.6 * Math.sin(t * 47 + phase) + 0.4 * Math.sin(t * 29 + phase * 2.3);

/**
 * Shakes a camera. Any loop that drives a Simulation calls `onTick(tick, events, me, at, fighters, tuning)` after each step,
 * `update(seconds)` before each draw (with the time that passed, scaled by slow-motion, 0 while paused),
 * then `apply(camera, strength)` once the camera is placed. As with ImpactEffects, each Tick shakes at most
 * once (so rollback re-simulation does not repeat a shake); call `seek(tick)` when the loop jumps.
 */
export class CameraShake {
  /** How shaken the camera is, 0..1 (past 1 only by a single jolt that big); the sway grows with its square, so small shakes stay small. */
  private trauma = 0;
  /** Shake time, seconds: drives the wobble. */
  private clock = 0;
  private lastTick = -Infinity;

  onTick(tick: number, events: readonly SimEvent[], me: number, at?: Pick<Vec3, 'x' | 'z'>, fighters?: readonly Shaker[], tuning?: Pick<TuningData, 'throwables'>): void {
    if (tick <= this.lastTick) return;
    this.lastTick = tick;
    for (const impulse of shakeFor(events, me, at, fighters, tuning)) this.trauma = Math.min(Math.max(1, this.trauma, impulse), this.trauma + impulse);
  }

  /** The loop jumped to `tick`: stop shaking; Ticks after it will shake. */
  seek(tick: number): void {
    this.lastTick = tick;
    this.trauma = 0;
  }

  /** Let the shake die away for `seconds`. */
  update(seconds: number): void {
    const dt = Math.min(0.1, Math.max(0, seconds));
    this.clock += dt;
    this.trauma = Math.max(0, this.trauma - DECAY * dt);
  }

  /** The camera's sway right and up (m, along its own axes) and its roll (radians), at `strength` (Tuning Data `camera.shake`; 0 is off). */
  offset(strength: number): { x: number; y: number; roll: number } {
    const k = this.trauma * this.trauma * strength;
    if (k === 0) return { x: 0, y: 0, roll: 0 };
    const t = this.clock;
    return { x: k * MAX_OFFSET * wobble(t, 0), y: k * MAX_OFFSET * wobble(t, 1.7), roll: k * MAX_ROLL * wobble(t, 4.1) };
  }

  /** Sway a placed camera by the current shake: not at all for a player whose system asks for reduced motion. */
  apply(camera: THREE.Camera, strength: number): void {
    if (reducedMotion()) return;
    const { x, y, roll } = this.offset(strength);
    if (x === 0 && y === 0 && roll === 0) return;
    camera.translateX(x);
    camera.translateY(y);
    camera.rotateZ(roll);
  }
}
