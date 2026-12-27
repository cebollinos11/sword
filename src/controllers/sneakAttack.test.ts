import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { CHASE, IDLE_INTENT, PATROL, secondsToTicks, type Intent, type MatchState, type SimState } from '../sim';
import { stepMatchWith, type Controller } from './controller';
import { flatFloors } from '../sim/delver/flat.testdata';
import { gauntlet, gauntletControllers, partyLineup } from './testFixtures';

/**
 * Stealth's sense disc (docs/plans/delver.md, "Stealth"): a Player sneaking up behind a patrol, played through the whole Match with the Pool AI
 * driving the promoted Soldiers. The patrol has halted (`halted`): one that walks on is another matter (`delver.patrolPace`). A party Fighter within `delver.sense` of a Soldier, outside its view cone, is spotted only `senseSeconds` later.
 */
const flat = flatFloors(loadTuningData());
/** Every Troop the standard Size: a held side swing goes over a Goblin's head, and the timing is what is tested. */
const base: TuningData = { ...flat, delver: { ...flat.delver, troops: flat.delver.troops.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, size: [1, 1] as const })) })) } };
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
/** The same, but a Warband's anchor all but stands: the patrol halts where it is. */
const halted: TuningData = { ...tuning, battle: { ...tuning.battle, squad: { ...tuning.battle.squad, speed: 1e-6 } } };
const ARENA = 'gen:greybox:4242';
const LINEUP = partyLineup([]);
const DWELL = secondsToTicks(tuning.delver.senseSeconds);
/** The patrol walks this long before the Player is put behind it. */
const SETTLE = secondsToTicks(5);
/** How far (m) behind the patrol's rear Soldier the Player starts: outside the disc. */
const BEHIND = 6;

/**
 * How the Player closes: `wind` (m) the distance it presses Attack and holds the Wind-up from (0: it taps Attack only once within `strike`), `strike`
 * (m) the distance it lets go at (or taps), `attack` false to only follow the Soldier.
 */
type Approach = { readonly wind: number; readonly strike: number; readonly attack: boolean };

/** Floor 1's first patrol of two Soldiers or more, cut to two (every other Soldier on the Floor fallen): the Match, the Warband and its two Soldiers. */
function twoOnPatrol(): { m: MatchState; q: number; pair: readonly number[] } {
  const m = gauntlet(tuning, ARENA, LINEUP);
  const c = m.duel.crowd!;
  const w = c.warbands!;
  const q = w.patrol.findIndex((p, r) => p >= 0 && c.squad.filter((s) => s === r).length >= 2);
  expect(q).toBeGreaterThanOrEqual(0);
  const pair = c.squad.flatMap((s, i) => (s === q ? [i] : [])).slice(0, 2);
  const keep = (i: number) => pair.includes(i);
  return { m: { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((a, i) => (keep(i) ? a : 0)), hp: c.hp.map((h, i) => (keep(i) ? h : 0)) } } }, q, pair };
}

/** Where Soldier i stands: its promoted Fighter's place (and that Fighter's slot), else its place in the Crowd. */
function soldierAt(state: SimState, i: number): { x: number; z: number; y: number | undefined; k: number } {
  const k = state.fighters.findIndex((f) => f.soldier?.index === i);
  if (k >= 0) return { x: state.fighters[k]!.position.x, z: state.fighters[k]!.position.z, y: state.fighters[k]!.y, k };
  return { x: state.crowd!.x[i]!, z: state.crowd!.z[i]!, y: undefined, k: -1 };
}

/** What happened: the Tick the Warband first had the Player in a disc, the Tick it spotted them (-1 never), the Tick the Player's first blow landed on its target (-1 never), and the Match then. */
type Sneak = { near: number; spotted: number; hit: number; m: MatchState; q: number; target: number; other: number };

