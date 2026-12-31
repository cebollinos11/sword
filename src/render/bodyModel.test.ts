import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BODY_LABELS, BODY_MODELS, isBody, randomBody } from './bodyModel';

const names = (dir: string, ext: string) =>
  readdirSync(resolve(__dirname, '../../public', dir))
    .filter((f) => f.endsWith(ext))
    .map((f) => f.slice(0, -ext.length))
    .sort();

describe('the Body models', () => {
  it('knows and names each model, and picks one of them at random', () => {
    expect(Object.keys(BODY_LABELS)).toEqual([...BODY_MODELS]);
    for (const b of BODY_MODELS) expect(isBody(b), b).toBe(true);
    for (const gone of ['female_psx', 'female_old']) expect(isBody(gone), gone).toBe(false);
    const random = vi.spyOn(Math, 'random');
    for (const r of [0, 0.5, 0.9999]) {
      random.mockReturnValueOnce(r);
      expect(BODY_MODELS as readonly string[]).toContain(randomBody());
    }
    random.mockRestore();
  });

  it('ships a model file and menu pictures for each, and none for any other', () => {
    const all = [...BODY_MODELS].sort();
    // The Invisible Man is drawn from the wraith's model.
    expect(names('models', '.glb')).toEqual(all.filter((b) => b !== 'invisible'));
    expect(names('thumbs/bodies', '.webp')).toEqual(all);
    expect(names('thumbs/heads', '.webp')).toEqual(all);
  });
});
