import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTuningData } from '../tuning';
import { attack, hold, runDuel, createInitialState, duelPlacements, type SimState } from '../sim';
import { bloodlessHits, DISARM_SPARK, dustPuffs, FUMA_BOUNCE_SPARK, impactBursts, ImpactEffects } from './impacts';
import * as THREE from 'three';
import { isBloodless } from './bodyModel';

const tuning = loadTuningData();

describe('impactBursts', () => {
  it('a Hit bursts where the blade connected', () => {
    const run = runDuel(tuning, { distance: 1.2, a: attack('Overhead'), b: [] });
    const hit = run.states.flatMap((s) => s.events).find((e) => e.type === 'Hit')!;
    const bursts = run.states.flatMap((s) => impactBursts(s, tuning));
    expect(bursts).toEqual([{ kind: 'Hit', point: hit.point, strength: expect.any(Number) }]);
    expect(bursts[0]!.strength).toBeGreaterThan(0);
    expect(bursts[0]!.strength).toBeLessThanOrEqual(1);
  });

  it('a Block bursts where the blades meet, up by the blades rather than at the body', () => {
    const run = runDuel(tuning, { distance: 1.3, a: attack('Overhead'), b: hold(120, { block: true, direction: 'Overhead' }) });
    const bursts = run.states.flatMap((s) => impactBursts(s, tuning));
    expect(bursts.map((b) => b.kind)).toEqual(['Block']);
    expect(bursts[0]!.point.y).toBeGreaterThan(1);
  });

  it('armour soaking a Hit sparks and rings around its body on top of its burst, and shatters at full strength as it breaks (Poise)', () => {
    const point = { x: 0.3, y: 1.2, z: 0 };
    const fighters = createInitialState(tuning, 1, duelPlacements(1.3)).fighters;
    const at = (broken: boolean) => impactBursts({ fighters, events: [{ type: 'Poise', fighter: 1, point, left: broken ? 0 : 2, max: 3, broken }] }, tuning);
    const f = fighters[1]!;
    expect(at(false)).toEqual([{ kind: 'Soak', point, strength: 0.6, ring: { x: f.position.x, y: 1.2, z: f.position.z } }]);
    expect(at(true)).toEqual([{ kind: 'Break', point, strength: 1 }]);
  });

  it('a Heavy Blow bursts bigger than a plain Hit', () => {
    const run = runDuel(tuning, { distance: 1.4, weapons: ['Sledge Hammer', 'Arming Sword'], a: attack('Overhead'), b: [] });
    expect(run.states.flatMap((s) => impactBursts(s, tuning)).map((b) => b.kind)).toEqual(['Heavy']);
  });
});

describe('impactBursts for a Kick', () => {
  const point = { x: 0, y: 0.9, z: 0.4 };
  const fighters = createInitialState(tuning, 1, duelPlacements(1.2)).fighters;
  const kick = (outcome: 'Knockdown' | 'Resisted' | 'Shove') => ({ fighters, events: [{ type: 'KickLanded', attacker: 0, defender: 1, outcome, zone: 'torso', point, damage: 1 } as const] });

  it('bursts on the front of the victim, at least as high as the leg met it, driven away from the kicker, a Knockdown hardest and a Shove lightest', () => {
    const [down, resisted, shove] = (['Knockdown', 'Resisted', 'Shove'] as const).map((o) => impactBursts(kick(o), tuning));
    expect(down).toEqual([{ kind: 'Kick', point: expect.any(Object), strength: 1, push: { x: 0, z: 1 } }]);
    expect(down![0]!.point.y).toBeGreaterThanOrEqual(point.y);
    expect(fighters[1]!.position.z - down![0]!.point.z).toBeCloseTo(0.22, 9);
    expect(resisted![0]!.strength).toBeLessThan(1);
    expect(shove![0]!.strength).toBeLessThan(resisted![0]!.strength);
  });

  it("a Knockdown drags its dust along the push; a Shove's stays put", () => {
    const [down] = dustPuffs(1, kick('Knockdown'));
    const [shove] = dustPuffs(1, kick('Shove'));
    expect(down!.kick!.z).toBeGreaterThan(0);
    expect(shove!.kick).toBeUndefined();
    expect(down!.strength).toBeGreaterThan(shove!.strength);
  });
});

describe('impactBursts for a Chamber', () => {
  const point = { x: 0.1, y: 1.4, z: 0.6 };
  const fighters = createInitialState(tuning, 1, duelPlacements(1.3)).fighters;

  it('a Chamber bursts at full strength where the blades met', () => {
    const bursts = impactBursts({ fighters, events: [{ type: 'Chamber', chamberer: 1, attacker: 0, direction: 'Overhead', point }] }, tuning);
    expect(bursts).toEqual([{ kind: 'Chamber', point, strength: 1 }]);
  });
});

