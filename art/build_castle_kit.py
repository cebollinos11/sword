"""
The castle's kit (docs/plans/castle-dungeon.md): the parts src/render/themeKit.ts fits onto every Hall and Passage of a castle Floor, written to public/models/kits/castle.glb, a node
a part, and each part's bounds to data/delver/castleKit.json. Its look is gaol's and crypt's (art/build_rooms.py), whose shapes it shares.

Run: <python with bpy> art/build_castle_kit.py      (.claude/skills/make_model_opus56/scripts/setup.sh makes the python)

A part's frame is its wall's: x along it, y up, z out into the room. What each part is, by its name's ending or its line in PARTS (themeKit.ts):
- a **length** is 1 m long (x 0 to 1) and stretched: only what is plain along x may be one;
- a **run** is 1 m long and repeated, stretched at most a little, so it may be carved;
- a **shaft** is 1 m high (y 0 to 1) and stretched up;
- anything else is laid as it is.
Below 3.2 m over the floor nothing may stand more than 0.45 m out (z), but what lies flat on it: src/render/themeKit.test.ts checks it on real Floors.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402

from build_rooms import bones, gibbet, heraldry, knight, lancet  # noqa: E402
from room_kit import TAU, Kit, lerp  # noqa: E402

BACK = (2, 0.0)
ENDS = ((0, 0.0), (0, 1.0))
FOOT = (1, 0.0)
ident = lambda u, y, d: (u, y, d)
K = Kit('castle')


def profile(mat, pts):
    """A moulding 1 m long: `pts` its (y, d) round the section."""
    K.poly(mat, [(0, y, d) for y, d in pts])
    for (y0, d0), (y1, d1) in zip(pts, pts[1:]):
        K.poly(mat, [(0, y0, d0), (1, y0, d0), (1, y1, d1), (0, y1, d1)])


def lengths():
    K.part('plinth', BACK, *ENDS)
    profile('KeepDark', [(0, 0.2), (0.34, 0.2), (0.46, 0.1), (0.46, 0)])
    K.part('course', BACK, *ENDS)
    profile('KeepTrim', [(0, 0), (0.08, 0.16), (0.2, 0.2), (0.24, 0)])
    # Where a wall meets the ceiling (y 0): a cove under a slab, and under it the corbels of a run.
    K.part('cornice', BACK, *ENDS, (1, 0.0))
    profile('KeepTrim', [(-0.42, 0), (-0.36, 0.13), (-0.2, 0.2), (-0.16, 0.36), (0, 0.38)])
    K.part('corbels', BACK, (1, 0.0))
    for u in (0.25, 0.75):
        K.hexa('KeepDark', [(u - 0.13, -0.66, 0), (u + 0.13, -0.66, 0), (u + 0.13, -0.6, 0.08), (u - 0.13, -0.6, 0.08), (u - 0.15, -0.3, 0), (u + 0.15, -0.3, 0), (u + 0.15, -0.3, 0.3), (u - 0.15, -0.3, 0.3)])
    # A ledge's edge: y 0 its floor, z 0 its edge, z out over the drop. The face under it is drawn 0.15 m proud.
    K.part('nosing', *ENDS)
    profile('KeepTrim', [(0.025, -0.34), (0.025, 0.22), (-0.06, 0.27), (-0.2, 0.25), (-0.27, 0.14)])
    K.part('deckbeam', *ENDS)
    profile('PlanksDark', [(0.03, -0.24), (0.03, 0.08), (-0.47, 0.08), (-0.47, -0.2)])
    # A fall that kills: a kerb of pale stone, cracked and chipped, flat on the floor, its lip hanging over the dark.
    for name, cut in (('kerb_a', 0.0), ('kerb_b', 0.12)):
        K.part(name)
        at = 0
        for k, (w, deep, drop) in enumerate(((0.36, 0.42, 0.3), (0.29, 0.24, 0.16), (0.35, 0.46, 0.4)) if cut else ((0.3, 0.3, 0.2), (0.4, 0.5, 0.34), (0.3, 0.36, 0.14))):
            a, b = at + 0.012, at + w - 0.012
            K.hexa('KeepPale', [(a, -drop, -0.02), (b, -drop + cut * 0.5, -0.02), (b, -drop + cut * 0.5, 0.2), (a, -drop, 0.23), (a, 0.05, -deep), (b, 0.045, -deep + cut), (b, 0.04, 0.24 - cut), (a, 0.05, 0.27)])
            at += w
    # A rail's coping (y 0 its top), and a stair's cheek along its open side (y 0 the slope).
    K.part('coping', *ENDS)
    profile('KeepTrim', [(-0.1, -0.17), (0.02, -0.19), (0.08, -0.1), (0.08, 0.1), (0.02, 0.19), (-0.1, 0.17)])
    K.part('cheek', *ENDS)
    profile('KeepTrim', [(-0.5, 0.02), (-0.5, 0.12), (0.22, 0.12), (0.22, -0.16), (0.0, -0.16)])
    # An arch's stones: x along its curve, y up from its underside, z across it; and the wall over them.
    for name, mat in (('voussoir_a', 'KeepTrim'), ('voussoir_b', 'KeepDark')):
        K.part(name, (1, 1.0))
        s = [(0.28, -0.5), (0, -0.34), (0, 0.34), (0.28, 0.5), (1, 0.5)]
        for (y0, d0), (y1, d1) in zip([(1, -0.5), *s], s):
            K.poly(mat, [(0, y0, d0), (1, y0, d0), (1, y1, d1), (0, y1, d1)])
    K.part('web')
    for d in (-0.5, 0.5):
        K.poly('KeepWall', [(0, 0, d), (1, 0, d), (1, 1, d), (0, 1, d)])


def shafts():
    """A wall's buttress, a corner's shaft, an outer corner's quoins, and the pillars: each a foot, a shaft and a head."""
    K.part('buttress_foot', BACK, FOOT)
    K.taper('KeepDark', -0.6, 0.6, 0, 0.3, 0, 0.42, 0.9, ident)
    K.taper('KeepTrim', -0.5, 0.5, 0.3, 0.62, 0, 0.36, 0.76, ident)
    K.part('buttress_shaft', BACK, (1, 0.0), (1, 1.0))
    K.hexa('KeepTrim', [(-0.34, 0, 0), (0.34, 0, 0), (0.24, 0, 0.3), (-0.24, 0, 0.3), (-0.34, 1, 0), (0.34, 1, 0), (0.24, 1, 0.3), (-0.24, 1, 0.3)])
    K.part('buttress_band', BACK)
    K.hexa('KeepDark', [(-0.42, 0, 0), (0.42, 0, 0), (0.3, 0, 0.38), (-0.3, 0, 0.38), (-0.42, 0.14, 0), (0.42, 0.14, 0), (0.3, 0.14, 0.38), (-0.3, 0.14, 0.38)])
    # Its head: y 0 where the arch springs, the corbel under it.
    K.part('buttress_head', BACK)
    K.hexa('KeepDark', [(-0.34, -0.55, 0), (0.34, -0.55, 0), (0.24, -0.55, 0.3), (-0.24, -0.55, 0.3), (-0.48, -0.16, 0), (0.48, -0.16, 0), (0.48, -0.16, 0.44), (-0.48, -0.16, 0.44)])
    K.box('KeepTrim', -0.54, -0.16, 0, 0.54, 0.0, 0.45, ident)
    # A corbel on its own, for an arch that lands where a buttress cannot stand.
    K.part('corbel', BACK)
    K.hexa('KeepDark', [(-0.12, -0.9, 0), (0.12, -0.9, 0), (0.1, -0.84, 0.08), (-0.1, -0.84, 0.08), (-0.48, -0.16, 0), (0.48, -0.16, 0), (0.48, -0.16, 0.44), (-0.48, -0.16, 0.44)])
    K.box('KeepTrim', -0.54, -0.16, 0, 0.54, 0.0, 0.45, ident)
    # In a corner, z out along its middle: half an octagon.
    fan = lambda r, y: [(r * math.cos(a), y, r * math.sin(a)) for a in (0, math.pi / 4, math.pi / 2, 3 * math.pi / 4, math.pi)]
    def half(mat, rings):
        for (r0, y0), (r1, y1) in zip(rings, rings[1:]):
            a, b = fan(r0, y0), fan(r1, y1)
            for k in range(4):
                K.poly(mat, (a[k], a[k + 1], b[k + 1], b[k]))
    K.part('corner_foot')
    half('KeepDark', [(0.44, 0), (0.44, 0.3), (0.3, 0.5), (0.3, 0.6)])
    K.part('corner_shaft')
    half('KeepTrim', [(0.24, 0), (0.24, 1)])
    K.part('corner_head')
    half('KeepDark', [(0.24, -0.9), (0.42, -0.5), (0.46, -0.36), (0.46, 0)])
    # Round an outer corner, at (0, 0): the walls run back along -x and -z. 1 m high, stretched up a little.
    K.part('quoin')
    for k, (a, b) in enumerate(((0.62, 0.36), (0.36, 0.62))):
        m, y0, y1, o = 'KeepTrim' if k else 'KeepDark', 0.5 * k + 0.015, 0.5 * k + 0.485, 0.1
        K.poly(m, [(-a, y0, o), (o, y0, o), (o, y1, o), (-a, y1, o)]), K.poly(m, [(o, y0, o), (o, y0, -b), (o, y1, -b), (o, y1, o)])
        K.poly(m, [(-a, y0, 0), (-a, y0, o), (-a, y1, o), (-a, y1, 0)]), K.poly(m, [(0, y0, -b), (o, y0, -b), (o, y1, -b), (0, y1, -b)])
        K.poly(m, [(-a, y1, o), (o, y1, o), (o, y1, -b), (0, y1, -b), (0, y1, 0), (-a, y1, 0)])
    # A 2 x 2 m pillar: gaol's pier.
    sq = math.pi / 4
    K.part('pier_foot', FOOT)
    K.lathe('KeepDark', 0, 0, [(1.42, 0), (1.42, 0.35), (1.2, 0.62)], 4, sq)
    K.part('pier_shaft', (1, 0.0), (1, 1.0))
    K.lathe('KeepTrim', 0, 0, [(1.0, 0), (1.0, 1)], 8)
    K.part('pier_band', *())
    K.lathe('MetalIron', 0, 0, [(1.05, 0), (1.05, 0.1)], 8)
    K.part('pier_head')
    K.lathe('KeepDark', 0, 0, [(1.0, -0.72), (1.4, -0.24)], 4, sq, caps=False)
    K.lathe('KeepTrim', 0, 0, [(1.0, -0.8), (1.06, -0.72), (1.0, -0.64)], 8, caps=False)
    K.lathe('KeepTrim', 0, 0, [(1.42, -0.24), (1.42, 0)], 4, sq)
    # And crypt's column: a drum with four shafts about it.
    K.part('drum_foot', FOOT)
    K.lathe('KeepDark', 0, 0, [(1.38, 0), (1.38, 0.3), (1.16, 0.55), (1.16, 0.7)], 8)
    K.part('drum_shaft', (1, 0.0), (1, 1.0))
    K.lathe('KeepTrim', 0, 0, [(0.78, 0), (0.78, 1)], 8)
    for k in range(4):
        a = TAU * k / 4
        K.lathe('KeepDark', 0.8 * math.cos(a), 0.8 * math.sin(a), [(0.22, 0), (0.22, 1)], 6)
    K.part('drum_band')
    K.lathe('KeepDark', 0, 0, [(1.05, 0), (1.05, 0.15)], 8)
    K.part('drum_head')
    K.lathe('KeepTrim', 0, 0, [(1.0, -0.95), (0.97, -0.75), (1.36, -0.2), (1.42, 0)], 8)
    # An eight-sided pillar the map draws itself (0.98 m to a side): a skin over it.
    K.part('octagon_foot', FOOT)
    K.lathe('KeepDark', 0, 0, [(1.42, 0), (1.42, 0.3), (1.2, 0.58), (1.2, 0.72)], 8)
    K.part('octagon_shaft', (1, 0.0), (1, 1.0))
    K.lathe('KeepTrim', 0, 0, [(1.12, 0), (1.12, 1)], 8)
    K.part('octagon_band')
    K.lathe('KeepDark', 0, 0, [(1.2, 0), (1.2, 0.15)], 8)
    K.part('octagon_head')
    K.lathe('KeepTrim', 0, 0, [(1.16, -0.95), (1.14, -0.75), (1.4, -0.2), (1.43, 0)], 8)
    # A free-standing wall's end, and a rail's post: y 0 its foot, a shaft; and its cap.
    K.part('post_shaft', (1, 0.0), (1, 1.0))
    K.lathe('KeepTrim', 0, 0, [(0.5, 0), (0.5, 1)], 4, sq)
    K.part('post_cap')
    K.lathe('KeepDark', 0, 0, [(0.56, -0.04), (0.56, 0.1), (0.34, 0.24)], 4, sq)
    K.part('newel_shaft', (1, 0.0), (1, 1.0))
    K.lathe('KeepTrim', 0, 0, [(0.24, 0), (0.24, 1)], 4, sq)
    K.part('newel_cap')
    K.lathe('KeepDark', 0, 0, [(0.29, -0.06), (0.29, 0.06), (0.12, 0.2), (0.16, 0.3), (0, 0.42)], 4, sq)


