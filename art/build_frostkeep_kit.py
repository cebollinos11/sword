"""
The frozen keep's kit (docs/plans/frozen-keep-dungeon.md): the parts src/render/frostkeepKit.ts fits onto every Hall and Passage of a keep Floor, written to
public/models/kits/frostkeep.glb, a node a part, and each part's bounds to data/delver/frostkeepKit.json.

Run: <python with bpy> art/build_frostkeep_kit.py      (.claude/skills/make_model_opus56/scripts/setup.sh makes the python)

A part's frame and its kinds (a length, a run, a shaft, or laid as it is) are art/build_castle_kit.py's. A slab leans: its foot stands 0.4 m out and it meets its wall at 3.2 m (`lean`).
Each part is modelled once, in the wardens' black and silver; the layout draws it warm, pale, violet, bare or rimed by its materials' names (TONES, src/render/frostkeepKit.ts).
Below 3.2 m over the floor nothing may stand more than 0.45 m out (z), but what lies flat on it: src/render/themeKit.test.ts checks it on real Floors.
"""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402

import room_kit  # noqa: E402
from room_kit import TAU, Kit, lerp  # noqa: E402

KEEP_MATERIALS = {
    'WardSlab': (0x59626f,), 'WardDark': (0x343a44,), 'WardLip': (0x9aa6b4,), 'WardEdge': (0x7c8896,), 'WardJoist': (0x434a55,), 'WardRelic': (0x7a8490,),
    'IcePale': (0xd6e6f4,), 'IceDeep': (0x6c94ba,), 'IceMid': (0xa2c0da,), 'IceSnow': (0xccdaea,), 'IceDirt': (0x74849a,), 'IceRim': (0xe6f2fa,), 'SealBand': (0xd0d8e4,),
    'MetalSilver': (0xb4c2d2,), 'MetalWorn': (0x8494a6,), 'MetalIron': (0x525c6a,), 'MetalEdge': (0x9ca8b6,), 'GoldRelic': (0xd8a840,),
    'GlowSeal': (0x8cc8ff, 0x3c84e0, 0.75), 'GlowRim': (0x9ae0ff, 0x46b4ff, 1.5), 'GlowFlame': (0xb4e0ff, 0x4a9cff, 2.4), 'GlowEmber': (0xffb060, 0xff7a24, 1.8),
    'GlowAurora': (0x3f9c78, 0x1c6a4c, 0.5), 'GlowAuroraMid': (0x205c4c, 0x103c30, 0.5), 'GlowAuroraFar': (0x123430, 0x0a2220, 0.5), 'GlowStar': (0xb0c4d8, 0x8098b0, 1), 'GlowVoid': (0x0a0c14, 0x080a12, 1),
    'ClothShade': (0x141c28,), 'ClothRobe': (0x263446,), 'ClothFur': (0x7a6450,), 'ClothFurPale': (0xb8a890,), 'ClothRust': (0x7c3c24,), 'ClothBlue': (0x2c4868,), 'ClothFlesh': (0x8c5450,),
    'ClothOldwood': (0x3a342e,), 'ClothTimber': (0x5c5044,), 'ClothPlank': (0x6e675e,), 'Bone': (0xb4ac9c,),
}
room_kit.MATERIALS.update(KEEP_MATERIALS)

BACK = (2, 0.0)
ENDS = ((0, 0.0), (0, 1.0))
FOOT = (1, 0.0)
FULL = 3.2
ident = lambda u, y, d: (u, y, d)
K = Kit('frostkeep')


def lean(y):
    """How far out a slab's face stands at height `y`."""
    return lerp(0.4, 0.07, min(1, y / FULL))


def profile(mat, pts):
    """A moulding 1 m long: `pts` its (y, d) round the section; `mat` a name, or one a face."""
    mats = [mat] * len(pts) if isinstance(mat, str) else mat
    K.poly(mats[0], [(0, y, d) for y, d in pts])
    K.poly(mats[0], [(1, y, d) for y, d in pts][::-1])
    for m, (y0, d0), (y1, d1) in zip(mats, pts, pts[1:]):
        K.poly(m, [(0, y0, d0), (1, y0, d0), (1, y1, d1), (0, y1, d1)])


def box(mat, u0, y0, d0, u1, y1, d1):
    K.box(mat, u0, y0, d0, u1, y1, d1, ident)


def slant(mat, u0, u1, y0, y1, d0, d1, in0=0.0, in1=0.0, back=0.0):
    """A block whose face leans: `d0` out at its foot, `d1` at its top; `in1` its top drawn in at each side."""
    K.hexa(mat, [(u0, y0, back), (u1, y0, back), (u1 - in0, y0, d0), (u0 + in0, y0, d0), (u0 + in1, y1, back), (u1 - in1, y1, back), (u1 - in1 - in0, y1, d1), (u0 + in1 + in0, y1, d1)])


def flat(mat, pts, d):
    """A flat shape facing out: `pts` (u, y); `d` its distance out, or a function of y."""
    at = d if callable(d) else (lambda y: d)
    K.poly(mat, [(u, y, at(y)) for u, y in pts])


def strip(mat, p, q, w, d):
    (x0, y0), (x1, y1) = p, q
    l = math.hypot(x1 - x0, y1 - y0) or 1
    a, b = -(y1 - y0) / l * w / 2, (x1 - x0) / l * w / 2
    flat(mat, [(x0 + a, y0 + b), (x0 - a, y0 - b), (x1 - a, y1 - b), (x1 + a, y1 + b)], d)


def ring(mat, u, y, r0, r1, d, n=12, lie=False, gap=()):
    """A flat ring facing out at `d`, or lying (`lie`: `y` its z)."""
    at = d if callable(d) else (lambda v: d)
    put = (lambda a, r: (u + r * math.cos(a), at(0), y + r * math.sin(a))) if lie else (lambda a, r: (u + r * math.cos(a), y + r * math.sin(a), at(y + r * math.sin(a))))
    for k in range(n):
        if k in gap:
            continue
        a, b = TAU * k / n, TAU * (k + 1) / n
        K.poly(mat, [put(a, r0), put(a, r1), put(b, r1), put(b, r0)] if r0 > 0 else [put(a, 0), put(a, r1), put(b, r1)])


def seal(mat, u, y, r, d, lie=False, n=12, spokes=3, gap=(), thin=1.0):
    """A warden's seal: two rings, bars between them, a slot in its heart. No sign of any script."""
    ring(mat, u, y, r * (1 - 0.14 * thin), r, d, n, lie, gap)
    ring(mat, u, y, r * (0.5 - 0.12 * thin), r * 0.5, d, max(8, n - 4), lie)
    at = d if callable(d) else (lambda v: d)
    for k in range(spokes):
        a = TAU * k / spokes + math.pi / 2
        c, s, w = math.cos(a), math.sin(a), r * 0.055 * thin
        pts = [(u + c * q - s * e, y + s * q + c * e) for q, e in ((r * 0.5, -w), (r * 0.5, w), (r * (1 - 0.14 * thin), w), (r * (1 - 0.14 * thin), -w))]
        K.poly(mat, [(p, at(0), q) if lie else (p, q, at(q)) for p, q in pts])


def icicle(u, y, d, r, long, mat='IcePale', n=5):
    K.lathe(mat, u, d, [(0, y - long), (r * 0.55, y - long * 0.55), (r, y)], n=n, caps=False)


def ice(us, ys, depth, seed=1):
    """A skin of ice in upright folds: one side of each fold pale, the other in shade, a few cells deep blue."""
    r = random.Random(seed)
    tone = {}

    def mat(u, y):
        k = sum(1 for v in us if v < u)
        if k not in tone:
            tone[k] = 'IcePale' if k % 2 else ('IceDeep' if r.random() < 0.4 else 'IceMid')
        return tone[k] if r.random() < 0.9 else 'IceMid'

    K.sheet(mat, ident, us, ys, depth)


def rnd(seed):
    r = random.Random(seed)
    return lambda a, b: lerp(a, b, r.random())


# --- walls ------------------------------------------------------------------------------------------------------------------------------
K.part('plinth', BACK, FOOT)
profile('WardDark', [(0, 0), (0, 0.44), (0.16, 0.44), (0.24, lean(0.24)), (0.24, 0)])

FACES = ('WardDark', 'WardEdge', 'WardSlab', 'WardEdge', 'WardDark')
for name, chip in (('slab_a', 0), ('slab_b', 1), ('slab_c', -1)):
    # One stone, 1 wide (laid 1.4 to 3), its long edges cut off slantwise; b and c have lost a corner.
    K.part(name, BACK, FOOT)
    e = 0.05
    lo = [(-0.5, 0.0, 0), (-0.5, 0, lean(0) - 0.12), (-0.5 + e, 0, lean(0)), (0.5 - e, 0, lean(0)), (0.5, 0, lean(0) - 0.12), (0.5, 0, 0)]
    hi = [(-0.5, FULL, 0), (-0.5, FULL, 0.02), (-0.5 + e, FULL, lean(FULL)), (0.5 - e, FULL, lean(FULL)), (0.5, FULL, 0.02), (0.5, FULL, 0)]
    if chip:
        k = 2.1 if chip > 0 else 2.55
        side = 1 if chip > 0 else -1
        mid = [(p[0], k, lerp(p[2], q[2], k / FULL)) for p, q in zip(lo, hi)]
        for a, b, c, d, m in zip(lo, lo[1:], mid[1:], mid, FACES):
            K.poly(m, [a, b, c, d])
        cut = 0.5 * side - 0.2 * side
        x0, x1 = (-0.5, cut) if side > 0 else (cut, 0.5)
        K.poly('WardSlab', [(x0, k, lean(k)), (x1, k, lean(k)), (x1, FULL, lean(FULL)), (x0, FULL, lean(FULL))])
        o = 0.5 * side
        K.poly('WardLip', [(cut, k + 0.25, lean(k)), (o, k, lean(k) - 0.02), (o, FULL, 0.0), (cut, FULL, 0.015)])
        K.poly('WardSlab', [(cut, k, lean(k)), (o, k, lean(k) - 0.02), (cut, k + 0.25, lean(k))])
    else:
        for a, b, c, d, m in zip(lo, lo[1:], hi[1:], hi, FACES):
            K.poly(m, [a, b, c, d])

