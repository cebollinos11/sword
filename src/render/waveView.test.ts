import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData } from '../tuning';
import { createInitialState, hold, runScript, fighterPose, waveLineCount, waveOffset, type DaggerState, type SimState, type WaveBrokenEvent } from '../sim';
import { carriesWave, chargedBlade, DIES_TICKS, FADE_TICKS, LIT_TICKS, SCAR_TICKS, sendingWave, waveEnds, waveMotes, waveScar, WaveViews, waveShown } from './waveView';

const tuning = loadTuningData();
const { arc: ARC, maxTicks } = tuning.projectiles['Crescent']!;
const arc = ARC!;
const start = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 9, z: 9 }, facing: 0 }], ['Longsword', defaultWeaponName(tuning)], [0, 1]);
const run = runScript(tuning, start, [hold(90, { special: true })], 200);
const charging = run.states[80]!;
const flying = run.states.filter((s) => s.daggers.length > 0);
const wave = (n: number): DaggerState => flying[n]!.daggers[0]!;

/** The points of a Crescent's bright edge (the front row of its lying sheet, 5 rows deep), in the world. */
function edge(root: THREE.Object3D): THREE.Vector3[] {
  const mesh = root.children[0] as THREE.Mesh;
  mesh.updateMatrixWorld(true);
  const at = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  return Array.from({ length: 49 }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i * 6).applyMatrix4(mesh.matrixWorld));
}
const draw = (views: WaveViews, was: SimState, now: SimState, alpha = 1) => views.update(was, now, alpha, now.fighters.map(() => undefined), tuning, tuning.arenas[now.arena]);

describe('a wave as drawn', () => {
  it('is just as wide as what cuts, and lies where it does, from end to end', () => {
    const root = new THREE.Group();
    const views = new WaveViews(root);
    draw(views, flying[5]!, flying[6]!);
    const d = wave(6);
    const drawn = edge(root);
    drawn.forEach((p, i) => {
      const o = waveOffset(arc, d.velocity, d.wave!.swing, -1 + (2 * i) / 48);
      expect(p.x).toBeCloseTo(d.position.x + o.x, 4);
      expect(p.y).toBeCloseTo(d.position.y + o.y, 4);
      expect(p.z).toBeCloseTo(d.position.z + o.z, 4);
    });
    expect(Math.abs(drawn[0]!.x - drawn[48]!.x)).toBeCloseTo(arc.width, 4);
    views.dispose();
    expect(root.children).toEqual([]);
  });

  it('loses the side a Wall has shorn off it', () => {
    const n = waveLineCount(arc);
    expect(waveEnds(wave(3), arc)).toEqual([-1, 1]);
    const [from, to] = waveEnds({ ...wave(3), wave: { ...wave(3).wave!, span: [0, (n - 1) / 2] } }, arc);
    expect(from).toBe(-1);
    expect(to).toBeCloseTo(0);
  });

  it('moves between two Ticks as they do, and fades out at the end of its range', () => {
    const [was, now] = [wave(4), wave(5)];
    expect(waveShown(now, was, 0.5, maxTicks).at.z).toBeCloseTo((was.position.z + now.position.z) / 2);
    expect(waveShown(now, was, 0, maxTicks).at).toEqual(was.position);
    expect(waveShown(now, was, 1, maxTicks).strength).toBe(1);
    expect(waveShown({ ...now, ticks: maxTicks - FADE_TICKS / 2 }, undefined, 1, maxTicks).strength).toBeCloseTo(0.5);
    expect(waveShown({ ...now, ticks: maxTicks }, undefined, 1, maxTicks).strength).toBe(0);
  });

  it('is the same whichever way a replay is scrubbed to it, and gone when it is', () => {
    const root = new THREE.Group();
    const views = new WaveViews(root);
    const straight = draw(views, flying[8]!, flying[9]!, 0.3);
    draw(views, flying[14]!, flying[15]!);
    views.seek();
    expect(draw(views, flying[8]!, flying[9]!, 0.3)).toEqual(straight);
    expect(waveMotes(wave(9), wave(9).position, 9, 1, arc)).toEqual(waveMotes(wave(9), wave(9).position, 9, 1, arc));
    draw(views, start, start);
    expect(root.children.every((c) => !c.visible)).toBe(true);
  });

  it('sheds its sparks only where it has been', () => {
    const d = wave(3);
    for (const m of waveMotes(d, d.position, d.ticks, 1, arc)) if (m.size < 0.3) expect(m.at.z).toBeGreaterThan(-0.2);
  });
});

describe('a Weapon with a wave on', () => {
  it('is lit from hilt to tip while it charges, the more the longer, brightest as it is armed', () => {
    const f = charging.fighters[0]!;
    expect(carriesWave(f)).toBe(true);
    expect(carriesWave(start.fighters[0]!)).toBe(false);
    expect(carriesWave(flying[0]!.fighters[0]!)).toBe(false);
    const { blade } = fighterPose(f, tuning);
    const [calm, flare] = [0, 1].map((x) => chargedBlade([blade.hilt, blade.tip], 1, x).reduce((sum, m) => sum + m.size, 0));
    expect(flare!).toBeGreaterThan(1.3 * calm!);
    const [weak, full] = [0.1, 1].map((c) => chargedBlade([blade.hilt, blade.tip], 1, 0, c).reduce((sum, m) => sum + m.alpha, 0));
    expect(full!).toBeGreaterThan(1.5 * weak!);
    expect(LIT_TICKS).toBeLessThan(60);
  });

  it('keeps the light in the swing that sent it, and no longer', () => {
    expect(sendingWave(flying[2]!.fighters[0])).toBe(true);
    expect(sendingWave(flying[2]!.fighters[1])).toBe(false);
    expect(sendingWave(flying[60]!.fighters[0])).toBe(false);
  });
});

describe('a wave that broke', () => {
  const e: WaveBrokenEvent = { type: 'WaveBroken', kind: 'Crescent', point: { x: 0, y: 1.5, z: 6 }, direction: { x: 0, y: 0, z: 1 }, ended: true, ticks: 30, wave: { swing: 'Right' } };
  it('flashes, and leaves embers across what it struck, as wide as it was, that cool', () => {
    const embers = waveScar(e, 20, arc);
    const xs = embers.map((m) => m.at.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(arc.width);
    for (const m of embers) expect(m.at.z).toBeCloseTo(6, 1);
    const light = (age: number) => waveScar(e, age, arc).reduce((sum, m) => sum + m.alpha, 0);
    expect(light(70)).toBeLessThan(0.5 * light(20));
    expect(waveScar({ ...e, ended: false }, 2, arc)).toHaveLength(1);
    expect(waveScar({ ...e, ended: false }, 20, arc)).toEqual([]);
  });

  it('shows until it has cooled, its wake dying first, and not after a scrub', () => {
    const root = new THREE.Group();
    const views = new WaveViews(root);
    views.onTick({ tick: 10, events: [e] });
    const later = (tick: number) => draw(views, { ...start, tick }, { ...start, tick });
    expect(later(12).length).toBeGreaterThan(10);
    expect(root.children[0]!.visible).toBe(true);
    expect(later(10 + DIES_TICKS + 1).length).toBeGreaterThan(10);
    expect(root.children[0]!.visible).toBe(false);
    expect(later(10 + SCAR_TICKS)).toEqual([]);
    views.seek();
    expect(later(12)).toEqual([]);
  });
});
