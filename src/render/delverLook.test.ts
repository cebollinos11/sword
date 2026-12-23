import { describe, expect, it } from 'vitest';
import { lookFrom } from './delverLook';

describe('lookFrom', () => {
  it('takes the address\'s numbers, before or after the #, and leaves the rest', () => {
    const plain = lookFrom('', '#/');
    expect(lookFrom('?torchGlow=0.3', '#/play?dev=1&hazeFar=45')).toEqual({ ...plain, torchGlow: 0.3, hazeFar: 45 });
    expect(lookFrom('?torchGlow=bright&hazeNear=-3&lavaGlow=', '')).toEqual(plain);
  });

  it('ends the haze after it begins', () => {
    const look = lookFrom('?hazeNear=50', '');
    expect(look.hazeFar).toBeGreaterThan(look.hazeNear);
  });
});
