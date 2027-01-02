/**
 * Swing trails: a fading ribbon behind each Fighter's blade while its Blade Sweep is live (Release), so a swing's arc
 * stays readable in play. Render-only, like impacts: it samples the drawn poses each frame and never touches the
 * Simulation; which Ticks trail is pure, so it is tested headlessly.
 */
import * as THREE from 'three';
import type { BladeTransform, SimState, Vec3 } from '../sim';
import { GLOW_ORDER } from './motes';

/** How long a sample stays on screen, seconds (of effect time, so slow-motion stretches it). */
const LIFE = 0.16;
/** Where along the blade, hilt (0) to tip (1), the ribbon's inner edge runs: the hand and grip leave no trail. */
const INNER = 0.35;
/** Opacity of the newest sample at the tip; the inner edge is fainter. */
const TIP_ALPHA = 0.7;
const INNER_ALPHA = 0.15;
const COLOUR = new THREE.Color(0xf4f8ff);

/**
 * Fighter `i`'s blade trails between Tick `prev` and `curr`: it is Attacking and in Release at `curr`, or was at `prev`
 * (so the last stretch of the Release, up to its end pose, still trails). The follow-through in Recovery cannot hit and leaves none.
 * A Spin-up (the Flail's whirl, which has a `charge`) trails through its Wind-up too: the ball is already sweeping round.
 */
export function trailing(prev: Pick<SimState, 'fighters'>, curr: Pick<SimState, 'fighters'>, i: number): boolean {
  const now = curr.fighters[i]?.action;
  if (now?.kind !== 'Attack') return false;
  if (now.phase === 'Wind-up' && now.charge !== undefined) return true;
  const before = prev.fighters[i]?.action;
  return now.phase === 'Release' || (before?.kind === 'Attack' && before.phase === 'Release');
}

interface Sample {
  readonly at: number;
  /** Samples of one stroke join up; a new stroke starts apart. */
  readonly stroke: number;
  readonly inner: THREE.Vector3;
  readonly tip: THREE.Vector3;
}

/** How a Ribbon looks: how long a sample lasts (s of effect time) and the newest sample's opacity at each edge. */
export interface RibbonStyle {
  readonly life: number;
  readonly tipAlpha: number;
  readonly innerAlpha: number;
  readonly colour: THREE.Color;
}

/** A blade's ribbon as a swing leaves it (an effect's has its own: `effectTrail`). */
export const SWING_STYLE: RibbonStyle = { life: LIFE, tipAlpha: TIP_ALPHA, innerAlpha: INNER_ALPHA, colour: COLOUR };

/** The vertex-coloured, see-through material every Ribbon is drawn with. */
export const ribbonMaterial = (): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });

/**
 * A fading ribbon swept by a moving edge (inner point to tip): each `update` while live adds the edge where it is now, and
 * samples older than the style's life drop off. Used for swing trails and for flying Throwing Knives.
 */
