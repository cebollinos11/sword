import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { poolControllers } from '../controllers';
import { createMatch, IDLE_INTENT, modsOf, stepMatch, TICK_RATE, weaponless, wieldedWeapon, type FighterState, type Intent, type InventoryPlace, type MatchState } from '.';

// The Players' inventories outside a Run (ADR 0042): plain gear, moved by the very rules a Run has.
const tuning = loadTuningData();
const idle: Intent = IDLE_INTENT;
const run = (m: MatchState, ticks: number, intents: readonly Intent[] = []): MatchState => {
  for (let k = 0; k < ticks; k++) m = stepMatch(m, k === 0 ? intents : [], tuning);
  return m;
};
const move = (place: InventoryPlace): Intent => ({ ...idle, place });
const PUT_AWAY = move({ from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 0 } });
const TAKE_OUT = move({ from: { kind: 'bag', slot: 0 }, to: { kind: 'weapon', slot: 0 } });
const duel = (weapon = 'Longsword', throwable: string | null = 'Throwing Spear') => createMatch(tuning, { bestOf: 3, weapons: [weapon, 'Halberd'], throwables: [throwable, null], metered: [0] });

describe("A Player's inventory in Duels", () => {
  it('holds the Weapon and Throwable it came with, and only a Player has one', () => {
    const [me, ai] = duel().duel.fighters;
    expect(me!.inventory).toMatchObject({ weapons: [{ name: 'Longsword', grade: 1 }], throwable: { name: 'Throwing Spear' }, relics: [], belt: [], bag: [], plain: true });
    expect(ai!.inventory).toBeUndefined();
    expect(duel('Longsword', null).duel.fighters[0]!.inventory!.throwable).toEqual({ name: 'Throwing Knives', grade: 1 });
  });

  it.each(Object.keys(tuning.weapons))('changes nothing about how a Fighter with the %s fights: no Mods, the same Throwables and HP', (weapon) => {
    const before = duel(weapon).duel.fighters[0]!;
    const after = run(run(duel(weapon), 30, [PUT_AWAY]), 30, [TAKE_OUT]).duel.fighters[0]!;
    expect(before.mods).toBeUndefined();
    expect(after.mods).toBeUndefined();
    expect([after.hp, after.maxHp, after.daggers, after.weapon, wieldedWeapon(after.inventory!)]).toEqual([before.hp, before.maxHp, before.daggers, weapon, weapon]);
  });

  it('plays out exactly as it would without one, while nobody touches it', () => {
    const strip = (m: MatchState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map(({ inventory: _inventory, ...f }) => f as FighterState) } });
    let held = duel();
    let bare = strip(held);
    for (let k = 0; k < 6 * TICK_RATE; k++) {
      // Fighter 0 walks at the other and swings and throws; the other stands.
      const [me, foe] = held.duel.fighters;
      const [dx, dz] = [foe!.position.x - me!.position.x, foe!.position.z - me!.position.z];
      const d = Math.hypot(dx, dz);
      const mine: Intent = { ...idle, move: d > 1.6 ? { x: dx / d, z: dz / d } : { x: 0, z: 0 }, face: Math.atan2(dx, dz), attack: k % 40 < 20, direction: k % 80 < 40 ? 'Left' : 'Right', throw: k === 5 };
      held = stepMatch(held, [mine, idle], tuning);
      bare = stepMatch(bare, [mine, idle], tuning);
    }
    expect(held.duel.fighters.some((f) => f.hp < f.maxHp)).toBe(true);
    expect(strip(held)).toEqual(bare);
  });

  it('may be emptied to fight with fists, and the Weapon taken out again', () => {
    const fists = run(duel(), 5, [PUT_AWAY]);
    expect(weaponless(fists.duel.fighters[0]!)).toBe(true);
    expect(fists.duel.fighters[0]!.sheathed).toBe(true);
    expect(modsOf(fists.duel.fighters[0]!)).toEqual(modsOf(duel().duel.fighters[1]!));
    const punch = run(fists, 1, [{ ...idle, attack: true, direction: 'Right' }]);
    expect(punch.duel.fighters[0]!.action.kind).toBe('Punch');
    expect(weaponless(run(fists, 5, [TAKE_OUT]).duel.fighters[0]!)).toBe(false);
  });

  it('is refused mid-Action, and loses nothing to a drop or a destroy', () => {
    const swinging = run(duel(), 2, [{ ...idle, attack: true, direction: 'Right' }]);
    expect(swinging.duel.fighters[0]!.action.kind).toBe('Attack');
    expect(run(swinging, 1, [PUT_AWAY]).duel.fighters[0]!.inventory).toEqual(swinging.duel.fighters[0]!.inventory);
    for (const to of ['drop', 'destroy'] as const) {
      const m = duel();
      expect(run(m, 1, [move({ from: { kind: 'weapon', slot: 0 }, to })]).duel.fighters[0]!.inventory).toEqual(m.duel.fighters[0]!.inventory);
    }
  });

  it('starts afresh with the next Duel', () => {
    const m = run(duel(), 5, [PUT_AWAY]);
    const dying = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 1 ? { ...f, hp: 0 } : f)) } };
    const next = run(dying, m.config.interDuelTicks + 5);
    expect(next.duelNumber).toBe(2);
    expect(next.duel.fighters[0]!.inventory).toEqual(duel().duel.fighters[0]!.inventory);
  });
});

describe("A Player's inventory in a Battle", () => {
  const small: TuningData = { ...tuning, battle: { ...tuning.battle, armySize: 40, takeover: { ...tuning.battle.takeover, seconds: 0.5, pickSeconds: 0.2 } } };
  const start = createMatch(small, { format: 'Battle', bestOf: 1, seed: 1, teams: [0], weapons: ['Longsword'], metered: [0] });
  const step = (m: MatchState, ticks: number, first: Intent = idle): MatchState => {
    const ais = poolControllers(small, [{ intent: () => idle }]);
    for (let k = 0; k < ticks; k++) m = stepMatch(m, ais.map((c, i) => (i === 0 ? (k === 0 ? first : idle) : c.intent(m.duel, i))), small);
    return m;
  };
  const killed = (m: MatchState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: 0 } : f)) } });

  it("is its own until it falls, then the Soldier's it takes over; the body left behind holds none", () => {
    expect(start.duel.fighters[0]!.inventory).toMatchObject({ weapons: [{ name: 'Longsword' }], plain: true });
    const fists = step(start, 3, PUT_AWAY);
    expect(weaponless(fists.duel.fighters[0]!)).toBe(true);
    const back = step(killed(fists), TICK_RATE);
    const record = back.duel.crowd!.players[0]!;
    expect(record.taken).toBe(1);
    const me = back.duel.fighters[0]!;
    expect(me.death).toBeUndefined();
    expect(me.inventory).toMatchObject({ weapons: [{ name: me.weapon }], bag: [], plain: true });
    // The body put its Longsword away before it fell: it lies there without one still.
    const corpse = back.duel.fighters[record.corpse]!;
    expect(corpse.inventory).toBeUndefined();
    expect(weaponless(corpse)).toBe(true);
    expect(back.duel.fighters.filter((f) => f.inventory).length).toBe(1);
  });
});

