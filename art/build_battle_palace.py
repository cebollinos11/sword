"""
Builds the Palace, the fifth hand-built Battle map (ADR 0022): a Sultan's palace out of the Thousand and One Nights, by moonlight. This
script and the three it uses are the source of truth for both its halves (ADR 0006); re-run it to change the map.

    $PY art/build_battle_palace.py            the look and the map
    $PY art/build_battle_palace.py --plan     the map alone (any Python will do)

`$PY` is a Python with numpy, pillow, scikit-image, fast-simplification and Blender's `bpy` (its `mathutils` casts the light's rays):
`.claude/skills/make_model_opus56/scripts/setup.sh <folder>`, then `uv pip install --python $PY scikit-image fast-simplification`.

- `art/palace_plan.py`: the floors, Walls and Objectives -> data/battlemaps/palace.json. Read it for how the map is laid out.
- `art/palace_paint.py`: every texture, painted in code.
- `art/palace_kit.py`: the mesh kit, the light baked into the vertices, the .glb.
- this file: what stands on the plan -> public/models/arenas/battle_palace.glb.

The model names its own sky ('moonlit') on its root node, as a Map Editor map's does, and what moves (the genie, the carpets) is a node of its
own with a `motion` (`src/render/mapMotion.ts`). Most things are made once, in the south or the west, and turned half round for the other side;
the west hall is dressed as the Treasure Vault and the east as the Throne Hall.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import palace_plan as plan
from palace_plan import DOMAIN, F, G, HALF, T, U, WALL_TOP

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_GLB = os.path.join(REPO, 'public', 'models', 'arenas', 'battle_palace.glb')
OUT_JSON = os.path.join(REPO, 'data', 'battlemaps', 'palace.json')

if '--plan' in sys.argv:
    plan.write_map(OUT_JSON)
    sys.exit()

import numpy as np

import palace_paint as paint
from palace_kit import Light, Part, bake, grid, lin, unit, write_glb

rng = random.Random(1001)
GOLD, BRASS, FLAME, IRON = lin(0xf2b83c), lin(0xc98a2c), np.array([1.0, 0.78, 0.36]), lin(0x3b2a24)
WARM = np.array([1.0, 0.56, 0.22])
SLAB = 0.3  # a floor's thickness, seen from under it

whole, half, west, east = Part(), Part(), Part(), Part()  # as it stands; made in the south and turned too; the Vault; the Throne Hall (made in the west, then turned)
LIGHTS = {'whole': [], 'half': [], 'west': [], 'east': []}


def light(group, at, strength, reach, colour=WARM):
    LIGHTS[group].append(Light(at, colour * strength, reach))


# ---------------------------------------------------------------- floors, ceilings, walls, parapets


def floor_look(c, h):
    x, z = plan.centre(c[0]), plan.centre(c[1])
    ax, az = abs(x), abs(z)
    if round(h * 10) % 50:
        return 'PoolTiles'
    if h == T:
        return 'Terrace'
    if h == F:
        return 'Terrace' if az > 21 or ax > 33 else 'Arcade'
    if ax < 21 and az < 21:
        return 'Court'
    if ax < 27 and az < 36:
        return 'Arcade'
    if ax < 51 and az < 36:
        return 'VaultFloor' if x < 0 else 'ThroneFloor'
    # The gardens: a paved avenue and a path to each stair, lawn between.
    if az > 36 and ax < 51:
        stairs = 13.5 < ax < 22.5 and az < 58.5
        return 'Flags' if ax < 9 or stairs or az < 39 or 46.5 < az < 49.5 or az > 57 else 'Lawn'
    return 'Flags' if ax < 54 and az < 39 else 'Sand'


def floors():
    groups, ceilings = {}, {}
    for c, hs in plan.FLOORS.items():
        for h in hs:
            groups.setdefault((h, floor_look(c, h)), []).append(c)
            if any(l < h for l in hs):
                ceilings.setdefault(h, []).append(c)
    for (h, mat), cells in groups.items():
        for r in plan.rects_of(cells):
            whole.floor(mat, r, h, step=3.0 if mat in ('Sand', 'Lawn') else 1.5, size={'Sand': 6.0, 'Lawn': 4.5, 'Court': 6.0, 'Flags': 3.75, 'PoolTiles': 2.25}.get(mat, 3.0))
    for h, cells in ceilings.items():
        for r in plan.rects_of(cells):
            whole.floor('Coffers', r, h - SLAB, step=2.0, size=3.0, down=True)
    # The water, and the pools' stone lips.
    for h, rect in plan.POOLS:
        for x0, x1, z0, z1 in {rect, plan.turn(rect)}:
            whole.floor('Water', (x0, x1, z0, z1), h + 0.22, size=4.5, alpha=0.66, tint=np.array([1.2, 1.25, 1.3]))
            for a in ((x0 - 0.3, x1 + 0.3, z0 - 0.3, z0), (x0 - 0.3, x1 + 0.3, z1, z1 + 0.3), (x0 - 0.3, x0, z0, z1), (x1, x1 + 0.3, z0, z1)):
                whole.box('Plain', a[0], a[1], h, h + plan.POOL + 0.03, a[2], a[3], tint=lin(0xf4e7c8))


OWN = {}  # solid cells with a model of their own: their sides are not plain wall


def own(kind, rect):
    for r in plan.both(rect):
        for c in plan.cells_in(*r):
            OWN[c] = kind


for _x in (-10.5, 9):
    own('hedge', (_x, _x + U, -57, -42))
for _x in plan.PALM_X:
    for _z in plan.PALM_Z:
        own('palm', (_x - U, _x + U, _z - U, _z + U))
for _x in (-13.5, 10.5):
    own('tub', (_x, _x + 3, -31.5, -28.5))
own('niche', (-48, -45, -4.5, 4.5))


def wall_patch(part, mat, axis, coord, lo, hi, y, top, side, base=None, size=2.5, step=1.5, **kw):
    """A wall's face, turned to the floor it stands on (`side` points from the floor into the wall)."""
    n, m = max(1, round((hi - lo) / step)), max(1, round((top - y) / 1.7))
    base = y if base is None else base
    up = (0, top - y, 0)
    if axis == 'x':
        uv = lambda p: np.c_[p[:, 2] / size, (p[:, 1] - base) / 5]
        p0, du = ((coord, y, lo), (0, 0, hi - lo)) if side[0] > 0 else ((coord, y, hi), (0, 0, lo - hi))
    else:
        uv = lambda p: np.c_[p[:, 0] / size, (p[:, 1] - base) / 5]
        p0, du = ((coord and hi, y, coord), (lo - hi, 0, 0)) if side[1] > 0 else ((lo, y, coord), (hi - lo, 0, 0))
    part.patch(mat, p0, du, up, n, m, uv, **kw)


def walls():
    faces, rails = {}, []
    for e in plan.edges():
        kind, a, b, y, top, (di, dj) = e
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        here = (math.floor((mid[0] - di * 0.1) / U), math.floor((mid[1] - dj * 0.1) / U))
        beyond = (here[0] + di, here[1] + dj)
        if kind == 'rail':
            under = any(l < y for l in plan.FLOORS[here])
            rails.append((e, under))
            continue
        if beyond in plan.RAMP_AT and plan.RAMP_AT[beyond].sunk and top > plan.RAMP_AT[beyond].hi:
            top = plan.RAMP_AT[beyond].hi  # and a parapet on it
            rails.append((('rail', a, b, top, top + 1, (-di, -dj)), False))
        if beyond in OWN:
            continue
        top = 12.0 if top == 34.0 else top  # the minaret's foot is square, its shaft (`corners`) is not
        above = [l for l in plan.FLOORS[here] if l > y]
        inside = abs(mid[0] - di * 0.1) < 51 and abs(mid[1] - dj * 0.1) < 36
        outdoors = not inside or y == T or (y == F and (abs(mid[1]) > 27.1 or abs(mid[0]) > 33.1) and abs(mid[1]) > 12)
        faces.setdefault('Outer' if outdoors else 'Inner', []).append((kind, a, b, y, min([top] + above), (di, dj)))
    for mat, es in faces.items():
        for _, axis, coord, lo, hi, y, top, side in plan.merged(es):
            wall_patch(whole, mat, axis, coord, lo, hi, y, top, side)
    for under in (False, True):
        for _, axis, coord, lo, hi, y, top, side in plan.merged([e for e, u in rails if u == under]):
            parapet(whole, axis, coord, lo, hi, y)
            if under:
                back = (-side[0], -side[1])
                wall_patch(whole, 'Plain', axis, coord, lo, hi, y - SLAB, y, back, tint=lin(0xe9c98c))


def parapet(part, axis, coord, lo, hi, y, t=0.13):
    uv = lambda k: (lambda p: np.c_[p[:, k] / 1.6, (p[:, 1] - y) / 1.0])
    n = max(1, round((hi - lo) / 1.5))
    for s in (-1, 1):
        if axis == 'x':
            p0, du = ((coord + s * t, y, hi), (0, 0, lo - hi)) if s > 0 else ((coord + s * t, y, lo), (0, 0, hi - lo))
            part.patch('Carved', p0, du, (0, 1, 0), n, 1, uv(2))
        else:
            p0, du = ((lo, y, coord + s * t), (hi - lo, 0, 0)) if s > 0 else ((hi, y, coord + s * t), (lo - hi, 0, 0))
            part.patch('Carved', p0, du, (0, 1, 0), n, 1, uv(0))
    r = (coord - t, coord + t, lo, hi) if axis == 'x' else (lo, hi, coord - t, coord + t)
    part.floor('Plain', r, y + 1.0, tint=lin(0xfff0cf))
    k = max(1, round((hi - lo) / 4.5))
    for s in np.linspace(lo, hi, k + 1):
        x, z = (coord, s) if axis == 'x' else (s, coord)
        part.box('Plain', x - 0.2, x + 0.2, y, y + 1.15, z - 0.2, z + 0.2, step=5, tint=lin(0xf3dcae))
        part.ball('Metal', (x, y + 1.32, z), 0.17, 6, lit='metal', tint=GOLD)


