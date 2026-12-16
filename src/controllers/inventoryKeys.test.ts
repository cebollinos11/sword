import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { BELT_KEYS, INVENTORY_LIST_KEY, inventoryKey, WIELD_KEYS } from './inventoryKeys';
import { LocalController } from './local';

describe('inventory keys', () => {
  it('1 and 2 wield the main and the secondary Weapon slot, 3, 4 and 5 use the belt', () => {
    expect(inventoryKey('Digit1')).toEqual({ wield: 0 });
    expect(inventoryKey('Digit2')).toEqual({ wield: 1 });
    expect(inventoryKey('Digit3')).toEqual({ use: { kind: 'belt', slot: 0 } });
    expect(inventoryKey('Digit4')).toEqual({ use: { kind: 'belt', slot: 1 } });
    expect(inventoryKey('Digit5')).toEqual({ use: { kind: 'belt', slot: 2 } });
  });

  it('other keys are not its, the old Relic and drop keys included', () => {
    for (const code of ['KeyW', 'KeyE', 'KeyQ', 'KeyF', 'KeyR', 'KeyC', 'KeyX', 'Digit6', 'Digit9', 'Digit0', 'Space', 'ControlLeft', 'Escape', INVENTORY_LIST_KEY]) expect(inventoryKey(code)).toBeNull();
  });

  it('the keys cover the Weapon slots and the belt', () => {
    const { weapons, belt } = loadTuningData().dungeon.inventory;
    expect(Object.keys(WIELD_KEYS)).toHaveLength(weapons);
    expect(Object.keys(BELT_KEYS)).toHaveLength(belt);
  });

  it('the Local Controller sends wield and use on one Tick each', () => {
    const local = new LocalController();
    local.keyDown('Digit2');
    expect(local.sample().wield).toBe(1);
    expect(local.sample().wield).toBeUndefined();
    local.keyDown('Digit3');
    const intent = local.sample();
    expect(intent.use).toEqual({ kind: 'belt', slot: 0 });
    expect(intent.wield).toBeUndefined();
    expect(local.sample().use).toBeUndefined();
    local.keyDown('Digit1');
    local.releaseAll();
    expect(local.sample().wield).toBeUndefined();
  });

  it("the Local Controller sends a drag's place on one Tick, however many frames come between Ticks", () => {
    const local = new LocalController();
    const place = { from: { kind: 'bag', slot: 2 }, to: { kind: 'relic', slot: 0 } } as const;
    local.inventoryPlace(place);
    expect(local.sample().place).toEqual(place);
    expect(local.sample().place).toBeUndefined();
    local.inventoryPlace({ from: place.from, to: 'destroy' });
    expect(local.sample().place).toEqual({ from: place.from, to: 'destroy' });
  });

  it('the Local Controller sends a right-click\'s use on one Tick', () => {
    const local = new LocalController();
    local.inventoryUse({ kind: 'bag', slot: 5 });
    expect(local.sample().use).toEqual({ kind: 'bag', slot: 5 });
    expect(local.sample().use).toBeUndefined();
  });

  it("a Buy on the Upgrades tab asks `buy` for one Tick (Upgrade 0 too), and no key sends one", () => {
    const local = new LocalController();
    local.buyClick(0);
    expect(local.sample().buy).toBe(0);
    expect(local.sample().buy).toBeUndefined();
    local.buyClick(2);
    local.buyClick(3);
    expect(local.sample().buy).toBe(3);
    for (const code of [...Object.keys(WIELD_KEYS), ...Object.keys(BELT_KEYS), INVENTORY_LIST_KEY]) local.keyDown(code);
    expect(local.sample().buy).toBeUndefined();
  });
});
