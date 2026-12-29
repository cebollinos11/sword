import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import art from '../../data/delver/roomArt.json';
import { isFreeRamp, SIDES, type GroundPoint, type Side } from '../map/source';
import { arenaOf } from '../sim/arena';
import { arenaTuning, floorArenaName, floorOf } from '../sim/delver';
import { LEVEL_RISE } from '../sim/delver/dims';
import { loadTuningData, stairCount, STEP_RISE } from '../tuning';
import { framePoint, frameSide, ROOM_FRAMES, roomFloorAt, type DrawnRoom } from '../tuning/delverRooms';
import { clutterOf } from './delverClutter';
import { ART_NODES, artFlames, artRooms, dressedBlocks, dressedHalls, layRoom, nodeMatrix, type DressedRoom } from './roomArt';
import { isLava } from './lavaMaterial';
import { dressesRooms } from './themeKit';
import { surfaceOf } from './triplanar';

const tuning = loadTuningData();
const dir = fileURLToPath(new URL('../../public/models/rooms/', import.meta.url));
const drawnRoom = (name: string): DrawnRoom => tuning.delver.floor.drawnRooms.find((r) => r.name === name)!;

/** What a Fighter may reach: a model keeps to its walls and Blocks below this over the floor (m), and may stand this far out of them. */
const REACH = 3.2;
const OUT = 0.45;
/** What lies flat on the floor (m). */
const FLAT = 0.06;

/** The materials meant to be flat (no texture): metal, cloth, wax and what glows. */
const PLAIN = /^Room_(Metal|Cloth|Glow|Fire|Gold|Water|Crystal|Bone|Shroom|Leaf)/;

const scenes = new Map<string, THREE.Object3D>();
beforeAll(async () => {
  for (const name of artRooms()) {
    const file = readFileSync(`${dir}${name}.glb`);
    const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
    scene.updateMatrixWorld(true);
    scenes.set(name, scene);
  }
});

/** Room `name` in the room frame, with doorways in use on `doors`. */
const standing = (name: string, doors: readonly Side[], over: Partial<DressedRoom> = {}): DressedRoom => ({ name, frame: 0, x: 0, y: 0, z: 0, shift: [0, 0], doors: new Set(doors), blocks: [], ...over });

/** How far (x, z) is from the segment a to b (m). */
function offRail(a: GroundPoint, b: GroundPoint, x: number, z: number): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}

/** The floor as it is drawn at (x, z): on a stair the tread there, up to a riser over the slope that is walked (`mapModel.ts`), or `floor`. What lies on it is flat. */
function stepAt(room: DrawnRoom, x: number, z: number, floor: number): number {
  let y = floor;
  for (const b of room.brushes) {
    if (b.kind !== 'ramp' || isFreeRamp(b)) continue;
    const r = b.rect;
    // What is laid on a riser stands 1 cm proud of it.
    const proud = 0.01;
    if (x < r.x0 - proud || x > r.x1 + proud || z < r.z0 - proud || z > r.z1 + proud || floor < b.lo - 1e-9 || floor > b.hi + 1e-9) continue;
    const t = { n: (z - r.z0) / (r.z1 - r.z0), s: (r.z1 - z) / (r.z1 - r.z0), e: (x - r.x0) / (r.x1 - r.x0), w: (r.x1 - x) / (r.x1 - r.x0) }[b.up];
    const n = stairCount(b.lo, b.hi, STEP_RISE);
    y = Math.max(y, b.lo + (Math.min(n, Math.floor(t * n + (proud * n) / (b.up === 'n' || b.up === 's' ? r.z1 - r.z0 : r.x1 - r.x0)) + 1) / n) * (b.hi - b.lo));
  }
  return y;
}

/** A Wall's corners, end to end. */
const wayOf = (b: { readonly a: GroundPoint; readonly b: GroundPoint; readonly via?: readonly GroundPoint[] }): readonly GroundPoint[] => [b.a, ...(b.via ?? []), b.b];

/** Whether (x, z) is in something solid at height `y`: past a wall, in a Block, or in a Platform or Ramp higher than the floor at `from`. */
function solidAt(room: DrawnRoom, x: number, z: number, y: number, from: number): boolean {
  if (Math.abs(x) >= room.half[0] || Math.abs(z) >= room.half[1]) return true;
  if (room.brushes.some((b) => b.kind === 'block' && x >= b.rect.x0 && x <= b.rect.x1 && z >= b.rect.z0 && z <= b.rect.z1)) return true;
  // A Rail stops a Fighter as a Wall does: what is laid on and round it (a table, a pew, a tomb) is no further in the way.
  if (room.brushes.some((b) => b.kind === 'rail' && y > b.y - 0.1 && y <= b.y + b.height + 1 && offRail(b.a, b.b, x, z) < 0.06)) return true;
  // A Wall that stands in the room (a rack, a stone, a cell's bars) is as solid, straight or bent.
  if (room.brushes.some((b) => b.kind === 'wall' && y > b.bottom - 0.1 && y <= b.top + 1 && wayOf(b).some((q, k, way) => k > 0 && offRail(way[k - 1]!, q, x, z) < 0.06))) return true;
  const floor = roomFloorAt(room, x, z);
  return floor !== null && floor > from + 0.3 && y <= floor + 0.25;
}