def stairs():
    for r in plan.RAMPS:
        x0, x1, z0, z1 = r.rect
        n = round((r.hi - r.lo) / plan.STEP)
        rise = (r.hi - r.lo) / n
        run = ((x1 - x0) if r.along_x() else (z1 - z0)) / n
        up = {'-x': (-1, 0), '+x': (1, 0), '-z': (0, -1), '+z': (0, 1)}[r.high]
        # A frame: `f` along the climb from its foot, `w` across it, 0 to 6.
        ox = x0 if up[0] > 0 else x1 if up[0] < 0 else x0
        oz = z0 if up[1] > 0 else z1 if up[1] < 0 else z0
        across = (0, 1) if r.along_x() else (1, 0)
        P = lambda f, w, y: (ox + up[0] * f + across[0] * w, y, oz + up[1] * f + across[1] * w)
        flip = np.cross((up[0], 0, up[1]), (across[0], 0, across[1]))[1] < 0
        mat = 'Flags' if r.id.startswith(('garden', 'side')) else 'Terrace'
        rug = {'garden': 'RugRed', 'court': 'RugBlue', 'hall': 'RugRed', 'roof': 'RugGreen'}.get(r.id.split('_')[0].rstrip('t'))
        for k in range(n):
            y, f = r.lo + (k + 1) * rise, k * run
            for w0, w1, m in ((0, 1.5, mat), (1.5, 4.5, rug or mat), (4.5, 6, mat)):
                def uv(p, m=m, w0=w0):
                    s = p @ np.array((up[0], 0, up[1])) + (p[:, 1] - r.lo) * 1.0
                    w = p @ np.array((across[0], 0, across[1]))
                    base = np.dot(P(0, w0, 0), (across[0], 0, across[1]))
                    return np.c_[(w - base) / 3, s / 4.6] if m.startswith('Rug') else np.c_[w / 3.75, s / 3.75]
                a, b = P(f, w0, y - rise), P(f, w1, y - rise)
                d = np.subtract(b, a)
                tread = [np.array(P(f, w0, y)), d, np.subtract(P(f + run, w0, y), P(f, w0, y))]
                if flip:
                    whole.patch(m, tread[0], tread[1], tread[2], 1, 1, uv)
                    whole.patch(m, b, -d, (0, rise, 0), 1, 1, uv, tint=np.full(3, 0.8))
                else:
                    whole.patch(m, tread[0] + d, -d, tread[2], 1, 1, uv)
                    whole.patch(m, a, d, (0, rise, 0), 1, 1, uv, tint=np.full(3, 0.8))
        # Its sides: a balustrade that climbs with it, or, cut down into a floor, that floor's edge.
        L = n * run
        for w, out in ((0, -1), (6, 1)):
            if r.sunk:
                pts = [P(f, w - out * 0.06, y) for f in np.linspace(0, L, 9) for y in (r.lo + (r.hi - r.lo) * f / L, r.hi + 0.02)]  # (clear of the wall's outer face)
                whole.add('Inner' if not r.id.startswith('side') else 'Outer', pts, strip(9), [((p[0] + p[2]) / 2.5, (p[1] - r.lo) / 5) for p in pts],
                          np.broadcast_to(np.array((across[0], 0, across[1])) * -out, (18, 3)))
                continue
            for o, face in ((w + out * 0.30, out), (w, -out)):
                nrm = np.broadcast_to(np.array((across[0], 0.0, across[1])) * face, (18, 3))
                slope = lambda f: r.lo + (r.hi - r.lo) * f / L
                pts = [P(f, o, y) for f in np.linspace(0, L, 9) for y in (r.lo if face == out else slope(f), slope(f) + 0.05)]
                whole.add('Outer', pts, strip(9), [((p[0] + p[2]) / 2.5, (p[1] - r.lo) / 5) for p in pts], nrm)
                pts = [P(f, o, y) for f in np.linspace(0, L, 9) for y in (slope(f), slope(f) + 1.0)]
                whole.add('Carved', pts, strip(9), [(f / 1.6, v) for f in np.linspace(0, L, 9) for v in (0, 1)], nrm)
            pts = [P(f, q, r.lo + (r.hi - r.lo) * f / L + 1.0) for f in np.linspace(0, L, 5) for q in (w, w + out * 0.30)]
            whole.add('Plain', pts, strip(5), None, np.broadcast_to((0, 1.0, 0), (10, 3)), tint=lin(0xfff0cf))
            c = P(-0.05, w + out * 0.15, r.lo)
            whole.box('Plain', c[0] - 0.3, c[0] + 0.3, r.lo, r.lo + 1.4, c[2] - 0.3, c[2] + 0.3, step=5, tint=lin(0xf3dcae))
            lamp_head(whole, (c[0], r.lo + 1.4, c[2]), 0.8)
            LIGHTS['whole'].append(Light((c[0], r.lo + 2.0, c[2]), WARM * 0.55, 8))


def strip(n):
    a = np.arange(n - 1) * 2
    return np.r_[np.c_[a, a + 1, a + 3], np.c_[a, a + 3, a + 2]]


# ---------------------------------------------------------------- furniture


def crescent(part, at, r, turn=0.0):
    """A finial: three gold balls and a crescent, its horns up."""
    x, y, z = at
    part.lathe('Metal', at, [(0.10 * r, -0.4 * r), (0.10 * r, 1.5 * r)], 5, lit='metal', tint=GOLD)
    for k, (h, q) in enumerate(((0.15, 0.34), (0.68, 0.25), (1.1, 0.17))):
        part.ball('Metal', (x, y + h * r, z), q * r, 8, lit='metal', tint=GOLD)
    a = np.linspace(math.radians(-245), math.radians(65), 13)
    c, inner = np.array([0, 2.1 * r]), 0.56
    pts = []
    for d in (-0.06 * r, 0.06 * r):
        for t in a:
            o = c + 0.72 * r * np.array([math.cos(t), math.sin(t)])
            i = c + np.array([0, 0.20 * r]) + inner * r * np.array([math.cos(t), math.sin(t)])
            for q in (o, i):
                pts.append((x + q[0] * math.cos(turn) - d * math.sin(turn), y + q[1], z + q[0] * math.sin(turn) + d * math.cos(turn)))
    n = len(a)
    tri = np.r_[strip(n), strip(n) + 2 * n]
    part.add('Metal', pts, tri, None, np.broadcast_to((0.2, 0.42, 0.2), (len(pts), 3)), tint=GOLD * 1.15, lit='metal')


ONION = [(1.0, 0.0), (1.075, 0.16), (1.09, 0.34), (1.03, 0.55), (0.88, 0.80), (0.66, 1.03), (0.42, 1.23), (0.22, 1.40), (0.10, 1.56), (0.03, 1.72)]


def onion(part, mat, at, r, sides=16, ribs=0, round_=None, finial=True, squeeze=1.0, inside=None):
    rib = (lambda t: 1 + 0.035 * abs(math.sin(ribs * t / 2))) if ribs else None
    part.lathe(mat, at, [(q * r, h * r * squeeze) for q, h in ONION], sides, round_ or max(3, round(r * 1.2)), rib)
    if inside:
        t = np.linspace(0, math.pi / 2, 7)
        part.lathe(inside, at, [(math.sin(a) * r * 0.96, math.cos(a) * r * 0.96) for a in t[::-1][::-1]], sides, round_ or 8, vs=[math.cos(a) for a in t])
    if finial:
        crescent(part, (at[0], at[1] + 1.66 * r * squeeze, at[2]), max(0.45, r * 0.2))


def lamp_head(part, at, s=1.0):
    """A star-cut lantern standing at `at`, lit."""
    x, y, z = at
    part.lathe('Metal', at, [(0.24 * s, 0), (0.24 * s, 0.08 * s)], 6, lit='metal', tint=BRASS)
    part.lathe('Glow', (x, y + 0.08 * s, z), [(0.16 * s, 0), (0.25 * s, 0.22 * s), (0.16 * s, 0.5 * s)], 6, hard=True, lit='glow', tint=FLAME)
    part.lathe('Metal', (x, y + 0.56 * s, z), [(0.27 * s, 0), (0.17 * s, 0.17 * s), (0.02 * s, 0.42 * s)], 6, lit='metal', tint=GOLD)


def hanging(part, group, at, drop, s=1.0, strength=0.62, reach=9.0, colour=WARM, glow=FLAME):
    """A lantern on a chain, hung from `at`."""
    x, y, z = at
    part.box('Plain', x - 0.025, x + 0.025, y - drop, y, z - 0.025, z + 0.025, step=20, tint=IRON)
    y -= drop
    part.lathe('Metal', (x, y - 0.22 * s, z), [(0.30 * s, 0), (0.20 * s, 0.16 * s), (0.03 * s, 0.34 * s)], 8, lit='metal', tint=GOLD)
    part.lathe('Glow', (x, y - 0.95 * s, z), [(0.10 * s, 0), (0.30 * s, 0.26 * s), (0.33 * s, 0.48 * s), (0.24 * s, 0.74 * s)], 8, hard=True, lit='glow', tint=glow)
    part.lathe('Metal', (x, y - 1.2 * s, z), [(0.02 * s, 0), (0.07 * s, 0.12 * s), (0.14 * s, 0.27 * s)], 6, lit='metal', tint=GOLD)
    light(group, (x, y - 0.6 * s, z), strength, reach, colour)


def rug(part, mat, x, z, y, w, l, turn=0.0):
    c, s = math.cos(turn), math.sin(turn)
    p = lambda a, b: (x + a * c - b * s, y, z + a * s + b * c)
    a = np.array(p(-w / 2, l / 2))
    part.patch(mat, a, np.subtract(p(w / 2, l / 2), a), np.subtract(p(-w / 2, -l / 2), a), max(1, round(w)), max(1, round(l)))


def cushion(part, x, y, z, r, colour):
    part.lathe('Plain', (x, y, z), [(0.0, 0.0), (r * 0.9, 0.02), (r, r * 0.3), (r * 0.8, r * 0.55), (0, r * 0.62)], 8, tint=lin(colour))


def urn(part, at, s, mat='Metal', tint=GOLD, lit='metal'):
    part.lathe(mat, at, [(0.22 * s, 0), (0.14 * s, 0.1 * s), (0.36 * s, 0.4 * s), (0.42 * s, 0.68 * s), (0.30 * s, 0.95 * s), (0.13 * s, 1.1 * s), (0.22 * s, 1.28 * s)], 10, 3, tint=tint, lit=lit)


