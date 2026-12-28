"""
The frozen keep's rooms (docs/plans/frozen-keep-dungeon.md; built by art/build_rooms.py with the other themes' rooms): what stands in and hangs over each.

The keep's kit lays a room's shell as it does any Hall's (src/render/frostkeepKit.ts, `ROOM_STYLES`): its walls, doorways, ledges, stairs, the ice round black water, the ceiling. A model
here adds the rest, and draws every Block its room file has. It uses the kit's own materials, shapes and parts (`draw`, `put`), and the palettes the kit draws a Hall in, so the two are one place.
"""
import math
import re

import build_frostkeep_kit as kit
from room_kit import MATERIALS, ROOT, TAU, Room, lerp

KIT = kit.K
BLUE, GOLD, VIOLET, GREEN = '#7cb8ff', '#ffdca0', '#c4b0ff', '#5cb09c'
# The kit's palettes, read from where they are (src/render/frostkeepKit.ts, `TONES`).
TONES = {
    name: {k: int(v, 16) for k, v in re.findall(r'(\w+): 0x(\w+)', row)}
    for name, row in re.findall(r'^  (\w+): \{ (WardSlab.*) \},$', (ROOT / 'src/render/frostkeepKit.ts').read_text(), re.M)
}


def clip(pts, x0, z0, x1, z1):
    """The part of flat polygon `pts` (x, z) in a rect."""
    for axis, at, more in ((0, x0, True), (0, x1, False), (1, z0, True), (1, z1, False)):
        out = []
        for p, q in zip(pts, pts[1:] + pts[:1]):
            a, b = (p[axis] >= at) == more or p[axis] == at, (q[axis] >= at) == more or q[axis] == at
            if a:
                out.append(p)
            if a != b:
                t = (at - p[axis]) / (q[axis] - p[axis])
                out.append((lerp(p[0], q[0], t), lerp(p[1], q[1], t)))
        pts = out
        if len(pts) < 3:
            return []
    return pts


class Pen(Room):
    """Draws the kit's shapes ((u, y, d): along, up, out) into a room, in a frame of its own."""

    def __init__(self, room, fr):
        self.room, self.fr, self.rng = room, fr, room.rng

    def poly(self, mat, pts):
        self.room.poly(mat, [self.fr(*p) for p in pts])


class KeepRoom(Room):
    def __init__(self, name, tone=None):
        super().__init__(name, 'frostkeep')
        self.palette, self.tone = TONES.get(tone, {}), tone

    # --- reading the room ---------------------------------------------------------------------------------------------------------------
    def solid(self, x, z, y, floor):
        """As the other rooms', and by a Rail or Wall set at any angle."""
        for b in self.raw['brushes']:
            if b['kind'] == 'wall' and y <= b['top'] + 0.9 or b['kind'] == 'rail' and b['y'] - 0.1 < y <= b['y'] + b['height'] + 0.9:
                line = [b['a'], *b.get('via', []), b['b']]
                for p, q in zip(line, line[1:]):
                    dx, dz = q['x'] - p['x'], q['z'] - p['z']
                    t = max(0, min(1, ((x - p['x']) * dx + (z - p['z']) * dz) / (dx * dx + dz * dz)))
                    if math.hypot(x - p['x'] - dx * t, z - p['z'] - dz * t) <= 0.05:
                        return True
        return super().solid(x, z, y, floor)

    def pool(self, x, z):
        """Whether (x, z) is over black water."""
        for b in self.raw['brushes']:
            if b['kind'] != 'hole':
                continue
            if 'outline' not in b:
                if b['rect']['x0'] < x < b['rect']['x1'] and b['rect']['z0'] < z < b['rect']['z1']:
                    return True
                continue
            o = b['outline']
            if all((q['x'] - p['x']) * (z - p['z']) - (q['z'] - p['z']) * (x - p['x']) > 1e-6 for p, q in zip(o, o[1:] + o[:1])):
                return True
        return False

    def steps_of(self, bid):
        """A stair's steps as they are drawn (`mapModel.ts`): each tread's rect and height, from its foot up."""
        b = self.brushes[bid]
        r, n = b['rect'], max(1, math.ceil((b['hi'] - b['lo']) / 0.25 - 1e-9))
        for k in range(n):
            t0, t1 = k / n, (k + 1) / n
            y = lerp(b['lo'], b['hi'], t1)
            x0, x1, z0, z1 = r['x0'], r['x1'], r['z0'], r['z1']
            yield {'n': (x0, lerp(z0, z1, t0), x1, lerp(z0, z1, t1)), 's': (x0, lerp(z1, z0, t1), x1, lerp(z1, z0, t0)), 'e': (lerp(x0, x1, t0), z0, lerp(x0, x1, t1), z1), 'w': (lerp(x1, x0, t1), z0, lerp(x1, x0, t0), z1)}[b['up']], y

    def tucked(self, p):
        """Left alone over black water, and on a stair's steps."""
        if self.pool(p[0], p[2]):
            return p
        for b in self.raw['brushes']:
            if b['kind'] == 'ramp' and b['rect']['x0'] <= p[0] <= b['rect']['x1'] and b['rect']['z0'] <= p[2] <= b['rect']['z1'] and p[1] <= self.floor(p[0], p[2]) + 0.3:
                return p
        return super().tucked(p)

    # --- laying shapes -----------------------------------------------------------------------------------------------------------------
    def poly(self, mat, pts):
        """In the room's palette. A name's own colour ends at `_`: triplanar.ts reads what is before it."""
        if mat in self.palette:
            name = f'{mat}_{self.tone}'
            MATERIALS.setdefault(name, (self.palette[mat], *([self.palette[mat], MATERIALS[mat][2]] if len(MATERIALS[mat]) > 1 else [])))
            mat = name
        super().poly(mat, pts)

    @staticmethod
    def at(x, y, z, turn=0.0, tip=0.0):
        """A frame at (x, y, z): u along (+x at turn 0), y up, d out (+z), turned round the vertical, then leant forward by `tip`."""
        c, s, a, b = math.cos(turn), math.sin(turn), math.cos(tip), math.sin(tip)

        def fr(u, h, d):
            h, d = h * a - d * b, h * b + d * a
            return (x + u * c - d * s, y + h, z + u * s + d * c)
        return fr

    def draw(self, fr, shapes):
        """Run `shapes`, which lays with the kit's own helpers (`kit.seal`, `kit.figure`...), in frame `fr`."""
        kit.K = Pen(self, fr)
        try:
            shapes(kit.K)
        finally:
            kit.K = KIT

    def put(self, part, x, y, z, sx=1.0, sy=1.0, sz=1.0, turn=0.0, fr=None):
        """A part of the kit at (x, y, z), stretched, turned; or in frame `fr`."""
        fr = fr or self.at(x, y, z, turn)
        for (node, mat), polys in KIT.faces.items():
            if node == part:
                for pts in polys:
                    if not any(all(abs(p[a] - at) < 1e-3 for p in pts) for a, at in KIT.hidden.get(part, ()) if a != 2):
                        self.poly(mat, [fr(p[0] * sx, p[1] * sy, p[2] * sz) for p in pts])

    def sides(self, bid):
        """A Block's four sides: a frame each, and half its length."""
        b = self.brushes[bid]['rect']
        x, z, w, d = (b['x0'] + b['x1']) / 2, (b['z0'] + b['z1']) / 2, (b['x1'] - b['x0']) / 2, (b['z1'] - b['z0']) / 2
        return {'n': (self.at(x, 0, z + d, 0), w), 's': (self.at(x, 0, z - d, math.pi), w), 'e': (self.at(x + w, 0, z, -math.pi / 2), d), 'w': (self.at(x - w, 0, z, math.pi / 2), d)}

    def rail(self, bid):
        """A Rail's or Wall's frame (u along it from its middle, d across it) and half its length."""
        b = self.brushes[bid]
        (ax, az), (bx, bz) = ((b[k]['x'], b[k]['z']) for k in 'ab')
        return self.at((ax + bx) / 2, 0, (az + bz) / 2, math.atan2(bz - az, bx - ax)), math.hypot(bx - ax, bz - az) / 2

    def flat(self, mat, pts, y):
        """A flat shape `y` over the floor under it, laid over every step of a stair it crosses. `pts`: (x, z)."""
        ramps = [b for b in self.raw['brushes'] if b['kind'] == 'ramp']
        for b in ramps:
            for rect, top in self.steps_of(b['id']):
                part = clip(pts, *rect)
                if part:
                    self.poly(mat, [(px, top + y, pz) for px, pz in part])
        m = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        if not any(b['rect']['x0'] < m[0] < b['rect']['x1'] and b['rect']['z0'] < m[1] < b['rect']['z1'] for b in ramps):
            self.poly(mat, [(px, self.floor(*m) + y, pz) for px, pz in pts])

    def chain(self, p, q, r=0.05):
        """As the other rooms', its links in proportion; a thick one's are open."""
        open_ = r >= 0.1
        l = math.dist(p, q)
        n = max(2, round(l / (r * 3.6 if open_ else max(0.24, r * 5.5))))
        u = [(q[k] - p[k]) / l for k in range(3)]
        a = (1, 0, 0) if abs(u[0]) < 0.8 else (0, 0, 1)
        dot = sum(a[k] * u[k] for k in range(3))
        a = [a[k] - dot * u[k] for k in range(3)]
        m = math.sqrt(sum(c * c for c in a))
        a = [c / m for c in a]
        b = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]]
        h, e = l / n * 0.66, r * 0.3
        for k in range(n):
            c = [lerp(p[j], q[j], (k + 0.5) / n) for j in range(3)]
            w, v = (a, b) if k % 2 else (b, a)
            at = lambda x, y, z: tuple(c[j] + w[j] * x + u[j] * y + v[j] * z for j in range(3))
            if not open_:
                self.hexa('MetalIron', [at(x, y, z) for y in (-h, h) for x, z in ((-r, -r / 2), (r, -r / 2), (r, r / 2), (-r, r / 2))])
                continue
            for x0, x1, y0, y1 in ((-r, -r + 2 * e, -h, h), (r - 2 * e, r, -h, h), (-r + 2 * e, r - 2 * e, -h, -h + 2 * e), (-r + 2 * e, r - 2 * e, h - 2 * e, h)):
                self.hexa('MetalIron', [at(x, y, z) for y in (y0, y1) for x, z in ((x0, -e), (x1, -e), (x1, e), (x0, e))])

    def lantern(self, x, y, z, colour=BLUE, s=1.0):
        """One of the kit's lanterns, its flame at `y`, on its chain."""
        # Its foot, and the ice on that, over a Fighter's head.
        y = max(y, self.floor(x, z) + 3.3 + 0.74 * s)
        self.put('lantern', x, y - 0.4 * s, z, s, s, s)
        self.put('chain', x, y + 0.7 * s, z, 1, self.top - y - 0.7 * s, 1)
        if colour:
            self.light((x, y, z), colour)

    def stone(self, fr, w, h, d0, d1, mat='WardSlab', edge='WardEdge', top=0.0, e=0.07, y0=0.0):
        """A dressed stone against something: `w` half as wide, its face `d0` out at its foot and `d1` at `h`, its edges cut."""
        self.draw(fr, lambda k: (
            k.poly(mat, [(-w + e, y0, d0), (w - e, y0, d0), (w - e - top, h, d1), (-w + e + top, h, d1)]),
            k.poly(edge, [(-w, y0, d0 - 0.1), (-w + e, y0, d0), (-w + e + top, h, d1), (-w + top, h, d1 - 0.1)]),
            k.poly(edge, [(w - e, y0, d0), (w, y0, d0 - 0.1), (w - top, h, d1 - 0.1), (w - e - top, h, d1)]),
            k.poly('WardDark', [(-w, y0, d0 - 0.1), (-w + top, h, d1 - 0.1), (-w + top, h, -0.05), (-w, y0, -0.05)]),
            k.poly('WardDark', [(w, y0, -0.05), (w - top, h, -0.05), (w - top, h, d1 - 0.1), (w, y0, d0 - 0.1)]),
            k.poly('WardLip', [(-w + top, h, -0.05), (-w + top, h, d1 - 0.1), (-w + e + top, h, d1), (w - e - top, h, d1), (w - top, h, d1 - 0.1), (w - top, h, -0.05)])))

    def monolith(self, bid, top=None, seals='', ragged=0.0, line=True):
        """A Block as one great leaning stone (each side a slab from corner to corner), up to `top`: `seals`, the sides with a seal cut in them."""
        top = self.top if top is None else top
        for side, (fr, w) in self.sides(bid).items():
            h = top - (self.rng.random() * ragged if ragged else 0)
            low = 3.4
            self.stone(fr, w + 0.24, low, 0.38, 0.2, top=0.08)
            self.stone(fr, w + 0.12, h, 0.17, 0.04, y0=low, top=0.04)
            if line:
                self.draw(fr, lambda k, w=w: (kit.box('MetalSilver', -w - 0.3, 1.04, 0.2, w + 0.3, 1.14, 0.385), kit.box('SealBand', -w - 0.2, low - 0.05, 0.1, w + 0.2, low + 0.07, 0.24)))
            if side in seals:
                self.draw(fr, lambda k, w=w: kit.seal('MetalSilver', 0, 2.2, min(0.8, w * 0.7), lambda y: lerp(0.38, 0.2, y / low) + 0.015, n=16))

    def ice(self, fr, u0, u1, y0, y1, out, seed=1, fold=0.5):
        """Ice in upright folds from `u0` to `u1`, `out(u, y)` out."""
        n = 2 * max(1, round((u1 - u0) / fold / 2))
        ys = [y0, lerp(y0, y1, 0.06), lerp(y0, y1, 0.36), lerp(y0, y1, 0.7), y1]
        g = kit.rnd(seed)
        us = [lerp(u0, u1, k / n) for k in range(n + 1)]
        deep = {u: (0.0 if k % 2 else g(0.1, 0.17)) for k, u in enumerate(us)}
        self.draw(fr, lambda k: kit.ice(us, ys, lambda u, y: max(0.0, out(u, y) - deep[u]), seed))

    def icicles(self, x0, z0, x1, z1, y, n, long=1.2):
        """Icicles along a line at height `y`, none lower than a Fighter's reach."""
        g = self.rng
        for k in range(n):
            t = (k + 0.5) / n
            x, z = lerp(x0, x1, t) + g.uniform(-0.1, 0.1), lerp(z0, z1, t) + g.uniform(-0.1, 0.1)
            h = min(long * g.uniform(0.35, 1), y - self.floor(x, z) - 3.95)
            if h > 0.15:
                self.draw(self.at(x, y, z), lambda k: kit.icicle(0, 0, 0, 0.05 + 0.06 * h, h))

    def snow(self, x, z, r, seed=1, squash=1.0, dirt=True):
        """Snow lying flat: a pale heart in a dirty edge."""
        g = kit.rnd(seed)
        n = 11
        a = [(x + r * g(0.72, 1.0) * math.cos(TAU * k / n), z + r * squash * g(0.72, 1.0) * math.sin(TAU * k / n)) for k in range(n)]
        if dirt:
            self.flat('IceDirt', a, 0.014)
        self.flat('IceSnow', [(lerp(x, p, 0.8), lerp(z, q, 0.8)) for p, q in a], 0.024)

    def beam(self, p, q, w=0.55, h=0.6, mat='WardJoist', roll=0.0):
        """A square beam from `p` to `q` (its middle line), its edges pale."""
        dx, dy, dz = (q[k] - p[k] for k in range(3))
        l, flat = math.sqrt(dx * dx + dy * dy + dz * dz), math.hypot(dx, dz) or 1e-6
        u = (dx / l, dy / l, dz / l)
        s = (-dz / flat, 0.0, dx / flat)
        v = (s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0])
        if v[1] < 0:
            v = tuple(-c for c in v)
        fr = lambda a, b, c: tuple(p[k] + u[k] * a + (v[k] * math.cos(roll) + s[k] * math.sin(roll)) * b + (s[k] * math.cos(roll) - v[k] * math.sin(roll)) * c for k in range(3))
        e = 0.07
        ring = [(-w / 2 + e, -h / 2), (w / 2 - e, -h / 2), (w / 2, -h / 2 + e), (w / 2, h / 2 - e), (w / 2 - e, h / 2), (-w / 2 + e, h / 2), (-w / 2, h / 2 - e), (-w / 2, -h / 2 + e)]
        for k, (a, b) in enumerate(zip(ring, ring[1:] + ring[:1])):
            self.poly('WardEdge' if k % 2 else mat, [fr(0, a[1], a[0]), fr(0, b[1], b[0]), fr(l, b[1], b[0]), fr(l, a[1], a[0])])
        self.poly('WardDark', [fr(0, b, a) for a, b in ring]), self.poly('WardDark', [fr(l, b, a) for a, b in ring])
        return fr, l

    def cage(self, x, y, z, w=1.1, h=2.3, held=True, turn=0.0):
        """An iron cage hung by a chain, its floor at `y`, a warden's prisoner frozen in it."""
        fr = self.at(x, y, z, turn)

        def shapes(k):
            for a in (0, h):
                k.box('MetalIron', -w / 2 - 0.05, a, -w / 2 - 0.05, w / 2 + 0.05, a + 0.12, w / 2 + 0.05, kit.ident)
            for j in range(4):
                for u in (-w / 2, w / 2):
                    v = lerp(-w / 2, w / 2, j / 3)
                    k.box('MetalEdge', u - 0.03, 0.1, v - 0.03, u + 0.03, h, v + 0.03, kit.ident)
                    if 0 < j < 3:
                        k.box('MetalEdge', v - 0.03, 0.1, u - 0.03, v + 0.03, h, u + 0.03, kit.ident)
            k.lathe('MetalIron', 0, 0, [(w * 0.7, h + 0.12), (0.12, h + 0.6)], n=4)
        self.draw(fr, shapes)
        if held:
            for q in (0, math.pi / 2):
                self.draw(self.at(x, y + 0.12, z, turn + q), lambda k: (kit.figure('ClothShade', 0, 0, h * 0.78, w * 0.62, 0.02), kit.figure('ClothShade', 0, 0, h * 0.78, w * 0.62, -0.05)))
            self.draw(fr, lambda k: [kit.icicle(lerp(-w / 2, w / 2, (j + 0.5) / 4), 0.02, (-1) ** j * w * 0.4, 0.06, 0.3 + 0.15 * (j % 2)) for j in range(4) if y - self.floor(x, z) > 4.5])
        self.chain((x, y + h + 0.55, z), (x, self.top, z), 0.07)


