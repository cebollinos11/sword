import { describe, expect, it } from 'vitest';
import { throwableNames, throwableTuning, loadTuningData, THROWABLE_LOOKS } from '../tuning';
import { PALETTE } from './iconArt';
import { iconTexture, itemIcon, relicIcon, specialIcon, throwableIcon, upgradeIcon, weaponIcon } from './icons';

const tuning = loadTuningData();
const relicIds = [...tuning.relics, ...tuning.consumables].map((r) => r.icon);
const weapons = Object.keys(tuning.weapons);
const specials = Object.keys(tuning.specials.specials);

const wellFormed = (svg: string) => {
  expect(svg).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 64 64"[^>]*>/);
  expect(svg.endsWith('</svg>')).toBe(true);
  // Tags balance: every open tag is self-closed or closed, and nothing is left open.
  const stack: string[] = [];
  for (const m of svg.matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) {
    if (m[3]) continue;
    if (m[1]) expect(stack.pop()).toBe(m[2]);
    else stack.push(m[2]!);
  }
  expect(stack).toEqual([]);
  expect(svg).not.toMatch(/<(script|image)|href/);
};

describe('icons', () => {
  it('draws every Relic and Consumable icon id (data/relics.json, data/consumables.json), each its own, none the fallback', () => {
    expect(relicIds.length).toBeGreaterThan(0);
    const icons = relicIds.map(relicIcon);
    expect(new Set(icons).size).toBe(relicIds.length);
    for (const i of icons) expect(i).not.toBe(relicIcon('no-such-icon'));
    icons.forEach(wellFormed);
  });

  it('draws a Throwable Item as its look, the Throwing Knives too', () => {
    for (const name of throwableNames(tuning)) expect(itemIcon(tuning, name), name).toBe(throwableIcon(throwableTuning(tuning, name).look));
  });

  it('draws every Throwable look, each its own', () => {
    const icons = THROWABLE_LOOKS.map(throwableIcon);
    expect(new Set(icons).size).toBe(THROWABLE_LOOKS.length);
    icons.forEach(wellFormed);
  });

  it('draws every Weapon of the roster, each its own', () => {
    const icons = weapons.map(weaponIcon);
    expect(new Set(icons).size).toBe(weapons.length);
    for (const i of icons) expect(i).not.toBe(weaponIcon('no-such-weapon'));
    icons.forEach(wellFormed);
  });

  it('draws every Special (data/specials.json), each its own, none a Weapon\'s or the fallback', () => {
    expect(specials).toContain('Crescent Wave');
    const icons = specials.map(specialIcon);
    expect(new Set(icons).size).toBe(specials.length);
    for (const i of icons) {
      expect(i).not.toBe(specialIcon('no-such-special'));
      expect(weapons.map(weaponIcon)).not.toContain(i);
    }
    icons.forEach(wellFormed);
  });

  it('draws every Upgrade (data/upgrades.json), each its own, none a Relic\'s or the fallback', () => {
    const names = tuning.upgrades.upgrades.map((u) => u.name);
    expect(names.length).toBeGreaterThan(0);
    const icons = names.map(upgradeIcon);
    expect(new Set(icons).size).toBe(names.length);
    for (const i of icons) {
      expect(i).not.toBe(upgradeIcon('no-such-upgrade'));
      expect(relicIds.map(relicIcon)).not.toContain(i);
    }
    icons.forEach(wellFormed);
  });

  it('falls back to one generic icon for an unknown id', () => {
    expect(relicIcon('nope')).toBe(relicIcon('other'));
    expect(weaponIcon('nope')).toBe(weaponIcon('other'));
    wellFormed(relicIcon('nope'));
    wellFormed(weaponIcon('nope'));
  });

  it('paints every icon in the one shared palette of at most 32 colours', () => {
    expect(PALETTE.length).toBeLessThanOrEqual(32);
    const icons = [...relicIds.map(relicIcon), ...weapons.map(weaponIcon), ...specials.map(specialIcon), ...THROWABLE_LOOKS.map(throwableIcon), ...tuning.upgrades.upgrades.map((u) => upgradeIcon(u.name))];
    for (const icon of icons) for (const m of icon.matchAll(/fill="([^"]+)"/g)) expect(PALETTE).toContain(m[1]);
  });

  it('caches a texture by icon and size, and does not need a DOM', () => {
    const a = iconTexture(weaponIcon('Sledge Hammer'), 64);
    expect(iconTexture(weaponIcon('Sledge Hammer'), 64)).toBe(a);
    expect(iconTexture(weaponIcon('Sledge Hammer'), 32)).not.toBe(a);
    expect(iconTexture(relicIcon('whetstone'), 64)).not.toBe(a);
  });
});
