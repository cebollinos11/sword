/**
 * The inventory screen's character sheet: the Fighter's numbers under what it holds (its damage, max HP, what it takes, its Throwable, and every other
 * Mod its items change), each with how it was reached, source by source (a Relic, the wielded Weapon, an enchantment, a Rarity, an Upgrade), shown on
 * hover. The sources are listed in `inventoryMods`'s fold order; the totals are the Fighter's own `mods` and max HP, so the sheet never disagrees with
 * the Simulation. Pure and render only (ADR 0001).
 */
import { enchantsOf, equippedRelics, modsOf, upgradeEffects, upgradeRank, type FighterState, type Inventory, type Item } from '../sim';
import { scaleEffects } from '../sim/mods';
import { RELIC_GOOD_LOW, RELIC_MULTIPLIERS, THROWING_DAGGERS, throwableTuning, weaponByName, type Rarity, type RelicEffect, type RelicEffects, type TuningData } from '../tuning';
import { enchantedName, relicWords } from './loot';
import { daggerCapacity } from './runBuilds';

/** What the sheet reads of Tuning Data. */
export type SheetTuning = Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades' | 'dagger' | 'throwables' | 'fighter' | 'kick'>;

/** One thing that changes the Fighter's Mods: its name as the sheet says it, and its effects as they fold (scaled by its Rarity). */
export interface ModSource {
  readonly label: string;
  readonly effects: RelicEffects;
}

/** One number of the sheet: its name, its value, and the lines of its hover tooltip (how it was reached). */
export interface StatView {
  /** Stable id, for the screen's hover. */
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly lines: readonly string[];
}

const labelOf = (name: string, rarity: Rarity): string => (rarity === 'Common' ? name : `${name} · ${rarity}`);
const isMultiplier = (key: RelicEffect): boolean => (RELIC_MULTIPLIERS as readonly string[]).includes(key);
/** A number for the sheet: at most one decimal. */
const num = (n: number): string => String(Number(n.toFixed(1)));
/** A factor as `×1.1` (at most two decimals). */
const factor = (n: number): string => `×${Number(n.toFixed(2))}`;
/** A factor's change as a signed percent: `+21%`, `-10%`. */
const percent = (f: number): string => `${f >= 1 ? '+' : '-'}${Math.round(Math.abs(f - 1) * 100)}%`;

/**
 * Every source of `inv`'s Mods, in `inventoryMods`'s order: the equipped Relics in slot order, the wielded Weapon's own effects, its enchantments, its
 * Rarity damage, the Throwable's Rarity damage, then each Upgrade bought (one source per Upgrade, so the sheet names it). A source that changes nothing is left out.
 */
export function modSources(tuning: Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades'>, inv: Inventory): ModSource[] {
  const { multipliers, weaponDamage } = tuning.dungeon.loot.rarity;
  const relic = (item: Item): RelicEffects => scaleEffects(tuning.relics.find((r) => r.name === item.name)?.effects ?? {}, multipliers[item.rarity]);
  const weapon = inv.weapons[inv.weapon]!;
  const weaponName = enchantedName(weapon.name, enchantsOf(weapon).length);
  const sources: ModSource[] = [
    ...equippedRelics(inv).map((item) => ({ label: labelOf(item.name, item.rarity), effects: relic(item) })),
    { label: weaponName, effects: scaleEffects(weaponByName(tuning, weapon.name).loot?.effects ?? {}, multipliers[weapon.rarity]) },
    ...enchantsOf(weapon).map((e) => ({ label: `✦ ${labelOf(e.name, e.rarity)} (enchantment)`, effects: relic(e) })),
    { label: `${weapon.rarity} ${weaponName}`, effects: weaponDamage[weapon.rarity] === 1 ? {} : { damage: weaponDamage[weapon.rarity] } },
    ...(inv.throwable && weaponDamage[inv.throwable.rarity] !== 1 ? [{ label: `${inv.throwable.rarity} ${inv.throwable.name}`, effects: { daggerDamage: weaponDamage[inv.throwable.rarity] } }] : []),
    ...tuning.upgrades.upgrades.flatMap((u, k) => {
      const rank = upgradeRank(inv, k);
      if (!u.effect || rank === 0) return [];
      const only = Array.from({ length: k + 1 }, (_, n) => (n === k ? rank : 0));
      return [{ label: `${u.name} ${rank}/${u.costs.length} (Upgrade)`, effects: upgradeEffects(tuning, { upgrades: only }) }];
    }),
  ];
  return sources.filter((s) => Object.keys(s.effects).length > 0);
}

/** The tooltip lines of every source that changes `key`, one each: `Whetstone · Rare: +15% damage`. */
function sourceLines(sources: readonly ModSource[], key: RelicEffect): string[] {
  return sources.flatMap((s) => (s.effects[key] === undefined ? [] : [`${s.label}: ${relicWords({ [key]: s.effects[key] })}`]));
}

/** Whether `key`'s value changes nothing (a multiplier at 1, an addition at 0). */
const unchanged = (key: RelicEffect, v: number): boolean => (isMultiplier(key) ? v === 1 : v === 0);

/** The optional rows: shown only while something changes them. Each reads its Mod and says it in the sheet's words. */
const EXTRA: readonly { readonly key: RelicEffect; readonly label: string; readonly value: (v: number) => string }[] = [
  { key: 'damageTaken', label: 'Damage taken', value: factor },
  { key: 'heavyDamage', label: 'Heavy blow damage', value: percent },
  { key: 'blockImpactTaken', label: 'Block impact taken', value: factor },
  { key: 'knockdownTaken', label: 'Knockdown resist', value: (v) => `${Math.round(Math.min(1, Math.max(0, 1 - v)) * 100)}%` },
  { key: 'poise', label: 'Poise', value: (v) => `${v} hit${v === 1 ? '' : 's'}` },
  { key: 'kickPush', label: 'Kick push', value: percent },
  { key: 'walkSpeed', label: 'Walk speed', value: percent },
  { key: 'windUp', label: 'Wind-up time', value: percent },
  { key: 'healOnKill', label: 'Heal on kill', value: (v) => `${num(v)} HP` },
  { key: 'healOnClear', label: 'Heal on clear', value: (v) => `${Math.round(v * 100)}%` },
];

