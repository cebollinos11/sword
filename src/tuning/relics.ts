/**
 * The Relics as Tuning Data (data/relics.json, hashed): each a name, an icon id and effects from a fixed vocabulary the
 * Simulation implements (`foldMods`, `src/sim/mods.ts`), so a new Relic is data, not code (docs/plans/dungeon.md). Two
 * effects change how a Fighter moves, and only by a plain factor anyone can see: `walkSpeed` (its ground walk) and `windUp`
 * (its Attack Wind-up's length), the Slow Quirk's (docs/plans/enemy-behaviours.md, Stage 5). No Relic uses them yet. No
 * effect changes a Motion's shape, a Release or a Recovery, so the AI's Reaction Time stays fair.
 */
import { array, nonEmptyString, record, TuningDataError } from './validate';

/** Effects that multiply a number (written as the factor: 1.1 is +10%, 0.9 is -10%; above 0). */
export const RELIC_MULTIPLIERS = ['damage', 'heavyDamage', 'damageTaken', 'blockImpactTaken', 'knockdownTaken', 'daggerDamage', 'kickDamage', 'kickPush', 'walkSpeed', 'windUp', 'rageGain', 'specialPower'] as const;
/** Effects that add to a number. */
export const RELIC_ADDITIONS = ['maxHp', 'daggers', 'healOnKill', 'poise'] as const;
/**
 * The multipliers that are good below 1 (a share of the damage taken, a shorter Wind-up): scaling them by Grade pulls the factor further below 1,
 * geometrically (`f^m`, `scaleEffects`), so it never reaches 0. Every other multiplier is good above 1.
 */
export const RELIC_GOOD_LOW = ['damageTaken', 'blockImpactTaken', 'knockdownTaken', 'windUp'] as const;
/**
 * The chances: multipliers that are a probability, not a factor on a number. `knockdownTaken` is the chance a blow that would knock its holder
 * down does so (Buckler Rim's; 1 without one, so always): at most 1 in the data, multiplied together when stacked (two Grade 1s at 0.5 are 0.25),
 * and, scaled by Grade, a good-below-1 multiplier (`f^m`): it falls toward 0 but never reaches it, so no Grade makes its holder immune.
 */
export const RELIC_CHANCES = ['knockdownTaken'] as const;
/**
 * The pace Mods: the multipliers that change how a Fighter moves (its ground walk, its Attack Wind-up). A Fighter's stored Mods
 * (`StoredMods`, `src/sim/mods.ts`) leave each out while it is 1, so every Mods record made before they existed stores and hashes as it did.
 */
export const PACE_MODS = ['walkSpeed', 'windUp'] as const;
/**
 * The sparse Mods: the Mods a Fighter's stored Mods leave out while they change nothing (`StoredMods`, `src/sim/mods.ts`), so a Mods record made
 * before they existed stores, hashes and travels as it did. The pace Mods, `kickPush` (how far its Kicks push, Steel Boots') and `knockdownTaken`
 * (the chance it is knocked down, Buckler Rim's) and `rageGain` (how fast it earns Rage, the Wreath of Wrath's) and `specialPower` (how much its Specials do and how long they last, the Special Power Upgrade's), left out at 1, and `poise` (Poise points, the Iron Pauldron's and the armoured Quirks'), left out at 0.
 */
export const SPARSE_MODS = [...PACE_MODS, 'kickPush', 'knockdownTaken', 'rageGain', 'specialPower', 'poise'] as const;
/** The additions that are whole counts (rounded after scaling); the other additions are shares. */
export const RELIC_COUNTS = ['daggers', 'healOnKill', 'poise'] as const;
/**
 * How far scaling by Grade (`scaleEffects`, `src/sim/mods.ts`) may take an effect, for those that stop making sense unbounded (docs/plans/item-grades.md,
 * Stage 2): `windUp` no shorter than half (a Wind-up stays one the AI and a player can read), at most 10 more
 * Throwables (`daggers`) and 10 Poise points (`poise`, so armour still breaks), and `walkSpeed` at most 2 times (a walk that fast skips through walls).
 * Scaling never takes a value past its limit, but never moves one already past it in the data either. A `knee` is a soft limit instead (Stage 6):
 * past it (or past the data's own value, if higher) a value keeps rising, but only by the logarithm of what it would have gained, `knee + ln(1 + s - knee)`,
 * so it never stops and never runs away: `kickPush` past 3 times (Steel Boots: 3.69 at Grade 5, 5.25 at Grade 20, 9.2 at Grade 999). Grades 1 to 3
 * of every effect in the data stay inside them. The others grow without bound: damage factors and max HP, a damage-taken share (geometric, above 0),
 * `knockdownTaken` (geometric, above 0), `healOnKill`, `rageGain` (the meter itself is capped, `rage.max`), `specialPower`.
 */
