/**
 * Footsteps heard past Walls and from other levels (docs/plans/footsteps.md, Stage 3), on a real Delver Floor: its map is what the Warbands see
 * by, and what the audio hears past.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { battleMapOf, createMatch, MAX_TEAM_SIZE, PATROL, soldierHeight, TICK_SECONDS, type CrowdState, type MatchState, type WarbandState } from '../sim';
import { FLOOR_DIFFICULTY, lineupMatch, type Lineup } from '../controllers';
import { arenaTuning } from '../sim/delver';
import type { FootstepCue, SoundCue } from './cues';
import { footstepHearing, stepOcclusion } from './footsteps';
import { SimAudio } from './listener';
import { CHEST, type Ears } from './spatial';

const tuning = loadTuningData();
const steps = tuning.audio.steps;
const lineup: Lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } }) as const)];
const match = createMatch(tuning, lineupMatch(tuning, lineup, ['Halberd'], { bestOf: 1, arena: 'gen:greybox:4242', seed: 3, format: 'Gauntlet' }));
const arena = match.duel.arena;
const battle = arenaTuning(tuning, arena).battle;
const map = battleMapOf(battle, arena);
const levelHeight = battle.levels.height;
const crowd = match.duel.crowd!;
/** The height of Soldier `i`'s feet where it stands, on its own Walk Surface. */
const soldierY = (i: number): number => soldierHeight(map.field, crowd.surface[i]!, crowd.x[i]!, crowd.z[i]!);
/** Each Warband's anchor at the Floor's start (a guard's post, a patrol's first point), with its first Soldier (on whose level it stands). */
const posts = crowd.squads.x.map((x, q) => ({ x, z: crowd.squads.z[q]!, i: crowd.squad.findIndex((s) => s === q) })).filter((p) => p.i >= 0);
/** Ears whose feet stand at (x, y, z). */
const earsAt = (x: number, y: number, z: number): Ears => ({ position: { x, y: y + CHEST, z }, right: { x: 1, z: 0 }, fighter: 0, team: 0 });

const step = (over: Partial<FootstepCue> = {}): FootstepCue => ({ sound: 'Footstep', fighter: 1, team: 1, foot: 'left', pace: 'walk', stride: 0.6, at: { x: 0, y: 0, z: 5 }, ...over });

describe('Footsteps past a Wall or from another level: how they sound', () => {
  const open = footstepHearing(step(), earsAt(0, 0, 0), steps);

  it('past a Wall: quieter by its share, and muffled however near', () => {
    const walled = footstepHearing(step({ occluded: 'wall' }), earsAt(0, 0, 0), steps);
    expect(walled.gain).toBeCloseTo(open.gain * steps.occluded.gain, 9);
    expect(walled.cutoff).not.toBeNull();
    expect(walled.cutoff!).toBeLessThanOrEqual(steps.occluded.muffle);
    expect(walled.pan).toBe(open.pan);
    expect(walled.wet).toBe(open.wet);
  });

  it('from another level: as past a Wall, and roomier', () => {
    const below = footstepHearing(step({ occluded: 'level' }), earsAt(0, 0, 0), steps);
    expect(below.gain).toBeCloseTo(open.gain * steps.occluded.gain, 9);
    expect(below.wet).toBeCloseTo(open.wet + steps.occluded.wet, 9);
  });

  it('past a Wall, a step far enough off to be muffled more by distance keeps that muffle: the duller of the two', () => {
    const light = { ...steps, occluded: { ...steps.occluded, muffle: 3000 } };
    const far = { x: 0, y: 0, z: steps.far * 0.9 };
    const plain = footstepHearing(step({ at: far }), earsAt(0, 0, 0), light);
    const walled = footstepHearing(step({ at: far, occluded: 'wall' }), earsAt(0, 0, 0), light);
    expect(plain.cutoff!).toBeLessThan(3000);
    expect(walled.cutoff).toBe(plain.cutoff);
    expect(footstepHearing(step({ occluded: 'wall' }), earsAt(0, 0, 0), light).cutoff).toBe(3000);
  });
});

