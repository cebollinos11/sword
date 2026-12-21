import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ENCHANT_COLOUR, EnchantMotes, MAX_DRAWN_ENCHANTS, MAX_MOTE_ENCHANTS, moteEnchants, moteRate, enchantPattern, glintAt, glintUniforms, steelGlintPatch, type Glint, enchantStyle, enchantTextures, enchantTint, motePlace, wieldedEnchants, wieldedStyles, type MoteStyle } from './enchantGlow';

const TWO: readonly MoteStyle[] = ['arcane', 'arcane'];

describe('the enchanted Weapon look', () => {
  it('sheds motes in proportion to the sockets used, as before up to three, capped at MAX_MOTE_ENCHANTS', () => {
    expect([0, 1, 2, 3].map(moteRate)).toEqual([0, 4, 8, 12]);
    expect(moteRate(5)).toBe(20);
    expect(MAX_MOTE_ENCHANTS).toBeGreaterThan(MAX_DRAWN_ENCHANTS);
    expect(moteRate(MAX_MOTE_ENCHANTS + 1)).toBe(moteRate(MAX_MOTE_ENCHANTS));
    expect(moteRate(999)).toBe(moteRate(MAX_MOTE_ENCHANTS));
    expect(moteEnchants(999)).toBe(MAX_MOTE_ENCHANTS);
    expect(moteEnchants(-1)).toBe(0);
  });

  it('keeps a Weapon of many sockets within its mote capacity, shedding every style it holds', () => {
    const styles: MoteStyle[] = Array.from({ length: 20 }, (_, k) => (['arcane', 'edge', 'ward', 'life', 'wild'] as const)[k % 5]!);
    const motes = new EnchantMotes(0.3);
    const capacity = motes.points.geometry.getAttribute('position').count;
    for (let t = 0; t < 4; t += 1 / 60) {
      const x = Math.sin(t * 6) * 0.8;
      motes.update(styles, { x, y: 1, z: 0 }, { x: x * 2, y: 1.8, z: 0 }, t);
    }
    expect(motes.alive(4)).toBeGreaterThan(0);
    expect(motes.alive(4)).toBeLessThanOrEqual(capacity);
    const positions = motes.points.geometry.getAttribute('position').array as Float32Array;
    expect([...positions].every(Number.isFinite)).toBe(true);
    motes.dispose();
  });

  it('counts the wielded Weapon\'s enchantments, at most MAX_MOTE_ENCHANTS, none for an enemy', () => {
    const e = { name: 'Whetstone', grade: 1 } as const;
    const inventory = { weapons: [{ name: 'a', grade: 2, enchants: [e, e] }, { name: 'b', grade: 1 }], weapon: 0, relics: [], belt: [], bag: [] };
    expect(wieldedEnchants({ inventory })).toBe(2);
    expect(wieldedEnchants({ inventory: { ...inventory, weapon: 1 } })).toBe(0);
    expect(wieldedEnchants({})).toBe(0);
  });

  it('tints further toward violet with each enchantment, and not at all with none', () => {
    expect(enchantTint(0x9aa2ac, 0)).toBe(0x9aa2ac);
    const dist = (c: number) => Math.abs(((c >> 16) & 255) - ((ENCHANT_COLOUR >> 16) & 255)) + Math.abs((c & 255) - (ENCHANT_COLOUR & 255));
    expect(dist(enchantTint(0x9aa2ac, 1))).toBeLessThan(dist(0x9aa2ac));
    expect(dist(enchantTint(0x9aa2ac, 3))).toBeLessThan(dist(enchantTint(0x9aa2ac, 1)));
  });

  it('keeps every mote near the blade, and draws more of them with more enchantments', () => {
    const hilt = { x: 0, y: 1, z: 0 };
    const tip = { x: 0.3, y: 1.8, z: 0.2 };
    const at = new THREE.Vector3();
    const axis = new THREE.Vector3(tip.x - hilt.x, tip.y - hilt.y, tip.z - hilt.z);
    const line = new THREE.Line3(new THREE.Vector3(hilt.x, hilt.y, hilt.z), new THREE.Vector3(tip.x, tip.y, tip.z));
    for (let k = 0; k < 30; k++) {
      motePlace(at, k, 30, k * 0.37, hilt, tip);
      expect(line.closestPointToPoint(at, true, new THREE.Vector3()).distanceTo(at)).toBeLessThan(0.08);
      expect(at.clone().sub(line.start).dot(axis)).toBeGreaterThanOrEqual(-1e-9);
    }
    const motes = new EnchantMotes();
    motes.update([], hilt, tip, 1);
    expect(motes.points.visible).toBe(false);
    for (let t = 1; t < 2; t += 0.05) motes.update(TWO, hilt, tip, t);
    expect(motes.points.visible).toBe(true);
    expect(motes.alive(2)).toBeGreaterThan(4);
    const moved = { x: 5, y: 1, z: 5 };
    const pos = motes.points.geometry.getAttribute('position');
    const before = pos.getX(0);
    for (let t = 2; t < 2.3; t += 0.05) motes.update(TWO, moved, { x: 5.3, y: 1.8, z: 5.2 }, t);
    // A mote shed earlier stays near where it was, not carried with the blade.
    expect(Math.abs(pos.getX(0) - before)).toBeLessThan(1);
    for (let t = 2.3; t < 4; t += 0.05) motes.update([], hilt, tip, t);
    expect(motes.points.visible).toBe(false);
    motes.dispose();
  });

  it('engraves one more pattern into the blade with each enchantment', () => {
    const cover = (level: number) => {
      let n = 0;
      for (let y = 0; y < 256; y++) for (let x = 0; x < 32; x++) n += enchantPattern(level, (x + 0.5) / 32, (y + 0.5) / 256);
      return n;
    };
    expect(cover(0)).toBe(0);
    expect(cover(1)).toBeGreaterThan(0);
    expect(cover(2)).toBeGreaterThan(cover(1));
    expect(cover(3)).toBeGreaterThan(cover(2));
    const textures = enchantTextures();
    expect(textures.length).toBe(3);
    expect(new Set(textures.map((t) => (t.image.data as Uint8Array).join(','))).size).toBe(3);
  });

  it('gives each enchantment a style from what its Relic does', () => {
    const relics = JSON.parse(readFileSync('data/relics.json', 'utf8')) as { name: string; effects: Record<string, number> }[];
    const style = (name: string) => enchantStyle(relics.find((r) => r.name === name)!.effects);
    expect(style('Whetstone')).toBe('edge');
    expect(style('Heavy Gauntlet')).toBe('edge');
    expect(style('Iron Plate')).toBe('ward');
    expect(style('Iron Pauldron')).toBe('ward');
    expect(style('Vital Charm')).toBe('life');
    expect(style('Bloodthirst Fang')).toBe('life');
    expect(style('Glass Cannon')).toBe('wild');
    expect(style('Berserker Mask')).toBe('wild');
    expect(style("Thief's Goggles")).toBe('arcane');
    const e = (name: string) => ({ name, grade: 1 }) as const;
    const inventory = { weapons: [{ name: 'a', grade: 2, enchants: [e('Whetstone'), e('Vital Charm'), e('Nobody Knows')] }], weapon: 0, relics: [], belt: [], bag: [] };
    const styles = wieldedStyles({ inventory }, { relics: relics as never });
    expect(styles).toEqual(['edge', 'life', 'arcane']);
    // Worked out once for the same list.
    expect(wieldedStyles({ inventory }, { relics: relics as never })).toBe(styles);
    expect(wieldedStyles({}, { relics: [] })).toEqual([]);
  });

  it('sheds more motes from a swinging blade than a still one, thrown along the swing', () => {
    const shed = (swing: number) => {
      const motes = new EnchantMotes();
      for (let t = 0; t < 1; t += 1 / 60) {
        const x = Math.sin(t * 6) * swing;
        motes.update(['arcane'], { x, y: 1, z: 0 }, { x: x * 2, y: 1.8, z: 0 }, t);
      }
      const n = motes.alive(1);
      motes.dispose();
      return n;
    };
    expect(shed(0.8)).toBeGreaterThan(shed(0) * 2);
    // A blade sweeping along x throws its motes along x.
    const motes = new EnchantMotes();
    for (let t = 0; t < 0.3; t += 1 / 60) motes.update(['edge'], { x: t * 6, y: 1, z: 0 }, { x: t * 12, y: 1.8, z: 0 }, t);
    const vel = motes.points.geometry.getAttribute('aVelocity');
    let sum = 0;
    for (let i = 0; i < vel.count; i++) sum += vel.getX(i);
    expect(sum).toBeGreaterThan(1);
    motes.dispose();
  });

  it('adds a spiral from two enchantments, and a swing trail and a tip flare at three', () => {
    // Swings fast for a second (the trail shows mid-swing), then holds still for three (a flare comes, the trail goes).
    const run = (styles: readonly MoteStyle[]) => {
      const motes = new EnchantMotes(0.3);
      const size = motes.points.geometry.getAttribute('aSize');
      let trail = false;
      let biggest = 0;
      for (let t = 0; t < 8; t += 1 / 60) {
        const x = t < 1 ? Math.sin(t * 8) * 0.8 : 0;
        motes.update(styles, { x, y: 1, z: 0 }, { x: x * 2, y: 1.8, z: 0 }, t);
        if (t > 0.5 && t < 1) trail ||= motes.trail.visible;
        for (let i = 0; i < size.count; i++) biggest = Math.max(biggest, size.getX(i));
      }
      // After a second of stillness, the shed motes are gone: only the tier's own look still shows.
      let lit = 0;
      for (let i = 0; i < size.count; i++) if (size.getX(i) > 0) lit++;
      const out = { trail, trailAtRest: motes.trail.visible, biggest, lit };
      motes.dispose();
      return out;
    };
    const one = run(['arcane']);
    const two = run(['arcane', 'edge']);
    const three = run(['arcane', 'edge', 'ward']);
    expect(two.lit).toBeGreaterThan(one.lit + 10);
    expect(one.trail).toBe(false);
    expect(two.trail).toBe(false);
    expect(three.trail).toBe(true);
    expect(three.trailAtRest).toBe(false);
    // The tip's flare, bigger than anything two enchantments draw (their glint's halo included).
    expect(three.biggest).toBeGreaterThan(two.biggest * 1.3);
  });

  it('sweeps a glint up the blade now and then, at each blade\'s own moments, sooner with more enchantments', () => {
    const g: Glint = { on: false, along: 0, through: 0, count: 0 };
    const sweeps = (enchants: number, seed: number) => {
      const starts: number[] = [];
      let was = false;
      let lowest = Infinity;
      let highest = -Infinity;
      for (let t = 0; t < 60; t += 1 / 60) {
        glintAt(g, enchants, t, seed);
        if (g.on && !was) starts.push(t);
        if (g.on) {
          lowest = Math.min(lowest, g.along);
          highest = Math.max(highest, g.along);
        }
        was = g.on;
      }
      return { starts, lowest, highest };
    };
    expect(sweeps(0, 0.5).starts).toEqual([]);
    const one = sweeps(1, 0.5);
    const three = sweeps(3, 0.5);
    expect(one.starts.length).toBeGreaterThanOrEqual(4);
    expect(three.starts.length).toBeGreaterThan(one.starts.length);
    // From below the hilt to past the tip.
    expect(one.lowest).toBeLessThan(0);
    expect(one.highest).toBeGreaterThan(1);
    // Another blade glints at other moments.
    expect(sweeps(1, 0.1).starts.map((t) => t.toFixed(2))).not.toEqual(one.starts.map((t) => t.toFixed(2)));
    // The steel's shader takes the glint in its emissive light.
    const shader = { uniforms: {}, vertexShader: '#include <project_vertex>', fragmentShader: '#include <emissivemap_fragment>' } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
    steelGlintPatch(glintUniforms())(shader);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += ');
    expect(shader.vertexShader).toContain('vGlintWorld = ');
    expect(Object.keys(shader.uniforms)).toContain('uGlintAt');
  });
});