# ============================================================================================================================= the ways in
def gatefall():
    r = KeepRoom('gatefall')
    # The round door, down on its face against the ledge: what lies on the floor and the ledge has broken off it.
    cx, cz, big = 0.0, 5.6, 5.3
    n = 28
    ring = lambda q, a, sx=0.0, sz=0.0, t=0.0: (cx + sx + q * math.cos(a + t), cz + sz + q * math.sin(a + t))
    regions = [((-4, 4, 4, 8), 0, 0, 0, 0.022), ((-7, -2, 7, 3.86), 0.12, -0.16, 0.05, 0.02), ((-7, 8.12, 7, 11.4), -0.14, 0.1, -0.04, 0.02)]

    def piece(mat, pts_of, up):
        for rect, sx, sz, t, e in regions:
            c = clip(pts_of(sx, sz, t), *rect)
            if c:
                r.flat(mat, c, e + up)
    for k in range(n):
        a, b = TAU * k / n, TAU * (k + 1) / n
        for q0, q1, mat, up in ((0, 5.3, 'MetalWorn', 0), (4.55, 5.0, 'MetalSilver', 0.012), (2.3, 2.62, 'MetalSilver', 0.012), (0.55, 0.85, 'GlowSeal', 0.014)):
            piece(mat, lambda sx, sz, t: [ring(q0, a, sx, sz, t), ring(q1, a, sx, sz, t), ring(q1, b, sx, sz, t), ring(q0, b, sx, sz, t)] if q0 else [ring(0, a, sx, sz, t), ring(q1, a, sx, sz, t), ring(q1, b, sx, sz, t)], up)
    for k in range(6):
        a = TAU * (k + 0.25) / 6
        for s in (-1, 1):
            w = 0.16
            piece('MetalSilver', lambda sx, sz, t: [ring(2.62, a - s * w / 2.62, sx, sz, t), ring(4.55, a - s * w / 4.55, sx, sz, t), ring(4.55, a, sx, sz, t), ring(2.62, a, sx, sz, t)], 0.012)
    # The stair's risers, cut in the door.
    for (x0, z0, x1, z1), y in r.steps_of('stair-1'):
        r.poly('MetalIron', [(x0, y - 0.25, z0 - 0.008), (x1, y - 0.25, z0 - 0.008), (x1, y + 0.022, z0 - 0.008), (x0, y + 0.022, z0 - 0.008)])
    # Its posts, and the round of the wall it was set in.
    r.monolith('pier-1', seals='s'), r.monolith('pier-2', seals='s')
    m = 14
    for k in range(m):
        a, b = math.pi * k / m, math.pi * (k + 1) / m
        out = lambda q, t, z: (q * math.cos(t), 2.0 + min(q * math.sin(t), 5.98), z)
        for q0, q1, z0, z1, mat in ((5.5, 6.25, 6.3, 7.7, 'WardLip' if k % 2 else 'WardSlab'), (5.42, 5.56, 6.8, 7.2, 'SealBand')):
            if (q0 * math.sin((a + b) / 2)) + 2 < 6.0:
                continue
            c = [out(q0, a, z0), out(q0, b, z0), out(q0, b, z1), out(q0, a, z1), out(q1, a, z0), out(q1, b, z0), out(q1, b, z1), out(q1, a, z1)]
            r.hexa(mat, c)
    r.beam((-6, 7.55, 7), (6, 7.55, 7), 1.5, 0.9, 'WardSlab')
    # Its hinges, torn out of the posts, and the chains that held it.
    for s in (-1, 1):
        fr = r.at(s * 6, 0, 7, s * math.pi / 2)
        r.draw(fr, lambda k: [kit.box('MetalEdge', -0.5, y, 0.05, 0.5, y + 0.34, 0.36) or kit.box('MetalIron', -0.2, y - 0.1, 0.05, 0.2, y + 0.44, 0.39) for y in (2.7, 5.2)])
        r.chain((s * 4.6, 8, 5.4), (s * 4.75, 5.7, 5.5), 0.13), r.chain((s * 2.6, 8, 6.0), (s * 2.6, 6.3, 6.1), 0.1)
    r.icicles(-5, 6.9, 5, 6.9, 7.1, 13, 1.1)
    # The gate's bars, stacked where they were dropped: the two low walls.
    for bid in ('low-1', 'low-2'):
        fr, w = r.rail(bid)
        for q, y, d in ((0, 0.24, -0.2), (1, 0.24, 0.2), (2, 0.7, 0.0)):
            r.beam(fr(-w + 0.12 * q, y, d), fr(w - 0.1 * q, y, d), 0.4, 0.46, ('MetalIron', 'WardJoist', 'MetalIron')[q])
        for u in (-w * 0.6, w * 0.55):
            r.draw(fr, lambda k: kit.box('MetalSilver', u - 0.07, 0.0, -0.42, u + 0.07, 1.0, 0.42))
        r.snow(*fr(0.4, 0, -1.2)[::2], 1.0, 4)
    r.lantern(-7.5, 4.9, -5), r.lantern(7.5, 4.9, -5), r.lantern(0, 6.6, 9.9), r.lantern(0, 5.6, 0.5)
    return r


# =================================================================================================================================== fights
def killyard():
    r = KeepRoom('killyard')
    # The drain it was all washed into, and the trails to it.
    kit_ring = lambda q0, q1, mat, y: r.draw(r.at(0, y, 0), lambda k: kit.ring(mat, 0, 0, q0, q1, 0.0, 20, True))
    kit_ring(1.9, 2.3, 'WardLip', 0.022), kit_ring(0, 1.9, 'GlowVoid', 0.014), kit_ring(1.75, 1.9, 'MetalSilver', 0.024)
    for k in range(7):
        d = -1.5 + 0.5 * k
        w = math.sqrt(1.85 ** 2 - d * d)
        r.flat('MetalIron', [(d - 0.07, -w), (d + 0.07, -w), (d + 0.07, w), (d - 0.07, w)], 0.02)
    for k, (a, l) in enumerate(((0.5, 5.2), (2.2, 4.4), (3.5, 5.4), (5.1, 4.6))):
        q = [(math.cos(a + e) * d, math.sin(a + e) * d) for d, e in ((2.2, -0.14), (l * 0.6, -0.1), (l, 0.02), (l * 0.65, 0.09), (2.2, 0.16))]
        r.flat('IceDeep', q, 0.012)
    # Two posts, with irons on every side of them.
    for bid in ('pier-1', 'pier-2'):
        r.monolith(bid)
        x, z = r.block(bid)
        for fr, w in r.sides(bid).values():
            r.put('shackles', 0, 0, 0, fr=lambda u, y, d, fr=fr: fr(u, y, d + 0.2))
        for a in range(4):
            c, s = math.cos(a * TAU / 4 + 0.8), math.sin(a * TAU / 4 + 0.8)
            r.chain((x + 1.3 * c, 6.2, z + 1.3 * s), (x + 3.6 * c, 8, z + 3.6 * s), 0.07)
        r.draw(r.at(x, 5.9, z), lambda k: k.lathe('MetalIron', 0, 0, [(1.5, 0), (1.5, 0.5)], n=4, caps=False))
    # The cages, over the yard and over the walks.
    r.cage(-3.4, 4.6, -3.6, turn=0.4), r.cage(3.2, 5.0, 3.4, turn=1.1), r.cage(0.4, 5.3, 6.4, held=False, turn=0.2), r.cage(-0.6, 5.1, -7.4, turn=0.7)
    # A rail to run them on.
    for a, b in (((-7.6, -3.6), (7.6, -3.6)), ((-7.6, 3.4), (7.6, 3.4))):
        r.beam((a[0], 7.7, a[1]), (b[0], 7.7, b[1]), 0.34, 0.5, 'MetalIron')
    for s in (-1, 1):
        for k in range(3):
            x, z = s * 6.4, s * (-3 + 3.2 * k)
            r.chain((x, 8, z), (x, 5.0 + 0.3 * k, z), 0.06)
            r.tube('MetalEdge', [(x, 5.0 + 0.3 * k, z), (x + 0.03, 4.75 + 0.3 * k, z), (x + 0.2, 4.6 + 0.3 * k, z), (x + 0.3, 4.85 + 0.3 * k, z)], [0.05, 0.05, 0.045, 0], 4)
    r.lantern(0, 5.4, 0), r.lantern(-6, 5.6, 9), r.lantern(6, 5.6, -9), r.lantern(-5.4, 5.4, -8.4)
    return r


def snowcourt():
    r = KeepRoom('snowcourt', 'rime')
    # Two drifts, trodden hard: snow on every step, run out over the floor at their feet.
    for bid, way in (('stair-1', 's'), ('stair-2', 'w')):
        for k, ((x0, z0, x1, z1), y) in enumerate(r.steps_of(bid)):
            r.poly('IceSnow', [(x0, y + 0.02, z0), (x1, y + 0.02, z0), (x1, y + 0.02, z1), (x0, y + 0.02, z1)])
            m = 'IceSnow' if k % 2 else 'IcePale'
            if way == 's':
                r.poly(m, [(x0, y - 0.26, z1 + 0.008), (x1, y - 0.26, z1 + 0.008), (x1, y + 0.02, z1 + 0.008), (x0, y + 0.02, z1 + 0.008)])
                r.poly('IcePale' if k % 3 else 'IceSnow', [(x0 - 0.39, 0, z1), (x0 - 0.39, 0, z0), (x0 - 0.02, y + 0.02, z0), (x0 - 0.02, y + 0.02, z1)])
            else:
                r.poly(m, [(x1 + 0.008, y - 0.26, z0), (x1 + 0.008, y - 0.26, z1), (x1 + 0.008, y + 0.02, z1), (x1 + 0.008, y + 0.02, z0)])
                for z, d in ((z0, -1), (z1, 1)):
                    r.poly('IcePale' if (k + d) % 3 else 'IceSnow', [(x0, 0, z + d * 0.39), (x1, 0, z + d * 0.39), (x1, y + 0.02, z + d * 0.02), (x0, y + 0.02, z + d * 0.02)])
    r.snow(9, -2.2, 3.4, 3, 0.45), r.snow(0.3, 7, 2.3, 5, 1.1), r.snow(-4, -1, 2.6, 6, 0.7), r.snow(3, 2.5, 2.2, 8), r.snow(-9, -4.6, 2.6, 9, 0.6), r.snow(9.5, 3.4, 2.0, 11, 0.6)
    # What is left of a wall: a ragged stone as tall as a tower, open sky over it.
    r.monolith('pier-1', 7.2, 'w', 1.9, line=False)
    x, z = r.block('pier-1')
    r.rock('WardDark', (x, 6.2, z), (0.9, 1.1, 1.8), 3), r.rock('IceSnow', (x - 0.1, 6.9, z - 0.4), (0.7, 0.5, 1.1), 5)
    for side, (fr, w) in r.sides('pier-1').items():
        if side in 'ns':
            r.ice(fr, -w - 0.2, w + 0.2, 0, 3.3, lambda u, y: 0.4 - 0.05 * y, 7)
    # The low wall: the same stone, fallen, its top under snow.
    fr, w = r.rail('low-1')
    for k in range(4):
        a, b, h = lerp(-w, w, k / 4), lerp(-w, w, (k + 1) / 4), (0.92, 1.0, 0.86, 0.95)[k]
        r.draw(fr, lambda p: (p.hexa('WardSlab', [(a + 0.03, 0, -0.4), (b - 0.03, 0, -0.4), (b - 0.03, 0, 0.4), (a + 0.03, 0, 0.4), (a + 0.06, h, -0.3), (b - 0.06, h - 0.08, -0.3), (b - 0.06, h - 0.08, 0.3), (a + 0.06, h, 0.3)]),
                              p.hexa('IceSnow', [(a, h - 0.12, -0.36), (b, h - 0.16, -0.36), (b, h - 0.16, 0.36), (a, h - 0.12, 0.36), (a + 0.1, h + 0.1, -0.2), (b - 0.1, h + 0.05, -0.2), (b - 0.1, h + 0.05, 0.2), (a + 0.1, h + 0.1, 0.2)])))
    # Beams that came down with the roof, still leant from the ledges to what is left of it; the ends of the rest.
    r.beam((-12.4, 7.6, 1.5), (-6.4, 6.2, 11.8)), r.beam((12.4, 7.7, -1.5), (4.6, 6.4, -12.2))
    g = r.rng
    for k in range(18):
        a = TAU * k / 18 + 0.1
        q = 7.6 / max(abs(math.cos(a)), abs(math.sin(a)), 0.8)
        p0, p1 = (q * 1.35 * math.cos(a), q * 1.35 * math.sin(a)), (q * math.cos(a), q * math.sin(a))
        if max(map(abs, p0)) < 12.8 and k % 3:
            r.beam((p0[0], 7.8, p0[1]), (p1[0], 7.8 - g.uniform(0.2, 0.9), p1[1]), 0.5, 0.5)
            r.icicles(p1[0], p1[1], p0[0], p0[1], 7.3, 3, 1.4)
    r.light((0, 6.5, 0), GREEN), r.light((-6, 5.6, 6), GREEN), r.light((6, 5.6, -6), GREEN), r.light((5, 5.2, 6), BLUE)
    return r


