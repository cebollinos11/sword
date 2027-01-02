/**
 * Heal and revive effects: a Fighter healed (a fire's Rest, a Health Potion, a beaten Boss) is ringed by soft green motes rising off its body over a
 * ring on the floor; a Fighter brought back (`Revived`: a fire, a Boss, a Resurrection Stone) rises in a golden pillar of light with a wider ring, a
 * flash and more motes; one turned into a Form (docs/plans/forms.md) bursts in violet. Like the audio, render-only: they listen to the Match's events and never touch the Simulation (ADR 0001); which burst each
 * event makes is pure, so it is tested headlessly.
 */
import * as THREE from 'three';
import type { FighterState, MatchEvent, Vec3 } from '../sim';

export type RestoreKind = 'heal' | 'revive' | 'form';

/** One burst to draw: its kind, where (the Fighter's feet) and when it was born (s on the effect's own clock). */
export interface RestoreBurst {
  readonly kind: RestoreKind;
  readonly at: Vec3;
}

/** The bursts one Match Tick's events call for, in event order: `Rested` and a Health Potion's `ItemUsed` heal, a `transform` Consumable's turns into a Form, `Revived` revives. */
export function restoreBursts(events: readonly MatchEvent[], fighters: readonly Pick<FighterState, 'position' | 'y'>[]): RestoreBurst[] {
  const out: RestoreBurst[] = [];
  for (const e of events) {
    let kind: RestoreKind;
    if (e.type === 'Rested' || (e.type === 'ItemUsed' && e.effect === 'heal')) kind = 'heal';
    else if (e.type === 'ItemUsed' && e.effect === 'transform') kind = 'form';
    else if (e.type === 'Revived') kind = 'revive';
    else continue;
    const f = fighters[e.fighter];
    if (f) out.push({ kind, at: { x: f.position.x, y: f.y, z: f.position.z } });
  }
  return out;
}

/** How each kind looks: its colour, its motes, how long it lasts (s), and its floor ring's final radius (m). */
export const LOOKS = {
  heal: { colour: 0x6dff9a, motes: 16, life: 1.2, ring: 1.0, rise: 1.7 },
  form: { colour: 0xb45cff, motes: 32, life: 1.1, ring: 3, rise: 3.4 },
  revive: { colour: 0xffd870, motes: 32, life: 1.8, ring: 1.7, rise: 2.6 },
} as const satisfies Record<RestoreKind, { colour: number; motes: number; life: number; ring: number; rise: number }>;

/** How much further out than a heal's each kind's motes rise: a Form's clear of a giant's body. */
const SPREAD: Record<RestoreKind, number> = { heal: 1, form: 3, revive: 1.5 };

