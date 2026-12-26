import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData, sizedTuning } from '../tuning';
import { shaftLength } from './flailChain';
import { triangles } from './lowPoly';
import { DAGGER_BLADE, DAGGER_HANDLE, FUMA_REACH, SPEAR_BUTT, SPEAR_TIP, throwableModel } from './throwableLooks';
import { flailBall, modelScale, shieldModel, weaponModel, type WeaponModel } from './weaponModels';

const tuning = loadTuningData();
const weapons = Object.values(tuning.weapons);
const parts = (m: WeaponModel) => [m.steel, m.wood, m.fittings].filter((g) => g !== undefined);
const points = (g: THREE.BufferGeometry) => {
  const at = g.getAttribute('position');
  return Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
};
const boxOf = (gs: readonly THREE.BufferGeometry[]) => new THREE.Box3().setFromPoints(gs.flatMap(points));

describe('the Weapons’ models', () => {
  it.each(weapons.map((w) => [w.name, w] as const))('the %s is as long as the Simulation has it, from its butt to its tip', (_, w) => {
    const m = weaponModel(w);
    const box = boxOf(parts(m));
    expect(m.length).toBe(w.length);
    // A flail's chain and ball are drawn on from its shaft's end.
    expect(box.max.y).toBeCloseTo(w.look === 'flail' ? shaftLength(w, w.length) : w.length, 1.5);
    if (w.look !== 'flail') expect(box.max.y).toBeLessThanOrEqual(w.length + 1e-6);
    // The pommel's middle, or the butt, is at the grip's end.
    expect(-box.min.y).toBeGreaterThanOrEqual(w.gripLength - 1e-6);
    expect(-box.min.y).toBeLessThan(w.gripLength + 0.035);
  });

  it.each(weapons.map((w) => [w.name, w] as const))('the %s is low-poly, and has a colour, a normal and a uv everywhere', (_, w) => {
    const m = weaponModel(w);
    expect(parts(m).reduce((n, g) => n + triangles(g), 0)).toBeLessThanOrEqual(320);
    for (const g of parts(m)) {
      for (const name of ['normal', 'uv', 'color']) expect(g.getAttribute(name).count).toBe(g.getAttribute('position').count);
      for (const v of g.getAttribute('normal').array) expect(Number.isFinite(v)).toBe(true);
    }
    expect(m[m.strikes.on]).toBeDefined();
  });

  it.each(weapons.map((w) => [w.name, w] as const))('the %s lies on its flat without sinking into the ground', (_, w) => {
    const m = weaponModel(w);
    const front = w.look === 'hammer' ? w.length - w.head / 2 : w.look === 'flail' ? shaftLength(w, w.length) : w.length;
    for (const p of parts(m).flatMap(points)) {
      const t = Math.min(1, Math.max(0, (p.y + w.gripLength) / (front + w.gripLength)));
      expect(Math.abs(p.x), `at ${p.y}`).toBeLessThan(m.rest.back + (m.rest.front - m.rest.back) * t + 0.006);
    }
  });

  it('tells the three swords apart, their blades broad enough to read from afar and no broader than a hand', () => {
    const swords = weapons.filter((w) => w.look === 'sword');
    expect(new Set(swords.map(weaponModel)).size).toBe(3);
    for (const w of swords) {
      const middle = points(weaponModel(w).steel!).filter((p) => p.y > w.length * 0.25);
      const broadest = Math.max(...middle.map((p) => Math.abs(p.z)));
      expect(broadest).toBeGreaterThan(0.035);
      expect(broadest).toBeLessThanOrEqual(0.0501);
    }
  });

  it('is drawn to a Fighter’s Size, a blade as wide as ever', () => {
    const small = sizedTuning(tuning, { height: 0.7, thick: 0.7 });
    const [sword, hammer] = ['Longsword', 'Sledge Hammer'].map((n) => small.weapons[n]!);
    expect(modelScale(weaponModel(sword!), sword!)).toEqual({ along: expect.closeTo(0.7, 6), across: 1 });
    expect(modelScale(weaponModel(hammer!), hammer!).across).toBeCloseTo(0.7, 6);
  });
});

describe('the shield, the flail’s ball and the Throwables', () => {
  it('the shield is as wide as the one that Blocks, its rim apart', () => {
    const w = weapons.find((x) => x.shield)!.shield!;
    const box = boxOf([shieldModel().face]);
    expect(box.max.x).toBeGreaterThan(w.radius * 0.9);
    expect(box.max.x).toBeLessThanOrEqual(w.radius);
  });

  it('the ball’s spikes reach the Head’s half', () => {
    expect(Math.max(...points(flailBall()).map((p) => p.length()))).toBeCloseTo(1, 6);
  });

  it('each Throwable reaches as far as it did', () => {
    const box = (look: 'dagger' | 'spear' | 'fuma') => boxOf([throwableModel(look).steel, throwableModel(look).fittings]);
    expect(box('dagger').max.z).toBeCloseTo(DAGGER_BLADE, 6);
    expect(box('dagger').min.z).toBeCloseTo(-DAGGER_HANDLE, 6);
    expect(box('spear').max.z).toBeCloseTo(SPEAR_TIP, 6);
    expect(box('spear').min.z).toBeCloseTo(-SPEAR_BUTT, 6);
    expect(Math.max(...points(throwableModel('fuma').steel).map((p) => Math.hypot(p.x, p.z)))).toBeCloseTo(FUMA_REACH, 6);
  });
});
