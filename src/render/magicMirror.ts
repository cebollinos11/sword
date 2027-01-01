/**
 * A Mirror Hall's magic mirror on screen (docs/plans/mirror.md): a tall arched glass in a gilt frame, set in the face of its Block (a stone pier the
 * Floor's model draws). The glass is no true mirror but a slow swirl of its own light; it brightens as the party stands before it, cracks from its middle out
 * while the Door is locked, and bursts: its shards fly out into the Hall and lie there a while, and the frame is left empty. On the floor, the edge of
 * the zone the party stands in, lit as it counts. Render only; `DelverMarks` owns it.
 */
import * as THREE from 'three';
import type { DelverMirror } from '../sim/delver';
import { glassOf } from '../sim/delverMirror';

/** The mirror as `DelverMarks` draws it: its marker, and how far along it is: its stand (0 to 1), its cracks (0 to 1), and whether it has burst. */
export interface MirrorView {
  readonly mirror: DelverMirror;
  readonly stand: number;
  readonly crack: number;
  readonly burst: boolean;
}

/** The glass: this wide (m), its straight sides this high, its arch this much higher, its foot this far over the floor. */
const WIDE = 2.6;
const SIDE = 2.1;
const ARCH = 1.1;
const FOOT = 0.25;
/** The frame round it: this wide and this deep (m); under a low ceiling the whole is scaled down to leave this much (m). */
const RIM = 0.24;
const DEEP = 0.2;
const CLEARANCE = 0.15;
const GILT = 0xb08a3c;
const BACK = 0x07060c;
/** The zone's edge on the floor: its width (m), its height over it, its colour. */
const EDGE = 0.08;
const LIFT = 0.03;
const EDGE_COLOUR = 0xa88cff;

/** The shards: how many, the seconds they lie before they shrink away, and take to. */
const SHARDS = 110;
const LIE_SECONDS = 9;
const SHRINK_SECONDS = 2;
const GRAVITY = 9.8;
/** The burst's flash: its seconds. */
const FLASH_SECONDS = 0.7;

const VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float time;
uniform float stand;
uniform float crack;
varying vec2 vAt;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 19.7)); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float clouds(vec2 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1 + 3.1) + 0.2 * noise(p * 4.3 - 1.7); }
void main() {
  vec2 middle = vAt - vec2(0.0, 1.55);
  float r = length(middle);
  // The swirl turns faster as the party stands before it.
  float turn = time * 0.12 + (1.6 + stand) / (0.55 + r);
  vec2 p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * middle * 1.4;
  float c = clouds(p + vec2(clouds(p + time * 0.1), clouds(p - time * 0.08)) * 1.6);
  vec3 colour = mix(vec3(0.02, 0.02, 0.07), vec3(0.20, 0.16, 0.52), smoothstep(0.25, 0.7, c));
  colour = mix(colour, vec3(0.62, 0.66, 1.0), smoothstep(0.58, 0.92, c) * (0.55 + 0.35 * stand));
  // A sheen across the glass.
  colour += vec3(0.16, 0.17, 0.24) * smoothstep(0.12, 0.0, abs(fract(vAt.x * 0.24 + vAt.y * 0.16 + 0.35) - 0.5));
  colour *= 1.0 + 0.9 * stand + 1.2 * crack;
  // The cracks: the edges of cells, out to where they have got.
  vec2 g = vAt * 2.6;
  vec2 cell = floor(g);
  float first = 9.0;
  float second = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 n = cell + vec2(float(x), float(y));
    float d = length(n + hash2(n) - g);
    if (d < first) { second = first; first = d; } else if (d < second) second = d;
  }
  float reach = crack * 2.6;
  float line = (1.0 - smoothstep(0.0, 0.07, second - first)) * smoothstep(reach, reach - 0.35, r) * step(0.001, crack);
  colour = mix(colour, vec3(1.0, 0.97, 1.0) * (1.2 + crack), line);
  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The arched outline `grow` m out from the glass's, its foot at y = 0 less `grow`. */
function arch<T extends THREE.Path>(path: T, grow: number): T {
  const half = WIDE / 2 + grow;
  path.moveTo(-half, -grow);
  path.lineTo(half, -grow);
  path.lineTo(half, SIDE);
  path.absellipse(0, SIDE, half, ARCH + grow, 0, Math.PI, false, 0);
  path.lineTo(-half, -grow);
  return path;
}

