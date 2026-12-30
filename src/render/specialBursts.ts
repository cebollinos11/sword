/**
 * The bursts of the Specials (docs/plans/specials.md, "Juice"): what makes one go off, over the steady look `effectView.ts`, `castView.ts`, `waveView.ts` and `whirlwindView.ts` give it.
 * Light and dust stream in to a Fighter winding one up; as it comes off there is a flash, rings run out and the world behind dims for a moment; it leaves streaks,
 * smoke and embers as it runs; and each blow it lands bursts in its own colour, far bigger than an ordinary Hit.
 *
 * Each Special goes by what it does, never its name or Weapon, as everywhere. Render only: like `impacts.ts`, which tells it of each new Tick once, it listens to the
 * events (ADR 0001); which moment each event makes is pure (`specialMoments`). It is all drawn in three draws (`burstPool.ts` and the veil), however much is going on.
 */
import * as THREE from 'three';
import { castOf, castTimings, effectOn, spinSign, TICK_SECONDS, whirlwindTimings, type FighterState, type SimState, type Vec3 } from '../sim';
import { projectileTuning, type SpecialTuning, type TuningData } from '../tuning';
import type { ShapePool, Spark, SparkPool } from './burstPool';
import { reducedMotion } from './cameraShake';
import { DASH_COLOUR, effectColour, HOOK_COLOUR, CARD_COLOUR, PRIMED_COLOUR, QUAKE_COLOUR, SUPLEX_COLOUR, WAVE_COLOUR, WHIRL_COLOUR } from './effectColours';
import type { DrawnPose } from './fighterView';
import { GLOW_ORDER } from './motes';

/**
 * One moment of a Special. `unleash`: it comes on or lets go, at its Fighter (`fighter`). `armed`: a hold is ready. `launch`: something leaves along `way` (a wave, a dash, a body).
 * `fan`: cards leave along `way`. `quake`: the ground is shaken, `radius` m round. `strike`: a blow of it lands. `grab`: a body is caught. `slam`: one comes down.
 */
export interface SpecialMoment {
  readonly what: 'unleash' | 'armed' | 'launch' | 'fan' | 'quake' | 'strike' | 'grab' | 'slam';
  readonly at: Vec3;
  readonly colour: number;
  /** How big, 1 being as designed. */
  readonly power: number;
  /** Whose Special it is (-1: not known). */
  readonly fighter: number;
  /** Whom it lands on, if anyone in the Duel. */
  readonly on?: number;
  readonly way?: Vec3;
  readonly radius?: number;
}

/** The colour a Special goes off in. */
export function specialColour(special: SpecialTuning | undefined): number {
  switch (special?.kind) {
    case 'whirlwind':
      return WHIRL_COLOUR;
    case 'primed':
      return PRIMED_COLOUR;
    case 'wave':
      return WAVE_COLOUR;
    case 'effect':
      return effectColour(special);
    case 'cast':
      return special.dash ? DASH_COLOUR : special.shock ? QUAKE_COLOUR : CARD_COLOUR;
    case 'hold':
      return special.by === 'weapon' ? HOOK_COLOUR : SUPLEX_COLOUR;
    default:
      return WHIRL_COLOUR;
  }
}

/** Of a Tick's blows, the most that burst: a wave through a Crowd cuts a dozen. */
export const MAX_STRIKES = 6;
const WAIST = 1.05;
const ahead = (f: Pick<FighterState, 'facing'>, back = 1): Vec3 => ({ x: back * Math.sin(f.facing), y: 0, z: back * Math.cos(f.facing) });

