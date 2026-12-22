/**
 * How the screens show an item's Grade (docs/plans/item-grades.md, "Visuals"): its colour from the ramp (`gradeCss`), set inline as the custom
 * property `--grade-colour` on an element that carries the one class `graded`, and the "+N" badge on its icon. Grade 1 is left unstyled and unbadged,
 * as a Common item always was. Render only.
 */
import { gradeBadge, gradeCss } from '../render/gradeColours';
import type { Grade } from '../tuning';

/**
 * The shared rules for anything `graded` (after the rules they override): its text, a slot's or a pickup label's border, and the icon badge. A slot
 * whose border already says something (gold: the Weapon in hand, `marked`, or an item put in a Combine slot, `staged`; red: a Combine slot refusing
 * an item, `reject`) keeps that border, and its Grade colour moves to a ring just inside it, so both read at once.
 */
export const GRADE_CSS = `
.graded { color: var(--grade-colour); }
.inv-slot.graded, .inv-cslot.filled.graded, .hud-pickup.graded { border-color: var(--grade-colour); }
.inv-slot.graded.marked, .inv-slot.graded.staged { border-color: #ffd56a; box-shadow: inset 0 0 0 calc(var(--px) * 2) var(--grade-colour); }
.inv-cslot.filled.graded.reject { border-color: #ff5a3d; box-shadow: inset 0 0 0 calc(var(--px) * 2) var(--grade-colour); }
.hud-belt-slot.graded { box-shadow: 0 0 0 var(--px) var(--grade-colour); }
.grade-badge { position: absolute; left: 0; top: 0; z-index: 1; padding: 0 0.2rem 0.05rem 0.15rem; font-size: 0.85rem; line-height: 1; font-variant-numeric: tabular-nums;
  white-space: nowrap; pointer-events: none; background: #000c; text-shadow: none; }
`;

/** Give `el` Grade `g`'s look: the class `graded` and `--grade-colour` set inline, or neither at Grade 1. */
export function setGrade(el: HTMLElement, g: Grade): HTMLElement {
  const colour = gradeCss(g);
  el.classList.toggle('graded', colour !== null);
  if (colour) el.style.setProperty('--grade-colour', colour);
  else el.style.removeProperty('--grade-colour');
  return el;
}

/** The "+N" badge for an icon of Grade `g`, in its colour (`.grade-badge`, placed in the icon's corner), or null at Grade 1. */
export function gradeBadgeEl(g: Grade): HTMLElement | null {
  const text = gradeBadge(g);
  if (text === null) return null;
  const badge = document.createElement('span');
  badge.className = 'grade-badge';
  badge.textContent = text;
  return setGrade(badge, g);
}
