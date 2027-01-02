import { afterEach, expect, it } from 'vitest';
import { burstFlash, CombatFlash, type Flash } from './combatFlash';
import { combatFlashes } from './lightSettings';
import { TorchShade } from './torchShade';
import { eased } from './toneMap';

afterEach(() => combatFlashes.set(true));

const at = { x: 1, y: 1, z: 0 };
const eye = { x: 0, y: 2, z: -4 };
const flash = (power: number, more: Partial<Flash> = {}): Flash => ({ at, colour: 0xffffff, power, life: 0.2, ...more });

it('steel flashes, by its strength; a plain Hit or a Kick does not', () => {
  const of = (kind: Parameters<typeof burstFlash>[0]['kind'], strength = 1) => burstFlash({ kind, point: at, strength });
  expect([of('Hit'), of('Kick')]).toEqual([null, null]);
  expect(of('Block')!.power).toBeGreaterThan(of('Block', 0.3)!.power);
  expect(of('Chamber')!.power).toBeGreaterThan(of('Block')!.power);
});

it('a flash dies away with the Duel time; a brighter one takes over, a dimmer or a far one does not', () => {
  const f = new CombatFlash();
  f.enter(new TorchShade([]));
  f.flash(flash(10), eye);
  f.update(0);
  expect(f.light.intensity).toBe(10);
  f.flash(flash(5, { at: { x: 3, y: 1, z: 0 } }), eye);
  f.flash(flash(50, { at: { x: 90, y: 1, z: 0 } }), eye);
  expect(f.light.position.x).toBe(1);
  f.update(0.1);
  expect(f.light.intensity).toBeCloseTo(2.5);
  f.flash(flash(5, { at: { x: 3, y: 1, z: 0 } }), eye);
  expect([f.light.position.x, f.light.intensity]).toEqual([3, 5]);
  f.update(1);
  expect(f.light.intensity).toBe(0);
});

it('turned off, a flash under way goes dark and none starts', () => {
  const f = new CombatFlash();
  f.flash(flash(10), eye);
  combatFlashes.set(false);
  f.update(0.01);
  f.flash(flash(10), eye);
  expect(f.light.intensity).toBe(0);
});

it('tone mapping leaves the dark alone and never reaches past white', () => {
  for (const v of [0, 0.02, 0.3, 0.5]) expect(eased(v)).toBe(v);
  let last = 0.5;
  for (const v of [0.6, 1, 2, 5]) {
    expect(eased(v)).toBeGreaterThan(last);
    expect(eased(v)).toBeLessThan(Math.min(v, 1));
    last = eased(v);
  }
});
