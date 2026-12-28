"""
The palace's kit (docs/plans/palace-dungeon.md): the parts src/render/palaceKit.ts fits onto every Hall and Passage of a palace Floor, written to public/models/kits/palace.glb, a node
a part, and each part's bounds to data/delver/palaceKit.json.

Run: <python with bpy> art/build_palace_kit.py      (.claude/skills/make_model_opus56/scripts/setup.sh makes the python)

A part's frame and its kinds (a length, a run, a shaft, or laid as it is) are art/build_castle_kit.py's. Each is modelled once, in the warm Halls' colours: the layout draws it in a moonlit,
a ruby or a bare Hall's by its materials' names (TONES, src/render/palaceKit.ts).
Below 3.2 m over the floor nothing may stand more than 0.45 m out (z), but what lies flat on it: src/render/themeKit.test.ts checks it on real Floors.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402

import room_kit  # noqa: E402
from room_kit import TAU, Kit, lerp  # noqa: E402

room_kit.MATERIALS.update({
    'PalaceStucco': (0xdcb884,), 'PalaceRed': (0xa03c28,), 'PalaceCell': (0xe6cfa0,), 'PalaceDeep': (0x8a5c3c,),
    'MarbleWhite': (0xe4dac8,), 'MarbleLip': (0xeae0cc,), 'MarbleDark': (0x5a4c44,),
    'ZelligeDado': (0x4f9a80,), 'ZelligeFrieze': (0x5a86ac,), 'ZelligePanel': (0x4a8c90,), 'ZelligeDome': (0x4458a0,),
    'GoldTrim': (0xd8a03c,), 'PlanksDark': (0x6a4a30,), 'PlanksCarved': (0x7c5230,), 'PlanksBeam': (0x5a3a26,),
    'GlowWindow': (0xffcf7a, 0xe08c2c, 0.9), 'GlowLamp': (0xffd890, 0xffa838, 1.7), 'GlowStar': (0xf0f4ff, 0xb8ccff, 1.1), 'GlowMoonlight': (0x30406a, 0x35508c, 0.42),
    'GlowSmoke': (0xff6a5a, 0xa03048, 0.8),
    'MetalBrass': (0xb8883c,), 'MetalSteel': (0xa8b0b8,), 'MetalCopper': (0xb06a40,), 'MetalIron': (0x3c3e44,),
    'ClothRed': (0x9a2c24,), 'ClothBlue': (0x2c4a7c,), 'ClothSaffron': (0xc8862c,), 'ClothTeal': (0x24706c,), 'ClothPurple': (0x5c2c5c,), 'ClothSheet': (0xb8b4a8,), 'ClothScroll': (0xe0d0a4,),
    'ClothSack': (0xa88c5c,), 'ClothSpice': (0xc05a24,), 'ClothSky': (0x1a2448,), 'ClothInk': (0x241c1a,), 'ClothJar': (0xa86440,), 'ClothJarDark': (0x7c4630,), 'ClothSkin': (0xc49a64,),
    'CarpetRed': (0x9c3a30,), 'CarpetBlue': (0x3c4c88,), 'LeafPalm': (0x4c8a3c,), 'BarkPalm': (0x7a5c3c,), 'WaterBasin': (0x14464c, 0x0a3438, 0.7),
})

BACK = (2, 0.0)
ENDS = ((0, 0.0), (0, 1.0))
FOOT = (1, 0.0)
ident = lambda u, y, d: (u, y, d)
K = Kit('palace')


def profile(mat, pts):
    """A moulding 1 m long: `pts` its (y, d) round the section; `mat` a name, or one a face."""
    mats = [mat] * len(pts) if isinstance(mat, str) else mat
    K.poly(mats[0], [(0, y, d) for y, d in pts])
    for m, (y0, d0), (y1, d1) in zip(mats, pts, pts[1:]):
        K.poly(m, [(0, y0, d0), (1, y0, d0), (1, y1, d1), (0, y1, d1)])


def box(mat, u0, y0, d0, u1, y1, d1):
    K.box(mat, u0, y0, d0, u1, y1, d1, ident)


def strip(mat, p, q, w, d):
    """A flat bar from `p` to `q` (u, y), `w` wide, facing out at `d`."""
    (x0, y0), (x1, y1) = p, q
    l = math.hypot(x1 - x0, y1 - y0) or 1
    a, b = -(y1 - y0) / l * w / 2, (x1 - x0) / l * w / 2
    K.poly(mat, [(x0 + a, y0 + b, d), (x0 - a, y0 - b, d), (x1 - a, y1 - b, d), (x1 + a, y1 + b, d)])


def star(mat, u, y, r, d, n=8, inner=0.6, turn=0.0, flat=False):
    """A flat star facing out at `d` (or up, `flat`: `y` its z and `d` its height)."""
    pts = []
    for k in range(2 * n):
        a = turn + TAU * k / (2 * n)
        q = r if k % 2 == 0 else r * inner
        pts.append((u + q * math.cos(a), y + q * math.sin(a)))
    at = (lambda p: (p[0], d, p[1])) if flat else (lambda p: (p[0], p[1], d))
    c = at((u, y))
    for k in range(2 * n):
        K.poly(mat, [c, at(pts[k]), at(pts[(k + 1) % (2 * n)])])


def keel(w, y0, spring, rise, n=6):
    """A pointed keel arch's outline, from its left foot up and over to its right (u, y)."""
    h = w / 2
    left = [(-h, y0)]
    for k in range(n + 1):
        t = k / n
        u = -h * math.cos(t * math.pi / 2)
        s = 1 + u / h
        left.append((u, spring + rise * (0.8 * (1 - (1 - s) ** 3) ** 0.55 + 0.2 * s ** 5)))
    return left + [(-u, y) for u, y in left[-2::-1]]


def shaped(mat, outline, d, u=0, y=0):
    """An outline as one face at `d`, fanned from its middle's foot."""
    c = (u, y + outline[0][1], d)
    for p, q in zip(outline, outline[1:]):
        K.poly(mat, [c, (u + p[0], y + p[1], d), (u + q[0], y + q[1], d)])


def rim(mat, outline, w, d0, d1, u=0, y=0, foot=True):
    """A raised frame `w` wide round `outline`."""
    c = (sum(p[0] for p in outline) / len(outline), outline[0][1])
    out = []
    for k, p in enumerate(outline):
        a, b = outline[max(0, k - 1)], outline[min(len(outline) - 1, k + 1)]
        l = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        out.append((p[0] - (b[1] - a[1]) / l * w, p[1] + (b[0] - a[0]) / l * w))
    at = lambda p, d: (u + p[0], y + p[1], d)
    for p, q, r, s in zip(outline, outline[1:], out[1:], out):
        K.poly(mat, [at(p, d1), at(q, d1), at(r, d1), at(s, d1)])
        K.poly(mat, [at(s, d1), at(r, d1), at(r, d0), at(s, d0)])
        K.poly(mat, [at(p, d1), at(q, d1), at(q, d0), at(p, d0)])


def lattice(glow, bar, u, y, w, h, step=0.36, tip=0.42, d=0.03, n=6):
    """A keel-headed window: a glowing face, a net of bars before it and a frame."""
    o = keel(w, 0, h * (1 - tip), h * tip, n)
    shaped(glow, o, d, u, y)
    inside = lambda a, b: abs(a) <= w / 2 + 1e-6 and 0 <= b and b <= next((lerp(p[1], q[1], (a - p[0]) / (q[0] - p[0])) for p, q in zip(o[1:-1], o[2:-1]) if p[0] <= a <= q[0] and q[0] > p[0]), 0)
    m = int((w / 2 + h * 0.6) / step) + 1
    for k in range(-m, m + 1):
        for s in (-1, 1):
            line = [(k * step + s * h * 0.6 * (t / 24 - 0.5), h * t / 24) for t in range(25)]
            seg = [p for p in line if inside(*p)]
            if len(seg) > 1:
                strip(bar, (u + seg[0][0], y + seg[0][1]), (u + seg[-1][0], y + seg[-1][1]), 0.055, d + 0.04)
    rim(bar, o, 0.09, 0, d + 0.09, u, y)
    box(bar, u - w / 2 - 0.09, y - 0.1, 0, u + w / 2 + 0.09, y, d + 0.13)


def lamp(x, y, z, s, glow='GlowLamp', chain=0.0, n=5):
    """A pierced brass lantern: `y` its lowest point, 1.6 `s` high."""
    K.lathe('MetalBrass', x, z, [(0, y), (0.3 * s, y + 0.3 * s), (0.34 * s, y + 0.38 * s)], n)
    K.lathe(glow, x, z, [(0.27 * s, y + 0.38 * s), (0.4 * s, y + 0.64 * s), (0.27 * s, y + 0.96 * s)], n, caps=False)
    K.lathe('MetalBrass', x, z, [(0.36 * s, y + 0.95 * s), (0.3 * s, y + 1.1 * s), (0.08 * s, y + 1.4 * s), (0, y + 1.6 * s)], n)
    for k in range(n):
        a = math.pi / n + TAU * k / n
        c, d = math.cos(a), math.sin(a)
        K.tube('MetalBrass', [(x + q * s * c, y + h * s, z + q * s * d) for q, h in ((0.3, 0.38), (0.43, 0.64), (0.3, 0.96))], 0.03 * s, 3)
    if chain:
        K.tube('MetalBrass', [(x, y + 1.55 * s, z), (x, y + 1.55 * s + chain, z)], 0.02, 3)


def cushion(mat, u, y, d, w=0.29, h=0.26, t=0.16):
    K.rock(mat, (u, y, d), (w, h, t), int(u * 7 + y * 3), 1, 0.06)


# ------------------------------------------------------------------------------------------------------------------------------- walls

