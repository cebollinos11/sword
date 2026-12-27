"""
The floor plan of the Palace, the fifth hand-built Battle map (ADR 0022): what `art/build_battle_palace.py` writes as the Battle map and
builds the look on. Plain Python: no Blender, no numpy.

Game coordinates (x east, y up, z toward Team 1; facing 0 looks along +z). The map is its own half turn: every rectangle laid here is laid
again half a turn round (`both`), so the Treasure Vault (west) and the Throne Hall (east) are one room twice, and only their look differs.

- The Court of the Lamp: open to the sky, 42 m square, its four rills meeting at a pavilion of four piers (Objective C, on the ground) that
  bears the golden lamp. A pinwheel of four ramps climbs from the court to the galleries.
- The galleries: an arcade on the ground right round the court and a floor over it at 5 m, which runs on into a terrace over each gate.
- The halls: the Vault (B) and the Throne Hall (D), two storeys high under a dome each, with a balcony off the gallery and a ramp down from it.
- The roof gardens, at 10 m, on the south-west and north-east corners (A and E), each climbed to from the terrace and from the hall's balcony.
- The water terraces, at 5 m, on the other two corners, with a stair straight up from the gardens outside.
- The gardens, north and south: a long pool on the axis, clipped hedges, palms, and two flights of stairs up to each terrace.
- Dunes beyond.

The plan is one raster of 1.5 m cells over the 120 m square round the palace. A cell holds floors at any heights, or is solid up to a height
(`VOIDS`: a wall, a pier, a hedge). Under its lowest floor a cell is solid; between two floors it is air.
"""
import json
import math

HALF = 100.0  # the field's half side (battle.field.size / 2)
FRONT = 70.0  # Team 0's front rank stands at z = -FRONT, on the sand before the garden
BASE = 88.0  # each Team's Base, behind its deployment
ARMY_SIZE = {'standard': 144, 'max': 144}  # as the other hand-built maps'
TICKETS = 2.4

U = 1.5
DOMAIN = 60.0
N = int(DOMAIN / U)  # cells each side of the centre
RAIL = 1.0
STEP = 0.25  # a stair's rise
EPS = 1e-6
G, F, T = 0.0, 5.0, 10.0  # the ground, the galleries' floor, the roof gardens
POOL = 0.3  # a pool's floor lies this far under its rim: within a Soldier's step, so it is waded through
WALL_TOP = 14.0  # the halls' walls
HEDGE = 3.5  # over any Jump

FLOORS = {}  # (i, j): set of heights
VOIDS = {}  # (i, j): the height it is solid to
RAMPS = []


def centre(i):
    return (i + 0.5) * U


def cells_in(x0, x1, z0, z1):
    for v in (x0, x1, z0, z1):
        assert abs(v / U - round(v / U)) < EPS, (x0, x1, z0, z1)
    return [(i, j) for i in range(max(-N, round(x0 / U)), min(N, round(x1 / U))) for j in range(max(-N, round(z0 / U)), min(N, round(z1 / U)))]


def turn(r):
    """A rectangle (x0, x1, z0, z1) half a turn round."""
    return (-r[1], -r[0], -r[3], -r[2])


def both(r):
    return (r,) if turn(r) == r else (r, turn(r))


def only(rect, *heights):
    """Floors at just these heights."""
    for r in both(rect):
        for c in cells_in(*r):
            VOIDS.pop(c, None)
            FLOORS[c] = set(heights)


def add(rect, h):
    for r in both(rect):
        for c in cells_in(*r):
            VOIDS.pop(c, None)
            FLOORS.setdefault(c, set()).add(h)


def cut(rect, h):
    for r in both(rect):
        for c in cells_in(*r):
            FLOORS[c].discard(h)


def void(rect, top):
    for r in both(rect):
        for c in cells_in(*r):
            FLOORS.pop(c, None)
            VOIDS[c] = top


FAR = {'-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z'}


