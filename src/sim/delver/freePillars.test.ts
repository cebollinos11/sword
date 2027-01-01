/**
 * Free Brushes, Stage 6 (docs/plans/free-brushes.md): octagonal and diamond pillars, and cover pieces (short Walls at 45°) in their place. The
 * plan's rules (the same squares as square pillars, each piece's line off the fields' dots), the Map Source they make, the compiler's pillar
 * (a free Platform to its Enclosure's ceiling lays no top and stands its faces to it), and pins of shipped Floors that hold them.
 */
import { describe, expect, it } from 'vitest';
import { compileDraft, mapFileText } from '../../map/compile';
import { withOutline, type Brush } from '../../map/source';
import { loadTuningData, type TuningData } from '../../tuning';
import { hashValue } from '../hash';
import { COVER_HALF, COVER_HIGH, COVER_LOW, MARKER_KEEP, OCTAGON_CUT, WALL_GAP } from './dims';
import { noThemes, everyFloorRests, noFreeHalls, noFreePillars, noRooms, rarePits } from './flat.testdata';
import { delverFloor, judgeAttempt, planFloor } from './index';
import { coverId, floorSource, pillarId, pillarOutline } from './source';
import { floorTuningOf } from './troops';
import type { DelverHall, FloorPlan } from './plan';

const shipped = noThemes(rarePits(loadTuningData()));
/** Every pillared Hall in mode `mode`: pillars on every Hall that may take them, of one shape or all cover. */
const forced = (mode: 'square' | 'octagon' | 'diamond' | 'cover', t: TuningData = shipped): TuningData => {
  const p = t.delver.floor.pillars;
  const pillars = { ...p, percent: 100, shapes: { square: [mode === 'square' ? 1 : 0], octagon: [mode === 'octagon' ? 1 : 0], diamond: [mode === 'diamond' ? 1 : 0] }, cover: { percent: [mode === 'cover' ? 100 : 0], highPercent: 50 } };
  return { ...t, delver: { ...t.delver, floor: { ...t.delver.floor, pillars } } };
};
const plan = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
// Floor 1 of seed 1 holds the pillared Hall the tests below look for, dealt without the octagonal Halls (Stage 11a), whose weight moves the picked shapes.
const CASES = [[1, 1], [2, 4], [3, 5], [4, 7], [5, 8], [6, 1], [7, 4], [8, 7]] as const;

