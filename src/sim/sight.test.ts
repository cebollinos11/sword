import { describe, expect, it } from 'vitest';
import { loadTuningData, type ArenaGeometry, type WalkSurface, type WallSegment } from '../tuning';
import { COVER_LOW } from './delver/dims';
import { EYES, gapBetween, inView, riseTo, seesBody, SHOULDERS, type SightBody } from './sight';

const tuning = loadTuningData();
const { skeleton, fighter } = tuning;

const floor = (id: string, x0: number, z0: number, x1: number, z1: number, y: number): WalkSurface => ({ id, points: [{ x: x0, y, z: z0 }, { x: x1, y, z: z0 }, { x: x1, y, z: z1 }, { x: x0, y, z: z1 }] });
const wall = (z: number, bottom: number, top: number): WallSegment => ({ id: `w${z}`, a: { x: -10, z }, b: { x: 10, z }, bottom, top });
const arena = (walls: WallSegment[], walk: WalkSurface[] = [floor('floor', -20, -20, 20, 20, 0)]): ArenaGeometry => ({ name: 'test', walk, walls, spawns: [], jumpLinks: false });
const body = (z: number, y = 0, tall = 1, crouch = 0): SightBody => ({ x: 0, y, z, tall, low: crouch * fighter.crouchDepth });
const sees = (a: ArenaGeometry, from: SightBody, to: SightBody, doors: WallSegment[] = []) => seesBody(a, doors, from, to);

describe('what a Soldier sees (eyes to shoulders)', () => {
  it('has the skeleton\'s eyes and shoulders', () => {
    const { pelvisHeight, spine, neck, headRadius } = skeleton;
    expect(EYES).toBeCloseTo(pelvisHeight + spine + neck + headRadius, 6);
    expect(SHOULDERS).toBeCloseTo(pelvisHeight + spine, 6);
  });

  it('sees over waist-high cover a body standing behind it, not one crouched there; a tall wall hides both', () => {
    const low = arena([wall(8, 0, COVER_LOW)]);
    expect(sees(low, body(0), body(9))).toBe(true);
    expect(sees(low, body(0), body(9, 0, 1, 1))).toBe(false);
    // From high ground, or right up to it, the crouch does not help.
    expect(sees(low, body(0, 4), body(9, 0, 1, 1))).toBe(true);
    expect(sees(low, body(7.5), body(9, 0, 1, 1))).toBe(true);
    expect(sees(arena([wall(8, 0, 3)]), body(0), body(9))).toBe(false);
  });

  it('counts both Sizes: a small body is hidden where a tall one shows, and a small Soldier sees less', () => {
    const a = arena([wall(8, 0, 1.4)]);
    expect(sees(a, body(0), body(9, 0, 1.1))).toBe(true);
    expect(sees(a, body(0), body(9, 0, 0.85))).toBe(false);
    expect(sees(a, body(7), body(9))).toBe(true);
    expect(sees(a, body(7, 0, 0.8), body(9))).toBe(false);
  });

  it('sees under a lintel and through no shut Door', () => {
    expect(sees(arena([wall(8, 3, 6)]), body(0), body(9))).toBe(true);
    // Too high over it to see under it.
    expect(sees(arena([wall(4, 3, 6)]), body(0, 4), body(9))).toBe(false);
    expect(sees(arena([]), body(0), body(9), [wall(8, 0, 3)])).toBe(false);
  });

  it('looks up and down a ledge, both ways, but not through its floor', () => {
    // A 4 m ledge from z 6 on, its face a Wall.
    const ledge = arena([wall(6, 0, 4)], [floor('floor', -20, -20, 20, 6, 0), floor('ledge', -20, 6, 20, 20, 4)]);
    expect(sees(ledge, body(-4), body(6.5, 4))).toBe(true);
    expect(sees(ledge, body(6.5, 4), body(-4))).toBe(true);
    // Far back from the edge, or right under it: hidden both ways.
    expect(sees(ledge, body(14, 4), body(4))).toBe(false);
    expect(sees(ledge, body(5), body(14, 4))).toBe(false);
  });

  it('sees nothing through a Deck overhead, which has no Walls', () => {
    const deck = arena([], [floor('floor', -20, -20, 20, 20, 0), floor('deck', -5, -5, 5, 5, 3)]);
    expect(sees(deck, body(0), body(1, 3))).toBe(false);
    expect(sees(deck, body(1, 3), body(0))).toBe(false);
    expect(sees(deck, body(-15), body(-4.5, 3))).toBe(true);
  });

  it('the view cone and its reach are measured straight, up and down too', () => {
    const rules = { sight: 16, sightCone: 120, sense: 0 };
    const looks = (from: SightBody, to: SightBody) => inView(rules, from.x, from.z, 0, to.x, to.z, true, riseTo(from, to));
    expect(riseTo(body(0), body(9))).toBe(0);
    expect(looks(body(0), body(8, 4))).toBe(true);
    expect(looks(body(0, 4), body(8))).toBe(true);
    // Nearly overhead, or underfoot: outside the 120° cone, as it would be to the sides.
    expect(looks(body(0), body(1, 4))).toBe(false);
    expect(looks(body(0, 4), body(1))).toBe(false);
    expect(looks(body(0), body(15.5))).toBe(true);
    expect(looks(body(0), body(15.5, 7))).toBe(false);
  });

  it('two bodies have a gap in height only once one is clear over the other', () => {
    expect(gapBetween(body(0), body(1, 1))).toBe(0);
    expect(gapBetween(body(0), body(1, 3))).toBeCloseTo(3 - EYES, 6);
    expect(gapBetween(body(0, 3), body(1))).toBeCloseTo(3 - EYES, 6);
  });
});
