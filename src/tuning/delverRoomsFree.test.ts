/**
 * Free Brushes in drawn rooms (docs/plans/free-brushes.md, Stage 5): the room file's rules for outlines, polylines and free Ramps, their frames,
 * their floor heights, their placing in a Hall, and the two showcase rooms (`rotunda`, `throne`) on generated Floors.
 */
import { describe, expect, it } from 'vitest';
import { framedRoom, framePoint, parseRoom, ROOM_FRAMES, roomFloorAt, serializeRoom, type DrawnRoom } from './delverRooms';
import { loadTuningData } from './index';
import { isFree, isFreeRamp, rampSlices, shiftBrush, stripFault, TWISTED_RISE } from '../map/source';
import { compileDraft } from '../map/compile';
import { roomStub } from '../map/room';
import { probeRoutes } from '../mapEditor/navProbe';
import { roomFeature } from '../sim/delver/geometry';
import { delverFloor } from '../sim/delver';
import { lavaShapesOf, onlySetPiece } from '../sim/delver/plan';
import { fullReveal } from '../sim/delver/reveal';
import { delverMapLayout } from '../play/floorMap';
import type { DelverMapStatus } from '../render/delverMapMarks';

const t = loadTuningData();
const f = t.delver.floor;
const parse = (raw: unknown) => parseRoom(raw, f.halfSize, f.passage);
const shipped = (name: string): DrawnRoom => f.drawnRooms.find((r) => r.name === name)!;
const raw = (name: string) => serializeRoom(shipped(name)) as Record<string, unknown> & { brushes: Record<string, unknown>[] };
/** `name`'s file with Brush `id` patched (`undefined` values taken out). */
const patched = (name: string, id: string, patch: Record<string, unknown>) => {
  const r = raw(name);
  return { ...r, brushes: r.brushes.map((b) => (b.id === id ? Object.fromEntries(Object.entries({ ...b, ...patch }).filter(([, v]) => v !== undefined)) : b)) };
};
const area = (p: readonly { x: number; z: number }[]) => p.reduce((s, v, k) => s + v.x * p[(k + 1) % p.length]!.z - p[(k + 1) % p.length]!.x * v.z, 0);

/** The ten rooms of 2026-12-22 (`tools/rooms/free-rooms.mjs`). */
const SECOND_SET = ['cauldrons', 'pinwheel', 'hourglass', 'fault', 'gauntlet', 'labyrinth', 'rampart', 'crescent', 'terraces', 'amphitheatre'];