describe('free pillars and cover in the plan', () => {
  it('takes no Stage 6 pick with the knobs off: a Floor is the one before byte for byte', () => {
    const off = noFreePillars(shipped);
    for (const [seed, floor] of CASES) {
      const p = plan(off, seed, floor);
      expect(p.halls.some((h) => h.pillarShape || h.cover || h.layout === 'cover')).toBe(false);
      // Square only, with cover at 0, plans the same as the knobs off.
      const sq = forced('square', off);
      const q = plan({ ...sq, delver: { ...sq.delver, floor: { ...sq.delver.floor, pillars: { ...sq.delver.floor.pillars, percent: off.delver.floor.pillars.percent } } } }, seed, floor);
      expect(JSON.stringify(q)).toBe(JSON.stringify(p));
    }
  });

  it('gives a shape the same squares as square pillars, and the Hall its shape on every pillar', () => {
    for (const shape of ['octagon', 'diamond'] as const)
      for (const [seed, floor] of CASES) {
        const sq = plan(forced('square'), seed, floor);
        const fr = plan(forced(shape), seed, floor);
        expect(fr.halls.map((h) => h.pillars)).toEqual(sq.halls.map((h) => h.pillars));
        // A pit's corner columns are part of it, always square.
        for (const h of fr.halls) expect(h.pillarShape).toBe(h.pillars.length > 0 && h.feature?.kind !== 'pit' ? shape : undefined);
      }
  });

  it('stands cover pieces on their squares: 45°, off the dots, waist high or tall, the squares WALL_GAP inside the walls and clear of the centre and lanes', () => {
    let pieces = 0;
    const tops = new Set<number>();
    for (const [seed, floor] of CASES) {
      const p = plan(forced('cover'), seed, floor);
      for (const h of p.halls) {
        if (h.layout !== 'cover') {
          expect(h.cover).toBeUndefined();
          continue;
        }
        expect(h.pillarShape).toBeUndefined();
        expect(h.cover!.length).toBe(h.pillars.length);
        h.cover!.forEach((c, n) => {
          const q = h.pillars[n]!;
          pieces++;
          tops.add(c.top - h.y);
          expect([q.x1 - q.x0, q.z1 - q.z0]).toEqual([2 * COVER_HALF, 2 * COVER_HALF]);
          // Corner to corner of its square, so 45°; its line x - z or x + z an odd metre, so 0.7 m off every dot.
          expect([Math.min(c.a.x, c.b.x), Math.max(c.a.x, c.b.x), Math.min(c.a.z, c.b.z), Math.max(c.a.z, c.b.z)]).toEqual([q.x0, q.x1, q.z0, q.z1]);
          const k = c.a.z < c.b.z === c.a.x < c.b.x ? c.a.x - c.a.z : c.a.x + c.a.z;
          expect(Math.abs(k % 2)).toBe(1);
          expect(q.x0 - h.rect.x0).toBeGreaterThanOrEqual(WALL_GAP);
          expect(h.rect.x1 - q.x1).toBeGreaterThanOrEqual(WALL_GAP);
          expect(q.z0 - h.rect.z0).toBeGreaterThanOrEqual(WALL_GAP);
          expect(h.rect.z1 - q.z1).toBeGreaterThanOrEqual(WALL_GAP);
          const apart = Math.max(q.x0 - (h.cx + MARKER_KEEP), h.cx - MARKER_KEEP - q.x1, q.z0 - (h.cz + MARKER_KEEP), h.cz - MARKER_KEEP - q.z1);
          expect(apart).toBeGreaterThanOrEqual(0);
        });
      }
    }
    expect(pieces).toBeGreaterThan(10);
    expect([...tops].sort()).toEqual([COVER_LOW, COVER_HIGH].sort());
  });

  it('passes the judge with every pillared Hall octagonal, diamond or cover', { timeout: 60_000 }, () => {
    const squares = CASES.slice(0, 4).map(([seed, floor]) => judgeAttempt(forced('square'), plan(forced('square'), seed, floor)));
    for (const mode of ['octagon', 'diamond', 'cover'] as const)
      for (const [k, [seed, floor]] of CASES.slice(0, 4).entries()) {
        const t = forced(mode);
        const p = plan(t, seed, floor);
        const sq = squares[k]!;
        // Whatever the judge says of the square Floor, it says of this one (a pillar's shape only narrows it).
        expect(judgeAttempt(t, p).reasons.filter((r) => !sq.reasons.includes(r.replace(/cover/g, 'pillar')))).toEqual([]);
      }
  });

  it('refuses a cover piece on the dots', () => {
    const t = noFreeHalls(forced('cover'));
    const p = plan(t, 1, 1);
    const h = p.halls.findIndex((x) => x.cover);
    expect(h).toBeGreaterThanOrEqual(0);
    const hall = p.halls[h]!;
    const moved: DelverHall = { ...hall, cover: hall.cover!.map((c, n) => (n === 0 ? { ...c, a: { x: c.a.x + 1, z: c.a.z }, b: { x: c.b.x + 1, z: c.b.z } } : c)) };
    const bad: FloorPlan = { ...p, halls: p.halls.map((x, k) => (k === h ? moved : x)) };
    expect(judgeAttempt(t, bad).reasons).toContain(`shapes: ${coverId(hall, 0)} has a Wall on the field's dots`);
  });
});

