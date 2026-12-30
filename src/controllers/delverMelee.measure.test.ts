import { it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { inDuel, stepMatch, TICK_RATE, type FighterState, type MatchState } from '../sim';
import { arenaOf } from '../sim/arena';
import { groundOf, soldierHeight } from '../sim/battlefield';
import { walkDistance, walkField } from '../sim/crowd';
import { arenaTuning } from '../sim/delver';
import { battleMapOf, clearanceAt, inSight } from '../sim/destinations';
import { standingFighter } from '../sim/step';
import { CHASE } from '../sim/warband';
import { createDelverPilot } from './delverPilot';
import { gauntlet, gauntletControllers, immortalStep, partyLineup } from './testFixtures';

/**
 * A big melee on a real Delver Floor: a party of a Delver pilot (standing in for the Player) and two AI allies against ENEMIES aware Soldiers round
 * them in one open Hall, everything else on the Floor dead. Prints what the enemies do: who fights, who waits, whom they pick, what their blows land on.
 *   MEASURE_MELEE=1 npx vitest run --project fast src/controllers/delverMelee.measure.test.ts --silent=false
 * ENEMIES (8, comma-separated), SEEDS (12), FLOOR (4), PARTY (Skilled), MORTAL=1 (the party can die; default immortal), SECONDS (90).
 */
const SEEDS = Number(process.env.SEEDS ?? 12);
const FLOOR = Number(process.env.FLOOR ?? 4);
const PARTY = process.env.PARTY ?? 'Skilled';
const SECONDS = Number(process.env.SECONDS ?? 90);
const MORTAL = !!process.env.MORTAL;
const PARTY_SIZE = 3;

/** `m` with the party in the middle of its Floor's roomiest flat spot, and the first `enemies` living Soldiers 7 m and more round it, their Warbands chasing Fighter 0; the rest dead. Null when the Floor has no room. */
function melee(tuning: TuningData, m: MatchState, enemies: number): MatchState | null {
  const arena = m.duel.arena;
  const t = arenaTuning(tuning, arena);
  const map = battleMapOf(t.battle, arena);
  const c = m.duel.crowd!;
  // The widest-open spot: most points of a 2 m grid within 8 m, in sight, on its level.
  const hs: { x: number; z: number; y: number; room: { x: number; z: number; on: number }[] }[] = [];
  const spots = (cx: number, cz: number, y: number) => {
    const from = walkField(t.battle, map, cx, cz, y);
    const out: { x: number; z: number; on: number }[] = [];
    for (let r = 5; r <= 9; r += 1.3)
      for (let a = 0; a < 16; a++) {
        const x = cx + Math.sin((a * Math.PI) / 8) * r;
        const z = cz + Math.cos((a * Math.PI) / 8) * r;
        const on = groundOf(t.battle, map.field, x, z, y);
        if (on < 0 || Math.abs(soldierHeight(map.field, on, x, z) - y) > 0.05 || clearanceAt(map.fields, x, z, on) < 0.6) continue;
        if (!inSight(map.fields, cx, cz, x, z, 0.3, y, y) || walkDistance(from, x, z, on) > r * 1.15) continue;
        out.push({ x, z, on });
      }
    return out;
  };
  const w = c.squads;
  for (let q = 0; q < w.x.length; q++) {
    const y = soldierHeight(map.field, w.surface[q]!, w.x[q]!, w.z[q]!);
    hs.push({ x: w.x[q]!, z: w.z[q]!, y, room: spots(w.x[q]!, w.z[q]!, y) });
  }
  hs.sort((a, b) => b.room.length - a.room.length);
  const at = hs[0]!;
  if (at.room.length < Math.max(24, enemies * 2)) return null;
  const chosen = c.squad.flatMap((q, i) => (q >= 0 && c.alive[i] ? [i] : [])).slice(0, enemies);
  if (chosen.length < enemies) return null;
  // Two groups from two sides, as Warbands come.
  const front = [...at.room].sort((a, b) => a.z - b.z);
  const place = new Map(chosen.map((i, k) => [i, k % 2 ? front[Math.floor(k / 2)]! : front[front.length - 1 - k / 2]!]));
  const set = (xs: readonly number[], f: (p: { x: number; z: number; on: number }, v: number) => number) => xs.map((v, i) => (place.has(i) ? f(place.get(i)!, v) : v));
  const wb = c.warbands!;
  const squads = { ...w, x: w.x.map((v, q) => (chosen.some((i) => c.squad[i] === q) ? at.x : v)), z: w.z.map((v, q) => (chosen.some((i) => c.squad[i] === q) ? at.z : v)), surface: w.surface.map((v, q) => (chosen.some((i) => c.squad[i] === q) ? groundOf(t.battle, map.field, at.x, at.z, at.y) : v)) };
  const crowd = {
    ...c, squads,
    x: set(c.x, (p) => p.x), z: set(c.z, (p) => p.z), surface: set(c.surface, (p) => p.on),
    alive: c.alive.map((a, i) => (place.has(i) ? a : 0)), hp: c.hp.map((h, i) => (place.has(i) ? h : 0)),
    slot: c.slot.map(() => -1),
    warbands: { ...wb, mode: wb.mode.map(() => CHASE), chased: wb.chased.map(() => 0), seen: wb.seen.map(() => m.duel.tick), near: wb.near.map(() => -1), size: wb.size.map(() => 1) },
  };
  const spotOf = (k: number) => ({ x: at.x + [0, -1.5, 1.5][k]!, z: at.z + [0.5, -0.5, -0.5][k]! });
  const fighters = m.duel.fighters.map((f, k) => {
    if (k >= PARTY_SIZE) return f;
    const s = standingFighter(t, arenaOf(t, arena), { position: spotOf(k), y: at.y, facing: k === 0 ? 0 : Math.PI }, f.weapon, 0);
    return { ...s, ...(f.inventory ? { inventory: f.inventory } : {}) } as FighterState;
  });
  return { ...m, duel: { ...m.duel, crowd, fighters } };
}

it.runIf(process.env.MEASURE_MELEE)('measures a melee of 3 against many on a Delver Floor', { timeout: 3_600_000 }, () => {
  // Pinned Leash: the scenario moves Warbands off their homes, so they must not turn back.
  const raw = loadTuningData();
  const tuning: TuningData = { ...raw, delver: { ...raw.delver, leash: 1e6 } };
  for (const enemies of (process.env.ENEMIES ?? '8').split(',').map(Number)) {
    const c: Record<string, number> = {};
    const add = (k: string, v = 1) => void (c[k] = (c[k] ?? 0) + v);
    let ran = 0;
    const gaps: number[] = [];
    const stints: number[] = [];
    for (let seed = 1; ran < SEEDS && seed < SEEDS * 12; seed++) {
      const lineup = partyLineup([PARTY, PARTY]);
      const start = melee(tuning, gauntlet(tuning, `gen:greybox:${seed}`, lineup, { seed, delverStart: FLOOR }), enemies);
      if (!start) continue;
      ran++;
      let m = start;
      const ais = gauntletControllers(tuning, lineup, createDelverPilot(tuning, PARTY));
      let quiet = 0;
      const promotions = new Map<number, number>();
      /** Each Fighter's Attack under way: how it ends. */
      const swing = new Map<number, { side: string; start: number; tick: number; held: boolean; released: boolean; landed: string }>();
      const focusWas = new Map<number, number>();
      const end = (i: number, how: string) => { const w = swing.get(i); if (!w) return; swing.delete(i); add(`${w.side} fate ${how}`); };
      for (let t = 0; t < SECONDS * TICK_RATE; t++) {
        const intents = ais.map((a, i) => a.intent(m.duel, i));
        // What each enemy's AI is on: its focus, a Wind-up held for a friend in its line (`keepClear`), its tactic.
        const taken = new Map<number, number>();
        m.duel.fighters.forEach((f, i) => {
          if (!inDuel(f)) return;
          const saved = ais[i]!.save?.() as { memory?: { lineHold: number }; ai?: { lineHold: number }; lineHold?: number } | null;
          const held = saved?.memory?.lineHold ?? saved?.ai?.lineHold ?? saved?.lineHold ?? -1;
          const w = swing.get(i);
          if (held >= 0 && w && !w.held && f.action.kind === 'Attack') {
            w.held = true;
            const s = w.side;
            add(`${s} holds`);
            add(`${s} holds ${f.action.direction === 'Left' || f.action.direction === 'Right' ? 'sweep' : 'narrow'}`);
            if (m.tick - w.tick <= 3) add(`${s} holds at once`);
          }
          if (f.team !== 1 || f.soldier?.role !== 'Attack') return;
          const mem = (ais[i]!.save?.() as { memory?: { focus: { fighter: number } | null; lineHold: number; turn: boolean | null; tactic: { mode: string } } } | null)?.memory;
          if (!mem) return;
          const was = focusWas.get(i);
          const now = mem.focus?.fighter ?? -1;
          if (was !== undefined && was !== now && was >= 0 && now >= 0 && inDuel(m.duel.fighters[was]!)) add('switches');
          focusWas.set(i, now);
          if (now >= 0) taken.set(now, (taken.get(now) ?? 0) + 1);
          add(`tactic ${mem.tactic.mode}`);
          if (mem.turn) add('teamed');
          if (mem.lineHold >= 0) add('holding');
        });
        const loads = [0, 1, 2].map((i) => taken.get(i) ?? 0).sort((a, b) => b - a);
        const holders = loads.reduce((a, b) => a + b, 0);
        if (holders >= 6) { add('big'); loads.forEach((l, i) => add(`load${i}`, l)); add(`playerLoad`, taken.get(0) ?? 0); }
        const prev = m;
        m = MORTAL ? stepMatch(m, intents, tuning) : immortalStep(m, intents, tuning);
        if (m.duel.arena !== prev.duel.arena) break;
        const fs = m.duel.fighters;
        const crowd = m.duel.crowd!;
        const alive = crowd.alive.reduce((a, b) => a + b, 0);
        const party = fs.flatMap((f, i) => (f.team === 0 && inDuel(f) ? [{ f, i }] : []));
        if (alive === 0 || party.length === 0) { add(alive === 0 ? 'won' : 'lost'); break; }
        add('ticks'); add('alive', alive); add('party', party.length);
        const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
        // The Crowd's own: standing by.
        for (let i = 0; i < crowd.x.length; i++) {
          if (!crowd.alive[i] || crowd.slot[i]! >= 0) continue;
          add('crowd');
          const at = { x: crowd.x[i]!, z: crowd.z[i]! };
          const ds = party.map((p) => ({ d: gap(at, p.f.position), i: p.i })).sort((a, b) => a.d - b.d);
          if (ds[0]!.d < 4.5) add(ds[0]!.i === 0 ? 'crowdByPlayer' : 'crowdByAlly');
        }
        const foes = fs.flatMap((f, i) => (f.team === 1 && inDuel(f) ? [{ f, i }] : []));
        let threat = false;
        const on = new Map<number, number>();
        for (const { f, i } of foes) {
          const role = f.soldier?.role ?? 'none';
          add(`role ${role}`);
          const kind = f.action.kind;
          const near = Math.min(...party.map((p) => gap(p.f.position, f.position)));
          if (role === 'Attack') {
            add('holder');
            add(`act ${kind}`);
            if (kind === 'Idle' && gap(prev.duel.fighters[i]!.position, f.position) < 0.004) add('holderStill');
            if (near > 3) add('holderFar');
            let best = -1; let off = 0.6;
            for (const p of party) { const o = Math.abs(Math.atan2(Math.sin(Math.atan2(p.f.position.x - f.position.x, p.f.position.z - f.position.z) - f.facing), Math.cos(Math.atan2(p.f.position.x - f.position.x, p.f.position.z - f.position.z) - f.facing))); if (o < off) { best = p.i; off = o; } }
            if (best >= 0) { add(best === 0 ? 'onPlayer' : 'onAlly'); on.set(best, (on.get(best) ?? 0) + 1); }
          }
          if (kind === 'Attack' && (f.action as { phase: string }).phase !== 'Recovery') threat = true;
          for (const o of foes) if (o.i > i && gap(o.f.position, f.position) < 0.9) add('foesTouch');
        }
        for (const p of party) { add(`pressed ${Math.min(4, on.get(p.i) ?? 0)}`); add(`party act ${p.f.action.kind}`); }
        if (alive >= 6) { add('many'); if (threat) add('manyThreat'); }
        if (threat) { if (quiet > 0) gaps.push(quiet); quiet = 0; } else quiet++;
        // Promotions and Demotions.
        for (let i = 0; i < crowd.slot.length; i++) {
          const was = prev.duel.crowd!.slot[i]!;
          const now = crowd.slot[i]!;
          if (was < 0 && now >= 0) { promotions.set(i, (promotions.get(i) ?? 0) + 1); stints.push(0); add(promotions.get(i)! > 1 ? 'repromoted' : 'promoted'); }
          if (was >= 0 && now < 0 && crowd.alive[i]) {
            const d = gap({ x: crowd.x[i]!, z: crowd.z[i]! }, party.sort((a, b) => a.i - b.i)[0]!.f.position);
            add('demoted'); if (d < 6) add('demotedNear'); if (alive <= 9) add('demotedRoom'); if (alive <= 12) add('demotedPool');
          }
        }
        const side = (i: number) => (fs[i]!.team === 0 ? 'party' : 'foe');
        for (const e of m.duel.events) {
          if (e.type === 'AttackPhase' && e.phase === 'Release') { add(`${side(e.fighter)} swings`); const w = swing.get(e.fighter); if (w) { w.released = true; add(`${w.side} windTicks`, t - w.start); } }
          else if (e.type === 'AttackPhase' && e.phase === 'Wind-up') { add(`${side(e.fighter)} windups`); swing.set(e.fighter, { side: side(e.fighter), start: t, tick: m.tick, held: false, released: false, landed: '' }); }
          else if (e.type === 'Hit') {
            const same = fs[e.attacker]!.team === fs[e.defender]!.team;
            add(`${side(e.attacker)} ${same ? 'hits OWN' : 'hits'}`);
            if (!same && side(e.attacker) === 'foe') add(e.defender === 0 ? 'hitPlayer' : 'hitAlly');
            if (!same) add(`${side(e.attacker)} damage`, e.damage);
            const w = swing.get(e.attacker); if (w && (w.landed === '' || !same)) w.landed = same ? 'own' : 'hit';
          } else if (e.type === 'Block') { add(`${side(e.defender)} blocks`); const w = swing.get(e.attacker); if (w) w.landed = 'blocked'; }
          else if (e.type === 'Feint') add(`${side(e.fighter)} feints`);
          else if (e.type === 'Stagger') add(`${side(e.fighter)} staggers ${e.cause}`);
          else if (e.type === 'WallStrike') add(`${side((e as { fighter?: number; attacker?: number }).fighter ?? (e as { attacker?: number }).attacker ?? 0)} wall`);
          else if (e.type === 'Death') { add(`${side(e.fighter)} deaths`); }
          else if (e.type === 'KickLanded') add(`${side(e.attacker)} kicks`);
          else if (e.type === 'DaggerThrown') add(`${side(e.thrower)} throws`);
        }
        for (const [i, w] of swing) {
          const a = fs[i]!.action;
          if (a.kind === 'Attack' && a.phase !== 'Recovery') continue;
          if (w.released) end(i, w.landed || 'whiff');
          else end(i, a.kind === 'Stagger' || a.kind === 'Knockdown' || !inDuel(fs[i]!) ? 'interrupted' : w.held ? 'dropped for a friend' : 'feinted');
        }
      }
    }
    const T = c.ticks!;
    const secs = T / TICK_RATE;
    const pct = (a: number | undefined, b: number | undefined) => `${((100 * (a ?? 0)) / (b || 1)).toFixed(0)}%`;
    const rate = (k: string) => ((c[k] ?? 0) / secs).toFixed(2);
    gaps.sort((a, b) => a - b);
    const long = gaps.filter((g) => g > TICK_RATE).reduce((a, b) => a + b, 0);
    const lines = [
      `== 3 v ${enemies}, Floor ${FLOOR}, party ${PARTY}, ${ran} fights, ${(secs / ran).toFixed(0)} s mean, won ${c.won ?? 0} lost ${c.lost ?? 0}`,
      `alive ${(c.alive! / T).toFixed(1)}: slot-holders ${((c.holder ?? 0) / T).toFixed(2)}, Waiting ${((c['role Waiting'] ?? 0) / T).toFixed(2)}, in the Crowd ${((c.crowd ?? 0) / T).toFixed(2)} (of them nearest the Player <4.5 m ${pct(c.crowdByPlayer, c.crowd)}, nearest an ally ${pct(c.crowdByAlly, c.crowd)})`,
      `slot-holders: ${['Idle', 'Attack', 'Block', 'Stagger', 'Knockdown', 'Kick', 'Throw'].map((k) => `${k} ${pct(c[`act ${k}`], c.holder)}`).join(', ')}; standing still ${pct(c.holderStill, c.holder)}; >3 m from everyone ${pct(c.holderFar, c.holder)}; on the Player ${pct(c.onPlayer, c.holder)}, on allies ${pct(c.onAlly, c.holder)}`,
      `a party Fighter is faced by 0/1/2/3/4+: ${[0, 1, 2, 3, 4].map((k) => pct(c[`pressed ${k}`], c.party)).join(' ')}`,
      `foe: windups/s ${rate('foe windups')}, swings/s ${rate('foe swings')}, hits/s ${rate('foe hits')} (Player ${rate('hitPlayer')}, allies ${rate('hitAlly')}), blocked by party/s ${rate('party blocks')}, hits OWN/s ${rate('foe hits OWN')}, feints/s ${rate('foe feints')}, throws/s ${rate('foe throws')}, damage/s ${rate('foe damage')}`,
      `party: windups/s ${rate('party windups')}, swings/s ${rate('party swings')}, hits/s ${rate('party hits')}, blocked by foes/s ${rate('foe blocks')}, hits OWN/s ${rate('party hits OWN')}, feints/s ${rate('party feints')}, damage/s ${rate('party damage')}`,
      ...['foe', 'party'].map((s) => { const all = Object.keys(c).filter((k) => k.startsWith(`${s} fate`)); const n = all.reduce((a, k) => a + c[k]!, 0); return `${s} Wind-ups end: ${all.sort((a, b) => c[b]! - c[a]!).map((k) => `${k.slice(s.length + 6)} ${pct(c[k], n)}`).join(', ')}; Wind-up ${((c[`${s} windTicks`] ?? 0) / (c[`${s} swings`] || 1) / TICK_RATE).toFixed(2)} s`; }),
      `slot-holders' minds: ${['Pressure', 'Neutral', 'Disengage'].map((k) => `${k} ${pct(c[`tactic ${k}`], c.holder)}`).join(', ')}, as a team ${pct(c.teamed, c.holder)}, holding a Wind-up for a friend ${pct(c.holding, c.holder)}, changes of target ${(((c.switches ?? 0) / (c.holder || 1)) * TICK_RATE * 60).toFixed(1)}/min each`,
      `with 6+ slot-holders (${pct(c.big, T)} of the time): most on one Fighter ${((c.load0 ?? 0) / (c.big || 1)).toFixed(1)}, then ${((c.load1 ?? 0) / (c.big || 1)).toFixed(1)}, ${((c.load2 ?? 0) / (c.big || 1)).toFixed(1)}; on the Player ${((c.playerLoad ?? 0) / (c.big || 1)).toFixed(1)}`,
      ...['foe', 'party'].map((s) => `${s} holds: ${pct(c[`${s} holds`], c[`${s} windups`])} of Wind-ups, a Left or Right ${pct(c[`${s} holds sweep`], c[`${s} holds`])}, in line within 3 Ticks of the press ${pct(c[`${s} holds at once`], c[`${s} holds`])}`),
      `with 6+ enemies alive, one is swinging ${pct(c.manyThreat, c.many)} of the time`,
      `foe staggers: ${Object.keys(c).filter((k) => k.startsWith('foe staggers')).map((k) => `${k.slice(13)} ${rate(k)}`).join(', ')}; foe wall strikes/s ${rate('foe wall')}`,
      `no enemy swinging: ${pct(gaps.reduce((a, b) => a + b, 0), T)} of the time, lulls over 1 s ${pct(long, T)} of the time, longest ${((gaps.at(-1) ?? 0) / TICK_RATE).toFixed(1)} s`,
      `promoted ${c.promoted ?? 0}, again ${c.repromoted ?? 0}, demoted alive ${c.demoted ?? 0} (${c.demotedNear ?? 0} within 6 m of the Player; ${c.demotedRoom ?? 0} with 9 or fewer enemies left, so a slot free somewhere); enemy pairs under 0.9 m: ${((c.foesTouch ?? 0) / T).toFixed(2)}`,
    ];
    console.log(lines.join('\n'));
  }
});
