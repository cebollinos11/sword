/**
 * How each Grade is shown (docs/plans/item-grades.md, "Visuals"): its colour, the one source the HUD's CSS and the 3D marks read, how strongly it glows,
 * and how labels write it. Render only. Grade 1 has no colour, no glow and no suffix: it looks as a Common item always did.
 *
 * The colour walks a ramp of stops (`GRADE_STOPS`), mixed channel by channel between them: Grade 2 blue and Grade 3 orange (the old Rare and
 * Legendary, exactly), Grade 5 magenta, Grade 8 crimson, Grade 12 white-gold. Past the last stop the hue turns on round the colour wheel,
 * `360 / GRADE_HUE_CYCLE` degrees a Grade at the last stop's saturation and lightness, so it comes back to white-gold every `GRADE_HUE_CYCLE` Grades.
 * How strongly a Grade shows (the tint on a wielded Weapon, a pickup's ring and light) grows gently past Grade 3 and stops at a cap, so no Grade
 * washes the steel out or floods a Hall with light.
 */
import type { FighterState } from '../sim';
import type { Grade } from '../tuning';

/** The colour ramp's stops, by Grade, in rising order: Grade 1 has none (no colour). Every Grade between two stops mixes them. */
export const GRADE_STOPS: readonly (readonly [Grade, number])[] = [
  [2, 0x4a9eff], // blue: the old Rare
  [3, 0xff8a1f], // orange: the old Legendary
  [5, 0xe84ad8], // magenta: a pink violet, kept apart from the enchantments' cold violet
  [8, 0xff3348], // crimson
  [12, 0xffd66e], // white-gold
];

/** Past the last stop: how many Grades the hue takes to go once round the colour wheel. */
export const GRADE_HUE_CYCLE = 12;

const LAST_STOP = GRADE_STOPS[GRADE_STOPS.length - 1]!;

/** `a` to `b` (0xRRGGBB) by `t` (0 to 1), channel by channel. */
function mix(a: number, b: number, t: number): number {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    out |= Math.round(x + (y - x) * t) << shift;
  }
  return out;
}

/** 0xRRGGBB as hue (0 to 1), saturation and lightness (0 to 1). */
function toHsl(c: number): [number, number, number] {
  const r = ((c >> 16) & 255) / 255;
  const g = ((c >> 8) & 255) / 255;
  const b = (c & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

/** Hue, saturation and lightness (each 0 to 1; any hue, wrapped) as 0xRRGGBB. */
function fromHsl(h: number, s: number, l: number): number {
  const k = (n: number) => (n + (((h % 1) + 1) % 1) * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)));
  return (byte(f(0)) << 16) | (byte(f(8)) << 8) | byte(f(4));
}

const LAST_HSL = toHsl(LAST_STOP[1]);

/**
 * Grade `g`'s colour as 0xRRGGBB, or null for Grade 1 (and anything below 2): a stop's own colour on a stop, mixed between two stops, and past the last
 * the last stop's colour with its hue turned `(g - last) / GRADE_HUE_CYCLE` of the way round. A Grade that is not whole is taken down to one that is.
 */
export function gradeColour(g: Grade): number | null {
  const grade = Math.floor(g);
  if (!(grade >= GRADE_STOPS[0]![0])) return null;
  if (grade >= LAST_STOP[0]) {
    const turn = (grade - LAST_STOP[0]) % GRADE_HUE_CYCLE;
    if (turn === 0) return LAST_STOP[1];
    const [h, s, l] = LAST_HSL;
    return fromHsl(h + turn / GRADE_HUE_CYCLE, s, l);
  }
  const k = GRADE_STOPS.findIndex(([at]) => at > grade);
  const [from, a] = GRADE_STOPS[k - 1]!;
  const [to, b] = GRADE_STOPS[k]!;
  return mix(a, b, (grade - from) / (to - from));
}

/** Grade `g`'s colour as `#rrggbb`, or null for Grade 1. */
export function gradeCss(g: Grade): string | null {
  const c = gradeColour(g);
  return c === null ? null : `#${c.toString(16).padStart(6, '0')}`;
}

/** The suffix a label writes after an item's name for Grade `g`: `''` for Grade 1, else ` +<g>` (" +7"). */
export const gradeSuffix = (g: Grade): string => (g > 1 ? ` +${g}` : '');

/** `name` as a label writes it at Grade `g`: `"Longsword +7"`, and plain `"Longsword"` at Grade 1. */
export const gradedName = (name: string, g: Grade): string => `${name}${gradeSuffix(g)}`;

/** The badge an item's icon carries for Grade `g`: `"+7"`, or null at Grade 1 (no badge). */
export const gradeBadge = (g: Grade): string | null => (g > 1 ? `+${g}` : null);

/** `lo + step × (g − 3)` for Grades above 3, `lo` at Grades 2 and 3, capped at `hi`: how a strength grows past the old top Grade. */
const grow = (g: Grade, lo: number, step: number, hi: number): number => Math.min(hi, lo + step * Math.max(0, g - 3));

/** How far a tinted Weapon's emissive moves from its base to its Grade colour: 0.55 at Grades 2 and 3, 0.025 more a Grade above, at most 0.8 (Grade 13). */
export const TINT = 0.55;
const TINT_STEP = 0.025;
export const TINT_MOST = 0.8;

/** How far (0 to 1) Grade `g` tints a Weapon toward its colour: none at Grade 1. */
export const gradeTintAmount = (g: Grade): number => (gradeColour(g) === null ? 0 : grow(g, TINT, TINT_STEP, TINT_MOST));

/** `base` (0xRRGGBB) for Grade 1, else moved `gradeTintAmount(g)` of the way, per channel, to Grade `g`'s colour. */
export function gradeTint(base: number, g: Grade): number {
  const c = gradeColour(g);
  return c === null ? base : mix(base, c, gradeTintAmount(g));
}

/** How much bigger and brighter a pickup's glow (its ring's size, its light's intensity and reach) is than at Grades 2 and 3: 6% more a Grade above, at most 1.6 times (Grade 13). */
const GLOW_STEP = 0.06;
export const GLOW_MOST = 1.6;

/** Grade `g`'s pickup glow against Grades 2 and 3's (1): 0 at Grade 1 (no glow). */
export const gradeGlow = (g: Grade): number => (gradeColour(g) === null ? 0 : grow(g, 1, GLOW_STEP, GLOW_MOST));

/** The Grade of the Item `f` wields, or 1 without an inventory (an enemy). */
export function wieldedGrade(f: Pick<FighterState, 'inventory'>): Grade {
  const inv = f.inventory;
  return inv ? (inv.weapons[inv.weapon]?.grade ?? 1) : 1;
}
