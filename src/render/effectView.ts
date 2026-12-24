/**
 * How a running effect looks (docs/plans/specials.md, Stage 2; `src/sim/effect.ts`), readable to everyone in the Duel and by its flags, so any mix shows
 * all it does, on any Weapon:
 *
 * - `swingSpeed` (a Flurry): mint light in the steel, long bright trails (`effectTrail`), and wind spiralling up round the body;
 * - `lifeSteal` (Life Link): the steel a deep red, red motes seeping from the blade up the arm to the heart, and a stream of them from the victim on a heal;
 * - `invulnerable` (Aegis): a gold shell round the whole body, a sheen running up it (a blow it absorbs rings gold, `impacts.ts`);
 * - `unblockable` (Hellfire): the Weapon's far half, or a Flail's chain and ball, ablaze, with a trail of fire and its light on the floor.
 *
 * It flares as it starts and flickers through its last second. Render only and pure functions of the state, the drawn Tick and the drawn pose
 * (as `whirlwindView.ts`), so a scrub, a Rollback or a replay draws the same; the heals are looked up by the Tick they fell on, as the strikes are.
 */
import * as THREE from 'three';
import { effectOn, secondsToTicks, swingingBlade, TICK_SECONDS, type FighterState, type SimState, type Vec3 } from '../sim';
import type { ArenaGeometry, EffectSpecial, TuningData } from '../tuning';
import { CastViews } from './castView';
import type { DrawnPose } from './fighterView';
import { DRAIN_COLOUR, FIRE_COLOUR, QUICK_COLOUR, WARD_COLOUR } from './effectColours';
import { SWING_STYLE, type RibbonStyle } from './swingTrail';

/** The last this many Ticks of an effect flicker. */
export const ENDING_TICKS = 60;
/** Ticks its opening flare takes to settle. */
export const FLARE_TICKS = 18;
/** Ticks one flicker of the last second lasts, dark for the first half. */
const FLICKER_TICKS = 10;

/** The effect Fighter `f` shows at drawn Tick `tick`: `strength` 1, dipping as it flickers out; `flare` 1 as it starts, falling to 0. Null for one with none, or fallen. */
export function effectShown(f: FighterState | undefined, tick: number, tuning: TuningData): { readonly effect: EffectSpecial; readonly strength: number; readonly flare: number } | null {
  const effect = f && !f.death && !f.benched ? effectOn(f, tuning) : null;
  if (!f || !effect) return null;
  const left = f.special!.until! - tick;
  const strength = left < ENDING_TICKS && Math.floor(Math.max(0, left)) % FLICKER_TICKS >= FLICKER_TICKS / 2 ? 0.25 : 1;
  const flare = Math.min(1, Math.max(0, 1 - (secondsToTicks(effect.seconds) - left) / FLARE_TICKS));
  return { effect, strength, flare };
}

/** The light in the steel of a Weapon drawn under `effect` (0xRRGGBB); null when none of its flags is about the blade. */
export function effectSteel({ unblockable, lifeSteal, swingSpeed, invulnerable }: EffectSpecial): number | null {
  return unblockable ? 0xd8400a : lifeSteal !== undefined ? 0xc01024 : swingSpeed !== undefined ? 0x38b488 : invulnerable ? 0x9a6a10 : null;
}

const trail = (colour: number, life: number, innerAlpha: number, additive = 1): RibbonStyle => ({ life, tipAlpha: 1, innerAlpha, colour: new THREE.Color(colour).multiplyScalar(additive) });
const FIRE_TRAIL = trail(FIRE_COLOUR, 0.26, 0.08, 1.6);
const QUICK_TRAIL = trail(QUICK_COLOUR, 0.3, 0.35, 1.3);
const DRAIN_TRAIL = trail(DRAIN_COLOUR, 0.22, 0.3, 1.3);

/** The ribbon Fighter `f`'s swings leave: its effect's, or any swing's. */
export function effectTrail(f: FighterState | undefined, tuning: TuningData): RibbonStyle {
  const effect = f && effectOn(f, tuning);
  if (!effect) return SWING_STYLE;
  return effect.unblockable ? FIRE_TRAIL : effect.swingSpeed !== undefined ? QUICK_TRAIL : effect.lifeSteal !== undefined ? DRAIN_TRAIL : SWING_STYLE;
}