def palm(part, x, z, y=0.0, tall=8.0, lean=0.0, s=1.0, fronds=10):
    a = lean
    t = np.linspace(0, 1, 7)
    bend = 1.3 * s
    path = np.c_[x + math.cos(a) * bend * t ** 2, y + tall * t, z + math.sin(a) * bend * t ** 2]
    part.tube('Bark', path, np.interp(t, [0, 0.1, 1], [0.40, 0.27, 0.17]) * s, 7, 2, 0.7)
    top = path[-1]
    part.ball('Plain', top - np.array([0, 0.25, 0]), 0.42 * s, 6, tint=lin(0x8a4a1c))
    for k in range(fronds):
        b = 2 * math.pi * (k + 0.35 * rng.random()) / fronds + a
        lift = 0.9 if k % 2 else 0.35
        L = (3.3 + 0.7 * rng.random()) * s
        q = np.linspace(0, 1, 6)
        out = L * (q - 0.12 * q ** 3)
        up = lift * L * 0.55 * q - L * (0.62 + 0.1 * lift) * q ** 2.2
        w = 0.52 * s * np.sin(math.pi * np.clip(q * 0.86 + 0.12, 0, 1)) + 0.02
        d, side = np.array([math.cos(b), 0, math.sin(b)]), np.array([-math.sin(b), 0, math.cos(b)])
        mid = top + out[:, None] * d + up[:, None] * np.array([0, 1.0, 0])
        for sg in (-1, 1):
            edge = mid + sg * w[:, None] * side - 0.42 * w[:, None] * np.array([0, 1.0, 0])
            pts = np.stack([mid, edge], 1).reshape(-1, 3)
            part.add('Hedge', pts, strip(6), np.c_[np.tile([0.0, 0.5], 6), np.repeat(q * 2, 2)], np.broadcast_to(unit(np.array([0, 1.0, 0]) + 0.35 * sg * side + 0.2 * d), pts.shape), tint=np.repeat(np.linspace(0.85, 1.35, 6), 2)[:, None] * np.array([1, 1.05, 0.9]))


def banner(part, x, z, colour, y=0.0):
    part.box('Plain', x - 0.1, x + 0.1, y, y + 7, z - 0.1, z + 0.1, tint=lin(0x6a4126))
    crescent(part, (x, y + 7.1, z), 0.45)
    n = 6
    s = np.linspace(0, 1, n)
    pts = [(x + 0.1 + 2.0 * a, y + 6.6 - 2.6 * v + (0 if v == 0 or a < 1 else 0.0), z + 0.22 * math.sin(a * 5)) for a in s for v in (0, 1)]
    part.add('Plain', pts, strip(n), None, np.broadcast_to((0, 0.4, 0.8), (2 * n, 3)), tint=lin(colour))


# ---------------------------------------------------------------- the palace


def openings(*spans):
    return [s for lo, hi in spans for s in {(lo, hi), (-hi, -lo)}]


def arcades():
    # Round the court on the ground, and over the side galleries. (South and west; turned for the others.)
    for lo, hi in openings((-4.5, 4.5), (6, 10.5), (12, 16.5), (18, 21)):
        big = hi - lo > 6
        for axis in 'xz':
            half.arch(axis, -21.75, lo, hi, 0, 2.3 if big else 2.55, 4.62, F, 1.48, 'Inner', lobes=5 if big else 3)
        c = (lo + hi) / 2
        for at in ((-24.6, 4.7, c), (c, 4.7, -24.6)):
            if hi - lo > 4:
                hanging(half, 'half', at, 0.9, 0.95)
    for lo, hi in ((-21, -12), (-10.5, -6), (-4.5, 4.5), (6, 10.5), (12, 16.5), (18, 21)):
        big = hi - lo > 6
        half.arch('x', -21.75, lo, hi, F, 7.4 if big else 7.6, 9.6, T, 1.48, 'Inner', lobes=5 if big else 3)
        if hi - lo > 4:
            hanging(half, 'half', (-24.6, 10.0, (lo + hi) / 2), 1.3, 0.95)
    # The side galleries' roof, a small dome over each end and the middle.
    half.box('Flags', -27.2, -20.4, T, T + 0.5, -22.9, 22.9, size=3.75, step=3)
    half.floor('Coffers', (-27, -21, -22.5, 22.5), T - 0.02, step=2.0, down=True)
    merlons(half, 'x', -20.6, -22.7, 22.7, T + 0.5)
    for z in (-15.0, 0.0, 15.0):
        half.lathe('Inner', (-24, T + 0.5, z), [(2.3, 0), (2.3, 0.9)], 12, 6, vs=[0.78, 0.98])
        onion(half, 'DomeTeal', (-24, T + 1.4, z), 2.25, 14, round_=5)


def merlons(part, axis, coord, lo, hi, y, s=1.0, mat='Plain'):
    """A row of stepped points along a roof's edge."""
    n = max(2, round((hi - lo) / (1.5 * s)))
    w = (hi - lo) / n
    for k in range(n):
        m = lo + (k + 0.5) * w
        prof = [(-0.42 * w, 0), (-0.42 * w, 0.42 * s), (-0.2 * w, 0.62 * s), (0, 1.0 * s), (0.2 * w, 0.62 * s), (0.42 * w, 0.42 * s), (0.42 * w, 0)]
        P = (lambda a, h: (coord, y + h, m + a)) if axis == 'x' else (lambda a, h: (m + a, y + h, coord))
        nrm = (1.0, 0.1, 0) if axis == 'x' else (0, 0.1, 1.0)
        out = 1 if coord > 0 else -1
        part.add(mat, [P(a, h) for a, h in prof], [[0, 1, 5], [0, 5, 6], [1, 2, 4], [1, 4, 5], [2, 3, 4]], None, np.broadcast_to(np.array(nrm) * (out, 1, out), (7, 3)), tint=lin(0xf5e2b8))


def gate():
    """The gate in the south front, and the great portal over it."""
    for c in (-35.25, -27.75):
        half.arch('z', c, -6, 6, 0, 2.2, 4.62, F, 1.48, 'Inner', lobes=7)
    for x in (-3.0, 3.0):
        hanging(half, 'half', (x, 4.7, -31.5), 0.8, 1.1, 0.7, 10)
    # Its two piers are the plan's; the arch between them, a cornice, points, and a turret at each end.
    half.arch('z', -35.25, -6, 6, F, 9.6, 14.6, 17.0, 1.48, 'Outer', lobes=7, seg=9)
    half.box('Plain', -9.3, 9.3, 17.0, 17.6, -36.3, -34.2, bottom=True, tint=lin(0xe9b949))
    merlons(half, 'z', -36.1, -9.2, 9.2, 17.6, 1.1)
    for x in (-7.5, 7.5):
        half.lathe('Inner', (x, 17.6, -35.25), [(0.95, 0), (0.95, 1.6)], 8, 2, vs=[0.6, 1.0], hard=True)
        onion(half, 'DomeTeal', (x, 19.2, -35.25), 1.05, 10, round_=3)
        # A tall lit window in each pier, over the terrace and over the garden.
        for z, sg in ((-36.04, -1), (-34.46, 1)):
            window(half, x, F + 4.2, z, 1.3, 3.6, sg)
            light('half', (x, F + 5, z + sg * 1.6), 0.45, 7)
    hanging(half, 'half', (0, 14.4, -35.25), 2.4, 2.0, 1.0, 14)
    # Lit windows along the ground outside, between the stairs and the corners, and up the corner blocks.
    for x in (-46.5, -41.5, -24.4, -11.4, 11.4, 24.4, 30, 36, 42):
        window(half, x, 1.7, -36.04, 1.5, 2.3, -1)
        light('half', (x, 2.8, -37.6), 0.42, 6.5)
    for x in (-46.5, -41.5, -36.5, -31.5):
        window(half, x, F + 1.5, -36.04, 1.3, 2.4, -1)
    for z in (-31, -26, -20, -9, -1.5, 2.5):
        for y in ((1.7, F + 1.5) if z < -15 else (1.7, F + 2.5)):
            window(half, z, y, -51.04, 1.3, 2.3, -1, axis='x')
        light('half', (-52.6, 2.8, z), 0.38, 6.5)
    for z in (-33, -21, -17, -5, 1, 7):
        window(half, z, 1.7, 51.04, 1.3, 2.3, 1, axis='x')
        light('half', (52.6, 2.8, z), 0.38, 6.5)


def window(part, a, y, c, w, h, sg, axis='z'):
    """A pointed window lit from within: at `a` along the wall that stands at `c`, its foot at `y`, facing `sg`."""
    t = np.linspace(0, math.pi / 2, 5)
    side = [(math.cos(k) ** 0.9 * w / 2, h * 0.6 + h * 0.4 * math.sin(k)) for k in t]
    ring = [(-w / 2, 0)] + [(-x, q) for x, q in side] + [(x, q) for x, q in side[::-1]][1:] + [(w / 2, 0)]
    P = (lambda s, q, d: (a + s, y + q, c + sg * d)) if axis == 'z' else (lambda s, q, d: (c + sg * d, y + q, a + s))
    n = len(ring)
    fan = [[0, k, k + 1] for k in range(1, n - 1)]
    nrm = (0, 0, sg) if axis == 'z' else (sg, 0, 0)
    part.add('Lattice', [P(s, q, 0.02) for s, q in ring], fan, [(s / 1.5, q / 1.5) for s, q in ring], np.broadcast_to(np.array(nrm, float), (n, 3)), lit='glow')
    big = [(s * 1.28, -0.14 if k in (0, n - 1) else q * 1.06 + 0.05) for k, (s, q) in enumerate(ring)]
    pts = [p for r, b in zip(ring, big) for p in (P(*r, 0.08), P(*b, 0.08))]
    part.add('Plain', pts, strip(n), None, np.broadcast_to(np.array(nrm, float), (2 * n, 3)), tint=lin(0xf0bd55))


