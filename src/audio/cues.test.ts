import { describe, expect, it } from 'vitest';
import { loadTuningData, spinUpChargeTicks, weaponByName, whirlTurns, withWeapon } from '../tuning';
import { swordWhirls } from '../sim/whirlwindWeapons.testdata';
import { attack, createInitialState, duelPlacements, hold, IDLE_INTENT, runDuel, step, TICK_SECONDS, wait, whirlwindTimings, withThrowable, type Intent, type SimEvent, type SimState, type Track } from '../sim';
import { floorArenaName } from '../sim/delver';
import { arenaSurface, matchCues, soundCues, WAVE_SONG_TICKS, WHIRR_TICKS, type SoundCue } from './cues';
import { CHEST } from './spatial';
import { stockFor } from './stock';
import { speechFor } from './voices';

const tuning = swordWhirls(loadTuningData(), 'Halberd');

describe('soundCues', () => {
  it('an Attack entering Release plays the swing sound, and a Block plays the Block sound', () => {
    const run = runDuel(tuning, { distance: 1.3, a: attack('Overhead'), b: hold(120, { block: true, direction: 'Overhead' }) });
    const cues = run.states.flatMap((s) => soundCues(s.events));
    expect(cues.map((c) => c.sound)).toEqual(['Swing', 'Block']);
  });

  it('a Hit plays the hit sound, louder for a harder Hit', () => {
    // From 1.2 m, 0.2 m to the sword side, an Overhead hits the head; 0.2 m to the other side it only clips a limb.
    const head = runDuel(tuning, {
      placements: [
        { position: { x: 0, z: 0 }, facing: 0 },
        { position: { x: -0.2, z: 1.2 }, facing: Math.PI },
      ],
      a: attack('Overhead'),
      b: [],
    });
    const limb = runDuel(tuning, {
      placements: [
        { position: { x: 0, z: 0 }, facing: 0 },
        { position: { x: 0.2, z: 1.2 }, facing: Math.PI },
      ],
      a: attack('Overhead'),
      b: [],
    });
    const headCues = head.states.flatMap((s) => soundCues(s.events));
    const limbCues = limb.states.flatMap((s) => soundCues(s.events));
    expect(headCues).toEqual([
      { sound: 'Swing', fighter: 0, direction: 'Overhead', weight: expect.any(Number) },
      { sound: 'Hit', defender: 1, zone: 'head', strength: expect.any(Number), by: 'Edge', at: expect.any(Object) },
    ]);
    expect(limbCues[1]).toMatchObject({ sound: 'Hit', zone: 'limbs' });
    const strength = (c: (typeof headCues)[number] | undefined) => (c?.sound === 'Hit' ? c.strength : NaN);
    expect(strength(headCues[1])).toBeLessThanOrEqual(1);
    expect(strength(limbCues[1])).toBeGreaterThan(0);
    expect(strength(headCues[1])).toBeGreaterThan(strength(limbCues[1]));
  });

  it('Wind-up and Recovery and Stagger make no sound of their own', () => {
    expect(
      soundCues([
        { type: 'AttackPhase', fighter: 0, direction: 'Left', phase: 'Wind-up' },
        { type: 'AttackPhase', fighter: 0, direction: 'Left', phase: 'Recovery' },
        { type: 'Stagger', fighter: 1, cause: 'Hit' },
      ]),
    ).toEqual([]);
  });

  it('a heavier Weapon swings heavier', () => {
    const weight = (weapon: string) => {
      const run = runDuel(tuning, { distance: 4, weapons: [weapon, weapon], a: attack('Overhead'), b: [] });
      const swing = run.states.flatMap((s) => soundCues(s.events, s)).find((c) => c.sound === 'Swing');
      return swing?.sound === 'Swing' ? swing.weight : NaN;
    };
    expect(weight('Halberd')).toBeGreaterThan(weight('Longsword'));
    expect(weight('Longsword')).toBeGreaterThanOrEqual(weight('Arming Sword'));
    expect(weight('Halberd')).toBeLessThanOrEqual(1);
    expect(weight('Arming Sword')).toBeGreaterThanOrEqual(0);
  });

  it("armour clangs as it soaks a Hit (and a soaked Heavy Blow knocks nobody down), and clangs at full strength as it breaks (Poise)", () => {
    const point = { x: 0, y: 1, z: 0 };
    const heavy = { type: 'Hit', attacker: 0, defender: 1, direction: 'Left', zone: 'torso', point, bladeSpeed: 9, head: true, heavy: true, damage: 20 } as const;
    const soaked = soundCues([heavy, { type: 'Poise', fighter: 1, point, left: 1, max: 3, broken: false }]);
    expect(soaked.map((c) => c.sound)).toEqual(['Hit', 'Block']);
    expect(soaked[1]).toMatchObject({ defender: 1, strength: 0.6, at: point });
    const broken = soundCues([heavy, { type: 'Poise', fighter: 1, point, left: 0, max: 3, broken: true }]);
    expect(broken.map((c) => c.sound)).toEqual(['Hit', 'Knockdown', 'Block']);
    expect(broken[2]).toMatchObject({ strength: 1 });
  });

  it('a Chamber clashes, a Feint flicks, a Kick that fells knocks down, a shaft whacks, and the Duel ending sounds', () => {
    const point = { x: 0, y: 1, z: 0 };
    expect(
      soundCues([
        { type: 'Chamber', chamberer: 1, attacker: 0, direction: 'Left', point },
        { type: 'Feint', fighter: 0, from: 'Left', into: { kind: 'Block', direction: 'Left' } },
        { type: 'KickLanded', attacker: 0, defender: 1, outcome: 'Knockdown', zone: 'torso', point, damage: 5 },
        { type: 'Hit', attacker: 0, defender: 1, direction: 'Left', zone: 'limbs', point, bladeSpeed: 8, head: false, heavy: false, damage: 6 },
        { type: 'DuelEnd', winner: 0 },
      ]).map((c) => c.sound),
    ).toEqual(['Chamber', 'Feint', 'Hit', 'Knockdown', 'Hit', 'DuelEnd']);
    const kick = soundCues([{ type: 'KickLanded', attacker: 0, defender: 1, outcome: 'Shove', zone: 'torso', point, damage: 1 }]);
    expect(kick).toEqual([{ sound: 'Hit', defender: 1, zone: 'torso', strength: expect.any(Number), by: 'Kick', at: point }]);
    const shaft = soundCues([{ type: 'Hit', attacker: 0, defender: 1, direction: 'Left', zone: 'limbs', point, bladeSpeed: 8, head: false, heavy: false, damage: 6 }]);
    expect(shaft[0]).toMatchObject({ by: 'Shaft' });
  });
});