/** A repeatable number in 0..1 for mote `k` in its `n`th life. */
export const scatter = (k: number, n: number): number => {
  const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** One mote of light: where, its colour (0..1 each, brighter than 1 to burn white), its size (m) and how strongly it shows. */
export interface Mote {
  readonly at: Vec3;
  readonly colour: readonly [number, number, number];
  readonly size: number;
  readonly alpha: number;
  /** How white it burns in its middle: `CORE` unless said, 0 for what gives no light (dust). */
  readonly core?: number;
}
const CORE = 0.55;

/** Flames on each stretch of a burning Weapon. */
const FLAMES = 84;

/**
 * The flames of a Weapon that burns along `path` (its points, hilt side first) at `seconds`: each licks up from its place on it, white-gold to red as it
 * goes, and starts again. A Flail's `ball` (its radius) burns all round.
 */
export function flames(path: readonly Vec3[], ball: number, seconds: number, strength: number): Mote[] {
  const out: Mote[] = [];
  const end = path[path.length - 1]!;
  for (let k = 0; k < FLAMES; k++) {
    const life = 0.28 + 0.22 * scatter(k, 1);
    const t = seconds / life + scatter(k, 2);
    const n = Math.floor(t) % 97;
    const age = t - Math.floor(t);
    // Half burn at the end that strikes.
    const u = k % 2 === 0 ? scatter(k, n) * (path.length - 1) : path.length - 1;
    const i = Math.min(path.length - 2, Math.floor(u));
    const on = path.length > 1 ? lerp(path[i]!, path[i + 1]!, u - i) : end;
    const turn = scatter(k, n + 3) * 2 * Math.PI;
    const out_ = (k % 2 === 0 ? 0.03 : ball) * (0.4 + 0.6 * scatter(k, n + 5)) * (1 - 0.5 * age);
    out.push({
      at: { x: on.x + Math.cos(turn) * out_, y: on.y + (scatter(k, n + 7) - 0.4) * ball + age * (0.24 + 0.2 * scatter(k, n + 9)), z: on.z + Math.sin(turn) * out_ },
      colour: [1, 0.62 - 0.5 * age, 0.2 * (1 - age) ** 2],
      size: (k % 2 === 0 ? 0.16 : 0.26) * (1 - 0.65 * age),
      alpha: strength * 0.75 * (1 - age),
    });
  }
  return out;
}

/** Wind spiralling up round a body from `feet` to `head`, in three strands, at `seconds`. */
export function wind(feet: Vec3, head: Vec3, seconds: number, strength: number, flare: number): Mote[] {
  const out: Mote[] = [];
  const PER = 30;
  for (let s = 0; s < 3; s++) {
    const up = (seconds * 0.85 + s / 3) % 1;
    for (let k = 0; k < PER; k++) {
      // Each strand's tail follows it round and down.
      const back = k / PER;
      const h = up - back * 0.26;
      if (h < 0) continue;
      const turn = h * 11 + s * 2.1;
      const r = 0.36 + 0.1 * Math.sin(h * 5) + 0.3 * flare;
      out.push({ at: { x: feet.x + (head.x - feet.x) * h + Math.cos(turn) * r, y: feet.y + (head.y + 0.15 - feet.y) * h, z: feet.z + (head.z - feet.z) * h + Math.sin(turn) * r }, colour: [0.5, 1, 0.78], size: 0.15 * (1 - 0.7 * back), alpha: strength * (0.6 + flare) * (1 - back) * Math.sin(Math.PI * Math.min(1, up)) });
    }
  }
  return out;
}

/** Blood-light seeping from the blade (`tip` to `hand`) up the arm (`elbow`, `shoulder`) to the `heart`, which beats, at `seconds`. */
export function seep(points: readonly Vec3[], seconds: number, strength: number, flare: number): Mote[] {
  const out: Mote[] = [];
  const N = 34;
  for (let k = 0; k < N; k++) {
    const u = ((k / N + seconds * 0.7) % 1) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(u));
    const p = lerp(points[i]!, points[i + 1]!, u - i);
    const j = 0.035;
    out.push({ at: { x: p.x + (scatter(k, 1) - 0.5) * j, y: p.y + (scatter(k, 2) - 0.5) * j, z: p.z + (scatter(k, 3) - 0.5) * j }, colour: [1, 0.07, 0.13], size: 0.08 + 0.06 * scatter(k, 4), alpha: strength * 0.85 });
  }
  // Two beats, then a rest.
  const beat = (seconds * 1.25) % 1;
  const thump = Math.max(0, 1 - beat * 6) + 0.7 * Math.max(0, 1 - Math.abs(beat - 0.25) * 8);
  const heart = points[points.length - 1]!;
  out.push({ at: heart, colour: [1, 0.05, 0.1], size: 0.75 + 0.35 * thump + 0.7 * flare, alpha: strength * (0.4 + 0.35 * thump + 0.3 * flare) });
  return out;
}

