import { describe, expect, it } from 'vitest';
import { loadTuningData, parseMotion, parseTuningData, TuningDataError, weaponMotion } from '../tuning';
import { addPoseKey, retimePoseKey, setChannel } from './motionEdit';
import { EditorSession } from './session';

const tuning = loadTuningData();

describe('EditorSession', () => {
  it('lists every Motion, Attacks, Blocks, Idle, Stagger and Sheathe alike', () => {
    expect(new EditorSession(tuning).motionNames()).toEqual([
      'Overhead',
      'Backflip',
      'BackflipLand',
      'BindCaught',
      'BindWrench',
      'BlockLeft',
      'BlockOverhead',
      'BlockRight',
      'BlockThrust',
      'CartwheelLand',
      'CartwheelLeft',
      'CartwheelRight',
      'DrawBack',
      'DrawHip',
      'Earthshaker',
      'Fall',
      'FanThrow',
      'Fleche',
      'GetUp',
      'GetUpWall',
      'GroundStomp',
      'HookHeldLift',
      'HookHeldThrow',
      'HookLift',
      'HookReach',
      'HookThrow',
      'HurlHeldCarry',
      'HurlHeldLift',
      'HurlHeldThrow',
      'HurlLift',
      'HurlReach',
      'HurlThrow',
      'Idle',
      'Kick',
      'Knockdown',
      'KnockdownWall',
      'Land',
      'LandSoft',
      'Left',
      'Punch',
      'RearStab',
      'Recoil',
      'RecoveryRollBack',
      'RecoveryRollLeft',
      'RecoveryRollRight',
      'Right',
      'SheatheBack',
      'SheathedIdle',
      'SheathedRun',
      'SheatheHip',
      'Stagger',
      'StaggerDisarmed',
      'StaggerLeft',
      'StaggerOverhead',
      'StaggerRight',
      'StaggerThrust',
      'Stomp',
      'SuplexHeldCarry',
      'SuplexHeldLift',
      'SuplexHeldThrow',
      'SuplexLift',
      'SuplexReach',
      'SuplexThrow',
      'Throw',
      'ThrowBoulder',
      'ThrowCannon',
      'ThrowFuma',
      'ThrowHook',
      'ThrowSpear',
      'Thrust',
      'WhirlwindHoldLeft',
      'WhirlwindHoldRight',
      'WhirlwindLowLeft',
      'WhirlwindLowRight',
      'WhirlwindSpinLeft',
      'WhirlwindSpinRight',
    ]);
  });

  it('saves every repo Motion unchanged when nothing was edited', () => {
    const session = new EditorSession(tuning);
    for (const name of session.motionNames()) {
      const file = session.motionFile(name);
      expect(file.fileName).toBe(`${name.toLowerCase()}.json`);
      expect(parseMotion(JSON.parse(file.text))).toEqual(tuning.motions[name]);
    }
  });

  it('round-trips an edited Motion through the saved JSON and validation', () => {
    const session = new EditorSession(tuning);
    const d = session.draft('Left');
    const k = addPoseKey(d, 0.5, tuning.skeleton);
    d.poseKeys[k]!.ease = 'step';
    d.poseKeys[k]!.rightHand!.position.y = 1.62;
    setChannel(d, k, 'leftFoot', true, tuning.skeleton);
    const moved = retimePoseKey(d, k, 0.48);
    const file = session.motionFile('Left');
    const reloaded = parseMotion(JSON.parse(file.text));
    expect(reloaded).toEqual(session.tuning.motions.Left);
    expect(reloaded.poseKeys[moved]).toMatchObject({ time: 0.48, ease: 'step', rightHand: { position: { y: 1.62 } } });
    expect(reloaded.poseKeys[moved]!.leftFoot).toBeDefined();
    // The live Tuning Data now plays the edit.
    expect(session.tuning.motions.Left!.poseKeys).toHaveLength(tuning.motions.Left!.poseKeys.length + 1);
  });

  it('refuses to save a draft that fails validation, naming the problem', () => {
    const session = new EditorSession(tuning);
    session.draft('Thrust').duration = 0.2; // shorter than its Pose Keys
    expect(() => session.motionFile('Thrust')).toThrow(TuningDataError);
    expect(() => session.motionFile('Thrust')).toThrow(/^motions\/Thrust\..* must be within 0\.\.duration \(0\.2\)/);
    expect(session.tuning.motions.Thrust).toBe(tuning.motions.Thrust);
  });

  it('gives a Weapon another Special, live and in its file, and refuses one it cannot have', () => {
    const session = new EditorSession(tuning);
    const d = session.draftWeapon('Halberd');
    d.special = 'Primed Blade';
    session.commitWeapon('Halberd');
    expect(session.tuning.weapons.Halberd!.special).toBe('Primed Blade');
    expect(JSON.parse(session.weaponFile('Halberd').text).special).toBe('Primed Blade');
    d.special = 'Nope';
    expect(() => session.commitWeapon('Halberd')).toThrow(/weapons\/Halberd\.special must be one of/);
    expect(session.tuning.weapons.Halberd!.special).toBe('Primed Blade');
    delete d.special;
    session.commitWeapon('Halberd');
    expect('special' in session.tuning.weapons.Halberd!).toBe(false);
  });
});

