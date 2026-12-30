import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, duelPlacements, type SimEvent, type SimState } from '../sim';
import { loadTuningData } from '../tuning';
import { WHIRL_COLOUR } from './effectColours';
import { ImpactEffects } from './impacts';
import { MAX_STRIKES, specialColour, specialMoments } from './specialBursts';

const tuning = loadTuningData();
const still = createInitialState(tuning, 1, duelPlacements(2));
const after = (tick: number, ...events: unknown[]): SimState => ({ ...still, tick, events: events as SimEvent[] });
const at = { x: 0, y: 1, z: 1 };
const spun = (over: object = {}) => ({ type: 'Hit', attacker: 0, defender: 1, zone: 'torso', damage: 20, whirlwind: true, point: at, travel: { x: 1, y: 0, z: 0 }, ...over });

describe('specialMoments', () => {
  it('an ordinary Hit makes none; a Whirlwind blow bursts in its own colour on whom it lands', () => {
    expect(specialMoments(after(1, spun({ whirlwind: undefined })), tuning)).toEqual([]);
    expect(specialMoments(after(1, spun()), tuning)).toMatchObject([{ what: 'strike', colour: WHIRL_COLOUR, fighter: 0, on: 1 }]);
  });

  it('a blow absorbed, or doing no damage, bursts nothing', () => {
    expect(specialMoments(after(1, spun({ absorbed: true }), spun({ damage: 0 })), tuning)).toEqual([]);
  });

  it('a Tick bursts so many blows at most, however many it lands', () => {
    expect(specialMoments(after(1, ...Array.from({ length: 30 }, () => spun())), tuning)).toHaveLength(MAX_STRIKES);
  });

  it('every effect goes off as it comes on, in its own colour, and not as it ends', () => {
    const effects = Object.entries(tuning.specials.specials).filter(([, s]) => s.kind === 'effect');
    expect(effects.length).toBeGreaterThan(0);
    for (const [name, special] of effects) {
      expect(specialMoments(after(1, { type: 'Effect', fighter: 0, name, on: true }), tuning)).toMatchObject([{ what: 'unleash', colour: specialColour(special) }]);
      expect(specialMoments(after(1, { type: 'Effect', fighter: 0, name, on: false }), tuning)).toEqual([]);
    }
  });

  it('a quake reaches as far as the shock that fells, no further', () => {
    const [name, special] = Object.entries(tuning.specials.specials).find(([, s]) => s.kind === 'cast' && s.shock)!;
    const [quake] = specialMoments(after(1, { type: 'Shockwave', fighter: 0, name, from: at }), tuning);
    expect(quake).toMatchObject({ what: 'quake', radius: special.kind === 'cast' && special.shock!.radius });
  });
});

describe('the bursts of Specials', () => {
  beforeEach(() => {
    // Blood paints its sprites on canvases, which there are none of here.
    const g: unknown = new Proxy(() => g, { get: () => g, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
    return () => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    };
  });

  /** The meshes a view of `scene` would draw. */
  const drawn = (scene: THREE.Scene) => {
    let n = 0;
    scene.traverseVisible((o) => {
      if (o instanceof THREE.Mesh && !(o.geometry instanceof THREE.InstancedBufferGeometry && o.geometry.instanceCount === 0) && !(o instanceof THREE.InstancedMesh && o.count === 0)) n++;
    });
    return n;
  };

  it('take a handful of draws however many go off, once a Tick, and none once they are over', () => {
    const scene = new THREE.Scene();
    const impacts = new ImpactEffects(scene, tuning);
    // (Blood on the floor would stay.)
    impacts.bloodless = () => true;
    impacts.specials.me = 0;
    const before = drawn(scene);
    const events = [...Array.from({ length: 20 }, () => spun()), { type: 'WhirlwindPhase', fighter: 0, phase: 'Spin' }];
    for (let tick = 1; tick < 20; tick++) impacts.onTick(tick, after(tick, ...events), tuning);
    impacts.update(0.01);
    // Both pools and both veils.
    expect(drawn(scene) - before).toBe(4);
    for (let k = 0; k < 400; k++) impacts.update(0.02);
    expect(drawn(scene)).toBe(before);
    impacts.dispose();
  });

  it('are gone after a jump, and a Tick replayed by a rollback bursts nothing', () => {
    const scene = new THREE.Scene();
    const impacts = new ImpactEffects(scene, tuning);
    impacts.specials.me = 0;
    const before = drawn(scene);
    const spin = { type: 'WhirlwindPhase', fighter: 0, phase: 'Spin' };
    impacts.onTick(5, after(5, spin), tuning);
    impacts.update(0.01);
    expect(drawn(scene)).toBeGreaterThan(before);
    impacts.seek(5);
    impacts.update(0.01);
    expect(drawn(scene)).toBe(before);
    impacts.onTick(5, after(5, spin), tuning);
    impacts.update(0.01);
    expect(drawn(scene)).toBe(before);
    impacts.dispose();
  });
});
