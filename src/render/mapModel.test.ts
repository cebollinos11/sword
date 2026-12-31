/**
 * docs/plans/map-editor.md, Stage 5: the model of a map made in the Map Editor, generated from its Brushes. Each part is in its Brush's
 * material (one mesh per material, named so the game's texturing reads it), it stands where the compiled map does, the pit's banks are
 * closed down to the lava, the props and the torches' lights are in, the sky rides on the root, and the same source gives the same model.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft } from '../map/compile';
import { MAP_MODEL_ROOT, MAX_TORCH_LIGHTS, TORCH_LIGHT } from '../mapEditor/look';
import { dressedSampleSource, GROUND, sampleSource, withBrushes } from '../mapEditor/sample.testdata';
import { inEnclosure, withOutline, type Brush, type EnclosureBrush, type MapSource } from '../map/source';
import { floorArenaName, floorOf } from '../sim/delver';
import { groundBelow, pushOutOfWalls } from '../sim/ground';
import { noBigRooms, noRoomCount, noSetPieces, rarePits } from '../sim/delver/flat.testdata';
import { delverFloor } from '../sim/delver/generate';
import { onlySetPiece } from '../sim/delver/plan';
import { mapModel } from './mapModel';
import { SEAM_SHADE } from './seamShade';

const battle = loadTuningData().battle;
const modelOf = (s: MapSource) => mapModel(s, compileDraft(s, battle));
const meshes = (root: THREE.Object3D) => root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
const mesh = (root: THREE.Object3D, name: string) => meshes(root).find((m) => m.name === name);
const box = (m: THREE.Mesh) => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute);

/**
 * The places two faces of different materials lie in one plane over each other, so they fight for depth (issue #157), as (materials,
 * a point of the overlap): those seen from any of `eyes` (nothing nearer on the line to that point; a face inside a box is not seen).
 */
function fights(root: THREE.Object3D, eyes: readonly THREE.Vector3[]): string[] {
  type Tri = { mat: string; p: THREE.Vector3[]; axis: 'x' | 'y' | 'z' };
  const tris: Tri[] = [];
  for (const m of meshes(root)) {
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const p = [0, 1, 2].map((k) => new THREE.Vector3(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)));
      const n = new THREE.Vector3().subVectors(p[1]!, p[0]!).cross(new THREE.Vector3().subVectors(p[2]!, p[0]!));
      if (n.length() < 1e-9) continue;
      n.normalize();
      const axis = (['x', 'y', 'z'] as const).find((a) => Math.abs(n[a]) > 0.99);
      if (axis) tris.push({ mat: m.name, p, axis });
    }
  }
  // Each triangle's shadow on its plane, and the overlap of two (convex polygons, clipped one by the other).
  const flat = (t: Tri): [number, number][] => t.p.map((v) => (t.axis === 'x' ? [v.y, v.z] : t.axis === 'y' ? [v.x, v.z] : [v.x, v.y]));
  const area = (q: [number, number][]) => q.reduce((s, [x, y], i) => s + x * q[(i + 1) % q.length]![1] - q[(i + 1) % q.length]![0] * y, 0) / 2;
  const clip = (subject: [number, number][], by: [number, number][]) => {
    const turn = Math.sign(area(by));
    let out = subject;
    by.forEach((a, i) => {
      const b = by[(i + 1) % by.length]!;
      const side = (p: [number, number]) => turn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
      const input = out;
      out = [];
      input.forEach((p, j) => {
        const q = input[(j + 1) % input.length]!;
        const [sp, sq] = [side(p), side(q)];
        if (sp > 1e-9 !== sq > 1e-9) out.push([p[0] + ((q[0] - p[0]) * sp) / (sp - sq), p[1] + ((q[1] - p[1]) * sp) / (sp - sq)]);
        if (sq > 1e-9) out.push(q);
      });
    });
    return out;
  };
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const seen = (at: THREE.Vector3) =>
    eyes.some((eye) => {
      const far = eye.distanceTo(at);
      ray.set(eye, at.clone().sub(eye).normalize());
      const hit = ray.intersectObjects(meshes(root), false)[0];
      return hit !== undefined && hit.distance > far - 1e-3;
    });
  const found: string[] = [];
  for (let i = 0; i < tris.length; i++)
    for (let j = i + 1; j < tris.length; j++) {
      const [s, t] = [tris[i]!, tris[j]!];
      if (s.mat === t.mat || s.axis !== t.axis || Math.abs(s.p[0]![s.axis] - t.p[0]![t.axis]) > 1e-3) continue;
      const o = clip(flat(s), flat(t));
      if (o.length < 3 || Math.abs(area(o)) < 1e-3) continue;
      const [u, v] = o.reduce(([x, y], [a, b]) => [x + a / o.length, y + b / o.length], [0, 0]);
      const w = s.p[0]![s.axis];
      const at = s.axis === 'x' ? new THREE.Vector3(w, u, v) : s.axis === 'y' ? new THREE.Vector3(u, w, v) : new THREE.Vector3(u, v, w);
      if (seen(at)) found.push(`${s.mat}/${t.mat} at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)})`);
    }
  return found;
}

