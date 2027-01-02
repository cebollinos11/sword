/**
 * A theme's kit drawn (docs/plans/castle-dungeon.md): the parts of `public/models/kits/<theme>.glb` (art/build_castle_kit.py) where `themeKit.ts` lays them. A Hall or Passage is
 * at most three meshes (its stone, its timber, what is flat-coloured, and one more for what glows), its materials' colours in its vertices, with bounds of its own: one behind the camera or past the fog
 * costs nothing. Until the kit is read the Floor is drawn from its Brushes alone, its pillars included, so nothing that stops a Fighter is ever unseen.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BlockBrush } from '../map/source';
import { MATERIAL_LOOKS } from '../mapEditor/look';
import type { ThemeName } from '../sim/delver/theme';
import type { GlowUniforms } from './delverGlow';
import { MeshBuckets } from './meshBuckets';
import { drawnMeshes } from './roomArt';
import { kitTones, layKit, ownsBrush, type KitFloor, type KitPiece, type KitRegion } from './themeKit';
import { applyTriplanar, surfaceOf, type Surface } from './triplanar';

/** One material's triangles of a part, corners in order, with the bucket they are drawn in and their colour. */
interface Shape {
  /** Its material's name, less `Room_`. */
  readonly name: string;
  readonly bucket: Surface | 'flat' | 'glow';
  readonly colour: readonly [number, number, number];
  readonly at: Float32Array;
}
type Kit = ReadonlyMap<string, readonly Shape[]>;

const kits = new Map<ThemeName, Promise<Kit>>();

/** A loaded kit's parts, by name. */
export function readKit(scene: THREE.Object3D): Kit {
  scene.updateMatrixWorld(true);
  const out = new Map<string, Shape[]>();
  for (const node of scene.children) {
    const shapes: Shape[] = [];
    node.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      const glows = m.emissive.getHex() !== 0 && m.emissiveIntensity > 0;
      const c = glows ? m.emissive.clone().multiplyScalar(m.emissiveIntensity) : m.color;
      const pos = (o.geometry as THREE.BufferGeometry).getAttribute('position');
      const index = (o.geometry as THREE.BufferGeometry).index;
      const n = index ? index.count : pos.count;
      const at = new Float32Array(n * 3);
      const v = new THREE.Vector3();
      for (let k = 0; k < n; k++) v.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(o.matrixWorld).toArray(at, k * 3);
      shapes.push({ name: m.name.replace(/^Room_/, ''), bucket: glows ? 'glow' : (surfaceOf(m.name) ?? 'flat'), colour: [c.r, c.g, c.b], at });
    });
    out.set(node.name, shapes);
  }
  return out;
}

