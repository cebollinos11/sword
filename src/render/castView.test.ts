/** How a cast is seen, felt and heard (docs/plans/specials.md, Stage 3): each a pure function of the Duel's Ticks and events, so a Rollback or a scrub shows the same. */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { soundCues, type SoundCue } from '../audio/cues';
import { castTimings, createInitialState, fighterPose, hold, runScript, throwTimings, withThrowable, TICK_SECONDS, wait, type SimEvent, type SimState, type Track } from '../sim';
import { loadTuningData, weaponByName, withWeapon, type ArenaGeometry, type CastSpecial } from '../tuning';
import { CameraShake, shakeFor } from './cameraShake';
import { castWindUp, CastViews, gathering, hookTell, MARK_TICKS, shockDust, shockField, stones, streak, WAVE_TICKS, waveAt } from './castView';
import { fannedCard } from './cards';
import { DaggerViews, heldShots } from './daggerView';
import { drawnPose } from './fighterView';
import { flailChainOf, rigidBall, SLAM_REST } from './flailChain';
import { strikesOf } from './strike';

const tuning = withWeapon(withWeapon(loadTuningData(), { special: 'Royal Flush' }, 'Longsword'), { special: 'Earthshaker' }, 'Flail');
const QUAKE = tuning.specials.specials.Earthshaker as CastSpecial;
const FAN = tuning.specials.specials['Royal Flush'] as CastSpecial;
const { radius } = QUAKE.shock!;
const MOMENT = castTimings(tuning, 'Sledge Hammer', QUAKE).releaseEnd + 1;
const LEAVES = castTimings(tuning, 'Longsword', FAN).releaseEnd + 1;
const press: Track = hold(1, { special: true });

/** Fighter 0 casting with `weapon` on the first Tick at two others: one `near` before it, one 9 m off. */
function cast(weapon: string, ticks: number, near = 2): readonly SimState[] {
  const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: near }, facing: Math.PI }, { position: { x: 0, z: 9 }, facing: Math.PI }], [weapon, 'Longsword', 'Longsword'], [0, 1, 1]);
  return runScript(tuning, s, [[...press, ...wait(1)]], ticks).states;
}
const slam = cast('Sledge Hammer', MOMENT + 40);
const fan = cast('Longsword', LEAVES + 60, 7);
const corner = (x: number, z: number) => ({ x, y: 0, z });
const walled: ArenaGeometry = {
  name: 'walled',
  walk: [{ id: 'floor', points: [corner(-30, -30), corner(-30, 30), corner(30, 30), corner(30, -30)] }],
  walls: [{ id: 'w', a: { x: -9, z: 1.5 }, b: { x: 9, z: 1.5 }, bottom: 0, top: 3 }],
  spawns: [],
};
const from = { x: 0, y: 0, z: 0 };

describe('the ground of a shock', () => {
  it('runs to the rim over open floor, and stops at a Wall as the shock does', () => {
    expect(shockField(undefined, from, radius, tuning).every((ray) => ray.length === 17)).toBe(true);
    const field = shockField(walled, from, radius, tuning);
    const reach = (ray: number) => ((field[ray]!.length - 1) / 16) * radius;
    // Ray 0 runs at the Wall, 1.5 m off; half way round it runs from it.
    expect(reach(0)).toBeLessThanOrEqual(1.5);
    expect(reach(0)).toBeGreaterThan(1);
    expect(reach(field.length / 2)).toBe(radius);
  });

  it('its wave is under way on its first Tick, only ever runs outward, and ends exactly at the rim', () => {
    expect(waveAt(0)).toBeGreaterThan(0.1);
    for (let age = 1; age <= WAVE_TICKS; age++) expect(waveAt(age)).toBeGreaterThan(waveAt(age - 1));
    expect(waveAt(WAVE_TICKS)).toBe(1);
    expect(waveAt(MARK_TICKS)).toBe(1);
  });

  it('throws dust and stones up only over ground it reached: none beyond the rim, none behind the Wall; and all of it settles', () => {
    const field = shockField(walled, from, radius, tuning);
    const flat = shockField(undefined, from, radius, tuning);
    for (let age = 0; age < MARK_TICKS; age++) {
      for (const { at } of shockDust(flat, from, radius, age)) expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(radius);
      for (const { at } of shockDust(field, from, radius, age)) expect(at.z).toBeLessThan(1.5);
      for (const { at, size } of stones(flat, from, radius, age * TICK_SECONDS)) if (size > 0) expect(at.y).toBeGreaterThanOrEqual(-1e-9);
    }
    expect(stones(flat, from, radius, 0.3).some((s) => s.size > 0)).toBe(true);
    expect(shockDust(flat, from, radius, MARK_TICKS)).toHaveLength(0);
    expect(stones(flat, from, radius, MARK_TICKS * TICK_SECONDS).every((s) => s.size === 0)).toBe(true);
    expect(stones(flat, from, radius, 0.3)).toEqual(stones(flat, from, radius, 0.3));
  });
});