describe('the model of a Map Editor map', () => {
  it('is one mesh per material, each named as its material, the Brushes in theirs and the props in their own', () => {
    const root = modelOf(dressedSampleSource());
    expect(root.name).toBe(MAP_MODEL_ROOT);
    for (const m of meshes(root)) expect((m.material as THREE.Material).name).toBe(m.name);
    expect(meshes(root).map((m) => m.name).sort()).toEqual(
      ['Map_Grass', 'Map_BrickWall', 'Map_Cobble', 'Map_Wood', 'Map_Metal', 'Map_Lava', 'Map_Dirt', 'Map_Bark', 'Map_Leaf', 'Map_Rubble', 'Map_Banner0', 'Map_Banner1', 'Map_Banner', 'Map_Fire', 'Map_CrateWood', 'Map_SeamShade'].sort(),
    );
    // Undressed, each Brush takes its kind's: the ground grass, the keep and the ramps stone, the bridge and its rails wood.
    expect(meshes(modelOf(sampleSource())).map((m) => m.name).sort()).toEqual(['Map_Dirt', 'Map_Grass', 'Map_Lava', 'Map_SeamShade', 'Map_Stone', 'Map_Wood']);
  });

  it('stands where the compiled map does: the keep 4 m up in brick, the lava 8 m down in the pit, the bridge a slab over it', () => {
    const root = modelOf(dressedSampleSource());
    const keep = box(mesh(root, 'Map_BrickWall')!);
    // Its faces are 0.3 m slabs centred on the keep's sides (float32 positions).
    expect(keep.min.x).toBeCloseTo(-12.15, 5);
    expect(keep.max.x).toBeCloseTo(12.15, 5);
    expect(keep.max.y).toBe(4);
    const lava = box(mesh(root, 'Map_Lava')!);
    expect([lava.min.x, lava.max.x, lava.min.z, lava.max.z, lava.min.y, lava.max.y]).toEqual([20, 36, -12, 12, -8, -8]);
    const bridge = box(mesh(root, 'Map_Wood')!);
    expect([bridge.min.x, bridge.max.x, bridge.max.y]).toEqual([12, 44, 4]);
    // Its slab's underside (the Walls under it, to the ground beside the pit, are wood too: they are the bridge's faces).
    const ys = Array.from(mesh(root, 'Map_Wood')!.geometry.getAttribute('position').array).filter((_, i) => i % 3 === 1);
    expect(ys.some((y) => Math.abs(y - 3.55) < 1e-5)).toBe(true);
    // The pit's banks are closed from the ground down to the lava (no Wall stands there: deadly ground faces nothing), in the ground's dirt.
    const banks = box(mesh(root, 'Map_Dirt')!);
    expect([banks.min.x, banks.max.x, banks.min.y, banks.max.y]).toEqual([20, 36, -8, 0]);
    // The ground runs on into the haze beyond the field, just under it; nothing stands on the field's edge Walls.
    const ground = box(mesh(root, 'Map_Grass')!);
    expect(ground.min.x).toBeLessThan(-700);
    expect(ground.min.y).toBeCloseTo(-0.02, 5);
    expect(ground.max.y).toBe(0);
  });

  it('carries the props, the first torches’ lights, and the map’s sky', () => {
    const dressed = dressedSampleSource();
    const root = modelOf(dressed);
    const lights = root.children.filter((o): o is THREE.PointLight => o instanceof THREE.PointLight);
    expect(lights.map((l) => l.name)).toEqual(['LIGHT_torch_0', 'LIGHT_torch_1', 'LIGHT_torch_2', 'LIGHT_torch_3']);
    expect(lights[0]!.position.toArray()).toEqual([-11, 6.8, -7]);
    expect(root.userData).toEqual({ sky: 'mystic' });
    expect(modelOf(sampleSource()).userData).toEqual({ sky: 'dusk' });
    // A tree's leaves stand over its trunk, a few metres up.
    const leaf = box(mesh(root, 'Map_Leaf')!);
    expect(leaf.max.y).toBeGreaterThan(4);
    // Many torches: only the first few carry a light (each light costs every pixel it reaches).
    const torches = Array.from({ length: 20 }, (_, k) => ({ id: `t${k}`, kind: 'torch' as const, x: -90 + 5 * k, z: -60, y: 0, turn: 0 }));
    const lit = modelOf({ ...dressed, look: { props: torches } }).children.filter((o) => o instanceof THREE.PointLight);
    expect(lit).toHaveLength(MAX_TORCH_LIGHTS);
    expect(lit.every((l) => l.name.startsWith(TORCH_LIGHT.prefix))).toBe(true);
  });

  it('stands each prop on the floor nearest under the level it names, and runs the ground on at the ground’s height', () => {
    const dressed = dressedSampleSource();
    // Placed while editing the keep's level (4 m), but one out on the field and one on the south ramp, half way up.
    const props = [
      { id: 'out', kind: 'crate' as const, x: 60, z: -60, y: 4, turn: 0 },
      { id: 'onramp', kind: 'crate' as const, x: 0, z: -14, y: 4, turn: 0 },
      { id: 'top', kind: 'crate' as const, x: 0, z: 0, y: 4, turn: 0 },
    ];
    const root = modelOf({ ...dressed, look: { props } });
    const crates = mesh(root, 'Map_CrateWood')!.geometry.getAttribute('position');
    const lowest = (x: number, z: number) => {
      let y = Infinity;
      for (let i = 0; i < crates.count; i++) if (Math.abs(crates.getX(i) - x) < 1.5 && Math.abs(crates.getZ(i) - z) < 1.5) y = Math.min(y, crates.getY(i));
      return y;
    };
    expect(lowest(60, -60)).toBeCloseTo(0, 5);
    expect(lowest(0, -14)).toBeCloseTo(2, 5);
    expect(lowest(0, 0)).toBeCloseTo(4, 5);
    // A sunken floor somewhere (a ditch at -4) leaves the ground beyond the field at the ground's own height.
    const ditch = { ...dressed, levels: [-8, -4, 0, 4], brushes: [...dressed.brushes, { kind: 'hole' as const, id: 'cut', rect: { x0: -60, z0: 40, x1: -50, z1: 50 }, y: 0 }, { kind: 'floor' as const, id: 'ditch', rect: { x0: -60, z0: 40, x1: -50, z1: 50 }, y: -4 }] };
    const grass = mesh(modelOf(ditch), 'Map_Grass')!.geometry.getAttribute('position');
    const beyond = Array.from({ length: grass.count }, (_, i) => i).filter((i) => Math.abs(grass.getX(i)) > 101);
    expect(beyond.length).toBeGreaterThan(0);
    for (const i of beyond) expect(grass.getY(i)).toBeCloseTo(-0.02, 5);
  });

  it('is the same for the same source', () => {
    const flat = (root: THREE.Object3D) => meshes(root).map((m) => [m.name, Array.from(m.geometry.getAttribute('position').array)]);
    expect(flat(modelOf(dressedSampleSource()))).toEqual(flat(modelOf(dressedSampleSource())));
  });

  it('draws a Ramp whose foot stands over a lower floor solid down to it: no gap under a level 1 to 2 Ramp in a room floored at 0', () => {
    const mid: Brush = { kind: 'platform', id: 'mid', rect: { x0: -4, z0: -10, x1: 4, z1: -4 }, top: 2, material: 'stone' };
    const high: Brush = { kind: 'platform', id: 'high', rect: { x0: -4, z0: 4, x1: 4, z1: 10 }, top: 4, material: 'stone' };
    const ramp = (lo: number): Brush => ({ kind: 'ramp', id: 'stair', rect: { x0: -2, z0: -4, x1: 2, z1: 4 }, lo, hi: 4, up: 'n', rails: [], material: 'marble' });
    const wedge = (s: MapSource) => box(mesh(modelOf(s), 'Map_Marble')!);
    // Its foot on the 2 m Platform, the ground 0 m under it: its sides, head and foot reach a metre under the ground, not a metre under its foot.
    const raised = wedge(withBrushes([GROUND, mid, high, ramp(2)], [0, 2, 4]));
    expect(raised.min.y).toBeCloseTo(-1, 5);
    expect(raised.max.y).toBeCloseTo(4, 5);
    // A Ramp from the ground is drawn as before: a metre under its foot.
    expect(wedge(withBrushes([GROUND, high, ramp(0)], [0, 4])).min.y).toBeCloseTo(-1, 5);
  });

  it('closes a lava pit’s banks down to the lava under a room’s roof: its ceiling over the pit is no floor beside the bank', () => {
    const abyss: Brush = { kind: 'hazard', id: 'abyss', rect: { x0: -100, z0: -100, x1: 100, z1: 100 }, y: -8, hazard: 'abyss' };
    const room: Brush = { kind: 'enclosure', id: 'room', rect: { x0: -10, z0: -10, x1: 10, z1: 10 }, y: 0, doors: {}, top: 6, material: 'marble' };
    const hole: Brush = { kind: 'hole', id: 'pool', rect: { x0: -2, z0: -2, x1: 2, z1: 2 }, y: 0 };
    const lava: Brush = { kind: 'hazard', id: 'lava', rect: { x0: -2, z0: -2, x1: 2, z1: 2 }, y: -4, hazard: 'lava' };
    const p = mesh(modelOf(withBrushes([abyss, room, hole, lava], [-8, -4, 0, 6])), 'Map_Marble')!.geometry.getAttribute('position');
    // Every side of the pit (each of its four edges, 2 m from the centre) has marble from the floor down to the lava.
    const at = (side: (x: number, z: number) => boolean) =>
      Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) })).filter((v) => side(v.x, v.z) && Math.abs(v.x) <= 2 && Math.abs(v.z) <= 2);
    for (const side of [(x: number) => x === -2, (x: number) => x === 2, (_: number, z: number) => z === -2, (_: number, z: number) => z === 2]) {
      const ys = at(side).map((v) => v.y);
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([-4, 0]);
    }
  });

  it('draws an Enclosure’s Walls outside its rect, their inner faces on the lines bodies and the camera stop at; a shared Wall between two rooms', () => {
    const room = (id: string, x0: number, x1: number, doors: EnclosureBrush['doors'] = {}): EnclosureBrush => ({ kind: 'enclosure', id, rect: { x0, z0: -5, x1, z1: 5 }, y: 0, doors });
    const stone = (s: MapSource) => {
      const m = mesh(modelOf(s), 'Map_Stone')!;
      const p = m.geometry.getAttribute('position');
      return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i) })).filter((v) => v.y > 0.5);
    };
    // One room alone: nothing of its Walls stands inside its rect (each slab is 0.6 m, wholly outside), and the corners are closed outside.
    const alone = stone(withBrushes([GROUND, room('hall', -5, 5)], [0, 4]));
    expect(alone.every((v) => Math.abs(v.x) >= 5 - 1e-5 || Math.abs(v.z) >= 5 - 1e-5)).toBe(true);
    const bounds = new THREE.Box3().setFromPoints(alone.map((v) => new THREE.Vector3(v.x, v.y, v.z)));
    expect([bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z].map((n) => Math.round(n * 1e4) / 1e4)).toEqual([-5.6, 5.6, -5.6, 5.6]);
    // Two rooms edge to edge through a doorway: their shared Wall on x = 0 stands centred on its line, between them.
    const pair = stone(withBrushes([GROUND, room('west', -10, 0, { e: 2 }), room('east', 0, 10, { w: 2 })], [0, 4]));
    const middle = pair.filter((v) => Math.abs(v.x) < 1 && Math.abs(v.z) < 4.9);
    expect(Math.min(...middle.map((v) => v.x))).toBeCloseTo(-0.3, 5);
    expect(Math.max(...middle.map((v) => v.x))).toBeCloseTo(0.3, 5);
  });

  it('draws a Passage into a Hall with no faces fighting for depth: no stubs in the doorway, the jambs and a Gallery’s threshold clean (issue #157)', () => {
    const abyss: Brush = { kind: 'hazard', id: 'abyss', rect: { x0: -100, z0: -100, x1: 100, z1: 100 }, y: -8, hazard: 'abyss' };
    const hall = (y: number, doors: EnclosureBrush['doors']): EnclosureBrush => ({ kind: 'enclosure', id: 'hall', rect: { x0: -10, z0: -10, x1: 10, z1: 0 }, y, doors, top: 6, material: 'brick' });
    const passage = (y: number): EnclosureBrush => ({ kind: 'enclosure', id: 'pass', rect: { x0: -1.5, z0: 0, x1: 1.5, z1: 12 }, y, doors: { s: 3, n: 3 }, top: 6, material: 'stone' });
    const levels = [-8, 0, 2, 4, 6];
    // A Passage into a Hall through a doorway in the Hall's side, both on one floor.
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // Where a body or the camera stands: about the Hall, in the doorway, along the Passage.
    const eyes = (y: number) => [v(0, y + 1.6, -6), v(-6, y + 1.6, -1), v(6, y + 1.6, -1), v(-1, y + 2.5, -0.5), v(1, y + 1, -0.3), v(0, y + 1.6, 1), v(0.8, y + 2, 6)];
    const level = modelOf(withBrushes([abyss, hall(2, { n: 3 }), passage(2)], levels));
    expect(fights(level, eyes(2))).toEqual([]);
    // Nothing of the Passage's Walls stands inside the Hall (bar a lip of a few cm).
    const stone = mesh(level, 'Map_Stone')!.geometry.getAttribute('position');
    for (let i = 0; i < stone.count; i++) if (stone.getY(i) > 2.5 && stone.getY(i) < 5.5) expect(stone.getZ(i)).toBeGreaterThan(-0.05);
    // A stairwell: the Passage comes in at a Gallery's Deck, 2 m over the Hall's floor, a Ramp up to it inside the Hall.
    const deck: Brush = { kind: 'deck', id: 'deck', rect: { x0: -10, z0: -4, x1: 6, z1: 0 }, y: 2, material: 'wood' };
    const ramp: Brush = { kind: 'ramp', id: 'ramp', rect: { x0: 6, z0: -4, x1: 10, z1: 0 }, lo: 0, hi: 2, up: 'w', rails: ['n', 's'], material: 'marble' };
    const stairwell = modelOf(withBrushes([abyss, hall(0, {}), passage(2), deck, ramp], levels));
    expect(fights(stairwell, [...eyes(2), v(-6, 1, -5), v(8, 1.6, -6), v(8, 2.5, -2), v(0.5, 2.2, -0.2)])).toEqual([]);
  });

  it('draws no Wall where a body can stand: none sticks out into a Passage or beside its doorway, sloped ones too (a stub stopped nobody)', () => {
    // Fewer drawn rooms and no big rooms, so these seeds hold those corners.
    const tuning = noBigRooms(noRoomCount(loadTuningData()));
    const { radius } = tuning.fighter;
    let sloped = 0;
    const stubs: string[] = [];
    // Seeds whose first Floor turns a corner at a sloped piece's high end: at right angles (30, 45, 49, 51, 53, 58), and at 45 degrees (Floor 9, 17).
    for (const [seed, floor] of [[30, 1], [45, 1], [49, 1], [51, 1], [53, 1], [58, 1], [17, 9]] as const) {
      const f = delverFloor(tuning, seed, floor);
      const draft = compileDraft(f.source, tuning.battle);
      const rooms = f.source.brushes.filter((b): b is EnclosureBrush => b.kind === 'enclosure');
      // The upright faces, as lines seen from above with the heights they span.
      const faces: { a: THREE.Vector3; b: THREE.Vector3; lo: number; hi: number }[] = [];
      for (const m of meshes(mapModel(f.source, draft))) {
        if (m.name === SEAM_SHADE) continue;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i + 2 < pos.count; i += 3) {
          const p = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k));
          const n = new THREE.Vector3().subVectors(p[1]!, p[0]!).cross(new THREE.Vector3().subVectors(p[2]!, p[0]!));
          if (n.length() < 1e-9 || Math.abs(n.normalize().y) > 0.01) continue;
          const [u, v] = [-n.z, n.x];
          p.sort((q, r) => q.x * u + q.z * v - (r.x * u + r.z * v));
          faces.push({ a: p[0]!, b: p[2]!, lo: Math.min(...p.map((q) => q.y)), hi: Math.max(...p.map((q) => q.y)) });
        }
      }
      for (const p of f.plan.passages) {
        if (p.pieces.some((q) => q.y0 !== q.y1)) sloped++;
        for (const q of p.pieces) {
          const { x0, z0, x1, z1 } = q.rect;
          const near = faces.filter(({ a, b }) => Math.max(a.x, b.x) > x0 - 1 && Math.min(a.x, b.x) < x1 + 1 && Math.max(a.z, b.z) > z0 - 1 && Math.min(a.z, b.z) < z1 + 1);
          for (let x = x0 - 0.95; x < x1 + 1; x += 0.2)
            for (let z = z0 - 0.95; z < z1 + 1; z += 0.2) {
              if (!rooms.some((e) => inEnclosure(e, x, z))) continue;
              const ground = groundBelow(draft.arena, x, z, Math.max(q.y0, q.y1) + 0.5);
              if (!ground || draft.arena.walk[ground.surface]!.roof || ground.y < Math.min(q.y0, q.y1) - 0.5) continue;
              const { y } = ground;
              const at = pushOutOfWalls({ x, z }, y, draft.arena, tuning);
              if (Math.hypot(at.x - x, at.z - z) > 1e-6) continue;
              // A body's centre keeps its radius from every Wall, so no upright face taller than a step at chest height comes within half of it.
              for (const { a, b, lo, hi } of near) {
                if (lo > y + 1.2 || hi < y + 1.2) continue;
                const [ex, ez] = [b.x - a.x, b.z - a.z];
                const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
                if (Math.hypot(a.x + ex * t - x, a.z + ez * t - z) < radius / 2) {
                  stubs.push(`seed ${seed} Floor ${floor} ${p.id} (${p.shape}): (${x.toFixed(1)}, ${z.toFixed(1)})`);
                  break;
                }
              }
            }
        }
      }
    }
    expect(sloped).toBeGreaterThan(10);
    expect(stubs).toEqual([]);
  }, 60_000);

  it('draws a diagonal Passage into an octagonal Hall with no faces fighting for depth, its Walls running a lip into it (free Brushes, Stage 12)', () => {
    const abyss: Brush = { kind: 'hazard', id: 'abyss', rect: { x0: -100, z0: -100, x1: 100, z1: 100 }, y: -8, hazard: 'abyss' };
    // The Hall's north-east side is x + z = 14, 6 m each way; the Passage leaves it 3 m each side of x = z.
    const hall = withOutline({ kind: 'enclosure', id: 'hall', rect: { x0: -10, z0: -10, x1: 10, z1: 10 }, y: 0, doors: {}, material: 'brick' }, [
      { x: -10, z: -10 }, { x: 10, z: -10 }, { x: 10, z: 4 }, { x: 4, z: 10 }, { x: -10, z: 10 },
    ]);
    const floor = [{ x: 8.5, z: 5.5 }, { x: 18.5, z: 15.5 }, { x: 15.5, z: 18.5 }, { x: 5.5, z: 8.5 }];
    const passage = withOutline({ kind: 'enclosure', id: 'pass', rect: { x0: 5.5, z0: 5.5, x1: 18.5, z1: 18.5 }, outline: floor, y: 0, doors: { '3': 8 }, material: 'stone' }, floor);
    // Turned an eighth, so that its slanted faces lie on the axes, where `fights` looks.
    const model = modelOf(withBrushes([abyss, hall, passage], [-8, 0, 4]));
    for (const m of meshes(model)) m.geometry.rotateY(Math.PI / 4);
    const eye = (x: number, z: number) => new THREE.Vector3(x, 1.6, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    expect(fights(model, [eye(0, 0), eye(4, 2), eye(2, 4), eye(6, 6), eye(9, 9), eye(8, 1), eye(1, 8)])).toEqual([]);
  });

  it('shades where Walls meet floor and ceiling and each other: wall bases, a roof, a pillar, a Deck’s underside, a Hall’s corners; never a doorway (issue #171)', () => {
    const abyss: Brush = { kind: 'hazard', id: 'abyss', rect: { x0: -100, z0: -100, x1: 100, z1: 100 }, y: -8, hazard: 'abyss' };
    const hall: EnclosureBrush = { kind: 'enclosure', id: 'hall', rect: { x0: -10, z0: -10, x1: 10, z1: 0 }, y: 0, doors: { n: 3 }, top: 6, material: 'brick' };
    const passage: EnclosureBrush = { kind: 'enclosure', id: 'pass', rect: { x0: -1.5, z0: 0, x1: 1.5, z1: 12 }, y: 0, doors: { s: 3, n: 3 }, top: 4, material: 'stone' };
    const pillar: Brush = { kind: 'block', id: 'pillar', rect: { x0: -5, z0: -6, x1: -4, z1: -5 }, top: 6, material: 'stone' };
    const deck: Brush = { kind: 'deck', id: 'deck', rect: { x0: -10, z0: -10, x1: -7, z1: -7 }, y: 2, material: 'wood' };
    const root = modelOf(withBrushes([abyss, hall, passage, pillar, deck], [-8, 0, 2, 4, 6]));
    // One mesh, one draw call: unlit, fogged, see-through, writing no depth, pulled towards the eye.
    const shades = meshes(root).filter((m) => m.name === SEAM_SHADE);
    expect(shades).toHaveLength(1);
    const material = shades[0]!.material as THREE.MeshBasicMaterial;
    expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect([material.transparent, material.depthWrite, material.polygonOffset, material.fog, material.vertexColors]).toEqual([true, false, true, true, true]);
    const pos = shades[0]!.geometry.getAttribute('position');
    const colour = shades[0]!.geometry.getAttribute('color');
    expect(colour.itemSize).toBe(4);
    /** Whether the shade at (x, y, z) is dark (the seam's edge of a strip): its alpha there, on any triangle within 1 cm of the point. */
    const dark = (x: number, y: number, z: number) => {
      const at = new THREE.Vector3(x, y, z);
      const tri = new THREE.Triangle();
      const [near, bary] = [new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i + 2 < pos.count; i += 3) {
        tri.setFromAttributeAndIndices(pos as THREE.BufferAttribute, i, i + 1, i + 2);
        if (tri.getArea() < 1e-9 || tri.closestPointToPoint(at, near).distanceTo(at) > 0.01) continue;
        tri.getBarycoord(near, bary);
        if (bary.x * colour.getW(i) + bary.y * colour.getW(i + 1) + bary.z * colour.getW(i + 2) > 0.5) return true;
      }
      return false;
    };
    // The Hall's wall bases and its roof's edge, the Passage's, the pillar's foot and top, and the Deck's underside against the Hall's Wall.
    expect(dark(5, 0, -5)).toBe(false);
    expect(dark(5, 0, -10)).toBe(true);
    expect(dark(10, 0, -5)).toBe(true);
    expect(dark(5, 6, -10)).toBe(true);
    expect(dark(1.5, 0, 6)).toBe(true);
    expect(dark(-1.5, 4, 6)).toBe(true);
    expect(dark(-5, 0, -5.5)).toBe(true);
    expect(dark(-4.5, 6, -6)).toBe(true);
    expect(dark(-10, 2 - 0.45, -8.5)).toBe(true);
    // Its fade reaches half a metre out over the floor, clear there.
    let far = 0;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i) + 9.5) < 1e-3 && Math.abs(pos.getY(i)) < 0.01 && pos.getX(i) > 0) far = Math.max(far, colour.getW(i));
    expect(far).toBe(0);
    // Nothing across the doorway, on either side of it.
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (Math.abs(x) < 0.9 && Math.abs(z) < 0.6 && y < 3.5) expect(colour.getW(i)).toBe(0);
    }
    // Up a Hall's corner, on both its faces: a vertex of the strip's middle row 0.15 m out of the corner, on the face, at the floor (y 0).
    const upCorner = (x: number, z: number) => {
      for (let i = 0; i < pos.count; i++)
        if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) < 0.01 && Math.abs(pos.getY(i)) < 0.002 && colour.getW(i) > 0.2 && colour.getW(i) < 0.6) return true;
      return false;
    };
    expect(upCorner(-10 + 0.15, -10 + 0.004)).toBe(true);
    expect(upCorner(-10 + 0.004, -10 + 0.15)).toBe(true);
    expect(upCorner(10 - 0.15, -0.004)).toBe(true);
    // A doorway's jamb juts out of the room: none up it.
    expect(upCorner(1.5 + 0.15, -0.004)).toBe(false);
    expect(upCorner(1.5 - 0.004, 0.15)).toBe(false);
    // Over deadly ground there is nothing to shade.
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeGreaterThan(-1);
  });
});

