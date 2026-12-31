/**
 * The few solids the low-poly Weapons, shield and Throwables are made of (`weaponModels.ts`, `throwableLooks.ts`): every one is a loft, a
 * closed outline carried through a row of stations, with one flat normal and one flat colour a face. Each geometry has the same attributes
 * (position, normal, uv, color), so any of them merge.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A corner of a ring: where it is and how far across the piece (0 to 1) it lies, for what is drawn on the steel. */
type Corner = readonly [x: number, y: number, z: number, u: number];
/** One colour (0xRRGGBB), or one a face by where its middle is. */
export type Paint = number | ((x: number, y: number, z: number) => number);

/** `u` of a part no engraving or blood is drawn on, and its `v`: a spot every engraving leaves bare (`enchantPattern`). */
const PLAIN: readonly [number, number] = [0.3, 0.02];

/**
 * Join `rings` (each the same number of corners, in the same order round) with flat faces and close both ends. `along`: how far along the
 * piece (0 to 1) a height is, for the uv; absent, the piece is plain.
 */
function loft(rings: readonly (readonly Corner[])[], paint: Paint, along?: (y: number) => number): THREE.BufferGeometry {
  const tris: [Corner, Corner, Corner][] = [];
  const n = rings[0]!.length;
  for (let r = 0; r + 1 < rings.length; r++) {
    const [a, b] = [rings[r]!, rings[r + 1]!];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tris.push([a[i]!, a[j]!, b[j]!], [a[i]!, b[j]!, b[i]!]);
    }
  }
  const [first, last] = [rings[0]!, rings[rings.length - 1]!];
  for (let i = 1; i + 1 < n; i++) tris.push([first[0]!, first[i + 1]!, first[i]!], [last[0]!, last[i]!, last[i + 1]!]);

  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const a = new THREE.Vector3();
  const solid = tris.filter(([p, q, s]) => {
    a.set(p[0], p[1], p[2]);
    ab.set(q[0], q[1], q[2]).sub(a);
    ac.set(s[0], s[1], s[2]).sub(a);
    return ab.cross(ac).lengthSq() > 1e-16;
  });
  // Wound outward whichever way round the rings were given.
  let volume = 0;
  for (const [p, q, s] of solid) volume += p[0] * (q[1] * s[2] - q[2] * s[1]) + p[1] * (q[2] * s[0] - q[0] * s[2]) + p[2] * (q[0] * s[1] - q[1] * s[0]);

  const position: number[] = [];
  const uv: number[] = [];
  const colour: number[] = [];
  const c = new THREE.Color();
  for (const [p, q, s] of solid) {
    c.setHex(typeof paint === 'number' ? paint : paint((p[0] + q[0] + s[0]) / 3, (p[1] + q[1] + s[1]) / 3, (p[2] + q[2] + s[2]) / 3));
    for (const k of volume < 0 ? [p, s, q] : [p, q, s]) {
      position.push(k[0], k[1], k[2]);
      if (along) uv.push(k[3], along(k[1]));
      else uv.push(...PLAIN);
      colour.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  return g;
}

/** A round piece standing along y with `sides` flat sides: at each station its height, its radius, and how far off the axis its middle is along z. `phase`: how far round its first corner stands, in sides. */
export function turned(stations: readonly (readonly [y: number, radius: number, z?: number])[], sides: number, paint: Paint, phase = 0.5): THREE.BufferGeometry {
  const [from, to] = [stations[0]![0], stations[stations.length - 1]![0]];
  const rings = stations.map(([y, r, z = 0]) =>
    Array.from({ length: sides }, (_, i): Corner => {
      const a = ((i + phase) / sides) * 2 * Math.PI;
      return [Math.cos(a) * r, y, z + Math.sin(a) * r, 0.5 + Math.sin(a) / 2];
    }),
  );
  return loft(rings, paint, (y) => (y - from) / (to - from));
}

/** A round piece lying along x (a wheel pommel), its middle at height `y`: at each station its x and radius. */
export function wheel(y: number, stations: readonly (readonly [x: number, radius: number])[], sides: number, paint: Paint): THREE.BufferGeometry {
  const rings = stations.map(([x, r]) =>
    Array.from({ length: sides }, (_, i): Corner => {
      const a = ((i + 0.5) / sides) * 2 * Math.PI;
      return [x, y + Math.cos(a) * r, Math.sin(a) * r, 0];
    }),
  );
  return loft(rings, paint);
}

/** A bar lying along z (a crossguard, a hammer's head, a hook): at each station its z, its middle's height, and half its size along x and y; `chamfer`: how much of each corner is cut off. `across`: each station's `u`, for one the steel is engraved on. */
export function bar(stations: readonly (readonly [z: number, y: number, halfX: number, halfY: number])[], paint: Paint, chamfer = 0, across?: readonly number[]): THREE.BufferGeometry {
  const keep = 1 - chamfer;
  const outline: readonly (readonly [number, number])[] = chamfer > 0 ? [[1, keep], [keep, 1], [-keep, 1], [-1, keep], [-1, -keep], [-keep, -1], [keep, -1], [1, -keep]] : [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const rings = stations.map(([z, y, hx, hy], i) => outline.map(([sx, sy]): Corner => [sx * hx, y + sy * hy, z, across?.[i] ?? 0]));
  const ys = rings.flat().map((c) => c[1]);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  return loft(rings, paint, across ? (y) => (y - low) / (high - low) : undefined);
}

/** A blade's station: its height, its back and front edges along z, its thickness, and for a double-edged one how far it is hollowed by a fuller (0: a ridge down its middle, 1: a groove). */
export type BladeStation = readonly [y: number, back: number, front: number, thick: number, fuller?: number];

/**
 * A blade along y, thick nearly to its edges (a plain diamond is so thin seen aslant that at 240 lines it breaks into dots), `v` running from its first station to its last. `double`: sharp on both sides, a ridge or a fuller down its middle;
 * `single`: sharp in front (+z), with a flat back; `axe`: flat, sharp only at its very front.
 */
export function blade(stations: readonly BladeStation[], kind: 'double' | 'single' | 'axe', paint: Paint = 0xffffff): THREE.BufferGeometry {
  const rings = stations.map(([y, back, front, thick, fuller = 0]) => {
    const h = thick / 2;
    // Half the outline, front to back: how far across (0 back, 1 front) and how thick there.
    const half: readonly (readonly [number, number])[] =
      kind === 'double'
        ? [[1, 0], [0.82, h * (0.86 + 0.14 * fuller)], [0.5, h * (1 - 0.75 * fuller)], [0.18, h * (0.86 + 0.14 * fuller)], [0, 0]]
        : kind === 'single'
          ? [[1, 0], [0.72, h * 0.95], [0, h]]
          : [[1, 0], [0.72, h], [0, h]];
    const corner = ([u, x]: readonly [number, number], side: number): Corner => [x * side, y, back + (front - back) * u, u];
    // (A middle corner on both sides; one at the axis only once.)
    return [...half.map((p) => corner(p, 1)), ...half.filter(([, x], i) => i > 0 && !(kind === 'double' && x === 0 && i === half.length - 1)).reverse().map((p) => corner(p, -1))];
  });
  const [from, to] = [stations[0]![0], stations[stations.length - 1]![0]];
  return loft(rings, paint, (y) => (y - from) / (to - from));
}

/** `parts` as one geometry (they are freed). */
export function merged(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  for (const p of parts) p.dispose();
  if (!g) throw new Error('Could not merge the parts of a low-poly model');
  return g;
}

/** A three.js primitive as these pieces are: flat faces, one colour, plain. */
export function plain(g: THREE.BufferGeometry, paint: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  const n = flat.getAttribute('position').count;
  const c = new THREE.Color(paint);
  flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  flat.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => PLAIN).flat(), 2));
  flat.computeVertexNormals();
  return flat;
}

/** Turn a piece standing along y to point along +z, its front (+z) to +x and its flat (x) up: a thrown Weapon's frame. */
export function pointingForward(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
}

/** How many triangles `g` has. */
export const triangles = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
