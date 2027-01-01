/**
 * Placeholder presentation of loot (docs/plans/dungeon.md, Stage 2; Stage 3 brings the art): the text the inventory screen shows for a
 * Relic or a Consumable. Everything here is pure and render only.
 */
import type { ConsumableEffect, FormTuning, RelicEffect, RelicEffects, RelicSight, WeaponTuning } from '../tuning';
import type { Item } from '../sim';
import { gradedName } from '../render/gradeColours';

const percent = (factor: number): string => `${Math.round(Math.abs(factor - 1) * 100)}%`;
const signed = (factor: number): string => `${factor >= 1 ? '+' : '-'}${percent(factor)}`;

/** How each effect reads, from its number. */
const WORDS: Readonly<Record<RelicEffect, (n: number) => string>> = {
  damage: (n) => `${signed(n)} damage`,
  heavyDamage: (n) => `${signed(n)} heavy blow damage`,
  damageTaken: (n) => `${signed(n)} damage taken`,
  blockImpactTaken: (n) => `${signed(n)} block impact taken`,
  // A chance (`knockdownTaken`: how likely a blow that would knock its holder down does), read as the chance to keep its feet.
  knockdownTaken: (n) => (n <= 0 ? 'never knocked down' : `${Math.round((1 - n) * 100)}% chance to resist a knockdown`),
  // Any Throwable's, not only the Throwing Knives' (docs/plans/throwables.md, Decisions).
  daggerDamage: (n) => `${signed(n)} Throwable damage`,
  kickDamage: (n) => `${signed(n)} kick damage`,
  kickPush: (n) => `${signed(n)} kick push`,
  walkSpeed: (n) => `${signed(n)} walk speed`,
  windUp: (n) => `${signed(n)} wind-up time`,
  rageGain: (n) => `${signed(n)} Rage gained`,
  specialPower: (n) => `${signed(n)} Special damage and duration`,
  maxHp: (n) => `+${Math.round(n * 100)}% max HP`,
  daggers: (n) => `+${n} Throwable${n === 1 ? '' : 's'}`,
  healOnKill: (n) => `heal ${n} HP on a kill`,
  poise: (n) => `soak ${n} hit${n === 1 ? '' : 's'} without staggering`,
};

/** A Relic's effects in words, in the order of the vocabulary, joined by commas. */
export function relicWords(effects: RelicEffects): string {
  return (Object.keys(WORDS) as RelicEffect[])
    .filter((k) => effects[k] !== undefined)
    .map((k) => WORDS[k](effects[k]!))
    .join(', ');
}

/** What each sight lets its wearer see, in words. */
const SIGHT_WORDS: Readonly<Record<RelicSight, string>> = {
  viewCones: "see enemies' view cones",
};

/** A Relic's sights in words, joined by commas. */
export const sightWords = (sees: readonly RelicSight[] = []): string => sees.map((s) => SIGHT_WORDS[s]).join(', ');

/** What a Weapon's Special does, in words, by its name in the Tuning Data. */
const SPECIAL_WORDS: Readonly<Record<string, string>> = {
  Whirlwind: 'held for a second and let go, spin round and round, knocking down whoever your Weapon meets',
  'Primed Blade': 'switched on, your blade parries the next blade from in front by itself and Disarms its wielder, or Disarms whoever Blocks you',
  'Crescent Wave': 'held for a second and let go, a right swing sends a wave of light flying where you aim, high, or low if you crouch, through everyone it meets; only a shield Blocks it',
  Flurry: 'for a while your swings are far faster, one straight after another while you hold attack',
  'Life Link': 'for a while what your blade takes heals you',
  Aegis: 'for a while no blow or fall can harm you; a Kick still pushes you',
  Hellfire: 'for a while no Block stops you and you swing at full Spin-up',
  Earthshaker: 'slam the ground: every enemy standing within 4 m is knocked down, Blocking or not',
  Fleche: 'dash 5 m straight ahead through everyone in the way, Blocking or not, and end up behind them',
  'Hook and Fling': 'hook an enemy, Blocking or not, and heave them over your head to crash down behind you',
  Suplex: 'grab an enemy, Blocking, jumping or not (but not one who ducks), carry them for up to 3 seconds and throw them',
  Hurl: 'snatch up an enemy in your left hand, Blocking or not (but not one who ducks), your Weapon still in the other, and hurl them across the room',
  Stomp: 'step in and stamp on an enemy, standing or lying, Blocking or not: whoever is under your foot or close round it is knocked down; a jump clears it',
  'Royal Flush': 'fling three hands of five razor-edged playing cards, one after another; whoever they cut is Slowed',
};

/** What Special `name` does, in words (one without words: its name alone); empty for none. */
export const specialWords = (name: string | undefined): string => (name === undefined ? '' : (SPECIAL_WORDS[name] ?? ''));
const specialLine = (name: string | undefined): string => [name, specialWords(name)].filter(Boolean).join(': ');

/** A Weapon's special move in words, shown when it is hovered: its Special (`special`), then the Quarterstaff's leg sweep (`heavyBlow.legSweep`). Empty when it has none. */
export const weaponTrait = (weapon: Pick<WeaponTuning, 'heavyBlow' | 'special'>): string =>
  [specialLine(weapon.special), weapon.heavyBlow.legSweep && weapon.heavyBlow.speed > 0 ? 'Leg sweep: a left or right swing to the legs knocks down' : ''].filter(Boolean).join(' · ');

/** What each Consumable effect does, in words. */
const CONSUMABLE_WORDS: Readonly<Record<Exclude<ConsumableEffect, 'heal' | 'transform'>, string>> = {
  revealFloor: 'reveal the whole Floor on the map',
  reviveFallen: 'bring back every fallen ally',
};

/**
 * A Consumable's effect in words, so it reads apart from a Relic's: a heal drinks up to `capacity` HP (its Grade's, docs/plans/potion-tiers.md),
 * the rest "Use once".
 */
export const consumableWords = (effect: Exclude<ConsumableEffect, 'transform'>, capacity = 0): string =>
  effect === 'heal' ? `Drink: heals up to ${capacity} HP` : `Use once: ${CONSUMABLE_WORDS[effect]}`;

/** What a `transform` Consumable does, in words: its Form (docs/plans/forms.md) for `seconds`. */
export const formWords = ({ scale, effects, special, evades }: FormTuning, seconds: number): string =>
  [`Drink: ${scale}× your size for ${seconds} s`, relicWords(effects), special && `your Special is the ${special}`, !evades && 'no rolls, Cartwheels or Backflips'].filter(Boolean).join(', ');

/** An enchanted Weapon's sockets in words (docs/plans/item-grades.md, "Weapon Relic sockets"): `count` used of `cap` ("3/7 Relics", "1/1 Relic"). */
export const relicCount = (count: number, cap: number): string => `${count}/${cap} Relic${cap === 1 ? '' : 's'}`;

/** An Item's name as a Player reads it: its name and its Grade as "+N" (`gradedName`: "Longsword +7", plain at Grade 1). */
export const itemName = (item: Pick<Item, 'name' | 'grade'>): string => gradedName(item.name, item.grade);
