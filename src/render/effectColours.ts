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

/** Earth lit from under it: a cast's `shock` (an Earthshaker). */
export const QUAKE_COLOUR = 0xffc889;
/** Cold steel: a cast's `shots` (a Fan of Knives). */
export const KNIFE_COLOUR = 0xcfeaff;

/** Red hot steel: a cast's `dash` (a Flèche), in the Weapon, along the line it will run and behind it. */
export const DASH_COLOUR = 0xff5236;

/** Hot rose: a wave (a Crescent Wave), in flight and in the Weapon it is switched on in. */
export const WAVE_COLOUR = 0xff4fc8;

/** Venom: a hold's tell (a Hook and Fling's), in the Weapon about to hook. */
export const HOOK_COLOUR = 0xc6ff2e;

/** Wind and pale gold: a Whirlwind. */
export const WHIRL_COLOUR = 0xffdf70;
/** Cold blue: a Primed Blade catching a blade, and wrenching it away. */
export const PRIMED_COLOUR = 0x5cb8ff;
/** Amber: a hold by the bare hands (a Suplex). */
export const SUPLEX_COLOUR = 0xffa63c;

/** The one colour that stands for an effect with these flags. */
export const effectColour = ({ invulnerable, unblockable, lifeSteal }: EffectFlags): number => (invulnerable ? WARD_COLOUR : unblockable ? FIRE_COLOUR : lifeSteal !== undefined ? DRAIN_COLOUR : QUICK_COLOUR);
