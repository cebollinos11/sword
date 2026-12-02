import { describe, expect, it } from 'vitest';
import * as v from './validate';
import { ValidationError } from './validate';

const message = (run: () => unknown) => v.whyInvalid(run);

describe('validate', () => {
  it('returns the value it was given, not a copy', () => {
    const o = { a: [1, 2] };
    expect(v.object(o, 'o')).toBe(o);
    expect(v.arrayOf(o.a, 'o.a', v.number)).toBe(o.a);
    expect(v.listOf(o.a, 'o.a', Number.isInteger, 'a whole number')).toBe(o.a);
  });

  it('names the path, what was expected and what came', () => {
    expect(message(() => v.object([], 'state'))).toBe('state must be an object, got []');
    expect(message(() => v.count(1.5, 'intents[2].tick'))).toBe('intents[2].tick must be a whole number >= 0, got 1.5');
    expect(message(() => v.arrayOf([1, 'x'], 'acks', v.count))).toBe('acks[1] must be a whole number >= 0, got "x"');
    expect(message(() => v.listOf([0, 1, 7], 'alive', (x) => x === 0 || x === 1, '0 or 1'))).toBe('alive[2] must be 0 or 1, got 7');
    expect(message(() => v.oneOf(['Left', 'Right'], 'Up', 'direction'))).toBe('direction must be one of "Left", "Right", got "Up"');
    expect(message(() => v.length([1, 2, 3], 'score', 2, 2))).toBe('score must be 2 long, got 3');
    expect(message(() => v.onlyKeys({ prefab: 'a', extra: 1 }, 'troop', ['prefab']))).toMatch(/^troop\.extra must be absent/);
    try {
      v.index(4, 'player', 4);
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect(e).toMatchObject({ path: 'player', got: 4 });
    }
  });

  it('cuts a long value short in the message', () => {
    const big = Array.from({ length: 1000 }, (_, i) => i);
    expect(message(() => v.object(big, 'x'))!.length).toBeLessThan(300);
  });

  it('numbers: finite, in range, whole', () => {
    for (const bad of [NaN, Infinity, '1', null, undefined]) expect(v.passes(() => v.number(bad, 'n')), String(bad)).toBe(false);
    expect(v.passes(() => v.positive(0, 'n'))).toBe(false);
    expect(v.passes(() => v.nonNegative(0, 'n'))).toBe(true);
    expect(v.passes(() => v.between(1.01, 'n', -1, 1))).toBe(false);
    expect(v.passes(() => v.int(2 ** 53, 'n'))).toBe(false);
    expect(v.passes(() => v.int(-1, 'n', -1, 3))).toBe(true);
    expect(v.passes(() => v.int(4, 'n', -1, 3))).toBe(false);
    expect(v.passes(() => v.index(3, 'n', 3))).toBe(false);
  });

  it('optional, nullable, absent, literal', () => {
    expect(v.optional(undefined, 'x', v.number)).toBeUndefined();
    expect(v.passes(() => v.optional(null, 'x', v.number))).toBe(false);
    expect(v.nullable(null, 'x', v.number)).toBeNull();
    expect(v.passes(() => v.nullable(undefined, 'x', v.number))).toBe(false);
    expect(v.passes(() => v.absent(0, 'x'))).toBe(false);
    expect(v.passes(() => v.literal(true, 1, 'x'))).toBe(false);
  });

  it('ascending and distinct', () => {
    expect(v.passes(() => v.ascending([0, 2, 5], 'a'))).toBe(true);
    expect(message(() => v.ascending([0, 2, 2], 'a'))).toBe('a[2] must be above 2 (ascending, distinct), got 2');
    expect(v.passes(() => v.distinct([{ p: 1 }, { p: 1 }], 's', (s) => s.p))).toBe(false);
  });

  it('passes and orNull swallow only a ValidationError', () => {
    expect(v.orNull(() => v.string(1, 's'))).toBeNull();
    expect(() =>
      v.passes(() => {
        throw new TypeError('a bug, not bad input');
      }),
    ).toThrow(TypeError);
  });
});