/** The revive's pillar: radius and height (m), and how long it takes to fade (s) from its brightest. */
const PILLAR_RADIUS = 0.55;
const PILLAR_HEIGHT = 3.2;
const PILLAR_LIFE = 1.4;
/** Above the floor (m), against z-fighting. */
const LIFT = 0.04;
/** Bursts drawn at most (the oldest go first), and motes in all. */
const MAX_BURSTS = 12;
const MAX_MOTES = MAX_BURSTS * 32;

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** A mote's fixed look from its burst and its index (so the same burst looks the same, with nothing random): 0..1 each. */
export function moteSeed(n: number): { angle: number; radius: number; delay: number; speed: number } {
  const h = (k: number): number => {
    const x = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return { angle: h(1) * Math.PI * 2, radius: 0.15 + 0.4 * h(2), delay: 0.35 * h(3), speed: 0.7 + 0.5 * h(4) };
}

/** A burst's floor ring at `age` s: its radius (m) and how bright it is (0 once faded). */
export function ringAt(kind: RestoreKind, age: number): { radius: number; light: number } {
  const look = LOOKS[kind];
  const t = clamp01(age / (look.life * 0.55));
  return { radius: 0.3 + (look.ring - 0.3) * (1 - (1 - t) * (1 - t)), light: 1 - t };
}

/** A revive's pillar of light at `age` s: its brightness (0 before and once faded), flaring at once and fading out. */
export function pillarLight(age: number): number {
  return age < 0 || age >= PILLAR_LIFE ? 0 : (1 - age / PILLAR_LIFE) ** 1.5;
}

/** A burst waiting its turn to fade out, with the clock it was born at. */
interface Live extends RestoreBurst {
  readonly born: number;
  readonly id: number;
}

function softDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class RestoreEffects {
  readonly root = new THREE.Group();
  private readonly rings: THREE.InstancedMesh;
  private readonly pillars: THREE.InstancedMesh;
  private readonly motes: THREE.Points;
  private readonly position: THREE.BufferAttribute;
  private readonly colour: THREE.BufferAttribute;
  private live: Live[] = [];
  private now = 0;
  private nextId = 0;
  private lastTick = -1;
  private readonly matrix = new THREE.Matrix4();
  private readonly tint = new THREE.Color();

  constructor() {
    const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true } as const;
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial(additive), MAX_BURSTS);
    this.pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(PILLAR_RADIUS, PILLAR_RADIUS * 0.8, PILLAR_HEIGHT, 24, 1, true).translate(0, PILLAR_HEIGHT / 2, 0), new THREE.MeshBasicMaterial({ ...additive, opacity: 0.55 }), MAX_BURSTS);
    for (const m of [this.rings, this.pillars]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.renderOrder = 4;
      m.count = 0;
      this.root.add(m);
    }
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colour = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.colour);
    this.motes = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.16, sizeAttenuation: true, vertexColors: true, map: softDot(), ...additive }));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 5;
    this.root.add(this.motes);
  }

  /**
   * A new Match Tick's events. A Tick already shown (a Rollback re-simulating it, a Tick presented twice) makes nothing again; `seek` forgets
   * the Ticks when the loop jumps.
   */
  onTick(tick: number, events: readonly MatchEvent[], fighters: readonly Pick<FighterState, 'position' | 'y'>[]): void {
    if (tick <= this.lastTick) return;
    this.lastTick = tick;
    for (const b of restoreBursts(events, fighters)) {
      this.live.push({ ...b, born: this.now, id: this.nextId++ });
    }
    if (this.live.length > MAX_BURSTS) this.live.splice(0, this.live.length - MAX_BURSTS);
  }

  /** The loop jumped to `tick`: the bursts going are dropped, and the Ticks after it are new again. */
  seek(tick: number): void {
    this.lastTick = tick;
    this.live = [];
  }

  /** The bursts still going. */
  get going(): readonly RestoreBurst[] {
    return this.live;
  }

  /** Advances the clock by `seconds` and draws every burst as of it: the ones that ran their life go. */
  update(seconds: number): void {
    this.now += seconds;
    this.live = this.live.filter((b) => this.now - b.born < Math.max(LOOKS[b.kind].life, b.kind === 'revive' ? PILLAR_LIFE : 0));
    let n = 0;
    let pillars = 0;
    this.live.forEach((b, k) => {
      const age = this.now - b.born;
      const look = LOOKS[b.kind];
      const ring = ringAt(b.kind, age);
      this.matrix.makeScale(ring.radius, 1, ring.radius).setPosition(b.at.x, b.at.y + LIFT, b.at.z);
      this.rings.setMatrixAt(k, this.matrix);
      this.rings.setColorAt(k, this.tint.setHex(look.colour).multiplyScalar(ring.light));
      if (b.kind === 'revive') {
        const light = pillarLight(age);
        this.matrix.makeScale(1, 0.6 + 0.4 * clamp01(age / 0.25), 1).setPosition(b.at.x, b.at.y, b.at.z);
        this.pillars.setMatrixAt(pillars, this.matrix);
        this.pillars.setColorAt(pillars, this.tint.setHex(look.colour).multiplyScalar(light));
        pillars++;
      }
      for (let m = 0; m < look.motes; m++) {
        const seed = moteSeed(b.id * 37 + m);
        const t = clamp01((age - seed.delay) / (look.life - 0.35));
        // A mote that has not started or has faded sits at the burst's centre in black: additive, so it shows nothing.
        const live = age >= seed.delay && t < 1;
        const spin = seed.angle + t * 2.2;
        const radius = seed.radius * SPREAD[b.kind] * (1 - 0.4 * t);
        this.position.setXYZ(n, b.at.x + Math.cos(spin) * radius, b.at.y + 0.1 + t * look.rise * seed.speed, b.at.z + Math.sin(spin) * radius);
        const glow = live ? Math.sin(Math.PI * t) ** 0.7 : 0;
        this.tint.setHex(look.colour).lerp(new THREE.Color(1, 1, 1), 0.35 * (1 - t)).multiplyScalar(glow);
        this.colour.setXYZ(n, this.tint.r, this.tint.g, this.tint.b);
        n++;
      }
    });
    // With no burst going (nearly always) there is nothing to draw.
    this.root.visible = this.live.length > 0;
    if (!this.root.visible) return;
    this.rings.count = this.live.length;
    this.pillars.count = pillars;
    this.rings.instanceMatrix.needsUpdate = this.pillars.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (this.pillars.instanceColor) this.pillars.instanceColor.needsUpdate = true;
    this.motes.geometry.setDrawRange(0, n);
    this.position.needsUpdate = this.colour.needsUpdate = true;
  }
}
