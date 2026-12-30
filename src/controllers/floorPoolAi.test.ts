import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData, type TuningData } from '../tuning';
import { isPoolAiMemory } from '../net/messages';
import { arenaOf } from '../sim/arena';
import { groundOf, soldierHeight } from '../sim/battlefield';
import { stepBubbles, unboundSlot } from '../sim/bubble';
import { arenaTuning, deployWarbands, floorArenaName, floorOf } from '../sim/delver';
import { battleMapOf } from '../sim/destinations';
import type { CrowdState } from '../sim/crowd';
import type { SimState } from '../sim/state';
import { standingFighter } from '../sim/step';
import { BOSS, ELITE } from '../sim/warband';
import { IDLE_INTENT } from '../sim';
import { createAiController } from './ai';
import { runControllers, type Controller } from './index';
import { createPoolAi } from './poolAi';
import { immortal } from './testFixtures';
import { flatFloors } from '../sim/delver/flat.testdata';

const plain = flatFloors(loadTuningData());
const tuning = plain;
const TIMEOUT = 120_000;

/** Floor `floor` of Run `seed`, its Crowd deployed, and a Duel in which Warband rank `rank`'s first Soldier is promoted beside the Player. */
function promotedFirstOf(rank: number, seed: number, floor: number, tuning: TuningData = plain) {
  const name = floorArenaName(seed, floor);
  const built = floorOf(tuning, name)!;
  const t = arenaTuning(tuning, name);
  const map = battleMapOf(t.battle, name);
  const crowd = deployWarbands(t, built.plan, built.field, seed, floor, 1);
  const q = crowd.warbands!.rank.indexOf(rank);
  const first = crowd.squad.indexOf(q);
  const at = { x: crowd.x[first]! + 3, z: crowd.z[first]! };
  const fallen: CrowdState = { ...crowd, alive: crowd.alive.map((a, i) => (i === first ? a : 0)) };
  const y = soldierHeight(map.field, groundOf(t.battle, map.field, at.x, at.z, 0), at.x, at.z);
  const player = standingFighter(t, arenaOf(t, name), { position: at, y, facing: 0 }, defaultWeaponName(t), 0);
  const duel: SimState = {
    tick: 0,
    arena: name,
    rng: crowd.rng,
    fighters: [player, ...Array.from({ length: t.battle.bubble.poolSize - 1 }, () => unboundSlot(t, name))],
    daggers: [],
    duel: { status: 'Fighting' },
    crowd: fallen,
    events: [],
  };
  const state = stepBubbles(duel, 1, 1, t);
  const k = state.fighters.findIndex((f) => f.soldier?.index === first);
  return { t, state, k, first };
}

