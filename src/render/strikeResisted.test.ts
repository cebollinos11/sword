/** A resisted Knockdown (Buckler Rim) flashes its Fighter gold, brighter than a Hit, and gives a Kick (which has no strike of its own) one. */
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim';
import { soundCues } from '../audio/cues';
import { strikeLook, strikesOf } from './strike';

const point = { x: 0, y: 1, z: 0 };
const hit: SimEvent = { type: 'Hit', attacker: 0, defender: 1, direction: 'Overhead', zone: 'torso', point, bladeSpeed: 8, head: true, heavy: true, damage: 20 } as SimEvent;
const resisted: SimEvent = { type: 'KnockdownResisted', fighter: 1, point };

describe('a resisted Knockdown', () => {
  it('turns its blow\'s flash gold, and brighter', () => {
    const white = strikesOf(10, [hit], undefined).get(1)!;
    const gold = strikesOf(10, [hit, resisted], undefined).get(1)!;
    expect(strikeLook(white, 10, 0)).toMatchObject({ gold: false });
    expect(strikeLook(gold, 10, 0).gold).toBe(true);
    expect(strikeLook(gold, 10, 0).flash).toBeGreaterThan(strikeLook(white, 10, 0).flash);
  });

  it('flashes a Kick\'s victim gold too, though a Kick has no strike of its own', () => {
    const kick: SimEvent = { type: 'KickLanded', attacker: 0, defender: 1, outcome: 'Resisted', zone: 'torso', point, damage: 5 };
    expect(strikesOf(10, [kick], undefined).has(1)).toBe(false);
    expect(strikeLook(strikesOf(10, [kick, resisted], undefined).get(1)!, 10, 0).gold).toBe(true);
  });

  it('rings instead of thudding: a Resist cue, and no Knockdown cue for that Fighter', () => {
    const sounds = (events: SimEvent[]) => soundCues(events).map((c) => c.sound);
    expect(sounds([hit])).toContain('Knockdown');
    expect(sounds([hit, resisted])).toContain('Resist');
    expect(sounds([hit, resisted])).not.toContain('Knockdown');
  });
});
