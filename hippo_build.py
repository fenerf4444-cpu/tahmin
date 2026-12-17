from hippo import *

ZR = R0 + 14.0            # outer rail z on the home straight
ZF = R0 + 32.0            # front of the stand apron
G_ = {}                   # groups
INFO = dict(colliders=[], lamps=[], gates=[], towers=[])


def grp(name):
    return G_.setdefault(name, G())


# ================================================================= terrain
def terrain():
    g = grp('terrain')
    g.top('ground', -1400, 1400, -1400, 1400, -0.02, 14.0)
    na, nr = 96, 6
    ang = np.linspace(0, 2 * np.pi, na, endpoint=False)
    rr = np.linspace(600, 1150, nr + 1)
    nz = R_.uniform(0.45, 1.0, na)
    nz = np.convolve(np.r_[nz[-3:], nz, nz[:3]], np.ones(5) / 5, 'same')[3:-3]
    prof = lambda r: np.sin(np.clip((r - 600) / 550, 0, 1) * np.pi) ** 1.3
    grid = [[(r * np.cos(a), prof(r) * 100 * nz[ai] - 0.05, r * np.sin(a)) for ai, a in enumerate(ang)] for r in rr]
    for ri in range(nr):
        for ai in range(na):
            p = [grid[ri][ai], grid[ri][(ai + 1) % na], grid[ri + 1][(ai + 1) % na], grid[ri + 1][ai]]
            g.quad('hill', p, [(q[0] / 60, q[2] / 60) for q in p], (0, 1, 0))


# ================================================================= track surface
def track():
    g = grp('track')
    g.ribbon('dirt', D_IN - 0.5, D_OUT + 0.5, 0.01, 8.0, 8.0, ds=3.0)
    g.ribbon('turf', D_TIN - 0.5, D_TOUT + 0.0, 0.01, 8.0, 8.0, ds=3.0)
    # finish line (checker band across dirt + turf)
    y = 0.03
    d = D_TIN - 0.5
    k = 0
    while d < D_OUT + 0.5:
        for c, (xa, xb) in enumerate(((XF - 0.5, XF), (XF, XF + 0.5))):
            m = 'marking' if (k + c) % 2 == 0 else 'black'
            z0 = R0 + d; z1 = R0 + min(d + 1.0, D_OUT + 0.5)
            g.top(m, xa, xb, z0, z1, y, 2.0)
        d += 1.0; k += 1
    # distance poles along the infield rail
    for kk in range(1, 9):
        s = SF - 200 * kk
        px = at(s, D_TIN - 1.8)
        x, z, tx, tz, nx, nz = cl(s)
        g.cyl('pole', px[0], 0, px[1], 0.05, 2.6, 6)
        a = np.array([px[0], px[1]]) - np.array([tx, tz]) * 0.9
        b = np.array([px[0], px[1]]) + np.array([tx, tz]) * 0.9
        u0, u1 = ((kk - 1) % 4) / 4, ((kk - 1) % 4 + 1) / 4
        v0, v1 = (0.5, 1.0) if (kk - 1) < 4 else (0.0, 0.5)
        g.quad('numbers', [(a[0], 1.6, a[1]), (b[0], 1.6, b[1]), (b[0], 2.5, b[1]), (a[0], 2.5, a[1])],
               [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], (nx, 0, nz))
        g.quad('numbers', [(b[0], 1.6, b[1]), (a[0], 1.6, a[1]), (a[0], 2.5, a[1]), (b[0], 2.5, b[1])],
               [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], (-nx, 0, -nz))


# ================================================================= rails
def rails():
    g = grp('rails')
    gap = lambda p: p[1] > 0 and (-129 < p[0] < -121 or 65 < p[0] < 75)
    rail_poly(g, loop(D_OUT + 0.5, 4.0), True, skip=gap)
    rail_poly(g, loop(D_IN - 0.5, 4.0), True)
    rail_poly(g, loop(D_TIN - 0.5, 4.0), True)
    # winning posts (outer + inner rail at the finish)
    for z in (R0 + D_OUT + 0.5, R0 + D_TIN - 0.5):
        g.cyl('win_post', XF, 0, z, 0.08, 4.2, 8)
        g.cyl('win_post', XF, 4.2, z, 0.45, 0.18, 14)
        g.cyl('rail', XF, 4.38, z, 0.30, 0.10, 14)


