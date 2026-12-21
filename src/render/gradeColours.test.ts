import type { FighterState } from '../sim';
import { describe, expect, it } from 'vitest';
import { GLOW_MOST, GRADE_HUE_CYCLE, GRADE_STOPS, gradeBadge, gradeColour, gradeCss, gradedName, gradeGlow, gradeSuffix, gradeTint, gradeTintAmount, TINT, TINT_MOST, wieldedGrade } from './gradeColours';

const isRgb = (c: number | null): boolean => c !== null && Number.isInteger(c) && c >= 0 && c <= 0xffffff;
const hue = (c: number): number => {
  const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
};

describe('the Grade colour ramp', () => {
  it('Grade 1 has none; Grade 2 is the old Rare blue and Grade 3 the old Legendary orange, exactly', () => {
    expect(gradeColour(1)).toBeNull();
    expect(gradeColour(2)).toBe(0x4a9eff);
    expect(gradeColour(3)).toBe(0xff8a1f);
  });

  it('is each stop’s own colour on a stop, and between two stops lies between them, channel by channel', () => {
    for (const [g, c] of GRADE_STOPS) expect(gradeColour(g)).toBe(c);
    for (let k = 0; k + 1 < GRADE_STOPS.length; k++) {
      const [from, a] = GRADE_STOPS[k]!;
      const [to, b] = GRADE_STOPS[k + 1]!;
      for (let g = from + 1; g < to; g++)
        for (const shift of [16, 8, 0]) {
          const v = (gradeColour(g)! >> shift) & 255;
          expect(v).toBeGreaterThanOrEqual(Math.min((a >> shift) & 255, (b >> shift) & 255));
          expect(v).toBeLessThanOrEqual(Math.max((a >> shift) & 255, (b >> shift) & 255));
        }
    }
  });

  it('is a valid 0xRRGGBB, never NaN, for every Grade from 2 to 1000', () => {
    for (let g = 2; g <= 1000; g++) expect(isRgb(gradeColour(g)), `Grade ${g}`).toBe(true);
  });

  it('turns its hue past the last stop and comes back round every GRADE_HUE_CYCLE Grades', () => {
    const last = GRADE_STOPS[GRADE_STOPS.length - 1]![0];
    expect(gradeColour(last + GRADE_HUE_CYCLE)).toBe(gradeColour(last));
    for (let g = last; g <= last + 3 * GRADE_HUE_CYCLE; g++) expect(gradeColour(g + GRADE_HUE_CYCLE)).toBe(gradeColour(g));
    expect(gradeColour(990 + GRADE_HUE_CYCLE)).toBe(gradeColour(990));
    // Each Grade of a turn is a colour of its own, and the hue moves on by about a step a Grade.
    const turn = Array.from({ length: GRADE_HUE_CYCLE }, (_, k) => gradeColour(last + k)!);
    expect(new Set(turn).size).toBe(GRADE_HUE_CYCLE);
    for (let k = 1; k < GRADE_HUE_CYCLE; k++) {
      const step = (hue(turn[k]!) - hue(turn[k - 1]!) + 360) % 360;
      expect(Math.abs(step - 360 / GRADE_HUE_CYCLE)).toBeLessThan(4);
    }
  });

  it('reads as #rrggbb, null for Grade 1', () => {
    expect(gradeCss(1)).toBeNull();
    expect(gradeCss(2)).toBe('#4a9eff');
    expect(gradeCss(3)).toBe('#ff8a1f');
    expect(gradeCss(1000)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('the Grade on labels', () => {
  it('writes "+N" after the name, nothing at Grade 1', () => {
    expect(gradedName('Longsword', 1)).toBe('Longsword');
    expect(gradedName('Longsword', 2)).toBe('Longsword +2');
    expect(gradedName('Longsword', 7)).toBe('Longsword +7');
    expect(gradedName('Longsword', 999)).toBe('Longsword +999');
    expect(gradeSuffix(1)).toBe('');
    expect(gradeSuffix(12)).toBe(' +12');
  });

  it('badges an icon "+N", none at Grade 1', () => {
    expect(gradeBadge(1)).toBeNull();
    expect(gradeBadge(3)).toBe('+3');
    expect(gradeBadge(20)).toBe('+20');
  });
});

describe('the Grade intensity', () => {
  it('tints none at Grade 1, 0.55 at Grades 2 and 3 as before, more above, never past the cap', () => {
    expect(gradeTintAmount(1)).toBe(0);
    expect(gradeTintAmount(2)).toBe(TINT);
    expect(gradeTintAmount(3)).toBe(TINT);
    expect(TINT).toBe(0.55);
    expect(gradeTintAmount(5)).toBeGreaterThan(TINT);
    for (let g = 2; g < 1000; g++) {
      expect(gradeTintAmount(g + 1)).toBeGreaterThanOrEqual(gradeTintAmount(g));
      expect(gradeTintAmount(g)).toBeLessThanOrEqual(TINT_MOST);
    }
    expect(gradeTintAmount(1000)).toBe(TINT_MOST);
  });

  it('glows none at Grade 1, as before at Grades 2 and 3, more above, never past the cap', () => {
    expect(gradeGlow(1)).toBe(0);
    expect(gradeGlow(2)).toBe(1);
    expect(gradeGlow(3)).toBe(1);
    expect(gradeGlow(6)).toBeGreaterThan(1);
    for (let g = 2; g < 1000; g++) {
      expect(gradeGlow(g + 1)).toBeGreaterThanOrEqual(gradeGlow(g));
      expect(gradeGlow(g)).toBeLessThanOrEqual(GLOW_MOST);
    }
    expect(gradeGlow(1000)).toBe(GLOW_MOST);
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

  it('tints a high Grade further toward its colour, never all the way', () => {
    const toward = (g: number) => Math.abs(((gradeTint(0, g) >> 16) & 255) / Math.max(1, (gradeColour(g)! >> 16) & 255));
    expect(toward(20)).toBeCloseTo(TINT_MOST, 1);
    expect(gradeTint(base, 500)).not.toBe(gradeColour(500));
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
