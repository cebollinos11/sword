/**
 * The Slide: a push the Simulation gives a Fighter over a few Ticks, decelerating
 * linearly to a stop (a Kick's Shove or Knockdown). A Slide of `distance` over `ticks`
 * Ticks starts at speed 2·distance / (ticks·TICK_SECONDS) and covers exactly `distance`:
 * each Tick moves by the mean of the speed at its start and end.
 */
import { TICK_SECONDS } from './constants';
import type { Slide, Vec2 } from './state';

/**
 * A Slide of `distance` metres over `ticks` Ticks along the unit direction (`dx`, `dz`). With a `curve` (radians per metre, 1 / radius)
 * it runs along an arc of a circle instead, setting off along (`dx`, `dz`): positive bends toward +z from +x.
 */
export function startSlide(dx: number, dz: number, distance: number, ticks: number, curve = 0): Slide {
  const speed = (2 * distance) / (ticks * TICK_SECONDS);
  return curve === 0 ? { vx: dx * speed, vz: dz * speed, ticks } : { vx: dx * speed, vz: dz * speed, ticks, curve };
}

/** (`x`, `z`) turned `a` radians, toward +z from +x, and scaled by `k`. */
const turned = (x: number, z: number, a: number, k = 1): Vec2 => {
  const c = Math.cos(a) * k;
  const s = Math.sin(a) * k;
  return { x: x * c - z * s, z: x * s + z * c };
};

/**
 * This Tick of a Slide: how far it moves the Fighter, what is left of it (undefined once it has stopped) and, on an arc, the radians its
 * heading turned (`turned`, toward +z from +x; 0 when straight).
 */
export function advanceSlide(slide: Slide): { readonly delta: Vec2; readonly next: Slide | undefined; readonly turned: number } {
  const n = slide.ticks;
  const mean = 1 - 1 / (2 * n);
  const keep = 1 - 1 / n;
  if (!slide.curve) {
    const delta = { x: slide.vx * mean * TICK_SECONDS, z: slide.vz * mean * TICK_SECONDS };
    if (n <= 1) return { delta, next: undefined, turned: 0 };
    return { delta, next: { vx: slide.vx * keep, vz: slide.vz * keep, ticks: n - 1 }, turned: 0 };
  }
  // On an arc of radius 1 / curve: this Tick's stretch of it turns the heading by curve x its length, and the step is that stretch's chord
  // (along the heading turned half as far, a hair shorter than the arc), so the Slide keeps to one circle however it slows.
  const length = Math.hypot(slide.vx, slide.vz) * mean * TICK_SECONDS;
  const angle = slide.curve * length;
  const chord = Math.abs(angle) > 1e-9 ? (2 * Math.sin(angle / 2)) / angle : 1;
  const delta = turned(slide.vx * mean * TICK_SECONDS, slide.vz * mean * TICK_SECONDS, angle / 2, chord);
  if (n <= 1) return { delta, next: undefined, turned: angle };
  const v = turned(slide.vx, slide.vz, angle, keep);
  return { delta, next: { vx: v.x, vz: v.z, ticks: n - 1, curve: slide.curve }, turned: angle };
}