/** The moments of one Tick, in event order. */
export function specialMoments(duel: Pick<SimState, 'events' | 'fighters'>, tuning: TuningData): SpecialMoment[] {
  const out: SpecialMoment[] = [];
  let strikes = 0;
  const named = (name: string): SpecialTuning | undefined => tuning.specials.specials[name];
  const feet = (f: FighterState): Vec3 => ({ x: f.position.x, y: f.y, z: f.position.z });
  const waist = (f: FighterState): Vec3 => ({ x: f.position.x, y: f.y + WAIST * (f.size?.height ?? 1), z: f.position.z });
  const strike = (at: Vec3, colour: number, power: number, fighter: number, on?: number, way?: Vec3) => {
    if (strikes++ < MAX_STRIKES) out.push({ what: 'strike', at, colour, power, fighter, ...(on !== undefined && { on }), ...(way && { way }) });
  };
  /** Of Fighter `i`, if it is still in the Duel. */
  const by = (i: number, make: (f: FighterState) => Omit<SpecialMoment, 'fighter'>) => {
    const f = duel.fighters[i];
    if (f && !f.benched) out.push({ ...make(f), fighter: i });
  };
  for (const e of duel.events) {
    // (An invulnerable Fighter's shell rings gold: `impacts.ts`.)
    if ('absorbed' in e && e.absorbed && e.type !== 'Slam') continue;
    switch (e.type) {
      case 'Effect':
        if (e.on) by(e.fighter, (f) => ({ what: 'unleash', at: feet(f), colour: specialColour(named(e.name)), power: 1 }));
        break;
      case 'Primed':
        if (e.on) by(e.fighter, (f) => ({ what: 'unleash', at: feet(f), colour: PRIMED_COLOUR, power: 0.6 }));
        break;
      case 'WhirlwindArmed':
        by(e.fighter, (f) => ({ what: 'armed', at: feet(f), colour: WHIRL_COLOUR, power: 1 }));
        break;
      case 'WhirlwindPhase':
        if (e.phase === 'Spin') by(e.fighter, (f) => ({ what: 'unleash', at: feet(f), colour: WHIRL_COLOUR, power: 1 }));
        break;
      case 'WaveCharge':
        if (e.phase === 'Armed') by(e.fighter, (f) => ({ what: 'armed', at: feet(f), colour: WAVE_COLOUR, power: 1 }));
        break;
      case 'WaveSent':
        by(e.fighter, (f) => ({ what: 'launch', at: waist(f), colour: WAVE_COLOUR, power: 1.2, way: ahead(f) }));
        break;
      case 'WaveBroken':
        if (e.ended) strike(e.point, WAVE_COLOUR, 1.7, -1, undefined, { x: -e.direction.x, y: -e.direction.y, z: -e.direction.z });
        break;
      case 'CastPhase': {
        const special = named(e.name);
        if (e.phase === 'Release' && special?.kind === 'cast' && special.dash) by(e.fighter, (f) => ({ what: 'launch', at: waist(f), colour: DASH_COLOUR, power: 1.2, way: ahead(f) }));
        break;
      }
      case 'DaggerThrown':
        if (e.shots !== undefined) by(e.thrower, (f) => ({ what: 'fan', at: { ...waist(f), y: waist(f).y + 0.35 }, colour: CARD_COLOUR, power: 1, way: ahead(f) }));
        break;
      case 'Shockwave': {
        const special = named(e.name);
        out.push({ what: 'quake', at: e.from, colour: QUAKE_COLOUR, power: 1, fighter: e.fighter, radius: (special?.kind === 'cast' && special.shock?.radius) || 3 });
        break;
      }
      case 'ShockHit':
        if (e.damage > 0) strike(e.point, QUAKE_COLOUR, 0.9, e.attacker, e.defender, { x: 0, y: 1, z: 0 });
        break;
      case 'Hit': {
        if (e.damage <= 0) break;
        const effect = duel.fighters[e.attacker] && effectOn(duel.fighters[e.attacker]!, tuning);
        if (e.whirlwind) strike(e.point, WHIRL_COLOUR, 1, e.attacker, e.defender, e.travel);
        else if (e.dash) strike(e.point, DASH_COLOUR, 1.4, e.attacker, e.defender, e.travel);
        else if (effect) strike(e.point, effectColour(effect), effect.unblockable ? 1.3 : 0.8, e.attacker, e.defender, e.travel);
        break;
      }
      case 'DaggerHit':
      case 'SoldierHit': {
        if (e.damage <= 0 || e.kind === undefined || !Object.hasOwn(tuning.projectiles, e.kind)) break;
        const wave = projectileTuning(tuning, e.kind).arc !== undefined;
        strike(e.point, wave ? WAVE_COLOUR : CARD_COLOUR, wave ? 1.4 : 0.7, e.thrower, e.type === 'DaggerHit' ? e.defender : undefined, e.travel);
        break;
      }
      case 'Grab':
        out.push({ what: 'grab', at: e.point, colour: specialColour(named(e.name)), power: 1, fighter: e.fighter, on: e.caught });
        break;
      case 'HoldEnd': {
        if (e.dropped) break;
        const thrower = duel.fighters[e.fighter];
        const thrown = duel.fighters[e.released];
        const v = thrown?.air;
        if (thrower && thrown) out.push({ what: 'launch', at: waist(thrown), colour: thrower.sheathed ? SUPLEX_COLOUR : HOOK_COLOUR, power: 0.9, fighter: e.fighter, on: e.released, way: unit({ x: v?.vx ?? 0, y: 0.5, z: v?.vz ?? 0 }) });
        break;
      }
      case 'Slam':
        if (e.damage > 0 || e.absorbed) out.push({ what: 'slam', at: e.point, colour: duel.fighters[e.attacker]?.sheathed ? SUPLEX_COLOUR : HOOK_COLOUR, power: 1, fighter: e.attacker, on: e.defender, radius: 1.9 });
        break;
      case 'Bind':
        strike(e.point, PRIMED_COLOUR, 0.9, e.fighter, e.caught);
        break;
      case 'Disarmed':
        if (e.wrenched) strike(e.point, PRIMED_COLOUR, 1.5, e.by ?? -1, e.fighter, { x: 0, y: 1, z: 0 });
        break;
    }
  }
  return out;
}