describe("the Pool AI on a Floor", { timeout: TIMEOUT }, () => {
  it("plays a promoted Boss in its Troop's Style, and an elite in its Variant's", () => {
    const boss = promotedFirstOf(BOSS, 1, 3);
    const elite = promotedFirstOf(ELITE, 1, 1);
    expect(boss.k).toBeGreaterThan(0);
    expect(elite.k).toBeGreaterThan(0);
    const bossTroop = boss.t.battle.troops[boss.state.crowd!.troop[boss.first]!]!;
    expect(bossTroop.style).toBe('Aggressive');

    const bossAi = createPoolAi(tuning);
    bossAi.intent(boss.state, boss.k);
    const bossMemory = bossAi.save!() as { difficulty: string; style: string };
    expect(bossMemory.style).toBe(bossTroop.style);
    expect(bossMemory.difficulty).toBe(bossTroop.difficulty);

    const eliteAi = createPoolAi(tuning);
    eliteAi.intent(elite.state, elite.k);
    const eliteMemory = eliteAi.save!() as { style: string };
    const eliteTroop = elite.t.battle.troops[elite.state.crowd!.troop[elite.first]!]!;
    expect(eliteTroop.style).toBeDefined();
    expect(eliteMemory.style).toBe(eliteTroop.style);
  });

  it('saves and loads its memory with the Style, so a loaded Pool AI plays the same Intents', () => {
    const boss = promotedFirstOf(BOSS, 1, 3);
    const a = createPoolAi(tuning);
    for (let i = 0; i < 5; i++) a.intent(boss.state, boss.k);
    const saved = JSON.parse(JSON.stringify(a.save!()));
    expect(saved.style).toBe('Aggressive');
    const b = createPoolAi(tuning);
    b.load!(saved);
    expect(b.save!()).toEqual(a.save!());
    expect(b.intent(boss.state, boss.k)).toEqual(a.intent(boss.state, boss.k));
  });

  it("plays a promoted Soldier with its Troop's Quirks: in its memory (keyed with them, and valid on the wire) and in its Fighter's Mods", () => {
    const heavy = { damage: 1.5 };
    const quirky: TuningData = {
      ...plain,
      ai: { ...plain.ai, quirks: { ...plain.ai.quirks, Heavy: { body: heavy } } },
      delver: { ...plain.delver, troops: plain.delver.troops.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, quirks: ['Dumb', 'Heavy'] })) })) },
    };
    const boss = promotedFirstOf(BOSS, 1, 3, quirky);
    const ai = createPoolAi(quirky);
    for (let i = 0; i < 5; i++) ai.intent(boss.state, boss.k);
    const saved = JSON.parse(JSON.stringify(ai.save!()));
    expect(saved.quirks).toEqual(['Dumb', 'Heavy']);
    expect(isPoolAiMemory(saved)).toBe(true);
    const b = createPoolAi(quirky);
    b.load!(saved);
    expect(b.intent(boss.state, boss.k)).toEqual(ai.intent(boss.state, boss.k));
    // The body part is on the promoted Fighter, after its Relics.
    const without = promotedFirstOf(BOSS, 1, 3);
    expect(boss.state.fighters[boss.k]!.mods!.damage).toBeCloseTo((without.state.fighters[without.k]!.mods?.damage ?? 1) * 1.5, 12);
    // Without Quirks the memory has no key, so it is as before (the bundled Boss is a Juggernaut: strip it).
    const bare: TuningData = { ...plain, delver: { ...plain.delver, troops: plain.delver.troops.map((p) => ({ ...p, variants: p.variants.map(({ quirks: _q, ...v }) => v) })) } };
    const unquirked = promotedFirstOf(BOSS, 1, 3, bare);
    const old = createPoolAi(bare);
    old.intent(unquirked.state, unquirked.k);
    expect(old.save!()).not.toHaveProperty('quirks');
  });

  it('drops its binding and memory when its slot is unbound', () => {
    const boss = promotedFirstOf(BOSS, 1, 3);
    const ai = createPoolAi(tuning);
    ai.intent(boss.state, boss.k);
    // An unbound slot asks for nothing and drops the binding.
    const unbound = { ...boss.state, fighters: boss.state.fighters.map((f, k) => (k === boss.k ? unboundSlot(boss.t, boss.state.arena) : f)) };
    ai.intent(unbound, boss.k);
    expect(ai.save!()).toBeNull();
  });

  describe('Waiting (no Attack Slot)', () => {
    const tough = immortal(plain);
    /** The guard's first Soldier Waiting beside the Player, `player` driving it, for 20 s (no Bubbles step, so it keeps waiting). */
    const waiting = (player: Controller, role: 'Waiting' | 'Attack' = 'Waiting') => {
      const { t, state, k } = promotedFirstOf(ELITE, 1, 1, tough);
      const fighters = state.fighters.map((f, i) => (i === k ? { ...f, hp: 1e9, maxHp: 1e9, soldier: { ...f.soldier!, role } } : f));
      const ais = fighters.map((_, i) => (i === 0 ? player : createPoolAi(tough)));
      return { run: runControllers(t, { ...state, fighters }, ais, 1200), k, t };
    };
    const still: Controller = { intent: () => IDLE_INTENT };

    it('starts no Attack or throw at a Player that lets it be, and keeps to the ring facing it', () => {
      const { run, k, t } = waiting(still);
      expect(run.states.every((s) => ['Idle', 'Block'].includes(s.fighters[k]!.action.kind))).toBe(true);
      const [p, f] = [run.final.fighters[0]!, run.final.fighters[k]!];
      const [dx, dz] = [p.position.x - f.position.x, p.position.z - f.position.z];
      expect(Math.abs(Math.hypot(dx, dz) - t.battle.ring.radius)).toBeLessThan(0.5);
      expect(Math.cos(Math.atan2(dx, dz) - f.facing)).toBeGreaterThan(0.95);
      // Holding an Attack Slot it does attack.
      const fights = waiting(still, 'Attack');
      expect(fights.run.states.some((s) => s.fighters[fights.k]!.action.kind === 'Attack')).toBe(true);
    });

    it('defends itself against a Player that comes for it', () => {
      const { run, k } = waiting(createAiController(tough, 'Skilled'));
      expect(run.events.filter((e) => e.type === 'Block' && e.defender === k).length).toBeGreaterThan(0);
    });
  });
});
