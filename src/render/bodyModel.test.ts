import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALL_BODIES, BODY_LABELS, BODY_MODELS, isBody, OLD_BODIES, randomBody } from './bodyModel';

describe('the Body models', () => {
  it('lists the old models last, each beside the one that replaced it, and never picks one at random', () => {
    expect(ALL_BODIES.slice(BODY_MODELS.length)).toEqual(OLD_BODIES);
    for (const old of OLD_BODIES) {
      expect(BODY_MODELS as readonly string[], old).toContain(old.replace(/_(old|detailed)$/, ''));
      expect(BODY_LABELS[old]).toMatch(/ \((old|detailed)\)$/);
      expect(isBody(old)).toBe(true);
    }
    const random = vi.spyOn(Math, 'random');
    for (const r of [0, 0.5, 0.9999]) {
      random.mockReturnValueOnce(r);
      expect(BODY_MODELS as readonly string[]).toContain(randomBody());
    }
    random.mockRestore();
  });

  it('has a menu picture for each, and a model file for each old one', () => {
    const file = (path: string) => existsSync(resolve(__dirname, '../../public', path));
    for (const b of ALL_BODIES) expect(file(`thumbs/bodies/${b}.webp`), b).toBe(true);
    for (const b of OLD_BODIES) expect(file(`models/${b}.glb`), b).toBe(true);
  });
});
