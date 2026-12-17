import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ENCHANT_COLOUR, EnchantMotes, enchantPattern, enchantTextures, enchantTint, motePlace, wieldedEnchants } from './enchantGlow';

describe('the enchanted Weapon look', () => {
  it('counts the wielded Weapon\'s enchantments, at most three, none for an enemy', () => {
    const e = { name: 'Whetstone', rarity: 'Common' } as const;
    const inventory = { weapons: [{ name: 'a', rarity: 'Rare' as const, enchants: [e, e] }, { name: 'b', rarity: 'Common' as const }], weapon: 0, relics: [], belt: [], bag: [] };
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
    motes.update(0, hilt, tip, 1);
    expect(motes.points.visible).toBe(false);
    for (let t = 1; t < 2; t += 0.05) motes.update(2, hilt, tip, t);
    expect(motes.points.visible).toBe(true);
    expect(motes.alive(2)).toBeGreaterThan(10);
    const moved = { x: 5, y: 1, z: 5 };
    const pos = motes.points.geometry.getAttribute('position');
    const before = pos.getX(0);
    for (let t = 2; t < 2.3; t += 0.05) motes.update(2, moved, { x: 5.3, y: 1.8, z: 5.2 }, t);
    // A mote shed earlier stays near where it was, not carried with the blade.
    expect(Math.abs(pos.getX(0) - before)).toBeLessThan(1);
    for (let t = 2.3; t < 4; t += 0.05) motes.update(0, hilt, tip, t);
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
});
