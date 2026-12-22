import type { FighterState } from '../sim';
import { describe, expect, it } from 'vitest';
import { GLOW_MOST, GRADE_CYCLE_LIGHTNESS, GRADE_HUE_CYCLE, GRADE_HUE_STEP, GRADE_STOPS, gradeBadge, gradeColour, gradeCss, gradedName, gradeGlow, gradeSuffix, gradeTint, gradeTintAmount, TINT, TINT_MOST, wieldedGrade } from './gradeColours';

const isRgb = (c: number | null): boolean => c !== null && Number.isInteger(c) && c >= 0 && c <= 0xffffff;
const hue = (c: number): number => {
  const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
};

/** sRGB 0xRRGGBB as CIE Lab (D65). */
function lab(c: number): [number, number, number] {
  const lin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [16, 8, 0].map((s) => lin(((c >> s) & 255) / 255)) as [number, number, number];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** The CIEDE2000 colour difference of two Lab colours (Sharma, Wu and Dalal 2005). */
function ciede2000([l1, a1, b1]: readonly number[], [l2, a2, b2]: readonly number[]): number {
  const rad = Math.PI / 180;
  const cBar = (Math.hypot(a1!, b1!) + Math.hypot(a2!, b2!)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const [ap1, ap2] = [a1! * (1 + g), a2! * (1 + g)];
  const [cp1, cp2] = [Math.hypot(ap1, b1!), Math.hypot(ap2, b2!)];
  const hueOf = (b: number, a: number) => (b === 0 && a === 0 ? 0 : ((Math.atan2(b, a) / rad) + 360) % 360);
  const [hp1, hp2] = [hueOf(b1!, ap1), hueOf(b2!, ap2)];
  const dL = l2! - l1!;
  const dC = cp2 - cp1;
  let dh = 0;
  if (cp1 * cp2 !== 0) dh = Math.abs(hp2 - hp1) <= 180 ? hp2 - hp1 : hp2 - hp1 > 180 ? hp2 - hp1 - 360 : hp2 - hp1 + 360;
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin((dh / 2) * rad);
  const lBar = (l1! + l2!) / 2;
  const cpBar = (cp1 + cp2) / 2;
  let hBar = hp1 + hp2;
  if (cp1 * cp2 !== 0) hBar = Math.abs(hp1 - hp2) <= 180 ? (hp1 + hp2) / 2 : hp1 + hp2 < 360 ? (hp1 + hp2 + 360) / 2 : (hp1 + hp2 - 360) / 2;
  const t = 1 - 0.17 * Math.cos((hBar - 30) * rad) + 0.24 * Math.cos(2 * hBar * rad) + 0.32 * Math.cos((3 * hBar + 6) * rad) - 0.2 * Math.cos((4 * hBar - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cpBar ** 7 / (cpBar ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2);
  const sc = 1 + 0.045 * cpBar;
  const sh = 1 + 0.015 * cpBar * t;
  const rt = -Math.sin(2 * dTheta * rad) * rc;
  return Math.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh));
}

/** The CIEDE2000 difference of two 0xRRGGBB colours. */
const deltaE2000 = (a: number, b: number): number => ciede2000(lab(a), lab(b));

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

  it('turns its hue past the last stop by GRADE_HUE_STEP a Grade, in its pale band, and repeats every GRADE_HUE_CYCLE Grades', () => {
    const last = GRADE_STOPS[GRADE_STOPS.length - 1]![0];
    expect(gradeColour(last)).toBe(GRADE_STOPS[GRADE_STOPS.length - 1]![1]);
    for (let g = last + 1; g <= last + 3 * GRADE_HUE_CYCLE; g++) expect(gradeColour(g + GRADE_HUE_CYCLE)).toBe(gradeColour(g));
    expect(gradeColour(990 + GRADE_HUE_CYCLE)).toBe(gradeColour(990));
    // Each Grade of a cycle is a colour of its own, the hue moving on by about GRADE_HUE_STEP a Grade, all at the band's lightness.
    const turn = Array.from({ length: GRADE_HUE_CYCLE }, (_, k) => gradeColour(last + 1 + k)!);
    expect(new Set(turn).size).toBe(GRADE_HUE_CYCLE);
    for (let k = 1; k < GRADE_HUE_CYCLE; k++) {
      const step = (hue(turn[k]!) - hue(turn[k - 1]!) + 360) % 360;
      expect(Math.abs(step - GRADE_HUE_STEP)).toBeLessThan(4);
    }
    for (const c of turn) {
      const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
      expect(Math.abs((Math.max(r, g, b) + Math.min(r, g, b)) / 510 - GRADE_CYCLE_LIGHTNESS)).toBeLessThan(0.01);
    }
  });

  // docs/plans/item-grades.md, Stage 6: Grade 10 was once a salmon close to Grade 3's orange, and the cycle came back near earlier stops (Grade 20 near 5).
  it('keeps nearby Grades, any two stops, and the cycle against the stops apart by CIEDE2000', () => {
    const col = (g: number) => gradeColour(g)!;
    for (let g = 2; g < 40; g++)
      for (let h = g + 1; h <= Math.min(40, g + 3); h++) expect(deltaE2000(col(g), col(h)), `Grades ${g} and ${h}`).toBeGreaterThan(14);
    const stops = GRADE_STOPS.map(([g]) => g);
    for (const g of stops) for (const h of stops) if (g < h) expect(deltaE2000(col(g), col(h)), `stops ${g} and ${h}`).toBeGreaterThan(15);
    const last = stops[stops.length - 1]!;
    for (let g = last + 1; g <= last + GRADE_HUE_CYCLE; g++) for (const h of stops) expect(deltaE2000(col(g), col(h)), `Grade ${g} and stop ${h}`).toBeGreaterThan(15);
    // Apart from the enchantments' violet too, which glows on the same blade.
    for (const g of stops) expect(deltaE2000(col(g), 0xb070ff), `stop ${g} and the enchant violet`).toBeGreaterThan(12);
    expect(deltaE2000(col(10), col(3))).toBeGreaterThan(15);
    expect(deltaE2000(col(20), col(5))).toBeGreaterThan(15);
  });

  it('measures CIEDE2000 as the reference pairs do', () => {
    // Sharma, Wu and Dalal (2005), pairs 1, 7 and 17, given in Lab.
    expect(ciede2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(ciede2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 3);
    expect(ciede2000([50, 2.5, 0], [56, -27, -3])).toBeCloseTo(31.903, 3);
    expect(deltaE2000(0x123456, 0x123456)).toBe(0);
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