describe('a cast winding up', () => {
  it('runs from 0 to 1 at its moment and is none after, nor for a Fighter doing anything else', () => {
    const u = slam.map((s) => castWindUp(s.fighters[0], s.tick, s.tick, tuning));
    const shown = u.filter((x) => x !== null);
    expect(shown[0]).toBeLessThan(0.05);
    expect(shown.at(-1)).toBeGreaterThan(0.95);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(u[MOMENT]).toBeNull();
    expect(castWindUp(slam[5]!.fighters[1], 5, 5, tuning)).toBeNull();
    expect(gathering(from, from, 0, 1).every((m) => m.alpha === 0)).toBe(true);
  });

  it('begun in a Jump stands still while it waits for the ground, drawn between Ticks too, and never runs back', () => {
    const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 9 }, facing: Math.PI }], ['Sledge Hammer', 'Longsword'], [0, 1]);
    const { states } = runScript(tuning, s, [Array.from({ length: 60 }, (_, k) => hold(1, { jump: k === 0, jumpHeld: k < 40, special: k === 2 })).flat()], 120);
    const u = states.flatMap((d) => [0.75, 0.5, 0.25, 0].map((back) => castWindUp(d.fighters[0], d.tick - back, d.tick, tuning))).filter((x) => x !== null);
    expect(u).toEqual([...u].sort((a, b) => a - b));
    expect(u.filter((x) => x === u[4 * 40]).length).toBeGreaterThan(8);
    expect(u.at(-1)).toBeGreaterThan(0.95);
  });

  it('fans its cards out in the hand until they leave it, spread evenly and pointing up', () => {
    const { count, rounds, roundTicks } = FAN.shots!;
    const held = fan.map((s) => heldShots(s.fighters[0]!, tuning));
    // Full until each round leaves, empty as it does, and empty for good after the last.
    for (let k = 0; k < rounds!; k++) expect([-1, 0].map((d) => held[LEAVES + k * roundTicks! + d])).toEqual([count, 0]);
    expect(held.lastIndexOf(count)).toBe(LEAVES + (rounds! - 1) * roundTicks! - 1);
    expect(slam.every((s) => heldShots(s.fighters[0]!, tuning) === 0)).toBe(true);
    const pose = fighterPose(fan[LEAVES - 8]!.fighters[0]!, tuning);
    const tips = [0, 1, 2, 3, 4].map((k) => fannedCard(pose, k, 5).tip);
    const apart = tips.slice(1).map((t, k) => Math.acos(t.x * tips[k]!.x + t.y * tips[k]!.y + t.z * tips[k]!.z));
    for (const a of apart) expect(a).toBeCloseTo(apart[0]!, 6);
    expect(tips[2]!.y).toBeGreaterThan(0.3);
  });

  it('lays the hand of cards so its holder sees every rank: faces to them, each card over the one to its left', () => {
    const pose = fighterPose(fan[LEAVES - 8]!.fighters[0]!, tuning);
    const { leftHand: h, chest } = pose.joints;
    const cards = [0, 1, 2, 3, 4].map((k) => fannedCard(pose, k, 5));
    const vec = (v: { x: number; y: number; z: number }) => new THREE.Vector3(v.x, v.y, v.z);
    const face = vec(cards[0]!.face);
    expect(face.dot(vec(chest).sub(vec(h)))).toBeGreaterThan(0);
    // To the right, seen from the side the faces look to.
    const right = vec(cards[2]!.tip).cross(face);
    const byRight = [...cards].sort((a, b) => vec(a.tip).dot(right) - vec(b.tip).dot(right));
    const heights = byRight.map((c) => vec(c.centre).sub(vec(h)).dot(face));
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
  });

  it("slams a Flail's ball with the Weapon: on its simulated tip as the ground shakes, resting there, then hanging", () => {
    const run = cast('Flail', MOMENT + 80);
    const off = (k: number) => {
      const blade = fighterPose(run[k]!.fighters[0]!, tuning).blade;
      const w = weaponByName(tuning, 'Flail');
      const ball = flailChainOf(run[k - 1]!, run[k]!, 0, 1, tuning)!.ball;
      const tip = rigidBall(blade, w);
      return Math.hypot(ball.x - tip.x, ball.y - tip.y, ball.z - tip.z);
    };
    expect(off(MOMENT)).toBeLessThan(0.02);
    expect(off(MOMENT + SLAM_REST - 2)).toBeLessThan(0.02);
    expect(off(MOMENT + 50)).toBeGreaterThan(0.1);
  });
});

