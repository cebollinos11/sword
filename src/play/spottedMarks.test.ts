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

  it('marks the most skilled Soldier, nearest the Fighter among those, and always the Boss while it lives', () => {
    const after = all(GUARD);
    after[0] = CHASE;
    const chased = all(-1);
    chased[0] = 0;
    const own = members(0);
    const [first, second, last] = [own[0]!, own[1]!, own[own.length - 1]!];
    // The Fighter stands on the last member; the first two are Experts (Troop 1), the rest Beginners (Troop 0).
    const troops = [{ difficulty: 'Beginner' }, { difficulty: 'Expert' }, { difficulty: 'Expert', boss: true as const }];
    const troop = crowd.troop.map((_, i) => (i === first || i === second ? 1 : 0));
    const fighters = [fighterAt(crowd.x[last]!, crowd.z[last]!)];
    const near = (a: number, b: number) => ((crowd.x[a]! - crowd.x[last]!) ** 2 + (crowd.z[a]! - crowd.z[last]!) ** 2 <= (crowd.x[b]! - crowd.x[last]!) ** 2 + (crowd.z[b]! - crowd.z[last]!) ** 2 ? a : b);
    const now = (t: number[]): CrowdState => ({ ...inModes(after, chased), troop: t });
    expect(spottersFor(inModes(all(GUARD)), now(troop), fighters, troops)).toEqual([near(first, second)]);
    // A Boss calls out, however far it stands.
    const boss = own[2]!;
    const withBoss = troop.map((t, i) => (i === boss ? 2 : t));
    expect(own.length).toBeGreaterThan(3);
    expect(spottersFor(inModes(all(GUARD)), now(withBoss), fighters, troops)).toEqual([boss]);
    // Without the Floor's Troops, the nearest.
    expect(spottersFor(inModes(all(GUARD)), now(withBoss), fighters)).toEqual([last]);
  });

  it('nothing while it keeps chasing, or without a Crowd read before', () => {
    expect(spottersFor(inModes(all(CHASE)), inModes(all(CHASE)), [])).toEqual([]);
    expect(spottersFor(undefined, inModes(all(CHASE)), [])).toEqual([]);
    expect(spottersFor(crowd, inModes(all(CHASE)), [])).toEqual([]);
  });
});
