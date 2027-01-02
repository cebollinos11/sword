import { afterEach, expect, it } from 'vitest';
import { DELVER_LOOK, KIT_LIGHTS } from '../render/delverLook';
import { ALL_CONTROLS, changes, exported, KIT_CONTROLS, resetValues, setValue } from './lightValues';

afterEach(resetValues);

it('has a control for every value, each default within its range', () => {
  for (const [controls, values] of [[ALL_CONTROLS, DELVER_LOOK], ...Object.values(KIT_LIGHTS).map((k) => [KIT_CONTROLS, k] as const)] as const) {
    expect(controls.map((c) => c.key).sort()).toEqual(Object.keys(values).sort());
    for (const { key, range } of controls) {
      const v = (values as unknown as Record<string, number>)[key]!;
      if (range) expect(v >= range[0] && v <= range[1] && Math.abs(v / range[2] - Math.round(v / range[2])) < 1e-6, key).toBe(true);
    }
  }
});

it('exports only what was changed, and takes it all back', () => {
  expect(exported()).toContain('nothing changed');
  const was = KIT_LIGHTS.palace.flames;
  setValue('palace', 'flames', 0.3);
  setValue('castle', 'sky', 0x0000ff);
  expect(KIT_LIGHTS.palace.flames).toBe(0.3);
  expect(exported().split('\n').slice(1)).toEqual([expect.stringMatching(/^castle\.sky = #0000ff \(was #/), `palace.flames = 0.3 (was ${was})`]);
  resetValues();
  expect([changes(), KIT_LIGHTS.palace.flames]).toEqual([[], was]);
});