export const SCALED_LIMITS: Readonly<Partial<Record<RelicEffect, { readonly min?: number; readonly max?: number; readonly knee?: number }>>> = {
  windUp: { min: 0.5 },
  daggers: { max: 10 },
  poise: { max: 10 },
  kickPush: { knee: 3 },
  walkSpeed: { max: 2 },
};
/** The whole vocabulary. */
export const RELIC_EFFECTS = [...RELIC_MULTIPLIERS, ...RELIC_ADDITIONS] as const;
export type RelicEffect = (typeof RELIC_EFFECTS)[number];

/**
 * What a Relic lets its wearer see that others do not (render only: the Simulation never reads it, so it changes no number and
 * no peer's state). `viewCones`: the Warband Soldiers' view cones and sense discs on a Delver Floor, the dev view (`?dev=1`) has.
 */
export const RELIC_SIGHTS = ['viewCones'] as const;
export type RelicSight = (typeof RELIC_SIGHTS)[number];

/** A Relic's effects: each key at most once, so a Relic never lists one twice. */
export type RelicEffects = Readonly<Partial<Record<RelicEffect, number>>>;

export interface RelicTuning {
  /** Its name, unique in the file (an Encounter names the Relics its enemies carry by it). */
  readonly name: string;
  /** An icon id the presentation draws it with. Render-only, never read by the Simulation. */
  readonly icon: string;
  readonly effects: RelicEffects;
  /** What it lets its wearer see while equipped (`RELIC_SIGHTS`), absent for none. Render-only, never read by the Simulation. */
  readonly sees?: readonly RelicSight[];
}

/** How each addition is read, for the errors. */
const ADDITION_RULES: Readonly<Record<(typeof RELIC_ADDITIONS)[number], string>> = {
  maxHp: 'a share of max HP above 0 (0.2 is +20%)',
  daggers: 'a whole number of Throwing Daggers, at least 1',
  healOnKill: 'a whole number of HP, at least 1',
  poise: 'a whole number of Hits its armour soaks before it Staggers, at least 1',
};

function effectValue(effect: RelicEffect, v: unknown, where: string): number {
  const bad = (rule: string) => new TuningDataError(`${where}.${effect} must be ${rule}, got ${JSON.stringify(v)}`);
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad((RELIC_MULTIPLIERS as readonly string[]).includes(effect) ? 'a factor above 0' : ADDITION_RULES[effect as keyof typeof ADDITION_RULES]);
  if ((RELIC_CHANCES as readonly string[]).includes(effect)) {
    if (v <= 0 || v > 1) throw bad('a chance above 0 and at most 1');
  } else if ((RELIC_MULTIPLIERS as readonly string[]).includes(effect)) {
    if (v <= 0) throw bad('a factor above 0');
  } else if (v <= 0 || ((RELIC_COUNTS as readonly string[]).includes(effect) && !Number.isInteger(v))) {
    throw bad(ADDITION_RULES[effect as keyof typeof ADDITION_RULES]);
  }
  return v;
}

/** Validate raw effects at `where` (a Relic's, or a Weapon's `loot.effects`): known keys only, each by its rule. An empty record is allowed (a Relic's own rule asks for one). */
export function parseRelicEffects(raw: unknown, where: string): RelicEffects {
  const e = record(raw, where);
  const effects: Partial<Record<RelicEffect, number>> = {};
  for (const key of Object.keys(e)) {
    if (!(RELIC_EFFECTS as readonly string[]).includes(key)) throw new TuningDataError(`${where}: unknown effect "${key}" (have: ${RELIC_EFFECTS.join(', ')})`);
    effects[key as RelicEffect] = effectValue(key as RelicEffect, e[key], where);
  }
  return effects;
}

/** Validate the raw Relics. Accepts its own output. */
export function parseRelics(raw: unknown): readonly RelicTuning[] {
  const names = new Set<string>();
  return array(raw, 'relics').map((rawRelic, n): RelicTuning => {
    const where = `relics[${n}]`;
    const r = record(rawRelic, where);
    const name = nonEmptyString(r, 'name', where);
    if (names.has(name)) throw new TuningDataError(`${where}.name: duplicate Relic "${name}"`);
    names.add(name);
    const icon = nonEmptyString(r, 'icon', where);
    const effects = parseRelicEffects(r.effects, `${where}.effects`);
    const sees = r.sees === undefined ? [] : parseSights(r.sees, `${where}.sees`);
    if (Object.keys(effects).length === 0 && sees.length === 0) throw new TuningDataError(`${where}.effects must list at least one effect (or .sees at least one sight)`);
    return { name, icon, effects, ...(sees.length > 0 ? { sees } : {}) };
  });
}

/** Validate a Relic's raw `sees`: known sights only, each at most once. */
function parseSights(raw: unknown, where: string): readonly RelicSight[] {
  const sees = array(raw, where).map((v, n) => {
    if (typeof v !== 'string' || !(RELIC_SIGHTS as readonly string[]).includes(v)) throw new TuningDataError(`${where}[${n}]: unknown sight ${JSON.stringify(v)} (have: ${RELIC_SIGHTS.join(', ')})`);
    return v as RelicSight;
  });
  if (new Set(sees).size !== sees.length) throw new TuningDataError(`${where}: a sight is listed twice`);
  return sees;
}
