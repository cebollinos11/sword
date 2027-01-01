import { describe, expect, it } from 'vitest';
import { loadTuningData, parseConsumables, parseTuningData } from './index';

describe('Consumables Tuning Data (data/consumables.json)', () => {
  const tuning = loadTuningData();

  it('loads the repo file, and parsing its own output gives it back', () => {
    expect(tuning.consumables).toEqual([
      { name: 'Health Potion', icon: 'potion', effect: 'heal', hpPerGrade: 100 },
      { name: 'Map', icon: 'map', effect: 'revealFloor' },
      { name: 'Resurrection Stone', icon: 'stone', effect: 'reviveFallen' },
      { name: 'Embiggening Potion', icon: 'potion-giant', effect: 'transform', form: 'Giant', seconds: 20, secondsPerGrade: 5, lootWeight: 0.5 },
      { name: 'Shrinking Potion', icon: 'potion-tiny', effect: 'transform', form: 'Tiny', seconds: 20, secondsPerGrade: 5, lootWeight: 0.5 },
    ]);
    expect(parseConsumables(tuning.consumables, tuning.relics.map((r) => r.name), Object.keys(tuning.forms))).toEqual(tuning.consumables);
  });

  it('refuses an unknown effect, a missing name or icon, a duplicate, and a Relic\'s name', () => {
    const one = (patch: object) => [{ name: 'Elixir', icon: 'potion', effect: 'heal', hpPerGrade: 50, ...patch }];
    expect(() => parseConsumables(one({ effect: 'fly' }))).toThrow(/consumables\[0\]\.effect/);
    expect(() => parseConsumables(one({ effect: undefined }))).toThrow(/effect/);
    expect(() => parseConsumables(one({ name: '' }))).toThrow(/name/);
    expect(() => parseConsumables(one({ icon: undefined }))).toThrow(/icon/);
    expect(() => parseConsumables([...one({}), ...one({})])).toThrow(/duplicate Consumable "Elixir"/);
    expect(() => parseConsumables(one({ name: 'Whetstone' }), ['Whetstone'])).toThrow(/Relic's name/);
    expect(() => parseConsumables({})).toThrow(/consumables/);
  });

  it('needs a whole, positive hpPerGrade for a heal, and refuses one on any other effect', () => {
    const one = (patch: object) => [{ name: 'Elixir', icon: 'potion', effect: 'heal', hpPerGrade: 50, ...patch }];
    expect(() => parseConsumables(one({ hpPerGrade: undefined }))).toThrow(/consumables\[0\]\.hpPerGrade/);
    expect(() => parseConsumables(one({ hpPerGrade: 0 }))).toThrow(/consumables\[0\]\.hpPerGrade/);
    expect(() => parseConsumables(one({ hpPerGrade: 2.5 }))).toThrow(/consumables\[0\]\.hpPerGrade/);
    expect(() => parseConsumables(one({ effect: 'revealFloor' }))).toThrow(/hpPerGrade is only for a "heal" effect/);
  });

  it('needs a known Form and its time for a transform, and refuses them on any other effect', () => {
    const one = (patch: object) => [{ name: 'Elixir', icon: 'potion', effect: 'transform', form: 'Giant', seconds: 20, secondsPerGrade: 0, ...patch }];
    const parse = (patch: object) => () => parseConsumables(one(patch), [], ['Giant']);
    expect(parse({})).not.toThrow();
    expect(parse({ form: 'Mouse' })).toThrow(/consumables\[0\]\.form: unknown Form "Mouse"/);
    expect(parse({ seconds: 0 })).toThrow(/consumables\[0\]\.seconds/);
    expect(parse({ lootWeight: 0 })).toThrow(/consumables\[0\]\.lootWeight/);
    expect(parse({ effect: 'revealFloor' })).toThrow(/form is only for a "transform" effect/);
  });

  it('is optional in raw Tuning Data (none), and refuses one named like a Relic there', () => {
    // Loaded Tuning Data as raw input, as the Editor reparses it.
    const { consumables: _c, ...rest } = tuning;
    const raw = { ...rest, weapons: Object.values(tuning.weapons), motions: Object.values(tuning.motions), motionOverrides: {} };
    expect(parseTuningData(raw).consumables).toEqual([]);
    expect(() => parseTuningData({ ...raw, consumables: [{ name: tuning.relics[0]!.name, icon: 'map', effect: 'revealFloor' }] })).toThrow(/Relic's name/);
  });
});
