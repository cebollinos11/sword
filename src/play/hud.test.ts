import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { floorOf } from '../sim/delver';
import { gradeOneItem, createMatch, IDLE_INTENT, MAX_TEAM_SIZE, secondsToTicks, stepMatch, type MatchState } from '../sim';
import { beltItems, buildXpLine, canSpendXp, delverScore, floorFade, hpText, hudBarFighters, hudTeam, killDots, poiseBroke, poiseGauge, runResultLine, runTime, stairsHint, statsText, throwableLook, throwablePipClass, xpBalance } from './hud';
import { disarmedLine } from './disarmedLine';
import { flatFloors, noStairsGuard } from '../sim/delver/flat.testdata';

describe('the Run’s HUD text', () => {
  it('gives the Run time as m:ss', () => {
    expect(runTime(0)).toBe('0:00');
    expect(runTime(65.9)).toBe('1:05');
    expect(runTime(754)).toBe('12:34');
  });
});

describe('the fade between a Delver Run’s Floors', () => {
  const base = noStairsGuard(flatFloors(loadTuningData()));
  const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
  const idle = (m: MatchState) => m.duel.fighters.map(() => IDLE_INTENT);
  const start = () => createMatch(tuning, { format: 'Gauntlet', arena: 'gen:greybox:4242', bestOf: 1, seed: 7, teams: [0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
  /** The only Player stands in the Stairs zone's centre. */
  const onStairs = (m: MatchState): MatchState => {
    const { zone } = floorOf(tuning, m.arena)!.plan.markers.stairs;
    const position = { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 };
    return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, position, y: 0 } : f)) } };
  };

  it('is 0 on Floor 1, rises over the fade to 1 on its last Tick, and falls over the next Floor’s start', () => {
    let m = start();
    expect(floorFade(m, tuning)).toBe(0);
    expect(floorFade(stepMatch(m, idle(m), tuning), tuning)).toBe(0);
    for (let k = 0; k < secondsToTicks(20) && m.delver!.phase === 'Exploring'; k++) m = stepMatch(onStairs(m), idle(m), tuning);
    expect(m.delver!.phase).toBe('Descending');
    const fade = secondsToTicks(tuning.dungeon.fadeSeconds);
    expect(floorFade(m, tuning)).toBeCloseTo(1 / fade);
    let last = 0;
    while (m.duelNumber === 1) {
      const f = floorFade(m, tuning);
      expect(f).toBeGreaterThanOrEqual(last);
      last = f;
      m = stepMatch(m, idle(m), tuning);
    }
    expect(last).toBe(1);
    expect(m.delver!.floor).toBe(2);
    expect(floorFade(m, tuning)).toBe(1);
    let prior = 1;
    for (let k = 0; k < fade; k++) {
      m = stepMatch(m, idle(m), tuning);
      const f = floorFade(m, tuning);
      expect(f).toBeLessThanOrEqual(prior);
      prior = f;
    }
    expect(floorFade(m, tuning)).toBe(0);
  });
});

describe('the HP shown on a bar', () => {
  it('rounds up a part HP, so a Fighter alive never shows 0', () => {
    expect(hpText(42.3)).toBe('43');
    expect(hpText(0.2)).toBe('1');
    expect(hpText(0)).toBe('0');
    expect(hpText(-5)).toBe('0');
  });

  it('a scaled max HP shows as itself, not one over (100 × 1.1 is 110.00000000000001)', () => {
    const tuning = loadTuningData();
    const hp = tuning.fighter.maxHp * 1.1;
    expect(hp).not.toBe(110);
    expect(hpText(hp)).toBe('110');
  });
});

describe('the fps and ping counter', () => {
  it('shows the fps alone offline, and online the ping split into network and CPU, and the Input Delay', () => {
    expect(statsText(60, null)).toBe('60 fps');
    expect(statsText(58, { total: 84.4, network: 30.2, cpu: 54.2, inputDelay: 2 })).toBe('58 fps · 84 ms (net 30 · cpu 54) · delay 2');
  });
});