def doorways():
    # A jamb, its opening's edge at x 0 and the wall along +x, 3 m high; the arch springs from its cap.
    K.part('jamb', BACK, FOOT)
    for k in range(6):
        w = 0.62 if k % 2 else 0.44
        K.box('KeepTrim' if k % 2 else 'KeepDark', 0.02, 0.5 * k, 0, w, 0.5 * k + 0.48, 0.3, ident)
    K.box('KeepTrim', -0.05, 3.0, 0, 0.72, 3.18, 0.38, ident)
    # A portcullis drawn up under an arch: a run of 0.4 m a bar, y 0 its points.
    K.part('portcullis')
    K.box('MetalIron', 0.44, 0.22, 0.03, 0.56, 0.95, 0.1, ident)
    K.taper('MetalIron', 0.41, 0.59, 0.24, 0.0, 0.02, 0.11, 0.1, ident)
    for y0, y1 in ((0.42, 0.5), (0.78, 0.84)):
        K.poly('MetalIron', [(0, y0, 0.12), (1, y0, 0.12), (1, y1, 0.12), (0, y1, 0.12)]), K.poly('MetalIron', [(0, y0, 0.03), (1, y0, 0.03), (1, y0, 0.12), (0, y0, 0.12)])
    # A keystone, over the crown of an arch.
    K.part('keystone', BACK)
    K.hexa('KeepTrim', [(-0.15, 0, 0), (0.15, 0, 0), (0.15, 0, 0.44), (-0.15, 0, 0.44), (-0.24, 0.55, 0), (0.24, 0.55, 0), (0.24, 0.55, 0.44), (-0.24, 0.55, 0.44)])


