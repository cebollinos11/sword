import { describe, expect, it } from 'vitest';
import { gradeOneItem, type Pickup } from '../sim';
import { crateStacked } from './mapProps';
import { AIM_RANGE, CRATE_HEIGHT, crateTop, STACK_HEIGHT, LABEL_HEIGHT, LABEL_RANGE, pickupLabels, pickupView, pickupViews, type PickupEye } from './pickupView';

const pickup = (id: number, x: number, over: Partial<Pickup> = {}): Pickup => ({ id, owner: 0, kind: 'relic', item: gradeOneItem('Whetstone'), at: { x, y: 0, z: 0 }, taken: false, ...over });

/** An eye 3 m behind the Fighter at `x`, looking along +z at the Treasure's row (a pickup per metre along x). */
const eye = (x: number, over: Partial<PickupEye> = {}): PickupEye => ({ at: { x, y: 1.7, z: -3 }, dir: { x: 0, y: -0.2, z: 1 }, near: { x, y: 0, z: 0 }, ...over });

describe('how a pickup is drawn', () => {
  it('a Weapon is drawn as that Weapon, a Relic as its icon', () => {
    expect(pickupView(pickup(0, 0, { kind: 'weapon', item: gradeOneItem('Arming Sword') }), 0, eye(0)).form).toEqual({ kind: 'weapon', weapon: 'Arming Sword' });
    expect(pickupView(pickup(1, 0, { kind: 'relic', item: gradeOneItem('Iron Plate') }), 0, eye(0)).form).toEqual({ kind: 'relic', relic: 'Iron Plate' });
  });

  it('is shown to its owner and for a shared one, never once taken', () => {
    expect(pickupView(pickup(0, 0), 0, eye(0)).shown).toBe(true);
    expect(pickupView(pickup(0, 0), 1, eye(0)).shown).toBe(false);
    expect(pickupView(pickup(0, 0, { owner: null }), 1, eye(0)).shown).toBe(true);
    expect(pickupView(pickup(0, 0, { taken: true }), 0, eye(0)).shown).toBe(false);
  });

  it('stands on a pedestal when it is one of a Treasure Hall’s', () => {
    expect(pickupView(pickup(0, 0), 0, eye(0)).pedestal).toBe(false);
    expect(pickupView(pickup(0, 0, { group: 0 }), 0, eye(0)).pedestal).toBe(true);
  });

  it('shows its label when near, not when far, and never when hidden', () => {
    expect(pickupView(pickup(0, 0), 0, eye(0)).label).toBe(true);
    expect(pickupView(pickup(0, LABEL_RANGE + 1), 0, eye(0, { dir: { x: 0, y: 0, z: -1 } })).label).toBe(false);
    expect(pickupView(pickup(0, 0, { taken: true }), 0, eye(0)).label).toBe(false);
  });
});

describe('the Treasure labels', () => {
  const treasure = [0, 1, 2].map((i) => pickup(i, (i - 1) * 1.12, { group: 0 }));
  const labelled = (views: ReturnType<typeof pickupViews>) => views.filter((v) => v.label).map((v) => v.id);
  /** Looking from 3 m behind the middle pedestal at the one at `x`. */
  const towards = (x: number): PickupEye => {
    const d = { x, y: 0.6 - 1.7, z: 3 };
    const len = Math.hypot(d.x, d.y, d.z);
    return eye(0, { dir: { x: d.x / len, y: d.y / len, z: d.z / len } });
  };

  it('show for exactly one pedestal at a time: the nearest one', () => {
    expect(labelled(pickupViews(treasure, 0, eye(-1.1)))).toEqual([0]);
    expect(labelled(pickupViews(treasure, 0, eye(0.1)))).toEqual([1]);
    expect(labelled(pickupViews(treasure, 0, eye(1.0)))).toEqual([2]);
  });

  it('follow the one the camera points at, when it is in range', () => {
    expect(labelled(pickupViews(treasure, 0, towards(1.12)))).toEqual([2]);
    expect(labelled(pickupViews(treasure, 0, towards(-1.12)))).toEqual([0]);
  });

  it('are none when every pickup is far and none is aimed at', () => {
    const away = eye(0, { near: { x: 0, y: 0, z: AIM_RANGE + 20 }, dir: { x: 0, y: 0, z: -1 } });
    expect(labelled(pickupViews(treasure, 0, away))).toEqual([]);
  });

  it('skip pickups the viewer does not see', () => {
    const mixed = [pickup(0, 0, { owner: 1 }), pickup(1, 0.5, { owner: 0 })];
    expect(labelled(pickupViews(mixed, 0, eye(0)))).toEqual([1]);
  });
});