describe('a Delver Run’s HUD line', () => {
  const base = loadTuningData().delver;
  const three = { ...base, tiers: 3, floorsPerTier: 3 };

  it('names the Floor within its tier, the tier and the Run’s count', () => {
    expect(delverScore(three, 1, 9)).toBe('Floor 1 of tier 1 (1 / 9)');
    expect(delverScore(three, 2, 9)).toBe('Floor 2 of tier 1 (2 / 9)');
    expect(delverScore(three, 4, 9)).toBe('Floor 1 of tier 2 (4 / 9)');
    expect(delverScore(three, 8, 9)).toBe('Floor 2 of tier 3 (8 / 9)');
  });

  it('adds "Boss Floor" on the last Floor of a tier that has a Boss, and only there', () => {
    for (const floor of [3, 6, 9]) expect(delverScore(three, floor, 9)).toBe(`Floor 3 of tier ${floor / 3} (${floor} / 9) · Boss Floor`);
    const noBoss = { ...three, warbands: three.warbands.map(({ boss: _b, ...tier }) => tier) };
    expect(delverScore(noBoss, 3, 9)).toBe('Floor 3 of tier 1 (3 / 9)');
    expect(delverScore(three, 3, 9, 125)).toBe('Floor 3 of tier 1 (3 / 9) · Boss Floor · 125 XP');
    expect(delverScore(three, 1, 9, 0)).toBe('Floor 1 of tier 1 (1 / 9) · 0 XP');
  });

  it('follows floorsPerTier', () => {
    const two = { ...base, tiers: 2, floorsPerTier: 2 };
    expect(delverScore(two, 3, 4)).toBe('Floor 1 of tier 2 (3 / 4)');
    expect(delverScore(two, 4, 4)).toBe('Floor 2 of tier 2 (4 / 4) · Boss Floor');
  });
});

describe('a Delver Run’s results line', () => {
  it('says the Floor reached and the Warbands and Bosses beaten (no Bosses part for a Tuning without a Boss)', () => {
    expect(runResultLine({ victory: false, floors: 9, reached: 4, warbands: 12, bosses: 1, bossTotal: 3, seconds: 125, seed: 9 })).toBe('Defeat · Floor 4 / 9 · Warbands 12 · Bosses 1 / 3 · 2:05 · Run seed 9');
    expect(runResultLine({ victory: true, floors: 9, reached: 9, warbands: 40, seconds: 5, seed: 1 })).toBe('Victory · Floor 9 / 9 · Warbands 40 · 0:05 · Run seed 1');
  });
});

describe('the HUD\'s XP (docs/plans/delver-xp.md, Stage 3)', { timeout: 60_000 }, () => {
  const shipped = loadTuningData();
  const base = flatFloors(shipped);
  const t: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
  const names = t.upgrades.upgrades.map((u) => u.name);
  const start = createMatch(t, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, 0, 1, 1, 1, 1], humans: 2, players: [0, 1] });
  const fire = floorOf(t, start.arena)!.plan.markers.fires[0]!;
  /** The Run at `xp`, Fighter 0 `dx` m from the fire holding Upgrade ranks by name. */
  const at = (xp: number, dx: number, ranks: Record<string, number> = {}): MatchState => ({
    ...start,
    delver: { ...start.delver!, xp },
    duel: {
      ...start.duel,
      fighters: start.duel.fighters.map((f, k) => (k === 0 ? { ...f, position: { x: fire.x + dx, z: fire.z }, y: fire.y, inventory: { ...f.inventory!, upgrades: names.map((n) => ranks[n] ?? 0) } } : f)),
    },
  });

  it("shows the local Player's balance on the Floor line, not the Run's total", () => {
    const m = at(500, 0, { Strength: 2 });
    expect(xpBalance(m, t, 0)).toBe(240);
    expect(xpBalance(m, t, 1)).toBe(500);
    // An AI ally: no XP of its own, though it holds an inventory.
    expect(xpBalance(m, t, 2)).toBeUndefined();
    expect(delverScore(t.delver, 1, 3, xpBalance(m, t, 0))).toMatch(/· 240 XP$/);
  });

  it('hints "I: spend XP" at a fire while the Player can afford an Upgrade not maxed', () => {
    const cheapest = Math.min(...t.upgrades.upgrades.map((u) => u.costs[0]!));
    expect(canSpendXp(at(cheapest, 0), t, 0)).toBe(true);
    expect(canSpendXp(at(cheapest - 1, 0), t, 0)).toBe(false);
    expect(canSpendXp(at(10_000, 30), t, 0)).toBe(false);
    expect(canSpendXp({ ...at(10_000, 0), delver: { ...at(10_000, 0).delver!, phase: 'Descending' } }, t, 0)).toBe(false);
    expect(canSpendXp({ ...at(10_000, 0), delver: { ...at(10_000, 0).delver!, away: [0] } }, t, 0)).toBe(false);
    // Everything maxed: nothing left to spend on, however much XP.
    const all = Object.fromEntries(t.upgrades.upgrades.map((u) => [u.name, u.costs.length]));
    expect(canSpendXp(at(100_000, 0, all), t, 0)).toBe(false);
    // Only the Dagger Belt left, and enough for its next rank only.
    const but = { ...all, 'Dagger Belt': 1 };
    expect(canSpendXp(at(xpSpentOf(but) + 110, 0, but), t, 0)).toBe(true);
    expect(canSpendXp(at(xpSpentOf(but) + 109, 0, but), t, 0)).toBe(false);
  });

  /** What ranks by name cost in all. */
  function xpSpentOf(ranks: Record<string, number>): number {
    return t.upgrades.upgrades.reduce((sum, u) => sum + u.costs.slice(0, ranks[u.name] ?? 0).reduce((a, c) => a + c, 0), 0);
  }

  it('says on the results Build what was earned and left unspent', () => {
    expect(buildXpLine(1234, 56)).toBe('1234 XP earned · 56 unspent');
  });
});