def walls():
    """What fills a wall between its buttresses: y 0 the floor, at most 2.4 m wide."""
    K.part('niche', BACK)
    K.box('KeepShade', -0.8, 0.5, 0, 0.8, 2.3, 0.02, ident)
    K.poly('KeepShade', [(p[0], p[1], 0.02) for p, _ in K.curve('pointed', 1.6, 2.3, 8)])
    K.arch(('KeepTrim', 'KeepDark'), ident, 'pointed', 1.6, 2.3, 0.26, 0, 0.2, 8)
    for s in (-1, 1):
        a, b = sorted((s * 0.8, s * 1.06))
        K.box('KeepTrim', a, 0.5, 0, b, 2.3, 0.2, ident)
    K.box('KeepDark', -1.15, 0.36, 0, 1.15, 0.52, 0.32, ident)
    K.part('window', BACK)
    K.box('GlowMoon', -0.5, 2.1, 0, 0.5, 3.5, 0.03, ident)
    K.box('KeepTrim', -0.8, 1.9, 0, 0.8, 2.08, 0.34, ident), K.box('KeepTrim', -0.75, 3.5, 0, 0.75, 3.76, 0.26, ident)
    for s in (-1, 1):
        a, b = sorted((s * 0.5, s * 0.74))
        for k in range(3):
            K.box('KeepDark' if k % 2 else 'KeepTrim', a, 2.08 + 0.475 * k, 0, b, 2.54 + 0.475 * k, 0.2, ident)
    for k in range(-2, 3):
        K.box('MetalIron', k * 0.2 - 0.03, 2.08, 0.1, k * 0.2 + 0.03, 3.5, 0.15, ident)
    for h in (2.5, 3.05):
        K.box('MetalIron', -0.5, h, 0.1, 0.5, h + 0.05, 0.15, ident)
    K.part('hearth', BACK, FOOT)
    K.box('KeepDark', -1.25, 0, 0, 1.25, 0.2, 0.44, ident)
    K.box('BoneDark', -0.85, 0.2, 0, 0.85, 1.6, 0.02, ident)
    for s in (-1, 1):
        a, b = sorted((s * 0.85, s * 1.2))
        K.box('KeepTrim', a, 0.2, 0, b, 1.55, 0.4, ident)
    K.box('KeepDark', -1.3, 1.55, 0, 1.3, 1.8, 0.44, ident)
    K.taper('KeepTrim', -1.2, 1.2, 1.8, 3.9, 0, 0.42, 0.45, ident)
    for k in range(4):
        K.tube('PlanksDark', [(-0.65 + 0.32 * k, 0.27, 0.12), (-0.3 + 0.2 * k, 0.45, 0.3)], 0.08, 5)
    for u, h in ((-0.42, 0.6), (-0.08, 0.95), (0.26, 0.75), (0.55, 0.5)):
        K.lathe('Fire', u, 0.2, [(0.15, 0.36), (0.19, 0.5), (0.1, 0.36 + h * 0.6), (0, 0.36 + h)], 5, squash=(1, 0.6))
    for name, glass in (('lancet_a', ('GlowRuby', 'GlowAmber', 'GlowMoon')), ('lancet_b', ('GlowMoon', 'GlowRuby', 'GlowAmber'))):
        K.part(name, BACK)
        lancet(K, ident, 0, 1.9, 1.1, 1.7, glass)
    for name, cloth, charge in (('banner_red', 'ClothRed', 'cross'), ('banner_blue', 'ClothBlue', 'bars')):
        K.part(name, BACK)
        heraldry(K, ident, 0, 1.5, 3.9, 1.15, cloth, charge)
    K.part('knight', BACK)
    # A little flatter than the crypt's: his sword would stand out of the wall's reach.
    knight(K, lambda u, y, d: (u, y, d * 0.88), 0, 0.35)
    K.part('shackles', BACK)
    for k in (-0.34, 0.34):
        K.box('MetalIron', k - 0.08, 1.95, 0, k + 0.08, 2.12, 0.07, ident)
        K.chain((k, 2.02, 0.1), (k * 1.3, 1.42, 0.13), 0.05)
        K.tube('MetalIron', [(k * 1.3 + 0.1 * math.cos(TAU * j / 8), 1.32 + 0.1 * math.sin(TAU * j / 8), 0.13) for j in range(9)], 0.028, 3)
    K.box('BoneOld', -0.7, 0.0, 0, -0.66, 0.05, 0.04, ident)
    # One who was left there, sitting against the wall.
    K.part('captive', BACK)
    # His back in the corner of his chain's reach, his legs along the wall.
    bones(K, (-0.3, 0, 0.2), math.pi / 2, 0.02)
    # Pressed to the wall, so his knees are out of the way.
    for (node, _), polys in K.faces.items():
        if node == 'captive':
            polys[:] = [[(x, y, 0.08 + z * 0.66) for x, y, z in pts] for pts in polys]
    for k in (-0.3, 0.3):
        K.box('MetalIron', k - 0.07, 1.6, 0, k + 0.07, 1.74, 0.07, ident)
        K.chain((k, 1.66, 0.1), (k * 0.9, 0.5, 0.2), 0.045)
    # A tomb let into the wall: a slab with its knight lying on it, under a low arch.
    K.part('tomb', BACK, FOOT)
    K.box('KeepShade', -1.05, 0.85, 0, 1.05, 1.5, 0.02, ident)
    K.arch(('KeepTrim', 'KeepDark'), ident, 'flat', 2.1, 1.5, 0.26, 0, 0.26, 10, rise=0.6)
    K.poly('KeepShade', [(p[0], p[1], 0.02) for p, _ in K.curve('flat', 2.1, 1.5, 10, 0.6)])
    K.box('KeepTrim', -1.2, 0.0, 0, 1.2, 0.72, 0.38, ident), K.box('KeepDark', -1.26, 0.72, 0, 1.26, 0.86, 0.44, ident)
    for k in range(3):
        u = -0.72 + 0.72 * k
        K.box('KeepDark', u - 0.06, 0.12, 0.36, u + 0.06, 0.6, 0.42, ident), K.box('KeepDark', u - 0.18, 0.38, 0.36, u + 0.18, 0.48, 0.42, ident)
    K.tube('KeepTrim', [(-0.75, 1.0, 0.2), (-0.1, 1.04, 0.2), (0.45, 1.06, 0.2)], [0.12, 0.17, 0.19], 6, 0.8)
    K.rock('KeepTrim', (0.72, 1.05, 0.2), (0.16, 0.15, 0.15), 2, 1, 0.05)
    K.box('MetalIron', -0.5, 1.14, 0.18, 0.5, 1.22, 0.24, ident)
    # Skulls in rows, let into the wall.
    K.part('ossuary', BACK)
    K.box('KeepDark', -0.95, 0.62, 0, 0.95, 0.76, 0.34, ident), K.box('KeepTrim', -0.95, 2.28, 0, 0.95, 2.44, 0.3, ident)
    K.box('BoneDark', -0.85, 0.76, 0, 0.85, 2.28, 0.02, ident)
    for s in (-1, 1):
        a, b = sorted((s * 0.85, s * 1.02))
        K.box('KeepTrim', a, 0.62, 0, b, 2.44, 0.26, ident)
    for j in range(3):
        K.box('KeepDark', -0.85, 1.18 + 0.52 * j, 0, 0.85, 1.24 + 0.52 * j, 0.26, ident) if j < 2 else None
        for k in range(5):
            if (j * 5 + k) % 7 == 3:
                continue
            u = -0.64 + 0.32 * k
            K.rock('Bone', (u, 0.93 + 0.52 * j, 0.13), (0.13, 0.14, 0.13), j * 5 + k, 1, 0.1)
            for e in (-1, 1):
                K.box('BoneDark', u + e * 0.055 - 0.03, 0.91 + 0.52 * j, 0.24, u + e * 0.055 + 0.03, 0.97 + 0.52 * j, 0.27, ident)
    # Barrels on a rack, end on.
    K.part('casks', BACK, FOOT)
    for x, y in ((-0.62, 0.55), (0.62, 0.55), (0, 1.52)):
        ring = lambda r, d, n=10: [(x + r * math.cos(TAU * k / n), y + r * math.sin(TAU * k / n), d) for k in range(n)]
        for (r0, d0), (r1, d1), m in (((0.44, 0), (0.5, 0.2), 'PlanksDark'), ((0.5, 0.2), (0.46, 0.4), 'PlanksDark'), ((0.52, 0.12), (0.52, 0.18), 'MetalIron'), ((0.49, 0.33), (0.485, 0.39), 'MetalIron')):
            a, b = ring(r0, d0), ring(r1, d1)
            for k in range(10):
                K.poly(m, (a[k], a[(k + 1) % 10], b[(k + 1) % 10], b[k]))
        K.poly('PlanksStraw', ring(0.45, 0.38))
        K.box('MetalIron', x - 0.05, y - 0.3, 0.38, x + 0.05, y - 0.18, 0.45, ident)
    K.box('PlanksDark', -1.2, 0, 0, 1.2, 0.12, 0.42, ident)
    # Weapons on a board.
    K.part('rack', BACK)
    K.box('PlanksDark', -1.0, 1.75, 0, 1.0, 1.95, 0.1, ident), K.box('PlanksDark', -1.0, 0.75, 0, 1.0, 0.92, 0.1, ident)
    for k in range(5):
        u = -0.8 + 0.4 * k
        if k == 1:
            K.lathe('MetalIron', 0, 0, [(0.3, 0), (0.33, 0.06), (0, 0.14)], 8, fr=lambda a, y, b: (u + a, 1.4 + b, 0.1 + y))
            K.lathe('ClothRed', 0, 0, [(0.22, 0.03), (0.22, 0.1), (0, 0.15)], 8, fr=lambda a, y, b: (u + a, 1.4 + b, 0.1 + y))
        elif k % 2:
            K.tube('PlanksDark', [(u, 0.3, 0.16), (u, 2.5, 0.16)], 0.035, 4)
            K.hexa('MetalBlade', [(u - 0.02, 2.0, 0.13), (u + 0.32, 1.9, 0.15), (u + 0.32, 1.92, 0.17), (u - 0.02, 2.0, 0.19), (u - 0.02, 2.35, 0.13), (u + 0.3, 2.5, 0.15), (u + 0.3, 2.5, 0.17), (u - 0.02, 2.35, 0.19)])
        else:
            K.box('MetalBlade', u - 0.045, 0.55, 0.12, u + 0.045, 1.75, 0.16, ident), K.box('MetalIron', u - 0.2, 1.75, 0.1, u + 0.2, 1.82, 0.18, ident)
            K.box('PlanksDark', u - 0.03, 1.82, 0.12, u + 0.03, 2.08, 0.17, ident)
    # A shelf of plate and coin, for a Treasure.
    K.part('plate', BACK)
    for h in (1.0, 1.75):
        K.box('PlanksDark', -0.95, h, 0, 0.95, h + 0.09, 0.38, ident)
        for u in (-0.7, 0.7):
            K.box('MetalIron', u - 0.04, h - 0.26, 0, u + 0.04, h, 0.26, ident)
    for k, (u, h, s) in enumerate(((-0.7, 1.09, 1), (-0.25, 1.09, 0.8), (0.3, 1.09, 1.15), (0.72, 1.09, 0.7), (-0.5, 1.84, 1.1), (0.05, 1.84, 0.75), (0.6, 1.84, 1.0))):
        prof = [(0.1, 0), (0.03, 0.08), (0.03, 0.16), (0.13, 0.3), (0.12, 0.36)] if k % 2 else [(0.08, 0), (0.15, 0.12), (0.1, 0.24), (0.04, 0.28), (0.07, 0.34)]
        K.lathe('GoldLeaf', u, 0.19, [(r * s, h + y * s) for r, y in prof], 7)
    # Straw to sleep on, and a trough: flat on the floor.
    K.part('straw')
    for k in range(18):
        a, b, t = -0.9 + K.rng.random() * 1.8, 0.35 + K.rng.random() * 1.1, K.rng.random() * TAU
        K.tube('PlanksStraw', [(a - 0.35 * math.cos(t), 0.03, b - 0.35 * math.sin(t)), (a + 0.35 * math.cos(t), 0.045, b + 0.35 * math.sin(t))], 0.022, 3)


