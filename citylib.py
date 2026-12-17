import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import trimesh
from trimesh.visual.material import PBRMaterial

rng = np.random.default_rng(11)


# ----------------------------------------------------------------- textures
def _noise(size, base, amp, blur=0.0, blotch=0.0, channels=3):
    a = rng.normal(0, amp, (size, size, 1)) * np.ones((1, 1, channels))
    if blotch:
        lo = rng.normal(0, blotch, (size // 32, size // 32))
        lo = np.array(Image.fromarray(lo.astype(np.float32), mode='F').resize((size, size), Image.BICUBIC))
        a = a + lo[:, :, None]
    img = np.clip(np.asarray(base, float)[None, None, :] + a, 0, 255).astype(np.uint8)
    im = Image.fromarray(img)
    if blur:
        im = im.filter(ImageFilter.GaussianBlur(blur))
    return im


def tex_asphalt(size=512):
    im = _noise(size, (64, 64, 66), 10, 0.5, 5)
    d = ImageDraw.Draw(im)
    for _ in range(14):
        x, y = rng.integers(0, size, 2)
        pts = [(x, y)]
        for _ in range(6):
            x = (x + rng.integers(-30, 30)) % size; y = (y + rng.integers(-30, 30)) % size
            pts.append((x, y))
        # avoid wrap-around streaks
        pts = [p for i, p in enumerate(pts) if i == 0 or abs(p[0] - pts[i - 1][0]) < 60 and abs(p[1] - pts[i - 1][1]) < 60]
        if len(pts) > 1:
            d.line(pts, fill=(38, 38, 40), width=1)
    return im


def tex_sidewalk(size=256, tint=(1, 1, 1)):
    im = Image.new('RGB', (size, size), (150, 150, 148))
    d = ImageDraw.Draw(im)
    n = 4
    s = size // n
    for i in range(n):
        for j in range(n):
            v = int(rng.integers(-14, 14))
            c = tuple(int(np.clip(b + v, 0, 255) * t) for b, t in zip((158, 157, 152), tint))
            d.rectangle([i * s, j * s, (i + 1) * s - 1, (j + 1) * s - 1], fill=c)
    for k in range(n + 1):
        d.line([(k * s, 0), (k * s, size)], fill=(95, 95, 92), width=2)
        d.line([(0, k * s), (size, k * s)], fill=(95, 95, 92), width=2)
    arr = np.asarray(im).astype(float) + rng.normal(0, 4, (size, size, 1))
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def tex_grass(size=512):
    im = _noise(size, (74, 118, 52), 9, 0.6, 7)
    return im


def tex_roof_tile(size=256):
    im = Image.new('RGB', (size, size), (160, 78, 52))
    d = ImageDraw.Draw(im)
    for r in range(0, size, 16):
        d.line([(0, r), (size, r)], fill=(110, 52, 36), width=2)
        off = 0 if (r // 16) % 2 == 0 else 16
        for c in range(off, size, 32):
            d.line([(c, r), (c, r + 16)], fill=(120, 58, 40), width=1)
    arr = np.asarray(im).astype(float) + rng.normal(0, 7, (size, size, 1))
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def _px(W, H, tw, th):
    return (lambda x: x / tw * W), (lambda y: (th - y) / th * H)


def _glass(d, X, Y, x0, y0, x1, y1, S):
    """vertical gradient glass with a diagonal reflection streak"""
    top, bot = np.array((150, 182, 205)), np.array((62, 88, 108))
    h = int(Y(y0) - Y(y1))
    for k in range(h):
        t = k / max(h - 1, 1)
        c = tuple(int(v) for v in top * (1 - t) + bot * t)
        yy = int(Y(y1)) + k
        d.line([(int(X(x0)), yy), (int(X(x1)), yy)], fill=c)
    w = int(X(x1) - X(x0))
    d.polygon([(X(x0) + w * 0.15, Y(y1)), (X(x0) + w * 0.40, Y(y1)), (X(x0) + w * 0.10, Y(y0)), (X(x0) - w * 0.15 + 2, Y(y0))],
              fill=(185, 210, 225))


def tex_facade():
    """6.0 m x 3.2 m tile, left bay: window, right bay: balcony door. Drawn 2x and downsampled."""
    W, H = 2048, 1024
    X, Y = _px(W, H, 6.0, 3.2)
    im = _noise(1024, (238, 236, 230), 4, 0.6, 3).resize((W, H))
    d = ImageDraw.Draw(im)
    d.rectangle([0, Y(0.18), W, H], fill=(205, 203, 198))             # slab edge
    d.rectangle([0, 0, W, Y(3.12)], fill=(222, 220, 214))
    # window
    d.rectangle([X(0.62), Y(2.48), X(2.38), Y(0.88)], fill=(70, 74, 82))
    _glass(d, X, Y, 0.70, 0.96, 2.30, 2.40, 0)
    d.rectangle([X(1.47), Y(2.40), X(1.53), Y(0.96)], fill=(70, 74, 82))
    d.rectangle([X(0.55), Y(0.96), X(2.45), Y(0.86)], fill=(222, 222, 220))   # sill
    d.rectangle([X(0.55), Y(2.60), X(2.45), Y(2.48)], fill=(205, 203, 198))   # lintel shadow
    # balcony door
    d.rectangle([X(3.70), Y(2.55), X(5.30), Y(0.20)], fill=(236, 236, 234))
    _glass(d, X, Y, 3.78, 0.28, 5.22, 2.47, 0)
    d.rectangle([X(4.47), Y(2.47), X(4.53), Y(0.28)], fill=(236, 236, 234))
    d.rectangle([X(3.78), Y(1.75), X(5.22), Y(1.71)], fill=(236, 236, 234))
    # soft curtain
    d.rectangle([X(3.82), Y(2.44), X(4.40), Y(1.78)], fill=(205, 210, 205))
    im = im.resize((1024, 512), Image.LANCZOS)
    return im


def tex_shop(sign=(190, 40, 40), seed=0):
    r = np.random.default_rng(seed)
    W, H = 2048, 1024
    X, Y = _px(W, H, 6.0, 3.2)
    im = _noise(1024, (226, 222, 214), 4, 0.6, 3).resize((W, H))
    d = ImageDraw.Draw(im)
    d.rectangle([X(0.2), Y(3.05), X(5.8), Y(2.55)], fill=sign)
    x = 0.45
    while x < 5.3:                                  # fake lettering
        w = float(r.uniform(0.18, 0.5))
        d.rectangle([X(x), Y(2.92), X(min(x + w, 5.55)), Y(2.68)], fill=(245, 245, 240))
        x += w + float(r.uniform(0.08, 0.22))
    d.rectangle([X(0.25), Y(2.35), X(3.55), Y(0.15)], fill=(50, 52, 56))
    top, bot = np.array((236, 214, 160)), np.array((150, 128, 96))
    for k in range(int(Y(0.25) - Y(2.27))):
        t = k / (Y(0.25) - Y(2.27))
        c = tuple(int(v) for v in top * (1 - t) + bot * t)
        d.line([(X(0.33), Y(2.27) + k), (X(3.47), Y(2.27) + k)], fill=c)
    for sh in (0.8, 1.4, 1.9):
        d.rectangle([X(0.33), Y(sh), X(3.47), Y(sh - 0.04)], fill=(110, 96, 78))
    d.rectangle([X(3.85), Y(2.35), X(5.0), Y(0.0)], fill=(60, 62, 66))
    d.rectangle([X(3.93), Y(2.27), X(4.92), Y(0.06)], fill=(160, 180, 190))
    d.rectangle([X(4.40), Y(2.27), X(4.46), Y(0.06)], fill=(60, 62, 66))
    d.rectangle([X(5.2), Y(2.0), X(5.75), Y(0.9)], fill=(60, 62, 66))
    d.rectangle([X(5.26), Y(1.94), X(5.69), Y(0.96)], fill=(150, 175, 190))
    d.rectangle([0, Y(0.08), W, H], fill=(150, 148, 144))
    return im.resize((1024, 512), Image.LANCZOS)


def tex_flag(w=360, h=240):
    im = Image.new('RGB', (w, h), (200, 16, 46))
    d = ImageDraw.Draw(im)
    cx, cy, R = w * 0.38, h / 2, h * 0.25
    d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(255, 255, 255))
    r2 = R * 0.80
    d.ellipse([cx - r2 + R * 0.25, cy - r2, cx + r2 + R * 0.25, cy + r2], fill=(200, 16, 46))
    sx, sy, sr = w * 0.56, h / 2, R * 0.42
    pts = []
    for k in range(10):
        a = -np.pi / 2 + k * np.pi / 5
        rr = sr if k % 2 == 0 else sr * 0.4
        pts.append((sx + rr * np.cos(a), sy + rr * np.sin(a)))
    d.polygon(pts, fill=(255, 255, 255))
    return im


# ----------------------------------------------------------------- materials
def mat(name, rgb, metal=0.0, rough=0.8, tex=None, alpha=1.0, emissive=(0, 0, 0)):
    col = np.append(np.clip(np.asarray(rgb, float), 0, 1) ** 2.2 if tex is None else np.asarray(rgb, float) ** 2.2, alpha)
    col = np.round(col * 255).astype(np.uint8)
    kw = dict(name=name, baseColorFactor=col, metallicFactor=float(metal), roughnessFactor=float(rough),
              emissiveFactor=[float(e) for e in emissive], doubleSided=False)
    if tex is not None:
        kw['baseColorTexture'] = tex
    return PBRMaterial(**kw)


# ----------------------------------------------------------------- geometry accumulator
class Geo:
    def __init__(self):
        self.d = {}

    def _a(self, m):
        if m not in self.d:
            self.d[m] = dict(V=[], N=[], U=[], F=[], n=0)
        return self.d[m]

    def quad(self, m, P, UV, n=None):
        P = np.asarray(P, float)
        UV = np.asarray(UV, float)
        nn = np.cross(P[1] - P[0], P[3] - P[0])
        l = np.linalg.norm(nn)
        if l < 1e-9:
            return
        nn = nn / l
        if n is not None and np.dot(nn, n) < 0:
            P = P[::-1]; UV = UV[::-1]; nn = -nn
        a = self._a(m)
        k = a['n']
        a['V'].append(P); a['N'].append(np.tile(nn, (4, 1))); a['U'].append(UV)
        a['F'].append(np.array([[k, k + 1, k + 2], [k, k + 2, k + 3]]))
        a['n'] += 4

    def tri(self, m, P, UV, n):
        P = np.asarray(P, float); UV = np.asarray(UV, float)
        nn = np.cross(P[1] - P[0], P[2] - P[0]); l = np.linalg.norm(nn)
        if l < 1e-9:
            return
        nn /= l
        if np.dot(nn, n) < 0:
            P = P[::-1]; UV = UV[::-1]; nn = -nn
        a = self._a(m); k = a['n']
        a['V'].append(P); a['N'].append(np.tile(nn, (3, 1))); a['U'].append(UV)
        a['F'].append(np.array([[k, k + 1, k + 2]])); a['n'] += 3

    # world-mapped quads -------------------------------------------------
    def top(self, m, x0, x1, z0, z1, y, s=2.0, up=True):
        self.quad(m, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)],
                  [(x0 / s, z0 / s), (x1 / s, z0 / s), (x1 / s, z1 / s), (x0 / s, z1 / s)], (0, 1 if up else -1, 0))

    def box(self, m_side, m_top, x0, x1, y0, y1, z0, z1, s=2.0):
        m_top = m_top or m_side
        self.top(m_top, x0, x1, z0, z1, y1, s)
        for (a, b, n) in (((x1, z0), (x1, z1), (1, 0, 0)), ((x0, z1), (x0, z0), (-1, 0, 0))):
            self.quad(m_side, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])],
                      [(a[1] / s, y0 / s), (b[1] / s, y0 / s), (b[1] / s, y1 / s), (a[1] / s, y1 / s)], n)
        for (a, b, n) in (((x0, z0), (x1, z0), (0, 0, -1)), ((x1, z1), (x0, z1), (0, 0, 1))):
            self.quad(m_side, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])],
                      [(a[0] / s, y0 / s), (b[0] / s, y0 / s), (b[0] / s, y1 / s), (a[0] / s, y1 / s)], n)

    def wall(self, m, a, b, y0, y1, n, u0=0.0, tw=6.0, th=3.2, v0=0.0):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        self.quad(m, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])],
                  [(u0, (y0 - v0) / th), (u0 + L / tw, (y0 - v0) / th), (u0 + L / tw, (y1 - v0) / th), (u0, (y1 - v0) / th)], n)

    def lathe(self, m, cx, cy, cz, prof, seg=8, s=2.0, sy=1.0):
        prof = [(float(r), float(y)) for r, y in prof]
        P = len(prof)
        # segment normals (r, y)
        sn = []
        for i in range(P - 1):
            dr, dy = prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]
            l = np.hypot(dr, dy)
            sn.append(None if l < 1e-9 else (dy / l, -dr / l))
        vn = []
        for i in range(P):
            c = [sn[j] for j in (i - 1, i) if 0 <= j < P - 1 and sn[j] is not None]
            if not c:
                vn.append((1.0, 0.0)); continue
            v = np.mean(c, axis=0); l = np.linalg.norm(v)
            vn.append(tuple(v / l) if l > 1e-9 else c[0])
        phi = np.linspace(0, 2 * np.pi, seg, endpoint=False)
        V = []; Nn = []; U = []
        for i, (r, y) in enumerate(prof):
            for p in phi:
                V.append((cx + r * np.cos(p), cy + y * sy, cz + r * np.sin(p)))
                Nn.append((vn[i][0] * np.cos(p), vn[i][1], vn[i][0] * np.sin(p)))
                U.append(((cx + r * np.cos(p)) / s, (cz + r * np.sin(p)) / s if abs(vn[i][1]) > 0.7 else y / s))
        F = []
        for i in range(P - 1):
            if sn[i] is None:
                continue
            for j in range(seg):
                a_ = i * seg + j; b_ = i * seg + (j + 1) % seg
                c_ = (i + 1) * seg + (j + 1) % seg; d_ = (i + 1) * seg + j
                F += [[a_, b_, c_], [a_, c_, d_]]
        V = np.array(V); Nn = np.array(Nn); F = np.array(F)
        # orient triangles to match normals
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        vn_f = Nn[F].mean(1)
        flip = (fn * vn_f).sum(1) < 0
        F[flip] = F[flip][:, ::-1]
        ok = np.linalg.norm(fn, axis=1) > 1e-12
        F = F[ok]
        a = self._a(m); k = a['n']
        a['V'].append(V); a['N'].append(Nn); a['U'].append(np.array(U)); a['F'].append(F + k); a['n'] += len(V)

    def cyl(self, m, cx, cy, cz, r, h, seg=8, s=2.0):
        self.lathe(m, cx, cy, cz, [(r, 0), (r, h), (r, h), (0, h)], seg, s)

    def build(self, mats):
        out = []
        for m, a in self.d.items():
            V = np.vstack(a['V']); N = np.vstack(a['N']); U = np.vstack(a['U']); F = np.vstack(a['F'])
            me = trimesh.Trimesh(V, F, process=False)
            me.vertex_normals = N
            me.visual = trimesh.visual.TextureVisuals(uv=U, material=mats[m])
            out.append((m, me))
        return out