describe('a Wall over lava (Delver, Stage 7d)', () => {
  // A pit (seed 10), a river (16) and a trough (3) on the first Floor: the Hall's Enclosure Wall stands from a metre under its floor.
  it.each([
    [10, 1, 'pit'],
    [16, 1, 'river'],
    [3, 1, 'trough'],
    // A Hall with a roof (Floor 3's Boss Hall, a two-wall trough; seed 10's Floor 5 river until DELVER_VERSION 26, now seed 8's Floor 4 river): the roof, a walk
    // surface at the Wall's top, is no floor for the Wall to stand on, so the Wall still reaches the lava (it once stopped a metre under the Hall's floor, a black slot over the lava).
    [10, 3, 'trough'],
    [8, 4, 'river'],
  ] as const)('draws a Hall Wall down to the lava beside it (seed %i, Floor %i, a %s)', (seed, n, kind) => {
    // Stage 7f's set pieces off (`noSetPieces`): these Floors were found on 7d's data.
    const tuning = noSetPieces(rarePits(loadTuningData()));
    const floor = floorOf(tuning, floorArenaName(seed, n))!;
    const hall = floor.plan.halls.find((h) => h.lava?.kind === kind)!;
    expect(hall).toBeDefined();
    const root = mapModel(floor.source, compileDraft(floor.source, floor.battle));
    // Over the Wall's own line, out of the Hall's rect (the lava and its banks lie inside it): any face at the lava's height is the Wall's.
    const { x0, z0, x1, z1 } = hall.rect;
    let reaches = false;
    for (const m of meshes(root)) {
      if (m.name === 'Map_SeamShade') continue;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const out = x < x0 - 0.1 || x > x1 + 0.1 || z < z0 - 0.1 || z > z1 + 0.1;
        if (out && x > x0 - 1 && x < x1 + 1 && z > z0 - 1 && z < z1 + 1 && Math.abs(y - hall.lava!.y) < 1e-4) reaches = true;
      }
    }
    // A pit is ringed by floor, its Walls stand on floor: only a river's and a trough's reach the lava.
    expect(reaches).toBe(kind !== 'pit');
  });
});

