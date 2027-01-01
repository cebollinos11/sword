/** Angled Passages (docs/plans/free-brushes.md, Stage 12): the Ls that turn at 45 degrees, the judge's refusals, Floors built and walked, and the shipped pins. */
import { describe, expect, it } from 'vitest';
import { checkMap } from '../../mapEditor/checks';
import { walkAll } from '../../mapEditor/navWalk';
import type { NavTarget } from '../../mapEditor/navProbe';
import { compileDraft, mapFileText } from '../../map/compile';
import { delverMapLayout } from '../../play/floorMap';
import { clutterOf } from '../../render/delverClutter';
import { delverDoorStubs } from '../../render/delverMapMarks';
import { sconcesOf } from '../../render/delverTorches';
import { loadTuningData, type TuningData } from '../../tuning';
import { dropSpots } from '../delverLoot';
import { reviveFit } from '../delverRun';
import { cellAt, destinationFields, distanceTo, nodeIn } from '../destinations';
import { surfaceHeight, surfacesAt } from '../ground';
import { hashValue } from '../hash';
import { floorNear } from '../levels';
import { ANGLED_HALF } from './dims';
import { noThemedRooms, everyFloorRests, noAngled, noRooms, noSkeleton, rarePits } from './flat.testdata';
import { segGap, slanted } from './freeHalls.testdata';
import { inPolygon, isConvex, onPiece, polygonsApart, rectCorners } from './geometry';
import { delverFloor, isBossFloor, judgePlan, onlyHall, onlyPassage, planFloor, tierOf, type DelverFloor, type DelverPassage, type FloorPlan } from './index';
import { emptyReveal, revealPlace, withReveal } from './reveal';
import { floorTuningOf } from './troops';
import { floorWalker } from './walkers.testdata';

/** Without the skeleton (`skeleton.test.ts`), whose suites leave fewer L Passages: the seeds below were found before it. */
const shipped = noSkeleton(noThemedRooms(rarePits(loadTuningData())));
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const judged = (t: TuningData, p: FloorPlan): string[] => judgePlan(floorTuningOf(t.delver, p.floor), p, t.battle.field.size, t.battle);
const CASES = Array.from({ length: 20 }, (_, k) => [k + 1, (k % 9) + 1] as const);
const angled = (p: FloorPlan): DelverPassage[] => p.passages.filter((q) => q.shape === 'bent' || q.shape === 'diagonal');
const forced = onlyPassage(shipped, 'angled');
/** Octagonal Halls, so that a Passage may run end to end; (seed, floor) pairs whose first plan has one that does. */
const octagons = onlyPassage(onlyHall(shipped, 'octagon'), 'angled');
const DIAGONAL = [[37, 8], [83, 8], [120, 6]] as const;

/** `m` m out of each end of angled Passage `p`, on its middle line, in the Hall there. */
function beyond(p: DelverPassage, m: number): { x: number; z: number; y: number }[] {
  if (p.shape === 'diagonal') {
    const [a, b] = p.pieces[0]!.line!;
    const [sx, sz] = [Math.sign(b.x - a.x) * Math.SQRT1_2, Math.sign(b.z - a.z) * Math.SQRT1_2];
    return [{ x: a.x - sx * m, z: a.z - sz * m, y: p.ya }, { x: b.x + sx * m, z: b.z + sz * m, y: p.yb }];
  }
  const end = (q: DelverPassage['pieces'][number], side: string, y: number) => {
    const { x0, z0, x1, z1 } = q.rect;
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    return side === 'w' ? { x: x0 - m, z, y } : side === 'e' ? { x: x1 + m, z, y } : side === 's' ? { x, z: z0 - m, y } : { x, z: z1 + m, y };
  };
  return [end(p.pieces[0]!, p.pieces[0]!.from, p.ya), end(p.pieces.at(-1)!, p.pieces.at(-1)!.to, p.yb)];
}