describe('a shock and cards in a scene', () => {
  const poses = (s: SimState) => s.fighters.map((_, i) => drawnPose(s, s, i, 0, tuning, true));
  /** What is drawn at Tick `t` of `states`, the Ticks before it played in `order`. */
  const drawn = (states: readonly SimState[], t: number, order: readonly number[]) => {
    const root = new THREE.Group();
    const views = new CastViews(root);
    for (const k of order) views.onTick(states[k]!);
    const motes = views.update(states[t - 1]!, states[t]!, 1, poses(states[t]!), tuning, undefined);
    const grounds = root.children.filter((c) => c.visible && !(c instanceof THREE.InstancedMesh)).length;
    views.dispose();
    return { motes, grounds };
  };
  const upTo = (t: number) => Array.from({ length: t + 1 }, (_, k) => k);

  it('warns, then marks the ground; the same whether played, resimulated by a Rollback or fed again after a scrub', () => {
    expect(drawn(slam, MOMENT - 5, upTo(MOMENT - 5)).grounds).toBe(1);
    const t = MOMENT + 6;
    const played = drawn(slam, t, upTo(t));
    expect(played.grounds).toBe(1);
    expect(played.motes.length).toBeGreaterThan(50);
    expect(drawn(slam, t, [...upTo(t), MOMENT - 1, MOMENT, ...upTo(t).slice(MOMENT + 1)])).toEqual(played);
    expect(drawn(slam, t, [MOMENT, ...upTo(t).slice(MOMENT + 1)])).toEqual(played);
    // A Rollback in which it never came takes it back.
    const without = slam.map((s) => ({ ...s, events: [] }));
    const views = new CastViews(new THREE.Group());
    for (const k of upTo(t)) views.onTick(slam[k]!);
    for (const k of upTo(t).slice(MOMENT)) views.onTick(without[k]!);
    expect(views.update(slam[t - 1]!, slam[t]!, 1, poses(slam[t]!), tuning, undefined)).toHaveLength(0);
    views.dispose();
  });

  it('lays its warning again each Tick into the same buffers: new ones would pile up on the graphics card', () => {
    const root = new THREE.Group();
    const views = new CastViews(root);
    const laid = (t: number) => {
      views.update(slam[t - 1]!, slam[t]!, 1, poses(slam[t]!), tuning, undefined);
      const { geometry } = root.children.find((c): c is THREE.Mesh<THREE.BufferGeometry> => c.visible && c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh))!;
      return { geometry, index: geometry.index, version: geometry.index!.version, count: geometry.drawRange.count };
    };
    const [one, next] = [laid(MOMENT - 6), laid(MOMENT - 5)];
    expect(next.geometry).toBe(one.geometry);
    expect(next.index).toBe(one.index);
    expect(next.version).toBeGreaterThan(one.version);
    // Over open floor, all of it: 96 rays by 16 steps, two triangles each.
    expect(next.count).toBe(96 * 16 * 6);
    views.dispose();
  });

  it('streaks behind each of the five cards, never longer than they have flown', () => {
    const t = LEAVES + 6;
    const one = streak(from, { x: 0, y: 0, z: 20 }, 6).length;
    expect(drawn(fan, t, upTo(t)).motes).toHaveLength(5 * one);
    for (const m of streak(from, { x: 0, y: 0, z: 20 }, 3)) expect(-m.at.z).toBeLessThanOrEqual(20 * 3 * TICK_SECONDS + 1e-9);
  });

  it('draws five cards of their own in flight', () => {
    const scene = new THREE.Scene();
    const views = new DaggerViews(scene);
    const flying = fan[LEAVES + 4]!;
    expect(flying.daggers).toHaveLength(5);
    views.update(fan[LEAVES + 3]!, flying, 1, 0, poses(flying), undefined, tuning);
    const at = flying.daggers.map((d) => {
      let n = 0;
      scene.traverse((o) => { if (Math.hypot(o.position.x - d.position.x, o.position.y - d.position.y, o.position.z - d.position.z) < 0.2) n++; });
      return n;
    });
    expect(at.every((n) => n > 0)).toBe(true);
  });
});