def corners():
    # The south-west corner's turret and the south-east corner's minaret (their feet are the plan's).
    x, z = -49.5, -34.5
    half.box('Plain', x - 1.75, x + 1.75, 15.0, 15.4, z - 1.75, z + 1.75, bottom=True, tint=GOLD)
    for sg, axis, a, c in ((-1, 'z', x, z - 1.54), (1, 'z', x, z + 1.54), (1, 'x', z, x + 1.54), (-1, 'x', z, x - 1.54)):
        window(half, a, 11.6, c, 1.2, 2.4, sg, axis)
    light('half', (x + 2.6, 12.4, z + 2.6), 0.5, 8)
    onion(half, 'DomeTeal', (x, 15.4, z), 1.75, 12, round_=4)
    x, z = 49.5, -34.5
    half.box('Plain', x - 1.75, x + 1.75, 11.6, 12.0, z - 1.75, z + 1.75, bottom=True, tint=GOLD)
    half.lathe('Outer', (x, 12, z), [(1.45, 0), (1.3, 12)], 8, 4, vs=[0, 2.4], hard=True)
    half.lathe('Plain', (x, 23.0, z), [(1.32, 0), (1.7, 0.5), (1.8, 0.8), (2.35, 1.2), (2.35, 1.4)], 12, tint=lin(0xf0d49a))
    half.lathe('Carved', (x, 24.4, z), [(2.3, 0), (2.3, 1.0)], 12, 9)
    half.floor('Terrace', (x - 1.6, x + 1.6, z - 1.6, z + 1.6), 24.42)
    half.lathe('Inner', (x, 24.4, z), [(1.0, 0), (0.95, 5.0)], 8, 3, vs=[0, 1.0], hard=True)
    half.lathe('Lattice', (x, 29.4, z), [(0.95, 0), (0.95, 1.9)], 8, 5, vs=[0, 1.3], hard=True, lit='glow')
    half.lathe('Plain', (x, 31.3, z), [(0.95, 0), (1.45, 0.25), (1.4, 0.45)], 10, tint=GOLD)
    onion(half, 'DomeTeal', (x, 31.7, z), 1.25, 12, round_=3)
    light('half', (x, 26.6, z - 2.6), 0.8, 9)
    light('half', (x - 2.6, 26.6, z + 1.5), 0.8, 9)
    for k in range(4):
        for sg in (-1, 1):
            half.box('Lattice', x - 0.3, x + 0.3, 14 + 2.4 * k, 15 + 2.4 * k, z + sg * 1.25 - 0.1, z + sg * 1.25 + 0.1, lit='glow', step=5)


def annulus(part, mat, cx, cz, r, rect, y, down, size=3.0, n=48, **kw):
    """The flat between a round hole and the rectangle about it."""
    x0, x1, z0, z1 = rect
    a = np.sort(np.r_[np.linspace(0, 2 * math.pi, n, endpoint=False), [math.atan2(z - cz, x - cx) % (2 * math.pi) for x in (x0, x1) for z in (z0, z1)]])
    a = np.r_[a, a[0] + 2 * math.pi]
    c, s = np.cos(a), np.sin(a)
    reach = np.minimum(np.where(c > 0, (x1 - cx) / np.maximum(c, 1e-9), (x0 - cx) / np.minimum(c, -1e-9)), np.where(s > 0, (z1 - cz) / np.maximum(s, 1e-9), (z0 - cz) / np.minimum(s, -1e-9)))
    rows = [np.c_[cx + q * c, np.full(len(a), y), cz + q * s] for q in (np.full(len(a), r), (r + reach) / 2, reach)]
    pos = np.concatenate(rows)
    part.add(mat, pos, grid(len(a) - 1, 2), np.c_[pos[:, 0], -pos[:, 2]] / size, np.broadcast_to((0, -1.0 if down else 1.0, 0), pos.shape), **kw)


def hall(part, group, dome, warm):
    """A domed hall, made in the west: what the Vault and the Throne Hall share."""
    # The arcade to the gallery, on both floors, and the wall over it.
    part.arch('x', -27.75, -4.5, 4.5, 0, 2.3, 4.62, F, 1.48, 'Inner', lobes=5)
    for lo, hi in ((-10.5, -6), (-4.5, 4.5), (6, 10.5)):
        part.arch('x', -27.75, lo, hi, F, 7.4, 9.6, T, 1.48, 'Inner', lobes=5 if hi - lo > 6 else 3)
    for x, side in ((-28.5, (1, 0)), (-27.0, (-1, 0))):
        wall_patch(part, 'Inner', 'x', x, -12, 12, T, WALL_TOP, side)
    # The doors: from the balcony to the terrace and to the roof garden, and out to the garden.
    for c in (-13.5, 13.5):
        part.arch('z', c, -33, -27, F, 7.4, 9.7, WALL_TOP, 2.98, 'Inner', lobes=5)
        hanging(part, group, (-30, 9.6, c), 0.7, 0.9, 0.6, 9)
    part.arch('x', -49.5, 6, 10.5, 0, 2.6, 4.7, WALL_TOP, 2.98, 'Outer', lobes=3)
    # The roof, the drum with its lit windows, and the dome over it, seen from within too.
    cx, cz, r = -37.5, 0.0, 8.0
    part.box('Outer', -51.3, -26.7, WALL_TOP, WALL_TOP + 0.6, -15.3, 15.3, base=WALL_TOP - 4.35, sides=True, top='Hole')
    part.pieces.pop()  # (its lid: the roof has a hole in it)
    annulus(part, 'Flags', cx, cz, r, (-51.3, -26.7, -15.3, 15.3), WALL_TOP + 0.6, False, 3.75)
    annulus(part, 'Coffers', cx, cz, r, (-51, -27, -15, 15), WALL_TOP - 0.02, True)
    for c in (-15.1, 15.1):
        merlons(part, 'z', c, -51.2, -26.8, WALL_TOP + 0.6)
    merlons(part, 'x', -51.1, -15, 15, WALL_TOP + 0.6)
    merlons(part, 'x', -26.9, -15, 15, WALL_TOP + 0.6)
    n = 16
    part.lathe('Inner', (cx, WALL_TOP - 0.02, cz), [(r + 0.25, 0), (r + 0.25, 3.6)], n * 2, 20, vs=[0.28, 1.0])
    part.lathe('Inner', (cx, WALL_TOP - 0.02, cz), [(r, 3.6), (r, 0)], n * 2, 20, vs=[1.0, 0.28])
    for k in range(n):
        a = 2 * math.pi * k / n
        t = np.array([math.cos(a), math.sin(a)])
        for q, sg in ((r + 0.30, 1), (r - 0.05, -1)):
            m = Part()
            window(m, 0, WALL_TOP + 1.2, 0, 1.4, 2.0, 1)
            for p in m.pieces:
                x, d = p['pos'][:, 0].copy(), p['pos'][:, 2].copy()
                p['pos'][:, 0], p['pos'][:, 2] = cx + t[0] * (q + sg * d) - t[1] * x, cz + t[1] * (q + sg * d) + t[0] * x
                p['nrm'] = np.broadcast_to((t[0] * sg, 0, t[1] * sg), p['pos'].shape)
            part.pieces += m.pieces
    onion(part, dome, (cx, WALL_TOP + 3.58, cz), r + 0.3, 32, ribs=16, round_=12, squeeze=0.95, inside=dome)
    # A great lamp under the dome, a ring of small ones round it.
    hanging(part, group, (cx, WALL_TOP + 8, cz), 10.4, 2.6, 1.5, 24, warm)
    for k in range(8):
        a = 2 * math.pi * k / 8
        hanging(part, group, (cx + 5.5 * math.cos(a), WALL_TOP + 1.0, cz + 5.5 * math.sin(a)), 6.4, 0.75, 0.32, 9, warm)
    for z in (-9, -3, 3, 9):
        hanging(part, group, (-30.6, 4.7, z), 0.8, 0.85, 0.45, 8, warm)
        hanging(part, group, (-30.6, 14.0, z), 4.6, 0.95, 0.4, 8, warm)
    # The niche in its far wall.
    part.arch('x', -45.45, -4.5, 4.5, 0, 4.6, 8.8, WALL_TOP, 0.9, 'Inner', lobes=7, seg=9)
    wall_patch(part, 'Inner', 'x', -47.98, -4.5, 4.5, 0, 9.2, (-1, 0))
    for z, side in ((-4.5, (0, -1)), (4.5, (0, 1))):
        wall_patch(part, 'Inner', 'z', z, -48, -45, 0, 9.2, side)
    part.floor('Coffers', (-48, -45.4, -4.5, 4.5), 9.0, down=True)
    for z in (-3.4, 3.4):
        hanging(part, group, (-46.4, 9.0, z), 3.2, 0.9, 0.7, 9, warm)


def mound(part, x, z, rx, rz, h, y=0.0, n=9, wall=None):
    """A heap of coins, against the wall `wall` (its x) if it has one."""
    pts, uv = [], []
    for j in range(n + 1):
        for i in range(n + 1):
            a, b = 2 * i / n - 1, 2 * j / n - 1
            d = math.hypot(a, b) / max(1, max(abs(a), abs(b)) and math.hypot(a, b) / max(abs(a), abs(b)))
            k = max(0.0, 1 - max(abs(a), abs(b)) ** 1.0)
            q = max(abs(a), abs(b))
            m = math.hypot(a, b) or 1
            px, pz = x + rx * a / m * q, z + rz * b / m * q
            top = h * (k ** 0.85) * (0.86 + 0.28 * rng.random() if 0 < k < 1 else 1)
            if wall is not None:
                px = max(px, wall)
            pts.append((px, y + top - 0.02, pz))
            uv.append((px / 1.4, pz / 1.4))
    part.add('Coins', pts, grid(n, n)[:, ::-1], uv, tint=np.full(3, 1.25))


def chest(part, x, y, z, w, turn, open_=True):
    m = Part()
    m.box('Plain', -w / 2, w / 2, 0, w * 0.45, -w * 0.32, w * 0.32, step=5, tint=lin(0x7a3f1f))
    for s in (-0.38, 0.0, 0.38):
        m.box('Metal', w * s - 0.05, w * s + 0.05, 0, w * 0.47, -w * 0.33, w * 0.33, step=5, lit='metal', tint=GOLD)
    if open_:
        mound(m, 0, 0, w * 0.46, w * 0.28, w * 0.22, w * 0.43, 5)
        m.patch('Plain', (-w / 2, w * 0.45, -w * 0.32), (w, 0, 0), (0, w * 0.5, -w * 0.16), tint=lin(0x8e4a25))
    c, s = math.cos(turn), math.sin(turn)
    for p in m.pieces:
        for k in ('pos', 'nrm'):
            v = p[k].copy()
            p[k] = np.c_[v[:, 0] * c - v[:, 2] * s, v[:, 1], v[:, 0] * s + v[:, 2] * c]
        p['pos'] = p['pos'] + (x, y, z)
    part.pieces += m.pieces


