import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { DROP_KEY, EQUIP_KEYS, INVENTORY_LIST_KEY, inventoryClick, inventoryKey } from './inventoryKeys';
import { LocalController } from './local';

describe('inventory keys', () => {
  it('number keys equip a slot and select it', () => {
    expect(inventoryKey('Digit2', null)).toEqual({ equip: { kind: 'weapon', slot: 1 }, selected: { kind: 'weapon', slot: 1 } });
    expect(inventoryKey('Digit9', null)).toEqual({ equip: { kind: 'relic', slot: 5 }, selected: { kind: 'relic', slot: 5 } });
  });

  it('a number key held with Shift selects the slot without equipping it', () => {
    expect(inventoryKey('Digit1', null, true)).toEqual({ selected: { kind: 'weapon', slot: 0 } });
    expect(inventoryKey('Digit9', { kind: 'weapon', slot: 0 }, true)).toEqual({ selected: { kind: 'relic', slot: 5 } });
    expect(inventoryKey(DROP_KEY, null, true)).toEqual({ selected: null });
  });

  it('the drop key drops the selected item and ends the selection, or does nothing with none', () => {
    const sel = { kind: 'relic', slot: 2 } as const;
    expect(inventoryKey(DROP_KEY, sel)).toEqual({ drop: sel, selected: null });
    expect(inventoryKey(DROP_KEY, null)).toEqual({ selected: null });
  });

  it('other keys are not its', () => {
    for (const code of ['KeyW', 'KeyE', 'KeyQ', 'KeyF', 'KeyR', 'KeyC', 'Space', 'ControlLeft', 'Escape', INVENTORY_LIST_KEY]) expect(inventoryKey(code, null)).toBeNull();
  });

  it('the keys cover the inventory sizes', () => {
    const { weapons, relics } = loadTuningData().dungeon.inventory;
    expect(Object.values(EQUIP_KEYS).filter((r) => r.kind === 'weapon')).toHaveLength(weapons);
    expect(Object.values(EQUIP_KEYS).filter((r) => r.kind === 'relic')).toHaveLength(relics);
  });

  it('the Local Controller sends equip and drop on one Tick each', () => {
    const local = new LocalController();
    local.keyDown('Digit5');
    expect(local.sample().equip).toEqual({ kind: 'relic', slot: 1 });
    expect(local.sample().equip).toBeUndefined();
    local.keyDown('KeyX');
    const intent = local.sample();
    expect(intent.drop).toEqual({ kind: 'relic', slot: 1 });
    expect(intent.equip).toBeUndefined();
    expect(local.sample().drop).toBeUndefined();
    local.keyDown('KeyX');
    expect(local.sample().drop).toBeUndefined();
    local.keyDown('Digit1');
    local.releaseAll();
    expect(local.sample().equip).toBeUndefined();
  });

  it('the Local Controller drops a carried Weapon: Shift and a number select it, X drops it, nothing is equipped', () => {
    const local = new LocalController();
    local.keyDown('Digit1', true);
    expect(local.sample().equip).toBeUndefined();
    local.keyDown('KeyX');
    const intent = local.sample();
    expect(intent.drop).toEqual({ kind: 'weapon', slot: 0 });
    expect(intent.equip).toBeUndefined();
  });

  it('a click on an item asks what the key for it would: equip selects the item, drop ends the selection', () => {
    const ref = { kind: 'relic', slot: 4 } as const;
    expect(inventoryClick(ref, 'equip')).toEqual(inventoryKey('Digit8', null));
    expect(inventoryClick(ref, 'drop')).toEqual(inventoryKey(DROP_KEY, ref));
  });

  it("the Local Controller sends a click's equip and drop on one Tick each, however many frames come between Ticks", () => {
    const local = new LocalController();
    local.inventoryClick({ kind: 'weapon', slot: 2 }, 'equip');
    expect(local.sample().equip).toEqual({ kind: 'weapon', slot: 2 });
    expect(local.sample().equip).toBeUndefined();
    local.inventoryClick({ kind: 'relic', slot: 3 }, 'drop');
    const intent = local.sample();
    expect(intent.drop).toEqual({ kind: 'relic', slot: 3 });
    expect(intent.equip).toBeUndefined();
    expect(local.sample().drop).toBeUndefined();
    // Two clicks inside one Tick (a double click on a slow frame): the Simulation gets one equip, the later.
    local.inventoryClick({ kind: 'relic', slot: 0 }, 'equip');
    local.inventoryClick({ kind: 'relic', slot: 1 }, 'equip');
    expect(local.sample().equip).toEqual({ kind: 'relic', slot: 1 });
    expect(local.sample().equip).toBeUndefined();
  });

  it("a Buy on the Upgrades tab asks `buy` for one Tick (Upgrade 0 too), and no key sends one", () => {
    const local = new LocalController();
    local.buyClick(0);
    expect(local.sample().buy).toBe(0);
    expect(local.sample().buy).toBeUndefined();
    local.buyClick(2);
    local.buyClick(3);
    expect(local.sample().buy).toBe(3);
    for (const code of [...Object.keys(EQUIP_KEYS), DROP_KEY, INVENTORY_LIST_KEY]) local.keyDown(code);
    expect(local.sample().buy).toBeUndefined();
  });

  it('the number keys reach the first six Relic slots only: slots 7 to 9 (Pack Slot) have no key, and the keys still work with them', () => {
    const relicSlots = Object.values(EQUIP_KEYS).filter((r) => r.kind === 'relic').map((r) => r.slot);
    expect(relicSlots).toEqual([0, 1, 2, 3, 4, 5]);
    expect(inventoryKey('Digit9', null)).toEqual({ equip: { kind: 'relic', slot: 5 }, selected: { kind: 'relic', slot: 5 } });
    expect(inventoryKey('Digit0', null)).toEqual({ equip: { kind: 'throwable', slot: 0 }, selected: { kind: 'throwable', slot: 0 } });
    // A ninth slot is reached by a click, and X then drops it.
    const local = new LocalController();
    local.inventoryClick({ kind: 'relic', slot: 8 }, 'equip');
    expect(local.sample().equip).toEqual({ kind: 'relic', slot: 8 });
    local.keyDown(DROP_KEY);
    expect(local.sample().drop).toEqual({ kind: 'relic', slot: 8 });
  });

  it("a click on a Consumable's Use asks a use for one Tick, and selects nothing (it leaves its slot)", () => {
    expect(inventoryClick({ kind: 'relic', slot: 4 }, 'use')).toEqual({ use: { kind: 'relic', slot: 4 }, selected: null });
    const local = new LocalController();
    local.inventoryClick({ kind: 'relic', slot: 4 }, 'use');
    const intent = local.sample();
    expect(intent.use).toEqual({ kind: 'relic', slot: 4 });
    expect(intent.equip).toBeUndefined();
    expect(local.sample().use).toBeUndefined();
    local.keyDown('KeyX');
    expect(local.sample().drop).toBeUndefined();
  });

  it('a click selects the item like its key does, so X drops the item last clicked', () => {
    const local = new LocalController();
    local.inventoryClick({ kind: 'relic', slot: 2 }, 'equip');
    local.sample();
    local.keyDown('KeyX');
    expect(local.sample().drop).toEqual({ kind: 'relic', slot: 2 });
  });
});
