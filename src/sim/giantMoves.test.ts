/** What a giant does that nobody else does (docs/plans/delver-giants.md): its swings fell whoever Blocks them, its Kick is a Stomp, and it has a Boulder and a Hurl of its own. */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createInitialState, footfall, giantImpact, IDLE_INTENT, kickTimings, step, stompReaches, type FighterState, type Intent, type SimEvent, type SimState } from './index';

const tuning = loadTuningData();
const HAMMER = 'Sledge Hammer';
const t = { ...tuning, weapons: { ...tuning.weapons, [HAMMER]: { ...tuning.weapons[HAMMER]!, special: 'Hurl' } } };
const SIZES = [2, 3];

/** Fighter 0, `tall` times a man, facing Fighter 1 `dist` metres off. */
function facing(tall: number, dist: number, { weapon = 'Longsword', giant = HAMMER, more = {} as Partial<FighterState> } = {}): SimState {
  const s = createInitialState(t, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: dist }, facing: Math.PI }], [giant, weapon]);
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, size: { height: tall, thick: tall }, throwable: 'Boulder', daggers: tuning.throwables.Boulder!.count } : { ...f, ...more })) };
}
/** Play `ticks` Ticks of what the giant and its enemy ask for, and everything that happened. */
function play(s: SimState, ticks: number, giant: (k: number) => Partial<Intent>, enemy: (k: number) => Partial<Intent> = () => ({})) {
  const events: SimEvent[] = [];
  const states = [s];
  for (let k = 0; k < ticks; k++) {
    s = step(s, [{ ...IDLE_INTENT, ...giant(k) }, { ...IDLE_INTENT, ...enemy(k) }], t);
    states.push(s);
    events.push(...s.events);
  }
  const of = <K extends SimEvent['type']>(type: K) => events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
  return { s, states, of, moved: s.fighters[1]!.position.z - states[0]!.fighters[1]!.position.z, hp: s.fighters[1]!.hp };
}
/** A swing from the giant's left aimed down at a man's chest, and the Block against it. */
const swing = (tall: number, dist: number) => (k: number): Partial<Intent> => ({ attack: k < 2, direction: 'Left', pitch: -Math.atan2(1.5 * tall - 1.1, dist) });
const block = (k: number): Partial<Intent> => (k > 5 && k < 60 ? { block: true, direction: 'Right' } : {});
const kick = (k: number): Partial<Intent> => ({ kick: k === 0 });
const pressed = (k: number): Partial<Intent> => ({ special: k < 5 });

describe.each(SIZES)("a giant's swing (%d times a man)", (tall) => {
  const plain = play({ ...facing(tall, 2), fighters: facing(tall, 2).fighters.map(({ size: _, ...f }) => f) }, 300, (k) => ({ attack: k < 2, direction: 'Left' }));

  it('fells whom it hits and throws it metres away, much further than a man does', () => {
    const r = play(facing(tall, 2), 300, swing(tall, 2));
    expect(r.of('Hit')).toMatchObject([{ attacker: 0, defender: 1, heavy: true }]);
    expect(r.of('KnockdownPhase').some((e) => e.fighter === 1)).toBe(true);
    expect(r.moved).toBeCloseTo(tuning.giant.hitSlide * tall, 1);
    expect(r.moved).toBeGreaterThan(3 * Math.abs(plain.moved));
  });

  it.each(['Longsword', 'Dagger', 'Quarterstaff', 'Sledge Hammer', 'Sword and Shield'])('fells whoever Blocks it with the %s too, unhurt', (weapon) => {
    const r = play(facing(tall, 2, { weapon }), 300, swing(tall, 2), block);
    expect(r.of('Block')).toMatchObject([{ attacker: 0, defender: 1, broken: true }]);
    expect(r.of('KnockdownPhase').some((e) => e.fighter === 1)).toBe(true);
    expect(r.hp).toBe(tuning.fighter.maxHp);
    expect(r.moved).toBeCloseTo(tuning.giant.blockedSlide * tall, 1);
  });
});