def floors():
    """What lies flat on a floor, its middle at (0, 0)."""
    K.part('drain')
    K.lathe('KeepShade', 0, 0, [(1.1, 0.012), (1.1, 0.014)], 12)
    K.tube('MetalIron', [(1.12 * math.cos(TAU * k / 12), 0.0, 1.12 * math.sin(TAU * k / 12)) for k in range(13)], 0.05, 4)
    for k in range(-3, 4):
        w = math.sqrt(1.12 ** 2 - (k * 0.3) ** 2)
        K.box('MetalIron', -w, 0, k * 0.3 - 0.04, w, 0.04, k * 0.3 + 0.04)
    K.part('slab', FOOT)
    K.box('KeepDark', -0.95, 0, -1.9, 0.95, 0.03, 1.9), K.box('KeepSlab', -0.78, 0, -1.74, 0.78, 0.045, 1.74)
    K.box('KeepDark', -0.09, 0, -1.4, 0.09, 0.055, 1.4), K.box('KeepDark', -0.5, 0, 0.5, 0.5, 0.055, 0.68)
    # A Rest's rug, a Boss's carpet (a length along x, 1 m, z its half width 1.2).
    K.part('carpet', FOOT)
    K.box('CarpetRed', 0, 0, -1.2, 1, 0.022, 1.2)
    for s in (-1, 1):
        K.box('ClothGold', 0, 0, *sorted((s * 1.0, s * 1.08))[:1], 1, 0.028, sorted((s * 1.0, s * 1.08))[1])
    K.part('coins')
    for k in range(26):
        a, r = K.rng.random() * TAU, 0.9 * math.sqrt(K.rng.random())
        K.lathe('GoldLeaf', r * math.cos(a), 0.3 + r * math.sin(a) * 0.5, [(0.07, 0.0), (0.07, 0.02 + 0.03 * (1 - r))], 5)


