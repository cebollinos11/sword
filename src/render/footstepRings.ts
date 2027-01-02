/**
 * Footstep rings (a developer view, `?dev=1`, Show Footsteps; docs/plans/footsteps.md, Stage 5): each footstep the audio plays is drawn where
 * it fell as a ring on the ground that widens and fades out over `FADE` seconds, so `audio.steps` (how far steps carry, the Crowd's caps, the
 * occlusion) can be tuned with the steps in view. Coloured by pace (a scuff paler), sized and lit by its heard level, grey when it was heard
 * past a Wall or from another level. Its readout counts the Crowd's footfalls a second against `audio.steps.crowd.perSecond`, and those its
 * budget dropped. Render only: it draws what the audio's `StepGate` reported, never anything the Simulation reads.
 */
import * as THREE from 'three';
import type { HeardStep } from '../audio';

/** Seconds a ring takes to fade out. */
export const FADE = 1;
/** Rings drawn at most (the oldest go first). */
const MAX_RINGS = 256;
/** A ring's radius (m) at a heard level of 0 and of 1, and how much it widens as it fades. */
const SMALL = 0.25;
const LARGE = 1.1;
const WIDEN = 0.6;
/** Above the ground (m), against z-fighting. */
const LIFT = 0.05;

export const PACE_COLOURS = { crouch: new THREE.Color(0x40c0ff), walk: new THREE.Color(0x60ff70), run: new THREE.Color(0xff5030) } as const;
const OCCLUDED = new THREE.Color(0x9098a0);
/** How far a scuff's colour goes toward white. */
const SCUFF_PALE = 0.55;

/** One ring: a step played, and when (s, on the clock `update` is given). */
export interface Ring {
  readonly step: HeardStep;
  readonly born: number;
}

/** A ring's colour: its pace's, paler for a scuff, grey when occluded (greyer past a Wall than from another level). */
export function ringColour(step: HeardStep, out = new THREE.Color()): THREE.Color {
  out.copy(PACE_COLOURS[step.pace]);
  if (step.scuff) out.lerp(new THREE.Color(1, 1, 1), SCUFF_PALE);
  if (step.occluded) out.lerp(OCCLUDED, step.occluded === 'wall' ? 0.75 : 0.5);
  return out;
}

/** A ring's radius (m) at `age` s: bigger for a louder step, widening as it fades. */
export function ringRadius(step: HeardStep, age: number): number {
  return (SMALL + (LARGE - SMALL) * Math.sqrt(Math.min(1, step.gain))) * (1 + (WIDEN * age) / FADE);
}

/** How bright a ring is at `age` s (0 once faded): its heard level's, fading out. */
export function ringLight(step: HeardStep, age: number): number {
  if (age >= FADE) return 0;
  return (0.35 + 0.65 * Math.sqrt(Math.min(1, step.gain))) * (1 - age / FADE);
}

/** The readout's numbers: the Crowd's footfalls played and dropped by the budget in the last second (to `now`). */
export function crowdRate(heard: readonly { step: HeardStep; at: number }[], now: number): { played: number; dropped: number } {
  let played = 0;
  let dropped = 0;
  for (const h of heard) {
    if (!h.step.crowd || now - h.at > 1 || h.at > now) continue;
    if (h.step.played) played++;
    else dropped++;
  }
  return { played, dropped };
}

export class FootstepRings {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private rings: Ring[] = [];
  /** Every Crowd step heard in the last second, played or dropped, for the readout. */
  private crowd: { step: HeardStep; at: number }[] = [];
  private now = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly colour = new THREE.Color();

  constructor() {
    // A flat ring of radius 1, scaled per step; additive, so a fading ring dims to nothing.
    const geometry = new THREE.RingGeometry(0.86, 1, 32).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_RINGS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
    this.root.add(this.mesh);
    this.root.visible = false;
  }

  /** A footstep the audio heard (`SimAudio.watchSteps`): a ring if it played, and the readout's count either way. */
  add(step: HeardStep): void {
    if (step.crowd) this.crowd.push({ step, at: this.now });
    if (!step.played) return;
    this.rings.push({ step, born: this.now });
    if (this.rings.length > MAX_RINGS) this.rings.splice(0, this.rings.length - MAX_RINGS);
  }

  /** The rings still fading. */
  get live(): readonly Ring[] {
    return this.rings;
  }

  /** The Crowd's footfalls played and dropped in the last second. */
  rate(): { played: number; dropped: number } {
    return crowdRate(this.crowd, this.now);
  }

  /** Draws the rings as of `now` (s, the page's clock): the faded ones go. */
  update(now: number): void {
    this.now = now;
    this.root.visible = true;
    this.rings = this.rings.filter((r) => now - r.born < FADE);
    this.crowd = this.crowd.filter((h) => now - h.at <= 1);
    this.rings.forEach((r, k) => {
      const age = now - r.born;
      const s = ringRadius(r.step, age);
      this.matrix.makeScale(s, 1, s).setPosition(r.step.at.x, r.step.at.y + LIFT, r.step.at.z);
      this.mesh.setMatrixAt(k, this.matrix);
      this.mesh.setColorAt(k, ringColour(r.step, this.colour).multiplyScalar(ringLight(r.step, age)));
    });
    this.mesh.count = this.rings.length;
    this.mesh.visible = this.rings.length > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Nothing drawn, and nothing kept (the view is off, or the Run is over). */
  hide(): void {
    this.root.visible = false;
    this.rings = [];
    this.crowd = [];
  }
}

/** The readout's line: the Crowd's footfalls played in the last second against the budget, and those it dropped. */
export function footstepReadout(rate: { played: number; dropped: number }, perSecond: number): string {
  return `crowd steps ${rate.played}/${perSecond} a second${rate.dropped > 0 ? `, ${rate.dropped} dropped` : ''}`;
}