# The stone going on up into the dark, 1 m of it.
K.part('slab_top', BACK, FOOT, (1, 1.0))
K.poly('WardSlab', [(-0.46, 0, 0.07), (0.46, 0, 0.07), (0.46, 1, 0.07), (-0.46, 1, 0.07)])
for s in (-1, 1):
    K.poly('WardEdge', [(s * 0.46, 0, 0.07), (s * 0.5, 0, 0), (s * 0.5, 1, 0), (s * 0.46, 1, 0.07)])
K.part('ledge_top', BACK)
K.poly('WardLip', [(-0.5, 0, 0.09), (0.5, 0, 0.09), (0.5, 0.05, 0.07), (-0.5, 0.05, 0.07)])
# What shows between two stones: nothing.
K.part('slot')
flat('WardDark', [(-0.5, 0), (0.5, 0), (0.5, 1), (-0.5, 1)], 0.02)

# The one line of silver, at 1.1 m over every floor (laid 0.17 further out where ice runs under it).
K.part('silver', BACK)
c = lean(1.1)
K.poly('MetalSilver', [(0, 1.02, c + 0.034), (1, 1.02, c + 0.034), (1, 1.14, c + 0.022), (0, 1.14, c + 0.022)])
K.poly('MetalSilver', [(0, 1.14, c + 0.022), (1, 1.14, c + 0.022), (1, 1.14, c - 0.03), (0, 1.14, c - 0.03)])
K.part('silver_low', BACK)
K.poly('MetalSilver', [(0, 0.94, 0.115), (1, 0.94, 0.115), (1, 1.05, 0.115), (0, 1.05, 0.115)])
K.poly('MetalSilver', [(0, 1.05, 0.115), (1, 1.05, 0.115), (1, 1.05, 0.05), (0, 1.05, 0.05)])

K.part('cornice', BACK, (1, 0.0))
profile(['WardJoist', 'WardLip', 'WardJoist', 'WardJoist'], [(0, 0), (0, 0.44), (-0.5, 0.38), (-0.56, 0.3), (-0.56, 0)])
K.part('cornice_low', BACK, (1, 0.0))
profile('WardJoist', [(0, 0), (0, 0.24), (-0.24, 0.2), (-0.24, 0)])

# A seal cut in a stone, its middle at 2.05 m.
K.part('seal')
seal('MetalSilver', 0, 2.05, 0.6, lambda y: lean(y) + 0.012, n=14)
K.part('seal_dim')
seal('GlowSeal', 0, 2.05, 0.6, lambda y: lean(y) + 0.012, n=14)

# --- corners ----------------------------------------------------------------------------------------------------------------------------
K.part('corner_foot', FOOT)
K.hexa('WardDark', [(-0.42, 0, -0.1), (0.42, 0, -0.1), (0.42, 0, 0.42), (-0.42, 0, 0.42), (-0.36, 0.5, -0.1), (0.36, 0.5, -0.1), (0.36, 0.5, 0.36), (-0.36, 0.5, 0.36)])
K.part('corner_shaft', FOOT, (1, 1.0))
K.poly('WardSlab', [(-0.36, 0, 0.0), (-0.12, 0, 0.32), (-0.12, 1, 0.32), (-0.36, 1, 0.0)])
K.poly('WardSlab', [(-0.12, 0, 0.32), (0.12, 0, 0.32), (0.12, 1, 0.32), (-0.12, 1, 0.32)])
K.poly('WardSlab', [(0.12, 0, 0.32), (0.36, 0, 0.0), (0.36, 1, 0.0), (0.12, 1, 0.32)])
K.part('corner_head')
K.hexa('WardJoist', [(-0.36, -0.8, 0), (0.36, -0.8, 0), (0.14, -0.8, 0.32), (-0.14, -0.8, 0.32), (-0.5, 0, 0), (0.5, 0, 0), (0.34, 0, 0.52), (-0.34, 0, 0.52)])
K.part('quoin', FOOT, (1, 1.0))
K.hexa('WardSlab', [(-0.3, 0, -0.02), (0.07, 0, -0.02), (0.07, 0, 0.07), (-0.3, 0, 0.07), (-0.3, 1, -0.02), (0.07, 1, -0.02), (0.07, 1, 0.07), (-0.3, 1, 0.07)])
K.hexa('WardSlab', [(-0.02, 0, -0.3), (0.07, 0, -0.3), (0.07, 0, 0.0), (-0.02, 0, 0.0), (-0.02, 1, -0.3), (0.07, 1, -0.3), (0.07, 1, 0.0), (-0.02, 1, 0.0)])

# --- doorways ---------------------------------------------------------------------------------------------------------------------------
# A jamb at the edge of its opening (u 0), leaning towards it: 1 m wide at its foot.
K.part('jamb', BACK, FOOT)
K.hexa('WardSlab', [(0, 0, 0), (1.05, 0, 0), (0.98, 0, 0.45), (0.05, 0, 0.45), (0, 3.0, 0), (0.72, 3.0, 0), (0.66, 3.0, 0.4), (0.05, 3.0, 0.4)])
flat('MetalSilver', [(0.12, 0.3), (0.19, 0.3), (0.19, 2.85), (0.12, 2.85)], lambda y: lerp(0.45, 0.4, y / 3) + 0.012)
K.hexa('WardDark', [(0, 0, 0), (1.14, 0, 0), (1.06, 0, 0.452), (0.03, 0, 0.452), (0, 0.22, 0), (1.1, 0.22, 0), (1.02, 0.22, 0.452), (0.03, 0.22, 0.452)])
# The great lintel, 1 long, from its foot up 1.
K.part('lintel', BACK)
K.hexa('WardSlab', [(0, 0, 0), (1, 0, 0), (1, 0, 0.5), (0, 0, 0.5), (0, 1, 0), (1, 1, 0), (1, 1, 0.44), (0, 1, 0.44)])
K.poly('MetalSilver', [(0.02, 0.05, 0.512), (0.98, 0.05, 0.512), (0.98, 0.1, 0.509), (0.02, 0.1, 0.509)])
K.poly('WardLip', [(0, 1, 0.0), (1, 1, 0.0), (1, 1.05, 0.4), (0, 1.05, 0.4)])
K.poly('WardLip', [(0, 1.05, 0.4), (1, 1.05, 0.4), (1, 0.97, 0.45), (0, 0.97, 0.45)])
K.part('lintel_seal')
seal('GlowSeal', 0, 0, 0.36, 0.52, n=12)
for s in (-1, 1):
    strip('GlowSeal', (s * 0.5, 0), (s * 1.15, 0), 0.05, 0.52)
    strip('GlowSeal', (s * 1.15, 0.14), (s * 1.15, -0.14), 0.05, 0.52)

# --- pillars ----------------------------------------------------------------------------------------------------------------------------
def eight(r, cut):
    return [(r, -r + cut), (r, r - cut), (r - cut, r), (-r + cut, r), (-r, r - cut), (-r, -r + cut), (-r + cut, -r), (r - cut, -r)]


def loft(mat, a, ya, b, yb, edge=None):
    for k in range(8):
        j = (k + 1) % 8
        K.poly(edge if edge and k % 2 else mat, [(a[k][0], ya, a[k][1]), (a[j][0], ya, a[j][1]), (b[j][0], yb, b[j][1]), (b[k][0], yb, b[k][1])])


K.part('pier_foot', FOOT)
loft('WardDark', eight(1.22, 0.14), 0, eight(1.18, 0.14), 0.32)
K.poly('WardLip', [(x, 0.32, z) for x, z in eight(1.18, 0.14)])
K.part('pier_shaft', FOOT, (1, 1.0))
loft('WardSlab', eight(1.1, 0.13), 0, eight(0.84, 0.13), 1, 'MetalSilver')
K.part('pier_seal')
for a in range(4):
    c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][a]
    F = K.faces
    n = 10
    for k in range(n):
        p, q = TAU * k / n, TAU * (k + 1) / n
        for r0, r1 in ((0.36, 0.44), (0.14, 0.2)):
            pts = [(r0 * math.cos(p), r0 * math.sin(p)), (r1 * math.cos(p), r1 * math.sin(p)), (r1 * math.cos(q), r1 * math.sin(q)), (r0 * math.cos(q), r0 * math.sin(q))]
            K.poly('MetalSilver', [(c * 1.0 - s * u, y, s * 1.0 + c * u) for u, y in pts])
K.part('pier_head', (1, 0.0))
loft('WardJoist', eight(0.84, 0.13), -0.7, eight(1.25, 0.14), -0.28)
loft('WardJoist', eight(1.25, 0.14), -0.28, eight(1.25, 0.14), 0)
K.part('octagon_foot', FOOT)
o8 = lambda r: [(r * math.cos(TAU * (k + 0.5) / 8), r * math.sin(TAU * (k + 0.5) / 8)) for k in range(8)]
loft('WardDark', o8(1.24), 0, o8(1.2), 0.4)
K.poly('WardLip', [(x, 0.4, z) for x, z in o8(1.2)])
K.part('octagon_shaft', FOOT, (1, 1.0))
loft('WardSlab', o8(1.1), 0, o8(1.1), 1)
K.part('octagon_band')
loft('MetalIron', o8(1.16), 0, o8(1.16), 0.2)
K.poly('MetalIron', [(x, 0.2, z) for x, z in o8(1.16)])
for k in range(8):
    a = TAU * k / 8
    K.box('MetalEdge', -0.05, 0.05, 1.05, 0.05, 0.15, 1.12, lambda u, y, d, a=a: (u * math.cos(a) - d * math.sin(a), y, u * math.sin(a) + d * math.cos(a)))
