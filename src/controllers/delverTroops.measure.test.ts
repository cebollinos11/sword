import { it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch, TICK_RATE, type MatchState } from '../sim';
import { lineupAis, lineupMatch, stepMatchWith, type Controller, type Lineup } from './index';

/**
 * Every Delver Troop in Duels against the same stand-in for a Player (an AI, 100 HP, Balanced, an Arming Sword): how often it wins, how long it lasts, the
 * damage it deals, how often it uses its Special and throws, in a Duel (docs/plans/delver-troops.md, "The balance check"). Its HP is its own at Floor tier TIER.
 *   MEASURE_TROOPS=1 npx vitest run src/controllers/delverTroops.measure.test.ts --silent=false
 * RARITY (default all), ONLY (names, comma-separated), SEEDS (12), FOE (Expert), WEAPON (Arming Sword), TIER (2), DISTANCE (6).
 */
const tuning = loadTuningData();
const SEEDS = Number(process.env.SEEDS ?? 12);
const FOE = process.env.FOE ?? 'Expert';
const WEAPON = process.env.WEAPON ?? 'Arming Sword';
const TIER = Number(process.env.TIER ?? 2);
const DISTANCE = Number(process.env.DISTANCE ?? 6);
const ONLY = (process.env.ONLY || undefined)?.split(',');
const MAX = TICK_RATE * 90;

it.runIf(process.env.MEASURE_TROOPS)('measures every Delver Troop against a stand-in Player', { timeout: 600_000 }, () => {
  const lines: string[] = [];
  for (const p of tuning.delver.troops) {
    for (const v of p.variants) {
      if ((ONLY && !ONLY.includes(v.name)) || (process.env.RARITY && (v.boss ? 'boss' : p.rarity) !== process.env.RARITY)) continue;
      const lineup: Lineup = [
        { team: 0, pilot: { kind: 'AI', difficulty: FOE, style: 'Balanced' }, weapon: WEAPON },
        { team: 1, pilot: { kind: 'AI', difficulty: 'Skilled' }, troop: { prefab: p.name, variant: v.name, tier: TIER } },
      ];
      const c = { wins: 0, over: 0, ticks: 0, damage: 0, uses: 0, opens: 0, opened: 0, throws: 0 };
      for (let seed = 1; seed <= SEEDS; seed++) {
        let m: MatchState = createMatch(tuning, lineupMatch(tuning, lineup, [], { bestOf: 1, distance: DISTANCE, seed, arena: tuning.arena.editor }));
        const ais = lineupAis(tuning, lineup, 'Duels', { seed }) as Controller[];
        let first = -1;
        let t = 0;
        for (; t < MAX && m.status.status !== 'Over'; t++) {
          const before = m.duel.fighters[0]!.hp;
          m = stepMatchWith(m, ais, tuning);
          // Whatever took it: a blade, a fist, a throw, a Special.
          c.damage += Math.max(0, before - m.duel.fighters[0]!.hp);
          for (const e of m.duel.events) {
            if (e.type === 'DaggerThrown' && e.thrower === 1) c.throws++;
            const used = 'fighter' in e && e.fighter === 1 && (((e.type === 'Effect' || e.type === 'Primed') && e.on) || e.type === 'WaveSent' || ((e.type === 'CastPhase' || e.type === 'HoldPhase' || e.type === 'WhirlwindPhase') && e.phase === 'Wind-up'));
            if (used) {
              c.uses++;
              if (first < 0) first = t;
            }
          }
        }
        c.ticks += t;
        if (first >= 0) [c.opens, c.opened] = [c.opens + first, c.opened + 1];
        if (m.status.status === 'Over') c.over++;
        if (m.status.status === 'Over' && m.status.winner === 1) c.wins++;
      }
      const per = (n: number) => (n / SEEDS).toFixed(1);
      lines.push(`${v.boss ? 'boss' : p.rarity}  ${v.name.padEnd(28)} wins ${String(c.wins).padStart(3)}/${c.over}  ${(c.ticks / SEEDS / TICK_RATE).toFixed(0).padStart(3)} s  damage ${per(c.damage).padStart(5)}  uses ${per(c.uses)} (in ${c.opened}, first at ${c.opened ? (c.opens / c.opened / TICK_RATE).toFixed(0) : '-'} s)  throws ${per(c.throws)}`);
    }
  }
  console.log(lines.join('\n'));
});
