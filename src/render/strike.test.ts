import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim';
import { strikeLook, strikesOf } from './strike';

const point = { x: 0, y: 1, z: 0 };
const hit = { type: 'Hit', attacker: 0, defender: 1, direction: 'Left', zone: 'torso', point, bladeSpeed: 1, head: true, heavy: false, damage: 5, travel: { x: 1, y: 0, z: 0 } } as const;
const poise = (broken: boolean) => ({ type: 'Poise', fighter: 1, point, left: broken ? 0 : 2, max: 3, broken }) as const;

describe('strike', () => {
  it('a Hit armour soaks flashes as soaked; one that breaks it, or a plain Hit, does not', () => {
    const look = (events: readonly SimEvent[]) => strikeLook(strikesOf(10, events, undefined).get(1)!, 10, 0);
    expect(look([hit, poise(false)]).soaked).toBe(true);
    expect(look([hit, poise(true)]).soaked).toBeFalsy();
    expect(look([hit]).soaked).toBeFalsy();
    expect(look([hit, poise(false)]).flash).toBe(look([hit]).flash);
  });
});
