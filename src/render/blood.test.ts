import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTuningData, sizedTuning, withWeapon } from '../tuning';
import { attack, runDuel, createInitialState, duelPlacements, fighterPose, type SkeletonPose } from '../sim';
import { BloodEffects, crowdedSlot, patchOf, PATCH_STAINS, bloodSpurts, KILL_STAINS, keptStains, RUN_SECONDS, SPLAT_SECONDS, stainShape, PULSE_SECONDS, STUMP_BLEED_SECONDS, stumpGush, stumpPulses, stumpSpurts } from './blood';
import { severing } from './dismember';

const tuning = loadTuningData();

describe('bloodSpurts', () => {
  it('a Hit sprays from the wound, away from the attacker', () => {
    const run = runDuel(tuning, { distance: 1.2, a: attack('Overhead'), b: [] });
    const hit = run.states.flatMap((s) => s.events).find((e) => e.type === 'Hit')!;
    const spurts = run.states.flatMap((s) => bloodSpurts(s));
    expect(spurts).toHaveLength(1);
    const [s] = spurts;
    expect(s!.point).toEqual(hit.point);
    expect(Math.hypot(s!.dir.x, s!.dir.z)).toBeCloseTo(1);
    // Fighter 0 attacks fighter 1 from the other side: the spray points from 0 towards 1.
    const f = run.states.at(-1)!.fighters;
    const away = { x: f[1]!.position.x - f[0]!.position.x, z: f[1]!.position.z - f[0]!.position.z };
    expect(s!.dir.x * away.x + s!.dir.z * away.z).toBeGreaterThan(0);
  });

  it('a Heavy Blow sprays at full strength', () => {
    const run = runDuel(tuning, { distance: 1.4, weapons: ['Sledge Hammer', 'Arming Sword'], a: attack('Overhead'), b: [] });
    expect(run.states.flatMap((s) => bloodSpurts(s)).map((s) => s.strength)).toEqual([1]);
  });

  it('a Hit that does not kill leaves one stain, the killing Hit KILL_STAINS', () => {
    const fighters = createInitialState(tuning, 1, duelPlacements(1.3)).fighters;
    const point = { x: 0, y: 1.4, z: 0.6 };
    const events = [{ type: 'Hit', attacker: 0, defender: 1, direction: 'Overhead', zone: 'torso', point, bladeSpeed: 5, head: true, heavy: false, damage: 5 }] as const;
    expect(bloodSpurts({ fighters, events: [...events] })[0]!.stains).toBe(1);
    const dead = fighters.map((f, i) => (i === 1 ? { ...f, hp: 0 } : f));
    expect(bloodSpurts({ fighters: dead, events: [...events] })[0]!.stains).toBe(KILL_STAINS);
  });

  it('a Block, a Chamber or no event sprays nothing', () => {
    const fighters = createInitialState(tuning, 1, duelPlacements(1.3)).fighters;
    const point = { x: 0, y: 1.4, z: 0.6 };
    expect(bloodSpurts({ fighters, events: [{ type: 'Chamber', chamberer: 1, attacker: 0, direction: 'Overhead', point }] })).toEqual([]);
    expect(bloodSpurts({ fighters, events: [] })).toEqual([]);
  });
});

describe('stainShape', () => {
  it('a floor stain splats out from small, overshoots, and settles at its size', () => {
    expect(stainShape(false, 0, 1).width).toBeLessThan(0.5);
    const peak = Math.max(...Array.from({ length: 20 }, (_, k) => stainShape(false, (k / 20) * SPLAT_SECONDS, 1).width));
    expect(peak).toBeGreaterThan(1);
    expect(stainShape(false, SPLAT_SECONDS, 1)).toEqual({ width: 1, height: 1, drop: 0 });
    expect(stainShape(false, 10, 1)).toEqual({ width: 1, height: 1, drop: 0 });
  });

  it('a wall stain runs down, its top edge staying put, slowing as it goes', () => {
    expect(stainShape(true, 0, 0.8)).toEqual({ width: 1, height: 1, drop: 0 });
    const end = stainShape(true, RUN_SECONDS, 0.8);
    expect(end.height).toBeCloseTo(1.8);
    // Top edge: centre raised by half the height, minus the drop, stays at the laid half-size.
    for (const t of [0.2, 0.7, RUN_SECONDS]) {
      const s = stainShape(true, t, 0.8);
      expect(s.height / 2 - s.drop).toBeCloseTo(0.5);
    }
    const early = stainShape(true, RUN_SECONDS / 4, 0.8).height - 1;
    expect(early).toBeGreaterThan(0.8 / 2);
    expect(stainShape(true, 99, 0.8)).toEqual(end);
  });
});