def lengths():
    # A wall's foot, its tiles (1 m high, stretched) and the gold band over them (y 0 the tiles' top).
    K.part('plinth', BACK, *ENDS)
    profile('MarbleWhite', [(0, 0.15), (0.16, 0.15), (0.21, 0.08), (0.21, 0)])
    K.part('dado', BACK, *ENDS, FOOT)
    profile('ZelligeDado', [(0, 0.05), (1, 0.05), (1, 0)])
    K.part('band', BACK, *ENDS)
    profile(['GoldTrim'] * 5, [(-0.02, 0), (-0.02, 0.07), (0.04, 0.11), (0.1, 0.07), (0.1, 0)])
    # A string course of tiles between gold, on a high wall; y 0 its foot.
    K.part('course', BACK, *ENDS)
    profile(['GoldTrim', 'GoldTrim', 'ZelligeFrieze', 'GoldTrim', 'GoldTrim'], [(0, 0), (0, 0.1), (0.07, 0.06), (0.4, 0.06), (0.4, 0.1), (0.47, 0)])
    # Under the ceiling (y 0): a painted frieze and a stepped cornice of marble. The steps are a run.
    K.part('cornice', BACK, *ENDS, (1, 0.0))
    profile(['GoldTrim', 'GoldTrim', 'ZelligeFrieze', 'GoldTrim', 'GoldTrim', 'MarbleWhite', 'MarbleWhite', 'MarbleWhite'], [(-0.98, 0), (-0.98, 0.09), (-0.91, 0.05), (-0.45, 0.05), (-0.45, 0.12), (-0.37, 0.12), (-0.34, 0.24), (-0.14, 0.24), (0, 0.38)])
    K.part('steps', BACK)
    for u in (0.25, 0.75):
        K.poly('MarbleWhite', [(u - 0.2, -0.45, 0.09), (u + 0.2, -0.45, 0.09), (u + 0.12, -0.62, 0.09), (u, -0.76, 0.09), (u - 0.12, -0.62, 0.09)])
    # A small one, for a Passage and under a Deck.
    K.part('cornice_low', BACK, *ENDS, (1, 0.0))
    profile(['GoldTrim', 'ZelligeFrieze', 'GoldTrim', 'MarbleWhite', 'MarbleWhite'], [(-0.4, 0), (-0.4, 0.06), (-0.16, 0.06), (-0.16, 0.12), (-0.1, 0.12), (0, 0.24)])
    # Honeycomb plaster where wall and ceiling meet, 1.5 m a run: three rows of cells, each hung out over the last. y 0 the ceiling.
    K.part('cornice_honeycomb', BACK)
    for t in range(3):
        y, d0, d1 = -1.15 + 0.36 * t, 0.3 * t, 0.3 * t + 0.34
        n = 3
        for k in range(n):
            a, b = k / n + (0.5 / n if t % 2 else 0), (k + 1) / n + (0.5 / n if t % 2 else 0)
            m = (a + b) / 2
            mat = 'PalaceCell' if (k + t) % 2 else 'PalaceStucco'
            K.poly(mat, [(a, y, d0), (m, y + 0.36, d1 - 0.1), (a, y + 0.4, d1)]), K.poly(mat, [(b, y, d0), (b, y + 0.4, d1), (m, y + 0.36, d1 - 0.1)])
            K.poly('PalaceDeep', [(a, y, d0), (b, y, d0), (m, y + 0.36, d1 - 0.1)])
            K.poly(mat, [(a, y + 0.4, d1), (m, y + 0.36, d1 - 0.1), (b, y + 0.4, d1)])
    K.poly('GoldTrim', [(0, -0.05, 1.0), (1, -0.05, 1.0), (1, 0, 1.0), (0, 0, 1.0)]), K.poly('GoldTrim', [(0, -0.05, 0.9), (1, -0.05, 0.9), (1, -0.05, 1.0), (0, -0.05, 1.0)])
    K.poly('GoldTrim', [(0, -1.22, 0.06), (1, -1.22, 0.06), (1, -1.13, 0.06), (0, -1.13, 0.06)]), K.poly('GoldTrim', [(0, -1.22, 0), (1, -1.22, 0), (1, -1.22, 0.06), (0, -1.22, 0.06)])
    # A panel's frame: an upright (1 m high, stretched) and a crosspiece (a length); y 0 its middle.
    K.part('stile', BACK, (1, 0.0), (1, 1.0))
    profile_up('GoldTrim', 0.045, 0.045)
    K.part('rail', BACK, *ENDS)
    profile('GoldTrim', [(-0.045, 0), (-0.045, 0.045), (0.045, 0.045), (0.045, 0)])


def profile_up(mat, w, d):
    K.poly(mat, [(-w, 0, d), (w, 0, d), (w, 1, d), (-w, 1, d)])
    for s in (-w, w):
        K.poly(mat, [(s, 0, 0), (s, 0, d), (s, 1, d), (s, 1, 0)])


def edges():
    # A ledge's lip: y 0 its floor, z 0 its edge, z out over the drop; and its face (1 m high, stretched; y 0 the lower floor, z 0 the edge): tiles, with a row of blind arches, a run.
    K.part('nosing', *ENDS)
    profile(['MarbleLip', 'MarbleLip', 'MarbleLip', 'GoldTrim', 'GoldTrim'], [(0.025, -0.3), (0.025, 0.24), (-0.07, 0.28), (-0.17, 0.26), (-0.17, 0.2), (-0.23, 0.16)])
    K.part('ledgeface', *ENDS)
    K.poly('ZelligeDado', [(0, 0, 0.17), (1, 0, 0.17), (1, 1, 0.17), (0, 1, 0.17)])
    K.part('blindarch')
    o = [(p[0] + 0.5, p[1]) for p in keel(0.62, 0.0, 0.5, 0.34, 4)]
    shaped('PalaceDeep', o, 0.185), rim('MarbleWhite', o, 0.09, 0.17, 0.23)
    K.part('deckbeam', *ENDS)
    profile(['GoldTrim', 'PlanksCarved', 'PlanksCarved', 'PlanksCarved', 'PlanksCarved'], [(0.03, -0.24), (0.03, 0.08), (-0.05, 0.1), (-0.4, 0.1), (-0.5, 0.05), (-0.5, -0.2)])
    # Hung under a Deck's edge, 1 m a run: a fringe of carved wood; and a small lamp.
    K.part('fringe')
    for a, b in ((0, 0.5), (0.5, 1)):
        m = (a + b) / 2
        K.poly('PlanksCarved', [(a, -0.5, 0.05), (b, -0.5, 0.05), (b, -0.62, 0.05), (m + 0.1, -0.66, 0.05), (m, -0.8, 0.05), (m - 0.1, -0.66, 0.05), (a, -0.62, 0.05)])
    K.part('decklamp')
    lamp(0, -1.0, -0.1, 0.32)
    # Round what burns: a raised kerb of pale marble with a gold line, tiled inside.
    K.part('kerb', *ENDS)
    profile(['MarbleLip', 'GoldTrim', 'MarbleLip', 'MarbleLip', 'MarbleLip'], [(0.05, -0.42), (0.055, -0.2), (0.055, -0.12), (0.05, 0.14), (-0.16, 0.16), (-0.16, 0.05)])
    K.poly('MarbleLip', [(0, 0, -0.44), (1, 0, -0.44), (1, 0.05, -0.42), (0, 0.05, -0.42)])
    K.part('kerbinside', *ENDS)
    K.poly('ZelligeFrieze', [(0, -1.3, 0.17), (1, -1.3, 0.17), (1, -0.1, 0.17), (0, -0.1, 0.17)])
    K.poly('GoldTrim', [(0, -0.32, 0.19), (1, -0.32, 0.19), (1, -0.24, 0.19), (0, -0.24, 0.19)])
    # A rail: its coping (y 0 its top), a post, and a star lattice between (1 m a run, 1 m high, stretched).
    K.part('coping', *ENDS)
    profile(['PlanksCarved', 'PlanksCarved', 'GoldTrim', 'PlanksCarved', 'PlanksCarved'], [(-0.09, -0.12), (0.02, -0.14), (0.07, -0.05), (0.07, 0.05), (0.02, 0.14), (-0.09, 0.12)])
    K.part('trellis')
    for s in (-0.02, 0.02):
        for p, q in (((0, 0.08), (1, 0.92)), ((0, 0.92), (1, 0.08)), ((0, 0.5), (0.5, 0.92)), ((0.5, 0.92), (1, 0.5)), ((1, 0.5), (0.5, 0.08)), ((0.5, 0.08), (0, 0.5)), ((0, 0.06), (1, 0.06))):
            strip('PlanksCarved', p, q, 0.06, s)
    sq = math.pi / 4
    K.part('newel_shaft', (1, 0.0), (1, 1.0)), K.lathe('PlanksCarved', 0, 0, [(0.17, 0), (0.17, 1)], 4, sq)
    K.part('newel_cap'), K.lathe('GoldTrim', 0, 0, [(0.2, -0.04), (0.2, 0.08), (0.08, 0.14), (0.13, 0.26), (0, 0.44)], 6)
    K.part('post_shaft', (1, 0.0), (1, 1.0)), K.lathe('MarbleWhite', 0, 0, [(0.48, 0), (0.48, 1)], 4, sq)
    K.part('post_cap'), K.lathe('GoldTrim', 0, 0, [(0.54, -0.04), (0.54, 0.08), (0.3, 0.16), (0.36, 0.34), (0.2, 0.6), (0, 0.78)], 8)
    K.part('coping_low', *ENDS)
    profile('MarbleLip', [(-0.12, -0.3), (0.0, -0.33), (0.06, -0.24), (0.06, 0.24), (0.0, 0.33), (-0.12, 0.3)])
    # A stair's cheek along its open side (y 0 the slope), and its runner (a tread's: 1 m wide, 1 m deep, its riser under its front, 1 m).
    K.part('cheek', *ENDS)
    profile('MarbleLip', [(-0.5, 0.02), (-0.5, 0.12), (0.2, 0.12), (0.2, -0.16), (0.0, -0.16)])
    K.part('tread')
    K.poly('CarpetRed', [(-0.5, 0, 0), (0.5, 0, 0), (0.5, 0, 1), (-0.5, 0, 1)])
    K.part('riser')
    K.poly('CarpetRed', [(-0.5, 0, 0), (0.5, 0, 0), (0.5, 1, 0), (-0.5, 1, 0)])


