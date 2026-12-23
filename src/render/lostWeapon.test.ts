import { describe, expect, it } from 'vitest';
import { arenaOf, createInitialState,  duelPlacements, lostWeaponAt, secondsToTicks, type LostWeapon, type SimState, type Vec3 } from '../sim';
import { loadTuningData, parseArena, sizedTuning, weaponByName, type ArenaGeometry, type WeaponTuning } from '../tuning';
import { drawnPose } from './fighterView';
import { FLAIL_LINKS } from './flailChain';
import { lostWeaponFrame } from './lostWeapon';
import { LostWeaponMark, markStrength } from './lostWeaponMark';

const tuning = loadTuningData();
const floor = (id: string, points: number[][]) => ({ id, points });
const flat = parseArena({ name: 'flat', walk: [floor('WALK_floor', [[-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]])], walls: [], spawns: [] }, 'flat');
/** Rises 0.3 m for each metre along +x. */
const slope = parseArena({ name: 'slope', walk: [floor('WALK_slope', [[-20, -6, -20], [20, 6, -20], [20, 6, 20], [-20, -6, 20]])], walls: [], spawns: [] }, 'slope');
/** A Wall along x at z = 3.2, just past where the Weapon lands. */
const walled = parseArena({ name: 'walled', walk: [floor('WALK_floor', [[-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]])], walls: [{ id: 'WALL_0', a: [-20, 3.2], b: [20, 3.2], bottom: 0, top: 3 }], spawns: [] }, 'walled');

const weapon = (name: string): WeaponTuning => weaponByName(tuning, name);
const names = Object.keys(tuning.weapons);
const lost: LostWeapon = { from: { x: 0, y: 1.1, z: 0 }, at: { x: 0, y: 0, z: 3 }, tick: 100 };
const FLIGHT = secondsToTicks(tuning.disarm.flightSeconds);
const landed = lost.tick + FLIGHT;
const frame = (name: string, tick: number, arena: ArenaGeometry = flat, l = lost) => lostWeaponFrame(l, tick, weapon(name), tuning, arena);
const mid = (a: Vec3, b: Vec3): Vec3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const gap = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** The butt of a Weapon held at `hilt` pointing at `tip`. */
const butt = (hilt: Vec3, tip: Vec3, w: WeaponTuning): Vec3 => {
  const k = w.gripLength / w.length;
  return { x: hilt.x - (tip.x - hilt.x) * k, y: hilt.y - (tip.y - hilt.y) * k, z: hilt.z - (tip.z - hilt.z) * k };
};

describe('a Lost Weapon lying (docs/plans/disarm.md)', () => {
  it.each(names)('the %s lies flat on the ground, its edge level, and stays as it is', (name) => {
    const f = frame(name, landed);
    expect(f.landed).toBe(true);
    for (const b of [f.blade, ...(f.offBlade ? [f.offBlade] : [])]) {
      // Not standing, not sunk: both ends within a hand of the floor and over it.
      expect(b.hilt.y).toBeGreaterThan(0);
      expect(b.tip.y).toBeGreaterThan(0);
      expect(b.hilt.y).toBeLessThan(0.2);
      expect(b.tip.y).toBeLessThan(0.2);
      expect(b.edge.y).toBeCloseTo(0, 6);
      expect(gap(b.hilt, b.tip)).toBeCloseTo(weapon(name).length, 6);
    }
    expect(frame(name, landed + 200)).toEqual(f);
  });

  it('a Halberd’s length is centred on the spot, wherever it was held', () => {
    const w = weapon('Halberd');
    const { blade } = frame('Halberd', landed);
    const c = mid(butt(blade.hilt, blade.tip, w), blade.tip);
    expect(Math.hypot(c.x - lost.at.x, c.z - lost.at.z)).toBeLessThan(0.02);
  });

  it('both Twin Swords lie side by side, and a sword’s shield flat beside it', () => {
    const twin = frame('Twin Swords', landed);
    expect(gap(twin.blade.hilt, twin.offBlade!.hilt)).toBeGreaterThan(0.1);
    expect(gap(twin.blade.hilt, twin.offBlade!.hilt)).toBeLessThan(0.8);
    const name = names.find((n) => weapon(n).shield)!;
    const { shield, blade } = frame(name, landed);
    expect(shield!.normal.y).toBeCloseTo(1, 2);
    expect(shield!.centre.y).toBeGreaterThan(0);
    expect(shield!.centre.y).toBeLessThan(0.1);
    // Clear of the sword: the sword's line passes outside its rim.
    const [dx, dz] = [blade.tip.x - blade.hilt.x, blade.tip.z - blade.hilt.z];
    const off = Math.abs((shield!.centre.x - blade.hilt.x) * dz - (shield!.centre.z - blade.hilt.z) * dx) / Math.hypot(dx, dz);
    expect(off).toBeGreaterThan(shield!.radius);
    expect(frame('Arming Sword', landed)).not.toHaveProperty('shield');
    expect(frame('Arming Sword', landed)).not.toHaveProperty('offBlade');
  });

  it('a Flail’s ball and chain lie on the ground too', () => {
    const { flail } = frame('Flail', landed);
    expect(flail!.links).toHaveLength(FLAIL_LINKS);
    for (const p of [flail!.ball, ...flail!.links]) {
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(0.2);
    }
  });

  it('follows a slope, and turns away from a Wall it would lie into', () => {
    const at = { x: 1, y: 0.3, z: 3 };
    const { blade, normal } = frame('Halberd', landed, slope, { ...lost, at });
    expect(normal.x).toBeCloseTo(-0.3 / Math.hypot(1, 0.3), 2);
    for (const p of [blade.hilt, blade.tip]) expect(p.y - p.x * 0.3).toBeCloseTo(0.022, 2);
    const w = weapon('Halberd');
    const by = frame('Halberd', landed, walled).blade;
    for (const p of [by.tip, butt(by.hilt, by.tip, w)]) expect(p.z).toBeLessThan(3.2);
  });
});

