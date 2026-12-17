import json, sys, os
import numpy as np
import trimesh
from hippolib import *

R_ = np.random.default_rng(1907)
R0 = 143.0                # track centre-line radius
HL = 225.0                # half length of straights
LS, LA = 2 * HL, np.pi * R0
LT = 2 * LS + 2 * LA      # circuit length (dirt centre line)
XF = 30.0                 # finish line x (home straight)
SF = HL + XF              # arc-length of finish line
D_OUT, D_IN, D_TIN, D_TOUT = 13.5, -13.5, -40.5, -14.5

# ---------------------------------------------------------------- track maths
def cl(s):
    s = s % LT
    if s < LS:
        return (-HL + s, R0, 1.0, 0.0, 0.0, 1.0)
    s -= LS
    if s < LA:
        t = s / R0
        return (HL + R0 * np.sin(t), R0 * np.cos(t), np.cos(t), -np.sin(t), np.sin(t), np.cos(t))
    s -= LA
    if s < LS:
        return (HL - s, -R0, -1.0, 0.0, 0.0, -1.0)
    s -= LS
    t = s / R0
    return (-HL - R0 * np.sin(t), -R0 * np.cos(t), -np.cos(t), np.sin(t), -np.sin(t), -np.cos(t))


def at(s, d=0.0):
    x, z, tx, tz, nx, nz = cl(s)
    return np.array([x + d * nx, z + d * nz])


