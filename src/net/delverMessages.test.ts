/**
 * Peer message validation for a Delver Run (docs/plans/delver.md, Stage 2 follow-up): its Match options, and its state in a resync. A Delver Run is a Gauntlet
 * whose `run` is null, whose `delver` is the Floor's progress, and whose Duel names the Floor (`duel.delver`) in place of a Hall.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, MAX_SQUAD_PLACES, MAX_TROOPS, type TuningData } from '../tuning';
import { companionSlot, createMatch, IDLE_INTENT, MAX_TEAM_SIZE, runSeed, stepMatch, takeOverFighter, type MatchState } from '../sim';
import { FLOOR_DIFFICULTY, lineupAis, lineupMatch, type Lineup } from '../controllers';
import { floorArenaName } from '../sim/delver/world';
import { arenaTuning, floorOf, warbandPools, warbandsFit } from '../sim/delver';
import type { CrowdState } from '../sim';
import { PATROL, WANDER_SPOTS } from '../sim/warband';
import { isCompanionAiMemory, MAX_FLOOR_TROOPS, parseNetMessage, PROTOCOL_VERSION, readNetMessage } from './messages';
import { fullFloors } from '../sim/delver/flat.testdata';

// Full-length Floors (`fullFloors`, issue #135's tierRooms off): the cases below are written against 20-Hall Floors.
const tuning = fullFloors(loadTuningData());
const RUN = 'gen:greybox:4242';
const lineup: Lineup = [
  { team: 0, pilot: { kind: 'Player', player: 0 } },
  { team: 0, pilot: { kind: 'Player', player: 1 } },
  ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } }) as const),
];
const OPTIONS = { bestOf: 1, arena: RUN, seed: 3, format: 'Gauntlet' as const };
const hello = (match: unknown) => ({ type: 'hello', protocol: 1, tuningHash: 'abcd1234', match, lineup, weapons: ['Halberd', 'Halberd'], player: 1 });
const resync = (state: unknown, ai: unknown[] = []) => ({ type: 'resync', tick: 40, state, ai, streams: [{ player: 0, from: 38, intents: [IDLE_INTENT, IDLE_INTENT, IDLE_INTENT] }] });

/** A real Delver Run `ticks` Ticks in, with its AIs' memory, as the host would send it in a resync. */
function delverResync(ticks: number): { state: MatchState; ai: unknown[] } {
  const ais = lineupAis(tuning, lineup, 'Gauntlet', OPTIONS);
  let m = createMatch(tuning, lineupMatch(tuning, lineup, ['Halberd', 'Halberd'], OPTIONS));
  for (let t = 0; t < ticks; t++) m = stepMatch(m, lineup.map((s, i) => (s.pilot.kind === 'AI' ? ais[i]!.intent(m.duel, i) : IDLE_INTENT)), tuning);
  return JSON.parse(JSON.stringify({ state: m, ai: ais.map((a) => a?.save?.() ?? null) })) as { state: MatchState; ai: unknown[] };
}

/** Doors shut, opening into the Hall, and left open by the party. */
const DOORS = [{ ticks: 0, way: 1 }, { ticks: -5, way: -1 }, { ticks: 120, way: 1, party: true }];

