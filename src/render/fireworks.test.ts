import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { arenaOf, createInitialState, fighterPose, IDLE_INTENT, step, TICK_SECONDS, withThrowable, type SimState } from '../sim';
import { loadTuningData } from '../tuning';
import { FUSE_FROM, soundCues } from '../audio/cues';
import { shakeFor } from './cameraShake';
import { DaggerViews } from './daggerView';
import { FireworkEffects, shellSparks } from './fireworks';
import { explodes, ImpactEffects, impactBursts } from './impacts';
import { cannonHold } from './throwableLooks';

const tuning = loadTuningData();
const CANNON = 'Fireworks Cannon';
/** A state with one Fighter winding up its cannon, `ticks` in. */
function firing(): SimState {
  const s = createInitialState(tuning, 1);
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, CANNON, tuning) : f)) };
}
const drawn = (scene: THREE.Object3D): THREE.Object3D[] => {
  const out: THREE.Object3D[] = [];
  scene.traverseVisible((o) => out.push(o));
  return out;
};

afterEach(() => vi.unstubAllGlobals());

describe('a shell', () => {
  it('is many sparks of several colours, all gone within a few seconds', () => {
    const sparks = shellSparks({ x: 0, y: 1, z: 0 });
    expect(sparks.length).toBeGreaterThan(500);
    // Three shells and more fit at once.
    expect(sparks.length).toBeLessThan(2731);
    expect(new Set(sparks.map((s) => s.colour)).size).toBeGreaterThan(4);
    expect(Math.max(...sparks.map((s) => (s.delay ?? 0) + s.life))).toBeLessThan(4);
  });

  it('leaves papers that flutter down, lie on the floor, and are gone; clearing takes them at once', () => {
    const fx = new FireworkEffects(new THREE.Scene());
    fx.arena = arenaOf(tuning, createInitialState(tuning, 1).arena);
    fx.blast({ x: 0, y: 1.3, z: 0 });
    expect(fx.litter).toBeGreaterThan(20);
    for (let t = 0; t < 4; t += 0.05) fx.update(0.05);
    expect(fx.litter).toBeGreaterThan(20);
    for (let t = 0; t < 4; t += 0.05) fx.update(0.05);
    expect(fx.litter).toBe(0);
    fx.blast({ x: 0, y: 1.3, z: 0 });
    fx.clear();
    expect(fx.litter).toBe(0);
  });

  it('goes off once for each Blast, however often its Tick comes again, and sheds no blood', () => {
    // (Blood paints its droplet on a canvas, which the tests have none of.)
    const pen = new Proxy({}, { get: () => () => pen, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }), createElementNS: () => ({ addEventListener: () => {} }) });
    const impacts = new ImpactEffects(new THREE.Scene(), tuning);
    const s = createInitialState(tuning, 1);
    const events = [
      { type: 'DaggerHit' as const, kind: CANNON, thrower: 0, defender: 1, zone: 'torso' as const, point: { x: 0, y: 1, z: 0 }, damage: 40, travel: { x: 0, y: 0, z: 20 } },
      { type: 'Blast' as const, kind: CANNON, thrower: 0, point: { x: 0, y: 1, z: 0 } },
    ];
    impacts.onTick(5, { ...s, tick: 5, events });
    const once = impacts.fireworks.litter;
    expect(once).toBeGreaterThan(0);
    impacts.onTick(5, { ...s, tick: 5, events });
    expect(impacts.fireworks.litter).toBe(once);
    expect(events.map((e) => explodes(e, tuning))).toEqual([true, false]);
    expect(impactBursts({ ...s, events }, tuning)).toEqual([]);
  });
});

describe('the cannon', () => {
  it('swings down onto the shoulder to point where it aims, kicks up as it fires and settles', () => {
    expect(cannonHold(0.1, -1, 2, 0).pitch).toBeGreaterThan(1.2);
    expect(cannonHold(1, -0.2, 1, 0.1).pitch).toBeCloseTo(0.1, 6);
    expect(cannonHold(1.25, 0.05, 0.6, 0.1).pitch).toBeGreaterThan(0.3);
    expect(cannonHold(1, -0.2, 1, 0).scale).toBe(1);
    expect(cannonHold(1.85, 0.6, 0, 0).scale).toBeLessThan(0.02);
  });

  it('shows for the whole Throw, then its rocket flies and never sticks or falls', () => {
    const scene = new THREE.Scene();
    const views = new DaggerViews(scene);
    const arena = arenaOf(tuning, createInitialState(tuning, 1).arena);
    let prev = firing();
    let shown = 0;
    let throwing = 0;
    for (let n = 0; n < 260; n++) {
      const curr = step(prev, prev.fighters.map((_, i) => ({ ...IDLE_INTENT, throw: i === 0 && n === 0 })), tuning);
      views.update(prev, curr, 1, TICK_SECONDS, curr.fighters.map((f) => fighterPose(f, tuning)), arena, tuning);
      if (curr.fighters[0]!.action.kind === 'Throw') {
        throwing++;
        if (drawn(scene).filter((o) => o instanceof THREE.Mesh).length > 0) shown++;
      }
      prev = curr;
    }
    expect(throwing).toBeGreaterThan(90);
    expect(shown).toBe(throwing);
    expect(drawn(scene).filter((o) => o instanceof THREE.Mesh)).toHaveLength(0);
  });
});

describe('the sound and the shake of it', () => {
  it('spits as it is wound up, thumps, fizzes as it flies and booms once', () => {
    let s = firing();
    const heard: string[] = [];
    for (let n = 0; n < 260; n++) {
      s = step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, throw: i === 0 && n === 0 })), tuning);
      for (const c of soundCues(s.events, s, tuning)) if (c.sound === 'Firework' || c.sound === 'Throw' || c.sound === 'Ricochet' || c.sound === 'Thunk') heard.push(c.sound === 'Firework' ? c.of : c.sound);
    }
    expect(heard.filter((h, i) => h !== heard[i - 1])).toEqual(['fuse', 'Throw', 'fly', 'burst']);
    expect(heard.filter((h) => h === 'burst')).toHaveLength(1);
    expect(FUSE_FROM).toBeGreaterThan(0);
  });

  it('a rocket Blocked by a shield does not whirr away', () => {
    const s = createInitialState(tuning, 1);
    const sounds = soundCues([{ type: 'DaggerBlocked', kind: CANNON, thrower: 0, defender: 1, point: { x: 0, y: 1, z: 0 } }], s, tuning).map((c) => c.sound);
    expect(sounds).toEqual(['Clink']);
  });

  it('shakes the camera the more the nearer it is', () => {
    const shot = [{ type: 'DaggerThrown' as const, kind: CANNON, thrower: 0, kickback: true as const }];
    expect(shakeFor(shot, 0)[0]).toBeGreaterThan(0.5);
    expect(shakeFor(shot, 1)).toEqual([]);
    const at = (x: number) => shakeFor([{ type: 'Blast', kind: CANNON, thrower: 0, point: { x: 0, y: 1, z: 0 } }], 0, { x, z: 0 })[0] ?? 0;
    expect(at(1)).toBeGreaterThan(at(8));
    expect(at(8)).toBeGreaterThan(0);
    expect(at(40)).toBe(0);
  });
});