describe.each(SIZES)("a giant's Stomp (%d times a man)", (tall) => {
  it('is what its Kick always is, slower than a Kick, and comes down where its foot falls', () => {
    const r = play(facing(tall, 1.5 * tall), 200, kick);
    expect(r.states[1]!.fighters[0]!.action).toMatchObject({ kind: 'Kick', giant: true });
    expect(giantImpact(t, HAMMER)).toBeGreaterThan(2 * kickTimings(t, HAMMER).windUpEnd);
    const landed = r.states.find((s) => s.events.some((e) => e.type === 'Shockwave'))!;
    const spot = footfall(landed.fighters[0]!, t);
    expect(r.of('Shockwave')).toMatchObject([{ fighter: 0, from: spot, radius: stompReaches({ size: { height: tall, thick: tall } }, t).shock }]);
  });

  it('crushes one standing under it, Block or not, and throws it away', () => {
    const r = play(facing(tall, 1.2 * tall), 200, kick, (k) => ({ block: k > 5, direction: 'Overhead' }) as Partial<Intent>);
    expect(r.of('ShockHit')).toMatchObject([{ attacker: 0, defender: 1, damage: tuning.giant.stomp.footDamage }]);
    expect(r.hp).toBe(tuning.fighter.maxHp - tuning.giant.stomp.footDamage);
    expect(r.moved).toBeCloseTo(tuning.giant.stomp.slide * tall, 1);
  });

  it('crushes one lying under it', () => {
    const s = facing(tall, tall, { more: { action: { kind: 'Knockdown', phase: 'Falling', ticks: 0, guard: null }, motion: { name: 'Knockdown', tick: 0 } } });
    const r = play(s, 120, kick);
    expect(r.of('ShockHit')).toMatchObject([{ attacker: 0, defender: 1, damage: tuning.giant.stomp.footDamage }]);
  });

  /** What befalls Fighter 2, `gap` metres clear (body and all) of what reaches `from` the foot, as the giant stamps on Fighter 1. */
  const beside = (from: 'foot' | 'shock', gap: number, enemy: (k: number) => Partial<Intent> = () => ({})) => {
    const z = tuning.giant.stomp.reach * tall;
    const x = stompReaches({ size: { height: tall, thick: tall } }, t)[from] + tuning.fighter.radius + gap;
    let s = createInitialState(t, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z }, facing: Math.PI }, { position: { x, z }, facing: Math.PI }], [HAMMER], [0, 1, 1]);
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, size: { height: tall, thick: tall } } : f)) };
    const hits: SimEvent[] = [];
    for (let k = 0; k < 120; k++) {
      s = step(s, [{ ...IDLE_INTENT, ...kick(k), face: 0 }, IDLE_INTENT, { ...IDLE_INTENT, ...enemy(k) }], t);
      hits.push(...s.events.filter((e) => e.type === 'ShockHit' && e.defender === 2));
    }
    return { hits, action: s.fighters[2]!.action.kind };
  };

  it('fells one beside the foot with its shock, for less, and nobody beyond that', () => {
    expect(beside('foot', 0.3)).toMatchObject({ hits: [{ damage: tuning.giant.stomp.shockDamage }], action: 'Knockdown' });
    expect(beside('shock', 0.3)).toMatchObject({ hits: [], action: 'Idle' });
  });

  it('passes under one that jumps in time', () => {
    const impact = giantImpact(t, HAMMER);
    for (const early of [22, 26, 30]) expect(beside('foot', 0.3, (k) => ({ jump: k === impact - early })).hits).toHaveLength(0);
  });
});

describe("a giant's Boulder", () => {
  const thrown = (tall: number, dist: number, more: Parameters<typeof facing>[2] = {}, enemy?: (k: number) => Partial<Intent>, high = 0.9) => {
    const flight = dist / tuning.throwables.Boulder!.speed;
    const pitch = -Math.atan2(1.76 * tall - high - 0.5 * tuning.throwables.Boulder!.gravity * flight * flight, dist);
    return play(facing(tall, dist, more), 300, (k) => ({ throw: k < 90, pitch }), enemy);
  };

  it.each(SIZES)('fells and throws whom it strikes, and breaks up there (%d times a man)', (tall) => {
    const r = thrown(tall, 6);
    expect(r.of('DaggerThrown')).toMatchObject([{ thrower: 0, kind: 'Boulder' }]);
    expect(r.of('Blast')).toHaveLength(1);
    expect(r.of('DaggerHit').length).toBeGreaterThan(0);
    expect(r.hp).toBeLessThan(tuning.fighter.maxHp);
    expect(r.of('KnockdownPhase').some((e) => e.fighter === 1)).toBe(true);
    expect(r.s.fighters[0]!.daggers).toBe(tuning.throwables.Boulder!.count - 1);
  });

  it('fells one it lands beside with the pieces, for less', () => {
    const r = thrown(2, 6, {}, (k) => ({ move: k > 60 && k < 100 ? { x: 1, z: 0 } : { x: 0, z: 0 } }), 0.1);
    expect(r.of('Blast')).toHaveLength(1);
    expect(r.hp).toBe(tuning.fighter.maxHp - tuning.throwables.Boulder!.blast!.damage);
    expect(r.of('KnockdownPhase').some((e) => e.fighter === 1)).toBe(true);
  });
});

describe("a giant's Hurl", () => {
  it.each(SIZES)('snatches a man up in its left hand, its Weapon still in the right, and hurls him (%d times a man)', (tall) => {
    const r = play(facing(tall, 2), 460, pressed, (k) => ({ block: k < 40, direction: 'Right' }) as Partial<Intent>);
    expect(r.of('Grab')).toMatchObject([{ fighter: 0, caught: 1, name: 'Hurl' }]);
    expect(r.states.every((s) => !s.fighters[0]!.sheathed)).toBe(true);
    // Carried well off the ground...
    expect(Math.max(...r.states.map((s) => s.fighters[1]!.y))).toBeGreaterThan(tall);
    expect(r.of('HoldEnd')).toMatchObject([{ released: 1, dropped: false }]);
    expect(r.of('Slam')).toHaveLength(1);
    expect(r.moved).toBeGreaterThan(4);
  });

  it('closes on air over one that ducks, or that it does not reach', () => {
    expect(play(facing(2, 2), 150, pressed, () => ({ crouch: true })).of('Grab')).toHaveLength(0);
    expect(play(facing(2, 3.5), 150, pressed).of('Grab')).toHaveLength(0);
  });
});