K.part('octagon_chain')
for k in range(8):
    a0, a1 = TAU * k / 8, TAU * (k + 1) / 8
    pts = [(1.2 * math.cos(lerp(a0, a1, t)), -0.32 * math.sin(math.pi * t), 1.2 * math.sin(lerp(a0, a1, t))) for t in (0, 0.33, 0.67, 1)]
    K.tube('MetalIron', pts, 0.035, n=3)
K.part('octagon_head', (1, 0.0))
loft('WardJoist', o8(1.1), -0.5, o8(1.3), -0.2)
loft('WardJoist', o8(1.3), -0.2, o8(1.3), 0)
# A fall of ice down one side of a pier (its middle at the pier's), 1 high.
K.part('pier_fall', FOOT, (1, 1.0))
r = rnd(31)
us, vs = [-0.98, -0.72, -0.5, -0.24, 0.02, 0.26, 0.5, 0.74, 0.96], [0, 0.05, 0.36, 0.7, 1]
jag = {(i, j): (r(0, 0.04) if i % 2 else r(-0.2, -0.12)) for i in range(9) for j in range(5)}
ice(us, vs, lambda u, y: (0.8 if abs(u) > 0.9 else lerp(1.4, 1.2, y) + jag[us.index(u), vs.index(y)]), seed=7)

# --- the ceiling ------------------------------------------------------------------------------------------------------------------------
K.part('beam', (1, 0.0))
K.poly('WardJoist', [(0, 0, -0.32), (1, 0, -0.32), (1, -0.62, -0.26), (0, -0.62, -0.26)])
K.poly('WardJoist', [(0, 0, 0.32), (1, 0, 0.32), (1, -0.62, 0.26), (0, -0.62, 0.26)])
K.poly('WardDark', [(0, -0.62, -0.26), (1, -0.62, -0.26), (1, -0.62, 0.26), (0, -0.62, 0.26)])
K.part('beam_low', (1, 0.0))
K.box('WardJoist', 0, -0.24, -0.2, 1, 0, 0.2)
K.part('boss')
K.box('WardDark', -0.44, -0.7, -0.44, 0.44, 0, 0.44)
seal('MetalSilver', 0, 0, 0.34, -0.712, lie=True, n=10)
# Ice hung from a break over it, 1 m round, up to 1 long.
K.part('hanging', (1, 0.0))
r = rnd(5)
for k in range(11):
    a, q = k * 2.4, 0.86 * math.sqrt((k + 0.4) / 11)
    icicle(q * math.cos(a), 0.0, q * math.sin(a), r(0.13, 0.24), lerp(1.0, 0.35, q) * r(0.75, 1), 'IcePale' if k % 3 else 'IceDeep', 5)
n = 9
rim = [(r(0.86, 1.12) * math.cos(TAU * k / n), r(0.86, 1.12) * math.sin(TAU * k / n)) for k in range(n)]
for k in range(n):
    (a, b), (c, d) = rim[k], rim[(k + 1) % n]
    K.poly('IceSnow', [(a, -0.01, b), (c, -0.01, d), (c * 0.6, -0.12, d * 0.6), (a * 0.6, -0.12, b * 0.6)])
    K.poly('IcePale', [(a * 0.6, -0.12, b * 0.6), (c * 0.6, -0.12, d * 0.6), (0, -0.16, 0)])
# A break in the ceiling: black beyond it, its stones hanging in round it; and one with the sky's green light in it.
for name, glow in (('broken', 'GlowVoid'), ('aurora', 'GlowAurora')):
    K.part(name)
    r = rnd(9)
    n = 10
    pts = [(r(0.8, 1.1) * math.cos(TAU * k / n), r(0.8, 1.1) * math.sin(TAU * k / n)) for k in range(n)]
    K.poly('GlowVoid', [(x, -0.02, z) for x, z in pts])
    if glow == 'GlowAurora':
        for t in range(3):
            # A curtain of light: a bright hem, and its rays going out behind it.
            band = [(-0.74 + 0.124 * k, (t - 1) * 0.46 + 0.1 * math.sin(k * 0.62 + 1.7 * t)) for k in range(13)]
            for k, ((x0, z0), (x1, z1)) in enumerate(zip(band, band[1:])):
                end = math.sin(math.pi * (k + 0.5) / 12)
                a, b = 0, 0.05 * end
                for m, w in (('GlowAurora', 0.035), ('GlowAuroraMid', 0.1), ('GlowAuroraFar', 0.13 + 0.07 * (k % 3))):
                    c = b + w * end
                    if z0 + c < 0.78:
                        K.poly(m, [(x0, -0.03, z0 + b), (x1, -0.03, z1 + b), (x1, -0.03, z1 + c), (x0, -0.03, z0 + c)])
                    b = c
        for k in range(26):
            a, q = k * 2.4, 0.76 * math.sqrt((k + 0.5) / 26)
            x, z, w = q * math.cos(a), q * math.sin(a), 0.004 + 0.003 * (k % 3)
            K.poly('GlowStar', [(x - w, -0.026, z), (x, -0.026, z - w), (x + w, -0.026, z), (x, -0.026, z + w)])
    for k in range(n):
        (a, b), (c, d) = pts[k], pts[(k + 1) % n]
        o, dip = r(1.12, 1.3), r(0.1, 0.34)
        K.hexa('WardJoist', [(a, -0.0, b), (c, -0.0, d), (c * o, 0, d * o), (a * o, 0, b * o), (a * 0.96, -dip, b * 0.96), (c * 0.96, -dip * 0.7, d * 0.96), (c * o, -0.08, d * o), (a * o, -0.08, b * o)])

# --- ledges, stairs, galleries, rails ---------------------------------------------------------------------------------------------------
K.part('nosing', *ENDS)
profile('WardLip', [(0.025, -0.34), (0.03, 0.05), (-0.02, 0.09), (-0.17, 0.07), (-0.17, 0)])
K.part('ledgeface', BACK, FOOT, (1, 1.0))
K.poly('WardSlab', [(0, 0, 0.26), (1, 0, 0.26), (1, 1, 0.05), (0, 1, 0.05)])
K.part('ledgeslot', BACK, FOOT)
K.poly('WardDark', [(-0.07, 0, 0.275), (0.07, 0, 0.275), (0.07, 1, 0.065), (-0.07, 1, 0.065)])
K.part('ledgeice', BACK)
r = rnd(14)
us, vs = [0, 0.2, 0.42, 0.6, 0.84, 1.02, 1.24, 1.42, 1.6], [0, 0.5, 1]
jag = {(u, v): (r(0.08, 0.13) if us.index(u) % 2 else r(0.0, 0.04)) for u in us for v in vs}
ice(us, vs, lambda u, y: (0 if u in (0, 1.6) else lerp(0.3, 0.1, y) + jag[u, y]), seed=3)
K.part('cheek')
K.hexa('WardLip', [(0, -0.12, -0.1), (1, -0.12, -0.1), (1, -0.12, 0.07), (0, -0.12, 0.07), (0, 0.2, -0.1), (1, 0.2, -0.1), (1, 0.2, 0.07), (0, 0.2, 0.07)])
K.part('tread')
K.poly('WardLip', [(-0.5, 0, 0), (0.5, 0, 0), (0.5, 0, 0.3), (-0.5, 0, 0.3)])
K.part('treadfrost')
for s in (-1, 1):
    K.poly('IceSnow', [(s * 0.5, 0, 0), (s * 0.22, 0, 0.5), (s * 0.3, 0, 1), (s * 0.5, 0, 1)])
K.part('deckbeam')
K.hexa('WardJoist', [(0, -0.62, -0.2), (1, -0.62, -0.2), (1, -0.62, 0.08), (0, -0.62, 0.08), (0, -0.04, -0.2), (1, -0.04, -0.2), (1, -0.04, 0.12), (0, -0.04, 0.12)])
K.poly('WardLip', [(0, 0.02, -0.2), (1, 0.02, -0.2), (1, 0.02, 0.13), (0, 0.02, 0.13)])
K.poly('WardLip', [(0, 0.02, 0.13), (1, 0.02, 0.13), (1, -0.06, 0.13), (0, -0.06, 0.13)])
K.part('deckbracket')
K.hexa('MetalIron', [(-0.06, -0.62, -0.7), (0.06, -0.62, -0.7), (0.06, -0.62, 0.02), (-0.06, -0.62, 0.02), (-0.06, -0.5, -0.7), (0.06, -0.5, -0.7), (0.06, -0.5, 0.05), (-0.06, -0.5, 0.05)])
K.part('deckice')
r = rnd(41)
for k in range(5):
    icicle(0.1 + 0.2 * k, -0.6, 0.02, r(0.04, 0.07), r(0.12, 0.38), n=4)
K.part('coping', *ENDS)
profile('MetalIron', [(-0.02, -0.15), (0.05, -0.12), (0.07, 0), (0.05, 0.12), (-0.02, 0.15)])
K.part('coping_low', *ENDS)
profile('WardLip', [(-0.05, -0.38), (0.05, -0.36), (0.09, 0), (0.05, 0.36), (-0.05, 0.38)])
K.part('railchain')
for s in (-1, 1):
    K.tube('MetalEdge', [(t, -0.22 - 0.24 * math.sin(math.pi * t), s * 0.14) for t in (0, 0.25, 0.5, 0.75, 1)], 0.032, n=3)
K.part('newel_shaft', FOOT)
K.hexa('MetalIron', [(-0.17, 0, -0.17), (0.17, 0, -0.17), (0.17, 0, 0.17), (-0.17, 0, 0.17), (-0.13, 1, -0.13), (0.13, 1, -0.13), (0.13, 1, 0.13), (-0.13, 1, 0.13)])
K.part('newel_cap')
K.lathe('MetalIron', 0, 0, [(0.19, 0), (0.19, 0.08), (0.0, 0.3)], n=4)
K.part('post_shaft', FOOT)
K.hexa('WardSlab', [(-0.4, 0, -0.4), (0.4, 0, -0.4), (0.4, 0, 0.4), (-0.4, 0, 0.4), (-0.32, 1, -0.32), (0.32, 1, -0.32), (0.32, 1, 0.32), (-0.32, 1, 0.32)])
K.part('post_cap')
K.lathe('WardLip', 0, 0, [(0.5, 0), (0.5, 0.1), (0.3, 0.24)], n=4)

