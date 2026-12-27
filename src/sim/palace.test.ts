/**
 * The Palace (`art/palace_plan.py`, ADR 0022), a Sultan's palace by moonlight: its map as Tuning Data (five Objectives on three floors), its
 * Battlefield (a map of several levels that passes the walk check), its half turn, and above all that every kind of unit can walk to every
 * Objective: Squads of Soldiers from each Team's Base to each Objective, and full Fighters by the navmesh from each Team's spawns and each
 * Objective to every other.
 */
import { describe, expect, it } from 'vitest';
import { poolControllers, stepMatchWith, type Controller } from '../controllers';
import { battleCard, battleMapChoice, battleMaps } from '../play/lobbyView';
import { applyBattleKnobs, loadTuningData, parseBattle, type TuningData } from '../tuning';
import {
  arenaOf,
  battlefieldOf,
  battleMapOf,
  corners,
  createMatch,
  findPath,
  IDLE_INTENT,
  inDuel,
  groundOf,
  navMesh,
  onSurface,
  soldierHeight,
  stepCrowd,
  stepMatch,
  surfaceHeight,
  walkCheck,
  type CrowdState,
} from '.';
import { checkLevels, joins, placed, unplanned } from './levelChecks.testdata';

const base = loadTuningData();
const map = base.battle.maps.palace!;
const tuning: TuningData = { ...base, battle: applyBattleKnobs(base.battle, { map: 'palace' }) };
const PALACE = 'battle:palace';
const field = battlefieldOf(tuning.battle, PALACE)!;
const arena = field.arena;
const lv = tuning.battle.levels;

/** The Palace's Objectives by letter, in the order a Battle numbers them. */
const [A, B, C, D, E] = [0, 1, 2, 3, 4];
const ALL = [A, B, C, D, E];