/** Points over an angled piece's floor, `keep` m in from its rim, a metre apart, with their heights. */
function onFloor(q: DelverPassage['pieces'][number], keep: number): { x: number; z: number; y: number }[] {
  const o = q.outline!;
  const out: { x: number; z: number; y: number }[] = [];
  for (let x = q.rect.x0 + 0.37; x < q.rect.x1; x += 0.9)
    for (let z = q.rect.z0 + 0.41; z < q.rect.z1; z += 0.9) if (inPolygon(o, x, z) && o.every((a, i) => segGap(a, o[(i + 1) % o.length]!, x, z) >= keep)) out.push({ x, z, y: q.y0 });
  return out;
}

describe('angled Passages in the plan', () => {
  it('makes no pick with the weight off or at 0: a Floor is the one of Stage 11c byte for byte', () => {
    for (const [seed, floor] of CASES) {
      const p = planOf(noAngled(shipped), seed, floor);
      expect(angled(p)).toEqual([]);
      expect(JSON.stringify(planOf({ ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, angledPercent: [0] } } }, seed, floor))).toBe(JSON.stringify(p));
    }
  });

  it('changes nothing but the Passages it turns, and a flat doorway a diagonal one leaves', () => {
    for (const [seed, floor] of CASES) {
      const off = planOf(noAngled(shipped), seed, floor);
      const on = planOf(shipped, seed, floor);
      expect(on.markers).toEqual(off.markers);
      expect(on.halls.map((h) => ({ ...h, doors: {} }))).toEqual(off.halls.map((h) => ({ ...h, doors: {} })));
      on.passages.forEach((p, n) => {
        if (p.shape !== 'bent' && p.shape !== 'diagonal') expect(p).toEqual(off.passages[n]);
        else expect(off.passages[n]!.shape).toBe('L');
      });
    }
  });

  it('are on most shipped Floors and grow with depth; forced, every L turns and nearly every Floor has one', () => {
    const count = (t: TuningData, floor: number) => Array.from({ length: 20 }, (_, k) => angled(planOf(t, k + 1, floor)).length);
    const [t1, t3] = [count(shipped, 1), count(shipped, 9)];
    expect(t3.reduce((a, b) => a + b)).toBeGreaterThan(t1.reduce((a, b) => a + b));
    // (The Mirror Hall's Passage stays square, docs/plans/mirror.md.)
    const mirrors = (t: TuningData, seed: number, floor: number) => planOf(t, seed, floor).halls.flatMap((h, k) => (h.kind === 'Mirror' ? [k] : []));
    for (const floor of [2, 5, 9]) {
      expect(count(forced, floor).filter((n) => n > 0).length).toBeGreaterThanOrEqual(17);
      for (let seed = 1; seed <= 20; seed++) expect(planOf(forced, seed, floor).passages.filter((p) => p.shape === 'L' && !mirrors(forced, seed, floor).includes(p.a) && !mirrors(forced, seed, floor).includes(p.b))).toEqual([]);
    }
  });

  it('keeps its rules: 45 degrees, walls on the grid and off the dots, clear of every Hall and Passage, and the judge agrees', () => {
    let [bent, diagonal, sloped] = [0, 0, 0];
    for (const [t, cases] of [[forced, CASES], [octagons, DIAGONAL]] as const)
      for (const [seed, floor] of cases) {
        const p = planOf(t, seed, floor);
        expect(judged(t, p).filter((r) => !judged(noAngled(t), planOf(noAngled(t), seed, floor)).includes(r))).toEqual([]);
        for (const pass of angled(p)) {
          const q = pass.pieces.find((w) => w.outline)!;
          const o = q.outline!;
          expect(isConvex(o)).toBe(true);
          expect(o.every((c) => Number.isInteger(c.x * 2) && Number.isInteger(c.z * 2))).toBe(true);
          for (const [a, b] of slanted(o))
            for (let x = 2 * Math.floor(q.rect.x0 / 2); x <= q.rect.x1 + 2; x += 2) for (let z = 2 * Math.floor(q.rect.z0 / 2); z <= q.rect.z1 + 2; z += 2) expect(segGap(a, b, x, z)).toBeGreaterThanOrEqual(0.7);
          if (pass.shape === 'diagonal') {
            diagonal++;
            expect([pass.pieces.length, o.length, pass.ya]).toEqual([1, 4, pass.yb]);
            for (const [k, side] of [[pass.a, pass.sideA], [pass.b, pass.sideB]] as const) expect(p.halls[k]!.doors[side]).toBeUndefined();
          } else {
            bent++;
            sloped += pass.ya === pass.yb ? 0 : 1;
            expect([pass.pieces.length, o.length, q.y0]).toEqual([3, 6, q.y1]);
            // Its end legs are the L's, cut short: the doorways as before.
            for (const leg of [pass.pieces[0]!, pass.pieces[2]!]) {
              const length = leg.axis === 'x' ? leg.rect.x1 - leg.rect.x0 : leg.rect.z1 - leg.rect.z0;
              expect(length).toBeGreaterThanOrEqual(leg.y0 === leg.y1 ? 2 : 4);
              for (const h of p.halls) expect(polygonsApart(rectCorners(leg.rect), h.outline ?? rectCorners(h.rect), 0)).toBe(true);
            }
          }
        }
      }
    expect(bent).toBeGreaterThan(50);
    expect(diagonal).toBeGreaterThanOrEqual(DIAGONAL.length);
    expect(sloped).toBeGreaterThan(5);
  });
});