# ================================================================= grandstand
def grandstand():
    g = grp('grandstand')
    X0, X1 = -78.0, 138.0
    # apron + front wall + banners
    g.top('paving', X0 - 12, X1 + 12, ZR + 1.2, ZF - 0.2, 0.02, 4.0)
    g.box('concrete', 'concrete', X0, X1, 0, 1.3, ZF - 0.5, ZF + 0.1)
    n = int((X1 - X0) // 6.1)
    for k in range(n):
        x0 = X0 + k * 6.1; c = k % 4
        g.quad('banner', [(x0, 0.15, ZF - 0.52), (x0 + 6, 0.15, ZF - 0.52), (x0 + 6, 1.15, ZF - 0.52), (x0, 1.15, ZF - 0.52)],
               [((c + 1) / 4, 0), (c / 4, 0), (c / 4, 1), ((c + 1) / 4, 1)], (0, 0, -1))
    # tiers with a crowd on every tread
    NR, DP = 18, 0.95
    zs0 = ZF + 1.0
    nb = 8
    edges = np.linspace(X0, X1, nb + 1)
    for k in range(NR):
        z0, z1 = zs0 + k * DP, zs0 + (k + 1) * DP
        yk = 1.1 + k * 0.42
        for j in range(nb):
            ax0, ax1 = edges[j] - 1.1, edges[j] + 1.1
            if j == 0:
                ax0 = X0
            g.box('concrete', 'concrete', max(ax0, X0), ax1, 0, yk, z0, z1)
            xb0, xb1 = edges[j] + 1.1, edges[j + 1] - 1.1
            g.block('concrete', xb0, xb1, 0, yk, z0, z1, 'crowd', [(xb0 / 32, 0), (xb1 / 32, 0), (xb1 / 32, 1), (xb0 / 32, 1)])
        g.box('concrete', 'concrete', X1 - 1.1, X1, 0, yk, z0, z1)
    zb = zs0 + NR * DP
    BH = 24.0
    g.wall('glass', (X0, zb), (X1, zb), 0, BH, (0, 0, -1), tw=6.0, th=3.5)
    g.box('concrete', 'roof_dark', X0, X1, 0, BH, zb, zb + 30.0)
    # canopy
    cb, cf = zb + 12.0, ZF - 3.0
    yb_, yf_ = 27.0, 21.0
    g.quad('roof_white', [(X0 - 4, yf_, cf), (X1 + 4, yf_, cf), (X1 + 4, yb_, cb), (X0 - 4, yb_, cb)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 1, 0))
    g.quad('roof_white', [(X0 - 4, yf_ - 0.5, cf), (X0 - 4, yb_ - 0.5, cb), (X1 + 4, yb_ - 0.5, cb), (X1 + 4, yf_ - 0.5, cf)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, -1, 0))
    g.box('roof_white', 'roof_white', X0 - 4, X1 + 4, yf_ - 2.6, yf_ + 0.4, cf - 0.5, cf + 0.2)
    sx0, sx1 = XF - 17, XF + 17
    g.quad('fascia', [(sx0, yf_ - 2.3, cf - 0.52), (sx1, yf_ - 2.3, cf - 0.52), (sx1, yf_ - 0.2, cf - 0.52), (sx0, yf_ - 0.2, cf - 0.52)],
           [(1, 0), (0, 0), (0, 1), (1, 1)], (0, 0, -1))
    for x in np.arange(X0, X1 + 1, 12.0):
        g.beam('steel', (x, yb_ - 0.8, cb), (x, yf_ - 0.8, cf), 0.5)
        g.beam('steel', (x, yf_ - 0.8, cf), (x, yb_ - 6.5, zb + 1), 0.3)
    for x in np.arange(X0 + 6, X1, 24.0):
        g.cyl('steel', x, 0, zb + 0.6, 0.35, BH, 8)
    # flags on the canopy
    f = G()
    flagpole(f, 0, 0, 12.0, 5.0)
    for x in np.arange(X0 + 6, X1, 24.0):
        g.merge(f, 0, (x, yf_ + 0.4, cf + 4))
    # sponsor back wall + pavement behind
    g.top('paving', X0 - 12, X1 + 12, zb + 30.0, zb + 44.0, 0.02, 4.0)
    INFO['colliders'].append(dict(name='grandstand', x0=X0, x1=X1, z0=ZF - 0.5, z1=zb + 30.0, h=BH))
    INFO['grandstand'] = dict(x0=X0, x1=X1, front_z=ZF, back_z=zb + 30.0, rows=NR, capacity_estimate=int(NR * (X1 - X0) / 0.5 * 0.9))


# ================================================================= paddock + winners circle
def paddock():
    g = grp('paddock')
    cx, cz = -155.0, 220.0
    g.ring('sand', cx, cz, 46, 30, 36, 20, 0.03, 64, 8.0)
    g.ellipse('ground', cx, cz, 36, 20, 0.05, 48, 12.0)
    t = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    outer = np.column_stack([cx + 47 * np.cos(t), cz + 31 * np.sin(t)])
    inner = np.column_stack([cx + 35.2 * np.cos(t), cz + 19.2 * np.sin(t)])
    rail_poly(g, outer, True, skip=lambda p: p[1] < cz - 25 and abs(p[0] + 125) < 5)
    rail_poly(g, inner, True)
    for a in np.linspace(0, 2 * np.pi, 10, endpoint=False):
        tree(g, cx + 26 * np.cos(a), cz + 11 * np.sin(a), 'cypress', 0.8)
    # horse path from paddock to track
    g.top('sand', -127.5, -122.5, ZR + 0.5, cz - 29.5, 0.03, 8.0)
    for xx in (-128.2, -121.8):
        rail_poly(g, np.array([[xx, ZR + 1.0], [xx, cz - 30.0]]), False, post_every=1)
    # gate arch where the path meets the track
    for xx in (-130.0, -120.0):
        g.box('stone', 'stone', xx - 0.6, xx + 0.6, 0, 4.6, ZR + 0.4 - 0.6, ZR + 0.4 + 0.6)
    g.box('stone', 'stone', -130.6, -119.4, 4.6, 5.2, ZR - 0.2, ZR + 1.0)
    g.quad('gate_sign', [(-129, 3.2, ZR - 0.25), (-121, 3.2, ZR - 0.25), (-121, 4.45, ZR - 0.25), (-129, 4.45, ZR - 0.25)],
           [(1, 0), (0, 0), (0, 1), (1, 1)], (0, 0, -1))
    g.quad('gate_sign', [(-121, 3.2, ZR + 1.05), (-129, 3.2, ZR + 1.05), (-129, 4.45, ZR + 1.05), (-121, 4.45, ZR + 1.05)],
           [(1, 0), (0, 0), (0, 1), (1, 1)], (0, 0, 1))
    # winners enclosure
    wx, wz = 70.0, R0 + 23.0
    g.ellipse('paving', wx, wz, 8.4, 8.4, 0.03, 28, 4.0)
    g.ellipse('ground', wx, wz, 6.2, 6.2, 0.05, 28, 8.0)
    tt = np.linspace(0, 2 * np.pi, 24, endpoint=False)
    rp = np.column_stack([wx + 7.3 * np.cos(tt), wz + 7.3 * np.sin(tt)])
    rail_poly(g, rp, True, skip=lambda p: p[1] < wz - 5.5)
    g.top('sand', 65.5, 74.5, ZR + 0.5, wz - 6.0, 0.03, 8.0)
    for (dx, h, m) in ((0, 0.95, 'gold'), (-1.75, 0.68, 'silver'), (1.75, 0.48, 'bronze')):
        g.box('concrete', m, wx + dx - 0.8, wx + dx + 0.8, 0.05, 0.05 + h, wz - 0.8, wz + 0.8)
    for dx in (-5.5, 5.5):
        tree(g, wx + dx, wz + 6.5, 'cypress', 0.55)
    # flowers
    for k in range(8):
        a = 2 * np.pi * k / 8
        g.box('flower_r' if k % 2 else 'flower_y', None, wx + 4.3 * np.cos(a) - 0.6, wx + 4.3 * np.cos(a) + 0.6, 0.05, 0.4,
              wz + 4.3 * np.sin(a) - 0.6, wz + 4.3 * np.sin(a) + 0.6)


# ================================================================= stables
def barn(g, cx, cz, L=60.0, D=14.0):
    x0, x1, z0, z1 = cx - L / 2, cx + L / 2, cz - D / 2, cz + D / 2
    H, RH = 4.2, 7.2
    for (a, b, n) in (((x0, z0), (x1, z0), (0, 0, -1)), ((x1, z1), (x0, z1), (0, 0, 1))):
        g.wall('stable_wall', a, b, 0, 3.2, n, tw=4.0, th=3.2)
        g.wall('plaster', a, b, 3.2, H, n, tw=4.0, th=3.2)
    for (a, b, n) in (((x1, z0), (x1, z1), (1, 0, 0)), ((x0, z1), (x0, z0), (-1, 0, 0))):
        g.wall('plaster', a, b, 0, H, n, tw=4.0, th=3.2)
        # gable
        g.tri('plaster', [(a[0], H, a[1]), (b[0], H, b[1]), (a[0], RH, (a[1] + b[1]) / 2)], [(0, 0), (1, 0), (0.5, 1)], n)
    zm = cz
    ov = 0.7
    g.quad('roof_tile', [(x0 - ov, H - 0.3, z0 - ov), (x1 + ov, H - 0.3, z0 - ov), (x1 + ov, RH + 0.2, zm), (x0 - ov, RH + 0.2, zm)],
           [(x0 / 3, 0), (x1 / 3, 0), (x1 / 3, 4), (x0 / 3, 4)], (0, 0.7, -1))
    g.quad('roof_tile', [(x1 + ov, H - 0.3, z1 + ov), (x0 - ov, H - 0.3, z1 + ov), (x0 - ov, RH + 0.2, zm), (x1 + ov, RH + 0.2, zm)],
           [(x0 / 3, 0), (x1 / 3, 0), (x1 / 3, 4), (x0 / 3, 4)], (0, 0.7, 1))
    INFO['colliders'].append(dict(name='stable', x0=x0, x1=x1, z0=z0, z1=z1, h=RH))


def stables():
    g = grp('stables')
    g.top('sand', 160, 245, 180, 282, 0.03, 8.0)
    for cz in (192, 217, 242, 267):
        barn(g, 202.0, cz)
    for k in range(6):
        tree(g, 163 + (k % 2) * 3, 188 + k * 18, 'plane', 0.8)


# ================================================================= infield
def infield():
    g = grp('infield')
    g.ellipse('shore', 0, 0, 98, 37, 0.0, 56, 8.0)
    g.ellipse('water', 0, 0, 91, 31, 0.04, 56, 6.0)
    for a in np.linspace(0, 2 * np.pi, 22, endpoint=False):
        tree(g, 112 * np.cos(a), 52 * np.sin(a), 'plane', 0.9)
    for x in np.arange(-190, 191, 30):
        for z in (-62, 62):
            if abs(z) == 62 and abs(x) < 120 and False:
                continue
            tree(g, x, z, 'cypress', 0.9)
    # tote board (faces the grandstand, +z)
    bx, bz = 95.0, R0 + D_TIN - 14.0
    g.box('steel', 'steel', bx - 11, bx - 10, 0, 3.5, bz - 0.3, bz + 0.3)
    g.box('steel', 'steel', bx + 10, bx + 11, 0, 3.5, bz - 0.3, bz + 0.3)
    g.box('concrete_dark', 'concrete_dark', bx - 12.5, bx + 12.5, 3.2, 12.2, bz, bz + 1.6)
    g.quad('scoreboard', [(bx - 12.0, 3.7, bz + 1.62), (bx + 12.0, 3.7, bz + 1.62), (bx + 12.0, 11.7, bz + 1.62), (bx - 12.0, 11.7, bz + 1.62)],
           [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 0, 1))
    INFO['colliders'].append(dict(name='scoreboard', x0=bx - 12.5, x1=bx + 12.5, z0=bz, z1=bz + 1.6, h=12.2))
    # judges' cabin at the winning post
    jz = R0 + D_TIN - 5.0
    for dx in (-2.6, 2.6):
        for dz in (-1.6, 1.6):
            g.box('steel', 'steel', XF + dx - 0.12, XF + dx + 0.12, 0, 3.4, jz + dz - 0.12, jz + dz + 0.12)
    g.box('judge', 'roof_dark', XF - 3.6, XF + 3.6, 3.4, 6.4, jz - 2.2, jz + 2.2)
    g.wall('glass', (XF - 3.6, jz + 2.2), (XF + 3.6, jz + 2.2), 3.7, 6.2, (0, 0, 1), tw=6.0, th=3.5)
    g.box('roof_dark', 'roof_dark', XF - 4.0, XF + 4.0, 6.4, 6.8, jz - 2.6, jz + 2.6)
    for stair in range(10):
        g.box('steel', 'steel', XF - 4.5 + 0.0, XF - 3.6, stair * 0.34, stair * 0.34 + 0.1, jz - 0.7, jz + 0.7)
    INFO['colliders'].append(dict(name='judge_cabin', x0=XF - 3.6, x1=XF + 3.6, z0=jz - 2.2, z1=jz + 2.2, h=6.8))


# ================================================================= entrance, parking, site
def entrance():
    g = grp('entrance_parking')
    g.top('asphalt', -82, 142, 232, 312, 0.02, 8.0)
    g.top('asphalt', 16, 44, 312, 352, 0.02, 8.0)
    for zr in (240.0, 262.0, 284.0):
        x = -78.0
        while x < 140:
            g.top('marking', x, x + 0.12, zr, zr + 5.2, 0.04, 2.0)
            x += 2.6
    # entrance gate
    for xx in (13.0, 47.0):
        g.box('stone', 'stone', xx - 2, xx + 2, 0, 13.0, 329 - 2, 329 + 2)
    g.box('stone', 'stone', 11, 49, 9.0, 14.0, 327.2, 330.8)
    g.quad('entrance_sign', [(15, 9.4, 331.0), (45, 9.4, 331.0), (45, 13.6, 331.0), (15, 13.6, 331.0)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 0, 1))
    g.quad('entrance_sign', [(45, 9.4, 326.99), (15, 9.4, 326.99), (15, 13.6, 326.99), (45, 13.6, 326.99)], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 0, -1))
    for xx in (0.0, 60.0):
        g.box('plaster', 'roof_dark', xx - 3, xx + 3, 0, 3.2, 322, 328)
    for k, x in enumerate((-4.0, 64.0, 8.0, 52.0)):
        f = G(); flagpole(f, 0, 0, 14.0 if k < 2 else 11.0, 4.5)
        g.merge(f, 0, (x, 0, 336))
    for z in np.arange(236, 350, 28.0):
        for x in (12.0, 48.0):
            INFO['lamps'].append((x, 7.4, float(z)))
            g.cyl('pole', x, 0, z, 0.09, 7.5, 6)
            g.box('lamp', 'lamp', x - 0.5, x + 0.5, 7.3, 7.5, z - 0.2, z + 0.2)
    # walkway to the stand + lawn trees
    g.top('paving', 22, 38, 222, 232, 0.02, 4.0)
    for z in np.arange(240, 330, 18.0):
        for x in (4.0, 56.0):
            tree(g, x, z, 'plane', 0.9)
    # perimeter hedge wall
    BX, BZ0, BZ1 = 330.0, -240.0, 360.0
    g.box('hedge', 'hedge', -BX, BX, 0, 1.8, BZ0 - 1, BZ0 + 1)
    g.box('hedge', 'hedge', -BX - 1, -BX + 1, 0, 1.8, BZ0, BZ1)
    g.box('hedge', 'hedge', BX - 1, BX + 1, 0, 1.8, BZ0, BZ1)
    g.box('hedge', 'hedge', -BX, 14, 0, 1.8, BZ1 - 1, BZ1 + 1)
    g.box('hedge', 'hedge', 46, BX, 0, 1.8, BZ1 - 1, BZ1 + 1)
    INFO['colliders'].append(dict(name='entrance_left_pillar', x0=11, x1=15, z0=327, z1=331, h=13))
    INFO['colliders'].append(dict(name='entrance_right_pillar', x0=45, x1=49, z0=327, z1=331, h=13))