describe('Peer message validation: a Delver Run', () => {
  it('is protocol 119', () => {
    expect(PROTOCOL_VERSION).toBe(119);
  });

  it("accepts a Run's start message, and refuses one on a dev start Floor, with no human outside a Run, or a Run on a hand-made Arena", () => {
    for (const match of [OPTIONS, { ...OPTIONS, humans: 2 }, { ...OPTIONS, humans: 0 }]) expect(parseNetMessage(hello(match)), JSON.stringify(match)).toEqual(hello(match));
    for (const match of [
      { ...OPTIONS, arena: 'library' },
      { ...OPTIONS, delverStart: 2 },
      { ...OPTIONS, format: 'Duels', humans: 0 },
      { bestOf: 1, arena: RUN, humans: 0 },
    ]) {
      expect(parseNetMessage(hello(match)), JSON.stringify(match)).toBeNull();
    }
  });

  it('refuses a dev start Floor in Match options and in a resynced config', () => {
    expect(parseNetMessage(hello({ ...OPTIONS, delverStart: 2 }))).toBeNull();
    const { state, ai } = delverResync(0);
    const m = resync({ ...state, config: { ...state.config, delverStart: 1 } }, ai);
    expect(parseNetMessage(m)).toBeNull();
  });

  it("carries a Delver Run's state at Tick 0 and some Ticks in through a resync", () => {
    for (const ticks of [0, 1, 40, 200]) {
      const { state, ai } = delverResync(ticks);
      expect('run' in state, `run @${ticks}`).toBe(false);
      expect(state.delver).toMatchObject({ floor: 1, phase: 'Exploring' });
      expect(state.duel.delver).toMatchObject({ floor: 1, phase: 'Exploring' });
      expect('hall' in state.duel).toBe(false);
      const m = resync(state, ai);
      expect(parseNetMessage(m), `@${ticks}`).toEqual(m);
    }
  });

  it("carries a Delver Run's later states: Descending, a deeper Floor, spent fires, pickups and an AI Takeover", () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    const at = { x: 1, y: 0, z: 2 };
    const pickups = [
      { id: 0, owner: null, kind: 'weapon', item: { name: 'Halberd', grade: 1 }, at, taken: false, by: 0 },
      { id: 1, owner: null, kind: 'relic', item: { name: 'Whetstone', grade: 1 }, at, taken: true },
    ];
    const second = floorArenaName(runSeed(RUN), 2);
    const withRun = (patch: object, duel: object = {}): MatchState => ({ ...state, delver: { ...run, ...patch }, duel: { ...state.duel, delver: { ...state.duel.delver!, ...duel } } }) as MatchState;
    for (const m of [
      withRun({ phase: 'Descending', stairsTicks: 30 }, { phase: 'Descending' }),
      { ...withRun({ floor: 2 }, { floor: 2 }), arena: second, duel: { ...withRun({ floor: 2 }, { floor: 2 }).duel, arena: second } } as MatchState,
      withRun({ restUsed: [{ revived: true, healed: [0, 1] }, { revived: false, healed: [] }, { revived: false, healed: [1] }] }),
      withRun({ doors: DOORS }, { doors: DOORS }), // docs/plans/doors.md
      withRun({ pickups }, { pickups }), // Stage 4: the Duel's mirror must carry the Run's pickups.
    ]) {
      const message = resync(m, ai);
      expect(parseNetMessage(message), JSON.stringify(m.delver).slice(0, 80)).toEqual(message);
    }
    const gone = resync(takeOverFighter(state, 1), ai);
    expect(parseNetMessage(gone)).toEqual(gone);
    expect(takeOverFighter(state, 1).delver!.away).toEqual([1]);
  });

  it('carries a potion part-drunk for a fractional wound, on the belt and on the floor, at any Grade, and refuses a broken `hp` (docs/plans/potion-tiers.md)', () => {
    const { state, ai } = delverResync(10);
    const wounded: MatchState = { ...state, duel: { ...state.duel, fighters: state.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: f.maxHp - 37.63 } : f)) } };
    const drunk = stepMatch(wounded, wounded.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, use: { kind: 'belt' as const, slot: 0 } } : IDLE_INTENT)), tuning);
    expect(drunk.duel.fighters[0]!.inventory!.belt).toEqual([{ name: 'Health Potion', grade: 1, hp: 62 }]);
    const held = JSON.parse(JSON.stringify(resync(drunk, ai))) as unknown;
    expect(parseNetMessage(held)).toEqual(held);
    const lying = (item: object) => {
      const pickups = [{ id: 0, owner: null, kind: 'consumable', item, at: { x: 1, y: 0, z: 2 }, taken: false }];
      return resync({ ...state, delver: { ...state.delver!, pickups }, duel: { ...state.duel, delver: { ...state.duel.delver!, pickups } } }, ai);
    };
    for (const item of [{ name: 'Health Potion', grade: 1, hp: 62 }, { name: 'Health Potion', grade: 3 }, { name: 'Throwing Spear', grade: 2, ammo: 1 }]) expect(parseNetMessage(lying(item))).toEqual(lying(item));
    for (const hp of [0, -1, 1.5, '9', 1e9]) expect(parseNetMessage(lying({ name: 'Health Potion', grade: 1, hp })), String(hp)).toBeNull();
    for (const ammo of [0, -1, 1.5, '1', 1e9]) expect(parseNetMessage(lying({ name: 'Throwing Spear', grade: 2, ammo })), String(ammo)).toBeNull();
  });

  it('refuses a Delver state with a Run, a Hall, a Duel that does not mirror the Run, or a malformed progress', () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    const pickup = { id: 0, owner: 0, kind: 'relic', item: { name: 'Whetstone', grade: 1 }, at: { x: 1, y: 0, z: 2 }, taken: false };
    const progress = (patch: object) => ({ ...state, delver: { ...run, ...patch } });
    const duel = (patch: object) => ({ ...state, duel: { ...state.duel, ...patch } });
    const broken: unknown[] = [
      // A retired Hall-graph Run beside it, or no Run at all.
      { ...state, run: { floors: 1, floor: 1, row: 0, hall: 0, path: [{ floor: 1, row: 0, index: 0 }], phase: 'Fighting', doorTicks: [0], rested: [], pickups: [], startTick: 0 } },
      { ...state, run: null },
      { ...state, delver: undefined },
      { ...state, delver: null },
      duel({ delver: undefined }),
      // The Duel must mirror the Run's Floor, phase and away.
      duel({ delver: { floor: 2, phase: 'Exploring' } }),
      duel({ delver: { floor: 1, phase: 'Descending' } }),
      duel({ delver: { floor: 1, phase: 'Exploring', away: [1] } }),
      { ...progress({ away: [1] }) },
      // ...and be on that Floor's Arena, for the Run's seed.
      { ...state, arena: 'library' },
      { ...state, arena: RUN },
      { ...state, arena: floorArenaName(runSeed(RUN), 2) },
      { ...state, arena: floorArenaName(runSeed(RUN) + 1, 1) },
      duel({ arena: floorArenaName(runSeed(RUN), 2) }),
      // The progress itself.
      // Its Doors: none, half a Tick, or not the Duel's.
      ...[[], [0], [{ ticks: 0.5, way: 1 }], [{ ticks: 5, way: 0 }], [{ ticks: 5 }], [{ ticks: 5, way: 1, party: false }], [{ ticks: 0, way: 1, party: true }]].map((doors) => ({ ...progress({ doors }), duel: { ...state.duel, delver: { ...state.duel.delver, doors } } })),
      progress({ doors: DOORS }),
      progress({ floor: 0 }),
      progress({ floor: run.floors + 1 }),
      progress({ floors: 0 }),
      progress({ floors: 1.5 }),
      progress({ phase: 'Resting' }),
      progress({ phase: 'Cleared' }),
      progress({ stairsTicks: -1 }),
      progress({ stairsTicks: 1.5 }),
      progress({ stairsTicks: 'long' }),
      progress({ restUsed: 'fires' }),
      progress({ restUsed: [{ revived: 'yes', healed: [] }] }),
      progress({ restUsed: [{ revived: false }] }),
      progress({ restUsed: [{ revived: false, healed: [1, 0] }] }),
      progress({ restUsed: [{ revived: false, healed: [0, 0] }] }),
      // (The Companion's slot heals at a fire too: one past it is no healer.)
      progress({ restUsed: [{ revived: false, healed: [companionSlot(state.config) + 1] }] }),
      progress({ restUsed: [{ revived: false, healed: [-1] }] }),
      progress({ restUsed: Array.from({ length: 100 }, () => ({ revived: false, healed: [] })) }),
      progress({ pickups: 'loot' }),
      progress({ pickups: undefined }),
      progress({ pickups: [{ ...pickup, id: 1 }] }),
      progress({ pickups: [{ ...pickup, owner: 9 }] }),
      progress({ pickups: [{ ...pickup, owner: 3 }] }),
      progress({ pickups: [{ ...pickup, kind: 'gold' }] }),
      progress({ pickups: [{ ...pickup, item: 'Whetstone' }] }),
      progress({ pickups: [{ ...pickup, item: { name: 'Whetstone', grade: 4 } }] }),
      progress({ pickups: Array.from({ length: 3000 }, (_, id) => ({ ...pickup, id })) }),
      progress({ startTick: 'then' }),
      progress({ startTick: -1 }),
      progress({ away: [] }),
      progress({ away: [1, 0] }),
      progress({ away: [2] }),
      // The Companion (docs/plans/prisoner.md, Stage 3): a Troop of the Floor's, mirrored by the Duel; and what the cage did.
      progress({ companion: { troop: -1 } }),
      progress({ companion: { troop: 1.5 } }),
      progress({ companion: { troop: MAX_FLOOR_TROOPS } }),
      progress({ companion: { troop: 0, hp: 50 } }),
      progress({ companion: 3 }),
      { ...progress({ companion: { troop: 0 } }) },
      duel({ delver: { ...state.duel.delver!, companion: { troop: 0 } } }),
      { ...progress({ companion: { troop: 0 } }), duel: { ...state.duel, delver: { ...state.duel.delver!, companion: { troop: 1 } } } },
      progress({ cage: 'Open' }),
      progress({ cage: true }),
      // The Match config: no Run outside a Gauntlet, and no Rematch.
      { ...state, config: { ...state.config, format: 'Duels', arena: 'library' } },
      { ...state, config: { ...state.config, format: 'Duels' } },
      { ...state, config: { ...state.config, rematchTicks: 300 } },
    ];
    for (const bad of broken) expect(parseNetMessage(resync(bad, ai)), JSON.stringify(bad).slice(0, 100)).toBeNull();
  });

  it('carries what a Player does with an AI ally: an Item dropped from its inventory, and both healed at a fire', () => {
    const allied: Lineup = [lineup[0]!, { team: 0, pilot: { kind: 'AI', difficulty: 'Normal' }, weapon: 'Halberd' }, ...lineup.slice(2)];
    const ais = lineupAis(tuning, allied, 'Gauntlet', OPTIONS);
    let m = createMatch(tuning, lineupMatch(tuning, allied, ['Halberd'], OPTIONS));
    const fire = floorOf(tuning, m.arena)!.plan.markers.fires[0]!;
    const hurt = m.duel.fighters.map((f, i) => (i < 2 ? { ...f, hp: f.maxHp / 2, position: { x: fire.x + i * 0.5, z: fire.z }, y: fire.y } : f));
    m = { ...m, duel: { ...m.duel, fighters: hurt } };
    const drop = { from: { kind: 'weapon', slot: 0, of: 1 }, to: 'drop' } as const;
    m = stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, place: drop } : IDLE_INTENT)), tuning);
    expect(m.delver!.pickups.at(-1)).toMatchObject({ kind: 'weapon', by: 1 });
    expect(m.delver!.restUsed[0]!.healed).toEqual([0, 1]);
    const message = JSON.parse(JSON.stringify(resync(m, ais.map((a) => a?.save?.() ?? null)))) as unknown;
    expect(readNetMessage(message)).toEqual(message);
  });

  it("carries a Delver Run's wiped Warbands and the pickups its Duel mirrors, and refuses a bad `wiped` or a mirror that differs", () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    const squads = (state.duel.crowd!.squads.team as unknown[]).length;
    expect(squads).toBeGreaterThan(2);
    expect(run.wiped).toEqual([]);
    const at = { x: 1, y: 0, z: 2 };
    const pickups = [
      { id: 0, owner: 0, kind: 'relic', item: { name: 'Whetstone', grade: 1 }, at, taken: false },
      { id: 1, owner: 1, kind: 'relic', item: { name: 'Whetstone', grade: 1 }, at, taken: true },
    ];
    const lay = (wiped: unknown, mirror: unknown = pickups, own: unknown = pickups): MatchState =>
      ({ ...state, delver: { ...run, wiped, pickups: own }, duel: { ...state.duel, delver: { ...state.duel.delver!, pickups: mirror } } }) as unknown as MatchState;
    for (const good of [lay([]), lay([0]), lay([0, squads - 1]), lay([1, 2], [], [])]) {
      const message = resync(good, ai);
      expect(parseNetMessage(message), JSON.stringify(good.delver).slice(0, 80)).toEqual(message);
    }
    for (const bad of [
      lay([1, 0]),
      lay([1, 1]),
      lay([-1]),
      lay([1.5]),
      lay(['a']),
      lay(0),
      lay(undefined),
      lay([squads]),
      lay([256]),
      // The mirror must be the Run's pickups, and itself well-formed.
      lay([], []),
      lay([], pickups.slice(0, 1)),
      lay([], [{ ...pickups[0], taken: true }, pickups[1]]),
      lay([], 'loot', 'loot'),
      lay([], [{ ...pickups[0], id: 1 }], [{ ...pickups[0], id: 1 }]),
      lay([], null),
    ]) {
      expect(parseNetMessage(resync(bad, ai)), JSON.stringify([bad.delver!.wiped, bad.duel.delver!.pickups, bad.delver!.pickups])).toBeNull();
    }
  });

  it('carries an enchanted Weapon pickup (docs/plans/delver.md, "Enchanting Weapons"), and refuses malformed enchantments', () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    const at = { x: 1, y: 0, z: 2 };
    const weapon = (item: object) => ({ id: 0, owner: null, kind: 'weapon', item, at, taken: false });
    const lay = (item: object): MatchState => {
      const pickups = [weapon(item)];
      return { ...state, delver: { ...run, pickups }, duel: { ...state.duel, delver: { ...state.duel.delver!, pickups } } } as unknown as MatchState;
    };
    const whetstone = { name: 'Whetstone', grade: 2 };
    for (const good of [lay({ name: 'Halberd', grade: 1, enchants: [whetstone] }), lay({ name: 'Halberd', grade: 3, enchants: [whetstone, whetstone, whetstone] }), lay({ name: 'Halberd', grade: 7, enchants: Array.from({ length: 7 }, () => ({ name: 'Whetstone', grade: 50 })) })]) {
      const message = resync(good, ai);
      expect(parseNetMessage(message)).toEqual(message);
    }
    for (const enchants of [[], [whetstone, whetstone], 'Whetstone', [{ name: 'Whetstone', grade: 1000 }], [{ ...whetstone, enchants: [whetstone] }]]) {
      expect(parseNetMessage(resync(lay({ name: 'Halberd', grade: 1, enchants }), ai)), JSON.stringify(enchants)).toBeNull();
    }
  });

  it('carries a socket raise\'s and a two-Weapon overflow\'s events, and the Relics overflowed to the floor as shared pickups (docs/plans/item-grades.md, Stage 3)', () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    const at = { x: 1, y: 0, z: 2 };
    const whetstone = { name: 'Whetstone', grade: 2 };
    const events = [
      { type: 'ItemCombined', fighter: 0, item: { name: 'Halberd', grade: 2, enchants: [whetstone] }, result: { name: 'Halberd', grade: 2, enchants: [{ name: 'Whetstone', grade: 3 }] }, enchant: whetstone, socket: 0, at },
      { type: 'ItemCombined', fighter: 0, item: { name: 'Halberd', grade: 2, enchants: [whetstone] }, result: null, enchant: whetstone, socket: 0, at },
      { type: 'ItemCombined', fighter: 0, item: { name: 'Halberd', grade: 3 }, result: { name: 'Halberd', grade: 4 }, bagged: [whetstone], dropped: [whetstone], at },
      { type: 'ItemDropped', fighter: 0, kind: 'relic', item: whetstone, at },
    ];
    const pickups = [{ id: 0, owner: null, by: 0, kind: 'relic', item: whetstone, at, taken: false }];
    const lay = { ...state, delver: { ...run, pickups }, duel: { ...state.duel, events, delver: { ...state.duel.delver!, pickups } } } as unknown as MatchState;
    const message = resync(lay, ai);
    expect(parseNetMessage(message)).toEqual(message);
  });

  it("carries a Delver Run's Reveal and beaten count, and refuses malformed ones", () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    expect(run.revealed.length).toBeGreaterThanOrEqual(1);
    const lay = (edit: Record<string, unknown>): MatchState => ({ ...state, delver: { ...run, ...edit } }) as unknown as MatchState;
    for (const good of [lay({}), lay({ revealed: [0xffff_ffff, 1], beaten: 7 }), lay({ revealed: [0] })]) {
      const message = resync(good, ai);
      expect(parseNetMessage(message), JSON.stringify(good.delver!.revealed)).toEqual(message);
    }
    for (const bad of [
      lay({ revealed: [] }),
      lay({ revealed: undefined }),
      lay({ revealed: 'x' }),
      lay({ revealed: [-1] }),
      lay({ revealed: [2 ** 32] }),
      lay({ revealed: [1.5] }),
      lay({ revealed: new Array<number>(65).fill(0) }),
      lay({ beaten: -1 }),
      lay({ beaten: 1.5 }),
      lay({ beaten: undefined }),
    ]) {
      expect(parseNetMessage(resync(bad, ai)), JSON.stringify([bad.delver!.revealed, bad.delver!.beaten])).toBeNull();
    }
  });

  it("carries a Delver Run's XP through a resync (docs/plans/delver-xp.md), and refuses a missing or malformed one", () => {
    const { state, ai } = delverResync(10);
    const run = state.delver!;
    expect(run.xp).toBe(0);
    const lay = (edit: Record<string, unknown>): MatchState => ({ ...state, delver: { ...run, ...edit } }) as unknown as MatchState;
    for (const good of [lay({ xp: 0 }), lay({ xp: 275 }), lay({ xp: 37.5 })]) {
      const message = resync(good, ai);
      expect(parseNetMessage(message), String(good.delver!.xp)).toEqual(message);
    }
    for (const bad of [lay({ xp: undefined }), lay({ xp: -10 }), lay({ xp: 'x' }), lay({ xp: Number.NaN })]) expect(parseNetMessage(resync(bad, ai)), String(bad.delver!.xp)).toBeNull();
  });

  it('refuses a Run mark on a Match that is not one (a Duels state), and a Run without its own or with a Hall-graph Run beside it', () => {
    const { state, ai } = delverResync(10);
    const duels = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, seed: 3 }))) as MatchState;
    expect(parseNetMessage(resync(duels))).not.toBeNull();
    expect(parseNetMessage(resync({ ...duels, delver: state.delver }))).toBeNull();
    expect(parseNetMessage(resync({ ...duels, duel: { ...duels.duel, delver: state.duel.delver } }))).toBeNull();
    // A Run without its progress, or with an old Hall-graph Run's beside it, is refused.
    const run = JSON.parse(JSON.stringify(state)) as MatchState;
    expect(parseNetMessage(resync(run, ai))).not.toBeNull();
    expect(parseNetMessage(resync({ ...run, delver: undefined }, ai))).toBeNull();
    expect(parseNetMessage(resync({ ...run, run: null }, ai))).toBeNull();
  });

  it('carries the Keys (docs/plans/keys.md): a Key pickup, an AI ally\'s key bag and the unlock, and refuses a malformed one', () => {
    const { state, ai } = delverResync(10);
    const key = (name: string, grade = 1) => ({ id: state.delver!.pickups.length, owner: null, kind: 'key', item: { name, grade }, at: { x: 1, y: 0, z: 1 }, taken: false });
    const withRun = (patch: object, mirror: object = patch, fighter: object = {}) =>
      ({
        ...state,
        delver: { ...state.delver!, ...patch },
        duel: { ...state.duel, delver: { ...state.duel.delver!, ...mirror }, fighters: state.duel.fighters.map((f, i) => (i === 2 ? { ...f, ...fighter } : f)) },
      }) as MatchState;
    const lying = [...state.delver!.pickups, key('Exit Key')];
    for (const ok of [withRun({ pickups: lying }), withRun({ unlocked: true }), withRun({}, {}, { keyBag: [{ name: 'Exit Key', grade: 1 }] })]) {
      const message = resync(ok, ai);
      expect(parseNetMessage(message)).toEqual(message);
    }
    for (const [name, bad] of [
      ['a Rare Key', withRun({ pickups: [...state.delver!.pickups, key('Exit Key', 2)] })],
      ['a Key of no name', withRun({ pickups: [...state.delver!.pickups, key('Gate Key')] })],
      ['an unlock of false', withRun({ unlocked: false })],
      ['an unlock the mirror lacks', withRun({ unlocked: true }, {})],
      ['an empty key bag', withRun({}, {}, { keyBag: [] })],
      ['a Relic in a key bag', withRun({}, {}, { keyBag: [{ name: 'Whetstone', grade: 1 }] })],
    ] as const) {
      expect(parseNetMessage(resync(bad, ai)), name).toBeNull();
    }
  });

  it("carries a Delver Run's Floor with Warbands, and refuses a malformed Crowd or Pool", () => {
    const { state, ai } = delverResync(10);
    const crowd = state.duel.crowd!;
    expect(crowd.warbands, 'the Floor has Warbands').toBeDefined();
    expect(crowd.warbands!.mode.length).toBeGreaterThan(1);
    expect(state.duel.fighters.length).toBeGreaterThan(state.config.teams.length);
    const message = resync(state, ai);
    expect(parseNetMessage(message)).toEqual(message);
    const crowdOf = (patch: object): MatchState => ({ ...state, duel: { ...state.duel, crowd: { ...crowd, ...patch } } }) as MatchState;
    const warbands = (patch: object): MatchState => crowdOf({ warbands: { ...crowd.warbands!, ...patch } });
    const n = crowd.warbands!.mode.length;
    const soldier = { index: 0, since: 0, role: 'Attack' as const };
    const withFighter = (k: number, patch: object, slot: Record<number, number> = {}): MatchState => {
      const slots = crowd.slot.slice();
      for (const [s, v] of Object.entries(slot)) slots[Number(s)] = v;
      return { ...state, duel: { ...state.duel, crowd: { ...crowd, slot: slots }, fighters: state.duel.fighters.map((f, i) => (i === k ? { ...f, ...patch } : f)) } } as MatchState;
    };
    // (Slot `teams.length` is the Companion's, never a Soldier's: docs/plans/prisoner.md.)
    const companion = companionSlot(state.config);
    const k = companion + 1;
    // A bound Pool slot is fine (Soldier 0 is in slot k, and back).
    const bound = withFighter(k, { soldier }, { 0: k });
    expect(parseNetMessage(resync(bound, ai)), 'a Soldier promoted into a Pool slot').not.toBeNull();
    const { crowd: _crowd, ...bare } = state.duel;
    const battleCrowd = { ...crowd, warbands: undefined, maxHp: undefined, objectives: { progress: [0], owner: [-1] }, players: [] };
    const broken: [string, unknown][] = [
      ['no Crowd', { ...state, duel: bare }],
      ['no warbands', crowdOf({ warbands: undefined })],
      ['no maxHp', crowdOf({ maxHp: undefined })],
      ['a Battle Crowd', crowdOf(battleCrowd)],
      ['a bad mode', warbands({ mode: crowd.warbands!.mode.map((m, q) => (q === 0 ? 4 : m)) })],
      ['a fractional mode', warbands({ mode: crowd.warbands!.mode.map((m, q) => (q === 0 ? 0.5 : m)) })],
      ['post and patrol both -1', warbands({ post: crowd.warbands!.post.map((p, q) => (q === 0 ? -1 : p)), patrol: crowd.warbands!.patrol.map((p, q) => (q === 0 ? -1 : p)) })],
      ['post and patrol both set', warbands({ post: crowd.warbands!.post.map((p, q) => (q === 0 ? 0 : p)), patrol: crowd.warbands!.patrol.map((p, q) => (q === 0 ? 0 : p)) })],
      ['a negative leg', warbands({ leg: crowd.warbands!.leg.map((l, q) => (q === 0 ? -1 : l)) })],
      ['a chased past the party', warbands({ chased: crowd.warbands!.chased.map((c, q) => (q === 0 ? 4 : c)) })],
      ['a seen below -1', warbands({ seen: crowd.warbands!.seen.map((c, q) => (q === 0 ? -2 : c)) })],
      ['a size of 0', warbands({ size: crowd.warbands!.size.map((c, q) => (q === 0 ? 0 : c)) })],
      ['a size past a Formation', warbands({ size: crowd.warbands!.size.map((c, q) => (q === 0 ? MAX_SQUAD_PLACES + 1 : c)) })],
      ['a negative encounter', warbands({ encounter: crowd.warbands!.encounter.map((c, q) => (q === 0 ? -1 : c)) })],
      ['a short array', warbands({ size: crowd.warbands!.size.slice(1) })],
      ['a short mode', warbands({ mode: crowd.warbands!.mode.slice(0, n - 1) })],
      ['a maxHp of the wrong length', crowdOf({ maxHp: crowd.maxHp!.slice(1) })],
      ['a maxHp of 0', crowdOf({ maxHp: crowd.maxHp!.map((h, s) => (s === 0 ? 0 : h)) })],
      ['a Rout', crowdOf({ rout: { team: 1, tick: 5 } })],
      ['tickets', crowdOf({ tickets: [1, 0] })],
      ['a Player record', crowdOf({ players: [{ soldier: -1, taken: 0, kills: 0, corpse: -1 }] })],
      ['an Objective', crowdOf({ objectives: { progress: [0], owner: [-1] } })],
      ['a Team 0 Squad', crowdOf({ squads: { ...crowd.squads, team: crowd.squads.team.map((t, q) => (q === 0 ? 0 : t)) } })],
      ['a bound party slot', withFighter(0, { soldier }, { 0: 0 })],
      ['a bound party slot, one side', withFighter(0, { soldier })],
      ['a Soldier pointing at an unbound slot', withFighter(k, {}, { 0: k })],
      ['a Soldier pointing at the wrong slot', withFighter(k, { soldier }, { 0: k + 1 })],
      ['a slot bound to no Soldier', withFighter(k, { soldier })],
      ['a Pool as small as the party', { ...state, duel: { ...state.duel, fighters: state.duel.fighters.slice(0, state.config.teams.length) } }],
      ['a Pool past 64', { ...state, duel: { ...state.duel, fighters: [...state.duel.fighters, ...Array.from({ length: 70 }, () => state.duel.fighters[k])] } }],
      ['a Soldier in the Companion\'s slot', withFighter(companion, { soldier }, { 0: companion })],
      ['a chase of the slot past the Companion\'s', warbands({ chased: crowd.warbands!.chased.map((c, q) => (q === 0 ? companion + 1 : c)) })],
      ['a Team 1 in the party', { ...state, config: { ...state.config, teams: state.config.teams.map((t, i) => (i === 0 ? 1 : t)) } }],
    ];
    for (const [name, bad] of broken) expect(parseNetMessage(resync(bad, ai)), name).toBeNull();
  });

  it("refuses a Floor Crowd on a Battle state (and on any other Format's)", () => {
    const { state } = delverResync(10);
    const small: TuningData = { ...tuning, battle: { ...tuning.battle, armySize: 40, deploy: { ...tuning.battle.deploy, front: 10, perRank: 10 } } };
    const two: Lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, { team: 1, pilot: { kind: 'Player', player: 1 } }];
    const battle = JSON.parse(JSON.stringify(createMatch(small, lineupMatch(small, two, ['Halberd', 'Halberd'], { format: 'Battle', bestOf: 1, seed: 5 })))) as MatchState;
    expect(battle.duel.crowd, 'a Battle has a Crowd').toBeDefined();
    expect(parseNetMessage(resync(battle))).not.toBeNull();
    const floorCrowd = state.duel.crowd!;
    expect(parseNetMessage(resync({ ...battle, duel: { ...battle.duel, crowd: floorCrowd } }))).toBeNull();
    expect(parseNetMessage(resync({ ...battle, duel: { ...battle.duel, crowd: { ...battle.duel.crowd!, warbands: floorCrowd.warbands } } }))).toBeNull();
    // ...and no other Format has a Crowd.
    const duels = JSON.parse(JSON.stringify(createMatch(tuning, { bestOf: 3, seed: 3 }))) as MatchState;
    expect(parseNetMessage(resync({ ...duels, duel: { ...duels.duel, crowd: floorCrowd } }))).toBeNull();
  });
});

