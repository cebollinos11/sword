/** The colour each effect is drawn in, in the world (`effectView.ts`) and on the Rage bar: none is a Primed Blade's blue or an enchantment's violet. */
import type { EffectFlags } from '../tuning';

/** Mint: `swingSpeed` (a Flurry). */
export const QUICK_COLOUR = 0x8dffcb;
/** Blood red: `lifeSteal` (Life Link). */
export const DRAIN_COLOUR = 0xff1a35;
/** Gold: `invulnerable` (Aegis). */
export const WARD_COLOUR = 0xffc23a;
/** Fire: `unblockable` (Hellfire). */
export const FIRE_COLOUR = 0xff7a18;

/** The one colour that stands for an effect with these flags. */
export const effectColour = ({ invulnerable, unblockable, lifeSteal }: EffectFlags): number => (invulnerable ? WARD_COLOUR : unblockable ? FIRE_COLOUR : lifeSteal !== undefined ? DRAIN_COLOUR : QUICK_COLOUR);