describe('the Stairs hint', () => {
  const base = noStairsGuard(flatFloors(loadTuningData()));
  // No Warbands, no Boss: only the party keeps the Stairs.
  const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
  const m = createMatch(tuning, { format: 'Gauntlet', arena: 'gen:greybox:4242', bestOf: 1, seed: 7, teams: [0, 0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)], humans: 1, players: [0] });
  const { zone } = floorOf(tuning, m.arena)!.plan.markers.stairs;
  const c = { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 };
  const at = (who: number[]): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (who.includes(i) ? { ...f, position: c, y: 0 } : f)) } });

  it('says nothing off the Stairs, counts the party on them, and nothing once all stand there', () => {
    expect(stairsHint(tuning, m, 0)).toBeNull();
    expect(stairsHint(tuning, at([0]), 0)).toBe('Waiting for the party (1 / 3)');
    expect(stairsHint(tuning, at([0, 1]), 0)).toBe('Waiting for the party (2 / 3)');
    expect(stairsHint(tuning, at([0, 1, 2]), 0)).toBeNull();
  });

  it('says a Boss Floor\'s gate is sealed while its Boss stands, and asks for the Exit Key once it is down (docs/plans/keys.md)', () => {
    const bossed: TuningData = { ...base, delver: { ...base.delver, tiers: 2, floorsPerTier: 1, postFill: 0, patrolFill: 0 } };
    const b = createMatch(bossed, { format: 'Gauntlet', arena: 'gen:greybox:4242', bestOf: 1, seed: 7, teams: [0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
    const { zone: z } = floorOf(bossed, b.arena)!.plan.markers.stairs;
    const on: MatchState = { ...b, duel: { ...b.duel, fighters: b.duel.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: (z.x0 + z.x1) / 2, z: (z.z0 + z.z1) / 2 }, y: 0 } : f)) } };
    expect(stairsHint(bossed, on, 0)).toBe('The gate is sealed: beat the Boss');
    const q = b.duel.crowd!.warbands!.rank.indexOf(2);
    const down: MatchState = { ...on, delver: { ...on.delver!, wiped: [q] } };
    expect(stairsHint(bossed, down, 0)).toBe('Locked: the exit key is needed');
    expect(stairsHint(bossed, { ...down, delver: { ...down.delver!, unlocked: true } }, 0)).toBeNull();
  });

  it('says the magic mirror holds the gate shut, then asks for the Exit Key (docs/plans/mirror.md)', () => {
    const shipped = loadTuningData();
    const b = createMatch(shipped, { format: 'Gauntlet', arena: 'gen:greybox:7', bestOf: 1, seed: 7, teams: [0], delverStart: 5 });
    const { zone: z, y } = floorOf(shipped, b.arena)!.plan.markers.stairs;
    const on: MatchState = { ...b, duel: { ...b.duel, fighters: b.duel.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: (z.x0 + z.x1) / 2, z: (z.z0 + z.z1) / 2 }, y } : f)) } };
    expect(stairsHint(shipped, on, 0)).toBe('The gate is sealed: break the magic mirror');
    expect(stairsHint(shipped, { ...on, delver: { ...on.delver!, mirror: { phase: 'Beaten', ticks: 0, since: 1, reflections: [] } } }, 0)).toBe('Locked: the exit key is needed');
  });

  it('names an aware enemy near the Stairs before the party', () => {
    const r = at([0]);
    const e = r.duel.fighters.findIndex((f) => f.team === 1);
    // An enemy Fighter of no Warband (a traitor's) in play beside the zone.
    const near: MatchState = { ...r, duel: { ...r.duel, fighters: r.duel.fighters.map((f, i) => (i === e ? { ...f, benched: undefined, death: undefined, soldier: undefined, position: { x: c.x + 3, z: c.z }, y: 0 } : f)) } };
    expect(stairsHint(tuning, near, 0)).toBe('Enemies near: the Stairs wait');
  });
});