# ================================================================= flood lights
def lights():
    g = grp('lighting')
    for k in range(12):
        s = k * LT / 12 + 40
        p = at(s, 36.0)
        x, z, tx, tz, nx, nz = cl(s)
        if p[1] > 100 and p[0] < 260:
            continue
        g.lathe('pole', p[0], 0, p[1], [(0.55, 0), (0.28, 34.0)], 8)
        hx, hz = p[0] - nx * 1.2, p[1] - nz * 1.2
        g.box('steel', 'steel', hx - 3.2, hx + 3.2, 34.0, 38.0, hz - 0.5, hz + 0.5) if abs(nz) > 0.7 else g.box('steel', 'steel', hx - 0.5, hx + 0.5, 34.0, 38.0, hz - 3.2, hz + 3.2)
        for i in range(5):
            for j in range(2):
                off = -2.6 + i * 1.3
                lx = hx + (off if abs(nz) > 0.7 else -nx * 0.6)
                lz = hz + (-nz * 0.6 if abs(nz) > 0.7 else off)
                g.box('lamp', 'lamp', lx - 0.5, lx + 0.5, 34.4 + j * 1.8, 35.7 + j * 1.8, lz - 0.5, lz + 0.5)
        INFO['towers'].append([round(float(p[0]), 1), 36.0, round(float(p[1]), 1)])
    for x in np.arange(-70, 131, 20.0):
        g.cyl('pole', x, 0, ZR + 8.0, 0.1, 9.0, 6)
        g.box('lamp', 'lamp', x - 0.6, x + 0.6, 8.8, 9.1, ZR + 7.8, ZR + 8.2)
        INFO['lamps'].append((float(x), 8.9, ZR + 8.0))