describe('a Lost Weapon in flight', () => {
  it('starts at the hand, turns end over end, and reaches its lie without a jump', () => {
    for (const name of names) {
      const start = frame(name, lost.tick);
      expect(gap(start.blade.hilt, lost.from)).toBeLessThan(0.05 + Math.max(0, weapon(name).gripLength));
      expect(start.landed).toBe(false);
      const [before, after] = [frame(name, landed - 0.001), frame(name, landed)];
      expect(gap(before.blade.hilt, after.blade.hilt)).toBeLessThan(0.02);
      expect(gap(before.blade.tip, after.blade.tip)).toBeLessThan(0.02);
      if (after.offBlade) expect(gap(before.offBlade!.tip, after.offBlade.tip)).toBeLessThan(0.02);
      if (after.shield) expect(gap(before.shield!.centre, after.shield.centre)).toBeLessThan(0.02);
      if (after.flail) expect(gap(before.flail!.ball, after.flail.ball)).toBeLessThan(0.02);
    }
    // The point is over the hand and under it again on the way.
    const up = Array.from({ length: FLIGHT }, (_, k) => frame('Arming Sword', lost.tick + k).blade).map((b) => Math.sign(b.tip.y - b.hilt.y));
    expect(up).toContain(1);
    expect(up).toContain(-1);
  });

  it('never goes through the ground', () => {
    for (const name of names) {
      for (let t = lost.tick; t <= landed; t += 0.5) {
        const { blade, offBlade, shield, flail } = frame(name, t);
        const points = [blade.hilt, blade.tip, butt(blade.hilt, blade.tip, weapon(name)), ...(offBlade ? [offBlade.tip, offBlade.hilt] : []), ...(shield ? [shield.centre] : []), ...(flail ? [flail.ball, ...flail.links] : [])];
        // A Flail's `tip` is its ball's far side at full stretch, not a solid point.
        for (const p of weapon(name).look === 'flail' ? points.filter((q) => q !== blade.tip) : points) expect(p.y, `${name} at ${t}`).toBeGreaterThan(-0.002);
      }
    }
  });
});

describe('drawnPose of a Disarmed Fighter', () => {
  const armed = createInitialState(tuning, 1, duelPlacements(2), ['Longsword', 'Arming Sword']);
  const at = (tick: number, away = true): SimState => ({ ...armed, tick, fighters: armed.fighters.map((f, i) => (i === 0 && away ? { ...f, lost } : f)) });

  it('draws the Weapon where it is lost, between Ticks, and in the hand again once it is back', () => {
    const [from, to] = [at(lost.tick + 10), at(lost.tick + 11)];
    const pose = drawnPose(from, to, 0, 0.5, tuning);
    const own = weaponByName(sizedTuning(tuning, to.fighters[0]!.size), 'Longsword');
    const arena = arenaOf(tuning, armed.arena);
    expect(pose.lost).toEqual(lostWeaponFrame(lost, lost.tick + 10.5, own, tuning, arena));
    expect(lostWeaponAt(lost, lost.tick + 10.5, tuning).landed).toBe(false);
    const back = drawnPose(at(lost.tick + 12), at(lost.tick + 13, false), 0, 0.5, tuning);
    expect(back.lost).toBeUndefined();
    // Nobody else's Weapon moves.
    expect(drawnPose(from, to, 1, 0.5, tuning).lost).toBeUndefined();
  });
});

describe('the mark on the local Player’s Lost Weapon', () => {
  it('shows at the spot only while it is lost, brighter once it lies', () => {
    const mark = new LostWeaponMark(tuning.disarm.reach);
    expect(mark.root.visible).toBe(false);
    mark.update(frame('Arming Sword', landed), 0.1);
    expect(mark.root.visible).toBe(true);
    expect(mark.root.position.toArray()).toEqual([lost.at.x, lost.at.y, lost.at.z]);
    mark.update(undefined, 0.1);
    expect(mark.root.visible).toBe(false);
    expect(markStrength(false)).toBeLessThan(markStrength(true));
    mark.dispose();
  });
});
