import { describe, expect, it } from 'vitest';
import { createMatch, IDLE_INTENT, MAX_TEAM_SIZE, type Intent } from '../sim';
import { loadTuningData } from '../tuning';
import type { Lineup } from '../controllers';
import { playerVsAi, withDisarm, withImmortalParty, withRunStart } from './driver';
import { floorOf } from '../sim/delver';

const tuning = loadTuningData();
const weapon = 'Arming Sword';

/** The classic Player vs AI Duel: Player 0 against one AI at `difficulty`. */
const versus = (difficulty: string): Lineup => [
  { team: 0, pilot: { kind: 'Player', player: 0 } },
  { team: 1, pilot: { kind: 'AI', difficulty } },
];

/** Drive a Player vs AI Match with a per-Tick local Intent, counting the AI's Blocks of the player's Attacks. */
function play(difficulty: string, local: (tick: number) => Intent, ticks: number, seed = 7) {
  const driver = playerVsAi(tuning, { arena: 'circle', lineup: versus(difficulty), weapon, bestOf: 3, seed });
  let blocks = 0;
  let hits = 0;
  for (let t = 0; t < ticks; t++) {
    driver.tick(local(t));
    for (const e of driver.state!.duel.events) {
      if (e.type === 'Block' && e.defender === 1) blocks++;
      if (e.type === 'Hit' && e.attacker === 0) hits++;
    }
  }
  return { driver, blocks, hits };
}

describe('Player vs AI Match driver', () => {
  it('starts a Match with the local player as Fighter 0 and advances one Match Tick per call', () => {
    const driver = playerVsAi(tuning, { arena: 'circle', lineup: versus('Normal'), weapon, bestOf: 3 });
    expect(driver.localFighter).toBe(0);
    expect(driver.state).toMatchObject({ tick: 0, duelNumber: 1, score: [0, 0], config: { bestOf: 3 } });
    expect(driver.tick(IDLE_INTENT)).toEqual({ advanced: true });
    expect(driver.state!.tick).toBe(1);
  });

  it('the local Intent drives Fighter 0', () => {
    const driver = playerVsAi(tuning, { arena: 'circle', lineup: versus('Normal'), weapon, bestOf: 1 });
    const z0 = driver.state!.duel.fighters[0]!.position.z;
    for (let t = 0; t < 10; t++) driver.tick({ ...IDLE_INTENT, move: { x: 0, z: -1 } });
    expect(driver.state!.duel.fighters[0]!.position.z).toBeLessThan(z0);
  });

  it('the difficulty changes how the AI defends: Hard is hit by fewer of the same Attacks than Easy', () => {
    // Step in to 1.3 m, then tap an Overhead every 90 Ticks.
    const local = (t: number): Intent =>
      t < 12 ? { ...IDLE_INTENT, move: { x: 0, z: 1 } } : { ...IDLE_INTENT, attack: t % 90 === 0 };
    // Summed over a few seeds: a single Match has only a handful of Hits either way.
    const hitsOver = (difficulty: string) => [1, 2, 3, 4, 5, 6].reduce((n, seed) => n + play(difficulty, local, 2400, seed).hits, 0);
    const easy = hitsOver('Easy');
    const hard = hitsOver('Hard');
    expect(easy).toBeGreaterThan(0);
    expect(hard).toBeLessThan(easy);
  });

  it('rejects an unknown difficulty', () => {
    expect(() => playerVsAi(tuning, { arena: 'circle', lineup: versus('Impossible'), weapon, bestOf: 3 })).toThrow();
  });

  it('fields a team battle: the player with an AI ally against three AIs, each with its own difficulty and Weapon', () => {
    const lineup: Lineup = [
      { team: 1, pilot: { kind: 'AI', difficulty: 'Easy' }, weapon: 'Halberd' },
      { team: 0, pilot: { kind: 'AI', difficulty: 'Hard' }, weapon: 'Longsword' },
      { team: 0, pilot: { kind: 'Player', player: 0 } },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Normal' } },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Normal' } },
    ];
    const driver = playerVsAi(tuning, { arena: 'circle', lineup, weapon: 'Longsword', bestOf: 1, seed: 3 });
    expect(driver.localFighter).toBe(2);
    expect(driver.state!.config.teams).toEqual([1, 0, 0, 1, 1]);
    expect(driver.state!.config.weapons).toEqual(['Halberd', 'Longsword', 'Longsword', 'Arming Sword', 'Arming Sword']);
    // The AIs fight on their own: someone falls, and in time a team wins the Duel.
    for (let t = 0; t < 60 * 120 && driver.state!.duel.duel.status === 'Fighting'; t++) driver.tick(IDLE_INTENT);
    expect(driver.state!.duel.fighters.some((f) => f.death)).toBe(true);
  });

  it('rejects a Lineup without the player, or with a team of five', () => {
    const noPlayer: Lineup = [
      { team: 0, pilot: { kind: 'AI', difficulty: 'Normal' } },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Normal' } },
    ];
    expect(() => playerVsAi(tuning, { arena: 'circle', lineup: noPlayer, weapon, bestOf: 1 })).toThrow(/Player 0/);
    const five: Lineup = [...versus('Normal'), ...Array.from({ length: 4 }, () => versus('Normal').slice(1)).flat()];
    expect(() => playerVsAi(tuning, { arena: 'circle', lineup: five, weapon, bestOf: 1 })).toThrow(/Team 1/);
  });
});