# --- black water's edge -----------------------------------------------------------------------------------------------------------------
# A shelf of pale ice round the water, flush with the floor, broken along the drop; under its lip a line that is always lit.
K.part('kerb')
teeth = [(0, 0.03), (0.17, 0.11), (0.3, 0.02), (0.52, 0.13), (0.7, 0.05), (0.86, 0.12), (1, 0.03)]
inner = [(0, -0.44), (0.17, -0.5), (0.3, -0.4), (0.52, -0.5), (0.7, -0.38), (0.86, -0.48), (1, -0.44)]
for (a, d0), (b, d1), (_, e0), (_, e1) in zip(teeth, teeth[1:], inner, inner[1:]):
    K.poly('IceRim', [(a, 0.012, e0), (b, 0.012, e1), (b, 0.05, d1), (a, 0.05, d0)])
    K.poly('IcePale', [(a, 0.05, d0), (b, 0.05, d1), (b, -0.12, d1 - 0.03), (a, -0.12, d0 - 0.03)])
K.part('kerbinside')
K.poly('GlowRim', [(0, -0.13, 0.035), (1, -0.13, 0.035), (1, -0.21, 0.035), (0, -0.21, 0.035)])
K.poly('IceDeep', [(0, -0.21, 0.03), (1, -0.21, 0.03), (1, -0.62, 0.02), (0, -0.62, 0.02)])

# --- ice --------------------------------------------------------------------------------------------------------------------------------
def fall(name, seed, w, swell):
    """A frozen fall in upright folds, its body and its head each 1 high: the body (to 3.2 m) at most 0.44 out, the head (from there to the ceiling) out to `swell`."""
    r = rnd(seed)
    n = 2 * round(w / 0.52) + 1
    us = [lerp(-w / 2, w / 2, k / (n - 1)) + (r(-0.05, 0.05) if 0 < k < n - 1 else 0) for k in range(n)]
    side = [1 - abs(2 * k / (n - 1) - 1) ** 4 for k in range(n)]
    fold = [r(0.0, 0.06) if k % 2 else r(0.15, 0.24) for k in range(n)]
    top = [max(0, (0.43 - f) * s) for f, s in zip(fold, side)]
    K.part(name, BACK, FOOT)
    body = {}
    for k in range(n):
        for v in (0, 0.08, 0.5, 1):
            body[us[k], v] = top[k] if v == 1 else max(0, min(0.45, (0.44 - fold[k]) * side[k] + (0.05 if v == 0 and side[k] > 0.2 else r(-0.03, 0.02) * (side[k] > 0))))
    ice(us, [0, 0.08, 0.5, 1], lambda u, y: body[u, y], seed=seed)
    if swell is None:
        return
    K.part(name.replace('fall', 'fallhead'), BACK)
    head = {(us[k], v): lerp(top[k], (swell - 2 * fold[k]) * side[k], v ** 1.6) for k in range(n) for v in (0, 0.5, 1)}
    ice(us, [0, 0.5, 1], lambda u, y: head[u, y], seed=seed)
    for k in range(3):
        icicle(us[2 * k + 1], 0.12, 0.42, 0.08, 0.1, n=4)


fall('fall_a', 11, 2.5, 0.95)
fall('fall_b', 12, 1.9, 0.75)
fall('fall_c', 13, 3.2, 1.1)
fall('fall_low', 14, 2.0, None)


def rime(name, seed, w, tops):
    """Ice grown up a stone from its foot, 3.2 m high at most, close to its lean."""
    K.part(name)
    r = rnd(seed)
    us = [lerp(-w / 2, w / 2, k / (len(tops) - 1)) for k in range(len(tops))]
    ys = [0, 0.5, 1.2, 1.9, 2.6, 3.15]
    push = {(u, y): min(0.45, lean(y) + r(0.02, 0.07)) for u in us for y in ys}
    for i in range(len(us) - 1):
        for j in range(len(ys) - 1):
            c = [(us[i], ys[j]), (us[i + 1], ys[j]), (us[i + 1], ys[j + 1]), (us[i], ys[j + 1])]
            cut = [(u, min(y, tops[us.index(u)])) for u, y in c]
            if cut[2][1] <= cut[1][1] + 1e-6 and cut[3][1] <= cut[0][1] + 1e-6:
                continue
            m = 'IcePale' if i % 2 else ('IceDeep' if r(0, 1) < 0.3 else 'IceMid')
            at = [(u, y, min(0.45, lean(y) + (push[u, y] - lean(y) if (u, y) in push else 0.03))) for u, y in cut]
            K.poly(m, [at[0], at[1], at[2]])
            K.poly(m, [at[0], at[2], at[3]])


rime('rime_a', 21, 2.0, [1.0, 2.2, 1.7, 2.8, 2.3, 3.1, 2.5, 2.7, 1.4])
rime('rime_b', 22, 1.4, [1.9, 2.4, 1.5, 1.9, 1.1, 0.8])
rime('rime_c', 23, 2.6, [0.5, 1.1, 0.8, 1.6, 1.3, 2.3, 1.9, 2.8, 2.2, 1.3, 1.6, 0.7])


def glaze(name, seed, w, feet):
    """Ice run down a stone from its head, 3.2 m up, and stopped short of the floor at ragged heights."""
    K.part(name)
    r = rnd(seed)
    n = len(feet)
    us = [lerp(-w / 2, w / 2, k / (n - 1)) for k in range(n)]
    out = {}
    for i in range(n):
        for q in (0, 0.5, 1):
            y = lerp(3.18, feet[i], q)
            d = 0.01 if q == 1 else (0.1 if i % 2 else 0.045) + r(0, 0.03)
            out[i, q] = (us[i], y, min(0.45, lean(y) + d))
    for i in range(n - 1):
        m = 'IcePale' if i % 2 else ('IceDeep' if r(0, 1) < 0.3 else 'IceMid')
        for a, b in ((0, 0.5), (0.5, 1)):
            K.poly(m, [out[i, b], out[i + 1, b], out[i + 1, a]])
            K.poly(m, [out[i, b], out[i + 1, a], out[i, a]])


glaze('glaze_a', 25, 2.0, [2.4, 1.2, 1.7, 0.5, 1.0, 0.25, 1.4, 0.9, 2.2])
glaze('glaze_b', 26, 1.6, [1.3, 0.6, 1.5, 1.1, 2.1, 1.6, 2.6])
glaze('glaze_c', 27, 2.6, [2.7, 2.0, 2.3, 1.3, 1.8, 0.7, 1.2, 0.4, 0.9, 1.7, 1.3])
K.part('icicles')
r = rnd(24)
for k in range(8):
    icicle(-0.6 + 0.17 * k, 0, r(0.16, 0.42), r(0.05, 0.1), r(0.3, 1.15) * (1 if k % 3 else 0.6), 'IcePale' if k % 4 else 'IceDeep', 4)
K.part('icicles_low')
for k in range(7):
    icicle(-0.55 + 0.18 * k, 0, r(0.06, 0.2), r(0.03, 0.06), r(0.12, 0.42), n=4)
# Snow lying along a wall's foot, 1 long, and in patches; ice frozen flat, pale and dull.
K.part('snow_edge')
e = [0.72, 0.95, 0.8, 1.02, 0.72]
for k in range(4):
    a, b = k / 4, (k + 1) / 4
    K.poly('IceSnow', [(a, 0.055, 0.3), (b, 0.055, 0.3), (b, 0.03, e[k + 1] - 0.2), (a, 0.03, e[k] - 0.2)])
    K.poly('IceDirt', [(a, 0.03, e[k] - 0.2), (b, 0.03, e[k + 1] - 0.2), (b, 0.012, e[k + 1]), (a, 0.012, e[k])])
for name, seed, m in (('snow_patch', 51, 'IceSnow'), ('ice_patch', 52, 'IceMid')):
    K.part(name)
    r = rnd(seed)
    n = 18
    lobes = [(r(0, TAU), r(0.05, 0.13), k) for k in (2, 3, 5)]
    rim = [0.8 + sum(s * math.sin(q * TAU * k / n + a) for a, s, q in lobes) + r(-0.05, 0.05) for k in range(n)]
    at = lambda k, q, y: (min(1, rim[k % n]) * q * math.cos(TAU * k / n), y, min(1, rim[k % n]) * q * math.sin(TAU * k / n))
    for k in range(n):
        a, b = 0.72 + 0.14 * math.sin(k * 2.1), 0.72 + 0.14 * math.sin((k + 1) % n * 2.1)
        K.poly('IceDirt', [at(k, 1, 0.012), at(k + 1, 1, 0.012), at(k + 1, b, 0.034), at(k, a, 0.034)])
        K.poly(m, [at(k, a, 0.034), at(k + 1, b, 0.034), (0, 0.055, 0)])

