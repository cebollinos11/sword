import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ENCHANT_COLOUR, EnchantMotes, enchantTint, MOTES_PER_ENCHANT, motePlace, wieldedEnchants } from './enchantGlow';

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
    motes.update(2, hilt, tip, 1);
    expect(motes.points.visible).toBe(true);
    expect(motes.points.geometry.drawRange.count).toBe(2 * MOTES_PER_ENCHANT);
    motes.dispose();
  });
});