describe('the Throwable pips under the HP bar (docs/plans/throwables.md, Stage 2)', () => {
  const tuning = loadTuningData();
  it('show the kind carried: a dagger by default, a Spear or a Fuma drawn as itself', () => {
    expect(throwableLook(tuning, undefined)).toBe('dagger');
    expect(throwableLook(tuning, 'Throwing Spear')).toBe('spear');
    expect(throwableLook(tuning, 'Fuma Shuriken')).toBe('fuma');
    expect(throwableLook(tuning, 'Boomerang')).toBe('dagger');
    expect(throwablePipClass('dagger')).toBe('hud-dagger');
    expect(throwablePipClass('spear')).toBe('hud-dagger spear');
    expect(throwablePipClass('fuma')).toBe('hud-dagger fuma');
  });

  it("show a kill dot per kill that gives one back in a Delve: 2 and 6 (none at 1, the Throwing Knives'); none outside a Delve or for an unknown kind", () => {
    expect([undefined, 'Throwing Spear', 'Fuma Shuriken'].map((k) => killDots(tuning, k, true))).toEqual([0, 2, 6]);
    expect([undefined, 'Throwing Spear', 'Fuma Shuriken'].map((k) => killDots(tuning, k, false))).toEqual([0, 0, 0]);
    expect(killDots(tuning, 'Boomerang', true)).toBe(0);
  });
});

describe('the Poise pips under the HP bar (docs/plans/poise.md)', () => {
  const tuning = loadTuningData();
  const reset = secondsToTicks(tuning.fighter.poise!.resetSeconds);
  const armour = { mods: { poise: 2 } } as const;
  it('are none without armour', () => {
    expect(poiseGauge(undefined, 0, tuning)).toBeNull();
    expect(poiseGauge({ mods: undefined, poise: undefined } as never, 0, tuning)).toBeNull();
  });
  it('are full with no refill bar until a Hit is soaked', () => {
    expect(poiseGauge(armour as never, 100, tuning)).toEqual({ max: 2, left: 2, refill: null });
  });
  it('lose one per soaked Hit, the refill bar filling over resetSeconds, then are full again', () => {
    const hit = { ...armour, poise: { spent: 1, tick: 100 } } as never;
    expect(poiseGauge(hit, 100, tuning)).toEqual({ max: 2, left: 1, refill: 0 });
    expect(poiseGauge(hit, 100 + reset / 2, tuning)).toEqual({ max: 2, left: 1, refill: 0.5 });
    expect(poiseGauge(hit, 100 + reset, tuning)).toEqual({ max: 2, left: 2, refill: null });
  });
  it('flash on a break of the local Fighter only', () => {
    const e = (fighter: number, broken: boolean) => ({ type: 'Poise', fighter, point: { x: 0, y: 0, z: 0 }, left: 0, max: 2, broken }) as never;
    expect(poiseBroke([e(0, true)], 0)).toBe(true);
    expect(poiseBroke([e(0, false)], 0)).toBe(false);
    expect(poiseBroke([e(1, true)], 0)).toBe(false);
  });
});