describe('a pit’s banks under a roof (Delver, Stage 7g)', () => {
  // A drawn room's lava pool (crucible's, in a corner of its Hall) in a roofed Hall: across each of the pool's edges that is not the Hall's Wall,
  // its floor's side runs down to the lava. The Hall's roof, a walk surface over the pool, once counted as floor beyond the edge at its height,
  // so no bank was drawn and the open side showed under the floor.
  it('closes every open side of the pool down to the lava', () => {
    const tuning = onlySetPiece(loadTuningData(), 'room', 'crucible');
    const floor = delverFloor(tuning, 1, 1);
    const hall = floor.plan.halls.find((h) => h.feature?.kind === 'room' && h.lava)!;
    expect(hall).toBeDefined();
    const root = mapModel(floor.source, compileDraft(floor.source, floor.battle));
    const lavaY = hall.lava!.y;
    const at: THREE.Vector3[] = [];
    for (const m of meshes(root)) {
      if (m.name === 'Map_SeamShade' || m.name === 'Map_Lava') continue;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - lavaY) < 1e-4) at.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
    const { x0: hx0, z0: hz0, x1: hx1, z1: hz1 } = hall.rect;
    let open = 0;
    for (const r of hall.lava!.rects) {
      const edges = [
        { x: r.x0, z: (r.z0 + r.z1) / 2, wall: r.x0 <= hx0 },
        { x: r.x1, z: (r.z0 + r.z1) / 2, wall: r.x1 >= hx1 },
        { x: (r.x0 + r.x1) / 2, z: r.z0, wall: r.z0 <= hz0 },
        { x: (r.x0 + r.x1) / 2, z: r.z1, wall: r.z1 >= hz1 },
      ];
      for (const e of edges) {
        if (e.wall) continue;
        open++;
        // A face's corner at the lava's height on the edge's line, within the edge's span.
        const onLine = (v: THREE.Vector3) => (e.x === r.x0 || e.x === r.x1 ? Math.abs(v.x - e.x) < 1e-4 && v.z >= r.z0 - 1e-4 && v.z <= r.z1 + 1e-4 : Math.abs(v.z - e.z) < 1e-4 && v.x >= r.x0 - 1e-4 && v.x <= r.x1 + 1e-4);
        expect(at.some(onLine), `the pool's side at (${e.x}, ${e.z}) reaches the lava`).toBe(true);
      }
    }
    expect(open).toBeGreaterThan(0);
  });
});

