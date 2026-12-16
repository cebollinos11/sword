import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../../tuning';
import { createMatch } from '../match';
import { delverFloor } from './generate';
import { GALLERY_FLOOR_PIECES, galleryFloors, galleryFloorTuning, setPieceOf } from './plan';
import { floorArenaName, floorOf, parseFloorArena } from './world';

const tuning = loadTuningData();

describe('the Set Piece Gallery (dev): every set piece one after another, over as few Floors as hold them', () => {
  const g = galleryFloorTuning(tuning.delver.floor);
  const all = ['cross', 'uphill', 'spiral', ...tuning.delver.floor.drawnRooms.map((r) => r.name)];
  const floors = galleryFloors(tuning.delver.floor);
  const piecesOf = (floor: number) => galleryFloorTuning(tuning.delver.floor, floor).gallery!.pieces.flatMap((p) => (p ? [p.room ?? p.kind] : []));
  const wanted = piecesOf(1);

  it('shares every set piece and every drawn room out once, in order, at most GALLERY_FLOOR_PIECES a Floor, as evenly as that allows', () => {
    expect(floors).toBe(Math.ceil(all.length / GALLERY_FLOOR_PIECES));
    const per = Array.from({ length: floors }, (_, k) => piecesOf(k + 1));
    expect(per.flat()).toEqual(all);
    for (const p of per) expect(p.length).toBeLessThanOrEqual(GALLERY_FLOOR_PIECES);
    expect(Math.max(...per.map((p) => p.length)) - Math.min(...per.map((p) => p.length))).toBeLessThanOrEqual(1);
    expect(() => galleryFloorTuning(tuning.delver.floor, floors + 1)).toThrow(/Set Piece Gallery/);
  });

  it.each([1, 2])('seed %i deals the last gallery Floor that passes the judge with its pieces', (seed) => {
    const f = delverFloor(tuning, seed, floors, { gallery: true });
    expect(f.judgement.reasons).toEqual([]);
    const got = f.plan.halls.flatMap((h) => {
      const sp = setPieceOf(h);
      return sp === 'room' && h.feature?.kind === 'room' ? [h.feature.name] : sp ? [sp] : [];
    });
    expect(got).toEqual(piecesOf(floors));
  });

  it("wants its first Floor's pieces once, in order, on a path of neighbouring cells", () => {
    const { path, pieces } = g.gallery!;
    expect(pieces.flatMap((p) => (p ? [p.room ?? p.kind] : []))).toEqual(all.slice(0, wanted.length));
    // And its Prisoner Hall, a leaf off the first turn (docs/plans/prisoner.md, Stage 2).
    expect(path.length + 1).toBe(g.rooms);
    expect(g.gallery!.prisoner).toEqual({ from: g.cols, cell: g.cols - 1 });
    expect(path[g.cols]).toBe(2 * g.cols - 1);
    expect(pieces[g.cols]).toBeNull();
    expect(pieces[0]).toBeNull();
    expect(pieces[1]).toBeNull();
    expect(pieces[pieces.length - 1]).toBeNull();
    for (let k = 1; k < path.length; k++) {
      const [a, b] = [path[k - 1]!, path[k]!];
      expect(Math.abs((a % g.cols) - (b % g.cols)) + Math.abs(Math.floor(a / g.cols) - Math.floor(b / g.cols))).toBe(1);
    }
    expect(galleryFloorTuning(tuning.delver.floor)).toBe(g);
  });

  it.each([1, 2, 3, 4, 5, 6])('seed %i deals a Floor that passes the judge, each set piece in its Hall, the Entrance first, the Stairs last of the path and the Prisoner Hall after it', (seed) => {
    const f = delverFloor(tuning, seed, 1, { gallery: true });
    expect(f.judgement.reasons).toEqual([]);
    const { plan } = f;
    expect(plan.gallery).toBe(true);
    expect(plan.entrance).toBe(0);
    expect(plan.stairs).toBe(plan.halls.length - 2);
    // The Prisoner Hall: the last Hall, a leaf off the main path joined to the path's first turn, its cage and guard post marked.
    const prisoner = plan.halls.length - 1;
    expect(plan.halls[prisoner]!.kind).toBe('Prisoner');
    expect(plan.mainPath).not.toContain(prisoner);
    expect(plan.passages.filter((p) => p.a === prisoner || p.b === prisoner).map((p) => (p.a === prisoner ? p.b : p.a))).toEqual([g.gallery!.prisoner!.from]);
    expect(plan.markers.prisoners?.map((pr) => pr.hall)).toEqual([prisoner]);
    expect(plan.halls[plan.stairs]!.kind).toBe('Stairs');
    expect(plan.passages.filter((p) => p.loop)).toEqual([]);
    const got = plan.halls.flatMap((h) => {
      const sp = setPieceOf(h);
      return sp === 'room' && h.feature?.kind === 'room' ? [h.feature.name] : sp ? [sp] : [];
    });
    expect(got).toEqual(wanted);
    // The set pieces hold Warbands; the plain Halls are Empty.
    for (const h of plan.halls) if (setPieceOf(h)) expect(h.kind).toBe('Fight');
  });

  it("is named apart from a Run's Floor, and built from its name alone", () => {
    const name = floorArenaName(9, 1, true);
    expect(name).toBe('battle:delver1g9');
    expect(parseFloorArena(name)).toEqual({ seed: 9, floor: 1, gallery: true });
    expect(parseFloorArena(floorArenaName(9, 1))).toEqual({ seed: 9, floor: 1, gallery: false });
    expect(floorOf(tuning, name)!.plan.gallery).toBe(true);
    expect(floorOf(tuning, floorArenaName(9, 1))!.plan.gallery).toBeUndefined();
  });

  it('a gallery Run is its Floors', () => {
    const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0], humans: 1, players: [0], delverGallery: true });
    expect(m.arena).toMatch(/^battle:delver1g\d+$/);
    expect(m.delver!.floors).toBe(floors);
    expect(() => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, arena: 'gen:greybox:4242', teams: [0], delverGallery: true, delverStart: 2 })).toThrow(/Set Piece Gallery/);
  });
});