describe('Footsteps and floors', () => {
  it("each Arena's floor has its own voice; an unknown one is stone", () => {
    expect(arenaSurface('library')).toBe('wood');
    expect(arenaSurface('ship')).toBe('wood');
    expect(arenaSurface('chamber')).toBe('metal');
    expect(arenaSurface('train')).toBe('metal');
    expect(arenaSurface('summit')).toBe('snow');
    expect(arenaSurface('circle')).toBe('stone');
    expect(arenaSurface(undefined)).toBe('stone');
  });

  it('jumps and landings sound on the floor of the Arena; a step sounds the same on any floor, from where the foot landed', () => {
    const state = { ...createInitialState(tuning, 1, duelPlacements(2)), arena: 'summit' };
    const cues = soundCues(
      [
        { type: 'Step', fighter: 0, foot: 'left', position: { x: 0.3, z: -0.4 }, pace: 'walk', stride: 0.6 },
        { type: 'Jump', fighter: 1 },
        { type: 'Land', fighter: 1, height: 1, damage: 0 },
      ],
      state,
    );
    expect(cues).toEqual([
      { sound: 'Footstep', fighter: 0, team: state.fighters[0]!.team, foot: 'left', pace: 'walk', stride: 0.6, at: { x: 0.3, y: state.fighters[0]!.y, z: -0.4 } },
      { sound: 'Jump', fighter: 1, surface: 'snow', at: expect.any(Object) },
      { sound: 'Land', fighter: 1, strength: expect.any(Number), surface: 'snow', at: expect.any(Object) },
    ]);
  });
});

describe('Kicks, Knockdowns and Deaths', () => {
  it('a Kick snapping out, a body hitting the floor and a Death each sound on their event', () => {
    const state = { ...createInitialState(tuning, 1, duelPlacements(2)), arena: 'ship' };
    expect(
      soundCues(
        [
          { type: 'KickPhase', fighter: 0, phase: 'Wind-up' },
          { type: 'KickPhase', fighter: 0, phase: 'Release' },
          { type: 'KickPhase', fighter: 0, phase: 'Recovery' },
          { type: 'KnockdownPhase', fighter: 1, phase: 'Down' },
          { type: 'KnockdownPhase', fighter: 1, phase: 'Rising' },
          { type: 'Death', fighter: 1, cause: 'Water' },
        ],
        state,
      ),
    ).toEqual([
      { sound: 'Kick', fighter: 0, at: expect.any(Object) },
      { sound: 'BodyFall', fighter: 1, surface: 'wood', at: expect.any(Object) },
      { sound: 'Death', fighter: 1, cause: 'Water', at: expect.any(Object) },
    ]);
  });

  it.each([[1, 'spikes'], [4, undefined], [8, 'water']] as const)('a Death in what a Floor %i draws for lava is heard as that', (floor, pit) => {
    const state = { ...createInitialState(tuning, 1, duelPlacements(2)), arena: floorArenaName(1, floor) };
    const cues = soundCues([{ type: 'Death', fighter: 1, cause: 'Lava' }], state, tuning);
    expect(cues).toEqual([{ sound: 'Death', fighter: 1, cause: 'Lava', ...(pit ? { pit } : {}), at: expect.any(Object) }]);
  });

  it('the blow that ends a Duel sounds before the Death, and the Death before the Duel ends', () => {
    const run = runDuel(withWeapon(tuning, { damage: 10_000 }), { distance: 1.2, a: attack('Overhead'), b: [] });
    const cues = run.states.flatMap((s) => soundCues(s.events, s)).map((c) => c.sound);
    expect(cues).toEqual(['Swing', 'Hit', 'Death', 'DuelEnd']);
  });
});

describe('Where sounds happen', () => {
  it("a Fighter's own sounds come from its chest, and a contact's from where the blades or bodies met", () => {
    const state = createInitialState(tuning, 1, duelPlacements(2));
    const b = state.fighters[1]!;
    const point = { x: 0.3, y: 1.5, z: 0.6 };
    const [swing, hit] = soundCues(
      [
        { type: 'AttackPhase', fighter: 1, direction: 'Left', phase: 'Release' },
        { type: 'Hit', attacker: 1, defender: 0, direction: 'Left', zone: 'torso', point, bladeSpeed: 8, head: true, heavy: false, damage: 10 },
      ],
      state,
    );
    expect(swing!.sound === 'Swing' && swing!.at).toEqual({ x: b.position.x, y: b.y + CHEST, z: b.position.z });
    expect(hit!.sound === 'Hit' && hit!.at).toEqual(point);
  });

  it("without the state, a Fighter's sounds have no place (heard as if at the ears)", () => {
    const [swing] = soundCues([{ type: 'AttackPhase', fighter: 0, direction: 'Left', phase: 'Release' }]);
    expect(swing!.sound === 'Swing' && swing!.at).toBeUndefined();
  });
});

describe('Match sounds', () => {
  it('a Duel starting and a Match won sound', () => {
    expect(matchCues([{ type: 'DuelStart', duelNumber: 2 }])).toEqual([{ sound: 'DuelStart', duelNumber: 2 }]);
    expect(matchCues([{ type: 'MatchEnd', winner: 1, score: [0, 2] }])).toEqual([{ sound: 'MatchEnd', winner: 1 }]);
    const at = { x: 1, y: 0, z: 2 };
    const item = { name: 'Whetstone', grade: 1 } as const;
    expect(matchCues([{ type: 'ItemCombined', fighter: 0, item, result: { name: 'Whetstone', grade: 2 }, at }])).toEqual([{ sound: 'Forge', failed: false, at }]);
    expect(matchCues([{ type: 'ItemCombined', fighter: 0, item, result: null, at }])).toEqual([{ sound: 'Forge', failed: true, at }]);
  });
});

