"""
The sultan's palace's rooms (docs/plans/palace-dungeon.md; built by art/build_rooms.py with the other themes' rooms): what stands in and hangs over each.

The palace's kit lays a room's shell as it does any Hall's (src/render/palaceKit.ts, `ROOM_STYLES`): its walls, doorways, ledges, stairs, kerbs and ceiling. A model
here adds the rest, and draws every Block its room file has. It uses the kit's own materials, and its parts where one fits (`put`), so the two are one place.
"""
import math

from mathutils import Vector

import build_palace_kit as kit
from room_kit import MATERIALS, TAU, Room, lerp

LAMP, MOON, RUBY, TEAL = '#ffb060', '#7ca4ff', '#ff5a40', '#58c8c0'
# The kit's palettes (src/render/palaceKit.ts, `TONES`), for a room lit by the moon and one of the Boss's.
TONES = {
    'night': dict(PalaceStucco=0x5e70a8, PalaceCell=0x8090bc, PalaceDeep=0x2c3860, PalaceRed=0x222c58, MarbleWhite=0xd4dcec, MarbleLip=0xdce4f0, ZelligeDado=0x4a68b4, ZelligeFrieze=0x5474bc, ZelligePanel=0x3c56a0, GoldTrim=0xc8a45c, GlowWindow=0x5a86dc, CarpetRed=0x3c4c88, ClothRed=0x3a4c84, ClothPurple=0x3c3468),
    'ruby': dict(PalaceStucco=0x8c3a34, PalaceCell=0xa8584c, PalaceDeep=0x3a1414, PalaceRed=0x34282a, MarbleWhite=0xc8b8a8, MarbleLip=0xc8b8a8, ZelligeDado=0x7c3434, ZelligeFrieze=0x8c3c30, ZelligePanel=0x6c2028, GoldTrim=0xe0a63c, PlanksCarved=0x3c2820, PlanksBeam=0x30201c, GlowWindow=0xc83a20, GlowLamp=0xf07850, ZelligeDome=0x6c2430),
}
MATERIALS.update({
    'LeafDark': (0x2c5a30,), 'LeafLight': (0x5c9a44,), 'LeafSoil': (0x3a2a1c,), 'ClothOrange': (0xe07a20,), 'ClothBlossom': (0xe8a8b8,), 'ClothTiger': (0xd07a28,), 'ClothStripe': (0x2a1c14,), 'ClothPale': (0xe8dcc0,),
    'ClothBird': (0x2a9a8c,), 'ClothBirdRed': (0xc83a2c,), 'ClothBird2': (0x3c6cc8,), 'GlowCoal': (0xff9a4a, 0xff6a20, 1.6), 'MetalGold': (0xe8b040,),
})
Q = math.pi / 4


