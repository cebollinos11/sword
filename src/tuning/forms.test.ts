import { describe, expect, it } from 'vitest';
import { parseForms } from './forms';
import { loadTuningData } from './index';

describe('Forms Tuning Data (data/forms.json)', () => {
  const tuning = loadTuningData();
  const specials = Object.keys(tuning.specials.specials);

  it('loads the repo file, and parsing its own output gives it back', () => {
    expect(Object.keys(tuning.forms)).toEqual(['Giant', 'Tiny']);
    expect(parseForms(tuning.forms, specials)).toEqual(tuning.forms);
  });

  it('refuses a bad one, naming what is wrong', () => {
    const bad = (patch: object) => () => parseForms({ Giant: { ...tuning.forms.Giant, ...patch } }, specials);
    expect(bad({ scale: 9 })).toThrow(/forms\.Giant\.scale/);
    expect(bad({ changeSeconds: 0 })).toThrow(/changeSeconds/);
    expect(bad({ special: 'Fly' })).toThrow(/unknown Special "Fly"/);
    expect(bad({ effects: { luck: 2 } })).toThrow(/unknown effect "luck"/);
    expect(bad({ evades: undefined })).toThrow(/evades/);
  });
});