const UP: Vec3 = { x: 0, y: 1, z: 0 };
const unit = ({ x, y, z }: Vec3): Vec3 => {
  const n = Math.hypot(x, y, z);
  return n < 1e-6 ? UP : { x: x / n, y: y / n, z: z / n };
};
const between = (a: number, b: number): number => a + (b - a) * Math.random();
const somewhere = (): Vec3 => {
  const y = between(-1, 1);
  const a = between(0, 2 * Math.PI);
  const r = Math.sqrt(1 - y * y);
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) };
};
/** The red in a spray of cards. */
const HEARTS = 0xff3040;
const DUST = [0xcdbb9c, 0xb8aa92, 0xa89f90] as const;
const EMBERS = [0xffe08a, 0xffa030, 0xff5a14] as const;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
/** `rate` a second over `seconds`: a whole number, right on average. */
const count = (rate: number, seconds: number): number => Math.floor(rate * seconds + Math.random());

/** Further than this (m) from the eye a Special only bursts its flash and its rings. */
const FAR = 26;
/** Seconds the world behind a Special stays dimmed, and by how much at most. */
const DIM_SECONDS = 0.42;
const DIM = 0.42;
/** Seconds the streaks at the edges of the view last. */
const RUSH_SECONDS = 0.38;
/** How far off (m) a quake still dims the view. */
const DIM_NEAR = 12;

/** The whole view: dimmed behind the bursts, and streaks of a Special's colour rushing in from its edges. */
const veil = (fragment: string, uniforms: Record<string, THREE.IUniform>, order: number, blending: object): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    ...blending,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: fragment,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = order;
  return mesh;
};