describe('a shock felt and heard', () => {
  const events = slam[MOMENT]!.events;
  afterEach(() => vi.unstubAllGlobals());

  it('shakes the wielder, more the one it fells, and those near less the farther they stand', () => {
    const [own] = shakeFor(events, 0, from);
    const [felled, ...more] = shakeFor(events, 1, { x: 0, z: 2 });
    expect(more).toHaveLength(0);
    expect(felled).toBeGreaterThan(own!);
    const near = shakeFor(events, 2, { x: 0, z: 5 })[0]!;
    expect(near).toBeLessThan(own!);
    expect(shakeFor(events, 2, { x: 0, z: 9 })[0]!).toBeLessThan(near);
    expect(shakeFor(events, 2, { x: 0, z: 30 })).toEqual([]);
    expect(shakeFor(events, 2)).toEqual([]);
  });

  it('does not sway the camera of a player who asked for reduced motion', () => {
    const moved = (reduce: boolean) => {
      vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
      const shake = new CameraShake();
      shake.onTick(1, events, 1, from);
      shake.update(0.05);
      const camera = new THREE.PerspectiveCamera();
      shake.apply(camera, 1);
      return camera.position.length() + Math.abs(camera.quaternion.z);
    };
    expect(moved(false)).toBeGreaterThan(0);
    expect(moved(true)).toBe(0);
  });

  it('flashes the one it fells, unless nothing got through', () => {
    const hit = events.find((e): e is Extract<SimEvent, { type: 'ShockHit' }> => e.type === 'ShockHit')!;
    expect(strikesOf(1, [hit], undefined).get(1)!.flash).toBeGreaterThan(0);
    expect(strikesOf(1, [{ ...hit, damage: 0 }], undefined).size).toBe(0);
  });

  it('groans, then booms once and fells; cards riffle as they are fanned out and leave the hand as one throw of five', () => {
    const cues = (states: readonly SimState[]): SoundCue[] => states.flatMap((s) => soundCues(s.events, s, tuning));
    const loud = cues(slam);
    expect(loud.filter((c) => c.sound === 'Cast')).toMatchObject([{ fighter: 0, of: 'shock' }]);
    expect(loud.filter((c) => c.sound === 'Quake')).toHaveLength(1);
    expect(loud.filter((c) => c.sound === 'Knockdown').length).toBeGreaterThanOrEqual(1);
    const sharp = cues(fan.slice(0, LEAVES + 2));
    expect(sharp.filter((c) => c.sound === 'Cast')).toMatchObject([{ fighter: 0, of: 'shots' }]);
    expect(sharp.filter((c) => c.sound === 'Throw')).toMatchObject([{ fighter: 0, shots: 5 }]);
  });
});

describe('a Grappling Hook held back', () => {
  const HOOK = 'Grappling Hook';
  const full = Math.round(tuning.throwables[HOOK]!.tether!.chargeSeconds / TICK_SECONDS);
  const { windUpEnd } = throwTimings(tuning, { weapon: 'Longsword', throwable: HOOK });
  /** Fighter 0 throwing one at another 9 m off, its Wind-up held `held` Ticks at its held pose. */
  const thrown = (held: number): readonly SimState[] => {
    const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 9 }, facing: Math.PI }], ['Longsword', 'Longsword'], [0, 1]);
    const armed = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, HOOK, tuning) : f)) };
    return runScript(tuning, armed, [[...hold(1, { throw: true, throwHeld: true }), ...hold(windUpEnd + held, { throwHeld: true }), ...wait(1)]], windUpEnd + held + 12).states;
  };
  const tells = (states: readonly SimState[]) => states.map((s) => hookTell(s.fighters[0], s.tick, s.tick, tuning));

  it('gathers fire while it is held, flares as it is charged, and burns on; one let go at once shows none', () => {
    const seen = tells(thrown(full + 25)).filter((t) => t !== null);
    const charges = seen.map((t) => t.charge);
    expect(charges).toEqual([...charges].sort((a, b) => a - b));
    expect(charges[0]).toBeLessThan(0.1);
    // Nothing flares before it is charged; then it does, and dies down.
    const at = seen.findIndex((t) => t.charge >= 1);
    expect(seen.slice(0, at).every((t) => t.flare === 0)).toBe(true);
    expect(seen[at]!.flare).toBe(1);
    expect(seen[seen.length - 1]).toEqual({ charge: 1, flare: 0 });
    expect(tells(thrown(0)).every((t) => t === null || t.charge < 0.1)).toBe(true);
  });

  it('trails fire in flight only when charged', () => {
    const motes = (states: readonly SimState[]) => {
      const k = states.findIndex((s) => (s.daggers[0]?.ticks ?? 0) >= 5);
      return new CastViews(new THREE.Group()).update(states[k - 1]!, states[k]!, 0.5, [], tuning, undefined).length;
    };
    expect(motes(thrown(full + 2))).toBeGreaterThan(0);
    expect(motes(thrown(full - 5))).toBe(0);
  });
});
