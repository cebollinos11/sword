/**
 * How a wave looks (docs/plans/specials.md, Stage 6; `src/sim/wave.ts`), whoever sends it with whatever Weapon:
 *
 * - charging, the Weapon is drawn hot rose from hilt to point (`steelLight`), light gathering along it to a star at its point; it flares as it is armed;
 * - the wave itself is a crescent of light, white along the edge that cuts: exactly the line the Simulation sweeps (`waveOffset`), as wide, as bowed and as
 *   tilted, less any side a Wall has shorn off (`WaveState.span`). It stands up from that line as well as lying along it, so it is as plain from behind and
 *   from before as from above; behind it streams a long torn wake with sparks in it, and under it runs its light on the ground, so its height can be read;
 * - where it cuts, is Blocked or breaks it sparks (`impacts.ts`); on a Wall or the ground it shatters in a flash, leaving a gash of embers across it as its wake dies away.
 *
 * Render only and pure functions of the state and the drawn Tick, but for the Ticks each was armed and broke on (as `effectView.ts`): a scrub, a Rollback or a replay
 * draws the same. Nothing of it flickers or shakes the view, so it is the same for a Player who asks for reduced motion.
 */
import * as THREE from 'three';
import { groundBelow, TICK_SECONDS, waveLineCount, waveOffset, type DaggerState, type FighterState, type SimState, type Vec3, waveArmTicks, type WaveBrokenEvent } from '../sim';
import { projectileTuning, type ArcTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { WAVE_COLOUR } from './effectColours';
import type { DrawnPose } from './fighterView';
import { GLOW_ORDER, LIGHT_OVER, scatter, type Mote } from './motes';

const ROSE = new THREE.Color(WAVE_COLOUR);
const TINT: readonly [number, number, number] = [1, 0.36, 0.8];

/** A wave fades out over the last this many Ticks of its range, and is brightest for the first few. */
export const FADE_TICKS = 9;
const BURST_TICKS = 10;
/** Ticks a Weapon flares as its wave is armed. */
export const LIT_TICKS = 22;
/** Ticks the wake of a broken wave takes to die away, and the gash it leaves. */
export const DIES_TICKS = 24;
export const SCAR_TICKS = 80;

/** Its columns, end to end. */
const COLUMNS = 48;
/** The sheets it is made of, each a strip `rows` deep: the crescent lying along its way, the light standing on its edge, the wake behind, the light on the ground. */
const SHEETS = [{ rows: 5 }, { rows: 4 }, { rows: 18 }, { rows: 4 }] as const;
const VERTICES = SHEETS.reduce((n, { rows }) => n + (COLUMNS + 1) * (rows + 1), 0);
/** How far back (m) the crescent is deep at its middle, how high its light stands there, and how long its wake is at most. */
const DEPTH = 0.7;
const STANDS = 0.46;
const WAKE = 10;

/** Where wave `d` is `back` Ticks before the Tick it is of: straight back along its way. */
const before = (d: DaggerState, back: number): Vec3 => ({ x: d.position.x - d.velocity.x * back * TICK_SECONDS, y: d.position.y - d.velocity.y * back * TICK_SECONDS, z: d.position.z - d.velocity.z * back * TICK_SECONDS });

/** A wave as drawn a share `alpha` from the Tick before to the one `d` is of (`was`: it then, null as it leaves): where its middle is, how long it has flown (Ticks), and how strongly it shows. */
export function waveShown(d: DaggerState, was: DaggerState | undefined, alpha: number, maxTicks: number): { readonly at: Vec3; readonly ticks: number; readonly strength: number } {
  const at = was ? { x: was.position.x + (d.position.x - was.position.x) * alpha, y: was.position.y + (d.position.y - was.position.y) * alpha, z: was.position.z + (d.position.z - was.position.z) * alpha } : d.position;
  const ticks = Math.max(0, d.ticks - (was ? 1 - alpha : 0));
  return { at, ticks, strength: Math.min(1, Math.max(0, (maxTicks - ticks) / FADE_TICKS)) };
}

/** The two ends (each a `u` of `waveOffset`) of what is left of wave `d`. */
export function waveEnds(d: Pick<DaggerState, 'wave'>, arc: ArcTuning): readonly [number, number] {
  const n = waveLineCount(arc);
  const [first, last] = d.wave?.span ?? [0, n - 1];
  return [(2 * first) / (n - 1) - 1, (2 * last) / (n - 1) - 1];
}

/** The sparks torn off a wave, hanging in its wake and drifting apart; and the burst it leaves its swing in. */
export function waveMotes(d: DaggerState, at: Vec3, ticks: number, strength: number, arc: ArcTuning): Mote[] {
  const out: Mote[] = [];
  const [from, to] = waveEnds(d, arc);
  const { x: vx, y: vy, z: vz } = d.velocity;
  const N = 130;
  const every = 0.95;
  for (let k = 0; k < N; k++) {
    // Each is torn off, falls behind for its life, and another is torn off elsewhere.
    const t = (ticks * TICK_SECONDS) / every + scatter(k, 1);
    const life = t - Math.floor(t);
    const age = life * every;
    // (Not off a wave that had not left yet.)
    if (age > ticks * TICK_SECONDS) continue;
    const n = Math.floor(t);
    const o = waveOffset(arc, d.velocity, d.wave!.swing, from + (to - from) * scatter(k, n + 2));
    const back = age * (0.78 + 0.2 * scatter(k, n + 7));
    out.push({
      at: { x: at.x + o.x - vx * back, y: at.y + o.y - vy * back + (scatter(k, n + 3) - 0.35) * 0.9 * age, z: at.z + o.z - vz * back },
      colour: TINT,
      size: (0.05 + 0.09 * scatter(k, n + 4)) * (1 - 0.6 * life),
      alpha: strength * (1 - life) ** 1.2,
    });
  }
  if (ticks < BURST_TICKS) {
    const u = ticks / BURST_TICKS;
    out.push({ at: before({ ...d, position: at }, ticks), colour: TINT, size: 1.3 + 1.6 * u, alpha: 0.55 * (1 - u) ** 2 });
  }
  return out;
}

/** What a wave leaves where it broke, `age` Ticks ago: a flash, and for one that ended there a gash of embers along where its edge struck, cooling. */
export function waveScar(e: WaveBrokenEvent, age: number, arc: ArcTuning): Mote[] {
  const out: Mote[] = [];
  const flash = age / (e.ended ? 16 : 8);
  if (flash < 1) out.push({ at: e.point, colour: TINT, size: (e.ended ? 2 : 0.7) * (1 + 1.6 * flash), alpha: 0.8 * (1 - flash) ** 2 });
  if (!e.ended) return out;
  const cool = 1 - age / SCAR_TICKS;
  const [from, to] = waveEnds(e, arc);
  const N = 44;
  for (let k = 0; k < N; k++) {
    const u = from + ((to - from) * k) / (N - 1);
    // Its ends trail in flight: they strike a moment later, level with its middle.
    const o = waveOffset(arc, e.direction, e.wave.swing, u);
    const bow = arc.bow * u * u - 0.04;
    const burns = Math.max(0, cool - 0.35 * scatter(k, 5));
    out.push({ at: { x: e.point.x + o.x + e.direction.x * bow, y: e.point.y + o.y + e.direction.y * bow, z: e.point.z + o.z + e.direction.z * bow }, colour: TINT, size: 0.1 + 0.12 * scatter(k, 6) * (1 - Math.abs(u)), alpha: Math.min(1, 1.5 * burns), core: 0.7 * burns });
  }
  return out;
}

/** The light of a wave charging (or, in its `colour`, of a hook about to reach), in a Weapon that is `path` (its points, hilt side first), at `seconds`: `charge` 0 to 1 (armed) as it gathers; `flare` 1 as it is armed, falling to 0. */
export function chargedBlade(path: readonly Vec3[], seconds: number, flare: number, charge = 1, colour: Mote['colour'] = TINT): Mote[] {
  const strength = 0.3 + 0.5 * charge + (charge >= 1 ? 0.2 : 0);
  const out: Mote[] = [];
  const point = (u: number): Vec3 => {
    const i = Math.min(path.length - 2, Math.floor(u * (path.length - 1)));
    const [a, b, t] = [path[i]!, path[i + 1]!, u * (path.length - 1) - i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  };
  // A steady sheath of light, thickest where it gathers, with pulses running out through it.
  const N = 26;
  for (let k = 0; k < N; k++) {
    const u = k / (N - 1);
    const pulse = Math.max(0, 1 - Math.abs(((u - seconds * 1.7) % 1 + 1) % 1 - 0.5) * 5);
    out.push({ at: point(u), colour, size: 0.13 + 0.09 * u + 0.1 * pulse + 0.2 * flare, alpha: strength * (0.42 + 0.35 * pulse + 0.2 * flare), core: 0.3 + 0.5 * pulse });
  }
  // Flecks shed off it.
  for (let k = 0; k < 22; k++) {
    const t = seconds * (1.3 + 0.8 * scatter(k, 1)) + scatter(k, 2);
    const n = Math.floor(t) % 89;
    const age = t - Math.floor(t);
    const p = point(0.25 + 0.75 * scatter(k, n + 3));
    const turn = scatter(k, n + 4) * 2 * Math.PI;
    out.push({ at: { x: p.x + Math.cos(turn) * age * 0.2, y: p.y + age * 0.24, z: p.z + Math.sin(turn) * age * 0.2 }, colour, size: 0.07 * (1 - 0.5 * age), alpha: strength * 0.9 * (1 - age) });
  }
  const tip = path[path.length - 1]!;
  out.push({ at: tip, colour, size: 0.42 * strength + 0.05 * Math.sin(seconds * 9) + 1.1 * flare, alpha: strength * (0.6 + 0.3 * flare) });
  return out;
}

const waveMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    ...LIGHT_OVER,
    side: THREE.DoubleSide,
    uniforms: { colour: { value: ROSE }, strength: { value: 1 }, flown: { value: 0 }, burst: { value: 0 }, wake: { value: 0 }, edge: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 place; // along it (-1 to 1), through its sheet, how far (0 to 1) this column is from an end, and which sheet
      varying vec4 vPlace;
      void main() {
        vPlace = place;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 colour;
      uniform float strength;
      uniform float flown;
      uniform float burst;
      uniform float wake; // how long (m) its wake is
      uniform float edge; // how much of the wave itself still shows
      varying vec4 vPlace;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float v = vPlace.y;
        float sheet = vPlace.w;
        float ends = smoothstep(0.0, 0.25, vPlace.z);
        float light = 0.0, white = 0.0;
        if (sheet < 0.5) {
          // Lying: white at the edge that cuts, burning down to nothing at the back, which is torn.
          float torn = v + 0.28 * (noise(vec2(vPlace.x * 9.0, flown * 1.7 + v * 2.0)) - 0.5) * v;
          light = pow(max(0.0, 1.0 - torn), 1.3);
          white = 1.0 - smoothstep(0.0, 0.3, v);
        } else if (sheet < 1.5) {
          // Standing: a bright thread, and its glow.
          float d = abs(v);
          white = 1.0 - smoothstep(0.03, 0.24, d);
          light = 0.85 * pow(1.0 - d, 2.0) + white * 0.7;
        } else if (sheet < 2.5) {
          // The wake: strands that hang where it passed, and part.
          float there = flown - v * wake;
          float strand = noise(vec2(vPlace.x * 16.0, there * 0.7)) * noise(vec2(vPlace.x * 5.0 + 7.0, there * 0.45));
          light = 3.2 * strand * pow(1.0 - v, 1.4) * ends;
        } else light = 0.42 * pow(1.0 - abs(v), 2.0) * ends;
        if (sheet < 1.5 || sheet > 2.5) light *= edge;
        light *= strength * (1.0 + 0.8 * burst);
        vec3 c = mix(colour, vec3(1.0, 0.97, 1.0), clamp(white * 0.95 + burst * 0.3, 0.0, 1.0));
        float a = min(1.0, light);
        gl_FragColor = vec4(c * a * 1.15, a * (sheet > 2.5 ? 0.25 : 0.8));
      }`,
  });

/** One wave's mesh: every sheet of it in one draw. */
class Crescent {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new THREE.BufferAttribute(new Float32Array(VERTICES * 3), 3);
  private readonly place = new THREE.BufferAttribute(new Float32Array(VERTICES * 4), 4);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.at);
    g.setAttribute('place', this.place);
    const index: number[] = [];
    let start = 0;
    for (const { rows } of SHEETS) {
      for (let c = 0; c < COLUMNS; c++) {
        for (let r = 0; r < rows; r++) {
          const a = start + c * (rows + 1) + r;
          const b = a + rows + 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      start += (COLUMNS + 1) * (rows + 1);
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, waveMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = GLOW_ORDER;
    this.mesh.visible = false;
  }

  /** Draws wave `d`, its middle at `at`; `dying` (0 to 1) once it has broken there: only its wake, running out into where it did. */
  draw(d: Pick<DaggerState, 'velocity' | 'wave'>, at: Vec3, ticks: number, strength: number, arc: ArcTuning, arena: ArenaGeometry | undefined, dying = 0): void {
    const [from, to] = waveEnds(d, arc);
    const speed = Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z) || 1;
    const [ax, ay, az] = [d.velocity.x / speed, d.velocity.y / speed, d.velocity.z / speed];
    const flown = ticks * TICK_SECONDS * speed;
    const wake = Math.min(WAKE, flown) * (1 - 0.7 * dying);
    let n = 0;
    SHEETS.forEach(({ rows }, sheet) => {
      for (let c = 0; c <= COLUMNS; c++) {
        const u = from + ((to - from) * c) / COLUMNS;
        const o = waveOffset(arc, d.velocity, d.wave!.swing, u);
        // (Thin at its own two ends; where a Wall has shorn it, cut square.)
        const full = Math.sqrt(Math.max(0, 1 - u * u));
        const x = at.x + o.x;
        const y = at.y + o.y;
        const z = at.z + o.z;
        // (Over nothing it lights nothing: that column folds up into the wave.)
        const ground = sheet === 3 ? (arena && groundBelow(arena, x, z, y)?.y) ?? null : null;
        for (let r = 0; r <= rows; r++) {
          const v = sheet === 1 || sheet === 3 ? (2 * r) / rows - 1 : r / rows;
          const back = sheet === 0 ? v * (0.05 + DEPTH * full) : sheet === 2 ? v * wake : sheet === 3 ? 0.15 + v * 0.55 : 0;
          const up = sheet === 1 ? v * (0.05 + STANDS * full) : 0;
          this.at.setXYZ(n, x - ax * back, ground !== null ? ground + 0.03 : sheet === 3 ? y : y + up - ay * back, z - az * back);
          this.place.setXYZW(n++, u, v, 1 - Math.abs(u), sheet);
        }
      }
    });
    this.at.needsUpdate = this.place.needsUpdate = true;
    const { uniforms } = this.mesh.material;
    uniforms.strength!.value = strength;
    uniforms.flown!.value = flown;
    uniforms.burst!.value = dying > 0 ? 0 : Math.max(0, 1 - ticks / BURST_TICKS);
    uniforms.wake!.value = wake;
    uniforms.edge!.value = dying > 0 ? 0 : 1;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Every wave in a scene, and every Weapon with one on; `EffectViews` drives it and draws its motes. */
export class WaveViews {
  private readonly made: Crescent[] = [];
  /** Who armed one, and on which Tick; and which broke, and when. */
  private lit: { readonly tick: number; readonly fighter: number }[] = [];
  private broken: { readonly tick: number; readonly e: WaveBrokenEvent }[] = [];

  constructor(private readonly root: THREE.Object3D) {
    // One made ready, so its shader is compiled with the scene's and not at the first swing.
    this.make(0);
  }

  onTick(duel: Pick<SimState, 'tick' | 'events'>): void {
    this.lit = this.lit.filter((l) => l.tick > duel.tick - LIT_TICKS && l.tick < duel.tick);
    this.broken = this.broken.filter((b) => b.tick > duel.tick - SCAR_TICKS && b.tick < duel.tick);
    for (const e of duel.events) {
      if (e.type === 'WaveCharge' && e.phase === 'Armed') this.lit.push({ tick: duel.tick, fighter: e.fighter });
      if (e.type === 'WaveBroken') this.broken.push({ tick: duel.tick, e });
    }
  }

  seek(): void {
    this.lit = [];
    this.broken = [];
  }

  /** Draws the waves, and gives the motes to draw this frame. `inside`: the Fighter seen through its own eyes. */
  update(prev: SimState, curr: SimState, alpha: number, poses: readonly (DrawnPose | undefined)[], tuning: TuningData, arena: ArenaGeometry | undefined): Mote[] {
    const motes: Mote[] = [];
    const tick = prev.tick + (curr.tick - prev.tick) * alpha;
    let n = 0;
    for (const d of curr.daggers) {
      const arc = d.wave && projectileTuning(tuning, d.kind).arc;
      if (!arc) continue;
      const was = prev.daggers.find((p) => p.wave && p.owner === d.owner && p.thrownAt === d.thrownAt);
      const { at, ticks, strength } = waveShown(d, was, alpha, projectileTuning(tuning, d.kind).maxTicks);
      this.make(n++).draw(d, at, ticks, strength, arc, arena);
      motes.push(...waveMotes(d, at, ticks, strength, arc));
    }
    for (const { tick: on, e } of this.broken) {
      const { arc, speed } = projectileTuning(tuning, e.kind);
      const age = tick - on;
      if (!arc || age < 0 || age >= SCAR_TICKS) continue;
      motes.push(...waveScar(e, age, arc));
      const dying = Math.max(0.01, age / DIES_TICKS);
      if (e.ended && dying < 1) this.make(n++).draw({ velocity: { x: e.direction.x * speed, y: e.direction.y * speed, z: e.direction.z * speed }, wave: e.wave }, e.point, e.ticks, 1 - dying, arc, arena, dying);
    }
    for (; n < this.made.length; n++) this.made[n]!.mesh.visible = false;
    poses.forEach((pose, i) => {
      const f = curr.fighters[i];
      if (!pose || !f || !carriesWave(f)) return;
      const on = this.lit.find((l) => l.fighter === i);
      const charge = f.action.kind === 'Attack' && f.action.wave ? f.action.wave.ticks / waveArmTicks(tuning, f.weapon, f.action.wave) : 1;
      const flare = on ? Math.min(1, Math.max(0, 1 - (tick - on.tick) / LIT_TICKS)) : 0;
      for (const { hilt, tip } of pose.offBlade ? [pose.blade, pose.offBlade] : [pose.blade]) {
        motes.push(...chargedBlade(litPath(pose, hilt, tip), tick * TICK_SECONDS, flare, Math.min(1, charge)));
      }
    });
    return motes;
  }

  dispose(): void {
    for (const c of this.made) {
      this.root.remove(c.mesh);
      c.dispose();
    }
  }

  private make(n: number): Crescent {
    const have = this.made[n];
    if (have) return have;
    const c = (this.made[n] = new Crescent());
    this.root.add(c.mesh);
    return c;
  }
}

/** What of a Weapon drawn from `hilt` to `tip` lights up: a Flail's chain and ball, else all but its grip. */
export const litPath = (pose: DrawnPose, hilt: Vec3, tip: Vec3): readonly Vec3[] =>
  pose.flail ? [...pose.flail.links, pose.flail.ball] : [{ x: hilt.x + (tip.x - hilt.x) * 0.2, y: hilt.y + (tip.y - hilt.y) * 0.2, z: hilt.z + (tip.z - hilt.z) * 0.2 }, tip];

/** Whether Fighter `f` is charging a wave. */
export const carriesWave = (f: FighterState): boolean => f.action.kind === 'Attack' && f.action.wave !== undefined && f.action.phase === 'Wind-up' && !f.death && !f.benched;

/** Whether Fighter `f` is in the Release of a swing that sent a wave: its ribbon and its steel are the wave's. */
export const sendingWave = (f: FighterState | undefined): boolean => f?.action.kind === 'Attack' && f.action.wave !== undefined && f.action.phase === 'Release';