describe('the judge on an angled Passage', () => {
  const plan = planOf(forced, 2, 9);
  const diag = planOf(octagons, ...DIAGONAL[0]);
  const why = (t: TuningData, base: FloorPlan, n: number, change: (p: DelverPassage) => Partial<DelverPassage>): string =>
    judged(t, { ...base, passages: base.passages.map((p, i) => (i === n ? { ...p, ...change(p) } : p)) }).filter((x) => !judged(t, base).includes(x)).join('\n');
  const bent = plan.passages.findIndex((p) => p.shape === 'bent');
  const end = diag.passages.findIndex((p) => p.shape === 'diagonal');
  const middle = (p: DelverPassage, change: (q: DelverPassage['pieces'][number]) => Partial<DelverPassage['pieces'][number]>): Partial<DelverPassage> => ({ pieces: p.pieces.map((q) => (q.outline ? { ...q, ...change(q) } : q)) });
  const moved = (p: DelverPassage, dx: number, dz: number) => middle(p, (q) => ({ outline: q.outline!.map((c) => ({ x: c.x + dx, z: c.z + dz })), rect: { x0: q.rect.x0 + dx, z0: q.rect.z0 + dz, x1: q.rect.x1 + dx, z1: q.rect.z1 + dz } }));

  it('refuses a shape without its piece, one off 45 degrees, on the dots, too narrow or through a Hall or Passage', () => {
    expect(why(forced, plan, bent, () => ({ shape: 'L' }))).toMatch(/shape is L with an angled piece/);
    expect(why(forced, plan, bent, (p) => middle(p, (q) => ({ line: [q.line![0], { x: q.line![1].x + 1, z: q.line![1].z }] })))).toMatch(/does not run at 45 degrees/);
    expect(why(forced, plan, bent, (p) => moved(p, 1, 0))).toMatch(/on the field's dots/);
    expect(why(octagons, diag, end, (p) => middle(p, (q) => {
      // The two walls drawn in to 1.5 m each side of the line.
      const [a, b] = q.line!;
      const [sx, sz] = [Math.sign(b.x - a.x), Math.sign(b.z - a.z)];
      return { outline: q.outline!.map((c) => { const t = sx * (c.x - a.x) - sz * (c.z - a.z); const d = (t > 0 ? 1 : -1) * (ANGLED_HALF - 1); return { x: c.x - (sx * d) / 2, z: c.z + (sz * d) / 2 }; }) };
    }))).toMatch(/is under 3 m wide/);
    const h = plan.halls[plan.passages[bent]!.a]!;
    expect(why(forced, plan, bent, (p) => {
      const q = p.pieces[1]!;
      return moved(p, Math.round(h.cx - (q.rect.x0 + q.rect.x1) / 2), Math.round(h.cz - (q.rect.z0 + q.rect.z1) / 2));
    })).toMatch(new RegExp(`is within 1 m of ${h.id}|overlaps ${h.id}`));
    const other = plan.passages.find((p, i) => i !== bent && p.shape === 'bent')!;
    expect(why(forced, plan, bent, (p) => {
      const [q, w] = [p.pieces[1]!, other.pieces[1]!];
      return moved(p, w.rect.x0 - q.rect.x0, w.rect.z0 - q.rect.z0);
    })).toMatch(new RegExp(`is within 1 m of ${other.id}|overlaps ${other.id}`));
  });

  it('refuses a diagonal one that slopes, or leaves a Hall\'s slanted side', () => {
    expect(why(octagons, diag, end, (p) => ({ yb: p.yb + 2 }))).toMatch(/is diagonal and not level/);
    expect(why(octagons, diag, end, (p) => {
      const [a, b] = p.pieces[0]!.line!;
      const [sx, sz] = [Math.sign(b.x - a.x), Math.sign(b.z - a.z)];
      return middle(p, () => ({ line: [{ x: a.x + sx * 4, z: a.z - sz * 4 }, { x: b.x + sx * 4, z: b.z - sz * 4 }] }));
    })).toMatch(/is not on a slanted side of/);
  });
});

describe('angled Passages, built', () => {
  const built: (readonly [TuningData, number, number, DelverFloor])[] = ([[forced, 2, 9], [forced, 3, 5], [octagons, 83, 8], [octagons, 120, 6]] as const).map(([t, seed, floor]) => [t, seed, floor, delverFloor(t, seed, floor)] as const);
  const all = built.flatMap(([, , , f]) => angled(f.plan).map((p) => [f, p] as const));

  it('stand in Floors that pass the judge and the checks, floor over every angled piece and none past its walls', () => {
    for (const [t, , , f] of built) {
      expect(f.judgement).toEqual({ ok: true, reasons: [] });
      expect(compileDraft(f.source, f.battle).warnings.filter((w) => /pass\d/.test(w.brush ?? '')).map((w) => `${w.brush} ${w.message}`)).toEqual([]);
      expect(checkMap(f.source, { ...t, battle: f.battle }).issues.filter((i) => i.kind === 'warbands' || i.kind === 'unreachable')).toEqual([]);
    }
    expect(all.filter(([, p]) => p.shape === 'diagonal').length).toBeGreaterThanOrEqual(2);
    for (const [f, p] of all) {
      const q = p.pieces.find((w) => w.outline)!;
      const floors = (x: number, z: number) => surfacesAt(f.field.arena, x, z).filter((s) => Math.abs(surfaceHeight(f.field.arena, s, x, z) - q.y0) < 0.01).length;
      for (const s of onFloor(q, 0.1)) expect(floors(s.x, s.z), `${p.id} (${s.x}, ${s.z})`).toBeGreaterThan(0);
      for (let x = q.rect.x0 + 0.21; x < q.rect.x1; x += 0.8)
        for (let z = q.rect.z0 + 0.23; z < q.rect.z1; z += 0.8) {
          const elsewhere = f.plan.halls.some((h) => x >= h.rect.x0 && x <= h.rect.x1 && z >= h.rect.z0 && z <= h.rect.z1) || p.pieces.some((w) => onPiece(w, x, z, 0.05));
          if (!elsewhere) expect(floors(x, z), `${p.id} (${x}, ${z}) past its walls`).toBe(0);
        }
    }
  }, 300000);

  it('leave no dead spot: the field to every point of an angled floor reaches the Entrance', () => {
    for (const [, , , f] of built) {
      const F = destinationFields(f.battle, f.field);
      const sp = f.plan.markers.spawns[0]!;
      const node = nodeIn(F, cellAt(F, sp.x, sp.z), floorNear(f.field.arena, sp.x, sp.z, sp.y));
      for (const p of angled(f.plan))
        for (const s of onFloor(p.pieces.find((w) => w.outline)!, 0.35)) expect(distanceTo(F, s.x, s.z, floorNear(f.field.arena, s.x, s.z, s.y))[node], `${p.id} (${s.x}, ${s.z})`).toBeGreaterThanOrEqual(0);
    }
  }, 300000);

  it('stick no Fighter: the AI walks each one both ways, Hall to Hall', () => {
    for (const [f, p] of all) {
      const [a, b] = beyond(p, 1.5);
      for (const [from, to] of [[a!, b!], [b!, a!]]) {
        const target: NavTarget = { label: p.id, ...to! };
        expect(walkAll({ ...shipped, battle: f.battle }, f.field.arena, from!, [target]).map((l) => `${l.target.label}: ${l.outcome}`), `${p.id}`).toEqual([`${p.id}: arrived`]);
      }
    }
  }, 600000);

  it('stick no Warband: a real one chases a Fighter through each one, both ways', () => {
    let walked = 0;
    for (const [t, seed, floor] of built) {
      const w = floorWalker(t, seed, floor);
      for (const p of angled(w.built.plan)) {
        const [a, b] = beyond(p, 1.5).map((s) => w.spot(s.x, s.z, s.y));
        for (const [from, to] of [[a!, b!], [b!, a!]] as const) {
          walked++;
          expect(w.chases(from, to), `${seed}/${floor} ${p.id} (${p.shape}) from (${from.x}, ${from.z})`).toBe(true);
        }
      }
    }
    expect(walked).toBeGreaterThan(8);
  }, 600000);

  it('reveal by their floor, not their bounds', () => {
    for (const [f, p] of all) {
      const n = f.plan.halls.length + f.plan.passages.indexOf(p);
      const q = p.pieces.find((w) => w.outline)!;
      for (const s of onFloor(q, 0.1)) expect(revealPlace(f.plan, s.x, s.z)).toBe(n);
      for (const c of rectCorners(q.rect)) if (!onPiece(q, c.x, c.z, 0.05)) expect(revealPlace(f.plan, c.x, c.z)).not.toBe(n);
    }
  });

  it('keep every drop and revive on their floor', () => {
    for (const [f, p] of all) {
      const q = p.pieces.find((w) => w.outline)!;
      for (const s of onFloor(q, 0.1)) {
        for (const d of dropSpots(f.plan, f.field.arena, f.battle.levels, s.x, s.z, s.y, 5)) expect(q.outline && onPiece(q, d.x, d.z), `${p.id} drop (${d.x}, ${d.z})`).toBe(true);
        const r = reviveFit(f.plan, s.x, s.z)({ x: s.x + 2, z: s.z - 2 });
        expect(onPiece(q, r.x, r.z), `${p.id} revive (${r.x}, ${r.z})`).toBe(true);
      }
    }
  });

  it('keep a drop in a short end leg by it: on the angled piece beside it, not in the far leg', () => {
    let short = 0;
    for (const [f, p] of all) {
      if (p.shape !== 'bent') continue;
      const q = p.pieces[1]!;
      for (const [leg, y] of [[p.pieces[0]!, p.ya], [p.pieces[2]!, p.yb]] as const) {
        const { x0, z0, x1, z1 } = leg.rect;
        if (Math.max(x1 - x0, z1 - z0) >= 4) continue;
        short++;
        const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
        const spots = dropSpots(f.plan, f.field.arena, f.battle.levels, x, z, y, 5);
        expect(spots.length).toBe(5);
        for (const d of spots) {
          expect(onPiece(q, d.x, d.z), `${p.id} drop (${d.x}, ${d.z})`).toBe(true);
          expect(Math.hypot(d.x - x, d.z - z), `${p.id} drop (${d.x}, ${d.z})`).toBeLessThan(10);
        }
      }
    }
    expect(short).toBeGreaterThan(3);
  });

  it('hang their sconces and heaps on their walls, none in the way of a doorway', () => {
    for (const [, , , f] of built) {
      const flames = sconcesOf(f.plan, f.field.arena);
      const { heaps } = clutterOf(f.plan, f.field.arena, { fireRadius: 4, flames });
      expect(angled(f.plan).some((p) => flames.some((s) => onPiece(p.pieces.find((w) => w.outline)!, s.x, s.z)))).toBe(true);
      for (const p of angled(f.plan)) {
        const q = p.pieces.find((w) => w.outline)!;
        const walls = slanted(q.outline!);
        const near = (s: { x: number; z: number }) => onPiece(q, s.x, s.z);
        if (Math.max(...walls.map(([a, b]) => Math.hypot(b.x - a.x, b.z - a.z))) > 12) expect(flames.filter(near).length, p.id).toBeGreaterThan(0);
        for (const s of [...flames.filter(near), ...heaps.filter(near)]) expect(Math.min(...walls.map(([a, b]) => segGap(a, b, s.x, s.z))), p.id).toBeLessThan(1);
      }
    }
  });

  it('are drawn by their outlines on the Floor Map, with a slanted stub at a diagonal one\'s unexplored doorway', () => {
    for (const [f, p] of all) {
      const n = f.plan.passages.indexOf(p);
      const status = { gateOpen: true, restUsed: [], pickups: [] };
      const layout = (revealed: readonly number[]) => delverMapLayout(f.plan, revealed, [], -1, status);
      const hall = withReveal(emptyReveal(f.plan), p.a);
      const seen = layout(withReveal(hall, f.plan.halls.length + n));
      const outlines = seen.rects.filter((r) => !r.hall && r.outline);
      expect(outlines.map((r) => r.outline!.length)).toEqual([p.shape === 'diagonal' ? 4 : 6]);
      for (const c of outlines[0]!.outline!) expect(c.x > 0 && c.x < 1 && c.y > 0 && c.y < 1).toBe(true);
      // Unexplored: no floor of it, and a stub at the revealed Hall.
      expect(layout(hall).rects.filter((r) => !r.hall)).toEqual([]);
      const stubs = delverDoorStubs(f.plan, hall).filter((s) => (p.shape === 'diagonal' ? s.slant && s.slant.from.x === p.pieces[0]!.line![0].x && s.slant.from.z === p.pieces[0]!.line![0].z : !s.slant));
      expect(stubs.length).toBeGreaterThan(0);
      expect(layout(hall).doors.filter((d) => d.slant).length).toBe(f.plan.passages.filter((w) => w.shape === 'diagonal' && (w.a === p.a || w.b === p.a)).length);
    }
  });
});

/** Shipped Floors (drawn rooms off, as every golden pin) with angled Passages, pinned at `DELVER_VERSION` 36. */
const PINS: readonly { seed: number; floor: number; angled: number; hash: string; plan: string }[] = [
  { seed: 8, floor: 8, angled: 4, hash: '4dfc1599', plan: 'd0efe2d5' },
  { seed: 16, floor: 7, angled: 5, hash: '9a302770', plan: 'd764008a' },
  { seed: 34, floor: 7, angled: 5, hash: '6f8535b1', plan: '098f9077' },
  { seed: 36, floor: 9, angled: 3, hash: 'df03d4c7', plan: '4a3bd951' },
];

describe('golden Delver Floors with angled Passages (Stage 12)', () => {
  const base = everyFloorRests(noRooms(shipped));
  const { angledPercent, shapes, galleries } = shipped.delver.floor;
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, angledPercent: angledPercent!, shapes, galleries } } };
  for (const { seed, floor, angled: count, hash, plan: planHash } of PINS)
    it(`seed ${seed}, Floor ${floor}: ${count} angled Passages, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ angled: angled(a.plan).length, hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ angled: count, hash, plan: planHash, attempts: 1 });
    });
});