describe('Heal and revive sounds', () => {
  const fighters = [{ position: { x: 0, z: 0 }, y: 0 }, { position: { x: 3, z: 4 }, y: 1 }];
  const item = { name: 'Health Potion', grade: 1 } as const;
  it('a fire heal, a Health Potion and a Revived sound from where the Fighter stands', () => {
    expect(matchCues([{ type: 'Rested', fighter: 1, healed: 10 }], fighters)).toEqual([{ sound: 'Heal', fighter: 1, at: { x: 3, y: 1, z: 4 } }]);
    expect(matchCues([{ type: 'ItemUsed', fighter: 0, item, effect: 'heal' }], fighters)).toEqual([{ sound: 'Heal', fighter: 0, at: { x: 0, y: 0, z: 0 } }]);
    expect(matchCues([{ type: 'Revived', fighter: 1, fire: 0 }], fighters)).toEqual([
      { sound: 'Revive', fighter: 1, at: { x: 3, y: 1, z: 4 } },
      { sound: 'ReviveCry', fighter: 1, at: { x: 3, y: 1, z: 4 } },
    ]);
  });
  it('of several brought back together, each sounds but only the first speaks', () => {
    const cues = matchCues([{ type: 'Revived', fighter: 1, fire: 0 }, { type: 'Revived', fighter: 0, fire: 0 }], fighters);
    expect(cues.map((c) => ('fighter' in c ? `${c.sound}${c.fighter}` : c.sound))).toEqual(['Revive1', 'ReviveCry1', 'Revive0']);
  });
  it('other Consumables are silent here, and an unknown Fighter sounds at the ears', () => {
    expect(matchCues([{ type: 'ItemUsed', fighter: 0, item, effect: 'revealFloor' }], fighters)).toEqual([]);
    expect(matchCues([{ type: 'Rested', fighter: 5, healed: 1 }], fighters)).toEqual([{ sound: 'Heal', fighter: 5 }]);
  });
});

describe('Landing sounds', () => {
  it('a Landing thuds, harder for a deeper drop; a tiny drop is silent', () => {
    const land = (height: number) => soundCues([{ type: 'Land', fighter: 1, height, damage: 0 }]);
    expect(land(0.1)).toEqual([]);
    const soft = land(0.8)[0]!;
    const hard = land(4)[0]!;
    expect(soft).toMatchObject({ sound: 'Land', fighter: 1 });
    expect(hard.sound === 'Land' && soft.sound === 'Land' && hard.strength > soft.strength).toBe(true);
    expect(land(30)[0]).toMatchObject({ strength: 1 });
  });
});

