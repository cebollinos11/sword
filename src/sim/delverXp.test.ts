import { describe, expect, it } from 'vitest';
import { loadTuningData, parseTuningData, parseUpgrades, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { killXp } from './delverRun';
import { hashValue } from './hash';
import { restore, snapshot } from './snapshot';
import { createMatch, stepMatch, type MatchState } from './match';
import { IDLE_INTENT, type Intent } from './intent';
import type { CrowdState } from './crowd';
import type { FighterState } from './state';
import { BOSS, ELITE, PLAIN } from './warband';
import type { TraitorState } from './delverTraitors';

const shipped = loadTuningData();
const ARENA = 'gen:greybox:4242';

describe('XP Tuning Data (data/upgrades.json)', () => {
  it('loads the repo file, and parsing its own output gives it back', () => {
    expect(shipped.upgrades.xp).toEqual({ kill: { Plain: 10, Elite: 25, Boss: 150 }, tier: [1, 2, 3] });
    expect(parseUpgrades(shipped.upgrades, shipped.delver.tiers)).toEqual(shipped.upgrades);
  });

  it('refuses a bad kill value, a tier list of the wrong length, and a bad tier factor', () => {
    const xp = (patch: object) => ({ xp: { kill: { Plain: 10, Elite: 25, Boss: 150 }, tier: [1, 2, 3], ...patch }, upgrades: [] });
    expect(() => parseUpgrades(xp({ kill: { Plain: 10, Elite: 25 } }), 3)).toThrow(/xp\.kill\.Boss/);
    expect(() => parseUpgrades(xp({ kill: { Plain: -1, Elite: 25, Boss: 1 } }), 3)).toThrow(/xp\.kill\.Plain/);
    expect(() => parseUpgrades(xp({ kill: { Plain: 1.5, Elite: 25, Boss: 1 } }), 3)).toThrow(/xp\.kill\.Plain/);
    expect(() => parseUpgrades(xp({ tier: [1, 2] }), 3)).toThrow(/one factor per tier/);
    expect(() => parseUpgrades(xp({ tier: [1, 0, 3] }), 3)).toThrow(/xp\.tier\[1\]/);
    expect(() => parseUpgrades({ upgrades: [] }, 3)).toThrow(/upgrades\.xp/);
  });

  it('is optional in raw Tuning Data (kills earn nothing)', () => {
    const { upgrades: _u, ...rest } = shipped;
    const raw = { ...rest, weapons: Object.values(shipped.weapons), motions: Object.values(shipped.motions), motionOverrides: {} };
    const parsed = parseTuningData(raw);
    expect(parsed.upgrades.xp.kill).toEqual({ Plain: 0, Elite: 0, Boss: 0 });
    expect(parsed.upgrades.upgrades).toEqual([]);
    expect(() => parseTuningData({ ...raw, upgrades: { xp: { kill: { Plain: 1, Elite: 1, Boss: 1 }, tier: [1] }, upgrades: [] } })).toThrow(/one factor per tier/);
  });
});

describe('XP earned by kills (killXp)', () => {
  // Three party Fighters (0 a Player, 1 and 2 AI allies), then enemy slots 3 to 6.
  const m = createMatch(shipped, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 1, 1, 1, 1], humans: 1, players: [0] });
  const at = (f: FighterState, soldier: number): FighterState => ({ ...f, soldier: { index: soldier, since: 0, role: 'Attack' } });
  // Soldiers 0, 1 of a plain Warband (0), 2, 3 of an elite (1), 4, 5 of the Boss Warband (2), whose Boss Soldier is 4.
  const crowd = { squad: [0, 0, 1, 1, 2, 2], warbands: { rank: [PLAIN, ELITE, BOSS] } } as unknown as CrowdState;
  const BOSS_SOLDIER = 4;
  /** The party with enemy slot 3 bound to `soldier`. */
  const bound = (soldier: number) => m.duel.fighters.map((f, i) => (i === 3 ? at(f, soldier) : f));
  const p = { x: 0, y: 0, z: 0 };
  const hit = (attacker: number, defender: number) => ({ type: 'Hit', attacker, defender, direction: 'Left', zone: 'torso', point: p, bladeSpeed: 1, head: true, heavy: false, damage: 1 }) as const;
  const death = (fighter: number) => ({ type: 'Death', fighter, cause: 'Hit' }) as const;
  const earned = (soldier: number, floor: number, by = 0) => {
    const fighters = bound(soldier);
    return killXp(shipped, m.config, floor, [hit(by, 3), death(3)], fighters, fighters, crowd, BOSS_SOLDIER, undefined).map((g) => g.amount);
  };

  it('earns a Plain, Elite, Boss escort and Boss kill its rank times its tier, on each tier', () => {
    // Floors 1, 4 and 7 are tiers 1, 2 and 3 (three Floors a tier).
    for (const [floor, factor] of [[1, 1], [4, 2], [7, 3]] as const) {
      expect(earned(0, floor), `Plain, Floor ${floor}`).toEqual([10 * factor]);
      expect(earned(2, floor), `Elite, Floor ${floor}`).toEqual([25 * factor]);
      expect(earned(5, floor), `Boss escort, Floor ${floor}`).toEqual([25 * factor]);
      expect(earned(BOSS_SOLDIER, floor), `Boss, Floor ${floor}`).toEqual([150 * factor]);
    }
  });

  it("earns for an AI ally's kill as for a Player's", () => {
    expect(earned(0, 1, 2)).toEqual([10]);
  });

  it('earns nothing for a death to no party blow, or for a Team 0 death', () => {
    const fighters = bound(0);
    const none = (events: Parameters<typeof killXp>[3]) => killXp(shipped, m.config, 1, events, fighters, fighters, crowd, BOSS_SOLDIER, undefined);
    expect(none([death(3)])).toEqual([]);
    expect(none([hit(4, 3), death(3)])).toEqual([]);
    expect(none([hit(3, 1), death(1)])).toEqual([]);
    expect(none([hit(0, 1), death(1)])).toEqual([]);
  });

  it("counts a traitor's Fighter as the Soldier of the Warband it left, and gives the fallen's place", () => {
    const tm = createMatch(shipped, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 1, 1, 1, 1], humans: 0, players: [], traitors: [0] } as never);
    const slot = tm.config.teams.length;
    const record: TraitorState = { soldier: 2, warband: 1, deaths: 0, floorDeaths: 0, taken: 1, next: 0, kills: 0 };
    const fighters = tm.duel.fighters.map((f, i) => (i === slot ? { ...f, team: 1, position: { x: 3, z: 4 }, y: 1 } : f));
    const gains = killXp(shipped, tm.config, 1, [hit(0, slot), death(slot)], fighters, fighters, crowd, BOSS_SOLDIER, [record]);
    expect(gains).toEqual([{ amount: 25, at: { x: 3, y: 1, z: 4 } }]);
  });
});