class PalaceRoom(Room):
    def __init__(self, name, tone=None):
        super().__init__(name, 'palace')
        self.palette, self.tone = TONES.get(tone, {}), tone
        if not kit.K.faces:
            kit.lengths(), kit.edges(), kit.corners(), kit.pillars(), kit.arches(), kit.openings(), kit.guardroom(), kit.lounge(), kit.library(), kit.stores(), kit.places(), kit.ceilings(), kit.hung(), kit.floors()

    def poly(self, mat, pts):
        """In the room's palette. A name's own colour ends at `_`: triplanar.ts reads what is before it."""
        if mat in self.palette:
            name = f'{mat}_{self.tone}'
            MATERIALS.setdefault(name, (self.palette[mat], *([self.palette[mat], MATERIALS[mat][2]] if len(MATERIALS[mat]) > 1 else [])))
            mat = name
        super().poly(mat, pts)

    def put(self, part, x, y, z, sx=1.0, sy=1.0, sz=1.0, turn=0.0, fr=None):
        """A part of the kit at (x, y, z), stretched, turned `turn` round the vertical; or in frame `fr` (u, y, d)."""
        c, s = math.cos(turn), math.sin(turn)
        fr = fr or (lambda u, h, d: (u, h, d))
        for (node, mat), polys in kit.K.faces.items():
            if node != part:
                continue
            for pts in polys:
                if any(all(abs(p[a] - at) < 1e-3 for p in pts) for a, at in kit.K.hidden.get(part, ()) if a != 2):
                    continue
                self.poly(mat, [fr(x + p[0] * sx * c - p[2] * sz * s, y + p[1] * sy, z + p[0] * sx * s + p[2] * sz * c) for p in pts])

    def faces_of(self, bid):
        """A Block's four sides: a frame each (u along it from its middle, up, out of it) and half its length."""
        b = self.brushes[bid]['rect']
        x, z, w, d = (b['x0'] + b['x1']) / 2, (b['z0'] + b['z1']) / 2, (b['x1'] - b['x0']) / 2, (b['z1'] - b['z0']) / 2
        return [(lambda u, y, o: (x + u, y, z + d + o), w), (lambda u, y, o: (x + u, y, z - d - o), w), (lambda u, y, o: (x + w + o, y, z + u), d), (lambda u, y, o: (x - w - o, y, z + u), d)]

    def light_at(self, x, y, z, colour):
        self.light((x, y, z), colour)

    def lantern(self, x, y, z, s=1.0, small=False, colour=LAMP, chain=True):
        """One of the kit's lanterns, `y` its lowest point, on its chain."""
        part, tall, at = ('lantern_small', 0.95, 0.4) if small else ('lantern', 1.8, 0.75)
        self.put(part, x, y, z, s, s, s)
        if chain:
            self.put('chain', x, y + tall * s, z, 1, self.top - y - tall * s, 1)
        if colour:
            self.light((x, y + at * s, z), colour)

    def flat(self, mat, x0, z0, x1, z1, y):
        self.poly(mat, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)])

    def carpet(self, x0, z0, x1, z1, y=0.0, colours=('CarpetRed', 'ClothSaffron', 'ClothPurple')):
        """A great carpet: a field, two borders, a fringe at its ends (along z)."""
        f, a, b = colours
        self.flat(a, x0, z0, x1, z1, y + 0.012), self.flat(b, x0 + 0.14, z0 + 0.14, x1 - 0.14, z1 - 0.14, y + 0.02), self.flat(a, x0 + 0.34, z0 + 0.34, x1 - 0.34, z1 - 0.34, y + 0.026), self.flat(f, x0 + 0.42, z0 + 0.42, x1 - 0.42, z1 - 0.42, y + 0.032)
        n = round((x1 - x0) / 0.28)
        for k in range(n):
            u = x0 + (x1 - x0) * (k + 0.5) / n
            for z, s in ((z0, -1), (z1, 1)):
                self.flat(a, u - 0.05, min(z, z + s * 0.16), u + 0.05, max(z, z + s * 0.16), y + 0.01)

    def star(self, mat, x, y, z, r, n=8, inner=0.72, turn=0.0):
        pts = [(x + (r if k % 2 == 0 else r * inner) * math.cos(turn + math.pi * k / n), y, z + (r if k % 2 == 0 else r * inner) * math.sin(turn + math.pi * k / n)) for k in range(2 * n)]
        for k in range(2 * n):
            self.poly(mat, [(x, y, z), pts[k], pts[(k + 1) % (2 * n)]])

    def lattice(self, fr, u0, u1, y0, y1, d, step=0.42, bar='PlanksCarved', w=0.08):
        """An open net of slats on the slant, seen from both sides."""
        along, up = u1 - u0, y1 - y0
        n = max(1, round(along / step))
        s = along / n
        m = max(1, round(up / s))
        h = up / m
        for i in range(n):
            for j in range(m):
                a, b, y, t = u0 + i * s, u0 + (i + 1) * s, y0 + j * h, y0 + (j + 1) * h
                for p, q in (((a, y), (b, t)), ((a, t), (b, y))):
                    if (i + j) % 2 and p[1] != y:
                        continue
                    if not (i + j) % 2 and p[1] == y:
                        continue
                    self.slat(bar, fr, p, q, w, d)

    def slat(self, mat, fr, p, q, w, d):
        (a, y), (b, t) = p, q
        l = math.hypot(b - a, t - y) or 1
        nu, ny = -(t - y) / l * w / 2, (b - a) / l * w / 2
        self.poly(mat, [fr(a + nu, y + ny, d), fr(a - nu, y - ny, d), fr(b - nu, t - ny, d), fr(b + nu, t + ny, d)])

    def arcade(self, p, q, spring, top, kind='scallop', deep=0.5, wide=0.6, rise=None):
        """An arch of the kit's stones from `p` to `q` (x, z), and the wall it carries up to `top`."""
        span = math.dist(p, q)
        u = ((q[0] - p[0]) / span, (q[1] - p[1]) / span)
        n = (-u[1], u[0])
        at = lambda a, y, d: (p[0] + u[0] * a + n[0] * d, y, p[1] + u[1] * a + n[1] * d)
        rise = min(span * 0.5, top - deep - 0.15 - spring) if rise is None else rise
        count = max(3, round(span * (1.2 if rise < span * 0.3 else 1.55) / 0.74))
        count += 1 - count % 2
        if kind == 'scallop':
            c = [(span / 2 - span / 2 * math.cos(math.pi * k / count), rise * math.sin(math.pi * k / count)) for k in range(count + 1)]
        else:
            c = [(h[0] + span / 2, h[1]) for h in kit.keel(span, 0, 0, rise, count // 2 + 1)[1:-1]]
        part = 'scallop' if kind == 'scallop' else 'keelstone'
        polys = [(m, pts) for (node, m), ps in kit.K.faces.items() if node == part for pts in ps]
        for (x0, y0), (x1, y1) in zip(c, c[1:]):
            l = math.dist((x0, y0), (x1, y1)) or 1
            cu, cy = (x1 - x0), (y1 - y0)
            for m, pts in polys:
                self.poly(m, [at(x0 + a * cu - b * deep * cy / l, spring + y0 + a * cy + b * deep * cu / l, d * wide) for a, b, d in pts])
            if x1 - x0 > 0.02:
                for d in (-0.36 * wide, 0.36 * wide):
                    self.poly('PalaceStucco', [at(x0, spring + y0 + deep * 0.8, d), at(x1, spring + y1 + deep * 0.8, d), at(x1, top, d), at(x0, top, d)])

    def lattice_ring(self, mat, x, y, z, r, tube, n=24, tilt=0.0, turn=0.0, sides=4):
        """A ring round (x, y, z), its plane tipped `tilt` from the level about an axis turned `turn`."""
        pts = []
        for k in range(n + 1):
            a = TAU * k / n
            u, v = r * math.cos(a), r * math.sin(a)
            px, py, pz = u, v * math.sin(tilt), v * math.cos(tilt)
            pts.append((x + px * math.cos(turn) - pz * math.sin(turn), y + py, z + px * math.sin(turn) + pz * math.cos(turn)))
        self.tube(mat, pts, tube, sides)

    def pillar(self, bid, spring=4.2, look='pier'):
        """A 2 x 2 m Block as one of the kit's pillars, its head at `spring`, and the wall over it."""
        x, z = self.block(bid)
        y = self.floor(x, z)
        self.put(f'{look}_foot', x, y, z), self.put(f'{look}_head', x, spring, z)
        a, b = y + 1.3, spring - 0.93
        if look == 'pier':
            self.put('pier_shaft', x, a, z, 1, b - a, 1)
        else:
            n = max(1, round(b - a))
            for k in range(n):
                self.put('drum_shaft', x, a + (b - a) * k / n, z, 1, (b - a) / n, 1)
        self.put('impost', x, spring, z, 1.35, self.top - spring, 1.35)
        return x, z

    def heap(self, x, y, z, r, h, n=60, mat='MetalGold'):
        """Gold in a heap: a low cone of it, and coins lying about."""
        self.lathe(mat, x, z, [(r, y), (r * 0.72, y + h * 0.45), (r * 0.3, y + h * 0.86), (0, y + h)], 9, caps=False)
        g = self.rng
        for k in range(n):
            a, q = g.random() * TAU, r * math.sqrt(g.random())
            t = 1 - q / r
            cx, cz, cy = x + q * math.cos(a), z + q * math.sin(a), y + h * (1 - (q / r) ** 1.2) + 0.04
            s = 0.09 + 0.04 * g.random()
            self.poly('GoldTrim' if k % 3 else 'MetalGold', [(cx + s * math.cos(b), cy + 0.06 * math.sin(b + a) * t, cz + s * math.sin(b)) for b in (0, 1.05, 2.09, 3.14, 4.19, 5.24)])

    def coins(self, x, y, z, r, n):
        """Coins strewn flat on the floor."""
        g = self.rng
        for k in range(n):
            a, q = g.random() * TAU, r * math.sqrt(g.random())
            cx, cz, s = x + q * math.cos(a), z + q * math.sin(a), 0.07 + 0.05 * g.random()
            self.poly('GoldTrim' if k % 3 else 'MetalGold', [(cx + s * math.cos(b), y + 0.012 + 0.0007 * (k % 40), cz + s * math.sin(b)) for b in (0, 1.05, 2.09, 3.14, 4.19, 5.24)])

    def cushion(self, mat, x, y, z, w=0.34, h=0.2, d=0.3):
        self.rock(mat, (x, y, z), (w, h, d), int(x * 7 + z * 3), 1, 0.06)

    def smoke(self, x, y, z, r, h, colour=RUBY):
        self.put('smoke', x, y, z, r, h, r)
        self.light((x, y + h * 0.4, z), colour)


# ===================================================================================================================== the Boss's rooms

def sultan():
    """The sultan's own hall: arcades down both sides, and a throne 2 m up under a tail of gold feathers, the djinn's smoke on either hand."""
    r = PalaceRoom('sultan', 'ruby')
    top = r.top
    for s, e in ((1, 'e'), (-1, 'w')):
        at = [r.pillar(f'pillar-{e}{k}', 4.4) for k in (1, 2, 3)]
        r.arcade((s * 8, -9.4), (s * 8, -6.6), 4.4, top), r.arcade((s * 8, -5.4), (s * 8, 5.4), 4.4, top, rise=2.4)
        for x, z in at:
            r.arcade((s * 8.6, z), (s * 12.95, z), 4.4, top)
        r.arcade((s * 8, -10.6), (s * 8, -12.95), 4.4, top)
    # The throne: its Block a tower of carved gold steps and red cloth, its back a fan of feathers over it.
    x, z = r.block('throne')
    f = z - 1
    r.lathe('MarbleWhite', x, z, [(1.42, 2.0), (1.42, 2.25), (1.34, 2.35)], 4, Q)
    r.lathe('ZelligeDado', x, z, [(1.36, 2.35), (1.36, 2.8)], 4, Q), r.lathe('GoldTrim', x, z, [(1.42, 2.8), (1.42, 2.95)], 4, Q)
    r.box('ClothRed', x - 0.72, 2.95, f - 0.12, x + 0.72, 3.15, f + 0.7), r.box('GoldTrim', x - 0.8, 2.93, f - 0.2, x + 0.8, 3.0, f + 0.7)
    r.box('ClothRed', x - 0.72, 3.0, f + 0.6, x + 0.72, 5.0, f + 0.75)
    for s in (-1, 1):
        r.box('GoldTrim', min(x + s * 0.74, x + s * 1.0), 2.95, f - 0.1, max(x + s * 0.74, x + s * 1.0), 3.62, f + 0.7)
        r.rock('MetalGold', (x + s * 0.87, 3.78, f - 0.02), (0.2, 0.2, 0.24), 3, 1, 0.08)
        r.lathe('GoldTrim', x + s * 0.98, f + 0.66, [(0.12, 2.95), (0.1, 5.2), (0.2, 5.4), (0.26, 5.65), (0.1, 5.95), (0, 6.3)], 6)
    r.box('PlanksCarved', x - 1, 2.95, f + 0.74, x + 1, 5.4, z + 1)
    c, d = 5.0, f + 0.55
    for ring, (n, r0, r1, w) in enumerate(((11, 0.9, 2.95, 0.3), (9, 0.7, 2.25, 0.25), (7, 0.5, 1.5, 0.19))):
        for k in range(n):
            a = lerp(0.5, math.pi - 0.5, k / (n - 1))
            ca, sa = math.cos(a), math.sin(a)
            at = lambda q, v, o: (x + ca * q - sa * v, c + sa * q + ca * v, d - o)
            o = 0.06 * ring + 0.02 * (k % 2)
            for v0, v1 in ((-w, 0), (0, w)):
                r.poly('GoldTrim', [at(r0, 0, o + 0.05), at(r0, v0 * 0.3 + v1 * 0.3, o), at(r1 - 0.35, v0 + v1, o), at(r1, 0, o + 0.05)])
            r.poly(('ClothRed', 'ClothTeal', 'ClothBlue')[ring], [at(r1 - 0.62, 0, o + 0.09), at(r1 - 0.38, w * 0.62, o + 0.09), at(r1 - 0.14, 0, o + 0.09), at(r1 - 0.38, -w * 0.62, o + 0.09)])
            r.poly('MetalGold', [at(r1 - 0.48, 0, o + 0.11), at(r1 - 0.38, w * 0.28, o + 0.11), at(r1 - 0.27, 0, o + 0.11), at(r1 - 0.38, -w * 0.28, o + 0.11)])
    r.lathe('GlowSmoke', x, d - 0.35, [(0, 5.05), (0.24, 5.3), (0, 5.6)], 6)
    r.light((x, 5.2, d - 1.0), RUBY)
    for s in (-1, 1):
        r.smoke(x + s * 1.9, 5.95, 12.4, 1.0, top - 6.0), r.light((x + s * 2.4, 4.6, 9.4), LAMP)
        r.carpet(min(s * 2.0, s * 6.2), 8.0, max(s * 2.0, s * 6.2), 11.2, 2, ('CarpetBlue', 'GoldTrim', 'ClothPurple'))
        # Side stairs' great lamps, hung low over the floor's edges.
        r.lantern(s * 10.5, 4.3, 2.5, 1.1, colour=RUBY), r.lantern(s * 10.5, 4.3, -8, 1.1, colour=RUBY)
        r.lantern(s * 4.2, 5.4, 9, 0.9, colour=LAMP)
        r.lantern(s * 3.6, 4.4, -3, 1.0, colour=LAMP)
    r.carpet(-2.0, -12.4, 2.0, 2.6, 0, ('CarpetRed', 'GoldTrim', 'ClothPurple'))
    for z in (-10.5, -3, 1):
        r.star('GoldTrim', 0, 0.04, z, 1.2), r.star('ZelligePanel', 0, 0.046, z, 1.0), r.star('GoldTrim', 0, 0.052, z, 0.4)
    # The great ring of lamps over the open floor.
    r.put('ring', 0, 5.0, -3, 2.0, 1.4, 2.0), r.put('chain', 0, 7.1, -3, 1, top - 7.1, 1), r.light((0, 5.6, -3), RUBY)
    return r


def lamp():
    """The lamp's cave of gold: the lamp itself, as big as a boat, on its plinth amid burning oil, its djinn's smoke going up into the roof."""
    r = PalaceRoom('lamp', 'ruby')
    top = r.top
    x, z = r.block('lamp')
    r.lathe('MarbleWhite', x, z, [(1.42, 0), (1.42, 0.3), (1.3, 0.42)], 4, Q)
    r.lathe('ZelligeDado', x, z, [(1.28, 0.42), (1.16, 1.5)], 4, Q, caps=False), r.lathe('GoldTrim', x, z, [(1.24, 1.5), (1.4, 1.68), (1.4, 1.8)], 4, Q)
    for fr, w in r.faces_of('lamp'):
        for t, m in ((0.62, 'GoldTrim'), (0.44, 'ClothRed'), (0.22, 'MetalGold')):
            c = (0.86 + (0.62 - t) * 0.2)
            pts = [(t * (1 if k % 2 == 0 else 0.7) * math.cos(TAU * k / 16) * 0.8, 0.95 + t * (1 if k % 2 == 0 else 0.7) * math.sin(TAU * k / 16) * 0.72) for k in range(16)]
            for k in range(16):
                a, b = pts[k], pts[(k + 1) % 16]
                r.poly(m, [fr(0, 0.95, -0.02 + (0.7 - t) * 0.12), fr(a[0], a[1], -0.02 + (0.7 - t) * 0.12), fr(b[0], b[1], -0.02 + (0.7 - t) * 0.12)])
    # The lamp: foot, belly, neck, lid; a spout to one side and a handle to the other.
    g = 'MetalGold'
    r.lathe(g, x, z, [(0.85, 1.8), (0.7, 1.95), (0.34, 2.1), (0.3, 2.25), (0.62, 2.4)], 12)
    r.lathe(g, x, z, [(0.62, 2.4), (1.05, 2.62), (1.3, 2.95), (1.32, 3.2), (1.12, 3.5), (0.7, 3.72), (0.44, 3.86)], 14, squash=(1.15, 0.95), caps=False)
    r.lathe('GoldTrim', x, z, [(1.33, 3.02), (1.38, 3.1), (1.33, 3.18)], 14, squash=(1.15, 0.95), caps=False)
    for k in range(14):
        a = TAU * k / 14
        px, pz = x + 1.24 * 1.15 * math.cos(a), z + 1.24 * 0.95 * math.sin(a)
        r.rock('ClothRed' if k % 2 else 'ClothTeal', (px, 3.32, pz), (0.1, 0.12, 0.1), k, 1, 0.02)
    r.lathe('GoldTrim', x, z, [(0.5, 3.84), (0.55, 3.94), (0.48, 4.0)], 12), r.lathe(g, x, z, [(0.46, 4.0), (0.38, 4.2), (0.14, 4.36), (0.07, 4.44), (0.14, 4.54), (0, 4.72)], 12)
    r.tube(g, [(x - 1.2, 3.2, z), (x - 1.75, 3.45, z), (x - 2.25, 3.98, z), (x - 2.6, 4.3, z), (x - 3.05, 4.42, z)], [0.42, 0.33, 0.24, 0.22, 0.27], 8)
    r.lathe('GoldTrim', x - 3.05, z, [(0.24, 4.34), (0.3, 4.44), (0.24, 4.52)], 8), r.lathe('GlowCoal', x - 3.05, z, [(0.18, 4.46), (0.12, 4.7), (0, 5.0)], 6)
    r.tube(g, [(x + 1.2, 3.5, z), (x + 1.75, 3.95, z), (x + 2.3, 3.95, z), (x + 2.45, 4.3, z), (x + 2.1, 4.62, z), (x + 1.75, 4.45, z), (x + 1.85, 4.2, z)], [0.16, 0.15, 0.14, 0.13, 0.12, 0.1, 0.06], 6)
    r.light((x - 3.0, 4.9, z - 0.3), RUBY), r.light((x, 2.4, z - 2.0), LAMP)
    r.put('smoke', x - 3.05, 4.75, z, 1.0, top - 4.8, 1.0), r.light((x - 3.0, 5.6, z), RUBY)
    # Gold in heaps against the plinth, and strewn over the island and down its ways.
    for a, b in ((-1.0, -1.02), (1.0, -1.02), (-1.02, 1.0), (1.0, 1.02), (0.2, -1.05), (1.05, 0.1), (-1.05, -0.1)):
        r.heap(x + a, 0, z + b, 0.42, 0.62, 16)
    r.coins(0, 0, 0, 5.6, 240)
    for a in range(4):
        r.coins(9.5 * math.cos(a * math.pi / 2), 0, 9.5 * math.sin(a * math.pi / 2), 2.2, 40)
    r.star('GoldTrim', 0, 0.02, -2.2, 2.6), r.star('ZelligePanel', 0, 0.028, -2.2, 2.4), r.star('MarbleLip', 0, 0.036, -2.2, 1.5), r.star('ZelligeFrieze', 0, 0.044, -2.2, 1.2)
    # Lamps at the four ways' heads, and great chains from the roof to the oil's corners.
    for sx in (-1, 1):
        for sz in (-1, 1):
            r.lantern(sx * 3.9, 4.2, sz * 9.6, 0.95, colour=RUBY)
            r.lantern(sx * 9.4, 4.0, sz * 9.4, 1.5, colour=LAMP)
    r.lantern(0, 4.4, -9, 1.0), r.lantern(9, 4.4, 0, 1.0), r.lantern(-9, 4.4, 0, 1.0)
    return r


# ============================================================================================================================ the others

def bathhouse():
    """The bathhouse: an eight-sided marble floor sunk between tiled ledges, its warm slab, still water round it, light through a dome of stars."""
    r = PalaceRoom('bathhouse')
    top = r.top
    # The slab: marble with a star of tiles in it, a towel, bowls, soap.
    for q, m, y in ((3.9, 'MarbleWhite', 0.012), (3.2, 'ZelligeFrieze', 0.02), (3.0, 'GoldTrim', 0.024), (2.9, 'MarbleLip', 0.028)):
        r.poly(m, [(q * math.cos(TAU * (k + 0.5) / 8), 1 + y, q * math.sin(TAU * (k + 0.5) / 8)) for k in range(8)])
    r.star('GoldTrim', 0, 1.034, 0, 2.3), r.star('ZelligePanel', 0, 1.04, 0, 2.1), r.star('MarbleLip', 0, 1.046, 0, 1.2), r.star('ZelligeFrieze', 0, 1.052, 0, 0.9)
    # Water in channels at the foot of the ledges and in four star pools flush in the floor.
    for sx in (-1, 1):
        for sz in (-1, 1):
            r.put('basin', sx * 5.4, 0, sz * 7.2, 0.62, 1, 0.62)
        for z in range(-2, 2):
            r.put('channel', sx * 7.45, 0, z * 1.0, 1, 1, 0.8, math.pi / 2)
    for z in (-10, 10):
        r.put('floorstar', 0, 0, z * 0.82, 0.9, 1, 0.9)
    # On the ledges: carpets, cushions against the walls, towels and jugs.
    for s in (1, -1):
        z0, z1 = (2.8, 7.4) if s > 0 else (-7.4, -2.8)
        r.carpet(min(s * 8.7, s * 11.2), z0, max(s * 8.7, s * 11.2), z1, 2, ('CarpetBlue', 'ClothTeal', 'ClothSaffron'))
        r.lantern(s * 10, 5.6, 5.5 * s, 0.9), r.lantern(s * 10, 5.6, -5.5 * s, 0.9)
    # Beams of light from the dome, and its ring of coloured lamps.
    for k in range(8):
        a = TAU * (k + 0.5) / 8
        x, z = 4.3 * math.cos(a), 4.3 * math.sin(a)
        r.lantern(x, 5.0 + 0.4 * (k % 2), z, 0.8, True, (LAMP, TEAL)[k % 2] if k % 2 == 0 or k == 1 else None)
    # A small fountain hung over the slab's middle would stand in the way: a great lamp instead.
    r.lantern(0, 5.0, 0, 1.5)
    return r


def bookcase(r, bid, tall=4.3):
    """A Block as a bookcase, its four sides all shelves, a screen over it to the ceiling."""
    b = r.brushes[bid]['rect']
    x0, z0, x1, z1 = b['x0'], b['z0'], b['x1'], b['z1']
    r.box('PlanksDark', x0 + 0.24, 0, z0 + 0.24, x1 - 0.24, tall, z1 - 0.24)
    r.box('PlanksCarved', x0 - 0.06, 0, z0 - 0.06, x1 + 0.06, 0.26, z1 + 0.06), r.box('GoldTrim', x0 - 0.02, 0.26, z0 - 0.02, x1 + 0.02, 0.32, z1 + 0.02)
    r.box('PlanksCarved', x0 - 0.1, tall, z0 - 0.1, x1 + 0.1, tall + 0.18, z1 + 0.1), r.box('GoldTrim', x0 - 0.14, tall + 0.18, z0 - 0.14, x1 + 0.14, tall + 0.28, z1 + 0.14)
    books = ('ClothRed', 'ClothSaffron', 'ClothTeal', 'ClothPurple', 'ClothBlue', 'ClothSkin', 'ClothScroll')
    g = r.rng
    ys = [0.32, 1.12, 1.92, 2.72, 3.5]
    for fr, h in r.faces_of(bid):
        for s in (-1, 1):
            r.box('PlanksCarved', min(s * h, s * (h - 0.14)), 0.32, -0.24, max(s * h, s * (h - 0.14)), tall, 0.03, fr)
        if h > 1.5:
            r.box('PlanksCarved', -0.07, 0.32, -0.24, 0.07, tall, 0.03, fr)
        for y in ys[1:]:
            r.box('PlanksCarved', -h, y - 0.07, -0.24, h, y, 0.0, fr)
        bays = [(-h + 0.16, -0.1), (0.1, h - 0.16)] if h > 1.5 else [(-h + 0.16, h - 0.16)]
        for a, c in bays:
            for k, y in enumerate(ys):
                room = (ys[k + 1] if k + 1 < len(ys) else tall) - y - 0.1
                u = a
                scrolls = g.random() < 0.1
                while u < c - 0.12:
                    if scrolls:
                        w = 0.17
                        for lay in range(2):
                            if u + lay * 0.08 + w < c:
                                m = u + w / 2 + lay * 0.08
                                ring = [(m + 0.08 * math.cos(TAU * j / 5), y + 0.09 + 0.15 * lay + 0.08 * math.sin(TAU * j / 5)) for j in range(5)]
                                r.poly('ClothScroll', [fr(*p, -0.02) for p in ring])
                                for p, q in zip(ring, ring[1:] + ring[:1]):
                                    if p[1] + q[1] > 2 * (y + 0.09 + 0.15 * lay) - 0.06:
                                        r.poly('ClothScroll', [fr(*p, -0.02), fr(*q, -0.02), fr(*q, -0.2), fr(*p, -0.2)])
                        u += w
                        continue
                    w = g.uniform(0.16, 0.5)
                    w = min(w, c - u)
                    tallness = room * g.uniform(0.62, 0.95)
                    if g.random() < 0.86:
                        m = g.choice(books)
                        a0, a1, t1, o = u + 0.01, u + w - 0.01, y + tallness, -0.05 + 0.05 * g.random()
                        # Its back, its sides, and its top where an eye is over it: no one sees the rest.
                        r.poly(m, [fr(a0, y, o), fr(a1, y, o), fr(a1, t1, o), fr(a0, t1, o)])
                        if y < 3.5:
                            r.poly('ClothScroll', [fr(a0, t1, o), fr(a1, t1, o), fr(a1, t1, -0.23), fr(a0, t1, -0.23)])
                        r.poly(m, [fr(a0, y, o), fr(a0, t1, o), fr(a0, t1, -0.23), fr(a0, y, -0.23)]), r.poly(m, [fr(a1, y, o), fr(a1, t1, o), fr(a1, t1, -0.23), fr(a1, y, -0.23)])
                        if w > 0.24:
                            q = y + tallness * 0.72
                            r.poly('GoldTrim', [fr(u + 0.01, q, 0.005), fr(u + w - 0.01, q, 0.005), fr(u + w - 0.01, q + 0.05, 0.005), fr(u + 0.01, q + 0.05, 0.005)])
                    u += w
        if r.top - tall > 0.8:
            r.lattice(fr, -h, h, tall + 0.28, r.top, -0.1, 0.66, 'GoldTrim', 0.09)


def library():
    """The library: lanes between shelves as high as a ladder goes, by moonlight; a reading floor at their end."""
    r = PalaceRoom('library', 'night')
    for b in r.brushes.values():
        if b['kind'] == 'block':
            bookcase(r, b['id'])
    # Ladders against two of them.
    for bid, k, u in (('shelf-n', 1, 0.8), ('shelf-se', 3, -0.6)):
        fr, _ = r.faces_of(bid)[k]
        for s in (-0.24, 0.24):
            r.tube('PlanksCarved', [fr(u + s, 0, 0.4), fr(u + s, 4.6, 0.06)], 0.04, 4)
        for j in range(12):
            y = 0.35 + 0.35 * j
            r.tube('PlanksCarved', [fr(u - 0.24, y, 0.4 - 0.074 * y), fr(u + 0.24, y, 0.4 - 0.074 * y)], 0.025, 3)
    # The reading floor.
    r.carpet(-6.2, 8.8, -2.6, 11.2, 2, ('CarpetBlue', 'ClothSaffron', 'ClothPurple')), r.carpet(2.6, 8.8, 6.2, 11.2, 2, ('CarpetRed', 'ClothSaffron', 'ClothPurple'))
    r.put('floorstar', 0, 0, -1)
    for x, z, y in ((0, -1, 4.6), (0, -9, 4.4), (-6.6, 10, 5.9), (6.6, 10, 5.9), (-9, 0, 4.4), (9, 0, 4.4), (-3, 5, 4.7), (3, 5, 4.7), (-3, -6, 4.7), (3, -6, 4.7), (-10, -10, 4.4), (10, -10, 4.4)):
        r.lantern(x, y, z, 0.9 if abs(x) != 3 else 0.8, abs(x) == 3, LAMP)
    # Loose leaves on the floor, and books left lying.
    g = r.rng
    for k in range(26):
        x, z, a = g.uniform(-3.4, 3.4), g.uniform(-10, 3), g.random() * TAU
        c, s = math.cos(a) * 0.16, math.sin(a) * 0.16
        r.poly('ClothScroll', [(x + c - s * 0.7, 0.012 + 0.0004 * k, z + s + c * 0.7), (x - c - s * 0.7, 0.012 + 0.0004 * k, z - s + c * 0.7), (x - c + s * 0.7, 0.012 + 0.0004 * k, z - s - c * 0.7), (x + c + s * 0.7, 0.012 + 0.0004 * k, z + s - c * 0.7)])
    return r


def observatory():
    """The observatory: a globe of the night 4 m across in its brass rings, lamps that hang on nothing."""
    r = PalaceRoom('observatory', 'night')
    top = r.top
    x, z = r.block('globe')
    # Its stand fills the Block's foot, and four brass posts its corners.
    r.lathe('MarbleWhite', x, z, [(2.9, 0), (2.9, 0.26), (2.76, 0.4)], 4, Q), r.lathe('ZelligeDado', x, z, [(2.72, 0.4), (2.6, 0.95)], 4, Q, caps=False), r.lathe('GoldTrim', x, z, [(2.7, 0.95), (2.82, 1.05), (2.7, 1.15)], 4, Q)
    y = 3.5
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = x + 1.82 * sx, z + 1.82 * sz
            r.lathe('MetalBrass', px, pz, [(0.2, 1.1), (0.22, 1.3), (0.1, 1.45), (0.085, 3.3), (0.16, 3.42), (0.085, 3.54), (0.085, 5.6), (0.2, 5.75)], 6)
            r.tube('MetalBrass', [(px, 5.7, pz), (x + 1.2 * sx, 6.6, z + 1.2 * sz), (x + 0.3 * sx, 7.1, z + 0.3 * sz)], 0.07, 4)
            r.tube('MetalBrass', [(px, 1.5, pz), (x + 1.35 * sx, 2.1, z + 1.35 * sz)], 0.06, 4)
    r.lathe('MetalBrass', x, z, [(0.3, 6.95), (0.42, 7.1), (0.42, 7.2), (0.12, 7.4), (0.12, top)], 8)
    R = 1.95
    n = 18
    r.lathe('ClothSky', x, z, [(R * math.sin(math.pi * k / 12), y - R * math.cos(math.pi * k / 12)) for k in range(13)], n, caps=False)
    g = r.rng
    on = lambda a, b, q=R + 0.03: (x + q * math.cos(b) * math.cos(a), y + q * math.sin(b), z + q * math.cos(b) * math.sin(a))

    def spot(a, b, s, mat='GlowStar'):
        c = Vector(on(a, b))
        t = Vector((-math.sin(a), 0, math.cos(a)))
        w = (c - Vector((x, y, z))).normalized().cross(t)
        for k in range(2):
            p, q = (t, w) if k else (w, t)
            r.poly(mat, [c + p * s, c + q * s * 0.22, c - p * s, c - q * s * 0.22])
    for k in range(110):
        spot(g.random() * TAU, math.asin(g.uniform(-0.95, 0.95)), 0.03 + 0.07 * g.random() ** 2)
    for k in range(9):
        a, b = TAU * k / 9 + 0.2, g.uniform(-0.5, 0.7)
        pts = []
        for j in range(5):
            pts.append((a, b)), spot(a, b, 0.13)
            a, b = a + g.uniform(-0.28, 0.34), b + g.uniform(-0.3, 0.3)
        for p, q in zip(pts, pts[1:]):
            m = [(lerp(p[0], q[0], t), lerp(p[1], q[1], t)) for t in (0, 0.5, 1)]
            r.tube('GoldTrim', [on(*v, R + 0.02) for v in m], 0.013, 3)
    # Its rings: the horizon's, the year's, the poles'.
    r.lattice_ring('MetalBrass', x, y, z, 2.36, 0.09, 28), r.lattice_ring('GoldTrim', x, y, z, 2.2, 0.06, 28, 0.41, 0.5), r.lattice_ring('MetalBrass', x, y, z, 2.14, 0.055, 28, math.pi / 2, 0.8), r.lattice_ring('GoldTrim', x, y, z, 2.26, 0.05, 28, 1.1, 2.2)
    r.light((x, y + 0.4, z - 2.9), MOON), r.light((x, y + 0.4, z + 2.9), MOON), r.light((x - 2.9, y, z), LAMP), r.light((x + 2.9, y, z), LAMP)
    # The stars' own circle on the floor.
    for q, m, h in ((5.2, 'GoldTrim', 0.012), (5.08, 'ZelligePanel', 0.018), (4.2, 'GoldTrim', 0.024), (4.1, 'MarbleLip', 0.03)):
        r.poly(m, [(x + q * math.cos(TAU * k / 32), h, z + q * math.sin(TAU * k / 32)) for k in range(32)])
    for k in range(12):
        a = TAU * k / 12
        r.star('GoldTrim', x + 4.63 * math.cos(a), 0.034, z + 4.63 * math.sin(a), 0.3, 4 + k % 3, 0.45, a)
    # Lamps that float.
    for k in range(9):
        a = TAU * k / 9 + 0.3
        q = 5.6 + 1.9 * (k % 3) / 2
        if (z + q * math.sin(a)) > 5:
            r.lantern(x + q * math.cos(a), 6.0, z + q * math.sin(a), 0.75, True, LAMP, False)
        else:
            r.lantern(x + q * math.cos(a), 4.2 + 0.7 * (k * 5 % 4) / 2, z + q * math.sin(a), 0.85, True, LAMP if k % 2 else MOON, False)
    # A long brass glass on the viewing step, against its wall.
    r.carpet(-3.4, 6.6, 3.4, 9.2, 2, ('CarpetBlue', 'ClothSaffron', 'ClothPurple'))
    return r


def big_jar(r, x, y, z, s, mat='ClothJar', dark='ClothJarDark'):
    """An oil jar as tall as a man (`s` 1: 1.9 m)."""
    r.lathe(mat, x, z, [(0.3 * s, y), (0.62 * s, y + 0.5 * s), (0.74 * s, y + 0.95 * s), (0.6 * s, y + 1.42 * s), (0.32 * s, y + 1.64 * s)], 10)
    r.lathe(dark, x, z, [(0.745 * s, y + 0.86 * s), (0.77 * s, y + 0.95 * s), (0.735 * s, y + 1.06 * s)], 10, caps=False)
    r.lathe(dark, x, z, [(0.32 * s, y + 1.64 * s), (0.42 * s, y + 1.76 * s), (0.42 * s, y + 1.86 * s), (0.3 * s, y + 1.88 * s)], 10)
    for k in range(2):
        a = math.pi * k
        c, d = math.cos(a), math.sin(a)
        r.tube(dark, [(x + c * 0.36 * s, y + 1.72 * s, z + d * 0.36 * s), (x + c * 0.68 * s, y + 1.72 * s, z + d * 0.6 * s), (x + c * 0.62 * s, y + 1.36 * s, z + d * 0.6 * s)], 0.05 * s, 4)


def jars():
    """The jar store: oil jars a man could hide in, on racks to the roof; carpets in rolls and sacks to vault."""
    r = PalaceRoom('jars')
    top = r.top
    g = r.rng
    for bid, b in list(r.brushes.items()):
        if b['kind'] != 'block':
            continue
        q = b['rect']
        x0, z0, x1, z1 = q['x0'], q['z0'], q['x1'], q['z1']
        w, d = x1 - x0, z1 - z0
        if bid.startswith('jars'):
            for a in (x0, x1):
                for c in (z0, z1):
                    r.box('PlanksDark', a - 0.1, 0, c - 0.1, a + 0.1, top, c + 0.1)
            for y, m in ((0.0, 'PlanksDark'), (2.15, 'PlanksCarved'), (4.1, 'PlanksCarved')):
                r.box(m, x0 - 0.06, y, z0 - 0.06, x1 + 0.06, y + 0.14, z1 + 0.06)
            along = w > d
            for level, y in enumerate((0.14, 2.29, 4.24)):
                n = 2 if level < 2 else 3
                for k in range(n):
                    t = (k + 0.5) / n
                    x, z = (lerp(x0, x1, t), (z0 + z1) / 2) if along else ((x0 + x1) / 2, lerp(z0, z1, t))
                    s = (1.02, 0.9, 0.7)[level]
                    m = ('ClothJar', 'ClothJarDark'), ('ZelligeFrieze', 'GoldTrim'), ('ClothJar', 'GoldTrim')
                    big_jar(r, x, y, z, s, *m[(k + level + len(bid)) % 3])
            if along:
                r.tube('PlanksCarved', [(x0, 1.3, z0 - 0.08), (x1, 1.3, z0 - 0.08)], 0.05, 4), r.tube('PlanksCarved', [(x0, 1.3, z1 + 0.08), (x1, 1.3, z1 + 0.08)], 0.05, 4)
            else:
                r.tube('PlanksCarved', [(x0 - 0.08, 1.3, z0), (x0 - 0.08, 1.3, z1)], 0.05, 4), r.tube('PlanksCarved', [(x1 + 0.08, 1.3, z0), (x1 + 0.08, 1.3, z1)], 0.05, 4)
        else:
            # A corner piled to the roof: carpets folded, sacks and bales over them.
            y, k = 0.0, 0
            x, z = (x0 + x1) / 2, (z0 + z1) / 2
            while y < top - 0.3:
                h = min(top - y, g.uniform(0.22, 0.5))
                e = g.uniform(-0.04, 0.12)
                m = ('CarpetRed', 'ClothSack', 'CarpetBlue', 'ClothSaffron', 'CarpetRed', 'ClothTeal')[k % 6]
                r.box(m, x0 - e, y, z0 - e, x1 + e, y + h - 0.03, z1 + e), r.box('ClothInk', x0 + 0.06, y + h - 0.04, z0 + 0.06, x1 - 0.06, y + h, z1 - 0.06)
                y, k = y + h, k + 1
    # The rails: rolled carpets in a pile, or sacks in a row.
    for bid, b in r.brushes.items():
        if b['kind'] != 'rail':
            continue
        (ax, az), (bx, bz) = (b['a']['x'], b['a']['z']), (b['b']['x'], b['b']['z'])
        if bid.startswith('carpets'):
            for dz, y, m in ((-0.22, 0.22, 'CarpetRed'), (0.22, 0.22, 'CarpetBlue'), (0, 0.6, 'CarpetRed')):
                r.tube(m, [(ax, y, az + dz), (bx, y, bz + dz)], 0.22, 8)
                for x in (ax, bx):
                    r.tube('ClothSaffron', [(x - 0.03, y, az + dz), (x + 0.03, y, az + dz)], 0.16, 8)
            for t in (0.2, 0.8):
                r.tube('ClothSack', [(lerp(ax, bx, t) + 0.0, 0.62 + 0.24 * math.sin(a), az + 0.24 * math.cos(a)) for a in (TAU * k / 8 for k in range(9))], 0.03, 3)
        else:
            n = 6
            for k in range(n):
                x = lerp(ax, bx, (k + 0.5) / n)
                r.lathe('ClothSack', x, az, [(0.3, 0), (0.36, 0.22), (0.33, 0.6), (0.2, 0.8), (0.24, 0.96)], 7, turn=k * 0.7)
                r.lathe(('ClothSpice', 'ClothSaffron', 'ClothTeal')[k % 3], x, az, [(0.2, 0.86), (0.12, 0.95), (0, 1.0)], 7)
    for x, z in ((0, 0), (0, -7), (0, 7), (7, 0), (-7, 0), (7, 8), (-7, -8), (7.5, -7), (-7.5, 7)):
        r.lantern(x, 4.0, z, 1.1 if x == z == 0 else 0.85)
    # A dark puddle where one leaked, spilt spice.
    for q, m, y in ((1.15, 'ClothInk', 0.012),):
        r.poly(m, [(2.6 + q * (1 + 0.2 * math.sin(3 * a)) * math.cos(a), y, 2.8 + 0.7 * q * math.sin(a)) for a in (TAU * k / 14 for k in range(14))])
    return r


def crown(r, x, y, z, rad, fruit, n=9):
    """A tree's crown: a cloud of leaf clumps, oranges among them."""
    g = r.rng
    for k in range(n):
        a = TAU * k / n + g.random() * 0.5
        q = rad * (0.62 if k % 2 else 0.3) * (1 if k else 0)
        s = rad * g.uniform(0.42, 0.55)
        c = (x + q * math.cos(a), y + g.uniform(-0.2, 0.55) * rad * 0.6, z + q * math.sin(a))
        r.rock('LeafDark' if k % 3 == 0 else 'LeafPalm' if k % 3 == 1 else 'LeafLight', c, (s, s * 0.78, s), k + int(x), 1, 0.45)
        for j in range(3):
            b, t = g.random() * TAU, g.uniform(-0.9, 0.5)
            r.rock(fruit, (c[0] + s * 0.95 * math.cos(b) * math.cos(t), c[1] + s * 0.78 * math.sin(t), c[2] + s * 0.95 * math.sin(b) * math.cos(t)), (0.12, 0.12, 0.12), j, 0, 0.0)


def garden():
    """The garden under a painted night: beds of orange trees and flowers, thin channels to a star of water."""
    r = PalaceRoom('garden', 'night')
    top = r.top
    g = r.rng
    for t in (0, Q):
        for q, m, y in ((3.6, 'MarbleLip', 0.012), (3.3, 'GoldTrim', 0.02), (3.2, 'WaterBasin', 0.028)):
            r.poly(m, [(q * math.cos(t + TAU * k / 4), y + t * 0.004, q * math.sin(t + TAU * k / 4)) for k in range(4)])
    for k in range(18):
        a, q = k * 2.4, 0.3 + 0.14 * k
        r.rock('LeafPalm', (q * math.cos(a), 0.036, q * math.sin(a)), (0.17, 0.015, 0.17), k, 1, 0.1), r.star('ClothBlossom', q * math.cos(a) + 0.06, 0.056, q * math.sin(a), 0.1, 5, 0.4)
    for k in range(4):
        a = math.pi / 2 * k
        for j in range(6):
            r.put('channel', (3.7 + j * 1.3) * math.cos(a), 0, (3.7 + j * 1.3) * math.sin(a), 1.3, 1, 1.1, a)
    for name in ('ne', 'nw', 'se', 'sw'):
        x, z = r.block(f'tree-{name}')
        sx, sz = (1 if x > 0 else -1), (1 if z > 0 else -1)
        # Its bed: soil, and a carpet of leaves and flowers no one trips on.
        for k in (1, 2, 3):
            b = r.brushes[f'bed-{name}{k}']['rect']
            r.flat('LeafSoil', b['x0'] + 0.32, b['z0'] + 0.32 if k == 1 else b['z0'] - 0.4, b['x1'] - 0.32, b['z1'] - 0.32 if k > 1 else b['z1'], 1.03) if sz > 0 else r.flat('LeafSoil', b['x0'] + 0.32, b['z0'] + (0.32 if k > 1 else 0), b['x1'] - 0.32, b['z1'] - (0.32 if k == 1 else -0.4), 1.03)
            for j in range(46 if k == 1 else 18):
                px, pz, s = g.uniform(b['x0'] + 0.5, b['x1'] - 0.5), g.uniform(b['z0'] + 0.5, b['z1'] - 0.5), g.uniform(0.22, 0.42)
                r.star(('LeafPalm', 'LeafLight', 'LeafDark')[j % 3], px, 1.036 + 0.0004 * (j % 20), pz, s, 5, 0.4, g.random())
                if j % 3 == 0:
                    r.star(('ClothBlossom', 'ClothRed', 'ClothPale', 'ClothSaffron')[j // 3 % 4], px, 1.052, pz, s * 0.62, 5, 0.5, g.random())
        # The tree: a tub that fills its Block's foot, a hedge in it, the trunk, a crown over head height.
        r.lathe('MarbleWhite', x, z, [(1.4, 1.0), (1.4, 1.14)], 4, Q), r.lathe('ZelligeDado', x, z, [(1.34, 1.14), (1.34, 1.75)], 4, Q, caps=False), r.lathe('GoldTrim', x, z, [(1.4, 1.75), (1.4, 1.87)], 4, Q)
        for a in (-0.55, 0.05, 0.6):
            for c in (-0.55, 0.05, 0.6):
                r.rock('LeafDark' if (a + c) % 0.2 < 0.1 else 'LeafPalm', (x + a, 2.2, z + c), (0.52, g.uniform(0.7, 1.0), 0.52), int(a * 9 + c * 5), 1, 0.4)
        orange = name in ('ne', 'sw')
        r.tube('BarkPalm', [(x, 1.7, z), (x + 0.12, 3.0, z - 0.1), (x - 0.05, 4.3, z), (x, 5.0, z)], [0.24, 0.2, 0.17, 0.12], 7)
        if orange:
            for a in range(4):
                b = a * 1.57 + 0.4
                r.tube('BarkPalm', [(x, 3.9, z), (x + 0.9 * math.cos(b), 4.9, z + 0.9 * math.sin(b))], [0.12, 0.05], 5)
            crown(r, x, 5.3, z, 2.1, 'ClothOrange', 11)
        else:
            for k in range(11):
                a = TAU * k / 11
                way, side = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
                c, up = Vector((x, 5.0, z)), 0.75 if k % 2 else 0.25
                sp = [c + way * t * 2.6 + Vector((0, up * math.sin(t * 2.6) - 1.05 * t * t, 0)) for t in (0, 0.25, 0.5, 0.75, 1.0)]
                w = (0.08, 0.4, 0.42, 0.28, 0.0)
                for i in range(4):
                    for e in (-1, 1):
                        p, q = sp[i], sp[i + 1]
                        f = [p, q, q + side * e * w[i + 1] - Vector((0, w[i + 1] * 0.6, 0)), p + side * e * w[i] - Vector((0, w[i] * 0.6, 0))]
                        r.poly('LeafPalm' if k % 2 else 'LeafLight', f if w[i + 1] else [f[0], f[1], f[3]])
            for a in range(5):
                r.rock('ClothSpice', (x + 0.28 * math.cos(a * 1.26), 4.75, z + 0.28 * math.sin(a * 1.26)), (0.17, 0.26, 0.17), a, 1, 0.1)
        r.lantern(x - sx * 2.9, 5.1, z - sz * 0.1, 0.8, True, LAMP)
        r.lantern(sx * 3.0, 4.6, sz * 3.0, 0.9, True, MOON)
    r.lantern(0, 5.0, 0, 1.2)
    for a in range(4):
        r.lantern(11.4 * math.cos(a * math.pi / 2), 4.2, 11.4 * math.sin(a * math.pi / 2), 0.9)
    return r


def screens():
    """The hall of screens: two galleries behind carved screens that look at each other over a great carpet, silk hung from the roof."""
    r = PalaceRoom('screens')
    top = r.top
    # A screen on each rail: posts, a carved net between them, a top board.
    for bid, b in r.brushes.items():
        if b['kind'] != 'rail':
            continue
        x, z0, z1 = b['a']['x'], b['a']['z'], b['b']['z']
        z0, z1 = sorted((z0, z1))
        fr = lambda u, y, d, x=x: (x + d, y, u)
        for z in (z0, (z0 + z1) / 2, z1):
            r.box('PlanksCarved', x - 0.1, 2, z - 0.1, x + 0.1, 3.56, z + 0.1), r.lathe('GoldTrim', x, z, [(0.14, 3.54), (0.2, 3.66), (0.1, 3.78), (0, 3.98)], 6)
        r.box('PlanksCarved', x - 0.07, 2.02, z0, x + 0.07, 2.2, z1), r.box('PlanksCarved', x - 0.07, 3.02, z0, x + 0.07, 3.12, z1), r.box('GoldTrim', x - 0.1, 3.44, z0, x + 0.1, 3.54, z1)
        for a, c in ((z0 + 0.1, (z0 + z1) / 2 - 0.1), ((z0 + z1) / 2 + 0.1, z1 - 0.1)):
            r.lattice(fr, a, c, 2.2, 3.02, 0.0, 0.4), r.lattice(fr, a, c, 3.12, 3.44, 0.0, 0.4)
    # Over them, silk in swags from the roof beams, gallery to gallery.
    for k, z in enumerate((-8, -4, 0, 4, 8)):
        cloth = ('ClothRed', 'ClothSaffron', 'ClothPurple', 'ClothSaffron', 'ClothTeal')[k]
        n = 16
        for i in range(n):
            a, b = -8 + 16 * i / n, -8 + 16 * (i + 1) / n
            sag = lambda u: top - 0.25 - 1.15 * abs(math.sin((u + 8) / 8 * math.pi)) ** 0.8
            r.poly(cloth, [(a, sag(a), z - 0.75), (b, sag(b), z - 0.75), (b, sag(b) - 0.18, z), (a, sag(a) - 0.18, z)]), r.poly(cloth, [(a, sag(a) - 0.18, z), (b, sag(b) - 0.18, z), (b, sag(b), z + 0.75), (a, sag(a), z + 0.75)])
    # The curtains: a Block of drawn silk hung from a gold crown.
    for bid, (m, m2) in (('curtain-ne', ('ClothRed', 'ClothPurple')), ('curtain-sw', ('ClothTeal', 'ClothBlue'))):
        x, z = r.block(bid)
        n = 32
        for y0, y1, q0, q1 in ((0.04, 1.5, 1.24, 1.08), (1.5, 3.2, 1.08, 1.1), (3.2, top - 0.9, 1.1, 1.0)):
            for k in range(n):
                a, b = TAU * k / n, TAU * (k + 1) / n
                p = lambda t, q, y: (x + (q + (0.09 if round(t / TAU * n) % 2 else -0.05)) * max(-0.82, min(0.82, math.cos(t))) * 1.18, y, z + (q + (0.09 if round(t / TAU * n) % 2 else -0.05)) * max(-0.82, min(0.82, math.sin(t))) * 1.18)
                r.poly(m if k % 4 < 2 else m2, [p(a, q0, y0), p(b, q0, y0), p(b, q1, y1), p(a, q1, y1)])
        r.lathe('GoldTrim', x, z, [(1.5, top - 1.0), (1.56, top - 0.9), (1.56, top - 0.7), (1.4, top - 0.6)], 4, Q), r.lathe('PlanksCarved', x, z, [(1.42, top - 0.6), (1.42, top)], 4, Q, caps=False)
        r.lathe('GoldTrim', x, z, [(1.5, 1.44), (1.54, 1.5), (1.5, 1.56)], 4, Q, caps=False)
    r.carpet(-4.2, -7.5, 4.2, 7.5), r.star('GoldTrim', 0, 0.04, 0, 1.9), r.star('CarpetBlue', 0, 0.046, 0, 1.7), r.star('ClothSaffron', 0, 0.052, 0, 0.7)
    for s in (-1, 1):
        r.carpet(min(s * 8.9, s * 11), -5, max(s * 8.9, s * 11), 5, 2, ('CarpetBlue', 'ClothTeal', 'ClothSaffron'))
        r.lantern(s * 10, 5.6, 4 * s, 0.9), r.lantern(s * 10, 5.6, -4 * s, 0.9), r.lantern(s * 5.6, 4.1, -9.6 * s, 0.9)
    r.lantern(0, 4.3, 0, 1.4), r.lantern(0, 4.4, -8.6, 0.9), r.lantern(0, 4.4, 8.6, 0.9)
    return r


def causeway():
    """The marble way over burning oil: lamps on chains down its length, an island to either hand."""
    r = PalaceRoom('causeway', 'night')
    top = r.top
    for z in (-10, -5, 0, 5, 10):
        r.put('floorstar', 0, 0, z, 0.8 if z else 1.5, 1, 0.8 if z else 1.5)
    for z in range(-12, 13):
        for x in (-1.45, 1.45):
            r.flat('ZelligeFrieze', x - 0.14, z - 0.36, x + 0.14, z + 0.36, 0.014)
    for s in (1, -1):
        r.put('floorstar', s * 7, 0, s * 7, 0.95, 1, 0.95)
        r.lantern(s * 7, 4.2, s * 7, 1.3, colour=LAMP)
        r.lantern(s * 7, 4.6, -s * 8, 0.9, True, MOON)
    for z in (-10, -4, 4, 10):
        r.lantern(0, 4.4, z, 0.95)
    # Six slender arches span the way high up, wall to wall, where chains hold the lamps.
    for z in (-7, 0, 7):
        r.arcade((-9.95, z), (9.95, z), 3.3 + 1.0, top, 'keel', 0.34, 0.5, rise=1.15)
        for s in (-1, 1):
            r.put('bracket', 0, 4.3, 0, fr=lambda u, y, d, s=s, z=z: (s * (10 - d), y, z + u))
    return r


def bars(r, x, z, w, d, y0, y1, step=0.46, mat='GoldTrim'):
    """Upright bars round a rectangle, rails across them."""
    for sx in (-1, 1):
        n = round(2 * d / step)
        for k in range(n + 1):
            r.tube(mat, [(x + sx * w, y0, z - d + 2 * d * k / n), (x + sx * w, y1, z - d + 2 * d * k / n)], 0.032, 3)
        n = round(2 * w / step)
        for k in range(n + 1):
            r.tube(mat, [(x - w + 2 * w * k / n, y0, z + sx * d), (x - w + 2 * w * k / n, y1, z + sx * d)], 0.032, 3)
    for y in (y0 + 0.05, y1):
        for sx in (-1, 1):
            r.box(mat, x + sx * w - 0.05, y - 0.05, z - d, x + sx * w + 0.05, y + 0.05, z + d), r.box(mat, x - w, y - 0.05, z + sx * d - 0.05, x + w, y + 0.05, z + sx * d + 0.05)


def bird(r, x, y, z, turn, mat, tail, s=1.0):
    c, d = math.cos(turn), math.sin(turn)
    at = lambda f, h, e: (x + (f * c - e * d) * s, y + h * s, z + (f * d + e * c) * s)
    r.tube(mat, [at(-0.16, 0.06, 0), at(0, 0.14, 0), at(0.12, 0.26, 0), at(0.17, 0.36, 0), at(0.24, 0.36, 0)], [0.05, 0.12, 0.09, 0.08, 0.02], 6)
    r.poly('ClothSaffron', [at(0.22, 0.38, 0.02), at(0.31, 0.33, 0), at(0.22, 0.33, -0.02)])
    for e in (-1, 0, 1):
        r.poly(tail, [at(-0.12, 0.08, 0), at(-0.4, -0.24, e * 0.12 - 0.04), at(-0.46, -0.34, e * 0.14), at(-0.4, -0.24, e * 0.12 + 0.04)])


def tiger(r, x, y, z, size=1.0):
    """A tiger asleep, nose on its paws, along z."""
    m = 'ClothTiger'
    lay = r.faces
    r.faces = {}
    body = [(0, 0.36, 0.95), (0.02, 0.44, 0.6), (0.06, 0.46, 0.1), (0.04, 0.44, -0.45), (-0.02, 0.38, -0.85)]
    rad = [0.26, 0.4, 0.4, 0.42, 0.28]
    r.tube(m, [(x + a, y + b, z + c) for a, b, c in body], rad, 9, 1.0)
    # Haunches, shoulders, paws.
    for s in (-1, 1):
        r.rock(m, (x + s * 0.34, y + 0.32, z - 0.55), (0.24, 0.32, 0.36), 1, 1, 0.05), r.rock(m, (x + s * 0.3, y + 0.28, z + 0.6), (0.2, 0.28, 0.28), 2, 1, 0.05)
        r.tube(m, [(x + s * 0.3, y + 0.12, z + 0.6), (x + s * 0.24, y + 0.1, z + 1.35)], [0.13, 0.11], 6), r.rock('ClothPale', (x + s * 0.24, y + 0.1, z + 1.42), (0.13, 0.1, 0.14), 3, 1, 0.05)
        r.tube(m, [(x + s * 0.42, y + 0.12, z - 0.7), (x + s * 0.5, y + 0.1, z - 0.2)], [0.13, 0.1], 6)
    # Its head on them.
    hx, hy, hz = x + 0.02, y + 0.42, z + 1.2
    r.rock(m, (hx, hy, hz), (0.27, 0.23, 0.27), 5, 2, 0.05), r.rock('ClothPale', (hx, hy - 0.08, hz + 0.23), (0.15, 0.11, 0.13), 6, 1, 0.04), r.rock('ClothStripe', (hx, hy - 0.01, hz + 0.35), (0.045, 0.03, 0.03), 0, 1, 0)
    for s in (-1, 1):
        r.rock(m, (hx + s * 0.19, hy + 0.21, hz - 0.04), (0.08, 0.09, 0.05), 7, 1, 0.02), r.rock('ClothPale', (hx + s * 0.22, hy - 0.08, hz + 0.1), (0.1, 0.13, 0.12), 8, 1, 0.05)
        r.box('ClothStripe', min(hx + s * 0.08, hx + s * 0.17), hy + 0.05, hz + 0.235, max(hx + s * 0.08, hx + s * 0.17), hy + 0.075, hz + 0.265)
    for k in range(3):
        r.box('ClothStripe', hx - 0.1 + 0.02 * k, hy + 0.13 + 0.035 * k, hz + 0.19 - 0.07 * k, hx + 0.1 - 0.02 * k, hy + 0.15 + 0.035 * k, hz + 0.2 - 0.05 * k)
    # Stripes: bands over its back, thin at their ends.
    for k in range(10):
        t = (k + 0.6) / 10
        cz = lerp(0.85, -0.85, t)
        i = min(3, int(t * 4))
        q = lerp(rad[i], rad[i + 1], t * 4 - i) + 0.012
        cy, cx = lerp(body[i][1], body[i + 1][1], t * 4 - i), lerp(body[i][0], body[i + 1][0], t * 4 - i)
        arc = [math.radians(a) for a in (5, 40, 75, 105, 140, 175)]
        for a, b in zip(arc, arc[1:]):
            w = lambda t: 0.055 * math.sin(t) + 0.008
            p = lambda t, o: (x + cx + q * math.cos(t), y + cy + q * math.sin(t), z + cz + o + 0.05 * math.sin(3 * t + k))
            r.poly('ClothStripe', [p(a, -w(a)), p(b, -w(b)), p(b, w(b)), p(a, w(a))])
    r.tube(m, [(x, y + 0.3, z - 1.0), (x + 0.3, y + 0.12, z - 1.35), (x + 0.62, y + 0.1, z - 1.1), (x + 0.68, y + 0.1, z - 0.6)], [0.08, 0.07, 0.065, 0.06], 6), r.rock('ClothStripe', (x + 0.68, y + 0.1, z - 0.5), (0.07, 0.07, 0.14), 2, 1, 0.03)
    for key, polys in r.faces.items():
        lay.setdefault(key, []).extend([[(x + (p[0] - x) * size, y + (p[1] - y) * size, z + (p[2] - z) * size) for p in pts] for pts in polys])
    r.faces = lay


def menagerie():
    """The menagerie: a tiger asleep in a gilded cage, birds in two more, a keeper's walk over them."""
    r = PalaceRoom('menagerie')
    top = r.top

    def cage(bid, h, domes):
        b = r.brushes[bid]['rect']
        x, z, w, d = (b['x0'] + b['x1']) / 2, (b['z0'] + b['z1']) / 2, (b['x1'] - b['x0']) / 2, (b['z1'] - b['z0']) / 2
        r.box('MarbleWhite', x - w - 0.04, 0, z - d - 0.04, x + w + 0.04, 0.34, z + d + 0.04), r.box('ZelligeDado', x - w, 0.34, z - d, x + w, 0.66, z + d), r.box('GoldTrim', x - w - 0.04, 0.66, z - d - 0.04, x + w + 0.04, 0.76, z + d + 0.04)
        bars(r, x, z, w - 0.06, d - 0.06, 0.76, h)
        for sx in (-1, 1):
            for sz in (-1, 1):
                r.lathe('GoldTrim', x + sx * (w - 0.06), z + sz * (d - 0.06), [(0.12, 0.76), (0.09, h), (0.17, h + 0.1), (0.2, h + 0.22), (0.08, h + 0.42), (0, h + 0.62)], 6)
        for cz, q in domes:
            for k in range(14):
                a = TAU * k / 14
                r.tube('GoldTrim', [(x + q * s * math.cos(a), h + t * 1.35, z + cz + q * s * math.sin(a)) for s, t in ((1, 0), (1.04, 0.25), (0.86, 0.6), (0.42, 0.88), (0, 1.08))], 0.03, 3)
            r.lathe('GoldTrim', x, z + cz, [(0.1, h + 1.4), (0.16, h + 1.52), (0.05, h + 1.62), (0, h + 1.9)], 6)
            r.tube('MetalBrass', [(x, h + 1.6, z + cz), (x, top, z + cz)], 0.03, 3)
        return x, z, w, d

    x, z, w, d = cage('tiger', 3.1, ((-1.0, 0.92), (1.0, 0.92)))
    r.flat('ClothSack', x - 0.94, z - 1.94, x + 0.94, z + 1.94, 0.77), r.flat('CarpetRed', x - 0.8, z - 1.7, x + 0.8, z + 1.7, 0.775)
    tiger(r, x - 0.06, 0.78, z - 0.1, 1.28)
    r.light((x, 2.7, z), LAMP)
    for bid, seed in (('aviary-se', 1), ('aviary-sw', 2)):
        x, z, w, d = cage(bid, 3.3, ((0, 1.9),))
        # A dead tree for perches, birds on it.
        r.tube('BarkPalm', [(x, 0.7, z), (x + 0.1, 2.0, z), (x - 0.1, 3.4, z + 0.1)], [0.2, 0.15, 0.07], 6)
        r.flat('ClothSack', x - 1.94, z - 1.94, x + 1.94, z + 1.94, 0.77)
        g = r.rng
        for k in range(6):
            a, y = TAU * k / 6 + seed, 1.5 + 0.34 * k
            q = 1.35 if k < 4 else 0.95
            tip = (x + q * math.cos(a), y + 0.4, z + q * math.sin(a))
            r.tube('BarkPalm', [(x, y, z), tip], [0.08, 0.035], 5)
            for t in (0.62, 0.95):
                m = ('ClothBird', 'ClothBirdRed', 'ClothBird2', 'ClothSaffron')[(k + seed + int(t * 3)) % 4]
                bird(r, lerp(x, tip[0], t), lerp(y, tip[1], t) + 0.05, lerp(z, tip[2], t), a + 1.5 * t + k, m, ('ClothBird2', 'ClothSaffron', 'ClothBirdRed')[(k + seed) % 3], 1.25)
        for k in range(16):
            r.star(('ClothBird', 'ClothBirdRed', 'ClothPale')[k % 3], x + g.uniform(-1.6, 1.6), 0.78 + 0.0005 * k, z + g.uniform(-1.6, 1.6), 0.12, 2, 0.3, g.random() * TAU)
        r.lantern(x + (2.0 if x < 0 else -2.0) * 1.6, 4.0, z, 0.9)
    # Little cages of songbirds hung among the lamps.
    for k, (x, z) in enumerate(((-5, 4.4), (5, 4.4), (-9.4, -3.6), (9.4, -3.6), (0, -9.5))):
        y = 4.3
        r.lathe('GoldTrim', x, z, [(0.42, y), (0.46, y + 0.06), (0.42, y + 0.1)], 10)
        for j in range(10):
            a = TAU * j / 10
            r.tube('GoldTrim', [(x + q * math.cos(a), y + h, z + q * math.sin(a)) for q, h in ((0.42, 0.08), (0.44, 0.6), (0.3, 0.9), (0, 1.08))], 0.018, 3)
        bird(r, x, y + 0.25, z, k * 1.3, ('ClothSaffron', 'ClothBird', 'ClothBirdRed')[k % 3], 'ClothBird2', 0.9), r.put('chain', x, y + 1.05, z, 1, top - y - 1.05, 1)
    # Straw about the cages, a ring let into the floor.
    g = r.rng
    for q, m, y in ((3.9, 'GoldTrim', 0.012), (3.75, 'ZelligePanel', 0.018), (3.2, 'GoldTrim', 0.024), (3.08, 'MarbleLip', 0.03)):
        for k in range(32):
            a, b = TAU * k / 32, TAU * (k + 1) / 32
            r.poly(m, [(q * math.cos(a), y, 2 + q * math.sin(a)), (q * math.cos(b), y, 2 + q * math.sin(b)), (0, y, 2)])
    r.lantern(0, 4.4, -4.5, 1.2), r.lantern(-9.8, 5.8, 10, 0.9), r.lantern(9.8, 5.8, 10, 0.9), r.lantern(-4, 4.2, 7, 0.8, True), r.lantern(4, 4.2, 7, 0.8, True)
    return r


def divan():
    """The divan: a domed pavilion of scalloped arches over a great carpet, cushioned daises in two corners, lamps of coloured glass."""
    r = PalaceRoom('divan')
    top = r.top
    for p in ('ne', 'nw', 'se', 'sw'):
        r.pillar(f'column-{p}', 4.0)
    for s in (-1, 1):
        r.arcade((-5.4, s * 6), (5.4, s * 6), 4.0, top, rise=2.1), r.arcade((s * 6, -5.4), (s * 6, 5.4), 4.0, top, rise=2.1)
        for e in (-1, 1):
            r.arcade((s * 6.6, e * 6), (s * 12.95, e * 6), 4.0, top, rise=2.1), r.arcade((e * 6, s * 6.6), (e * 6, s * 12.95), 4.0, top, rise=2.1)
    # Under the pavilion's roof, silk drawn up to its middle, and the great lamp.
    for k in range(16):
        a, b = TAU * k / 16, TAU * (k + 1) / 16
        edge = lambda t: min(5.6 / max(abs(math.cos(t)), abs(math.sin(t))), 6.4)
        for t0, t1 in ((0.06, 0.36), (0.36, 0.7), (0.7, 1.0)):
            h = lambda t: top - 0.12 - 0.75 * math.sin(math.pi * t) * 0.8
            p = lambda t, c: (edge(c) * t * math.cos(c), h(t), edge(c) * t * math.sin(c))
            r.poly('ClothRed' if k % 2 else 'ClothSaffron', [p(t0, a), p(t0, b), p(t1, b), p(t1, a)])
    r.lantern(0, 3.95, 0, 1.6)
    for k in range(6):
        a = TAU * (k + 0.5) / 6
        r.lantern(2.7 * math.cos(a), 4.3 + 0.35 * (k % 2), 2.7 * math.sin(a), 0.8, True, None)
    for x, z, c in ((9.6, 0, RUBY), (-9.6, 0, TEAL), (0, 9.6, TEAL), (0, -9.6, RUBY)):
        r.lantern(x, 3.95, z, 1.0, colour=c)
    r.lantern(10.2, 4.6, 11, 0.9), r.lantern(-10.2, 4.6, -11, 0.9)
    r.carpet(-4.3, -4.3, 4.3, 4.3), r.star('GoldTrim', 0, 0.04, 0, 2.0), r.star('CarpetBlue', 0, 0.046, 0, 1.8), r.star('ClothSaffron', 0, 0.052, 0, 0.7)
    r.carpet(-10.4, 7.4, -7.6, 11.2, 0, ('CarpetBlue', 'ClothTeal', 'ClothSaffron')), r.carpet(7.6, -11.2, 10.4, -7.4, 0, ('CarpetBlue', 'ClothTeal', 'ClothSaffron'))
    r.carpet(8.0, 9.6, 12.2, 12.2, 1), r.carpet(-12.2, -12.2, -8.0, -9.6, 1)
    return r


def alcazar():
    """The alcazar: two-tiered arches either side of a water channel, up to the sultan's own bed under its canopy."""
    r = PalaceRoom('alcazar')
    top = r.top
    for s, e in ((1, 'e'), (-1, 'w')):
        for k in (1, 2):
            r.pillar(f'column-{e}{k}', 3.6, 'drum')
        for z0, z1 in ((-9.4, -6.6), (-10.6, -12.95)):
            r.arcade((s * 5, z0), (s * 5, z1), 3.6, 6.0), r.arcade((s * 5, z0), (s * 5, z1), 6.0, top, deep=0.36)
        for z in (-10, -6):
            r.arcade((s * 5.6, z), (s * 9.95, z), 3.6, 6.2), r.arcade((s * 5.6, z), (s * 9.95, z), 6.1, top, deep=0.36)
        # Light towers at the stair's foot: a tiled drum, a gallery, a gilded onion dome.
        x, z = r.block(f'column-{e}3')
        q = math.pi / 8
        r.lathe('MarbleWhite', x, z, [(1.38, 0), (1.38, 0.3), (1.15, 0.45)], 8, q), r.lathe('ZelligeDado', x, z, [(1.08, 0.4), (1.02, 3.0)], 8, q), r.lathe('GoldTrim', x, z, [(1.04, 2.95), (1.28, 3.3), (1.28, 3.42)], 8, q)
        r.lathe('GlowLamp', x, z, [(0.6, 3.4), (0.6, 4.6)], 8, q)
        for k in range(8):
            a = TAU * k / 8 + q
            r.lathe('MarbleWhite', x + 0.95 * math.cos(a), z + 0.95 * math.sin(a), [(0.12, 3.4), (0.08, 3.55), (0.08, 4.4), (0.14, 4.6)], 6)
        r.lathe('MarbleWhite', x, z, [(1.24, 4.58), (1.24, 4.8)], 8, q), r.lathe('GoldTrim', x, z, [(0.85, 4.8), (1.12, 5.25), (1.0, 5.8), (0.5, 6.4), (0.1, 6.8), (0.16, 6.95), (0, 7.4)], 8, q)
        r.light((x - s * 1.4, 3.9, z - 1.2), LAMP)
        r.lantern(s * 7.9, 3.95, -8, 0.9), r.lantern(s * 6.4, 5.6, 10, 1.0)
    for z in (-10, -6):
        r.arcade((-4.4, z), (4.4, z), 3.6, top, rise=2.7)
    # The channel, a star basin at its head.
    r.flat('MarbleLip', -0.95, -12.6, 0.95, 1.9, 0.012), r.flat('GoldTrim', -0.72, -12.4, 0.72, 1.7, 0.02), r.flat('WaterBasin', -0.62, -12.3, 0.62, 1.6, 0.028)
    r.put('basin', 0, 0.012, -3, 1.45, 1, 1.45)
    # The bed's end: a canopy over the head of it on the wall, carpets, cushions.
    # Where that wall holds a doorway instead, there is none.
    n = r.wall('n')
    r.node = 'wall_n'
    r.box('ClothPurple', -1.5, 2, 0, 1.5, 2.42, 0.44, n), r.box('GoldTrim', -1.55, 2.02, 0.36, 1.55, 2.12, 0.45, n)
    for k in range(5):
        r.cushion(('ClothRed', 'ClothSaffron', 'ClothTeal')[k % 3], -1.1 + 0.55 * k, 2.6, 12.72, 0.27, 0.24, 0.16)
    r.lathe('GoldTrim', 0, 0.3, [(0.55, 6.5), (0.62, 6.62), (0.4, 6.95), (0.1, 7.2), (0, 7.5)], 10, squash=(1, 0.6), fr=n)
    for s in (-1, 1):
        for k in range(7):
            a, b = 0.08 + 0.075 * k, 0.08 + 0.075 * (k + 1)
            y = [(6.55, 1.0, 0.3), (4.6, 2.6, 0.38), (3.6, 3.5, 0.3), (2.1, 3.1, 0.16)]
            for (y0, w0, d0), (y1, w1, d1) in zip(y, y[1:]):
                f = lambda t, w: s * w * lerp(0.45, 1.05, t / 0.6)
                o = 0.05 * (k % 2)
                r.poly('ClothRed' if k % 2 else 'ClothPurple', [n(f(a, w0), y0, d0 + o), n(f(b, w0), y0, d0 - o + 0.05), n(f(b, w1), y1, d1 - o + 0.05), n(f(a, w1), y1, d1 + o)])
        r.box('GoldTrim', min(s * 2.0, s * 3.4), 3.5, 0, max(s * 2.0, s * 3.4), 3.6, 0.42, n)
    r.node = 'base'
    for s in (-1, 1):
        r.carpet(min(s * 3.0, s * 8.8), 8.2, max(s * 3.0, s * 8.8), 11.6, 2, ('CarpetBlue', 'ClothTeal', 'ClothSaffron'))
    r.carpet(-1.7, 7.4, 1.7, 12.2, 2)
    r.lantern(0, 4.5, -8, 1.1), r.lantern(0, 4.6, -1.0, 1.3), r.lantern(0, 5.9, 9.8, 0.9)
    return r


ROOMS = [sultan, lamp, bathhouse, library, observatory, jars, garden, screens, causeway, menagerie, divan, alcazar]
