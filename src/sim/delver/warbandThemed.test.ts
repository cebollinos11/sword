import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { BOSS } from '../warband';
import { themedPrefabs } from './troops';
import { deployWarbands } from './warbands';
import { deal, tuning } from './warbands.testdata';

/** docs/plans/delver-troops.md, "Themed Troops": at least one Soldier of each themed Prefab stands on the Floor. */
describe('themed Troops in the Warbands', { timeout: 120_000 }, () => {
  /** How many Soldiers of Prefab `prefab` the Crowd has. */
  const count = (t: TuningData, crowd: ReturnType<typeof deal>['crowd'], prefab: number) => crowd.troop.filter((k) => t.battle.troops[k]!.prefab === prefab).length;

  it('stands a Soldier of each on every Floor, whatever the seed and the party', () => {
    // As shipped (short early Floors), and one built Floor of each tier deployed for many seeds: the picks turn on the seed, not on the plan.
    const shipped = loadTuningData();
    for (const floor of [1, 3, 4, 7]) {
      const { t, plan, field } = deal(7, floor, 1, shipped);
      for (let seed = 1; seed <= 150; seed++)
        for (const party of [1, 4]) {
          const crowd = deployWarbands(t, plan, field, seed, floor, party);
          const themed = themedPrefabs(t.delver, seed, floor);
          expect(themed).toHaveLength(2);
          for (const p of themed) expect(count(t, crowd, p), `seed ${seed}, Floor ${floor}, party ${party}, ${t.delver.troops[p]!.name}`).toBeGreaterThan(0);
        }
    }
  });

  it('swaps in a missing one for a single Soldier, the Boss kept, and the party moves no swap', () => {
    // Every template row common: the draws alone never field the themed uncommon.
    const commons: TuningData = {
      ...tuning,
      delver: {
        ...tuning.delver,
        warbands: tuning.delver.warbands.map((tier) => {
          const plain = [{ troops: [{ count: 2, rarity: 'common' as const }], hpScale: 1, relics: [] }];
          return { ...tier, guard: plain, patrol: plain, elite: [], boss: { ...tier.boss!, guard: plain } };
        }),
      },
    };
    const { t, plan, field } = deal(7, 6, 1, commons);
    for (let seed = 1; seed <= 40; seed++) {
      const solo = deployWarbands(t, plan, field, seed, 6, 1);
      const four = deployWarbands(t, plan, field, seed, 6, 4);
      const dancer = t.delver.troops.findIndex((p) => p.name === 'Palace Dancer');
      expect(count(t, solo, dancer)).toBe(1);
      expect(count(t, four, dancer)).toBe(1);
      const at = (c: typeof solo) => c.troop.flatMap((k, i) => (t.battle.troops[k]!.prefab === dancer ? [`${c.squad[i]}/${c.place[i]}`] : []));
      expect(at(four)).toEqual(at(solo));
      const q = solo.warbands!.rank.indexOf(BOSS);
      expect(t.battle.troops[solo.troop[solo.squad.indexOf(q)]!]!.boss).toBe(true);
    }
  });

  it('does without on a Floor with too few Soldiers for them', () => {
    const empty: TuningData = { ...tuning, delver: { ...tuning.delver, postFill: 0, patrolFill: 0 } };
    const { t, plan, field } = deal(7, 1, 1, empty);
    expect(deployWarbands(t, plan, field, 7, 1, 1).troop).toEqual([]);
  });
});