# --- the floor --------------------------------------------------------------------------------------------------------------------------
K.part('floorseal')
seal('MetalWorn', 0, 0, 1, 0.022, lie=True, n=24, spokes=6, thin=0.5)
K.part('floorseal_broken')
seal('GlowSeal', 0, 0, 1, 0.022, lie=True, n=24, spokes=5, gap=(3, 4, 11, 17), thin=0.45)
r = rnd(71)
for k in range(6):
    a = TAU * k / 6 + 0.3
    p, q = (0.2 * math.cos(a), 0.2 * math.sin(a)), (1.25 * math.cos(a + 0.12), 1.25 * math.sin(a + 0.12))
    m = (lerp(p[0], q[0], 0.5) + r(-0.09, 0.09), lerp(p[1], q[1], 0.5) + r(-0.09, 0.09))
    for (x0, z0), (x1, z1), w0, w1 in ((p, m, 0.035, 0.05), (m, q, 0.05, 0.0)):
        nx, nz = -(z1 - z0), x1 - x0
        l = math.hypot(nx, nz)
        nx, nz = nx / l, nz / l
        K.poly('GlowSeal', [(x0 - nx * w0, 0.026, z0 - nz * w0), (x0 + nx * w0, 0.026, z0 + nz * w0), (x1 + nx * w1 * 0.9 + nx * 0.004, 0.026, z1 + nz * w1), (x1 - nx * w1 - nx * 0.004, 0.026, z1 - nz * w1)])
K.part('shaftrings')
for q, m in ((1.12, 'MetalSilver'), (1.3, 'GlowSeal'), (1.48, 'MetalSilver')):
    ring(m, 0, 0, q * 1.0, q * 1.04, 0.022, n=28, lie=True)
for k in range(12):
    a = TAU * k / 12
    c, s = math.cos(a), math.sin(a)
    K.poly('MetalSilver', [(c * 1.16 - s * 0.02, 0.022, s * 1.16 + c * 0.02), (c * 1.16 + s * 0.02, 0.022, s * 1.16 - c * 0.02), (c * 1.46 + s * 0.02, 0.022, s * 1.46 - c * 0.02), (c * 1.46 - s * 0.02, 0.022, s * 1.46 + c * 0.02)])

# --- lamps ------------------------------------------------------------------------------------------------------------------------------
def lantern(s, long):
    for x in (-1, 1):
        for z in (-1, 1):
            K.box('MetalIron', x * 0.2 * s - 0.03 * s, 0.1 * s, z * 0.2 * s - 0.03 * s, x * 0.2 * s + 0.03 * s, 0.72 * s, z * 0.2 * s + 0.03 * s)
    K.box('MetalIron', -0.26 * s, 0, -0.26 * s, 0.26 * s, 0.1 * s, 0.26 * s)
    K.lathe('MetalIron', 0, 0, [(0.4 * s, 0.72 * s), (0.36 * s, 0.8 * s), (0.08 * s, 1.0 * s)], n=4)
    K.lathe('GlowFlame', 0, 0, [(0.11 * s, 0.12 * s), (0.15 * s, 0.3 * s), (0, 0.62 * s)], n=5)
    K.lathe('IcePale', 0, 0, [(0, -long * s), (0.09 * s, 0.0)], n=4, caps=False)


K.part('lantern')
lantern(1.15, 0.28)
K.part('lantern_small')
lantern(0.72, 0.16)
K.part('chain', FOOT, (1, 1.0))
for a, b in ((0.035, 0.012), (0.012, 0.035)):
    K.box('MetalIron', -a, 0, -b, a, 1, b)

# --- what stands in a bay between two stones, and what hangs there ----------------------------------------------------------------------
def figure(mat, u, y0, h, w, d, bow=0.0, robe=1.0):
    """A hooded warden, seen dark: robe, shoulders, a hood with nothing in it."""
    e = 0.012
    flat(mat, [(u - w * 0.62 * robe, y0), (u + w * 0.62 * robe, y0), (u + w * 0.5, y0 + h * 0.62), (u + w * 0.36, y0 + h * 0.8), (u - w * 0.36, y0 + h * 0.8), (u - w * 0.5, y0 + h * 0.62)], d)
    top = y0 + h
    flat(mat, [(u - w * 0.26 + bow, y0 + h * 0.76), (u + w * 0.26 + bow, y0 + h * 0.76), (u + w * 0.24 + bow, y0 + h * 0.92), (u + bow, top), (u - w * 0.24 + bow, y0 + h * 0.92)], d + e)
    flat('GlowVoid', [(u - w * 0.13 + bow, y0 + h * 0.8), (u + w * 0.13 + bow, y0 + h * 0.8), (u + w * 0.11 + bow, y0 + h * 0.9), (u + bow, y0 + h * 0.94), (u - w * 0.11 + bow, y0 + h * 0.9)], d + 2 * e)
    for s in (-1, 1):
        strip('ClothRobe', (u + s * w * 0.16, y0 + 0.05), (u + s * w * 0.1, y0 + h * 0.7), 0.05, d + e)


def frozen(name, seed, w, h, draw):
    """Someone in the ice: a dark shape, and pale facets over it and round it. Opaque: the ice is drawn as the frame it is seen through."""
    K.part(name, BACK, FOOT)
    r = rnd(seed)
    # The block: its sides and a blue heart the shape stands against.
    outer = [(-w / 2, 0), (w / 2, 0), (w * 0.53, h * 0.34), (w * 0.42, h * 0.72), (w * 0.2, h), (-w * 0.24, h * 0.97), (-w * 0.45, h * 0.7), (-w * 0.52, h * 0.3)]
    front = [(u * 0.86, max(0, (y - h * 0.5) * 0.93 + h * 0.5) if y > 0 else 0) for u, y in outer]
    for k in range(8):
        j = (k + 1) % 8
        K.poly('IceDeep' if k % 3 == 1 else 'IcePale', [(*outer[k], 0), (*outer[j], 0), (*front[j], 0.38), (*front[k], 0.38)])
    flat('IceDeep', front, 0.38)
    draw(0.39)
    # Facets that cross it: shards lying over the edges of the shape.
    for k in range(9):
        a = k % 8
        j = (a + 1) % 8
        p, q = front[a], front[j]
        t = r(0.22, 0.5)
        m = (lerp((p[0] + q[0]) / 2, 0, t), lerp((p[1] + q[1]) / 2, h * 0.5, t))
        flat('IcePale' if k % 4 else 'IceRim', [p, q, m], 0.425 if k % 2 else 0.435)


frozen('warden_a', 81, 1.5, 2.75, lambda d: (figure('ClothShade', 0, 0.12, 2.1, 0.8, d), strip('MetalSilver', (0.5, 0.2), (0.46, 2.3), 0.05, d + 0.03)))
frozen('warden_b', 82, 1.6, 2.2, lambda d: (figure('ClothShade', -0.08, 0.1, 1.45, 0.95, d, 0.1, 1.15), strip('ClothShade', (0.2, 0.95), (0.55, 1.5), 0.13, d)))
frozen('warden_c', 83, 1.45, 2.9, lambda d: (figure('ClothShade', 0, 0.1, 2.0, 0.75, d), strip('ClothShade', (0.24, 1.5), (0.42, 2.35), 0.14, d), strip('ClothShade', (-0.24, 1.5), (-0.44, 2.2), 0.14, d)))
frozen('inmate', 84, 1.3, 2.3, lambda d: (figure('ClothShade', 0, 0.1, 1.7, 0.6, d), strip('MetalIron', (-0.5, 1.05), (0.5, 1.05), 0.07, d + 0.03)))

K.part('sealstone', BACK, FOOT)
slant('WardDark', -0.7, 0.7, 0, 2.7, 0.44, 0.24, 0.0, 0.16)
face = lambda y: lerp(0.44, 0.24, y / 2.7) + 0.012
seal('MetalSilver', 0, 1.75, 0.44, face, n=12)
for y, w in ((0.5, 0.42), (0.72, 0.3), (0.94, 0.36)):
    strip('MetalSilver', (-w, y), (w, y), 0.05, face(y))
K.part('wallchain')
for s, sag in ((1, 0.5), (1, 0.8)):
    pts = [(lerp(-0.9, 0.9, t), 2.95 - sag * math.sin(math.pi * t), 0.16) for t in [k / 6 for k in range(7)]]
    K.tube('MetalIron', pts, 0.045, n=4)
for s in (-1, 1):
    K.box('MetalEdge', s * 0.9 - 0.09, 2.84, 0, s * 0.9 + 0.09, 3.06, 0.2)

K.part('halberds', BACK, FOOT)
box('WardDark', -0.95, 0, 0, 0.95, 0.24, 0.4)
box('MetalIron', -0.95, 1.5, 0.05, 0.95, 1.58, 0.26)
for k in range(5):
    u = -0.74 + 0.37 * k
    box('ClothTimber', u - 0.025, 0.24, 0.14, u + 0.025, 2.5, 0.19)
    flat('MetalEdge', [(u - 0.03, 2.05), (u + 0.24, 1.92), (u + 0.28, 2.32), (u - 0.03, 2.24)], 0.2)
    flat('MetalEdge', [(u - 0.05, 2.45), (u + 0.05, 2.45), (u, 2.95)], 0.2)
K.part('towershields', BACK, FOOT)
for u, y, m in ((-0.56, 0, 'MetalIron'), (0.1, 0, 'ClothBlue'), (0.7, 0, 'MetalIron')):
    pts = [(u - 0.31, y), (u + 0.31, y), (u + 0.33, y + 1.45), (u, y + 1.68), (u - 0.33, y + 1.45)]
    K.poly(m, [(a, b, lerp(0.42, 0.2, b / 1.7)) for a, b in pts])
    for p, q in zip(pts, pts[1:] + pts[:1]):
        K.poly('MetalEdge', [(p[0], p[1], lerp(0.42, 0.2, p[1] / 1.7) + 0.008), (q[0], q[1], lerp(0.42, 0.2, q[1] / 1.7) + 0.008), (lerp(q[0], u, 0.16), lerp(q[1], 0.8, 0.07), lerp(0.42, 0.2, q[1] / 1.7) + 0.01), (lerp(p[0], u, 0.16), lerp(p[1], 0.8, 0.07), lerp(0.42, 0.2, p[1] / 1.7) + 0.01)])
    ring('MetalSilver', u, 0.95, 0.12, 0.18, lambda v: lerp(0.42, 0.2, v / 1.7) + 0.014, 8)