class Ramp:
    """A slope over `rect` from `lo` up to `hi` at its `high` side. `sunk`: cut down into a floor at `hi`, not standing on one at `lo`."""

    def __init__(self, id, rect, lo, hi, high, sunk=False):
        self.id, self.rect, self.lo, self.hi, self.high, self.sunk = id, rect, lo, hi, high, sunk

    def height(self, x, z):
        x0, x1, z0, z1 = self.rect
        t = {'-x': (x1 - x) / (x1 - x0), '+x': (x - x0) / (x1 - x0), '-z': (z1 - z) / (z1 - z0), '+z': (z - z0) / (z1 - z0)}[self.high]
        return self.lo + (self.hi - self.lo) * t

    def corners(self):
        x0, x1, z0, z1 = self.rect
        return [(x, self.height(x, z), z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]

    def along_x(self):
        return self.high in ('-x', '+x')

    def rails(self):
        """The Walls down its two long sides, in 3 m lengths that step up with it: (id, a, b, bottom, top)."""
        x0, x1, z0, z1 = self.rect
        a0, a1 = (x0, x1) if self.along_x() else (z0, z1)
        n = round((a1 - a0) / 3.0)
        out = []
        for side, c in enumerate((z0, z1) if self.along_x() else (x0, x1)):
            for k in range(n):
                s0, s1 = a0 + (a1 - a0) * k / n, a0 + (a1 - a0) * (k + 1) / n
                a, b = ((s0, c), (s1, c)) if self.along_x() else ((c, s0), (c, s1))
                top = self.hi if self.sunk else max(self.height(*a), self.height(*b))
                out.append((f'{self.id}_{side}{k}', a, b, self.lo - 1.0, round(top + RAIL, 4)))
        return out


def ramp(id, rect, lo, hi, high, sunk=False):
    pair = [(id, rect, high)] + [(id + 't', turn(rect), FAR[high])]
    for i, r, hs in pair:
        RAMPS.append(Ramp(i, r, lo, hi, hs, sunk))
        for c in cells_in(*r):
            VOIDS.pop(c, None)
            FLOORS[c] = set()


def lay():
    only((-60, 60, -60, 60), G)
    void((-51, 51, -36, 36), WALL_TOP)
    # The corners: a roof garden (south-west) and a water terrace (south-east).
    only((-51, -27, -36, -15), T)
    only((27, 51, -36, -15), F)
    # The terrace over the gate, and the gallery round the court.
    only((-27, 27, -36, -21), F)
    only((-27, -21, -21, 21), F)
    only((-21, 21, -21, 21), G)
    # The arcade under the gallery, and the gate's passage.
    add((-27, 27, -27, -21), G)
    add((-27, -21, -21, 21), G)
    add((-6, 6, -36, -27), G)
    # The arcade's piers: on the ground only under the terraces, up to the roof along the side galleries (but where a ramp lands).
    for a in (4.5, 10.5, 16.5):
        for s in (a, -a - U):
            cut((s, s + U, -22.5, -21), G)
            if -21 <= s < -15:
                cut((-22.5, -21, s, s + U), G)
            else:
                void((-22.5, -21, s, s + U), T)
    void((21, 22.5, -22.5, -21), T)
    void((-22.5, -21, -22.5, -21), T)
    # The west hall (the Vault); its half turn is the Throne Hall.
    only((-48, -28.5, -12, 12), G)
    add((-33, -28.5, -12, 12), F)
    only((-28.5, -27, -12, 12), F)
    add((-28.5, -27, -4.5, 4.5), G)
    for z in (-12, -6, 4.5, 10.5):
        void((-28.5, -27, z, z + U), WALL_TOP)
    only((-33, -27, -15, -12), F)
    only((-33, -27, 12, 15), F)
    only((-51, -48, 6, 10.5), G)
    void((-48, -45, -4.5, 4.5), WALL_TOP)  # the hoard, or the throne
    # The ramps.
    ramp('hall', (-45, -33, -12, -6), G, F, '+x')
    ramp('court_a', (-21, -9, -21, -15), G, F, '-x')
    ramp('court_b', (15, 21, -21, -9), G, F, '-z')
    ramp('garden_a', (-21, -15, -48, -36), G, F, '+z')
    ramp('garden_b', (15, 21, -48, -36), G, F, '+z')
    ramp('roof_a', (-33, -27, -27, -15), F, T, '-z', sunk=True)
    ramp('roof_b', (-39, -27, -36, -30), F, T, '-x', sunk=True)
    ramp('side', (39, 51, -30, -24), G, F, '-x', sunk=True)
    # The pavilion's piers, the great portal's, the corner turret and the minaret.
    void((6, 9, 6, 9), T)
    void((6, 9, -9, -6), T)
    void((-9, -6, -36, -34.5), 17.0)
    void((6, 9, -36, -34.5), 17.0)
    void((-51, -48, -36, -33), 15.0)
    void((48, 51, -36, -33), 34.0)
    # Orange trees in tubs on the terrace, hedges and palms in the gardens.
    for x in (-13.5, 10.5):
        void((x, x + 3, -31.5, -28.5), F + HEDGE)
    for x in (-10.5, 9):
        void((x, x + U, -57, -42), HEDGE)
    for x in PALM_X:
        for z in PALM_Z:
            void((x - U, x + U, z - U, z + U), HEDGE)
    # The water: a long pool before each gate, the court's four rills, one beside each hall, one on each water terrace.
    for h, rect in POOLS:
        only(rect, h)


PALM_X = (-45, -36, -27, 27, 36, 45)
PALM_Z = (-52.5, -42)
POOLS = [
    (G - POOL, (-3, 3, -57, -40.5)),
    (G - POOL, (-1.5, 1.5, -18, -9)),
    (G - POOL, (-18, -9, -1.5, 1.5)),
    (G - POOL, (-58.5, -54, -7.5, 4.5)),
    (F - POOL, (30, 36, -28.5, -21)),
]
lay()
RAMP_AT = {c: r for r in RAMPS for c in cells_in(*r.rect)}

# In the order a Battle numbers them: Objective k is Objective 4 - k half a turn round. id, x, z, weight, y (its floor)
OBJECTIVES = [
    ('A', -43.5, -24.0, 1.0, T),
    ('B', -37.5, 0.0, 1.1, G),
    ('C', 0.0, 0.0, 1.4, G),
    ('D', 37.5, 0.0, 1.1, G),
    ('E', 43.5, 24.0, 1.0, T),
]


def rects_of(cells):
    """`cells` as rectangles (x0, x1, z0, z1), the largest first."""
    left = set(cells)
    out = []
    while left:
        i0, j0 = min(left, key=lambda c: (c[1], c[0]))
        best = None
        i1 = i0
        width = 0
        while (i1, j0) in left:
            i1 += 1
        for w in range(i1 - i0, 0, -1):
            j1 = j0 + 1
            while all((i, j1) in left for i in range(i0, i0 + w)):
                j1 += 1
            if best is None or w * (j1 - j0) > best[0]:
                best = (w * (j1 - j0), w, j1)
        _, w, j1 = best
        for i in range(i0, i0 + w):
            for j in range(j0, j1):
                left.discard((i, j))
        out.append((i0 * U, (i0 + w) * U, j0 * U, j1 * U))
    return sorted(out, key=lambda r: (r[2], r[0]))


def levels():
    out = {}
    for c, hs in FLOORS.items():
        for h in hs:
            out.setdefault(h, set()).add(c)
    return out


def dune(x, z):
    """The sand beyond the garden (m), its own half turn; flat round the palace, and where each army deploys and has its Base."""
    def bumps(x, z):
        return 3.6 * ((math.sin(0.07 * x + 0.035 * z + 0.7) + 1) / 2) * ((math.sin(0.055 * z - 0.03 * x + 2.1) + 1) / 2) + 0.9 * (math.sin(0.1 * x + 0.12 * z) + 1) / 2
    d_box = math.hypot(max(abs(x) - DOMAIN, 0), max(abs(z) - DOMAIN, 0))
    d = min(d_box, max(abs(x) - 40.0, 0))
    t = min(1.0, d / 22.0)
    return round(t * t * (3 - 2 * t) * (bumps(x, z) + bumps(-x, -z)) / 2, 4)


DUNE_STEP = 20.0


def dune_triangles():
    out = []
    n = round(2 * HALF / DUNE_STEP)
    at = lambda k: -HALF + DUNE_STEP * k
    p = lambda x, z: (x, dune(x, z), z)
    for a in range(n):
        for b in range(n):
            x0, x1, z0, z1 = at(a), at(a + 1), at(b), at(b + 1)
            if x0 >= -DOMAIN and x1 <= DOMAIN and z0 >= -DOMAIN and z1 <= DOMAIN:
                continue
            out.append((f'h{a}{b}a', [p(x0, z0), p(x1, z0), p(x1, z1)]))
            out.append((f'h{a}{b}b', [p(x0, z0), p(x1, z1), p(x0, z1)]))
    return out


def dune_surface(x, z):
    """The height of the dunes' mesh (not the curve under it) at (x, z)."""
    if max(abs(x), abs(z)) <= DOMAIN:
        return 0.0
    x0 = -HALF + DUNE_STEP * min(max(int((x + HALF) // DUNE_STEP), 0), round(2 * HALF / DUNE_STEP) - 1)
    z0 = -HALF + DUNE_STEP * min(max(int((z + HALF) // DUNE_STEP), 0), round(2 * HALF / DUNE_STEP) - 1)
    u, v = (x - x0) / DUNE_STEP, (z - z0) / DUNE_STEP
    h00, h11 = dune(x0, z0), dune(x0 + DUNE_STEP, z0 + DUNE_STEP)
    if u >= v:
        h = dune(x0 + DUNE_STEP, z0)
        return h00 + u * (h - h00) + v * (h11 - h)
    h = dune(x0, z0 + DUNE_STEP)
    return h00 + v * (h - h00) + u * (h11 - h)


def walk_surfaces():
    out = []
    for h, cells in sorted(levels().items()):
        south = rects_of([c for c in cells if c[1] < 0])  # the north half is the south's, turned: the same surfaces for both Teams
        for k, (x0, x1, z0, z1) in enumerate(south + [turn(r) for r in south]):
            out.append((f'L{round(h * 10):03d}_{k:03d}', [(x0, h, z0), (x1, h, z0), (x1, h, z1), (x0, h, z1)]))
    out += [(f'ramp_{r.id}', r.corners()) for r in RAMPS]
    return out + dune_triangles()


def edges():
    """Every side of a floor's cell a body may not cross: (kind, a, b, y, top, (di, dj)), `kind` a 'face' (what is beyond is solid, up to
    `top`) or a 'rail' (a parapet over a drop)."""
    out = []
    for c, hs in FLOORS.items():
        i, j = c
        for h in hs:
            for di, dj in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                n = (i + di, j + dj)
                if not (-N <= n[0] < N and -N <= n[1] < N):
                    continue
                if di:
                    x = (i + 1) * U if di > 0 else i * U
                    a, b = (x, j * U), (x, (j + 1) * U)
                else:
                    z = (j + 1) * U if dj > 0 else j * U
                    a, b = (i * U, z), ((i + 1) * U, z)
                if n in VOIDS:
                    if VOIDS[n] > h + EPS:
                        out.append(('face', a, b, h, VOIDS[n], (di, dj)))
                    else:
                        out.append(('rail', a, b, h, h + RAIL, (di, dj)))
                    continue
                if n in RAMP_AT:
                    r = RAMP_AT[n]
                    ya, yb = r.height(*a), r.height(*b)
                    if (di != 0) == r.along_x():  # one of its ends
                        if abs(ya - h) < 0.05:
                            continue
                        out.append(('face', a, b, h, ya, (di, dj)) if ya > h else ('rail', a, b, h, h + RAIL, (di, dj)))
                    elif h >= r.hi - EPS:  # looking down into it; from below, its own rail stands there
                        out.append(('rail', a, b, h, h + RAIL, (di, dj)))
                    elif r.sunk:  # from outside the floor it is cut into: that floor's own wall
                        out.append(('face', a, b, h, r.hi + RAIL, (di, dj)))
                    continue
                there = FLOORS[n]
                if any(abs(l - h) < 0.35 for l in there):
                    continue
                if any(l < h for l in there):
                    out.append(('rail', a, b, h, h + RAIL, (di, dj)))
                else:
                    out.append(('face', a, b, h, min(there), (di, dj)))
    return out


def merged(es):
    """Touching edges in one line, of one kind, height, top and side, as one: (kind, axis, coord, lo, hi, y, top, (di, dj))."""
    groups = {}
    for kind, a, b, y, top, side in es:
        axis = 'x' if side[0] else 'z'
        coord, lo, hi = (a[0], a[1], b[1]) if axis == 'x' else (a[1], a[0], b[0])
        groups.setdefault((axis, coord, kind, y, round(top, 4), side), []).append((lo, hi))
    out = []
    for (axis, coord, kind, y, top, side), spans in sorted(groups.items()):
        spans.sort()
        cur = list(spans[0])
        for lo, hi in spans[1:] + [(1e9, 1e9)]:
            if lo <= cur[1] + EPS:
                cur[1] = max(cur[1], hi)
            else:
                out.append((kind, axis, coord, cur[0], cur[1], y, top, side))
                cur = [lo, hi]
    return out


def walls():
    # A wall seen from two floors, or from both its sides, is one Wall: the heights over one stretch are joined.
    stretches = {}
    for kind, axis, coord, lo, hi, y, top, _ in merged(edges()):
        stretches.setdefault((axis, coord, lo, hi), []).append((y - 1.0 if kind == 'face' else y, top))
    out = []
    for (axis, coord, lo, hi), spans in sorted(stretches.items()):
        a, b = ((coord, lo), (coord, hi)) if axis == 'x' else ((lo, coord), (hi, coord))
        joined = []
        for bottom, top in sorted(spans):
            if joined and bottom <= joined[-1][1] + EPS:
                joined[-1][1] = max(joined[-1][1], top)
            else:
                joined.append([bottom, top])
        out += [(f'{len(out) + k:03d}', a, b, bottom, top) for k, (bottom, top) in enumerate(joined)]
    for r in RAMPS:
        out += r.rails()
    H = HALF
    out += [(i, a, b, -1.0, 4.0) for i, a, b in (('edge_s', (-H, -H), (H, -H)), ('edge_e', (H, -H), (H, H)), ('edge_n', (H, H), (-H, H)), ('edge_w', (-H, H), (-H, -H)))]
    return out


def battle_map():
    r = lambda v: round(v, 4) + 0.0
    return {
        'name': 'palace',
        'front': FRONT,
        'armySize': ARMY_SIZE,
        'ticketsPerSoldier': TICKETS,
        'bases': [[0.0, -BASE], [0.0, BASE]],
        'objectives': [{'id': i, 'x': x, 'z': z, 'weight': w, 'owner': -1, 'spawn': False, 'y': y} for i, x, z, w, y in OBJECTIVES],
        'blocks': [],
        'walls': [{'id': f'WALL_{i}', 'a': [r(a[0]), r(a[1])], 'b': [r(b[0]), r(b[1])], 'bottom': r(lo), 'top': r(hi)} for i, a, b, lo, hi in walls()],
        'walk': [{'id': f'WALK_{i}', 'points': [[r(v) for v in p] for p in pts], **({'stairs': STEP} if i.startswith('ramp') else {})} for i, pts in walk_surfaces()],
    }


def write_map(path):
    """One surface, Wall or Objective per line."""
    m = battle_map()
    lines = ['{']
    for key, value in m.items():
        if isinstance(value, list) and value and isinstance(value[0], dict):
            lines += [f'  "{key}": [', ',\n'.join('    ' + json.dumps(v) for v in value), '  ],']
        else:
            lines.append(f'  "{key}": {json.dumps(value)},')
    lines[-1] = lines[-1].rstrip(',')
    with open(path, 'w', newline='\n') as f:
        f.write('\n'.join(lines + ['}', '']))
    return m


def picture():
    """The plan as text, south at the bottom: a cell's highest floor (0 the ground, 5, T), ~ water, # solid, / a ramp."""
    rows = []
    for j in range(N - 1, -N - 1, -1):
        row = ''
        for i in range(-N, N):
            c = (i, j)
            row += '#' if c in VOIDS else '/' if c in RAMP_AT else '~' if any(h % 5 for h in FLOORS[c]) else {0: '.', 5: '5', 10: 'T'}[max(FLOORS[c])]
        rows.append(row)
    return '\n'.join(rows)


if __name__ == '__main__':
    print(picture())
    m = battle_map()
    print(len(m['walk']), 'Walk Surfaces', len(m['walls']), 'Walls')
