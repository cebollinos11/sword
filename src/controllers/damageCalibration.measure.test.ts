import { it } from 'vitest';
import { loadTuningData, spinUpSpeed, type TuningData } from '../tuning';
import { createMatch, hitDamage, TICK_RATE, type MatchState } from '../sim';
import { createAiController, stepMatchWith } from './index';

/**
 * Damage calibration for the bounded speed factor (ADR 0034): AI against AI, every swing Hit scored by both the game's rule
 * and the rule with `fighter.speedDamage` = SPEED_DAMAGE (default {min 0.75, max 1}), per Weapon and per (Weapon, Style).
 * Prints old/new damage (the factor to multiply a Weapon's damage by to keep its swings' total), mean Duel ticks and
 * the Whirlwind's share of the damage.
 *   MEASURE_DAMAGE=1 npx vitest run src/controllers/damageCalibration.measure.test.ts --silent=false
 */
const raw = loadTuningData();
const base: TuningData = { ...raw, fighter: (({ speedDamage: _, ...f }) => f)(raw.fighter) };
const bound = process.env.SPEED_DAMAGE ? JSON.parse(process.env.SPEED_DAMAGE) : { min: 0.75, max: 1 };
const bounded: TuningData = { ...base, fighter: { ...base.fighter, speedDamage: bound } };
const play = process.env.PLAY === 'live' ? raw : base;
const SEEDS = Array.from({ length: Number(process.env.SEEDS ?? 8) }, (_, i) => i + 1);
const MAX = TICK_RATE * 90;

function run(weapons: [string, string], tiers: [string, string], styles: [string, string], seed: number) {
  let m: MatchState = createMatch(play, { bestOf: 1, seed, weapons });
  const ais = [createAiController(play, tiers[0], styles[0]), createAiController(play, tiers[1], styles[1])];
  const out = { old: [0, 0], now: [0, 0], whirl: [0, 0], total: [0, 0], hits: [0, 0], ticks: 0 };
  let t = 0;
  for (; t < MAX && m.status.status !== 'Over'; t++) {
    const before = m.duel.fighters;
    m = stepMatchWith(m, ais, play);
    for (const e of m.duel.events) {
      if (e.type !== 'Hit' || e.damage <= 0) continue;
      out.total[e.attacker]! += e.damage;
      out.hits[e.attacker]!++;
      if (e.whirlwind) { out.whirl[e.attacker]! += e.damage; continue; }
      const a = before[e.attacker]!;
      const weapon = play.weapons[a.weapon]!;
      const spin = a.action.kind === 'Attack' && a.action.charge !== undefined && weapon.spinUp ? spinUpSpeed(weapon, a.action.charge) : 1;
      const o = hitDamage(base, weapon, e.zone, e.bladeSpeed, e.head, spin);
      const n = hitDamage(bounded, weapon, e.zone, e.bladeSpeed, e.head, spin);
      const scale = o > 0 ? e.damage / o : 1; // mods, Heavy Blow, Rarity: the same either way
      out.old[e.attacker]! += o * scale;
      out.now[e.attacker]! += n * scale;
    }
  }
  out.ticks = t;
  return out;
}

it.skipIf(!process.env.MEASURE_DAMAGE)('damage calibration', { timeout: 3_600_000 }, () => {
  const rows = ['| matchup | swing old | swing new | old/new | whirlwind share | mean ticks | damage per Hit |', '|---|---|---|---|---|---|---|'];
  const tiers = (process.env.TIERS ?? 'Beginner,Skilled,Expert').split(',');
  const weapons = process.env.WEAPONS?.split(',') ?? Object.keys(base.weapons);
  // Each Weapon against itself, both sides counted.
  for (const w of weapons) {
    let old = 0, now = 0, whirl = 0, total = 0, ticks = 0, hits = 0;
    for (const tier of tiers) for (const seed of SEEDS) {
      const r = run([w, w], [tier, tier], ['Balanced', 'Balanced'], seed);
      old += r.old[0]! + r.old[1]!; now += r.now[0]! + r.now[1]!; whirl += r.whirl[0]! + r.whirl[1]!; total += r.total[0]! + r.total[1]!; ticks += r.ticks; hits += r.hits[0]! + r.hits[1]!;
    }
    rows.push(`| ${w} mirror | ${old.toFixed(0)} | ${now.toFixed(0)} | ${(old / now).toFixed(3)} | ${(whirl / total).toFixed(3)} | ${(ticks / (tiers.length * SEEDS.length)).toFixed(0)} | ${(total / hits).toFixed(1)} |`);
  }
  // Each Delver troop's (Weapon, Style) against a Balanced Arming Sword, the troop's side counted.
  if (process.env.TROOPS !== '0') {
    const combos = new Map<string, [string, string]>();
    for (const p of raw.delver.troops) {
      for (const v of p.variants) combos.set(`${p.weapon}|${v.style}`, [p.weapon, v.style]);
    }
    for (const [w, style] of combos.values()) {
      if (process.env.TROOP_FILTER && !process.env.TROOP_FILTER.split(",").includes(`${w}/${style}`)) continue;
      let old = 0, now = 0, ticks = 0, total = 0, hits = 0;
      for (const tier of tiers) for (const seed of SEEDS) {
        const r = run([w, 'Arming Sword'], [tier, 'Skilled'], [style, 'Balanced'], seed);
        old += r.old[0]!; now += r.now[0]!; ticks += r.ticks; total += r.total[0]!; hits += r.hits[0]!;
      }
      rows.push(`| troop ${w} / ${style} | ${old.toFixed(0)} | ${now.toFixed(0)} | ${(old / now).toFixed(3)} | | ${(ticks / (tiers.length * SEEDS.length)).toFixed(0)} | ${(total / hits).toFixed(1)} |`);
    }
  }
  console.log(rows.join('\n'));
});
