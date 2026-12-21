/**
 * How each Grade is shown (docs/plans/item-grades.md): its colour, the one source the HUD's CSS and the 3D marks read, and its word on labels. Render only.
 * Grade 1 has no colour and no word: it looks as it always did. For now (Stage 1 of that plan) Grades 2 and 3 keep the look and words of the
 * Rarities they replace (Rare blue, Legendary orange); the colour ramp and the Grade numbers on labels come in its Stage 5.
 */
import type { FighterState } from '../sim';
import type { Grade } from '../tuning';

/** Each Grade's colour as 0xRRGGBB (index Grade - 1), or null for Grade 1 (no colour, no class, no glow). */
export const GRADE_COLOUR: readonly (number | null)[] = [null, 0x4a9eff, 0xff8a1f];

/** Grade `g`'s colour as 0xRRGGBB, or null for Grade 1 (the last colour past the table). */
export const gradeColour = (g: Grade): number | null => GRADE_COLOUR[Math.min(GRADE_COLOUR.length, Math.max(1, g)) - 1]!;

/** Grade `g`'s colour as `#rrggbb`, or null for Grade 1. */
export function gradeCss(g: Grade): string | null {
  const c = gradeColour(g);
  return c === null ? null : `#${c.toString(16).padStart(6, '0')}`;
}

/** The CSS class an item of Grade `g` carries: `''` for Grade 1, else `grade-<g>` (`grade-2`, `grade-3`). */
export const gradeClass = (g: Grade): string => (g === 1 ? '' : `grade-${g}`);

/** The word labels show for each Grade (index Grade - 1): none for Grade 1, else the old Rarity's, until the Grade numbers of Stage 5. */
const GRADE_WORDS: readonly string[] = ['', 'Rare', 'Legendary'];

/** The word a label shows for Grade `g`: `''` for Grade 1, `Rare` for 2, `Legendary` for 3 (`Grade <g>` past them). */
export const gradeWord = (g: Grade): string => GRADE_WORDS[g - 1] ?? `Grade ${g}`;

/** How far a tinted Weapon's emissive moves from its base to the Grade colour. */
const TINT = 0.55;

/** `base` (0xRRGGBB) for Grade 1, else moved 55% of the way, per channel, to Grade `g`'s colour. */
export function gradeTint(base: number, g: Grade): number {
  const c = gradeColour(g);
  if (c === null) return base;
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const a = (base >> shift) & 255;
    const b = (c >> shift) & 255;
    out |= Math.round(a + (b - a) * TINT) << shift;
  }
  return out;
}

/** The Grade of the Item `f` wields, or 1 without an inventory (an enemy). */
export function wieldedGrade(f: Pick<FighterState, 'inventory'>): Grade {
  const inv = f.inventory;
  return inv ? (inv.weapons[inv.weapon]?.grade ?? 1) : 1;
}