/** How far (x, z) of `p` is from anything solid (m, in steps of 5 cm; 2 at most). */
function outOf(room: DrawnRoom, p: THREE.Vector3, floor: number): number {
  // Most of a model is on its walls and Blocks: told without looking about.
  const toWall = Math.min(room.half[0] - Math.abs(p.x), room.half[1] - Math.abs(p.z));
  if (toWall <= OUT) return Math.max(0, toWall);
  for (const b of room.brushes) {
    if (b.kind !== 'block') continue;
    const d = Math.hypot(Math.max(0, b.rect.x0 - p.x, p.x - b.rect.x1), Math.max(0, b.rect.z0 - p.z, p.z - b.rect.z1));
    if (d <= OUT) return d;
  }
  // So is how far it stands from a Rail or a Wall: measured, not looked for, or a post at the end of one would be missed.
  for (const b of room.brushes) {
    if (b.kind !== 'rail' && b.kind !== 'wall') continue;
    const [bottom, top] = b.kind === 'rail' ? [b.y, b.y + b.height] : [b.bottom, b.top];
    if (p.y <= bottom - 0.1 || p.y > top + 1) continue;
    const d = Math.min(...wayOf(b).flatMap((q, k, way) => (k > 0 ? [offRail(way[k - 1]!, q, p.x, p.z)] : [])));
    if (d <= OUT) return d;
  }
  for (let d = 0; d < 2; d += 0.05)
    for (let k = 0; k < (d === 0 ? 1 : 16); k++) if (solidAt(room, p.x + (d + 0.001) * Math.cos((k * Math.PI) / 8), p.z + (d + 0.001) * Math.sin((k * Math.PI) / 8), p.y, floor)) return d;
  return 2;
}

/** Points over the surface of `mesh`, no further than `step` apart. */
function* surfacePoints(mesh: THREE.Mesh, step: number): Generator<THREE.Vector3> {
  const at = mesh.geometry.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let k = 0; k < at.count; k += 3) {
    a.fromBufferAttribute(at, k), b.fromBufferAttribute(at, k + 1), c.fromBufferAttribute(at, k + 2);
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) yield new THREE.Vector3().addScaledVector(a, i / n).addScaledVector(b, j / n).addScaledVector(c, (n - i - j) / n);
  }
}

describe('the themed rooms', () => {
  it('each have a drawn room, a model with the nodes its doorways ask for, and its lights', () => {
    const shipped = readdirSync(dir).map((f) => f.replace(/\.glb$/, '')).sort();
    expect(artRooms().sort()).toEqual(shipped);
    for (const name of shipped) {
      const room = drawnRoom(name);
      expect(room, name).toBeDefined();
      const doors = SIDES.filter((s) => room.doorways[s] !== undefined);
      const nodes = scenes.get(name)!.children.map((o) => o.name).sort();
      // A palace's kit lays its rooms' walls and doorways (`dressesRooms`; themeKit.test.ts), so those models have only what fills a wall with no doorway, if anything.
const all = ART_NODES.filter((n) => n === 'base' || doors.some((s) => n.endsWith(`_${s}`)));
      const own = (n: string) => n === 'base' || (n.startsWith('wall_') && nodes.includes(n));
      expect(nodes, name).toEqual((dressesRooms(room.theme) ? all.filter(own) : all).sort());
      for (const l of (art as Record<string, { lights: { node: string }[] }>)[name]!.lights) expect(nodes, name).toContain(l.node);
    }
  });

  it('are twenty-three of a frozen keep, twelve of a palace, nine of a castle, and two each of a cave and hell', () => {
    const count: Record<string, number> = {};
    for (const name of Object.keys(art)) count[drawnRoom(name).theme!] = (count[drawnRoom(name).theme!] ?? 0) + 1;
    expect(count).toEqual({ castle: 9, cave: 2, frostkeep: 23, hell: 2, palace: 12 });
  });

  it('are textured by name, but for what is meant to be plain', () => {
    const names = new Set<string>();
    for (const s of scenes.values()) s.traverse((o) => o instanceof THREE.Mesh && names.add((o.material as THREE.Material).name));
    for (const n of names) expect(surfaceOf(n) !== null || isLava(n) || PLAIN.test(n), n).toBe(true);
  });

  it.each(artRooms())('%s keeps out of a Fighter\'s way: below reach, all of it is within 0.45 m of a wall, a Block or a Platform\'s side, or flat on the floor', (name) => {
    const room = drawnRoom(name);
    const all = SIDES.filter((s) => room.doorways[s] !== undefined);
    const bad = new Map<string, number>();
    for (const doors of [[], all])
      for (const mesh of layRoom(standing(name, doors), scenes.get(name)!))
        for (const p of surfacePoints(mesh, 0.2)) {
          if (Math.abs(p.x) >= room.half[0] || Math.abs(p.z) >= room.half[1]) continue;
          const floor = roomFloorAt(room, p.x, p.z);
          if (floor === null || p.y <= stepAt(room, p.x, p.z, floor) + FLAT || p.y >= floor + REACH) continue;
          const out = outOf(room, p, floor);
          if (out < OUT + 0.01) continue;
          const key = `${(mesh.material as THREE.Material).name} at ${Math.round(p.x)}, ${Math.round(p.y)}, ${Math.round(p.z)}`;
          bad.set(key, Math.max(bad.get(key) ?? 0, out));
        }
    expect([...bad.entries()].map(([k, out]) => `${k}: ${out.toFixed(2)} m out`)).toEqual([]);
  });

  it.each(artRooms())('%s leaves its doorways open: nothing hangs in a Passage\'s mouth below a Door\'s head', (name) => {
    const room = drawnRoom(name);
    const doors = SIDES.filter((s) => room.doorways[s] !== undefined);
    for (const mesh of layRoom(standing(name, doors), scenes.get(name)!))
      for (const p of surfacePoints(mesh, 0.2))
        for (const s of doors) {
          const [u, d] = s === 'n' || s === 's' ? [p.x, room.half[1] - Math.abs(p.z)] : [p.z, room.half[0] - Math.abs(p.x)];
          const on = s === 'n' ? p.z > 0 : s === 's' ? p.z < 0 : s === 'e' ? p.x > 0 : p.x < 0;
          if (!on || d > 0.6 || Math.abs(u) > 1.15) continue;
          const h = p.y - room.doorways[s]! * LEVEL_RISE;
          if (h > FLAT && h < 2.95) expect.fail(`${(mesh.material as THREE.Material).name} in doorway ${s} at ${u.toFixed(2)}, ${h.toFixed(2)}, ${d.toFixed(2)} out`);
        }
  });
});

