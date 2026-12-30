import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { DOOR_LANE, GALLERY_DEPTH } from './dims';
import { noBigRooms, noRooms, noVastBoth } from './flat.testdata';
import { delverFloor } from './index';
import { arenaTuning, floorArenaName } from './world';
import { deployWarbands } from './warbands';
import { planFloor, type DelverHall, type FloorPlan } from './plan';
import { floorTuningOf, isBossFloor, tierOf } from './troops';

/** docs/plans/delver-big-rooms.md: vast halls over 2 x 2 cells, and height features in every great hall. */
const shipped = loadTuningData();
/** A gallery and a pit at once in every vast hall that has room for both. */
const both: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, great: { ...shipped.delver.floor.great, vast: { ...shipped.delver.floor.great.vast!, percent: [100], both: [100], posts: [2] } } } } };
/** Two extra Warbands in every vast hall, whatever ships. */
const crowded: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, great: { ...shipped.delver.floor.great, vast: { ...shipped.delver.floor.great.vast!, posts: [2] } } } } };
const only = (kind: 'split' | 'pit' | 'gallery'): TuningData => {
  const { floor } = shipped.delver;
  const great = { ...floor.great, vast: { percent: [100], half: floor.great.vast!.half }, features: { percent: 100, bossPercent: 100, weights: { split: 0, pit: 0, gallery: 0, [kind]: 1 } } };
  return { ...shipped, delver: { ...shipped.delver, floor: { ...floor, great } } };
};
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const plans = (t: TuningData, floors: readonly number[], seeds = 30): FloorPlan[] => floors.flatMap((f) => Array.from({ length: seeds }, (_, k) => planOf(t, k + 1, f)));
const great = (list: readonly FloorPlan[]): DelverHall[] => list.flatMap((p) => p.halls.filter((h) => h.great));
const wide = (h: DelverHall) => [h.rect.x1 - h.rect.x0, h.rect.z1 - h.rect.z0] as const;

