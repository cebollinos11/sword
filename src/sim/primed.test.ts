import { describe, expect, it } from 'vitest';
import { rageGauge } from '../play/rageBar';
import { loadTuningData } from '../tuning';
import { attack, createMatch, disarmFighter, arenaOf, hashValue, IDLE_INTENT, mirrorDirection, runDuel, stepMatch, wait, type Direction, type FighterState, type Intent, type MatchState, type SimEvent } from './index';
import { parries } from './actions';
import { stepSwitches } from './effect';
import { bindBlocked } from './primed';

const tuning = loadTuningData();
const PRIMED = { name: 'Primed Blade' };
const COST = tuning.specials.specials['Primed Blade']!.cost;
const G: Intent = { ...IDLE_INTENT, special: true };

const start = (rage = COST, weapon = 'Arming Sword', distance = 9): MatchState => set(createMatch(tuning, { bestOf: 3, arena: 'circle', distance, weapons: [weapon, 'Longsword'], metered: [0] }), 0, { rage: { points: rage } });
const set = (m: MatchState, i: number, more: Partial<FighterState>): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, ...more } : f)) } });
const me = (m: MatchState): FighterState => m.duel.fighters[0]!;
function run(m: MatchState, ticks: number, mine: Intent, theirs: Intent = IDLE_INTENT, seen: SimEvent[] = []): MatchState {
  for (let t = 0; t < ticks; t++) {
    m = stepMatch(m, [mine, theirs], tuning);
    seen.push(...m.duel.events);
  }
  return m;
}
const press = (m: MatchState, seen?: SimEvent[]) => run(run(m, 5, G, IDLE_INTENT, seen), 1, IDLE_INTENT, IDLE_INTENT, seen);

/** Fighter 1 swings a Left at Fighter 0, which holds the Block that meets it (or `guard`). */
function met(m: MatchState, guard = mirrorDirection('Left')): { m: MatchState; seen: SimEvent[] } {
  const seen: SimEvent[] = [];
  const mine: Intent = { ...IDLE_INTENT, block: true, direction: guard };
  m = run(m, 10, mine, IDLE_INTENT, seen);
  m = run(m, 40, mine, { ...IDLE_INTENT, attack: true, direction: 'Left' }, seen);
  return { m: run(m, 80, mine, IDLE_INTENT, seen), seen };
}