describe('free Brushes in drawn rooms (free Brushes, Stage 5)', () => {
  it('parses the showcase rooms, their free Brushes off the even metres, and writes them back', () => {
    for (const name of ['rotunda', 'throne', 'helix', 'ruin', 'sunken', 'prow']) {
      const room = shipped(name);
      expect(room.brushes.some((b) => isFree(b))).toBe(true);
      expect(room.brushes.some((b) => isFreeRamp(b))).toBe(true);
      expect(parse(serializeRoom(room))).toEqual(room);
    }
    expect(shipped('rotunda').boss).toBe(true);
  });

  it.each([
    ['a lava Hazard on another outline than its Hole', () => patched('throne', 'lava-0', { rect: undefined, outline: [{ x: 4, z: 8 }, { x: 6, z: 8 }, { x: 5, z: 10 }] }), /same rect \(or outline\)/],
    ['a corner off the vertex step', () => patched('throne', 'dais', { rect: undefined, outline: [{ x: 0, z: 2.03 }, { x: 4, z: 6 }, { x: 0, z: 10 }, { x: -4, z: 6 }] }), /0\.0625 m grid/],
    ['a free Ramp steeper than MAX_SLOPE', () => patched('throne', 'steps', { hi: 2 }), /rises at most 0\.5 m a metre/],
    ['a free Ramp under the floor', () => patched('throne', 'steps', { lo: -1, hi: 1 }), /at or above the room's floor/],
    ['a free Brush outside the room', () => patched('throne', 'dais', { rect: undefined, outline: [{ x: 10, z: 10 }, { x: 15, z: 10 }, { x: 12, z: 13 }] }), /inside the room/],
    ['an outline in the centre\'s clear square (by its box)', () => patched('throne', 'dais', { rect: undefined, outline: [{ x: 3, z: -6 }, { x: 6, z: -8 }, { x: 6, z: -4 }] }), /CENTRE_CLEAR|from every Brush/],
  ])('refuses %s', (_why, make, reason) => {
    expect(() => parse(make())).toThrow(reason);
  });

  // A mirrored free Ramp's twisted slice is split along its other diagonal (its sides swap), so its height there differs, by under half its rise (one tread).
  it('keeps a free Brush whole in all 8 frames: outlines anticlockwise, free Ramps\' slices anticlockwise, the same floor at each turned point', () => {
    for (const name of ['rotunda', 'throne', 'helix', 'ruin', 'sunken', 'prow', ...SECOND_SET]) {
      const room = shipped(name);
      const [hw, hd] = room.half;
      for (const fr of ROOM_FRAMES) {
        const r = framedRoom(room, fr);
        for (const b of r.brushes) {
          if (isFree(b)) expect(area(b.outline)).toBeGreaterThan(0);
          if (isFreeRamp(b)) {
            for (const q of rampSlices(b)) expect(area(q)).toBeGreaterThan(0);
            // stripFault keeps the sides as they are (it swaps a strip that winds clockwise).
            const s = stripFault(b.left, b.right, b.lo, b.hi);
            expect('fault' in s ? s.fault : s.left).toEqual(b.left);
          }
        }
        expect(() => parse({ ...serializeRoom(r), half: [...r.half] })).not.toThrow();
        for (let x = -hw + 0.3; x < hw; x += 1.1)
          for (let z = -hd + 0.3; z < hd; z += 1.1) {
            const p = framePoint({ x, z }, fr);
            const a = roomFloorAt(room, x, z);
            const b = roomFloorAt(r, p.x, p.z);
            if (a === null || b === null) expect(b, `${name} frame ${fr} at (${x}, ${z})`).toBe(a);
            else expect(Math.abs(b - a), `${name} frame ${fr} at (${x}, ${z}): ${a} and ${b}`).toBeLessThan(fr >= 4 ? TWISTED_RISE / 2 : 1e-9);
          }
      }
    }
  });

  it('reads the floor on outlines and free Ramps', () => {
    const throne = shipped('throne');
    expect(roomFloorAt(throne, 0, 4.75)).toBe(1); // on the dais
    expect(roomFloorAt(throne, 0, 11)).toBeNull(); // in the moat, north of the dais
    expect(roomFloorAt(throne, 0, -8)).toBe(0); // the centre
    const steps = throne.brushes.find((b) => b.id === 'steps')!;
    if (!isFreeRamp(steps)) throw new Error('steps is a free Ramp');
    // Up its middle: from its foot (0 m) to its head (1 m), linearly (one planar slice).
    const [foot, head] = [(steps.left[0]!.z + steps.right[0]!.z) / 2, (steps.left[1]!.z + steps.right[1]!.z) / 2];
    expect(roomFloorAt(throne, 0, (foot + head) / 2)).toBeCloseTo(0.5, 9);
    const rotunda = shipped('rotunda');
    expect(roomFloorAt(rotunda, 12, 0)).toBe(2); // the east gallery
    expect(roomFloorAt(rotunda, 0, 12)).toBe(0); // the north doorway's alcove
    // The curved Ramp rises 0.25 m a slice: its middle line, halfway along each slice, within that slice's rise.
    const ramp = rotunda.brushes.find((b) => b.id === 'ramp-e')!;
    if (!isFreeRamp(ramp)) throw new Error('ramp-e is a free Ramp');
    const along = ramp.left.map((l, i) => ({ x: (l.x + ramp.right[i]!.x) / 2, z: (l.z + ramp.right[i]!.z) / 2 }));
    const ys = along.slice(1).map((p, i) => roomFloorAt(rotunda, (p.x + along[i]!.x) / 2, (p.z + along[i]!.z) / 2)!);
    ys.forEach((y, i) => {
      expect(y).toBeGreaterThan(0.25 * i);
      expect(y).toBeLessThan(0.25 * (i + 1));
    });
  });

  it('places its free Brushes in a Hall: moved corner by corner and raised, its lava by its pools\' boxes', () => {
    const room = shipped('throne');
    const rect = { x0: 21, z0: -35, x1: 49, z1: -7 };
    const placed = roomFeature('hall4', room, 3, rect, 6);
    const fr = framedRoom(room, 3);
    placed.brushes.forEach((b, i) => {
      const src = fr.brushes[i]!;
      expect(b.id).toBe(`hall4-${src.id}`);
      if (isFree(src)) expect((b as typeof src).outline).toEqual((shiftBrush(src, 35, -21) as typeof src).outline);
      if (isFreeRamp(src)) {
        expect(b).toMatchObject({ left: (shiftBrush(src, 35, -21) as typeof src).left, lo: src.lo + 6, hi: src.hi + 6 });
      }
    });
    expect(placed.steps).toEqual([]);
    expect(placed.lava).toEqual(placed.brushes.flatMap((b) => (b.kind === 'hazard' ? [b.rect] : [])));
    expect(placed.lava.length).toBe(11);
    // The maps draw each pool by its outline, not its box.
    const shapes = lavaShapesOf({ feature: placed, lava: { kind: 'room', walls: [], rects: placed.lava, y: 2, bridges: [] } });
    expect(shapes).toEqual(placed.brushes.flatMap((b) => (b.kind === 'hazard' && isFree(b) ? [[...b.outline]] : [])));
    expect(shapes).toHaveLength(11);
  });

  it('draws a free pool on the Floor Map by its outline', () => {
    const fl = delverFloor(onlySetPiece(t, 'room', 'throne'), 1, 2);
    const layout = delverMapLayout(fl.plan, fullReveal(fl.plan), [], 0, { gateOpen: true, restUsed: [], pickups: [] } satisfies DelverMapStatus);
    const h = fl.plan.halls.find((q) => q.feature?.kind === 'room' && q.feature.name === 'throne');
    expect(h).toBeDefined();
    const drawn = layout.lava.filter((q) => q.points);
    expect(drawn).toHaveLength(11);
    for (const q of drawn) {
      expect(q.points).toHaveLength(4);
      for (const p of q.points!) expect(p.x >= q.x1 - 1e-9 && p.x <= q.x0 + 1e-9 && p.y >= q.y1 - 1e-9 && p.y <= q.y0 + 1e-9).toBe(true);
    }
  });

  // A sliver of floor between two pieces' cuts is walked to by Soldiers but not by the navmesh: Check room does not see one, `ai-walk` does (a slow check).
  it.each(SECOND_SET)('leaves the navmesh no floor it cannot reach and leave: %s', (name) => {
    const stub = roomStub(shipped(name), 0, f.passage, t.battle.field.size);
    const draft = compileDraft(stub.source, t.battle);
    const probe = probeRoutes(draft.arena, t, { label: 'centre', x: stub.centre[0], z: stub.centre[1], y: 0 }, []);
    expect(probe.reach.flatMap((r, k) => (r === 'unreached' || r === 'stranded' ? [`${draft.arena.walk[k]!.id} ${r}`] : []))).toEqual([]);
  });

  it.each(['rotunda', 'throne', ...SECOND_SET])('stands on generated Floors: %s placed, the Floor judged sound', (name) => {
    const tuning = onlySetPiece(t, 'room', name);
    let placed = 0;
    for (const seed of [1, 2, 3])
      // A Boss-preferred room stands only in a Boss Floor's Boss Hall.
      for (const floor of shipped(name).boss ? [3, 6] : [2, 5]) {
        const fl = delverFloor(tuning, seed, floor);
        expect(fl.judgement.ok, `${name} seed ${seed} Floor ${floor}: ${fl.judgement.reasons.join('; ')}`).toBe(true);
        placed += fl.plan.halls.filter((h) => h.feature?.kind === 'room' && h.feature.name === name).length;
      }
    expect(placed, name).toBeGreaterThan(0);
  });
});