def bellfall():
    r = KeepRoom('bellfall')
    x, z = r.block('pier-1')
    # The bell, as it came down: eight-sided, as wide at its lip as the Block it is. It keeps that width up to a Fighter's reach, then draws in to its crown.
    corner = lambda q: [(q, -q * 0.44), (q, q * 0.44), (q * 0.62, q * 0.82), (q * 0.62 - q * 0.18, q), (-q * 0.44, q), (-q * 0.62, q * 0.82), (-q, q * 0.44), (-q, -q * 0.44), (-q * 0.82, -q * 0.62), (-q * 0.44, -q), (q * 0.44, -q), (q * 0.82, -q * 0.62)]
    shape = [(math.cos(TAU * (k + 0.5) / 16), math.sin(TAU * (k + 0.5) / 16)) for k in range(16)]

    def at(k, q, y):
        # A square with its corners well rounded: it covers the Block's corners and stands 0.4 m from its sides.
        c, s = shape[k % 16]
        p = 7.0 if y < 3.2 else lerp(7.0, 2.0, min(1, (y - 3.2) / 1.4))
        w = (abs(c) ** p + abs(s) ** p) ** (-1 / p)
        return (x + q * c * w, y, z + q * s * w)
    rings = [(2.4, 0.0), (2.4, 0.42), (2.24, 0.62), (2.2, 1.5), (2.17, 2.9), (2.12, 3.4), (1.86, 4.2), (1.5, 4.9), (1.05, 5.3), (0.55, 5.45)]
    crack = {9: 4, 10: 6}
    for (q0, y0), (q1, y1), mat in zip(rings, rings[1:], ('MetalSilver', 'MetalWorn', 'MetalIron', 'MetalIron', 'MetalSilver', 'MetalIron', 'MetalIron', 'MetalWorn', 'MetalSilver')):
        for k in range(16):
            r.poly('MetalWorn' if mat == 'MetalIron' and k % 4 == 1 else mat, [at(k, q0, y0), at(k + 1, q0, y0), at(k + 1, q1, y1), at(k, q1, y1)])
    # The crack that ended it, ice in it, up its south face; seals cast on its sides.
    s = r.at(x, 0, z - 2.12, math.pi)
    r.draw(s, lambda k: [k.poly(m, [(u0 - w0, y0, d0), (u0 + w0, y0, d0), (u1 + w1, y1, d1), (u1 - w1, y1, d1)]) for m, o, e in (('GlowVoid', 1.0, 0.0), ('GlowSeal', 0.3, 0.012)) for (u0, w0, y0, d0), (u1, w1, y1, d1) in zip(
        *(lambda q: (q, q[1:]))([(0.75, 0.2 * o, 0.02, 0.295 + e), (0.62, 0.22 * o, 0.62, 0.135 + e), (0.86, 0.17 * o, 1.4, 0.105 + e), (0.5, 0.15 * o, 2.1, 0.09 + e), (0.66, 0.1 * o, 2.8, 0.075 + e), (0.4, 0.02, 3.35, 0.02 + e)]))])
    for a, d in ((0, 2.21), (math.pi / 2, 2.21), (-math.pi / 2, 2.21)):
        r.draw(r.at(x - d * math.sin(a), 0, z + d * math.cos(a), a), lambda k: kit.seal('MetalSilver', 0, 2.0, 0.85, lambda y: 0.03 - 0.02 * (y - 1), n=18, spokes=4))
    r.draw(s, lambda k: kit.seal('MetalSilver', -0.75, 2.0, 0.6, lambda y: 0.13 - 0.03 * (y - 1), n=14, spokes=4))
    for side, a, b in (('e', -1.4, 0.7), ('n', -0.6, 1.5)):
        r.ice(r.sides('pier-1')[side][0], a, b, 0, 3.9, lambda u, y: 0.42 - 0.03 * y, 31)
    # Its yoke, broken, and the ring it hung from.
    r.beam((x - 1.7, 5.75, z + 0.3), (x + 1.3, 5.6, z - 0.2), 0.6, 0.6, 'ClothOldwood')
    for q in (-1.1, 0.0, 0.8):
        r.draw(r.at(x + q, 5.68, z + 0.05), lambda k: kit.box('MetalEdge', -0.09, -0.4, -0.38, 0.09, 0.36, 0.38))
    for a in range(3):
        c, d = 0.9 * math.cos(a * TAU / 3), 0.9 * math.sin(a * TAU / 3)
        r.chain((x + c * 1.5, 8, z + d * 1.5) if r.top >= 8 else (x + c, r.top, z + d), (x + c, r.top - 1.1 - 0.3 * a, z + d), 0.12)
    # The hole it tore in the floor: cracks run from it, silver inlay among them.
    g = kit.rnd(5)
    for k in range(13):
        a = TAU * k / 13 + g(-0.1, 0.1)
        pts = [(3.0, 0.11), (g(3.7, 4.2), 0.07), (g(4.8, 5.6), 0.015)]
        b = [a, a + g(-0.1, 0.1), a + g(-0.16, 0.16)]
        for (q0, w0), (q1, w1), a0, a1 in zip(pts, pts[1:], b, b[1:]):
            if abs(x + q1 * math.cos(a1)) < 11 and -11 < z + q1 * math.sin(a1) < 11:
                r.flat('GlowVoid', [(x + q0 * math.cos(a0 - w0 / 2), z + q0 * math.sin(a0 - w0 / 2)), (x + q1 * math.cos(a1 - w1 / 2), z + q1 * math.sin(a1 - w1 / 2)), (x + q1 * math.cos(a1 + w1 / 2), z + q1 * math.sin(a1 + w1 / 2)), (x + q0 * math.cos(a0 + w0 / 2), z + q0 * math.sin(a0 + w0 / 2))], 0.016)
    # The beams it brought down: the four low walls, straps and splinters on them.
    for k, bid in enumerate(('low-1', 'low-2', 'low-3', 'low-4')):
        fr, w = r.rail(bid)
        e = 0.12 * (-1) ** k
        f, l = r.beam(fr(-w, 0.46, e), fr(w - 0.3, 0.5, -e), 0.6, 0.92, 'ClothOldwood')
        for a in (0.7, l * 0.5, l - 0.8):
            for h in (-0.4, 0.4):
                r.poly('MetalEdge', [f(a - 0.08, h, 0.32), f(a + 0.08, h, 0.32), f(a + 0.08, -h, 0.32), f(a - 0.08, -h, 0.32)]) if h < 0 else r.poly('MetalEdge', [f(a - 0.08, -h, -0.32), f(a + 0.08, -h, -0.32), f(a + 0.08, h, -0.32), f(a - 0.08, h, -0.32)])
        for q in range(4):
            c = -0.2 + 0.13 * q
            r.poly('ClothTimber', [f(l, -0.4 + 0.2 * q, c), f(l, -0.2 + 0.2 * q, c + 0.05), f(l + 0.2 + 0.1 * (q % 2), -0.3 + 0.2 * q, c)])
        r.snow(*fr(0.6 * (-1) ** k, 0, -0.9)[::2], 1.1, 12 + k)
    r.icicles(x - 1.4, z, x + 1.0, z, 5.4, 6, 0.7)
    r.lantern(-7, 4.9, -1), r.lantern(7, 4.9, -1), r.lantern(0, 5.0, -7.5), r.lantern(-7, 4.9, 9), r.lantern(7, 4.9, 9)
    r.light((x, 1.6, z - 2.7), BLUE)
    return r



# ===================================================================================================================== what they left behind
def lastsupper():
    r = KeepRoom('lastsupper')
    g = r.rng
    # Three tables: two in the hall, one on the ledge over them, a sheet of ice run over each and off its edges.
    for bid, y in (('low-1', 0), ('low-2', 0), ('high', 1)):
        fr0, w = r.rail(bid)
        fr = lambda u, h, d, fr0=fr0, y=y: fr0(u, h + y, d)
        top = 0.98
        r.draw(fr, lambda k: (
            k.box('ClothTimber', -w, 0.84, -0.4, w, top, 0.4, kit.ident), k.box('MetalEdge', -w, 0.8, -0.405, w, 0.86, 0.405, kit.ident),
            [k.hexa('WardSlab', [(u - 0.16, 0, -0.36), (u + 0.16, 0, -0.36), (u + 0.16, 0, 0.36), (u - 0.16, 0, 0.36), (u - 0.1, 0.82, -0.26), (u + 0.1, 0.82, -0.26), (u + 0.1, 0.82, 0.26), (u - 0.1, 0.82, 0.26)]) for u in [lerp(-w + 0.4, w - 0.4, j / 3) for j in range(4)]]))
        n = round(2 * w / 0.62)
        for j in range(n):
            u = lerp(-w, w, (j + 0.5) / n)
            for s in (-1, 1):
                d = s * 0.24
                r.draw(fr, lambda k: (k.lathe('MetalSilver', u, d, [(0.07, top), (0.13, top + 0.025)], n=8), k.lathe('ClothRust' if (j + s) % 3 else 'ClothFlesh', u, d, [(0.075, top + 0.025), (0.05, top + 0.08)], n=6)))
                if g.random() < 0.75:
                    c = u + 0.22
                    r.draw(fr, lambda k: k.lathe('MetalEdge' if j % 2 else 'GoldRelic', c, d + s * 0.02, [(0.04, top), (0.015, top + 0.05), (0.05, top + 0.12), (0.055, top + 0.2)], n=6))
            if j % 3 == 1:
                h = 0.22 + 0.2 * g.random()
                r.draw(fr, lambda k: (k.lathe('MetalIron', u + 0.1, 0, [(0.1, top), (0.05, top + 0.07)], n=6), k.lathe('Bone', u + 0.1, 0, [(0.04, top + 0.07), (0.035, top + 0.07 + h)], n=5), k.lathe('IceSnow', u + 0.1, 0, [(0.05, top + 0.05 + h), (0, top + 0.16 + h)], n=5, caps=False)))
            elif j % 3 == 2:
                r.draw(fr, lambda k: k.lathe('ClothOldwood', u, 0.02, [(0.1, top), (0.13, top + 0.12), (0.07, top + 0.24), (0.08, top + 0.32)], n=7))
        r.rock('ClothFlesh', fr(0.1, top + 0.12, 0), (0.2, 0.14, 0.3) if bid != 'high' else (0.32, 0.14, 0.2), 2)
        # The ice.
        # A pool of it frozen over the board, a skin run over the edge here and there, and what dripped from that.
        for s in (-1, 1):
            u = -w + g.uniform(0, 0.8)
            while u < w - 0.5:
                l = min(g.uniform(0.7, 1.9), w - u)
                n = max(3, round(l / 0.22))
                us = [lerp(u, u + l, q / n) for q in range(n + 1)]
                ends = [0.03 if q in (0, n) else g.uniform(0.05, 0.2) + (0.3 * g.random() if q % 3 == 1 else 0) for q in range(n + 1)]
                back = [g.uniform(0.1, 0.34) for _ in us]
                back[0] = back[-1] = 0.38
                for q in range(n):
                    m = 'IcePale' if q % 2 else 'IceMid'
                    r.draw(fr, lambda k: (k.poly(m, [(us[q], top + 0.012, s * back[q]), (us[q + 1], top + 0.012, s * back[q + 1]), (us[q + 1], top + 0.012, s * 0.415), (us[q], top + 0.012, s * 0.415)]),
                                          k.poly(m, [(us[q], top + 0.012, s * 0.415), (us[q + 1], top + 0.012, s * 0.415), (us[q + 1], top - ends[q + 1], s * 0.41), (us[q], top - ends[q], s * 0.41)])))
                    if ends[q] > 0.24:
                        r.draw(fr, lambda k: kit.icicle(us[q], top - ends[q] + 0.1, s * 0.4, 0.035, g.uniform(0.15, 0.38), n=4))
                u += l + g.uniform(0.3, 1.3)
    # Two wheels of candles over the long tables, one lamp in each; a warden's shield over the high one.
    for x in (-4, 4):
        for y, q in ((4.75, 1.15), (5.25, 0.55)):
            r.draw(r.at(x, y, -8), lambda k: (k.lathe('MetalIron', 0, 0, [(q, 0), (q, 0.12)], n=10, caps=False), k.lathe('MetalIron', 0, 0, [(q - 0.12, 0), (q - 0.12, 0.12)], n=10, caps=False), kit.ring('MetalEdge', 0, 0, q - 0.12, q, 0.12, 10, True), kit.ring('MetalEdge', 0, 0, q - 0.12, q, 0.0, 10, True)))
            for k in range(10 if q > 1 else 5):
                a = TAU * k / (10 if q > 1 else 5)
                px, pz = x + (q - 0.06) * math.cos(a), -8 + (q - 0.06) * math.sin(a)
                r.lathe('Bone', px, pz, [(0.05, y + 0.12), (0.045, y + 0.34)], 5), r.lathe('IceSnow', px, pz, [(0.06, y + 0.32), (0, y + 0.42)], 5, caps=False)
                if k % 2:
                    r.draw(r.at(px, y, pz), lambda p: kit.icicle(0, 0, 0, 0.05, 0.35 + 0.2 * (k % 3)))
            for k in range(3):
                a = TAU * k / 3
                r.chain((x + (q - 0.06) * math.cos(a), y + 0.1, -8 + (q - 0.06) * math.sin(a)), (x, r.top - 0.3, -8), 0.04)
        r.lantern(x, 4.9, -8, s=0.8)
    r.lantern(0, 5.3, 6.2), r.lantern(-6.5, 5.6, 11), r.lantern(6.5, 5.6, 11), r.light((0, 2.6, 10.4), BLUE), r.lantern(0, 4.9, -1.5)
    for k in range(6):
        r.snow(g.uniform(-8, 8), g.uniform(-3, 5), g.uniform(0.7, 1.3), 40 + k)
    return r


def frozenbath():
    r = KeepRoom('frozenbath')
    g = kit.rnd(61)
    # The pool, frozen: pale at its edge, deep blue in its middle, those who were in it still under it.
    for mat, a, y in (('IceMid', 0.0, 0.01), ('IceDeep', 0.9, 0.016)):
        o = [(-6 + a, -8 + a * 0.5), (6 - a, -8 + a * 0.5), (6 - a * 1.4, 4.0 - a * 1.6), (2.4, 5.6 - a * 2.2), (-2.4, 5.6 - a * 2.2), (-6 + a * 1.4, 4.0 - a * 1.6)]
        r.poly(mat, [(x, y, min(z, 3.98)) for x, z in o])
    for x, z, t, s in ((-3.6, -5.2, 0.6, 1.1), (3.9, -1.6, 2.5, 1.0), (-3.4, 0.6, 4.2, 0.95), (2.6, -6.2, 5.3, 1.05), (0.6, 2.4, 1.6, 1.0)):
        c, q = math.cos(t), math.sin(t)
        lie = lambda u, h, d, x=x, z=z, c=c, q=q, s=s: (x + (u * c - (h - 1) * q) * s, 0.02 + d, z + (u * q + (h - 1) * c) * s)
        r.draw(lie, lambda k: (k.poly('ClothShade', [(-0.5, 0, 0), (0.5, 0, 0), (0.36, 1.3, 0), (0.16, 1.55, 0), (0.17, 1.8, 0), (0, 1.98, 0), (-0.17, 1.8, 0), (-0.16, 1.55, 0), (-0.36, 1.3, 0)]),
                               k.poly('ClothShade', [(0.3, 1.25, 0), (0.95, 1.7, 0), (0.88, 1.82, 0), (0.24, 1.42, 0)]), k.poly('ClothShade', [(-0.3, 1.25, 0), (-0.8, 0.8, 0), (-0.7, 0.72, 0), (-0.2, 1.05, 0)]), kit.ring('MetalEdge', 0, 1.0, 0.09, 0.14, 0.004, 8)))
    # Cracks over them, and the ring the water froze in.
    for k in range(11):
        a = TAU * k / 11 + g(-0.2, 0.2)
        p, w = [(0, -2)], 0.05
        for q in range(3):
            a += g(-0.35, 0.35)
            p.append((p[-1][0] + g(1.0, 1.7) * math.cos(a), p[-1][1] + g(1.0, 1.7) * math.sin(a)))
        for (x0, z0), (x1, z1) in zip(p, p[1:]):
            if abs(x1) < 5.8 and -7.8 < z1 < 3.8:
                l = math.hypot(x1 - x0, z1 - z0)
                nx, nz = -(z1 - z0) / l * w / 2, (x1 - x0) / l * w / 2
                r.poly('IceRim', [(x0 + nx, 0.036, z0 + nz), (x0 - nx, 0.036, z0 - nz), (x1 - nx, 0.036, z1 - nz), (x1 + nx, 0.036, z1 + nz)])
    for q, n in ((1.5, 9), (2.6, 13)):
        for k in range(n):
            a, b = TAU * k / n, TAU * (k + 0.7) / n
            r.poly('IceSnow', [((q - 0.2) * math.cos(a), 0.03, -2 + (q - 0.2) * math.sin(a)), (q * math.cos(a), 0.03, -2 + q * math.sin(a)), ((q + g(0.1, 0.45)) * math.cos((a + b) / 2), 0.03, -2 + (q + 0.3) * math.sin((a + b) / 2)), (q * math.cos(b), 0.03, -2 + q * math.sin(b))])
    # The cistern over it burst, and the water froze as it fell: a great broken pipe's mouth in the roof, and the fall, stopped over the pool.
    r.draw(r.at(0, 0, -2), lambda k: (k.lathe('WardLip', 0, 0, [(2.5, 7.3), (2.7, 8.0)], n=12, caps=False), k.lathe('WardDark', 0, 0, [(2.5, 7.3), (2.1, 7.3), (2.1, 8.0)], n=12, caps=False)))
    n = 18
    prof = [(2.05, 7.9), (1.75, 6.9), (1.5, 6.0), (1.1, 5.0)]
    for (q0, y0), (q1, y1) in zip(prof, prof[1:]):
        for k in range(n):
            f = lambda j, q: q * (0.84 if j % 2 else 1.06)
            a, b = TAU * k / n, TAU * (k + 1) / n
            r.poly('IcePale' if k % 2 else ('IceDeep' if k % 3 == 0 else 'IceMid'), [(f(k, q0) * math.cos(a), y0, -2 + f(k, q0) * math.sin(a)), (f(k + 1, q0) * math.cos(b), y0, -2 + f(k + 1, q0) * math.sin(b)), (f(k + 1, q1) * math.cos(b), y1, -2 + f(k + 1, q1) * math.sin(b)), (f(k, q1) * math.cos(a), y1, -2 + f(k, q1) * math.sin(a))])
    for k in range(17):
        a, q = k * 2.4, 1.05 * math.sqrt((k + 0.5) / 17)
        l = 0.95 - 0.55 * q + 0.1 * (k % 3)
        r.draw(r.at(q * math.cos(a), 5.05, -2 + q * math.sin(a)), lambda p: kit.icicle(0, 0, 0, 0.24, min(l, 1.08), 'IcePale' if k % 3 else 'IceMid', 5))
    # Basins' mouths, high on the walls, ice hanging from each.
    for side in 'ewn':
        fr = r.wall(side)
        for u in ((-6.2, -2.4) if side in 'ew' else (-7, 7)):
            r.draw(fr, lambda k: (k.lathe('WardLip', u, 0.1, [(0.6, 6.3), (0.75, 6.55), (0.75, 6.7)], n=8, squash=(1, 0.9)), kit.icicle(u - 0.3, 6.4, 0.45, 0.14, 0.5), kit.icicle(u + 0.05, 6.4, 0.6, 0.2, 0.75), kit.icicle(u + 0.36, 6.4, 0.42, 0.12, 0.4)))
    r.light((0, 4.4, -2), '#58b8ff'), r.lantern(-7, 6.2, 9.6), r.lantern(7, 6.2, 9.6), r.lantern(-6.6, 5.6, -5), r.lantern(6.6, 5.6, -5), r.lantern(0, 5.0, -9.4)
    return r


def tablet(r, fr, w, h, d=0.14, mat='WardRelic', rows=5, seed=1):
    """A tablet: a slab with a rounded-off head, a seal on it and rows of silver strokes. The strokes are no writing."""
    g = kit.rnd(seed)
    o = [(-w, 0), (w, 0), (w, h - w * 0.5), (w * 0.6, h), (-w * 0.6, h), (-w, h - w * 0.5)]

    def shapes(k):
        for s in (-1, 1):
            k.poly(mat, [(u, y, s * d / 2) for u, y in o])
            kit.seal('MetalSilver', 0, h - w * 0.75, w * 0.42, s * (d / 2 + 0.012), n=10)
            for j in range(rows):
                y, u = h - w * 1.45 - j * (h - w * 1.7) / rows, -w * 0.78
                while u < w * 0.62:
                    l = g(0.08, 0.26) * w * 1.6
                    kit.strip('MetalWorn', (u, y), (min(u + l, w * 0.78), y), 0.05 * w + 0.02, s * (d / 2 + 0.01))
                    u += l + 0.09
        for a, b in zip(o, o[1:] + o[:1]):
            k.poly('WardEdge', [(*a, -d / 2), (*b, -d / 2), (*b, d / 2), (*a, d / 2)])
    r.draw(fr, shapes)