def gem(part, x, y, z, r, colour):
    part.lathe('Glow', (x, y, z), [(0.0, -r), (r * 0.8, 0.1 * r), (r * 0.5, 0.55 * r), (0, 0.55 * r)], 6, hard=True, lit='glow', turn=0.4, tint=lin(colour))
    p = part.pieces[-24:]
    for k, q in enumerate(p):  # facets, each its own shade
        q['tint'] = q['tint'] * (0.55 + 0.75 * ((k * 5) % 7) / 6)


def vault():
    hall(west, 'west', 'DomeGold', np.array([1.0, 0.60, 0.20]))
    west.floor('StarVault', (-43.5, -31.5, -6, 6), 0.02, uv=lambda p: np.c_[(p[:, 0] + 43.5) / 12, (p[:, 2] + 6) / 12])
    # The hoard: heaped gold in the niche, and what lies in it.
    mound(west, -47.2, 0, 3.0, 4.4, 4.4, n=14, wall=-47.9)
    mound(west, -46.6, -2.6, 2.0, 1.8, 1.8, n=9)
    mound(west, -46.6, 2.7, 2.0, 1.7, 1.5, n=9)
    chest(west, -45.7, 0.9, -1.0, 1.5, 1.35)
    chest(west, -45.9, 0.7, 3.4, 1.2, 1.9)
    for x, y, z, s in ((-46.3, 1.9, 1.3, 1.3), (-46.6, 2.2, -2.6, 1.1), (-45.5, 0.25, 2.1, 0.8), (-45.4, 0.25, -3.4, 0.9)):
        urn(west, (x, y, z), s)
    for x, y, z, r, c in ((-45.4, 0.9, 0.8, 0.28, 0xff2b55), (-45.9, 2.1, 0.2, 0.24, 0x35d07f), (-45.7, 1.5, -2.4, 0.22, 0x4c8dff), (-45.5, 0.9, 2.9, 0.2, 0xff2b55), (-46.4, 2.9, -0.9, 0.22, 0xc06bff)):
        gem(west, x, y, z, r, c)
    # The Roc's Egg of rubies on its stand, over it all.
    west.lathe('Metal', (-46.7, 3.6, 0), [(0.7, 0), (0.25, 0.5), (0.2, 0.9), (0.6, 1.4)], 8, lit='metal', tint=GOLD)
    gem(west, -46.7, 6.0, 0, 1.0, 0xff2346)
    light('west', (-45.0, 6.0, 0), 0.9, 9, np.array([1.0, 0.15, 0.2]))
    light('west', (-44.0, 2.4, 0), 0.8, 8, np.array([1.0, 0.75, 0.25]))
    # Along the walls: jars and small heaps, low against the stone.
    for z in (11.3, ):
        for x in (-44, -42.6, -37, -35.6):
            urn(west, (x, 0, z), 1.0 + 0.3 * (x == -37), 'Plain', lin(0x2f7f9a if x % 2 else 0xb4552f), 'bake')
        mound(west, -40, 11.6, 1.3, 0.8, 0.8, n=7)
    rug(west, 'RugRed', -30.6, 0, F + 0.03, 3.2, 8)


def throne():
    hall(east, 'east', 'DomeBlue', np.array([1.0, 0.62, 0.34]))
    east.floor('StarThrone', (-43.5, -31.5, -6, 6), 0.02, uv=lambda p: np.c_[(p[:, 0] + 43.5) / 12, (p[:, 2] + 6) / 12])
    # The Peacock Throne on its dais.
    for k in range(3):
        d = 0.75 * k
        east.box('Plain', -48, -45.05 - d * 0.6, 0.35 * k, 0.35 * (k + 1), -4.3 + d, 4.3 - d, step=2, tint=lin(0xf6e6c4 if k % 2 else 0x9c2438))
    y = 1.05
    east.box('Metal', -47.8, -46.5, y, y + 0.75, -1.1, 1.1, lit='metal', tint=GOLD, step=2)
    east.box('Plain', -47.7, -46.45, y + 0.75, y + 1.0, -0.95, 0.95, tint=lin(0xb01f3c), step=2)
    for z in (-1.15, 1.15):
        east.box('Metal', -47.8, -46.5, y + 0.75, y + 1.45, z - 0.16, z + 0.16, lit='metal', tint=GOLD, step=2)
        east.ball('Metal', (-46.5, y + 1.55, z), 0.26, 8, lit='metal', tint=GOLD)
    for ring, (n, L, w, dx) in enumerate(((13, 4.3, 0.62, 0.0), (11, 3.3, 0.55, 0.12), (9, 2.3, 0.5, 0.24))):
        for k in range(n):
            a = math.radians(-12 + 204 * k / (n - 1))
            d, s = np.array([0, math.sin(a), math.cos(a)]), np.array([0, math.cos(a), -math.sin(a)])
            o = np.array([-47.75 + dx, y + 1.5, 0])
            q = np.array([0, 0.5, 0.75, 0.88, 1.0])
            ww = w * np.array([0.12, 0.5, 1.0, 0.85, 0.05])
            pts = np.stack([o + L * q[:, None] * d - ww[:, None] * s, o + L * q[:, None] * d + ww[:, None] * s], 1).reshape(-1, 3)
            col = [lin(c) for c in (0x0f5a43, 0x149069, 0x1fb58a, 0x2ac29a, 0xd8b84a)]
            east.add('Plain', pts, strip(5), None, np.broadcast_to((1.0, 0.2, 0), (10, 3)), tint=np.repeat(np.array(col) * 1.3, 2, 0))
            c = o + 0.77 * L * d + np.array([0.03, 0, 0])
            for r, t, e in ((0.72 * w, 0xf2b83c, 0.0), (0.50 * w, 0x2548c4, 0.02), (0.24 * w, 0x57e6d2, 0.04)):
                th = np.linspace(0, 2 * math.pi, 9)[:-1]
                disc = np.r_[[c + (e, 0, 0)], [c + np.array([e, 0, 0]) + r * (math.cos(b) * d * 1.2 + math.sin(b) * s) for b in th]]
                east.add('Plain', disc, [[0, 1 + i, 1 + (i + 1) % 8] for i in range(8)], None, np.broadcast_to((1.0, 0.2, 0), (9, 3)), tint=lin(t) * 1.3)
    light('east', (-44.4, 4.6, 0), 1.0, 9, np.array([0.7, 0.85, 0.8]))
    for z in (-3.5, 3.5):
        urn(east, (-45.7, 0.7, z), 1.3)
        east.lathe('Glow', (-45.7, 0.7 + 1.62, z), [(0.24, 0), (0.18, 0.3), (0.0, 0.75)], 6, hard=True, lit='glow', tint=FLAME)
        light('east', (-45.2, 3.2, z), 0.6, 7)
    # A long carpet up to it from the door, and silk hung from the balcony's piers.
    rug(east, 'RugViolet', -30.6, 0, F + 0.03, 3.2, 8)
    for z in (11.75, ):
        for x in (-46.3, -41, -35.7):
            pts = [(x + a, h, z - 0.02 - 0.12 * abs(math.sin(a * 6))) for a in np.linspace(-1.3, 1.3, 9) for h in (0.3, 9.5)]
            east.add('SilkBlue', pts, strip(9), [(a / 1.3, h / 5) for a in np.linspace(-1.3, 1.3, 9) for h in (0.3, 9.5)], np.broadcast_to((0, 0.1, -1.0), (18, 3)))


def court():
    """The Court of the Lamp: the inlay, the pavilion of four piers and what it bears."""
    whole.floor('StarCourt', (-6, 6, -6, 6), 0.02, step=1.0, uv=lambda p: np.c_[(p[:, 0] + 6) / 12, (p[:, 2] + 6) / 12])
    for c in (-7.5, 7.5):
        for axis in 'xz':
            whole.arch(axis, c, -6, 6, 0, 4.3, 8.3, 9.4, 2.96, 'Inner', lobes=7, seg=9)
    whole.box('Flags', -9.9, 9.9, 9.4, 10.1, -9.9, 9.9, size=3.75, step=2)
    whole.floor('Coffers', (-9, 9, -9, 9), 9.38, step=1.5, down=True)
    for c in (-9.7, 9.7):
        for axis in 'xz':
            merlons(whole, axis, c, -9.8, 9.8, 10.1, 0.9)
    for sx in (-1, 1):
        for sz in (-1, 1):
            onion(whole, 'DomeBlue', (sx * 8.0, 10.1, sz * 8.0), 1.35, 12, round_=4)
            for x, z in ((sx * 9.6, sz * 7.5), (sx * 7.5, sz * 9.6), (sx * 5.4, sz * 7.5), (sx * 7.5, sz * 5.4)):
                hanging(whole, 'whole', (x, 5.0, z), 0.4, 0.8, 0.5, 8)
    hanging(whole, 'whole', (0, 9.3, 0), 1.6, 2.2, 1.0, 13)
    # The lamp's stand: three round steps, tiled.
    for k, (r, y) in enumerate(((5.6, 10.1), (4.6, 10.6), (3.4, 11.1))):
        whole.lathe('Arcade' if k % 2 == 0 else 'Plain', (0, y, 0), [(r, 0), (r, 0.5), (0, 0.5)], 24, 10, vs=[0, 0.25, 1.4], tint=None if k % 2 == 0 else lin(0xf2b83c))
    magic_lamp()
    # Lanterns strung over the court from pier to pier.
    for z in (-13.5, 13.5):
        garland((-20.9, 8.4, z), (20.9, 8.4, z), 2.2, 9)
    for x in (-13.5, 13.5):
        garland((x, 5.9, -20.9), (x, 5.9, 20.9), 1.0, 9)


def garland(a, b, sag, n):
    a, b = np.array(a, float), np.array(b, float)
    t = np.linspace(0, 1, 13)
    whole.tube('Plain', a + (b - a) * t[:, None] - np.c_[0 * t, 4 * sag * t * (1 - t), 0 * t], 0.035, 3, tint=IRON)
    cols = [(FLAME, WARM), (lin(0x4fe0d0), np.array([0.2, 0.8, 0.75])), (lin(0xff6a4a), np.array([1.0, 0.3, 0.18])), (lin(0xb98cff), np.array([0.55, 0.3, 1.0]))]
    for k in range(n):
        s = (k + 1) / (n + 1)
        g, c = cols[k % 4]
        p = a + (b - a) * s - np.array([0, 4 * sag * s * (1 - s), 0])
        hanging(whole, 'whole', p, 0.25, 0.75, 0.34, 9, c, g)


