import { it } from 'vitest';
import { combinedGrade, destroyXp, effectMultiplier, enchantCap, loadTuningData, RELIC_COUNTS, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, SCALED_LIMITS, strikeWindow, type Grade, type RelicEffect, type TuningData } from '../tuning';
import { arenaOf } from './arena';
import { floorDuel } from './delverRun';
import { cageDrops } from './delverPrisoner';
import { treasurePickups, warbandLoot } from './delverLoot';
import { tierOf } from './delver/troops';
import { prisonerWarband } from './delver/warbands';
import { arenaTuning, floorArenaName, floorOf } from './delver/world';
import type { CrowdState } from './crowd';
import type { FloorPlan } from './delver/plan';
import { inventoryMods, type Dropped, type Inventory, type Item } from './inventory';
import { createMatch, type MatchConfig } from './match';
import { scaleEffects } from './mods';
import { createRng } from './rng';
import { BOSS, ELITE } from './warband';
import type { ArenaGeometry } from '../tuning';

/**
 * The item economy of a whole Run (docs/plans/item-grades.md, Stage 6, "Tuning results"): many Runs' loot from Run seeds, with the real drop code and
 * data (`warbandLoot`, `treasurePickups`, `cageDrops`), fed to a model player who
 *   - always combines two plain Items of one name (the new one into the held copy);
 *   - keeps the 3 highest-Grade loose Relics equipped, and enchants the rest into the wielded Weapon while it has sockets;
 *   - raises a Relic in its socket, enchants, or merges two Weapons when one is enchanted (anything that stakes the whole Weapon) only while the fail
 *     chance is at most RISK % (each of 0, 25, 50 and 100 is reported);
 *   - wields its highest-Grade Weapon (ties: more Relics set, then the one in hand), the Lineup's Weapon (random) at Grade 1 to start.
 * The slot rule holds: a combine, enchant or raise on the wielded Weapon needs another Weapon held. Bag and slot sizes are not modelled (the player keeps
 * one copy of every name; the end-of-Run count of distinct items held is reported). Fail rolls come from the measure's own RNG, not the Run's.
 *
 * Floors are dealt by the real generator for STRUCTS Run seeds (its Warbands and their ranks, Treasure Halls, caches, cages); each measured Run reuses one
 * of them (Run i, structure i mod STRUCTS) with its own Run seed for the loot, which is a pure pick of (seed, Floor, slot) that never reads the layout.
 * Loot is shared (one copy for the party): with 4 Players a drop goes to a Player who holds an Item of its name (the highest one), else round the party in
 * turn; a cage's drops are one per Player. A Prisoner frees the Companion on the first cage of a Run; every later cage stays shut and drops loot (the
 * Companion assumed alive: an upper bound on cage loot).
 *   MEASURE_ECONOMY=1 npx vitest run --project fast src/sim/itemEconomy.measure.test.ts --silent=false
 * Env: RUNS (default 4000), STRUCTS (default 24).
 */
const tuning = loadTuningData();
const grade = tuning.dungeon.loot.grade;
const RUNS = Number(process.env.RUNS ?? 4000);
const STRUCTS = Number(process.env.STRUCTS ?? 24);
const FLOORS = tuning.delver.tiers * tuning.delver.floorsPerTier;
const RISKS = [0, 25, 50, 100] as const;
const WEAPONS = Object.keys(tuning.weapons);

interface FloorShape {
  readonly t: TuningData;
  readonly crowd: CrowdState;
  readonly plan: FloorPlan;
  readonly arena: ArenaGeometry;
  /** The Warband guarding a cage, -1 for none. */
  readonly cageGuard: number;
}

const configOf = (players: number): MatchConfig => {
  const teams = [...Array<number>(players).fill(0), 1, 1, 1, 1];
  return createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:1', teams, humans: players, players: Array.from({ length: players }, (_, i) => i) }).config;
};

function shapesOf(seed: number): FloorShape[] {
  const { config } = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: `gen:greybox:${seed}`, teams: [0, 1, 1, 1, 1], humans: 1, players: [0] });
  return Array.from({ length: FLOORS }, (_, i) => {
    const f = i + 1;
    const name = floorArenaName(seed, f);
    const crowd = floorDuel(tuning, config, f, null, createRng(1)).crowd!;
    const plan = floorOf(tuning, name)!.plan;
    const t = arenaTuning(tuning, name);
    return { t, crowd, plan, arena: arenaOf(t, name), cageGuard: prisonerWarband(plan, crowd) };
  });
}

