/**
 * How a cast looks (docs/plans/specials.md, Stage 3; `src/sim/actions/cast.ts`), by what it does, so any cast on any Weapon shows it:
 *
 * - a `shock` (an Earthshaker) warns while it is wound up: a ring on the ground exactly as wide as it will fell, closed by the light that runs in to its
 *   wielder as the moment nears, and grit rising. At its moment a wave of light and dust runs out along the ground to that ring and no further, over
 *   cracks that stay a while, and stones jump. Both follow the ground as the shock itself does (`shockRay`): behind a Wall or over a ledge there is none.
 * - `shots` (a Royal Flush) glint in the hand, fanned out, until they leave it, before each round (`daggerView.ts` draws the cards), each with a streak of ivory light behind it.
 * - a `dash` (a Flèche) heats its Weapon up as it is wound up and runs sparks out along the ground it will cross, then leaves a streak of light where it passed.
 * - a hold with a tell (a Hook and Fling's `chargeSeconds`) lights its Weapon up in venom green as it is wound up, flares, and burns until it reaches out.
 * - a Grappling Hook held back (`tether.chargeSeconds`; not a cast, but lit as a hold's tell is) gathers fire as it is whirled, flares as no Block can stop it any more, burns on, and trails fire as it flies.
 * - a boulder breaking up strikes the ground as a small shock does, and bursts into chunks and dust (`boulderBreak.ts`).
 * - a thrown body coming down (a hold's `Slam`) cracks the ground under it as a small shock does.
 *
 * Render only and pure functions of the state, the drawn Tick and the Tick each shock fell on (as `effectView.ts`), so a scrub, a Rollback or a replay draws the same.
 */
import * as THREE from 'three';
import { castOf, castTimings, dashOf, footfall, groundBelow, groundStompOf, hookCharge, secondsToTicks, tetherOf, holdOf, holdTimings, shockRay, slamWaits, stompReaches, TICK_SECONDS, type FighterState, type SimState, type Vec3 } from '../sim';
import type { ArenaGeometry, CastShock, TuningData } from '../tuning';
import { DASH_COLOUR, FIRE_COLOUR, HOOK_COLOUR, CARD_COLOUR, QUAKE_COLOUR } from './effectColours';
import { GLOW_ORDER, LIGHT_OVER, scatter, type Mote } from './motes';
import { breakDust, breakUp, ChunkMesh, type Chunk } from './boulderBreak';
import { chargedBlade, litPath } from './waveView';
import type { DrawnPose } from './fighterView';
import { HOOK_RING, whirledHook } from './throwableLooks';

/** Ticks a shock's wave takes to its rim. The Simulation fells everyone at once, so it is quick. */
export const WAVE_TICKS = 11;
/** Ticks its marks on the ground last in all. */
export const MARK_TICKS = 110;
/** How far to its rim a shock's wave is, `age` Ticks after it: already under way on the Tick it falls, slowing as it nears it. */
export const waveAt = (age: number): number => 1 - 0.85 * Math.max(0, 1 - age / WAVE_TICKS) ** 1.4;
/** Rays round a shock's ground, and steps along each. */
const RAYS = 96;
const RINGS = 16;
/** It is drawn this far (m) over the ground. */
const LIFT = 0.035;
const STONES = 46;
/** How wide (m) a thrown body breaks the ground it lands on. */
const SLAM_RADIUS = 1.5;
/** The width (m) a shock's dust and stones are counted for: a smaller one throws up its share. */
const FULL_RADIUS = 4;
const GRAVITY = 9.8;