describe('impactBursts for daggers', () => {
  const point = { x: 0.2, y: 1.1, z: 3 };
  const fighters = createInitialState(tuning, 1, duelPlacements(3)).fighters;

  it('a dagger Hit bursts like a Hit at the contact point, and a Blocked dagger bursts like a lighter Block', () => {
    const hit = impactBursts({ fighters, events: [{ type: 'DaggerHit', thrower: 0, defender: 1, zone: 'torso', point, damage: 5 }] }, tuning);
    const block = impactBursts({ fighters, events: [{ type: 'DaggerBlocked', thrower: 0, defender: 1, point }] }, tuning);
    expect(hit).toEqual([{ kind: 'Hit', point, strength: expect.any(Number) }]);
    expect(block).toEqual([{ kind: 'Block', point, strength: expect.any(Number) }]);
    for (const b of [...hit, ...block]) {
      expect(b.strength).toBeGreaterThan(0);
      expect(b.strength).toBeLessThanOrEqual(1);
    }
    expect(block[0]!.strength).toBeLessThan(1);
  });

  it('a dagger stuck in a wall makes no burst', () => {
    expect(impactBursts({ fighters, events: [{ type: 'DaggerStuck', point, direction: { x: 0, y: 0, z: 1 } }] }, tuning)).toEqual([]);
  });

  it('a Fuma sparks off a Wall it bounces off, and at full strength where it lodges; a Spear stuck in one does not', () => {
    const direction = { x: 0, y: 0, z: 1 };
    const kind = 'Fuma Shuriken';
    expect(impactBursts({ fighters, events: [{ type: 'DaggerBounced', kind, point, direction }] }, tuning)).toEqual([{ kind: 'Spark', point, strength: FUMA_BOUNCE_SPARK }]);
    expect(impactBursts({ fighters, events: [{ type: 'DaggerStuck', kind, point, direction }] }, tuning)).toEqual([{ kind: 'Spark', point, strength: 1 }]);
    expect(FUMA_BOUNCE_SPARK).toBeLessThan(1);
    expect(impactBursts({ fighters, events: [{ type: 'DaggerStuck', kind: 'Throwing Spear', point, direction }] }, tuning)).toEqual([]);
  });
});

describe('dustPuffs', () => {
  const fighters = createInitialState(tuning, 1, duelPlacements(3)).fighters;
  const feet = { x: fighters[0]!.position.x, y: fighters[0]!.y, z: fighters[0]!.position.z };

  it('a Jump and a Landing kick up dust at the Fighter\'s feet, a bigger drop a bigger puff', () => {
    const jump = dustPuffs(1, { fighters, events: [{ type: 'Jump', fighter: 0 }] });
    const small = dustPuffs(1, { fighters, events: [{ type: 'Land', fighter: 0, height: 0.2, damage: 0 }] });
    const big = dustPuffs(1, { fighters, events: [{ type: 'Land', fighter: 0, height: 3, damage: 0 }] });
    expect(jump).toEqual([{ kind: 'Jump', point: feet, strength: expect.any(Number) }]);
    expect(big[0]!.strength).toBeGreaterThan(small[0]!.strength);
    expect(big[0]!.strength).toBeLessThanOrEqual(1);
  });

  it('a Jump puffs from the floor it left, and a running Jump kicks its dust back the other way', () => {
    const leaping = fighters.map((f, i) => (i === 0 ? { ...f, y: f.y + 0.05, air: { vx: 4, vz: 0, vy: 5, peakY: f.y, ticks: 0, jumped: true, launchY: f.y } } : f));
    const [puff] = dustPuffs(1, { fighters: leaping, events: [{ type: 'Jump', fighter: 0 }] });
    expect(puff!.point.y).toBe(feet.y);
    expect(puff!.kick!.x).toBeLessThan(0);
    expect(puff!.kick!.z).toBeCloseTo(0);
    const standing = fighters.map((f, i) => (i === 0 ? { ...f, air: { vx: 0, vz: 0, vy: 5, peakY: f.y, ticks: 0, jumped: true, launchY: f.y } } : f));
    expect(dustPuffs(1, { fighters: standing, events: [{ type: 'Jump', fighter: 0 }] })[0]!.kick).toBeUndefined();
  });

  it('a Fighter hitting the floor and a Kick landing puff at the victim, not the attacker', () => {
    const down = dustPuffs(1, { fighters, events: [{ type: 'KnockdownPhase', fighter: 1, phase: 'Down' }] });
    expect(down).toEqual([{ kind: 'Down', point: { x: fighters[1]!.position.x, y: fighters[1]!.y, z: fighters[1]!.position.z }, strength: 1 }]);
    const kick = dustPuffs(1, { fighters, events: [{ type: 'KickLanded', attacker: 0, defender: 1, outcome: 'Shove', zone: 'torso', point: feet, damage: 0 }] });
    expect(kick.map((p) => p.kind)).toEqual(['Shove']);
    expect(kick[0]!.point.z).toBe(fighters[1]!.position.z);
  });

  it('a Fighter being pushed along the floor scuffs it every few Ticks', () => {
    const sliding = fighters.map((f, i) => (i === 1 ? { ...f, slide: { vx: 0, vz: 3, ticks: 10 } } : f));
    expect(dustPuffs(3, { fighters: sliding, events: [] }).map((p) => p.kind)).toEqual(['Scuff']);
    expect(dustPuffs(4, { fighters: sliding, events: [] })).toEqual([]);
  });
});