/** A shard in flight or lying: where it is (in the mirror's own frame), how it flies and turns. */
interface Shard {
  readonly at: THREE.Vector3;
  readonly v: THREE.Vector3;
  readonly turn: THREE.Euler;
  readonly spin: THREE.Vector3;
  readonly size: number;
}

export class MagicMirror {
  readonly root = new THREE.Group();
  private readonly stage = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly uniforms = { time: { value: 0 }, stand: { value: 0 }, crack: { value: 0 } };
  private readonly glass: THREE.Mesh;
  private readonly flash: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly edge: THREE.MeshBasicMaterial;
  private readonly shards: THREE.InstancedMesh;
  private flying: Shard[] = [];
  /** Seconds since it burst before our eyes; negative: it has not (one that had burst when first drawn has no shards). */
  private since = -1;
  private burst: boolean;
  private wanted: MirrorView;
  private readonly scale: number;

  /** `top`: its Hall's ceiling (m). */
  constructor(view: MirrorView, top: number) {
    const m = view.mirror;
    this.wanted = view;
    this.burst = view.burst;
    this.root.name = 'magicMirror';
    const { at, out } = glassOf(m);
    const whole = FOOT + SIDE + ARCH + RIM;
    this.scale = Math.min(1, (top - m.y - CLEARANCE) / whole);
    // Its own frame: +z out of the glass, y from the glass's foot.
    this.stage.position.set(at.x + out.x * 0.02, m.y + FOOT * this.scale, at.z + out.z * 0.02);
    this.stage.rotation.y = Math.atan2(out.x, out.z);
    this.stage.scale.setScalar(this.scale);
    this.root.add(this.stage);

    const pane = this.own(new THREE.ShapeGeometry(arch(new THREE.Shape(), 0), 24));
    const back = new THREE.Mesh(pane, this.own(new THREE.MeshBasicMaterial({ color: BACK })));
    this.stage.add(back);
    this.glass = new THREE.Mesh(pane, this.own(new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT })));
    this.glass.position.z = 0.05;
    this.glass.visible = !view.burst;
    this.stage.add(this.glass);
    this.addFrame();
    this.flash = new THREE.Mesh(pane, this.own(new THREE.MeshBasicMaterial({ color: 0xcfc4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.flash.position.z = 0.1;
    this.flash.visible = false;
    this.stage.add(this.flash);

    this.edge = this.own(new THREE.MeshBasicMaterial({ color: EDGE_COLOUR, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.addEdge(m);

    const shard = this.own(new THREE.BufferGeometry());
    shard.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.55, -0.25, 0, 0.05, 0.6, 0], 3));
    shard.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    this.shards = new THREE.InstancedMesh(shard, this.own(new THREE.MeshBasicMaterial({ color: 0x9c94e8, side: THREE.DoubleSide })), SHARDS);
    this.shards.frustumCulled = false;
    this.shards.visible = false;
    this.stage.add(this.shards);
    this.setView(view);
  }

  private own<T extends { dispose(): void }>(resource: T): T {
    this.owned.push(resource);
    return resource;
  }

  /** The gilt frame, its crest, and the jagged glass still held in it once it has burst. */
  private addFrame(): void {
    const gilt = this.own(new THREE.MeshLambertMaterial({ color: GILT, flatShading: true }));
    const ring = (grow: number, hole: number, depth: number) => {
      const shape = arch(new THREE.Shape(), grow);
      shape.holes.push(arch(new THREE.Path(), hole));
      const mesh = new THREE.Mesh(this.own(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1, curveSegments: 20 })), gilt);
      mesh.castShadow = true;
      this.stage.add(mesh);
    };
    ring(RIM, RIM * 0.55, DEEP);
    ring(RIM * 0.55, 0, DEEP * 0.55);
    const gem = new THREE.Mesh(this.own(new THREE.OctahedronGeometry(0.17)), this.own(new THREE.MeshBasicMaterial({ color: 0x8f78ff })));
    gem.position.set(0, SIDE + ARCH + RIM * 0.55, DEEP);
    gem.scale.set(1, 1.3, 0.6);
    this.stage.add(gem);
    const knob = this.own(new THREE.OctahedronGeometry(0.16, 1));
    for (const side of [-1, 1])
      for (const y of [-RIM * 0.5, SIDE]) {
        const mesh = new THREE.Mesh(knob, gilt);
        mesh.position.set(side * (WIDE / 2 + RIM * 0.5), y, DEEP * 0.9);
        this.stage.add(mesh);
      }
  }

  /** The edge of the zone before it. */
  private addEdge({ zone, y }: DelverMirror): void {
    const [w, d] = [zone.x1 - zone.x0, zone.z1 - zone.z0];
    const shape = new THREE.Shape([new THREE.Vector2(-w / 2, -d / 2), new THREE.Vector2(w / 2, -d / 2), new THREE.Vector2(w / 2, d / 2), new THREE.Vector2(-w / 2, d / 2)]);
    const [iw, id] = [w / 2 - EDGE, d / 2 - EDGE];
    shape.holes.push(new THREE.Path([new THREE.Vector2(-iw, -id), new THREE.Vector2(iw, -id), new THREE.Vector2(iw, id), new THREE.Vector2(-iw, id)]));
    const mesh = new THREE.Mesh(this.own(new THREE.ShapeGeometry(shape)), this.edge);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((zone.x0 + zone.x1) / 2, y + LIFT, (zone.z0 + zone.z1) / 2);
    this.root.add(mesh);
  }

  setView(view: MirrorView): void {
    this.wanted = view;
    if (view.burst && !this.burst) this.shatter();
    // (A Tick rolled back past the burst makes it whole again.)
    if (!view.burst && this.burst) {
      this.since = -1;
      this.shards.visible = this.flash.visible = false;
    }
    this.burst = view.burst;
    this.glass.visible = !view.burst;
    this.edge.opacity = view.burst ? 0 : 0.3 + 0.6 * Math.max(view.stand, view.crack);
  }

  private shatter(): void {
    this.since = 0;
    this.shards.visible = true;
    this.flash.visible = true;
    const spread = (n: number) => (Math.random() - 0.5) * n;
    this.flying = Array.from({ length: SHARDS }, () => {
      const at = new THREE.Vector3(spread(WIDE), Math.random() * (SIDE + ARCH * 0.7), 0.12);
      return {
        at,
        v: new THREE.Vector3(at.x * 1.3 + spread(2), (at.y - 1) * 1.1 + Math.random() * 2.5, 2.2 + Math.random() * 5.5),
        turn: new THREE.Euler(spread(6), spread(6), spread(6)),
        spin: new THREE.Vector3(spread(16), spread(16), spread(16)),
        size: 0.1 + 0.26 * Math.random() ** 2,
      };
    });
  }

  /** `seconds` of wall time after the last call. */
  animate(seconds: number): void {
    const u = this.uniforms;
    u.time.value = (u.time.value + seconds) % 4096;
    // Between Ticks it goes smoothly to what it should show.
    const glide = (v: number, to: number) => v + (to - v) * Math.min(1, seconds * 10);
    u.stand.value = glide(u.stand.value, this.wanted.crack > 0 ? 1 : this.wanted.stand);
    u.crack.value = glide(u.crack.value, this.wanted.crack);
    if (this.since < 0) return;
    this.since += seconds;
    const flash = Math.max(0, 1 - this.since / FLASH_SECONDS);
    this.flash.material.opacity = flash;
    this.flash.scale.setScalar(1 + (1 - flash) * 0.5);
    this.flash.visible = flash > 0;
    const left = 1 - Math.max(0, this.since - LIE_SECONDS) / SHRINK_SECONDS;
    if (left <= 0) {
      this.shards.visible = false;
      this.since = -1;
      return;
    }
    const floor = -FOOT + 0.02;
    const place = new THREE.Object3D();
    this.flying.forEach((s, k) => {
      if (s.at.y > floor) {
        s.v.y -= GRAVITY * seconds;
        s.at.addScaledVector(s.v, seconds);
        s.turn.x += s.spin.x * seconds;
        s.turn.y += s.spin.y * seconds;
        s.turn.z += s.spin.z * seconds;
        if (s.at.y <= floor) {
          // It lies flat where it lands.
          s.at.y = floor + (k % 7) * 0.002;
          s.v.set(0, 0, 0);
          s.turn.set(-Math.PI / 2, 0, s.turn.z);
          s.at.y = Math.min(s.at.y, floor);
        }
      }
      place.position.copy(s.at);
      place.rotation.copy(s.turn);
      place.scale.setScalar(s.size * left);
      place.updateMatrix();
      this.shards.setMatrixAt(k, place.matrix);
    });
    this.shards.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.shards.dispose();
    for (const r of this.owned) r.dispose();
    this.owned.length = 0;
  }
}
