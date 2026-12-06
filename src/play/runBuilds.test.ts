import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { commonItem, createMatch, MAX_TEAM_SIZE, modsOf, type MatchState } from '../sim';
import type { Lineup } from '../controllers';
import { daggerCapacity, playerName, runBuilds } from './runBuilds';

const tuning = loadTuningData();
const start = (humans = 2): MatchState => createMatch(tuning, { format: 'Gauntlet', arena: 'gen:greybox:12', bestOf: 1, humans, teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
/** `match` with Fighter `i` holding `inventory`. */
const holding = (m: MatchState, i: number, inventory: NonNullable<MatchState['duel']['fighters'][number]['inventory']>): MatchState => ({
  ...m,
  duel: { ...m.duel, fighters: m.duel.fighters.map((f, j) => (j === i ? { ...f, inventory } : f)) },
});

describe('runBuilds', () => {
  it('gives each Player the Weapon wielded and the Relics equipped and carried, and no one else', () => {
    const [a, b] = [tuning.relics[0]!.name, tuning.relics[1]!.name];
    let m = start();
    const w = m.duel.fighters[0]!.inventory!.weapons[0]!;
    m = holding(m, 0, { weapons: [w, commonItem('Spear')], relics: [commonItem(a), commonItem(b)], weapon: 1, equipped: [0] });
    expect(runBuilds(m, (f) => `#${f}`)).toEqual([
      { fighter: 0, name: '#0', weapon: commonItem('Spear'), equipped: [commonItem(a)], carried: [commonItem(b)] },
      { fighter: 1, name: '#1', weapon: m.duel.fighters[1]!.inventory!.weapons[0], equipped: [], carried: [] },
    ]);
  });

  it("with Tuning Data, adds each Player's Upgrades (rank of max, only those bought) and the XP earned and left unspent", () => {
    let m = start();
    m = { ...m, delver: { ...m.delver!, xp: 500 } };
    const names = tuning.upgrades.upgrades.map((u) => u.name);
    const inv = m.duel.fighters[0]!.inventory!;
    m = holding(m, 0, { ...inv, upgrades: names.map((n) => (n === 'Strength' ? 2 : n === 'Pack Slot' ? 1 : 0)) });
    const [a, b] = runBuilds(m, (f) => `#${f}`, tuning);
    expect(a!.upgrades).toEqual([
      { name: 'Pack Slot', rank: 1, max: 3 },
      { name: 'Strength', rank: 2, max: 5 },
    ]);
    expect([a!.xpEarned, a!.xpLeft]).toEqual([500, 500 - 80 - 100 - 160]);
    expect([b!.upgrades, b!.xpEarned, b!.xpLeft]).toEqual([[], 500, 500]);
  });

  it('is empty with no Run', () => {
    expect(runBuilds(createMatch(tuning, { format: 'Duels', arena: 'gen:greybox:12', bestOf: 1, humans: 1, teams: [0, 1] }))).toEqual([]);
  });
});

describe('daggerCapacity', () => {
  it('follows the Fighter’s mods.daggers, not the Tuning Data’s count alone', () => {
    const f = start().duel.fighters[0]!;
    expect(daggerCapacity(tuning, f)).toBe(tuning.dagger.count);
    const bandolier = tuning.relics.find((r) => r.effects.daggers)!;
    expect(daggerCapacity(tuning, { ...f, mods: { ...modsOf(f), daggers: bandolier.effects.daggers! } })).toBe(tuning.dagger.count + bandolier.effects.daggers!);
  });

  it('is none for a shield-bearer, Bandolier or not', () => {
    const f = { ...start().duel.fighters[0]!, weapon: 'Sword and Shield' };
    expect(daggerCapacity(tuning, f)).toBe(0);
    const bandolier = tuning.relics.find((r) => r.effects.daggers)!;
    expect(daggerCapacity(tuning, { ...f, mods: { ...modsOf(f), daggers: bandolier.effects.daggers! } })).toBe(0);
  });
});

describe('every Player’s build, named, on every peer', () => {
  const lineup: Lineup = [
    { team: 0, pilot: { kind: 'Player', player: 1 } },
    { team: 0, pilot: { kind: 'Player', player: 0 } },
    ...Array.from({ length: MAX_TEAM_SIZE }, () => ({ team: 1, pilot: { kind: 'Ai', difficulty: 'normal' } }) as unknown as Lineup[number]),
  ];

  it('names a Fighter by the Lobby’s name of its Player, following the Lineup and not the position', () => {
    const names = ['Ana', 'Ben'];
    expect(playerName(lineup, names, 0)).toBe('Ben');
    expect(playerName(lineup, names, 1)).toBe('Ana');
    expect(playerName(lineup, [], 1)).toBe('Player 1');
    expect(playerName(null, names, 1)).toBe('Ben');
    expect(playerName(null, [], 1)).toBe('Player 2');
  });

  it('gives two Players both builds with their names, whichever is the local one', () => {
    const [a, b] = [tuning.relics[0]!.name, tuning.relics[1]!.name];
    let m = start();
    const w = m.duel.fighters[1]!.inventory!.weapons[0]!;
    m = holding(m, 1, { weapons: [w], relics: [commonItem(a), commonItem(b)], weapon: 0, equipped: [1] });
    const builds = runBuilds(m, (f) => playerName(lineup, ['Ana', 'Ben'], f));
    expect(builds.map((x) => [x.fighter, x.name])).toEqual([[0, 'Ben'], [1, 'Ana']]);
    expect(builds[1]).toMatchObject({ weapon: w, equipped: [commonItem(b)], carried: [commonItem(a)] });
  });
});