def magic_lamp():
    """The golden lamp, its spout to the east."""
    at = (0, 11.6, 0)
    m = dict(lit='metal', tint=GOLD * 1.1)
    whole.lathe('Metal', at, [(1.9, 0), (1.95, 0.18), (1.2, 0.34), (0.62, 0.6), (0.62, 0.8), (1.3, 1.0), (2.3, 1.35), (2.85, 1.85), (2.75, 2.35), (2.0, 2.8), (1.2, 3.02)], 24, squash=(1.18, 0.86), **m)
    whole.lathe('Metal', (0, 14.6, 0), [(1.25, 0), (1.32, 0.14), (0.95, 0.4), (0.42, 0.72), (0.2, 0.9)], 16, squash=(1.1, 0.86), **m)
    whole.ball('Metal', (0, 15.72, 0), 0.34, 10, **m)
    gem(whole, 0, 16.1, 0, 0.34, 0xff2b55)
    # A band of jewels round its shoulder.
    for k in range(14):
        a = 2 * math.pi * k / 14
        gem(whole, 2.86 * 1.18 * math.cos(a), 13.6, 2.86 * 0.88 * math.sin(a), 0.2, [0x35d07f, 0xff2b55, 0x4c8dff][k % 3])
    t = np.linspace(0, 1, 11)
    spout = np.c_[2.4 + 4.2 * t, 13.1 - 0.35 * np.sin(t * math.pi) + 2.1 * t ** 2.2, 0 * t]
    whole.tube('Metal', spout, np.interp(t, [0, 0.35, 0.8, 0.93, 1], [1.05, 0.62, 0.34, 0.36, 0.5]), 12, **m)
    a = np.linspace(-0.62 * math.pi, 0.62 * math.pi, 15)
    whole.tube('Metal', np.c_[-3.2 - 1.75 * np.cos(a), 13.75 + 1.35 * np.sin(a) + 0.35 * np.cos(a), 0 * a], 0.23, 8, **m)
    whole.tube('Metal', np.c_[-4.75 - 0.5 * np.cos(np.linspace(0, 4.4, 8)), 15.1 + 0.4 * np.sin(np.linspace(0, 4.4, 8)), 0 * np.linspace(0, 4.4, 8)], np.linspace(0.18, 0.08, 8), 6, **m)
    light('whole', (6.5, 17.5, 0), 1.0, 12, np.array([0.3, 0.75, 1.0]))
    light('whole', (0, 21, 5), 1.0, 20, np.array([0.25, 0.6, 1.0]))
    light('whole', (0, 21, -5), 1.0, 20, np.array([0.25, 0.6, 1.0]))


def gardens():
    # Hedges down the avenue, roses along their tops, a lamp at each end.
    for x in (-9.75, 9.75):
        half.box('Hedge', x - 0.72, x + 0.72, 0, 2.3, -56.9, -42.1, size=2.0, tall=2.0, top='Roses', step=1.5)
        for z in (-52, -47):
            half.ball('Roses', (x, 2.8, z), 0.75, 10, round_=2)
        for z in (-57.3, -41.7):
            half.box('Plain', x - 0.4, x + 0.4, 0, 2.5, z - 0.4, z + 0.4, step=3, tint=lin(0xf0d9a8))
            half.box('Plain', x - 0.5, x + 0.5, 2.5, 2.65, z - 0.5, z + 0.5, step=3, tint=GOLD)
            lamp_head(half, (x, 2.65, z), 1.3)
            light('half', (x - math.copysign(0.3, x), 3.3, z), 0.85, 12)
    for k, x in enumerate(plan.PALM_X):
        for z in plan.PALM_Z:
            half.box('Arcade', x - 1.45, x + 1.45, 0, 0.75, z - 1.45, z + 1.45, size=1.5, tall=1.5, top='Roses', step=1.5)
            half.lathe('Hedge', (x, 0.7, z), [(1.35, 0), (1.45, 0.6), (1.0, 1.3), (0.3, 1.6)], 10, 4, tint=np.full(3, 1.1))
            palm(half, x, z, 0.7, 7.0 + 2.2 * rng.random(), rng.random() * 6.3)
            if (k + (z < -50)) % 2 == 0:
                q = x - math.copysign(1.9, x)
                half.box('Plain', q - 0.08, q + 0.08, 0, 2.4, z - 0.08, z + 0.08, step=5, tint=IRON)
                lamp_head(half, (q, 2.4, z), 1.1)
                light('half', (q, 3.0, z), 0.75, 11)
    # The long pool: jets that cross over it from either lip, candles afloat.
    for z in np.arange(-55.5, -41, 2.4):
        for sg in (-1, 1):
            t = np.linspace(0, 1, 9)
            half.tube('Smoke', np.c_[sg * (3.05 - 2.7 * t), 0.05 + 6.4 * t * (1 - t), np.full(9, z + 0.4 * sg)], np.linspace(0.02, 0.04, 9), 4, lit='glow', tint=lin(0xbfeaff), alpha=np.repeat(np.linspace(0.75, 0.35, 9), 5))
    for k in range(7):
        lily(half, 'half', rng.uniform(-2.3, 2.3), -0.05, -55 + 2.1 * k)
    for x, z in ((-56.3, -6), (-55.4, -1.5), (-57, 2.5)):
        lily(half, 'half', x, -0.05, z)
    # Tents of the caravan on the sand beyond the side pools.
    for x, z, m in ((-72, -22, 'SilkRed'), (-80, -8, 'SilkBlue'), (-70, 14, 'SilkBlue'), (-82, 24, 'SilkRed')):
        y = plan.dune_surface(x, z) - 0.2
        half.lathe(m, (x, y, z), [(3.6, 0), (3.4, 2.3), (4.0, 2.4), (1.6, 3.9), (0.12, 5.6)], 12, 6)
        crescent(half, (x, y + 5.6, z), 0.5)
        lamp_head(half, (x + 4.3, y + 1.3, z - 2), 1.2)
        half.box('Plain', x + 4.23, x + 4.37, y, y + 1.3, z - 2.07, z - 1.93, tint=IRON)
        light('half', (x + 4.6, y + 2.2, z - 2.3), 0.9, 12)
    for x, z in ((-63, -50), (-66, -44), (-74, -56), (-88, -38), (-66, 38), (-75, 47), (-90, 6), (-64, 30), (-92, 40), (-84, 60), (-60, 72), (-70, -80), (-90, -72)):
        palm(half, x, z, plan.dune_surface(x, z) - 0.2, 6.5 + 3 * rng.random(), rng.random() * 6.3, 1.0, 8)


def lily(part, group, x, y, z):
    part.lathe('Plain', (x, y, z), [(0.42, 0.02), (0, 0.03)], 8, tint=lin(0x2f8f4c))
    part.lathe('Plain', (x, y + 0.02, z), [(0.10, 0), (0.24, 0.16)], 7, tint=lin(0xff9fc0))
    part.lathe('Glow', (x, y + 0.08, z), [(0.06, 0), (0.0, 0.3)], 5, lit='glow', tint=FLAME)
    light(group, (x, y + 0.6, z), 0.28, 4.5)


def terraces():
    # Orange trees in tubs over the gate.
    for x in (-12, 12):
        z = -30
        half.lathe('Arcade', (x, F, z), [(1.45, 0), (1.5, 1.0), (1.3, 1.0), (0, 0.95)], 8, 4, vs=[0, 0.5, 0.6, 1], hard=True, turn=math.pi / 8)
        half.tube('Bark', [(x, F + 0.9, z), (x + 0.1, F + 1.8, z), (x, F + 2.6, z)], 0.17, 6, 1, 1)
        half.lathe('Hedge', (x, F + 2.2, z), [(0.3, 0), (1.45, 0.6), (1.75, 1.5), (1.3, 2.5), (0.2, 3.0)], 10, 4, tint=np.full(3, 1.15))
        for k in range(16):
            a, h = rng.random() * 6.28, rng.uniform(0.5, 2.3)
            r = np.interp(h, [0, 0.6, 1.5, 2.5, 3], [0.3, 1.45, 1.75, 1.3, 0.2])
            half.ball('Plain', (x + r * math.cos(a), F + 2.2 + h, z + r * math.sin(a)), 0.16, 5, tint=lin(0xff9a2a) * 1.3)
    for x, z in ((-24, -30), (24, -30), (-24, -24.5), (24, -24.5), (0, -30), (-6, -24.5), (6, -24.5)):
        rug(half, ['RugRed', 'RugBlue', 'RugViolet', 'RugGreen'][int(abs(x) + abs(z)) % 4], x, z, F + 0.03, 2.4, 3.6, math.pi / 2)
    # Lamps on the parapets over the garden and over the court.
    for x in (-25.5, -13.5, 13.5, 25.5, 34.5, 43.5):
        lamp_head(half, (x, F + 1.02, -35.95), 1.0)
        light('half', (x, F + 1.8, -35.4), 0.7, 11)
    for x in (-8.5, 0, 8.5):
        lamp_head(half, (x, F + 1.02, -21.05), 0.9)
        light('half', (x, F + 1.7, -21.6), 0.6, 10)
    # The roof garden (A): the great carpet the fight is on, cushions, low tables, pots, an awning off the turret's foot.
    x, z = -43.5, -24.0
    rug(half, 'RugRed', x, z, T + 0.03, 8, 11.5)
    for k, (a, b, c) in enumerate(((-50.3, -22, 0xb01f3c), (-50.2, -23.4, 0x2a52b8), (-50.3, -24.8, 0xe9b949), (-50.2, -19, 0x1b8f8c), (-50.3, -17.8, 0xb01f3c), (-45, -15.8, 0xe9b949), (-43.6, -15.8, 0x5b2a86), (-42.2, -15.8, 0x1b8f8c))):
        cushion(half, a, T, b, 0.55, c)
    for a, b in ((-50.2, -29.5), (-34.5, -15.9), (-40.2, -35.2)):
        urn(half, (a, T, b), 1.1, 'Plain', lin(0x2a78a8), 'bake')
        half.ball('Roses', (a, T + 1.75, b), 0.7, 8, round_=2)
    for a, b in ((-50.95, -21), (-50.95, -27.5), (-39.5, -15.2), (-44.5, -35.95), (-27.1, -28.5), (-46.5, -15.2)):
        lamp_head(half, (a, T + (1.02 if b != -15.2 else 0), b), 1.0)
        light('half', (a + 0.5, T + 1.9, b + (0.6 if b < -30 else -0.6 if b == -15.2 else 0)), 0.8, 12)
    # The water terrace: lotus, and lamps at its pool's corners.
    for a, b in ((31.2, -27), (34.6, -24.6), (32.4, -22.4)):
        lily(half, 'half', a, F - 0.05, b)
    for a in (29.4, 36.6):
        for b in (-29.1, -20.4):
            half.box('Plain', a - 0.07, a + 0.07, F, F + 1.9, b - 0.07, b + 0.07, step=5, tint=IRON)
            lamp_head(half, (a, F + 1.9, b), 1.0)
            light('half', (a, F + 2.5, b), 0.7, 10)
    for a, b in ((50.2, -20), (50.2, -17), (40, -16)):
        urn(half, (a, F, b), 1.2, 'Plain', lin(0xb4552f), 'bake')
        half.ball('Hedge', (a, F + 1.9, b), 0.8, 8, round_=2)


