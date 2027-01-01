/**
 * The inventory screen's character sheet: the Fighter's numbers under what it holds (its damage, max HP, what it takes, its Throwable, and every other
 * Mod its items change), each with how it was reached, source by source (a Relic, the wielded Weapon, an enchantment, a Grade, an Upgrade), shown on
 * hover. The sources are listed in `inventoryMods`'s fold order; the totals are the Fighter's own `mods` and max HP, so the sheet never disagrees with
 * the Simulation. Pure and render only (ADR 0001).
 */
import { enchantsOf, equippedRelics, modsOf, upgradeEffects, upgradeRank, wieldedItem, type FighterState, type Inventory, type Item } from '../sim';
import { scaleEffects } from '../sim/mods';
import { damageMultiplier, effectMultiplier, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, THROWING_KNIVES, throwableTuning, weaponByName, type Grade, type RelicEffect, type RelicEffects, type TuningData } from '../tuning';
import { gradedName } from '../render/gradeColours';
import { relicWords } from './loot';
import { daggerCapacity } from './runBuilds';

/** What the sheet reads of Tuning Data. */
export type SheetTuning = Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades' | 'dagger' | 'throwables' | 'giant' | 'fighter' | 'kick' | 'punch'>;

/** One thing that changes the Fighter's Mods: its name as the sheet says it, and its effects as they fold (scaled by its Grade). */
export interface ModSource {
  readonly label: string;
  readonly effects: RelicEffects;
  /** The held item it belongs to, when it is a part of the wielded Weapon or the Throwable: under that item's base line it reads as a sub-line. */
  readonly of?: 'weapon' | 'throwable';
  /** Which part of the item it is, when not the item's own effects: `"Grade +7"` for its Grade damage. */
  readonly part?: string;
}

/** One number of the sheet: its name, its value, and the lines of its hover tooltip (how it was reached). */
export interface StatView {
  /** Stable id, for the screen's hover. */
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly lines: readonly string[];
}

/** An item's name and Grade, "Whetstone +2" (plain at Grade 1). */
const labelOf = (name: string, grade: Grade): string => gradedName(name, grade);
/** The name of an item's Grade damage part: `"Grade +7"`. */
const gradePart = (grade: Grade): string => gradedName('Grade', grade);
const isMultiplier = (key: RelicEffect): boolean => (RELIC_MULTIPLIERS as readonly string[]).includes(key);
/** A number for the sheet: at most one decimal. */
const num = (n: number): string => String(Number(n.toFixed(1)));
/** A factor as `×1.1` (at most two decimals). */
const factor = (n: number): string => `×${Number(n.toFixed(2))}`;
/** A factor's change as a signed percent: `+21%`, `-10%`. */
const percent = (f: number): string => `${f >= 1 ? '+' : '-'}${Math.round(Math.abs(f - 1) * 100)}%`;

/**
 * Every source of `inv`'s Mods, in `inventoryMods`'s order: a Companion's by birth, the equipped Relics in slot order, the wielded Weapon's own effects, its enchantments, its
 * Grade damage, the Throwable's Grade damage and extra ammo, then each Upgrade bought (one source per Upgrade, so the sheet names it). A source that changes nothing is left out.
 * The Weapon's own effects and its Grade damage carry one label, the Weapon's name and Grade ("Longsword +7"), so the sheet shows them as one item.
 * None for a plain inventory (ADR 0042).
 */
export function modSources(tuning: Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades'>, inv: Inventory): ModSource[] {
  if (inv.plain) return [];
  const { grade } = tuning.dungeon.loot;
  const relic = (item: Item): RelicEffects => scaleEffects(tuning.relics.find((r) => r.name === item.name)?.effects ?? {}, effectMultiplier(grade, item.grade));
  const damage = (item: Item): number => damageMultiplier(grade, item.grade);
  const weapon = wieldedItem(inv);
  const weaponLabel = weapon ? labelOf(weapon.name, weapon.grade) : '';
  const throwable = inv.throwable;
  const sources: ModSource[] = [
    // A Companion's own (docs/plans/ally-inventory.md): only what it changes.
    ...(inv.born ? [{ label: 'Its own nature', effects: Object.fromEntries(Object.entries(inv.born.mods).filter(([key, v]) => !unchanged(key as RelicEffect, v))) as RelicEffects }] : []),
    ...equippedRelics(inv).map((item) => ({ label: labelOf(item.name, item.grade), effects: relic(item) })),
    ...(weapon
      ? [
          { label: weaponLabel, of: 'weapon' as const, effects: scaleEffects(weaponByName(tuning, weapon.name).loot?.effects ?? {}, effectMultiplier(grade, weapon.grade)) },
          ...enchantsOf(weapon).map((e) => ({ label: `✦ ${labelOf(e.name, e.grade)} (enchantment)`, effects: relic(e) })),
          { label: weaponLabel, of: 'weapon' as const, part: gradePart(weapon.grade), effects: damage(weapon) === 1 ? {} : { damage: damage(weapon) } },
        ]
      : []),
    ...(throwable && damage(throwable) !== 1 ? [{ label: labelOf(throwable.name, throwable.grade), of: 'throwable' as const, part: gradePart(throwable.grade), effects: { daggerDamage: damage(throwable) } }] : []),
    ...(throwable?.ammo ? [{ label: labelOf(throwable.name, throwable.grade), of: 'throwable' as const, part: 'Combined', effects: { daggers: throwable.ammo } }] : []),
    ...tuning.upgrades.upgrades.flatMap((u, k) => {
      const rank = upgradeRank(inv, k);
      if (!u.effect || rank === 0) return [];
      const only = Array.from({ length: k + 1 }, (_, n) => (n === k ? rank : 0));
      return [{ label: `${u.name} ${rank}/${u.costs.length} (Upgrade)`, effects: upgradeEffects(tuning, { upgrades: only }) }];
    }),
  ];
  return sources.filter((s) => Object.keys(s.effects).length > 0);
}

