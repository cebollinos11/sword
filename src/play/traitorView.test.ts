/** What a Delver traitor sees (docs/plans/delver.md, Stage 8a): the whole Floor with no fog, its own arrow, and when it takes over next. */
import { describe, expect, it } from 'vitest';
import { loadTuningData, throwableTuning, type TuningData } from '../tuning';
import { createMatch, IDLE_INTENT, secondsToTicks, stepMatch, TICK_SECONDS, type MatchState } from '../sim';
import { traitorCards, traitorLockIn } from './traitorChoice';
import { hpSizes, pickMapSoldier, spreadMapSoldiers, traitorMapSoldiers, traitorPickStatus, type MapSoldier } from './traitorMap';
import { cardKey } from './troopChoice';
import { flatFloors } from '../sim/delver/flat.testdata';
import { floorOf } from '../sim/delver';
import { fullReveal, isRevealed, revealBits } from '../sim/delver/reveal';
import { delverMapFrame, delverMapLayout, delverMapStatus, viewReveal } from './floorMap';
import { resultTables, traitorWatchLine } from './hud';

const base = flatFloors(loadTuningData());
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 2, tierRooms: [7] } };
const m: MatchState = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0], humans: 2, players: [0, 1], traitors: [{}] });
const plan = floorOf(tuning, m.arena)!.plan;

describe("a Delver traitor's Soldiers on the Floor Map", () => {
  it('picks the nearest clickable dot within the radius, never a faint one', () => {
    const dots: MapSoldier[] = [
      { soldier: 4, bx: 0.5, by: 0.5, state: 'free', name: 'A', maxHp: 1, rarity: 'common', size: 1, prefab: 0 },
      { soldier: 9, bx: 0.52, by: 0.5, state: 'seen', name: 'A', maxHp: 1, rarity: 'common', size: 1, prefab: 0 },
      { soldier: 2, bx: 0.6, by: 0.5, state: 'chosen', name: 'A', maxHp: 1, rarity: 'common', size: 1, prefab: 0 },
      { soldier: 7, bx: 0.3, by: 0.3, state: 'lost', name: 'A', maxHp: 1, rarity: 'common', size: 1, prefab: 0 },
    ];
    expect(pickMapSoldier(dots, 0.515, 0.5, 0.04)).toBe(4);
    expect(pickMapSoldier(dots, 0.59, 0.5, 0.04)).toBe(2);
    expect(pickMapSoldier(dots, 0.3, 0.3, 0.04)).toBe(-1);
    expect(pickMapSoldier(dots, 0.9, 0.9, 0.04)).toBe(-1);
  });

  it('sizes each dot by its max HP in thirds of the range of them on a log scale; one value, all middling', () => {
    expect(hpSizes([30, 30, 30])).toEqual([1, 1, 1]);
    expect(hpSizes([])).toEqual([]);
    // 30 to 300 on a log scale: thirds at about 65 and 139.
    expect(hpSizes([30, 60, 70, 130, 150, 300])).toEqual([0, 0, 1, 1, 2, 2]);
    // One much tougher Soldier leaves the rest not all small.
    expect(hpSizes([40, 50, 60, 70, 90, 250])).toEqual([0, 0, 0, 0, 1, 2]);
  });

  it('spreads each group of close dots into a grid round its centre, each at least the gap apart; a lone dot stays', () => {
    const dot = (soldier: number, bx: number, by: number): MapSoldier => ({ soldier, bx, by, state: 'free', name: 'A', maxHp: 1, rarity: 'common', size: 1, prefab: 0 });
    const gap = 0.04;
    // Five stacked on one spot (and one joined through a neighbour), and one alone.
    const dots = [dot(5, 0.5, 0.5), dot(1, 0.5, 0.5), dot(3, 0.501, 0.5), dot(4, 0.5, 0.501), dot(2, 0.52, 0.5), dot(9, 0.1, 0.1)];
    const out = spreadMapSoldiers(dots, gap);
    expect(out.map((d) => d.soldier)).toEqual(dots.map((d) => d.soldier));
    expect(out[5]).toEqual(dots[5]);
    const group = out.slice(0, 5);
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) expect(Math.hypot(group[i]!.bx - group[j]!.bx, group[i]!.by - group[j]!.by)).toBeGreaterThanOrEqual(gap - 1e-9);
    // Round the group's centre.
    const mean = (k: 'bx' | 'by', l: readonly MapSoldier[]) => l.reduce((s, d) => s + d[k], 0) / l.length;
    expect(mean('bx', group)).toBeCloseTo(mean('bx', dots.slice(0, 5)));
    // Each now its own to click.
    group.forEach((d) => expect(pickMapSoldier(out, d.bx, d.by, gap / 2)).toBe(d.soldier));
  });
});

