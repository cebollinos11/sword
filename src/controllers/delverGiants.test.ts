import { describe, expect, it } from 'vitest';
import { isBodySize, isGiant, isSize, loadTuningData, MAX_GIANT, type TuningData } from '../tuning';
import { IDLE_INTENT, TICK_RATE, type CrowdState } from '../sim';
import { catchable } from '../sim/hold';
import { warbandLoot } from '../sim/delverLoot';
import { arenaTuning, deployWarbands, floorArenaName, floorGiant, floorLooks, floorOf, floorPrefabs, floorTroops, onlyGiant, warbandHomes, warbandPools, warbandsFit } from '../sim/delver';
import { editFighter, gauntlet, gauntletControllers, immortalStep, partyLineup } from './testFixtures';

/** Giants in the great Halls (docs/plans/delver-giants.md). */
const shipped = loadTuningData();
const forced = onlyGiant(shipped);
const { troops } = floorTroops(shipped.delver);
const deal = (tuning: TuningData, seed: number, floor: number, party = 1) => {
  const name = floorArenaName(seed, floor);
  const built = floorOf(tuning, name)!;
  const t = arenaTuning(tuning, name);
  return { plan: built.plan, t, crowd: deployWarbands(t, built.plan, built.field, seed, floor, party) };
};
const giantOf = (c: CrowdState): number => c.troop.findIndex((t) => troops[t]!.giant);
/** Floors that take a giant when they roll one: [seed, floor]. */
const TAKES = [[13, 1], [2, 5], [4, 7]] as const;

describe("a Delver Floor's giants", () => {
  it('are Variants of their own: no Player may pick their Size, and they are 2 to 3 times the standard body', () => {
    const giants = troops.filter((t) => t.giant);
    expect(giants.length).toBeGreaterThan(0);
    for (const { size } of giants) {
      expect(isGiant(size) && isBodySize(size)).toBe(true);
      expect(isSize(size)).toBe(false);
      expect(size!.height).toBeGreaterThanOrEqual(2);
      expect(size!.height).toBeLessThanOrEqual(MAX_GIANT);
    }
    expect(isGiant({ height: 1.4, thick: 1.4 })).toBe(false);
  });

  it('stand alone in the place of a plain guard of a great Hall, and move no other Soldier', () => {
    const none: TuningData = { ...shipped, delver: { ...shipped.delver, giants: shipped.delver.giants!.map((g) => ({ ...g, percent: 0 })) } };
    for (const [seed, floor] of TAKES) {
      const { plan, crowd } = deal(forced, seed, floor);
      const g = giantOf(crowd);
      expect(g).toBeGreaterThanOrEqual(0);
      const q = crowd.squad[g]!;
      expect(crowd.squad.filter((s) => s === q)).toHaveLength(1);
      expect(plan.halls[plan.markers.posts[crowd.warbands!.post[q]!]!.hall]!.great).toBe(true);
      expect(warbandsFit(crowd, plan, 1, troops.length, warbandPools(shipped.delver, floor))).toBe(true);
      expect(crowd.troop[g]).toBe(floorGiant(forced.delver, seed, floor)!.troop);
      expect(floorLooks(forced.delver, seed, floor)).toContain(troops[crowd.troop[g]!]!.prefab);
      // The same Floor without it: every other Warband is as it was (but for a themed Prefab's swap, which may need another place).
      const plain = deal(none, seed, floor).crowd;
      expect(giantOf(plain)).toBe(-1);
      const others = (c: CrowdState) => c.squad.flatMap((s, i) => (s !== q ? [[s, c.x[i], c.z[i]]] : []));
      expect(others(crowd)).toEqual(others(plain));
      expect(floorPrefabs(forced.delver, seed, floor)).toEqual(floorPrefabs(none.delver, seed, floor));
    }
  });

  it('are never on Floor 1, and at most one in each 3 Floors: on the first of them with room', () => {
    let met = 0;
    for (const seed of [13, 2, 4]) {
      const taken = new Set<number>();
      for (let floor = 1; floor <= 9; floor++) {
        const set = Math.ceil(floor / 3);
        const has = giantOf(deal(shipped, seed, floor).crowd) >= 0;
        // `forced` stands one wherever there is room.
        expect(has).toBe(floor > 1 && !taken.has(set) && giantOf(deal(forced, seed, floor).crowd) >= 0);
        if (has) taken.add(set);
      }
      met += taken.size;
    }
    expect(met).toBeGreaterThan(0);
  });

  it('are the same whatever Floor is asked for first', () => {
    const fresh = { ...shipped };
    for (const floor of [6, 5, 4]) expect(giantOf(deal(fresh, 4, floor).crowd)).toBe(giantOf(deal(shipped, 4, floor).crowd));
  });

  it('have more HP for a bigger party, not company', () => {
    const [one, three] = [deal(forced, 13, 1).crowd, deal(forced, 13, 1, 3).crowd];
    expect(three.hp[giantOf(three)]).toBeCloseTo(one.hp[giantOf(one)]! * 2);
    expect(three.squad.filter((s) => s === three.squad[giantOf(three)])).toHaveLength(1);
  });

  it('drop what an elite Warband does', () => {
    const { t, crowd } = deal(forced, 13, 1);
    expect(warbandLoot(t, crowd, crowd.squad[giantOf(crowd)]!, 13, 1)).toHaveLength(shipped.dungeon.loot.drops.Elite);
  });

  it('never leave their Hall after a Player who does, and cannot be held', () => {
    const lineup = partyLineup([]);
    const start = gauntlet(forced, 'gen:greybox:13', lineup, { delverStart: 1 });
    const { plan } = floorOf(forced, start.duel.arena)!;
    const c = start.duel.crowd!;
    const g = giantOf(c);
    const post = warbandHomes(plan).posts[c.warbands!.post[c.squad[g]!]!]!;
    const { hall } = post;
    const h = plan.halls.findIndex((x) => x.rect === hall);
    const passage = plan.passages.find((p) => p.a === h || p.b === h)!;
    const { rect } = passage.a === h ? passage.pieces[0]! : passage.pieces[passage.pieces.length - 1]!;
    const y = passage.a === h ? passage.ya : passage.yb;
    // Beside it, then in the middle of the nearest Passage.
    const put = (m: typeof start, x: number, z: number, at: number) => editFighter(m, 0, (f) => ({ ...f, position: { x, z }, y: at }));
    let m = put(start, c.x[g]! + 2, c.z[g]!, post.y);
    const controllers = gauntletControllers(forced, lineup, { intent: () => IDLE_INTENT });
    let fought = false;
    for (let tick = 0; tick < 25 * TICK_RATE; tick++) {
      if (tick === 8 * TICK_RATE) m = put(m, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2, y);
      m = immortalStep(m, controllers.map((k, i) => k.intent(m.duel, i)), forced);
      const now = m.duel.crowd!;
      const f = now.slot[g]! >= 0 ? m.duel.fighters[now.slot[g]!]! : null;
      if (f) {
        expect(isGiant(f.size)).toBe(true);
        expect(catchable(f)).toBe(false);
        fought ||= f.action.kind === 'Attack';
      }
      const at = f ? f.position : { x: now.x[g]!, z: now.z[g]! };
      expect(at.x >= hall.x0 && at.x <= hall.x1 && at.z >= hall.z0 && at.z <= hall.z1).toBe(true);
    }
    expect(fought).toBe(true);
  });
});