describe('stumpSpurts', () => {
  const deadly = Object.keys(tuning.weapons).reduce((t, name) => withWeapon(t, { damage: 10_000 }, name), tuning);
  const kill = (weapon: string, direction: 'Left' | 'Right' | 'Overhead' | 'Thrust') =>
    runDuel(deadly, { placements: duelPlacements(1.3), weapons: [weapon, 'Arming Sword'], a: attack(direction), b: [] });

  it('a cutting kill sprays from both cut ends of every severed bone, on the Death’s Tick only, at full strength', () => {
    const run = kill('Arming Sword', 'Left');
    const at = run.states.findIndex((s) => s.fighters[1]!.death);
    const fallen = run.states[at]!.fighters[1]!;
    const severed = severing(fighterPose(fallen, deadly), fallen.death!.blow, sizedTuning(deadly, fallen.size));
    expect(severed.length).toBeGreaterThan(0);
    const spurts = stumpSpurts(run.states[at]!, deadly);
    expect(spurts).toHaveLength(2 * severed.length);
    severed.forEach((s, k) => {
      for (const side of [0, 1]) {
        const spurt = spurts[2 * k + side]!;
        expect(spurt.point).toEqual(s.at);
        expect(spurt.strength).toBe(1);
        expect(spurt.floorY).toBe(fallen.y);
        expect(Math.hypot(spurt.dir.x, spurt.dir.z)).toBeCloseTo(1);
        expect(Math.abs(spurt.rise!)).toBeLessThanOrEqual(1);
      }
      // The two ends of a cut spray away from each other: each out of its own piece, across the cut.
      const [a, b] = [spurts[2 * k]!, spurts[2 * k + 1]!];
      const out = (p: typeof a) => {
        const flat = Math.sqrt(1 - p.rise! ** 2);
        return { x: p.dir.x * flat, y: p.rise!, z: p.dir.z * flat };
      };
      const [u, v] = [out(a), out(b)];
      expect(u.x * v.x + u.y * v.y + u.z * v.z).toBeLessThan(0);
      // The end on the bone's first joint's side sprays toward its second joint.
      const pose = fighterPose(fallen, deadly);
      const [j0, j1] = [pose.joints[s.bone[0]], pose.joints[s.bone[1]]];
      const along = (j1.x - j0.x) * s.normal.x + (j1.y - j0.y) * s.normal.y + (j1.z - j0.z) * s.normal.z;
      const toward = Math.sign(along);
      const n = { x: s.normal.x * toward, y: s.normal.y * toward, z: s.normal.z * toward };
      expect(u.x * n.x + u.y * n.y + u.z * n.z).toBeGreaterThan(0);
      expect(v.x * n.x + v.y * n.y + v.z * n.z).toBeLessThan(0);
    });
    // Not before the Death, nor after it.
    expect(stumpSpurts(run.states[at - 1]!, deadly)).toEqual([]);
    expect(stumpSpurts(run.states[at + 1]!, deadly)).toEqual([]);
    expect(stumpSpurts(run.states[at]!, deadly)).toEqual(spurts);
  });

  it('a kill that does not cut sprays nothing from stumps: a Thrust, a Sledge Hammer, a Fall', () => {
    for (const [weapon, direction] of [['Arming Sword', 'Thrust'], ['Sledge Hammer', 'Overhead']] as const) {
      const run = kill(weapon, direction);
      expect(run.states.some((s) => s.fighters[1]!.death)).toBe(true);
      expect(run.states.flatMap((s) => stumpSpurts(s, deadly)), `${weapon} ${direction}`).toEqual([]);
    }
    const fighters = createInitialState(tuning, 1, duelPlacements(1.3)).fighters;
    expect(stumpSpurts({ tick: 0, fighters }, tuning)).toEqual([]);
    const fell = fighters.map((f, i) => (i === 1 ? { ...f, hp: 0, death: { tick: 7, cause: 'Fall' as const, blow: null } } : f));
    expect(stumpSpurts({ tick: 7, fighters: fell }, tuning)).toEqual([]);
  });
});

describe('stumpPulses', () => {
  it('pulses from the Death every PULSE_SECONDS for STUMP_BLEED_SECONDS, then stops', () => {
    const all = stumpPulses(0, STUMP_BLEED_SECONDS);
    expect(all).toHaveLength(Math.round(STUMP_BLEED_SECONDS / PULSE_SECONDS));
    expect(all[0]).toBeCloseTo(PULSE_SECONDS);
    expect(stumpPulses(STUMP_BLEED_SECONDS, STUMP_BLEED_SECONDS + 5)).toEqual([]);
  });

  it('is the same however the time is cut into frames, and nothing when time stands still or runs back', () => {
    const whole = stumpPulses(0, STUMP_BLEED_SECONDS + 1);
    for (const frame of [1 / 144, 1 / 60, 1 / 23, 0.1, 0.4]) {
      const cut: number[] = [];
      for (let t = 0; t < STUMP_BLEED_SECONDS + 1; t += frame) cut.push(...stumpPulses(t, t + frame));
      expect(cut, `${frame}`).toEqual(whole);
    }
    expect(stumpPulses(0.5, 0.5)).toEqual([]);
    expect(stumpPulses(1, 0.2)).toEqual([]);
    expect(stumpPulses(-1, 0)).toEqual([]);
  });
});