/** The loot of Floor `f` of a Run of loot seed `seed`, in the order a party meets it: shared items, and each Player's own (a cage's). */
function floorLoot(shape: FloorShape, seed: number, f: number, config: MatchConfig, cageKept: boolean): { shared: { item: Dropped; src: string }[]; own: Dropped[][]; cage: boolean } {
  const shared: { item: Dropped; src: string }[] = [];
  const own: Dropped[][] = config.players!.map(() => []);
  for (const p of treasurePickups(shape.t, config, shape.plan, seed, f)) shared.push({ item: p, src: p.cache ? 'cache' : 'pedestal' });
  const ranks = shape.crowd.warbands!.rank;
  for (let q = 0; q < ranks.length; q++) {
    const src = ranks[q] === BOSS ? 'Boss' : ranks[q] === ELITE ? 'Elite' : 'Fight';
    for (const item of warbandLoot(shape.t, shape.crowd, q, seed, f)) shared.push({ item, src });
  }
  const pr = shape.plan.markers.prisoners?.[0];
  let cage = false;
  if (pr && shape.cageGuard >= 0) {
    cage = true;
    if (cageKept) for (const p of cageDrops(shape.t, config, { plan: shape.plan, arena: shape.arena, pr, seed, floor: f, firstId: 0 })) own[config.players!.indexOf(p.owner!)]!.push(p);
  }
  return { shared, own, cage };
}

interface Stats {
  combines: number;
  fails: number;
  lost: number;
  raises: number;
  raiseFails: number;
  enchants: number;
  enchantFails: number;
  merges: number;
  mergeFails: number;
  weaponsLost: number;
  /** Players who lost an enchanted Weapon (a failed socket raise, enchant or enchanted merge) at least once. */
  blownUp: number;
}
const noStats = (): Stats => ({ combines: 0, fails: 0, lost: 0, raises: 0, raiseFails: 0, enchants: 0, enchantFails: 0, merges: 0, mergeFails: 0, weaponsLost: 0, blownUp: 0 });

/** One model player's holdings. */
/**
 * The chance, in whole percent, that a Player misses one of the forge's three hammer strikes at Grade `g`, its presses off by a normal error of `sd` ms
 * (a guess at a Player's hand, not measured): nobody plays the forge here, so the economy needs a model of it.
 */
type Misses = (g: Grade) => number;
const missesOf = (sd: number): Misses => (g) => {
  const x = strikeWindow(grade.strike, g) / 2 / sd;
  // P(|error| <= x sd): the normal density summed over 200 slices.
  let p = 0;
  for (let i = 0; i < 200; i++) p += Math.exp(-((((i + 0.5) * x) / 200) ** 2) / 2);
  return Math.round(100 * (1 - ((p * x) / 200 * Math.sqrt(2 / Math.PI)) ** 3));
};
const STEADY = 40;

class Player {
  weapons: Item[];
  wielded = 0;
  relics: Item[] = [];
  throwables: Item[] = [];
  readonly s = noStats();
  constructor(
    start: string,
    private readonly risk: number,
    private readonly roll: () => number,
    private readonly misses: Misses = missesOf(STEADY),
  ) {
    this.weapons = [{ name: start, grade: 1 }];
  }

  private attempt(chance: number): boolean {
    return this.roll() * 100 >= chance;
  }

  holds(d: Dropped): number {
    const name = d.item.name;
    if (d.kind === 'weapon') return Math.max(0, ...this.weapons.filter((w) => w.name === name).map((w) => w.grade));
    if (d.kind === 'throwable') return Math.max(0, ...this.throwables.filter((w) => w.name === name).map((w) => w.grade));
    if (d.kind === 'relic') return Math.max(0, ...this.relics.filter((r) => r.name === name).map((r) => r.grade), ...this.weapons.flatMap((w) => (w.enchants ?? []).filter((e) => e.name === name).map((e) => e.grade)));
    return 0;
  }

