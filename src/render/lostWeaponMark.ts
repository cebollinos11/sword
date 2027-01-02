import * as THREE from 'three';
import type { LostWeaponFrame } from './lostWeapon';

/** The mark's colour: a pale gold, near a Key's glow (`pickupMarks.ts`) but no Grade's. */
const MARK_COLOUR = 0xffe2a0;
/** The ring's width (m; its outer edge is how near its owner takes the Weapon up), its lift over the ground (m) and its opacity, which pulses by MARK_PULSE either way every MARK_PERIOD seconds. */
const RING_WIDTH = 0.05;
const RING_LIFT = 0.02;
const RING_OPACITY = 0.38;
const MARK_PULSE = 0.12;
const MARK_PERIOD = 1.4;
/** The soft beam over it: its height and radius (m), and how bright it is at its foot (it fades to nothing at its top). */
const BEAM_HEIGHT = 1.5;
const BEAM_RADIUS = 0.1;
const BEAM_OPACITY = 0.13;

const UP = new THREE.Vector3(0, 1, 0);

/** How bright the mark is, 0 to 1: dimmer until the Weapon has landed. */
export const markStrength = (landed: boolean): number => (landed ? 1 : 0.45);

/**
 * The mark on the local Player's own Lost Weapon (docs/plans/disarm.md), so it finds it in the middle of a fight: a soft ring on the ground as
 * wide as it takes the Weapon up from, and a faint beam, in the manner of the pickups' (`PickupMarks`). Dimmer while the Weapon still flies.
 * Nobody else's Lost Weapon is marked: only its owner may take it. Render only; made once and shown or hidden, so its shaders are compiled with
 * the scene's (`ShaderWarmUp`).
 */
export class LostWeaponMark {
  readonly root = new THREE.Group();
  private readonly ringGeometry: THREE.RingGeometry;
  private readonly beamGeometry = new THREE.CylinderGeometry(BEAM_RADIUS, BEAM_RADIUS, BEAM_HEIGHT, 12, 1, true).translate(0, BEAM_HEIGHT / 2, 0);
  private readonly ringMaterial = new THREE.MeshBasicMaterial({ color: MARK_COLOUR, transparent: true, opacity: RING_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamMaterial = new THREE.MeshBasicMaterial({ color: MARK_COLOUR, transparent: true, opacity: BEAM_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, vertexColors: true });
  private readonly ring: THREE.Mesh;
  private time = 0;

  /** `reach` (m): how near its owner takes the Weapon up (`disarm.reach`). */
  constructor(reach: number) {
    this.ringGeometry = new THREE.RingGeometry(Math.max(reach - RING_WIDTH, 0.05), reach, 40).rotateX(-Math.PI / 2);
    // Added light: a vertex's colour is how bright the beam is there, full at its foot and none at its top.
    const y = this.beamGeometry.getAttribute('position');
    const light = new Float32Array(y.count * 3).map((_, k) => 1 - y.getY(Math.floor(k / 3)) / BEAM_HEIGHT);
    this.beamGeometry.setAttribute('color', new THREE.BufferAttribute(light, 3));
    this.ring = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    const beam = new THREE.Mesh(this.beamGeometry, this.beamMaterial);
    beam.renderOrder = 3;
    this.root.add(this.ring, beam);
    this.root.visible = false;
  }

  /** Mark `lost` (undefined: nothing of the local Player's is lost), `seconds` after the last call. */
  update(lost: LostWeaponFrame | undefined, seconds: number): void {
    this.root.visible = lost !== undefined;
    if (!lost) return;
    this.time += seconds;
    this.root.position.set(lost.at.x, lost.at.y, lost.at.z);
    // Laid on the ground's slope, a little over it.
    const { normal: n } = lost;
    this.ring.quaternion.setFromUnitVectors(UP, new THREE.Vector3(n.x, n.y, n.z));
    this.ring.position.set(n.x * RING_LIFT, n.y * RING_LIFT, n.z * RING_LIFT);
    const pulse = 1 + (MARK_PULSE / RING_OPACITY) * Math.sin((this.time / MARK_PERIOD) * 2 * Math.PI);
    const strength = markStrength(lost.landed) * pulse;
    this.ringMaterial.opacity = RING_OPACITY * strength;
    this.beamMaterial.opacity = BEAM_OPACITY * strength;
  }

  /** Free what it made. */
  dispose(): void {
    this.ringGeometry.dispose();
    this.beamGeometry.dispose();
    this.ringMaterial.dispose();
    this.beamMaterial.dispose();
  }
}