describe("a Delver traitor's HP bar (docs/plans/delver.md, Stage 8a)", { timeout: 60_000 }, () => {
  const base = noStairsGuard(flatFloors(loadTuningData()));
  const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 2, tierRooms: [7], traitor: { ...base.delver.traitor, respawnSeconds: 1, lockSeconds: 0.5 } } };
  const start = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0], humans: 2, players: [0, 1], traitors: [{}] });

  it("is its own, on Team 1's side, once it holds a Soldier; the party's bars are the enemy's", () => {
    expect(hudTeam(start, 0)).toBe(0);
    expect(hudBarFighters(start, 1)).toEqual([1, 0]);
    // Watching: no bar of its own.
    expect(hudTeam(start, 2)).toBe(1);
    expect(hudBarFighters(start, 2)).toEqual([0, 1]);
    let m = start;
    while (m.delver!.traitors![0]!.soldier < 0 && m.duel.tick < 400) m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning);
    expect(m.delver!.traitors![0]!.soldier).toBeGreaterThanOrEqual(0);
    expect(hudTeam(m, 2)).toBe(1);
    expect(hudBarFighters(m, 2)).toEqual([2, 0, 1]);
    // The party sees no bar for it.
    expect(hudBarFighters(m, 0)).toEqual([0, 1]);
  });

  it('drops the other Players’ bars online, where their name tags show their HP; a traitor keeps the party’s', () => {
    expect(hudBarFighters(start, 0, true)).toEqual([0]);
    expect(hudBarFighters(start, 1, true)).toEqual([1]);
    expect(hudBarFighters(start, 2, true)).toEqual([0, 1]);
  });
});

describe('the HUD’s belt bar', () => {
  const tuning = loadTuningData();
  const run = (belt: (string | null)[]): MatchState => {
    const m = createMatch(tuning, { format: 'Gauntlet', arena: 'gen:greybox:4242', bestOf: 1, seed: 7, teams: [0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
    const fighters = m.duel.fighters.map((f, i) => (i === 0 ? { ...f, inventory: { ...f.inventory!, belt: belt.map((n) => (n ? gradeOneItem(n) : null)) } } : f));
    return { ...m, duel: { ...m.duel, fighters } };
  };

  it('shows each item worn on the belt with the key that uses it, empty slots left out', () => {
    const items = beltItems(run(['Health Potion', null, 'Map']), tuning, 0);
    expect(items.map((b) => [b.key, b.name])).toEqual([
      ['3', 'Health Potion'],
      ['5', 'Map'],
    ]);
    expect(items[0]!.icon).toContain('<svg');
  });

  it('gives the HP left of a part-drunk potion only', () => {
    const r = run(['Health Potion', 'Health Potion']);
    const part: MatchState = { ...r, duel: { ...r.duel, fighters: r.duel.fighters.map((f, i) => (i === 0 ? { ...f, inventory: { ...f.inventory!, belt: [{ name: 'Health Potion', grade: 1, hp: 10 }, f.inventory!.belt[1]!] } } : f)) } };
    expect(beltItems(part, tuning, 0).map((b) => b.hp)).toEqual([10, undefined]);
  });

  it('is empty with nothing on the belt, and for a Fighter with no inventory', () => {
    expect(beltItems(run([]), tuning, 0)).toEqual([]);
    expect(beltItems(run(['Map']), tuning, 1)).toEqual([]);
  });
});

describe('the Disarmed line (docs/plans/disarm.md)', () => {
  const tuning = loadTuningData();
  const m = createMatch(tuning, { bestOf: 1, seed: 1, arena: 'circle', teams: [0, 1] });
  const lost = { from: { x: 0, y: 1, z: 0 }, at: { x: 0, y: 0, z: 3 }, tick: 0 };
  const having = (extra: object): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, ...extra } : f)) } });

  it('tells the local Player alone, while its Weapon is lost and it stands', () => {
    expect(disarmedLine(m, 0)).toBeNull();
    expect(disarmedLine(having({ lost }), 0)).toBe('Disarmed! Get your weapon');
    expect(disarmedLine(having({ lost }), 1)).toBeNull();
    expect(disarmedLine(having({ lost, hp: 0 }), 0)).toBeNull();
    expect(disarmedLine({ ...having({ lost }), status: { status: 'Over', winner: 1 } as MatchState['status'] }, 0)).toBeNull();
  });
});