export class SpecialBursts {
  /** The Fighter the local player drives, whose Specials rush at the edges of the view (-1: none), and the one seen from its own eyes (-1: none). */
  me = -1;
  inside = -1;
  /** Where the view is from (none: everything is near). */
  eye: Vec3 | null = null;
  private dimmed = 0;
  private rushing = 0;
  /** Seconds until each dashing Fighter leaves its next ring. */
  private readonly rings: number[] = [];
  private readonly dim = veil(/* glsl */ `
      uniform float strength;
      varying vec2 vAt;
      void main() { gl_FragColor = vec4(0.03, 0.02, 0.06, strength * (0.72 + 0.28 * min(1.0, dot(vAt, vAt)))); }`, { strength: { value: 0 } }, GLOW_ORDER - 4, {});
  private readonly rush = veil(/* glsl */ `
      uniform float strength;
      uniform float seed;
      uniform vec3 colour;
      varying vec2 vAt;
      float hash(float n) { return fract(sin(n * 127.1 + seed) * 43758.5453); }
      void main() {
        float r = length(vAt);
        float cell = atan(vAt.y, vAt.x) * 14.0;
        float id = floor(cell);
        float line = 1.0 - smoothstep(0.1, 0.5, abs(fract(cell) - 0.5) / (0.35 + 0.65 * hash(id)));
        float from = 0.72 + 0.5 * hash(id + 31.0) + 0.5 * (1.0 - strength);
        float a = strength * (0.6 * line * smoothstep(from, from + 0.45, r) + 0.22 * smoothstep(0.8, 1.5, r));
        gl_FragColor = vec4(mix(colour, vec3(1.0), 0.35 * line) * a, a * 0.7);
      }`, { strength: { value: 0 }, seed: { value: 0 }, colour: { value: new THREE.Vector3(1, 1, 1) } }, GLOW_ORDER + 1, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

  constructor(
    scene: THREE.Object3D,
    private readonly sparks: SparkPool,
    private readonly shapes: ShapePool,
  ) {
    scene.add(this.dim, this.rush);
  }

  onTick(duel: Pick<SimState, 'events' | 'fighters'>, tuning: TuningData): void {
    for (const m of specialMoments(duel, tuning)) this.burst(m);
  }

  /** The loop jumped: the view is as it was. (The pools are cleared by whoever owns them.) */
  seek(): void {
    this.dimmed = this.rushing = 0;
    this.rings.length = 0;
    this.dim.visible = this.rush.visible = false;
  }

  /** Move the veils on by `seconds`. */
  update(seconds: number): void {
    this.dimmed = Math.max(0, this.dimmed - seconds / DIM_SECONDS);
    this.rushing = Math.max(0, this.rushing - seconds / RUSH_SECONDS);
    this.dim.material.uniforms.strength!.value = DIM * this.dimmed;
    this.dim.visible = this.dimmed > 0;
    this.rush.material.uniforms.strength!.value = this.rushing;
    this.rush.visible = this.rushing > 0;
  }

  /** What the Specials under way leave over the last `seconds` (0 while paused: nothing), from the poses drawn. */
  stream(curr: SimState, poses: readonly (DrawnPose | undefined)[], seconds: number, tuning: TuningData): void {
    const dt = Math.min(0.05, seconds);
    if (dt <= 0) return;
    curr.fighters.forEach((f, i) => {
      const pose = poses[i];
      if (!pose || f.death || f.benched) return;
      const feet = { x: f.position.x, y: f.y, z: f.position.z };
      if (this.distance(feet) > FAR) return;
      const tip = pose.flail?.ball ?? pose.blade.tip;
      const a = f.action;
      if (a.kind === 'Whirlwind' && a.phase === 'Wind-up') this.gather(tip, WHIRL_COLOUR, 1.1, a.armed ? 50 : 26, dt);
      else if (a.kind === 'Whirlwind' && a.phase === 'Spin') this.whirl(f, tip, feet, spinSign(a.direction), a.ticks, whirlwindTimings(tuning).turnTicks, dt);
      else if (a.kind === 'Attack' && a.wave && a.phase === 'Wind-up') this.gather(tip, WAVE_COLOUR, 1.2, 70, dt);
      else if (a.kind === 'Cast' && a.phase !== 'Recovery') {
        const cast = castOf(a, tuning);
        if (cast.dash && a.phase === 'Release') this.dash(i, f, pose, dt);
        else if (cast.dash) this.gather(tip, DASH_COLOUR, 1, 60, dt);
        else if (cast.shock) this.gather(tip, QUAKE_COLOUR, 1.5, 40 + 90 * Math.min(1, f.motion.tick / castTimings(tuning, f.weapon, cast).releaseEnd), dt);
      } else if (a.kind === 'Hold' && a.role === 'Held') {
        const holder = curr.fighters[a.with];
        if (holder?.action.kind === 'Hold' && holder.action.role === 'Holder' && holder.action.phase !== 'Carry') this.shed(pose.joints.chest, holder.sheathed ? SUPLEX_COLOUR : HOOK_COLOUR, 45, 0.45, dt);
      }
      if (f.thrown) {
        this.shed(pose.joints.chest, curr.fighters[f.thrown.by]?.sheathed ? SUPLEX_COLOUR : HOOK_COLOUR, 110, 0.4, dt);
        this.smoke(pose.joints.chest, 28, 0.35, dt);
      }
      const effect = effectOn(f, tuning);
      if (!effect || i === this.inside) return;
      if (effect.unblockable && !f.sheathed && !pose.weaponless) this.burn(tip, dt);
      if (effect.invulnerable) this.rise(feet, effectColour(effect), 26, 0.55, dt);
      if (effect.lifeSteal !== undefined) this.rise(feet, effectColour(effect), 20, 0.45, dt);
      if (effect.swingSpeed !== undefined && a.kind === 'Attack') this.shed(tip, effectColour(effect), 60, 0.3, dt);
    });
    for (const d of curr.daggers) {
      if (!d.wave || this.distance(d.position) > FAR) continue;
      const arc = projectileTuning(tuning, d.kind).arc;
      if (!arc) continue;
      const v = unit(d.velocity);
      // Light torn off all along it, flung back and aside.
      for (let n = count(150, dt); n > 0; n--) {
        const u = between(-1, 1) * arc.width * 0.5;
        this.sparks.add({ look: 'streak', at: { x: d.position.x + v.z * u, y: d.position.y + between(-0.1, 0.1), z: d.position.z - v.x * u }, v: { x: -v.x * between(1, 5) + v.z * u, y: between(-1, 2.5), z: -v.z * between(1, 5) - v.x * u }, colour: Math.random() < 0.3 ? 0xffd8f2 : WAVE_COLOUR, life: between(0.25, 0.55), size: 0.045, tail: 0.07, drag: 2 });
      }
    }
  }

  dispose(): void {
    for (const m of [this.dim, this.rush]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }

  private distance(p: Vec3): number {
    return this.eye ? Math.hypot(p.x - this.eye.x, p.y - this.eye.y, p.z - this.eye.z) : 0;
  }

  private burst(m: SpecialMoment): void {
    const far = this.distance(m.at);
    const near = far <= FAR;
    this.see(m, far);
    // From its own eyes a flash at its own chest would be all there is to see.
    const own = m.fighter === this.inside && this.inside >= 0;
    const { at, colour, power } = m;
    switch (m.what) {
      case 'unleash':
        return this.unleash(at, colour, power, own, near);
      case 'armed':
        // Light snaps in to its feet and a ring answers.
        this.shapes.add({ look: 'ring', at: lift(at), colour, life: 0.38, from: 0.25, to: 1.7, axis: UP, width: 0.24 });
        if (!own) this.shapes.add({ look: 'disc', at: up(at, WAIST), colour, life: 0.22, from: 0.7, to: 1.3, strength: 0.7 });
        if (near) for (let k = 0; k < 26; k++) this.fromGround(at, colour, 0.5, between(1.5, 4), 0.5);
        return;
      case 'launch':
        return this.launch(at, m.way!, colour, power, own, near);
      case 'fan':
        return this.fan(at, m.way!, colour, own, near);
      case 'quake':
        return this.quake(at, colour, m.radius!, near);
      case 'strike':
        return this.strike(at, colour, power, m.way, near, m.on === this.inside && this.inside >= 0);
      case 'grab':
        return this.strike(at, colour, 1.1, undefined, near, own);
      case 'slam':
        return this.slam(at, colour, m.radius!, near);
    }
  }

  /** What the player's own view makes of it: the world dims, and its edges rush. */
  private see(m: SpecialMoment, far: number): void {
    if (this.me < 0 || reducedMotion()) return;
    const mine = m.fighter === this.me;
    const big = m.what === 'unleash' || m.what === 'launch' || m.what === 'fan' || m.what === 'quake' || m.what === 'slam';
    if (mine && big && m.power > 0.8) {
      // (A fan comes in rounds, one on the last: each dims less, so that the view does not throb.)
      this.dimmed = Math.max(this.dimmed, m.what === 'fan' ? 0.6 : 1);
      this.rushing = 1;
      const c = this.rush.material.uniforms;
      (c.colour!.value as THREE.Vector3).set(((m.colour >> 16) & 255) / 255, ((m.colour >> 8) & 255) / 255, (m.colour & 255) / 255);
      c.seed!.value = Math.random() * 50;
    } else if (m.on === this.me) this.dimmed = Math.max(this.dimmed, 0.8);
    else if (m.what === 'quake' && far < DIM_NEAR) this.dimmed = Math.max(this.dimmed, 0.6);
  }

  private spray(at: Vec3, n: number, make: (k: number) => Partial<Spark> & Pick<Spark, 'v' | 'colour'>): void {
    for (let k = 0; k < n; k++) this.sparks.add({ look: 'streak', at, life: between(0.3, 0.65), size: 0.05, tail: 0.05, drag: 3, ...make(k) });
  }

  /** A Special comes on: light bursts up out of the ground round its Fighter. */
  private unleash(at: Vec3, colour: number, power: number, own: boolean, near: boolean): void {
    const { shapes } = this;
    shapes.add({ look: 'ring', at: lift(at), colour, life: 0.45, from: 0.3, to: 3 * power, axis: UP, width: 0.2 });
    shapes.add({ look: 'ring', at: lift(at), colour: 0xffffff, life: 0.26, from: 0.2, to: 2 * power, axis: UP, width: 0.12 });
    if (!own) {
      shapes.add({ look: 'pillar', at, colour, life: 0.5, from: 0.95 * power, to: 0.25, width: 4 * power, strength: 0.85 });
      shapes.add({ look: 'star', at: up(at, WAIST), colour, life: 0.24, from: 0.8 * power, to: 2.1 * power });
    }
    if (!near) return;
    for (let k = 0; k < 70 * power; k++) this.fromGround(at, Math.random() < 0.25 ? 0xffffff : colour, between(0.35, 0.8), between(3, 9) * power, between(0.35, 0.8));
    this.dust(at, 16 * power, 3.4 * power, 0.3);
  }

  /** Something leaves along `way`: a ring opens across it, and the air it breaks is thrown back. */
  private launch(at: Vec3, way: Vec3, colour: number, power: number, own: boolean, near: boolean): void {
    const { shapes } = this;
    for (const [delay, to] of [[0, 1.7], [0.05, 1.2], [0.1, 0.8]] as const) shapes.add({ look: 'ring', at: along(at, way, 0.5 + delay * 14), colour: delay === 0 ? 0xffffff : colour, life: 0.32, from: 0.15, to: to * power, axis: way, width: 0.2, drift: times(way, 3), delay });
    if (!own) shapes.add({ look: 'star', at: along(at, way, 0.4), colour, life: 0.2, from: 0.9 * power, to: 2.2 * power });
    if (!near) return;
    this.spray(at, 80 * power, () => {
      const s = somewhere();
      const speed = between(3, 13);
      return { v: { x: way.x * speed + s.x * 3, y: way.y * speed + s.y * 2 + 0.8, z: way.z * speed + s.z * 3 }, colour: Math.random() < 0.3 ? 0xffffff : colour, tail: 0.06, drag: 4, weight: 2 };
    });
    // Dust blown back from under it.
    const ground = { x: at.x, y: at.y - WAIST + 0.05, z: at.z };
    for (let k = 0; k < 22; k++) this.sparks.add({ look: 'smoke', at: ground, v: { x: -way.x * between(0.5, 5) + between(-1.6, 1.6), y: between(0.2, 1.4), z: -way.z * between(0.5, 5) + between(-1.6, 1.6) }, colour: pick(DUST), life: between(0.4, 0.9), size: between(0.35, 0.8), drag: 3.5 });
  }

  /** Cards leave the hand: a cone of ivory light with the red of their hearts in it, and an arc of it across. */
  private fan(at: Vec3, way: Vec3, colour: number, own: boolean, near: boolean): void {
    const hand = along(at, way, 0.45);
    if (!own) this.shapes.add({ look: 'star', at: hand, colour, life: 0.22, from: 1, to: 2.8 });
    this.shapes.add({ look: 'ring', at: hand, colour, life: 0.28, from: 0.3, to: 2.3, axis: UP, width: 0.16, drift: times(way, 5) });
    if (!near) return;
    this.spray(hand, 110, () => {
      const turn = between(-0.62, 0.62);
      const speed = between(5, 19);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return { v: { x: (way.x * c + way.z * s) * speed, y: between(-0.7, 1.6), z: (way.z * c - way.x * s) * speed }, colour: pick([0xffffff, 0xffffff, colour, colour, HEARTS]), life: between(0.2, 0.5), tail: 0.06, size: 0.055, drag: 4 };
    });
  }

  /** The ground is shaken: a flash, a wall of dust run out to the rim, stone and fire thrown up. */
  private quake(at: Vec3, colour: number, radius: number, near: boolean): void {
    const { shapes, sparks } = this;
    shapes.add({ look: 'star', at: up(at, 0.6), colour: 0xffe0a0, life: 0.28, from: 1.6, to: 4 });
    shapes.add({ look: 'disc', at: lift(at), colour: 0xff8a30, life: 0.7, from: radius * 0.5, to: radius, axis: UP, strength: 1.2 });
    shapes.add({ look: 'pillar', at, colour, life: 0.45, from: 1.7, to: 0.5, width: 5.5 });
    // Its rings end where it fells, and no further (`castView.ts` draws the one that follows the ground).
    for (const [delay, life, tint] of [[0, 0.22, 0xffffff], [0.05, 0.34, 0xffb050]] as const) shapes.add({ look: 'ring', at: up(at, 0.25), colour: tint, life, from: 0.4, to: radius, axis: UP, width: 0.16, delay });
    if (!near) return;
    // A crown of stone bursting up round the blow.
    for (let k = 0; k < 90; k++) this.fromGround(at, pick(EMBERS), between(0.2, 1.1), between(4, 12), between(0.45, 1), 12);
    for (let k = 0; k < 46; k++) this.fromGround(at, pick([0x6b5a48, 0x8b7c68, 0x4c4038]), between(0.2, radius * 0.6), between(3, 8), between(0.6, 1.1), 14, 'bit');
    // The dust: a low wall that rides the wave and stops at the rim.
    for (let k = 0; k < 64; k++) {
      const turn = (k / 64) * 2 * Math.PI + between(-0.05, 0.05);
      // Slowed so by the air, it comes to rest `reach` m out.
      const [drag, reach] = [5, radius * between(0.55, 0.92)];
      sparks.add({ look: 'smoke', at: up(at, 0.12), v: { x: Math.cos(turn) * reach * drag, y: between(0.4, 2.2), z: Math.sin(turn) * reach * drag }, colour: pick(DUST), life: between(0.7, 1.4), size: between(0.7, 1.5), drag });
    }
    // Embers left hanging over the cracks.
    for (let k = 0; k < 40; k++) {
      const [turn, r] = [between(0, 2 * Math.PI), radius * Math.sqrt(Math.random()) * 0.85];
      sparks.add({ look: 'glow', at: { x: at.x + Math.cos(turn) * r, y: at.y + 0.05, z: at.z + Math.sin(turn) * r }, v: { x: between(-0.2, 0.2), y: between(0.5, 1.6), z: between(-0.2, 0.2) }, colour: pick(EMBERS), life: between(0.8, 1.7), size: between(0.06, 0.13), delay: between(0.1, 0.7), drag: 0.6 });
    }
  }

  /** A thrown body comes down. */
  private slam(at: Vec3, colour: number, radius: number, near: boolean): void {
    this.shapes.add({ look: 'star', at: up(at, 0.4), colour, life: 0.24, from: 0.9, to: 2.7 });
    this.shapes.add({ look: 'pillar', at, colour, life: 0.32, from: 0.9, to: 0.3, width: 2.8, strength: 0.8 });
    for (const [delay, tint] of [[0, 0xffffff], [0.05, colour]] as const) this.shapes.add({ look: 'ring', at: up(at, 0.12), colour: tint, life: 0.36, from: 0.3, to: radius + 0.8, axis: UP, width: 0.2, delay });
    if (!near) return;
    for (let k = 0; k < 50; k++) this.fromGround(at, Math.random() < 0.3 ? 0xffffff : colour, between(0.2, 0.7), between(3, 8), between(0.3, 0.7), 11);
    for (let k = 0; k < 24; k++) this.fromGround(at, pick([0x6b5a48, 0x8b7c68]), between(0.2, 0.8), between(2.5, 6), between(0.5, 0.9), 13, 'bit');
    this.dust(at, 34, 6, 0.75);
  }

  /** A blow of a Special lands: a flash of its colour, a ring, and light driven on through the victim. */
  private strike(at: Vec3, colour: number, power: number, way: Vec3 | undefined, near: boolean, own: boolean): void {
    const { shapes } = this;
    if (!own) {
      shapes.add({ look: 'star', at, colour, life: 0.22, from: 0.7 * power, to: 1.75 * power });
      shapes.add({ look: 'ring', at, colour, life: 0.3, from: 0.15, to: 1.25 * power, width: 0.2 });
      shapes.add({ look: 'disc', at, colour: 0xffffff, life: 0.1, from: 0.6 * power, to: 0.8 * power });
    }
    if (!near) return;
    this.spray(at, 44 * power, () => {
      const s = somewhere();
      const speed = between(3, 9) * Math.sqrt(power);
      const drive = way ? between(1, 7) : 0;
      return { v: { x: s.x * speed + (way?.x ?? 0) * drive, y: s.y * speed + (way?.y ?? 0) * drive + 1, z: s.z * speed + (way?.z ?? 0) * drive }, colour: Math.random() < 0.3 ? 0xffffff : colour, weight: 8, drag: 2.5, tail: 0.045, size: 0.05 };
    });
    for (let k = 0; k < 12 * power; k++) {
      const s = somewhere();
      this.sparks.add({ look: 'glow', at, v: times(s, between(0.5, 2.5)), colour, life: between(0.4, 0.8), size: between(0.08, 0.2), drag: 3, weight: -0.5 });
    }
  }

  /** Light drawn in to `to` from all round it, `reach` m off, `rate` a second. */
  private gather(to: Vec3, colour: number, reach: number, rate: number, dt: number): void {
    for (let n = count(rate, dt); n > 0; n--) {
      const s = somewhere();
      const life = between(0.18, 0.34);
      const r = reach * between(0.6, 1.1);
      this.sparks.add({ look: 'streak', at: along(to, s, r), v: times(s, -r / life), colour: Math.random() < 0.25 ? 0xffffff : colour, life, size: 0.045, tail: 0.05 });
    }
  }

  /** The Whirlwind's Spin: streaks thrown off the blade, wind and dust drawn round its Fighter, and a ring for each turn. */
  private whirl(f: FighterState, tip: Vec3, feet: Vec3, sign: 1 | -1, ticks: number, turnTicks: number, dt: number): void {
    const [dx, dz] = [tip.x - feet.x, tip.z - feet.z];
    const r = Math.max(0.5, Math.hypot(dx, dz));
    const [ox, oz] = [dx / r, dz / r];
    // The way the tip runs, and how fast.
    const [tx, tz, speed] = [oz * sign, -ox * sign, (r * 2 * Math.PI) / (turnTicks * TICK_SECONDS)];
    for (let n = count(220, dt); n > 0; n--) {
      const back = between(0, 0.5);
      const p = { x: tip.x - tx * back - ox * between(0, 0.3), y: tip.y + between(-0.08, 0.08), z: tip.z - tz * back - oz * between(0, 0.3) };
      this.sparks.add({ look: 'streak', at: p, v: { x: tx * speed * 0.35 + ox * between(0.5, 4), y: between(-0.4, 1.4), z: tz * speed * 0.35 + oz * between(0.5, 4) }, colour: Math.random() < 0.45 ? 0xffffff : WHIRL_COLOUR, life: between(0.18, 0.45), size: 0.045, tail: 0.07, drag: 3 });
    }
    if (f.air) return;
    for (let n = count(75, dt); n > 0; n--) {
      const a = between(0, 2 * Math.PI);
      const out = between(0.5, r);
      this.sparks.add({ look: 'smoke', at: { x: feet.x + Math.sin(a) * out, y: feet.y + 0.08, z: feet.z + Math.cos(a) * out }, v: { x: Math.cos(a) * sign * 4 + Math.sin(a), y: between(0.2, 1.3), z: -Math.sin(a) * sign * 4 + Math.cos(a) }, colour: pick(DUST), life: between(0.35, 0.75), size: between(0.3, 0.65), drag: 2.5 });
    }
    // One as each turn begins (a drawn frame may skip or repeat its Tick: about one, and it matters to nobody).
    if (Math.random() < dt / (turnTicks * TICK_SECONDS) + (ticks % turnTicks === 0 ? 0.35 : 0)) this.shapes.add({ look: 'ring', at: { x: feet.x, y: tip.y, z: feet.z }, colour: WHIRL_COLOUR, life: 0.3, from: r * 0.6, to: r * 1.45, axis: UP, width: 0.12, strength: 0.7 });
  }

  /** A dash under way: streaks torn past it, rings hung in the air behind and dust off its feet. */
  private dash(i: number, f: FighterState, pose: DrawnPose, dt: number): void {
    const way = ahead(f);
    const chest = pose.joints.chest;
    for (let n = count(420, dt); n > 0; n--) {
      const at = { x: chest.x + way.z * between(-0.55, 0.55) - way.x * between(0, 0.8), y: f.y + between(0.1, 1.9), z: chest.z - way.x * between(-0.55, 0.55) - way.z * between(0, 0.8) };
      this.sparks.add({ look: 'streak', at, v: times(way, -between(2, 9)), colour: Math.random() < 0.35 ? 0xffffff : DASH_COLOUR, life: between(0.2, 0.5), size: 0.05, tail: 0.09, drag: 2 });
    }
    this.smoke({ x: chest.x, y: f.y + 0.1, z: chest.z }, 90, 0.5, dt);
    this.rings[i] = (this.rings[i] ?? 0) - dt;
    if (this.rings[i]! <= 0) {
      this.rings[i] = 0.055;
      this.shapes.add({ look: 'ring', at: chest, colour: DASH_COLOUR, life: 0.34, from: 0.35, to: 1.15, axis: way, width: 0.16, strength: 0.9 });
    }
  }

  private shed(at: Vec3, colour: number, rate: number, spread: number, dt: number): void {
    for (let n = count(rate, dt); n > 0; n--) this.sparks.add({ look: 'streak', at: along(at, somewhere(), spread * Math.random()), v: along({ x: 0, y: 0.6, z: 0 }, somewhere(), 1.4), colour: Math.random() < 0.3 ? 0xffffff : colour, life: between(0.25, 0.55), size: 0.045, tail: 0.08, weight: 2 });
  }

  private smoke(at: Vec3, rate: number, size: number, dt: number): void {
    for (let n = count(rate, dt); n > 0; n--) this.sparks.add({ look: 'smoke', at: along(at, somewhere(), 0.2), v: along({ x: 0, y: 0.4, z: 0 }, somewhere(), 0.7), colour: pick(DUST), life: between(0.35, 0.8), size: size * between(0.7, 1.3), drag: 2 });
  }

  /** A burning Weapon: embers and a wisp of smoke off its end. */
  private burn(tip: Vec3, dt: number): void {
    for (let n = count(60, dt); n > 0; n--) this.sparks.add({ look: 'glow', at: along(tip, somewhere(), 0.12), v: along({ x: 0, y: 1.5, z: 0 }, somewhere(), 0.9), colour: pick(EMBERS), life: between(0.35, 0.9), size: between(0.05, 0.11), drag: 1, weight: -1 });
    for (let n = count(9, dt); n > 0; n--) this.sparks.add({ look: 'smoke', at: up(tip, 0.2), v: { x: between(-0.2, 0.2), y: 1.1, z: between(-0.2, 0.2) }, colour: 0x3a302c, life: between(0.5, 1), size: between(0.25, 0.45), drag: 0.8 });
  }

  /** Motes of an effect rising round its Fighter. */
  private rise(feet: Vec3, colour: number, rate: number, r: number, dt: number): void {
    for (let n = count(rate, dt); n > 0; n--) {
      const a = between(0, 2 * Math.PI);
      this.sparks.add({ look: 'streak', at: { x: feet.x + Math.cos(a) * r, y: feet.y + between(0, 0.6), z: feet.z + Math.sin(a) * r }, v: { x: 0, y: between(1.2, 2.6), z: 0 }, colour, life: between(0.4, 0.8), size: 0.045, tail: 0.09 });
    }
  }

  /** One spark, or a `bit` of stone, thrown up from the ground `r` m or less from `at`, and out. */
  private fromGround(at: Vec3, colour: number, r: number, speed: number, life: number, weight = 5, look: 'streak' | 'bit' = 'streak'): void {
    const a = between(0, 2 * Math.PI);
    const out = r * Math.random();
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const lean = between(0.12, 0.5);
    this.sparks.add({ look, at: { x: at.x + c * out, y: at.y + 0.06, z: at.z + s * out }, v: { x: c * speed * lean, y: speed, z: s * speed * lean }, colour, life, size: look === 'bit' ? between(0.05, 0.13) : 0.055, tail: 0.055, weight, drag: 1.2 });
  }

  /** `n` puffs of dust rolling out over the ground from `at`. */
  private dust(at: Vec3, n: number, speed: number, size: number): void {
    for (let k = 0; k < n; k++) {
      const a = between(0, 2 * Math.PI);
      const v = speed * between(0.6, 1.1);
      this.sparks.add({ look: 'smoke', at: up(at, 0.08), v: { x: Math.cos(a) * v, y: between(0.2, 1), z: Math.sin(a) * v }, colour: pick(DUST), life: between(0.4, 0.9), size: size * between(0.7, 1.4), drag: 4 });
    }
  }
}

/** A little over the ground, clear of it. */
const lift = (p: Vec3): Vec3 => up(p, 0.05);
const up = (p: Vec3, by: number): Vec3 => ({ x: p.x, y: p.y + by, z: p.z });
const along = (p: Vec3, way: Vec3, m: number): Vec3 => ({ x: p.x + way.x * m, y: p.y + way.y * m, z: p.z + way.z * m });
const times = (p: Vec3, by: number): Vec3 => ({ x: p.x * by, y: p.y * by, z: p.z * by });