def tablets():
    r = KeepRoom('tablets')
    g = kit.rnd(71)
    # The racks, both sides of each full, ice run down over a bay of every one.
    for n, bid in enumerate(('rack-1', 'rack-2', 'rack-3', 'rack-4')):
        fr, w = r.rail(bid)
        m = 3
        shelves = (0.14, 1.06, 2.0)
        r.draw(fr, lambda k: ([k.box('WardDark', lerp(-w, w, j / m) - 0.08, 0, -0.4, lerp(-w, w, j / m) + 0.08, 2.95, 0.4, kit.ident) for j in range(m + 1)], [k.box('WardJoist', -w, y - 0.1, -0.4, w, y, 0.4, kit.ident) for y in shelves], k.poly('GlowVoid', [(-w, 0, 0), (w, 0, 0), (w, 2.95, 0), (-w, 2.95, 0)])))
        for s in (-1, 1):
            side = lambda u, y, d, s=s, fr=fr: fr(s * u, y, s * d)
            for j in range(m):
                a, b = lerp(-w, w, j / m) + 0.1, lerp(-w, w, (j + 1) / m) - 0.1
                iced = (j + n + (s > 0)) % 3 == 0
                for y in shelves:
                    u = a
                    while u < b - 0.12:
                        t, h, d = g(0.13, 0.27), g(0.5, 0.76), g(0.22, 0.36)
                        t = min(t, b - u)
                        if g(0, 1) < 0.84:
                            r.draw(side, lambda k: (kit.flat(('WardLip', 'WardRelic', 'WardEdge')[int(g(0, 2.99))], [(u, y), (u + t - 0.025, y), (u + t - 0.025, y + h), (u, y + h)], d), k.poly('WardLip', [(u, y + h, 0.02), (u + t - 0.025, y + h, 0.02), (u + t - 0.025, y + h, d), (u, y + h, d)]), k.poly('WardDark', [(u, y, 0.02), (u, y + h, 0.02), (u, y + h, d), (u, y, d)])))
                        u += t + 0.012
                if iced:
                    r.put('glaze_a' if s > 0 else 'glaze_c', 0, 0, 0, 0.7 if s < 0 else 0.92, 0.93, 1.0, fr=lambda u, y, d, c=(a + b) / 2, side=side: side(c + u, y, max(d, 0.36 + 0.03 * math.sin(u * 9))))
        r.draw(fr, lambda k: (k.box('WardLip', -w, 2.95, -0.4, w, 3.16, 0.4, kit.ident), k.box('SealBand', -w + 0.1, 3.0, -0.415, w - 0.1, 3.08, 0.415, kit.ident)))
        for u, a, h in ((-w * 0.5, 0.2, 1.3), (w * 0.35, -0.12, 1.0)):
            tablet(r, r.at(*fr(u, 3.14, 0), math.atan2(fr(1, 0, 0)[2] - fr(0, 0, 0)[2], fr(1, 0, 0)[0] - fr(0, 0, 0)[0]) + a), 0.42, h, 0.13, 'WardLip' if n % 2 else 'WardRelic', 4, 3 * n + 1)
    # The great laws of the house, hung over the floor on chains.
    for x, z, t, w, h, y, s in ((0, 0.2, 0.0, 1.35, 2.3, 4.6, 5), (-7.6, 0.2, 0.7, 0.9, 1.7, 5.0, 6), (7.4, 0.6, -0.6, 0.9, 1.7, 5.1, 7), (0.2, -9.6, 0.2, 0.9, 1.6, 4.9, 8)):
        tablet(r, r.at(x, y, z, t), w, h, 0.24, 'WardSlab', 6, s)
        for q in (-1, 1):
            r.chain((x + q * w * 0.55 * math.cos(t), y + h - 0.05, z + q * w * 0.55 * math.sin(t)), (x + q * w * 0.7 * math.cos(t), r.top, z + q * w * 0.7 * math.sin(t)), 0.08)
        r.icicles(x - w * 0.7 * math.cos(t), z - w * 0.7 * math.sin(t), x + w * 0.7 * math.cos(t), z + w * 0.7 * math.sin(t), y + 0.03, 5, 0.5)
    # Tablets dropped, whole and in pieces.
    g = r.rng
    for x, z, t, w in ((-1.2, -2.6, 0.4, 0.5), (3.6, -1.4, 2.0, 0.46), (-5.2, 0.8, 1.2, 0.44), (5.4, 1.6, 0.2, 0.5), (-1.8, -8.8, 2.7, 0.46), (8.8, -1.6, 0.9, 0.4), (-9.4, -2.6, 2.2, 0.42), (1.6, 5.0, 1.0, 0.45)):
        c, s = math.cos(t), math.sin(t)
        o = lambda u, v: (x + u * c - v * s, z + u * s + v * c)
        r.flat('WardLip', [o(-w, -w * 1.5), o(w, -w * 1.5), o(w, w), o(w * 0.6, w * 1.5), o(-w * 0.6, w * 1.5), o(-w, w)], 0.03)
        for j in range(4):
            r.flat('MetalWorn', [o(-w * 0.7, -w * 1.2 + 0.24 * j), o(w * g.uniform(0.1, 0.7), -w * 1.2 + 0.24 * j), o(w * 0.1, -w * 1.14 + 0.24 * j), o(-w * 0.7, -w * 1.1 + 0.24 * j)], 0.038)
    r.lantern(-4, 5.2, -1.5), r.lantern(4, 5.2, -1.5), r.lantern(0, 5.8, 9.9), r.lantern(0, 5.0, -6.2), r.lantern(-9.4, 5.4, -8.6), r.lantern(9.4, 5.4, -8.6)
    return r


def visage(r, fr, w, h, look, mat='MetalWorn'):
    """A warden's mask as tall as a wall, `w` half as wide, in low relief: `look` calm, weeping, shut or broken."""
    def shapes(k):
        # Half a face, laid twice: (u, y) as shares of the width and the height, and how far out.
        p = {'crown': (0, 1, 0.12), 'temple': (0.72, 0.93, 0.08), 'ear': (0.98, 0.66, 0.05), 'jaw': (0.76, 0.24, 0.06), 'chin': (0.2, 0.0, 0.14), 'foot': (0, 0.0, 0.18),
             'brow': (0, 0.70, 0.36), 'browin': (0.2, 0.655, 0.32), 'browout': (0.82, 0.72, 0.18), 'eyein': (0.2, 0.60, 0.16), 'eyeout': (0.78, 0.625, 0.12), 'eyelow': (0.5, 0.545, 0.16),
             'bridge': (0, 0.60, 0.34), 'tip': (0, 0.36, 0.4), 'wing': (0.15, 0.36, 0.22), 'cheek': (0.58, 0.42, 0.26), 'lip': (0.3, 0.235, 0.24), 'mid': (0, 0.27, 0.27), 'under': (0.26, 0.17, 0.2), 'low': (0, 0.15, 0.22)}
        faces = [('crown', 'temple', 'browout', 'browin', 'brow'), ('temple', 'ear', 'browout'), ('ear', 'eyeout', 'browout'), ('brow', 'browin', 'eyein', 'bridge'), ('bridge', 'eyein', 'wing', 'tip'), ('eyein', 'eyelow', 'cheek', 'wing'), ('eyelow', 'eyeout', 'cheek'),
                 ('eyeout', 'ear', 'jaw', 'cheek'), ('tip', 'wing', 'lip', 'mid'), ('wing', 'cheek', 'lip'), ('cheek', 'jaw', 'under', 'lip'), ('jaw', 'chin', 'under'), ('under', 'chin', 'foot', 'low')]
        for s in (-1, 1):
            if look == 'broken' and s > 0:
                keep = {0, 1, 3, 4, 5}
            else:
                keep = set(range(len(faces)))
            at = lambda n: (s * p[n][0] * w, p[n][1] * h, p[n][2])
            for j, f in enumerate(faces):
                if j in keep:
                    m = mat if j not in (3, 4, 8) else 'MetalSilver'
                    if mat == 'WardLip':
                        m = 'WardLip' if j not in (0, 6, 9) else 'WardRelic'
                    k.poly(m, [at(n) for n in f])
            # The eye and the mouth: dark, and a cold light far in.
            k.poly('GlowVoid', [(s * 0.2 * w, 0.60 * h, 0.05), (s * 0.8 * w, 0.64 * h, 0.05), (s * 0.5 * w, 0.53 * h, 0.05)]), k.poly('GlowVoid', [(0, 0.28 * h, 0.05), (s * 0.32 * w, 0.24 * h, 0.05), (s * 0.28 * w, 0.16 * h, 0.05), (0, 0.14 * h, 0.05)])
            if not (look == 'broken' and s > 0):
                # Its lips, all but shut.
                m = 'WardLip' if mat == 'WardLip' else 'MetalSilver'
                k.poly(m, [(0, 0.28 * h, 0.27), (s * 0.31 * w, 0.24 * h, 0.24), (s * 0.27 * w, 0.225 * h, 0.2), (0, 0.232 * h, 0.23)]), k.poly(m, [(0, 0.2 * h, 0.23), (s * 0.27 * w, 0.205 * h, 0.2), (s * 0.27 * w, 0.165 * h, 0.2), (0, 0.14 * h, 0.23)])
                k.poly('GlowSeal', [(s * 0.38 * w, 0.598 * h, 0.07), (s * 0.6 * w, 0.608 * h, 0.07), (s * 0.5 * w, 0.565 * h, 0.07)])
            for a, b in (('crown', 'temple'), ('temple', 'ear'), ('ear', 'jaw'), ('jaw', 'chin'), ('chin', 'foot')):
                k.poly('WardDark', [(*at(a)[:2], 0), (*at(b)[:2], 0), at(b), at(a)])
        if look == 'weeping':
            for s in (-1, 1):
                for u, l in ((0.42, 0.3), (0.56, 0.42), (0.68, 0.24)):
                    k.poly('IcePale' if u != 0.56 else 'IceMid', [(s * (u - 0.09) * w, 0.57 * h, 0.2), (s * (u + 0.09) * w, 0.57 * h, 0.2), (s * (u + 0.05) * w, (0.45) * h, 0.31), (s * u * w, (0.56 - l) * h, 0.27), (s * (u - 0.05) * w, 0.45 * h, 0.31)])
        if look == 'shut':
            for y, q in ((0.2, 0.34), (0.62, 0.30)):
                k.poly('MetalIron', [(-0.86 * w, (y - 0.045) * h, q - 0.1), (0, (y - 0.045) * h, q + 0.07), (0, (y + 0.045) * h, q + 0.07), (-0.86 * w, (y + 0.045) * h, q - 0.1)]), k.poly('MetalIron', [(0.86 * w, (y - 0.045) * h, q - 0.1), (0, (y - 0.045) * h, q + 0.07), (0, (y + 0.045) * h, q + 0.07), (0.86 * w, (y + 0.045) * h, q - 0.1)])
                kit.seal('MetalSilver', 0, y * h, 0.09 * h, q + 0.085, n=10)
        if look == 'broken':
            kit.ice([0.02 * w, 0.2 * w, 0.4 * w, 0.62 * w, 0.84 * w, 0.98 * w], [0.0, 0.15 * h, 0.36 * h, 0.5 * h], lambda u, y: 0.36 - 0.14 * u / w - 0.1 * abs(math.sin(u * 5)) - 0.12 * y / h, 9)
    r.draw(fr, shapes)


def maskhall():
    r = KeepRoom('maskhall')
    looks = ('calm', 'weeping', 'shut', 'broken')
    for n, bid in enumerate(('pier-1', 'pier-2', 'pier-3', 'pier-4')):
        x, z = r.block(bid)
        for q, (side, (fr, w)) in enumerate(r.sides(bid).items()):
            # The two sides that look on the middle are one face each; the two at the walls hold the masks of those who served.
            inner = (side == 'n') == (z < 0) if side in 'ns' else (side == 'e') == (x < 0)
            r.draw(fr, lambda k: (kit.flat('WardDark', [(-w, 0), (w, 0), (w, r.top), (-w, r.top)], 0.03), [kit.slant('WardSlab', s * (w - 0.18) - 0.24, s * (w - 0.18) + 0.24, 0, r.top, 0.38, 0.16, 0.05, 0.02) for s in (-1, 1)], k.box('WardLip', -w - 0.1, r.top - 0.42, 0, w + 0.1, r.top, 0.36, kit.ident)))
            if inner:
                visage(r, lambda u, y, d, fr=fr: fr(u, y + 0.3, d), 1.42, 4.9, looks[(n + (side in 'ew')) % 4], 'WardLip' if (n + q) % 2 else 'MetalWorn')
                a = fr(0, 3.05, 2.6)
                if side in 'ns':
                    r.light(a, BLUE)
            else:
                for y in (0.0, 2.35):
                    r.put('masks', 0, 0, 0, 1.55, 1.15, 1.6, fr=lambda u, h, d, y=y, fr=fr: fr(u, h - 0.75 + y, d + 0.03))
    # Masks hung over the middle, looking down: a ring of them on one iron hoop.
    r.draw(r.at(0, 5.05, 0), lambda k: (k.lathe('MetalIron', 0, 0, [(2.2, 0), (2.2, 0.14)], n=16, caps=False), kit.ring('MetalEdge', 0, 0, 2.08, 2.2, 0.0, 16, True)))
    for k in range(8):
        a = TAU * k / 8
        fr = r.at(2.2 * math.cos(a), 4.55, 2.2 * math.sin(a), a - math.pi / 2, 0.35)
        r.draw(fr, lambda p: (kit.mask(0, 0, 1.5, 0.05, ('MetalSilver', 'MetalWorn', 'WardLip')[k % 3]), kit.flat('WardDark', [(-0.3, 0.4), (-0.25, -0.2), (0, -0.5), (0.25, -0.2), (0.3, 0.4), (0, 0.5)], 0.0)))
        if k % 2:
            r.chain((2.15 * math.cos(a), 5.15, 2.15 * math.sin(a)), (1.5 * math.cos(a), r.top, 1.5 * math.sin(a)), 0.06)
    r.draw(r.at(0, 0.02, 0), lambda k: kit.seal('MetalWorn', 0, 0, 2.4, 0.0, True, 24, 8, thin=0.6))
    r.lantern(0, 4.8, 0, s=0.9), r.lantern(-9, 4.6, 0, s=0.8), r.lantern(9, 4.6, 0, s=0.8)
    return r



# ============================================================================================================================== the prison
def partition(r, bid, n, high=4.0):
    """A Wall between two cells: slabs strapped with iron, a stone post at each bend, irons and a count of days on its sides."""
    b = r.brushes[bid]
    line = [(q['x'], q['z']) for q in (b['a'], *b.get('via', []), b['b'])]
    for j, ((x0, z0), (x1, z1)) in enumerate(zip(line, line[1:])):
        l, a = math.hypot(x1 - x0, z1 - z0), math.atan2(z1 - z0, x1 - x0)
        for s in (0, 1):
            fr = r.at(x1, 0, z1, a + math.pi) if s else r.at(x0, 0, z0, a)
            r.draw(fr, lambda k: (
                k.poly('WardSlab', [(0, 0, 0.36), (l, 0, 0.36), (l, 3.3, 0.2), (0, 3.3, 0.2)]), k.poly('WardJoist', [(0, 3.3, 0.2), (l, 3.3, 0.2), (l, high, 0.18), (0, high, 0.18)]),
                [k.hexa('MetalIron', [(0, y - 0.1, 0.1), (l, y - 0.1, 0.1), (l, y - 0.1, d), (0, y - 0.1, d), (0, y + 0.1, 0.1), (l, y + 0.1, 0.1), (l, y + 0.1, d - 0.01), (0, y + 0.1, d - 0.01)]) for y, d in ((0.6, 0.38), (2.95, 0.27))],
                [k.box('MetalEdge', l * u - 0.05, y - 0.05, 0.2, l * u + 0.05, y + 0.05, d, kit.ident) for u in (0.2, 0.4, 0.6, 0.8) for y, d in ((0.6, 0.4), (2.95, 0.29))]))
            r.put(('shackles', 'tally', 'shackles')[(n + j + s) % 3], 0, 0, 0, 0.9, 1, 0.9, fr=lambda u, y, d, fr=fr: fr(l / 2 + u, y - 0.1, d + lerp(0.36, 0.2, y / 3.3)))
            if (n + j + 2 * s) % 4 == 0:
                r.put('glaze_b', 0, 0, 0, 0.95, 1.1, 1, fr=lambda u, y, d, fr=fr: fr(l / 2 + u, y, max(d, lerp(0.37, 0.24, y / 3.5) + 0.03 * math.sin(9 * u) ** 2)))
        r.draw(r.at(x0, 0, z0, a), lambda k: k.box('WardLip', 0, high - 0.02, -0.3, l, high + 0.2, 0.3, kit.ident))
    for x, z in line:
        r.lathe('WardSlab', x, z, [(0.42, 0), (0.36, high + 0.1)], 6), r.lathe('WardLip', x, z, [(0.42, high + 0.08), (0.42, high + 0.26), (0.12, high + 0.8), (0, high + 0.8)], 6)