describe('Spear and Fuma sounds (docs/plans/throwables.md, Stage 2)', () => {
  const point = { x: 1, y: 1, z: 2 };
  const now = createInitialState(tuning, 1, duelPlacements(3));
  const cues = (e: Parameters<typeof soundCues>[0][number]) => soundCues([e], now, tuning);

  it('tag the throw, the shield\u2019s Block and the thunk with the look, and a Spear Hit knocks down', () => {
    expect(cues({ type: 'DaggerThrown', thrower: 1, kind: 'Throwing Spear' })).toEqual([{ sound: 'Throw', fighter: 1, look: 'spear', at: expect.any(Object) }]);
    expect(cues({ type: 'DaggerThrown', thrower: 1, kind: 'Fuma Shuriken' })[0]).toMatchObject({ sound: 'Throw', look: 'fuma' });
    const lying = (phase: 'Falling' | 'Down', ticks: number): SimState => ({
      ...now,
      fighters: now.fighters.map((f, i) => (i === 1 ? { ...f, action: { kind: 'Knockdown' as const, phase, ticks, guard: null } } : f)),
    });
    const spearHit = { type: 'DaggerHit' as const, kind: 'Throwing Spear', thrower: 0, defender: 1, zone: 'torso' as const, point, damage: 20 };
    const spear = soundCues([spearHit], lying('Falling', 0), tuning);
    expect(spear.map((c) => c.sound)).toEqual(['Hit', 'Knockdown']);
    expect(spear[0]).toMatchObject({ by: 'Spear' });
    // One already lying is pushed again: no second Knockdown thud.
    expect(soundCues([spearHit], lying('Down', 30), tuning).map((c) => c.sound)).toEqual(['Hit']);
    expect(cues({ type: 'DaggerHit', kind: 'Fuma Shuriken', thrower: 0, defender: 1, zone: 'torso', point, damage: 15 })).toEqual([
      { sound: 'Hit', defender: 1, zone: 'torso', strength: expect.any(Number), by: 'Fuma', at: point },
    ]);
    expect(cues({ type: 'DaggerBlocked', kind: 'Throwing Spear', thrower: 0, defender: 1, point })[0]).toEqual({ sound: 'Clink', defender: 1, look: 'spear', at: point });
    // A Fuma clangs off stone with sparks: off a bounce, and heavier where it lodges for good.
    expect(cues({ type: 'DaggerBounced', kind: 'Fuma Shuriken', point, direction: { x: 0, y: 0, z: 1 } })).toEqual([{ sound: 'FumaStrike', point, surface: 'stone', at: point }]);
    expect(cues({ type: 'DaggerStuck', kind: 'Fuma Shuriken', point, direction: { x: 0, y: 0, z: 1 } })).toEqual([{ sound: 'FumaStrike', point, surface: 'stone', lodge: true, at: point }]);
    const bounce = stockFor({ sound: 'FumaStrike', point, surface: 'stone', at: point })!;
    const lodge = stockFor({ sound: 'FumaStrike', point, surface: 'stone', lodge: true, at: point })!;
    expect(lodge.rate).toBeLessThan(bounce.rate);
    expect(lodge.level).toBeGreaterThan(bounce.level);
    expect(stockFor({ sound: 'FumaStrike', point, surface: 'snow', lodge: true, at: point })).toBeNull();
    for (const c of [...spear, ...cues({ type: 'DaggerStuck', kind: 'Throwing Spear', point, direction: { x: 0, y: 0, z: 1 } })]) expect(() => stockFor(c)).not.toThrow();
  });

  it('a Fuma whirrs where it is, every few Ticks of its flight and only while it flies; a dagger and a Spear never do', () => {
    const throwing = (kind: string): SimState[] => {
      let s = createInitialState(tuning, 1, duelPlacements(30));
      s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, tuning) : f)) };
      const out: SimState[] = [];
      for (let n = 0; n < 260; n++) {
        s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning);
        out.push(s);
      }
      return out;
    };
    const whirrs = (states: SimState[]) =>
      states.flatMap((s) => soundCues(s.events, s, tuning).filter((c): c is Extract<SoundCue, { sound: 'Whirr' }> => c.sound === 'Whirr' && c.spinUp === undefined).map((c) => ({ tick: s.tick, at: c.at, flying: s.daggers[0] })));
    const fuma = whirrs(throwing('Fuma Shuriken'));
    expect(fuma.length).toBeGreaterThan(5);
    for (const w of fuma) expect(w.at).toEqual(w.flying!.position);
    for (let k = 1; k < fuma.length; k++) expect(fuma[k]!.tick - fuma[k - 1]!.tick).toBe(WHIRR_TICKS);
    expect(whirrs(throwing('Throwing Spear'))).toEqual([]);
    expect(whirrs(throwing('Throwing Knives'))).toEqual([]);
  });

  it('a Fuma whirrs in the hand through its Wind-up, lower while it spins up and rising to its flight’s; a dagger and a Spear never do', () => {
    const winding = (kind: string): { tick: number; spinUp: number }[] => {
      let s = createInitialState(tuning, 1, duelPlacements(30));
      s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, tuning) : f)) };
      const out: { tick: number; spinUp: number }[] = [];
      for (let n = 0; n < 120 && s.daggers.length === 0; n++) {
        s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning);
        for (const c of soundCues(s.events, s, tuning)) if (c.sound === 'Whirr' && c.spinUp !== undefined) out.push({ tick: s.tick, spinUp: c.spinUp });
      }
      return out;
    };
    const fuma = winding('Fuma Shuriken');
    expect(fuma.length).toBeGreaterThan(1);
    for (let k = 1; k < fuma.length; k++) {
      expect(fuma[k]!.tick - fuma[k - 1]!.tick).toBe(WHIRR_TICKS);
      expect(fuma[k]!.spinUp).toBeGreaterThanOrEqual(fuma[k - 1]!.spinUp);
    }
    expect(fuma[0]!.spinUp).toBeGreaterThan(0);
    expect(fuma[fuma.length - 1]!.spinUp).toBeLessThanOrEqual(1);
    expect(winding('Throwing Spear')).toEqual([]);
    expect(winding('Throwing Knives')).toEqual([]);
  });

  it('a Grappling Hook whirrs as it is whirled, knocks down with a thud, and scrapes its victim along till it is let go', () => {
    let s = createInitialState(tuning, 1, duelPlacements(8));
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, 'Grappling Hook', tuning) : f)) };
    const heard: { sound: string; dragged: boolean }[] = [];
    for (let n = 0; n < 220; n++) {
      s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning);
      for (const c of soundCues(s.events, s, tuning)) heard.push({ sound: c.sound, dragged: s.fighters[1]!.hookedBy !== undefined });
    }
    const sounds = heard.map((h) => h.sound);
    const [whirr, thrown, knocked, drag] = ['Whirr', 'Throw', 'Knockdown', 'Drag'].map((x) => sounds.indexOf(x)) as [number, number, number, number];
    expect([whirr, thrown, knocked, drag].every((k, i, all) => k >= 0 && (i === 0 || k > all[i - 1]!))).toBe(true);
    expect(heard.filter((h) => h.sound === 'Drag').every((h) => h.dragged)).toBe(true);
  });

  it('a Fuma’s thrower calls out once, on the first Tick of its Wind-up, however long it holds; a dagger’s and a Spear’s never do', () => {
    const cries = (kind: string): { n: number; fighter: number; phase: string }[] => {
      let s = createInitialState(tuning, 1, duelPlacements(30));
      s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, tuning) : f)) };
      const out: { n: number; fighter: number; phase: string }[] = [];
      for (let n = 0; n < 260; n++) {
        s = step(s, [{ ...IDLE_INTENT, throw: n === 3, throwHeld: n >= 3 && n < 90 }, IDLE_INTENT], tuning);
        const a = s.fighters[0]!.action;
        for (const c of soundCues(s.events, s, tuning)) if (c.sound === 'FumaCry') out.push({ n, fighter: c.fighter, phase: a.kind === 'Throw' ? a.phase : a.kind });
      }
      return out;
    };
    expect(cries('Fuma Shuriken')).toEqual([{ n: 3, fighter: 0, phase: 'Wind-up' }]);
    expect(cries('Throwing Spear')).toEqual([]);
    expect(cries('Throwing Knives')).toEqual([]);
  });
});

describe('the Earthshaker’s yell', () => {
  const cries = (special: string, other: number, staggeredAt = -1) => {
    const t = withWeapon(tuning, { special }, 'Sledge Hammer');
    let s = createInitialState(t, 1, duelPlacements(other), ['Sledge Hammer', 'Longsword']);
    const out: { half: string; fighter: number; tick: number }[] = [];
    let quake = -1;
    for (let n = 0; n < 120; n++) {
      if (n === staggeredAt) s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, action: { kind: 'Idle' as const } } : f)) };
      s = step(s, [{ ...IDLE_INTENT, special: n === 3 }, IDLE_INTENT], t);
      for (const c of soundCues(s.events, s, t)) {
        if (c.sound === 'EarthshakerCry') out.push({ half: c.half, fighter: c.fighter, tick: n });
        if (c.sound === 'Quake' && quake < 0) quake = n;
      }
    }
    return { out, quake };
  };

  it('“EARTH” as the cast begins and “SHAKER” as it strikes the ground, whether it fells anyone or not', () => {
    for (const distance of [2, 30]) {
      const { out, quake } = cries('Earthshaker', distance);
      expect(quake).toBeGreaterThan(3);
      expect(out).toEqual([{ half: 'earth', fighter: 0, tick: 3 }, { half: 'shaker', fighter: 0, tick: quake }]);
    }
  });

  it('one broken off before its blow never gets to “SHAKER”, and a Stomp, which shakes the ground too, yells neither', () => {
    expect(cries('Earthshaker', 30, 10).out.map((c) => c.half)).toEqual(['earth']);
    const stomp = cries('Stomp', 30);
    expect(stomp.quake).toBeGreaterThan(3);
    expect(stomp.out).toEqual([]);
  });
});

