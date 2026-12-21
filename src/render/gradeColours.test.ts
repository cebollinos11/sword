import type { FighterState } from '../sim';
import { describe, expect, it } from 'vitest';
import { GRADE_COLOUR, gradeClass, gradeColour, gradeCss, gradeTint, gradeWord, wieldedGrade } from './gradeColours';

describe('the Grade colours', () => {
  it('Grade 1 has none, Grade 2 is blue and Grade 3 orange', () => {
    expect(GRADE_COLOUR).toEqual([null, 0x4a9eff, 0xff8a1f]);
    expect([1, 2, 3].map(gradeColour)).toEqual([null, 0x4a9eff, 0xff8a1f]);
  });

  it('reads as #rrggbb, null for Grade 1', () => {
    expect(gradeCss(1)).toBeNull();
    expect(gradeCss(2)).toBe('#4a9eff');
    expect(gradeCss(3)).toBe('#ff8a1f');
  });

  it('is a class for Grades 2 and 3, none for Grade 1', () => {
    expect(gradeClass(1)).toBe('');
    expect(gradeClass(2)).toBe('grade-2');
    expect(gradeClass(3)).toBe('grade-3');
  });

  it('keeps the old Rarity words on labels for now: none for Grade 1, Rare and Legendary', () => {
    expect([1, 2, 3].map(gradeWord)).toEqual(['', 'Rare', 'Legendary']);
  });

  it('shows a Grade above 3 as Grade 3 does, its steps above it counted, until the colour ramp (docs/plans/item-grades.md, Stage 5)', () => {
    expect([4, 7, 50, 999].map(gradeWord)).toEqual(['Legendary +1', 'Legendary +4', 'Legendary +47', 'Legendary +996']);
    expect([4, 50, 999].map(gradeColour)).toEqual([0xff8a1f, 0xff8a1f, 0xff8a1f]);
    expect([4, 50].map(gradeCss)).toEqual(['#ff8a1f', '#ff8a1f']);
    expect([4, 50].map(gradeClass)).toEqual(['grade-3', 'grade-3']);
    expect(gradeTint(0x9aa2ac, 12)).toBe(gradeTint(0x9aa2ac, 3));
  });
});

describe('the Grade tint', () => {
  const base = 0x9aa2ac;
  const channel = (c: number, shift: number) => (c >> shift) & 255;

  it('leaves Grade 1 as the base', () => {
    expect(gradeTint(base, 1)).toBe(base);
  });

  it('moves Grades 2 and 3 55% toward their colour, to distinct colours', () => {
    const two = gradeTint(base, 2);
    const three = gradeTint(base, 3);
    expect(two).not.toBe(three);
    expect(channel(two, 16)).toBe(Math.round(0x9a + (0x4a - 0x9a) * 0.55));
    for (const [tint, g] of [[two, 2], [three, 3]] as const) {
      for (const shift of [16, 8, 0]) {
        const lo = Math.min(channel(base, shift), channel(gradeColour(g)!, shift));
        const hi = Math.max(channel(base, shift), channel(gradeColour(g)!, shift));
        expect(channel(tint, shift)).toBeGreaterThanOrEqual(lo);
        expect(channel(tint, shift)).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('tints black wood to a fraction of the colour', () => {
    expect(gradeTint(0, 3)).toBe((Math.round(0xff * 0.55) << 16) | (Math.round(0x8a * 0.55) << 8) | Math.round(0x1f * 0.55));
  });
});

describe('the wielded Grade', () => {
  it('is 1 without an inventory', () => {
    expect(wieldedGrade({})).toBe(1);
  });

  it('is the wielded Item’s Grade', () => {
    const inventory = {
      weapons: [{ name: 'a', grade: 2 }, { name: 'b', grade: 3 }],
      weapon: 1,
    } as unknown as FighterState['inventory'];
    expect(wieldedGrade({ inventory })).toBe(3);
    expect(wieldedGrade({ inventory: { ...inventory!, weapon: 0 } })).toBe(2);
  });
});
