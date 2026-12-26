import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALL_BODIES, BODY_LABELS, BODY_MODELS, isBody, OLD_BODIES, PSX_BODIES, randomBody, type BodyModelName } from './bodyModel';

/** The main models made after the PS1 set, which have no version in it. */
const NO_PSX: readonly BodyModelName[] = ['bones', 'cinder', 'jester', 'seer', 'pirate', 'invisible'];

describe('the Body models', () => {
  it('lists the main models, then the PS1 ones, then the old ones, and only ever picks a main one at random', () => {
    expect(ALL_BODIES).toEqual([...BODY_MODELS, ...PSX_BODIES, ...OLD_BODIES]);
    expect(PSX_BODIES).toEqual(BODY_MODELS.filter((b) => !NO_PSX.includes(b)).map((b) => `${b}_psx`));
    for (const psx of PSX_BODIES) {
      expect(BODY_LABELS[psx]).toBe(`${BODY_LABELS[psx.replace(/_psx$/, '') as BodyModelName]} (PS1)`);
      expect(isBody(psx)).toBe(true);
    }
    for (const old of OLD_BODIES) {
      expect(BODY_MODELS as readonly string[], old).toContain(old.replace(/_old$/, ''));
      expect(BODY_LABELS[old]).toMatch(/ \(old\)$/);
      expect(isBody(old)).toBe(true);
    }
    const random = vi.spyOn(Math, 'random');
    for (const r of [0, 0.5, 0.9999]) {
      random.mockReturnValueOnce(r);
      expect(BODY_MODELS as readonly string[]).toContain(randomBody());
    }
    random.mockRestore();
  });

  it('has a menu picture for each, and a model file for each to be picked only', () => {
    const file = (path: string) => existsSync(resolve(__dirname, '../../public', path));
    for (const b of ALL_BODIES) expect(file(`thumbs/bodies/${b}.webp`), b).toBe(true);
    for (const b of [...PSX_BODIES, ...OLD_BODIES]) expect(file(`models/${b}.glb`), b).toBe(true);
  });
});