describe('the Palace as Tuning Data', () => {
  it('is a Battle map with five Objectives on three floors, two Bases and no blocks', () => {
    expect(map.name).toBe('palace');
    expect(map.objectives.map((o) => o.id)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(map.objectives.every((o) => o.owner === -1 && !o.spawn)).toBe(true);
    expect(map.objectives.map((o) => o.y)).toEqual([10, 0, 0, 0, 10]);
    expect(map.blocks).toEqual([]);
    expect(parseBattle(base.battle).maps.palace).toEqual(map);
    expect(tuning.battle.armySize).toBe(map.armySize.standard);
  });

  it('is its own half turn: every Walk Surface and Wall has its half turn among them, the Objectives and Bases mirror in x and z', () => {
    const key = (pts: readonly { x: number; y: number; z: number }[], sign: number) =>
      pts
        .map((p) => `${(sign * p.x + 0).toFixed(3)},${p.y.toFixed(3)},${(sign * p.z + 0).toFixed(3)}`)
        .sort()
        .join(' ');
    const walks = new Set(map.walk.map((w) => key(w.points, 1)));
    for (const w of map.walk) expect(walks.has(key(w.points, -1)), w.id).toBe(true);
    const wall = (w: { a: { x: number; z: number }; b: { x: number; z: number }; bottom: number; top: number }, sign: number) =>
      [[w.a.x, w.a.z], [w.b.x, w.b.z]]
        .map(([x, z]) => `${(sign * x! + 0).toFixed(3)},${(sign * z! + 0).toFixed(3)}`)
        .sort()
        .join(' ') + ` ${w.bottom} ${w.top}`;
    const walls = new Set(map.walls.map((w) => wall(w, 1)));
    for (const w of map.walls) expect(walls.has(wall(w, -1)), w.id).toBe(true);
    map.objectives.forEach((o, k) => {
      const t = map.objectives[4 - k]!;
      expect([o.x, o.z, o.y, o.weight]).toEqual([-t.x + 0, -t.z + 0, t.y, t.weight]);
    });
    expect([map.bases[1].x, map.bases[1].z]).toEqual([-map.bases[0].x + 0, -map.bases[0].z]);
  });
});

describe('the Lobby', () => {
  it('offers the Palace beside the other maps, at its own army size', () => {
    expect(battleMaps(base).map((m) => m.id)).toContain('palace');
    expect(battleMapChoice(base, { map: 'palace' }).label).toBe('Palace');
    expect(battleCard(tuning, { map: 'palace' }).note).toMatch(/Sultan/);
  });
});

describe("the Palace's Battlefield", () => {
  const at = (x: number, z: number) =>
    arena.walk
      .map((_, i) => i)
      .filter((i) => onSurface(arena, i, x, z))
      .map((i) => surfaceHeight(arena, i, x, z))
      .sort((a, b) => a - b);

  it('is a map of several levels that passes the walk check, with its Objectives on the right floors', () => {
    expect(arenaOf(tuning, PALACE)).toBe(arena);
    expect(arena.jumpLinks).toBe(false);
    expect(field.layered).toBe(true);
    expect(walkCheck(arena, lv)).toBeNull();
    const height = (k: number) => soldierHeight(field, field.objectiveSurfaces[k]!, field.objectives[k]!.x, field.objectives[k]!.z);
    expect(ALL.map(height)).toEqual([10, 0, 0, 0, 10]);
    // Each army deploys and respawns on flat sand.
    for (const team of [0, 1]) expect(soldierHeight(field, groundOf(tuning.battle, field, field.bases[team]!.x, field.bases[team]!.z), field.bases[team]!.x, field.bases[team]!.z)).toBe(0);
  });

  it('has 6 m ramps, galleries over arcades, and pools shallow enough to wade', () => {
    const ramps = arena.walk.filter((w) => w.id.startsWith('WALK_ramp'));
    expect(ramps).toHaveLength(16);
    for (const r of ramps) {
      const span = (of: (p: { x: number; z: number }) => number) => Math.max(...r.points.map(of)) - Math.min(...r.points.map(of));
      expect([span((p) => p.x), span((p) => p.z)].some((d) => Math.abs(d - 6) < 1e-6), `${r.id} is 6 m wide`).toBe(true);
    }
    expect(at(-24.1, 0.1)).toEqual([0, 5]); // the arcade and the gallery over it
    expect(at(0.1, -30.1)).toEqual([0, 5]); // the gate and its terrace
    expect(at(-37.6, 0.1)).toEqual([0]); // the Vault
    expect(at(-40.1, -20.1)).toEqual([10]); // the roof garden
    expect(at(0.1, -50.1)).toEqual([-0.3]); // the long pool
    expect(0.3).toBeLessThan(lv.stepUp);
  });
});

/** Where each Team's Squad 0 stands to march from: at its Base, in column, facing the enemy. */
const marches = [
  { team: 0, x: 0, z: -88, heading: 0 },
  { team: 1, x: 0, z: 88, heading: Math.PI },
];

describe('every Soldier can walk to every Objective', () => {
  const t = unplanned(tuning);
  const linked = joins(t, PALACE);
  const m = battleMapOf(t.battle, PALACE);
  const crowd0 = placed(t, PALACE, []);
  const squadOf = (team: number): number => crowd0.squads.team.findIndex((tm) => tm === team);

  for (const { team, x, z, heading } of marches) {
    for (const target of ALL) {
      const letter = map.objectives[target]!.id;
      it(`Team ${team}'s Squad marches from its Base to ${letter} and stands on its floor`, () => {
        const q = squadOf(team);
        let c: CrowdState = placed(t, PALACE, [{ q, x, z, heading, target }]);
        const members = c.squad.flatMap((s, i) => (s === q ? [i] : []));
        const site = field.objectives[target]!;
        const floor = soldierHeight(field, field.objectiveSurfaces[target]!, site.x, site.z);
        const there = (i: number) => Math.hypot(c.x[i]! - site.x, c.z[i]! - site.z) <= site.radius && Math.abs(soldierHeight(field, c.surface[i]!, c.x[i]!, c.z[i]!) - floor) < lv.height;
        let arrived = -1;
        for (let tick = 1; tick <= 240 * 60 && arrived < 0; tick++) {
          const next = stepCrowd(c, tick, t.battle, [], m);
          checkLevels(t, PALACE, linked, c, next, tick, (id) => !id.startsWith('WALK_h') && !id.startsWith('WALK_L000'));
          c = next;
          if (members.every(there)) arrived = tick;
        }
        process.stderr.write(`Palace: Team ${team}'s Squad stood on ${letter} after ${(arrived / 60).toFixed(0)} s\n`);
        expect(arrived).toBeGreaterThan(0);
      }, 120_000);
    }
  }
});

describe('every full Fighter can walk to every Objective', () => {
  const mesh = navMesh(arena, tuning);
  const spots = [
    ...arena.spawns.map((s) => ({ name: `Team ${s.team} spawn ${s.slot}`, x: s.position.x, z: s.position.z, y: s.position.y })),
    ...field.objectives.map((o, k) => ({ name: `Objective ${o.id}`, x: o.x, z: o.z, y: soldierHeight(field, field.objectiveSurfaces[k]!, o.x, o.z) })),
  ];

  it('has no jump Link and links every Walk Surface to the next', () => {
    expect(mesh.links.some((l) => l.kind === 'jump')).toBe(false);
    expect(mesh.links.length).toBeGreaterThan(arena.walk.length);
  });

  it('finds a path by walking from every spawn and every Objective to every Objective', () => {
    for (const from of spots) {
      for (const [k, o] of field.objectives.entries()) {
        const to = { x: o.x, y: soldierHeight(field, field.objectiveSurfaces[k]!, o.x, o.z), z: o.z };
        const path = findPath(arena, tuning, { x: from.x, y: from.y, z: from.z }, to, { jumps: false });
        expect(path, `${from.name} to ${o.id}`).not.toBeNull();
      }
    }
  });
});

/** A Player's Controller that walks its Fighter by the navmesh to each of `goals` in turn (x, y, z), and never attacks. */
function walker(goals: readonly { x: number; y: number; z: number }[], reached: number[]): Controller {
  return {
    intent(state, fighter) {
      const self = state.fighters[fighter];
      const goal = goals[reached.length];
      if (!self || !inDuel(self) || !goal) return IDLE_INTENT;
      const here = { x: self.position.x, y: self.y, z: self.position.z };
      if (Math.hypot(goal.x - here.x, goal.z - here.z) < 2.5 && Math.abs(goal.y - here.y) < 1.5) {
        reached.push(state.tick);
        return IDLE_INTENT;
      }
      const path = findPath(arena, tuning, here, goal, { jumps: false });
      if (!path) return IDLE_INTENT;
      const next = corners(arena, tuning, path, here, goal)[0] ?? goal;
      const d = Math.hypot(next.x - here.x, next.z - here.z) || 1;
      return { ...IDLE_INTENT, move: { x: (next.x - here.x) / d, z: (next.z - here.z) / d }, face: Math.atan2(next.x - here.x, next.z - here.z) };
    },
  };
}

describe('a Fighter a Player drives walks the whole palace', () => {
  it('walks from its spawn to every Objective in turn, never leaving the floors', () => {
    // A small army whose Soldiers barely hurt, so the walk is not cut short.
    const knobs = applyBattleKnobs(base.battle, { map: 'palace', armySize: 12 });
    const harmless = { ...tuning, battle: { ...knobs, tickets: { ...knobs.tickets, perSoldier: 1000, limitSeconds: 100_000 }, soldier: { ...base.battle.soldier, mods: { damage: 0.001 } } } };
    const at = (k: number) => ({ x: field.objectives[k]!.x, y: soldierHeight(field, field.objectiveSurfaces[k]!, field.objectives[k]!.x, field.objectives[k]!.z), z: field.objectives[k]!.z });
    const goals = [at(A), at(B), at(C), at(D), at(E)];
    const reached: number[] = [];
    const controllers = poolControllers(harmless, [walker(goals, reached)]);
    let m = createMatch(harmless, { format: 'Battle', bestOf: 1, seed: 5, arena: PALACE, teams: [0], weapons: ['Longsword'] });
    let lowest = Infinity;
    for (let tick = 0; tick < 15 * 60 * 60 && reached.length < goals.length && m.status.status === 'InProgress'; tick++) {
      m = stepMatchWith(m, controllers, harmless);
      const f = m.duel.fighters[0]!;
      if (inDuel(f)) lowest = Math.min(lowest, f.y);
    }
    process.stderr.write(`Palace: a Fighter reached its goals at ${reached.map((t) => (t / 60).toFixed(0)).join(', ')} s
`);
    expect(reached).toHaveLength(goals.length);
    expect(lowest).toBeGreaterThan(-0.5);
  }, 300_000);
});

describe('a Battle on the Palace', () => {
  it('plays to its end by Tickets with every Soldier on the right level on every Tick, and the armies crossing between floors', () => {
    const linked = joins(tuning, PALACE);
    let m = createMatch(tuning, { format: 'Battle', bestOf: 1, seed: 1, arena: PALACE });
    let crossed = 0;
    while (m.status.status === 'InProgress' && m.tick < 60_000) {
      const before = m.duel.crowd!;
      m = stepMatch(m, [], tuning);
      crossed += checkLevels(tuning, PALACE, linked, before, m.duel.crowd!, m.tick, (id) => !id.startsWith('WALK_h') && !id.startsWith('WALK_L000'));
    }
    const seconds = m.tick / 60;
    process.stderr.write(`Palace war: ${m.status.status} after ${seconds.toFixed(0)} s, ${crossed} crossings between floors
`);
    expect(m.status.status).toBe('Over');
    expect(crossed).toBeGreaterThan(100);
  }, 600_000);

  it('starts and runs a minute of Ticks, every Soldier on a Walk Surface of the map', () => {
    let match = createMatch(tuning, { format: 'Battle', bestOf: 1, seed: 1, arena: PALACE });
    for (let k = 0; k < 3600; k++) match = stepMatch(match, [], tuning);
    const c = match.duel.crowd!;
    for (let i = 0; i < c.x.length; i++) if (c.alive[i] && c.slot[i]! < 0) expect(onSurface(arena, c.surface[i]!, c.x[i]!, c.z[i]!), `Soldier ${i}`).toBe(true);
    expect(c.alive.some((a) => a)).toBe(true);
  }, 120_000);
});