def corners():
    fan = lambda r, y, c: [(r * math.cos(a), y, c + r * math.sin(a)) for a in (-0.5, math.pi / 4, math.pi / 2, 3 * math.pi / 4, math.pi + 0.5)]

    def half(mat, rings, c=0.12):
        for (r0, y0), (r1, y1) in zip(rings, rings[1:]):
            a, b = fan(r0, y0, c), fan(r1, y1, c)
            for k in range(4):
                K.poly(mat, (a[k], a[k + 1], b[k + 1], b[k]))
    # In a corner, z out along its middle: a slender engaged column.
    K.part('corner_foot'), half('MarbleWhite', [(0.26, 0), (0.26, 0.2), (0.2, 0.28), (0.21, 0.36), (0.13, 0.44), (0.13, 0.55)])
    K.part('corner_shaft'), half('MarbleWhite', [(0.13, 0), (0.13, 1)])
    K.part('corner_head'), half('GoldTrim', [(0.13, -0.9), (0.19, -0.84), (0.13, -0.78), (0.17, -0.5), (0.27, -0.2)]), half('MarbleWhite', [(0.3, -0.2), (0.3, 0)])
    # Round an outer corner, at (0, 0), the walls running back along -x and -z: a marble edge, 1 m high, stretched up a little.
    K.part('quoin')
    o = 0.09
    for y0, y1, w, m in ((0, 1, 0.16, 'MarbleWhite'),):
        K.poly(m, [(-w, y0, o), (o, y0, o), (o, y1, o), (-w, y1, o)]), K.poly(m, [(o, y0, o), (o, y0, -w), (o, y1, -w), (o, y1, o)])
        K.poly(m, [(-w, y0, 0), (-w, y0, o), (-w, y1, o), (-w, y1, 0)]), K.poly(m, [(0, y0, -w), (o, y0, -w), (o, y1, -w), (0, y1, -w)])


# ---------------------------------------------------------------------------------------------------------------------- pillars, arches

def pillars():
    sq = math.pi / 4
    # A 2 x 2 m pillar, one of two: a tiled pier with a slender marble column at each corner ...
    K.part('pier_foot', FOOT)
    K.lathe('MarbleWhite', 0, 0, [(1.42, 0), (1.42, 0.24), (1.3, 0.34)], 4, sq)
    K.lathe('ZelligeDado', 0, 0, [(1.2, 0.34), (1.2, 1.2)], 4, sq, caps=False)
    K.lathe('GoldTrim', 0, 0, [(1.26, 1.2), (1.3, 1.28), (1.2, 1.36)], 4, sq)
    K.part('pier_shaft', (1, 0.0), (1, 1.0))
    K.lathe('PalaceStucco', 0, 0, [(0.82, 0), (0.82, 1)], 4, sq)
    for sx in (-1, 1):
        for sz in (-1, 1):
            K.lathe('MarbleWhite', 0.66 * sx, 0.66 * sz, [(0.13, 0), (0.13, 1)], 6)
    K.part('pier_head')
    for sx in (-1, 1):
        for sz in (-1, 1):
            K.lathe('GoldTrim', 0.66 * sx, 0.66 * sz, [(0.13, -1.0), (0.2, -0.92), (0.14, -0.84), (0.2, -0.6), (0.33, -0.34)], 6, caps=False)
    K.lathe('PalaceStucco', 0, 0, [(0.82, -1.0), (0.82, -0.3)], 4, sq, caps=False)
    K.lathe('MarbleWhite', 0, 0, [(1.42, -0.34), (1.42, -0.1)], 4, sq), K.lathe('GoldTrim', 0, 0, [(1.36, -0.1), (1.36, 0)], 4, sq)
    # ... or a round shaft of spiral-cut marble on a tiled drum: 1 m of it turns an eighth, so its lengths join.
    K.part('drum_foot', FOOT)
    K.lathe('MarbleWhite', 0, 0, [(1.4, 0), (1.4, 0.24), (1.24, 0.34)], 8)
    K.lathe('ZelligeDado', 0, 0, [(1.14, 0.34), (1.14, 1.2)], 8, caps=False)
    K.lathe('GoldTrim', 0, 0, [(1.2, 1.2), (1.24, 1.28), (1.0, 1.36)], 8)
    K.part('drum_shaft')
    ring = lambda y, t: [((0.98 if k % 2 else 0.8) * math.cos(TAU * k / 16 + t), y, (0.98 if k % 2 else 0.8) * math.sin(TAU * k / 16 + t)) for k in range(16)]
    a, b = ring(0, 0), ring(1, TAU / 8)
    for k in range(16):
        j = (k + 1) % 16
        K.poly('MarbleWhite', (a[k], a[j], b[j])), K.poly('MarbleWhite', (a[k], b[j], b[k]))
    K.part('drum_head')
    K.lathe('GoldTrim', 0, 0, [(0.98, -1.0), (1.08, -0.92), (0.96, -0.84), (1.1, -0.6), (1.36, -0.34)], 8, caps=False)
    K.lathe('MarbleWhite', 0, 0, [(1.42, -0.34), (1.42, -0.1)], 4, sq), K.lathe('GoldTrim', 0, 0, [(1.36, -0.1), (1.36, 0)], 4, sq)
    # An eight-sided pillar the map draws itself: star tiles all the way up it.
    K.part('octagon_foot', FOOT)
    K.lathe('MarbleWhite', 0, 0, [(1.42, 0), (1.42, 0.24), (1.24, 0.36), (1.24, 0.46)], 8)
    K.part('octagon_shaft', (1, 0.0), (1, 1.0)), K.lathe('ZelligeDado', 0, 0, [(1.12, 0), (1.12, 1)], 8)
    K.part('octagon_band'), K.lathe('GoldTrim', 0, 0, [(1.16, 0), (1.2, 0.08), (1.16, 0.16)], 8)
    K.part('octagon_head')
    K.lathe('GoldTrim', 0, 0, [(1.14, -0.7), (1.2, -0.62), (1.14, -0.54), (1.38, -0.2)], 8, caps=False), K.lathe('MarbleWhite', 0, 0, [(1.43, -0.2), (1.43, 0)], 8)
    # Over a pillar's head, up to the ceiling: the wall its arches carry (1 m high, stretched).
    K.part('impost', (1, 0.0), (1, 1.0)), K.lathe('PalaceStucco', 0, 0, [(0.42, 0), (0.42, 1)], 4, sq)
    # Where an arch lands on a wall: a flat pilaster (1 m high, stretched), its foot and its head (y 0 the springing); and a bracket, where one cannot stand.
    K.part('pilaster_foot', BACK, FOOT), box('MarbleWhite', -0.36, 0, 0, 0.36, 0.3, 0.3), box('GoldTrim', -0.32, 0.3, 0, 0.32, 0.36, 0.26)
    K.part('pilaster_shaft', BACK, (1, 0.0), (1, 1.0))
    box('ZelligePanel', -0.26, 0, 0, 0.26, 1, 0.18)
    for s in (-1, 1):
        a, b = sorted((s * 0.22, s * 0.3))
        box('MarbleWhite', a, 0, 0, b, 1, 0.23)
    K.part('pilaster_head', BACK)
    K.hexa('GoldTrim', [(-0.28, -0.6, 0), (0.28, -0.6, 0), (0.28, -0.6, 0.2), (-0.28, -0.6, 0.2), (-0.42, -0.18, 0), (0.42, -0.18, 0), (0.42, -0.18, 0.4), (-0.42, -0.18, 0.4)])
    box('MarbleWhite', -0.46, -0.18, 0, 0.46, 0, 0.44)
    K.part('bracket', BACK)
    K.hexa('MarbleWhite', [(-0.06, -0.9, 0), (0.06, -0.9, 0), (0.06, -0.86, 0.05), (-0.06, -0.86, 0.05), (-0.4, -0.18, 0), (0.4, -0.18, 0), (0.4, -0.18, 0.4), (-0.4, -0.18, 0.4)])
    box('GoldTrim', -0.46, -0.18, 0, 0.46, 0, 0.44)


def arches():
    """An arch's stones: x along its curve, y up from its underside, z across it (-0.5 to 0.5); and the wall over them."""
    # A scallop: its underside one hollow lobe, a fillet of gold on each face.
    K.part('scallop')
    # Laid by the hundred: as few triangles as hold the curve.
    lobe = [(0, 0), (0.15, 0.38), (0.5, 0.58), (0.85, 0.38), (1, 0)]
    for (u0, y0), (u1, y1) in zip(lobe, lobe[1:]):
        K.poly('MarbleWhite', [(u0, y0, -0.5), (u1, y1, -0.5), (u1, y1, 0.5), (u0, y0, 0.5)])
        for d in (-0.5, 0.5):
            K.poly('MarbleWhite', [(u0, y0, d), (u1, y1, d), (0 if u1 <= 0.5 else 1, 1, d)])
    for d in (-0.5, 0.5):
        K.poly('MarbleWhite', [(0, 1, d), (0.5, 0.58, d), (1, 1, d)])
    for d in (-0.56, 0.56):
        K.poly('GoldTrim', [(0, 0.86, d), (1, 0.86, d), (1, 1.04, d), (0, 1.04, d)])
    K.poly('MarbleWhite', [(0, 1.04, -0.56), (1, 1.04, -0.56), (1, 1.04, 0.56), (0, 1.04, 0.56)])
    # Smooth stone with a gold edge, for a keel arch.
    K.part('keelstone')
    K.poly('MarbleWhite', [(0, 0, -0.4), (1, 0, -0.4), (1, 0, 0.4), (0, 0, 0.4)])
    for s in (-1, 1):
        K.poly('MarbleWhite', [(0, 0, s * 0.4), (1, 0, s * 0.4), (1, 0.7, s * 0.5), (0, 0.7, s * 0.5)])
        K.poly('GoldTrim', [(0, 0.7, s * 0.56), (1, 0.7, s * 0.56), (1, 1, s * 0.56), (0, 1, s * 0.56)])
        K.poly('GoldTrim', [(0, 0.7, s * 0.5), (1, 0.7, s * 0.5), (1, 0.7, s * 0.56), (0, 0.7, s * 0.56)])
    K.poly('GoldTrim', [(0, 1, -0.56), (1, 1, -0.56), (1, 1, 0.56), (0, 1, 0.56)])
    # A doorway's stones, white and red in turn, only their front and their two edges seen.
    for name, mat in (('stripe_a', 'MarbleWhite'), ('stripe_b', 'PalaceRed')):
        K.part(name)
        K.poly(mat, [(0, 0, 0.5), (1, 0, 0.5), (1, 1, 0.5), (0, 1, 0.5)]), K.poly(mat, [(0, 0, -0.5), (1, 0, -0.5), (1, 0, 0.5), (0, 0, 0.5)]), K.poly(mat, [(0, 1, -0.5), (1, 1, -0.5), (1, 1, 0.5), (0, 1, 0.5)])
    K.part('web')
    for d in (-0.5, 0.5):
        K.poly('PalaceStucco', [(0, 0, d), (1, 0, d), (1, 1, d), (0, 1, d)])
    # The wedge of wall between a sloping stone and the wall over it.
    K.part('gore')
    for d in (-0.5, 0.5):
        K.poly('PalaceStucco', [(0, 0, d), (1, 1, d), (0, 1, d)])
    K.part('medallion_small', BACK), star('GoldTrim', 0, 0, 0.34, 0.02, 8, 0.7), star('ZelligePanel', 0, 0, 0.26, 0.035, 8, 0.7)
    # The wall over an arch, pierced (1 m a run, 1 m high, stretched a little): colonnettes under a beam; and a boss on its spandrel.
    K.part('pierced')
    for d in (-0.45, 0.45):
        K.poly('GoldTrim', [(0, 0, d), (1, 0, d), (1, 0.08, d), (0, 0.08, d)]), K.poly('MarbleWhite', [(0, 0.86, d), (1, 0.86, d), (1, 1, d), (0, 1, d)])
        for u in (0.0, 0.5):
            K.poly('MarbleWhite', [(u, 0.62, d), (u + 0.12, 0.8, d), (u + 0.25, 0.86, d), (u, 0.86, d)]), K.poly('MarbleWhite', [(u + 0.5, 0.62, d), (u + 0.5, 0.86, d), (u + 0.25, 0.86, d), (u + 0.38, 0.8, d)])
    for u in (0.0, 0.5):
        K.lathe('MarbleWhite', u, 0, [(0.06, 0.06), (0.06, 0.66)], 4, caps=False)
    K.part('spandrel')
    for s in (1, -1):
        star('GoldTrim', 0, 0, 0.36, s * 0.5, 6, 0.7), star('ZelligePanel', 0, 0, 0.27, s * 0.52, 6, 0.7)