describe('impactBursts for a Disarm', () => {
  it('a Weapon struck from the hand sparks where it left it; taking it up again does not', () => {
    const point = { x: 0, y: 1.1, z: 0.4 };
    const { fighters } = createInitialState(tuning, 1, duelPlacements(1.2));
    const events = [{ type: 'Disarmed', fighter: 0, by: 1, point, at: { x: 0, y: 0, z: 3 } }, { type: 'WeaponRecovered', fighter: 0, returned: false }] as const;
    expect(impactBursts({ fighters, events }, tuning)).toEqual([{ kind: 'Spark', point, strength: DISARM_SPARK }]);
  });
});

describe('a Bind', () => {
  it('sheds sparks where the blades cross until the Weapon is torn away, then bursts', () => {
    const { fighters } = createInitialState(tuning, 1, duelPlacements(1.5));
    const at = (tick: number, torn = false) =>
      impactBursts({ events: [], fighters: [{ ...fighters[0]!, action: { kind: 'Bind', role: 'Wrench', with: 1, direction: 'Left', ...(torn && { torn: true as const }) }, motion: { name: 'BindWrench', tick } }, fighters[1]!] }, tuning).map((b) => b.kind);
    expect(at(10)).toEqual(['Grind']);
    expect(at(11)).toEqual([]);
    expect(at(30, true)).toEqual([]);
    const point = { x: 0, y: 1, z: 0 };
    expect(impactBursts({ fighters, events: [{ type: 'Disarmed', fighter: 1, by: 0, point, at: point, wrenched: true }] }, tuning).map((b) => b.kind)).toEqual(['Spark', 'Chamber']);
  });
});

describe('Bodies that never bleed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const run = runDuel(tuning, { distance: 1.2, a: attack('Overhead'), b: [] });

  it('are the wraith, the skeleton, and the ones of tin, of snow and of nothing at all', () => {
    for (const b of ['wraith', 'bones', 'tinman', 'snowman', 'invisible']) expect(isBloodless(b), b).toBe(true);
    for (const b of ['female', 'croc', undefined]) expect(isBloodless(b), b).toBe(false);
  });

  it('burst in chips, and leave no blood on themselves or the Weapon', () => {
    // The blood's sprites are painted on canvases, which Node has none of.
    const g: unknown = new Proxy(() => g, { get: () => g, set: () => true });
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    for (const dry of [false, true]) {
      const impacts = new ImpactEffects(new THREE.Scene(), tuning);
      impacts.bloodless = (i) => dry && i === 1;
      run.states.forEach((s, t) => impacts.onTick(t, s));
      expect(impacts.bodies.marksOf(1)).toHaveLength(dry ? 0 : 1);
      expect(impacts.blades.marksOf(0)).toHaveLength(dry ? 0 : 1);
    }
    const bursts = run.states.flatMap((s) => impactBursts(s, tuning, bloodlessHits(s, tuning, (i) => i === 1)));
    expect(bursts).toMatchObject([{ kind: 'Hit', bloodless: true }]);
  });

  it('include a Soldier of the Crowd by its Troop', () => {
    const troop = tuning.battle.troops.findIndex((t) => t.teamBodies?.[0]?.includes('wraith'));
    const crowd = { troop: [troop, troop], look: [0, 0], team: [0, 1] } as unknown as NonNullable<SimState['crowd']>;
    const hit = (soldier: number) => ({ type: 'SoldierHit', thrower: 0, soldier, zone: 'head', point: { x: 0, y: 1, z: 0 }, damage: 9, travel: { x: 1, y: 0, z: 0 }, ground: 0, killed: true }) as const;
    const dry = bloodlessHits({ crowd }, tuning, () => false);
    expect([dry(hit(0)), dry(hit(1))]).toEqual([true, false]);
  });
});