/**
 * The tooltip lines of every source that changes `key`, one each: `Whetstone +2: +15% damage`. When the tooltip opens on a held item's base line
 * (`head`, the wielded Weapon's or the Throwable's), that item's own parts come first, as sub-lines of it (`↳ +10% damage`, `↳ Grade +7: +90% damage`),
 * so the item reads as one; the other sources follow in fold order. Elsewhere an item's part is named in full: `Longsword +7, Grade +7: +90% damage`.
 */
function sourceLines(sources: readonly ModSource[], key: RelicEffect, head?: 'weapon' | 'throwable'): string[] {
  const changing = sources.filter((s) => s.effects[key] !== undefined);
  const words = (s: ModSource) => relicWords({ [key]: s.effects[key] });
  const sub = (s: ModSource) => `↳ ${s.part ? `${s.part}: ` : ''}${words(s)}`;
  const line = (s: ModSource) => `${s.label}${s.part ? `, ${s.part}` : ''}: ${words(s)}`;
  const own = head ? changing.filter((s) => s.of === head) : [];
  return [...own.map(sub), ...changing.filter((s) => !own.includes(s)).map(line)];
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
  { key: 'rageGain', label: 'Rage gained', value: percent },
  { key: 'specialPower', label: 'Special power', value: percent },
];

/** The closing line of a multiplier's tooltip: how its sources combine, when more than one does. */
function combined(key: RelicEffect, count: number, total: number): string[] {
  if (count < 2) return [];
  return [isMultiplier(key) ? `Multiplied together: ${factor(total)}` : `Added together: ${relicWords({ [key]: total })}`];
}

/**
 * The character sheet of `fighter` (the local Player's, in a Run), or an empty list when it holds no inventory. Always the numbers that are
 * values of their own: Damage, Max HP, the Throwable's damage and count (none with an empty Throwable slot), Kick damage; then each modifier (Damage taken, Kick damage...) only while something it holds
 * changes it, so no row reads "×1". Each row's tooltip names its base and every source, in fold order.
 */
export function characterSheet(fighter: FighterState | undefined, tuning: SheetTuning): StatView[] {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return [];
  const mods = modsOf(fighter);
  const sources = modSources(tuning, inv);
  const count = (key: RelicEffect) => sources.filter((s) => s.effects[key] !== undefined).length;
  const none = (key: RelicEffect) => (count(key) === 0 ? ['Nothing you hold changes this'] : []);

  // With no Weapon, a Punch's damage: its fists.
  const weapon = wieldedItem(inv);
  const weaponLabel = weapon ? labelOf(weapon.name, weapon.grade) : 'Fists';
  const base = weapon ? weaponByName(tuning, weapon.name).damage : tuning.punch.damage;
  const damage: StatView = {
    key: 'damage',
    label: 'Damage',
    value: num(base * mods.damage),
    lines: [
      `${weaponLabel}: ${num(base)} base`,
      ...sourceLines(sources, 'damage', 'weapon'),
      ...combined('damage', count('damage'), mods.damage),
      `${num(base)} ${factor(mods.damage)} = ${num(base * mods.damage)} a Hit`,
      weapon ? 'Then scaled by blade speed and where it lands' : 'Then scaled by where it lands',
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

  const carried = inv.throwable?.name ?? THROWING_KNIVES;
  const t = throwableTuning(tuning, carried);
  const throwName = inv.throwable ? labelOf(inv.throwable.name, inv.throwable.grade) : carried;
  const throwDamage: StatView = {
    key: 'daggerDamage',
    label: `${carried} damage`,
    value: num(t.damage * mods.daggerDamage),
    lines: [
      `${throwName}: ${num(t.damage)} base`,
      ...sourceLines(sources, 'daggerDamage', 'throwable'),
      ...combined('daggerDamage', count('daggerDamage'), mods.daggerDamage),
      `${num(t.damage)} ${factor(mods.daggerDamage)} = ${num(t.damage * mods.daggerDamage)} a Hit`,
      'Then scaled by where it lands',
      ...(t.blast ? [`Its explosion: ${num(t.blast.damage * mods.daggerDamage)} to ${t.blast.fuse ? 'anyone' : 'anyone else'} within ${num(t.blast.radius)} m, you too`] : []),
    ],
  };

  const capacity = daggerCapacity(tuning, fighter);
  const throwCount: StatView = {
    key: 'daggers',
    label: carried === THROWING_KNIVES ? 'Knives' : carried,
    value: `${fighter.daggers} / ${capacity}`,
    lines: [`${throwName}: carry ${t.count}`, ...sourceLines(sources, 'daggers', inv.throwable ? 'throwable' : undefined), `Holding ${fighter.daggers} of ${capacity}`],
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

  return [damage, maxHp, ...(inv.throwable ? [throwDamage, throwCount] : []), kick, ...extras];
}

/** A cheap string that differs whenever the sheet drawn does (its names, values and tooltips), for redrawing only on change. */
export const characterSheetKey = (sheet: readonly StatView[]): string => sheet.map((n) => `${n.label}=${n.value}=${n.lines.join('/')}`).join('|');