def doorways():
    # A jamb, its opening's edge at x 0 and the wall along +x, 3 m high: a marble column before tiles; and the gold frame round it all (a stile, stretched).
    K.part('jamb', BACK)
    box('MarbleWhite', 0, 0, 0, 0.86, 0.22, 0.22)
    box('ZelligeDado', 0.04, 0.22, 0, 0.8, 2.2, 0.1), box('GoldTrim', 0.04, 2.2, 0, 0.8, 2.28, 0.14), box('PalaceStucco', 0.04, 2.28, 0, 0.8, 3.0, 0.08)
    K.lathe('MarbleWhite', 0.2, 0.22, [(0.19, 0.22), (0.19, 0.34), (0.12, 0.42), (0.11, 2.3)], 6, caps=False)
    K.lathe('GoldTrim', 0.2, 0.22, [(0.12, 2.28), (0.18, 2.36), (0.13, 2.44), (0.22, 2.74)], 6, caps=False), box('MarbleWhite', -0.04, 2.74, 0, 0.44, 3.0, 0.42)
    K.part('frame_post', BACK, (1, 0.0), (1, 1.0)), profile_up('GoldTrim', 0.07, 0.17)
    K.part('frame_head', BACK, *ENDS), profile(['GoldTrim', 'GoldTrim', 'GoldTrim'], [(-0.07, 0), (-0.07, 0.17), (0.07, 0.17), (0.07, 0)])
    # Behind a doorway's arch, over the way through: a fan of carved wood (1 m across, 1 m high, stretched), y 0 its foot.
    K.part('fan')
    box('PlanksCarved', -0.5, 0, 0.04, 0.5, 0.05, 0.1)
    for k in range(1, 8):
        a = math.pi * k / 8
        strip('PlanksCarved', (0.14 * math.cos(a), 0.05 + 0.2 * math.sin(a)), (0.5 * math.cos(a), 0.94 * math.sin(a)), 0.035, 0.07)
    for q in (0.3, 0.62):
        arc = [(q * 0.5 * math.cos(math.pi * k / 10), 0.04 + q * 0.95 * math.sin(math.pi * k / 10)) for k in range(11)]
        for p, r in zip(arc, arc[1:]):
            strip('GoldTrim' if q < 0.5 else 'PlanksCarved', p, r, 0.04, 0.075)


# ---------------------------------------------------------------------------------------------------------------- what the walls hold

def openings():
    """Narrow panels' windows and niches; y 0 the floor."""
    K.part('window', BACK), lattice('GlowWindow', 'PlanksDark', 0, 1.75, 1.05, 2.0)
    K.part('window_wide', BACK)
    for u in (-0.72, 0.72):
        lattice('GlowWindow', 'PlanksDark', u, 1.75, 1.05, 2.0)
    star('GoldTrim', 0, 3.7, 0.16, 0.06)
    # A small one, for a high wall; y 0 its sill.
    K.part('window_high', BACK), lattice('GlowWindow', 'PlanksDark', 0, 0, 0.85, 1.5, 0.42, n=3)
    K.part('niche', BACK)
    o = keel(0.95, 0, 1.25, 0.65)
    shaped('PalaceDeep', o, 0.015, 0, 1.5), rim('MarbleWhite', o, 0.1, 0, 0.16, 0, 1.5), box('MarbleWhite', -0.6, 1.36, 0, 0.6, 1.5, 0.3)
    K.lathe('ZelligeFrieze', 0, 0.16, [(0.08, 1.5), (0.17, 1.68), (0.19, 1.85), (0.07, 2.1), (0.1, 2.22)], 6)
    # Behind a wall lamp: a tall blind keel, tiled.
    K.part('lampback', BACK)
    o = keel(1.0, 0, 1.5, 0.75)
    shaped('ZelligePanel', o, 0.03, 0, 1.36), rim('GoldTrim', o, 0.07, 0, 0.08, 0, 1.36)
    # A panel's middle where nothing hangs: a star of tiles in a gold ring.
    K.part('medallion', BACK), star('GoldTrim', 0, 2.55, 0.62, 0.03, 8, 0.78), star('ZelligePanel', 0, 2.55, 0.52, 0.05, 8, 0.78), star('MarbleWhite', 0, 2.55, 0.2, 0.065, 8, 0.6)
    K.part('arabesque', BACK)
    o = keel(1.9, 0, 1.3, 0.9)
    shaped('ZelligePanel', o, 0.02, 0, 1.6), rim('MarbleWhite', o, 0.1, 0, 0.1, 0, 1.6)
    star('GoldTrim', 0, 2.75, 0.5, 0.05, 8, 0.7), star('PalaceRed', 0, 2.75, 0.32, 0.065, 8, 0.7)
    # Curtains drawn back from a dark doorway of carved wood.
    K.part('drape', BACK)
    o = keel(1.5, 0, 1.9, 0.75)
    shaped('PlanksDark', o, 0.02), rim('GoldTrim', o, 0.09, 0, 0.12)
    for s in (-1, 1):
        for k in range(4):
            u, v = s * (0.98 - 0.13 * k), s * (0.85 - 0.13 * k)
            K.poly('ClothRed' if k % 2 else 'ClothPurple', [(u, 0.1, 0.12), (v, 0.1, 0.2), (v * 0.8 + s * 0.25, 1.35, 0.16), (u * 0.8 + s * 0.25, 1.35, 0.1)])
            K.poly('ClothRed' if k % 2 else 'ClothPurple', [(u * 0.8 + s * 0.25, 1.35, 0.1), (v * 0.8 + s * 0.25, 1.35, 0.16), (v * 0.55, 2.6, 0.2), (u * 0.75, 2.6, 0.12)])
    box('GoldTrim', -1.05, 2.58, 0, 1.05, 2.66, 0.24)


def guardroom():
    def sabre(u, y, turn, s=1.0, d=0.1):
        pts = [(0, 0), (0.22, 0.02), (0.5, 0.07), (0.78, 0.17), (1.02, 0.32)]
        w = [0.045, 0.06, 0.075, 0.085, 0.0]
        c, n = math.cos(turn), math.sin(turn)
        at = lambda a, b: (u + s * (a * c - b * n), y + s * (a * n + b * c), d)
        for k in range(4):
            (a0, b0), (a1, b1) = pts[k], pts[k + 1]
            K.poly('MetalSteel', [at(a0, b0 - w[k]), at(a1, b1 - w[k + 1]), at(a1, b1 + w[k + 1]), at(a0, b0 + w[k])])
        K.poly('GoldTrim', [at(-0.03, -0.13), at(0.02, -0.13), at(0.02, 0.13), at(-0.03, 0.13)]), K.poly('ClothRed', [at(-0.25, -0.04), at(-0.03, -0.035), at(-0.03, 0.035), at(-0.25, 0.04)])

    def shield(u, y, r, mat='MetalBrass'):
        for q0, q1, d0, d1, m in ((1.0, 0.82, 0.05, 0.1, 'MetalSteel'), (0.82, 0.3, 0.1, 0.17, mat), (0.3, 0.0, 0.2, 0.25, 'GoldTrim')):
            for k in range(12):
                a, b = TAU * k / 12, TAU * (k + 1) / 12
                p = lambda q, t, d: (u + r * q * math.cos(t), y + r * q * math.sin(t), d)
                K.poly(m, [p(q0, a, d0), p(q0, b, d0), p(q1, b, d1), p(q1, a, d1)] if q1 else [p(q0, a, d0), p(q0, b, d0), p(0, 0, d1)])
    K.part('swords', BACK)
    box('ClothRed', -0.95, 1.65, 0, 0.95, 3.15, 0.03), box('GoldTrim', -1.0, 3.1, 0, 1.0, 3.18, 0.06), box('GoldTrim', -0.95, 1.6, 0, 0.95, 1.68, 0.04)
    sabre(-0.62, 1.95, 0.5, 1.15), sabre(0.62, 1.95, math.pi - 0.5, 1.15), shield(0, 2.5, 0.4)
    K.part('shields', BACK)
    for u, y, m in ((-0.85, 2.2, 'ClothTeal'), (0, 2.6, 'MetalBrass'), (0.85, 2.2, 'ClothRed')):
        shield(u, y, 0.42, m)
    # Spears and sabres stood in a rack.
    K.part('rack', BACK)
    for y in (0.5, 1.5):
        box('PlanksCarved', -1.1, y, 0.06, 1.1, y + 0.12, 0.3)
    box('PlanksCarved', -1.1, 0, 0.02, 1.1, 0.12, 0.42)
    for s in (-1, 1):
        box('PlanksCarved', min(s * 1.02, s * 1.14), 0, 0, max(s * 1.02, s * 1.14), 1.75, 0.34)
    for k in range(6):
        u = -0.85 + 0.34 * k
        K.lathe('PlanksDark', u, 0.2, [(0.025, 0.12), (0.025, 2.5)], 4, caps=False), K.lathe('MetalSteel', u, 0.2, [(0.0, 2.46), (0.07, 2.62), (0, 2.95)], 4), K.lathe('ClothRed', u, 0.2, [(0.06, 2.3), (0.03, 2.48)], 5)
    # Two kettle drums on a stand.
    K.part('drums', BACK)
    for u, s in ((-0.45, 0.86), (0.42, 0.7)):
        K.lathe('MetalCopper', u, 0.06, [(0.1 * s, 0.25), (0.3 * s, 0.4), (0.42 * s, 0.85 * s + 0.1)], 9, caps=False), K.lathe('ClothSkin', u, 0.06, [(0.42 * s, 0.85 * s + 0.1), (0.38 * s, 0.85 * s + 0.15)], 9)
        for k in range(3):
            K.tube('PlanksDark', [(u + 0.3 * s * math.cos(k * 2.1 + 0.5), 0, 0.08 + 0.2 * abs(math.sin(k * 2.1 + 0.5))), (u, 0.5, 0.1)], 0.03, 3)