describe('free Walls (docs/plans/free-brushes.md, Stage 1)', () => {
  it("draws a polyline's legs lengthened at each corner by the mitre's reach, so its outer corner closes", async () => {
    const { mitred } = await import('./mapModel');
    const w = { kind: 'wall', id: 'w', a: { x: 0, z: 0 }, via: [{ x: 10, z: 0 }], b: { x: 10, z: 10 }, bottom: -1, top: 3 } as const;
    // A square turn: each leg carried on half the thickness at the corner, and not at its free end.
    expect(mitred(w, { id: 'WALL_w_0', a: w.a, b: w.via[0], bottom: -1, top: 3 }, 0.6)).toEqual([{ x: 0, z: 0 }, { x: 10.3, z: 0 }]);
    const [p, q] = mitred(w, { id: 'WALL_w_1', a: w.via[0], b: w.b, bottom: -1, top: 3 }, 0.6);
    expect(p.z).toBeCloseTo(-0.3, 9);
    expect(q).toEqual({ x: 10, z: 10 });
  });

  it("builds the model of Stage 1's test map", async () => {
    const { freeWallsSource } = await import('../mapEditor/freeWalls.testdata');
    const root = modelOf(freeWallsSource());
    expect(meshes(root).length).toBeGreaterThan(0);
  });
});