describe('a model laid in a Hall', () => {
  it('turns, mirrors and slides as the room does, in every frame', () => {
    for (const frame of ROOM_FRAMES) {
      const r = standing('gaol', SIDES, { frame, x: 40, y: 3, z: -20, shift: [1, -1] });
      const q = framePoint({ x: 2, z: 5 }, frame);
      expect(new THREE.Vector3(2, 1, 5).applyMatrix4(nodeMatrix(r, 'base')!).toArray()).toEqual([40 + q.x, 4, -20 + q.z]);
      for (const own of SIDES) {
        const side = frameSide(own, frame);
        const along = side === 'n' || side === 's' ? [-1, 0] : [0, 1];
        const m = new THREE.Vector3(2, 1, 5).applyMatrix4(nodeMatrix(r, `door_${own}`)!).toArray();
        expect(m).toEqual([40 + q.x + along[0]!, 4, -20 + q.z + along[1]!]);
      }
    }
  });

  it('draws the frame of a doorway in use, and what fills the wall of one that is not', () => {
    for (const frame of ROOM_FRAMES) {
      const r = standing('gaol', ['n'], { frame });
      for (const own of SIDES) {
        const used = frameSide(own, frame) === 'n';
        expect(nodeMatrix(r, `door_${own}`) !== null).toBe(used);
        expect(nodeMatrix(r, `wall_${own}`) !== null).toBe(!used);
      }
    }
  });

  it('stands in the generated Floors, its doorways where the Passages come in, its flames in its Hall, with no clutter of the Floor\'s own', () => {
    const met = new Set<string>();
    for (let seed = 1; seed <= 4; seed++)
      for (const n of [5, 8]) {
        const arenaName = floorArenaName(seed, n);
        const { plan, source } = floorOf(tuning, arenaName)!;
        const dressed = dressedHalls(plan);
        if (dressed.size === 0) continue;
        const halls = new Set(dressed.keys());
        for (const [k, r] of dressed) {
          met.add(r.name);
          const hall = plan.halls[k]!;
          const joined = plan.passages.filter((p) => p.a === k || p.b === k).length;
          expect(r.doors.size).toBe(joined);
          // Each is a wall the room lets a doorway on.
          const own = SIDES.filter((s) => nodeMatrix(r, `door_${s}`) !== null);
          for (const s of own) expect(drawnRoom(r.name).doorways[s], `${r.name} ${s}`).toBeDefined();
          for (const f of artFlames([r])) expect(f.x >= hall.rect.x0 && f.x <= hall.rect.x1 && f.z >= hall.rect.z0 && f.z <= hall.rect.z1).toBe(true);
        }
        const clutter = clutterOf(plan, arenaOf(arenaTuning(tuning, arenaName), arenaName), { fireRadius: tuning.delver.fireRadius, flames: [], dressed: halls });
        for (const h of clutter.heaps) for (const k of halls) {
          const { rect, y } = plan.halls[k]!;
          expect(Math.abs(h.y - y) < 3 && h.x > rect.x0 && h.x < rect.x1 && h.z > rect.z0 && h.z < rect.z1).toBe(false);
        }
        // Its Blocks are the model's to draw, not the map model's.
        const ids = dressedBlocks(dressed.values());
        for (const id of ids.keys()) expect(source.brushes.find((b) => b.id === id)?.kind).toBe('block');
      }
    expect(met.size).toBeGreaterThanOrEqual(4);
  }, 120_000);
});