def lounge():
    # A low divan: a carpeted seat, a bolster and cushions against the wall.
    K.part('divan', BACK, FOOT)
    box('PlanksCarved', -1.35, 0, 0, 1.35, 0.14, 0.44), box('CarpetRed', -1.35, 0.14, 0, 1.35, 0.42, 0.43), box('GoldTrim', -1.36, 0.36, 0, 1.36, 0.43, 0.445)
    for k, m in enumerate(('ClothTeal', 'ClothSaffron', 'ClothPurple', 'ClothRed')):
        cushion(m, -0.98 + 0.65 * k, 0.66, 0.17)
    for s in (-1, 1):
        K.lathe('ClothSaffron', s * 1.2, 0.24, [(0, 0.44), (0.15, 0.48), (0.15, 0.7), (0, 0.74)], 6)
    # A brass tray on short legs, a pot, cups and fruit.
    K.part('teatable', BACK, FOOT)
    K.lathe('PlanksCarved', 0, 0.03, [(0.3, 0), (0.24, 0.2), (0.34, 0.5)], 8), K.lathe('MetalBrass', 0, 0.03, [(0.41, 0.5), (0.42, 0.55), (0.38, 0.56)], 10)
    K.lathe('MetalBrass', -0.1, 0.16, [(0.05, 0.56), (0.12, 0.64), (0.13, 0.76), (0.05, 0.88), (0.07, 0.94), (0, 1.02)], 7)
    for k, m in enumerate(('ClothSaffron', 'ClothRed', 'ClothSaffron')):
        K.rock(m, (0.16 + 0.07 * (k % 2), 0.62 + 0.03 * k, 0.12 + 0.06 * k), (0.06, 0.06, 0.06), k, 1, 0.05)
    for s in (-1, 1):
        cushion('ClothPurple' if s > 0 else 'ClothTeal', s * 0.75, 0.13, 0.2, 0.3, 0.13, 0.2)
    K.part('waterpipe', BACK, FOOT)
    K.lathe('ClothTeal', 0, 0.2, [(0.1, 0), (0.2, 0.08), (0.2, 0.22), (0.07, 0.42)], 8), K.lathe('MetalBrass', 0, 0.2, [(0.05, 0.4), (0.07, 0.5), (0.03, 0.6), (0.05, 0.8), (0.03, 0.95), (0.1, 1.02), (0.11, 1.12), (0, 1.14)], 7), K.lathe('GlowLamp', 0, 0.2, [(0.05, 1.12), (0, 1.17)], 5)
    K.tube('ClothRed', [(0.03, 0.55, 0.24), (0.3, 0.7, 0.32), (0.5, 0.35, 0.3), (0.62, 0.12, 0.28), (0.85, 0.3, 0.26)], 0.022, 4)
    cushion('ClothRed', -0.55, 0.14, 0.2, 0.32, 0.14, 0.2), cushion('ClothSaffron', 0.85, 0.14, 0.2, 0.32, 0.14, 0.2)
    # A carpet hung on the wall; and instruments.
    for name, mat, edge in (('hanging_red', 'CarpetRed', 'ClothSaffron'), ('hanging_blue', 'CarpetBlue', 'ClothTeal')):
        K.part(name, BACK)
        box(edge, -0.85, 1.35, 0, 0.85, 3.4, 0.03), box(mat, -0.72, 1.48, 0, 0.72, 3.27, 0.045), box('GoldTrim', -0.95, 3.38, 0, 0.95, 3.46, 0.08)
        for k in range(8):
            strip(edge, (-0.76 + 0.217 * k, 1.36), (-0.76 + 0.217 * k, 1.2), 0.05, 0.02)
    K.part('lutes', BACK)
    for u, turn, s in ((-0.45, 0.25, 1.0), (0.45, -0.2, 0.85)):
        c, n = math.cos(turn), math.sin(turn)
        at = lambda a, b, d: (u + s * (a * c - b * n), 2.0 + s * (a * n + b * c), d)
        body = [(0.27 * math.sin(TAU * k / 10) * (1 if math.cos(TAU * k / 10) < 0.2 else 0.72), -0.3 * -math.cos(TAU * k / 10) * -1) for k in range(10)]
        for k in range(10):
            p, q = body[k], body[(k + 1) % 10]
            K.poly('PlanksCarved', [at(*p, 0), at(*q, 0), at(*q, 0.14), at(*p, 0.14)]), K.poly('ClothSkin', [at(0, 0, 0.16), at(*p, 0.14), at(*q, 0.14)])
        K.poly('ClothInk', [at(-0.07, -0.02, 0.17), at(0.07, -0.02, 0.17), at(0.07, 0.12, 0.17), at(-0.07, 0.12, 0.17)])
        K.poly('PlanksDark', [at(-0.035, 0.2, 0.17), at(0.035, 0.2, 0.17), at(0.03, 0.9, 0.15), at(-0.03, 0.9, 0.15)]), K.poly('PlanksDark', [at(-0.07, 0.9, 0.15), at(0.07, 0.9, 0.15), at(0.05, 1.06, 0.1), at(-0.05, 1.06, 0.1)])


def library():
    # Shelves of scrolls and books; a sky chart; an astrolabe; a star globe on its stand; a writing desk.
    K.part('scrolls', BACK, FOOT)
    box('PlanksDark', -1.2, 0, 0, 1.2, 3.0, 0.06)
    for u in (-1.25, 0, 1.25):
        box('PlanksCarved', u - 0.06, 0, 0, u + 0.06, 3.05, 0.4)
    for k in range(6):
        y0, y1 = 0.1 + 0.55 * k, 0.16 + 0.55 * k
        K.poly('PlanksCarved', [(-1.25, y0, 0.39), (1.25, y0, 0.39), (1.25, y1, 0.39), (-1.25, y1, 0.39)])
        for y in (y0, y1):
            K.poly('PlanksCarved', [(-1.25, y, 0), (1.25, y, 0), (1.25, y, 0.39), (-1.25, y, 0.39)])
    K.hexa('GoldTrim', [(-1.35, 3.05, 0), (1.35, 3.05, 0), (1.35, 3.05, 0.44), (-1.35, 3.05, 0.44), (-1.2, 3.18, 0), (1.2, 3.18, 0), (1.2, 3.18, 0.36), (-1.2, 3.18, 0.36)])
    for row in range(5):
        for side in (0, 1):
            u0, y = (-1.17 if side == 0 else 0.08), 0.16 + 0.55 * row
            if (row + side) % 2:
                for j in range(5):
                    for i in range(1 + (j < 4 and j % 2 == 0)):
                        u, v = u0 + 0.12 + 0.2 * j + 0.1 * i, y + 0.09 + 0.15 * i
                        ring = [(u + 0.085 * math.cos(0.94 + TAU * n / 5), v + 0.085 * math.sin(0.94 + TAU * n / 5)) for n in range(5)]
                        K.poly('ClothScroll', [(*p, 0.34) for p in ring])
                        for n in (4, 0, 1):
                            p, q = ring[n], ring[(n + 1) % 5]
                            K.poly('ClothScroll', [(*p, 0.34), (*q, 0.34), (*q, 0.12), (*p, 0.12)])
            else:
                x = u0
                k = 0
                while x < u0 + 0.98:
                    w, h = 0.1 + 0.05 * ((k * 7 + row) % 3), 0.33 + 0.05 * ((k * 5 + row) % 3)
                    m, e = ('ClothRed', 'ClothTeal', 'ClothSaffron', 'ClothBlue', 'ClothPurple')[(k * 3 + row) % 5], x + w - 0.012
                    # Its back and its top: no one sees the rest, but at a shelf's ends.
                    K.poly(m, [(x, y, 0.32), (e, y, 0.32), (e, y + h, 0.32), (x, y + h, 0.32)]), K.poly(m, [(x, y + h, 0.32), (e, y + h, 0.32), (e, y + h, 0.06), (x, y + h, 0.06)])
                    for a in ((x,) if k == 0 else ()) + ((e,) if x + w >= u0 + 0.98 else ()):
                        K.poly(m, [(a, y, 0.32), (a, y + h, 0.32), (a, y + h, 0.06), (a, y, 0.06)])
                    x += w
                    k += 1
    K.part('starmap', BACK)
    box('GoldTrim', -1.15, 1.4, 0, 1.15, 3.4, 0.04), box('ClothSky', -1.06, 1.49, 0, 1.06, 3.31, 0.055)
    for q in (0.8, 0.55, 0.28):
        pts = [(q * math.cos(TAU * k / 16), 2.4 + q * math.sin(TAU * k / 16)) for k in range(17)]
        for p, r in zip(pts, pts[1:]):
            strip('GoldTrim', p, r, 0.025, 0.065)
    for k in range(4):
        a = TAU * k / 8 + 0.2
        strip('GoldTrim', (-0.8 * math.cos(a), 2.4 - 0.8 * math.sin(a)), (0.8 * math.cos(a), 2.4 + 0.8 * math.sin(a)), 0.018, 0.062)
    for k in range(16):
        a, q = k * 2.4, 0.15 + 0.75 * ((k * 7) % 10) / 10
        star('GlowStar', q * math.cos(a), 2.4 + q * 0.95 * math.sin(a), 0.05 + 0.03 * (k % 2), 0.075, 4, 0.35)
    K.part('astrolabe', BACK)
    for q0, q1, m, d in ((0.62, 0.5, 'MetalBrass', 0.1), (0.5, 0.0, 'ClothSky', 0.05), (0.34, 0.28, 'GoldTrim', 0.1)):
        for k in range(14):
            a, b = TAU * k / 14, TAU * (k + 1) / 14
            p = lambda q, t: (q * math.cos(t), 2.5 + q * math.sin(t), d)
            K.poly(m, [p(q0, a), p(q0, b), p(q1, b), p(q1, a)] if q1 else [p(q0, a), p(q0, b), p(0, 0)])
    strip('GoldTrim', (-0.45, 2.2), (0.45, 2.8), 0.07, 0.13), strip('GoldTrim', (-0.1, 2.0), (0.12, 3.0), 0.04, 0.12), star('GoldTrim', 0, 2.5, 0.14, 0.14), K.lathe('MetalBrass', 0, 0.06, [(0.05, 3.1), (0.1, 3.2), (0.05, 3.3)], 6)
    K.part('globe', BACK, FOOT)
    for k in range(3):
        a = TAU * k / 3 + 0.5
        K.tube('PlanksCarved', [(0.32 * math.cos(a), 0, 0.2 + 0.14 * math.sin(a)), (0.1 * math.cos(a), 0.55, 0.2), (0.3 * math.cos(a), 0.95, 0.2 + 0.1 * math.sin(a))], 0.04, 3)
    K.lathe('ClothSky', 0, 0.1, [(0, 0.85), (0.24, 0.95), (0.33, 1.2), (0.24, 1.45), (0, 1.55)], 9), K.lathe('MetalBrass', 0, 0.1, [(0.34, 1.16), (0.38, 1.2), (0.34, 1.24)], 12, caps=False)
    ring = [(0.36 * math.cos(TAU * k / 9 + 0.4), 1.2 + 0.36 * math.sin(TAU * k / 9 + 0.4), 0.12) for k in range(10)]
    K.tube('MetalBrass', ring, 0.025, 3)
    for k in range(7):
        a = 0.35 + k * 0.4
        star('GlowStar', 0.3 * math.cos(a) * 0.8, 1.2 + 0.24 * math.sin(k * 1.9), 0.035, 0.1 + 0.33 * math.sin(a) + 0.01, 4, 0.35)
    K.part('desk', BACK, FOOT)
    box('PlanksCarved', -0.7, 0.62, 0, 0.7, 0.7, 0.44), box('PlanksDark', -0.62, 0, 0.04, -0.5, 0.62, 0.38), box('PlanksDark', 0.5, 0, 0.04, 0.62, 0.62, 0.38)
    K.poly('ClothScroll', [(-0.4, 0.71, 0.1), (0.15, 0.71, 0.1), (0.15, 0.71, 0.4), (-0.4, 0.71, 0.4)]), K.lathe('ClothInk', 0.32, 0.25, [(0.05, 0.7), (0.06, 0.78), (0.03, 0.82)], 6)
    for k in range(4):
        box(('ClothTeal', 'ClothRed', 'ClothSaffron', 'ClothPurple')[k], 0.4 - 0.02 * k, 0.7 + 0.07 * k, 0.05, 0.68 - 0.02 * k, 0.765 + 0.07 * k, 0.3)