/** Ticks a heal's motes take from the victim to the heart. */
export const DRAIN_TICKS = 34;
/** `amount` HP drawn `age` Ticks ago at `from`, on its way to `to`: a stream of drops, arcing up and drawn in faster and faster. */
export function drained(from: Vec3, to: Vec3, amount: number, age: number): Mote[] {
  const out: Mote[] = [];
  const n = Math.min(60, 20 + Math.round(amount * 4));
  for (let k = 0; k < n; k++) {
    const late = (k / n) * 0.45;
    const t = (age / DRAIN_TICKS - late) / 0.55;
    if (t <= 0 || t >= 1) continue;
    const e = t * t;
    const p = lerp(from, to, e);
    const bow = Math.sin(Math.PI * t) * 0.3;
    const a = scatter(k, 1) * 2 * Math.PI;
    out.push({ at: { x: p.x + Math.cos(a) * bow, y: p.y + (0.3 + Math.sin(a)) * bow, z: p.z + Math.sin(a) * bow * 0.6 }, colour: [1, 0.1 + 0.15 * scatter(k, 2), 0.16], size: 0.055 + 0.055 * scatter(k, 3), alpha: 0.95 });
  }
  return out;
}

/** The most motes drawn at once, of every Fighter together. */
const MAX_MOTES = 1200;

/**
 * Light laid over what is behind it, hiding part of it: added alone it would be lost against a bright sky or floor. Its shaders give their colour already
 * times their strength, and how much they hide as alpha.
 */
export const LIGHT_OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } as const;

/** Every mote in the scene in one draw: camera-facing soft discs, each its own colour, size and strength. */
class Motes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 3), 3);
  private readonly tint = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 4), 4);
  private readonly size = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 2), 2);
  private count = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.at);
    g.setAttribute('tint', this.tint);
    g.setAttribute('size', this.size);
    const m = new THREE.ShaderMaterial({
      ...LIGHT_OVER,
      uniforms: { height: { value: 720 } },
      vertexShader: /* glsl */ `
        attribute vec4 tint;
        attribute vec2 size; // its size (m), and its white core
        uniform float height;
        varying vec4 vTint;
        varying float vCore;
        void main() {
          vTint = tint;
          vCore = size.y;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = size.x * height * 0.5 * projectionMatrix[1][1] / max(0.05, -p.z);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vTint;
        varying float vCore;
        void main() {
          float d = 1.0 - 2.0 * length(gl_PointCoord - 0.5);
          if (d <= 0.0) discard;
          float a = vTint.a * d * (2.0 - d);
          gl_FragColor = vec4((vTint.rgb + d * d * d * d * vCore) * a, a * 0.8);
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (gl) => {
      m.uniforms.height!.value = gl.getRenderTarget()?.height ?? gl.getDrawingBufferSize(size).y;
      m.uniformsNeedUpdate = true;
    };
  }

  add(motes: readonly Mote[]): void {
    for (const { at, colour, size, alpha, core = CORE } of motes) {
      if (this.count >= MAX_MOTES) return;
      this.at.setXYZ(this.count, at.x, at.y, at.z);
      this.tint.setXYZW(this.count, colour[0], colour[1], colour[2], Math.min(1, alpha));
      this.size.setXY(this.count++, size, core);
    }
  }

  /** Draws what was added since the last call. */
  flush(): void {
    this.points.geometry.setDrawRange(0, this.count);
    this.points.visible = this.count > 0;
    if (this.count > 0) this.at.needsUpdate = this.tint.needsUpdate = this.size.needsUpdate = true;
    this.count = 0;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/** The gold shell: brightest where it curves away from the eye, with a sheen running up it. */
const shellMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    ...LIGHT_OVER,
    uniforms: { strength: { value: 1 }, time: { value: 0 }, colour: { value: new THREE.Color(WARD_COLOUR) } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vEye;
      varying float vUp;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vEye = normalize(-p.xyz);
        vUp = position.y;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float strength;
      uniform float time;
      uniform vec3 colour;
      varying vec3 vNormal;
      varying vec3 vEye;
      varying float vUp;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vEye))), 2.2);
        float band = fract(vUp * 0.5 - time * 0.8);
        float sheen = smoothstep(0.82, 0.95, band) * (1.0 - smoothstep(0.95, 1.0, band));
        float a = min(1.0, strength * (0.12 + 0.9 * rim + 0.4 * sheen));
        gl_FragColor = vec4(colour * a * (0.95 + 0.35 * rim * sheen), a * 0.75);
      }`,
  });