describe("a Delver traitor's view", () => {
  it('reveals every Hall and Passage, and nothing past them', () => {
    const all = fullReveal(plan);
    for (let b = 0; b < revealBits(plan); b++) expect(isRevealed(all, b), `bit ${b}`).toBe(true);
    expect(isRevealed(all, revealBits(plan))).toBe(false);
    expect(fullReveal({ halls: new Array(32), passages: [] })).toEqual([0xffff_ffff]);
  });

  it('shows the traitor the whole Floor and the party only what it has revealed', () => {
    expect(viewReveal(m, plan, 2)).toEqual(fullReveal(plan));
    expect(viewReveal(m, plan, 0)).toBe(m.delver!.revealed);
  });

  it("draws the traitor's own arrow on its Floor Map once it plays a Soldier, and the party's", () => {
    const fighters = m.duel.fighters.map((f, i) => (i === 2 ? { ...f, benched: undefined, hp: 50 } : f));
    const layout = delverMapLayout(plan, fullReveal(plan), fighters, 2, delverMapStatus(m, plan));
    expect(layout.arrows.map((a) => [a.fighter, a.me])).toEqual([[0, false], [1, false], [2, true]]);
    // The party sees no arrow for it.
    expect(delverMapLayout(plan, fullReveal(plan), fighters, 0, delverMapStatus(m, plan)).arrows.map((a) => a.fighter)).toEqual([0, 1]);
  });

  it('tells a watching traitor when it takes over, and nobody else anything', () => {
    const next = m.delver!.traitors![0]!.next;
    expect(traitorWatchLine(m, 2)).toBe(`Taking over a Soldier in ${Math.ceil(next * TICK_SECONDS)} s`);
    expect(traitorWatchLine(m, 0)).toBeNull();
    const late = { ...m, duel: { ...m.duel, tick: next + 5 } };
    expect(traitorWatchLine(late, 2)).toBe('Looking for a Soldier out of sight…');
    expect(resultTables({ traitors: [{ name: 'T', kills: 1, deaths: 2 }] })).toEqual([{ head: ['Traitor', 'Deaths', 'Player kills'], rows: [['T', 2, 1]] }]);
    expect(resultTables({ players: [{ name: 'A', kills: 12, bosses: 1, revived: 2, friendlyHits: 3 }], traitors: [] })).toEqual([{ head: ['', 'Enemies killed', 'Bosses killed', 'Times revived', 'Friendly hits'], rows: [['A', 12, 1, 2, 3]] }]);
    expect(resultTables({})).toEqual([]);
  });
});

