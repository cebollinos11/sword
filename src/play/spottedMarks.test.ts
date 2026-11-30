import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { CHASE, createCrowd, GUARD, type CrowdState, type SimState, type WarbandState } from '../sim';
import { spottersFor } from './spottedMarks';

const tuning = loadTuningData();
const crowd = createCrowd(tuning.battle, 3);
const squads = crowd.squads.x.length;
/** The Crowd with its Warbands in these modes, chasing these party slots (the rest of their state is not read). */
const inModes = (modes: readonly number[], chased: readonly number[] = new Array<number>(modes.length).fill(-1)): CrowdState => ({
  ...crowd,
  warbands: { mode: modes, chased } as unknown as WarbandState,
});
const all = (m: number): number[] => new Array<number>(squads).fill(m);
const members = (q: number): number[] => crowd.squad.flatMap((s, i) => (s === q && crowd.alive[i] ? [i] : []));
const fighterAt = (x: number, z: number): SimState['fighters'][number] => ({ position: { x, z }, y: 0 }) as unknown as SimState['fighters'][number];

describe('spottersFor', () => {
  it('marks one Soldier of each Warband that took up the chase: the one nearest the Fighter it chases', () => {
    const after = all(GUARD);
    after[0] = CHASE;
    after[2] = CHASE;
    const chased = all(-1);
    chased[0] = 0;
    chased[2] = 0;
    // The Fighter stands on Warband 0's last member: that Soldier spots it.
    const own = members(0);
    const target = own[own.length - 1]!;
    const fighters = [fighterAt(crowd.x[target]!, crowd.z[target]!)];
    const marked = spottersFor(inModes(all(GUARD)), inModes(after, chased), fighters);
    expect(marked).toHaveLength(2);
    expect(marked[0]).toBe(target);
    expect(crowd.squad[marked[1]!]).toBe(2);
  });

  it('nothing while it keeps chasing, or without a Crowd read before', () => {
    expect(spottersFor(inModes(all(CHASE)), inModes(all(CHASE)), [])).toEqual([]);
    expect(spottersFor(undefined, inModes(all(CHASE)), [])).toEqual([]);
    expect(spottersFor(crowd, inModes(all(CHASE)), [])).toEqual([]);
  });
});