describe('the immortal party (a dev playtest harness)', () => {
  const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
  const hurt = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: 3 } : i === 1 ? { ...f, hp: 0, death: { tick: 0, cause: 'Fall' as const, blow: null } } : f)) } };

  it('sets a living Team 0 Fighter back to max HP and leaves the fallen alone', () => {
    const r = withImmortalParty(hurt);
    expect(r.duel.fighters[0]!.hp).toBe(r.duel.fighters[0]!.maxHp);
    expect(r.duel.fighters[1]!.hp).toBe(0);
    expect(r.duel.fighters[1]!.death).toBeDefined();
  });

  it('allocates nothing when nobody is hurt', () => {
    expect(withImmortalParty(m)).toBe(m);
  });
});

describe('the Run start harness (dev `xp` and `atFire`)', () => {
  const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)], delverStart: 2 });

  it('gives the Run its XP and stands the Fighter by the first fire, leaving the rest alone', () => {
    const fire = floorOf(tuning, m.duel.arena)!.plan.markers.fires[0]!;
    const r = withRunStart(tuning, m, 0, 400, true);
    expect(r.delver!.xp).toBe(400);
    expect(r.duel.fighters[0]!.position).toEqual({ x: fire.x + 1.5, z: fire.z });
    expect(r.duel.fighters[1]).toBe(m.duel.fighters[1]);
    expect(withRunStart(tuning, m, 0, undefined, false)).toBe(m);
  });
});

describe('the dev Disarm (docs/plans/disarm.md, "Dev")', () => {
  const m = createMatch(tuning, { bestOf: 1, seed: 7, arena: 'circle', teams: [0, 0, 1, 1] });
  const lostBy = (x: typeof m) => x.duel.fighters.flatMap((f, i) => (f.lost ? [i] : []));

  it('strikes the own Weapon, or the nearest armed enemy’s, and only once', () => {
    const own = withDisarm(tuning, m, 0, 'own');
    expect(lostBy(own)).toEqual([0]);
    expect(own.duel.events.at(-1)).toMatchObject({ type: 'Disarmed', fighter: 0 });
    expect(withDisarm(tuning, own, 0, 'own')).toBe(own);
    const first = withDisarm(tuning, m, 0, 'enemy');
    const both = withDisarm(tuning, first, 0, 'enemy');
    expect(lostBy(first)).toHaveLength(1);
    expect(lostBy(both)).toEqual([2, 3]);
    expect(withDisarm(tuning, both, 0, 'enemy')).toBe(both);
  });

  it('a key press takes effect with the next Tick, among its events', () => {
    const driver = playerVsAi(tuning, { arena: 'circle', lineup: versus('Normal'), weapon, bestOf: 1, seed: 7 });
    driver.tick(IDLE_INTENT);
    driver.fillRage!();
    driver.strikeWeapon!('own');
    expect(driver.state!.duel.fighters[0]!.lost).toBeUndefined();
    driver.tick(IDLE_INTENT);
    expect(driver.state!.duel.fighters[0]!.lost).toBeDefined();
    expect(driver.state!.duel.events.filter((e) => e.type === 'Disarmed')).toHaveLength(1);
    expect(driver.state!.duel.fighters[0]!.rage!.points).toBe(tuning.rage.max);
    driver.tick(IDLE_INTENT);
    expect(driver.state!.duel.events.filter((e) => e.type === 'Disarmed')).toHaveLength(0);
  });
});