describe('Dagger sounds', () => {
  const point = { x: 1, y: 1, z: 2 };
  it('a thrown dagger whooshes, a Hit thumps like any Hit, a Block clinks and a stuck dagger thunks', () => {
    expect(soundCues([{ type: 'DaggerThrown', thrower: 1 }])).toEqual([{ sound: 'Throw', fighter: 1 }]);
    expect(soundCues([{ type: 'DaggerHit', thrower: 0, defender: 1, zone: 'torso', point, damage: 5 }])).toEqual([
      { sound: 'Hit', defender: 1, zone: 'torso', strength: expect.any(Number), by: 'Dagger', at: point },
    ]);
    expect(soundCues([{ type: 'DaggerBlocked', thrower: 0, defender: 1, point }])).toEqual([
      { sound: 'Clink', defender: 1, at: point },
      { sound: 'Ricochet', defender: 1, at: point },
    ]);
    expect(soundCues([{ type: 'DaggerStuck', point, direction: { x: 0, y: 0, z: 1 } }])).toEqual([{ sound: 'Thunk', point, surface: 'stone', at: point }]);
  });

  it('a harder dagger Hit is not quieter than a lighter one, and none is louder than the maximum', () => {
    const strength = (damage: number) => {
      const c = soundCues([{ type: 'DaggerHit', thrower: 0, defender: 1, zone: 'head', point, damage }])[0]!;
      return c.sound === 'Hit' ? c.strength : NaN;
    };
    expect(strength(10)).toBeGreaterThanOrEqual(strength(5));
    expect(strength(500)).toBe(1);
  });
});

describe('Sheathe and Draw sounds', () => {
  const step1 = (s: SimState, intent: Partial<Intent> = {}) => step(s, [{ ...IDLE_INTENT, ...intent }], tuning);
  /** Every cue of a Fighter who Sheathes, waits, then Draws (by pressing Block). */
  const sheatheThenDraw = (weapon: string) => {
    let s = createInitialState(tuning, 1, undefined, [weapon]);
    const cues: SoundCue[] = [];
    const run = (n: number, intent: Partial<Intent> = {}) => {
      for (let i = 0; i < n; i++) {
        s = step1(s, i === 0 ? intent : {});
        cues.push(...soundCues(s.events, s));
      }
    };
    run(120, { sheathe: true });
    expect(s.fighters[0]!.sheathed).toBe(true);
    run(120, { block: true, direction: 'Overhead' });
    expect(s.fighters[0]!.sheathed).toBe(false);
    return cues;
  };

  it('the Weapon sliding into its slot and out again each sound once, on the swap', () => {
    const cues = sheatheThenDraw('Arming Sword');
    expect(cues).toEqual([
      { sound: 'Sheathe', fighter: 0, weight: expect.any(Number), at: expect.any(Object) },
      { sound: 'Draw', fighter: 0, weight: expect.any(Number), at: expect.any(Object) },
    ]);
  });

  it('a heavier Weapon slides heavier', () => {
    const weight = (weapon: string) => {
      const c = sheatheThenDraw(weapon)[0]!;
      return c.sound === 'Sheathe' ? c.weight : NaN;
    };
    expect(weight('Halberd')).toBeGreaterThan(weight('Arming Sword'));
  });

  it('a Punch snaps out like a Kick and lands like one', () => {
    const at = { x: 0, y: 1, z: 0 };
    expect(soundCues([{ type: 'PunchPhase', fighter: 0, hand: 'left', phase: 'Wind-up' }, { type: 'PunchPhase', fighter: 0, hand: 'left', phase: 'Release' }])).toMatchObject([{ sound: 'Kick', fighter: 0 }]);
    expect(soundCues([{ type: 'PunchLanded', attacker: 0, defender: 1, zone: 'torso', point: at, damage: 10 }])).toMatchObject([{ sound: 'Hit', defender: 1, by: 'Kick', at }]);
  });

  it('the Sheathed and Drawn events map to their cues', () => {
    expect(soundCues([{ type: 'Sheathed', fighter: 1 }, { type: 'Drawn', fighter: 0 }])).toEqual([
      { sound: 'Sheathe', fighter: 1, weight: 0.3 },
      { sound: 'Draw', fighter: 0, weight: 0.3 },
    ]);
  });
});