describe('stumpGush', () => {
  const joints = { pelvis: { x: 0, y: 0.2, z: 0 }, chest: { x: 0, y: 1.5, z: 1 } } as unknown as SkeletonPose['joints'];
  const stumps = [{ bone: ['pelvis', 'chest'], ends: [{ x: 0, y: 0.5, z: 0 }, { x: 0, y: 0.8, z: 1 }] }] as const;

  it("sprays a few droplets out of each cut end, away from its own piece's joint, leaving no stain", () => {
    const [low, high] = stumpGush({ joints }, stumps, PULSE_SECONDS, 0);
    // The lower piece's end sits above its pelvis: it sprays up; the upper piece's end sits below its chest: down.
    expect(low!.rise).toBeCloseTo(1);
    expect(high!.rise).toBeCloseTo(-1);
    for (const s of [low!, high!]) {
      expect(s.stains).toBe(0);
      expect(s.droplets).toBeGreaterThan(0);
    }
    expect(low!.point).toEqual(stumps[0].ends[0]);
  });

  it('weakens as the gush goes on', () => {
    const early = stumpGush({ joints }, stumps, PULSE_SECONDS, 0)[0]!.strength;
    const late = stumpGush({ joints }, stumps, STUMP_BLEED_SECONDS - PULSE_SECONDS, 0)[0]!.strength;
    expect(late).toBeLessThan(early);
    expect(late).toBeGreaterThan(0);
  });
});

describe('keptStains', () => {
  it('a rewind keeps the stains of blood from the Tick rewound to or before, oldest first', () => {
    expect(keptStains([3, 9, 5, 12, 0, 0], 4, 4, 6, 5)).toEqual([0, 2]);
    expect(keptStains([3, 9, 5, 12], 4, 0, 4, 100)).toEqual([0, 1, 2, 3]);
    expect(keptStains([3, 9, 5, 12], 4, 0, 4, 1)).toEqual([]);
  });

  it('a full ring buffer is read from its oldest stain, the one the next overwrites', () => {
    // Slots 2 and 3 are the oldest (Ticks 1, 2); 0 and 1 overwrote theirs later (Ticks 7, 8).
    expect(keptStains([7, 8, 1, 2], 4, 2, 4, 7)).toEqual([2, 3, 0]);
  });
});

describe('crowdedSlot', () => {
  it('names the oldest stain of a patch that holds all it may, wherever it is kept, and no slot while there is room', () => {
    const [here, there] = [patchOf(0.2, 0, 0.2), patchOf(9, 0, -9)];
    expect(here).not.toBe(there);
    expect(patchOf(0.4, 0.01, 0.9)).toBe(here);
    // One of another patch first, the oldest of all.
    const patches = [there, ...Array.from({ length: PATCH_STAINS }, () => here)];
    const laid = patches.map((_, i) => (i === 3 ? 0.5 : i));
    expect(crowdedSlot(patches, laid, patches.length - 1, here)).toBe(-1);
    expect(crowdedSlot(patches, laid, patches.length, here)).toBe(3);
    expect(crowdedSlot(patches, laid, patches.length, there)).toBe(-1);
  });
});

describe('BloodEffects', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the GPU every stain that changed, and no more than those about them', () => {
    const g = { beginPath() {}, arc() {}, fill() {} };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) });
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(new THREE.Texture());
    const scene = new THREE.Scene();
    const blood = new BloodEffects(scene, tuning);
    let stains!: THREE.InstancedMesh;
    scene.traverse((o) => o instanceof THREE.InstancedMesh && (stains = o));
    const sent = [stains.instanceMatrix, stains.instanceColor!].map((a) => ({ a, copy: a.array.slice(), version: a.version }));
    /** The most stains sent at once. */
    let most = 0;
    /** What three.js does before it draws: the ranges given (a whole buffer only at first). */
    const draw = (): void => {
      if (!stains.visible) return;
      for (const s of sent) {
        if (s.a.version === s.version) continue;
        for (const { start, count } of s.a.updateRanges) {
          s.copy.set(s.a.array.subarray(start, start + count), start);
          most = Math.max(most, count / s.a.itemSize);
        }
        s.a.clearUpdateRanges();
        s.version = s.a.version;
        s.a.onUploadCallback();
      }
    };
    for (let t = 0; t < 600; t++) {
      blood.setTick(t);
      if (t % 20 === 0 && t < 400) blood.spurt({ point: { x: t / 10, y: 1, z: 0 }, dir: { x: 0, z: 1 }, strength: 1, floorY: 0 });
      // Rewound once: the stains kept are packed into the first slots.
      if (t === 300) blood.seek(200);
      blood.update(1 / 60);
      // Some frames are not drawn: what changed in them is sent with the next that is.
      if (t % 3 !== 1) draw();
    }
    draw();
    expect(stains.count).toBeGreaterThan(50);
    expect(most).toBeLessThan(stains.instanceMatrix.count / 4);
    for (const { a, copy } of sent) expect(copy.slice(0, stains.count * a.itemSize)).toEqual(a.array.slice(0, stains.count * a.itemSize));
  });
});
