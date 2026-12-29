import { describe, expect, it } from 'vitest';
import {
  defaultWeaponName,
  loadTuningData,
  NO_HEAVY_BLOW,
  UNIT_TEMPO,
  parseTuningData,
  parseWeapon,
  serializeWeapon,
  spinUpChargeTicks,
  spinUpSpeed,
  tuningDataHash,
  TuningDataError,
  weaponFileName,
  weaponMotion,
  withWeapon,
  type TuningData,
} from './index';

const tuning = loadTuningData();

/** `tuning` as raw data with some fields replaced, for parseTuningData. */
const raw = (t: TuningData, patch: Record<string, unknown> = {}) => ({
  ...t,
  weapons: Object.values(t.weapons),
  motions: Object.values(t.motions),
  motionOverrides: Object.fromEntries(Object.entries(t.motionOverrides).map(([w, m]) => [w, Object.values(m)])),
  ...patch,
});

const halberd = (patch: Record<string, unknown>) => ({ ...tuning.weapons.Halberd!, ...patch });

describe('Weapon roster', () => {
  it('loads every Weapon from data/weapons/, the Arming Sword first (the default)', () => {
    expect(Object.keys(tuning.weapons)).toEqual(['Arming Sword', 'Dagger', 'Flail', 'Halberd', 'Longsword', 'Quarterstaff', 'Rapier', 'Sledge Hammer', 'Sword and Shield', 'Twin Swords']);
    expect(defaultWeaponName(tuning)).toBe('Arming Sword');
    expect(tuning.weapons['Arming Sword']).toMatchObject({ grip: 'oneHanded', length: 0.9, damage: 22, speed: 30, gripLength: 0.12, head: 0.9, look: 'sword' });
    expect(tuning.weapons['Arming Sword']!.offHandGrip).toBeUndefined();
    expect(tuning.weapons.Longsword).toMatchObject({ grip: 'twoHanded', length: 1, damage: 28, speed: 29, gripLength: 0.28, offHandGrip: { along: 0.14 } });
    expect(tuning.weapons.Halberd).toMatchObject({ grip: 'twoHanded', length: 1.5, gripLength: 0.8, offHandGrip: { along: 0.45 }, head: 0.35, shaftDamage: 0.3, look: 'polearm' });
    expect(tuning.weapons['Sledge Hammer']).toMatchObject({ grip: 'twoHanded', look: 'hammer', heavyBlow: { speed: 0.77 } });
    expect(tuning.weapons.Quarterstaff).toMatchObject({ grip: 'twoHanded', length: 1.5, head: 1.5, damage: 20, look: 'staff', cuts: false, heavyBlow: { speed: 0.39, legSweep: true } });
    expect(tuning.weapons.Quarterstaff!.tempo).toEqual(UNIT_TEMPO);
    expect(tuning.weapons.Dagger).toMatchObject({ grip: 'oneHanded', length: 0.45, head: 0.45, damage: 29, look: 'dagger', tempo: { windUp: 0.75, release: 0.75, recovery: 0.75 }, blockImpact: { dealt: 0.7, taken: 1.3, breakAt: 2.1 }, sheathe: { slot: 'hip' } });
    expect(tuning.weapons.Dagger!.heavyBlow).toEqual(NO_HEAVY_BLOW);
    expect(tuning.weapons.Rapier).toMatchObject({ grip: 'oneHanded', look: 'rapier', attacks: ['Overhead', 'Thrust'], cuts: false, lunge: { distance: 1.2, ticks: 14 }, riposte: { seconds: 0.5, windUp: 0.5 } });
    expect(parseWeapon(JSON.parse(serializeWeapon(tuning.weapons.Rapier!)))).toEqual(tuning.weapons.Rapier);
    // Only the Dagger, the Rapier and the shield have a Block Break.
    expect(Object.values(tuning.weapons).filter((w) => w.blockImpact.breakAt > 0).map((w) => w.name)).toEqual(['Dagger', 'Rapier', 'Sword and Shield']);
  });

  it('the Flail Attacks Overhead, Left and Right, writes them to its file and reads them back; the others but the Rapier list none', () => {
    const flail = tuning.weapons.Flail!;
    expect(flail).toMatchObject({ grip: 'twoHanded', look: 'flail', chain: 0.87, attacks: ['Overhead', 'Left', 'Right'], cuts: true });
    expect(JSON.parse(serializeWeapon(flail)).attacks).toEqual(['Overhead', 'Left', 'Right']);
    expect(parseWeapon(JSON.parse(serializeWeapon(flail)))).toEqual(flail);
    for (const w of Object.values(tuning.weapons).filter((w) => w !== flail && w.name !== 'Rapier')) {
      expect(w.attacks, w.name).toBeUndefined();
      expect(w.chain, w.name).toBeUndefined();
      expect(JSON.parse(serializeWeapon(w)).attacks, w.name).toBeUndefined();
    }
    // All four listed reads as none listed; any order reads in the roster's Direction order.
    expect(parseWeapon(halberd({ attacks: ['Thrust', 'Right', 'Left', 'Overhead'] })).attacks).toBeUndefined();
    expect(parseWeapon(halberd({ attacks: ['Right', 'Overhead'] })).attacks).toEqual(['Overhead', 'Right']);
    expect(() => parseWeapon(halberd({ attacks: ['Left', 'Right'] }))).toThrow(/^weapons\/Halberd\.attacks must include Overhead/);
    expect(() => parseWeapon(halberd({ attacks: ['Overhead', 'Overhead'] }))).toThrow(/^weapons\/Halberd\.attacks must list distinct Directions/);
    expect(() => parseWeapon(halberd({ attacks: ['Overhead', 'Up'] }))).toThrow(/^weapons\/Halberd\.attacks/);
    // Kept (and drawn only once the look is flail), so turning a look in the Editor never strands a draft.
    expect(parseWeapon(halberd({ chain: 0.3 })).chain).toBe(0.3);
    expect(() => parseWeapon({ ...flail, chain: 1.3 })).toThrow(/^weapons\/Flail\.chain plus head must be shorter than length/);
  });

  it('only the Flail has a Spin-up: parsed, validated, written to its file and read back', () => {
    const flail = tuning.weapons.Flail!;
    expect(flail.spinUp).toEqual({ seconds: 1.5, from: 0.7, to: 1.4 });
    expect(JSON.parse(serializeWeapon(flail)).spinUp).toEqual({ seconds: 1.5, from: 0.7, to: 1.4 });
    for (const w of Object.values(tuning.weapons).filter((w) => w !== flail)) {
      expect(w.spinUp, w.name).toBeUndefined();
      expect('spinUp' in JSON.parse(serializeWeapon(w)), w.name).toBe(false);
    }
    expect(parseWeapon(halberd({ spinUp: { seconds: 1, from: 1, to: 1 } })).spinUp).toEqual({ seconds: 1, from: 1, to: 1 });
    expect(() => parseWeapon(halberd({ spinUp: { seconds: 0, from: 0.7, to: 1.4 } }))).toThrow(/^weapons\/Halberd\.spinUp\.seconds/);
    expect(() => parseWeapon(halberd({ spinUp: { seconds: 1, from: 0, to: 1.4 } }))).toThrow(/^weapons\/Halberd\.spinUp\.from/);
    expect(() => parseWeapon(halberd({ spinUp: { seconds: 1, from: 1.5, to: 1.4 } }))).toThrow(/^weapons\/Halberd\.spinUp\.to must be >= from/);
    expect(() => parseWeapon(halberd({ spinUp: 2 }))).toThrow(/^weapons\/Halberd\.spinUp/);
  });

  it('spinUpSpeed: 1 without a Spin-up; from `from` at no charge to `to` at full, holding there', () => {
    const flail = tuning.weapons.Flail!;
    const full = Math.round(1.5 * 60);
    expect(spinUpSpeed(tuning.weapons.Longsword!, 500)).toBe(1);
    expect(spinUpSpeed(flail, 0)).toBe(0.7);
    expect(spinUpSpeed(flail, full / 2)).toBeCloseTo(1.05, 12);
    expect(spinUpSpeed(flail, full)).toBe(1.4);
    expect(spinUpSpeed(flail, full * 3)).toBe(1.4);
    expect(spinUpChargeTicks(flail)).toBe(full);
    expect(spinUpChargeTicks(tuning.weapons.Longsword!)).toBe(0);
  });

  it('only the Sword and Shield has a shield, which it writes to its file and reads back; the others write none', () => {
    expect(Object.values(tuning.weapons).filter((w) => w.shield).map((w) => w.name)).toEqual(['Sword and Shield']);
    const shielded = tuning.weapons['Sword and Shield']!;
    expect(shielded).toMatchObject({ grip: 'oneHanded', length: 0.8, damage: 22, look: 'sword', shield: { radius: 0.3, thickness: 0.04, along: 0.1, standoff: 0.04, raiseSeconds: 0.05 } });
    expect(JSON.parse(serializeWeapon(shielded)).shield).toEqual(shielded.shield);
    expect(parseWeapon(JSON.parse(serializeWeapon(shielded)))).toEqual(shielded);
    expect(JSON.parse(serializeWeapon(tuning.weapons['Arming Sword']!)).shield).toBeUndefined();
  });

  it('refuses a shield on a two-handed Weapon, and a bad shield, naming the path', () => {
    const shield = { radius: 0.3, thickness: 0.04, along: 0.1, standoff: 0.04, raiseSeconds: 0.15 };
    expect(() => parseWeapon(halberd({ shield }))).toThrow(/^weapons\/Halberd\.shield is only for a one-handed Weapon/);
    const sword = (patch: Record<string, unknown>) => ({ ...tuning.weapons['Sword and Shield']!, shield: { ...shield, ...patch } });
    expect(() => parseWeapon(sword({ radius: 0 }))).toThrow(/^weapons\/Sword and Shield\.shield\.radius/);
    expect(() => parseWeapon(sword({ along: -0.1 }))).toThrow(/^weapons\/Sword and Shield\.shield\.along/);
  });

  it('names each Weapon file after its Weapon', () => {
    expect(weaponFileName('Arming Sword')).toBe('arming-sword.json');
    expect(weaponFileName('Halberd')).toBe('halberd.json');
  });

  it('fills in the optional fields: a sword is all Head, full shaft damage, Block Impact ×1, drawn as a sword', () => {
    const sheathe = { slot: 'hip', offset: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
    const w = parseWeapon({ name: 'Dagger', grip: 'oneHanded', length: 0.3, damage: 15, speed: 20, gripLength: 0.1, sheathe });
    expect(w).toMatchObject({ head: 0.3, shaftDamage: 1, blockImpact: { dealt: 1, taken: 1 }, heavyBlow: NO_HEAVY_BLOW, tempo: UNIT_TEMPO, look: 'sword' });
    expect(JSON.parse(serializeWeapon(w)).heavyBlow).toBeUndefined();
    expect(parseWeapon(JSON.parse(serializeWeapon(w)))).toEqual(w);
  });

  it('every Weapon cuts but the Quarterstaff, the Rapier and the Sledge Hammer, which write `cuts: false` to its file and reads it back', () => {
    expect(Object.values(tuning.weapons).filter((w) => !w.cuts).map((w) => w.name)).toEqual(['Quarterstaff', 'Rapier', 'Sledge Hammer']);
    const hammer = tuning.weapons['Sledge Hammer']!;
    expect(JSON.parse(serializeWeapon(hammer)).cuts).toBe(false);
    expect(JSON.parse(serializeWeapon(tuning.weapons.Halberd!)).cuts).toBeUndefined();
    expect(parseWeapon(JSON.parse(serializeWeapon(hammer)))).toEqual(hammer);
    expect(() => parseWeapon(halberd({ cuts: 'yes' }))).toThrow(/^weapons\/Halberd\.cuts must be true or false/);
  });

  it('refuses invalid Weapons, naming the full path', () => {
    const { offHandGrip: _grip, ...noGrip } = tuning.weapons.Halberd!;
    expect(() => parseTuningData(raw(tuning, { weapons: [noGrip] }))).toThrow(/^weapons\/Halberd\.offHandGrip is required for a two-handed Weapon/);
    expect(() => parseWeapon(halberd({ offHandGrip: { along: 0.9, around: 0, radial: 0 } }))).toThrow(
      /^weapons\/Halberd\.offHandGrip\.along must be within 0\.\.gripLength \(0\.8\)/,
    );
    expect(() => parseWeapon(halberd({ head: 1.6 }))).toThrow(/^weapons\/Halberd\.head must be at most length \(1\.5\)/);
    expect(() => parseWeapon(halberd({ shaftDamage: 1.2 }))).toThrow(/^weapons\/Halberd\.shaftDamage must be between 0 and 1/);
    expect(() => parseWeapon(halberd({ shaftDamage: -0.1 }))).toThrow(/^weapons\/Halberd\.shaftDamage/);
    expect(() => parseWeapon({ ...tuning.weapons['Arming Sword']!, offHandGrip: { along: 0, around: 0, radial: 0 } })).toThrow(
      /^weapons\/Arming Sword\.offHandGrip is only for a two-handed Weapon/,
    );
    expect(() => parseWeapon(halberd({ grip: 'threeHanded' }))).toThrow(/^weapons\/Halberd\.grip must be one of oneHanded, twoHanded/);
    expect(() => parseWeapon(halberd({ look: 'axe' }))).toThrow(/^weapons\/Halberd\.look/);
    expect(() => parseWeapon(halberd({ blockImpact: { dealt: 0, taken: 1 } }))).toThrow(/^weapons\/Halberd\.blockImpact\.dealt/);
    const heavy = tuning.weapons.Halberd!.heavyBlow;
    expect(() => parseWeapon(halberd({ heavyBlow: { ...heavy, speed: -1 } }))).toThrow(/^weapons\/Halberd\.heavyBlow\.speed must be >= 0/);
    expect(() => parseWeapon(halberd({ heavyBlow: { ...heavy, blockSlideTicks: 2.5 } }))).toThrow(/^weapons\/Halberd\.heavyBlow\.blockSlideTicks must be a whole number/);
    expect(() => parseWeapon(halberd({ heavyBlow: { ...heavy, knockdownSlideTicks: 0 } }))).toThrow(/^weapons\/Halberd\.heavyBlow\.knockdownSlideTicks/);
    expect(() => parseWeapon(halberd({ tempo: { windUp: 0, release: 1, recovery: 1 } }))).toThrow(/^weapons\/Halberd\.tempo\.windUp/);
    expect(() => parseWeapon(halberd({ tempo: { windUp: 1, release: 1 } }))).toThrow(/^weapons\/Halberd\.tempo\.recovery/);
    const sheathe = tuning.weapons.Halberd!.sheathe;
    expect(() => parseWeapon(halberd({ sheathe: undefined }))).toThrow(/^weapons\/Halberd\.sheathe is required/);
    expect(() => parseWeapon(halberd({ sheathe: { ...sheathe, slot: 'belt' } }))).toThrow(/^weapons\/Halberd\.sheathe\.slot must be one of hip, back/);
    expect(() => parseWeapon(halberd({ sheathe: { ...sheathe, offset: { x: 0, y: 0 } } }))).toThrow(/^weapons\/Halberd\.sheathe\.offset\.z/);
    expect(() => parseWeapon(halberd({ sheathe: { ...sheathe, rotation: undefined } }))).toThrow(/^weapons\/Halberd\.sheathe\.rotation/);
    expect(parseWeapon(JSON.parse(serializeWeapon(tuning.weapons.Halberd!)))).toEqual(tuning.weapons.Halberd);
    expect(() => parseTuningData(raw(tuning, { weapons: [] }))).toThrow(TuningDataError);
    expect(() => parseTuningData(raw(tuning, { weapons: [tuning.weapons.Halberd, tuning.weapons.Halberd] }))).toThrow(/duplicate Weapon name "Halberd"/);
  });
});

describe('Motion overrides', () => {
  const overhead = tuning.motions.Overhead!;

  it('a Weapon plays its override of a Motion, every other Weapon the default', () => {
    const slow = { ...overhead, duration: overhead.duration + 0.2 };
    const t = parseTuningData(raw(tuning, { motionOverrides: { Halberd: [slow] } }));
    expect(weaponMotion(t, 'Halberd', 'Overhead')).toEqual(slow);
    expect(weaponMotion(t, 'Longsword', 'Overhead')).toBe(t.motions.Overhead);
    expect(weaponMotion(t, 'Halberd', 'Idle')).toBe(t.motions.Idle);
  });

  it('refuses an override missing a marker its Action needs, one with no default, and one for a Weapon not in the roster', () => {
    const { releaseEnd: _end, ...markers } = overhead.markers;
    expect(() => parseTuningData(raw(tuning, { motionOverrides: { Halberd: [{ ...overhead, markers }] } }))).toThrow(
      /^motionOverrides\/Halberd\/Overhead\.markers\.releaseEnd is required/,
    );
    expect(() => parseTuningData(raw(tuning, { motionOverrides: { Halberd: [{ ...overhead, name: 'Pirouette' }] } }))).toThrow(
      /no default Motion "Pirouette"/,
    );
    expect(() => parseTuningData(raw(tuning, { motionOverrides: { Pike: [overhead] } }))).toThrow(/no Weapon "Pike"/);
  });

  it('validates an override like any Motion', () => {
    expect(() => parseTuningData(raw(tuning, { motionOverrides: { Halberd: [{ ...overhead, duration: -1 }] } }))).toThrow(/motions\/Overhead\.duration/);
  });
});

describe('Tuning Data hash and the roster', () => {
  it('changes when any Weapon or Motion override changes', () => {
    const base = tuningDataHash(tuning);
    expect(tuningDataHash(withWeapon(tuning, { gripLength: 0.81 }, 'Halberd'))).not.toBe(base);
    expect(tuningDataHash(withWeapon(tuning, { offHandGrip: { along: 0.15, around: 0, radial: 0 } }, 'Longsword'))).not.toBe(base);
    expect(tuningDataHash(withWeapon(tuning, { look: 'polearm' }))).not.toBe(base);
    const overridden = { ...tuning, motionOverrides: { Halberd: { Overhead: tuning.motions.Overhead! } } };
    expect(tuningDataHash(overridden)).not.toBe(base);
    const retimed = { ...tuning, motionOverrides: { Halberd: { Overhead: { ...tuning.motions.Overhead!, duration: 2 } } } };
    expect(tuningDataHash(retimed)).not.toBe(tuningDataHash(overridden));
  });
});

describe('Weapon loot (docs/plans/loot-rarity.md)', () => {
  it('gives every roster Weapon its effects from the plan', () => {
    const effects = Object.fromEntries(Object.values(tuning.weapons).map((w) => [w.name, w.loot?.effects]));
    expect(effects).toEqual({
      'Arming Sword': { blockImpactTaken: 0.85 },
      Dagger: { daggerDamage: 1.25, daggers: 1 },
      Flail: { heavyDamage: 1.2 },
      Halberd: { heavyDamage: 1.15 },
      Longsword: { damage: 1.1 },
      Quarterstaff: { kickDamage: 1.3 },
      Rapier: { windUp: 0.93 },
      'Sledge Hammer': { heavyDamage: 1.25 },
      'Sword and Shield': { blockImpactTaken: 0.75 },
      'Twin Swords': { windUp: 0.92 },
    });
  });

  it('writes loot last and reads it back', () => {
    const dagger = tuning.weapons.Dagger!;
    const out = JSON.parse(serializeWeapon(dagger));
    expect(Object.keys(out).at(-1)).toBe('loot');
    expect(out.loot).toEqual({ effects: { daggerDamage: 1.25, daggers: 1 } });
    for (const w of Object.values(tuning.weapons)) expect(parseWeapon(JSON.parse(serializeWeapon(w))), w.name).toEqual(w);
  });

  it('refuses a bad effect and an unknown key', () => {
    expect(() => parseWeapon(halberd({ loot: { effects: { daggers: 1.5 } } }))).toThrow(/^weapons\/Halberd\.loot\.effects\.daggers must be a whole number/);
    expect(() => parseWeapon(halberd({ loot: { effects: { speed: 2 } } }))).toThrow(/^weapons\/Halberd\.loot\.effects: unknown effect "speed"/);
    expect(() => parseWeapon(halberd({ loot: { effects: { damage: 1.1 }, rarity: 'Rare' } }))).toThrow(/^weapons\/Halberd\.loot: unknown key "rarity"/);
  });

  it('parses an empty loot to no loot, and writes none', () => {
    for (const loot of [{}, { effects: {} }]) {
      const w = parseWeapon({ ...JSON.parse(serializeWeapon(tuning.weapons.Halberd!)), loot });
      expect(w.loot).toBeUndefined();
      expect('loot' in JSON.parse(serializeWeapon(w))).toBe(false);
    }
  });

  it('accepts any good-below-1 effect above 0: scaled by Grade it falls geometrically and never reaches 0 (docs/plans/item-grades.md, Stage 2)', () => {
    const armingSword = { ...tuning.weapons['Arming Sword']!, loot: { effects: { blockImpactTaken: 0.4 } } };
    expect(parseTuningData(raw(tuning, { weapons: [armingSword, ...Object.values(tuning.weapons).slice(1)] })).weapons['Arming Sword']!.loot!.effects).toEqual({ blockImpactTaken: 0.4 });
  });
});