describe('big rooms', () => {
  it('a Floor has a vast hall at times, one at most and never the Boss Hall, at least 40 m a side', () => {
    const list = plans(shipped, [1, 3, 5, 8]);
    const vasts = list.map((p) => p.halls.filter((h) => h.cells.length === 4));
    expect(vasts.filter((v) => v.length > 0).length).toBeGreaterThan(list.length / 5);
    expect(vasts.filter((v) => v.length > 0).length).toBeLessThan((list.length * 3) / 4);
    for (const v of vasts) {
      expect(v.length).toBeLessThanOrEqual(1);
      for (const h of v) {
        expect(h.great).toBe(true);
        expect(h.kind).not.toBe('Boss');
        expect(Math.min(...wide(h))).toBeGreaterThanOrEqual(39);
      }
    }
  });

  it('half the great halls or more have a split, a pit or a gallery; without the tuning none has', () => {
    const high = (h: DelverHall) => h.gallery !== undefined || h.feature?.kind === 'split' || h.feature?.kind === 'pit';
    const now = great(plans(shipped, [1, 3, 5, 8]));
    expect(now.filter(high).length).toBeGreaterThan(now.length / 2);
    const before = great(plans(noRooms(noBigRooms(shipped)), [1, 3, 5, 8]));
    expect(before.length).toBeGreaterThan(0);
    expect(before.filter(high)).toEqual([]);
    expect(before.every((h) => h.cells.length === 2)).toBe(true);
  });

  it('a split runs down a great hall, its long sides on the sunken aisles, and never stands in a vast one', () => {
    const splits = great(plans(only('split'), [1, 5, 8])).filter((h) => h.feature?.kind === 'split');
    expect(splits.length).toBeGreaterThan(10);
    for (const h of splits) {
      expect(h.cells.length).toBe(2);
      expect(h.feature!.kind === 'split' && h.feature!.axis).toBe(wide(h)[0] > wide(h)[1] ? 'z' : 'x');
    }
  });

  it("a gallery's strip keeps every doorway on the floor clear: none within its depth of a corner it fills", () => {
    let checked = 0;
    for (const p of plans(only('gallery'), [1, 5, 8]))
      p.halls.forEach((h, k) => {
        if (!h.great || !h.gallery) return;
        const walls = [h.gallery.side, ...(h.gallery.wrap?.walls ?? [])];
        const strips = [h.gallery.deck, h.gallery.ramp, ...(h.gallery.wrap?.decks ?? [])];
        for (const q of p.passages)
          for (const [hall, side, piece] of [[q.a, q.sideA, q.pieces[0]!], [q.b, q.sideB, q.pieces[q.pieces.length - 1]!]] as const) {
            if (hall !== k || walls.includes(side)) continue;
            checked++;
            const r = h.rect;
            const lane = side === 'n' ? { ...piece.rect, z0: r.z1 - DOOR_LANE, z1: r.z1 } : side === 's' ? { ...piece.rect, z0: r.z0, z1: r.z0 + DOOR_LANE } : side === 'e' ? { ...piece.rect, x0: r.x1 - DOOR_LANE, x1: r.x1 } : { ...piece.rect, x0: r.x0, x1: r.x0 + DOOR_LANE };
            for (const s of strips) expect(s.x0 < lane.x1 && lane.x0 < s.x1 && s.z0 < lane.z1 && lane.z0 < s.z1, `seed ${p.seed} Floor ${p.floor} ${h.id} (${GALLERY_DEPTH} m strip)`).toBe(false);
          }
      });
    expect(checked).toBeGreaterThan(20);
  });

  it('a great pit has columns on its floor', () => {
    const pits = great(plans(only('pit'), [1, 5])).filter((h) => h.feature?.kind === 'pit');
    expect(pits.filter((h) => h.cells.length === 4).length).toBeGreaterThan(5);
    for (const h of pits.filter((o) => o.cells.length === 4)) expect(h.pillars.length).toBeGreaterThanOrEqual(8);
  });

  it('a vast hall may have a gallery round a pit: its Deck a level over the rim, the rim as wide again before it', () => {
    const halls = great(plans(both, [1, 5, 8])).filter((h) => h.gallery && h.feature);
    expect(halls.length).toBeGreaterThan(30);
    for (const h of halls) {
      const f = h.feature!;
      expect(h.cells.length).toBe(4);
      if (f.kind !== 'pit') throw new Error(f.kind);
      expect([h.gallery!.base, h.gallery!.y, f.rim]).toEqual([h.y + f.depth, h.y + f.depth + 2, h.y + f.depth]);
      expect(f.pit).toEqual({ x0: h.rect.x0 + 8, z0: h.rect.z0 + 8, x1: h.rect.x1 - 8, z1: h.rect.z1 - 8 });
    }
    expect(great(plans(noVastBoth(shipped), [1, 5, 8])).filter((h) => h.gallery && h.feature)).toEqual([]);
  });

  it('a vast hall is mostly a Fight, with Warbands apart and on more than one height; each extra one is always there', () => {
    let [vasts, fights, extras, tall] = [0, 0, 0, 0];
    for (const p of plans(crowded, [1, 5, 8])) {
      p.halls.forEach((h, k) => {
        if (h.cells.length !== 4) return;
        vasts++;
        const posts = p.markers.posts.filter((o) => o.hall === k);
        if (h.kind === 'Fight') fights++;
        extras += posts.filter((o) => o.extra).length;
        if (new Set(posts.map((o) => o.y)).size > 1) tall++;
        for (const [n, o] of posts.entries()) for (const q of posts.slice(n + 1)) expect(Math.hypot(o.x - q.x, o.z - q.z)).toBeGreaterThanOrEqual(12);
      });
      for (const o of p.markers.posts) if (o.extra) expect(p.halls[o.hall]!.cells.length).toBe(4);
    }
    expect(fights).toBeGreaterThan(vasts * 0.75);
    expect(extras).toBeGreaterThan(vasts);
    expect(tall).toBeGreaterThan(vasts / 2);
    let [checked, onDeck] = [0, 0];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const d = delverFloor(both, seed, 5);
      const crowd = deployWarbands(arenaTuning(both, floorArenaName(seed, 5)), d.plan, d.field, seed, 5, 1);
      d.plan.markers.posts.forEach((o, k) => {
        if (!o.extra) return;
        checked++;
        expect(crowd.warbands!.post).toContain(k);
        const g = d.plan.halls[o.hall]!.gallery;
        if (!g || o.y !== g.y) return;
        // One on a Deck, a wrap's too, stands in a column along it, nobody over its edge.
        onDeck++;
        const decks = [g.deck, ...(g.wrap?.decks ?? [])];
        crowd.squad.forEach((q, i) => {
          if (q !== crowd.warbands!.post.indexOf(k)) return;
          expect(decks.some((r) => crowd.x[i]! >= r.x0 && crowd.x[i]! <= r.x1 && crowd.z[i]! >= r.z0 && crowd.z[i]! <= r.z1), `seed ${seed} post ${k}`).toBe(true);
        });
      });
    }
    expect(checked).toBeGreaterThan(5);
    expect(onDeck).toBeGreaterThan(1);
  });

  it('Floors whose vast halls all have both pass the judge', () => {
    for (const floor of [1, 5, 8]) for (const seed of [1, 2, 3]) expect(delverFloor(both, seed, floor).judgement.reasons).toEqual([]);
  });

  for (const kind of ['split', 'pit', 'gallery'] as const)
    it(`Floors whose great halls all want a ${kind} pass the judge`, () => {
      for (const floor of [1, 3, 5]) for (const seed of [1, 2, 3]) expect(delverFloor(only(kind), seed, floor).judgement.reasons).toEqual([]);
    });
});