def loop(d, ds=4.0):
    n = int(LT // ds)
    return np.array([at(i * LT / n, d) for i in range(n)])


# ---------------------------------------------------------------- materials
MATS = {
    'ground': mat('ground_grass', (1, 1, 1), 0, 0.95, tex_grass()),
    'infield': mat('infield_grass', (0.92, 1.0, 0.92), 0, 0.95, tex_grass()),
    'dirt': mat('track_dirt', (1, 1, 1), 0, 0.97, tex_dirt()),
    'turf': mat('track_turf', (1, 1, 1), 0, 0.95, tex_turf()),
    'sand': mat('paddock_sand', (0.95, 0.9, 0.85), 0, 0.97, tex_dirt()),
    'paving': mat('paving', (1.0, 0.96, 0.9), 0, 0.85, tex_sidewalk()),
    'asphalt': mat('asphalt', (1, 1, 1), 0, 0.92, tex_asphalt()),
    'marking': mat('marking_white', (0.92, 0.92, 0.9), 0, 0.7),
    'black': mat('marking_black', (0.03, 0.03, 0.03), 0, 0.7),
    'rail': mat('rail_white', (0.93, 0.93, 0.92), 0, 0.5),
    'rail_red': mat('rail_red', (0.75, 0.1, 0.12), 0, 0.5),
    'concrete': mat('concrete', (0.66, 0.66, 0.64), 0, 0.9),
    'concrete_dark': mat('concrete_dark', (0.35, 0.35, 0.36), 0, 0.9),
    'crowd': mat('grandstand_crowd', (1, 1, 1), 0, 0.9, tex_crowd()),
    'glass': mat('glass_curtain', (1, 1, 1), 0.3, 0.2, tex_glass_curtain()),
    'roof_white': mat('canopy_roof', (0.93, 0.93, 0.95), 0.2, 0.5),
    'steel': mat('steel_grey', (0.35, 0.37, 0.4), 0.8, 0.4),
    'fascia': mat('sign_fascia', (1, 1, 1), 0, 0.5, tex_text('HİPODROM', 2048, 256, (18, 60, 130), (255, 255, 255), 170, border=(255, 215, 80))),
    'entrance_sign': mat('sign_entrance', (1, 1, 1), 0, 0.5, tex_text('HİPODROM', 2048, 340, (120, 20, 30), (255, 235, 170), 190, 'HOŞ GELDİNİZ', 70, border=(255, 215, 80))),
    'gate_sign': mat('sign_pist_girisi', (1, 1, 1), 0, 0.5, tex_text('PİST GİRİŞİ', 1024, 160, (20, 90, 60), (255, 255, 255), 100, border=(255, 255, 255))),
    'banner': mat('banners', (1, 1, 1), 0, 0.6, tex_banners()),
    'numbers': mat('distance_signs', (1, 1, 1), 0, 0.6, tex_numbers()),
    'scoreboard': mat('scoreboard_screen', (1, 1, 1), 0, 0.3, tex_scoreboard(), emissive=(0, 0, 0)),
    'stable_wall': mat('stable_wall', (1, 1, 1), 0, 0.85, tex_stable()),
    'plaster': mat('plaster_cream', (0.9, 0.86, 0.76), 0, 0.85),
    'roof_tile': mat('roof_tile', (1, 1, 1), 0, 0.85, tex_roof_tile()),
    'roof_dark': mat('roof_dark', (0.25, 0.26, 0.28), 0.2, 0.7),
    'stone': mat('stone_cladding', (0.82, 0.76, 0.64), 0, 0.85),
    'wood': mat('wood', (0.42, 0.28, 0.15), 0, 0.8),
    'gate_steel': mat('startgate_steel', (0.10, 0.34, 0.20), 0.6, 0.45),
    'gate_pad': mat('startgate_padding', (0.04, 0.04, 0.05), 0, 0.8),
    'trunk': mat('tree_trunk', (0.30, 0.20, 0.12), 0, 0.9),
    'leaf1': mat('tree_leaves_a', (0.15, 0.38, 0.12), 0, 0.9),
    'leaf2': mat('tree_leaves_b', (0.26, 0.46, 0.15), 0, 0.9),
    'cypress': mat('cypress', (0.07, 0.24, 0.10), 0, 0.9),
    'hedge': mat('hedge', (0.12, 0.33, 0.14), 0, 0.95),
    'water': mat('lake_water', (0.10, 0.34, 0.48), 0.0, 0.05),
    'shore': mat('lake_shore', (0.45, 0.42, 0.33), 0, 0.95),
    'flag': mat('flag_turkey', (1, 1, 1), 0, 0.8, tex_flag()),
    'pole': mat('pole_metal', (0.3, 0.32, 0.35), 0.7, 0.45),
    'lamp': mat('floodlight_lamp', (0.95, 0.92, 0.8), 0, 0.3),
    'flower_r': mat('flowers_red', (0.8, 0.1, 0.12), 0, 0.9),
    'flower_y': mat('flowers_yellow', (0.95, 0.75, 0.1), 0, 0.9),
    'gold': mat('podium_gold', (0.85, 0.65, 0.15), 0.8, 0.35),
    'silver': mat('podium_silver', (0.75, 0.76, 0.78), 0.8, 0.35),
    'bronze': mat('podium_bronze', (0.65, 0.42, 0.2), 0.8, 0.4),
    'win_post': mat('winning_post', (0.85, 0.12, 0.14), 0, 0.5),
    'judge': mat('judge_cabin', (0.9, 0.9, 0.88), 0.1, 0.5),
    'hill': mat('hills', (0.36, 0.45, 0.28), 0, 0.95),
}


class G(Geo):
    def merge(self, other, yaw=0.0, t=(0, 0, 0)):
        c, s = np.cos(yaw), np.sin(yaw)
        Rm = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        for m, a in other.d.items():
            V = np.vstack(a['V']) @ Rm.T + np.asarray(t, float)
            N = np.vstack(a['N']) @ Rm.T
            ga = self._a(m); k = ga['n']
            ga['V'].append(V); ga['N'].append(N); ga['U'].append(np.vstack(a['U']))
            ga['F'].append(np.vstack(a['F']) + k); ga['n'] += len(V)

    def ribbon(self, m, d0, d1, y, us, vs, ds=3.0, skip=None):
        n = int(LT // ds)
        for i in range(n):
            s0, s1 = i * LT / n, (i + 1) * LT / n
            if skip and skip(s0):
                continue
            P = [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)]
            self.quad(m, [(p[0], y, p[1]) for p in P], [(s0 / us, d0 / vs), (s1 / us, d0 / vs), (s1 / us, d1 / vs), (s0 / us, d1 / vs)], (0, 1, 0))

    def seg(self, m, p0, p1, y0, y1, w):
        d = np.asarray(p1, float) - np.asarray(p0, float); L = np.hypot(*d)
        if L < 1e-6:
            return
        d /= L; n = np.array([-d[1], d[0]]) * w / 2
        a0, a1 = np.asarray(p0) + n, np.asarray(p1) + n
        b0, b1 = np.asarray(p0) - n, np.asarray(p1) - n
        q = lambda p, y: (p[0], y, p[1])
        uv = [(0, 0), (L / 2, 0), (L / 2, 1), (0, 1)]
        self.quad(m, [q(a0, y1), q(a1, y1), q(b1, y1), q(b0, y1)], uv, (0, 1, 0))
        self.quad(m, [q(a0, y0), q(a1, y0), q(a1, y1), q(a0, y1)], uv, (n[0], 0, n[1]))
        self.quad(m, [q(b0, y0), q(b1, y0), q(b1, y1), q(b0, y1)], uv, (-n[0], 0, -n[1]))

    def beam(self, m, p0, p1, w):
        p0 = np.asarray(p0, float); p1 = np.asarray(p1, float)
        d = p1 - p0; L = np.linalg.norm(d)
        if L < 1e-6:
            return
        d /= L
        ref = np.array([0, 1, 0]) if abs(d[1]) < 0.9 else np.array([1, 0, 0])
        a = np.cross(d, ref); a /= np.linalg.norm(a); b = np.cross(d, a)
        a *= w / 2; b *= w / 2
        c = [(-a - b), (a - b), (a + b), (-a + b)]
        for i in range(4):
            j = (i + 1) % 4
            nn = (c[i] + c[j]) / 2
            self.quad(m, [p0 + c[i], p0 + c[j], p1 + c[j], p1 + c[i]], [(0, 0), (1, 0), (1, L), (0, L)], nn)

    def ellipse(self, m, cx, cz, rx, rz, y, seg=48, s=8.0):
        for k in range(seg):
            a0, a1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg
            P = [(cx, y, cz), (cx + rx * np.cos(a0), y, cz + rz * np.sin(a0)), (cx + rx * np.cos(a1), y, cz + rz * np.sin(a1))]
            self.tri(m, P, [(p[0] / s, p[2] / s) for p in P], (0, 1, 0))

    def ring(self, m, cx, cz, rx0, rz0, rx1, rz1, y, seg=64, s=8.0):
        """flat band between two ellipses"""
        for k in range(seg):
            a0, a1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg
            P = [(cx + rx0 * np.cos(a0), y, cz + rz0 * np.sin(a0)), (cx + rx0 * np.cos(a1), y, cz + rz0 * np.sin(a1)),
                 (cx + rx1 * np.cos(a1), y, cz + rz1 * np.sin(a1)), (cx + rx1 * np.cos(a0), y, cz + rz1 * np.sin(a0))]
            self.quad(m, P, [(p[0] / s, p[2] / s) for p in P], (0, 1, 0))

    def block(self, side, x0, x1, y0, y1, z0, z1, top, top_uv, s=2.0):
        """box whose top has custom uv (for seats)"""
        self.quad(top, [(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], top_uv, (0, 1, 0))
        for (a, b, n) in (((x1, z0), (x1, z1), (1, 0, 0)), ((x0, z1), (x0, z0), (-1, 0, 0))):
            self.quad(side, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])],
                      [(a[1] / s, y0 / s), (b[1] / s, y0 / s), (b[1] / s, y1 / s), (a[1] / s, y1 / s)], n)
        for (a, b, n) in (((x0, z0), (x1, z0), (0, 0, -1)), ((x1, z1), (x0, z1), (0, 0, 1))):
            self.quad(side, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])],
                      [(a[0] / s, y0 / s), (b[0] / s, y0 / s), (b[0] / s, y1 / s), (a[0] / s, y1 / s)], n)


