import { describe, expect, it } from 'vitest';
import { compileDraft } from '../map/compile';
import { materialOf } from '../mapEditor/look';
import { floorArenaName, floorOf, floorTuningOf } from '../sim/delver';
import { planFloor, type FloorPlan } from '../sim/delver';
import { isBossFloor, tierOf } from '../sim/delver/troops';
import type { ThemeName } from '../sim/delver/theme';
import { loadTuningData, type TuningData } from '../tuning';
import { FIXTURE_ROOM } from '../sim/delver/rooms.testdata';
import { oilFlames } from './oilFire';
import { moodOf } from './palaceKit';
import { ROOM_STYLES } from './frostkeepKit';
import { motesOf, fittingsOf, flameColours, madeOver, OIL_DOWN, WATER_DOWN, pitLook, pitMapColour, pitSurface } from './themeLook';

/** Two themes side by side (docs/plans/palace-dungeon.md): which rooms each deals, and what each makes of a Floor's lava, materials and fittings. */
const tuning = loadTuningData();
const planOn = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const roomsOf = (p: FloorPlan): string[] => p.halls.flatMap((h) => (h.feature?.kind === 'room' ? [h.feature.name] : []));

describe('which rooms a theme deals', () => {
  const byName = new Map(tuning.delver.floor.drawnRooms.map((r) => [r.name, r]));
  const allowed = (name: string, theme: ThemeName) => byName.get(name)!.theme === theme || !!byName.get(name)!.alsoIn?.includes(theme);

  it('a Floor holds only rooms of its own theme, or lent to it', () => {
    const dealt = { castle: 0, palace: 0, frostkeep: 0 };
    for (let seed = 1; seed <= 12; seed++)
      for (const floor of [1, 4, 5, 6, 8, 9]) {
        const p = planOn(tuning, seed, floor);
        expect(p.theme).toBe(floor >= 7 ? 'frostkeep' : floor >= 4 ? 'palace' : 'castle');
        for (const name of roomsOf(p)) expect(allowed(name, p.theme!), `${name} on ${seed}/${floor}`).toBe(true);
        dealt[p.theme as keyof typeof dealt] += roomsOf(p).length;
      }
    expect(dealt.palace).toBeGreaterThan(36);
    expect(dealt.frostkeep).toBeGreaterThan(80);
  });

  it('a new room of the palace\'s moves no Floor of another theme', () => {
    const { floor } = tuning.delver;
    const more = [...floor.drawnRooms, { ...FIXTURE_ROOM, name: 'aaa', theme: 'palace' as const, alsoIn: undefined }].sort((a, b) => (a.name < b.name ? -1 : 1));
    const t = { ...tuning, delver: { ...tuning.delver, floor: { ...floor, drawnRooms: more } } };
    for (const seed of [1, 2, 3, 4]) for (const n of [1, 2, 3, 7, 8, 9]) expect(planOn(t, seed, n)).toEqual(planOn(tuning, seed, n));
  });
});