  take(d: Dropped): void {
    if (d.kind === 'relic') this.addRelic(d.item);
    else if (d.kind === 'throwable') this.throwables = this.addPlain(this.throwables, d.item);
    else if (d.kind === 'weapon') this.addWeapon(d.item);
    this.tidy();
  }

  /** A plain combine into the held copy, or a new entry. */
  private addPlain(list: Item[], item: Item): Item[] {
    const k = list.findIndex((x) => x.name === item.name);
    if (k < 0) return [...list, item];
    const g = combinedGrade(list[k]!.grade, item.grade);
    this.s.combines++;
    if (this.attempt(this.misses(g))) return list.map((x, i) => (i === k ? { ...x, grade: g } : x));
    this.s.fails++;
    this.s.lost += 2;
    return list.filter((_, i) => i !== k);
  }

  private addRelic(item: Item): void {
    this.relics = this.addPlain(this.relics, item);
  }

  /** Whether the wielded Weapon may be staked: another Weapon is held to fall back on. */
  private spare(): boolean {
    return this.weapons.length >= 2;
  }

  private loseWeapon(k: number, plus: number): void {
    const w = this.weapons[k]!;
    this.s.lost += 1 + (w.enchants?.length ?? 0) + plus;
    this.s.weaponsLost++;
    this.weapons = this.weapons.filter((_, i) => i !== k);
    this.wielded = 0;
  }

  private addWeapon(item: Item): void {
    const k = this.weapons.findIndex((w) => w.name === item.name);
    if (k < 0) {
      this.weapons.push(item);
      return;
    }
    const held = this.weapons[k]!;
    const staked = (held.enchants?.length ?? 0) + (item.enchants?.length ?? 0) > 0;
    const g = combinedGrade(held.grade, item.grade);
    const chance = this.misses(g);
    if ((staked && chance > this.risk) || (k === this.wielded && !this.spare())) {
      this.weapons.push(item); // kept beside it, uncombined
      return;
    }
    this.s.combines++;
    if (staked) this.s.merges++;
    if (!this.attempt(chance)) {
      this.s.fails++;
      if (staked) this.s.mergeFails++;
      this.s.lost += 1 + (item.enchants?.length ?? 0);
      this.loseWeapon(k, 0);
      return;
    }
    const cap = enchantCap(g);
    const fodder = [...(item.enchants ?? [])].sort((a, b) => b.grade - a.grade);
    const merged = [...(held.enchants ?? []), ...fodder];
    const kept = merged.slice(0, cap);
    this.weapons[k] = { name: held.name, grade: g, ...(kept.length > 0 ? { enchants: kept } : {}) };
    for (const r of merged.slice(cap)) this.addRelic(r);
  }

  /** Raise sockets, enchant, then wield the best Weapon, until nothing changes. */
  private tidy(): void {
    for (let guard = 0; guard < 100; guard++) {
      this.wield();
      const k = this.wielded;
      const w = this.weapons[k]!;
      const enchants = w.enchants ?? [];
      if (!this.spare()) return;
      // A loose Relic of a name set in the Weapon: raise the lowest such socket.
      const raise = this.relics.findIndex((r) => enchants.some((e) => e.name === r.name));
      if (raise >= 0) {
        const r = this.relics[raise]!;
        let s = -1;
        enchants.forEach((e, i) => { if (e.name === r.name && (s < 0 || e.grade < enchants[s]!.grade)) s = i; });
        const g = combinedGrade(enchants[s]!.grade, r.grade);
        const chance = this.misses(g);
        if (chance <= this.risk) {
          this.s.combines++;
          this.s.raises++;
          this.relics = this.relics.filter((_, i) => i !== raise);
          if (this.attempt(chance)) this.weapons[k] = { ...w, enchants: enchants.map((e, i) => (i === s ? { ...e, grade: g } : e)) };
          else {
            this.s.fails++;
            this.s.raiseFails++;
            this.loseWeapon(k, 1);
          }
          continue;
        }
      }
      // A free socket: set the highest-Grade loose Relic whose name is not set yet (equipped or not: set, it still counts while wielded).
      const free = enchantCap(w.grade) - enchants.length;
      const chance = this.misses(w.grade);
      const loose = this.relics.filter((r) => !enchants.some((e) => e.name === r.name)).sort((a, b) => b.grade - a.grade);
      if (free > 0 && loose.length > 0 && chance <= this.risk) {
        const r = loose[0]!;
        this.s.enchants++;
        this.relics = this.relics.filter((x) => x !== r);
        if (this.attempt(chance)) this.weapons[k] = { ...w, enchants: [...enchants, r] };
        else {
          this.s.enchantFails++;
          this.loseWeapon(k, 1);
        }
        continue;
      }
      return;
    }
  }

