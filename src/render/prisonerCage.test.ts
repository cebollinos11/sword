/**
 * A Prisoner Hall's cage on screen (docs/plans/prisoner.md, Stage 4): the Floor's model leaves the cage's Block undrawn (`mapModel`'s hidden
 * Blocks), the Prisoner sits slumped against the rear bars facing the door in `KnockdownWall`'s last pose, and the door swings out into the Hall.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft } from '../map/compile';
import { KNOCKDOWN_MOTION, prisonerTroop } from '../sim';
import { cageFacing } from '../sim/delverPrisoner';
import { fighterPose } from '../sim/pose';
import { arenaTuning, delverFloor, floorArenaName, onlyPrisoner, solidId } from '../sim/delver';
import { mapModel } from './mapModel';
import { CAGE_HEIGHT, doorSwing, PrisonerCage, prisonerFighter } from './prisonerCage';

const tuning = onlyPrisoner(loadTuningData());
/** Run seed 3's Floor 5 has a Prisoner Hall (its cage against the east wall). */
const SEED = 3;
const FLOOR = 5;
const name = floorArenaName(SEED, FLOOR);
const floor = delverFloor(tuning, SEED, FLOOR);
const pr = floor.plan.markers.prisoners![0]!;
const t = arenaTuning(tuning, name);
const troop = prisonerTroop(t, SEED, FLOOR);
const inside = (x: number, z: number, pad = 0) => x > pr.cage.x0 + pad && x < pr.cage.x1 - pad && z > pr.cage.z0 + pad && z < pr.cage.z1 - pad;

describe("a Prisoner Hall's cage", () => {
  it('is not drawn as its solid Block: the Floor\'s model with the cage\'s Brush hidden lets a look from the Hall\'s centre through to the wall behind', () => {
    const hall = floor.plan.halls[pr.hall]!;
    const id = solidId(hall, hall.solids.findIndex((r) => r.x0 === pr.cage.x0 && r.z0 === pr.cage.z0 && r.x1 === pr.cage.x1 && r.z1 === pr.cage.z1));
    expect(floor.source.brushes.some((b) => b.kind === 'block' && b.id === id)).toBe(true);
    const draft = compileDraft(floor.source, floor.battle);
    // From the cage's exit, at a body's height, straight at the cage's middle: the first face met.
    const into = { x: Math.round(Math.sin(cageFacing(pr.wall))), z: Math.round(Math.cos(cageFacing(pr.wall))) };
    const from = new THREE.Vector3(pr.exit.x, pr.exit.y + 1, pr.exit.z);
    const hit = (root: THREE.Object3D) => {
      root.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(from, new THREE.Vector3(-into.x, 0, -into.z), 0, 20);
      return ray.intersectObject(root, true).find((h) => h.object instanceof THREE.Mesh)?.distance ?? Infinity;
    };
    const deep = Math.abs((pr.cage.x1 - pr.cage.x0) * into.x + (pr.cage.z1 - pr.cage.z0) * into.z);
    const front = Math.hypot(pr.exit.x - (into.x === 0 ? pr.exit.x : into.x > 0 ? pr.cage.x1 : pr.cage.x0), pr.exit.z - (into.z === 0 ? pr.exit.z : into.z > 0 ? pr.cage.z1 : pr.cage.z0));
    expect(hit(mapModel(floor.source, draft))).toBeCloseTo(front, 1);
    expect(hit(mapModel(floor.source, draft, new Set([id])))).toBeGreaterThan(front + deep - 0.05);
  });

  it('holds its Prisoner slumped against the rear bars, facing the door, Sheathed, in the Knockdown propped all the way up by a Wall', () => {
    const f = prisonerFighter(t, name, pr, troop);
    expect(f.team).toBe(0);
    expect(f.facing).toBe(cageFacing(pr.wall));
    expect(f.sheathed).toBe(true);
    expect(f.action.kind).toBe('Knockdown');
    expect(f.motion).toMatchObject({ name: KNOCKDOWN_MOTION, wall: 1 });
    expect(f.motion.tick).toBeGreaterThan(0);
    expect(inside(f.position.x, f.position.z)).toBe(true);
    // Mid-cage along the wall, its back near the wall: every joint inside the cage, the head nearer the wall than the feet, and low (sitting).
    const along = pr.wall === 'e' || pr.wall === 'w' ? f.position.z - (pr.cage.z0 + pr.cage.z1) / 2 : f.position.x - (pr.cage.x0 + pr.cage.x1) / 2;
    expect(Math.abs(along)).toBeLessThan(1e-9);
    const { joints } = fighterPose(f, t);
    const wallAt = { n: { x: 0, z: pr.cage.z1 }, s: { x: 0, z: pr.cage.z0 }, e: { x: pr.cage.x1, z: 0 }, w: { x: pr.cage.x0, z: 0 } }[pr.wall];
    const fromWall = (p: { x: number; z: number }) => (pr.wall === 'e' || pr.wall === 'w' ? Math.abs(p.x - wallAt.x) : Math.abs(p.z - wallAt.z));
    for (const [k, p] of Object.entries(joints)) expect(inside(p.x, p.z), k).toBe(true);
    expect(fromWall(joints.head)).toBeLessThan(fromWall(joints.leftAnkle));
    expect(fromWall(joints.head)).toBeGreaterThan(0.1);
    expect(joints.head.y - pr.exit.y).toBeLessThan(1.2);
  });

  it('opens its door out into the Hall, over DOOR_SECONDS, once it is Opened; the Prisoner gone', () => {
    expect(doorSwing(0, 'Shut', 1)).toBe(0);
    expect(doorSwing(0, 'Kept', 1)).toBe(0);
    expect(doorSwing(0, 'Opened', 0.3)).toBeGreaterThan(0);
    expect(doorSwing(0.9, 'Opened', 1)).toBe(1);
    const figure = { fighter: prisonerFighter(t, name, pr, troop), body: 'skeleton' as const, colour: 0xffffff, tuning: t };
    const cage = new PrisonerCage({ prisoner: pr, look: 'Shut', figure }, floor.plan.halls[pr.hall]!.top);
    const door = cage.root.children.find((o) => o instanceof THREE.Group && o.children.length > 0 && o.children.every((c) => c instanceof THREE.Mesh) && o !== cage.root)!;
    const figureRoot = cage.root.children.find((o) => o !== door && o instanceof THREE.Group && !(o.children.every((c) => c instanceof THREE.Mesh)))!;
    const spread = () => {
      // How far into the Hall (from the cage's front) the door's bars reach.
      const box = new THREE.Box3().setFromObject(door);
      return pr.wall === 'e' ? pr.cage.x0 - box.min.x : pr.wall === 'w' ? box.max.x - pr.cage.x1 : pr.wall === 'n' ? pr.cage.z0 - box.min.z : box.max.z - pr.cage.z1;
    };
    cage.root.updateMatrixWorld(true);
    expect(spread()).toBeLessThan(0.1);
    expect(figureRoot.visible).toBe(true);
    cage.setLook('Opened');
    cage.animate(5);
    cage.root.updateMatrixWorld(true);
    expect(spread()).toBeGreaterThan(0.8);
    expect(figureRoot.visible).toBe(false);
    // Bars no taller than the Hall: under its ceiling.
    const all = new THREE.Box3().setFromObject(cage.root);
    expect(all.max.y).toBeLessThanOrEqual(pr.exit.y + CAGE_HEIGHT + 0.05);
    cage.dispose();
  });
});