describe('free pillars and cover in the Map Source and the compiled map', () => {
  it('writes an octagon or a diamond as a free Platform to the roof in the square, and cover as a free-standing Wall', () => {
    const q = { x0: -1, z0: 3, x1: 1, z1: 5 };
    const c = OCTAGON_CUT;
    expect(pillarOutline(q, 'diamond')).toEqual([{ x: 0, z: 3 }, { x: 1, z: 4 }, { x: 0, z: 5 }, { x: -1, z: 4 }]);
    expect(pillarOutline(q, 'octagon')).toEqual([{ x: -1 + c, z: 3 }, { x: 1 - c, z: 3 }, { x: 1, z: 3 + c }, { x: 1, z: 5 - c }, { x: 1 - c, z: 5 }, { x: -1 + c, z: 5 }, { x: -1, z: 5 - c }, { x: -1, z: 3 + c }]);
    for (const mode of ['octagon', 'cover'] as const) {
      const p = plan(noFreeHalls(forced(mode)), 1, 1);
      const h = p.halls.find((x) => x.pillars.length > 0)!;
      const s = floorSource(p, shipped.battle.field.size);
      h.pillars.forEach((rect, n) => {
        if (mode === 'cover') {
          const c0 = h.cover![n]!;
          expect(s.brushes.find((b) => b.id === coverId(h, n))).toEqual({ kind: 'wall', id: coverId(h, n), a: c0.a, b: c0.b, bottom: h.y - 1, top: c0.top, material: 'stone' });
        } else expect(s.brushes.find((b) => b.id === pillarId(h, n))).toEqual({ kind: 'platform', id: pillarId(h, n), rect, outline: pillarOutline(rect, 'octagon'), top: h.top, material: 'stone' });
      });
    }
  });

  it('cuts a free floor laid after a pillar under its top, whatever the order, and refuses floor under its Hall beneath it, as a Block', () => {
    const p = plan(noFreeHalls(forced('octagon')), 1, 1);
    const h = p.halls.find((x) => x.pillars.length > 0)!;
    const s = floorSource(p, shipped.battle.field.size);
    const q = h.pillars[0]!;
    const [mx, mz] = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
    // A free Deck 1 m over the Hall's floor across the pillar, after it in paint order: no floor of it inside the pillar.
    const sq = [{ x: q.x0 - 1, z: q.z0 - 1 }, { x: q.x1 + 1, z: q.z0 - 1 }, { x: q.x1 + 1, z: q.z1 + 1 }, { x: q.x0 - 1, z: q.z1 + 1 }];
    const deck = withOutline({ kind: 'deck', id: 'late-deck', rect: q, y: h.y + 2 } as Brush & { kind: 'deck' }, sq) as Brush;
    const d = compileDraft({ ...s, levels: [...new Set([...s.levels, h.y + 2])].sort((a, b) => a - b), brushes: [...s.brushes, deck] }, shipped.battle);
    const deckWalk = d.map.walk.filter((_, i) => d.surfaceBrush[i] === 'late-deck');
    expect(deckWalk.length).toBeGreaterThan(0);
    const inside = (pts: readonly { x: number; z: number }[]) => pts.every((a, i) => { const b = pts[(i + 1) % pts.length]!; return (b.x - a.x) * (mz - a.z) - (b.z - a.z) * (mx - a.x) > 0; });
    expect(deckWalk.some((w) => inside(w.points))).toBe(false);
    // A floor under the Hall's floor beneath the pillar is refused (only the abyss may lie there).
    const under: Brush = { kind: 'floor', id: 'under', rect: q, y: h.y - 2 };
    expect(() => compileDraft({ ...s, levels: [...new Set([...s.levels, h.y - 2])].sort((a, b) => a - b), brushes: [...s.brushes.slice(0, 1), under, ...s.brushes.slice(1)] }, shipped.battle)).toThrow(/only deadly ground may lie under an Enclosure's floor beneath a pillar/);
  });

  it('compiles a free pillar as a Block in its Hall: no top of its own, the roof whole over it, faces from under the floor to the roof', () => {
    const p = plan(noFreeHalls(forced('octagon')), 1, 1);
    const h = p.halls.find((x) => x.pillars.length > 0)!;
    const s = floorSource(p, shipped.battle.field.size);
    const d = compileDraft(s, shipped.battle);
    const id = pillarId(h, 0);
    expect(d.surfaceBrush.includes(id)).toBe(false);
    expect(d.warnings.filter((w) => w.brush === id)).toEqual([]);
    const faces = d.map.walls.filter((_, i) => d.wallBrush[i] === id);
    expect(faces.length).toBe(8);
    for (const w of faces) expect([w.bottom, w.top]).toEqual([h.y - 1, h.top]);
    // The faces lie on the octagon's sides.
    const corners = pillarOutline(h.pillars[0]!, 'octagon');
    for (const w of faces) expect(corners.some((c) => c.x === w.a.x && c.z === w.a.z)).toBe(true);
    // The square under it is no floor; the Hall's roof stands whole over it.
    const roof = d.map.walk.filter((w) => w.roof && d.surfaceBrush[d.map.walk.indexOf(w)] === h.id);
    expect(roof.length).toBeGreaterThan(0);
  });
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold free pillars or cover, pinned at `DELVER_VERSION` 28 (seed 9's map hashes at 53: the last bit of a few corners, `detMath.ts`). */
const STAGE6_PINS: readonly { seed: number; floor: number; hash: string; plan: string; holds: [number, number, number] }[] = [
  { seed: 1, floor: 7, hash: 'd0822f6e', plan: 'c1a7f707', holds: [0, 1, 0] },
  { seed: 9, floor: 1, hash: '90091b6c', plan: '9df928c7', holds: [1, 0, 0] },
  { seed: 9, floor: 7, hash: '8de8fe98', plan: '3345b15f', holds: [1, 0, 1] },
  { seed: 13, floor: 8, hash: 'a57e0ea4', plan: 'daf2ba97', holds: [0, 0, 1] },
  { seed: 21, floor: 1, hash: '9d2998f0', plan: 'c1c3decc', holds: [0, 0, 1] },
];

describe('golden Delver Floors with free pillars and cover (Stage 6)', () => {
  const base = everyFloorRests(noRooms(shipped));
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, pillars: shipped.delver.floor.pillars } } };
  for (const { seed, floor, hash, plan: planHash, holds } of STAGE6_PINS) {
    it(`seed ${seed}, Floor ${floor}: ${holds[0]} octagonal, ${holds[1]} diamond and ${holds[2]} cover Halls, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(mapFileText(delverFloor(tuning, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      const count = (f: (h: DelverHall) => boolean) => a.plan.halls.filter(f).length;
      expect([count((h) => h.pillarShape === 'octagon'), count((h) => h.pillarShape === 'diamond'), count((h) => h.cover !== undefined)]).toEqual(holds);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan: planHash, attempts: 1 });
    });
  }
});