describe('the Flail’s sounds (docs/plans/flail.md, Stage 3)', () => {
  const flail = weaponByName(tuning, 'Flail');
  const FULL = spinUpChargeTicks(flail);
  const solo = (a: Track, weapon = 'Flail') => runDuel(tuning, { placements: [{ position: { x: 0, z: 0 }, facing: 0 }], weapons: [weapon], a });
  const whirls = (run: { states: readonly SimState[] }) =>
    run.states.flatMap((s, k) => soundCues(s.events, s, tuning).flatMap((c) => (c.sound === 'Whirl' ? [{ ...c, k }] : [])));

  it('whooshes once each time the whirl passes a whole turn, on the Tick it does, louder and higher with the charge', () => {
    const held = FULL + 150;
    const run = solo([...attack('Left', held), ...wait(80)]);
    const cues = whirls(run);
    // Wind-up state k (Tick k) has charge k - 1 (to full): a whoosh wherever its angle passes a whole turn from the last Tick's, and
    // nowhere else (not as the Wind-up starts, not in Release or Recovery).
    const turns = (k: number) => whirlTurns(flail, run.states[k]!.tick, Math.min(k - 1, FULL));
    const expected = Array.from({ length: held + 1 }, (_, k) => k).filter((k) => k >= 2 && Math.floor(turns(k)) > Math.floor(turns(k - 1)));
    expect(cues.map((c) => c.k)).toEqual(expected);
    expect(cues.length).toBe(Math.floor(turns(held)) - Math.floor(turns(1)));
    expect(cues.length).toBeGreaterThan(5);
    // Its charge is the Spin-up's share of full: rising, then held at 1.
    for (const c of cues) {
      const a = run.states[c.k]!.fighters[0]!.action;
      expect(c.charge).toBeCloseTo(Math.min(1, (a.kind === 'Attack' ? a.charge! : 0) / FULL), 12);
      expect(c).toMatchObject({ sound: 'Whirl', fighter: 0 });
    }
    for (let j = 1; j < cues.length; j++) expect(cues[j]!.charge).toBeGreaterThanOrEqual(cues[j - 1]!.charge);
    expect(cues[0]!.charge).toBeLessThan(0.6);
    expect(cues[cues.length - 1]!.charge).toBe(1);
    // The whooshes come quicker as the charge builds, and evenly once full.
    const gaps = cues.slice(1).map((c, j) => c.k - cues[j]!.k);
    expect(gaps[0]!).toBeGreaterThan(gaps[gaps.length - 1]!);
    const full = cues.filter((c) => c.charge === 1).slice(1);
    const fullGaps = full.slice(1).map((c, j) => c.k - full[j]!.k);
    expect(Math.max(...fullGaps) - Math.min(...fullGaps)).toBeLessThanOrEqual(1);
  });

  it('a tap whirls less than a turn and makes no whoosh; an Attack Feint carries the whirl on without a stray whoosh', () => {
    expect(whirls(solo([...attack('Overhead', 1), ...wait(80)]))).toEqual([]);
    const straight = whirls(solo([...attack('Left', FULL + 40), ...wait(60)]));
    const feinted = whirls(solo([...hold(50, { attack: true, direction: 'Left' }), ...hold(FULL - 10, { attack: true, direction: 'Right' }), ...wait(60)]));
    expect(feinted.map((c) => c.k)).toEqual(straight.map((c) => c.k));
  });

  it('is heard only with the Tuning Data to know the Weapon by, and never from another Weapon', () => {
    const run = solo([...attack('Left', FULL + 60), ...wait(20)]);
    expect(run.states.flatMap((s) => soundCues(s.events, s)).filter((c) => c.sound === 'Whirl')).toEqual([]);
    for (const weapon of Object.keys(tuning.weapons).filter((w) => w !== 'Flail')) expect(whirls(solo([...attack('Left', 200), ...wait(20)], weapon)), weapon).toEqual([]);
  });

  it('its ball lands with a heavy spiked thud, its shaft as any shaft; its Block and WallStrike rattle its chain', () => {
    const at = (d: number, weapons: [string, string], b: Track = wait(1)) =>
      runDuel(tuning, {
        placements: [
          { position: { x: 0, z: 0 }, facing: 0 },
          { position: { x: 0, z: d }, facing: Math.PI },
        ],
        weapons,
        a: attack('Overhead', 30),
        b,
        ticks: 160,
      });
    const cuesOf = (run: { states: readonly SimState[] }) => run.states.flatMap((s) => soundCues(s.events, s, tuning)).filter((c) => c.sound !== 'Whirl');
    const ball = cuesOf(at(1.9, ['Flail', 'Arming Sword'])).find((c) => c.sound === 'Hit');
    expect(ball).toMatchObject({ sound: 'Hit', by: 'Ball' });
    const shaft = cuesOf(at(1.1, ['Flail', 'Arming Sword'])).find((c) => c.sound === 'Hit');
    expect(shaft).toMatchObject({ sound: 'Hit', by: 'Shaft' });
    const blocked = cuesOf(at(2.2, ['Flail', 'Arming Sword'], hold(150, { block: true, direction: 'Overhead' }))).find((c) => c.sound === 'Block');
    expect(blocked).toMatchObject({ sound: 'Block', chain: true });
    // A WallStrike by the Flail (its event, against the Flail's state).
    const state = at(2.2, ['Flail', 'Arming Sword']).final;
    const wall = soundCues([{ type: 'WallStrike', attacker: 0, direction: 'Left', point: { x: 0, y: 1, z: 1 }, bladeSpeed: 8 }], state, tuning);
    expect(wall).toEqual([{ sound: 'WallStrike', strength: expect.any(Number), surface: 'stone', at: { x: 0, y: 1, z: 1 }, chain: true }]);
    // Defending with a Flail is no Flail blow: the attacker's Weapon decides.
    const defended = cuesOf(at(1.3, ['Arming Sword', 'Flail'], hold(150, { block: true, direction: 'Overhead' }))).find((c) => c.sound === 'Block');
    expect(defended && 'chain' in defended).toBe(false);
    // Played: the ball's thud from the deep stock blow, pitched down; its shaft as before.
    expect(stockFor(ball!)).toMatchObject({ clip: 'heavy-hit' });
    expect(stockFor(ball!)!.rate).toBeLessThan(1);
  });

  it('every bladed Weapon sounds the same, with the Tuning Data or without', () => {
    for (const weapon of Object.keys(tuning.weapons).filter((w) => !['flail', 'hammer', 'polearm', 'staff'].includes(tuning.weapons[w]!.look))) {
      const runs = [
        runDuel(tuning, { distance: 1.3, weapons: [weapon, 'Arming Sword'], a: [...attack('Overhead', 40), ...wait(40), ...attack('Left', 10)], b: [...wait(70), ...hold(60, { block: true, direction: 'Right' })] }),
        runDuel(tuning, { distance: 1.3, weapons: [weapon, 'Flail'], a: attack('Right', 20), b: [] }),
      ];
      for (const run of runs) {
        const plain = run.states.flatMap((s) => soundCues(s.events, s));
        expect(run.states.flatMap((s) => soundCues(s.events, s, tuning)), weapon).toEqual(plain);
        expect(plain.length, weapon).toBeGreaterThan(0);
        expect(plain.some((c) => 'chain' in c || (c.sound === 'Hit' && c.by === 'Ball')), weapon).toBe(false);
      }
    }
  });
});

