/**
 * How a wave looks (docs/plans/specials.md, Stage 6; `src/sim/wave.ts`), whoever sends it with whatever Weapon:
 *
 * - switched on, the Weapon is drawn hot rose from hilt to point (`steelLight`), light running out along it to a star at its point; it flares as it comes on;
 * - the wave itself is a crescent of light, white along the edge that cuts: exactly the line the Simulation sweeps (`waveOffset`), as wide, as bowed and as
 *   tilted, less any side a Wall has shorn off (`WaveState.span`). It stands up from that line as well as lying along it, so it is as plain from behind and
 *   from before as from above; behind it streams a torn wake with sparks in it, and under it runs its light on the ground, so its height can be read;
 * - where it cuts, is Blocked or breaks it sparks (`impacts.ts`).
 *
 * Render only and pure functions of the state and the drawn Tick, but for the Tick each was switched on (as `effectView.ts`): a scrub, a Rollback or a replay
 * draws the same. Nothing of it flickers or shakes the view, so it is the same for a Player who asks for reduced motion.
 */
import * as THREE from 'three';
import { groundBelow, switchedOn, TICK_SECONDS, waveLineCount, waveOffset, type DaggerState, type FighterState, type SimState, type Vec3 } from '../sim';
import { projectileTuning, type ArcTuning, type ArenaGeometry, type TuningData } from '../tuning';
import { WAVE_COLOUR } from './effectColours';
import type { DrawnPose } from './fighterView';
import { LIGHT_OVER, scatter, type Mote } from './motes';

const ROSE = new THREE.Color(WAVE_COLOUR);
const TINT: readonly [number, number, number] = [1, 0.36, 0.8];

/** A wave fades out over the last this many Ticks of its range, and is brightest for the first few. */
export const FADE_TICKS = 9;
const BURST_TICKS = 10;
/** Ticks a Weapon flares as its wave is switched on. */
export const LIT_TICKS = 22;

/** Its columns, end to end. */
const COLUMNS = 48;
/** The sheets it is made of, each a strip `rows` deep: the crescent lying along its way, the light standing on its edge, the wake behind, the light on the ground. */
const SHEETS = [{ rows: 5 }, { rows: 4 }, { rows: 8 }, { rows: 4 }] as const;
const VERTICES = SHEETS.reduce((n, { rows }) => n + (COLUMNS + 1) * (rows + 1), 0);
/** How far back (m) the crescent is deep at its middle, how high its light stands there, and how long its wake is at most. */
const DEPTH = 0.7;
const STANDS = 0.46;
const WAKE = 2.6;

/** Where wave `d` is `back` Ticks before the Tick it is of: straight back along its way. */
const before = (d: DaggerState, back: number): Vec3 => ({ x: d.position.x - d.velocity.x * back * TICK_SECONDS, y: d.position.y, z: d.position.z - d.velocity.z * back * TICK_SECONDS });

/** A wave as drawn a share `alpha` from the Tick before to the one `d` is of (`was`: it then, null as it leaves): where its middle is, how long it has flown (Ticks), and how strongly it shows. */
export function waveShown(d: DaggerState, was: DaggerState | undefined, alpha: number, maxTicks: number): { readonly at: Vec3; readonly ticks: number; readonly strength: number } {
  const at = was ? { x: was.position.x + (d.position.x - was.position.x) * alpha, y: was.position.y + (d.position.y - was.position.y) * alpha, z: was.position.z + (d.position.z - was.position.z) * alpha } : d.position;
  const ticks = Math.max(0, d.ticks - (was ? 1 - alpha : 0));
  return { at, ticks, strength: Math.min(1, Math.max(0, (maxTicks - ticks) / FADE_TICKS)) };
}

/** The two ends (each a `u` of `waveOffset`) of what is left of wave `d`. */
export function waveEnds(d: DaggerState, arc: ArcTuning): readonly [number, number] {
  const n = waveLineCount(arc);
  const [first, last] = d.wave?.span ?? [0, n - 1];
  return [(2 * first) / (n - 1) - 1, (2 * last) / (n - 1) - 1];
}

