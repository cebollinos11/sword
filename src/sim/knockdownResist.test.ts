/**
 * Buckler Rim's `knockdownTaken` Mod: the chance a blow that would knock its holder down does so. Resisted, the blow's damage is dealt, there is no
 * Knockdown and no push, and a `KnockdownResisted` event follows the blow's own.
 */
import { describe, expect, it } from 'vitest';
import { effectMultiplier, loadTuningData, type ArenaGeometry, type RelicEffect } from '../tuning';
import { attack, createInitialState, duelPlacements, foldMods, IDLE_INTENT, NO_MODS, runScript, setMods, step, type HitEvent, type Intent, type SimState } from './index';
import { scaleEffects } from './mods';
import { relicWords } from '../play/loot';

const base = loadTuningData();
const corner = (x: number, z: number) => ({ x, y: 0, z });
const flat: ArenaGeometry = { name: 'rim', walk: [{ id: 'floor', points: [corner(-60, -60), corner(-60, 60), corner(60, 60), corner(60, -60)] }], walls: [], spawns: [] };
const tuning = { ...base, arenas: { ...base.arenas, rim: flat } };
const { kick, fighter } = tuning;

const armed = (s: SimState, i: number, m: Partial<Record<RelicEffect, number>>): SimState => ({ ...s, fighters: s.fighters.map((f, k) => (k === i ? setMods(f, { ...NO_MODS, ...m }, fighter.maxHp) : f)) });
const tick = (s: SimState, per: Record<number, Partial<Intent>> = {}): SimState => step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...per[i] })), tuning);
const resisted = (s: SimState | { events: readonly { type: string }[] }) => s.events.some((e) => e.type === 'KnockdownResisted');

describe('the data', () => {
  const rim = tuning.relics.find((r) => r.name === 'Buckler Rim')!;
  const m = (g: number) => effectMultiplier(tuning.dungeon.loot.grade, g);

  it('Buckler Rim resists 50% at Grade 1, more at each Grade (geometric: 0.5^m), and never every Knockdown', () => {
    expect(rim.effects).toEqual({ knockdownTaken: 0.5 });
    expect(scaleEffects(rim.effects, m(1)).knockdownTaken).toBe(0.5);
    expect(scaleEffects(rim.effects, m(2)).knockdownTaken).toBeCloseTo(0.5 ** 1.5, 12);
    expect(scaleEffects(rim.effects, m(3)).knockdownTaken).toBe(0.25);
    expect(scaleEffects(rim.effects, m(50)).knockdownTaken).toBeGreaterThan(0);
  });

  it('two Rims stack: each must fail for the Knockdown to land', () => {
    expect(foldMods([rim, rim]).knockdownTaken).toBe(0.25);
  });

  it('reads as the chance to keep its feet', () => {
    expect(relicWords({ knockdownTaken: 0.5 })).toBe('50% chance to resist a knockdown');
    expect(relicWords({ knockdownTaken: 0.25 })).toBe('75% chance to resist a knockdown');
    expect(relicWords({ knockdownTaken: 0 })).toBe('never knocked down');
  });
});

describe('a Kick', () => {
  const GAP = 0.95;
  const facing = (seed = 1): SimState => createInitialState(tuning, seed, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: GAP }, facing: Math.PI }]);
  /** Press kick, the victim walking away (a Knockdown), until the Kick lands. */
  function kicked(s: SimState): SimState {
    const away = { 1: { move: { x: 0, z: -1 } } };
    s = tick(s, { 0: { kick: true }, ...away });
    for (let n = 0; n < 200 && !s.events.some((e) => e.type === 'KickLanded'); n++) s = tick(s, away);
    if (!s.events.some((e) => e.type === 'KickLanded')) throw new Error('The Kick never landed');
    return s;
  }
  const landed = (s: SimState) => s.events.find((e) => e.type === 'KickLanded') as { outcome: string; damage: number };

  it('without a Rim it knocks down, as ever', () => {
    const s = kicked(facing());
    expect(landed(s).outcome).toBe('Knockdown');
    expect(s.fighters[1]!.action.kind).toBe('Knockdown');
    expect(resisted(s)).toBe(false);
  });

  it('a sure Rim (0) keeps its feet: the Knockdown\'s damage, no push, no Knockdown', () => {
    const s = kicked(armed(facing(), 1, { knockdownTaken: 0 }));
    expect(landed(s)).toMatchObject({ outcome: 'Resisted', damage: kick.knockdownDamage });
    expect(resisted(s)).toBe(true);
    expect(s.fighters[1]!.action.kind).not.toBe('Knockdown');
    expect(s.fighters[1]!.slide).toBeUndefined();
    expect(s.fighters[1]!.hp).toBe(fighter.maxHp - kick.knockdownDamage);
  });

  it('the kicker\'s own Rim does nothing for the one it kicks', () => {
    expect(landed(kicked(armed(facing(), 0, { knockdownTaken: 0 }))).outcome).toBe('Knockdown');
  });

  it('at 0.5 it keeps its feet about half the time, the same every time for the same seed', () => {
    let kept = 0;
    const N = 120;
    for (let seed = 1; seed <= N; seed++) {
      const s = kicked(armed(facing(seed), 1, { knockdownTaken: 0.5 }));
      if (landed(s).outcome === 'Resisted') kept++;
      // Determinism: the same state rolls the same.
      expect(landed(kicked(armed(facing(seed), 1, { knockdownTaken: 0.5 }))).outcome).toBe(landed(s).outcome);
    }
    expect(kept / N).toBeGreaterThan(0.3);
    expect(kept / N).toBeLessThan(0.7);
  });
});

describe('a Heavy Blow', () => {
  const run = (b: Partial<Record<RelicEffect, number>>) => runScript(tuning, armed(createInitialState(tuning, 1, duelPlacements(1.4), ['Sledge Hammer', 'Arming Sword']), 1, b), [attack('Overhead'), []]);
  const hit = (r: { events: readonly unknown[] }): HitEvent => r.events.find((e): e is HitEvent => (e as HitEvent).type === 'Hit')!;

  it('a sure Rim turns its Knockdown into a Stagger, the damage dealt in full', () => {
    const plain = run({});
    const steady = run({ knockdownTaken: 0 });
    expect(hit(plain).heavy).toBe(true);
    expect(resisted(plain)).toBe(false);
    expect(hit(steady)).toMatchObject({ heavy: true, damage: hit(plain).damage });
    expect(resisted(steady)).toBe(true);
    const at = steady.events.findIndex((e) => e.type === 'KnockdownResisted');
    expect(steady.events.slice(at).some((e) => e.type === 'Stagger' && e.fighter === 1)).toBe(true);
    expect(steady.events.some((e) => e.type === 'KnockdownPhase' && e.fighter === 1)).toBe(false);
  });
});
