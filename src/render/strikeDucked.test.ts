/** A Special ducked (`Ducked`) flashes its Fighter mint for a moment, with no shudder, and sounds. */
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim';
import { soundCues } from '../audio/cues';
import { NO_STRIKE, strikeLook, strikesOf } from './strike';

const point = { x: 0, y: 1, z: 0 };
const ducked: SimEvent = { type: 'Ducked', fighter: 1, by: 0, point };
const hit = { type: 'Hit', attacker: 2, defender: 1, direction: 'Overhead', zone: 'torso', point, bladeSpeed: 8, head: true, heavy: false, damage: 20 } as SimEvent;

describe('a Special ducked', () => {
  it('flashes who ducked it, and is over within half a second', () => {
    const strikes = strikesOf(10, [ducked], undefined);
    expect([...strikes.keys()]).toEqual([1]);
    const look = strikeLook(strikes.get(1)!, 10, 0.3);
    expect(look).toMatchObject({ ducked: true, gold: false, offset: { x: 0, y: 0, z: 0 } });
    expect(look.flash).toBeGreaterThan(0.5);
    expect(strikeLook(strikes.get(1)!, 40, 0.3)).toBe(NO_STRIKE);
  });

  it('gives way to a blow on the same Tick, whichever comes first', () => {
    for (const events of [[hit, ducked], [ducked, hit]]) expect(strikeLook(strikesOf(10, events, undefined).get(1)!, 10, 0).ducked).toBeUndefined();
  });

  it('sounds where it was ducked', () => {
    expect(soundCues([ducked])).toEqual([{ sound: 'Ducked', fighter: 1, at: point }]);
  });
});