def watchwheel():
    r = KeepRoom('watchwheel', 'cell')
    for k in range(8):
        partition(r, f'bars-{k + 1}', k)
    # The wheel over the post: eight spokes, a cell's chain wound on each, a lamp at its hub to see them all by.
    cx, cz = 0, 2
    y = 6.9
    fr = r.at(cx, y, cz)

    def wheel(k):
        for q0, q1, h in ((3.5, 3.85, 0.3), (1.2, 1.45, 0.22)):
            k.lathe('MetalIron', 0, 0, [(q1, -h / 2), (q1, h / 2)], n=24, caps=False), k.lathe('MetalIron', 0, 0, [(q0, -h / 2), (q0, h / 2)], n=24, caps=False)
            kit.ring('MetalEdge', 0, 0, q0, q1, -h / 2, 24, True)
        for j in range(8):
            a = TAU * (j + 0.5) / 8
            c, s = math.cos(a), math.sin(a)
            k.hexa('MetalIron', [(q * c - e * s, h, q * s + e * c) for h in (-0.12, 0.12) for q, e in ((0.3, -0.12), (3.55, -0.1), (3.55, 0.1), (0.3, 0.12))])
        k.lathe('WardDark', 0, 0, [(0.5, -0.4), (0.62, 0.0), (0.4, 1.1)], n=8)
    r.draw(fr, wheel)
    for j in range(8):
        a = TAU * (j + 0.5) / 8
        p = (cx + 3.7 * math.cos(a), y, cz + 3.7 * math.sin(a))
        q = max(abs(math.cos(a)), abs(math.sin(a)))
        r.chain(p, (cx + 9.6 * math.cos(a) / q, 7.7, (cz - 2) + 9.6 * math.sin(a) / q), 0.09)
        r.icicles(p[0] - 0.4 * math.sin(a), p[2] + 0.4 * math.cos(a), p[0] + 0.4 * math.sin(a), p[2] - 0.4 * math.cos(a), y - 0.1, 2, 0.8)
    r.lantern(cx, 6.2, cz, s=1.2)
    # The post's floor: a ring with a mark for each cell.
    r.draw(r.at(cx, 2.02, cz), lambda k: (kit.ring('MetalWorn', 0, 0, 3.0, 3.25, 0, 24, True), kit.seal('MetalSilver', 0, 0, 1.5, 0.002, True, 16, 4)))
    for j in range(8):
        a = TAU * (j + 0.5) / 8
        c, s = math.cos(a), math.sin(a)
        r.poly('MetalSilver', [(cx + q * c - e * s, 2.024, cz + q * s + e * c) for q, e in ((2.2, -0.05), (2.95, -0.16), (2.95, 0.16), (2.2, 0.05))])
    r.light((0, 3.6, 7.5), BLUE), r.light((0, 3.2, -4.5), BLUE)
    for x, z in ((-9.5, 10), (9.5, 10), (9.5, -10), (-9.5, -10)):
        r.lantern(x, 4.9, z, s=0.8)
    r.lantern(0, 4.6, -8.5)
    return r


def oubliettes():
    r = KeepRoom('oubliettes', 'cell')
    wells = [(x, z) for z in (-8, 0, 8) for x in (-8, 0, 8) if x or z]
    # The ninth is shut: an iron lid, its seal, and the ice that has come up round it.
    r.draw(r.at(0, 0, 0), lambda k: (kit.ring('IceSnow', 0, 0, 1.9, 2.5, 0.016, 14, True), kit.ring('WardLip', 0, 0, 1.75, 2.15, 0.024, 16, True), kit.ring('MetalIron', 0, 0, 0, 1.75, 0.03, 16, True), kit.seal('MetalSilver', 0, 0, 1.5, 0.04, True, 16, 4), kit.ring('GlowSeal', 0, 0, 0.2, 0.42, 0.044, 10, True)))
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        c, s = math.cos(a), math.sin(a)
        r.flat('MetalEdge', [(q * c - e * s, q * s + e * c) for q, e in ((1.45, -0.2), (2.35, -0.2), (2.35, 0.2), (1.45, 0.2))], 0.05)
    for n, (x, z) in enumerate(wells):
        # A gantry's beam over each, and what is let down from it.
        r.beam((x - 1.9, 5.75, z), (x + 1.9, 5.75, z), 0.3, 0.36, 'MetalIron')
        r.draw(r.at(x, 5.35, z), lambda k: (k.lathe('MetalEdge', 0, 0, [(0.3, -0.16), (0.3, 0.16)], n=9, fr=lambda a, y, b: (a, b, y)),))
        if n % 3 == 0:
            r.cage(x, 1.2, z, 1.15, 2.2, True, 0.4 * n)
        elif n % 3 == 1:
            r.chain((x + 0.28, 5.4, z), (x + 0.2, -0.4, z), 0.09), r.icicles(x - 0.8, z, x + 0.8, z, 5.6, 4, 1.2)
        else:
            r.cage(x, -1.3, z, 1.15, 2.2, True, 0.3 * n), r.chain((x, 1.4, z), (x, 5.4, z), 0.08)
        # A number of strokes at each well's lip: the prisoner's.
        for q in range(1 + n % 4):
            u = x - 0.3 + 0.2 * q
            d = -1 if z > 0 else 1
            r.flat('MetalSilver', [(u - 0.03, z + d * 2.75), (u + 0.03, z + d * 2.75), (u + 0.03, z + d * 3.15), (u - 0.03, z + d * 3.15)], 0.02)
    r.lantern(-4, 4.8, -4), r.lantern(4, 4.8, 4), r.lantern(4, 4.8, -4), r.lantern(-4, 4.8, 4), r.light((0, 0.7, 0), BLUE)
    return r


def wardstones():
    r = KeepRoom('wardstones')
    g = kit.rnd(33)
    for n in range(6):
        fr, w = r.rail(f'stone-{n + 1}')
        lean = 0.12 * (-1) ** n

        def shapes(k):
            # One great stone, a little off the upright over a Fighter's reach, its head cut slantwise.
            o = [(-w, 0, 0.4), (w, 0, 0.4), (w * 0.93, 3.6, 0.34), (w * 0.8, 5.1 + 0.3 * (n % 2), 0.26), (-w * 0.72, 5.5 - 0.5 * (n % 2), 0.26), (-w * 0.93, 3.6, 0.34)]
            off = lambda y: lean * max(0, y - 3.4) * 1.2
            for s in (-1, 1):
                p = [(u, y, s * d + off(y)) for u, y, d in o]
                k.poly('WardSlab', [p[0], p[1], p[2], p[5]]), k.poly('WardSlab', [p[5], p[2], p[3], p[4]])
                face = lambda y: s * (lerp(0.4, 0.34, y / 3.6) + 0.012)
                kit.seal('MetalSilver', 0, 2.15, 0.95, face, n=18, spokes=3 + n % 3)
                kit.ring('GlowSeal', 0, 2.15, 0.16, 0.3, face, 10)
                for y, l in ((0.5, 0.8), (0.72, 0.55), (3.35, 0.7)):
                    kit.strip('MetalWorn', (-l, y), (l, y), 0.06, face)
            for a, b in zip(o, o[1:] + o[:1]):
                k.poly('WardEdge', [(a[0], a[1], -a[2] + off(a[1])), (b[0], b[1], -b[2] + off(b[1])), (b[0], b[1], b[2] + off(b[1])), (a[0], a[1], a[2] + off(a[1]))])
        r.draw(fr, shapes)
        s = -1 if n % 2 else 1
        r.put(('glaze_b', 'glaze_a')[n % 2], 0, 0, 0, 0.9, 1.05, 1, fr=lambda u, y, d, fr=fr, s=s: fr(s * (u - 0.45), y, s * (0.405 + 0.02 * math.sin(7 * u))))
        x, _, z = fr(0, 0, 0)
        r.light((x * 0.82, 2.4, z * 0.82), BLUE) if n in (0, 1, 4, 5) else None
    # The two that fell.
    for n, bid in enumerate(('fallen-1', 'fallen-2')):
        fr, w = r.rail(bid)

        def shapes(k):
            for q in range(3):
                a, b = lerp(-w, w, (q + 0.03) / 3), lerp(-w, w, (q + 0.97) / 3)
                h = (0.98, 0.9, 1.0)[q]
                k.hexa('WardSlab', [(a, 0, -0.4), (b, 0, -0.4), (b, 0, 0.4), (a, 0, 0.4), (a + 0.05, h, -0.32), (b - 0.08, h - 0.05, -0.32), (b - 0.08, h - 0.05, 0.32), (a + 0.05, h, 0.32)])
                k.poly('IceSnow', [(a + 0.1, h + 0.012, -0.3), (b - 0.12, h - 0.03, -0.26), (b - 0.2, h - 0.03, 0.2), (a + 0.12, h + 0.012, 0.28)])
            for s in (-1, 1):
                for u, l in ((-0.9, 0.5), (0.2, 0.4), (1.1, 0.5)):
                    kit.strip('MetalSilver', (u - l / 2, 0.5), (u + l / 2, 0.5), 0.07, s * 0.372)
        r.draw(fr, shapes)
    # The ring they stand in, silver in the floor, broken where the two went; and what it was drawn round.
    n = 40
    for k in range(n):
        a, b = TAU * k / n, TAU * (k + 1) / n
        if k in (4, 5, 6, 24, 25, 26) or g(0, 1) < 0.12:
            continue
        for q0, q1, m in ((7.1, 7.4, 'MetalWorn'), (3.0, 3.12, 'MetalWorn')):
            r.flat(m, [(q * math.cos(c), q * math.sin(c)) for q, c in ((q0, a), (q1, a), (q1, b), (q0, b))], 0.02)
    r.draw(r.at(0, 0.02, 0), lambda k: kit.seal('MetalSilver', 0, 0, 1.9, 0.0, True, 18, 6))
    for k in range(3):
        a = TAU * k / 3 + 0.4
        c, s = math.cos(a), math.sin(a)
        r.flat('GlowVoid', [(q * c - e * s, q * s + e * c) for q, e in ((1.2, -0.04), (3.4, 0.12), (6.2, -0.1), (3.4, 0.22), (1.2, 0.06))], 0.026)
    # Eight chains, from the stones' heads to one ring in the roof.
    r.draw(r.at(0, r.top - 0.75, 0), lambda k: (k.lathe('MetalIron', 0, 0, [(0.9, 0), (0.9, 0.25)], n=14, caps=False), kit.ring('MetalEdge', 0, 0, 0.7, 0.9, 0, 14, True)))
    for n in range(6):
        fr, w = r.rail(f'stone-{n + 1}')
        x, y, z = fr(0, 5.1, 0)
        q = math.hypot(x, z)
        r.chain((x, 5.0, z), (0.85 * x / q, r.top - 0.6, 0.85 * z / q), 0.08)
    r.lantern(0, 4.7, 0), r.lantern(-9.6, 4.7, 0, s=0.8), r.lantern(9.6, 4.7, 0, s=0.8)
    return r


def chainbridge():
    r = KeepRoom('chainbridge')
    g = kit.rnd(12)
    # The bridge's slabs, a silver line down each side; what is gone of it is water.
    for z0, z1 in ((-5.9, -3.3), (-3.2, -0.9), (3.3, 5.1), (5.2, 7.9)):
        for x0, x1 in ((-1.92, -0.04), (0.04, 1.92)):
            pts = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
            if not any(r.pool(x * 0.99, z) for x, z in pts):
                r.flat('WardEdge', pts, 0.02)
        for s in (-1, 1):
            q = [(s * 1.55, z0), (s * 1.75, z0), (s * 1.75, z1), (s * 1.55, z1)]
            if not any(r.pool(*p) for p in q):
                r.flat('MetalSilver', q, 0.032)
    # The floes each side: pale plates, a lip of snow round them, cracks between.
    for x, z, q in ((-4.6, 1.0, 1.7), (-4.4, -1.6, 1.3), (-4.5, 3.4, 1.2), (4.7, -0.4, 1.6), (4.6, 2.4, 1.5), (4.3, 4.3, 0.9), (-3.6, -2.4, 0.7), (3.4, -2.0, 0.9)):
        n = 9
        o = [(x + q * g(0.8, 1.0) * math.cos(TAU * k / n), z + q * g(0.8, 1.0) * math.sin(TAU * k / n)) for k in range(n)]
        if not any(r.pool(*p) for p in o):
            r.flat('IceSnow', o, 0.014), r.flat('IcePale', [(lerp(x, a, 0.86), lerp(z, b, 0.86)) for a, b in o], 0.024)
    # What it hangs from: four stone heads in the walls' tops, and chains as thick as a man down to its edges, over the water.
    for s in (-1, 1):
        for z, low in ((-3.9, -4.1), (5.8, 6.0)):
            r.box('WardSlab', s * 9.2 - 0.8, r.top - 1.5, z - 0.8, s * 9.2 + 0.8, r.top, z + 0.8), r.box('MetalIron', s * 8.7 - 0.45, r.top - 1.2, z - 0.4, s * 8.7 + 0.45, r.top - 0.5, z + 0.4)
            r.chain((s * 8.6, r.top - 0.9, z), (s * 2.6, 0.1 if r.pool(s * 2.6, low) else 0.05, low), 0.19) if r.pool(s * 2.6, low) else None
        for k, z in enumerate((-4.4, 6.2)):
            if r.pool(s * 2.5, z):
                r.chain((s * 2.5, 0.0, z), (s * 2.5, r.top, z), 0.13)
    # The third pair broke: they hang over the gap.
    for s, y in ((-1, 3.4), (1, 2.6)):
        r.chain((s * 1.1, r.top, 1.0 + 0.3 * s), (s * 1.15, y, 1.0 + 0.4 * s), 0.17)
        r.draw(r.at(s * 1.15, y + 0.2, 1.0 + 0.4 * s), lambda k: kit.icicle(0, 0, 0, 0.12, 0.8))
    r.icicles(-3, 1.4, 3, 0.8, r.top - 0.1, 12, 1.6)
    r.beam((-9.9, r.top - 0.5, 1), (9.9, r.top - 0.5, 1), 0.8, 0.9)
    r.light((0, 1.2, 1), '#58b8ff'), r.lantern(-5, 4.8, 1), r.lantern(5, 4.8, 1), r.lantern(0, 4.7, -9), r.lantern(0, 4.7, 10.4)
    return r


def bell(r, x, y, z, s):
    """A bell hung with its lip at `y`, `s` across at it."""
    q = s / 2
    r.lathe('MetalWorn', x, z, [(q, y), (q * 1.0, y + 0.08 * s), (q * 0.78, y + 0.3 * s), (q * 0.66, y + 0.72 * s), (q * 0.5, y + 0.95 * s), (q * 0.16, y + 1.04 * s)], 12)
    r.lathe('MetalSilver', x, z, [(q * 1.02, y + 0.02 * s), (q * 0.98, y + 0.1 * s)], 12, caps=False), r.lathe('MetalSilver', x, z, [(q * 0.71, y + 0.58 * s), (q * 0.69, y + 0.66 * s)], 12, caps=False)
    r.lathe('MetalEdge', x, z, [(0.1 * s, y - 0.1 * s), (0.1 * s, y + 0.06 * s)], 6)
    r.draw(r.at(x, 0, z), lambda k: [kit.icicle(q * 0.9 * math.cos(a), y + 0.04, q * 0.9 * math.sin(a), 0.05, 0.16 + 0.1 * (j % 3), n=4) for j, a in enumerate((0.4, 1.9, 2.8, 4.4, 5.5))])


def bellchapel():
    r = KeepRoom('bellchapel')
    # Seven bells over the ledge, the great one in the middle, on one black frame.
    for k, (x, s) in enumerate(((-6.6, 0.75), (-4.7, 0.95), (-2.6, 1.15), (0, 1.5), (2.6, 1.15), (4.7, 0.95), (6.6, 0.75))):
        y = 6.05 + (0.1 if x else 0.0)
        bell(r, x, y, 10.4, s)
        r.draw(r.at(x, y + 1.02 * s, 10.4), lambda p: p.box('MetalEdge', -0.07, 0, -0.07, 0.07, 7.75 - y - 1.02 * s, 0.07, kit.ident))
    r.beam((-8.6, 7.72, 10.4), (8.6, 7.72, 10.4), 0.5, 0.5, 'ClothOldwood')
    for x in (-8.3, 8.3):
        r.beam((x, 7.6, 8.9), (x, 7.6, 12.9), 0.5, 0.5, 'ClothOldwood')
    # Ropes of chain, tied back to the wall.
    for x in (-4.7, -2.6, 2.6, 4.7):
        r.chain((x, 6.0, 10.45), (x * 1.08, 4.3, 12.7), 0.05)
    # The great seal over the altar's place, a light behind its heart.
    n = r.wall('n')
    r.draw(n, lambda k: (kit.ring('WardDark', 0, 6.05, 0, 1.75, 0.3, 24), kit.seal('MetalSilver', 0, 6.05, 1.7, 0.34, n=28, spokes=7), kit.ring('GlowSeal', 0, 6.05, 0.35, 0.62, 0.35, 14), kit.ring('MetalEdge', 0, 6.05, 1.75, 1.95, 0.32, 28)))
    # The kneeling stones: a low back, a step worn hollow, frost in it.
    for j, bid in enumerate(('low-1', 'low-2', 'low-3', 'low-4')):
        fr, w = r.rail(bid)

        def shapes(k):
            for q in range(3):
                a, b = lerp(-w, w, (q + 0.03) / 3), lerp(-w, w, (q + 0.97) / 3)
                k.hexa('WardSlab', [(a, 0, -0.12), (b, 0, -0.12), (b, 0, 0.38), (a, 0, 0.38), (a, 0.96, 0.06), (b, 0.96, 0.06), (b, 0.96, 0.32), (a, 0.96, 0.32)])
                k.box('WardLip', a, 0.92, 0.0, b, 1.02, 0.38, kit.ident), k.box('WardJoist', a, 0, -0.4, b, 0.22, -0.1, kit.ident), k.box('ClothBlue', a + 0.2, 0.22, -0.38, b - 0.2, 0.3, -0.14, kit.ident)
                k.poly('IceSnow', [(a, 1.03, 0.02), (b, 1.03, 0.05), (b - 0.2, 1.03, 0.34), (a + 0.1, 1.03, 0.36)])
                c = (a + b) / 2
                kit.seal('MetalSilver', c, 0.56, 0.26, lambda y: lerp(0.38, 0.32, y / 0.96) + 0.012, n=10)
            for u in (-w + 0.15, w - 0.15):
                k.lathe('Bone', u, 0.2, [(0.06, 1.02), (0.05, 1.3)], n=5), k.lathe('IceSnow', u, 0.2, [(0.07, 1.27), (0, 1.4)], n=5, caps=False)
        r.draw(fr, shapes)
    # A strip of pale stone up the middle, seals along it.
    for k in range(6):
        z = -11.6 + 2.6 * k
        r.flat('WardEdge', [(-1.1, z), (1.1, z), (1.1, z + 2.5), (-1.1, z + 2.5)], 0.014)
        if k % 2:
            r.draw(r.at(0, 0.026, z + 1.25), lambda p: kit.seal('MetalSilver', 0, 0, 0.8, 0.0, True, 14, 7))
    r.light((0, 5.9, 11.2), BLUE), r.lantern(-6, 4.7, -5), r.lantern(6, 4.7, -5), r.lantern(0, 5.0, 2.2), r.lantern(-8, 4.8, 2), r.lantern(8, 4.8, 2)
    return r