export class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private samples: Sample[] = [];
  private stroke = 0;
  private wasLive = false;
  /** How many samples its buffers hold. */
  private room = 0;
  private at: THREE.BufferAttribute | null = null;
  private tint: THREE.BufferAttribute | null = null;
  private index: THREE.BufferAttribute | null = null;

  constructor(
    material: THREE.MeshBasicMaterial,
    private style: RibbonStyle = SWING_STYLE,
  ) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = GLOW_ORDER;
  }

  /** Whether nothing is left to draw. */
  get empty(): boolean {
    return this.samples.length === 0;
  }

  /** `edge` is where the edge is now, or null when it leaves no trail (the old samples still fade); `style`: how the whole ribbon looks from now on. */
  update(edge: { inner: Vec3; tip: Vec3 } | null, clock: number, style = this.style): void {
    this.style = style;
    const live = edge !== null;
    if (live && !this.wasLive) this.stroke++;
    this.wasLive = live;
    const last = this.samples[this.samples.length - 1];
    if (edge && !(last && last.stroke === this.stroke && last.at === clock)) {
      const { inner, tip } = edge;
      this.samples.push({ at: clock, stroke: this.stroke, inner: new THREE.Vector3(inner.x, inner.y, inner.z), tip: new THREE.Vector3(tip.x, tip.y, tip.z) });
    }
    if (this.samples.length === 0 && !this.mesh.visible) return;
    this.samples = this.samples.filter((s) => clock - s.at < this.style.life);
    this.rebuild(clock);
  }

  clear(): void {
    this.samples = [];
    this.wasLive = false;
    this.rebuild(0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }

  private rebuild(clock: number): void {
    const { life, tipAlpha, innerAlpha, colour } = this.style;
    const n = this.samples.length;
    if (n > this.room) this.grow(n);
    let indices = 0;
    this.samples.forEach((s, k) => {
      const fade = 1 - (clock - s.at) / life;
      this.at!.setXYZ(k * 2, s.inner.x, s.inner.y, s.inner.z).setXYZ(k * 2 + 1, s.tip.x, s.tip.y, s.tip.z);
      this.tint!.setXYZW(k * 2, colour.r, colour.g, colour.b, innerAlpha * fade).setXYZW(k * 2 + 1, colour.r, colour.g, colour.b, tipAlpha * fade * fade);
      if (k > 0 && this.samples[k - 1]!.stroke === s.stroke) {
        const a = (k - 1) * 2;
        for (const v of [a, a + 1, a + 2, a + 1, a + 3, a + 2]) this.index!.setX(indices++, v);
      }
    });
    this.mesh.geometry.setDrawRange(0, indices);
    this.mesh.visible = indices > 0;
    if (indices > 0) this.at!.needsUpdate = this.tint!.needsUpdate = this.index!.needsUpdate = true;
  }

  /** Buffers for `n` samples and then some, kept from frame to frame: made anew each frame they would have the graphics card make as many. */
  private grow(n: number): void {
    this.room = Math.max(32, n * 2);
    this.at = new THREE.BufferAttribute(new Float32Array(this.room * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(this.room * 8), 4).setUsage(THREE.DynamicDrawUsage);
    this.index = new THREE.BufferAttribute(new Uint16Array(this.room * 6), 1).setUsage(THREE.DynamicDrawUsage);
    this.mesh.geometry.dispose();
    this.mesh.geometry.setAttribute('position', this.at);
    this.mesh.geometry.setAttribute('color', this.tint);
    this.mesh.geometry.setIndex(this.index);
  }
}

/** Every Fighter's swing trail in a scene. Call `update` before each draw with the drawn blades and the effect time that passed. */
export class SwingTrails {
  private readonly root = new THREE.Group();
  private readonly trails: Ribbon[] = [];
  private readonly material = ribbonMaterial();
  /** Effect time, seconds. */
  private clock = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  /** One blade per Fighter; a Fighter not drawn (undefined) leaves no trail. `styleOf`: how Fighter `i`'s looks (default: as any swing's). */
  update(prev: SimState, curr: SimState, blades: readonly (BladeTransform | undefined)[], seconds: number, styleOf: (i: number) => RibbonStyle = () => SWING_STYLE): void {
    this.clock += Math.min(0.1, Math.max(0, seconds));
    blades.forEach((blade, i) => {
      let trail = this.trails[i];
      if (!blade) {
        trail?.clear();
        return;
      }
      if (!trail) {
        trail = new Ribbon(this.material);
        this.trails[i] = trail;
        this.root.add(trail.mesh);
      }
      const { hilt, tip } = blade;
      const inner = { x: hilt.x + (tip.x - hilt.x) * INNER, y: hilt.y + (tip.y - hilt.y) * INNER, z: hilt.z + (tip.z - hilt.z) * INNER };
      trail.update(trailing(prev, curr, i) ? { inner, tip } : null, this.clock, styleOf(i));
    });
    // A smaller Match than the last one: the missing Fighters leave no trail. (A Fighter never drawn has none: a Battle's Pool leaves gaps.)
    for (let i = blades.length; i < this.trails.length; i++) this.trails[i]?.clear();
  }
}
