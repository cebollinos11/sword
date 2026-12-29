import type { TuningData } from '../tuning';

/** `t` with an AI's Specials at a Player's full strength: for tests of what a Special does, by Fighters without a Rage meter. (The AI's own share: `special.test.ts`.) */
export const wholeSpecials = (t: TuningData): TuningData => ({ ...t, specials: { ...t.specials, aiDamage: 1, aiSeconds: 1 } });