# ================================================================================================================================ the ice
def held(r, fr, w, y1, who, seed=1, foot=0.0):
    """A face of ice, `w` half as wide and to `y1`, with `who` in it, each (u, height, what they carry): a dark shape on a blue pane, pale ribs of ice between."""
    g = kit.rnd(seed)
    ribs = [-w] + [(a[0] + b[0]) / 2 for a, b in zip(who, who[1:])] + [w]
    tall = max(h for _, h, _ in who) + 0.5

    def shapes(k):
        k.poly('IceDeep', [(-w, foot, 0.3), (w, foot, 0.3), (w, foot + tall, 0.26), (-w, foot + tall, 0.26)])
        for u, h, what in who:
            kit.figure('ClothShade', u, foot + 0.06, h, h * 0.36, 0.315)
            if what == 'staff':
                kit.strip('MetalEdge', (u + h * 0.24, foot + 0.1), (u + h * 0.21, foot + h * 1.08), 0.06, 0.345), kit.ring('MetalEdge', u + h * 0.21, foot + h * 1.12, 0.07, 0.13, 0.345, 8)
            elif what == 'lamp':
                kit.strip('ClothShade', (u + h * 0.12, foot + h * 0.6), (u + h * 0.27, foot + h * 0.52), 0.12, 0.33), kit.flat('GlowSeal', [(u + h * 0.27 + a, foot + h * 0.42 + b) for a, b in ((0, -0.14), (0.08, 0), (0, 0.14), (-0.08, 0))], 0.35)
            elif what == 'bell':
                kit.strip('ClothShade', (u - h * 0.1, foot + h * 0.62), (u - h * 0.26, foot + h * 0.74), 0.12, 0.33), kit.flat('MetalSilver', [(u - h * 0.26 + a, foot + h * 0.66 + b) for a, b in ((-0.13, -0.16), (0.13, -0.16), (0.07, 0.1), (-0.07, 0.1))], 0.35)
            elif what == 'chain':
                kit.strip('MetalIron', (u - h * 0.22, foot + h * 0.46), (u + h * 0.22, foot + h * 0.42), 0.09, 0.345), kit.strip('MetalIron', (u - h * 0.26, foot + h * 0.3), (u + h * 0.2, foot + h * 0.62), 0.08, 0.345)
        for n, u in enumerate(ribs):
            lo, hi = g(0.16, 0.3), g(0.1, 0.2)
            y = [foot, foot + tall * 0.4, foot + tall * 0.75, foot + tall]
            q = [lo + 0.08, lo * 0.6, hi, lo + 0.22]
            for (y0, q0), (y1_, q1) in zip(zip(y, q), zip(y[1:], q[1:])):
                a = lambda s, v: max(-w, min(w, u + s * v))
                k.poly('IcePale', [(a(-1, q0), y0, 0.32), (u, y0, 0.42), (u, y1_, 0.41), (a(-1, q1), y1_, 0.3)]), k.poly('IceMid', [(u, y0, 0.42), (a(1, q0), y0, 0.32), (a(1, q1), y1_, 0.3), (u, y1_, 0.41)])
    r.draw(fr, shapes)
    if y1 > foot + tall + 0.1:
        r.ice(fr, -w, w, foot + tall - 0.35, y1, lambda u, y: 0.44, seed + 5)


def procession():
    r = KeepRoom('procession')
    g = kit.rnd(4)
    # They walked in line, and the wall of ice took them so: along both faces of it, going the one way.
    for n, bid in enumerate(('pier-1', 'pier-2')):
        for side, (fr, w) in r.sides(bid).items():
            if side in 'ew':
                m = 5
                carry = ('staff', 'lamp', None, 'bell', 'staff', None, 'lamp')
                who = [(lerp(-w, w, (j + 0.5) / m) + g(-0.1, 0.1), g(2.15, 2.6), carry[(j * 2 + n + (side == 'e')) % 7]) for j in range(m)]
                held(r, fr, w + 0.1, r.top, who, 21 + 3 * n + (side == 'e'))
            else:
                r.ice(fr, -w - 0.35, w + 0.35, 0, r.top, lambda u, y: 0.42 - 0.12 * abs(u), 31 + n, 0.45)
        x, z = r.block(bid)
        r.icicles(x - 1.5, z - 2.8, x - 1.5, z + 2.8, r.top, 7, 1.6), r.icicles(x + 1.5, z - 2.8, x + 1.5, z + 2.8, r.top, 7, 1.6)
        r.light((x - 1.6, 2.2, z), BLUE), r.light((x + 1.6, 2.2, z), BLUE)
    # Their way, worn pale in the floor, a seal where each stood to pray.
    for k in range(10):
        z = -12 + 2.45 * k
        r.flat('WardEdge', [(-0.9, z), (0.7, z), (0.7, z + 2.3), (-0.9, z + 2.3)], 0.014)
        if k % 3 == 1:
            r.draw(r.at(-0.1, 0.026, z + 1.15), lambda p: kit.seal('MetalSilver', 0, 0, 0.62, 0.0, True, 12, 3))
    # Lamps they carried, set down in the snow; a banner pole over the way.
    for x, z in ((4.6, -6), (5.6, 5.5)):
        r.snow(x, z, 1.7, int(z) + 40)
    for z in (-8.5, 0, 8.5):
        r.beam((-9.8, r.top - 0.3, z), (9.8, r.top - 0.3, z), 0.3, 0.3, 'MetalIron')
        for x in (1.0, 4.4, 7.4):
            r.draw(r.at(x, 0, z), lambda k: (k.poly('ClothBlue', [(-0.55, r.top - 0.45, 0), (0.55, r.top - 0.45, 0), (0.5, 4.35, 0.05), (0.15, 4.6, 0.05), (-0.1, 4.2, 0.05), (-0.5, 4.5, 0.05)]), kit.seal('MetalSilver', 0, 5.0, 0.32, 0.055, n=10), kit.seal('MetalSilver', 0, 5.0, 0.32, -0.02, n=10)))
    r.lantern(5.5, 4.7, -3.5), r.lantern(5.5, 4.7, 4), r.lantern(-7, 4.7, 0)
    return r


def sealstair():
    r = KeepRoom('sealstair')
    # The fall the stair goes round: the shaft's water, frozen from its mouth in the roof to the floor, and the great chain that ran down it.
    for n, (side, (fr, w)) in enumerate(r.sides('pier-1').items()):
        r.ice(fr, -w - 0.3, w + 0.3, 0, 8.1, lambda u, y: 0.42, 51 + n, 0.62)
        r.ice(fr, -w - 0.3, w + 0.3, 8.1, r.top, lambda u, y: 0.42 + 0.9 * max(0, (y - 8.1) / 1.9) ** 1.4, 51 + n, 0.62)
    s, w = r.sides('pier-1')['s']
    held(r, s, 1.5, 3.1, [(-0.7, 2.3, 'chain'), (0.75, 2.45, 'staff')], 77)
    r.draw(s, lambda k: (kit.seal('MetalSilver', 0, 5.6, 1.9, 0.44, n=26, spokes=6), kit.ring('GlowSeal', 0, 5.6, 0.4, 0.68, 0.45, 14)))
    for side in 'ew':
        fr, w = r.sides('pier-1')[side]
        r.draw(fr, lambda k: kit.seal('MetalWorn', 0.6 if side == 'e' else -0.6, 6.6, 1.2, 0.44, n=20, spokes=5))
    for side, u in (('s', -2.3), ('s', 2.3), ('e', 2.6), ('w', -2.6)):
        fr, w = r.sides('pier-1')[side]
        r.chain(fr(u, 0.2, 0.36), fr(u, 9.4, 0.36), 0.12)
    # A floor of rings under it, a way down that was filled.
    n = 36
    for k in range(n):
        a, b = TAU * k / n, TAU * (k + 1) / n
        for q0, q1, m in ((5.9, 6.2, 'MetalSilver'), (6.6, 6.72, 'MetalWorn')):
            c = [(q * math.cos(t), 3 + q * math.sin(t)) for q, t in ((q0, a), (q1, a), (q1, b), (q0, b))]
            if all(z < -1.3 and abs(x) < 6.6 for x, z in c):
                r.flat(m, c, 0.02)
    # Windlasses in the roof, their chains run off to the walls.
    for x, z in ((-9.6, 2), (9.6, 0), (4, 11), (-4, 11)):
        r.beam((x - 1.5, 9.3, z), (x + 1.5, 9.3, z), 0.5, 0.5, 'ClothOldwood')
        for u in (-0.7, 0, 0.7):
            r.chain((x + u, 9.3, z), (x + u, r.floor(x, z) + 4.3 + 0.4 * abs(u), z), 0.07)
    r.light((0, 3.2, -2.4), '#58b8ff'), r.light((0, 6.0, -2.4), BLUE), r.lantern(-5, 4.8, -9), r.lantern(5, 4.8, -9), r.lantern(-9.6, 6.4, 5), r.lantern(9.6, 8.4, 5), r.lantern(-2, 7.6, 10)
    return r


def curtain(r, p, q, y0, y1, seed):
    """Ice run over a ledge's edge from `p` to `q` (its open side on the right of the way there), `y1` to `y0`, and out on the ledge behind it."""
    l, a = math.dist(p, q), math.atan2(q[1] - p[1], q[0] - p[0])
    fr = lambda u, y, d: (p[0] + u * math.cos(a) + d * math.sin(a), y, p[1] + u * math.sin(a) - d * math.cos(a))
    g = kit.rnd(seed)
    r.ice(fr, 0, l, y0, y1 + 0.02, lambda u, y: 0.42 - 0.12 * (y - y0) / (y1 - y0) if y < y1 else 0.24, seed, 0.42)
    n = max(2, round(l / 0.7))
    back = [g(0.35, 1.3) if 0 < k < n else 0.1 for k in range(n + 1)]
    for k in range(n):
        u0, u1 = l * k / n, l * (k + 1) / n
        r.poly('IcePale' if k % 2 else 'IceSnow', [fr(u0, y1 + 0.045, 0.24), fr(u1, y1 + 0.045, 0.24), fr(u1, y1 + 0.03, -back[k + 1]), fr(u0, y1 + 0.03, -back[k])])


def icefall():
    r = KeepRoom('icefall', 'lake')
    # Down from one terrace to the next, over every edge that has no stair.
    for n, (p, q, y0, y1) in enumerate((((-12, 6), (-10, 6), 2, 4), ((-6, 6), (-2, 6), 2, 4), ((-2, 6), (-2, 2), 2, 4), ((-2, 2), (2, 2), 2, 4), ((2, 2), (2, 6), 2, 4), ((2, 6), (12, 6), 2, 4), ((-12, -4), (4, -4), 0, 2), ((8, -4), (12, -4), 0, 2))):
        curtain(r, p, q, y0, y1, 90 + n)
    # Whom it met on the way: one in the tongue, two under the lower edge.
    held(r, r.at(0, 2, 2, math.pi), 0.62, 1.9, [(0, 1.45, 'staff')], 6)
    held(r, r.at(-7, 0, -4, math.pi), 1.25, 1.9, [(-0.6, 1.4, 'lamp'), (0.6, 1.5, None)], 7)
    # Where it came in: two mouths high in the wall, the water still standing in them.
    n = r.wall('n')
    for x in (-7, 7):
        r.draw(n, lambda k: (k.box('WardSlab', x - 2.6, 9.1, 0, x + 2.6, 10, 1.9, kit.ident), k.box('WardLip', x - 2.8, 9.0, 0, x + 2.8, 9.22, 2.0, kit.ident)))
        r.ice(lambda u, y, d: n(x + u, y, d), -2.2, 2.2, 7.95, 9.05, lambda u, y: 0.45 + 1.5 * max(0, (y - 7.95) / 1.1) ** 0.8 * (1 - (u / 2.6) ** 2), 14, 0.5)
        r.icicles(-x - 1.9, 10.4, -x + 1.9, 10.4, 9.0, 9, 1.0)
        r.light((-x, 8.2, 9.6), '#58b8ff')
    # The pool it made: ice, ring in ring, on the lowest floor.
    for q, m in ((3.6, 'IceMid'), (2.8, 'IcePale'), (1.7, 'IceMid')):
        r.flat(m, [(q * 1.6 * math.cos(TAU * k / 14) * (1 + 0.08 * math.sin(3 * k)), -8 + q * math.sin(TAU * k / 14)) for k in range(14)], 0.012 + 0.004 * (4 - q))
    r.lantern(-7, 6.4, 0, GREEN), r.lantern(6, 6.4, 3, GREEN), r.lantern(0, 4.9, -8.5), r.light((-5, 2.6, -6.2), BLUE)
    return r


def drowned(r, x, z, h, turn, tip, seed):
    """A stone warden standing in black water, sunk to `h` over it, off the upright."""
    fr = r.at(x, -0.5, z, turn, tip)

    def shapes(k):
        k.lathe('WardSlab', 0, 0, [(1.15, 0), (0.95, h * 0.5), (1.05, h * 0.72), (0.5, h * 0.84)], 6, squash=(1, 0.75))
        k.lathe('WardDark', 0, 0.05, [(0.55, h * 0.78), (0.62, h * 0.9), (0.42, h * 1.03), (0, h * 1.1)], 6)
        kit.flat('GlowVoid', [(-0.3, h * 0.84), (0.3, h * 0.84), (0.26, h * 0.96), (0, h * 1.0), (-0.26, h * 0.96)], 0.62)
        kit.mask(0, h * 0.91, 0.9, 0.64, 'WardLip')
        k.lathe('IceSnow', 0, 0, [(1.4, 0.3), (1.2, 0.62), (0.98, 0.75)], 8, caps=False)
        for j in range(4):
            kit.icicle(-0.7 + 0.45 * j, h * 0.72, 0.78, 0.07, 0.5 + 0.25 * (j % 2))
    r.draw(fr, shapes)


def floes():
    r = KeepRoom('floes', 'lake')
    g = kit.rnd(18)
    # The first wardens, waist deep in the four corners of the lake.
    for n, (x, z, h) in enumerate(((11.2, -9.9, 4.4), (-11.2, 9.9, 4.4), (9.6, 11.2, 4.0), (-9.6, -11.2, 4.0))):
        drowned(r, x, z, h, math.atan2(x, -z), 0.1 * (-1) ** n, n)
        r.light((x * 0.86, 2.6, z * 0.86), GREEN if n > 1 else BLUE)
    # Each floe a plate: ridges of snow where two met, cracks, one of them still under the ice.
    n = 0
    for k in range(400):
        x, z, q = g(-11.5, 11.5), g(-11.5, 11.5), g(0.5, 1.5)
        o = [(x + q * g(0.75, 1) * math.cos(TAU * j / 9), z + q * g(0.75, 1) * math.sin(TAU * j / 9)) for j in range(9)]
        if n < 34 and not any(r.pool(x + (a - x) * 1.35, z + (b - z) * 1.35) for a, b in o):
            r.flat('IceSnow' if n % 3 else 'IceMid', o, 0.012 + 0.0009 * n)
            n += 1
    for x, z, t in ((1.6, 0.4, 0.7), (-2.4, -1.4, 3.6)):
        c, s = math.cos(t), math.sin(t)
        r.flat('IceDeep', [(x + 1.7 * math.cos(a) * c - 0.95 * math.sin(a) * s, z + 1.7 * math.cos(a) * s + 0.95 * math.sin(a) * c) for a in [TAU * k / 12 for k in range(12)]], 0.045)
        lie = lambda u, h, d: (x + (h - 1.2) * c - u * s, 0.048 + max(0, d) * 0.03, z + (h - 1.2) * s + u * c)
        r.draw(lie, lambda k: (kit.figure('ClothShade', 0, 0, 2.3, 0.85, 0.0), None))
    # The roof come low with ice.
    for k in range(26):
        a, q = k * 2.4, 11.5 * math.sqrt((k + 0.5) / 26)
        x, z = q * math.cos(a), q * math.sin(a)
        over = all(r.pool(x + 0.75 * math.cos(j), z + 0.75 * math.sin(j)) for j in range(7))
        h = (3.4 if over else 1.95) * g(0.5, 1)
        for j in range(3):
            r.draw(r.at(x + 0.45 * math.cos(j * 2.1 + k), r.top, z + 0.45 * math.sin(j * 2.1 + k)), lambda p: kit.icicle(0, 0, 0, 0.26 - 0.05 * j, h * (1 - 0.25 * j), 'IcePale' if (k + j) % 3 else 'IceMid', 6))
    r.lantern(0, 4.7, 0), r.lantern(-6.5, 4.7, -2.6), r.lantern(6.5, 4.7, 2.6)
    return r


