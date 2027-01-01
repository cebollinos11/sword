import { describe, expect, it } from 'vitest';
import { flatRooms } from '../sim/delver/flat.testdata';
import { DELVER_VERSION } from '../sim/delver/version';
import { RAW_ROSTER } from './delverRoster.testdata';
import { floorTroopCount, loadTuningData, MAX_FLOOR_TROOPS, parseDelver, tuningDataHash } from './index';

/** The data as shipped; the tests below build on `tuning`, Stage 6's Floor values (`flatRooms`), which the 7a keys' checks and the bad-value cases are written against. */
const bundled = loadTuningData();
const flat = flatRooms(bundled);
const FIELD = flat.battle.field.size;
const NAMES = {
  weapons: Object.keys(flat.weapons),
  difficulties: Object.keys(flat.ai.difficulties),
  styles: Object.keys(flat.ai.styles),
  quirks: Object.keys(flat.ai.quirks),
  relics: flat.relics.map((r) => r.name),
};
const parse = (data: unknown) => parseDelver(data, FIELD, flat.battle, NAMES);
/** And on a small roster of its own (`RAW_ROSTER`), whose Prefabs have a Variant of each skill, and no giants. */
const tuning = { ...flat, delver: parse({ ...flat.delver, ...RAW_ROSTER, giants: undefined }) };
type Raw = { tiers: unknown; floorsPerTier: unknown; flowCell: unknown; fireRadius: unknown; floor: Record<string, unknown>; [key: string]: unknown };
/** The file's values as raw data (the parsed form reads back as it is). */
const raw = (source = tuning): Raw => JSON.parse(JSON.stringify(source.delver)) as Raw;
const withKey = (patch: Record<string, unknown>): Raw => ({ ...raw(), ...patch });
/** The raw data with tier 1's guard pool replaced. */
const withGuard = (guard: unknown): Raw => {
  const d = raw();
  d.warbands = (d.warbands as Record<string, unknown>[]).map((t, i) => (i === 0 ? { ...t, guard } : t));
  return d;
};
const levy = (count: unknown) => ({ troops: [{ skill: 'Beginner', count }], hpScale: 1 });
/** The raw data with tier 3's `elite` or `boss` patched (the `boss.troop` or `boss.guard` by `bossTroop` and `bossGuard`). */
const withTier = (patch: Record<string, unknown>): Raw => {
  const d = raw();
  d.warbands = (d.warbands as Record<string, unknown>[]).map((t, i) => (i === 2 ? { ...t, ...patch } : t));
  return d;
};
const bossOf = (): { troop: string; guard: unknown } => (raw().warbands as { boss: { troop: string; guard: unknown } }[])[2]!.boss;
const withBossGuard = (guard: unknown): Raw => withTier({ boss: { ...bossOf(), guard } });
/** The raw data with Prefab `i` patched (`variants` patched by `variant`, Variant `k`). */
const withPrefab = (i: number, patch: Record<string, unknown>, k = -1, variant: Record<string, unknown> = {}): Raw => {
  const d = raw();
  d.troops = (d.troops as Record<string, unknown>[]).map((p, j) =>
    j !== i ? p : { ...p, ...patch, ...(k < 0 ? {} : { variants: (p.variants as Record<string, unknown>[]).map((v, m) => (m === k ? { ...v, ...variant } : v)) }) },
  );
  return d;
};
const eliteOf = (): Record<string, unknown>[] => (raw().warbands as { elite: Record<string, unknown>[] }[])[2]!.elite;
const GREAT = { count: [0, 0], half: [12, 16] };
const SHAPES = { percent: 0, weights: { L: 3, T: 2, cross: 2, ring: 2 } };
const PILLARS = { percent: 0, weights: { colonnade: 1, grid: 1 } };
const GALLERIES = { wrapPercent: 0, uPercent: 30, stairPercent: 0 };
const FEATURES = { percent: 0, weights: { split: 1, pit: 1 }, threePercent: 40, deepPercent: [25, 40, 55], daisPercent: 0 };
const LAVA = { percent: [25, 35, 50], weights: { pit: 2, river: 2, trough: 3 }, twoPercent: 40 };
const LEVELS = { max: 10, min: 2, changePercent: 35, galleryPercent: 40 };
const SET_PIECES = { percent: [15, 20, 25], weights: { cross: 1, uphill: 1, spiral: 1, room: 0 } };
const withFloor = (patch: Record<string, unknown>): Raw => {
  const d = raw();
  d.floor = { ...d.floor, ...patch };
  return d;
};

const MIRROR = { floors: [5], standSeconds: 2, crackSeconds: 2, wakeSeconds: 1, difficulty: 'Expert', style: 'Balanced' };