  private wield(): void {
    let best = this.wielded < this.weapons.length ? this.wielded : 0;
    this.weapons.forEach((w, i) => {
      const b = this.weapons[best]!;
      if (w.grade > b.grade || (w.grade === b.grade && (w.enchants?.length ?? 0) > (b.enchants?.length ?? 0))) best = i;
    });
    this.wielded = best;
  }

  inventory(): Inventory {
    const others = this.weapons.filter((_, i) => i !== this.wielded);
    const relics = [...this.relics].sort((a, b) => b.grade - a.grade);
    const throwable = [...this.throwables].sort((a, b) => b.grade - a.grade)[0];
    return { weapons: [this.weapons[this.wielded]!, ...others.slice(0, 1)], weapon: 0, relics: relics.slice(0, tuning.dungeon.inventory.relics), belt: [], bag: [], ...(throwable ? { throwable } : {}) };
  }

  /** Every Relic held at its Grade, loose and set. */
  allRelics(): Item[] {
    return [...this.relics, ...this.weapons.flatMap((w) => w.enchants ?? [])];
  }
}

/** A seeded RNG in [0, 1) (mulberry32). */
function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Snapshot {
  bestWeapon: number;
  wielded: number;
  bestRelic: number;
  sockets: number;
  damage: number;
  heavy: number;
  damageTaken: number;
  knockdownTaken: number;
  held: number;
}

function snapshot(p: Player): Snapshot {
  const mods = inventoryMods(tuning, p.inventory());
  const w = p.weapons[p.wielded]!;
  return {
    bestWeapon: Math.max(...p.weapons.map((x) => x.grade)),
    wielded: w.grade,
    bestRelic: Math.max(0, ...p.allRelics().map((r) => r.grade)),
    sockets: w.enchants?.length ?? 0,
    damage: mods.damage,
    heavy: mods.heavyDamage,
    damageTaken: mods.damageTaken,
    knockdownTaken: mods.knockdownTaken,
    held: p.weapons.length + p.relics.length + p.throwables.length,
  };
}

interface Tally {
  perTier: Snapshot[][];
  stats: Stats;
  items: Record<string, number>;
  runs: number;
  /** Relic effect limits reached at the end: effect -> Players with a Relic past its limit. */
  binds: Record<string, number>;
  relicGrades: Record<string, number>;
}

