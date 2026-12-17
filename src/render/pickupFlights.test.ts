import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { BURST, FLY, flightAt, PickupFlights, POP } from './pickupFlights';

const tuning = loadTuningData();
const from = { x: 0, y: 1, z: 0 };
const to = { x: 3, y: 1.3, z: 4 };

describe('a taken pickup flying to its taker', () => {
  it('pops up over where it lay, swelling, then swoops into the taker shrinking', () => {
    const start = flightAt(0, from, to)!;
    expect(start.at).toEqual(from);
    const popped = flightAt(POP, from, to)!;
    expect(popped.at.y).toBeGreaterThan(from.y);
    expect(popped.scale).toBeGreaterThan(start.scale);
    const near = flightAt(FLY - 1e-4, from, to)!;
    expect(Math.hypot(near.at.x - to.x, near.at.y - to.y, near.at.z - to.z)).toBeLessThan(0.01);
    expect(near.scale).toBeLessThan(start.scale);
    // It arcs over the straight line on its way.
    expect(flightAt((POP + FLY) / 2, from, to)!.at.y).toBeGreaterThan(to.y);
    expect(flightAt(FLY, from, to)).toBeNull();
  });

  it('flies a take once, follows its taker, and is gone after its burst', () => {
    const flights = new PickupFlights(tuning);
    const name = tuning.relics[0]!.name;
    flights.launch(3, name, 'Rare', from, 1, to);
    flights.launch(3, name, 'Rare', from, 1, to);
    expect(flights.active).toBe(1);
    const moved = { x: -2, y: 1.2, z: 1 };
    flights.update(FLY + 0.01, (i) => (i === 1 ? moved : undefined));
    const glow = flights.root.children.filter((c): c is THREE.Sprite => c instanceof THREE.Sprite && c.visible);
    expect(glow.some((s) => s.position.distanceTo(new THREE.Vector3(moved.x, moved.y, moved.z)) < 1e-6)).toBe(true);
    flights.update(BURST, () => undefined);
    expect(flights.active).toBe(0);
    expect(flights.root.children).toHaveLength(0);
    flights.dispose();
  });
});