describe('XP in a Delver Run', { timeout: 60_000 }, () => {
  const base = flatFloors(shipped);
  const warbanded: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
  const start = createMatch(warbanded, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 1, 1, 1, 1], humans: 1, players: [0] });

  it('starts at 0', () => {
    expect(start.delver!.xp).toBe(0);
  });

  /** Player 0 beside a plain Soldier, which it promotes and then strikes down (the Soldier at 1 HP). Every state, and each Tick's intents. */
  const play = (): { states: MatchState[]; intents: Intent[][] } => {
    const c = start.duel.crowd!;
    const q = c.warbands!.rank.indexOf(PLAIN);
    const s = c.squad.indexOf(q);
    let m: MatchState = { ...start, duel: { ...start.duel, fighters: start.duel.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: c.x[s]! + 1.8, z: c.z[s]! }, y: f.y } : f)) } };
    const states = [m];
    const intents: Intent[][] = [];
    for (let k = 0; k < 400 && !states.some((x) => x.events.some((e) => e.type === 'XpGained')); k++) {
      const j = m.duel.fighters.findIndex((f) => f.soldier?.index === s);
      if (j >= 0 && m.duel.fighters[j]!.hp > 1) m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === j ? { ...f, hp: 1 } : f)) } };
      const me = m.duel.fighters[0]!;
      const foe = j >= 0 ? m.duel.fighters[j]! : null;
      const face = foe ? Math.atan2(foe.position.x - me.position.x, foe.position.z - me.position.z) : null;
      const gap = foe ? Math.hypot(foe.position.x - me.position.x, foe.position.z - me.position.z) : 0;
      const move = foe && gap > 2.2 ? { x: (foe.position.x - me.position.x) / gap, z: (foe.position.z - me.position.z) / gap } : { x: 0, z: 0 };
      // Press and hold the Wind-up a while, then let go: a Release; again every 40 Ticks.
      const step = m.duel.fighters.map((_, i): Intent => (i === 0 && foe ? { ...IDLE_INTENT, move, face, attack: k % 40 < 15, direction: 'Overhead' } : IDLE_INTENT));
      intents.push(step);
      states.push(stepMatch(m, step, warbanded));
      m = states.at(-1)!;
    }
    return { states, intents };
  };

  it("earns a Plain kill's XP for the party when a Player strikes down a Soldier, with XpGained, and resimulates from a snapshot", () => {
    const { states } = play();
    const last = states.at(-1)!;
    const gained = last.events.find((e) => e.type === 'XpGained');
    expect(gained, 'a kill').toBeDefined();
    expect(gained).toMatchObject({ amount: 10, total: 10 });
    expect(last.delver!.xp).toBe(10);
    // A snapshot carries it, and the same Ticks played again from one give the same states.
    const back = restore(snapshot(last));
    expect(back.delver!.xp).toBe(10);
    expect(hashValue(back)).toBe(hashValue(last));
    const again = play();
    expect(again.states.map((x) => hashValue(x))).toEqual(states.map((x) => hashValue(x)));
  });
});