def beyond():
    """The sand under the map's edge, dunes past it, and a far city's lights."""
    p = lambda x, z: (x, plan.dune(x, z), z)
    for _, pts in plan.dune_triangles():
        pts = np.array(pts)
        whole.add('Sand', pts, [[0, 1, 2]], np.c_[pts[:, 0], -pts[:, 2]] / 6, np.broadcast_to(np.sign(np.cross(pts[1] - pts[0], pts[2] - pts[0])[1]) * np.cross(pts[1] - pts[0], pts[2] - pts[0]), (3, 3)))
    lines = [-350, -270, -210, -170, -140, -118] + list(range(-100, 101, 20)) + [118, 140, 170, 210, 270, 350]

    def h(x, z):
        ex, ez = max(-HALF, min(HALF, x)), max(-HALF, min(HALF, z))
        d = math.hypot(x - ex, z - ez)
        return plan.dune(ex, ez) * max(0, 1 - d / 60) + min(1, d / 90) * (7 + 6 * math.sin(x * 0.031 + 1.3) * math.cos(z * 0.027) + 4 * math.sin(x * 0.013 - z * 0.021))
    for a in range(len(lines) - 1):
        for b in range(len(lines) - 1):
            x0, x1, z0, z1 = lines[a], lines[a + 1], lines[b], lines[b + 1]
            if x0 >= -100 and x1 <= 100 and z0 >= -100 and z1 <= 100:
                continue
            q = np.array([(x, h(x, z), z) for x, z in ((x0, z1), (x1, z1), (x1, z0), (x0, z0))])
            whole.add('Sand', q, [[0, 1, 2], [0, 2, 3]], np.c_[q[:, 0], -q[:, 2]] / 9)
    r = random.Random(7)
    for k in range(74):
        a = 2 * math.pi * (k + 0.6 * r.random()) / 74
        d = r.uniform(165, 235)
        x, z = d * math.cos(a), d * math.sin(a)
        w, t = r.uniform(5, 13), r.uniform(9, 26) + (8 if k % 6 == 0 else 0)
        y = h(x, z) - 3
        dark = np.array([0.085, 0.11, 0.30]) * r.uniform(0.75, 1.15)
        if k % 4 == 3:
            whole.lathe('Outer', (x, y, z), [(1.6, 0), (1.2, t + 18), (2.2, t + 18.6), (2.2, t + 19.4), (1.1, t + 19.5), (1.1, t + 23), (1.7, t + 24), (0, t + 28)], 7, 2, lit='glow', tint=dark, vs=[0, 5, 5.2, 5.4, 5.5, 6, 6.2, 6.8])
        else:
            whole.box('Outer', x - w, x + w, y, y + t, z - w, z + w, size=5, tall=9, step=50, lit='glow', tint=dark)
            whole.lathe(['DomeBlue', 'DomeTeal', 'DomeGold'][k % 3], (x, y + t, z), [(q * w * 0.8, h_ * w * 0.8) for q, h_ in ONION], 10, 5, lit='glow', tint=dark * 1.2)
        for _ in range(5):
            u, v = r.uniform(-0.7, 0.7) * w, r.uniform(0.35, 0.85) * t
            if k % 4 != 3:
                # On the two sides that look at the palace.
                if abs(x) > abs(z):
                    c = x - math.copysign(w + 0.1, x)
                    whole.patch('Glow', (c, y + v, z + u), (0, 0, 0.9), (0, 1.7, 0), lit='glow', tint=FLAME * r.uniform(0.6, 1))
                else:
                    c = z - math.copysign(w + 0.1, z)
                    whole.patch('Glow', (x + u, y + v, c), (0.9, 0, 0), (0, 1.7, 0), lit='glow', tint=FLAME * r.uniform(0.6, 1))
    banner(whole, 0, -plan.BASE, 0xf1c40f)
    banner(whole, 0, plan.BASE, 0x2e86c1)


# ---------------------------------------------------------------- what moves


