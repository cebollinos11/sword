/** docs/plans/free-brushes.md, Stage 1b: the camera check on a generated Floor, and how it grades a clip. */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { compileDraft } from '../map/compile';
import { delverFloor } from '../sim/delver';
import { floorTargets } from '../mapEditor/navProbe';
import { cameraCheck, cameraIssues, CLIP_WARNING_DEPTH, type CameraReport } from './cameraCheck';

describe('the camera check', () => {
  it('finds no clip on seed 1, Floor 1, along every route the AI takes', () => {
    const tuning = loadTuningData();
    const f = delverFloor(tuning, 1, 1);
    const { start, targets } = floorTargets(f.plan);
    const report = cameraCheck({ ...tuning, battle: f.battle }, f.source, compileDraft(f.source, f.battle), start, targets);
    expect(report.places).toBeGreaterThan(150);
    expect(report.views).toBe(report.places * 48);
    expect(report.clips).toEqual([]);
  });

  it('warns of a clip deeper than CLIP_WARNING_DEPTH and notes a shallower one', () => {
    const clip = (depth: number) => ({ at: { x: 1, y: 2, z: 3 }, yaw: Math.PI / 2, pitch: 0, depth, what: 'ramp side', views: 4 });
    const report: CameraReport = { places: 2, views: 96, clipped: 8, byKind: new Map(), clips: [clip(0.4), clip(CLIP_WARNING_DEPTH / 2)] };
    const issues = cameraIssues(report);
    expect(issues.map((i) => i.severity)).toEqual(['warning', 'note']);
    expect(issues[0]!.message).toBe('Camera clips: ramp side, 0.40 m past the face (4 of 48 views here; worst at yaw 90°, pitch 0)');
    expect(issues[0]!.at).toEqual({ x: 1, z: 3 });
  });
});