function simulate(shapes: FloorShape[][], players: number, risk: number, misses: Misses = missesOf(STEADY)): Tally {
  const config = configOf(players);
  const tally: Tally = { perTier: [[], [], []], stats: noStats(), items: {}, runs: RUNS, binds: {}, relicGrades: {} };
  for (let run = 0; run < RUNS; run++) {
    const seed = (Math.imul(run + 1, 2654435761) ^ 0x5bd1e995) >>> 0;
    const roll = rngOf(seed ^ 0x9e3779b9);
    const shape = shapes[run % shapes.length]!;
    const party = Array.from({ length: players }, (_, i) => new Player(WEAPONS[(seed >>> (i * 4)) % WEAPONS.length]!, risk, roll, misses));
    let freed = false;
    let turn = 0;
    for (let f = 1; f <= FLOORS; f++) {
      const loot = floorLoot(shape[f - 1]!, seed, f, config, freed);
      if (loot.cage) freed = true;
      for (const { item, src } of loot.shared) {
        const key = `${src} ${item.kind}`;
        tally.items[key] = (tally.items[key] ?? 0) + 1;
        let to = -1;
        let best = 0;
        party.forEach((p, i) => {
          const g = p.holds(item);
          if (g > best) [best, to] = [g, i];
        });
        if (to < 0) to = turn++ % players;
        party[to]!.take(item);
      }
      loot.own.forEach((items, i) => items.forEach((item) => {
        tally.items[`cage ${item.kind}`] = (tally.items[`cage ${item.kind}`] ?? 0) + 1;
        party[i]!.take(item);
      }));
      if (f % tuning.delver.floorsPerTier === 0) for (const p of party) tally.perTier[tierOf(tuning.delver, f) - 1]!.push(snapshot(p));
    }
    for (const p of party) {
      p.s.blownUp = p.s.raiseFails + p.s.enchantFails + p.s.mergeFails > 0 ? 1 : 0;
      for (const k of Object.keys(p.s) as (keyof Stats)[]) tally.stats[k] += p.s[k];
      for (const r of p.allRelics()) {
        tally.relicGrades[`${r.name} G${r.grade}`] = (tally.relicGrades[`${r.name} G${r.grade}`] ?? 0) + 1;
        const effects = tuning.relics.find((x) => x.name === r.name)!.effects;
        const scaled = scaleEffects(effects, effectMultiplier(grade, r.grade));
        const unbound = unclamped(effects, effectMultiplier(grade, r.grade));
        for (const key of Object.keys(SCALED_LIMITS) as RelicEffect[]) if (scaled[key] !== undefined && scaled[key] !== unbound[key]) tally.binds[`${key} (${r.name})`] = (tally.binds[`${key} (${r.name})`] ?? 0) + 1;
      }
      const w = p.weapons[p.wielded]!;
      const loot = tuning.weapons[w.name]!.loot?.effects ?? {};
      const scaled = scaleEffects(loot, effectMultiplier(grade, w.grade));
      const unbound = unclamped(loot, effectMultiplier(grade, w.grade));
      for (const key of Object.keys(SCALED_LIMITS) as RelicEffect[]) if (scaled[key] !== undefined && scaled[key] !== unbound[key]) tally.binds[`${key} (${w.name})`] = (tally.binds[`${key} (${w.name})`] ?? 0) + 1;
    }
  }
  return tally;
}

/** `scaleEffects` without `SCALED_LIMITS`: the same rule, unclamped. */
function unclamped(effects: Readonly<Partial<Record<RelicEffect, number>>>, m: number): Partial<Record<RelicEffect, number>> {
  const out: Partial<Record<RelicEffect, number>> = {};
  for (const [key, v] of Object.entries(effects) as [RelicEffect, number][]) {
    if ((RELIC_MULTIPLIERS as readonly string[]).includes(key)) out[key] = (RELIC_GOOD_LOW as readonly string[]).includes(key) ? (v < 1 ? v ** m : v) : v > 1 ? 1 + (v - 1) * m : v;
    else if ((RELIC_COUNTS as readonly string[]).includes(key)) out[key] = v > 0 ? Math.round(v * m) : v;
    else out[key] = v > 0 ? v * m : v;
  }
  return out;
}

const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const quant = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

/** "G1 12% · G2 40% · …" of `xs`. */
function dist(xs: number[]): string {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts.keys()].sort((a, b) => a - b).map((g) => `${g}: ${((100 * counts.get(g)!) / xs.length).toFixed(0)}`).join(' · ') + ` (mean ${mean(xs).toFixed(2)})`;
}