describe('what of a Weapon lands, and what stops it', () => {
  const point = { x: 0, y: 1, z: 0 };
  const cueOf = (event: SimEvent, weapons: [string, string]) => soundCues([event], createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 2 }, facing: Math.PI }], weapons), tuning)[0]!;
  const hit = (weapon: string, head: boolean) =>
    cueOf({ type: 'Hit', attacker: 0, defender: 1, direction: 'Left', zone: 'torso', point, bladeSpeed: 8, head, heavy: false, damage: 20 }, [weapon, 'Arming Sword']);

  it('a hammer thuds with its head, and the haft of a hammer or halberd and all of a quarterstaff knock as wood', () => {
    expect(hit('Sledge Hammer', true)).toMatchObject({ by: 'Hammer' });
    expect(stockFor(hit('Sledge Hammer', true))?.clip).toBe('hammer-hit');
    expect(hit('Halberd', true)).toMatchObject({ by: 'Edge' });
    for (const c of [hit('Sledge Hammer', false), hit('Halberd', false), hit('Quarterstaff', true), hit('Quarterstaff', false)]) {
      expect(c).toMatchObject({ by: 'Wood' });
      expect(stockFor(c)?.clip).toBe('wood-hit');
    }
  });

  it("a shield's Block knocks on the shield, whoever attacks; any other Block clangs", () => {
    const block = (weapons: [string, string]) => cueOf({ type: 'Block', attacker: 0, defender: 1, direction: 'Left', point, bladeSpeed: 8, heavy: false }, weapons);
    expect(stockFor(block(['Arming Sword', 'Sword and Shield']))?.clip).toBe('shield-block');
    expect(stockFor(block(['Sword and Shield', 'Arming Sword']))?.clip).toBe('clang');
    const thrown = (defender: string) => cueOf({ type: 'DaggerBlocked', thrower: 0, defender: 1, point }, ['Arming Sword', defender]);
    expect(stockFor(thrown('Sword and Shield'))?.clip).toBe('shield-block');
    expect(stockFor(thrown('Arming Sword'))?.clip).toBe('armor');
  });

  it('a swing stopped by a Wall knocks on it', () => {
    expect(stockFor(cueOf({ type: 'WallStrike', attacker: 0, direction: 'Left', point, bladeSpeed: 8 }, ['Longsword', 'Longsword']))?.clip).toBe('environment-hit');
  });
});

describe('the Whirlwind’s sounds (docs/plans/whirlwind.md, Stage 4)', () => {
  const t = whirlwindTimings(tuning);
  /** Fighter 0 alone holds the Whirlwind `held` Ticks (to the right), lets go, and runs on `after` Ticks; every state, in order. */
  const run = (held: number, after: number, weapon = 'Arming Sword'): SimState[] => {
    let s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }], [weapon]);
    const states: SimState[] = [];
    for (let i = 0; i < held + after; i++) {
      s = step(s, [{ ...IDLE_INTENT, direction: 'Right', special: i < held }], tuning);
      states.push(s);
    }
    return states;
  };
  const cuesOf = (states: readonly SimState[], tun: typeof tuning | undefined = tuning) => states.map((s) => soundCues(s.events, s, tun));
  const turns = (states: readonly SimState[]) =>
    states.flatMap((s, k) => soundCues(s.events, s, tuning).flatMap((c) => (c.sound === 'WhirlwindTurn' ? [{ ...c, k }] : [])));

  it('a hold sounds once as it starts to charge, at the Fighter', () => {
    const states = run(t.armTicks + 10, 30);
    const charges = cuesOf(states).flatMap((cs, k) => cs.filter((c) => c.sound === 'WhirlwindCharge').map((c) => ({ ...c, k })));
    expect(charges).toHaveLength(1);
    expect(charges[0]).toMatchObject({ fighter: 0, at: expect.any(Object) });
    expect(charges[0]!.k).toBeLessThan(5);
    expect(stockFor(charges[0]!)?.clip).toBe('whirlwind-charge');
  });

  it('an armed hold sounds once, on the Tick it arms, at the Fighter', () => {
    const states = run(t.armTicks + 10, 0);
    const armed = cuesOf(states).flatMap((cs, k) => cs.filter((c) => c.sound === 'WhirlwindArmed').map((c) => ({ ...c, k })));
    expect(armed).toHaveLength(1);
    expect(armed[0]).toMatchObject({ sound: 'WhirlwindArmed', fighter: 0, at: expect.any(Object) });
    expect(states[armed[0]!.k]!.events.some((e) => e.type === 'WhirlwindArmed')).toBe(true);
    // Armed with or without the Tuning Data (it is an event's cue), and no clip is recorded for it.
    expect(soundCues(states[armed[0]!.k]!.events).map((c) => c.sound)).toEqual(['WhirlwindArmed']);
    expect(stockFor(armed[0]!)).toBeNull();
  });

  it('a held-and-released Whirlwind whooshes once a turn, on the Ticks each begins, rising turn by turn', () => {
    const states = run(t.armTicks + 1, t.spinTicks + t.recoveryTicks + 10);
    const got = turns(states);
    const enter = states.findIndex((s) => s.fighters[0]!.action.kind === 'Whirlwind' && s.fighters[0]!.action.phase === 'Spin');
    expect(got).toHaveLength(tuning.whirlwind.turns);
    expect(got.map((c) => c.k - enter)).toEqual([0, 1, 2, 3, 4].map((n) => n * t.turnTicks));
    expect(got.map((c) => c.turn)).toEqual([0, 1, 2, 3, 4]);
    for (const c of got) expect(c).toMatchObject({ sound: 'WhirlwindTurn', fighter: 0, of: 5, at: expect.any(Object) });
    expect(stockFor(got[0]!)).toBeNull();
    // A Whirlwind makes no Swing.
    expect(states.flatMap((s) => soundCues(s.events, s, tuning)).some((c) => c.sound === 'Swing')).toBe(false);
  });

  it('letting go into the Spin cries out once, on the Tick the Spin begins, in the Fighter’s Voice', () => {
    const states = run(t.armTicks + 1, t.spinTicks + t.recoveryTicks + 10);
    const cries = cuesOf(states).flatMap((cs, k) => cs.filter((c) => c.sound === 'WhirlwindCry').map((c) => ({ ...c, k })));
    const enter = states.findIndex((s) => s.fighters[0]!.action.kind === 'Whirlwind' && s.fighters[0]!.action.phase === 'Spin');
    expect(cries).toHaveLength(1);
    expect(cries[0]).toMatchObject({ sound: 'WhirlwindCry', fighter: 0, k: enter, at: expect.any(Object) });
    // A cry is a voice line, not a stock clip: the default (male) Voice says one of its battle cries.
    expect(stockFor(cries[0]!)).toBeNull();
    expect(speechFor(cries[0]!, tuning.audio.voices)).toMatchObject({ line: 'cry', speaker: 'f0', clips: tuning.audio.voices.packs.male.cry });
    // A hold let go before it arms is no Spin, and no cry.
    expect(cuesOf(run(t.armTicks - 5, 30)).flat().some((c) => c.sound === 'WhirlwindCry')).toBe(false);
  });

  it('a longer Weapon whooshes heavier; without the Tuning Data there are no turn whooshes', () => {
    const w = (weapon: string) => turns(run(t.armTicks + 1, 10, weapon))[0]!.weight;
    expect(w('Halberd')).toBeGreaterThan(w('Arming Sword'));
    const states = run(t.armTicks + 1, t.spinTicks);
    expect(states.flatMap((s) => soundCues(s.events, s)).some((c) => c.sound === 'WhirlwindTurn')).toBe(false);
  });

  it('is a function of the states: running them again (a replay) gives the same cues', () => {
    const a = run(t.armTicks + 1, t.spinTicks + t.recoveryTicks);
    const b = run(t.armTicks + 1, t.spinTicks + t.recoveryTicks);
    expect(cuesOf(b)).toEqual(cuesOf(a));
    expect(cuesOf(a).flat().filter((c) => c.sound === 'WhirlwindArmed')).toHaveLength(1);
  });

  it('a Duel with no Whirlwind has neither cue', () => {
    const r = runDuel(tuning, { distance: 1.3, a: [...attack('Overhead', 40), ...wait(40)], b: hold(60, { block: true, direction: 'Overhead' }) });
    const all = r.states.flatMap((s) => soundCues(s.events, s, tuning));
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((c) => c.sound === 'WhirlwindArmed' || c.sound === 'WhirlwindCry' || c.sound === 'WhirlwindTurn')).toBe(false);
  });
});