describe('a palace Floor\'s look', () => {
  const { plan, source } = floorOf(tuning, floorArenaName(1, 4))!;

  it('has burning oil for lava, brass for iron, and leaves the castle its own', () => {
    expect([pitLook('palace'), pitLook('castle'), pitLook(undefined)]).toEqual(['oil', 'spikes', 'lava']);
    expect([fittingsOf('palace'), fittingsOf('castle'), fittingsOf(undefined)]).toEqual(['palace', 'iron', 'iron']);
    expect(new Set([pitMapColour('palace'), pitMapColour('castle'), pitMapColour(undefined)]).size).toBe(3);
  });

  it('draws its oil just under the rim, never under the floor that kills', () => {
    const [oil, lava] = [pitSurface(source, 'palace'), pitSurface(source, undefined)];
    let pools = 0;
    for (const h of source.brushes) {
      if (h.kind !== 'hazard' || h.hazard !== 'lava') continue;
      const [x, z] = [(h.rect.x0 + h.rect.x1) / 2, (h.rect.z0 + h.rect.z1) / 2];
      const rim = Math.min(...source.brushes.flatMap((b) => (b.kind === 'hole' && b.y > h.y && x > b.rect.x0 && x < b.rect.x1 && z > b.rect.z0 && z < b.rect.z1 ? [b.y] : [])));
      expect(oil(x, z, h.y)).toBeCloseTo(Math.max(h.y, rim - OIL_DOWN), 6);
      expect(lava(x, z, h.y)).toBe(h.y);
      pools++;
    }
    expect(pools).toBeGreaterThan(0);
  });

  it('burns on every pool of oil 3 m across or more, thickly on a wide one, and nowhere else', () => {
    // Seed 1's Floor 4 has two 4 m pits, seed 2's Floor 5 a river 26 m by 10.
    for (const [seed, floor, least] of [[1, 4, 4], [2, 5, 40]] as const) {
      const { source, battle } = floorOf(tuning, floorArenaName(seed, floor))!;
      const flames = oilFlames(compileDraft(source, battle), pitSurface(source, 'palace'));
      const pools = source.brushes.flatMap((b) => (b.kind === 'hazard' && b.hazard === 'lava' ? [b.rect] : []));
      const over = (r: (typeof pools)[number]) => flames.filter((f) => f.x > r.x0 && f.x < r.x1 && f.z > r.z0 && f.z < r.z1).length;
      expect(flames.length).toBeGreaterThanOrEqual(least);
      for (const r of pools) if (Math.min(r.x1 - r.x0, r.z1 - r.z0) >= 3) expect(over(r)).toBeGreaterThan(0);
      expect(pools.reduce((n, r) => n + over(r), 0)).toBe(flames.length);
    }
  });

  it('draws every Hall in one of its own materials, its stone in its Hall\'s, a library moonlit', () => {
    const made = madeOver(source, 'palace', plan);
    let moonlit = 0;
    for (const h of plan.halls) {
      const e = made.brushes.find((b) => b.id === h.id)!;
      const mood = moodOf(plan, h.id);
      if (mood) moonlit++;
      if (h.feature?.kind !== 'room') expect(materialOf(e, made)).toBe(mood ?? materialOf(source.brushes.find((b) => b.id === h.id)!, source));
      for (const b of made.brushes) if (b.kind === 'ramp' && b.id.startsWith(`${h.id}-`)) expect(materialOf(b, made)).toBe(materialOf(e, made));
    }
    expect(moonlit).toBeGreaterThan(0);
    expect(madeOver(source, undefined)).toBe(source);
  });
});

describe('a frozen keep Floor\'s look', () => {
  const { source } = floorOf(tuning, floorArenaName(1, 8))!;

  it('has black water for lava, frosted iron, its own map colour and cold air, and an orange fire only at Rest', () => {
    expect([pitLook('frostkeep'), fittingsOf('frostkeep')]).toEqual(['water', 'frost']);
    expect(new Set(([undefined, 'castle', 'palace', 'frostkeep'] as const).map(pitMapColour)).size).toBe(4);
    expect([motesOf('castle'), motesOf('palace'), motesOf(undefined)]).toEqual([undefined, undefined, undefined]);
    expect(motesOf('frostkeep')).toBeDefined();
    const warm = Object.entries(flameColours('frostkeep')).filter(([, c]) => (c >> 16) > 2 * (c & 0xff));
    expect(warm.map(([kind]) => kind)).toEqual(['Rest']);
  });

  it('draws its water just under the rim, never under the floor that kills', () => {
    const water = pitSurface(source, 'frostkeep');
    let pools = 0;
    for (const h of source.brushes) {
      if (h.kind !== 'hazard' || h.hazard !== 'lava') continue;
      const [x, z] = [(h.rect.x0 + h.rect.x1) / 2, (h.rect.z0 + h.rect.z1) / 2];
      const rim = Math.min(...source.brushes.flatMap((b) => (b.kind === 'hole' && b.y > h.y && x > b.rect.x0 && x < b.rect.x1 && z > b.rect.z0 && z < b.rect.z1 ? [b.y] : [])));
      expect(water(x, z, h.y)).toBeCloseTo(Math.max(h.y, rim - WATER_DOWN), 6);
      pools++;
    }
    expect(pools).toBeGreaterThan(0);
  });

  it('has a style for each of its rooms, whose shells its kit lays, and for no other', () => {
    const rooms = tuning.delver.floor.drawnRooms.filter((r) => r.theme === 'frostkeep').map((r) => r.name);
    expect(Object.keys(ROOM_STYLES).sort()).toEqual([...rooms].sort());
  });
});