it.skipIf(!process.env.MEASURE_ECONOMY)('measure the item economy of a Run', { timeout: 3_600_000 }, () => {
  const t0 = performance.now();
  const shapes = Array.from({ length: STRUCTS }, (_, i) => shapesOf(1000 + i));
  const out: string[] = [`Floors dealt for ${STRUCTS} Run seeds in ${((performance.now() - t0) / 1000).toFixed(0)} s; ${RUNS} Runs per row.`];
  out.push(`Loot pool: ${WEAPONS.length} Weapons, ${tuning.relics.length} Relics, ${Object.keys(tuning.throwables ?? {}).length} Throwables, ${(tuning.consumables ?? []).length} Consumables; weights ${JSON.stringify(tuning.dungeon.loot.weights)}.`);
  // Floor shape: Warbands by rank, Treasure Halls, caches, cages per Floor.
  const shapeRows = ['| Floor | Fight | Elite | Boss | pedestals | caches | cages |', '|---|---|---|---|---|---|---|'];
  for (let f = 1; f <= FLOORS; f++) {
    const fl = shapes.map((s) => s[f - 1]!);
    const rank = (r: number) => mean(fl.map((s) => s.crowd.warbands!.rank.filter((x) => x === r).length)).toFixed(2);
    shapeRows.push(`| ${f} | ${rank(0)} | ${rank(ELITE)} | ${rank(BOSS)} | ${mean(fl.map((s) => s.plan.markers.pedestals.length / 3 * tuning.dungeon.loot.pedestals)).toFixed(2)} | ${mean(fl.map((s) => s.plan.markers.caches?.length ?? 0)).toFixed(2)} | ${mean(fl.map((s) => (s.cageGuard >= 0 ? 1 : 0))).toFixed(2)} |`);
  }
  out.push(shapeRows.join('\n'));
  for (const players of [1, 4]) {
    for (const risk of RISKS) {
      const t = simulate(shapes, players, risk);
      const heads = RUNS * players;
      out.push(`\n### ${players} Player${players > 1 ? 's' : ''}, risk ≤ ${risk}%`);
      if (risk === RISKS[0]) out.push(`Items per Run (whole party): ${Object.entries(t.items).sort().map(([k, v]) => `${k} ${(v / RUNS).toFixed(2)}`).join(', ')}`);
      const rows = ['| tier end | best Weapon Grade | wielded | best Relic Grade | sockets used | damage ×(median, p90) | heavy × | damageTaken (median, p10) | knockdownTaken (median, p10) | items held |', '|---|---|---|---|---|---|---|---|---|---|'];
      t.perTier.forEach((snaps, i) => {
        const f = (k: keyof Snapshot) => snaps.map((s) => s[k]);
        rows.push(`| ${i + 1} | ${dist(f('bestWeapon'))} | ${mean(f('wielded')).toFixed(2)} | ${dist(f('bestRelic'))} | ${mean(f('sockets')).toFixed(2)} | ${quant(f('damage'), 0.5).toFixed(2)}, ${quant(f('damage'), 0.9).toFixed(2)} | ${quant(f('heavy'), 0.5).toFixed(2)} | ${quant(f('damageTaken'), 0.5).toFixed(2)}, ${quant(f('damageTaken'), 0.1).toFixed(2)} | ${quant(f('knockdownTaken'), 0.5).toFixed(2)}, ${quant(f('knockdownTaken'), 0.1).toFixed(2)} | ${mean(f('held')).toFixed(1)} |`);
      });
      out.push(rows.join('\n'));
      const s = t.stats;
      out.push(`Per Player per Run: combines ${(s.combines / heads).toFixed(2)} (failed ${(s.fails / heads).toFixed(2)}, ${pct(s.fails, s.combines)}), items lost ${(s.lost / heads).toFixed(2)}; enchants ${(s.enchants / heads).toFixed(2)} (failed ${(s.enchantFails / heads).toFixed(3)}); socket raises ${(s.raises / heads).toFixed(2)} (failed ${(s.raiseFails / heads).toFixed(3)}); enchanted-Weapon merges ${(s.merges / heads).toFixed(2)} (failed ${(s.mergeFails / heads).toFixed(3)}); Weapons lost ${(s.weaponsLost / heads).toFixed(2)} (${((s.raiseFails + s.enchantFails + s.mergeFails) / heads).toFixed(2)} of them staked with their Relics; ${pct(s.blownUp, heads)} of Players lose a Weapon that way at least once).`);
      const binds = Object.entries(t.binds).sort((a, b) => b[1] - a[1]);
      out.push(`Limits binding at the end (Players holding such an Item): ${binds.length === 0 ? 'none' : binds.map(([k, v]) => `${k} ${pct(v, heads)}`).join(', ')}`);
    }
  }
  // Does the jump past the table matter? The same Runs with perTierPast 0 (a tier 3 Elite's drops roll as tier 3's: Grades 1 to 3, as before Stage 4).
  const flat = shapes.map((run) => run.map((sh) => ({ ...sh, t: { ...sh.t, dungeon: { ...sh.t.dungeon, loot: { ...sh.t.dungeon.loot, grade: { ...sh.t.dungeon.loot.grade, drop: { ...sh.t.dungeon.loot.grade.drop, perTierPast: 0 } } } } } })));
  const jump = ['| Players | perTierPast | best Weapon (mean) | best Relic (mean) | damage × (median) |', '|---|---|---|---|---|'];
  for (const players of [1, 4])
    for (const [label, sh] of [['1', shapes], ['0', flat]] as const) {
      const end = simulate(sh, players, 25).perTier[2]!;
      jump.push(`| ${players} | ${label} | ${mean(end.map((x) => x.bestWeapon)).toFixed(2)} | ${mean(end.map((x) => x.bestRelic)).toFixed(2)} | ${quant(end.map((x) => x.damage), 0.5).toFixed(2)} |`);
    }
  out.push('\nRun end at risk ≤ 25%, with and without the jump past the tier table:\n' + jump.join('\n'));
  // How steady the Player's hand is: the error of its presses, in ms.
  const enchantRows = ['| Players | press error (sd, ms) | sockets used | best Weapon (mean) | damage × (median) | heavy × (median) | enchanted Weapons lost | Players losing one |', '|---|---|---|---|---|---|---|---|'];
  for (const players of [1, 4])
    for (const sd of [25, STEADY, 60]) {
      const t = simulate(shapes, players, 25, missesOf(sd));
      const end = t.perTier[2]!;
      const s = t.stats;
      enchantRows.push(`| ${players} | ${sd} | ${mean(end.map((x) => x.sockets)).toFixed(2)} | ${mean(end.map((x) => x.bestWeapon)).toFixed(2)} | ${quant(end.map((x) => x.damage), 0.5).toFixed(2)} | ${quant(end.map((x) => x.heavy), 0.5).toFixed(2)} | ${((s.raiseFails + s.enchantFails + s.mergeFails) / (RUNS * players)).toFixed(2)} | ${pct(s.blownUp, RUNS * players)} |`);
    }
  out.push('\nRun end at risk ≤ 25%, by how steady the Player strikes:\n' + enchantRows.join('\n'));
  // XP of a Run (every Soldier killed: Plain 10, an elite Warband's 25, the Boss 100, times the tier factor) against the Upgrades' whole cost.
  const { kill, tier: tierXp } = tuning.upgrades.xp;
  const runXp = shapes.map((run) => run.reduce((sum, sh, i) => {
    const w = sh.crowd.warbands!;
    const factor = tierXp[tierOf(tuning.delver, i + 1) - 1] ?? 1;
    return sum + factor * w.rank.reduce((x, r, q) => x + (r === BOSS ? kill.Boss + (w.size[q]! - 1) * kill.Elite : r === ELITE ? w.size[q]! * kill.Elite : w.size[q]! * kill.Plain), 0);
  }, 0));
  const costs = tuning.upgrades.upgrades.reduce((sum, u) => sum + u.costs.reduce((a, b) => a + b, 0), 0);
  out.push(`\nXP of a solo Run from kills: mean ${mean(runXp).toFixed(0)} (min ${Math.min(...runXp)}, max ${Math.max(...runXp)}); every Upgrade rank costs ${costs}; destroy XP ${JSON.stringify(tuning.upgrades.xp.destroy)}.`);
  // Values at a Grade, for reading the tables above.
  const at = (name: string, key: RelicEffect, g: Grade) => scaleEffects(tuning.relics.find((r) => r.name === name)!.effects, effectMultiplier(grade, g))[key]!;
  const vrows = ['| Grade | Weapon damage × | strike window (ms) | misses (sd 25 / 40 / 60) | Iron Plate damageTaken | Buckler Rim knockdownTaken | Whetstone damage | Steel Boots kickPush | Pauldron poise | Wreath healOnClear | destroy XP |', '|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const g of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]) vrows.push(`| ${g} | ${(1 + grade.damageStep * (g - 1)).toFixed(2)} | ${strikeWindow(grade.strike, g)} | ${[25, STEADY, 60].map((sd) => `${missesOf(sd)(g)}%`).join(' / ')} | ${at('Iron Plate', 'damageTaken', g).toFixed(3)} | ${at('Buckler Rim', 'knockdownTaken', g).toFixed(3)} | ${at('Whetstone', 'damage', g).toFixed(2)} | ${at('Steel Boots', 'kickPush', g).toFixed(2)} | ${at('Iron Pauldron', 'poise', g)} | ${at('Victory Wreath', 'healOnClear', g).toFixed(2)} | ${destroyXp(tuning.upgrades.xp, g)} |`);
  out.push('\n' + vrows.join('\n'));
  console.log(out.join('\n'));
});