describe("a Delver traitor's choice of what it comes back as", () => {
  const short: TuningData = { ...tuning, delver: { ...tuning.delver, traitor: { ...tuning.delver.traitor, respawnSeconds: 1, lockSeconds: 0.5 } } };
  const start = createMatch(short, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0], humans: 2, players: [0, 1], traitors: [{}] });
  const step = (x: MatchState, troop?: number) => stepMatch(x, x.duel.fighters.map((_, i) => (i === 2 && troop !== undefined ? { ...IDLE_INTENT, troop } : IDLE_INTENT)), short);

  it('shows the traitor every Soldier it could take on its map, red where it may choose one, the one chosen gold; none to the party, none once locked in', () => {
    const plan = floorOf(short, start.arena)!.plan;
    const frame = delverMapFrame(plan, viewReveal(start, plan, 2))!;
    expect(traitorMapSoldiers(start, 0, short, frame)).toEqual([]);
    const dots = traitorMapSoldiers(start, 2, short, frame);
    expect(dots.length).toBeGreaterThan(0);
    dots.forEach((d) => {
      expect(d.bx).toBeGreaterThanOrEqual(0);
      expect(d.bx).toBeLessThanOrEqual(1);
      expect(d.by).toBeGreaterThanOrEqual(0);
      expect(d.by).toBeLessThanOrEqual(1);
    });
    dots.forEach((d) => {
      expect(d.maxHp).toBeGreaterThan(0);
      expect(['common', 'uncommon', 'rare']).toContain(d.rarity);
      expect(short.delver.troops.find((p) => p.name === d.name)?.rarity ?? 'common').toBe(d.rarity);
    });
    expect(dots.map((d) => d.size)).toEqual(hpSizes(dots.map((d) => d.maxHp)));
    const free = dots.filter((d) => d.state === 'free');
    expect(free.length).toBeGreaterThan(0);
    const s = free[0]!.soldier;
    // Clicked: gold at once (before the Match holds it), and once it does.
    expect(traitorMapSoldiers(start, 2, short, frame, s).find((d) => d.soldier === s)!.state).toBe('chosen');
    let m = stepMatch(start, start.duel.fighters.map((_, i) => (i === 2 ? { ...IDLE_INTENT, soldier: s } : IDLE_INTENT)), short);
    expect(m.delver!.traitors![0]!.chosen).toBe(s);
    expect(traitorMapSoldiers(m, 2, short, frame).find((d) => d.soldier === s)!.state).toBe('chosen');
    expect(pickMapSoldier(dots, free[0]!.bx, free[0]!.by, 0.01)).toBe(s);
    const lock = m.delver!.traitors![0]!.next - secondsToTicks(0.5);
    while (m.duel.tick < lock) m = step(m);
    expect(traitorMapSoldiers(m, 2, short, frame)).toEqual([]);
  });

  it('tells the traitor on its map what it will take over and when that locks in; nothing once locked in, nothing to the party', () => {
    const at = (x: MatchState, soldier?: number, troop?: number) =>
      stepMatch(x, x.duel.fighters.map((_, i) => (i === 2 ? { ...IDLE_INTENT, ...(soldier === undefined ? {} : { soldier }), ...(troop === undefined ? {} : { troop }) } : IDLE_INTENT)), short);
    expect(traitorPickStatus(start, 0, short)).toBeNull();
    const lockAt = start.delver!.traitors![0]!.next - secondsToTicks(0.5);
    const secs = (x: MatchState) => Math.max(1, Math.ceil((lockAt - x.duel.tick) * TICK_SECONDS));
    expect(traitorPickStatus(start, 2, short)).toBe(`Your pick: any Soldier · locks in ${secs(start)} s`);
    const types = traitorCards(start, 2, short)!.slice(0, -1);
    let m = at(start, undefined, types[0]!.troop);
    expect(traitorPickStatus(m, 2, short)).toBe(`Your pick: the nearest ${types[0]!.name} · locks in ${secs(m)} s`);
    const plan = floorOf(short, m.arena)!.plan;
    const dot = traitorMapSoldiers(m, 2, short, delverMapFrame(plan, viewReveal(m, plan, 2))!).find((d) => d.state === 'free')!;
    m = at(m, dot.soldier);
    expect(traitorPickStatus(m, 2, short)).toBe(`Your pick: ${dot.name} · ${dot.maxHp} HP · locks in ${secs(m)} s`);
    while (m.duel.tick < lockAt) m = step(m);
    expect(traitorPickStatus(m, 2, short)).toBeNull();
  });

  it("offers its Floor's enemy types and Any, to the traitor only, until its Soldier is locked in", () => {
    expect(traitorCards(start, 0, short)).toBeNull();
    const cards = traitorCards(start, 2, short)!;
    expect(cards.at(-1)).toMatchObject({ key: '0', troop: -1, name: 'Any', chosen: true });
    // Only the types with a Soldier left to take.
    cards.forEach((c) => expect(c.left).toBeGreaterThan(0));
    const types = cards.slice(0, -1);
    expect(types.length).toBeGreaterThan(0);
    types.forEach((c, i) => expect(c).toMatchObject({ key: String(i + 1), name: short.delver.troops[c.troop]!.name, chosen: false }));
    expect(cards.at(-1)!.left).toBe(types.reduce((a, c) => a + c.left, 0));
    // Each type shows the Throwable (when it carries one) and max HP of the Soldier of it the traitor would take; Any shows none.
    types.forEach((c) => {
      const carried = short.delver.troops[c.troop]!.variants[0]!.throwable;
      expect(c.throwable).toBe(carried === undefined ? undefined : throwableTuning(short, carried).look);
      expect(c.maxHp).toBeGreaterThan(0);
    });
    expect(cards.at(-1)!.throwable).toBeUndefined();
    expect(cards.at(-1)!.maxHp).toBeUndefined();
    expect(cardKey('Digit1', cards)).toBe(types[0]);
    expect(cardKey('Numpad0', cards)).toBe(cards.at(-1));
    expect(cardKey('KeyQ', cards)).toBeUndefined();
    // Chosen: its card is marked.
    let m = step(start, types[0]!.troop);
    expect(traitorCards(m, 2, short)!.find((c) => c.chosen)!.troop).toBe(types[0]!.troop);
    expect(traitorLockIn(m, 2, short)).toBeNull();
    // Locked in: no cards, the Soldier marked with the takeover's progress.
    const lock = m.delver!.traitors![0]!.next - secondsToTicks(0.5);
    while (m.duel.tick < lock) m = step(m);
    expect(traitorCards(m, 2, short)).toBeNull();
    const locked = traitorLockIn(m, 2, short)!;
    expect(locked.soldier).toBe(m.delver!.traitors![0]!.target);
    expect(locked.progress).toBe(0);
    expect(traitorLockIn(m, 2, short, 1)!.progress).toBeCloseTo(1 / secondsToTicks(0.5));
    // Taken over: nothing more until it falls.
    while (m.delver!.traitors![0]!.soldier < 0) m = step(m);
    expect(traitorLockIn(m, 2, short)).toBeNull();
    expect(traitorCards(m, 2, short)).toBeNull();
  });
});