# ================================================================= start gates
def gate_local(NST=14, W=1.75, D=3.3):
    g = G()
    xs = [(i - NST / 2) * W for i in range(NST + 1)]
    for k, x in enumerate(xs):
        for z in (0.0, -D):
            g.box('gate_steel', 'gate_steel', x - 0.07, x + 0.07, 0, 3.0, z - 0.07, z + 0.07)
        g.box('gate_pad', 'gate_pad', x - 0.05, x + 0.05, 0.3, 2.7, -D, 0)
    for z in (0.0, -D):
        g.box('gate_steel', 'gate_steel', xs[0], xs[-1], 2.9, 3.1, z - 0.08, z + 0.08)
        g.box('gate_steel', 'gate_steel', xs[0], xs[-1], 0.0, 0.18, z - 0.1, z + 0.1)
    g.box('gate_steel', 'gate_steel', xs[0], xs[-1], 3.1, 3.25, -D, 0)
    for i in range(NST):                       # front gates (shut): two bars each
        xm = (xs[i] + xs[i + 1]) / 2
        for y in (1.0, 1.9):
            g.box('gate_steel', 'gate_steel', xm - 0.8, xm + 0.8, y, y + 0.07, -0.07, 0.07)
    return g, xs


def start_gates():
    base, xs = gate_local()
    for dist in (1200, 1600, 2000):
        s = (SF - dist) % LT
        x, z, tx, tz, nx, nz = cl(s)
        yaw = float(np.arctan2(tx, tz))
        g = grp(f'start_gate_{dist}')
        g.merge(base, yaw, (x, 0.02, z))
        c, sn = np.cos(yaw), np.sin(yaw)
        stalls = []
        for i in range(14):
            lx = (i - 6.5) * 1.75
            lz = -1.6
            stalls.append(dict(stall=i + 1, position=[round(float(c * lx + sn * lz + x), 2), 0.0, round(float(-sn * lx + c * lz + z), 2)],
                               yaw_deg=round(float(np.degrees(yaw)), 2)))
        INFO['gates'].append(dict(distance_m=dist, node=f'start_gate_{dist}', centre=[round(float(x), 2), round(float(z), 2)], stalls=stalls))