describe('Primed Blade', () => {
  it('is switched on and off by a press, once however long it is held, for no Rage', () => {
    const seen: SimEvent[] = [];
    let m = press(start(), seen);
    expect(me(m).special).toEqual(PRIMED);
    expect(me(m).rage!.points).toBe(COST);
    expect(me(m).action.kind).toBe('Idle');
    m = press(m, seen);
    expect(me(m).special).toBeUndefined();
    expect(me(m).specialHeld).toBeUndefined();
    expect(seen.flatMap((e) => (e.type === 'Primed' ? [e.on] : []))).toEqual([true, false]);
  });

  it('needs its cost in hand to come on, and is no Special of another Weapon', () => {
    const seen: SimEvent[] = [];
    expect(me(press(start(COST - 1), seen)).special).toBeUndefined();
    expect(seen.filter((e) => e.type === 'RageDenied')).toHaveLength(1);
    expect(me(press(start(COST, 'Quarterstaff'))).special).toBeUndefined();
  });

  it('Disarms the first blade it Blocks, spends the Rage then, and goes off', () => {
    const { m, seen } = met(press(start(COST, 'Arming Sword', 1.6)));
    const disarmed = seen.filter((e) => e.type === 'Disarmed');
    expect(disarmed).toHaveLength(1);
    expect(disarmed[0]).toMatchObject({ fighter: 1, by: 0, primed: true });
    expect(m.duel.fighters[1]!.lost).toBeDefined();
    expect(me(m).special).toBeUndefined();
    // The Block itself still earned its own.
    expect(me(m).rage!.points).toBeCloseTo(tuning.rage.gains.block);
  });

  it('sends the Weapon further than a Chamber does', () => {
    const { m, seen } = met(press(start(COST, 'Arming Sword', 1.6)));
    const e = seen.find((x) => x.type === 'Disarmed')!;
    const owner = m.duel.fighters[1]!.position;
    expect(e.type === 'Disarmed' && Math.hypot(e.at.x - owner.x, e.at.z - owner.z)).toBeGreaterThan(4);
  });

  it('off, a Block only Blocks; on, an AI\'s wrong Block spends nothing', () => {
    const off = met(start(COST, 'Arming Sword', 1.6));
    expect(off.seen.some((e) => e.type === 'Block')).toBe(true);
    expect(off.seen.some((e) => e.type === 'Disarmed')).toBe(false);
    const wrong = met(set(start(COST, 'Arming Sword', 1.6), 0, { rage: undefined, special: PRIMED }), 'Overhead');
    expect(wrong.seen.some((e) => e.type === 'Hit')).toBe(true);
    expect(me(wrong.m).special).toEqual(PRIMED);
  });

  describe('a Player\'s, either way', () => {
    const swing = (direction: Direction): Intent => ({ ...IDLE_INTENT, attack: true, direction });
    const ready = (distance = 1.6) => press(start(COST, 'Arming Sword', distance));
    const wrenched = (seen: SimEvent[]) => seen.filter((e) => e.type === 'Disarmed');
    /** Fighter 1 swings at Fighter 0, which does `mine`. */
    function swungAt(m: MatchState, direction: Direction = 'Left', mine: Intent = IDLE_INTENT) {
      const seen: SimEvent[] = [];
      m = run(m, 40, mine, swing(direction), seen);
      return { m: run(m, 80, mine, IDLE_INTENT, seen), seen };
    }

    it('parries a blade from any Direction by itself, Idle or Blocking the wrong way', () => {
      for (const direction of ['Left', 'Right', 'Overhead', 'Thrust'] as const)
        for (const mine of [IDLE_INTENT, { ...IDLE_INTENT, block: true, direction } as Intent]) {
          const { m, seen } = swungAt(ready(), direction, mine);
          expect(seen.filter((e) => e.type === 'Hit'), direction).toEqual([]);
          expect(wrenched(seen)).toEqual([expect.objectContaining({ fighter: 1, by: 0, primed: true })]);
          expect(me(m).special).toBeUndefined();
          expect(me(m).rage!.points).toBeCloseTo(tuning.rage.gains.block);
        }
    });

    it('parries mid-Attack, its own swing ending in the Bind', () => {
      const seen: SimEvent[] = [];
      let m = run(ready(), 12, IDLE_INTENT, swing('Overhead'), seen);
      m = run(m, 28, swing('Left'), swing('Overhead'), seen);
      // Still winding up as theirs comes in.
      run(m, 80, swing('Left'), IDLE_INTENT, seen);
      expect(seen.some((e) => e.type === 'AttackPhase' && e.fighter === 0)).toBe(true);
      expect(seen.some((e) => e.type === 'Hit' && e.defender === 0)).toBe(false);
      expect(wrenched(seen)).toHaveLength(1);
    });

    it('does not parry from behind, Sheathed, off, or an unblockable, invulnerable or friendly one', () => {
      const from = ready().duel.fighters;
      const [f, foe] = [from[0]!, from[1]!];
      const flail = (name: string): FighterState => ({ ...foe, special: { name } });
      expect(parries(f, foe, tuning)).toBe(true);
      expect(parries({ ...f, facing: f.facing + Math.PI }, foe, tuning)).toBe(false);
      expect(parries({ ...f, sheathed: true }, foe, tuning)).toBe(false);
      expect(parries({ ...f, special: undefined }, foe, tuning)).toBe(false);
      expect(parries({ ...f, rage: undefined }, foe, tuning)).toBe(false);
      expect(parries({ ...f, action: { kind: 'Stagger', cause: 'Hit' } }, foe, tuning)).toBe(false);
      expect(parries(f, flail('Hellfire'), tuning)).toBe(false);
      expect(parries(f, flail('Aegis'), tuning)).toBe(false);
      expect(parries(f, { ...foe, team: f.team }, tuning)).toBe(false);
    });

    /** Fighter 0 swings a Left at Fighter 1, which Blocks it (or not). */
    function swings(m: MatchState, block = true) {
      const seen: SimEvent[] = [];
      const theirs: Intent = block ? { ...IDLE_INTENT, block: true, direction: 'Right' } : IDLE_INTENT;
      m = run(m, 10, IDLE_INTENT, theirs, seen);
      m = run(m, 40, swing('Left'), theirs, seen);
      return { m: run(m, 80, IDLE_INTENT, theirs, seen), seen };
    }

    it('wrenches away the Weapon that Blocks its Attack, and pays for it then', () => {
      const { m, seen } = swings(ready());
      expect(seen.some((e) => e.type === 'Bind' && e.fighter === 0 && e.caught === 1)).toBe(true);
      expect(wrenched(seen)).toEqual([expect.objectContaining({ fighter: 1, by: 0, primed: true, wrenched: true })]);
      expect(me(m).special).toBeUndefined();
      expect(me(m).rage!.points).toBeLessThan(1);
    });

    it('stays on through a Hit, and off or an AI\'s it is Blocked as any Attack', () => {
      const hit = swings(ready(), false);
      expect(hit.seen.some((e) => e.type === 'Hit' && e.attacker === 0)).toBe(true);
      expect(me(hit.m).special).toEqual(PRIMED);
      expect(me(hit.m).rage!.points).toBeGreaterThanOrEqual(COST);
      for (const m of [start(COST, 'Arming Sword', 1.6), set(start(COST, 'Arming Sword', 1.6), 0, { rage: undefined, special: PRIMED })]) {
        const { seen } = swings(m);
        expect(seen.some((e) => e.type === 'Block')).toBe(true);
        expect(wrenched(seen)).toEqual([]);
      }
    });

    it('is caught by the Primed Blade of one that Blocks it', () => {
      const { seen } = swings(set(ready(), 1, { weapon: 'Arming Sword', special: PRIMED }));
      expect(wrenched(seen)).toEqual([expect.objectContaining({ fighter: 0, by: 1 })]);
    });
  });

  it('spares a teammate, an attacker already without its Weapon, and is not spent on them; one of several Blocks begins the Bind', () => {
    const base = press(start(COST, 'Arming Sword', 1.6)).duel;
    const blow = { type: 'Block', attacker: 1, defender: 0, direction: 'Left', point: { x: 0, y: 1, z: 0 }, bladeSpeed: 20, heavy: false } as const;
    const arena = arenaOf(tuning, base.arena);
    const after = (fs: readonly FighterState[], events: SimEvent[], out: SimEvent[] = []) => bindBlocked(fs, fs, events, 100, arena, tuning, (e: SimEvent) => out.push(e));
    const mates = base.fighters.map((f) => ({ ...f, team: 0 }));
    expect(after(mates, [blow])).toBe(mates);
    const bare = base.fighters.map((f, i) => (i === 1 ? disarmFighter(base.fighters, 1, 0, 90, arena, tuning, () => undefined) : f));
    expect(after(bare, [blow])).toBe(bare);
    expect(after(base.fighters, [{ ...blow, broken: true }])).toBe(base.fighters);
    const out: SimEvent[] = [];
    const recoiling = { ...base.fighters[1]!, action: { kind: 'Stagger', cause: 'Blocked' } as const };
    const guarding = { ...base.fighters[0]!, action: { kind: 'Block', direction: 'Right', age: 9 } as const };
    const three = [guarding, recoiling, recoiling];
    const struck = after(three, [blow, { ...blow, attacker: 2 }], out);
    expect(struck.map((f) => f.action.kind)).toEqual(['Bind', 'Bind', 'Stagger']);
    expect(out).toEqual([{ type: 'Bind', fighter: 0, caught: 1, point: blow.point }]);
    // One another blow sent reeling cannot be held: its Weapon goes at once.
    const reeling = after([guarding, { ...recoiling, action: { kind: 'Stagger', cause: 'Hit' } }], [blow]);
    expect(reeling[1]!.lost).toBeDefined();
    expect(reeling[0]!.special).toBeUndefined();
    // A Blocker struck by another the same Tick holds nothing.
    const hit = [{ ...guarding, action: { kind: 'Stagger', cause: 'Hit' } as const }, recoiling];
    expect(after(hit, [blow])).toBe(hit);
  });

  it('goes off with the Weapon, and stays on Sheathed', () => {
    const { fighters, arena } = press(start()).duel;
    const none = [IDLE_INTENT, IDLE_INTENT];
    const seen: SimEvent[] = [];
    const lost = [disarmFighter(fighters, 0, 1, 50, arenaOf(tuning, arena), tuning, () => undefined), fighters[1]!];
    expect(stepSwitches(lost, none, 0, tuning, (e) => seen.push(e))[0]!.special).toBeUndefined();
    expect(seen).toEqual([{ type: 'Primed', fighter: 0, on: false }]);
    expect(stepSwitches([{ ...fighters[0]!, weapon: 'Longsword' }, fighters[1]!], none, 0, tuning, () => undefined)[0]!.special).toBeUndefined();
    expect(stepSwitches([{ ...fighters[0]!, sheathed: true }, fighters[1]!], none, 0, tuning, () => undefined)[0]!.special).toEqual(PRIMED);
  });

  it('is free for an AI, and leaves a Fighter that never presses it as it was', () => {
    let m = createMatch(tuning, { bestOf: 1, distance: 9, weapons: ['Arming Sword', 'Arming Sword'], metered: [0] });
    m = stepMatch(m, [IDLE_INTENT, G], tuning);
    expect(m.duel.fighters[1]!.special).toEqual(PRIMED);
    expect('special' in me(m) || 'specialHeld' in me(m)).toBe(false);
  });

  it('plays out the same from the same state', () => {
    const from = press(start(COST, 'Arming Sword', 1.6));
    expect(hashValue(met(JSON.parse(JSON.stringify(from)) as MatchState).m)).toBe(hashValue(met(from).m));
  });

  it("shows on the Rage bar's gauge as a switch", () => {
    expect(rageGauge(me(press(start())), tuning)).toMatchObject({ special: 'Primed Blade', on: true, ready: true });
    expect(rageGauge(me(start()), tuning)).toMatchObject({ on: false });
    expect(rageGauge(me(start(COST, 'Quarterstaff')), tuning)!.on).toBeUndefined();
  });

  it('is never on in a scripted Duel nobody presses it in', () => {
    const duel = runDuel(tuning, { distance: 1.6, weapons: ['Arming Sword', 'Arming Sword'], a: [...attack('Left')], b: wait(5) });
    expect(JSON.stringify(duel).includes('"special"')).toBe(false);
  });
});
