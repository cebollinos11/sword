import { describe, expect, it } from 'vitest';
import { BOSS, CHASE, GUARD, PATROL, RETURN, type CrowdState, type FighterState } from '../sim';
import { loadTuningData } from '../tuning';
import { MusicDirector, sceneMood, type MusicScene } from './musicState';

const tuning = loadTuningData();
const battle = tuning.battle;
const RANGE = 20;
const PLAIN = 0;

/** Warbands of 4 Soldiers each, by mode and rank, with `living` of each alive (Soldiers 4q.. of Squad q). */
function crowd(bands: readonly { mode: number; rank?: number; living?: number }[]): MusicScene['crowd'] {
  const squad: number[] = [];
  const alive: number[] = [];
  bands.forEach((b, q) => {
    for (let k = 0; k < 4; k++) {
      squad.push(q);
      alive.push(k < (b.living ?? 4) ? 1 : 0);
    }
  });
  return {
    squad,
    alive,
    squads: { living: bands.map((b) => b.living ?? 4) } as unknown as CrowdState['squads'],
    warbands: { mode: bands.map((b) => b.mode), size: bands.map(() => 4), rank: bands.map((b) => b.rank ?? PLAIN) } as unknown as CrowdState['warbands'],
  } as MusicScene['crowd'];
}

function fighter(team: number, x: number, soldier?: number, dead = false): FighterState {
  return { team, position: { x, y: 0, z: 0 }, ...(soldier === undefined ? {} : { soldier: { index: soldier } }), ...(dead ? { death: {} } : {}) } as unknown as FighterState;
}

const scene = (c: MusicScene['crowd'], fighters: FighterState[] = [fighter(0, 0)], wiped: number[] = []): MusicScene => ({ crowd: c, fighters, wiped });

describe('the mood a Floor calls for', () => {
  it('is calm on a quiet Floor, and with no Warbands at all', () => {
    expect(sceneMood(scene(crowd([{ mode: GUARD }, { mode: PATROL }])), battle, RANGE)).toBe('calm');
    expect(sceneMood(scene(undefined), battle, RANGE)).toBe('calm');
  });

  it('is combat while a Warband with a Soldier alive chases', () => {
    expect(sceneMood(scene(crowd([{ mode: GUARD }, { mode: CHASE }])), battle, RANGE)).toBe('combat');
  });

  it('is calm once the chasing Warband is wiped, or gives up and walks home', () => {
    expect(sceneMood(scene(crowd([{ mode: CHASE, living: 0 }])), battle, RANGE)).toBe('calm');
    expect(sceneMood(scene(crowd([{ mode: RETURN }])), battle, RANGE)).toBe('calm');
  });

  it('is boss once the Boss Warband is alerted, over a plain Warband chasing too', () => {
    expect(sceneMood(scene(crowd([{ mode: GUARD, rank: BOSS }, { mode: CHASE }])), battle, RANGE)).toBe('combat');
    expect(sceneMood(scene(crowd([{ mode: CHASE, rank: BOSS }, { mode: CHASE }])), battle, RANGE)).toBe('boss');
  });

  it('stays boss while the alerted Boss Warband lives, even walking home, and ends with its wipe', () => {
    expect(sceneMood(scene(crowd([{ mode: RETURN, rank: BOSS }])), battle, RANGE)).toBe('boss');
    expect(sceneMood(scene(crowd([{ mode: CHASE, rank: BOSS, living: 0 }]), undefined, [0]), battle, RANGE)).toBe('calm');
  });

  it("is combat while a traitor's Fighter is near a living party Fighter", () => {
    const c = crowd([{ mode: GUARD }]);
    (c!.squad as number[])[2] = -1; // Soldier 2 was taken over by a traitor.
    expect(sceneMood(scene(c, [fighter(0, 0), fighter(1, 10, 2)]), battle, RANGE)).toBe('combat');
    expect(sceneMood(scene(c, [fighter(0, 0), fighter(1, 30, 2)]), battle, RANGE)).toBe('calm');
    expect(sceneMood(scene(c, [fighter(0, 0, undefined, true), fighter(1, 10, 2)]), battle, RANGE)).toBe('calm');
    // A promoted Soldier still in its Warband is not a traitor.
    expect(sceneMood(scene(c, [fighter(0, 0), fighter(1, 10, 1)]), battle, RANGE)).toBe('calm');
  });
});

describe('the mood the music plays', () => {
  it('goes fiercer at once, and calmer only after calmAfter seconds of it running', () => {
    const d = new MusicDirector({ calmAfter: 4 });
    expect(d.update('calm', 0)).toBe('calm');
    expect(d.update('combat', 1)).toBe('combat');
    expect(d.update('calm', 2)).toBe('combat');
    expect(d.update('calm', 5.9)).toBe('combat');
    expect(d.update('calm', 6)).toBe('calm');
  });

  it('starts the wait over when the fight comes back', () => {
    const d = new MusicDirector({ calmAfter: 4 });
    d.update('combat', 0);
    d.update('calm', 1);
    expect(d.update('combat', 3)).toBe('combat');
    expect(d.update('calm', 4)).toBe('combat');
    expect(d.update('calm', 7)).toBe('combat');
    expect(d.update('calm', 8)).toBe('calm');
  });

  it('goes from boss straight to what is called for once the wait is over', () => {
    const d = new MusicDirector({ calmAfter: 4 });
    d.update('boss', 0);
    expect(d.update('combat', 1)).toBe('boss');
    expect(d.update('calm', 5)).toBe('calm');
  });

  it('leaves the fight with the Reflections at once, for it is over for good', () => {
    const d = new MusicDirector({ calmAfter: 4 });
    d.update('mirror', 0);
    expect(d.update('mirrorFight', 1)).toBe('mirrorFight');
    expect(d.update('calm', 2)).toBe('calm');
  });

  it('stops at once with no Run, and starts at once in one', () => {
    const d = new MusicDirector({ calmAfter: 4 });
    d.update('combat', 0);
    expect(d.update(null, 1)).toBeNull();
    expect(d.update('calm', 2)).toBe('calm');
  });
});