def mask(u, y, s, d, mat='MetalSilver'):
    flat(mat, [(u - 0.2 * s, y + 0.26 * s), (u - 0.17 * s, y - 0.12 * s), (u, y - 0.34 * s), (u + 0.17 * s, y - 0.12 * s), (u + 0.2 * s, y + 0.26 * s), (u, y + 0.34 * s)], d)
    for q in (-1, 1):
        flat('GlowVoid', [(u + q * 0.05 * s, y + 0.05 * s), (u + q * 0.15 * s, y + 0.09 * s), (u + q * 0.13 * s, y + 0.0)], d + 0.012)
    flat('GlowVoid', [(u - 0.014 * s, y - 0.25 * s), (u + 0.014 * s, y - 0.25 * s), (u + 0.014 * s, y - 0.06 * s), (u - 0.014 * s, y - 0.06 * s)], d + 0.012)


K.part('masks')
for j, y in enumerate((1.5, 2.2, 2.9)):
    box('MetalIron', -0.85, y + 0.38, 0, 0.85, y + 0.43, 0.1)
    for k in range(4 - j % 2):
        mask((k - (3 - j % 2) / 2) * 0.48, y, 1, 0.1, ('MetalSilver', 'MetalEdge', 'WardRelic')[(j + k) % 3])
K.part('tabletrack', BACK, FOOT)
for u in (-0.95, 0.95):
    box('WardDark', u - 0.06, 0, 0, u + 0.06, 2.7, 0.42)
r = rnd(91)
for y in (0.12, 0.98, 1.84, 2.62):
    box('WardDark', -0.9, y - 0.06, 0, 0.9, y, 0.42)
for j, y in enumerate((0.12, 0.98, 1.84)):
    u = -0.86
    while u < 0.74:
        w = r(0.09, 0.16)
        h = r(0.5, 0.74)
        if r(0, 1) < 0.86:
            box(('WardLip', 'WardRelic', 'WardSlab')[int(r(0, 2.99))], u, y, 0.06, u + w, y + h, r(0.26, 0.38))
        u += w + r(0.01, 0.05)
K.part('desk', BACK, FOOT)
for u in (-0.6, 0.6):
    box('WardDark', u - 0.07, 0, 0.04, u + 0.07, 0.95, 0.4)
K.hexa('WardSlab', [(-0.75, 0.92, 0.0), (0.75, 0.92, 0.0), (0.75, 0.86, 0.45), (-0.75, 0.86, 0.45), (-0.75, 1.3, 0.0), (0.75, 1.3, 0.0), (0.75, 0.95, 0.45), (-0.75, 0.95, 0.45)])
for u, m in ((-0.35, 'WardLip'), (0.22, 'IcePale')):
    K.poly(m, [(u - 0.2, 1.0, 0.41), (u + 0.2, 1.0, 0.41), (u + 0.2, 1.27, 0.06), (u - 0.2, 1.27, 0.06)])
K.lathe('MetalIron', 0.58, 0.16, [(0.07, 1.2), (0.09, 1.3), (0.05, 1.36)], n=5)
K.part('cellbars', BACK, FOOT)
flat('GlowVoid', [(-0.85, 0.1), (0.85, 0.1), (0.85, 2.75), (-0.85, 2.75)], 0.03)
box('WardSlab', -1.0, 0, 0, -0.8, 2.95, 0.42), box('WardSlab', 0.8, 0, 0, 1.0, 2.95, 0.42), box('WardSlab', -1.0, 2.7, 0, 1.0, 3.05, 0.42), box('WardDark', -0.8, 0, 0, 0.8, 0.16, 0.4)
figure('ClothRobe', 0.18, 0.16, 1.5, 0.6, 0.06)
for k in range(6):
    box('MetalIron', -0.7 + 0.28 * k - 0.035, 0.16, 0.28, -0.7 + 0.28 * k + 0.035, 2.7, 0.35)
for y in (0.9, 1.9):
    box('MetalIron', -0.8, y, 0.27, 0.8, y + 0.08, 0.36)
for k in range(4):
    icicle(-0.5 + 0.34 * k, 2.7, 0.36, 0.05, 0.2 + 0.1 * (k % 2), n=4)


def bell(u, y, s, d=0.25):
    K.lathe('MetalIron', u, d, [(0.24 * s, y - 0.6 * s), (0.17 * s, y - 0.42 * s), (0.13 * s, y - 0.12 * s), (0.05 * s, y)], n=7)
    K.lathe('MetalSilver', u, d, [(0.2 * s, y - 0.48 * s), (0.18 * s, y - 0.42 * s)], n=7, caps=False)
    K.lathe('MetalEdge', u, d, [(0.04 * s, y - 0.7 * s), (0.04 * s, y - 0.58 * s)], n=4)


K.part('bells')
box('ClothTimber', -0.95, 2.95, 0.12, 0.95, 3.1, 0.34)
for k, s in enumerate((0.62, 0.8, 1.0, 0.72)):
    bell(-0.68 + 0.45 * k, 2.93, s * 0.95, 0.23)
K.part('kneeler', BACK, FOOT)
box('WardSlab', -0.7, 0, 0, 0.7, 0.34, 0.45), box('WardLip', -0.72, 0.34, 0, 0.72, 0.4, 0.45), box('ClothBlue', -0.5, 0.4, 0.05, 0.5, 0.46, 0.4)
slant('WardDark', -0.34, 0.34, 0.4, 1.35, 0.16, 0.1)
for u in (-0.55, 0.55):
    K.lathe('Bone', u, 0.2, [(0.05, 0.4), (0.045, 0.62)], n=5)
    K.lathe('IceSnow', u, 0.2, [(0.06, 0.6), (0.0, 0.7)], n=5)
K.part('crates', BACK, FOOT)
for u, y, w, h in ((-0.5, 0, 0.82, 0.72), (0.38, 0, 0.7, 0.6), (-0.3, 0.72, 0.6, 0.5)):
    box('ClothPlank', u - w / 2, y, 0.02, u + w / 2, y + h, 0.42)
    for v in (y + 0.08, y + h - 0.14):
        strip('ClothTimber', (u - w / 2, v + 0.03), (u + w / 2, v + 0.03), 0.08, 0.43)
    K.poly('IceSnow', [(u - w / 2, y + h + 0.03, 0.02), (u + w / 2, y + h + 0.03, 0.02), (u + w / 2 - 0.06, y + h + 0.02, 0.43), (u - w / 2 + 0.05, y + h + 0.02, 0.43)])
K.part('barrels', BACK, FOOT)
for u, y in ((-0.5, 0), (0.0, 0), (0.5, 0), (-0.25, 0.78), (0.25, 0.78)):
    K.lathe('ClothPlank', u, 0.22, [(0.17, y), (0.22, y + 0.38), (0.17, y + 0.76)], n=8)
    K.lathe('MetalIron', u, 0.22, [(0.215, y + 0.18), (0.225, y + 0.25)], n=8, caps=False)
    K.lathe('IceSnow', u, 0.22, [(0.17, y + 0.76), (0.0, y + 0.82)], n=8, caps=False)
K.part('carcass')
box('MetalIron', -0.9, 3.0, 0.14, 0.9, 3.08, 0.24)
for u, l in ((-0.55, 1.35), (0.05, 1.5), (0.6, 1.2)):
    box('MetalEdge', u - 0.02, 2.78, 0.17, u + 0.02, 3.0, 0.21)
    K.lathe('ClothFlesh', u, 0.22, [(0.05, 2.8 - l), (0.15, 2.8 - l * 0.8), (0.2, 2.8 - l * 0.45), (0.12, 2.8 - 0.2), (0.05, 2.8)], n=6)
    for k in range(3):
        strip('Bone', (u - 0.12, 2.8 - l * (0.36 + 0.12 * k)), (u + 0.12, 2.8 - l * (0.38 + 0.12 * k)), 0.035, 0.425)
    icicle(u, 2.8 - l + 0.05, 0.22, 0.05, 0.22, n=4)
K.part('basin', BACK, FOOT)
K.hexa('WardSlab', [(-0.45, 0, 0), (0.45, 0, 0), (0.45, 0, 0.3), (-0.45, 0, 0.3), (-0.8, 0.95, 0), (0.8, 0.95, 0), (0.8, 0.95, 0.45), (-0.8, 0.95, 0.45)])
box('WardLip', -0.84, 0.9, 0, 0.84, 1.0, 0.45)
flat('WardDark', [(-0.3, 1.8), (0.3, 1.8), (0.3, 2.4), (0, 2.6), (-0.3, 2.4)], 0.1)
K.sheet('IcePale', ident, [-0.24, -0.08, 0.08, 0.24], [1.0, 1.4, 1.8, 2.15], lambda u, y: 0.34 - 0.3 * (y - 1) / 1.15 + 0.06 * math.cos(u * 14))
K.poly('IcePale', [(-0.7, 1.02, 0.04), (0.7, 1.02, 0.04), (0.7, 1.02, 0.4), (-0.7, 1.02, 0.4)])
K.part('paleslabs', BACK)
for j in range(3):
    for k in range(4):
        u, y = -0.9 + 0.45 * k, 0.3 + 0.75 * j
        if (j, k) != (2, 3):
            box('WardLip', u + 0.02, y, 0, u + 0.43, y + 0.72, 0.09)
K.part('hooks')
box('ClothTimber', -0.85, 2.6, 0, 0.85, 2.74, 0.1)
for k in range(5):
    u = -0.68 + 0.34 * k
    K.tube('MetalEdge', [(u, 2.62, 0.12), (u, 2.2 - 0.12 * (k % 3), 0.12), (u + 0.1, 2.05 - 0.12 * (k % 3), 0.16), (u + 0.16, 2.2 - 0.12 * (k % 3), 0.14)], [0.025, 0.025, 0.025, 0.0], n=3)