describe('Delver Tuning Data (data/delver.json)', () => {
  it('checks `giants` (docs/plans/delver-giants.md): one entry per tier, a percent and giant Variants by name; reads back as it is; absent, none', () => {
    const { giants, troops } = flat.delver;
    expect(giants).toHaveLength(flat.delver.tiers);
    for (const g of giants!) expect(g.kinds.map((k) => troops[k.prefab]!.variants[k.variant]!.name)).toEqual(g.troops);
    const own = (value: unknown) => () => parse({ ...raw(flat), giants: value });
    expect(own(giants)().giants).toEqual(giants);
    expect(own(undefined)().giants).toBeUndefined();
    const with0 = (patch: object) => giants!.map((g, i) => (i === 0 ? { ...g, ...patch } : g));
    for (const [bad, at] of [
      [giants!.slice(1), /delver\.giants/],
      [with0({ percent: 101 }), /percent/],
      [with0({ troops: [] }), /non-empty/],
      [with0({ troops: ['Warden'] }), /giant Variant/],
    ] as const) expect(own(bad)).toThrow(at);
  });

  it('checks `doors`: absent, a Floor has none', () => {
    const { doors } = bundled.delver;
    expect(doors).toBeDefined();
    const { doors: _doors, ...none } = raw();
    expect('doors' in parse(none)).toBe(false);
    for (const [bad, at] of [
      [{ ...doors, near: 0.5 }, /doors\.near/],
      [{ ...doors, fight: 1 }, /doors\.fight/],
      [{ ...doors, openSeconds: 0 }, /doors.*openSeconds/],
      [{ ...doors, percent: { ...doors!.percent, rest: 101 } }, /percent\.rest/],
    ] as const) expect(() => parse(withKey({ doors: bad }))).toThrow(at);
  });

  it('the bundled delver parses to the file values', () => {
    const { warbands, troops, prefabsPerFloor, rarityMix, giants: _giants, ...keys } = bundled.delver;
    expect(prefabsPerFloor).toBe(8);
    expect(rarityMix).toEqual({ common: 2, uncommon: 3, rare: 3 });
    expect(keys).toEqual({
      tiers: 3,
      floorsPerTier: 3,
      flowCell: 2,
      fireRadius: 3,
      descendSeconds: 4,
      sight: 16,
      sightCone: 120,
      sense: 3,
      senseSeconds: 0.75,
      hearing: 20,
      leash: 45,
      forgetSeconds: 8,
      stairsClear: 12,
      chaseSpeed: 1,
      closeIn: 4,
      arrive: 3,
      wander: { radius: 8, seconds: 9, pace: 0.5, stay: 0.3 },
      doors: { percent: { boss: 100, prize: 100, rest: 100, plain: 70 }, openSeconds: 0.3, holdSeconds: 3, near: 2.5, fight: 6 },
      elitePosts: 1,
      postFill: 75,
      stairsGuard: true,
      patrolFill: 100,
      perPlayerSoldiers: 1,
      easyPerPlayerSoldiers: 0.5,
      attackSlots: [4, 3, 3, 3],
      tierHp: [0.6, 1, 1.5],
      tierRooms: [7, 10, 20],
      restEvery: 2,
      giantPace: { first: 2, floors: 3 },
      traitor: { minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 30, lockSeconds: 4, startRage: [45, 75, 90] },
      floor: { cols: 6, rows: 6, rooms: 20, gaps: [30, 32], halfSize: [7, 14], minPassage: 4, passage: 3, farPercent: 25, loops: [3, 5], rests: [1, 1], treasures: 1, emptyPercent: 30, cachePercent: 35, patrols: 2, routeHalls: [3, 5], patrolsInLine: true, follow: 1.5, maxAttempts: 10, levels: { max: 10, min: 2, changePercent: 35, galleryPercent: 40 }, galleries: { wrapPercent: 40, uPercent: 30, stairPercent: 60, spiralPercent: [20, 45, 70], ringPercent: [25, 50, 75] }, features: { percent: 80, weights: { split: 1, pit: 1 }, threePercent: 40, deepPercent: [25, 40, 55], daisPercent: 60, daisFree: { percent: [30, 50, 70], roundPercent: 50, stepPercent: [40, 50, 60] }, pitRound: [25, 50, 75] }, turnPercent: 30, angledPercent: [25, 45, 65], skeleton: { growth: { warren: 1, spine: 2, hub: 2 }, suitePercent: 65, sideRooms: { percent: 60, half: [5, 7] }, widths: [5, 7, 9, 11], archPercent: 95, widePercent: 40 }, heights: { ceilingPercent: 70, changePercent: 80, dropPercent: 65, maxDrop: 3 }, pairs: { galleryLava: [20, 45, 60], galleryPillars: 40, daisPillars: 60, lavaPillars: 40, pitPillars: 60 }, posts: { percent: 85, weights: { brink: 3, bank: 3, high: 3, hidden: 2 }, hold: { distance: 6.5, seconds: 8, leash: 9, leashSeconds: 8, down: 6 } }, edges: { dry: 4, wide: [4, 6], lavaDepth: 1.5, deepSplit: [20, 65, 80] }, great: { count: [1, 2], half: [20, 26], vast: { percent: [35, 45, 60], half: [24, 26], both: [60, 75, 85], posts: [0, 1, 1] }, features: { percent: 80, bossPercent: 35, weights: { split: 5, pit: 3, gallery: 5 } } }, shapes: { percent: 50, weights: { L: 3, T: 2, cross: 2, ring: 2, octagon: [1, 5, 10], round: [1, 3, 7], cavern: [0, 0, 7] } }, pillars: { percent: 40, weights: { colonnade: 1, grid: 1 }, shapes: { square: [6, 3, 2], octagon: [1, 2, 3], diamond: [1, 2, 3] }, cover: { percent: [10, 25, 40], highPercent: 40 } }, lava: { percent: [22, 58, 77], weights: { pit: 3, river: 2, trough: 3 }, twoPercent: 40, free: { percent: [15, 40, 60], roundPercent: 50, diagonalPercent: 50 } }, setPieces: { percent: [60, 60, 50], rooms: [2, 3, 5], weights: { cross: 1, uphill: 1, spiral: 1, room: 0 } }, prisoners: { percent: [80, 40, 33] }, mirror: { floors: [5], standSeconds: 2, crackSeconds: 2.4, wakeSeconds: 0.8, difficulty: 'Expert', style: 'Balanced' }, themes: ['castle', 'palace', 'frostkeep'], drawnRooms: expect.any(Array) },
    });
    expect(parse(raw(bundled))).toEqual(bundled.delver);
    expect(warbands).toHaveLength(3);
    // Each theme has its own common and uncommon Troops (docs/plans/delver-troops.md, "Themed Troops"); the castle has two of each.
    expect(troops.filter((p) => p.theme).map((p) => [p.name, p.theme, p.rarity])).toEqual([
      ['Old Bones', 'castle', 'common'],
      ['Old Bones Guard', 'castle', 'common'],
      ["Sultan's Guard", 'palace', 'common'],
      ['Keep Warden', 'frostkeep', 'common'],
      ['Crusader', 'castle', 'uncommon'],
      ['Flagellant', 'castle', 'uncommon'],
      ['Palace Dancer', 'palace', 'uncommon'],
      ['Gaoler', 'frostkeep', 'uncommon'],
    ]);
  });

  it("the bundled roster: every Prefab's look, Troop Rarity, Size, Special, Throwable, Style and Quirks (docs/plans/delver-troops.md, \"The roster by rarity\")", () => {
    const line = (p: (typeof bundled.delver.troops)[number]) => {
      const v = p.variants[0]!;
      const special = v.special ?? (p.unarmed ? 'Suplex' : bundled.weapons[p.weapon]!.special);
      return `${p.name}: ${p.body} ${v.size.join('x')} ${p.unarmed ? 'bare' : p.weapon} + ${special}, ${v.throwable ?? '-'}, ${[v.style, ...(v.quirks ?? [])].join(' ')}${p.theme ? `, only ${p.theme}` : p.minTier === 1 ? '' : `, from tier ${p.minTier}`}`;
    };
    const of = (rarity: string) => bundled.delver.troops.filter((p) => p.rarity === rarity).map(line);
    expect({ common: of('common'), uncommon: of('uncommon'), rare: of('rare') }).toMatchInlineSnapshot(`
      {
        "common": [
          "Goblin: goblin 0.7x0.7 Arming Sword + Primed Blade, -, Tricky Dumb NoThrow Dabbler",
          "Goblin Halberdier: goblin 0.7x0.7 Halberd + Hook and Fling, -, Tricky Dumb NoThrow Dabbler",
          "Goblin Knifer: goblin 0.7x0.7 Dagger + Life Link, -, Tricky Dumb NoThrow Dabbler",
          "Old Bones: bones 1x0.8 Arming Sword + Primed Blade, -, Aggressive Dumb NoThrow Dabbler, only castle",
          "Old Bones Guard: bones 1x0.8 Sword and Shield + Aegis, -, Defensive NoThrow Dabbler, only castle",
          "Sultan's Guard: guard 1.15x1.15 Halberd + Hook and Fling, -, Defensive Slow NoThrow Dabbler, only palace",
          "Keep Warden: warden 1x1 Quarterstaff + Whirlwind, -, Defensive NoThrow Dabbler, only frostkeep",
        ],
        "rare": [
          "Pugilist: brawler 1.1x1.15 bare + Suplex, -, Aggressive Armored NoThrow Eager",
          "Cinder: cinder 1.15x1.1 Sledge Hammer + Hellfire, -, Reckless Armored NoThrow Eager, from tier 2",
          "Jester: jester 0.85x0.8 Dagger + Royal Flush, Fireworks Cannon, Tricky Quick Hopper Eager",
          "Pirate Queen: pirate 1x1 Arming Sword + Hook and Fling, Grappling Hook, Aggressive Eager",
          "Snowman: snowman 1.25x1.4 Sledge Hammer + Royal Flush, -, Reckless Slow Armored NoThrow Eager, from tier 2",
          "Croc: croc 1.2x1.2 Halberd + Whirlwind, -, Aggressive Armored NoThrow Eager, from tier 2",
          "Tin Man: tinman 1.2x1.3 Halberd + Earthshaker, -, Defensive Slow Armored NoThrow Eager, from tier 2",
          "Hamster: hamster 0.7x0.8 Longsword + Flurry, Fuma Shuriken, Showoff Quick Hopper Thrower Eager",
          "Vampiress: vampiress 1.05x0.9 Longsword + Life Link, -, Aggressive NoThrow Eager",
          "Wizard: wizard 1.15x0.85 Quarterstaff + Crescent Wave, Throwing Knives, Skirmisher Watchful Eager",
          "Fortune Teller: seer 0.85x1 Dagger + Primed Blade, Explosive Ace, Counter Watchful Eager",
          "Wraith: wraith 1.15x0.85 Flail + Hook and Fling, -, Pack Hunter NoThrow Eager",
          "Prince: prince 0.95x0.9 Arming Sword + Aegis, Throwing Knives, Defensive Eager",
          "Duelist: duelist 1x0.95 Longsword + Primed Blade, Explosive Ace, Counter Eager",
          "Librarian: librarian 1x0.9 Quarterstaff + Earthshaker, -, Chambermaster NoThrow Eager",
          "Slickman: slickman 1.05x0.95 Quarterstaff + Aegis, -, Balanced Quick NoThrow Eager",
          "Dancing Swords: invisible 1x1 Twin Swords + Whirlwind, -, Showoff Watchful NoThrow Eager",
          "Warden: uruk 1.3x1.35 Flail + Earthshaker, Throwing Spear, Aggressive Juggernaut Watchful Eager",
        ],
        "uncommon": [
          "Sellsword: female 1x1 Arming Sword + Primed Blade, Throwing Knives, Balanced",
          "Mercenary: female 1x1 Longsword + Crescent Wave, Throwing Knives, Balanced",
          "Ork Smasher: uruk 1.05x1.15 Sledge Hammer + Earthshaker, -, Reckless Slow NoThrow",
          "Ork: uruk 1.05x1.15 Halberd + Hook and Fling, -, Aggressive NoThrow",
          "Crusader: templar 1x1.1 Sword and Shield + Aegis, -, Defensive Armored NoThrow, only castle",
          "Flagellant: templar 1x0.9 Flail + Hellfire, -, Aggressive NoThrow, only castle",
          "Acolyte: monk 0.95x1 Quarterstaff + Whirlwind, -, Defensive Hopper NoThrow",
          "Cutthroat: snake 1x0.85 Dagger + Life Link, Fuma Shuriken, Skirmisher",
          "Halberdier: asturian 1.1x1.1 Halberd + Hook and Fling, Throwing Spear, Balanced",
          "Ranger: ranger 1.05x0.9 Twin Swords + Flurry, Throwing Knives, Skirmisher Watchful",
          "Palace Dancer: dancer 1x0.9 Twin Swords + Flurry, Throwing Knives, Showoff Quick, only palace",
          "Gaoler: gaoler 1.15x1.2 Sledge Hammer + Earthshaker, -, Aggressive Slow Armored NoThrow, only frostkeep",
        ],
      }
    `);
  });

  it('gives each Troop Rarity its skill and its Special: commons Beginner and uncommons Skilled with their Weapon\'s, rares Expert with another, ready at once', () => {
    const skill = { common: 'Beginner', uncommon: 'Skilled', rare: 'Expert' } as const;
    const special = (p: (typeof bundled.delver.troops)[number]) => (p.unarmed ? undefined : bundled.weapons[p.weapon]!.special);
    for (const p of bundled.delver.troops) {
      // A giant is met by its own roll, not by its Prefab's rarity.
      for (const v of p.variants.filter((x) => !x.giant)) {
        if (!v.boss) expect(v.difficulty, v.name).toBe(skill[p.rarity!]);
        if (p.rarity === 'rare') {
          // An unarmed one has the bare hands' own, the Suplex, and may name no other.
          if (!p.unarmed) expect(v.special, v.name).toBeDefined();
          if (!p.unarmed) expect(v.special, v.name).not.toBe(special(p));
          expect(v.quirks, v.name).toContain('Eager');
        } else expect(v.special ?? special(p), v.name).toBe(special(p));
        // A common Soldier hardly ever uses a Special, and never throws.
        if (p.rarity === 'common') expect(v.quirks, v.name).toEqual(expect.arrayContaining(['NoThrow', 'Dabbler']));
      }
    }
    // Few commons, more uncommons, most of all rares.
    const count = (rarity: string) => bundled.delver.troops.filter((p) => p.rarity === rarity && p.variants.some((v) => !v.boss)).length;
    expect([count('common'), count('uncommon'), count('rare')]).toEqual([7, 12, 17]);
  });

  it('the bundled Warbands: rares lead only elites in tier 1, some Warbands in tier 2 and most in tier 3', () => {
    const rows = (ts: readonly { troops: readonly { count: number; rarity?: string; skill?: string }[]; relics?: readonly string[]; hpScale: number }[]) =>
      ts.map((t) => [t.troops.map((r) => `${r.count} ${r.rarity}${r.skill ?? ''}`).join(' + '), ...(t.relics ?? []), ...(t.hpScale === 1 ? [] : [`x${t.hpScale}`])].join(', '));
    expect(bundled.delver.warbands.map((t) => ({ guard: rows(t.guard), patrol: rows(t.patrol), elite: rows(t.elite!), boss: [t.boss!.troop, ...rows(t.boss!.guard)] }))).toMatchInlineSnapshot(`
      [
        {
          "boss": [
            "Warden",
            "2 common",
            "1 uncommon",
          ],
          "elite": [
            "2 common + 1 rare, Whetstone, x1.5",
          ],
          "guard": [
            "1 common",
            "2 common",
            "3 common",
            "1 uncommon",
            "1 common + 1 uncommon",
          ],
          "patrol": [
            "1 common",
            "2 common",
            "3 common",
            "1 common + 1 uncommon",
          ],
        },
        {
          "boss": [
            "Grand Duelist",
            "2 uncommon",
            "2 common + 1 uncommon",
          ],
          "elite": [
            "2 common + 1 rare, Whetstone, x1.5",
            "2 uncommon + 1 rare, Heavy Gauntlet, Glass Cannon, x1.5",
          ],
          "guard": [
            "2 common + 1 uncommon",
            "3 common + 1 uncommon",
            "1 common + 2 uncommon",
            "2 uncommon",
            "2 common + 1 rare",
          ],
          "patrol": [
            "3 common + 1 uncommon",
            "2 common + 2 uncommon",
            "4 common",
            "2 common + 1 rare",
          ],
        },
        {
          "boss": [
            "Wraith Lord",
            "2 uncommon + 1 rare",
          ],
          "elite": [
            "1 uncommon + 2 rare, Heavy Gauntlet, Glass Cannon, x1.25",
            "3 common + 2 rare, Whetstone, x1.25",
          ],
          "guard": [
            "2 common + 1 uncommon + 1 rare",
            "1 uncommon + 1 rare",
            "2 uncommon + 1 rare",
            "3 uncommon",
            "3 common + 1 rare",
          ],
          "patrol": [
            "3 common + 1 rare",
            "2 common + 1 uncommon + 1 rare",
            "4 common + 1 uncommon",
            "1 common + 2 uncommon + 1 rare",
          ],
        },
      ]
    `);
    const rare = bundled.delver.warbands.map((t) => [...t.guard, ...t.patrol].filter((b) => b.troops.some((r) => r.rarity === 'rare')).length / (t.guard.length + t.patrol.length));
    expect(rare[0]).toBe(0);
    expect(rare[1]).toBeGreaterThan(0);
    expect(rare[1]).toBeLessThan(0.5);
    expect(rare[2]).toBeGreaterThan(0.5);
    // The first row, which a bigger party adds to, is never the rare one.
    for (const t of bundled.delver.warbands) for (const b of [...t.guard, ...t.patrol, ...t.elite!, ...t.boss!.guard]) expect(b.troops[0]!.rarity).not.toBe('rare');
  });

  it('the bundled Bosses: one a tier, bigger than their Prefab, with a Special of their own', () => {
    const bosses = bundled.delver.warbands.map((t) => bundled.delver.troops[t.boss!.prefab]!.variants[t.boss!.variant]!);
    expect(bosses.map((v) => [v.name, v.hp, v.difficulty, v.size, v.style, v.special, v.throwable, v.relics, v.quirks])).toEqual([
      ['Warden', 250, 'Skilled', [1.3, 1.35], 'Aggressive', 'Earthshaker', 'Throwing Spear', ['Throwable Bandolier'], ['Juggernaut', 'Watchful', 'Eager']],
      ['Grand Duelist', 250, 'Expert', [1.3, 1.2], 'Counter', 'Flurry', 'Explosive Ace', [], ['Juggernaut', 'Watchful', 'Eager']],
      ['Wraith Lord', 300, 'Expert', [1.4, 1.25], 'Aggressive', 'Life Link', 'Grappling Hook', ['Heavy Gauntlet'], ['Juggernaut', 'Watchful', 'Eager']],
    ]);
  });

  it('reads a template row without a skill as any Variant of its Prefabs', () => {
    expect(parse(withGuard([{ troops: [{ count: 2, rarity: 'common' }], hpScale: 1 }])).warbands[0]!.guard[0]!.troops[0]).toEqual({ count: 2, rarity: 'common' });
  });

  const bad: [string, Raw, RegExp][] = [
    ['traitor minDistance 0', { ...raw(), traitor: { minDistance: 0, respawnSeconds: 8, respawnStep: 4, respawnMax: 30 } }, /^delver\.traitor\.minDistance /],
    ['traitor respawnStep negative', { ...raw(), traitor: { minDistance: 20, respawnSeconds: 8, respawnStep: -1, respawnMax: 30 } }, /^delver\.traitor\.respawnStep /],
    ['traitor respawnMax under respawnSeconds', { ...raw(), traitor: { minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 5 } }, /^delver\.traitor\.respawnMax /],
    ['traitor startRage empty', { ...raw(), traitor: { minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 30, startRage: [] } }, /^delver\.traitor\.startRage /],
    ['traitor startRage negative', { ...raw(), traitor: { minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 30, startRage: [45, -1] } }, /^delver\.traitor\.startRage /],
    ['tiers 0', { ...raw(), tiers: 0 }, /^delver\.tiers /],
    ['tiers fractional', { ...raw(), tiers: 1.5 }, /^delver\.tiers /],
    ['floorsPerTier 0', { ...raw(), floorsPerTier: 0 }, /^delver\.floorsPerTier /],
    ['floorsPerTier fractional', { ...raw(), floorsPerTier: 1.5 }, /^delver\.floorsPerTier /],
    ['flowCell not positive', { ...raw(), flowCell: 0 }, /^delver\.flowCell /],
    ['flowCell not 2 (the Floor rule is written for a 2 m cell)', { ...raw(), flowCell: 4 }, /^delver\.flowCell /],
    ['flowCell missing', { ...raw(), flowCell: undefined }, /^delver\.flowCell /],
    ['fireRadius 0', { ...raw(), fireRadius: 0 }, /^delver\.fireRadius /],
    ['fireRadius negative', { ...raw(), fireRadius: -1 }, /^delver\.fireRadius /],
    ['fireRadius missing', { ...raw(), fireRadius: undefined }, /^delver\.fireRadius /],
    ['descendSeconds negative', { ...raw(), descendSeconds: -1 }, /^delver\.descendSeconds /],
    ['descendSeconds missing', { ...raw(), descendSeconds: undefined }, /^delver\.descendSeconds /],
    ['cols fractional', withFloor({ cols: 7.5 }), /^delver\.floor\.cols /],
    ['cols below 2', withFloor({ cols: 1 }), /^delver\.floor\.cols /],
    ['rows below 2', withFloor({ rows: 1 }), /^delver\.floor\.rows /],
    ['rooms below 2', withFloor({ rooms: 1 }), /^delver\.floor\.rooms /],
    ['rooms above cols * rows', withFloor({ rooms: 43 }), /^delver\.floor\.rooms /],
    ['rooms fractional', withFloor({ rooms: 10.5 }), /^delver\.floor\.rooms /],
    ['gaps empty', withFloor({ gaps: [] }), /^delver\.floor\.gaps /],
    ['gap odd', withFloor({ gaps: [22, 24, 25, 28] }), /^delver\.floor\.gaps\[2\] /],
    ['gap not positive', withFloor({ gaps: [22, -24] }), /^delver\.floor\.gaps\[1\] /],
    ['halfSize not a pair', withFloor({ halfSize: [5] }), /^delver\.floor\.halfSize /],
    ['halfSize min below 1', withFloor({ halfSize: [0, 11] }), /^delver\.floor\.halfSize\[0\] /],
    ['halfSize min below 4 (a pedestal would leave its Hall)', withFloor({ halfSize: [3, 11] }), /^delver\.floor\.halfSize\[0\] /],
    ['halfSize descending', withFloor({ halfSize: [8, 5] }), /^delver\.floor\.halfSize\[1\] /],
    ['halfSize fractional', withFloor({ halfSize: [5, 10.5] }), /^delver\.floor\.halfSize\[1\] /],
    ['minPassage too long for the gaps', withFloor({ minPassage: 13 }), /^delver\.floor\.minPassage /],
    ['minPassage below 1', withFloor({ minPassage: 0 }), /^delver\.floor\.minPassage /],
    ['minPassage leaves no metre for a Hall to grow', withFloor({ minPassage: 11 }), /^delver\.floor\.minPassage /],
    ['passage not wider than flowCell', withFloor({ passage: 2 }), /^delver\.floor\.passage /],
    ['passage wider than the smallest Hall', withFloor({ passage: 11 }), /^delver\.floor\.passage /],
    ['cols overflow the field', withFloor({ cols: 8, rooms: 20 }), /^delver\.floor\.cols /],
    ['rows overflow the field', withFloor({ rows: 8, rooms: 20 }), /^delver\.floor\.rows /],
    ['farPercent above 100', withFloor({ farPercent: 101 }), /^delver\.floor\.farPercent /],
    ['loops descending', withFloor({ loops: [5, 3] }), /^delver\.floor\.loops\[1\] /],
    ['loops negative', withFloor({ loops: [-1, 3] }), /^delver\.floor\.loops\[0\] /],
    ['rests min 0', withFloor({ rests: [0, 2] }), /^delver\.floor\.rests\[0\] /],
    ['treasures negative', withFloor({ treasures: -1 }), /^delver\.floor\.treasures /],
    ['emptyPercent above 100', withFloor({ emptyPercent: 120 }), /^delver\.floor\.emptyPercent /],
    ['patrols fractional', withFloor({ patrols: 1.5 }), /^delver\.floor\.patrols /],
    ['follow below 1', withFloor({ follow: 0.9 }), /^delver\.floor\.follow /],
    ['maxAttempts 0', withFloor({ maxAttempts: 0 }), /^delver\.floor\.maxAttempts /],
    ['levels missing', withFloor({ levels: undefined }), /^delver\.floor\.levels /],
    ['levels.max fractional', withFloor({ levels: { ...LEVELS, max: 1.5 } }), /^delver\.floor\.levels\.max /],
    ['levels.max negative', withFloor({ levels: { ...LEVELS, max: -1 } }), /^delver\.floor\.levels\.max /],
    ['levels.max 13', withFloor({ levels: { ...LEVELS, max: 13 } }), /^delver\.floor\.levels\.max /],
    ['levels.min 0', withFloor({ levels: { ...LEVELS, min: 0 } }), /^delver\.floor\.levels\.min /],
    ['levels.min above max + 1', withFloor({ levels: { ...LEVELS, min: 12 } }), /^delver\.floor\.levels\.min /],
    ['levels.changePercent 101', withFloor({ levels: { ...LEVELS, changePercent: 101 } }), /^delver\.floor\.levels\.changePercent /],
    ['levels.changePercent fractional', withFloor({ levels: { ...LEVELS, changePercent: 0.5 } }), /^delver\.floor\.levels\.changePercent /],
    ['levels.galleryPercent negative', withFloor({ levels: { ...LEVELS, galleryPercent: -1 } }), /^delver\.floor\.levels\.galleryPercent /],
    ['minPassage under 2 * LEVEL_RISE with levels', withFloor({ minPassage: 3 }), /^delver\.floor\.minPassage /],
    ['turnPercent missing', withFloor({ turnPercent: undefined }), /^delver\.floor\.turnPercent /],
    ['turnPercent above 100', withFloor({ turnPercent: 101 }), /^delver\.floor\.turnPercent /],
    ['heights with no level to climb', withFloor({ heights: { ...raw(bundled).floor.heights as object, maxDrop: 0 } }), /^delver\.floor\.heights\.maxDrop/],
    ['pairs with a percent over 100', withFloor({ pairs: { ...raw(bundled).floor.pairs as object, pitPillars: 101 } }), /^delver\.floor\.pairs\.pitPillars/],
    ['edges with lava nearer the centre than its Soldiers stand', withFloor({ edges: { ...raw(bundled).floor.edges as object, dry: 3 } }), /^delver\.floor\.edges\.dry/],
    ['edges with lava no deeper than a step', withFloor({ edges: { ...raw(bundled).floor.edges as object, lavaDepth: 1 } }), /^delver\.floor\.edges\.lavaDepth/],
    ['edges with an odd width', withFloor({ edges: { ...raw(bundled).floor.edges as object, wide: [3] } }), /^delver\.floor\.edges\.wide/],
    ['posts with a percent over 100', withFloor({ posts: { ...raw(bundled).floor.posts as object, percent: 101 } }), /^delver\.floor\.posts\.percent/],
    ['posts with a leash inside the hold distance', withFloor({ posts: { ...raw(bundled).floor.posts as object, hold: { distance: 9, seconds: 1, leash: 5, leashSeconds: 1, down: 6 } } }), /^delver\.floor\.posts\.hold\.leash/],
    ['posts with a negative weight', withFloor({ posts: { percent: 50, weights: { brink: -1, bank: 1, high: 1, hidden: 1 } } }), /^delver\.floor\.posts\.weights\.brink/],
    ['skeleton with no growth', withFloor({ skeleton: { ...raw(bundled).floor.skeleton as object, growth: { warren: 0, spine: 0, hub: 0 } } }), /^delver\.floor\.skeleton\.growth/],
    ['skeleton with a side room too small', withFloor({ skeleton: { ...raw(bundled).floor.skeleton as object, sideRooms: { percent: 0, half: [4, 7] } } }), /^delver\.floor\.skeleton\.sideRooms\.half/],
    ['skeleton with a width no wider than a Passage', withFloor({ skeleton: { ...raw(bundled).floor.skeleton as object, widths: [3] } }), /^delver\.floor\.skeleton\.widths/],
    ['skeleton with an even width', withFloor({ skeleton: { ...raw(bundled).floor.skeleton as object, widths: [6] } }), /^delver\.floor\.skeleton\.widths/],
    ['angledPercent above 100', withFloor({ angledPercent: [101] }), /^delver\.floor\.angledPercent/],
    ['turnPercent fractional', withFloor({ turnPercent: 0.5 }), /^delver\.floor\.turnPercent /],
    ['turnPercent negative', withFloor({ turnPercent: -1 }), /^delver\.floor\.turnPercent /],
    ['great missing', withFloor({ great: undefined }), /^delver\.floor\.great /],
    ['great.count not a pair', withFloor({ great: { ...GREAT, count: [1] } }), /^delver\.floor\.great\.count /],
    ['great.count negative', withFloor({ great: { ...GREAT, count: [-1, 1] } }), /^delver\.floor\.great\.count\[0\] /],
    ['great.count fractional', withFloor({ great: { ...GREAT, count: [0, 1.5] } }), /^delver\.floor\.great\.count\[1\] /],
    ['great.count descending', withFloor({ great: { ...GREAT, count: [2, 1] } }), /^delver\.floor\.great\.count\[1\] /],
    ['great.count[0] 0 with count[1] above 0', withFloor({ great: { ...GREAT, count: [0, 1] } }), /^delver\.floor\.great\.count\[0\] /],
    ['great.count above 4', withFloor({ great: { ...GREAT, count: [1, 5] } }), /^delver\.floor\.great\.count\[1\] /],
    ['great.half not a pair', withFloor({ great: { ...GREAT, half: [12] } }), /^delver\.floor\.great\.half /],
    ['great.half descending', withFloor({ great: { ...GREAT, half: [16, 12] } }), /^delver\.floor\.great\.half\[1\] /],
    ['great.half fractional', withFloor({ great: { ...GREAT, half: [12, 15.5] } }), /^delver\.floor\.great\.half\[1\] /],
    ['great.half[0] not above halfSize[1]', withFloor({ great: { ...GREAT, half: [11, 16] } }), /^delver\.floor\.great\.half\[0\] /],
    ['shapes missing', withFloor({ shapes: undefined }), /^delver\.floor\.shapes /],
    ['shapes.percent above 100', withFloor({ shapes: { ...SHAPES, percent: 101 } }), /^delver\.floor\.shapes\.percent /],
    ['shapes.percent fractional', withFloor({ shapes: { ...SHAPES, percent: 0.5 } }), /^delver\.floor\.shapes\.percent /],
    ['shapes.percent negative', withFloor({ shapes: { ...SHAPES, percent: -1 } }), /^delver\.floor\.shapes\.percent /],
    ['shapes.weights missing', withFloor({ shapes: { percent: 0 } }), /^delver\.floor\.shapes\.weights /],
    ['shapes.weights key missing', withFloor({ shapes: { percent: 0, weights: { L: 1, T: 1, cross: 1 } } }), /^delver\.floor\.shapes\.weights\.ring /],
    ['shapes.weights extra key', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, ringg: 1 } } }), /^delver\.floor\.shapes\.weights\.ringg /],
    ['shapes.weights negative', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, T: -1 } } }), /^delver\.floor\.shapes\.weights\.T /],
    ['shapes.weights fractional', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, L: 1.5 } } }), /^delver\.floor\.shapes\.weights\.L /],
    ['shapes.weights.octagon not a list', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, octagon: 1 } } }), /^delver\.floor\.shapes\.weights\.octagon /],
    ['shapes.weights.octagon empty', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, octagon: [] } } }), /^delver\.floor\.shapes\.weights\.octagon /],
    ['shapes.weights.octagon fractional', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, octagon: [1, 0.5] } } }), /^delver\.floor\.shapes\.weights\.octagon\[1\] /],
    ['shapes.weights.round fractional', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, round: [1, 0.5] } } }), /^delver\.floor\.shapes\.weights\.round\[1\] /],
    ['shapes.weights.cavern empty', withFloor({ shapes: { percent: 0, weights: { ...SHAPES.weights, cavern: [] } } }), /^delver\.floor\.shapes\.weights\.cavern /],
    ['shapes.weights all 0', withFloor({ shapes: { percent: 0, weights: { L: 0, T: 0, cross: 0, ring: 0 } } }), /^delver\.floor\.shapes\.weights /],
    ['lava missing', withFloor({ lava: undefined }), /^delver\.floor\.lava /],
    ['lava.percent not a list', withFloor({ lava: { ...LAVA, percent: 25 } }), /^delver\.floor\.lava\.percent /],
    ['lava.percent empty', withFloor({ lava: { ...LAVA, percent: [] } }), /^delver\.floor\.lava\.percent /],
    ['lava.percent entry above 100', withFloor({ lava: { ...LAVA, percent: [25, 101] } }), /^delver\.floor\.lava\.percent\[1\] /],
    ['lava.percent entry negative', withFloor({ lava: { ...LAVA, percent: [-1] } }), /^delver\.floor\.lava\.percent\[0\] /],
    ['lava.percent entry fractional', withFloor({ lava: { ...LAVA, percent: [0.5] } }), /^delver\.floor\.lava\.percent\[0\] /],
    ['lava.free.percent entry above 100', withFloor({ lava: { ...LAVA, free: { percent: [15, 101], roundPercent: 50, diagonalPercent: 50 } } }), /^delver\.floor\.lava\.free\.percent\[1\] /],
    ['lava.free.roundPercent missing', withFloor({ lava: { ...LAVA, free: { percent: [15], diagonalPercent: 50 } } }), /^delver\.floor\.lava\.free\.roundPercent /],
    ['lava.weights missing', withFloor({ lava: { percent: [0], twoPercent: 40 } }), /^delver\.floor\.lava\.weights /],
    ['lava.weights key missing', withFloor({ lava: { ...LAVA, weights: { pit: 1, river: 1 } } }), /^delver\.floor\.lava\.weights\.trough /],
    ['lava.weights extra key', withFloor({ lava: { ...LAVA, weights: { ...LAVA.weights, moat: 1 } } }), /^delver\.floor\.lava\.weights\.moat /],
    ['lava.weights negative', withFloor({ lava: { ...LAVA, weights: { ...LAVA.weights, pit: -1 } } }), /^delver\.floor\.lava\.weights\.pit /],
    ['lava.weights fractional', withFloor({ lava: { ...LAVA, weights: { ...LAVA.weights, river: 1.5 } } }), /^delver\.floor\.lava\.weights\.river /],
    ['lava.weights all 0', withFloor({ lava: { ...LAVA, weights: { pit: 0, river: 0, trough: 0 } } }), /^delver\.floor\.lava\.weights /],
    ['lava.twoPercent missing', withFloor({ lava: { percent: [0], weights: LAVA.weights } }), /^delver\.floor\.lava\.twoPercent /],
    ['lava.twoPercent above 100', withFloor({ lava: { ...LAVA, twoPercent: 101 } }), /^delver\.floor\.lava\.twoPercent /],
    ['lava.twoPercent fractional', withFloor({ lava: { ...LAVA, twoPercent: 0.5 } }), /^delver\.floor\.lava\.twoPercent /],
    ['lava.twoPercent negative', withFloor({ lava: { ...LAVA, twoPercent: -1 } }), /^delver\.floor\.lava\.twoPercent /],
    ['setPieces missing', withFloor({ setPieces: undefined }), /^delver\.floor\.setPieces /],
    ['prisoners missing', withFloor({ prisoners: undefined }), /^delver\.floor\.prisoners /],
    ['mirror.floors with the first Floor', withFloor({ mirror: { ...MIRROR, floors: [1] } }), /^delver\.floor\.mirror\.floors\[0\] /],
    ['mirror.difficulty unknown', withFloor({ mirror: { ...MIRROR, difficulty: 'Godlike' } }), /^delver\.floor\.mirror\.difficulty /],
    ['mirror.crackSeconds zero', withFloor({ mirror: { ...MIRROR, crackSeconds: 0 } }), /crackSeconds/],
    ['prisoners.percent empty', withFloor({ prisoners: { percent: [] } }), /^delver\.floor\.prisoners\.percent /],
    ['prisoners.percent entry above 100', withFloor({ prisoners: { percent: [10, 101] } }), /^delver\.floor\.prisoners\.percent\[1\] /],
    ['setPieces.percent not a list', withFloor({ setPieces: { ...SET_PIECES, percent: 10 } }), /^delver\.floor\.setPieces\.percent /],
    ['setPieces.percent empty', withFloor({ setPieces: { ...SET_PIECES, percent: [] } }), /^delver\.floor\.setPieces\.percent /],
    ['setPieces.percent entry above 100', withFloor({ setPieces: { ...SET_PIECES, percent: [10, 101] } }), /^delver\.floor\.setPieces\.percent\[1\] /],
    ['setPieces.percent entry negative', withFloor({ setPieces: { ...SET_PIECES, percent: [-1] } }), /^delver\.floor\.setPieces\.percent\[0\] /],
    ['setPieces.percent entry fractional', withFloor({ setPieces: { ...SET_PIECES, percent: [0.5] } }), /^delver\.floor\.setPieces\.percent\[0\] /],
    ['setPieces.rooms empty', withFloor({ setPieces: { ...SET_PIECES, rooms: [] } }), /^delver\.floor\.setPieces\.rooms /],
    ['setPieces.rooms entry fractional', withFloor({ setPieces: { ...SET_PIECES, rooms: [0, 1.5] } }), /^delver\.floor\.setPieces\.rooms\[1\] /],
    ['setPieces.rooms above 0 with no room file', withFloor({ setPieces: { ...SET_PIECES, rooms: [2] } }), /^delver\.floor\.setPieces\.rooms /],
    ['setPieces.weights missing', withFloor({ setPieces: { percent: [0] } }), /^delver\.floor\.setPieces\.weights /],
    ['setPieces.weights key missing', withFloor({ setPieces: { ...SET_PIECES, weights: { cross: 1, uphill: 1, room: 0 } } }), /^delver\.floor\.setPieces\.weights\.spiral /],
    ['setPieces.weights extra key', withFloor({ setPieces: { ...SET_PIECES, weights: { ...SET_PIECES.weights, maze: 1 } } }), /^delver\.floor\.setPieces\.weights\.maze /],
    ['setPieces.weights negative', withFloor({ setPieces: { ...SET_PIECES, weights: { ...SET_PIECES.weights, cross: -1 } } }), /^delver\.floor\.setPieces\.weights\.cross /],
    ['setPieces.weights fractional', withFloor({ setPieces: { ...SET_PIECES, weights: { ...SET_PIECES.weights, uphill: 1.5 } } }), /^delver\.floor\.setPieces\.weights\.uphill /],
    ['setPieces.weights.room missing (Stage 7g)', withFloor({ setPieces: { ...SET_PIECES, weights: { cross: 1, uphill: 1, spiral: 1 } } }), /^delver\.floor\.setPieces\.weights\.room /],
    ['setPieces.weights.room above 0 with no room file', withFloor({ setPieces: { ...SET_PIECES, weights: { cross: 1, uphill: 1, spiral: 1, room: 1 } } }), /^delver\.floor\.setPieces\.weights\.room .*room file/],
    ['a bad drawn room', withFloor({ drawnRooms: [{ name: 'x' }] }), /^delver\.drawnRooms\[0\] \(x\)\.half/],
    ['setPieces.weights all 0', withFloor({ setPieces: { ...SET_PIECES, weights: { cross: 0, uphill: 0, spiral: 0, room: 0 } } }), /^delver\.floor\.setPieces\.weights /],
    ['a Spiral with levels.max under 3', withFloor({ setPieces: { percent: [10], weights: SET_PIECES.weights }, levels: { max: 2, min: 2, changePercent: 35, galleryPercent: 40 } }), /^delver\.floor\.setPieces\.weights\.spiral .*levels\.max/],
    ['an Uphill with levels.max 0', withFloor({ setPieces: { percent: [10], weights: { cross: 1, uphill: 1, spiral: 0, room: 0 } }, features: { ...FEATURES, percent: 0 }, levels: { max: 0, min: 1, changePercent: 0, galleryPercent: 0 } }), /^delver\.floor\.setPieces\.weights\.uphill .*levels\.max/],
    ['features missing', withFloor({ features: undefined }), /^delver\.floor\.features /],
    ['features.percent above 100', withFloor({ features: { ...FEATURES, percent: 101 } }), /^delver\.floor\.features\.percent /],
    ['features.percent fractional', withFloor({ features: { ...FEATURES, percent: 0.5 } }), /^delver\.floor\.features\.percent /],
    ['features.percent negative', withFloor({ features: { ...FEATURES, percent: -1 } }), /^delver\.floor\.features\.percent /],
    ['features.percent above 0 with levels.max 0', withFloor({ features: { ...FEATURES, percent: 50 }, levels: { max: 0, min: 1, changePercent: 0, galleryPercent: 0 } }), /^delver\.floor\.features\.percent .*levels\.max/],
    ['features.weights missing', withFloor({ features: { percent: 0, threePercent: 40, deepPercent: [25], daisPercent: 0 } }), /^delver\.floor\.features\.weights /],
    ['features.weights key missing', withFloor({ features: { ...FEATURES, weights: { split: 1 } } }), /^delver\.floor\.features\.weights\.pit /],
    ['features.weights typo', withFloor({ features: { ...FEATURES, weights: { split: 1, pitt: 1 } } }), /^delver\.floor\.features\.weights\.pitt /],
    ['features.weights negative', withFloor({ features: { ...FEATURES, weights: { split: -1, pit: 1 } } }), /^delver\.floor\.features\.weights\.split /],
    ['features.weights fractional', withFloor({ features: { ...FEATURES, weights: { split: 1.5, pit: 1 } } }), /^delver\.floor\.features\.weights\.split /],
    ['features.weights all 0', withFloor({ features: { ...FEATURES, weights: { split: 0, pit: 0 } } }), /^delver\.floor\.features\.weights /],
    ['features.threePercent above 100', withFloor({ features: { ...FEATURES, threePercent: 101 } }), /^delver\.floor\.features\.threePercent /],
    ['features.threePercent fractional', withFloor({ features: { ...FEATURES, threePercent: 0.5 } }), /^delver\.floor\.features\.threePercent /],
    ['features.threePercent negative', withFloor({ features: { ...FEATURES, threePercent: -1 } }), /^delver\.floor\.features\.threePercent /],
    ['features.deepPercent not a list', withFloor({ features: { ...FEATURES, deepPercent: 25 } }), /^delver\.floor\.features\.deepPercent /],
    ['features.deepPercent empty', withFloor({ features: { ...FEATURES, deepPercent: [] } }), /^delver\.floor\.features\.deepPercent /],
    ['features.deepPercent entry above 100', withFloor({ features: { ...FEATURES, deepPercent: [25, 101] } }), /^delver\.floor\.features\.deepPercent\[1\] /],
    ['features.deepPercent entry fractional', withFloor({ features: { ...FEATURES, deepPercent: [0.5] } }), /^delver\.floor\.features\.deepPercent\[0\] /],
    ['features.daisPercent missing', withFloor({ features: { percent: 0, weights: { split: 1, pit: 1 }, threePercent: 40, deepPercent: [25] } }), /^delver\.floor\.features\.daisPercent /],
    ['features.daisPercent above 100', withFloor({ features: { ...FEATURES, daisPercent: 101 } }), /^delver\.floor\.features\.daisPercent /],
    ['features.daisPercent fractional', withFloor({ features: { ...FEATURES, daisPercent: 0.5 } }), /^delver\.floor\.features\.daisPercent /],
    ['features.daisPercent negative', withFloor({ features: { ...FEATURES, daisPercent: -1 } }), /^delver\.floor\.features\.daisPercent /],
    ['features.deepPercent entry negative', withFloor({ features: { ...FEATURES, deepPercent: [-1] } }), /^delver\.floor\.features\.deepPercent\[0\] /],
    ['galleries missing', withFloor({ galleries: undefined }), /^delver\.floor\.galleries /],
    ['galleries.wrapPercent missing', withFloor({ galleries: { uPercent: 30, stairPercent: 0 } }), /^delver\.floor\.galleries\.wrapPercent /],
    ['galleries.wrapPercent above 100', withFloor({ galleries: { ...GALLERIES, wrapPercent: 101 } }), /^delver\.floor\.galleries\.wrapPercent /],
    ['galleries.wrapPercent fractional', withFloor({ galleries: { ...GALLERIES, wrapPercent: 0.5 } }), /^delver\.floor\.galleries\.wrapPercent /],
    ['galleries.wrapPercent negative', withFloor({ galleries: { ...GALLERIES, wrapPercent: -1 } }), /^delver\.floor\.galleries\.wrapPercent /],
    ['galleries.uPercent above 100', withFloor({ galleries: { ...GALLERIES, uPercent: 101 } }), /^delver\.floor\.galleries\.uPercent /],
    ['galleries.uPercent fractional', withFloor({ galleries: { ...GALLERIES, uPercent: 0.5 } }), /^delver\.floor\.galleries\.uPercent /],
    ['galleries.uPercent negative', withFloor({ galleries: { ...GALLERIES, uPercent: -1 } }), /^delver\.floor\.galleries\.uPercent /],
    ['galleries.stairPercent above 100', withFloor({ galleries: { ...GALLERIES, stairPercent: 101 } }), /^delver\.floor\.galleries\.stairPercent /],
    ['galleries.stairPercent fractional', withFloor({ galleries: { ...GALLERIES, stairPercent: 0.5 } }), /^delver\.floor\.galleries\.stairPercent /],
    ['galleries.stairPercent negative', withFloor({ galleries: { ...GALLERIES, stairPercent: -1 } }), /^delver\.floor\.galleries\.stairPercent /],
    ['pillars missing', withFloor({ pillars: undefined }), /^delver\.floor\.pillars /],
    ['pillars.percent above 100', withFloor({ pillars: { ...PILLARS, percent: 101 } }), /^delver\.floor\.pillars\.percent /],
    ['pillars.percent fractional', withFloor({ pillars: { ...PILLARS, percent: 0.5 } }), /^delver\.floor\.pillars\.percent /],
    ['pillars.weights key missing', withFloor({ pillars: { percent: 0, weights: { colonnade: 1 } } }), /^delver\.floor\.pillars\.weights\.grid /],
    ['pillars.shapes key unknown', withFloor({ pillars: { ...PILLARS, shapes: { square: [1], octagon: [1], diamond: [1], round: [1] } } }), /^delver\.floor\.pillars\.shapes\.round /],
    ['pillars.shapes weight fractional', withFloor({ pillars: { ...PILLARS, shapes: { square: [1], octagon: [0.5], diamond: [1] } } }), /^delver\.floor\.pillars\.shapes\.octagon\[0\] /],
    ['pillars.shapes all 0 on a tier', withFloor({ pillars: { ...PILLARS, shapes: { square: [1, 0], octagon: [0], diamond: [0] } } }), /^delver\.floor\.pillars\.shapes .*tier 2/],
    ['pillars.cover.percent above 100', withFloor({ pillars: { ...PILLARS, cover: { percent: [10, 101], highPercent: 0 } } }), /^delver\.floor\.pillars\.cover\.percent\[1\] /],
    ['pillars.cover.highPercent missing', withFloor({ pillars: { ...PILLARS, cover: { percent: [10] } } }), /^delver\.floor\.pillars\.cover\.highPercent /],
    ['pillars.weights extra key', withFloor({ pillars: { percent: 0, weights: { colonnade: 1, grid: 1, row: 1 } } }), /^delver\.floor\.pillars\.weights\.row /],
    ['pillars.weights negative', withFloor({ pillars: { percent: 0, weights: { colonnade: -1, grid: 1 } } }), /^delver\.floor\.pillars\.weights\.colonnade /],
    ['pillars.weights all 0', withFloor({ pillars: { percent: 0, weights: { colonnade: 0, grid: 0 } } }), /^delver\.floor\.pillars\.weights /],
    ['great.half[1] too long for the gaps', withFloor({ great: { ...GREAT, half: [12, 20] } }), /^delver\.floor\.great\.half\[1\] /],
    ...(['sight', 'leash', 'forgetSeconds', 'chaseSpeed', 'closeIn', 'arrive'] as const).flatMap((key): [string, Raw, RegExp][] => [
      [`${key} 0`, withKey({ [key]: 0 }), new RegExp(`^delver\\.${key} `)],
      [`${key} negative`, withKey({ [key]: -1 }), new RegExp(`^delver\\.${key} `)],
      [`${key} missing`, withKey({ [key]: undefined }), new RegExp(`^delver\\.${key} `)],
    ]),
    ...(['postFill', 'patrolFill'] as const).flatMap((key): [string, Raw, RegExp][] => [
      [`${key} above 100`, withKey({ [key]: 101 }), new RegExp(`^delver\\.${key} `)],
      [`${key} fractional`, withKey({ [key]: 50.5 }), new RegExp(`^delver\\.${key} `)],
      [`${key} negative`, withKey({ [key]: -1 }), new RegExp(`^delver\\.${key} `)],
    ]),
    ['perPlayerSoldiers negative', withKey({ perPlayerSoldiers: -0.5 }), /^delver\.perPlayerSoldiers /],
    ['perPlayerSoldiers missing', withKey({ perPlayerSoldiers: undefined }), /^delver\.perPlayerSoldiers /],
    ['easyPerPlayerSoldiers negative', withKey({ easyPerPlayerSoldiers: -1 }), /^delver\.easyPerPlayerSoldiers /],
    ['attackSlots too short', withKey({ attackSlots: [4, 3, 3] }), /^delver\.attackSlots /],
    ['attackSlots too long', withKey({ attackSlots: [4, 3, 3, 3, 3] }), /^delver\.attackSlots /],
    ['attackSlots entry 0', withKey({ attackSlots: [4, 0, 3, 3] }), /^delver\.attackSlots\[1\] /],
    ['attackSlots entry fractional', withKey({ attackSlots: [4, 3, 2.5, 3] }), /^delver\.attackSlots\[2\] /],
    ['attackSlots one Bubble overflows the Pool', withKey({ attackSlots: [16, 3, 3, 3] }), /^delver\.attackSlots\[0\] /],
    ['attackSlots four Bubbles overflow the Pool', withKey({ attackSlots: [4, 3, 3, 4] }), /^delver\.attackSlots\[3\] /],
    ['tierHp too short', withKey({ tierHp: [1, 1.25] }), /^delver\.tierHp /],
    ['tierHp not positive', withKey({ tierHp: [1, 0, 1.5] }), /^delver\.tierHp\[1\] /],
    ['giantPace.floors 0', withKey({ giantPace: { first: 2, floors: 0 } }), /^delver.giantPace.floors /],
    ['restEvery 0', withKey({ restEvery: 0 }), /^delver.restEvery /],
    ['tierRooms too short', withKey({ tierRooms: [7, 10] }), /^delver\.tierRooms /],
    ['tierRooms below 2', withKey({ tierRooms: [1, 10, 20] }), /^delver\.tierRooms\[0\] /],
    ['tierRooms above cols * rows', withKey({ tierRooms: [7, 43, 20] }), /^delver\.tierRooms\[1\] /],
    ['tierRooms fractional', withKey({ tierRooms: [7, 10, 20.5] }), /^delver\.tierRooms\[2\] /],
    ['warbands too short', withKey({ warbands: (raw().warbands as unknown[]).slice(0, 2) }), /^delver\.warbands /],
    ['guard pool empty', withGuard([]), /^delver\.warbands\[0\]\.guard /],
    ['patrol pool empty', withKey({ warbands: (raw().warbands as Record<string, unknown>[]).map((t, i) => (i === 2 ? { ...t, patrol: [] } : t)) }), /^delver\.warbands\[2\]\.patrol /],
    ['template without Troops', withGuard([{ troops: [], hpScale: 1 }]), /^delver\.warbands\[0\]\.guard\[0\]\.troops /],
    ['unknown skill', withGuard([{ troops: [{ skill: 'Godlike', count: 1 }], hpScale: 1 }]), /^delver\.warbands\[0\]\.guard\[0\]\.troops\[0\]\.skill /],
    ['a row naming a Troop rather than a skill', withGuard([{ troops: [{ troop: 'Levy', count: 1 }], hpScale: 1 }]), /^delver\.warbands\[0\]\.guard\[0\]\.troops\[0\]\.troop /],
    ['count 0', withGuard([levy(0)]), /^delver\.warbands\[0\]\.guard\[0\]\.troops\[0\]\.count /],
    ['count fractional', withGuard([levy(1.5)]), /^delver\.warbands\[0\]\.guard\[0\]\.troops\[0\]\.count /],
    ['template above squad.size', withGuard([levy(tuning.battle.squad.size + 1)]), /^delver\.warbands\[0\]\.guard\[0\]\.troops /],
    ['hpScale 0', withGuard([{ ...levy(3), hpScale: 0 }]), /^delver\.warbands\[0\]\.guard\[0\]\.hpScale /],
    ['stairsGuard not a boolean', withKey({ stairsGuard: 1 }), /^delver\.stairsGuard /],
    ['elitePosts negative', withKey({ elitePosts: -1 }), /^delver\.elitePosts /],
    ['elitePosts fractional', withKey({ elitePosts: 1.5 }), /^delver\.elitePosts /],
    ['elite template without relics', withTier({ elite: [{ troops: [{ skill: 'Beginner', count: 1 }], hpScale: 1 }] }), /^delver\.warbands\[2\]\.elite\[0\]\.relics /],
    ['elite template with an unknown Relic', withTier({ elite: [{ ...eliteOf()[0]!, relics: ['Nope'] }] }), /^delver\.warbands\[2\]\.elite\[0\]\.relics\[0\] /],
    ['elite template with too many Relics', withTier({ elite: [{ ...eliteOf()[0]!, relics: ['Whetstone', 'Whetstone', 'Whetstone'] }] }), /^delver\.warbands\[2\]\.elite\[0\]\.relics /],
    ['relics key on a guard template', withGuard([{ ...levy(1), relics: ['Whetstone'] }]), /^delver\.warbands\[0\]\.guard\[0\]\.relics /],
    ['relics key on a patrol template', withTier({ patrol: [{ ...levy(1), relics: ['Whetstone'] }] }), /^delver\.warbands\[2\]\.patrol\[0\]\.relics /],
    ['boss naming no Variant', withTier({ boss: { ...bossOf(), troop: 'Dragon' } }), /^delver\.warbands\[2\]\.boss\.troop /],
    ['boss naming a Variant that is not a Boss\'s', withTier({ boss: { ...bossOf(), troop: 'Uruk (Beginner)' } }), /^delver\.warbands\[2\]\.boss\.troop /],
    ['troops empty', withKey({ troops: [] }), /^delver\.troops /],
    ['troops missing', withKey({ troops: undefined }), /^delver\.troops /],
    ['Prefab name empty', withPrefab(0, { name: '' }), /^delver\.troops\[0\]\.name /],
    ['Prefab named twice', withPrefab(1, { name: 'Sellsword' }), /^delver\.troops\[1\]\.name /],
    ['Prefab body empty', withPrefab(0, { body: '' }), /^delver\.troops\[0\]\.body /],
    ['Prefab weapon unknown', withPrefab(0, { weapon: 'Banana' }), /^delver\.troops\[0\]\.weapon /],
    ['two Prefabs of one look', withPrefab(1, { body: 'female', weapon: 'Arming Sword' }), /^delver\.troops\[1\] /],
    ['Prefab style unknown', withPrefab(0, { style: 'Sleepy' }), /^delver\.troops\[0\]\.style /],
    ['Prefab mods not a multiplier', withPrefab(0, { mods: { maxHp: 2 } }), /^delver\.troops\[0\]\.mods\.maxHp /],
    ['Prefab windUp 0', withPrefab(0, { windUp: 0 }), /^delver\.troops\[0\]\.windUp/],
    ['Prefab windUp not a number', withPrefab(0, { windUp: 'slow' }), /^delver\.troops\[0\]\.windUp/],
    ['Prefab windUp named in its mods too', withPrefab(0, { windUp: 1.5, mods: { windUp: 1.2 } }), /^delver\.troops\[0\]\.windUp /],
    ['Variant windUp negative', withPrefab(0, {}, 0, { windUp: -1 }), /^delver\.troops\[0\]\.variants\[0\]\.windUp/],
    ['Prefab hitChance above 1', withPrefab(0, { hitChance: 2 }), /^delver\.troops\[0\]\.hitChance /],
    ['Prefab without Variants', withPrefab(0, { variants: [] }), /^delver\.troops\[0\]\.variants /],
    ['Variant hp 0', withPrefab(0, {}, 0, { hp: 0 }), /^delver\.troops\[0\]\.variants\[0\]\.hp /],
    ['Variant difficulty unknown', withPrefab(0, {}, 0, { difficulty: 'Godlike' }), /^delver\.troops\[0\]\.variants\[0\]\.difficulty /],
    ['Variant style unknown', withPrefab(0, {}, 0, { style: 'random' }), /^delver\.troops\[0\]\.variants\[0\]\.style /],
    ['Prefab Quirk unknown', withPrefab(0, { quirks: ['Sleepy'] }), /^delver\.troops\[0\]\.quirks\[0\] .*one of the Quirks \(Dumb, Hopper/],
    ['Prefab Quirks not a list', withPrefab(0, { quirks: 'Dumb' }), /^delver\.troops\[0\]\.quirks /],
    ['Variant Quirk unknown', withPrefab(0, {}, 0, { quirks: ['Dumb', 'Clumsy'] }), /^delver\.troops\[0\]\.variants\[0\]\.quirks\[1\] .*one of the Quirks \(Dumb, Hopper, Slow/],
    ['Variant Quirk twice', withPrefab(0, {}, 0, { quirks: ['Dumb', 'Dumb'] }), /^delver\.troops\[0\]\.variants\[0\]\.quirks\[1\] /],
    ['Variant relic unknown', withPrefab(0, {}, 0, { relics: ['Nope'] }), /^delver\.troops\[0\]\.variants\[0\]\.relics\[0\] /],
    ['Variant with too many Relics', withPrefab(0, {}, 0, { relics: ['Whetstone', 'Whetstone', 'Whetstone'] }), /^delver\.troops\[0\]\.variants\[0\]\.relics /],
    ['Variant damage reversed', withPrefab(0, {}, 0, { damage: [5, 2] }), /^delver\.troops\[0\]\.variants\[0\]\.damage /],
    ['Variant boss not true', withPrefab(0, {}, 0, { boss: 'yes' }), /^delver\.troops\[0\]\.variants\[0\]\.boss /],
    ['Variant named twice', withPrefab(0, {}, 0, { name: 'Warden' }), /^delver\.troops\[\d+\]\.variants\[\d+\]\.name /],
    ['Prefab missing a skill the templates name', withPrefab(0, {}, 2, { difficulty: 'Skilled', name: 'Sellsword (Skilled again)' }), /^delver\.troops\[0\]\.variants .*Expert/],
    ['no Prefab fills rows', withKey({ troops: [{ name: 'Lone', body: 'uruk', weapon: 'Sledge Hammer', variants: [{ name: 'Warden', boss: true, difficulty: 'Skilled', hp: 250 }] }] }), /^delver\.troops /],
    ['prefabsPerFloor 0', withKey({ prefabsPerFloor: 0 }), /^delver\.prefabsPerFloor /],
    ['prefabsPerFloor fractional', withKey({ prefabsPerFloor: 1.5 }), /^delver\.prefabsPerFloor /],
    ['Prefab size too small', withPrefab(0, { size: [0.5, 1] }), /^delver\.troops\[0\]\.size /],
    ['Prefab size off the step', withPrefab(0, { size: [1, 1.03] }), /^delver\.troops\[0\]\.size /],
    ['Variant size of one part', withPrefab(0, {}, 0, { size: [1] }), /^delver\.troops\[0\]\.variants\[0\]\.size /],
    ['Variant size too big', withPrefab(0, {}, 0, { size: [1, 1.5] }), /^delver\.troops\[0\]\.variants\[0\]\.size /],
    ['Prefab tint not a colour', withPrefab(0, { tint: 'black' }), /^delver\.troops\[0\]\.tint /],
    ['Variant tint not a colour', withPrefab(0, {}, 0, { tint: '#fff' }), /^delver\.troops\[0\]\.variants\[0\]\.tint /],
    ['boss guard empty', withBossGuard([]), /^delver\.warbands\[2\]\.boss\.guard /],
    ['boss guard plus the Boss above squad.size', withBossGuard([levy(tuning.battle.squad.size)]), /^delver\.warbands\[2\]\.boss\.guard\[0\]\.troops /],
    ['relics key on a boss guard template', withBossGuard([{ ...levy(1), relics: ['Whetstone'] }]), /^delver\.warbands\[2\]\.boss\.guard\[0\]\.relics /],
  ];
  it.each(bad)('refuses %s, naming its path', (_name, data, path) => {
    expect(() => parse(data)).toThrow(path);
  });

  it('accepts a template of exactly squad.size Soldiers and a fractional perPlayerSoldiers', () => {
    expect(parse(withGuard([levy(tuning.battle.squad.size)])).warbands[0]!.guard[0]!.troops[0]!.count).toBe(tuning.battle.squad.size);
    expect(parse(withKey({ perPlayerSoldiers: 0.25 })).perPlayerSoldiers).toBe(0.25);
    expect(parse(withKey({ perPlayerSoldiers: 0.25, easyPerPlayerSoldiers: undefined })).easyPerPlayerSoldiers).toBe(0.25);
  });

  it("takes Quirks on a Prefab and a Variant: a Variant's list replaces its Prefab's ([] drops them), and defaults to it; none parses as before", () => {
    const parsed = parse(withPrefab(1, { quirks: ['Dumb'] }, 1, { quirks: ['Hopper', 'Dumb'] }));
    const [beginner, skilled, expert] = parsed.troops[1]!.variants;
    expect([beginner!.quirks, skilled!.quirks, expert!.quirks]).toEqual([['Dumb'], ['Hopper', 'Dumb'], ['Dumb']]);
    expect(parse(withPrefab(1, { quirks: ['Dumb'] }, 0, { quirks: [] })).troops[1]!.variants[0]).not.toHaveProperty('quirks');
    // The old name NoDaggers reads as NoThrow, and counts as it for the each-once rule.
    expect(parse(withPrefab(1, {}, 0, { quirks: ['NoDaggers'] })).troops[1]!.variants[0]!.quirks).toEqual(['NoThrow']);
    expect(() => parse(withPrefab(1, {}, 0, { quirks: ['NoThrow', 'NoDaggers'] }))).toThrow(/quirks\[1\] .*a Quirk not already in the list/);
    // A Variant without Quirks has no key.
    expect(parse(raw()).troops.map((p) => 'quirks' in p.variants[0]!)).toEqual([false, false, true, true, false, false]);
  });

  it('takes its own parsed form back in', () => {
    expect(parse(JSON.parse(JSON.stringify(tuning.delver)))).toEqual(tuning.delver);
  });

  it('a tier without a boss or an elite pool parses (no Boss, no elites)', () => {
    const d = raw();
    d.warbands = (d.warbands as { boss?: unknown; elite?: unknown }[]).map(({ boss: _boss, elite: _elite, ...t }) => t);
    const parsed = parse(d);
    expect(parsed.warbands.map((t) => t.boss)).toEqual([undefined, undefined, undefined]);
    expect(parsed.warbands.map((t) => t.elite)).toEqual([[], [], []]);
    expect('boss' in parsed.warbands[0]!).toBe(false);
    expect(parse(withTier({ elite: [] })).warbands[2]!.elite).toEqual([]);
    expect(parse({ ...raw(), elitePosts: undefined }).elitePosts).toBe(1);
    expect(parse(withKey({ elitePosts: 0 })).elitePosts).toBe(0);
  });

  it('a flat Floor (levels.max 0) takes a short Passage; levels.min may be max + 1', () => {
    const flat = { max: 0, min: 1, changePercent: 0, galleryPercent: 0 };
    expect(parse(withFloor({ minPassage: 3, levels: flat })).floor.levels).toEqual(flat);
    expect(parse(withFloor({ levels: { ...LEVELS, min: 5 } })).floor.levels.min).toBe(5);
    expect(tuning.delver.floor.levels).toEqual(LEVELS);
  });

  it('takes the 7a keys: a turnPercent, great halls, and the largest half the gaps allow', () => {
    const f = parse(withFloor({ turnPercent: 30, great: { count: [1, 2], half: [18, 22] }, cols: 6, gaps: [30, 32], halfSize: [7, 14] })).floor;
    expect([f.turnPercent, f.great]).toEqual([30, { count: [1, 2], half: [18, 22] }]);
    // min(gaps) 22, minPassage 4: 11 + min(9, 11) = 20, so a half of 19 passes and 20 does not.
    expect(parse(withFloor({ great: { ...GREAT, half: [12, 19] } })).floor.great.half).toEqual([12, 19]);
    expect(() => parse(withFloor({ great: { ...GREAT, half: [12, 20] } }))).toThrow(/great\.half\[1\]/);
    expect(parse(withFloor({ great: { count: [1, 4], half: [12, 16] } })).floor.great.count).toEqual([1, 4]);
    expect(tuning.delver.floor.turnPercent).toBe(0);
    expect(tuning.delver.floor.great).toEqual(GREAT);
  });

  it("takes the great halls' vast and features keys (docs/plans/delver-big-rooms.md), each optional", () => {
    const great = { count: [1, 2], half: [12, 16], vast: { percent: [0, 50], half: [12, 19] }, features: { percent: 80, bossPercent: 0, weights: { split: 1, pit: 0, gallery: 2 } } };
    expect(parse(withFloor({ great })).floor.great).toEqual(great);
    expect(() => parse(withFloor({ great: { ...great, vast: { percent: [101], half: [12, 19] } } }))).toThrow(/great\.vast\.percent/);
    expect(() => parse(withFloor({ great: { ...great, vast: { percent: [50], half: [12, 20] } } }))).toThrow(/great\.vast\.half\[1\]/);
    expect(() => parse(withFloor({ great: { ...great, vast: { percent: [50], half: [11, 19] } } }))).toThrow(/great\.vast\.half\[0\]/);
    const vast = { ...great.vast, both: [60, 80], posts: [1, 2] };
    expect(parse(withFloor({ great: { ...great, vast } })).floor.great.vast).toEqual(vast);
    expect(() => parse(withFloor({ great: { ...great, vast: { ...vast, both: [101] } } }))).toThrow(/great\.vast\.both/);
    expect(() => parse(withFloor({ great: { ...great, vast: { ...vast, posts: [5] } } }))).toThrow(/great\.vast\.posts\[0\]/);
    expect(() => parse(withFloor({ great: { ...great, features: { percent: 80, bossPercent: 0, weights: { split: 0, pit: 0, gallery: 0 } } } }))).toThrow(/great\.features\.weights/);
  });

  it('takes the 7b keys: shapes and pillars, a percent and whole weights', () => {
    const f = parse(withFloor({ shapes: { percent: 50, weights: { L: 0, T: 0, cross: 0, ring: 1 } }, pillars: { percent: 100, weights: { colonnade: 0, grid: 2 } } })).floor;
    expect([f.shapes, f.pillars]).toEqual([{ percent: 50, weights: { L: 0, T: 0, cross: 0, ring: 1 } }, { percent: 100, weights: { colonnade: 0, grid: 2 } }]);
    expect([tuning.delver.floor.shapes, tuning.delver.floor.pillars]).toEqual([SHAPES, PILLARS]);
    // Free Brushes, Stage 11a: an octagon's weight a tier, when it is there.
    const octagon = { percent: 50, weights: { ...SHAPES.weights, octagon: [0, 2, 4] } };
    expect(parse(withFloor({ shapes: octagon })).floor.shapes).toEqual(octagon);
    // Stage 11b: a round Hall's, the same way, alone or with it.
    const round = { percent: 50, weights: { ...SHAPES.weights, octagon: [0, 2, 4], round: [1] } };
    expect(parse(withFloor({ shapes: round })).floor.shapes).toEqual(round);
    // Stage 11c: a cavern's.
    const cavern = { percent: 50, weights: { ...SHAPES.weights, cavern: [0, 0, 3] } };
    expect(parse(withFloor({ shapes: cavern })).floor.shapes).toEqual(cavern);
  });

  it('takes the 7c galleries keys: three whole percents', () => {
    const g = { wrapPercent: 40, uPercent: 30, stairPercent: 60 };
    expect(parse(withFloor({ galleries: g })).floor.galleries).toEqual(g);
    expect(parse(withFloor({ galleries: { wrapPercent: 0, uPercent: 100, stairPercent: 100 } })).floor.galleries).toEqual({ wrapPercent: 0, uPercent: 100, stairPercent: 100 });
    expect(tuning.delver.floor.galleries).toEqual(GALLERIES);
    // Free Brushes, Stage 8: an optional per-tier spiral percent.
    expect(parse(withFloor({ galleries: { ...g, spiralPercent: [0, 50] } })).floor.galleries.spiralPercent).toEqual([0, 50]);
    // The shipped values (Stage 7c's switch).
    // The remainder of Stage 8: an optional per-tier ring percent.
    expect(parse(withFloor({ galleries: { ...g, ringPercent: [10] } })).floor.galleries.ringPercent).toEqual([10]);
    expect(() => parse(withFloor({ galleries: { ...g, ringPercent: [101] } }))).toThrow();
    expect(bundled.delver.floor.galleries).toEqual({ wrapPercent: 40, uPercent: 30, stairPercent: 60, spiralPercent: [20, 45, 70], ringPercent: [25, 50, 75] });
  });

  it('takes the 7c features keys: a percent, whole weights, a percent for three tiers and one per Run tier for deep pits', () => {
    const fe = { percent: 50, weights: { split: 0, pit: 3 }, threePercent: 100, deepPercent: [0, 100], daisPercent: 60 };
    expect(parse(withFloor({ features: fe })).floor.features).toEqual(fe);
    expect(parse(withFloor({ features: { ...FEATURES, percent: 100, deepPercent: [10] } })).floor.features.deepPercent).toEqual([10]);
    // With levels.max 0 a feature has nowhere to stand a level over another, but percent 0 asks for none.
    expect(parse(withFloor({ levels: { max: 0, min: 1, changePercent: 0, galleryPercent: 0 } })).floor.features).toEqual(FEATURES);
    expect(tuning.delver.floor.features).toEqual(FEATURES);
    // Free Brushes, Stage 8: an optional free dais pick, per tier, and the round share.
    expect(parse(withFloor({ features: { ...fe, daisFree: { percent: [10, 20], roundPercent: 30 } } })).floor.features.daisFree).toEqual({ percent: [10, 20], roundPercent: 30 });
    // The remainder of Stage 8: an optional per-tier straight-step share of round daises and an optional per-tier round pit percent.
    expect(parse(withFloor({ features: { ...fe, daisFree: { percent: [10], roundPercent: 30, stepPercent: [5, 6] }, pitRound: [7] } })).floor.features).toMatchObject({ daisFree: { stepPercent: [5, 6] }, pitRound: [7] });
    expect(() => parse(withFloor({ features: { ...fe, pitRound: [] } }))).toThrow();
    expect(bundled.delver.floor.features).toEqual({ percent: 80, weights: { split: 1, pit: 1 }, threePercent: 40, deepPercent: [25, 40, 55], daisPercent: 60, daisFree: { percent: [30, 50, 70], roundPercent: 50, stepPercent: [40, 50, 60] }, pitRound: [25, 50, 75] });
  });

  it('takes the 7d lava keys: a percent per Run tier, whole weights and a percent', () => {
    expect(parse(withFloor({ lava: LAVA })).floor.lava).toEqual(LAVA);
    expect(parse(withFloor({ lava: { percent: [0, 100], weights: { pit: 0, river: 0, trough: 1 }, twoPercent: 100 } })).floor.lava).toEqual({ percent: [0, 100], weights: { pit: 0, river: 0, trough: 1 }, twoPercent: 100 });
    expect(parse(withFloor({ lava: { ...LAVA, percent: [10] } })).floor.lava.percent).toEqual([10]);
    // The shipped values (Stage 7d's switch): tuned so about 1 in 6, 1 in 4 and 1 in 3 of the Halls that may hold lava do, on tiers 1, 2 and 3.
    expect(bundled.delver.floor.lava).toEqual({ percent: [22, 58, 77], weights: { pit: 3, river: 2, trough: 3 }, twoPercent: 40, free: { percent: [15, 40, 60], roundPercent: 50, diagonalPercent: 50 } });
  });

  it('takes the 7f set-piece keys: a percent per Run tier and whole weights; a Spiral needs 3 levels and an Uphill 1', () => {
    expect(parse(withFloor({ setPieces: SET_PIECES })).floor.setPieces).toEqual(SET_PIECES);
    expect(parse(withFloor({ setPieces: { percent: [0, 100], weights: { cross: 0, uphill: 0, spiral: 1, room: 0 } } })).floor.setPieces).toEqual({ percent: [0, 100], weights: { cross: 0, uphill: 0, spiral: 1, room: 0 } });
    // A Lava Bridge alone needs no level; and with percent 0 nothing is asked for at all.
    const flat = { levels: { max: 0, min: 1, changePercent: 0, galleryPercent: 0 }, features: { ...FEATURES, percent: 0 } };
    expect(parse(withFloor({ ...flat, setPieces: { percent: [10], weights: { cross: 1, uphill: 0, spiral: 0, room: 0 } } })).floor.setPieces.percent).toEqual([10]);
    expect(parse(withFloor({ ...flat, setPieces: { ...SET_PIECES, percent: [0] } })).floor.setPieces.weights).toEqual(SET_PIECES.weights);
    // The shipped values (Stage 7f's switch): about 1 Hall in 10 on every tier.
    // Stage 7g: the drawn rooms weighted as each 7f set piece is, once a room file has shipped.
    expect(bundled.delver.floor.setPieces).toEqual({ percent: [60, 60, 50], rooms: [2, 3, 5], weights: { cross: 1, uphill: 1, spiral: 1, room: 0 } });
  });

  it('accepts a fractional follow', () => {
    expect(parse(withFloor({ follow: 1.25 })).floor.follow).toBe(1.25);
  });

  it('reads a Prefab\'s minTier (absent: 1), and refuses one outside 1 to tiers', () => {
    const parsed = parse(withPrefab(0, { minTier: 3 }));
    expect(parsed.troops[0]!.minTier).toBe(3);
    expect(parse(withPrefab(0, { minTier: undefined })).troops[0]!.minTier).toBe(1);
    expect(parse(parsed as unknown as Raw).troops[0]!.minTier).toBe(3);
    expect(() => parse(withPrefab(0, { minTier: 0 }))).toThrow(/delver\.troops\[0\]\.minTier/);
    expect(() => parse(withPrefab(0, { minTier: 4 }))).toThrow(/delver\.troops\[0\]\.minTier must be a tier from 1 to 3/);
    expect(() => parse(withPrefab(0, { minTier: 1.5 }))).toThrow(/minTier/);
  });

  it('reads a Prefab\'s maxTier (absent: tiers), and refuses one below its minTier or above tiers', () => {
    const parsed = parse(withPrefab(0, { maxTier: 2 }));
    expect(parsed.troops[0]!.maxTier).toBe(2);
    expect(parse(withPrefab(0, { maxTier: undefined })).troops[0]!.maxTier).toBe(3);
    expect(parse(parsed as unknown as Raw).troops[0]!.maxTier).toBe(2);
    expect(parse(withPrefab(0, { minTier: 2, maxTier: 2 })).troops[0]!).toMatchObject({ minTier: 2, maxTier: 2 });
    expect(() => parse(withPrefab(0, { minTier: 2, maxTier: 1 }))).toThrow(/delver\.troops\[0\]\.maxTier must be a tier from its minTier \(2\) to 3/);
    expect(() => parse(withPrefab(0, { maxTier: 4 }))).toThrow(/delver\.troops\[0\]\.maxTier/);
    expect(() => parse(withPrefab(0, { maxTier: 0 }))).toThrow(/delver\.troops\[0\]\.maxTier/);
  });

  it("reads a Prefab's theme (absent: none), and refuses one there is not", () => {
    const parsed = parse(withPrefab(0, { theme: 'cave' }));
    expect(parsed.troops[0]!.theme).toBe('cave');
    expect(parse(parsed as unknown as Raw).troops[0]!.theme).toBe('cave');
    expect(parse(withPrefab(0, { theme: undefined })).troops[0]!).not.toHaveProperty('theme');
    expect(() => parse(withPrefab(0, { theme: 'attic' }))).toThrow(/delver\.troops\[0\]\.theme must be one of castle, palace/);
  });

  it('refuses a tier whose theme no Prefab may be fielded in', () => {
    const d = raw(bundled);
    d.troops = (d.troops as Record<string, unknown>[]).map((p) => ({ ...p, minTier: 1, maxTier: undefined, theme: 'castle' }));
    expect(() => parse(d)).toThrow(/of the tier's theme or of none \(for tier 2\)/);
  });

  it('refuses a tier every Prefab has left by its maxTier', () => {
    const d = raw();
    d.troops = (d.troops as Record<string, unknown>[]).map((p) => ({ ...p, minTier: 1, maxTier: 2 }));
    expect(() => parse(d)).toThrow(/a maxTier of 3 or more, .* \(for tier 3\)/);
  });

  it('reads a windUp as the windUp Mod, beside the default Mods; a Variant has its Prefab\'s, even with Mods of its own, or its own', () => {
    const own = (data: Raw) => parse(data).troops[0]!.variants[0]!.mods;
    const d = raw(flat);
    const troop = (patch: object, variant: object = {}): Raw => ({
      ...d,
      troops: (d.troops as { variants: Record<string, unknown>[] }[]).map((p, i) => {
        if (i > 0) return p;
        const { mods: _p, ...prefab } = p as typeof p & { mods?: unknown };
        const { mods: _v, ...first } = p.variants[0]!;
        return { ...prefab, ...patch, variants: [{ ...first, ...variant }] };
      }),
    });
    const usual = flat.battle.soldier.mods;
    expect(own(troop({}))).toEqual(usual);
    expect(own(troop({ windUp: 1.5 }))).toEqual({ ...usual, windUp: 1.5 });
    expect(own(troop({ windUp: 1.5 }, { mods: { damage: 0.7 } }))).toEqual({ damage: 0.7, windUp: 1.5 });
    expect(own(troop({ windUp: 1.5, mods: { damage: 0.6 } }, { windUp: 1.1 }))).toEqual({ damage: 0.6, windUp: 1.1 });
  });

  it('the bundled Troops wind up 1.5 times as long when common, 1.25 when uncommon, and as their Weapon does when rare or a Boss; never an unarmed one (a giant names its own)', () => {
    const want = { common: 1.5, uncommon: 1.25, rare: undefined };
    for (const p of bundled.delver.troops) for (const v of p.variants.filter((x) => !x.giant)) expect(v.mods.windUp, v.name).toBe(p.unarmed || v.boss ? undefined : want[p.rarity ?? 'common']);
    const troops = bundled.delver.troops.map((p) => (p.unarmed ? { ...p, windUp: 1.25 } : p));
    expect(() => parse({ ...raw(bundled), troops })).toThrow(/windUp.*unarmed/);
  });

  it('an unarmed Prefab names no Weapon, and its look is its Body with none', () => {
    const { weapon: _weapon, ...first } = (raw().troops as Raw[])[0]!;
    const withFirst = (p: Raw): Raw => ({ ...raw(), troops: [p, ...(raw().troops as Raw[]).slice(1)] });
    const parsed = parse(withFirst({ ...first, unarmed: true }));
    expect(parsed.troops[0]).toMatchObject({ body: first.body, unarmed: true });
    // What it parses to parses to the same.
    expect(parse(parsed as unknown as Raw).troops[0]).toEqual(parsed.troops[0]);
    expect(() => parse(withFirst({ ...first, unarmed: false }))).toThrow(/unarmed/);
    expect(() => parse(withFirst({ ...first, unarmed: true, weapon: 'Halberd' }))).toThrow(/absent \(the Prefab is unarmed\)/);
    // Its Body with a Weapon is another look; a second bare one of the same Body is not.
    const bare = (body: unknown) => ({ ...raw(), troops: [{ ...first, body: 'goblin', unarmed: true }, { ...first, name: 'Other', body, unarmed: true, variants: [{ difficulty: 'Beginner', hp: 40 }, { difficulty: 'Skilled', hp: 50 }, { difficulty: 'Expert', hp: 60 }].map((v) => ({ ...v, name: `Other (${v.difficulty})` })) }, ...(raw().troops as Raw[]).slice(1)] });
    expect(() => parse(bare('brawler'))).not.toThrow();
    expect(() => parse(bare('goblin'))).toThrow(/no Weapon/);
  });

  it('reads a Prefab\'s rarity (absent: common), and refuses one not a Troop Rarity', () => {
    expect(parse(withPrefab(0, { rarity: 'rare' })).troops[0]!.rarity).toBe('rare');
    expect(parse(withPrefab(0, { rarity: undefined, quirks: ['NoThrow'] })).troops[0]!.rarity).toBe('common');
    // A common Prefab's Soldiers never throw (docs/plans/throwables.md, Stage 5).
    expect(() => parse(withPrefab(0, { rarity: undefined }))).toThrow(/delver\.troops\[0\]\.variants\[0\]\.quirks must be the NoThrow Quirk/);
    expect(() => parse(withPrefab(0, { rarity: 'Legendary' }))).toThrow(/delver\.troops\[0\]\.rarity must be a Troop Rarity \(common, uncommon, rare\)/);
  });

  it('reads a template row\'s rarity (absent: none), and refuses a bad one or one its tier fields no Prefab of', () => {
    const row = (rarity: unknown) => withGuard([{ troops: [{ skill: 'Beginner', count: 2, rarity }], hpScale: 1 }]);
    const d = raw();
    // Every Prefab but the first made common, with NoThrow (a common Prefab's Soldiers never throw).
    const noThrow = (q: unknown) => [...new Set([...((q as string[] | undefined) ?? []), 'NoThrow'])];
    d.troops = (d.troops as Record<string, unknown>[]).map((p, i) =>
      i === 0 ? { ...p, rarity: 'rare' } : { ...p, rarity: 'common', quirks: noThrow(p.quirks), variants: (p.variants as Record<string, unknown>[]).map((v) => (v.quirks ? { ...v, quirks: noThrow(v.quirks) } : v)) },
    );
    // Every bundled row's rarity dropped, then tier 1 asks for one rare row (its guard) and no other.
    const plain = (ts: unknown) => (ts as { troops: Record<string, unknown>[] }[]).map((tp) => ({ ...tp, troops: tp.troops.map(({ rarity: _r, ...row }) => row) }));
    d.warbands = (d.warbands as Record<string, unknown>[]).map((t) => ({ ...t, guard: plain(t.guard), patrol: plain(t.patrol), elite: plain(t.elite ?? []), boss: { ...(t.boss as object), guard: plain((t.boss as { guard: unknown }).guard) } }));
    d.warbands = (d.warbands as Record<string, unknown>[]).map((t, i) => (i === 0 ? { ...t, elite: [], guard: [{ troops: [{ skill: 'Beginner', count: 2, rarity: 'rare' }], hpScale: 1 }] } : t));
    const parsed = parse(d);
    expect(parsed.warbands[0]!.guard[0]!.troops[0]).toEqual({ skill: 'Beginner', count: 2, rarity: 'rare' });
    expect(parse(parsed as unknown as Raw).warbands[0]!.guard[0]!.troops[0]!.rarity).toBe('rare');
    expect(parse(withGuard([levy(1)])).warbands[0]!.guard[0]!.troops[0]).toEqual({ skill: 'Beginner', count: 1 });
    expect(() => parse(row('epic'))).toThrow(/delver\.warbands\[0\]\.guard\[0\]\.troops\[0\]\.rarity must be a Troop Rarity/);
    // Only Prefab 0 is rare: a tier that no longer fields it may not ask for a rare row.
    d.troops = (d.troops as Record<string, unknown>[]).map((p, i) => (i === 0 ? { ...p, minTier: 2 } : p));
    expect(() => parse(d)).toThrow(/rows of rarity rare only when tier 1 fields a Prefab of it/);
  });

  it('reads rarityMix (a rarity left out: 0; absent: none), and refuses a bad key or count, or counts over prefabsPerFloor', () => {
    expect(parse(withKey({ rarityMix: { common: 2, rare: 1 } })).rarityMix).toEqual({ common: 2, uncommon: 0, rare: 1 });
    expect(parse(withKey({ rarityMix: undefined }))).not.toHaveProperty('rarityMix');
    const parsed = parse(withKey({ rarityMix: { common: 1, uncommon: 1, rare: 1 } }));
    expect(parse(parsed as unknown as Raw).rarityMix).toEqual({ common: 1, uncommon: 1, rare: 1 });
    expect(() => parse(withKey({ rarityMix: { epic: 1 } }))).toThrow(/delver\.rarityMix\.epic must be absent/);
    expect(() => parse(withKey({ rarityMix: { common: -1 } }))).toThrow(/delver\.rarityMix\.common/);
    expect(() => parse(withKey({ rarityMix: { common: 1.5 } }))).toThrow(/delver\.rarityMix\.common/);
    expect(() => parse(withKey({ prefabsPerFloor: 4, rarityMix: { common: 3, rare: 2 } }))).toThrow(/delver\.rarityMix must be counts summing to at most prefabsPerFloor \(4\)/);
  });

  it('refuses a tier no Prefab may field', () => {
    const d = raw();
    d.troops = (d.troops as Record<string, unknown>[]).map((p) => ({ ...p, minTier: 2, maxTier: undefined }));
    expect(() => parse(d)).toThrow(/a minTier of 1 or less and a maxTier of 1 or more, .* \(for tier 1\)/);
  });

  it('accepts a Prefab whose Variants are only a Boss\'s (it fills no row), and a tint left out', () => {
    const d = raw();
    d.troops = [...(d.troops as unknown[]), { name: 'Dragon', body: 'goblin', weapon: 'Flail', variants: [{ name: 'Dragon Lord', boss: true, difficulty: 'Expert', hp: 400 }] }];
    const parsed = parse(d);
    expect(parsed.troops.at(-1)!.variants[0]).toMatchObject({ name: 'Dragon Lord', boss: true, style: 'Balanced', relics: [] });
    expect(parsed.troops.at(-1)!.variants[0]!.tint).toBeUndefined();
  });

  it("a Variant wears its Prefab's tint unless it names its own", () => {
    const d = raw();
    const lord = { name: 'Dragon Lord', boss: true, difficulty: 'Expert', hp: 400 };
    const tintOf = (variant: object) => parse({ ...d, troops: [...(d.troops as unknown[]), { name: 'Dragon', body: 'goblin', weapon: 'Flail', tint: '#ff0000', variants: [variant] }] }).troops.at(-1)!.variants[0]!.tint;
    expect(tintOf(lord)).toBe(0xff0000);
    expect(tintOf({ ...lord, tint: '#00ff00' })).toBe(0x00ff00);
  });

  it('refuses a Tuning whose Floor Troops exceed MAX_FLOOR_TROOPS, and accepts one at it', () => {
    expect(MAX_FLOOR_TROOPS).toBe(256);
    // Each new elite Relic set adds every non-Boss Variant again.
    const plain = tuning.delver.troops.reduce((n, p) => n + p.variants.filter((v) => !v.boss).length, 0);
    const names = tuning.relics.map((r) => r.name);
    // Distinct Relic sets: each Relic alone, then each pair.
    const combos = [...names.map((r) => [r]), ...names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b]))];
    const withSets = (sets: number): Raw => {
      const d = raw();
      const tiers = d.warbands as { elite: unknown[] }[];
      tiers[0]!.elite = combos.slice(0, sets).map((relics) => ({ hpScale: 1, relics, troops: [{ skill: 'Beginner', count: 1 }] }));
      return d;
    };
    let prev = floorTroopCount(parse(withSets(1)));
    for (let sets = 2; sets <= combos.length; sets++) {
      let count: number;
      try {
        count = floorTroopCount(parse(withSets(sets)));
      } catch (e) {
        expect(String(e)).toMatch(/Floor Troops/);
        expect(prev).toBeLessThanOrEqual(MAX_FLOOR_TROOPS);
        expect(prev + plain).toBeGreaterThan(MAX_FLOOR_TROOPS);
        return;
      }
      expect(count).toBeLessThanOrEqual(MAX_FLOOR_TROOPS);
      prev = count;
    }
    throw new Error('never past MAX_FLOOR_TROOPS');
  });

  it('is in the Tuning Data hash, with the Floor generator version', () => {
    const base = tuningDataHash(tuning);
    expect(tuningDataHash({ ...tuning, delver: { ...tuning.delver, floorsPerTier: tuning.delver.floorsPerTier + 1 } })).not.toBe(base);
    expect(tuningDataHash({ ...tuning, delver: { ...tuning.delver, tiers: tuning.delver.tiers + 1 } })).not.toBe(base);
    expect(tuningDataHash(tuning, undefined, DELVER_VERSION + 1)).not.toBe(base);
    expect(tuningDataHash(tuning, undefined, DELVER_VERSION)).toBe(base);
  });
});
