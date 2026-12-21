/**
 * How each Grade is shown (docs/plans/item-grades.md): its colour, the one source the HUD's CSS and the 3D marks read, and its word on labels. Render only.
 * Grade 1 has no colour and no word: it looks as it always did. For now (Stages 1 and 2 of that plan) Grades 2 and 3 keep the look and words of the
 * Rarities they replace (Rare blue, Legendary orange), and every Grade above 3 looks as Grade 3 with its steps above it counted ("Legendary +2" for
 * Grade 5); the colour ramp and the Grade numbers on labels come in its Stage 5.
 */
import type { FighterState } from '../sim';
import type { Grade } from '../tuning';

/** Each Grade's colour as 0xRRGGBB (index Grade - 1), or null for Grade 1 (no colour, no class, no glow). */
export const GRADE_COLOUR: readonly (number | null)[] = [null, 0x4a9eff, 0xff8a1f];

/** The highest Grade with a look of its own (`GRADE_COLOUR`'s length): every Grade above it looks as it does, until the colour ramp of Stage 5. */
export const TOP_LOOK_GRADE = GRADE_COLOUR.length;

/** Grade `g`'s colour as 0xRRGGBB, or null for Grade 1 (the last colour past the table). */
export const gradeColour = (g: Grade): number | null => GRADE_COLOUR[Math.min(GRADE_COLOUR.length, Math.max(1, g)) - 1]!;

/** Grade `g`'s colour as `#rrggbb`, or null for Grade 1. */
export function gradeCss(g: Grade): string | null {
  const c = gradeColour(g);
  return c === null ? null : `#${c.toString(16).padStart(6, '0')}`;
}

/** The CSS class an item of Grade `g` carries: `''` for Grade 1, else `grade-<g>` (`grade-2`, `grade-3`; `grade-3` for every Grade above 3 too). */
export const gradeClass = (g: Grade): string => (g <= 1 ? '' : `grade-${Math.min(g, TOP_LOOK_GRADE)}`);

/** The word labels show for each Grade (index Grade - 1): none for Grade 1, else the old Rarity's, until the Grade numbers of Stage 5. */
const GRADE_WORDS: readonly string[] = ['', 'Rare', 'Legendary'];

/** The word a label shows for Grade `g`: `''` for Grade 1, `Rare` for 2, `Legendary` for 3, and past them `Legendary +<steps above 3>` (`Legendary +4` for Grade 7). */
export const gradeWord = (g: Grade): string => (g <= GRADE_WORDS.length ? (GRADE_WORDS[Math.max(1, g) - 1] ?? '') : `${GRADE_WORDS[GRADE_WORDS.length - 1]} +${g - GRADE_WORDS.length}`);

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
