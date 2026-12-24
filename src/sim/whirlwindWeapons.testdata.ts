/** `tuning` with the Whirlwind for the Special of the Arming Sword, which its tests are written with, and of `others`: as they were before Specials of their own. */
import type { TuningData } from '../tuning';

export const swordWhirls = (tuning: TuningData, ...others: readonly string[]): TuningData => ({
  ...tuning,
  weapons: { ...tuning.weapons, ...Object.fromEntries(['Arming Sword', ...others].map((name) => [name, { ...tuning.weapons[name]!, special: 'Whirlwind' }])) },
});