const rgb = (colour: number): [number, number, number] => [((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255];
const CARD = rgb(CARD_COLOUR);
const VENOM = rgb(HOOK_COLOUR);
const FIRE = rgb(FIRE_COLOUR);
const DASH = rgb(DASH_COLOUR);
/** Ticks a dash's streak takes to die once it has run. */
const DASH_FADE = 14;
/** Ticks the flare that ends a hold's tell takes to die down. */
const TELL_FLARE = 16;

/** The way (x, z) of ray `k` round a shock. */
const way = (k: number): [number, number] => [Math.sin((k / RAYS) * 2 * Math.PI), Math.cos((k / RAYS) * 2 * Math.PI)];

/** The ground under a shock `radius` wide from `from`: for each of its rays, the heights at its even steps as far as it gets (the first is the wielder's own). */
export function shockField(arena: ArenaGeometry | undefined, from: Vec3, radius: number, tuning: Pick<TuningData, 'fall'>): readonly (readonly number[])[] {
  return Array.from({ length: RAYS }, (_, k) => {
    const [x, z] = way(k);
    return [from.y, ...(arena ? shockRay(arena, from, from.x + x * radius, from.z + z * radius, RINGS, tuning) : Array.from({ length: RINGS }, () => from.y))];
  });
}

/** How far through its Wind-up (0 to 1, at its moment) the cast Fighter `f` is in is at drawn Tick `tick` (`curr` being the Tick `f` is of); null for no cast, or one past it. */
export function castWindUp(f: FighterState | undefined, tick: number, curr: number, tuning: TuningData): number | null {
  if (!f || f.death || f.action.kind !== 'Cast' || f.action.phase === 'Recovery') return null;
  const { releaseEnd } = castTimings(tuning, f.weapon, castOf(f.action, tuning));
  // One that waits in the air for the ground stands still, and is not drawn on its way there again each Tick.
  return Math.min(1, Math.max(0, (f.motion.tick - (slamWaits(f, tuning) ? 0 : curr - tick)) / releaseEnd));
}

/** A Fighter winding up a Stomp that shakes the ground (its Special, or a giant's Kick) at drawn Tick `tick` (`curr` being the Tick `f` is of): how far through it is (0 to 1, as the foot lands), where that will be, once it has stepped in as far as it is going to, and how wide its shock will run; null for none. */
export function stompWindUp(f: FighterState | undefined, tick: number, curr: number, tuning: TuningData): { readonly u: number; readonly at: Pick<FighterState, 'position' | 'y'>; readonly radius: number } | null {
  if (!f || f.death || (f.action.kind !== 'Kick' && f.action.kind !== 'Cast') || f.action.phase === 'Recovery') return null;
  const special = groundStompOf(f.action, tuning);
  if (!special) return null;
  const { slide } = f;
  const left = slide ? { x: (slide.vx * slide.ticks * TICK_SECONDS) / 2, z: (slide.vz * slide.ticks * TICK_SECONDS) / 2 } : { x: 0, z: 0 };
  const position = footfall({ ...f, position: { x: f.position.x + left.x, z: f.position.z + left.z } }, special.stomp);
  const { releaseEnd } = castTimings(tuning, f.weapon, special);
  return { u: Math.min(1, Math.max(0, (f.motion.tick - (slamWaits(f, tuning) ? 0 : curr - tick)) / releaseEnd)), at: { position, y: f.y }, radius: stompReaches(f, special.stomp).shock };
}

/** The tell of the hold Fighter `f` winds up with its Weapon, at drawn Tick `tick` (`curr` being the Tick `f` is of): its light gathering (`charge`, 0 to 1), then the flare as it is about to reach (1, falling to 0). Null for none. */
export function holdTell(f: FighterState | undefined, tick: number, curr: number, tuning: TuningData): { readonly charge: number; readonly flare: number } | null {
  if (!f || f.death || f.benched || f.sheathed || f.action.kind !== 'Hold' || f.action.role !== 'Holder' || f.action.phase !== 'Wind-up') return null;
  const special = holdOf(f.action, tuning);
  if (special.chargeSeconds === undefined) return null;
  const at = Math.min(holdTimings(tuning, f.weapon, special).windUpEnd, Math.max(0, f.motion.tick - (curr - tick)));
  const lit = special.chargeSeconds / TICK_SECONDS;
  return { charge: Math.min(1, at / lit), flare: at < lit ? 0 : Math.max(0, 1 - (at - lit) / TELL_FLARE) };
}

/** The fire in the Grappling Hook Fighter `f` whirls, at drawn Tick `tick` (`curr` being the Tick `f` is of), as `holdTell`: gathering, then the flare as it is charged. Null while it is not held back. */
export function hookTell(f: FighterState | undefined, tick: number, curr: number, tuning: TuningData): { readonly charge: number; readonly flare: number } | null {
  if (!f || f.death || f.benched || f.action.kind !== 'Throw' || f.action.phase !== 'Wind-up' || !f.action.held) return null;
  const tether = tetherOf(f, tuning);
  if (!tether) return null;
  const held = f.action.held - (curr - tick);
  const charge = hookCharge(f, tuning, held);
  return { charge, flare: charge < 1 ? 0 : Math.max(0, 1 - (held - secondsToTicks(tether.chargeSeconds)) / TELL_FLARE) };
}

/** How bright a hook's fire gets before it is charged, as a share: well short of it, so charged is plain to see. */
const GATHERING = 0.25;
/** How far (m) behind a charged hook in flight its fire trails. */
const FIRE_TRAIL = 1.5;

/** The ground under `f`, which it slams: where it stands, or what it is over in a Jump. */
const groundUnder = (f: Pick<FighterState, 'position' | 'y'> & { readonly air?: FighterState['air'] }, arena: ArenaGeometry | undefined): Vec3 => ({ x: f.position.x, y: (f.air && arena && groundBelow(arena, f.position.x, f.position.z, f.y)?.y) ?? f.y, z: f.position.z });

/** Stones a shock throws up all over its ground, `age` seconds after it: each jumps once as the wave passes under it. Where, how it is turned, and how big (0: not up yet, or gone). */
export function stones(field: readonly (readonly number[])[], from: Vec3, radius: number, age: number): { readonly at: Vec3; readonly turn: number; readonly size: number }[] {
  return Array.from({ length: STONES }, (_, k) => {
    const ray = Math.floor(scatter(k, 1) * RAYS);
    const ring = 1 + Math.floor(Math.sqrt(scatter(k, 2)) * (RINGS - 1));
    const [x, z] = way(ray);
    const ground = field[ray]![ring];
    const d = (ring / RINGS) * radius;
    const t = age - (d / radius) * WAVE_TICKS * TICK_SECONDS;
    const up = 2.4 + 2.2 * scatter(k, 3);
    const life = (2 * up) / GRAVITY;
    const out = 0.5 + scatter(k, 4);
    const at = { x: from.x + x * (d + out * t), y: (ground ?? from.y) + up * t - (GRAVITY * t * t) / 2, z: from.z + z * (d + out * t) };
    return { at, turn: t * (6 + 8 * scatter(k, 5)) + k, size: ground === undefined || t <= 0 || t >= life ? 0 : 0.035 + 0.06 * scatter(k, 6) };
  });
}

/** The dust of a shock, `age` Ticks after it: rolling out with the wave, low and thick, then hanging along the rim and thinning. */
export function shockDust(field: readonly (readonly number[])[], from: Vec3, radius: number, age: number): Mote[] {
  const out: Mote[] = [];
  const front = waveAt(age);
  const life = 46;
  if (age >= life) return out;
  const N = Math.round(150 * Math.min(1, radius / FULL_RADIUS));
  for (let k = 0; k < N; k++) {
    const ray = Math.floor(((k + scatter(k, 1)) / N) * RAYS) % RAYS;
    const heights = field[ray]!;
    // Most of it rides the front, the rest is left behind it.
    const stays = k % 3 === 0 ? 0.25 + 0.6 * scatter(k, 2) : 0.93 + 0.05 * scatter(k, 2);
    const u = Math.min(front, stays);
    const y = heights[Math.ceil(u * RINGS)];
    if (y === undefined || (u < stays && k % 3 === 0)) continue;
    const [x, z] = way(ray);
    const old = age / life;
    const grey = 0.5 + 0.14 * scatter(k, 3);
    out.push({
      at: { x: from.x + x * u * radius, y: y + 0.08 + (0.25 + 0.55 * scatter(k, 4)) * Math.sqrt(old), z: from.z + z * u * radius },
      colour: [grey, grey * 0.86, grey * 0.68],
      size: (0.35 + 0.35 * scatter(k, 5)) * (0.6 + 1.1 * old),
      alpha: 0.62 * (1 - old) ** 1.5,
      core: 0,
    });
  }
  return out;
}

/** The grit rising round a wielder at `at` (its Weapon's `head`) as its shock nears (`u` 0 to 1), at `seconds`, and the light gathering on the Weapon. */
export function gathering(at: Vec3, head: Vec3, u: number, seconds: number): Mote[] {
  const out: Mote[] = [];
  for (let k = 0; k < 40; k++) {
    const t = (seconds * (0.9 + 0.5 * scatter(k, 1)) + scatter(k, 2)) % 1;
    const a = scatter(k, 3) * 2 * Math.PI;
    const r = 0.45 + 0.9 * scatter(k, 4);
    out.push({ at: { x: at.x + Math.cos(a) * r, y: at.y + 0.05 + t * (0.5 + 1.1 * u), z: at.z + Math.sin(a) * r }, colour: [1, 0.74, 0.42], size: 0.05 + 0.05 * scatter(k, 5), alpha: u * 0.8 * Math.sin(Math.PI * t) });
  }
  out.push({ at: head, colour: [1, 0.7, 0.35], size: 0.35 + 0.55 * u, alpha: 0.55 * u });
  return out;
}

/** The streak of ivory light behind one card at `at`, flying at `velocity`, `ticks` after it left the hand. */
export function streak(at: Vec3, velocity: Vec3, ticks: number): Mote[] {
  const N = 44;
  const long = Math.min(2.2, Math.hypot(velocity.x, velocity.y, velocity.z) * ticks * TICK_SECONDS);
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z) || 1;
  return Array.from({ length: N }, (_, k) => {
    const back = (k / N) * long;
    return {
      at: { x: at.x - (velocity.x / speed) * back, y: at.y - (velocity.y / speed) * back, z: at.z - (velocity.z / speed) * back },
      colour: CARD,
      size: (k === 0 ? 0.17 : 0.1) * (1 - 0.6 * (k / N)),
      alpha: 0.85 * (1 - k / N) ** 1.3,
      core: 0.25,
    };
  });
}

/** Sparks running out along the ground a dash wound up (`u` 0 to 1, at its start) will cross: `long` m from `from` the way `facing` faces, at `seconds`. */
export function dashWarning(from: Vec3, facing: number, long: number, u: number, seconds: number): Mote[] {
  const N = 36;
  return Array.from({ length: N }, (_, k) => {
    const t = (seconds * 1.6 + k / N) % 1;
    const side = (scatter(k, 1) - 0.5) * 0.5;
    const d = 0.5 + t * (long - 0.5);
    return {
      at: { x: from.x + Math.sin(facing) * d + Math.cos(facing) * side, y: from.y + 0.07 + 0.1 * scatter(k, 2), z: from.z + Math.cos(facing) * d - Math.sin(facing) * side },
      colour: DASH,
      size: 0.09 + 0.07 * scatter(k, 3),
      alpha: Math.min(1, u * 2) * 0.9 * Math.sin(Math.PI * Math.min(1, 0.1 + t)),
      core: 0.2,
    };
  });
}

/** The light a dash leaves behind its wielder, at `at` having come `gone` m the way it faces: streaks at a few heights, thinning. `fade` 1 while it runs. */
export function dashTrail(at: Vec3, facing: number, gone: number, fade = 1): Mote[] {
  const N = 90;
  return Array.from({ length: N }, (_, k) => {
    const lane = k % 5;
    const u = (k + scatter(k, 1)) / N;
    const side = (scatter(lane, 2) - 0.5) * 0.7;
    const back = u * gone;
    return {
      at: { x: at.x - Math.sin(facing) * back + Math.cos(facing) * side, y: at.y + 0.35 + 0.27 * lane, z: at.z - Math.cos(facing) * back - Math.sin(facing) * side },
      colour: DASH,
      size: 0.16 * (1 - 0.6 * u),
      alpha: 0.75 * fade * (1 - u) ** 1.2,
      core: 0.25,
    };
  });
}

/** The ground of a shock: its warning ring, or its wave, rim and cracks. Its colours are already times their strength (`LIGHT_OVER`). */
const groundMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    ...LIGHT_OVER,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: { radius: { value: 1 }, warn: { value: 0 }, wave: { value: 0 }, old: { value: 1 }, seed: { value: 0 }, colour: { value: new THREE.Color(QUAKE_COLOUR) } },
    vertexShader: /* glsl */ `
      attribute vec2 polar;
      varying vec2 vPolar;
      varying vec2 vAt;
      void main() {
        vPolar = polar;
        vAt = vec2(sin(polar.y), cos(polar.y)) * polar.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float radius;
      uniform float warn;
      uniform float wave;
      uniform float old;
      uniform float seed;
      uniform vec3 colour;
      varying vec2 vPolar;
      varying vec2 vAt;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + seed) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      // A line of half-width w (m) at distance d.
      float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }
      void main() {
        float r = vPolar.x;
        float rim = line(r - (radius - 0.06), 0.06);
        if (warn > 0.0) {
          // Where it will fell: the ring, a faint wash, and the light running in, that reaches the wielder at the moment.
          float in_ = radius * (1.0 - warn);
          float closing = line(r - in_, 0.09) + 0.35 * smoothstep(in_, in_ + 1.2, r) * step(in_, r) * (1.0 - smoothstep(in_ + 1.2, in_ + 2.4, r));
          float a = min(1.0, min(1.0, warn * 5.0) * (0.85 * rim + 0.07 + 0.55 * closing));
          gl_FragColor = vec4(colour * a * 1.05, a * 0.6);
          return;
        }
        // Cracks: a dozen crooked ones out from the middle, each splitting, thinning toward the rim.
        vec2 bent = vAt + 0.42 * (vec2(noise(vAt * 1.7), noise(vAt * 1.7 + 9.0)) - 0.5) + 0.16 * (vec2(noise(vAt * 5.0 + 3.0), noise(vAt * 5.0 + 17.0)) - 0.5);
        float turn = atan(bent.x, bent.y);
        float k = 11.0 + 9.0 * step(0.45 * radius, r);
        float cell = turn / 6.2831853 * k;
        float side = abs(fract(cell) - 0.5) / k * 6.2831853 * r;
        float reach = radius * (0.55 + 0.42 * hash(vec2(floor(cell), k)));
        float thick = 0.055 * (1.0 - r / reach) + 0.008;
        float front = radius * wave;
        float crack = r < reach ? (1.0 - smoothstep(thick * 0.6, thick, side)) * step(r, front) * smoothstep(0.1, 0.4, r) : 0.0;
        float broken = 0.55 * (1.0 - smoothstep(0.25, 1.1, r)) * noise(vAt * 9.0) * step(r, front);
        float stay = 1.0 - smoothstep(0.55, 1.0, old);
        float hot = 1.0 - smoothstep(0.0, 0.3, old);
        // The wave: a bright lip with a wash of light behind it, gone soon after it reaches the rim.
        float lip = line(r - front, 0.16) + 0.5 * smoothstep(front - 1.5, front, r) * step(r, front);
        float gone = 1.0 - smoothstep(0.08, 0.26, old);
        float light = min(1.0, lip * gone + rim * step(0.98, wave) * (1.0 - smoothstep(0.12, 0.5, old)));
        float dark = min(0.85, crack + broken) * stay;
        vec3 glow = colour * light * 1.15 + vec3(1.0, 0.42, 0.12) * crack * hot;
        float a = max(light * 0.7, dark);
        gl_FragColor = vec4(glow, a);
      }`,
  });