def stores():
    def jar(u, d, r, h, mat):
        K.lathe(mat, u, d, [(r * 0.45, 0), (r * 0.9, h * 0.3), (r, h * 0.55), (r * 0.8, h * 0.8), (r * 0.42, h * 0.9), (r * 0.52, h)], 8)
    K.part('jars', BACK, FOOT)
    jar(-0.75, 0.08, 0.34, 1.45, 'ClothJar'), jar(0.0, 0.1, 0.33, 1.6, 'ClothJarDark'), jar(0.74, 0.08, 0.34, 1.35, 'ClothJar')
    for u, h in ((-0.75, 1.45), (0, 1.6), (0.74, 1.35)):
        K.lathe('ClothSack', u, 0.08, [(0.2, h - 0.04), (0.18, h + 0.05), (0, h + 0.09)], 7)
    K.part('sacks', BACK, FOOT)
    for k, (u, y, m) in enumerate(((-0.7, 0.3, 'ClothSpice'), (0.0, 0.3, 'ClothSaffron'), (0.7, 0.3, 'ClothRed'))):
        K.lathe('ClothSack', u, 0.12, [(0.24, 0), (0.32, 0.2), (0.3, 0.48), (0.25, 0.56), (0.31, 0.64), (0.25, 0.62)], 8, caps=False), K.lathe(m, u, 0.12, [(0.25, 0.58), (0.12, 0.72), (0, 0.77)], 8)
    # Copper pots on a rail, over a bench.
    K.part('pots', BACK)
    box('PlanksDark', -1.2, 3.0, 0, 1.2, 3.1, 0.12), box('PlanksCarved', -1.2, 0.7, 0, 1.2, 0.8, 0.42)
    for s in (-1, 1):
        box('PlanksDark', s * 1.05 - 0.06, 0, 0.05, s * 1.05 + 0.06, 0.7, 0.36)
    for k, (u, r) in enumerate(((-0.95, 0.24), (-0.4, 0.3), (0.2, 0.2), (0.75, 0.29))):
        for a in range(10):
            p = lambda q, t, d: (u + q * math.cos(t), 2.6 - r * 0.5 + q * math.sin(t), d)
            t0, t1 = TAU * a / 10, TAU * (a + 1) / 10
            K.poly('MetalCopper' if k % 2 else 'MetalBrass', [p(r, t0, 0.06), p(r, t1, 0.06), p(r * 0.8, t1, 0.16), p(r * 0.8, t0, 0.16)]), K.poly('MetalCopper' if k % 2 else 'MetalBrass', [p(r * 0.8, t0, 0.16), p(r * 0.8, t1, 0.16), p(0, 0, 0.17)])
        strip('MetalIron', (u, 2.6 + r * 0.4), (u, 3.0), 0.05, 0.08)
    for u, r, m in ((-0.7, 0.2, 'MetalCopper'), (-0.1, 0.16, 'ClothJar'), (0.35, 0.21, 'MetalBrass'), (0.85, 0.16, 'ClothTeal')):
        K.lathe(m, u, 0.2, [(r * 0.7, 0.8), (r, 0.95), (r * 0.8, 1.15), (r * 0.9, 1.2)], 8)
    # Rolled carpets, stacked.
    K.part('rugs', BACK, FOOT)
    for k, (d, y, m) in enumerate(((0.12, 0.15, 'CarpetRed'), (0.31, 0.13, 'CarpetBlue'), (0.2, 0.4, 'CarpetRed'), (0.13, 0.63, 'CarpetBlue'))):
        K.lathe(m, 0, 0, [(0.14, -1.15 + 0.05 * k), (0.14, 1.1 - 0.06 * k)], 7, fr=lambda a, b, c, d=d, y=y: (b, y + a, max(0.0, d + c)))
        K.lathe('ClothSaffron', 0, 0, [(0.145, 0.95 - 0.06 * k), (0.145, 1.1 - 0.06 * k)], 7, fr=lambda a, b, c, d=d, y=y: (b, y + a, max(0.0, d + c)))
    K.part('spices', BACK, FOOT)
    box('PlanksCarved', -1.1, 0, 0, 1.1, 0.5, 0.42), box('PlanksCarved', -1.1, 0.5, 0, 1.1, 1.0, 0.24)
    for k in range(8):
        u, y, d = -0.82 + 0.55 * (k % 4), 0.5 + 0.5 * (k // 4), 0.33 if k < 4 else 0.13
        K.lathe('ClothJarDark', u, d, [(0.1, y), (0.15, y + 0.12)], 7, squash=(1.3, 0.7)), K.lathe(('ClothSpice', 'ClothSaffron', 'ClothRed', 'ClothTeal', 'ClothSaffron', 'ClothScroll', 'ClothSpice', 'ClothPurple')[k], u, d, [(0.14, y + 0.11), (0, y + 0.26)], 7, squash=(1.3, 0.7))


def places():
    """What only some Halls have: the Entrance's, the Treasure's, the prison's, the Boss's, the empty ones'."""
    K.part('vase', BACK, FOOT)
    K.lathe('ZelligeFrieze', 0, 0.12, [(0.14, 0), (0.18, 0.06), (0.12, 0.16), (0.32, 0.6), (0.32, 0.9), (0.12, 1.3), (0.12, 1.45), (0.2, 1.6)], 10), K.lathe('GoldTrim', 0, 0.12, [(0.325, 0.72), (0.34, 0.76), (0.325, 0.8)], 10, caps=False)
    for k in range(5):
        a = 0.4 + 0.58 * k
        K.tube('LeafPalm', [(0, 1.5, 0.12), (0.22 * math.cos(a), 2.1, 0.14 + 0.08 * math.sin(a)), (0.55 * math.cos(a), 2.4 + 0.12 * (k % 2), 0.18 + 0.12 * math.sin(a))], [0.03, 0.06, 0], 3)
    K.part('bench', BACK, FOOT)
    box('PlanksCarved', -1.0, 0.42, 0, 1.0, 0.5, 0.42), box('CarpetBlue', -0.9, 0.5, 0, 0.9, 0.54, 0.4)
    for s in (-1, 1):
        box('PlanksCarved', s * 0.92 - 0.06, 0, 0.02, s * 0.92 + 0.06, 0.95, 0.38)
    for k in range(9):
        strip('PlanksCarved', (-0.86 + 0.215 * k, 0.54), (-0.86 + 0.215 * k, 1.1), 0.05, 0.03)
    box('GoldTrim', -1.0, 1.1, 0, 1.0, 1.18, 0.07), cushion('ClothRed', -0.6, 0.72, 0.16), cushion('ClothSaffron', 0.62, 0.7, 0.16)
    # A great standing lamp.
    K.part('greatlamp', BACK, FOOT)
    K.lathe('MarbleWhite', 0, 0.16, [(0.27, 0), (0.27, 0.14), (0.16, 0.24)], 8), K.lathe('MetalBrass', 0, 0.16, [(0.08, 0.2), (0.05, 0.5), (0.09, 0.8), (0.05, 1.1), (0.05, 1.5), (0.2, 1.62)], 7), lamp(0, 1.5, 0.16, 0.66)
    # A chest thrown open on its coins.
    K.part('chest', BACK, FOOT)
    box('PlanksDark', -0.6, 0, 0.02, 0.6, 0.45, 0.42)
    for u in (-0.6, -0.04, 0.52):
        box('GoldTrim', u, 0, 0, u + 0.08, 0.46, 0.44)
    K.hexa('PlanksDark', [(-0.6, 0.45, 0), (0.6, 0.45, 0), (0.6, 0.45, 0.06), (-0.6, 0.45, 0.06), (-0.6, 0.92, 0), (0.6, 0.92, 0), (0.6, 0.86, 0.16), (-0.6, 0.86, 0.16)])
    K.rock('GoldTrim', (0, 0.46, 0.22), (0.56, 0.2, 0.2), 3, 0, 0.12)
    for k in range(5):
        K.lathe('GoldTrim', -0.8 + 0.4 * k, 0.24 + 0.1 * math.sin(k * 2.3), [(0.09, 0), (0.09, 0.03 + 0.03 * (k % 3))], 5)
    for k, m in enumerate(('GlowSmoke', 'ClothTeal')):
        K.rock(m, (-0.2 + 0.42 * k, 0.62, 0.28), (0.06, 0.06, 0.06), k, 0, 0)
    # Shelves of plate.
    K.part('plate', BACK)
    o = keel(2.0, 0, 1.4, 0.85)
    shaped('ClothPurple', o, 0.02, 0, 1.2), rim('GoldTrim', o, 0.12, 0, 0.22, 0, 1.2)
    for y in (1.2, 1.8, 2.35):
        box('MarbleLip', -1.02 if y < 2.3 else -0.86, y - 0.06, 0, 1.02 if y < 2.3 else 0.86, y, 0.32)
        for k in range(3 if y < 2.3 else 2):
            u = (-0.66 + 0.66 * k) if y < 2.3 else (-0.35 + 0.7 * k)
            K.lathe('MetalBrass' if (k + int(y * 2)) % 2 else 'MetalSteel', u, 0.17, [(0.05, y), (0.13, y + 0.22), (0.12, y + 0.32), (0, y + 0.42)] if k % 2 else [(0.08, y), (0.15, y + 0.16), (0.05, y + 0.38), (0.08, y + 0.46)], 5, caps=False)
    K.part('coins', BACK, FOOT)
    K.rock('GoldTrim', (0, 0.02, 0.12), (0.7, 0.36, 0.3), 9, 1, 0.16)
    for p in K.faces['coins', 'GoldTrim']:
        p[:] = [(u, max(0.0, y), max(0.0, d)) for u, y, d in p]
    K.lathe('MetalSteel', -0.35, 0.22, [(0.05, 0.25), (0.03, 0.4), (0.12, 0.55), (0.12, 0.68)], 7), K.rock('ClothTeal', (0.25, 0.32, 0.26), (0.07, 0.07, 0.07), 1, 1, 0), K.rock('GlowSmoke', (0.02, 0.42, 0.22), (0.06, 0.06, 0.06), 1, 1, 0)
    # The prison's: a screen of carved wood, floor to head, a bunk, a jug and bowl, a lamp too small.
    K.part('bars', BACK, FOOT)
    box('ClothInk', -1.15, 0.1, 0, 1.15, 3.0, 0.02)
    for u in (-1.2, 0, 1.2):
        box('PlanksCarved', u - 0.08, 0, 0, u + 0.08, 3.15, 0.2)
    for y in (0, 1.45, 3.0):
        box('PlanksCarved', -1.2, y, 0, 1.2, y + 0.14, 0.2)
    for i in range(6):
        for j in range(7):
            u, y = -1.0 + 0.4 * i, 0.38 + 0.4 * j
            strip('PlanksCarved', (u - 0.2, y - 0.2), (u + 0.2, y + 0.2), 0.06, 0.12), strip('PlanksCarved', (u - 0.2, y + 0.2), (u + 0.2, y - 0.2), 0.06, 0.13)
    K.part('bunk', BACK, FOOT)
    box('PlanksDark', -0.95, 0.3, 0, 0.95, 0.38, 0.44), box('ClothSack', -0.9, 0.38, 0, 0.9, 0.46, 0.43), cushion('ClothSheet', -0.7, 0.52, 0.22, 0.2, 0.1, 0.18)
    for s in (-1, 1):
        box('PlanksDark', s * 0.8 - 0.05, 0, 0.32, s * 0.8 + 0.05, 0.3, 0.42)
    K.part('jug', BACK, FOOT)
    K.lathe('ClothJar', -0.2, 0.2, [(0.1, 0), (0.17, 0.2), (0.06, 0.42), (0.09, 0.48)], 7), K.lathe('ClothJarDark', 0.25, 0.2, [(0.08, 0), (0.16, 0.12)], 7)
    # The Boss's: a long ruby cloth with a gold sun; a black vase; a gilt screen with fire behind it.
    K.part('banner', BACK)
    K.poly('ClothRed', [(-0.6, 3.6, 0.07), (0.6, 3.6, 0.07), (0.6, 1.6, 0.05), (0, 1.15, 0.06), (-0.6, 1.6, 0.05)]), box('GoldTrim', -0.72, 3.56, 0, 0.72, 3.66, 0.14)
    for a, b in (((-0.6, 1.6), (0, 1.15)), ((0, 1.15), (0.6, 1.6)), ((-0.56, 3.55), (-0.56, 1.62)), ((0.56, 3.55), (0.56, 1.62))):
        strip('GoldTrim', a, b, 0.07, 0.08)
    star('GoldTrim', 0, 2.6, 0.42, 0.085, 12, 0.55), star('ClothInk', 0, 2.6, 0.17, 0.095, 8, 0.8)
    K.part('sunscreen', BACK)
    o = keel(1.9, 0, 1.6, 1.0)
    shaped('GlowWindow', o, 0.02, 0, 0.9), rim('GoldTrim', o, 0.14, 0, 0.2, 0, 0.9)
    for k in range(16):
        a = TAU * k / 16
        strip('MetalBrass', (0.2 * math.cos(a), 2.3 + 0.2 * math.sin(a)), (0.93 * math.cos(a), 2.3 + min(1.05, 1.3) * math.sin(a)), 0.07, 0.1)
    star('GoldTrim', 0, 2.3, 0.3, 0.13, 8, 0.7)
    # The empty ones': furniture under sheets, a wall fountain run dry, a cold lamp on the floor.
    for name, parts in (('sheeted_a', ((-0.7, 0.55, 0.9), (0.05, 0.8, 1.35), (0.75, 0.5, 0.8))), ('sheeted_b', ((-0.45, 0.8, 1.05), (0.5, 0.55, 1.7)))):
        K.part(name, BACK, FOOT)
        for k, (u, w, h) in enumerate(parts):
            for a, b in ((0, 1), (1, 2), (2, 3)):
                q = [(-w / 2, 0.0), (-w / 6, 0.4), (w / 5, 0.36), (w / 2, 0.0)]
                t = [(p * 0.72, d * 0.6) for p, d in q]
                (p0, d0), (p1, d1), (s0, e0), (s1, e1) = q[a], q[b], t[a], t[b]
                K.poly('ClothSheet', [(u + p0, 0, d0), (u + p1, 0, d1), (u + s1, h, e1), (u + s0, h, e0)])
            K.poly('ClothSheet', [(u + p * 0.72, h, d * 0.6) for p, d in ((-w / 2, 0.0), (-w / 6, 0.4), (w / 5, 0.36), (w / 2, 0.0))])
    K.part('fountain', BACK, FOOT)
    o = keel(1.5, 0, 1.7, 0.7)
    shaped('ZelligePanel', o, 0.02, 0, 0.5), rim('MarbleWhite', o, 0.12, 0, 0.14, 0, 0.5)
    K.lathe('MarbleWhite', 0, 0, [(0.6, 0), (0.6, 0.12), (0.5, 0.2), (0.62, 0.62), (0.56, 0.62), (0.44, 0.34)], 12, squash=(1.2, 0.7), caps=False), star('GoldTrim', 0, 1.7, 0.2, 0.06), K.tube('MetalBrass', [(0, 1.45, 0.03), (0, 1.45, 0.22), (0, 1.36, 0.28)], 0.04, 5)
    for p in list(K.faces['fountain', 'MarbleWhite']):
        p[:] = [(u, y, max(0.0, d)) for u, y, d in p]
    # The Stairs': a tall panel of night sky.
    K.part('nightpanel', BACK)
    o = keel(1.7, 0, 1.7, 0.95)
    shaped('ClothSky', o, 0.02, 0, 1.3), rim('MarbleWhite', o, 0.11, 0, 0.12, 0, 1.3), rim('GoldTrim', keel(1.92, 0, 1.7, 1.07), 0.05, 0, 0.09, 0, 1.3)
    for k in range(13):
        a, q = k * 2.4, 0.1 + 0.6 * ((k * 7) % 10) / 10
        star('GlowStar', q * math.cos(a), 2.6 + 1.2 * q * math.sin(a), 0.05 + 0.04 * (k % 3 == 0), 0.035, 4, 0.35)


# ------------------------------------------------------------------------------------------------------------- ceilings, floors, hung

def ceilings():
    """y 0 the ceiling."""
    # Painted timber: a beam (a length, along x), a gilded crosspiece, and a painted lozenge between.
    K.part('beam', *ENDS, (1, 0.0))
    profile(['PlanksBeam', 'GoldTrim', 'PlanksBeam', 'GoldTrim', 'PlanksBeam'], [(0, -0.15), (-0.26, -0.15), (-0.3, -0.07), (-0.3, 0.07), (-0.26, 0.15), (0, 0.15)])
    K.part('lozenge')
    K.poly('ZelligePanel', [(-0.8, -0.03, 0), (0, -0.03, -0.62), (0.8, -0.03, 0), (0, -0.03, 0.62)]), star('GoldTrim', 0, 0, 0.26, -0.045, 5, 0.6, flat=True)
    # A dome of stars, 1 m from its middle to its rim (stretched) and 1 m deep: a drum, two steps, and the night.
    K.part('dome', (1, 0.0))
    q, n = math.pi / 16, 16
    K.lathe('ZelligeFrieze', 0, 0, [(1.0, -1.0), (1.0, -0.62)], n, q, caps=False), K.lathe('ZelligeDome', 0, 0, [(0.93, -0.96), (0.9, -0.6)], n, q, caps=False)
    K.lathe('GoldTrim', 0, 0, [(0.93, -0.96), (0.96, -1.06), (1.02, -1.0), (1.02, -0.9)], n, q, caps=False), K.lathe('GoldTrim', 0, 0, [(1.0, -0.66), (1.03, -0.6), (1.0, -0.5), (1.0, 0)], n, q, caps=False)
    K.lathe('GoldTrim', 0, 0, [(0.9, -0.62), (0.86, -0.66), (0.82, -0.6)], n, q, caps=False), K.lathe('ClothSky', 0, 0, [(0.82, -0.6), (0.7, -0.3), (0.42, -0.1), (0, -0.04)], n, q, caps=False)
    g = K.rng
    for k in range(75):
        a, r = g.random() * TAU, 0.8 * math.sqrt(g.random())
        y = (lerp(-0.05, -0.12, r / 0.42) if r < 0.42 else lerp(-0.12, -0.32, (r - 0.42) / 0.28) if r < 0.7 else lerp(-0.32, -0.62, (r - 0.7) / 0.12)) - 0.03
        s = 0.009 + 0.012 * g.random() ** 2
        x, z, t = r * math.cos(a), r * math.sin(a), g.random()
        for j in range(2):
            c, d = math.cos(t + j * math.pi / 2), math.sin(t + j * math.pi / 2)
            K.poly('GlowStar', [(x + c * s * 1.6, y, z + d * s * 1.6), (x - d * s * 0.35, y, z + c * s * 0.35), (x - c * s * 1.6, y, z - d * s * 1.6), (x + d * s * 0.35, y, z - c * s * 0.35)])
    # Stars painted on a dark ceiling, 4 m square.
    K.part('stars')
    for k in range(14):
        x, z, t, s = g.uniform(-1.9, 1.9), g.uniform(-1.9, 1.9), g.random(), 0.04 + 0.05 * g.random() ** 2
        for j in range(2):
            c, d = math.cos(t + j * math.pi / 2), math.sin(t + j * math.pi / 2)
            K.poly('GlowStar', [(x + c * s * 1.6, -0.03, z + d * s * 1.6), (x - d * s * 0.35, -0.03, z + c * s * 0.35), (x - c * s * 1.6, -0.03, z - d * s * 1.6), (x + d * s * 0.35, -0.03, z - c * s * 0.35)])
    # The honeycomb's rosette over a Hall's middle, 1 m from its middle to its rim (stretched): rings of cells hung in towards a star.
    K.part('rosette')
    K.lathe('GoldTrim', 0, 0, [(1.0, 0), (1.03, -0.12), (0.97, -0.16)], 16, math.pi / 16, caps=False)
    for t in range(4):
        r1, r0, y1, y0, m = 1.0 - 0.21 * t, 0.79 - 0.21 * t, -0.02 - 0.17 * t, -0.3 - 0.17 * t, 16 if t < 2 else 8
        for k in range(m):
            a = TAU * (k + 0.5 * (t % 2)) / m
            w = math.pi / m
            c = lambda r, b, y: (r * math.cos(b), y, r * math.sin(b))
            mat = 'PalaceCell' if (k + t) % 2 else 'PalaceStucco'
            tip, p, q2, top = c(r0 + 0.02, a, y0), c(r1, a - w, y1), c(r1, a + w, y1), c(r1 - 0.06, a, y1 - 0.02)
            K.poly(mat, [tip, p, top]), K.poly(mat, [tip, top, q2]), K.poly('PalaceDeep', [tip, c(r0, a - w, y1 - 0.17), p]), K.poly('PalaceDeep', [tip, q2, c(r0, a + w, y1 - 0.17)])
    star('GoldTrim', 0, 0, 0.3, -0.7, 8, 0.6, flat=True), star('ZelligePanel', 0, 0, 0.2, -0.72, 8, 0.7, flat=True)


def hung():
    # y 0 the lowest point; its chain is hung over it.
    K.part('chain', (1, 0.0), (1, 1.0)), K.tube('MetalBrass', [(0, 0, 0), (0, 1, 0)], 0.022, 3)
    K.part('lantern'), lamp(0, 0, 0, 1.15, n=6)
    K.part('lantern_small'), lamp(0, 0, 0, 0.6)
    # A ring of little lamps.
    K.part('ring')
    K.tube('MetalBrass', [(1.0 * math.cos(TAU * k / 12), 0.55, math.sin(TAU * k / 12)) for k in range(13)], 0.05, 3)
    for k in range(6):
        a = TAU * k / 6
        x, z = math.cos(a), math.sin(a)
        K.tube('MetalBrass', [(x, 0.55, z), (0.1 * x, 1.5, 0.1 * z)], 0.018, 3)
        K.lathe('GlowLamp', x, z, [(0.05, 0.2), (0.13, 0.34), (0.1, 0.5)], 5, caps=False), K.lathe('MetalBrass', x, z, [(0, 0.08), (0.06, 0.2)], 4, caps=False)
    lamp(0, 0, 0, 0.7)
    # A carpet in the air, its corners stirring; y 0 its middle.
    K.part('flyingcarpet')
    w = lambda i, j: 0.12 * math.sin(i * 0.9 + j * 0.5) + 0.05 * math.sin(j * 1.7)
    for i in range(8):
        for j in range(4):
            q = [(-1.5 + 0.375 * a, w(a, b), -0.85 + 0.425 * b) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
            K.poly('ClothSaffron' if i in (0, 7) or j in (0, 3) else 'CarpetRed', q)
    for i in range(9):
        for b, s in ((0, -1), (4, 1)):
            strip3('GoldTrim', (-1.5 + 0.375 * i, w(i, b), -0.85 + 0.425 * b), (-1.5 + 0.375 * i, w(i, b) - 0.14, -0.85 + 0.425 * b + 0.12 * s), 0.04)
    # A djinn's smoke, rising from nothing: y 0 its foot, 1 m wide, 1 m high (stretched).
    K.part('smoke')
    n, prev = 7, None
    for k in range(11):
        t = k / 10
        r = 0.02 + 0.42 * math.sin(math.pi * min(1, t * 1.05)) ** 1.4 * (0.5 + 0.8 * t) + 0.03
        cx, cz = 0.22 * math.sin(t * 7), 0.18 * math.cos(t * 6 + 1) * t
        ring = [(cx + r * (1 + 0.2 * math.sin(3 * a + k)) * math.cos(a), t, cz + r * (1 + 0.2 * math.sin(3 * a + k)) * math.sin(a)) for a in (TAU * j / n + t * 2.4 for j in range(n))]
        if prev:
            for j in range(n):
                K.poly('GlowSmoke', [prev[j], prev[(j + 1) % n], ring[(j + 1) % n], ring[j]])
        prev = ring


def strip3(mat, p, q, w):
    K.poly(mat, [(p[0] - w / 2, p[1], p[2]), (p[0] + w / 2, p[1], p[2]), (q[0] + w / 2, q[1], q[2]), (q[0] - w / 2, q[1], q[2])])


def floors():
    """What lies flat on a floor: y 0 the floor, no more than 5 cm high."""
    def flat(mat, x0, z0, x1, z1, y):
        K.poly(mat, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)])
    for name, mat, a, b in (('carpet_red', 'CarpetRed', 'ClothSaffron', 'ClothPurple'), ('carpet_blue', 'CarpetBlue', 'ClothTeal', 'ClothSaffron')):
        K.part(name)
        flat(a, -1.0, -1.6, 1.0, 1.6, 0.012), flat(b, -0.9, -1.5, 0.9, 1.5, 0.02), flat(mat, -0.76, -1.36, 0.76, 1.36, 0.028)
        for k in range(9):
            for s in (-1, 1):
                flat(a, -0.96 + 0.235 * k, s * 1.6, -0.9 + 0.235 * k, s * 1.74, 0.01)
    # A great star of tiles let into the floor.
    K.part('floorstar')
    star('GoldTrim', 0, 0, 1.75, 0.012, 8, 0.77, flat=True), star('ZelligePanel', 0, 0, 1.62, 0.02, 8, 0.77, flat=True), star('MarbleLip', 0, 0, 0.98, 0.028, 8, 0.77, flat=True), star('ZelligeFrieze', 0, 0, 0.8, 0.036, 8, 0.77, flat=True), star('GoldTrim', 0, 0, 0.3, 0.044, 8, 0.6, flat=True)
    # A border round the way down, 1 m from its middle to its inner edge (stretched).
    K.part('mosaic')
    for r0, r1, m, y in ((1.02, 1.09, 'GoldTrim', 0.015), (1.09, 1.42, 'ZelligeFrieze', 0.02), (1.42, 1.49, 'GoldTrim', 0.015)):
        for s in range(4):
            c, d = [(1, 0), (0, 1), (-1, 0), (0, -1)][s]
            p = lambda a, b: (a * c - b * d, y, a * d + b * c)
            K.poly(m, [p(r0, -r0), p(r1, -r1), p(r1, r1), p(r0, r0)])
    # Still water flush in the marble: a star basin, petals on it; and a thin channel (a length, along x).
    K.part('basin')
    for t in (0, math.pi / 4):
        for r, m, y in ((1.7, 'MarbleLip', 0.02), (1.5, 'GoldTrim', 0.028), (1.42, 'WaterBasin', 0.036)):
            K.poly(m, [(r * math.cos(t + TAU * k / 4), y + t * 0.004, r * math.sin(t + TAU * k / 4)) for k in range(4)])
    for k in range(12):
        a, r = k * 2.4, 0.2 + 0.09 * k
        flat('ClothRed' if k % 3 else 'ClothScroll', r * math.cos(a) - 0.05, r * math.sin(a) - 0.03, r * math.cos(a) + 0.05, r * math.sin(a) + 0.04, 0.045)
    K.part('channel', *ENDS)
    flat('MarbleLip', 0, -0.42, 1, 0.42, 0.012), flat('GoldTrim', 0, -0.27, 1, 0.27, 0.018), flat('WaterBasin', 0, -0.22, 1, 0.22, 0.024)
    # Moonlight through a lattice, lying on the floor before it (z out from the wall).
    K.part('moonlight')
    o = keel(1.1, 0, 1.5, 1.0)
    skew = lambda u, v: (u + 0.35 * v, 0.014, 0.75 + 1.05 * v)
    for i in range(-4, 5):
        for j in range(9):
            u, v = 0.24 * i + (0.12 if j % 2 else 0), 0.12 + 0.28 * j
            top = next((lerp(p[1], q[1], (u - p[0]) / (q[0] - p[0])) for p, q in zip(o[1:-1], o[2:-1]) if p[0] <= u <= q[0] and q[0] > p[0]), 0)
            if v < top - 0.05:
                K.poly('GlowMoonlight', [skew(u - 0.1, v), skew(u, v - 0.115), skew(u + 0.1, v), skew(u, v + 0.115)])


def main():
    lengths(), edges(), corners(), pillars(), arches(), doorways(), openings(), guardroom(), lounge(), library(), stores(), places(), ceilings(), hung(), floors()
    out = K.write()
    count = {}
    for (node, _), ps in K.faces.items():
        count[node] = count.get(node, 0) + sum(len(p) - 2 for p in ps)
    print(', '.join(f'{k} {v}' for k, v in count.items()))
    print(f'{len(count)} parts, {out.stat().st_size // 1024} kB')


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    main()
