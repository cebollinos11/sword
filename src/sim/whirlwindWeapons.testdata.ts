/** `tuning` with the Whirlwind for the Arming Sword's Special, as it was before the Primed Blade: the Whirlwind's tests are written with that sword. */
import type { TuningData } from '../tuning';

export const swordWhirls = (tuning: TuningData): TuningData => ({
  ...tuning,
  weapons: { ...tuning.weapons, 'Arming Sword': { ...tuning.weapons['Arming Sword']!, special: 'Whirlwind' } },
});
