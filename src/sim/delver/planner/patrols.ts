/**
 * `planFloor`'s step 8 (docs/plans/delver.md, Stage 1): the Warbands' patrols, along the loops' cycles and then out-and-back routes.
 */
import { dijkstra, type Edge } from '../geometry';
import type { DelverPatrol } from '../plan';
import type { FloorBuilder } from './builder';
import { SALT } from './salt';

/**
 * 8. Patrol loops: each loop Passage closes the tree path between its Halls into a cycle.
 */
export function drawPatrols(b: FloorBuilder): DelverPatrol[] {
  const { t, halls, plannedPassages, entrance, isInLine, pick, hy } = b;
  const n = halls.length;
  /** A Hall no patrol walks: the Entrance, the Mirror Hall, and (unless `patrolsInLine`) the Halls in line with it. */
  const offPatrol = (h: number): boolean => h === entrance || b.kind[h] === 'Mirror' || (!t.patrolsInLine && isInLine[h]!);
  const treeEdges: Edge[][] = halls.map(() => []);
  plannedPassages.forEach((p) => {
    if (p.loop) return;
    treeEdges[p.a]!.push({ to: p.b, w: 1 });
    treeEdges[p.b]!.push({ to: p.a, w: 1 });
  });
  const cycles: { halls: number[]; order: number }[] = [];
  plannedPassages.forEach((p, order) => {
    if (!p.loop) return;
    const { pred: up } = dijkstra(treeEdges, [p.a]);
    const path: number[] = [];
    for (let h = p.b; h !== -1; h = up[h]!) path.push(h);
    path.reverse();
    if (path.some(offPatrol)) return;
    cycles.push({ halls: path, order });
  });
  cycles.sort((a, b) => b.halls.length - a.halls.length || a.order - b.order);
  const patrolHalls: number[][] = cycles.slice(0, t.patrols).map((c) => c.halls);
  // 8'. Out-and-back routes fill the slots no loop did: the tree path between two Halls (`routeHalls` Halls long, the Entrance and the in-line
  // Halls never on it unless `patrolsInLine`; it may share Halls with another patrol, never be another route), the longest such paths first, one picked by seed; walked A … B and back.
  const [routeMin, routeMax] = t.routeHalls ?? [0, 0];
  if (routeMax > 0 && patrolHalls.length < t.patrols) {
    const paths: number[][] = [];
    for (let a = 0; a < n; a++) {
      const { pred: up } = dijkstra(treeEdges, [a]);
      for (let b = a + 1; b < n; b++) {
        const path: number[] = [];
        for (let h = b; h !== -1 && path.length <= routeMax; h = up[h]!) path.push(h);
        if (path[path.length - 1] !== a || path.length < routeMin || path.length > routeMax) continue;
        if (path.some(offPatrol)) continue;
        paths.push(path.reverse());
      }
    }
    while (patrolHalls.length < t.patrols && paths.length > 0) {
      const longest = Math.max(...paths.map((p) => p.length));
      const best = paths.filter((p) => p.length === longest);
      const path = best[pick(patrolHalls.length, SALT.route, best.length)]!;
      paths.splice(paths.indexOf(path), 1);
      patrolHalls.push([...path, ...path.slice(1, -1).reverse()]);
    }
  }
  return patrolHalls.map((c) => ({
    halls: c,
    points: c.map((h) => ({ x: halls[h]!.cx, y: hy(h), z: halls[h]!.cz })),
  }));
}