/** The sparks torn off a wave, hanging in its wake and drifting apart; and the burst it leaves its swing in. */
export function waveMotes(d: DaggerState, at: Vec3, ticks: number, strength: number, arc: ArcTuning): Mote[] {
  const out: Mote[] = [];
  const [from, to] = waveEnds(d, arc);
  const speed = Math.hypot(d.velocity.x, d.velocity.z);
  const N = 70;
  const every = 0.42;
  for (let k = 0; k < N; k++) {
    // Each is torn off, falls behind for its life, and another is torn off elsewhere.
    const t = (ticks * TICK_SECONDS) / every + scatter(k, 1);
    const life = t - Math.floor(t);
    const age = life * every;
    // (Not off a wave that had not left yet.)
    if (age > ticks * TICK_SECONDS) continue;
    const n = Math.floor(t);
    const o = waveOffset(arc, d.velocity, d.wave!.swing, from + (to - from) * scatter(k, n + 2));
    const back = age * speed * (0.78 + 0.2 * scatter(k, n + 7));
    out.push({
      at: { x: at.x + o.x - (d.velocity.x / speed) * back, y: at.y + o.y + (scatter(k, n + 3) - 0.35) * 1.1 * age, z: at.z + o.z - (d.velocity.z / speed) * back },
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

/** The light of a wave switched on, in a Weapon that is `path` (its points, hilt side first), at `seconds`; `flare` 1 as it comes on, falling to 0. */
export function chargedBlade(path: readonly Vec3[], seconds: number, flare: number): Mote[] {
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
    out.push({ at: point(u), colour: TINT, size: 0.13 + 0.09 * u + 0.1 * pulse + 0.2 * flare, alpha: 0.42 + 0.35 * pulse + 0.2 * flare, core: 0.3 + 0.5 * pulse });
  }
  // Flecks shed off it.
  for (let k = 0; k < 22; k++) {
    const t = seconds * (1.3 + 0.8 * scatter(k, 1)) + scatter(k, 2);
    const n = Math.floor(t) % 89;
    const age = t - Math.floor(t);
    const p = point(0.25 + 0.75 * scatter(k, n + 3));
    const turn = scatter(k, n + 4) * 2 * Math.PI;
    out.push({ at: { x: p.x + Math.cos(turn) * age * 0.2, y: p.y + age * 0.24, z: p.z + Math.sin(turn) * age * 0.2 }, colour: TINT, size: 0.07 * (1 - 0.5 * age), alpha: 0.9 * (1 - age) });
  }
  const tip = path[path.length - 1]!;
  out.push({ at: tip, colour: TINT, size: 0.42 + 0.05 * Math.sin(seconds * 9) + 1.1 * flare, alpha: 0.6 + 0.3 * flare });
  return out;
}

const waveMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    ...LIGHT_OVER,
    side: THREE.DoubleSide,
    uniforms: { colour: { value: ROSE }, strength: { value: 1 }, flown: { value: 0 }, burst: { value: 0 } },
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
          // The wake: strands that stream back and part.
          float strand = noise(vec2(vPlace.x * 16.0, flown * 1.3 - v * 1.6)) * noise(vec2(vPlace.x * 5.0 + 7.0, flown * 0.8 - v));
          light = 3.2 * strand * pow(1.0 - v, 1.2) * ends;
        } else light = 0.42 * pow(1.0 - abs(v), 2.0) * ends;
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
    this.mesh.visible = false;
  }

  /** Draws wave `d`, its middle at `at`. */
  draw(d: DaggerState, at: Vec3, ticks: number, strength: number, arc: ArcTuning, arena: ArenaGeometry | undefined): void {
    const [from, to] = waveEnds(d, arc);
    const speed = Math.hypot(d.velocity.x, d.velocity.z) || 1;
    const [ax, az] = [d.velocity.x / speed, d.velocity.z / speed];
    const flown = ticks * TICK_SECONDS * speed;
    const wake = Math.min(WAKE, flown);
    const base = at.y - d.wave!.height;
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
        const ground = sheet === 3 ? ((arena && groundBelow(arena, x, z, base + 0.6)?.y) ?? base) : 0;
        for (let r = 0; r <= rows; r++) {
          const v = sheet === 1 || sheet === 3 ? (2 * r) / rows - 1 : r / rows;
          const back = sheet === 0 ? v * (0.05 + DEPTH * full) : sheet === 2 ? v * wake : sheet === 3 ? 0.15 + v * 0.55 : 0;
          const up = sheet === 1 ? v * (0.05 + STANDS * full) : 0;
          this.at.setXYZ(n, x - ax * back, sheet === 3 ? ground + 0.03 : y + up, z - az * back);
          this.place.setXYZW(n++, u, v, 1 - Math.abs(u), sheet);
        }
      }
    });
    this.at.needsUpdate = this.place.needsUpdate = true;
    const { uniforms } = this.mesh.material;
    uniforms.strength!.value = strength;
    uniforms.flown!.value = flown;
    uniforms.burst!.value = Math.max(0, 1 - ticks / BURST_TICKS);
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
  /** Who switched one on, and on which Tick. */
  private lit: { readonly tick: number; readonly fighter: number }[] = [];

  constructor(private readonly root: THREE.Object3D) {
    // One made ready, so its shader is compiled with the scene's and not at the first swing.
    this.make(0);
  }

  onTick(duel: Pick<SimState, 'tick' | 'events'>): void {
    this.lit = this.lit.filter((l) => l.tick > duel.tick - LIT_TICKS && l.tick < duel.tick);
    for (const e of duel.events) if (e.type === 'Primed' && e.wave && e.on) this.lit.push({ tick: duel.tick, fighter: e.fighter });
  }

  seek(): void {
    this.lit = [];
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
    for (; n < this.made.length; n++) this.made[n]!.mesh.visible = false;
    poses.forEach((pose, i) => {
      const f = curr.fighters[i];
      if (!pose || !f || !carriesWave(f, tuning)) return;
      const on = this.lit.find((l) => l.fighter === i);
      const flare = on ? Math.min(1, Math.max(0, 1 - (tick - on.tick) / LIT_TICKS)) : 0;
      for (const { hilt, tip } of pose.offBlade ? [pose.blade, pose.offBlade] : [pose.blade]) {
        const along = { x: hilt.x + (tip.x - hilt.x) * 0.2, y: hilt.y + (tip.y - hilt.y) * 0.2, z: hilt.z + (tip.z - hilt.z) * 0.2 };
        motes.push(...chargedBlade(pose.flail ? [...pose.flail.links, pose.flail.ball] : [along, tip], tick * TICK_SECONDS, flare));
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

/** Whether Fighter `f` has a wave on, its Weapon in hand to show it. */
export const carriesWave = (f: FighterState, tuning: TuningData): boolean => !f.sheathed && !f.death && !f.benched && switchedOn(f, tuning)?.kind === 'wave';

/** Whether Fighter `i` is still in the swing its wave left in: its ribbon is the wave's. */
export const sendingWave = (state: Pick<SimState, 'fighters' | 'daggers'>, i: number): boolean => state.fighters[i]?.action.kind === 'Attack' && state.daggers.some((d) => d.wave && d.owner === i && d.ticks < 20);