def ceilings():
    K.part('boss')
    K.lathe('KeepDark', 0, 0, [(0, -0.62), (0.3, -0.5), (0.42, -0.3), (0.36, -0.12), (0.5, 0)], 8)
    K.lathe('ClothGold', 0, 0, [(0, -0.68), (0.16, -0.58), (0.2, -0.5)], 8)
    K.part('chain')
    for k in range(3):
        K.chain((0, k / 3, 0), (0, (k + 1) / 3, 0), 0.05)
    # y 0 the ring; hung by a chain from 1.1 m over it.
    K.part('candles')
    ring = 1.05
    K.tube('MetalIron', [(ring * math.cos(TAU * k / 12), 0, ring * math.sin(TAU * k / 12)) for k in range(13)], 0.06, 4)
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        K.tube('MetalIron', [(ring * math.cos(a), 0, ring * math.sin(a)), (0, 1.1, 0)], 0.025, 3)
    for k in range(8):
        a = TAU * k / 8
        c = (ring * math.cos(a), ring * math.sin(a))
        K.lathe('MetalIron', *c, [(0.12, 0.04), (0.14, 0.09)], 5), K.lathe('Bone', *c, [(0.05, 0.08), (0.045, 0.32)], 4), K.lathe('Fire', *c, [(0.03, 0.33), (0.06, 0.41), (0, 0.6)], 4)
    # A cage, and who was left in it: y 0 its foot, its top 1.8 m up; and an empty one.
    for name, body in (('gibbet', True), ('cage', False)):
        K.part(name)
        gibbet(K, 0, 0, 0, 1.81, body)
    K.part('hook')
    K.tube('MetalIron', [(0, 0, 0), (0.02, -0.12, 0), (0.16, -0.2, 0), (0.2, -0.06, 0)], [0.04, 0.04, 0.035, 0], 4)
    # Under a Deck: a beam's end out of the wall, y 0 the slab's underside.
    K.part('joist')
    K.box('PlanksDark', -0.11, -0.2, 0, 0.11, 0.0, 1, ident)


