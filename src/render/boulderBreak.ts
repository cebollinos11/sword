/**
 * A boulder breaking up (`castView.ts` plays it, over the shock it strikes the ground with): chunks of it burst out of where it broke, bounce once and lie a
 * moment before they are gone, in a cloud of its dust. On a body or a shield as on the ground: what flies falls to the ground below.
 *
 * Made to be cheap: where each chunk goes is found once, as it breaks (`breakUp`), and after that is a sum a frame; every chunk of every boulder is one draw.
 * Render only, and a pure function of where it broke and how long ago, so a scrub, a Rollback or a replay draws the same.
 */
import * as THREE from 'three';
import { groundBelow, wallHit, type Vec3 } from '../sim';
import type { ArenaGeometry } from '../tuning';
import { scatter, type Mote } from './motes';
import { BOULDER_GREYS, BOULDER_RADIUS } from './throwableLooks';

/** Chunks a boulder breaks into, and how many boulders' chunks may be about at once. */
export const CHUNKS = 26;
const BOULDERS = 4;
/** When (s) after the break its chunks start to go, and are gone. */
const CHUNKS_GO = 1.1;
export const CHUNKS_GONE = 1.6;
/** How long (s) its dust hangs, and how many motes it is: few and big, as what covers the screen costs more than what is counted. */
const DUST_SECONDS = 0.85;
const PUFFS = 16;
const GRIT = 22;
const GRAVITY = 9.8;
/** The share of its speed a chunk keeps as it bounces, up and along. */
const BOUNCE_UP = 0.35;
const BOUNCE_ALONG = 0.45;

/** One chunk's way: whence, how fast along the ground (x, z) and up, and the ground it falls to (`down` s after the break; -Infinity: into a pit). */
export interface Chunk {
  readonly from: Vec3;
  readonly vx: number;
  readonly vz: number;
  readonly up: number;
  readonly ground: number;
  readonly down: number;
  readonly size: number;
}

/** When (s) something sent up at `up` m/s from `y` comes down to `ground`. */
const fallsAt = (y: number, up: number, ground: number): number => (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(0, y - ground))) / GRAVITY;

/** The chunks of a boulder that broke at `at`. One that would go into a Wall comes back off it. */
export function breakUp(at: Vec3, arena: ArenaGeometry | undefined): readonly Chunk[] {
  const under = (x: number, z: number) => (arena ? (groundBelow(arena, x, z, at.y + 0.3)?.y ?? -Infinity) : at.y);
  const below = under(at.x, at.z);
  return Array.from({ length: CHUNKS }, (_, k) => {
    const turn = ((k + scatter(k, 11)) / CHUNKS) * 2 * Math.PI;
    // A few big lumps that drop near, and smaller ones flung farther.
    const big = k % 5 === 0;
    const speed = big ? 1 + 1.2 * scatter(k, 42) : 1.8 + 3 * scatter(k, 42);
    const up = big ? 1.5 + 1.5 * scatter(k, 47) : 2.2 + 3.4 * scatter(k, 47);
    const out = BOULDER_RADIUS * 0.5 * scatter(k, 53);
    let [x, z] = [Math.sin(turn), Math.cos(turn)];
    const y = at.y + 0.1 + BOULDER_RADIUS * scatter(k, 59);
    const lands = out + speed * fallsAt(y, up, Number.isFinite(below) ? below : at.y);
    if (arena && wallHit({ x: at.x, y, z: at.z }, { x: at.x + x * lands, y, z: at.z + z * lands }, arena)) [x, z] = [-x, -z];
    const ground = under(at.x + x * lands, at.z + z * lands);
    return {
      from: { x: at.x + x * out, y, z: at.z + z * out },
      vx: x * speed,
      vz: z * speed,
      up,
      ground,
      down: fallsAt(y, up, ground),
      size: big ? 0.2 + 0.09 * scatter(k, 16) : 0.07 + 0.1 * scatter(k, 16),
    };
  });
}

