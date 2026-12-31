import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { loadTuningData } from '../tuning';
import { GLOW_LIGHTS, glowStrength, PickupMarks, SHINE_PERIOD, shineAt } from './pickupMarks';
import { GLOW_MOST, gradeColour } from './gradeColours';
import { CRATE_HEIGHT, PEDESTAL_HEIGHT, type PickupView } from './pickupView';

const tuning = loadTuningData();
const view = (id: number, form: PickupView['form'], over: Partial<PickupView> = {}): PickupView => ({ id, at: { x: id, y: 0, z: 0 }, form, grade: 1, glow: null, pedestal: false, shown: true, label: false, distance: 1, ...over });

/** The marks' slot groups (the glow lights are its other children). */
const slotsOf = (marks: PickupMarks): THREE.Object3D[] => marks.root.children.filter((c) => !(c instanceof THREE.Light));
const lightsOf = (marks: PickupMarks): THREE.PointLight[] => {
  const found: THREE.PointLight[] = [];
  marks.root.traverse((o) => o instanceof THREE.PointLight && found.push(o));
  return found;
};

describe('the pickup marks', () => {
  it('draw a Weapon and a Relic each as its icon sprite, and drop a pickup that is gone', () => {
    const marks = new PickupMarks(tuning);
    const [weapon] = Object.keys(tuning.weapons);
    const relic = { kind: 'relic', relic: tuning.relics[0]!.name } as const;
    marks.update([view(0, { kind: 'weapon', weapon: weapon! }, { pedestal: true }), view(1, relic)], 0.1);
    const [a, b] = slotsOf(marks);
    expect(a!.visible && b!.visible).toBe(true);
    // No 3D model: the Weapon's slot holds only its own meshes and sprites.
    expect(a!.children.every((c) => c instanceof THREE.Sprite || c instanceof THREE.Mesh)).toBe(true);
    expect((a!.children[2] as THREE.Sprite).visible).toBe(true);
    marks.update([view(1, relic), view(0, { kind: 'weapon', weapon: weapon! }, { shown: false })], 0.1);
    expect(a!.visible).toBe(true);
    expect(b!.visible).toBe(false);
    marks.dispose();
  });

  it('free what they made when disposed, each geometry and material once', () => {
    const disposed = new Map<object, number>();
    const spy = (proto: { dispose(): void }) =>
      vi.spyOn(proto, 'dispose').mockImplementation(function (this: object) {
        disposed.set(this, (disposed.get(this) ?? 0) + 1);
      });
    const spies = [spy(THREE.BufferGeometry.prototype), spy(THREE.Material.prototype)];
    try {
      const marks = new PickupMarks(tuning);
      const names = Object.keys(tuning.weapons);
      marks.update(names.slice(0, 2).map((weapon, i) => view(i, { kind: 'weapon', weapon })), 0.1);
      const owned = new Set<object>();
      marks.root.traverse((o) => {
        const m = o as THREE.Mesh;
        // (A sprite's geometry is three.js's own, shared.)
        if (m.geometry && !(o instanceof THREE.Sprite)) owned.add(m.geometry);
        for (const material of [m.material].flat()) if (material) owned.add(material);
      });
      marks.dispose();
      expect(owned.size).toBeGreaterThan(5);
      for (const thing of owned) expect(disposed.get(thing), thing.constructor.name).toBe(1);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});

describe('a pedestal on a crate', () => {
  const relic = { kind: 'relic', relic: tuning.relics[0]!.name } as const;
  const parts = (marks: PickupMarks) => {
    const root = slotsOf(marks)[0] as THREE.Group;
    const [pedestal, , sprite] = root.children as [THREE.Mesh, THREE.Mesh, THREE.Sprite];
    return { pedestal, sprite };
  };

  it('draws no cylinder and raises the item to the crate’s top, where a Hall-graph pedestal keeps its cylinder', () => {
    const crate = new PickupMarks(tuning);
    crate.update([view(0, relic, { pedestal: true, crate: true })], 0.1);
    expect(parts(crate).pedestal.visible).toBe(false);
    expect(parts(crate).sprite.position.y).toBeGreaterThan(CRATE_HEIGHT);
    const stand = new PickupMarks(tuning);
    stand.update([view(0, relic, { pedestal: true })], 0.1);
    expect(parts(stand).pedestal.visible).toBe(true);
    expect(parts(stand).sprite.position.y).toBeGreaterThan(PEDESTAL_HEIGHT);
    expect(parts(stand).sprite.position.y).toBeLessThan(CRATE_HEIGHT);
    crate.dispose();
    stand.dispose();
  });
});


describe('a glowing pickup', () => {
  const [weapon] = Object.keys(tuning.weapons);
  const sword = { kind: 'weapon', weapon: weapon! } as const;
  const glowing = (id: number, grade: number, distance = id): PickupView => view(id, sword, { grade, glow: grade, distance });
  const ringOf = (marks: PickupMarks, slot: number) => (slotsOf(marks)[slot] as THREE.Group).children[3] as THREE.Mesh;

  it('has a ring only at Grade 2 or 3, in its colour', () => {
    const marks = new PickupMarks(tuning);
    marks.update([view(0, sword), glowing(1, 2), glowing(2, 3)], 0.1);
    expect(ringOf(marks, 0).visible).toBe(false);
    expect(ringOf(marks, 1).visible).toBe(true);
    expect(ringOf(marks, 2).visible).toBe(true);
    expect((ringOf(marks, 1).material as THREE.MeshBasicMaterial).color.getHex()).toBe(gradeColour(2));
    expect((ringOf(marks, 2).material as THREE.MeshBasicMaterial).color.getHex()).toBe(gradeColour(3));
    marks.dispose();
  });

  it('keeps the scene at GLOW_LIGHTS lights however many pickups show, the nearest 4 lit in their colours', () => {
    const marks = new PickupMarks(tuning);
    expect(lightsOf(marks)).toHaveLength(GLOW_LIGHTS);
    // Listed far to near, so the order given is not the order lit.
    const six = [0, 1, 2, 3, 4, 5].map((i) => glowing(i, i % 2 ? 2 : 3, 10 - i));
    marks.update(six, 0.1);
    const lights = lightsOf(marks);
    expect(lights).toHaveLength(GLOW_LIGHTS);
    expect(lights.every((l) => l.intensity > 0)).toBe(true);
    const nearest = six.slice(2).map((v) => gradeColour(v.glow!)).sort();
    expect(lights.map((l) => l.color.getHex()).sort()).toEqual(nearest);
    expect(lights.map((l) => l.position.x).sort()).toEqual([2, 3, 4, 5]);
    marks.dispose();
  });

  it('glows bigger and brighter at a higher Grade, up to a cap, as before at Grades 2 and 3', () => {
    expect(glowStrength({ glow: null })).toBe(0);
    expect(glowStrength({ glow: 2 })).toBe(1);
    expect(glowStrength({ glow: 3 })).toBe(1);
    expect(glowStrength({ glow: 2, key: true })).toBe(1);
    expect(glowStrength({ glow: 8 })).toBeGreaterThan(1);
    expect(glowStrength({ glow: 999 })).toBe(GLOW_MOST);
    const marks = new PickupMarks(tuning);
    marks.update([glowing(0, 2), glowing(1, 999)], 0.1);
    expect(ringOf(marks, 0).scale.x).toBe(1);
    expect(ringOf(marks, 1).scale.x).toBe(GLOW_MOST);
    expect((ringOf(marks, 1).material as THREE.MeshBasicMaterial).color.getHex()).toBe(gradeColour(999));
    const [near, far] = lightsOf(marks).slice(0, 2).sort((a, b) => a.position.x - b.position.x);
    expect(far!.intensity / near!.intensity).toBeCloseTo(GLOW_MOST);
    expect(far!.distance / near!.distance).toBeCloseTo(GLOW_MOST);
    marks.dispose();
  });

  it('leaves every light dark with no glowing pickup', () => {
    const marks = new PickupMarks(tuning);
    expect(lightsOf(marks).every((l) => l.intensity === 0)).toBe(true);
    marks.update([view(0, sword), glowing(1, 2)], 0.1);
    expect(lightsOf(marks).filter((l) => l.intensity > 0)).toHaveLength(1);
    marks.update([view(0, sword)], 0.1);
    expect(lightsOf(marks)).toHaveLength(GLOW_LIGHTS);
    expect(lightsOf(marks).every((l) => l.intensity === 0)).toBe(true);
    marks.dispose();
  });
});

describe('a lying item', () => {
  const relic = { kind: 'relic', relic: tuning.relics[0]!.name } as const;
  const parts = (marks: PickupMarks) => {
    const root = slotsOf(marks)[0] as THREE.Group;
    return { sprite: root.children[2] as THREE.Sprite, shine: root.children[4] as THREE.Sprite };
  };

  it('bobs up and down over time', () => {
    const marks = new PickupMarks(tuning);
    const heights = new Set<number>();
    for (let i = 0; i < 8; i++) {
      marks.update([view(0, relic)], 0.25);
      heights.add(Math.round(parts(marks).sprite.position.y * 1000));
    }
    const ys = [...heights];
    expect(ys.length).toBeGreaterThan(2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(200);
    marks.dispose();
  });

  it('shines once every SHINE_PERIOD seconds, briefly', () => {
    expect(shineAt(0)).toBe(0);
    expect(shineAt(0.1)).toBeGreaterThan(0.5);
    expect(shineAt(1)).toBe(0);
    expect(shineAt(SHINE_PERIOD + 0.1)).toBeCloseTo(shineAt(0.1));
    const marks = new PickupMarks(tuning);
    let lit = 0;
    for (let i = 0; i < SHINE_PERIOD * 20; i++) {
      marks.update([view(0, relic)], 0.05);
      if (parts(marks).shine.visible) lit++;
    }
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(SHINE_PERIOD * 20 * 0.2);
    marks.dispose();
  });
});