interface Shell {
  readonly body: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly glow: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
}

/** Every Fighter's effect in a scene. Call `onTick` with each Tick's Duel, and `update` before each draw with the drawn Ticks and poses. */
export class EffectViews {
  private readonly root = new THREE.Group();
  private readonly motes = new Motes();
  private readonly shells: Shell[] = [];
  /** The casts, which share the motes. */
  private readonly casts = new CastViews(this.root);
  /** The heals still on their way: the Tick they fell on, who drew how much, and where. */
  private heals: { readonly tick: number; readonly by: number; readonly amount: number; readonly point: Vec3 }[] = [];

  constructor(private readonly scene: THREE.Scene) {
    this.root.add(this.motes.points);
    this.shell(0);
    scene.add(this.root);
  }

  /** The Duel state a Tick produced, once each (as `ImpactEffects.onTick`). */
  onTick(duel: Pick<SimState, 'tick' | 'events'>): void {
    this.heals = this.heals.filter((h) => h.tick > duel.tick - DRAIN_TICKS && h.tick < duel.tick);
    this.casts.onTick(duel);
    for (const e of duel.events) if (e.type === 'LifeSteal') this.heals.push({ tick: duel.tick, by: e.fighter, amount: e.amount, point: e.point });
  }

  seek(): void {
    this.heals = [];
    this.casts.seek();
  }