# ================================================================= vegetation extras
def vegetation():
    g = grp('vegetation')
    for x in np.arange(-100, 160, 22.0):
        tree(g, x, zb_back() + 10, 'plane', 0.9)
    for k in range(14):
        tree(g, -245 + (k % 2) * 6, 150 + k * 16, 'pine', 1.0)
        tree(g, 255 - (k % 2) * 6, -60 + k * 22, 'pine', 1.0)
    for z in (-215, -195):
        for x in np.arange(-280, 281, 24.0):
            tree(g, x + R_.uniform(-4, 4), z, 'pine', 1.1)


def zb_back():
    return ZF + 1.0 + 18 * 0.95 + 30.0 + 12.0


def build_all():
    terrain(); track(); rails(); grandstand(); paddock(); stables(); infield(); entrance(); lights(); start_gates(); vegetation()


def export(out, mpath):
    build_all()
    sc = trimesh.Scene()
    sc.graph.update(frame_to='hipodrom', frame_from='world', matrix=np.eye(4))
    for name, geo in G_.items():
        sc.graph.update(frame_to=name, frame_from='hipodrom', matrix=np.eye(4))
        for m, me in geo.build(MATS):
            _ = me.vertex_normals
            nm = f'{name}__{MATS[m].name}'
            sc.add_geometry(me, node_name=nm, geom_name=nm, parent_node_name=name)
    sc.export(out)
    tris = int(sum(len(x.faces) for x in sc.geometry.values()))
    per = {n: int(sum(len(me.faces) for me in [m for _, m in G_[n].build(MATS)])) for n in G_}
    line = lambda d, step=5.0: [[round(float(v), 2) for v in (*at(i * step, d), np.degrees(np.arctan2(cl(i * step)[2], cl(i * step)[3])))] for i in range(int(LT // step))]
    man = dict(
        file='hipodrom.glb', triangles=tris, triangles_by_group=per, units='metre', up_axis='+Y', direction_convention='yaw 0 = +Z, yaw 90 = +X (araç/at +Z yönüne bakar)',
        circuit=dict(length_m=round(LT, 1), centre_line_radius_m=R0, straight_half_length_m=HL,
                     travel='sola dönüşlü (saat yönünün tersi, üstten bakınca); ana düzlükte +X yönünde koşulur',
                     finish_line=dict(x=XF, arc_length_s=round(SF, 2), z_range=[round(R0 + D_TIN, 1), round(R0 + D_OUT, 1)]),
                     surfaces=dict(dirt=dict(d_from=D_IN, d_to=D_OUT, note='d = merkez hattından yanal uzaklık, + dışa doğru'),
                                   turf=dict(d_from=D_TIN, d_to=D_TOUT)),
                     formula='merkez hattı: s∈[0,L): düzlük A (x=-225+s, z=+143) → doğu yarım daire (merkez (225,0)) → düzlük C (z=-143, -X) → batı yarım daire (merkez (-225,0)); nokta = merkez + d*dış_normal'),
        dirt_centre_line=line(0.0, 5.0), turf_centre_line=line(-27.0, 5.0),
        start_gates=INFO['gates'], grandstand=INFO['grandstand'],
        paddock=dict(centre=[-155.0, 220.0], horse_path_x=-125.0, track_entry=[-125.0, ZR]),
        winners_circle=dict(centre=[70.0, R0 + 23.0], podium=['altın x=70', 'gümüş x=68.25', 'bronz x=71.75']),
        night_lighting=dict(lamp_material='floodlight_lamp', note='Gece için bu materyalin emissiveFactor değerini yükselt.', towers=INFO['towers'], apron_lamps=[list(l) for l in INFO['lamps']]),
        scoreboard_material='scoreboard_screen', crowd_material='grandstand_crowd',
        colliders=INFO['colliders'])
    json.dump(man, open(mpath, 'w'), indent=1, ensure_ascii=False)
    return tris, per, len(sc.geometry)


if __name__ == '__main__':
    os.makedirs('/home/claude/hippo_out', exist_ok=True)
    t, per, n = export('/home/claude/hippo_out/hipodrom.glb', '/home/claude/hippo_out/hipodrom_manifest.json')
    print('tris', t, 'meshes', n, 'MB', round(os.path.getsize('/home/claude/hippo_out/hipodrom.glb') / 1e6, 2))
    print(per)
