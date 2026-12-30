import { describe, expect, it } from 'vitest';
import { destroyXp, loadTuningData, parseTuningData, parseUpgrades, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { buyRefusal, floorDuel, killXp, type KillTick } from './delverRun';
import { floorOf } from './delver/world';
import { addItem, holdInventory, inventoryMods, slotSizes, startingInventory, upgradeEffects, withStartingRelics, xpSpent, type Inventory } from './inventory';
import { foldMods, scaleEffects } from './mods';
import { hashValue } from './hash';
import { restore, snapshot } from './snapshot';
import { createMatch, stepMatch, takeOverFighter, type MatchState } from './match';
import { IDLE_INTENT, type Intent } from './intent';
import type { CrowdState } from './crowd';
import type { FighterState } from './state';
import { BOSS, ELITE, PLAIN } from './warband';
import type { TraitorState } from './delverTraitors';

const shipped = loadTuningData();
const ARENA = 'gen:greybox:4242';

describe('XP Tuning Data (data/upgrades.json)', () => {
  it('loads the repo file, and parsing its own output gives it back', () => {
    expect(shipped.upgrades.xp).toEqual({ kill: { Plain: 10, Elite: 25, Boss: 100 }, tier: [1, 2, 3], destroy: [8, 16, 32] });
    expect(parseUpgrades(shipped.upgrades, shipped.delver.tiers)).toEqual(shipped.upgrades);
  });

  it('refuses a bad kill value, a tier list of the wrong length, a bad tier factor and a bad destroy value', () => {
    const xp = (patch: object) => ({ xp: { kill: { Plain: 10, Elite: 25, Boss: 150 }, tier: [1, 2, 3], destroy: [1, 2, 3], ...patch }, upgrades: [] });
    expect(() => parseUpgrades(xp({ destroy: [] }), 3)).toThrow(/xp\.destroy must have at least one value/);
    // Any length: Grades are unbounded, and the last value is reused past the table (`destroyXp`).
    expect(parseUpgrades(xp({ destroy: [1, 2] }), 3).xp.destroy).toEqual([1, 2]);
    expect([1, 2, 3, 4, 50].map((g) => destroyXp({ destroy: [8, 16, 32] }, g))).toEqual([8, 16, 32, 32, 32]);
    expect(() => parseUpgrades(xp({ destroy: [-1, 2, 3] }), 3)).toThrow(/xp\.destroy\[0\]/);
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
    return killXp(shipped, m.config, { floor, events: [hit(by, 3), death(3)], before: fighters, after: fighters, crowd, boss: BOSS_SOLDIER, traitors: undefined }).map((g) => g.amount);
  };

  it('earns a Plain, Elite, Boss escort and Boss kill its rank times its tier, on each tier', () => {
    // Floors 1, 4 and 7 are tiers 1, 2 and 3 (three Floors a tier).
    const { kill, tier } = shipped.upgrades.xp;
    for (const [floor, factor] of [[1, tier[0]!], [4, tier[1]!], [7, tier[2]!]] as const) {
      expect(earned(0, floor), `Plain, Floor ${floor}`).toEqual([kill.Plain * factor]);
      expect(earned(2, floor), `Elite, Floor ${floor}`).toEqual([kill.Elite * factor]);
      expect(earned(5, floor), `Boss escort, Floor ${floor}`).toEqual([kill.Elite * factor]);
      expect(earned(BOSS_SOLDIER, floor), `Boss, Floor ${floor}`).toEqual([kill.Boss * factor]);
    }
  });

  it("earns for an AI ally's kill as for a Player's", () => {
    expect(earned(0, 1, 2)).toEqual([10]);
  });

  it('earns nothing for a death to no party blow, or for a Team 0 death', () => {
    const fighters = bound(0);
    const none = (events: KillTick['events']) => killXp(shipped, m.config, { floor: 1, events, before: fighters, after: fighters, crowd, boss: BOSS_SOLDIER, traitors: undefined });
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
    const gains = killXp(shipped, tm.config, { floor: 1, events: [hit(0, slot), death(slot)], before: fighters, after: fighters, crowd, boss: BOSS_SOLDIER, traitors: [record] });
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
    let m: MatchState = { ...start, duel: { ...start.duel, fighters: start.duel.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: c.x[s]! + 1.5, z: c.z[s]! }, y: f.y } : f)) } };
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

describe('the Upgrades Tuning Data', () => {
  const one = (patch: object) => ({ xp: shipped.upgrades.xp, upgrades: [{ name: 'Edge', effect: 'damage', perRank: 0.1, costs: [10, 20], ...patch }] });

  it('loads the nine Upgrades in file order', () => {
    expect(shipped.upgrades.upgrades.map((u) => [u.name, u.slot ?? u.effect, u.perRank, u.costs.length])).toEqual([
      ['Relic Slot', 'relics', 1, 2],
      ['Pack Slot', 'bag', 1, 3],
      ['Strength', 'damage', 0.1, 5],
      ['Toughness', 'damageTaken', 0.1, 4],
      ['Vigour', 'maxHp', 0.1, 5],
      ['Dagger Belt', 'daggers', 1, 3],
      ['Bloodthirst', 'healOnKill', 5, 3],
      ['Fury', 'rageGain', 0.15, 4],
      ['Special Power', 'specialPower', 0.15, 3],
    ]);
  });

  it('refuses bad costs, a Weapon slot, a fractional slot or count, a pace effect, a factor that reaches 0, both or neither of slot and effect, and a duplicate', () => {
    expect(() => parseUpgrades(one({ costs: [10, 10] }), 3)).toThrow(/strictly rise/);
    expect(() => parseUpgrades(one({ costs: [10, 5] }), 3)).toThrow(/strictly rise/);
    expect(() => parseUpgrades(one({ costs: [0] }), 3)).toThrow(/costs\[0\]/);
    expect(() => parseUpgrades(one({ costs: [1.5] }), 3)).toThrow(/costs\[0\]/);
    expect(() => parseUpgrades(one({ costs: [] }), 3)).toThrow(/at least one rank/);
    expect(() => parseUpgrades(one({ effect: undefined, slot: 'weapons', perRank: 1 }), 3)).toThrow(/Weapon slots/);
    expect(() => parseUpgrades(one({ effect: undefined, slot: 'relics', perRank: 1.5 }), 3)).toThrow(/whole number of slots/);
    expect(() => parseUpgrades(one({ effect: 'daggers', perRank: 0.5 }), 3)).toThrow(/whole number for "daggers"/);
    expect(() => parseUpgrades(one({ effect: 'walkSpeed' }), 3)).toThrow(/pace/);
    expect(() => parseUpgrades(one({ effect: 'windUp' }), 3)).toThrow(/pace/);
    expect(() => parseUpgrades(one({ effect: 'damageTaken', perRank: 0.5 }), 3)).not.toThrow();
    expect(() => parseUpgrades(one({ effect: 'damageTaken', perRank: 1 }), 3)).toThrow(/above 0/);
    expect(() => parseUpgrades(one({ effect: 'fly' }), 3)).toThrow(/effect must be one of/);
    expect(() => parseUpgrades(one({ slot: 'relics' }), 3)).toThrow(/exactly one of slot and effect/);
    expect(() => parseUpgrades(one({ effect: undefined }), 3)).toThrow(/exactly one of slot and effect/);
    expect(() => parseUpgrades(one({ perRank: 0 }), 3)).toThrow(/perRank/);
    const twice = one({});
    expect(() => parseUpgrades({ ...twice, upgrades: [...twice.upgrades, ...twice.upgrades] }, 3)).toThrow(/duplicate Upgrade "Edge"/);
  });
});

describe("an Upgrade's fold (upgradeEffects, slotSizes, inventoryMods)", () => {
  const names = shipped.upgrades.upgrades.map((u) => u.name);
  const at = (name: string, rank: number): Inventory => ({ ...startingInventory('Arming Sword'), upgrades: names.map((n) => (n === name ? rank : 0)) });

  it('gives each Upgrade nothing at rank 0, one rank at rank 1, and its whole at its max', () => {
    for (const name of names) expect(upgradeEffects(shipped, at(name, 0)), name).toEqual({});
    expect(upgradeEffects(shipped, at('Strength', 1))).toEqual({ damage: 1.1 });
    expect(upgradeEffects(shipped, at('Strength', 5))).toEqual({ damage: 1 + 0.1 * 5 });
    expect(upgradeEffects(shipped, at('Toughness', 1))).toEqual({ damageTaken: 0.9 });
    expect(upgradeEffects(shipped, at('Toughness', 4))).toEqual({ damageTaken: 0.9 * 0.9 * 0.9 * 0.9 });
    expect(upgradeEffects(shipped, at('Vigour', 1))).toEqual({ maxHp: 0.1 });
    expect(upgradeEffects(shipped, at('Vigour', 5))).toEqual({ maxHp: 0.1 * 5 });
    expect(upgradeEffects(shipped, at('Dagger Belt', 1))).toEqual({ daggers: 1 });
    expect(upgradeEffects(shipped, at('Dagger Belt', 3))).toEqual({ daggers: 3 });
    expect(upgradeEffects(shipped, at('Bloodthirst', 1))).toEqual({ healOnKill: 5 });
    expect(upgradeEffects(shipped, at('Bloodthirst', 3))).toEqual({ healOnKill: 15 });
    expect(upgradeEffects(shipped, at('Fury', 4))).toEqual({ rageGain: 1 + 0.15 * 4 });
    expect(upgradeEffects(shipped, at('Special Power', 3))).toEqual({ specialPower: 1 + 0.15 * 3 });
    // The slot Upgrades change no effect: they change the slot sizes.
    expect(upgradeEffects(shipped, at('Relic Slot', 2))).toEqual({});
    const base = shipped.dungeon.inventory;
    expect(slotSizes(shipped, at('Relic Slot', 0))).toEqual(base);
    expect(slotSizes(shipped, at('Relic Slot', 1))).toEqual({ ...base, relics: base.relics + 1 });
    expect(slotSizes(shipped, at('Relic Slot', 2))).toEqual({ ...base, relics: 5 });
    expect(slotSizes(shipped, at('Pack Slot', 3))).toEqual({ ...base, bag: 11 });
    expect(slotSizes(shipped, startingInventory('Arming Sword'))).toBe(base);
  });

  it('never lets Toughness reach 0', () => {
    const t = upgradeEffects(shipped, at('Toughness', 4)).damageTaken!;
    expect(t).toBeGreaterThan(0.6);
    expect(t).toBeLessThan(0.7);
  });

  it('folds an inventory with no Upgrades (or every rank 0) bit-for-bit as before them, and an Upgrade last', () => {
    const inv: Inventory = { ...withStartingRelics(startingInventory('Arming Sword'), [shipped.relics[0]!.name, shipped.relics[1]!.name], shipped), weapons: [{ name: 'Arming Sword', grade: 2 }] };
    const { effectStep, damageStep } = shipped.dungeon.loot.grade;
    const before = foldMods([...inv.relics.map((item) => ({ effects: shipped.relics.find((r) => r.name === item!.name)!.effects })), { effects: scaleEffects(shipped.weapons['Arming Sword']!.loot?.effects ?? {}, 1 + effectStep) }, { effects: { damage: 1 + damageStep } }]);
    expect(inventoryMods(shipped, inv)).toEqual(before);
    expect(hashValue(inventoryMods(shipped, { ...inv, upgrades: names.map(() => 0) }))).toBe(hashValue(before));
    const strong = inventoryMods(shipped, { ...inv, upgrades: names.map((n) => (n === 'Strength' ? 2 : 0)) });
    expect(strong.damage).toBe(before.damage * 1.2);
  });
});

describe('buying an Upgrade at a fire', { timeout: 60_000 }, () => {
  const base = flatFloors(shipped);
  const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
  const names = tuning.upgrades.upgrades.map((u) => u.name);
  const K = (name: string): number => names.indexOf(name);
  const STRENGTH = K('Strength');
  // Players 0 and 1, an AI ally 2.
  const start = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 1, 1, 1, 1], humans: 2, players: [0, 1] });
  const plan = floorOf(tuning, start.arena)!.plan;
  const fire = plan.markers.fires[0]!;
  const withXp = (m: MatchState, xp: number): MatchState => ({ ...m, delver: { ...m.delver!, xp } });
  const edit = (m: MatchState, i: number, f: (x: FighterState) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((x, k) => (k === i ? f(x) : x)) } });
  const atFire = (m: MatchState, i: number, dx = 0): MatchState => edit(m, i, (f) => ({ ...f, position: { x: fire.x + dx, z: fire.z }, y: fire.y }));
  /** `m` stepped once, Fighter `i` sending `intent` on top of idle. */
  const tick = (m: MatchState, i: number, intent: Partial<Intent>): MatchState => stepMatch(m, m.duel.fighters.map((_, k) => (k === i ? { ...IDLE_INTENT, ...intent } : IDLE_INTENT)), tuning);
  const ready = withXp(atFire(start, 0), 1000);
  const ranks = (m: MatchState, i = 0) => m.duel.fighters[i]!.inventory!.upgrades;

  it('has a fire on the test Floor', () => {
    expect(plan.markers.fires.length).toBeGreaterThan(0);
  });

  it('is accepted at a fire, twice in a row, spending the XP of each rank', () => {
    let m = tick(ready, 0, { buy: STRENGTH });
    expect(ranks(m)![STRENGTH]).toBe(1);
    expect(m.events).toContainEqual({ type: 'UpgradeBought', fighter: 0, upgrade: STRENGTH, rank: 1, cost: 100 });
    expect(m.duel.fighters[0]!.mods?.damage).toBeCloseTo(1.1, 12);
    m = tick(m, 0, { buy: STRENGTH });
    expect(ranks(m)![STRENGTH]).toBe(2);
    expect(xpSpent(tuning, m.duel.fighters[0]!.inventory!)).toBe(260);
    // The Run's XP is untouched: the balance is it less what was spent.
    expect(m.delver!.xp).toBe(1000);
    // Walking away and coming back, it buys again on the same Floor.
    m = tick(atFire(m, 0, 30), 0, {});
    m = tick(atFire(m, 0), 0, { buy: STRENGTH });
    expect(ranks(m)![STRENGTH]).toBe(3);
  });

  it('is refused away from a fire, mid-Attack, short of XP, maxed, by an AI ally and by an away Player', () => {
    const refused = (m: MatchState, i: number, intent: Partial<Intent>) => {
      const r = tick(m, i, intent);
      expect(r.events.filter((e) => e.type === 'UpgradeBought')).toEqual([]);
      return r;
    };
    expect(ranks(refused(withXp(start, 1000), 0, { buy: STRENGTH }))).toBeUndefined();
    expect(ranks(refused(ready, 0, { buy: STRENGTH, attack: true }))).toBeUndefined();
    expect(ranks(refused(withXp(ready, 99), 0, { buy: STRENGTH }))).toBeUndefined();
    expect(ranks(refused(ready, 0, { buy: 99 }))).toBeUndefined();
    refused(withXp(atFire(start, 2), 1000), 2, { buy: STRENGTH });
    refused(withXp(atFire(takeOverFighter(start, 1), 1), 1000), 1, { buy: STRENGTH });
    // Maxed: Relic Slot has two ranks.
    let m = withXp(ready, 2000);
    m = tick(m, 0, { buy: K('Relic Slot') });
    m = tick(m, 0, { buy: K('Relic Slot') });
    expect(ranks(m)![K('Relic Slot')]).toBe(2);
    expect(ranks(refused(m, 0, { buy: K('Relic Slot') }))![K('Relic Slot')]).toBe(2);
  });

  it('says why (buyRefusal): in the air, fallen, maxed, short of XP, away from a fire, and while Descending', () => {
    const run = ready.delver!;
    const fighters = ready.duel.fighters;
    const why = (f: (x: FighterState) => FighterState, r: Partial<typeof run> = {}, k = STRENGTH, i = 0) =>
      buyRefusal(tuning, ready.config, { ...run, ...r }, plan, fighters.map((x, n) => (n === i ? f(x) : x)), i, k);
    const same = (f: FighterState) => f;
    expect(why(same)).toBeNull();
    expect(why((f) => ({ ...f, air: {} as never }))).toBe('busy');
    expect(why((f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }))).toBe('busy');
    expect(why((f) => ({ ...f, position: { x: fire.x + 30, z: fire.z } }))).toBe('fire');
    expect(why(same, { xp: 99 })).toBe('xp');
    expect(why((f) => ({ ...f, inventory: { ...f.inventory!, upgrades: names.map((n) => (n === 'Strength' ? 5 : 0)) } }))).toBe('maxed');
    expect(why(same, { phase: 'Descending' })).toBe('phase');
    expect(why(same, { away: [0] })).toBe('player');
    expect(why(same, {}, STRENGTH, 2)).toBe('player');
    expect(why(same, {}, -1)).toBe('upgrade');
  });

  it('Vigour heals the max HP it adds, and Dagger Belt gives its dagger at once', () => {
    // (The fire's own heal already taken, so only Vigour heals.)
    const rested = { ...ready, delver: { ...ready.delver!, restUsed: ready.delver!.restUsed.map((u) => ({ ...u, healed: [0, 1] })) } };
    const hurt = edit(rested, 0, (f) => ({ ...f, hp: 40 }));
    const m = tick(hurt, 0, { buy: K('Vigour') });
    const f = m.duel.fighters[0]!;
    expect(f.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.1, 9);
    expect(f.hp).toBeCloseTo(40 + tuning.fighter.maxHp * 0.1, 9);
    const daggers = ready.duel.fighters[0]!.daggers;
    expect(tick(ready, 0, { buy: K('Dagger Belt') }).duel.fighters[0]!.daggers).toBe(daggers + 1);
  });

  it('Relic Slot lets a 4th Relic equip, and Pack Slot lets one more item be taken', () => {
    const relics = tuning.relics.slice(0, 4).map((r) => r.name);
    const toRelic = { from: { kind: 'bag', slot: 0 }, to: { kind: 'relic', slot: 3 } } as const;
    let m = edit(withXp(ready, 2000), 0, (f) => holdInventory(f, withStartingRelics(f.inventory!, relics, tuning), tuning));
    expect(m.duel.fighters[0]!.inventory!.relics).toHaveLength(3);
    m = tick(m, 0, { place: toRelic });
    expect(m.duel.fighters[0]!.inventory!.relics).toHaveLength(3);
    m = tick(m, 0, { buy: K('Relic Slot') });
    m = tick(m, 0, { place: toRelic });
    expect(m.duel.fighters[0]!.inventory!.relics).toHaveLength(4);
    expect(m.duel.fighters[0]!.inventory!.bag).toEqual([]);

    const { relics: r, bag } = tuning.dungeon.inventory;
    const names = Array.from({ length: r + bag }, (_, k) => tuning.relics[k % tuning.relics.length]!.name);
    const full = withStartingRelics(startingInventory('Arming Sword'), names, tuning);
    const more = { kind: 'relic', item: { name: names[0]!, grade: 1 } } as const;
    expect(addItem(full, more, slotSizes(tuning, full))).toBeNull();
    const packed = { ...full, upgrades: tuning.upgrades.upgrades.map((u) => (u.name === 'Pack Slot' ? 1 : 0)) };
    expect(addItem(packed, more, slotSizes(tuning, packed))?.bag).toHaveLength(bag + 1);
  });

  it('keeps its Upgrades on the next Floor', () => {
    const m = tick(ready, 0, { buy: K('Vigour') });
    const next = floorDuel(tuning, m.config, 2, m.duel, m.duel.rng);
    expect(next.fighters[0]!.inventory!.upgrades).toEqual(ranks(m));
    expect(next.fighters[0]!.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.1, 9);
  });

  it('re-simulates a buy from a snapshot taken before it', () => {
    const play = (from: MatchState, n: number): MatchState[] => {
      const out = [from];
      for (let k = 0; k < n; k++) out.push(tick(out.at(-1)!, 0, k === 3 || k === 4 ? { buy: STRENGTH } : {}));
      return out;
    };
    const one = play(ready, 8);
    expect(ranks(one.at(-1)!)![STRENGTH]).toBe(2);
    const again = play(restore(snapshot(ready)), 8);
    expect(again.map((x) => hashValue(x))).toEqual(one.map((x) => hashValue(x)));
  });
});