describe('free Platforms (docs/plans/free-brushes.md, Stage 3)', () => {
  it("draws a face lengthened at each end where another of its owner's faces turns off it, not where one runs on along its line", async () => {
    const { mitreFace } = await import('./mapModel');
    const f = (id: string, a: { x: number; z: number }, b: { x: number; z: number }) => ({ id, a, b, bottom: -1, top: 2 });
    // An octagon's corner turns 45°: carried on 0.15 × tan(22.5°).
    const w = f('WALL_p_s0', { x: 3, z: 0 }, { x: 7, z: 0 });
    const faces = [w, f('WALL_p_f0', { x: 7, z: 0 }, { x: 10, z: 3 }), f('WALL_p_s1', { x: 0, z: 0 }, { x: 3, z: 0 })];
    const [a, b] = mitreFace(w, faces, 0.3);
    expect(a).toEqual({ x: 3, z: 0 });
    expect(b.x).toBeCloseTo(7 + 0.15 * Math.tan(Math.PI / 8), 9);
    expect(b.z).toBe(0);
    // A small circle's short faces still turn.
    const short = f('WALL_c_f0', { x: 0, z: 0 }, { x: 0.35, z: 0 });
    const [, e] = mitreFace(short, [short, f('WALL_c_f1', { x: 0.35, z: 0 }, { x: 0.35 + 0.35 * Math.cos(Math.PI / 8), z: 0.35 * Math.sin(Math.PI / 8) })], 0.3);
    expect(e.x).toBeGreaterThan(0.35 + 0.02);
  });

  it("builds the model of Stage 3's test map", async () => {
    const { freePlatformsSource } = await import('../mapEditor/freePlatforms.testdata');
    const root = modelOf(freePlatformsSource());
    expect(meshes(root).length).toBeGreaterThan(0);
  });
});