# ============================================================================================================================== the stones
def colossus():
    r = KeepRoom('colossus')
    # The head: a face on each side that looks on the hall, a hood of stone over and behind it.
    f = r.sides('pier-1')
    for side, (fr, w) in f.items():
        if side in 'nw':
            r.stone(fr, w + 0.2, 3.5, 0.36, 0.3, 'WardDark', top=0.02)
        else:
            r.draw(fr, lambda k: kit.flat('WardDark', [(-w, 0), (w, 0), (w, 5), (-w, 5)], 0.03))
            visage(r, lambda u, y, d, fr=fr: fr(u, y + 0.12, d), 1.55, 4.6, 'calm' if side == 's' else 'broken', 'WardLip')
        r.draw(fr, lambda k: [kit.slant('WardSlab', s * (w - 0.1) - 0.3, s * (w - 0.1) + 0.3, 0, 4.6, 0.39, 0.4, 0.05, 0.04) for s in (-1, 1)])
    x, z = r.block('pier-1')
    r.lathe('WardSlab', x, z, [(3.3, 4.3), (3.45, 5.0), (2.7, 6.0), (1.2, 6.7), (0, 6.8)], 8), r.lathe('IceSnow', x, z, [(2.75, 6.02), (1.3, 6.78), (0, 6.95)], 8, caps=False)
    r.chain((x + 1, 6.5, z + 1), (x + 2.6, r.top, z + 2.6), 0.13)
    # The hand, up out of the floor as if the rest were under it: the heel of it, four fingers and a thumb, a warden's ring.
    x, z = r.block('pier-2')
    for side, (fr, w) in r.sides('pier-2').items():
        r.stone(fr, w + 0.18, 3.5, 0.34, 0.24, 'WardLip', top=0.05)
        r.draw(fr, lambda k: [kit.strip('WardDark', (a, 0.2), (b, 3.3), 0.09, lambda y: lerp(0.355, 0.255, y / 3.5)) for a, b in ((-0.9, -1.05), (0.1, 0.0), (1.05, 1.15))])
    for k in range(4):
        u = x - 1.62 + 1.08 * k
        l = (1.35, 1.75, 1.85, 1.4)[k]
        r.beam((u, 3.4, z + 1.0), (u, 3.4 + l, z + 1.25), 1.0, 1.0, 'WardLip'), r.beam((u, 3.4 + l - 0.1, z + 1.3), (u + 0.03, 3.4 + l + 1.05, z + 0.5), 0.92, 0.9, 'WardLip')
        if k == 2:
            r.lathe('MetalSilver', u, z + 1.1, [(0.74, 4.0), (0.74, 4.35)], 8)
        r.poly('IceSnow', [(u - 0.4, 3.4 + l + 1.32, z + 0.9), (u + 0.4, 3.4 + l + 1.32, z + 0.9), (u + 0.4, 3.4 + l + 1.42, z + 0.2), (u - 0.4, 3.4 + l + 1.42, z + 0.2)])
    r.beam((x - 1.6, 3.0, z - 1.4), (x - 1.0, 5.0, z - 1.6), 1.1, 1.0, 'WardLip')
    r.box('WardLip', x - 2.1, 3.3, z - 2.1, x + 2.1, 3.65, z + 2.1)
    # The arm: a low wall from cuff to break.
    fr, w = r.rail('low-1')
    r.draw(fr, lambda k: (
        [k.hexa('WardLip', [(a, 0, -0.4), (b, 0, -0.4), (b, 0, 0.4), (a, 0, 0.4), (a, h0, -0.3), (b, h1, -0.3), (b, h1, 0.3), (a, h0, 0.3)]) for a, b, h0, h1 in ((-w, -w + 1.9, 0.86, 0.92), (-w + 2.0, w - 1.3, 0.93, 0.99))],
        k.box('WardSlab', w - 1.25, 0, -0.42, w, 1.06, 0.42, kit.ident), k.box('MetalSilver', w - 1.32, 0, -0.43, w - 1.12, 1.08, 0.43, kit.ident), k.box('MetalSilver', w - 0.25, 0, -0.43, w - 0.1, 1.08, 0.43, kit.ident)))
    for s in (-1, 1):
        r.draw(fr, lambda k: [kit.strip('WardDark', (-w + 2.1, 0.25 + 0.22 * j), (w - 1.4, 0.3 + 0.24 * j), 0.05, s * (0.4 - 0.1 * (0.25 + 0.22 * j)) * 1.0 + s * 0.012) for j in range(3)])
    # The chest: a clasp on its top as wide as a cart, folds of the robe down its open sides.
    r.draw(r.at(-9, 2.025, -9), lambda k: (kit.ring('WardLip', 0, 0, 0, 2.3, -0.006, 22, True), kit.seal('MetalSilver', 0, 0, 2.1, 0.0, True, 22, 5), kit.ring('GlowSeal', 0, 0, 0.3, 0.55, 0.004, 12, True)))
    for p, q in (((-6, -8), (-6, -6)), ((-6, -6), (-12, -6)), ((-6, -12), (-6, -10))):
        l, a = math.dist(p, q), math.atan2(q[1] - p[1], q[0] - p[0])
        r.draw(lambda u, y, d: (p[0] + u * math.cos(a) + d * math.sin(a), y, p[1] + u * math.sin(a) - d * math.cos(a)), lambda k: k.sheet(lambda u, y: 'WardSlab' if int(u / 0.4) % 2 else 'WardEdge', kit.ident, [l * j / max(4, round(l / 0.4)) for j in range(max(4, round(l / 0.4)) + 1)], [0, 1.0, 1.96], lambda u, y: 0.3 + 0.1 * math.cos(u / 0.4 * math.pi) - 0.04 * y))
    # What else came down: chips lying flat, and the stumps in the roof it was held by.
    g = r.rng
    for k in range(16):
        x, z, q, t = g.uniform(-10, 10), g.uniform(-10, 10), g.uniform(0.2, 0.6), g.random() * TAU
        if r.floor(x, z) == 0 and all(not (b['kind'] == 'block' and b['rect']['x0'] - 1 < x < b['rect']['x1'] + 1 and b['rect']['z0'] - 1 < z < b['rect']['z1'] + 1) for b in r.raw['brushes']) and abs(z - 4) > 1.2 and not (-6.8 < x < -1 and -11 < z < -7):
            r.flat('WardLip', [(x + q * math.cos(t + a) * c, z + q * math.sin(t + a) * c) for a, c in ((0, 1), (1.3, 0.7), (2.6, 0.9), (4.0, 0.6), (5.1, 0.95))], 0.03)
    for x, z in ((0, 2), (-3, -2), (3, 1)):
        r.lathe('MetalIron', x, z, [(0.5, r.top - 0.5), (0.5, r.top)], 8), r.chain((x, r.top - 0.4, z), (x + 0.15, 5.2 + 0.3 * abs(x), z), 0.14)
    r.light((-6, 3.2, 2.2), BLUE), r.lantern(-1.6, 5.0, -4), r.lantern(8, 5.0, 8), r.light((3.0, 3.0, -3.0), BLUE), r.lantern(-9, 6.4, -9)
    return r


def splithall():
    r = KeepRoom('splithall')
    g = kit.rnd(27)
    # Three ways over: a slab laid by the wardens, a pillar that fell across, a tongue of the lake's own ice.
    def over(mat, pts, y):
        if not any(r.pool(*p) for p in pts):
            r.flat(mat, pts, y)
    for k in range(5):
        z = 1.7 + 1.65 * k
        over('WardLip', [(-1.15, z), (1.0, z), (1.0, z + 1.58), (-1.15, z + 1.58)], 0.02)
        over('MetalSilver', [(-1.0, z), (-0.88, z), (-0.88, z + 1.58), (-1.0, z + 1.58)], 0.03), over('MetalSilver', [(0.73, z), (0.85, z), (0.85, z + 1.58), (0.73, z + 1.58)], 0.03)
    for k in range(6):
        z = 2.0 + 1.35 * k
        over('WardEdge' if k % 2 else 'WardSlab', [(6.15, z), (7.9, z), (7.9, z + 1.27), (6.15, z + 1.27)], 0.03)
        over('MetalWorn', [(6.15, z + 0.5), (7.9, z + 0.5), (7.9, z + 0.72), (6.15, z + 0.72)], 0.042)
    for k in range(16):
        x, z, q = g(-7.6, -6.2), g(1.4, 9.2), g(0.4, 0.8)
        over('IcePale' if k % 3 else 'IceSnow', [(x + q * math.cos(TAU * j / 8), z + q * g(0.8, 1.2) * math.sin(TAU * j / 8)) for j in range(8)], 0.012 + 0.002 * k)
    # The split goes up: a black rent across the roof over the water, ice coming through it, its beams' ends hanging.
    y = r.top - 0.03
    way = [(-12, 5.6), (-9, 6.0), (-6.4, 5.2), (-3.6, 5.4), (-0.6, 6.2), (2.4, 5.2), (5.4, 6.6), (8.6, 5.8), (12, 6.2)]
    wide = [0.7, 1.3, 0.8, 1.6, 1.0, 1.7, 1.2, 1.5, 0.6]
    for (x0, z0), (x1, z1), a, b in zip(way, way[1:], wide, wide[1:]):
        r.poly('GlowVoid', [(x0, y - 0.62, z0 - a), (x1, y - 0.62, z1 - b), (x1, y - 0.62, z1 + b), (x0, y - 0.62, z0 + a)]), r.poly('GlowAuroraFar', [(x0, y - 0.64, z0 - a * 0.12), (x1, y - 0.64, z1 - b * 0.12), (x1, y - 0.64, z1 + b * 0.12), (x0, y - 0.64, z0 + a * 0.12)])
        for s in (-1, 1):
            r.hexa('WardJoist', [(x0, y - 0.8, z0 + s * a), (x1, y - 0.75, z1 + s * b), (x1, y - 0.75, z1 + s * (b + 0.5)), (x0, y - 0.8, z0 + s * (a + 0.4)), (x0, y, z0 + s * a), (x1, y, z1 + s * b), (x1, y, z1 + s * (b + 0.9)), (x0, y, z0 + s * (a + 0.8))])
            for j in range(3):
                t = (j + g(0.2, 0.8)) / 3
                x, z = lerp(x0, x1, t), lerp(z0, z1, t) + s * lerp(a, b, t)
                h = g(0.5, 3.2) if r.pool(x, z) else g(0.4, 1.15)
                r.draw(r.at(x, y - 0.7, z), lambda k: kit.icicle(0, 0, 0, 0.1 + 0.04 * h, h, 'IcePale' if j else 'IceMid'))
    # The stump the pillar broke from, still in the roof, and its foot, worn to the floor.
    r.lathe('WardSlab', 7, 0.4, [(0.7, r.top - 1.5), (1.05, r.top - 1.2), (1.0, r.top)], 8), r.lathe('MetalSilver', 7, 0.4, [(1.08, r.top - 0.9), (1.08, r.top - 0.6)], 8, caps=False)
    r.draw(r.at(7, 0.02, 0.4), lambda k: (kit.ring('WardLip', 0, 0, 0, 1.15, 0, 8, True), kit.ring('MetalWorn', 0, 0, 0.8, 0.95, 0.006, 8, True)))
    for x in (-3, 4.2):
        r.light((x, 0.9, 5.4), '#58b8ff')
    r.lantern(-7, 4.7, -4), r.lantern(7, 4.7, -4), r.lantern(0, 4.7, -8), r.lantern(-1, 4.7, 10.6), r.lantern(10, 4.7, 10.6, s=0.8)
    return r



# =================================================================================================================================== his
def arc(r, mat, x, z, q0, q1, a0, a1, y, n):
    """Part of a ring flat in the floor, left out where there is water."""
    for k in range(n):
        a, b = lerp(a0, a1, k / n), lerp(a0, a1, (k + 1) / n)
        c = [(x + q * math.cos(t), z + q * math.sin(t)) for q, t in ((q0, a), (q1, a), (q1, b), (q0, b))]
        if not any(r.pool(*p) for p in c) and all(abs(px) < 11.6 and abs(pz) < 11.6 for px, pz in c):
            r.flat(mat, c, y)


def brokenseal():
    r = KeepRoom('brokenseal', 'seal')
    g = kit.rnd(41)
    # The lock he broke, as wide as the hall: ring in ring, twelve bolts, a word of silver on each wedge outside.
    for q0, q1, m, y in ((6.75, 7.05, 'MetalSilver', 0.02), (6.2, 6.3, 'MetalWorn', 0.02), (4.1, 4.4, 'MetalSilver', 0.02), (2.0, 2.2, 'MetalSilver', 0.02), (8.5, 8.9, 'MetalSilver', 0.02), (10.6, 10.8, 'MetalWorn', 0.02), (0.75, 1.15, 'GlowSeal', 0.024)):
        arc(r, m, 0, 0, q0, q1, 0, TAU, y, 48)
    for k in range(12):
        a = TAU * (k + 0.5) / 12
        c, s = math.cos(a), math.sin(a)
        o = lambda q, e: (q * c - e * s, q * s + e * c)
        r.flat('MetalSilver', [o(2.3, -0.07), o(4.0, -0.12), o(4.0, 0.12), o(2.3, 0.07)], 0.022)
        r.flat('WardLip', [o(4.55, -0.5), o(6.05, -0.72), o(6.05, 0.72), o(4.55, 0.5)], 0.016)
        r.flat('MetalWorn', [o(4.8, -0.12), o(5.8, -0.3), o(5.8, 0.3), o(4.8, 0.12)], 0.024)
    for x, z in ((0, 9.75), (0, -9.75), (9.75, 0), (-9.75, 0)):
        r.draw(r.at(x, 0.024, z), lambda k: (kit.seal('MetalSilver', 0, 0, 0.8, 0.0, True, 16, 5), kit.ring('GlowSeal', 0, 0, 0.12, 0.28, 0.003, 8, True)))
    # Cracks through the middle, his light in them.
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        q, p = 1.3, []
        while q < 7.0:
            p.append((q * math.cos(a), q * math.sin(a)))
            a, q = a + g(-0.13, 0.13), q + 0.95
        p.append((7.1 * math.cos(TAU * (k + 0.5) / 4), 7.1 * math.sin(TAU * (k + 0.5) / 4)))
        for j, (u, v) in enumerate(zip(p, p[1:])):
            l = math.dist(u, v)
            nx, nz = -(v[1] - u[1]) / l, (v[0] - u[0]) / l
            for m, w, y in (('GlowVoid', 0.1 + 0.035 * j, 0.034), ('GlowSeal', 0.03 + 0.012 * j, 0.04)):
                c = [(u[0] + nx * w, u[1] + nz * w), (u[0] - nx * w, u[1] - nz * w), (v[0] - nx * (w + 0.03), v[1] - nz * (w + 0.03)), (v[0] + nx * (w + 0.03), v[1] + nz * (w + 0.03))]
                if not any(r.pool(*e) for e in c):
                    r.flat(m, c, y)
    # The lid that lay on it, burst up into the roof: its pieces hang there on their own chains, tilted, his light on their edges.
    for k in range(8):
        a, q = TAU * (k + 0.5) / 8, (4.3, 5.4)[k % 2]
        fr = r.at(q * math.cos(a), 5.15 + 0.12 * (k % 3), q * math.sin(a), a - math.pi / 2, 0.16 * (-1) ** k)
        o = [(-1.2, -0.9), (1.0, -1.1), (1.45, 0.5), (0.2, 1.15), (-1.35, 0.7)]
        r.draw(fr, lambda p: (p.poly('WardLip', [(u, 0, d) for u, d in o]), p.poly('WardDark', [(u, 0.26, d) for u, d in o]), [p.poly('WardEdge', [(u0, 0, d0), (u1, 0, d1), (u1, 0.26, d1), (u0, 0.26, d0)]) for (u0, d0), (u1, d1) in zip(o, o[1:] + o[:1])],
                              p.poly('MetalSilver', [(-1.1, -0.015, -0.35), (1.1, -0.015, -0.5), (1.2, -0.015, -0.25), (-1.15, -0.015, -0.1)]), p.poly('GlowSeal', [(-0.5, -0.015, 0.25), (0.6, -0.015, 0.2), (0.5, -0.015, 0.42), (-0.4, -0.015, 0.45)])))
        r.chain((q * math.cos(a), 5.4, q * math.sin(a)), (q * 1.08 * math.cos(a), r.top, q * 1.08 * math.sin(a)), 0.1)
    # The hole it went up through.
    r.draw(r.at(0, r.top - 0.06, 0), lambda k: (kit.ring('GlowVoid', 0, 0, 0, 2.1, -0.02, 14, True), kit.ring('GlowSeal', 0, 0, 0.2, 0.7, -0.04, 10, True)))
    for k in range(18):
        a = k * 2.4
        q = 1.9 + 0.5 * (k % 3)
        r.draw(r.at(q * math.cos(a), r.top, q * math.sin(a)), lambda p: kit.icicle(0, 0, 0, 0.18, 0.7 + 0.35 * (k % 4), 'IcePale' if k % 3 else 'IceMid'))
    for s in (-1, 1):
        for u in (-1, 1):
            r.light((s * 5.6, 0.9, u * 5.6), VIOLET)
    r.light((0, 3.4, 0), VIOLET), r.lantern(-9.3, 4.7, 0, VIOLET), r.lantern(9.3, 4.7, 0, VIOLET), r.lantern(0, 4.7, 9.6, VIOLET)
    return r


