/**
 * View cones (a developer view, `?dev=1`; docs/plans/delver.md, "Stealth"): on a Delver Floor, a fan on the ground for each Warband Soldier
 * near the local Fighter showing where it can spot the party. An unaware Warband's Soldier gets its view cone (`delver.sightCone` round its
 * heading, out to `delver.sight`) in yellow and its all-round `delver.sense` disc; each ray of the fan stops where the
 * Soldier would lose sight of the local Fighter there on its level (`seesBody`: its Size and its crouch count), so the fan is what it actually sees. A Soldier of an aware Warband (chasing, returning or broken) looks all round: only a red `sense` disc marks
 * it. Render only: it reads the Simulation's state and never touches it.
 */
import * as THREE from 'three';
import { floorDoors, floorOf, shutDoors } from '../sim/delver';
import { battleMapOf, seesBody, soldierHeight, warbandUnaware, type SimState } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { TuningData } from '../tuning';

/** Only Soldiers within this (m, flat) of the centre (the local Fighter) are drawn, the nearest MAX_SOLDIERS at most. */
const RANGE = 40;
const MAX_SOLDIERS = 48;
/** Rays across a view cone, and round a `sense` disc. */
const CONE_RAYS = 24;
const DISC_RAYS = 16;
/** Halvings that find where a ray meets a Wall. */
const CLIP_STEPS = 6;
/** How high over the ground (m) the fans lie, against z-fighting. */
const LIFT = 0.06;
const CONE_COLOUR = new THREE.Color(0xffd24a);
const SENSE_COLOUR = new THREE.Color(0xffa040);
const AWARE_COLOUR = new THREE.Color(0xe03020);
const OPACITY = 0.28;

/** Triangles per Soldier at most: its cone and its disc. */
const TRIS = CONE_RAYS + DISC_RAYS;

export class ViewCones {
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly positions = new Float32Array(MAX_SOLDIERS * TRIS * 9);
  private readonly colours = new Float32Array(MAX_SOLDIERS * TRIS * 9);
  private tris = 0;
  private drawn: { tick: number; duel: SimState } | null = null;

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colours, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: OPACITY, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.root.add(mesh);
    this.root.visible = false;
  }

  /** Nothing drawn (outside a Delver Run, or with the view off). */
  hide(): void {
    this.root.visible = false;
    this.drawn = null;
  }

  /**
   * Draws the cones of `duel`'s Warband Soldiers round (cx, cz), the local Fighter, `tall` (a multiple of the standard body) and crouched `crouch` (0 to 1). The fans are rebuilt once per Tick (a frame of the same
   * Tick keeps them). A state with no Warbands draws nothing.
   */
  update(duel: SimState, tuning: TuningData, cx: number, cz: number, tall = 1, crouch = 0): void {
    const crowd = duel.crowd;
    if (!crowd?.warbands) return this.hide();
    this.root.visible = true;
    if (this.drawn && this.drawn.tick === duel.tick && this.drawn.duel === duel) return;
    this.drawn = { tick: duel.tick, duel };
    const t = arenaTuning(tuning, duel.arena);
    const rules = t.delver;
    const map = battleMapOf(t.battle, duel.arena);

    // The living Soldiers near the centre: where each stands and faces (a promoted one as its Fighter), nearest first.
    const near: { x: number; z: number; y: number; tall: number; low: number; facing: number; unaware: boolean; d: number }[] = [];
    for (let i = 0; i < crowd.x.length; i++) {
      const q = crowd.squad[i]!;
      if (!crowd.alive[i] || q < 0) continue;
      const slot = crowd.slot[i]!;
      const f = slot >= 0 ? duel.fighters[slot] : undefined;
      if (slot >= 0 && (!f || f.death)) continue;
      const x = f ? f.position.x : crowd.x[i]!;
      const z = f ? f.position.z : crowd.z[i]!;
      const d = Math.hypot(x - cx, z - cz);
      if (d > RANGE) continue;
      const y = f ? f.y : soldierHeight(map.field, crowd.surface[i]!, x, z);
      near.push({ x, z, y, tall: f ? (f.size?.height ?? 1) : (crowd.sizeHeight[i] ?? 1), low: f ? f.crouch * t.fighter.crouchDepth : 0, facing: f ? f.facing : crowd.heading[i]!, unaware: warbandUnaware(crowd, t.battle, q), d });
    }
    near.sort((a, b) => a.d - b.d);
    near.length = Math.min(near.length, MAX_SOLDIERS);

    const shut = shutDoors(floorDoors(floorOf(tuning, duel.arena)!.plan, rules.doors), duel.delver?.doors);
    const low = crouch * t.fighter.crouchDepth;
    const sees = (s: (typeof near)[number], x: number, z: number) => seesBody(map.field.arena, shut, s, { x, y: s.y, z, tall, low });

    this.tris = 0;
    /** How far (m, at most `reach`) a ray from Soldier `s` at yaw `a` goes before it sees the local Fighter no more. */
    const ray = (s: (typeof near)[number], a: number, reach: number): number => {
      const sx = Math.sin(a);
      const sz = Math.cos(a);
      if (sees(s, s.x + sx * reach, s.z + sz * reach)) return reach;
      let lo = 0;
      let hi = reach;
      for (let k = 0; k < CLIP_STEPS; k++) {
        const mid = (lo + hi) / 2;
        if (sees(s, s.x + sx * mid, s.z + sz * mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    /** A fan from (x, z) over yaws a0 to a1 in `rays` triangles, out to `reach` (clipped at Walls), in `colour`. */
    const fan = (s: (typeof near)[number], a0: number, a1: number, rays: number, reach: number, colour: THREE.Color): void => {
      const h = s.y + LIFT;
      let pa = a0;
      let pr = ray(s, pa, reach);
      for (let k = 1; k <= rays; k++) {
        const a = a0 + ((a1 - a0) * k) / rays;
        const r = ray(s, a, reach);
        const o = this.tris * 9;
        this.positions.set([s.x, h, s.z, s.x + Math.sin(pa) * pr, h, s.z + Math.cos(pa) * pr, s.x + Math.sin(a) * r, h, s.z + Math.cos(a) * r], o);
        for (let v = 0; v < 3; v++) this.colours.set([colour.r, colour.g, colour.b], o + v * 3);
        this.tris++;
        [pa, pr] = [a, r];
      }
    };
    const half = ((rules.sightCone / 2) * Math.PI) / 180;
    for (const s of near) {
      if (s.unaware) {
        fan(s, s.facing - half, s.facing + half, CONE_RAYS, rules.sight, CONE_COLOUR);
        // The rest of the way round, out to `sense`.
        if (rules.sense > 0 && half < Math.PI) fan(s, s.facing + half, s.facing - half + 2 * Math.PI, DISC_RAYS, rules.sense, SENSE_COLOUR);
      } else if (rules.sense > 0) fan(s, 0, 2 * Math.PI, DISC_RAYS, rules.sense, AWARE_COLOUR);
    }
    this.geometry.setDrawRange(0, this.tris * 3);
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
