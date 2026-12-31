import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { delverFloor, floorTroops } from '../sim/delver';
import { floorTargets } from './navProbe';
import { floorThrowers, throwChecks, throwIssues, type ThrowCheck } from './throwCheck';

const tuning = loadTuningData();
const troops = floorTroops(tuning.delver).troops;

/** Every Troop that throws something other than the Throwing Daggers, sorted: the hardest Variant of each Prefab, and the Bosses. */
const THROWERS = ['Cutthroat (Skilled)', 'Duelist (Expert)', 'Fortune Teller (Expert)', 'Grand Duelist', 'Halberdier (Skilled)', 'Hamster (Expert)', 'Jester (Expert)', 'Pirate Queen (Expert)', 'Warden', 'Wraith Lord'];

/** The throw check of every thrower Floor `floor` of `seed` fields. */
function checkFloor(seed: number, floor: number): ThrowCheck[] {
  const f = delverFloor(tuning, seed, floor);
  const { start, targets } = floorTargets(f.plan);
  return throwChecks(tuning, f.field.arena, start, targets, floorThrowers(tuning, seed, floor));
}

describe("the AI check's throw check (docs/plans/throwables.md, Stage 5)", () => {
  it("lists a Floor's Troops that carry a Spear, a Fuma, a hook, a cannon or an ace: the hardest Variant of each Prefab it fields, and the tier's Boss on a Boss Floor", () => {
    const names = new Set<string>();
    for (let seed = 1; seed <= 20; seed++)
      for (let floor = 1; floor <= 9; floor++)
        for (const k of floorThrowers(tuning, seed, floor)) {
          expect(troops[k]!.throwable).toBeDefined();
          names.add(troops[k]!.name);
        }
    expect([...names].sort()).toEqual(THROWERS);
    // The Warden is tier 1's Boss: only its Boss Floor fields it.
    expect(floorThrowers(tuning, 1, 3).map((k) => troops[k]!.name)).toContain('Warden');
    expect(floorThrowers(tuning, 1, 2).map((k) => troops[k]!.name)).not.toContain('Warden');
  });

  it('every thrower throws on its Floor, the Fuma, the Spear, the hook, the cannon, the ace and the Bosses alike', () => {
    const thrown = new Map<string, number>();
    for (let seed = 1; seed <= 6 && thrown.size < THROWERS.length; seed++)
      for (const floor of [3, 5, 6, 9]) {
        const checks = checkFloor(seed, floor);
        const issues = throwIssues(checks, { x: 0, y: 0, z: 0 });
        expect(issues.filter((i) => i.severity !== 'note')).toEqual([]);
        for (const c of checks) {
          if (!c.spot) continue;
          const threw = c.tries.filter((t) => t !== null);
          expect(threw.length, c.troop).toBeGreaterThan(0);
          // An Expert throws in every try, at once: its first throw leaves the hand within a second of its Wind-up's end. (Not the Hamster: Quick, it runs in, and throws when it falls back; nor the Jester, as quick, which fires only from far enough off not to be caught itself. A Duelist may first charge the Longsword's own Special here, a Crescent Wave, and throws once that is done.)
          if (c.troop.includes('Expert') && !/^(Hamster|Jester)/.test(c.troop)) for (const t of c.tries) expect(t, c.troop).toBeLessThan(c.troop.startsWith('Duelist') ? 5 : 3);
          thrown.set(c.troop, threw.length);
        }
      }
    expect([...thrown.keys()].sort()).toEqual(THROWERS);
  }, 60_000);

  it('a Troop of the Throwing Daggers is never checked, and a Common Prefab never throws (NoThrow)', () => {
    const goblin = tuning.delver.troops.findIndex((p) => p.name === 'Goblin');
    for (const k of floorTroops(tuning.delver).plain[goblin]!) {
      expect(troops[k]!.throwable).toBeUndefined();
      expect(troops[k]!.quirks).toContain('NoThrow');
    }
  });
});