def genie():
    """The genie of the lamp: a giant of blue smoke in a jewelled turban, his arms folded, sculpted as one smooth volume. About its own axis,
    its foot (the smoke's) at 0; 20 m tall."""
    from fast_simplification import simplify
    from skimage.measure import marching_cubes
    lo, hi, st = np.array([-3.0, -0.3, -2.4]), np.array([3.0, 7.6, 2.4]), 0.085
    n = np.round((hi - lo) / st).astype(int)
    X, Y, Z = np.meshgrid(*(lo[k] + st * np.arange(n[k]) for k in range(3)), indexing='ij')
    ell = lambda c, r: (np.sqrt(((X - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2) - 1) * min(r)

    def cap(a, b, ra, rb):
        a, b = np.array(a, float), np.array(b, float)
        d = b - a
        t = np.clip(((X - a[0]) * d[0] + (Y - a[1]) * d[1] + (Z - a[2]) * d[2]) / (d @ d), 0, 1)
        return np.sqrt((X - a[0] - t * d[0]) ** 2 + (Y - a[1] - t * d[1]) ** 2 + (Z - a[2] - t * d[2]) ** 2) - (ra + (rb - ra) * t)

    def join(k, *ds):
        out = ds[0]
        for d in ds[1:]:
            h = np.clip(0.5 + 0.5 * (d - out) / k, 0, 1)
            out = d * (1 - h) + out * h - k * h * (1 - h)
        return out

    def carve(k, a, b):
        return -join(k, -a, b)

    part = Part()

    def mesh(field, count, mat, colour, lit='self', alpha=None):
        v, f, _, _ = marching_cubes(field, 0.0, spacing=(st, st, st))
        v = v + lo
        f = f[:, ::-1]
        if len(f) > count:
            v, f = simplify(v.astype(np.float32), f.astype(np.int32), 1 - count / len(f))
        a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
        fn = np.cross(b - a, c - a)
        nrm = np.zeros_like(v)
        for k in range(3):
            np.add.at(nrm, f[:, k], fn)
        if (nrm * (v - v.mean(0))).sum() < 0:
            nrm, f = -nrm, f[:, ::-1]
        nrm = unit(nrm)
        tint = colour(v, nrm) if callable(colour) else colour
        if alpha:  # solid but for the smoke at his foot: a see-through arm would show the chest behind it
            thin = (v[f][:, :, 1] < 1.25).any(1)
            part.add(mat, v, f[thin], None, nrm, tint=tint, lit=lit, alpha=alpha(v))
            mat, f = 'Smooth', f[~thin]
        part.add(mat, v, f, None, nrm, tint=tint, lit=lit)

    # The body.
    belly = join(0.35, ell((0, 2.55, 0.05), (0.92, 0.8, 0.66)), ell((0, 1.75, 0), (0.70, 0.7, 0.52)), ell((0, 3.55, 0), (1.35, 0.85, 0.78)))
    chest = join(0.16, belly, ell((-0.55, 3.72, 0.50), (0.66, 0.50, 0.38)), ell((0.55, 3.72, 0.50), (0.66, 0.50, 0.38)))
    trunk = join(0.25, chest, cap((-0.7, 4.3, -0.05), (0.7, 4.3, -0.05), 0.42, 0.42), cap((0, 4.2, 0), (0, 4.95, 0.08), 0.42, 0.36))
    arms = None
    for s in (-1, 1):
        up = join(0.2, ell((s * 1.52, 4.02, 0), (0.62, 0.60, 0.58)), cap((s * 1.62, 3.9, 0.02), (s * 1.78, 2.85, 0.42), 0.46, 0.36))
        fore = join(0.14, cap((s * 1.78, 2.85, 0.42), (s * 0.15, 3.02 + 0.22 * s, 1.16 + 0.10 * s), 0.38, 0.23), ell((s * -0.30, 3.12 + 0.28 * s, 1.16 + 0.10 * s), (0.36, 0.24, 0.22)))
        arm = join(0.12, up, fore)
        arms = arm if arms is None else np.minimum(arms, arm)
    body = join(0.10, trunk, arms)
    # The head.
    head = join(0.14, ell((0, 5.55, 0.12), (0.58, 0.70, 0.60)), ell((0, 5.18, 0.32), (0.42, 0.36, 0.42)))
    for s in (-1, 1):
        head = join(0.10, head, ell((s * 0.33, 5.42, 0.50), (0.20, 0.16, 0.18)), cap((s * 0.08, 5.76, 0.68), (s * 0.44, 5.86, 0.50), 0.09, 0.07))
        head = carve(0.08, head, ell((s * 0.24, 5.63, 0.74), (0.17, 0.10, 0.14)))
        head = join(0.06, head, cap((s * 0.55, 5.5, 0.08), (s * 0.98, 5.86, -0.06), 0.15, 0.03))
    head = join(0.06, head, cap((0, 5.72, 0.66), (0, 5.42, 0.88), 0.07, 0.14), cap((-0.18, 5.13, 0.68), (0.18, 5.13, 0.68), 0.06, 0.06))
    body = join(0.10, body, head)
    # The smoke he rises from: a tail that winds in to the axis.
    for k in range(30):
        t0, t1 = k / 30, (k + 1) / 30
        q = lambda t: (0.55 * math.sin(math.pi * t) * math.cos(9 * t), 1.6 - 1.75 * t, 0.55 * math.sin(math.pi * t) * math.sin(9 * t))
        r = lambda t: 0.62 * (1 - t) ** 0.8 + 0.07
        body = join(0.10, body, cap(q(t0), q(t1), r(t0), r(t1)))

    def skin(v, nrm):
        t = np.clip(v[:, 1] / 5.5, 0, 1)[:, None]
        c = lin(0x7f5cff) * (1 - t) + lin(0x2f9bff) * t
        rim = (1 - abs(nrm[:, 2:3])) ** 2
        return c * (0.62 + 0.75 * np.clip(0.45 + 0.6 * nrm[:, 1:2] + 0.35 * nrm[:, 2:3], 0, 1.2)) + 0.30 * rim * lin(0x7ff0ff)

    mesh(body, 5200, 'Genie', skin, alpha=lambda v: np.clip(0.25 + v[:, 1] / 1.6, 0.25, 1))
    # Beard, brows and moustache.
    beard = join(0.10, cap((0, 5.0, 0.62), (0, 4.45, 0.90), 0.24, 0.10), cap((0, 4.45, 0.90), (0.06, 4.18, 1.18), 0.10, 0.03), cap((-0.36, 5.2, 0.42), (0, 4.98, 0.62), 0.13, 0.2), cap((0.36, 5.2, 0.42), (0, 4.98, 0.62), 0.13, 0.2))
    for s in (-1, 1):
        beard = np.minimum(beard, join(0.05, cap((0, 5.29, 0.86), (s * 0.34, 5.22, 0.74), 0.07, 0.06), cap((s * 0.34, 5.22, 0.74), (s * 0.56, 5.42, 0.66), 0.06, 0.02)))
        beard = np.minimum(beard, cap((s * 0.10, 5.79, 0.80), (s * 0.46, 5.95, 0.58), 0.065, 0.03))
    mesh(beard, 900, 'Smooth', lin(0x1a1f5c) * 1.3)
    # The turban, wound: ridges that slant round it.
    ang = np.arctan2(X, Z - 0.05)
    wind = 0.05 * np.sin(7 * (Y - 6.3) * 2.2 + 2 * ang)
    turban = np.minimum(join(0.2, ell((0, 6.35, 0.02), (0.92, 0.52, 0.90)), ell((0, 6.78, -0.02), (0.62, 0.46, 0.60))) - wind, ell((0, 7.2, 0), (0.2, 0.24, 0.2)))
    mesh(turban, 1900, 'Smooth', lambda v, m: np.where((np.sin(7 * (v[:, 1] - 6.3) * 2.2 + 2 * np.arctan2(v[:, 0], v[:, 2] - 0.05)) > -0.55)[:, None], lin(0xf6eeda), lin(0xc0264a)))
    # Gold: the belt, cuffs, a collar, ear rings; the jewel and its plume; his eyes, alight.
    ring = lambda c, axis, r, w, s=1.0: ring_(part, c, axis, r, w, s)
    ring((0, 1.95, 0), (0, 1, 0), 0.80, 0.17, 0.80)
    ring((0, 4.62, 0.02), (0, 1, 0.12), 0.66, 0.13, 0.85)
    for s in (-1, 1):
        ring((s * 1.70, 3.42, 0.2), (s * 0.14, -0.95, 0.35), 0.47, 0.10)
        ring((s * 0.86, 2.96 + 0.12 * s, 0.86), (-s * 1.6, 0.1, 0.72), 0.36, 0.17)
        ring((s * 0.80, 5.22, 0.05), (1, 0, 0.2), 0.17, 0.04)
        part.ball('Glow', (s * 0.235, 5.64, 0.70), 0.095, 8, lit='glow', tint=lin(0xfff3a0))
    gem(part, 0, 6.42, 0.98, 0.2, 0xff2b55)
    ring((0, 6.42, 0.92), (0, 0, 1), 0.24, 0.06)
    t = np.linspace(0, 1, 7)
    for k in (-1, 0, 1):
        w = 0.17 * np.sin(math.pi * np.clip(t * 0.9 + 0.08, 0, 1))
        mid = np.c_[k * 0.36 * t, 6.6 + 1.25 * t - 0.25 * t ** 3, 0.95 - 0.55 * t ** 2]
        pts = np.stack([mid - np.c_[w, 0 * w, 0 * w], mid + np.c_[w, 0 * w, 0 * w]], 1).reshape(-1, 3)
        part.add('Smooth', pts, strip(7), None, np.broadcast_to((0, 0.5, 0.8), (14, 3)), lit='self', tint=np.repeat(np.linspace(0.8, 1.3, 7)[:, None] * lin(0x2ad0b0), 2, 0))
    for p in part.pieces:
        p['pos'] = p['pos'] * 2.75
        if p['mat'] == 'Metal':
            p['lit'] = 'self'
    return part


def ring_(part, c, axis, r, w, s=1.0):
    d = unit(axis)
    u = unit(np.cross(d, (0, 0, 1) if abs(d[2]) < 0.9 else (1, 0, 0)))
    v = np.cross(d, u)
    m = np.stack([u, d, v], 1)
    part.lathe('Metal', c, [(r, -w), (r * 1.13, -w * 0.7), (r * 1.17, 0), (r * 1.13, w * 0.7), (r, w)], 18, tilt=m, squash=(1, s), lit='self', tint=GOLD * 1.35)


def smoke():
    """What leaves the lamp's spout and winds up to the genie's foot."""
    part = Part()
    for j in range(3):
        t = np.linspace(0, 1, 26)
        a = 2 * math.pi * j / 3 + 7.5 * t
        w = 0.55 * np.sin(math.pi * np.clip(t * 1.1, 0, 1)) + 0.1 * t
        x = 6.55 * (1 - t) ** 1.15 + 0.9 * np.sin(t * math.pi) * 0.6
        path = np.c_[x + w * np.cos(a), 15.0 + 3.6 * t ** 0.75 + w * 0.4 * np.sin(a), 1.9 * np.sin(math.pi * t) * (1 - t) + w * np.sin(a)]
        r = 0.16 + 0.62 * np.sin(math.pi * np.clip(0.12 + 0.72 * t, 0, 1)) * (0.7 + 0.2 * j)
        part.tube('Smoke', path, r, 7, lit='self', tint=np.repeat(np.linspace(0, 1, 26)[:, None] * (lin(0x8a63ff) - lin(0x9ff2ff)) + lin(0x9ff2ff), 8, 0) * 1.5, alpha=np.repeat(0.30 + 0.35 * t, 8))
    return part


def carpet(mat, load):
    """A flying carpet, 3 by 4.6 m, rippling, tassels at its ends; it flies toward +z."""
    part = Part()
    n, m = 6, 14
    pts, uv = [], []
    for j in range(m + 1):
        v = j / m
        for i in range(n + 1):
            u = i / n
            y = 0.20 * math.sin(v * 9.5) + 0.55 * max(0, v - 0.8) ** 1.3 * 3 + 0.18 * (2 * u - 1) ** 2
            pts.append(((u - 0.5) * 3.0, y, (v - 0.5) * 4.6))
            uv.append((u, v))
    for dy, sh in ((0.0, 1.0), (-0.07, 0.55)):
        part.add(mat, np.array(pts) + (0, dy, 0), grid(n, m)[:, ::-1], uv, lit='self', tint=np.full(3, 1.45 * sh))
    for v, sg in ((0, -1), (m, 1)):
        for i in range(n + 1):
            a = np.array(pts[v * (n + 1) + i])
            q = np.array([a, a + (0, -0.12, sg * 0.4), a + (0.09, -0.1, sg * 0.36)])
            part.add('Smooth', q, [[0, 1, 2]], None, np.broadcast_to((0, 1.0, 0), (3, 3)), lit='self', tint=GOLD * 1.4)
    if load:
        for x, z, c in ((-0.7, -1.0, 0xb01f3c), (0.6, -1.2, 0x2a52b8), (0.0, -1.7, 0xe9b949)):
            cushion(part, x, 0.12, z, 0.5, c)
        chest(part, 0.1, 0.15, 0.3, 1.0, 0.3)
    lamp_head(part, (0.95, 0.35, 1.5), 1.1)
    for p in part.pieces:
        if p['lit'] != 'glow':
            p['lit'] = 'self'
    return part


# ---------------------------------------------------------------- all of it


def turned(part):
    out = Part()
    for p in part.pieces:
        out.pieces.append({**p, 'pos': p['pos'] * (-1, 1, -1), 'nrm': p['nrm'] * (-1, 1, -1)})
    return out


def build():
    data = plan.write_map(OUT_JSON)
    for make in (floors, walls, stairs, arcades, gate, corners, vault, throne, court, gardens, terraces, beyond):
        make()
    ghost, wisp = genie(), smoke()
    flight = [carpet('RugRed', True), carpet('RugBlue', False), carpet('RugViolet', True), carpet('RugGreen', False)]
    static = Part()
    lights = LIGHTS['whole'] + LIGHTS['half'] + LIGHTS['west']
    lights += [Light(l.at * (-1, 1, -1), l.colour, l.reach) for l in LIGHTS['half'] + LIGHTS['east']]
    for p in (whole, half, turned(half), west, turned(east)):
        static.pieces += p.pieces
    for p in static.pieces:
        p['pos'] = np.asarray(p['pos'], float)
    print(f'{len(static.pieces)} pieces, {len(lights)} lights, {sum(len(p["pos"]) for p in static.pieces)} vertices', flush=True)
    bake(static, [static], lights, rays=int(os.environ.get('RAYS', 18)))
    for p in (ghost, wisp, *flight):
        bake(p, [static], [])
    nodes = [('Palace', static, {}), ('Smoke', wisp, {}), ('Genie', ghost, {'translation': [0, 18.4, 0], 'extras': {'motion': {'kind': 'hover', 'rise': 0.35, 'period': 7, 'turn': 40}}})]
    for k, (c, (x, z, rx, rz, y, period)) in enumerate(zip(flight, ((0, 0, 22, 41, 23, 75), (0, 0, 70, 62, 15, -110), (0, 0, 30, 34, 37, 95), (0, 0, 58, 24, 34, -130)))):
        nodes.append((f'Carpet_{k}', c, {'extras': {'motion': {'kind': 'fly', 'x': x, 'z': z, 'rx': rx, 'rz': rz, 'y': y, 'period': period, 'phase': k / 4}}}))
    tris = write_glb(OUT_GLB, 'MapEditor', nodes, paint.TEXTURES, {'sky': 'moonlit'})
    print('PALACE', {'walk': len(data['walk']), 'walls': len(data['walls']), 'triangles': tris, 'bytes': os.path.getsize(OUT_GLB)})


build()