def emptyprison():
    r = KeepRoom('emptyprison', 'seal')
    g = kit.rnd(52)
    # What is left of the block he was in: its back and its two cheeks, broken off ragged, higher at the back.
    for n, bid in enumerate(('pier-1', 'pier-2', 'pier-3')):
        for j, (side, (fr, w)) in enumerate(r.sides(bid).items()):
            if bid == 'pier-1' and side == 'n':
                continue
            r.ice(fr, -w - 0.35, w + 0.35, 0, r.top, lambda u, y: 0.44 - 0.03 * y, 60 + 5 * n + j, 0.6)
    # The shape of him in the back of it, hollow, twice a man's height, and the cracks that ran from it.
    s, w = r.sides('pier-1')['s']
    up = lambda u, y, d: s(u, y + 2, d)
    o = [(-0.95, 0.05), (0.95, 0.05), (0.8, 1.7), (1.25, 2.6), (1.7, 3.6), (1.45, 3.75), (0.95, 3.1), (0.6, 3.55), (0.48, 4.15), (0.62, 4.75), (0.3, 4.5), (0, 5.0), (-0.3, 4.5), (-0.62, 4.75), (-0.48, 4.15), (-0.6, 3.55), (-0.95, 3.1), (-1.45, 3.75), (-1.7, 3.6), (-1.25, 2.6), (-0.8, 1.7)]
    mid = (0, 2.4)
    for a, b in zip(o, o[1:] + o[:1]):
        big = lambda p, q: (mid[0] + (p[0] - mid[0]) * q, max(0.03, mid[1] + (p[1] - mid[1]) * q))
        r.draw(up, lambda k: (k.poly('GlowSeal', [(*big(a, 1.12), 0.435), (*big(b, 1.12), 0.435), (*b, 0.44), (*a, 0.44)]), k.poly('GlowVoid', [(*mid, 0.44), (*a, 0.44), (*b, 0.44)])))
    for k in range(9):
        a = TAU * (k + 0.5) / 9
        u, y = 1.5 * math.cos(a), 2.6 + 2.3 * math.sin(a)
        for j in range(3):
            v, z = u + g(0.5, 1.0) * math.cos(a) + g(-0.3, 0.3), y + g(0.4, 0.8) * math.sin(a) + g(-0.3, 0.3)
            if 0.1 < z < 5.7 and abs(v) < 5.6 and 0.1 < y < 5.7:
                r.draw(up, lambda q: kit.strip('GlowSeal' if j < 2 else 'IceSnow', (u, y), (v, z), 0.1 - 0.028 * j, 0.442))
            u, y = v, z
    # The front of it went outward: great splinters still in the roof, pointing the way he left.
    for k in range(15):
        x = lerp(-5.4, 5.4, k / 14)
        z = 5.0 - 1.4 * (1 - (x / 5.6) ** 2) + g(-0.3, 0.3)
        fr = r.at(x, r.top + 0.1, z, 0, 0.0)
        h = g(1.0, 1.9)
        r.draw(fr, lambda q: q.hexa('IcePale' if k % 3 else 'IceDeep', [(-0.35, 0, -0.3), (0.35, 0, -0.3), (0.35, 0, 0.7), (-0.35, 0, 0.7), (-0.05, -h, -0.9), (0.05, -h, -0.9), (0.05, -h, -0.82), (-0.05, -h, -0.82)]))
    # And out over the floor: shards lying flat, thrown from it.
    for k in range(26):
        a, q = g(-1.2, 1.2) - math.pi / 2, 3.2 + 9.5 * g(0, 1)
        x, z, l, w = q * math.cos(a), 5 + q * math.sin(a), g(0.5, 1.3), g(0.14, 0.4)
        if abs(x) < 7.4 and -11 < z < 1.4:
            c, s_ = math.cos(a), math.sin(a)
            r.flat('IcePale' if k % 3 else 'IceDeep', [(x + u * c - v * s_, z + u * s_ + v * c) for u, v in ((-l * 0.4, -w), (l, 0), (-l * 0.3, w), (-l * 0.6, 0))], 0.03 + 0.0008 * k)
    # Four stones he was chained to; two of the chains held.
    for n, bid in enumerate(('pier-4', 'pier-5', 'pier-6', 'pier-7')):
        r.monolith(bid, seals='s' if n < 2 else 'n')
        x, z = r.block(bid)
        for y in (4.6, 5.0):
            r.lathe('MetalIron', x, z, [(1.52, y), (1.52, y + 0.22)], 8, turn=TAU / 16)
        sx = 1 if x < 0 else -1
        if n in (0, 3):
            r.chain((x + sx * 1.5, 4.9, z + 0.4), (sx * -4.6, 6.6, 5.2 if n == 0 else 4.4), 0.17)
        else:
            r.chain((x + sx * 1.6, 4.9, z), (x + sx * 1.75, 3.6 + r.floor(x + sx * 1.75, z), z), 0.17)
        r.light((x + sx * 1.9, 2.6, z - 0.4), VIOLET)
    r.draw(r.at(0, 0.02, -4), lambda k: kit.seal('MetalSilver', 0, 0, 2.6, 0.0, True, 24, 6))
    r.light((0, 4.4, 8.6), VIOLET), r.lantern(0, 5.0, -8.4, VIOLET), r.light((0, 1.6, 0.4), VIOLET)
    return r


def highward():
    r = KeepRoom('highward', 'seal')
    # The altar he was bound on: a slab of ice in silver, straps burst off it.
    fr0, w = r.rail('altar')
    fr = lambda u, y, d: fr0(u, y + 4, d)
    r.draw(fr, lambda k: (k.hexa('WardSlab', [(-w, 0, -0.42), (w, 0, -0.42), (w, 0, 0.42), (-w, 0, 0.42), (-w + 0.12, 0.72, -0.3), (w - 0.12, 0.72, -0.3), (w - 0.12, 0.72, 0.3), (-w + 0.12, 0.72, 0.3)]), k.box('IcePale', -w, 0.72, -0.4, w, 0.92, 0.4, kit.ident), k.box('MetalSilver', -w, 0.92, -0.42, w, 1.0, 0.42, kit.ident),
                          k.poly('GlowSeal', [(-w + 0.25, 1.012, -0.22), (w - 0.25, 1.012, -0.22), (w - 0.25, 1.012, 0.22), (-w + 0.25, 1.012, 0.22)]),
                          [k.box('MetalIron', u - 0.07, 0.1, -0.43, u + 0.07, 1.04, 0.43, kit.ident) for u in (-1.35, 1.35)], kit.seal('MetalSilver', 0, 0.38, 0.3, lambda y: lerp(0.42, 0.3, y / 0.72) + 0.012, n=12), kit.seal('MetalSilver', 0, 0.38, 0.3, lambda y: -lerp(0.42, 0.3, y / 0.72) - 0.012, n=12)))
    # Over it the crown of the ward: three iron rings on eight chains, blades of silver down from the lowest.
    for y, q, h in ((8.3, 2.7, 0.3), (8.9, 1.9, 0.24), (9.4, 1.1, 0.2)):
        r.draw(r.at(0, y, 8), lambda k: (k.lathe('MetalIron', 0, 0, [(q, 0), (q, h)], n=16, caps=False), k.lathe('MetalIron', 0, 0, [(q - 0.2, 0), (q - 0.2, h)], n=16, caps=False), kit.ring('MetalEdge', 0, 0, q - 0.2, q, 0.0, 16, True)))
    for k in range(8):
        a = TAU * (k + 0.5) / 8
        c, s = math.cos(a), math.sin(a)
        r.chain((2.6 * c, 8.4, 8 + 2.6 * s), (3.3 * c, r.top, 8 + 3.3 * s), 0.1)
        r.draw(r.at(2.6 * c, 8.3, 8 + 2.6 * s, a - math.pi / 2), lambda p: (p.poly('MetalSilver', [(-0.16, 0.1, 0.02), (0.16, 0.1, 0.02), (0.1, -0.5, 0.02), (0, -0.85, 0.02), (-0.1, -0.5, 0.02)]), p.poly('MetalSilver', [(-0.16, 0.1, -0.02), (0.16, 0.1, -0.02), (0.1, -0.5, -0.02), (0, -0.85, -0.02), (-0.1, -0.5, -0.02)])))
    r.lathe('GlowSeal', 0, 8, [(0, 8.0), (0.34, 8.5), (0.22, 9.0), (0, 9.4)], 6), r.light((0, 7.9, 8), VIOLET)
    # The great seal on the wall behind, split from top to bottom.
    n = r.wall('n')
    r.draw(n, lambda k: (kit.ring('WardDark', 0, 7.1, 0, 2.4, 0.26, 28), kit.seal('MetalSilver', 0, 7.1, 2.3, 0.3, n=30, spokes=8), kit.ring('GlowSeal', 0, 7.1, 0.4, 0.75, 0.31, 14), kit.ring('MetalEdge', 0, 7.1, 2.4, 2.65, 0.28, 30),
                         [k.poly(m, [(-q, 9.7, d), (q, 9.7, d), (0.25 + q, 8.0, d), (-0.1 + q, 7.0, d), (0.2 + q * 0.6, 5.8, d), (0.05, 4.7, d), (0.2 - q * 0.6, 5.8, d), (-0.1 - q, 7.0, d), (0.25 - q, 8.0, d)]) for m, q, d in (('GlowVoid', 0.16, 0.33), ('GlowSeal', 0.05, 0.335))]))
    # Ice down the mound's bare sides, one of the wardens in each shoulder of it.
    for j, (p, q, y0, y1) in enumerate((((-10, 0), (-4, 0), 0, 2), ((4, 0), (10, 0), 0, 2), ((-10, 4), (-10, 0), 0, 2), ((10, 0), (10, 4), 0, 2))):
        curtain(r, p, q, y0, y1, 140 + j)
    for s in (-1, 1):
        held(r, r.at(s * 7, 0, 0, math.pi), 1.3, 1.9, [(-0.6, 1.5, 'staff' if s < 0 else 'bell'), (0.65, 1.42, 'chain')], 30 + s)
    # A runner of pale stone up the great stair, silver at its edges; the ring where it starts.
    for x0, x1, m, y in ((-1.3, 1.3, 'WardLip', 0.012), (-1.6, -1.42, 'MetalSilver', 0.014), (1.42, 1.6, 'MetalSilver', 0.014)):
        r.flat(m, [(x0, -4), (x1, -4), (x1, 4), (x0, 4)], y), r.flat(m, [(x0, -6.2), (x1, -6.2), (x1, -4), (x0, -4)], y)
    r.draw(r.at(0, 0.02, -8.6), lambda k: (kit.seal('MetalSilver', 0, 0, 2.2, 0.0, True, 24, 8), kit.ring('GlowSeal', 0, 0, 0.3, 0.6, 0.004, 12, True)))
    r.light((-7, 3.6, 2), VIOLET), r.light((7, 3.6, 2), VIOLET), r.lantern(-7, 5.4, -6, VIOLET), r.lantern(7, 5.4, -6, VIOLET), r.light((0, 2.4, -5.0), VIOLET)
    return r


def councilring():
    r = KeepRoom('councilring', 'seal')
    # Twelve judges in twelve seats, each in the ice that came over him where he sat.
    carry = ('staff', 'bell', None, 'lamp')
    for n in range(12):
        bid = f'pier-{n + 1}'
        x, z = r.block(bid)
        inner = ('w' if x > 0 else 'e') if abs(x) > 10.5 else ('s' if z > 0 else 'n')
        for side, (fr, w) in r.sides(bid).items():
            if side != inner:
                r.stone(fr, w + 0.2, 5.3, 0.34, 0.2, y0=2, top=0.04), r.stone(fr, w + 0.06, r.top, 0.14, 0.05, y0=5.3, top=0.02)
                continue
            h = 2.25 + 0.12 * (n % 3)
            held(r, fr, 0.74, 2, [(0, h, carry[n % 4])], 200 + n, 2.0)
            r.draw(fr, lambda k: (
                # The seat: its cheeks, its lap of stone, its tall head with his mask of office on it.
                [k.box('WardLip', s * 0.98 - 0.22, 2, 0, s * 0.98 + 0.22, 3.0, 0.44, kit.ident) for s in (-1, 1)], [k.box('WardSlab', s * 0.98 - 0.18, 3.0, 0, s * 0.98 + 0.18, 5.0, 0.34, kit.ident) for s in (-1, 1)],
                k.box('WardLip', -0.76, 2, 0.3, 0.76, 2.5, 0.445, kit.ident), k.box('MetalSilver', -0.76, 2.5, 0.3, 0.76, 2.56, 0.448, kit.ident),
                k.poly('WardSlab', [(-1.16, 4.95, 0.34), (1.16, 4.95, 0.34), (0.95, 6.4, 0.3), (0, 7.3, 0.28), (-0.95, 6.4, 0.3)]), [k.poly('WardDark', [(a[0], a[1], 0.0), (b[0], b[1], 0.0), b, a]) for a, b in zip([(1.16, 4.95, 0.34), (0.95, 6.4, 0.3), (0, 7.3, 0.28), (-0.95, 6.4, 0.3)], [(0.95, 6.4, 0.3), (0, 7.3, 0.28), (-0.95, 6.4, 0.3), (-1.16, 4.95, 0.34)])],
                kit.flat('WardDark', [(-w, 5), (w, 5), (w, r.top), (-w, r.top)], 0.02), kit.mask(0, 5.75, 1.5, 0.36, 'MetalSilver')))
    # The ring they judged in: twelve marks, a bar of silver to each, the place of the judged in the middle.
    for q0, q1, m in ((3.55, 3.75, 'MetalSilver'), (1.5, 1.6, 'MetalWorn'), (2.9, 2.98, 'MetalWorn')):
        arc(r, m, 0, 0, q0, q1, 0, TAU, 0.02, 36)
    for k in range(12):
        x, z = r.block(f'pier-{k + 1}')
        a = math.atan2(z, x)
        c, s = math.cos(a), math.sin(a)
        r.flat('MetalSilver', [(q * c - e * s, q * s + e * c) for q, e in ((1.65, -0.03), (2.85, -0.07), (2.85, 0.07), (1.65, 0.03))], 0.022)
    r.draw(r.at(0, 0.024, 0), lambda k: (kit.seal('MetalSilver', 0, 0, 1.2, 0.0, True, 18, 3), kit.ring('GlowSeal', 0, 0, 0.18, 0.4, 0.004, 10, True)))
    for k in range(7):
        a = 0.6 + 0.09 * k
        r.flat('GlowVoid', [((0.4 + 0.5 * k) * math.cos(a), (0.4 + 0.5 * k) * math.sin(a)), ((0.95 + 0.5 * k) * math.cos(a + 0.09), (0.95 + 0.5 * k) * math.sin(a + 0.09)), ((0.95 + 0.5 * k) * math.cos(a + 0.13), (0.95 + 0.5 * k) * math.sin(a + 0.13)), ((0.4 + 0.5 * k) * math.cos(a + 0.14), (0.4 + 0.5 * k) * math.sin(a + 0.14))], 0.032)
    # A wheel of twelve lamps over it, one for each; most are out.
    y = 5.9
    r.draw(r.at(0, y, 0), lambda k: (k.lathe('MetalIron', 0, 0, [(3.3, 0), (3.3, 0.24)], n=24, caps=False), k.lathe('MetalIron', 0, 0, [(3.05, 0), (3.05, 0.24)], n=24, caps=False), kit.ring('MetalEdge', 0, 0, 3.05, 3.3, 0.0, 24, True)))
    for k in range(12):
        a = TAU * k / 12
        c, s = math.cos(a), math.sin(a)
        r.put('lantern_small', 3.18 * c, y - 0.75, 3.18 * s)
        if k % 3 == 0:
            r.chain((3.18 * c, y + 0.2, 3.18 * s), (1.4 * c, r.top, 1.4 * s), 0.1), r.light((3.18 * c, y - 0.5, 3.18 * s), VIOLET)
        else:
            r.draw(r.at(3.18 * c, y, 3.18 * s), lambda p: kit.icicle(0.3, 0, 0, 0.07, 0.5 + 0.2 * (k % 3)))
    r.light((0, 2.6, 0), VIOLET)
    for x, z in ((-7.6, 0), (7.6, 0)):
        r.lantern(x, 6.4, z, VIOLET, 0.8)
    return r


ROOMS = [gatefall, killyard, snowcourt, bellfall, lastsupper, frozenbath, tablets, maskhall, watchwheel, oubliettes, wardstones, chainbridge, bellchapel, procession, sealstair, icefall, floes, colossus, splithall, brokenseal, emptyprison, highward, councilring]