  /** One pose per Fighter; one not drawn (undefined) shows nothing. `inside`: the Fighter seen from its own eyes, whose shell and wind would fill the view. `arena`: the ground a shock runs over. */
  update(prev: SimState, curr: SimState, alpha: number, poses: readonly (DrawnPose | undefined)[], tuning: TuningData, inside = -1, arena?: ArenaGeometry): void {
    const tick = prev.tick + (curr.tick - prev.tick) * alpha;
    const seconds = tick * TICK_SECONDS;
    poses.forEach((pose, i) => {
      const f = curr.fighters[i];
      const shown = pose && effectShown(f, tick, tuning);
      const ward = this.shells[i];
      if (ward) ward.body.visible = ward.glow.visible = false;
      if (!pose || !f || !shown) return;
      const { effect, strength, flare } = shown;
      const { joints } = pose;
      const feet = { x: (joints.leftAnkle.x + joints.rightAnkle.x) / 2, y: Math.min(joints.leftAnkle.y, joints.rightAnkle.y) - 0.08, z: (joints.leftAnkle.z + joints.rightAnkle.z) / 2 };
      const armed = !f.sheathed && !pose.weaponless;
      if (effect.swingSpeed !== undefined && i !== inside) this.motes.add(wind(feet, joints.head, seconds, strength, flare));
      if (effect.lifeSteal !== undefined && armed) {
        const off = f.action.kind === 'Attack' && f.action.offHand;
        const { hilt, tip } = swingingBlade(pose, f);
        const arm = off ? [joints.leftElbow, joints.leftShoulder] : [joints.rightElbow, joints.rightShoulder];
        this.motes.add(seep([tip, hilt, ...arm, joints.chest], seconds, i === inside ? strength * 0.5 : strength, i === inside ? 0 : flare));
      }
      if (effect.unblockable && armed) {
        const blades = pose.offBlade ? [pose.blade, pose.offBlade] : [pose.blade];
        for (const b of blades) {
          const path = pose.flail ? [...pose.flail.links, pose.flail.ball] : [lerp(b.hilt, b.tip, 0.45), b.tip];
          this.motes.add(flames(path, pose.flail ? 0.12 : 0.05, seconds, strength));
          const hot = path[path.length - 1]!;
          const size = 0.75 + 0.12 * Math.sin(seconds * 23) + 0.05 * Math.sin(seconds * 41) + flare;
          this.motes.add([{ at: hot, colour: [1, 0.32, 0.05], size, alpha: strength * 0.5 }]);
          this.light(i, hot, f.y, strength, seconds);
        }
      }
      if (effect.invulnerable && i !== inside) this.ward(i, joints.head, feet, f.size?.thick ?? 1, strength, flare, seconds);
    });
    for (let i = poses.length; i < this.shells.length; i++) if (this.shells[i]) this.shells[i]!.body.visible = this.shells[i]!.glow.visible = false;
    for (const h of this.heals) {
      const to = poses[h.by]?.joints.chest;
      const age = tick - h.tick;
      if (to && age >= 0 && age < DRAIN_TICKS) this.motes.add(drained(h.point, to, h.amount, age));
    }
    this.motes.add(this.casts.update(prev, curr, alpha, poses, tuning, arena));
    this.motes.flush();
  }

  dispose(): void {
    this.motes.dispose();
    this.casts.dispose();
    for (const s of this.shells) {
      if (!s) continue;
      for (const m of [s.body, s.glow]) {
        m.geometry.dispose();
        m.material.dispose();
      }
    }
    this.scene.remove(this.root);
  }

  /** The gold shell of Fighter `i`, from its feet to over its head, wider as it flares. */
  private ward(i: number, head: Vec3, feet: Vec3, thick: number, strength: number, flare: number, seconds: number): void {
    const { body } = this.shell(i);
    const tall = (head.y - feet.y) / 2 + 0.24;
    body.position.set((head.x + feet.x) / 2, feet.y + tall - 0.06, (head.z + feet.z) / 2);
    const wide = 0.54 * thick * (1 + 0.5 * flare);
    body.scale.set(wide, tall * (1 + 0.15 * flare), wide);
    body.material.uniforms.strength!.value = strength * (0.8 + 0.8 * flare);
    body.material.uniforms.time!.value = seconds;
    body.visible = true;
  }

  /** The firelight `hot` throws on the floor under it, less the higher it is. (No real light: one more would have every shader compiled again.) */
  private light(i: number, hot: Vec3, floor: number, strength: number, seconds: number): void {
    const { glow } = this.shell(i);
    const near = Math.max(0, 1 - (hot.y - floor) / 2.6);
    glow.position.set(hot.x, floor + 0.03, hot.z);
    glow.scale.setScalar(1.5 + 0.1 * Math.sin(seconds * 19));
    glow.material.uniforms.strength!.value = strength * near * 0.55;
    glow.visible = near > 0;
  }

  private shell(i: number): Shell {
    const made = this.shells[i];
    if (made) return made;
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), shellMaterial());
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { strength: { value: 1 }, colour: { value: new THREE.Color(FIRE_COLOUR) } },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() {
            vAt = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float strength;
          uniform vec3 colour;
          varying vec2 vAt;
          void main() {
            float d = max(0.0, 1.0 - length(vAt));
            gl_FragColor = vec4(colour, strength * d * d);
          }`,
      }),
    );
    body.visible = glow.visible = false;
    this.root.add(body, glow);
    return (this.shells[i] = { body, glow });
  }
}