def pits():
    """What waits under a fall: y 0 the pit's floor. 1 m high, stretched a little."""
    for name, blades in (('spikes_a', 5), ('spikes_b', 4), ('spikes_c', 6)):
        K.part(name)
        for k in range(blades):
            a, r = TAU * k / blades + K.rng.random(), 0.25 + 0.5 * K.rng.random()
            x, z, h = r * math.cos(a), r * math.sin(a), 0.72 + 0.28 * K.rng.random()
            lx, lz = 0.16 * (K.rng.random() - 0.5), 0.16 * (K.rng.random() - 0.5)
            ring = lambda r, f: [(x + lx * f + r * math.cos(TAU * j / 3 + k), h * f, z + lz * f + r * math.sin(TAU * j / 3 + k)) for j in range(3)]
            low, high, tip = ring(0.11, 0), ring(0.075, 0.66), (x + lx, h, z + lz)
            for j in range(3):
                K.poly('MetalIron', (low[j], low[(j + 1) % 3], high[(j + 1) % 3], high[j])), K.poly('MetalBlade', (high[j], high[(j + 1) % 3], tip))
    K.part('fallen')
    bones(K, (0, 0.05, 0), 0.4, 0.2)
    K.tube('Bone', [(0.5, 0.05, 0.4), (0.9, 0.07, 0.1)], 0.05, 4), K.rock('Bone', (-0.5, 0.14, 0.5), (0.15, 0.15, 0.16), 5, 1, 0.12)


def main():
    lengths(), shafts(), doorways(), walls(), floors(), ceilings(), pits()
    out = K.write()
    count = {}
    for (node, _), ps in K.faces.items():
        count[node] = count.get(node, 0) + sum(len(p) - 2 for p in ps)
    print(', '.join(f'{k} {v}' for k, v in count.items()))
    print(f'{len(count)} parts, {out.stat().st_size // 1024} kB')


bpy.ops.wm.read_factory_settings(use_empty=True)
main()
