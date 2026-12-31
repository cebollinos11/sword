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

  it("a dagger's Hit flashes the struck body like a blade's, freezes for `hit`, and flashes soaked when armour takes it", () => {
    const dagger = { type: 'DaggerHit', thrower: 0, defender: 1, zone: 'torso', point, damage: 5, travel: { x: 0, y: 0, z: 18 } } as const;
    const stop = { hit: 14, heavy: 20, block: 7 };
    const s = strikesOf(10, [dagger], stop).get(1)!;
    expect(s.freeze).toBe(stop.hit);
    expect(strikeLook(s, 10, 0).flash).toBe(strikeLook(strikesOf(10, [hit], stop).get(1)!, 10, 0).flash);
    expect(strikeLook(s, 10, 0).soaked).toBeFalsy();
    expect(strikeLook(strikesOf(10, [dagger, poise(false)], stop).get(1)!, 10, 0).soaked).toBe(true);
    expect(strikeLook(strikesOf(10, [dagger, poise(true)], stop).get(1)!, 10, 0).soaked).toBeFalsy();
  });

  it("a Kick flashes and shudders its victim along its push, a Knockdown harder than a Shove, a teammate's harmless one not at all", () => {
    const kick = (outcome: 'Knockdown' | 'Shove', damage: number) => ({ type: 'KickLanded', attacker: 0, defender: 1, outcome, zone: 'torso', point, damage }) as const;
    const push = () => ({ x: 0, z: 1 });
    const down = strikesOf(10, [kick('Knockdown', 5)], undefined, push).get(1)!;
    const shove = strikesOf(10, [kick('Shove', 1)], undefined, push).get(1)!;
    expect(down).toMatchObject({ x: 0, z: 1 });
    expect(down.flash).toBeGreaterThan(shove.flash);
    expect(down.shudder).toBeGreaterThan(shove.shudder);
    expect(shove.flash).toBeGreaterThan(0);
    expect(strikesOf(10, [kick('Knockdown', 0)], undefined, push).size).toBe(0);
    // A blade's Hit on the same Tick keeps its strike, whichever came first.
    for (const events of [[hit, kick('Shove', 1)], [kick('Shove', 1), hit]]) expect(strikesOf(10, events, undefined, push).get(1)).toEqual(strikesOf(10, [hit], undefined).get(1));
  });
});
