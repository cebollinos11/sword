"""
The mesh kit the Palace is built with (`art/build_battle_palace.py`): surfaces with a painted texture each, the light baked into their
vertices, and a .glb written straight from numpy. Needs numpy, pillow and Blender's `mathutils` (its ray caster), as
`.claude/skills/make_model_opus56/scripts/setup.sh` installs them.

The whole model is unlit (`KHR_materials_unlit`): what light falls on it, the moon's, the sky's and every lantern's, with their shadows, is in
its vertex colours, so a hundred lanterns cost the game nothing.
"""
import io
import json
import math
import multiprocessing
import os
import struct

import numpy as np

UP = (0.0, 1.0, 0.0)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


class Part:
    """What one node of the model holds: per material, its surfaces."""

    def __init__(self):
        self.pieces = []

    def add(self, mat, pos, tri, uv=None, nrm=None, tint=None, lit='bake', alpha=None):
        """`lit`: 'bake' (the scene's light falls on it), 'glow' (it is a light: its own colour), 'metal' (baked, with a sheen by the way it
        faces), or 'self' (shaded by the way it faces alone: things that move). `tint`: a colour times its texture, linear."""
        pos = np.asarray(pos, float)
        tri = np.asarray(tri, int).reshape(-1, 3)
        n = len(pos)
        if nrm is None:
            f = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
            nrm = np.zeros((n, 3))
            for k in range(3):
                np.add.at(nrm, tri[:, k], f)
        self.pieces.append({
            'mat': mat, 'pos': pos, 'tri': tri, 'nrm': unit(np.broadcast_to(nrm, (n, 3))), 'lit': lit,
            'uv': np.zeros((n, 2)) if uv is None else np.broadcast_to(np.asarray(uv, float), (n, 2)),
            'tint': np.ones((n, 3)) if tint is None else np.broadcast_to(np.asarray(tint, float), (n, 3)),
            'alpha': np.ones(n) if alpha is None else np.broadcast_to(np.asarray(alpha, float), (n,)),
        })

    # ------------------------------------------------ shapes

    def patch(self, mat, p0, du, dv, nu=1, nv=1, uv=None, **kw):
        """A flat rectangle from p0 along du and dv, cut nu by nv; its normal is du x dv. `uv(points)` gives its texture's place."""
        s, t = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
        s, t = s.ravel(), t.ravel()
        p0, du, dv = (np.asarray(v, float) for v in (p0, du, dv))
        pos = p0 + s[:, None] * du + t[:, None] * dv
        self.add(mat, pos, grid(nu, nv), np.c_[s, t] if uv is None else uv(pos), np.broadcast_to(np.cross(du, dv), pos.shape), **kw)

    def floor(self, mat, rect, y, step=1.5, size=3.0, down=False, uv=None, **kw):
        x0, x1, z0, z1 = rect
        nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
        uv = uv or (lambda p: np.c_[p[:, 0], -p[:, 2]] / size)
        if down:
            self.patch(mat, (x0, y, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), nx, nz, uv, **kw)
        else:
            self.patch(mat, (x0, y, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1), nx, nz, uv, **kw)

    def box(self, mat, x0, x1, y0, y1, z0, z1, top=None, size=2.5, tall=5.0, base=None, step=2.5, bottom=False, sides=True, **kw):
        """A box with its texture laid round it: `size` metres across a repeat, `tall` up one, from the height `base` (its own foot)."""
        base = y0 if base is None else base
        ny = max(1, round((y1 - y0) / step))
        nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
        ux = lambda p: np.c_[p[:, 0] / size, (p[:, 1] - base) / tall]
        uz = lambda p: np.c_[p[:, 2] / size, (p[:, 1] - base) / tall]
        h = (0, y1 - y0, 0)
        if sides:
            self.patch(mat, (x0, y0, z1), (x1 - x0, 0, 0), h, nx, ny, ux, **kw)
            self.patch(mat, (x1, y0, z0), (x0 - x1, 0, 0), h, nx, ny, ux, **kw)
            self.patch(mat, (x1, y0, z1), (0, 0, z0 - z1), h, nz, ny, uz, **kw)
            self.patch(mat, (x0, y0, z0), (0, 0, z1 - z0), h, nz, ny, uz, **kw)
        self.floor(top or mat, (x0, x1, z0, z1), y1, step, size, **kw)
        if bottom:
            self.floor(top or mat, (x0, x1, z0, z1), y0, step, size, down=True, **kw)

    def lathe(self, mat, at, profile, sides=16, round_=4.0, rib=None, turn=0.0, hard=False, tilt=None, squash=(1, 1), vs=None, **kw):
        """`profile` [(radius, height)] from the foot up, spun about the vertical at `at`; its texture `round_` times round and once up.
        `rib(angle)`: a radius's multiple. `hard`: flat faces. `tilt`: a 3 x 3 turn. `squash`: x and z, times."""
        prof = np.asarray(profile, float)
        a = np.linspace(0, 2 * math.pi, sides + 1) + turn
        if vs is None:
            d = np.r_[0, np.cumsum(np.hypot(*np.diff(prof, axis=0).T))]
            vs = d / max(d[-1], 1e-9)
        k = np.ones(sides + 1) if rib is None else np.array([rib(t) for t in a])
        pos = np.stack([prof[:, :1] * np.cos(a) * k * squash[0], np.repeat(prof[:, 1:], sides + 1, 1), prof[:, :1] * np.sin(a) * k * squash[1]], -1)
        if tilt is not None:
            pos = pos @ np.asarray(tilt).T
        pos = pos + np.asarray(at, float)
        uv = np.stack(np.broadcast_arrays(np.linspace(0, round_, sides + 1), np.asarray(vs)[:, None]), -1)
        if hard:
            for r in range(len(prof) - 1):
                for s in range(sides):
                    q = pos[[r, r, r + 1, r + 1], [s + 1, s, s, s + 1]]
                    self.add(mat, q, [[0, 1, 2], [0, 2, 3]], uv[[r, r, r + 1, r + 1], [s + 1, s, s, s + 1]], **kw)
            return
        # Smooth: normals from the grid's own slopes, wrapped round.
        ds = np.empty_like(pos)
        ds[:, 1:-1] = pos[:, 2:] - pos[:, :-2]
        ds[:, 0] = ds[:, -1] = pos[:, 1] - pos[:, -2]
        dr = np.gradient(pos, axis=0) if len(prof) > 1 else np.zeros_like(pos)
        n = np.cross(dr, ds)
        flat = np.linalg.norm(n, axis=-1) < 1e-9
        n[flat] = (0, 1, 0)
        tri = grid(sides, len(prof) - 1)
        self.add(mat, pos.reshape(-1, 3), tri, uv.reshape(-1, 2), n.reshape(-1, 3), **kw)

    def ball(self, mat, at, r, sides=8, **kw):
        t = np.linspace(-math.pi / 2, math.pi / 2, max(4, sides // 2 + 1))
        self.lathe(mat, at, np.c_[np.cos(t) * r, np.sin(t) * r], sides, **kw)

    def tube(self, mat, path, radii, sides=8, round_=1.0, along=1.0, cap=False, **kw):
        path = np.asarray(path, float)
        n = len(path)
        r = np.broadcast_to(np.asarray(radii, float), (n,))
        t = unit(np.gradient(path, axis=0))
        ref = np.array([0.0, 1.0, 0.0]) if abs(t[0][1]) < 0.9 else np.array([1.0, 0, 0])
        rings, norms = [], []
        side = unit(np.cross(t[0], ref))
        for k in range(n):
            side = unit(side - t[k] * (side @ t[k]))
            up = np.cross(side, t[k])
            a = np.linspace(0, 2 * math.pi, sides + 1)
            d = np.cos(a)[:, None] * side + np.sin(a)[:, None] * up
            rings.append(path[k] + r[k] * d)
            norms.append(d)
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        uv = np.stack(np.broadcast_arrays(np.linspace(0, round_, sides + 1), (d * along)[:, None]), -1)
        self.add(mat, np.concatenate(rings), grid(sides, n - 1), uv.reshape(-1, 2), np.concatenate(norms), **kw)

    def arch(self, axis, c, lo, hi, y0, spring, apex, top, thick, face, tall=5.0, size=2.5, band='Arch', lobes=0, soffit=None, seg=7):
        """The wall over an arched opening: across [lo, hi] of z (axis 'x', standing at x = c) or of x (axis 'z', at z = c), its opening as
        wide, springing at `spring` and coming to a point at `apex`, up to `top`; `y0` the floor its wall's texture is laid from. A band of
        coloured stones follows the opening. `lobes`: scallops down each side."""
        m, w = (lo + hi) / 2, (hi - lo) / 2
        t = np.linspace(0, 1, seg * (2 if lobes else 1) + 1)
        x = np.cos(t * math.pi / 2) ** 0.9
        y = np.sin(t * math.pi / 2) ** 1.05
        y = 0.86 * y + 0.14 * t ** 3  # drawn up to a point
        if lobes:
            bump = 0.075 * abs(np.sin(t * math.pi * lobes))
            x, y = x * (1 - bump), y * (1 - bump)
        half = np.c_[x * w, spring + (apex - spring) * y]
        curve = np.r_[np.c_[-half[:, 0], half[:, 1]], (half[::-1])[1:]]
        n = len(curve)
        P = (lambda s, h, d: np.c_[np.full(len(s), c + d), h, m + s]) if axis == 'x' else (lambda s, h, d: np.c_[m + s, h, np.full(len(s), c + d)])
        N = np.array((1.0, 0, 0) if axis == 'x' else (0, 0, 1.0))
        S = np.array((0, 0, 1.0) if axis == 'x' else (1.0, 0, 0))
        s, h = curve[:, 0], curve[:, 1]
        over = np.maximum(top, h + 0.01)
        out = curve - np.array([0, spring])
        stretch = 1 + 0.42 / np.maximum(np.linalg.norm(out, axis=1), 0.5)
        ring = out * stretch[:, None] + np.array([0, spring])
        ring[:, 0] = np.clip(ring[:, 0], -w, w)
        ring[:, 1] = np.minimum(ring[:, 1], top)
        length = np.r_[0, np.cumsum(np.hypot(*np.diff(curve, axis=0).T))]
        for sg in (-1, 1):
            d = sg * thick / 2
            pos = np.r_[P(s, h, d), P(s, over, d)]
            self.add(face, pos, grid(n - 1, 1), np.c_[(m + np.r_[s, s]) / size, (np.r_[h, over] - y0) / tall], np.broadcast_to(N * sg, pos.shape))
            if band:
                d += sg * 0.05
                pos = np.r_[P(s, h, d), P(ring[:, 0], ring[:, 1], d)]
                self.add(band, pos, grid(n - 1, 1), np.c_[np.r_[length, length] / 2.4, np.repeat((0.0, 1.0), n)], np.broadcast_to(N * sg, pos.shape))
        # Its underside.
        g = np.gradient(curve, axis=0)
        inward = np.c_[g[:, 1], -g[:, 0]]
        nrm = inward[:, :1] * S + inward[:, 1:] * np.array(UP)
        pos = np.r_[P(s, h, -thick / 2 - 0.05), P(s, h, thick / 2 + 0.05)]
        self.add(soffit or band or face, pos, grid(n - 1, 1), np.c_[np.r_[length, length] / 2.4, np.repeat((0.0, 1.0), n)], np.r_[nrm, nrm])


def grid(nu, nv):
    """The triangles of a sheet of (nu + 1) by (nv + 1) points, row by row."""
    i, j = np.meshgrid(np.arange(nu), np.arange(nv))
    a = (j * (nu + 1) + i).ravel()
    return np.r_[np.c_[a, a + 1, a + nu + 2], np.c_[a, a + nu + 2, a + nu + 1]]


# ---------------------------------------------------------------- light


def lin(h):
    c = np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


class Light:
    """A lamp: where, its colour (linear) times its strength, and how far (m) it reaches."""

    def __init__(self, at, colour, reach):
        self.at, self.colour, self.reach = np.asarray(at, float), np.asarray(colour, float), reach


SKY = np.array([0.135, 0.185, 0.43])  # the night's own light
BOUNCE = np.array([0.075, 0.062, 0.085])  # what comes up off the ground, and into every room
MOON = np.array([0.25, 0.33, 0.62])
MOON_DIR = unit((-0.42, 0.62, 0.66))


def shade_self(nrm):
    """The look of a thing that moves: lit from over it, warm from below."""
    up = nrm[:, 1:2] * 0.5 + 0.5
    m = np.maximum(nrm @ MOON_DIR, 0)[:, None]
    return np.array([0.42, 0.44, 0.62]) * up + np.array([0.62, 0.42, 0.26]) * (1 - up) + 0.45 * np.array([0.8, 0.85, 1.0]) * m


def sheen(nrm):
    """Polished metal at night: dark where it faces the ground's edge, a bright band under the sky, a glint of moon."""
    y = nrm[:, 1]
    band = np.exp(-((y - 0.42) / 0.22) ** 2) * 0.8 + np.exp(-((y + 0.45) / 0.18) ** 2) * 0.35
    glint = np.maximum(nrm @ unit(MOON_DIR + np.array([0, 0.5, 0])), 0) ** 10
    return (0.42 + 0.75 * band + 1.1 * glint)[:, None]


def bake(part, blockers, lights, rays=20, seed=3):
    """The light on every 'bake' and 'metal' surface of `part`, its shadows cast by `blockers` (Parts), into each piece's `colour`."""
    import bpy  # noqa: F401 (it brings `mathutils`)
    from mathutils.bvhtree import BVHTree
    verts, tris, base = [], [], 0
    for b in blockers:
        for p in b.pieces:
            if p['lit'] in ('glow', 'self'):
                continue
            verts.append(p['pos'])
            tris.append(p['tri'] + base)
            base += len(p['pos'])
    tree = BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(tris).tolist(), epsilon=0.0)
    cast = tree.ray_cast
    # Directions over a hemisphere, cosine weighted: turned to face each normal by reflecting the sample to its side.
    k = np.arange(rays) + 0.5
    r, a = np.sqrt(k / rays), math.pi * (1 + 5 ** 0.5) * k
    hemi = np.c_[r * np.cos(a), np.sqrt(1 - k / rays), r * np.sin(a)]
    moons = [unit(MOON_DIR + 0.035 * np.array(o)) for o in ((1, 0, 0.3), (-0.6, 0.3, 0.8), (-0.4, -0.3, -0.9))]
    cells = {}
    for l in lights:
        R = l.reach
        for i in range(int((l.at[0] - R) // 6), int((l.at[0] + R) // 6) + 1):
            for j in range(int((l.at[2] - R) // 6), int((l.at[2] + R) // 6) + 1):
                cells.setdefault((i, j), []).append(l)
    def lit(p):
        if p['lit'] == 'glow':
            return p['tint']
        if p['lit'] == 'self':
            return p['tint'] * shade_self(p['nrm'])
        # Each point pulled a little toward the middle of its faces, so one in a corner is not inside the wall it meets.
        mid, cnt = np.zeros_like(p['pos']), np.zeros((len(p['pos']), 1))
        cen = p['pos'][p['tri']].mean(1)
        for c in range(3):
            np.add.at(mid, p['tri'][:, c], cen)
            np.add.at(cnt, p['tri'][:, c], 1)
        mid = mid / np.maximum(cnt, 1)
        at = p['pos'] + 0.12 * (mid - p['pos']) + 0.06 * p['nrm']
        out = np.zeros_like(p['pos'])
        done = {}
        for v, (o, n) in enumerate(zip(at, p['nrm'])):
            key = (round(o[0], 2), round(o[1], 2), round(o[2], 2), round(n[0], 1), round(n[1], 1), round(n[2], 1))
            if key in done:
                out[v] = done[key]
                continue
            t = unit(np.cross(n, (1, 0, 0) if abs(n[0]) < 0.8 else (0, 0, 1)))
            dirs = hemi @ np.stack([t, n, np.cross(t, n)])
            org = o.tolist()
            sky = 0.0
            near = 0.0
            for d in dirs.tolist():
                hit = cast(org, d, 45.0)[3]
                if hit is None:
                    sky += 0.35 + 0.65 * max(d[1], 0) if d[1] > -0.1 else 0.25
                else:
                    near += min(1.0, hit / 3.0)
                    sky += 0.0
            open_ = sky / rays
            c = SKY * open_ * 1.35 + BOUNCE * (0.35 + 0.65 * (near / rays + open_))
            nl = float(n @ MOON_DIR)
            if nl > 0:
                c = c + MOON * nl * (sum(cast(org, d.tolist(), 90.0)[3] is None for d in moons) / 3)
            for l in cells.get((int(o[0] // 6), int(o[2] // 6)), ()):
                to = l.at - o
                d = float(np.linalg.norm(to))
                if d >= l.reach or d < 1e-6:
                    continue
                to = to / d
                f = float(n @ to) * 0.75 + 0.25
                if f <= 0:
                    continue
                if d > 0.7 and cast(org, to.tolist(), d - 0.6)[3] is not None:
                    continue
                c = c + l.colour * f * (1 - d / l.reach) ** 2
            out[v] = done[key] = c
        if p['lit'] == 'metal':
            out = (0.35 + out) * sheen(p['nrm'])
        # A soft shoulder: a lantern's own wall goes bright, never flat white.
        out = np.where(out > 0.6, 0.6 + 0.4 * (1 - np.exp(-(out - 0.6) / 0.4)), out)
        return p['tint'] * out

    # One worker a core, each a share of the pieces (the tree is shared: they are forks).
    global _share
    jobs = max(1, os.cpu_count() or 1) if len(part.pieces) > 200 else 1
    _share = lambda k: [lit(p) for p in part.pieces[k::jobs]]
    if jobs == 1:
        done = [_share(0)]
    else:
        with multiprocessing.get_context('fork').Pool(jobs) as pool:
            done = pool.map(_run, range(jobs))
    for k, colours in enumerate(done):
        for p, c in zip(part.pieces[k::jobs], colours):
            p['colour'] = c


def _run(k):
    return _share(k)


# ---------------------------------------------------------------- the .glb


def weld(pieces):
    """One material's pieces as one mesh, equal corners joined."""
    pos, nrm, uv, col, tri, base = [], [], [], [], [], 0
    for p in pieces:
        pos.append(p['pos']), nrm.append(p['nrm']), uv.append(p['uv'])
        col.append(np.c_[np.clip(p['colour'], 0, 1), np.clip(p['alpha'], 0, 1)])
        tri.append(p['tri'] + base)
        base += len(p['pos'])
    pos, uv, tri = np.concatenate(pos).astype('<f4'), np.concatenate(uv), np.concatenate(tri)
    uv = np.c_[uv[:, 0], 1 - uv[:, 1]].astype('<f4')
    col = np.round(np.concatenate(col) * 255).astype(np.uint8)
    # Unlit: the normals are baked in, so a corner two faces share is one unless its colour or texture differs.
    key = np.c_[np.round(pos * 1000), np.round(uv * 2048), col].astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    tri = back.reshape(-1)[tri]
    keep = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    return pos[first], uv[first], col[first], tri[keep]


def write_glb(path, name, nodes, textures, extras):
    """`nodes`: [(name, Part, extras)] under one root node, `name`, which carries `extras`. `textures`: material name -> image (or a colour).
    A material whose name ends in 'Water', 'Smoke' or 'Genie' is drawn blended."""
    from PIL import Image
    blob, views, accs = bytearray(), [], []

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), **({'target': target} if target else {})})
        blob.extend(data)
        return len(views) - 1

    def acc(a, ctype, kind, target, **kw):
        accs.append({'bufferView': view(a.tobytes(), target), 'componentType': ctype, 'count': len(a), 'type': kind, **kw})
        return len(accs) - 1

    images, texs, mats, index, meshes, out = [], [], [], {}, [], []

    def material(m):
        if m in index:
            return index[m]
        look = {'name': f'Palace_{m}', 'pbrMetallicRoughness': {'metallicFactor': 0}, 'extensions': {'KHR_materials_unlit': {}}, 'doubleSided': m != 'Genie'}
        if m in textures:
            f = io.BytesIO()
            Image.fromarray(textures[m]()).quantize(64, dither=0).save(f, 'PNG', optimize=True)
            images.append({'bufferView': view(f.getvalue()), 'mimeType': 'image/png', 'name': m})
            texs.append({'source': len(images) - 1, 'sampler': 0})
            look['pbrMetallicRoughness']['baseColorTexture'] = {'index': len(texs) - 1}
        if m.endswith(('Water', 'Smoke', 'Genie')):
            look['alphaMode'] = 'BLEND'
        mats.append(look)
        index[m] = len(mats) - 1
        return index[m]

    total = 0
    for node, part, more in nodes:
        prims = []
        for m in sorted({p['mat'] for p in part.pieces}):
            pos, uv, col, tri = weld([p for p in part.pieces if p['mat'] == m])
            total += len(tri)
            small = len(pos) < 65535
            at = {'POSITION': acc(pos, 5126, 'VEC3', 34962, min=pos.min(0).tolist(), max=pos.max(0).tolist()), 'COLOR_0': acc(col, 5121, 'VEC4', 34962, normalized=True)}
            if m in textures:
                at['TEXCOORD_0'] = acc(uv, 5126, 'VEC2', 34962)
            prims.append({'attributes': at, 'indices': acc(tri.reshape(-1).astype('<u2' if small else '<u4'), 5123 if small else 5125, 'SCALAR', 34963), 'material': material(m)})
        meshes.append({'name': node, 'primitives': prims})
        out.append({'name': node, 'mesh': len(meshes) - 1, **more})
    doc = {
        'asset': {'version': '2.0', 'generator': 'art/palace_kit.py'}, 'extensionsUsed': ['KHR_materials_unlit'], 'scene': 0, 'scenes': [{'nodes': [len(out)]}],
        'nodes': out + [{'name': name, 'children': list(range(len(out))), 'extras': extras}], 'meshes': meshes, 'materials': mats, 'images': images, 'textures': texs,
        'samplers': [{'magFilter': 9728, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': 0}],
    }
    while len(blob) % 4:
        blob.append(0)
    doc['buffers'][0]['byteLength'] = len(blob)
    head = json.dumps(doc, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(blob)) + struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    return total