describe("a Floor's Warbands against its plan (a resync's check)", () => {
  const { state } = delverResync(0);
  const crowd = state.duel.crowd!;
  const plan = floorOf(tuning, state.duel.arena)!.plan;
  const party = state.config.teams.length;
  const troops = arenaTuning(tuning, state.duel.arena).battle.troops.length;
  const pools = warbandPools(tuning.delver, 1);
  const fits = (c: CrowdState) => warbandsFit(c, plan, party, troops, pools);
  const w = crowd.warbands!;
  const guard = w.post.findIndex((p) => p >= 0);
  const patrol = w.patrol.findIndex((p) => p >= 0);
  /** The Crowd with Warband `q`'s array `key` set to `v` there. */
  const warband = (key: keyof typeof w, q: number, v: number): CrowdState => ({ ...crowd, warbands: { ...w, [key]: w[key].map((e, k) => (k === q ? v : e)) } });

  it('accepts the state a Floor deals', () => {
    expect(guard, 'a guard stands').toBeGreaterThanOrEqual(0);
    expect(patrol, 'a patrol walks').toBeGreaterThanOrEqual(0);
    expect(fits(crowd)).toBe(true);
  });

  it('refuses a post, loop, leg, mode, quarry, Squad or Troop that names nothing', () => {
    const points = (q: number) => plan.markers.patrols[w.patrol[q]!]!.points.length;
    expect(fits(warband('post', guard, plan.markers.posts.length))).toBe(false);
    expect(fits(warband('patrol', patrol, plan.markers.patrols.length))).toBe(false);
    expect(fits(warband('leg', patrol, points(patrol)))).toBe(false);
    expect(fits(warband('leg', patrol, -1))).toBe(false);
    expect(fits(warband('leg', guard, WANDER_SPOTS))).toBe(true);
    expect(fits(warband('leg', guard, WANDER_SPOTS + 1))).toBe(false);
    expect(fits(warband('mode', guard, PATROL))).toBe(false);
    expect(fits(warband('mode', patrol, 4))).toBe(false);
    expect(fits(warband('chased', patrol, party))).toBe(false);
    expect(fits(warband('chased', patrol, -2))).toBe(false);
    expect(fits(warband('chased', patrol, party - 1))).toBe(true);
    expect(fits({ ...crowd, squad: crowd.squad.map((q, i) => (i === 0 ? crowd.squads.team.length : q)) })).toBe(false);
    expect(fits({ ...crowd, troop: crowd.troop.map((t, i) => (i === 0 ? troops : t)) })).toBe(false);
    expect(fits({ ...crowd, warbands: { ...w, mode: w.mode.slice(1) } })).toBe(false);
  });
});