def rail_poly(g, pts, closed, skip=None, m='rail', yt=1.15, ym=0.65, w=0.07, post_every=1):
    n = len(pts)
    for i in range(n if closed else n - 1):
        p0, p1 = pts[i], pts[(i + 1) % n]
        if skip and skip((p0 + p1) / 2):
            continue
        for y in (yt, ym):
            g.seg(m, p0, p1, y - w / 2, y + w / 2, w)
        if i % post_every == 0:
            g.box(m, m, p0[0] - 0.06, p0[0] + 0.06, 0, yt + 0.1, p0[1] - 0.06, p0[1] + 0.06)


def tree(g, x, z, kind=None, sc=None):
    sc = sc or float(R_.uniform(0.8, 1.3))
    kind = kind or R_.choice(['plane', 'plane', 'cypress', 'pine'])
    if kind == 'cypress':
        g.lathe('cypress', x, 0, z, [(0.9 * sc, 0), (1.1 * sc, 2.0 * sc), (0.7 * sc, 7.0 * sc), (0.0, 11.0 * sc)], 8)
    elif kind == 'pine':
        g.lathe('trunk', x, 0, z, [(0.25 * sc, 0), (0.15 * sc, 5.0 * sc)], 6)
        g.lathe('leaf1', x, 0, z, [(0.2 * sc, 4.0 * sc), (3.0 * sc, 5.5 * sc), (2.3 * sc, 7.0 * sc), (0.2 * sc, 10.5 * sc)], 8)
    else:
        g.lathe('trunk', x, 0, z, [(0.28 * sc, 0), (0.18 * sc, 3.2 * sc)], 6)
        g.lathe('leaf2' if R_.random() < 0.5 else 'leaf1', x, 0, z,
                [(0.1 * sc, 2.6 * sc), (2.6 * sc, 4.2 * sc), (3.1 * sc, 6.0 * sc), (2.0 * sc, 7.8 * sc), (0, 8.6 * sc)], 9)


def flagpole(g, x, z, h=14.0, w=4.5):
    g.cyl('pole', x, 0, z, 0.09, h, 6)
    g.quad('flag', [(x + 0.09, h - 0.3, z), (x + w, h - 0.3, z), (x + w, h - 0.3 - w * 2 / 3, z), (x + 0.09, h - 0.3 - w * 2 / 3, z)],
           [(0, 1), (1, 1), (1, 0), (0, 0)], (0, 0, 1))
    g.quad('flag', [(x + 0.09, h - 0.3, z - 0.01), (x + 0.09, h - 0.3 - w * 2 / 3, z - 0.01), (x + w, h - 0.3 - w * 2 / 3, z - 0.01), (x + w, h - 0.3, z - 0.01)],
           [(0, 1), (0, 0), (1, 0), (1, 1)], (0, 0, -1))