K.part('keys')
box('MetalIron', -0.8, 2.82, 0, 0.8, 2.92, 0.12)
for k in range(4):
    u, l = -0.57 + 0.38 * k, (0.95, 1.2, 0.8, 1.05)[k]
    m = 'MetalSilver' if k % 2 else 'MetalEdge'
    ring(m, u, 2.66, 0.08, 0.13, 0.09, 8)
    strip(m, (u, 2.55), (u, 2.55 - l), 0.05, 0.09)
    for q in (0.03, 0.14):
        strip(m, (u, 2.55 - l + q), (u + 0.15, 2.55 - l + q), 0.05, 0.09)
K.part('winch', BACK, FOOT)
for u in (-0.6, 0.6):
    slant('WardDark', u - 0.12, u + 0.12, 0, 1.5, 0.44, 0.3)
K.tube('ClothTimber', [(-0.55, 1.05, 0.2), (0.55, 1.05, 0.2)], 0.17, n=7)
for k in range(5):
    K.tube('MetalIron', [(-0.4 + 0.2 * k, 1.05 + 0.22 * math.cos(a), 0.2 + 0.19 * math.sin(a)) for a in (0, 1.57, 3.14, 4.7, 6.28)], 0.035, n=3)
K.tube('MetalIron', [(0.1, 1.25, 0.14), (0.1, 3.1, 0.1)], 0.04, n=4)
# The round door of a gate, frozen half open: 3 m across on its wall.
K.part('sealdoor', BACK)
c = 1.5
n = 18
edge = [(1.48 * math.cos(TAU * k / n), c + 1.48 * math.sin(TAU * k / n)) for k in range(n)]
flat('MetalIron', edge, 0.34)
for k in range(n):
    a, b = edge[k], edge[(k + 1) % n]
    K.poly('WardDark', [(*a, 0), (*b, 0), (*b, 0.34), (*a, 0.34)])
seal('MetalSilver', 0, c, 1.32, 0.35, n=18, spokes=6)
ring('GlowSeal', 0, c, 0.16, 0.26, 0.36, 10)
for k in range(6):
    a = TAU * (k + 0.5) / 6
    K.box('MetalEdge', 1.18 * math.cos(a) - 0.08, c + 1.18 * math.sin(a) - 0.08, 0.34, 1.18 * math.cos(a) + 0.08, c + 1.18 * math.sin(a) + 0.08, 0.42)

K.part('anvil', BACK, FOOT)
box('ClothTimber', -0.3, 0, 0.02, 0.3, 0.5, 0.42)
K.hexa('MetalIron', [(-0.2, 0.5, 0.08), (0.2, 0.5, 0.08), (0.2, 0.5, 0.36), (-0.2, 0.5, 0.36), (-0.36, 0.74, 0.04), (0.36, 0.74, 0.04), (0.36, 0.74, 0.4), (-0.36, 0.74, 0.4)])
box('MetalEdge', -0.36, 0.74, 0.04, 0.36, 0.86, 0.4)
K.tube('MetalEdge', [(-0.36, 0.8, 0.22), (-0.75, 0.84, 0.22)], [0.1, 0.0], n=5)
for u, y in ((0.7, 1.4), (0.85, 1.75)):
    strip('ClothTimber', (u, y), (u, y + 0.7), 0.05, 0.08)
    box('MetalEdge', u - 0.14, y + 0.62, 0.03, u + 0.14, y + 0.8, 0.16)
K.part('furnace', BACK, FOOT)
slant('WardSlab', -0.95, 0.95, 0, 2.3, 0.45, 0.3, 0, 0.3)
flat('GlowVoid', [(-0.45, 0.5), (0.45, 0.5), (0.45, 1.15), (-0.45, 1.15)], lambda y: lerp(0.45, 0.3, y / 2.3) + 0.01)
box('MetalIron', -0.58, 1.15, 0.3, 0.58, 1.3, 0.45)
for k in range(4):
    box('MetalIron', -0.36 + 0.24 * k - 0.03, 0.5, 0.4, -0.36 + 0.24 * k + 0.03, 1.15, 0.45)
K.poly('IceSnow', [(-0.6, 2.33, 0.02), (0.6, 2.33, 0.02), (0.58, 2.33, 0.3), (-0.58, 2.33, 0.3)])
K.part('maskbench', BACK, FOOT)
box('ClothPlank', -0.95, 0.84, 0, 0.95, 0.94, 0.45)
for u in (-0.8, 0.8):
    box('ClothTimber', u - 0.06, 0, 0.05, u + 0.06, 0.84, 0.4)
mask(-0.5, 1.45, 1.25, 0.12), mask(0.05, 1.5, 1.25, 0.12, 'MetalIron'), mask(0.55, 1.45, 1.25, 0.12, 'MetalEdge')
K.tube('MetalIron', [(-0.6, 0.98, 0.25), (-0.2, 0.98, 0.35), (0.2, 0.98, 0.2), (0.6, 0.98, 0.3)], 0.045, n=4)

# The wardens' hearth, the only orange fire in the keep, and what is round it.
K.part('hearth', BACK, FOOT)
box('WardDark', -1.0, 0, 0, 1.0, 0.3, 0.45)
box('WardSlab', -1.0, 0.3, 0, -0.66, 1.7, 0.42), box('WardSlab', 0.66, 0.3, 0, 1.0, 1.7, 0.42), box('WardLip', -1.08, 1.7, 0, 1.08, 1.92, 0.45)
flat('GlowVoid', [(-0.66, 0.3), (0.66, 0.3), (0.66, 1.7), (-0.66, 1.7)], 0.03)
flat('GlowEmber', [(-0.52, 0.32), (0.52, 0.32), (0.34, 0.62), (0.2, 1.05), (0.04, 0.8), (-0.14, 1.25), (-0.32, 0.72)], 0.16)
for u in (-0.3, 0.05, 0.34):
    K.tube('ClothTimber', [(u - 0.22, 0.38, 0.3), (u + 0.22, 0.44, 0.22)], 0.07, n=5)
slant('WardSlab', -0.75, 0.75, 1.92, 3.1, 0.36, 0.1, 0, 0.2)
K.part('furs', BACK, FOOT)
for u, y, w, m in ((0, 0, 1.7, 'ClothFur'), (0.08, 0.14, 1.5, 'ClothFurPale'), (-0.05, 0.27, 1.55, 'ClothFur')):
    slant(m, u - w / 2, u + w / 2, y, y + 0.15, 0.45, 0.42, 0.03, 0.05)
slant('ClothFurPale', -0.8, -0.35, 0.42, 0.68, 0.36, 0.3, 0, 0.05)
K.part('cloaks')
box('ClothTimber', -0.95, 2.5, 0, 0.95, 2.6, 0.12)
for u, m, h in ((-0.6, 'ClothBlue', 1.6), (0, 'ClothRust', 1.45), (0.6, 'ClothFur', 1.55)):
    K.poly(m, [(u - 0.12, 2.5, 0.14), (u + 0.12, 2.5, 0.14), (u + 0.27, 2.5 - h, 0.2), (u - 0.27, 2.5 - h, 0.2)])
    strip('ClothShade', (u, 2.4), (u + 0.02, 2.5 - h), 0.05, 0.215)
    slant('ClothFurPale', u - 0.17, u + 0.17, 2.4, 2.56, 0.22, 0.2)
K.part('woodstack', BACK, FOOT)
for j in range(5):
    for k in range(5 - j % 2):
        u = -0.72 + 0.35 * k + 0.17 * (j % 2)
        K.lathe('ClothTimber' if (j + k) % 2 else 'ClothPlank', u, 0, [(0.16, 0.02), (0.16, 0.42)], n=6, fr=lambda a, y, b, j=j: (a, 0.17 + 0.29 * j + b, y))
K.part('bench', BACK, FOOT)
box('WardSlab', -0.8, 0.4, 0, 0.8, 0.52, 0.44)
for u in (-0.6, 0.6):
    box('WardDark', u - 0.12, 0, 0.03, u + 0.12, 0.4, 0.4)
box('ClothFur', -0.5, 0.52, 0.02, 0.35, 0.57, 0.45)

# The reliquary: gold behind pale ice.
def niche(name, draw):
    K.part(name, BACK, FOOT)
    flat('WardDark', [(-0.8, 0.5), (0.8, 0.5), (0.8, 2.55), (-0.8, 2.55)], 0.04)
    box('WardSlab', -0.98, 0, 0, 0.98, 0.5, 0.44), box('WardLip', -1.02, 0.5, 0, 1.02, 0.58, 0.45)
    box('WardSlab', -0.98, 0.58, 0, -0.78, 2.6, 0.4), box('WardSlab', 0.78, 0.58, 0, 0.98, 2.6, 0.4), box('WardLip', -1.02, 2.6, 0, 1.02, 2.78, 0.44)
    draw()
    for p, q, m in (((-0.78, 0.58), (-0.2, 0.58), (-0.78, 1.5)), ((0.78, 2.6), (0.1, 2.6), (0.78, 1.7)), ((0.78, 0.58), (0.42, 0.58), (0.78, 1.0)), ((-0.78, 2.6), (-0.4, 2.6), (-0.78, 2.1))):
        flat('IcePale', [p, q, m], 0.38)


def crown():
    for u, h in ((-0.4, 0.75), (0.32, 0.55)):
        K.lathe('GoldRelic', u, 0.2, [(0.13, 0.58), (0.05, 0.66), (0.04, 0.58 + h * 0.5), (0.15, 0.58 + h * 0.75), (0.17, 0.58 + h)], n=7)
    ring('GoldRelic', 0, 1.85, 0.24, 0.32, 0.12, 12)
    for k in range(6):
        a = TAU * k / 6
        strip('GoldRelic', (0.32 * math.cos(a), 1.85 + 0.32 * math.sin(a)), (0.45 * math.cos(a), 1.85 + 0.45 * math.sin(a)), 0.05, 0.12)