describe('Footsteps past a Wall or from another level: on a Delver Floor', () => {
  it('the Floor has Walls between its Halls and is a map of several levels', () => {
    expect(map.fields.levels).toBeDefined();
    expect(posts.length).toBeGreaterThan(1);
  });

  it('a step a metre off in the same Hall is in the open', () => {
    for (const p of posts) {
      const y = soldierY(p.i);
      expect(stepOcclusion(map, earsAt(p.x, y, p.z), { x: p.x + 1, y, z: p.z }, false, levelHeight), `post at ${p.x}, ${p.z}`).toBeNull();
    }
  });

  it('from one Hall to another, some Warbands are heard past a Wall, and never one in the open between the same two points flat and not', () => {
    let walled = 0;
    for (const a of posts) {
      for (const b of posts) {
        if (a === b) continue;
        const ya = soldierY(a.i);
        const yb = soldierY(b.i);
        const seen = stepOcclusion(map, earsAt(a.x, ya, a.z), { x: b.x, y: yb, z: b.z }, false, levelHeight);
        if (seen === 'wall') walled++;
        // Flat (its height not known), only the ground plan's Walls count: never more walled than with heights.
        if (seen === null) expect(stepOcclusion(map, earsAt(a.x, ya, a.z), { x: b.x, y: 0, z: b.z }, true, levelHeight)).toBeNull();
      }
    }
    expect(walled).toBeGreaterThan(0);
  });

  it('a step straight above or below the ears, a level apart, is from another level', () => {
    const p = posts[0]!;
    const y = soldierY(p.i);
    expect(stepOcclusion(map, earsAt(p.x, y, p.z), { x: p.x, y: y + levelHeight, z: p.z }, false, levelHeight)).toBe('level');
    expect(stepOcclusion(map, earsAt(p.x, y + levelHeight, p.z), { x: p.x, y, z: p.z }, false, levelHeight)).toBe('level');
    expect(stepOcclusion(map, earsAt(p.x, y, p.z), { x: p.x, y: y + levelHeight * 0.5, z: p.z }, false, levelHeight)).toBeNull();
  });
});

describe('Footsteps past a Wall or from another level: through SimAudio', () => {
  /** The Floor's Crowd with Warband `q` all walking along +x and the rest standing, `ticks` Ticks on, its Warbands patrolling. */
  const walking = (q: number, ticks: number): CrowdState => {
    const moving = (i: number) => crowd.squad[i] === q && crowd.alive[i] === 1 && crowd.slot[i]! < 0;
    const vx = crowd.vx.map((_, i) => (moving(i) ? 2.5 : 0));
    return {
      ...crowd,
      vx,
      vz: crowd.vz.map(() => 0),
      x: crowd.x.map((x, i) => x + vx[i]! * TICK_SECONDS * ticks),
      warbands: { ...crowd.warbands!, mode: crowd.warbands!.mode.map(() => PATROL) } as WarbandState,
    };
  };
  const heard = (ears: Ears): FootstepCue[] => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) }, tuning);
    audio.setEars(ears);
    const q = crowd.squad[posts[0]!.i]!;
    for (let t = 1; t <= 90; t++) audio.onMatchTick({ ...match, tick: match.tick + t, events: [], duel: { ...match.duel, events: [], crowd: walking(q, t) } } as MatchState, tuning);
    return played.filter((p): p is FootstepCue => p.sound === 'Footstep' && p.soldier !== undefined);
  };

  it("a Warband's steps are placed on their Soldiers' level: in the open beside it, from another level a floor above it", () => {
    const p = posts[0]!;
    const y = soldierY(p.i);
    const beside = heard(earsAt(p.x, y, p.z - 1));
    expect(beside.length).toBeGreaterThan(0);
    for (const c of beside) {
      expect(c.flat).toBeUndefined();
      expect(c.at!.y).toBeCloseTo(y, 1);
      expect(c.occluded).toBeUndefined();
    }
    const above = heard(earsAt(p.x, y + levelHeight * 1.5, p.z - 1));
    expect(above.length).toBeGreaterThan(0);
    for (const c of above) expect(c.occluded).toBe('level');
  });
});
