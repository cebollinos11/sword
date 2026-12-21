import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { JOINT_NAMES, type SkeletonPose } from '../sim';
import { loadTuningData } from '../tuning';
import { FighterView } from './fighterView';
import { gradeTint } from './gradeColours';
import { STEEL_EMISSIVE } from './steel';

const tuning = loadTuningData();
const origin = { x: 0, y: 0, z: 0 };
const pose: SkeletonPose = {
  joints: Object.fromEntries(JOINT_NAMES.map((j) => [j, origin])) as SkeletonPose['joints'],
  blade: { hilt: { x: -0.5, y: 0, z: 0 }, tip: { x: 0.5, y: 0, z: 0 }, edge: { x: 0, y: 1, z: 0 } },
};
const weaponOf = (look: string) => Object.values(tuning.weapons).find((w) => w.look === look)!;

/** The emissive colours of the view's materials with `colour` (steel: 0xeef2f6, wood: 0x7a5230). */
function emissives(view: FighterView, colour: number): number[] {
  const found = new Set<number>();
  view.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m?.color?.getHex() === colour) found.add(m.emissive.getHex());
  });
  return [...found];
}
const STEEL = 0xeef2f6;
const WOOD = 0x7a5230;

describe('a Fighter view’s Grade tint', () => {
  it('tints the steel and back, leaving the wood for a sword', () => {
    const view = new FighterView(0xffffff, tuning, 'skeleton');
    view.update(pose, weaponOf('sword'));
    expect(emissives(view, STEEL)).toEqual([STEEL_EMISSIVE]);
    view.setGrade(3);
    expect(emissives(view, STEEL)).toEqual([gradeTint(STEEL_EMISSIVE, 3)]);
    expect(gradeTint(STEEL_EMISSIVE, 3)).not.toBe(STEEL_EMISSIVE);
    expect(emissives(view, WOOD)).toEqual([0]);
    view.setGrade(1);
    expect(emissives(view, STEEL)).toEqual([STEEL_EMISSIVE]);
    view.dispose();
  });

  it('tints the wood only while the staff is drawn', () => {
    const view = new FighterView(0xffffff, tuning, 'skeleton');
    view.setGrade(2);
    view.update(pose, weaponOf('staff'));
    expect(emissives(view, WOOD)).toEqual([gradeTint(0, 2)]);
    view.update(pose, weaponOf('sword'));
    expect(emissives(view, WOOD)).toEqual([0]);
    view.dispose();
  });

  it('is its own: two views do not share a tint', () => {
    const a = new FighterView(0xffffff, tuning, 'skeleton');
    const b = new FighterView(0xffffff, tuning, 'skeleton');
    a.setGrade(2);
    expect(emissives(a, STEEL)).toEqual([gradeTint(STEEL_EMISSIVE, 2)]);
    expect(emissives(b, STEEL)).toEqual([STEEL_EMISSIVE]);
    a.dispose();
    b.dispose();
  });
});