/** Where chunk `c` is `age` seconds after the break, and how far (s) it has tumbled: written to `out`. */
export function chunkAt(c: Chunk, age: number, out: { x: number; y: number; z: number; tumbled: number }): void {
  const t = Math.min(age, c.down);
  let along = t;
  out.tumbled = t;
  out.y = c.from.y + c.up * t - (GRAVITY * t * t) / 2;
  if (age >= c.down) {
    // It comes up once more, then lies where it fell.
    const up = (GRAVITY * c.down - c.up) * BOUNCE_UP;
    const s = Math.min(age - c.down, (2 * up) / GRAVITY);
    along += s * BOUNCE_ALONG;
    out.tumbled += s * BOUNCE_ALONG;
    out.y = c.ground + up * s - (GRAVITY * s * s) / 2;
  }
  out.x = c.from.x + c.vx * along;
  out.z = c.from.z + c.vz * along;
}

/** The dust of a boulder that broke at `at`, `age` seconds after it: puffs billowing out and up, and grit flung through them. */
export function breakDust(at: Vec3, age: number): Mote[] {
  const out: Mote[] = [];
  if (age < 0 || age >= DUST_SECONDS) return out;
  const old = age / DUST_SECONDS;
  // Out fast, and soon slowed by the air.
  const gone = 1 - (1 - old) ** 3;
  for (let k = 0; k < PUFFS; k++) {
    const turn = ((k + scatter(k, 21)) / PUFFS) * 2 * Math.PI;
    const d = (0.25 + 1.1 * scatter(k, 22)) * gone;
    const grey = 0.5 + 0.14 * scatter(k, 23);
    out.push({
      at: { x: at.x + Math.sin(turn) * d, y: at.y + 0.25 + (0.2 + 0.9 * scatter(k, 24)) * gone, z: at.z + Math.cos(turn) * d },
      colour: [grey, grey * 0.94, grey * 0.84],
      size: (0.55 + 0.4 * scatter(k, 25)) * (0.5 + 0.9 * gone),
      alpha: 0.6 * (1 - old) ** 1.4,
      core: 0,
    });
  }
  for (let k = 0; k < GRIT; k++) {
    const turn = scatter(k, 31) * 2 * Math.PI;
    const d = (1.2 + 1.8 * scatter(k, 32)) * gone;
    const grey = 0.36 + 0.2 * scatter(k, 33);
    out.push({
      at: { x: at.x + Math.sin(turn) * d, y: at.y + 0.3 + (2.4 * scatter(k, 34) + 0.5) * age * (1 - old), z: at.z + Math.cos(turn) * d },
      colour: [grey, grey * 0.95, grey * 0.88],
      size: 0.05 + 0.06 * scatter(k, 35),
      alpha: 0.9 * (1 - old),
      core: 0,
    });
  }
  return out;
}

const placed = new THREE.Object3D();
const where = { x: 0, y: 0, z: 0, tumbled: 0 };

/** Every boulder's chunks in a scene, in one draw. Each frame: `begin`, `add` each boulder that broke, `end`. */
export class ChunkMesh {
  readonly mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), CHUNKS * BOULDERS);
  private n = 0;

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Coloured once, before it is first drawn: a colour added later would be another shader.
    const colour = new THREE.Color();
    for (let i = 0; i < CHUNKS * BOULDERS; i++) this.mesh.setColorAt(i, colour.setHex(BOULDER_GREYS[(i * 7) % BOULDER_GREYS.length]!));
    this.mesh.count = 0;
  }

  begin(): void {
    this.n = 0;
  }

  /** `age` in seconds since it broke. One too many at once is left out. */
  add(chunks: readonly Chunk[], age: number): void {
    if (age < 0 || age >= CHUNKS_GONE || this.n + chunks.length > this.mesh.instanceMatrix.count) return;
    const left = Math.min(1, (CHUNKS_GONE - age) / (CHUNKS_GONE - CHUNKS_GO));
    chunks.forEach((c, k) => {
      chunkAt(c, age, where);
      const size = c.size * left;
      // (Its middle a little over the ground it lies on.)
      placed.position.set(where.x, where.y + size * 0.55, where.z);
      const turn = where.tumbled * (5 + 7 * scatter(k, 17)) + k;
      placed.rotation.set(turn, turn * 0.6, k);
      placed.scale.set(size, size * 0.75, size * 1.15);
      placed.updateMatrix();
      this.mesh.setMatrixAt(this.n++, placed.matrix);
    });
  }

  /** Sends only what is drawn, and nothing at all while there is none. */
  end(): void {
    this.mesh.count = this.n;
    if (this.n === 0) return;
    const m = this.mesh.instanceMatrix;
    m.clearUpdateRanges();
    m.addUpdateRange(0, this.n * 16);
    m.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
