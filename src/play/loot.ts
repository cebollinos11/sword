/**
 * Placeholder presentation of loot (docs/plans/dungeon.md, Stage 2; Stage 3 brings the art): the text the inventory screen shows for a
 * Relic or a Consumable. Everything here is pure and render only.
 */
import type { ConsumableEffect, RelicEffect, RelicEffects, RelicSight } from '../tuning';
import type { Item } from '../sim';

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
  // Any Throwable's, not only the Throwing Daggers' (docs/plans/throwables.md, Decisions).
  daggerDamage: (n) => `${signed(n)} Throwable damage`,
  kickDamage: (n) => `${signed(n)} kick damage`,
  kickPush: (n) => `${signed(n)} kick push`,
  walkSpeed: (n) => `${signed(n)} walk speed`,
  windUp: (n) => `${signed(n)} wind-up time`,
  maxHp: (n) => `+${Math.round(n * 100)}% max HP`,
  daggers: (n) => `+${n} Throwable${n === 1 ? '' : 's'}`,
  healOnKill: (n) => `heal ${n} HP on a kill`,
  healOnClear: (n) => `heal ${Math.round(n * 100)}% max HP on clearing a Hall`,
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

/** What each Consumable effect does, in words. */
const CONSUMABLE_WORDS: Readonly<Record<ConsumableEffect, string>> = {
  healFull: 'heal to full HP',
  revealFloor: 'reveal the whole Floor on the map',
  reviveFallen: 'bring back every fallen ally',
};

/** A Consumable's effect in words, with "once" so it reads apart from a Relic's. */
export const consumableWords = (effect: ConsumableEffect): string => `Use once: ${CONSUMABLE_WORDS[effect]}`;

/** The word an enchanted Weapon's name takes, by how many enchantments it holds (docs/plans/delver.md, "Enchanting Weapons"): 1, 2, then 3 or more. */
export const ENCHANT_WORDS: readonly string[] = ['Enchanted', 'Runed', 'Mythic'];

/** `name` as it reads holding `count` enchantments: itself for none, else its word first ("Runed Longsword"). */
export const enchantedName = (name: string, count: number): string => (count <= 0 ? name : `${ENCHANT_WORDS[Math.min(count, ENCHANT_WORDS.length) - 1]} ${name}`);

/** An Item's name as a Player reads it: an enchanted Weapon's with its word (`enchantedName`). */
export const itemName = (item: Pick<Item, 'name' | 'enchants'>): string => enchantedName(item.name, item.enchants?.length ?? 0);