describe('a Floor Crowd\'s Troops and ranks', () => {
  const { state, ai } = delverResync(10);
  const crowd = state.duel.crowd!;
  const withCrowd = (patch: object): MatchState => ({ ...state, duel: { ...state.duel, crowd: { ...crowd, ...patch } } }) as MatchState;
  const withRank = (rank: unknown): MatchState => withCrowd({ warbands: { ...crowd.warbands!, rank } });

  it('accepts a Troop index of a Floor Troop past the Battles\' 8, and refuses one at MAX_FLOOR_TROOPS or beyond', () => {
    expect(MAX_TROOPS).toBe(8);
    for (const troop of [MAX_TROOPS, MAX_TROOPS + 3, MAX_FLOOR_TROOPS - 1]) expect(parseNetMessage(resync(withCrowd({ troop: crowd.troop.map((t, s) => (s === 0 ? troop : t)) }), ai)), `troop ${troop}`).not.toBeNull();
    for (const troop of [MAX_FLOOR_TROOPS, -1, 1.5]) expect(parseNetMessage(resync(withCrowd({ troop: crowd.troop.map((t, s) => (s === 0 ? troop : t)) }), ai)), `troop ${troop}`).toBeNull();
  });

  it('keeps a Battle Crowd to the Battles\' MAX_TROOPS', () => {
    const small: TuningData = { ...tuning, battle: { ...tuning.battle, armySize: 40, deploy: { ...tuning.battle.deploy, front: 10, perRank: 10 } } };
    const two: Lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, { team: 1, pilot: { kind: 'Player', player: 1 } }];
    const battle = JSON.parse(JSON.stringify(createMatch(small, lineupMatch(small, two, ['Halberd', 'Halberd'], { format: 'Battle', bestOf: 1, seed: 5 })))) as MatchState;
    const troop = (v: number): MatchState => ({ ...battle, duel: { ...battle.duel, crowd: { ...battle.duel.crowd!, troop: battle.duel.crowd!.troop.map((t, s) => (s === 0 ? v : t)) } } }) as MatchState;
    expect(parseNetMessage(resync(troop(MAX_TROOPS - 1)))).not.toBeNull();
    expect(parseNetMessage(resync(troop(MAX_TROOPS)))).toBeNull();
  });

  it('accepts the ranks 0 to 2 and refuses a rank that is missing, short, fractional or out of range', () => {
    const rank = crowd.warbands!.rank;
    expect(rank.length).toBe(crowd.warbands!.mode.length);
    for (const v of [0, 1, 2]) expect(parseNetMessage(resync(withRank(rank.map((r, q) => (q === 0 ? v : r))), ai)), `rank ${v}`).not.toBeNull();
    for (const v of [3, -1, 0.5]) expect(parseNetMessage(resync(withRank(rank.map((r, q) => (q === 0 ? v : r))), ai)), `rank ${v}`).toBeNull();
    expect(parseNetMessage(resync(withRank(undefined), ai))).toBeNull();
    expect(parseNetMessage(resync(withRank(rank.slice(1)), ai))).toBeNull();
    expect(parseNetMessage(resync(withRank(rank.concat(0)), ai))).toBeNull();
  });

  describe("a Delver Run's traitors (Stage 8a)", () => {
    const short: TuningData = { ...loadTuningData(), delver: { ...loadTuningData().delver, traitor: { minDistance: 20, respawnSeconds: 0.5, respawnStep: 0.5, respawnMax: 1, lockSeconds: 0.5, startRage: [45] } } };
    const traitorLineup: Lineup = [
      { team: 0, pilot: { kind: 'Player', player: 0 } },
      { team: 0, pilot: { kind: 'Player', player: 1 } },
      { team: 1, pilot: { kind: 'Player', player: 2 } },
      ...Array.from({ length: MAX_TEAM_SIZE - 1 }, () => ({ team: 1, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } }) as const),
    ];
    /** A Run with one traitor, stepped until it has taken a Soldier over, as a resync carries it. */
    function traitorResync(): { state: MatchState; ai: unknown[] } {
      const ais = lineupAis(short, traitorLineup, 'Gauntlet', OPTIONS);
      let m = createMatch(short, lineupMatch(short, traitorLineup, ['Halberd', 'Halberd', 'Halberd'], OPTIONS));
      for (let t = 0; t < 120 && m.delver!.traitors![0]!.taken === 0; t++) m = stepMatch(m, m.duel.fighters.map((_, i) => (traitorLineup[i]?.pilot.kind === 'Player' ? IDLE_INTENT : (ais[i]?.intent(m.duel, i) ?? IDLE_INTENT))), short);
      return JSON.parse(JSON.stringify({ state: m, ai: ais.map((a) => a?.save?.() ?? null) })) as { state: MatchState; ai: unknown[] };
    }

    it('carries a Run with a traitor playing a Soldier through a resync, and refuses one whose records do not fit', () => {
      const { state, ai } = traitorResync();
      expect(state.config.traitors).toEqual([{}]);
      expect(state.delver!.traitors![0]!.soldier).toBeGreaterThanOrEqual(0);
      const ok = resync(state, ai);
      expect(parseNetMessage(ok)).toEqual(ok);
      const run = state.delver!;
      const records = run.traitors!;
      const withRecords = (r: unknown, mirror: unknown = r) => ({ ...state, delver: { ...run, traitors: r }, duel: { ...state.duel, delver: { ...state.duel.delver!, traitors: mirror } } });
      // A Soldier it chose to take over next.
      const chose = resync(withRecords([{ ...records[0]!, chosen: 3 }]), ai);
      expect(parseNetMessage(chose)).toEqual(chose);
      for (const [name, bad] of [
        ['no records', withRecords(undefined)],
        ['two records for one traitor', withRecords([records[0], records[0]])],
        ['a record held elsewhere', withRecords([{ ...records[0]!, soldier: records[0]!.soldier + 1 }])],
        ['a mirror that differs', withRecords(records, [{ ...records[0]!, kills: 3 }])],
        ['a broken count', withRecords([{ ...records[0]!, deaths: -1 }])],
        ['a broken Floor count', withRecords([{ ...records[0]!, floorDeaths: -1 }])],
        ['a chosen Soldier of -1', withRecords([{ ...records[0]!, chosen: -1 }])],
        ['traitors outside a Gauntlet', { ...state, config: { ...state.config, format: 'Duels' } }],
        ['five traitors', { ...state, config: { ...state.config, traitors: [{}, {}, {}, {}, {}] } }],
      ] as const) {
        expect(parseNetMessage(resync(bad, ai)), name).toBeNull();
      }
    });

    it('accepts an all-AI party (no human on Team 0) only in a Run', () => {
      expect(parseNetMessage(hello({ ...OPTIONS, humans: 0 }))).not.toBeNull();
      expect(parseNetMessage(hello({ bestOf: 1, arena: RUN, humans: 0 }))).toBeNull();
    });
  });
});

describe("a resync's Companion AI memory (docs/plans/prisoner.md, Stage 4)", () => {
  it('takes a Troop and an AI memory, as the Companion AI saves it, and nothing else', () => {
    const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0], humans: 1, players: [0] });
    const ais = lineupAis(tuning, [{ team: 0, pilot: { kind: 'Player', player: 0 } }], 'Gauntlet', { seed: 7 });
    const ai = ais[companionSlot(m.config)]!;
    expect(ai.save!()).toBeNull();
    // An Ally AI's memory (the party's AI ally's, slot 1): what the Companion AI saves beside its Troop.
    const ally = lineupAis(tuning, [{ team: 0, pilot: { kind: 'Player', player: 0 } }, { team: 0, pilot: { kind: 'AI', difficulty: 'Hard' } }], 'Gauntlet', { seed: 7 })[1]!;
    const memory = { troop: 3, memory: ally.save!() };
    expect(isCompanionAiMemory(memory)).toBe(true);
    expect(isCompanionAiMemory({ ...memory, extra: 1 })).toBe(false);
    expect(isCompanionAiMemory({ ...memory, troop: -1 })).toBe(false);
    expect(isCompanionAiMemory({ troop: 3 })).toBe(false);
  });
});
