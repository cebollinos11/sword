/**
 * The Sword and Shield's Motions keep the shield clear (tools/shield-motions/gen.mjs): on every Tick of every Motion a shield-bearer plays
 * with the shield on its arm, the shield's disc (`shieldFrame`) is clear of the blade, of the sword arm and of the body's Hit Zone capsules.
 * A Motion's off hand placed for an empty hand, or a shield hand the torso turns or leans into, drives the shield through the body.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion } from '../tuning';
import { CENTRE_PLACEMENT, createInitialState, duelPlacements, fighterPose, HIT_ZONE_BONES, hitZoneCapsules, IDLE_INTENT, motionPose, motionTempo, secondsToTicks, shieldFrame, step, type ShieldFrame, type SkeletonPose } from './index';
import { motionTime } from './motion';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from './vec';

const tuning = loadTuningData();
const PRIMED = { name: 'Primed Blade' };
const WEAPON = 'Sword and Shield';
const shield = tuning.weapons[WEAPON]!.shield!;

/** How close (m) the shield may come to the blade, the sword arm or the body's capsules. */
const CLEARANCE = 0.01;

/** Signed distance (m) from `p` to the solid disc of `f`: negative inside it. */
function discDistance(p: Vec3, f: ShieldFrame): number {
  const d = sub(p, f.centre);
  const h = dot(d, f.normal);
  const r = length(sub(d, scale(f.normal, h)));
  const across = Math.abs(h) - f.thickness / 2;
  if (r <= f.radius) return across;
  return across > 0 ? Math.hypot(r - f.radius, across) : r - f.radius;
}

/** Distance from `p` to the segment `a`–`b`. */
function segmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(1e-9, dot(ab, ab))));
  return length(sub(p, add(a, scale(ab, t))));
}

/** Points over the disc's back face, centre to rim. */
function discPoints(f: ShieldFrame): Vec3[] {
  const side = normalize(cross(f.normal, f.up));
  const back = scale(f.normal, -f.thickness / 2);
  const out = [add(f.centre, back)];
  for (let ring = 1; ring <= 4; ring++) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const r = (f.radius * ring) / 4;
      out.push(add(add(f.centre, back), add(scale(f.up, Math.cos(a) * r), scale(side, Math.sin(a) * r))));
    }
  }
  return out;
}

/** The capsules the shield must keep off: every Hit Zone's but the off arm's (the shield is strapped to it). */
const OFF_ARM = new Set(HIT_ZONE_BONES.limbs.filter(([a]) => a.startsWith('left')).map(([a, b]) => `${a}-${b}`));

/** The nearest the shield comes (m) to the blade (hilt to tip) or to a body capsule, and what it comes nearest. */
function clearance(pose: SkeletonPose): { distance: number; to: string } {
  const f = shieldFrame(pose.joints, shield);
  let best = { distance: Infinity, to: '' };
  const near = (distance: number, to: string) => {
    if (distance < best.distance) best = { distance, to };
  };
  const { hilt, tip } = pose.blade;
  for (let i = 0; i <= 40; i++) near(discDistance(add(hilt, scale(sub(tip, hilt), i / 40)), f), 'blade');
  const points = discPoints(f);
  const zones = Object.entries(HIT_ZONE_BONES).flatMap(([zone, bones]) => bones.map(([a, b]) => `${zone} ${a}-${b}`));
  hitZoneCapsules(pose, tuning).forEach((c, i) => {
    const name = zones[i]!;
    if (OFF_ARM.has(name.split(' ')[1]!)) return;
    for (const p of points) near(segmentDistance(p, c.a, c.b) - c.radius, name);
    for (let k = 0; k <= 20; k++) near(discDistance(add(c.a, scale(sub(c.b, c.a), k / 20)), f) - c.radius, name);
  });
  return best;
}

/** The Motions played with the shield on the arm, and the part of each (authored seconds) it is there: the Draw from its swap, the Sheathe to it. */
function onArm(): { name: string; from: number; to: number }[] {
  const out: { name: string; from: number; to: number }[] = [];
  for (const name of Object.keys(tuning.motionOverrides[WEAPON]!)) {
    const motion = weaponMotion(tuning, WEAPON, name)!;
    const swap = motion.markers.swap;
    if (name.startsWith('Draw')) out.push({ name, from: swap!, to: motion.duration });
    else if (name.startsWith('Sheathe')) out.push({ name, from: 0, to: swap! });
    else out.push({ name, from: 0, to: motion.duration });
  }
  return out;
}

describe('the Sword and Shield\'s Motions keep the shield clear', () => {
  it('overrides every Motion it plays with the shield on its arm', () => {
    const own = Object.keys(tuning.motionOverrides[WEAPON]!);
    const shieldOnBack = (name: string) => name.startsWith('Sheathed') || name.endsWith('Back');
    const isGrapple = (name: string) => ['SuplexReach', 'SuplexLift', 'SuplexThrow', 'HurlReach', 'HurlLift', 'HurlThrow'].includes(name);
    for (const name of Object.keys(tuning.motions)) {
      // The shield is gone with the sword by the time it reels from losing them.
      if (name === 'StaggerDisarmed') continue;
      // A shield-bearer Throws, Punches and Suplexes only Sheathed (its shield on its back), whatever it throws. (No giant bears a shield: Hurl takes the left hand.)
      if (name.startsWith('Throw') || name.startsWith('Punch') || isGrapple(name) || shieldOnBack(name)) continue;
      expect(own, name).toContain(name);
    }
  });

  it('also as it is caught in a real Bind, its sword hand solved each Tick', () => {
    let s = createInitialState(tuning, 1, duelPlacements(1.4), ['Arming Sword', WEAPON]);
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, special: PRIMED } : f)) };
    let ticks = 0;
    for (let t = 0; t < 130; t++) {
      s = step(s, [{ ...IDLE_INTENT, block: true, direction: 'Right' }, { ...IDLE_INTENT, attack: t < 40, direction: 'Left' }], tuning);
      const f = s.fighters[1]!;
      if (f.action.kind !== 'Bind' || f.motion.blend) continue;
      ticks++;
      const { distance, to } = clearance(fighterPose(f, tuning));
      expect(distance, `Tick ${f.motion.tick}: ${to}`).toBeGreaterThan(0);
    }
    expect(ticks).toBeGreaterThan(10);
  });

  for (const { name, from, to } of onArm()) {
    it(`${name}: of the blade, the sword arm and the body`, () => {
      const motion = weaponMotion(tuning, WEAPON, name)!;
      const tempo = motionTempo(tuning, WEAPON, name);
      // Played through to its end (at most twice its authored length: a Weapon's tempo plays it no slower).
      for (let tick = 0; tick <= secondsToTicks(motion.duration * 2); tick++) {
        const at = motionTime(motion, tick, tempo);
        if (tick > 0 && at === motionTime(motion, tick - 1, tempo)) break;
        if (at < from || at > to) continue;
        const { distance, to: what } = clearance(motionPose(tuning, name, tick, CENTRE_PLACEMENT, WEAPON));
        expect(distance, `${name} Tick ${tick} (${at.toFixed(3)} s): ${what}`).toBeGreaterThan(CLEARANCE);
      }
    });
  }
});