/** The closing line of a multiplier's tooltip: how its sources combine, when more than one does. */
function combined(key: RelicEffect, count: number, total: number): string[] {
  if (count < 2) return [];
  return [isMultiplier(key) ? `Multiplied together: ${factor(total)}` : `Added together: ${relicWords({ [key]: total })}`];
}

/**
 * The character sheet of `fighter` (the local Player's, in a Run), or an empty list when it holds no inventory. Always the numbers that are
 * values of their own: Damage, Max HP, the Throwable's damage and count, Kick damage; then each modifier (Damage taken, Kick damage...) only while something it holds
 * changes it, so no row reads "×1". Each row's tooltip names its base and every source, in fold order.
 */
export function characterSheet(fighter: FighterState | undefined, tuning: SheetTuning): StatView[] {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return [];
  const mods = modsOf(fighter);
  const sources = modSources(tuning, inv);
  const count = (key: RelicEffect) => sources.filter((s) => s.effects[key] !== undefined).length;
  const none = (key: RelicEffect) => (count(key) === 0 ? ['Nothing you hold changes this'] : []);

  const weapon = inv.weapons[inv.weapon]!;
  const weaponName = enchantedName(weapon.name, enchantsOf(weapon).length);
  const base = weaponByName(tuning, weapon.name).damage;
  const damage: StatView = {
    key: 'damage',
    label: 'Damage',
    value: num(base * mods.damage),
    lines: [
      `${weaponName}: ${num(base)} base`,
      ...sourceLines(sources, 'damage'),
      ...combined('damage', count('damage'), mods.damage),
      `${num(base)} ${factor(mods.damage)} = ${num(base * mods.damage)} a Hit`,
      'Then scaled by blade speed and where it lands',
    ],
  };

  const hpShare = mods.maxHp;
  const baseHp = fighter.maxHp / (1 + hpShare);
  const maxHp: StatView = {
    key: 'maxHp',
    label: 'Max HP',
    value: String(Math.round(fighter.maxHp)),
    lines: [`Base: ${num(baseHp)}`, ...sourceLines(sources, 'maxHp'), ...(hpShare === 0 ? none('maxHp') : [`${num(baseHp)} × ${num(1 + hpShare)} = ${num(fighter.maxHp)}`])],
  };

  const carried = inv.throwable?.name ?? THROWING_DAGGERS;
  const t = throwableTuning(tuning, carried);
  const throwName = inv.throwable ? labelOf(inv.throwable.name, inv.throwable.rarity) : THROWING_DAGGERS;
  const throwDamage: StatView = {
    key: 'daggerDamage',
    label: `${carried} damage`,
    value: num(t.damage * mods.daggerDamage),
    lines: [
      `${throwName}: ${num(t.damage)} base`,
      ...sourceLines(sources, 'daggerDamage'),
      ...combined('daggerDamage', count('daggerDamage'), mods.daggerDamage),
      `${num(t.damage)} ${factor(mods.daggerDamage)} = ${num(t.damage * mods.daggerDamage)} a Hit`,
      'Then scaled by where it lands',
    ],
  };

  const capacity = daggerCapacity(tuning, fighter);
  const throwCount: StatView = {
    key: 'daggers',
    label: carried === THROWING_DAGGERS ? 'Daggers' : carried,
    value: `${fighter.daggers} / ${capacity}`,
    lines: [`${throwName}: carry ${t.count}`, ...sourceLines(sources, 'daggers'), `Holding ${fighter.daggers} of ${capacity}`],
  };

  const { knockdownDamage, shoveDamage } = tuning.kick;
  const kick: StatView = {
    key: 'kickDamage',
    label: 'Kick damage',
    value: num(knockdownDamage * mods.kickDamage),
    lines: [
      `Kick: ${num(knockdownDamage)} base on a knockdown, ${num(shoveDamage)} on a shove`,
      ...sourceLines(sources, 'kickDamage'),
      ...combined('kickDamage', count('kickDamage'), mods.kickDamage),
      ...(mods.kickDamage === 1 ? none('kickDamage') : [`${factor(mods.kickDamage)}: ${num(knockdownDamage * mods.kickDamage)} on a knockdown, ${num(shoveDamage * mods.kickDamage)} on a shove`]),
    ],
  };

  const extras = EXTRA.flatMap(({ key, label, value }): StatView[] => {
    const v = mods[key] ?? (isMultiplier(key) ? 1 : 0);
    if (unchanged(key, v) && count(key) === 0) return [];
    const lowGood = (RELIC_GOOD_LOW as readonly string[]).includes(key);
    const note = isMultiplier(key) && key !== 'knockdownTaken' ? [`${lowGood ? 'Lower' : 'Higher'} is better`] : [];
    return [{ key, label, value: value(v), lines: [...sourceLines(sources, key), ...combined(key, count(key), v), ...note] }];
  });

  return [damage, maxHp, throwDamage, throwCount, kick, ...extras];
}

/** A cheap string that differs whenever the sheet drawn does (its names, values and tooltips), for redrawing only on change. */
export const characterSheetKey = (sheet: readonly StatView[]): string => sheet.map((n) => `${n.label}=${n.value}=${n.lines.join('/')}`).join('|');