describe('Disarm sounds (docs/plans/disarm.md)', () => {
  const point = { x: 0, y: 1.1, z: 0 };
  const at = { x: 0, y: 0, z: 3 };

  it('a struck Weapon clangs where it left the hand, a heavier one heavier, and one taken up again is Drawn', () => {
    const cue = (weapon: string) => {
      const s = createInitialState(tuning, 1, undefined, [weapon]);
      return soundCues([{ type: 'Disarmed', fighter: 0, by: 1, point, at }], s, tuning)[0]!;
    };
    expect(cue('Arming Sword')).toEqual({ sound: 'Disarm', fighter: 0, weight: expect.any(Number), at: point });
    const weight = (c: SoundCue) => (c.sound === 'Disarm' ? c.weight : NaN);
    expect(weight(cue('Halberd'))).toBeGreaterThan(weight(cue('Arming Sword')));
    for (const returned of [false, true]) expect(soundCues([{ type: 'WeaponRecovered', fighter: 0, returned }])).toMatchObject([{ sound: 'Draw', fighter: 0 }]);
  });

  it('it clatters once, on the Tick it lands, where it lands', () => {
    const s = createInitialState(tuning, 1, undefined, ['Arming Sword']);
    const away = { ...s, fighters: [{ ...s.fighters[0]!, lost: { from: point, at, tick: 10 } }] };
    const heard = Array.from({ length: 120 }, (_, k) => 10 + k).filter((tick) => soundCues([], { ...away, tick }, tuning).some((c) => c.sound === 'Clatter'));
    expect(heard).toHaveLength(1);
    expect((heard[0]! - 10) * TICK_SECONDS).toBeCloseTo(tuning.disarm.flightSeconds, 1);
    expect(soundCues([], { ...away, tick: heard[0]! }, tuning)).toMatchObject([{ sound: 'Clatter', point: at, at }]);
  });
});

describe('the Primed Blade (docs/plans/primed-blade.md)', () => {
  it('shimmers at the Fighter as it comes on, and is silent as it goes off', () => {
    const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }]);
    expect(soundCues([{ type: 'Primed', fighter: 0, on: true }], s, tuning)).toMatchObject([{ sound: 'WhirlwindArmed', fighter: 0, at: expect.any(Object) }]);
    expect(soundCues([{ type: 'Primed', fighter: 0, on: false }], s, tuning)).toEqual([]);
  });
});

describe('a wave (docs/plans/specials.md, Stage 6)', () => {
  const placed = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 4 }, facing: Math.PI }], ['Longsword', 'Longsword'], [0, 1]);
  const t = loadTuningData();
  const wave = (cues: readonly SoundCue[]) => cues.flatMap((c) => (c.sound === 'Wave' ? [c.of] : []));

  it('gathers as it is charged, hums while it is held and rings as it is armed; goes with a whoosh, sings as it flies, and slices where it cuts', () => {
    let now: SimState = placed;
    const heard: SoundCue[] = [];
    for (let k = 0; k < 320; k++) {
      now = step(now, [{ ...IDLE_INTENT, special: k < 90 }, IDLE_INTENT], t);
      heard.push(...soundCues(now.events, now, t));
    }
    const order = wave(heard).filter((of) => of !== 'hum');
    expect(order.slice(0, 2)).toEqual(['lit', 'sent']);
    expect(heard.filter((c) => c.sound === 'WhirlwindCharge')).toHaveLength(1);
    expect(wave(heard).indexOf('hum')).toBeGreaterThanOrEqual(0);
    expect(order.filter((of) => of === 'cut')).toHaveLength(1);
    expect(order.filter((of) => of === 'fly').length).toBeCloseTo(t.projectiles['Crescent']!.maxTicks / WAVE_SONG_TICKS, -1);
    expect(heard.filter((c) => c.sound === 'Hit')).toMatchObject([{ by: 'Edge' }]);
    expect(wave(heard).lastIndexOf('hum')).toBeLessThan(wave(heard).indexOf('sent'));
  });

  it('breaks on a Wall, softer where only a side of it does, and on a shield', () => {
    const point = { x: 0, y: 1.5, z: 3 };
    const broken = (ended: boolean) => soundCues([{ type: 'WaveBroken', kind: 'Crescent', point, direction: { x: 0, y: 0, z: 1 }, ended, ticks: 20, wave: { swing: 'Right' } }], placed, t);
    expect(broken(true)).toEqual([{ sound: 'Wave', of: 'broken', at: point }]);
    expect(broken(false)).toEqual([{ sound: 'Wave', of: 'broken', small: true, at: point }]);
    expect(soundCues([{ type: 'DaggerBlocked', thrower: 0, defender: 1, kind: 'Crescent', point }], placed, t).map((c) => c.sound)).toEqual(['Clink', 'Wave']);
  });
});