describe('the labels the HUD draws', () => {
  it('are the labelled views’ item names, a little over their ground, so the HUD and the 3D marks never disagree', () => {
    const items = [pickup(0, 0, { item: gradeOneItem('Iron Plate') }), pickup(1, 1.12, { kind: 'weapon', item: gradeOneItem('Arming Sword') }), pickup(2, 2.24, { owner: 1 })];
    const views = pickupViews(items, 0, eye(1.12, { dir: { x: 0, y: -0.2, z: 1 } }));
    const labels = pickupLabels(views);
    expect(labels.map((l) => l.id)).toEqual(views.filter((v) => v.label).map((v) => v.id));
    expect(labels).toHaveLength(1);
    expect(labels[0]).toEqual({ id: 1, at: { x: 1.12, y: LABEL_HEIGHT, z: 0 }, text: 'Arming Sword', kind: 'weapon', grade: 1 });
  });

  it('carry the HP left of a part-drunk potion', () => {
    const label = pickupLabels([pickupView(pickup(0, 0, { kind: 'consumable', item: { name: 'Health Potion', grade: 1, hp: 5 } }), 0, eye(0))])[0]!;
    expect(label).toMatchObject({ text: 'Health Potion', hp: 5 });
  });

  it('are none for a view that is hidden or unlabelled', () => {
    expect(pickupLabels([{ ...pickupView(pickup(0, 0), 0, eye(0)), shown: false }])).toEqual([]);
    expect(pickupLabels([{ ...pickupView(pickup(0, 0), 0, eye(0)), label: false }])).toEqual([]);
    expect(pickupLabels([])).toEqual([]);
  });
});

describe('each peer draws its own Player’s pickups', () => {
  // A Treasure Hall's three pedestals per Player (owner = its Fighter), plus a shared drop.
  const hall = [0, 1].flatMap((owner) => [0, 1, 2].map((i) => pickup(owner * 3 + i, (i - 1) * 1.12, { group: 0, owner })));
  const shared = pickup(9, 0, { owner: null, kind: 'weapon', item: gradeOneItem('Spear') });
  const ids = (views: ReturnType<typeof pickupViews>, key: 'shown' | 'label') => views.filter((v) => v[key]).map((v) => v.id);

  it('shows Fighter 1 its own three and the shared one, never Fighter 0’s', () => {
    expect(ids(pickupViews([...hall, shared], 1, eye(0)), 'shown')).toEqual([3, 4, 5, 9]);
    expect(ids(pickupViews([...hall, shared], 0, eye(0)), 'shown')).toEqual([0, 1, 2, 9]);
  });

  it('labels only the viewer’s own, and reads "taken" per owner', () => {
    const taken = hall.map((p) => (p.id === 4 ? { ...p, taken: true } : p));
    const one = ids(pickupViews(taken, 1, eye(0)), 'label');
    expect(one.length).toBeGreaterThan(0);
    expect(one.every((id) => id >= 3 && id !== 4)).toBe(true);
    // Fighter 0's copy of the same pedestal is still there for Fighter 0.
    expect(ids(pickupViews(taken, 0, eye(0)), 'shown')).toEqual([0, 1, 2]);
  });
});

describe('a Delver Floor’s pedestal on its crate', () => {
  it('is a crate view only for a pedestal pickup of a Delver Run, never a drop or a Hall-graph pedestal', () => {
    expect(pickupView(pickup(0, 0, { group: 0 }), 0, eye(0), true).crate).toBe(true);
    expect(pickupView(pickup(0, 0, { group: 0 }), 0, eye(0)).crate).toBeUndefined();
    expect(pickupView(pickup(0, 0), 0, eye(0), true).crate).toBeUndefined();
    expect(pickupViews([pickup(0, 0, { group: 0 }), pickup(1, 1.12)], 0, eye(0), true).map((v) => v.crate)).toEqual([true, undefined]);
  });

  it('floats its label over the crate’s top', () => {
    const views = pickupViews([pickup(0, 0, { group: 0 })], 0, eye(0), true);
    expect(pickupLabels(views)[0]!.at.y).toBe(CRATE_HEIGHT + LABEL_HEIGHT);
  });
});

describe('a pedestal on a stacked crate', () => {
  it('stands on the top of its own crate stack: 1.2 m, or 1.2 + 0.8 m when the prop is stacked (`crateStacked`)', () => {
    const ids = Array.from({ length: 40 }, (_, n) => `pedestal${n}`);
    const stacked = ids.filter(crateStacked);
    expect(stacked.length).toBeGreaterThan(0);
    expect(stacked.length).toBeLessThan(ids.length);
    expect(crateTop(false)).toBe(CRATE_HEIGHT);
    expect(crateTop(true)).toBe(CRATE_HEIGHT + STACK_HEIGHT);
    const [view] = pickupViews([pickup(0, 0, { group: 0 })], 0, eye(0), () => crateTop(true));
    expect(view!.crateTop).toBe(2);
    expect(pickupLabels([view!])[0]!.at.y).toBe(2 + LABEL_HEIGHT);
  });
});

describe('a pickup\'s Grade', () => {
  const rarePickup = (grade: 1 | 2 | 3) => pickup(0, 0, { item: { name: 'Whetstone', grade } });

  it('glows as its Grade unless it is Grade 1', () => {
    expect(pickupView(rarePickup(1), 0, eye(0)).glow).toBeNull();
    expect(pickupView(rarePickup(2), 0, eye(0)).glow).toBe(2);
    expect(pickupView(rarePickup(3), 0, eye(0)).glow).toBe(3);
  });

  it('its label carries the Grade', () => {
    for (const r of [1, 2, 3] as const) expect(pickupLabels([pickupView(rarePickup(r), 0, eye(0))])[0]!.grade).toBe(r);
  });
});