niche('relics_a', crown)
niche('relics_b', lambda: (mask(-0.3, 1.5, 1.6, 0.16, 'GoldRelic'), mask(0.36, 1.35, 1.3, 0.16, 'MetalSilver'), [box('GoldRelic', -0.5 + 0.16 * k, 0.58, 0.1, -0.37 + 0.16 * k, 0.68 + 0.05 * (k % 3), 0.32) for k in range(6)]))
K.part('strongbox', BACK, FOOT)
box('WardDark', -0.6, 0, 0.02, 0.6, 0.62, 0.44)
K.hexa('WardSlab', [(-0.64, 0.62, 0), (0.64, 0.62, 0), (0.64, 0.62, 0.45), (-0.64, 0.62, 0.45), (-0.64, 1.15, 0.0), (0.64, 1.15, 0.0), (0.64, 1.06, 0.12), (-0.64, 1.06, 0.12)])
K.poly('GoldRelic', [(-0.52, 0.66, 0.12), (0.52, 0.66, 0.12), (0.52, 0.64, 0.42), (-0.52, 0.64, 0.42)])
for k in range(7):
    K.lathe('GoldRelic', -0.45 + 0.15 * k, 0.24 + 0.08 * (k % 2), [(0.08, 0.64), (0.08, 0.7 + 0.04 * (k % 3))], n=6)
seal('MetalSilver', 0, 0.32, 0.2, 0.45, n=10)

K.part('bunk', BACK, FOOT)
box('WardSlab', -0.95, 0.42, 0, 0.95, 0.54, 0.45)
for u in (-0.7, 0.7):
    K.tube('MetalIron', [(u, 0.5, 0.42), (u, 1.5, 0.03)], 0.03, n=3)
K.hexa('IceSnow', [(-0.8, 0.54, 0.02), (0.7, 0.54, 0.02), (0.7, 0.54, 0.44), (-0.8, 0.54, 0.44), (-0.7, 0.68, 0.05), (0.5, 0.64, 0.05), (0.5, 0.6, 0.38), (-0.7, 0.62, 0.38)])
for k in range(5):
    icicle(-0.7 + 0.33 * k, 0.42, 0.4, 0.035, 0.12 + 0.1 * (k % 2), n=4)
K.part('tally')
r = rnd(95)
for j in range(4):
    for g in range(3 + j % 2):
        u0, y = -0.75 + 0.42 * g, 1.35 + 0.36 * j
        for k in range(4):
            strip('WardLip', (u0 + 0.07 * k, y), (u0 + 0.07 * k + r(-0.015, 0.015), y + r(0.2, 0.26)), 0.022, 0.03)
        strip('WardLip', (u0 - 0.04, y + 0.04), (u0 + 0.25, y + 0.2), 0.022, 0.032)
K.part('shackles')
for u, l in ((-0.45, 1.1), (0.4, 0.8)):
    box('MetalEdge', u - 0.1, 2.4, 0, u + 0.1, 2.6, 0.1)
    K.tube('MetalIron', [(u, 2.45, 0.12), (u + 0.02, 2.45 - l * 0.5, 0.14), (u, 2.45 - l, 0.12)], 0.035, n=3)
    ring('MetalEdge', u, 2.36 - l, 0.07, 0.12, 0.13, 8)

# The broken seal: stones burst out of the wall, and light in the cracks.
K.part('burst', BACK, FOOT)
r = rnd(97)
for k in range(9):
    u, y, w, h = r(-0.8, 0.8), r(0.0, 2.2), r(0.24, 0.5), r(0.3, 0.7)
    t = r(-0.4, 0.4)
    pts = [(u + w * a * math.cos(t) - h * b * math.sin(t), max(0, y + 0.4 + w * a * math.sin(t) + h * b * math.cos(t))) for a, b in ((-0.6, -0.5), (0.5, -0.6), (0.6, 0.45), (-0.45, 0.6))]
    d = r(0.2, 0.42)
    flat('WardSlab' if k % 3 else 'WardLip', pts, d)
    for p, q in zip(pts, pts[1:] + pts[:1]):
        K.poly('WardDark', [(*p, 0), (*q, 0), (*q, d), (*p, d)])
for p, q in (((-0.9, 0.2), (-0.3, 1.1)), ((-0.3, 1.1), (-0.5, 2.1)), ((-0.3, 1.1), (0.4, 1.4)), ((0.4, 1.4), (0.8, 2.6)), ((0.4, 1.4), (0.9, 0.6)), ((-0.5, 2.1), (-0.1, 3.0))):
    strip('GlowSeal', p, q, 0.08, 0.05)
K.part('crackinlay')
pts = [(-0.7, 1.35), (-0.3, 1.9), (-0.42, 2.5), (0.05, 2.1), (0.5, 2.75), (0.35, 1.7), (0.75, 1.3)]
for p, q in ((0, 1), (1, 2), (1, 3), (3, 4), (3, 5), (5, 6)):
    strip('GlowSeal', pts[p], pts[q], 0.06, 0.05)
seal('MetalSilver', 0, 2.05, 0.7, 0.04, n=16, gap=(2, 3, 9))
K.part('tornchain')
for u, l, s in ((-0.5, 1.5, 0.12), (0.45, 1.9, -0.1)):
    box('MetalEdge', u - 0.12, 2.95, 0, u + 0.12, 3.18, 0.16)
    K.tube('MetalIron', [(u, 3.0, 0.16), (u + s, 3.0 - l * 0.5, 0.2), (u, 3.0 - l, 0.16)], 0.07, n=4)
    K.hexa('MetalEdge', [(u - 0.1, 2.9 - l, 0.12), (u + 0.1, 2.9 - l, 0.12), (u + 0.1, 2.9 - l, 0.2), (u - 0.1, 2.9 - l, 0.2), (u - 0.1, 3.05 - l, 0.12), (u + 0.02, 3.0 - l, 0.12), (u + 0.02, 3.0 - l, 0.2), (u - 0.1, 3.05 - l, 0.2)])
K.part('toppled', BACK, FOOT)
K.hexa('WardJoist', [(-1.0, 0, 0.05), (-0.62, 0, 0.05), (-0.62, 0, 0.42), (-1.0, 0, 0.42), (0.35, 2.7, 0.0), (0.7, 2.55, 0.0), (0.7, 2.55, 0.2), (0.35, 2.7, 0.2)])
box('WardJoist', -0.4, 0, 0.04, 1.0, 0.36, 0.43)
K.poly('IceSnow', [(-0.4, 0.38, 0.03), (1.0, 0.38, 0.03), (1.0, 0.36, 0.45), (-0.4, 0.36, 0.45)])
K.part('drift', BACK)
prev = None
for k, h in enumerate((0.05, 0.5, 0.95, 0.7, 1.15, 0.6, 0.05)):
    u = -1.1 + 2.2 * k / 6
    row = [(u, h, 0.0), (u, h * 0.55, 0.26), (u, 0, 0.44)]
    if prev:
        for a, b, c, d in zip(prev, row, row[1:], prev[1:]):
            K.poly('IceSnow', [a, b, c, d])
    prev = row
K.part('shaftchain')
for u in (-0.55, 0.0, 0.55):
    K.tube('MetalIron', [(u, 3.15, 0.1), (u, 0.2, 0.14)], 0.05, n=4)
    box('MetalEdge', u - 0.1, 3.05, 0, u + 0.1, 3.2, 0.18)
    ring('MetalEdge', u, 0.24, 0.07, 0.14, 0.2, 8)

# --- Passages ---------------------------------------------------------------------------------------------------------------------------
# A square frame across a Passage: a leaning post against each wall, and a beam (`beam_low`).
K.part('framepost', BACK, FOOT)
K.hexa('WardSlab', [(-0.3, 0, 0), (0.3, 0, 0), (0.26, 0, 0.42), (-0.26, 0, 0.42), (-0.24, 1, 0), (0.24, 1, 0), (0.2, 1, 0.24), (-0.2, 1, 0.24)])
K.part('lowslab', BACK, FOOT)
K.hexa('WardSlab', [(-0.5, 0, 0), (0.5, 0, 0), (0.47, 0, 0.16), (-0.47, 0, 0.16), (-0.5, 1, 0), (0.5, 1, 0), (0.47, 1, 0.05), (-0.47, 1, 0.05)])
K.part('lowseal')
seal('MetalSilver', 0, 2.0, 0.42, 0.09, n=10)
K.part('lowwarden')
figure('ClothShade', 0, 0.1, 1.75, 0.6, 0.13)
flat('IceDeep', [(-0.6, 0), (0.6, 0), (0.55, 1.6), (0.2, 2.4), (-0.3, 2.3), (-0.55, 1.4)], 0.12)
for pts in (((-0.6, 0), (-0.1, 0), (-0.5, 1.0)), ((0.6, 0), (0.2, 0), (0.56, 1.3)), ((-0.55, 1.4), (-0.3, 2.3), (-0.12, 1.75)), ((0.55, 1.6), (0.2, 2.4), (0.16, 1.7))):
    flat('IcePale', list(pts), 0.17)
K.part('lowrime')
r = rnd(99)
tops = [1.0, 1.9, 2.6, 2.2, 2.9, 1.8, 1.2]
us = [-1.2 + 0.4 * k for k in range(7)]
for i in range(6):
    prev = [(us[i], 0, 0.3), (us[i + 1], 0, 0.3)]
    for q in (0.35, 0.7, 1):
        nxt = [(us[i], tops[i] * q, max(0.06, 0.3 - 0.07 * tops[i] * q + r(0, 0.05))), (us[i + 1], tops[i + 1] * q, max(0.06, 0.3 - 0.07 * tops[i + 1] * q))]
        m = 'IcePale' if i % 2 else ('IceDeep' if r(0, 1) < 0.3 else 'IceMid')
        K.poly(m, [prev[0], prev[1], nxt[1]])
        K.poly(m, [prev[0], nxt[1], nxt[0]])
        prev = nxt

if __name__ == '__main__':
    out = K.write()
    print(out, out.stat().st_size // 1024, 'kB', len(K.hidden), 'parts', K.triangles(), 'triangles')