describe('free Ramps (docs/plans/free-brushes.md, Stage 4)', () => {
  it("builds the model of Stage 4's test map: each slice of the spiral drawn as one tread at its head's height, no skirt drawn", async () => {
    const { freeRampsSource } = await import('../mapEditor/freeRamps.testdata');
    const { rampHeight, rampSlices } = await import('../map/source');
    const src = freeRampsSource();
    const root = modelOf(src);
    for (const m of meshes(root)) expect([...(m.geometry.getAttribute('position').array as Float32Array)].every(Number.isFinite)).toBe(true);
    const r = src.brushes.find((b) => b.id === 'spiral') as Extract<Brush, { kind: 'ramp'; left: unknown }>;
    const ray = new THREE.Raycaster();
    rampSlices(r).forEach((q, i) => {
      const x = q.reduce((t, p) => t + p.x, 0) / 4;
      const z = q.reduce((t, p) => t + p.z, 0) / 4;
      ray.set(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObjects(meshes(root), false)[0];
      expect(hit?.point.y).toBeCloseTo(rampHeight(r, i + 1), 4);
    });
  });
});

describe('under a Block something else draws', () => {
  // A room floored at 0 with a Platform at 4 along its east half, and a 4 x 4 m Block that stands half way into neither: its east side is against the Platform.
  const source: MapSource = {
    ...sampleSource(),
    levels: [0, 4],
    brushes: [
      { kind: 'floor', id: 'ground', rect: { x0: -100, z0: -100, x1: 100, z1: 100 }, y: 0 },
      { kind: 'platform', id: 'rim', rect: { x0: 4, z0: -20, x1: 20, z1: 20 }, top: 4 },
      { kind: 'block', id: 'b', rect: { x0: 0, z0: -2, x1: 4, z1: 2 }, top: 12 },
    ],
  };
  const draft = compileDraft(source, battle);
  const hit = (kind: 'room' | 'pillar', from: [number, number, number], way: [number, number, number]) => {
    const root = mapModel(source, draft, new Set(), new Map([['b', kind]]));
    root.updateMatrixWorld(true);
    for (const m of meshes(root)) (m.material as THREE.Material).side = THREE.DoubleSide;
    return new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...way)).intersectObjects(meshes(root))[0]?.point;
  };

  it('carries the lower floor on under a room model\'s, up to the side of the higher one', () => {
    for (const [x, z] of [[0.3, -1.7], [2, 0], [3.7, 1.7]] as const) expect(hit('room', [x, 3, z], [0, -1, 0])?.y).toBeCloseTo(0, 5);
    const side = hit('room', [2, 2, 0.1], [1, 0, 0])!.x;
    expect(side).toBeGreaterThan(3.5);
    expect(side).toBeLessThan(4.01);
  });

  it('stands a kit\'s pillar on a base from the lower floor to the higher', () => {
    expect(hit('pillar', [2, 8, 0.1], [0, -1, 0])?.y).toBeCloseTo(4, 5);
    for (const y of [0.1, 2, 3.9]) expect(hit('pillar', [-3, y, 0.1], [1, 0, 0])?.x).toBeCloseTo(0, 5);
  });
});