class Ground {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new THREE.BufferAttribute(new Float32Array(RAYS * (RINGS + 1) * 3), 3);
  private readonly polar = new THREE.BufferAttribute(new Float32Array(RAYS * (RINGS + 1) * 2), 2);
  /** Written over each time it is laid: a new one each Tick would be a new buffer on the graphics card each Tick, and the old ones are not freed. */
  private readonly index = new THREE.BufferAttribute(new Uint16Array(RAYS * RINGS * 6), 1);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.at);
    g.setAttribute('polar', this.polar);
    g.setIndex(this.index);
    this.mesh = new THREE.Mesh(g, groundMaterial());
    this.mesh.frustumCulled = false;
    // Its cracks lie under all that glows.
    this.mesh.renderOrder = GLOW_ORDER - 1;
    this.mesh.visible = false;
  }

  /** Lays it over `field`: no more than the shock reaches. */
  lay(field: readonly (readonly number[])[], from: Vec3, radius: number): void {
    const index = this.index.array;
    let n = 0;
    const id = (ray: number, ring: number) => (ray % RAYS) * (RINGS + 1) + ring;
    field.forEach((heights, ray) => {
      const [x, z] = way(ray);
      for (let ring = 0; ring <= RINGS; ring++) {
        const r = (ring / RINGS) * radius;
        this.at.setXYZ(id(ray, ring), from.x + x * r, (heights[ring] ?? from.y) + LIFT, from.z + z * r);
        this.polar.setXY(id(ray, ring), r, (ray / RAYS) * 2 * Math.PI);
      }
      const next = field[(ray + 1) % RAYS]!;
      for (let ring = 1; ring < Math.min(heights.length, next.length); ring++) {
        const [a, b, c, d] = [id(ray, ring - 1), id(ray, ring), id(ray + 1, ring), id(ray + 1, ring - 1)];
        index[n++] = a;
        index[n++] = b;
        index[n++] = c;
        index[n++] = a;
        index[n++] = c;
        index[n++] = d;
      }
    });
    this.at.needsUpdate = this.polar.needsUpdate = this.index.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n);
    this.mesh.material.uniforms.radius!.value = radius;
  }

  show(uniforms: Readonly<Record<'warn' | 'wave' | 'old' | 'seed', number>>): void {
    for (const [name, value] of Object.entries(uniforms)) this.mesh.material.uniforms[name]!.value = value;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** A shock still to be seen: the Tick it fell on, whence, how wide, and the ground it ran over (found as it is first drawn). */
interface Shook {
  readonly tick: number;
  readonly from: Vec3;
  /** The cast it was; absent for a thrown body coming down. */
  readonly name?: string;
  /** How wide, if its event says (a Stomp's, a boulder's blow): else its cast's. */
  readonly radius?: number;
  /** Whether it is a boulder breaking up, and its chunks (found as they are first drawn). */
  readonly boulder?: boolean;
  chunks?: readonly Chunk[];
  field?: readonly (readonly number[])[];
  ground?: Ground;
}

/** Every cast in a scene; `EffectViews` drives it and draws its motes. */
export class CastViews {
  private shocks: Shook[] = [];
  /** The warning on the ground of each Fighter winding a shock up, and the Tick it was laid for. */
  private readonly warnings: { ground: Ground; tick: number }[] = [];
  /** Grounds not in use, for the next shock. */
  private readonly spare: Ground[] = [];
  private readonly rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x8b7c68, flatShading: true }), STONES * 3);

  private readonly chunks = new ChunkMesh();

  constructor(private readonly root: THREE.Object3D) {
    this.root.add(this.chunks.mesh);
    this.rubble.frustumCulled = false;
    this.rubble.count = 0;
    this.root.add(this.rubble);
    // One made ready, so its shader is compiled with the scene's and not at the first slam.
    this.spare.push(this.make());
  }

  onTick(duel: Pick<SimState, 'tick' | 'events'>, tuning?: TuningData): void {
    this.drop((s) => s.tick > duel.tick - MARK_TICKS && s.tick < duel.tick);
    for (const e of duel.events) {
      if (e.type === 'Shockwave') this.shocks.push({ tick: duel.tick, from: e.from, name: e.name, ...(e.radius !== undefined && { radius: e.radius }) });
      else if (e.type === 'Blast' && tuning?.throwables[e.kind]?.look === 'boulder') this.shocks.push({ tick: duel.tick, from: e.point, radius: tuning.throwables[e.kind]!.blast!.radius, boulder: true });
      // (One that fell out of the Arena lands on nothing.)
      else if (e.type === 'Slam' && (e.damage > 0 || e.absorbed)) this.shocks.push({ tick: duel.tick, from: e.point });
    }
  }

  seek(): void {
    this.drop(() => false);
  }

  /** The motes to draw this frame. */
  update(prev: SimState, curr: SimState, alpha: number, poses: readonly (DrawnPose | undefined)[], tuning: TuningData, arena: ArenaGeometry | undefined): Mote[] {
    const tick = prev.tick + (curr.tick - prev.tick) * alpha;
    const motes: Mote[] = [];
    curr.fighters.forEach((f, i) => {
      const warning = this.warnings[i];
      if (warning) warning.ground.mesh.visible = false;
      const pose = poses[i];
      const tell = pose && !pose.weaponless ? holdTell(f, tick, curr.tick, tuning) : null;
      if (tell) motes.push(...chargedBlade(litPath(pose!, pose!.blade.hilt, pose!.blade.tip), tick * TICK_SECONDS, tell.flare, tell.charge, VENOM));
      const fire = pose ? hookTell(f, tick, curr.tick, tuning) : null;
      if (fire && f.action.kind === 'Throw') {
        const was = prev.fighters[i] ?? f;
        const turn = f.facing - was.facing;
        const { centre: c, way: w } = whirledHook(pose!, was.facing + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha, curr.tick - 1 - f.action.startTick, alpha);
        const along = (m: number): Vec3 => ({ x: c.x + w.x * m, y: c.y + w.y * m, z: c.z + w.z * m });
        motes.push(...chargedBlade([along(-HOOK_RING), along(HOOK_RING)], tick * TICK_SECONDS, fire.flare, fire.charge < 1 ? GATHERING * fire.charge : 1, FIRE));
      }
      const stomp = pose ? stompWindUp(f, tick, curr.tick, tuning) : null;
      if (stomp) this.warn(i, stomp.at, arena, { radius: stomp.radius }, curr.tick, stomp.u, tuning);
      const u = pose ? castWindUp(f, tick, curr.tick, tuning) : null;
      if (f.action.kind !== 'Cast' || !pose) return;
      const { shock, dash } = castOf(f.action, tuning);
      if (dash) motes.push(...this.dashMotes(prev.fighters[i] ?? f, f, pose, dash.distance, tick, curr.tick, alpha, tuning));
      if (u === null) return;
      if (shock) this.warn(i, f, arena, shock, curr.tick, u, tuning);
      if (shock) motes.push(...gathering(groundUnder(f, arena), pose!.flail?.ball ?? pose!.blade.tip, u, tick * TICK_SECONDS));
    });
    for (let i = curr.fighters.length; i < this.warnings.length; i++) if (this.warnings[i]) this.warnings[i]!.ground.mesh.visible = false;

    let n = 0;
    this.chunks.begin();
    for (const s of this.shocks) {
      const age = tick - s.tick;
      const special = s.name === undefined ? undefined : tuning.specials.specials[s.name];
      const radius = s.radius ?? (s.name === undefined ? SLAM_RADIUS : special?.kind === 'cast' ? special.shock?.radius : undefined);
      if (s.ground) s.ground.mesh.visible = false;
      if (radius === undefined || age < 0 || age >= MARK_TICKS) continue;
      s.field ??= shockField(arena, s.from, radius, tuning);
      if (!s.ground) {
        s.ground = this.spare.pop() ?? this.make();
        s.ground.lay(s.field, s.from, radius);
      }
      s.ground.show({ warn: 0, wave: waveAt(age), old: age / MARK_TICKS, seed: s.tick % 97 });
      // The blow itself, for a few Ticks.
      if (age < 9) motes.push({ at: { x: s.from.x, y: s.from.y + 0.7, z: s.from.z }, colour: [1, 0.78, 0.45], size: (1.7 + 0.15 * age) * Math.min(1, 0.4 + 0.6 * (radius / FULL_RADIUS)), alpha: 0.6 * (1 - age / 9) ** 2 });
      motes.push(...shockDust(s.field, s.from, radius, age));
      if (s.boulder) {
        motes.push(...breakDust(s.from, age * TICK_SECONDS));
        this.chunks.add((s.chunks ??= breakUp(s.from, arena)), age * TICK_SECONDS);
      }
      if (n + STONES > this.rubble.instanceMatrix.count) continue;
      for (const { at, turn, size } of stones(s.field, s.from, radius, age * TICK_SECONDS).slice(0, Math.ceil(STONES * Math.min(1, radius / FULL_RADIUS)))) {
        if (size === 0) continue;
        placed.position.set(at.x, at.y, at.z);
        placed.rotation.set(turn, turn * 0.7, 0);
        placed.scale.set(size, size * 0.7, size * 1.2);
        placed.updateMatrix();
        this.rubble.setMatrixAt(n++, placed.matrix);
      }
    }
    this.chunks.end();
    this.rubble.count = n;
    this.rubble.instanceMatrix.needsUpdate = true;

    for (const d of curr.daggers) {
      if (d.unblockable) {
        const speed = Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) || 1;
        // Where it is drawn, and `m` metres back the way it came: no further than it has flown.
        const back = (m: number): Vec3 => {
          const s = (1 - alpha) * TICK_SECONDS + m / speed;
          return { x: d.position.x - d.velocity.x * s, y: d.position.y - d.velocity.y * s, z: d.position.z - d.velocity.z * s };
        };
        motes.push(...chargedBlade([back(Math.min(FIRE_TRAIL, Math.max(0, d.ticks - 1 + alpha) * TICK_SECONDS * speed)), back(0)], tick * TICK_SECONDS, 0, 1, FIRE));
        continue;
      }
      if (d.shot === undefined) continue;
      const ticks = d.ticks - 1 + alpha;
      const back = (1 - alpha) * TICK_SECONDS;
      motes.push(...streak({ x: d.position.x - d.velocity.x * back, y: d.position.y - d.velocity.y * back, z: d.position.z - d.velocity.z * back }, d.velocity, Math.max(0, ticks)));
    }
    return motes;
  }

  dispose(): void {
    this.seek();
    for (const g of [...this.spare, ...this.warnings.filter(Boolean).map((w) => w.ground)]) g.dispose();
    this.rubble.geometry.dispose();
    (this.rubble.material as THREE.Material).dispose();
    this.rubble.dispose();
    this.chunks.dispose();
  }

  private dashMotes(was: FighterState, f: FighterState, pose: DrawnPose, long: number, tick: number, currTick: number, alpha: number, tuning: TuningData): Mote[] {
    if (f.action.kind !== 'Cast' || f.death || f.benched) return [];
    const { windUpEnd, releaseEnd } = castTimings(tuning, f.weapon, castOf(f.action, tuning));
    const at = { x: was.position.x + (f.position.x - was.position.x) * alpha, y: was.y + (f.y - was.y) * alpha, z: was.position.z + (f.position.z - was.position.z) * alpha };
    const played = f.motion.tick - (currTick - tick);
    const blade = litPath(pose, pose.blade.hilt, pose.blade.tip);
    if (f.action.phase === 'Wind-up') {
      const u = Math.min(1, Math.max(0, played / windUpEnd));
      return [...chargedBlade(blade, tick * TICK_SECONDS, 0, u, DASH), ...dashWarning(at, f.facing, long, u, tick * TICK_SECONDS)];
    }
    const run = Math.min(1, Math.max(0, (played - windUpEnd) / (releaseEnd - windUpEnd)));
    // The streak hangs a moment where it ended, and dies.
    const fade = dashOf(f.action, f.weapon, tuning) ? 1 : Math.max(0, 1 - (played - releaseEnd) / DASH_FADE);
    if (fade === 0) return [];
    return [...chargedBlade(blade, tick * TICK_SECONDS, 0, fade, DASH), ...dashTrail(at, f.facing, long * run, fade)];
  }

  private warn(i: number, f: Pick<FighterState, 'position' | 'y'>, arena: ArenaGeometry | undefined, shock: Pick<CastShock, 'radius'>, tick: number, u: number, tuning: TuningData): void {
    const w = (this.warnings[i] ??= { ground: this.spare.pop() ?? this.make(), tick: -1 });
    // Its wielder walks on: laid again each Tick.
    if (w.tick !== tick) {
      const from = groundUnder(f, arena);
      w.ground.lay(shockField(arena, from, shock.radius, tuning), from, shock.radius);
      w.tick = tick;
    }
    w.ground.show({ warn: Math.max(0.001, u), wave: 0, old: 0, seed: 0 });
  }

  private make(): Ground {
    const g = new Ground();
    this.root.add(g.mesh);
    return g;
  }

  private drop(keep: (s: Shook) => boolean): void {
    for (const s of this.shocks) {
      if (keep(s) || !s.ground) continue;
      s.ground.mesh.visible = false;
      this.spare.push(s.ground);
    }
    this.shocks = this.shocks.filter(keep);
  }
}

const placed = new THREE.Object3D();