function kitOf(theme: ThemeName): Promise<Kit> {
  let p = kits.get(theme);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kits/${theme}.glb`).then((g) => readKit(g.scene));
    kits.set(theme, p);
    p.catch(() => kits.delete(theme));
  }
  return p;
}

/** The pieces' triangles by bucket, in one geometry each: flat normals, colours by vertex. */
export function kitGeometries(pieces: readonly KitPiece[], kit: Kit, tones: ReturnType<typeof kitTones> = {}): Map<Shape['bucket'], THREE.BufferGeometry> {
  const counts = new Map<Shape['bucket'], number>();
  for (const { part } of pieces) for (const s of kit.get(part) ?? []) counts.set(s.bucket, (counts.get(s.bucket) ?? 0) + s.at.length);
  const out = new Map<Shape['bucket'], { position: Float32Array; normal: Int8Array; colour: Float32Array | Uint16Array; n: number }>();
  for (const [bucket, n] of counts) out.set(bucket, { position: new Float32Array(n), normal: new Int8Array((n / 3) * 4), colour: bucket === 'glow' ? new Float32Array(n) : new Uint16Array((n / 3) * 4), n: 0 });
  // Each palette's colours, read out once.
  const palettes = new Map(Object.entries(tones).map(([tone, colours]) => [tone, new Map(Object.entries(colours).map(([name, hex]) => [name, new THREE.Color(hex).toArray()]))]));
  for (const { part, m, tone } of pieces) {
    const palette = tone === undefined ? undefined : palettes.get(tone);
    const [a, b, c, d, e, f, g, h, i, ox, oy, oz] = m as [number, number, number, number, number, number, number, number, number, number, number, number];
    for (const { name, bucket, colour: own, at } of kit.get(part) ?? []) {
      const colour = palette?.get(name) ?? own;
      const o = out.get(bucket)!;
      const { position: p, normal, colour: col } = o;
      let k = o.n;
      for (let t = 0; t < at.length; t += 9) {
        for (let v = 0; v < 9; v += 3) {
          const [x, y, z] = [at[t + v]!, at[t + v + 1]!, at[t + v + 2]!];
          p[k + v] = a * x + d * y + g * z + ox;
          p[k + v + 1] = b * x + e * y + h * z + oy;
          p[k + v + 2] = c * x + f * y + i * z + oz;
        }
        const [ux, uy, uz] = [p[k + 3]! - p[k]!, p[k + 4]! - p[k + 1]!, p[k + 5]! - p[k + 2]!];
        const [vx, vy, vz] = [p[k + 6]! - p[k]!, p[k + 7]! - p[k + 1]!, p[k + 8]! - p[k + 2]!];
        const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        for (let v = 0; v < 3; v++) {
          const q = (k / 3 + v) * 4;
          normal[q] = nx * l;
          normal[q + 1] = ny * l;
          normal[q + 2] = nz * l;
          if (bucket === 'glow') {
            col[k + v * 3] = colour[0];
            col[k + v * 3 + 1] = colour[1];
            col[k + v * 3 + 2] = colour[2];
          } else {
            col[q] = colour[0] * 65535;
            col[q + 1] = colour[1] * 65535;
            col[q + 2] = colour[2] * 65535;
            col[q + 3] = 65535;
          }
        }
        k += 9;
      }
      o.n = k;
    }
  }
  const meshes = new Map<Shape['bucket'], THREE.BufferGeometry>();
  for (const [bucket, o] of out) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(o.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(o.normal, 4, true));
    geometry.setAttribute('color', bucket === 'glow' ? new THREE.BufferAttribute(o.colour, 3) : new THREE.BufferAttribute(o.colour, 4, true));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshes.set(bucket, geometry);
  }
  return meshes;
}

/** The name of the group `themeKitModel` returns. */
export const KIT_GROUP = 'themeKit';

/** The kit of `theme` laid as `regions` say, put in once read (`loaded`); `standIns` (its pillars as plain Blocks) are shown until then, and for good if it cannot be read. */
export function themeKitModel(theme: ThemeName, regions: readonly KitRegion[], glow: GlowUniforms | undefined, standIns: readonly THREE.Object3D[]): { group: THREE.Group; loaded: Promise<void> } {
  const group = new THREE.Group();
  group.name = KIT_GROUP;
  for (const o of standIns) group.add(o);
  const materials = new Map<Shape['bucket'], THREE.Material>();
  const materialOf = (bucket: Shape['bucket']): THREE.Material => {
    let m = materials.get(bucket);
    if (!m) {
      m = bucket === 'glow' ? new THREE.MeshBasicMaterial({ name: 'Kit_Glow', vertexColors: true, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ name: `Kit_${bucket}`, vertexColors: true, side: THREE.DoubleSide });
      if (bucket !== 'glow' && bucket !== 'flat') applyTriplanar(m, bucket, glow);
      materials.set(bucket, m);
    }
    return m;
  };
  const loaded = kitOf(theme)
    .then((kit) => {
      for (const o of standIns) {
        o.removeFromParent();
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      }
      for (const r of regions)
        for (const [bucket, geometry] of kitGeometries(r.pieces, kit, kitTones(theme))) {
          const mesh = new THREE.Mesh(geometry, materialOf(bucket));
          mesh.name = `${r.id}_${bucket}`;
          mesh.matrixAutoUpdate = false;
          group.add(mesh);
        }
    })
    .catch((e: unknown) => console.error(`Theme kit "${theme}" failed to load`, e));
  return { group, loaded };
}

const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
const view = new THREE.Box3();
const corner = new THREE.Vector3();
/** Each part's box in the world, read the first time it is asked for: nothing of a Floor's model moves. */
const boxes = new WeakMap<THREE.Object3D, THREE.Box3>();
function boxOf(mesh: THREE.Mesh): THREE.Box3 {
  let box = boxes.get(mesh);
  if (!box) {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    mesh.updateWorldMatrix(true, false);
    boxes.set(mesh, (box = geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)));
  }
  return box;
}
const inView = (box: THREE.Box3): boolean => view.intersectsBox(box) && frustum.intersectsBox(box);

/** Leave out of the next drawing what of `group` (a kit, or modelled rooms: its meshes are its own children) is out of `camera`'s sight, by each part's box: a Hall is wide and flat, so the sphere three.js tests by itself also takes in Halls beside the view and behind it. A box can pass every side of the view and still lie off its corner, so the view's own box is tried too. */
export function cullRooms(group: THREE.Object3D, camera: THREE.Camera): void {
  const inSight = sightOf(camera);
  for (const o of group.children) if (o instanceof THREE.Mesh) o.visible = inSight(boxOf(o));
}

/** Whether a box in the world is in `camera`'s sight, as `cullRooms` tells it. Good until asked for another camera, or the camera moves. */
export function sightOf(camera: THREE.Camera): (box: THREE.Box3) => boolean {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  view.makeEmpty();
  for (let k = 0; k < 8; k++) view.expandByPoint(corner.set(k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1).unproject(camera));
  return inView;
}

/** Lay its theme's kit over `floor` into `model`, the `pillars` it draws plain stone until it is read. Resolves once it is in. */
export function layTheme(model: THREE.Object3D, floor: KitFloor, pillars: readonly BlockBrush[], glow: GlowUniforms | undefined, regions: readonly KitRegion[] = layKit(floor)): Promise<void> {
  const plain = new MeshBuckets();
  for (const { id, rect, top } of pillars) plain.box(MATERIAL_LOOKS.stone, rect.x0, (floor.halls.find((h) => ownsBrush(h, id))?.y ?? top - 6) - 6, rect.z0, rect.x1, top, rect.z1);
  const { group, loaded } = themeKitModel(floor.theme, regions, glow, drawnMeshes(plain.meshes(), glow));
  model.add(group);
  return loaded;
}