/** The patrol walks SETTLE and halts, then the Player, its Weapon drawn, is put BEHIND m behind the rear Soldier and closes on it straight by `how`, for up to 10 s. */
function sneak(how: Approach): Sneak {
  let { m, q, pair } = twoOnPatrol();
  let target = -1;
  let pressed = false;
  const player: Controller = {
    intent: (state): Intent => {
      if (target < 0) return IDLE_INTENT;
      const me = state.fighters[0]!;
      const t = soldierAt(state, target);
      const [dx, dz] = [t.x - me.position.x, t.z - me.position.z];
      const d = Math.hypot(dx, dz);
      const walk: Intent = { ...IDLE_INTENT, move: { x: dx / d, z: dz / d }, face: Math.atan2(dx, dz) };
      if (!how.attack) return d > 1.5 ? walk : { ...walk, move: { x: 0, z: 0 } };
      if (how.wind > 0) {
        if (d <= how.wind) pressed = true;
        return { ...walk, attack: pressed && d > how.strike };
      }
      if (d > how.strike || pressed) return walk;
      pressed = true;
      return { ...walk, attack: true };
    },
  };
  const cs = gauntletControllers(tuning, LINEUP, player);
  for (let t = 0; t < SETTLE; t++) m = stepMatchWith(m, cs, tuning);
  expect(m.duel.crowd!.warbands!.mode[q]).toBe(PATROL);
  // The rear Soldier: the one furthest back along the patrol's heading. The Player stands BEHIND m behind it, on its level.
  const h = m.duel.crowd!.squads.heading[q]!;
  const along = (i: number) => soldierAt(m.duel, i).x * Math.sin(h) + soldierAt(m.duel, i).z * Math.cos(h);
  target = along(pair[0]!) <= along(pair[1]!) ? pair[0]! : pair[1]!;
  const other = pair.find((i) => i !== target)!;
  const rear = soldierAt(m.duel, target);
  const at = { x: rear.x - Math.sin(h) * BEHIND, z: rear.z - Math.cos(h) * BEHIND };
  m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === 0 ? { ...f, position: at, y: rear.y ?? f.y, sheathed: false, facing: h } : f)) } };
  let near = -1;
  let spotted = -1;
  let hit = -1;
  for (let t = 0; t < secondsToTicks(10) && hit < 0; t++) {
    m = stepMatchWith(m, cs, halted);
    const w = m.duel.crowd!.warbands!;
    if (near < 0 && w.near[q]! >= 0) near = w.near[q]!;
    const struck = m.duel.events.some((e) => e.type === 'Hit' && e.attacker === 0 && m.duel.fighters[e.defender]?.soldier?.index === target);
    if (struck) hit = m.duel.tick;
    // Spotted: the Warband chases, and not because the blow just landed (a hurt Soldier alerts it too).
    else if (spotted < 0 && w.mode[q] === CHASE) spotted = m.duel.tick;
    if (!how.attack && spotted >= 0) break;
  }
  return { near, spotted, hit, m, q, target, other };
}

describe('Stealth: sneaking up on a patrol', { timeout: 120_000 }, () => {
  it('a Player who starts the Wind-up outside the sense disc and lets go in reach hits the rear Soldier before its Warband spots them', () => {
    const s = sneak({ wind: 3.4, strike: 2.05, attack: true });
    expect(s.near).toBeGreaterThan(0);
    expect(s.hit).toBeGreaterThan(0);
    expect(s.spotted).toBe(-1);
    // Inside the disc the whole while, and the blow landed before `senseSeconds` ran out.
    expect(s.hit - s.near).toBeLessThan(DWELL);
    // Not by much: the sneak has to be done right (a fifth of a second to spare at most).
    expect(DWELL - (s.hit - s.near)).toBeLessThanOrEqual(secondsToTicks(0.2));
  });

  it('the blow alerts the whole Warband: it chases the Player, and the other Soldier, promoted, fights (it is no longer Unaware)', () => {
    const s = sneak({ wind: 3.4, strike: 2.05, attack: true });
    const cs = gauntletControllers(tuning, LINEUP, { intent: () => IDLE_INTENT });
    expect(s.m.duel.crowd!.warbands!.mode[s.q]).toBe(PATROL);
    // The Bubble notices the hurt Soldier on the next Tick.
    let m = stepMatchWith(s.m, cs, tuning);
    expect(m.duel.crowd!.warbands!.mode[s.q]).toBe(CHASE);
    expect(m.duel.crowd!.warbands!.chased[s.q]).toBe(0);
    for (let t = 0; t < secondsToTicks(1) && soldierAt(m.duel, s.other).k < 0; t++) m = stepMatchWith(m, cs, tuning);
    const k = soldierAt(m.duel, s.other).k;
    expect(k).toBeGreaterThan(0);
    expect(['Attack', 'Waiting']).toContain(m.duel.fighters[k]!.soldier!.role);
  });

  it('is tight: a Player who walks up and only presses Attack once in reach is spotted before the blow lands', () => {
    const s = sneak({ wind: 0, strike: 2.2, attack: true });
    expect(s.spotted).toBeGreaterThan(0);
    expect(s.spotted - s.near).toBe(DWELL);
    expect(s.hit < 0 || s.hit > s.spotted).toBe(true);
  });

  it('a Player who follows the patrol inside the disc without striking is spotted exactly senseSeconds after coming within it', () => {
    const s = sneak({ wind: 0, strike: 0, attack: false });
    expect(s.near).toBeGreaterThan(0);
    expect(s.spotted - s.near).toBe(DWELL);
    expect(s.m.duel.crowd!.warbands!.chased[s.q]).toBe(0);
  });
});