describe('EditorSession Motion overrides', () => {
  it("creates a Weapon's override from the default in one step, edits it apart from the default, and saves it to its own folder", () => {
    const session = new EditorSession(tuning);
    expect(session.hasOverride('Rapier', 'Right')).toBe(false);
    session.createOverride('Rapier', 'Right');
    expect(session.hasOverride('Rapier', 'Right')).toBe(true);
    expect(weaponMotion(session.tuning, 'Rapier', 'Right')).toEqual(tuning.motions.Right);

    session.draft('Right', 'Rapier').duration = 1.4;
    const file = session.motionFile('Right', 'Rapier');
    expect(file.fileName).toBe('right.json');
    expect(file.path).toBe('data/motions/rapier/right.json');
    expect(weaponMotion(session.tuning, 'Rapier', 'Right')!.duration).toBe(1.4);
    // The default and every other Weapon are untouched.
    expect(session.tuning.motions.Right).toBe(tuning.motions.Right);
    expect(weaponMotion(session.tuning, 'Longsword', 'Right')).toBe(tuning.motionOverrides.Longsword!.Right);
    // The saved file reloads to the live override.
    const reloaded = parseTuningData({
      ...session.tuning,
      weapons: Object.values(session.tuning.weapons),
      motions: Object.values(session.tuning.motions),
      // The repo's own overrides, and this one saved alongside them.
      motionOverrides: {
        ...Object.fromEntries(Object.entries(tuning.motionOverrides).map(([w, own]) => [w, Object.values(own)])),
        Rapier: [...Object.values(tuning.motionOverrides.Rapier ?? {}), JSON.parse(file.text)],
      },
    });
    expect(reloaded.motionOverrides).toEqual(session.tuning.motionOverrides);
  });

  it('saves an unchanged override as the default it was copied from', () => {
    const session = new EditorSession(tuning);
    session.createOverride('Rapier', 'Right');
    expect(session.motionFile('Right', 'Rapier').text).toBe(session.motionFile('Right').text);
  });

  it('refuses to save an override that drops a marker its Action needs', () => {
    const session = new EditorSession(tuning);
    session.createOverride('Rapier', 'Right');
    delete session.draft('Right', 'Rapier').markers.windUpEnd;
    expect(() => session.motionFile('Right', 'Rapier')).toThrow(/^motionOverrides\/Rapier\/Right\.markers\.windUpEnd is required/);
  });

  it('removing an override falls back to the default', () => {
    const session = new EditorSession(tuning);
    session.createOverride('Halberd', 'BindCaught');
    session.draft('BindCaught', 'Halberd').duration = 3;
    session.commit('BindCaught', 'Halberd');
    expect(session.removeOverride('Halberd', 'BindCaught')).toBe('data/motions/halberd/bindcaught.json');
    expect(session.hasOverride('Halberd', 'BindCaught')).toBe(false);
    expect(weaponMotion(session.tuning, 'Halberd', 'BindCaught')).toBe(tuning.motions.BindCaught);
    expect(session.tuning.motionOverrides).toEqual(tuning.motionOverrides);
    // A fresh override starts from the default again, not the dropped edit.
    session.createOverride('Halberd', 'BindCaught');
    expect(session.draft('BindCaught', 'Halberd').duration).toBe(tuning.motions.BindCaught!.duration);
  });
});
