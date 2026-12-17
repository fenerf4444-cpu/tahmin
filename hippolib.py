import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import trimesh
from citylib import Geo, mat, tex_asphalt, tex_sidewalk, tex_grass, tex_roof_tile, tex_flag, _noise

rng = np.random.default_rng(77)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def font(sz):
    return ImageFont.truetype(FONT, sz)


# ------------------------------------------------------------------ textures
def tex_dirt(size=512):
    """racing sand: warm tan, raked streaks along u (horizontal axis of the image)."""
    base = np.array((150, 114, 80), float)
    a = rng.normal(0, 7, (size, size, 1))
    streak = rng.normal(0, 1, (size, 1, 1))
    streak = np.array(Image.fromarray(streak[:, :, 0].astype(np.float32), mode='F').resize((1, size)))  # keep
    rows = rng.normal(0, 5.5, (size, 1, 1)) * np.ones((1, size, 1))
    lo = rng.normal(0, 6, (size // 32, size // 32))
    lo = np.array(Image.fromarray(lo.astype(np.float32), mode='F').resize((size, size), Image.BICUBIC))
    img = np.clip(base[None, None, :] + a + rows + lo[:, :, None], 0, 255).astype(np.uint8)
    return Image.fromarray(img).filter(ImageFilter.GaussianBlur(0.5))


def tex_turf(size=512):
    """two mowing stripes across v (vertical axis)."""
    im = _noise(size, (62, 112, 44), 8, 0.7, 5)
    arr = np.asarray(im).astype(float)
    h = size // 2
    arr[:h] *= 1.10
    arr[h:] *= 0.90
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def tex_crowd(w=2048, h=128):
    """one tread (row of seats) with a mixed crowd; seen from above-front."""
    im = Image.new('RGB', (w, h), (92, 96, 104))
    d = ImageDraw.Draw(im)
    seats = 64
    cw = w / seats
    seat_cols = [(30, 70, 150), (30, 70, 150), (30, 70, 150), (170, 30, 40)]
    shirts = [(220, 220, 215), (200, 40, 45), (40, 80, 170), (230, 190, 60), (60, 60, 65), (90, 150, 90), (230, 140, 60), (150, 90, 160)]
    skin = [(236, 196, 160), (210, 160, 120), (180, 130, 95), (240, 205, 175)]
    for k in range(seats):
        x0 = k * cw
        d.rectangle([x0 + 3, 14, x0 + cw - 3, h - 10], fill=seat_cols[int(rng.integers(0, 4))])
        if rng.random() < 0.62:
            cx = x0 + cw / 2
            sc = tuple(shirts[int(rng.integers(0, len(shirts)))])
            d.ellipse([cx - cw * 0.36, 44, cx + cw * 0.36, h - 4], fill=sc)          # torso
            hc = skin[int(rng.integers(0, 4))]
            d.ellipse([cx - cw * 0.17, 16, cx + cw * 0.17, 50], fill=hc)             # head
            if rng.random() < 0.35:
                d.pieslice([cx - cw * 0.19, 14, cx + cw * 0.19, 46], 180, 360, fill=(50, 40, 35))   # hair
    for k in range(seats + 1):
        d.line([(k * cw, 0), (k * cw, h)], fill=(70, 74, 80), width=1)
    return im


def tex_glass_curtain():
    """6.0 m x 3.5 m: curtain wall, 3 bays, dark blue-green glass in a pale frame."""
    W, H = 1024, 600
    im = Image.new('RGB', (W, H), (200, 204, 208))
    d = ImageDraw.Draw(im)
    for b in range(3):
        x0 = b * W / 3 + 8
        x1 = (b + 1) * W / 3 - 8
        for k in range(H - 90):
            t = k / (H - 90)
            c = (int(120 - 55 * t), int(165 - 70 * t), int(190 - 70 * t))
            d.line([(x0, 60 + k), (x1, 60 + k)], fill=c)
        d.polygon([(x0 + 40, 60), (x0 + 130, 60), (x0 + 30, H - 30), (x0 - 40 + 8, H - 30)], fill=(150, 195, 215))
    d.rectangle([0, 0, W, 50], fill=(228, 230, 232))
    d.rectangle([0, H - 30, W, H], fill=(188, 192, 196))
    return im


def tex_stable():
    """4.0 m x 3.2 m: cream wall, dark-wood dutch door + small window."""
    W, H = 512, 410
    im = _noise(256, (232, 224, 205), 4, 0.5, 3).resize((W, H))
    d = ImageDraw.Draw(im)
    d.rectangle([90, 120, 270, H], fill=(70, 46, 28))
    d.rectangle([98, 128, 262, 242], fill=(96, 64, 40))
    d.rectangle([98, 252, 262, H], fill=(96, 64, 40))
    d.rectangle([170, 128, 190, H], fill=(70, 46, 28))
    d.rectangle([310, 150, 400, 230], fill=(58, 60, 66))
    d.rectangle([316, 156, 394, 224], fill=(110, 150, 170))
    d.rectangle([353, 156, 357, 224], fill=(58, 60, 66))
    d.rectangle([0, H - 14, W, H], fill=(150, 146, 138))
    return im


def tex_numbers():
    """atlas 8 signs: 200..1600; each 256x128 in a 1024x256 image (4x2)."""
    im = Image.new('RGB', (1024, 256), (255, 255, 255))
    d = ImageDraw.Draw(im)
    f = font(78)
    for k in range(8):
        cx, cy = (k % 4) * 256, (k // 4) * 128
        d.rectangle([cx + 4, cy + 4, cx + 251, cy + 123], fill=(250, 250, 245), outline=(200, 30, 40), width=8)
        txt = str((k + 1) * 200)
        tw = d.textlength(txt, font=f)
        d.text((cx + 128 - tw / 2, cy + 18), txt, font=f, fill=(200, 30, 40))
    return im


def tex_text(text, w, h, bg, fg, size, sub=None, subsize=0, border=None):
    im = Image.new('RGB', (w, h), bg)
    d = ImageDraw.Draw(im)
    if border:
        d.rectangle([6, 6, w - 7, h - 7], outline=border, width=6)
    f = font(size)
    tw = d.textlength(text, font=f)
    ty = (h - size * 1.2) / 2 - (subsize * 0.7 if sub else 0)
    d.text(((w - tw) / 2, ty), text, font=f, fill=fg)
    if sub:
        f2 = font(subsize)
        tw2 = d.textlength(sub, font=f2)
        d.text(((w - tw2) / 2, ty + size * 1.2), sub, font=f2, fill=fg)
    return im


def tex_banners():
    """4 banners in a 1024x256 atlas (each 1024x64 strip is too thin; use 2048x256 with 4 across)."""
    W, H = 2048, 256
    im = Image.new('RGB', (W, H), (255, 255, 255))
    d = ImageDraw.Draw(im)
    spec = [('HİPODROM', (20, 70, 140), (255, 255, 255)), ('ŞAMPİYON', (180, 30, 40), (255, 235, 150)),
            ('GALOP', (20, 110, 70), (255, 255, 255)), ('KOŞU GÜNÜ', (240, 190, 40), (30, 30, 40))]
    f = font(62)
    for k, (t, bg, fg) in enumerate(spec):
        x0 = k * 512
        d.rectangle([x0, 0, x0 + 511, H], fill=bg)
        d.rectangle([x0 + 8, 8, x0 + 503, H - 9], outline=fg, width=4)
        tw = d.textlength(t, font=f)
        d.text((x0 + 256 - tw / 2, 92), t, font=f, fill=fg)
    return im


def tex_scoreboard():
    W, H = 1536, 512
    im = Image.new('RGB', (W, H), (8, 12, 22))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 78], fill=(20, 60, 120))
    d.text((30, 14), '7. KOŞU  ·  1800 M  ·  KUM', font=font(48), fill=(255, 255, 255))
    d.text((W - 360, 14), '15:45', font=font(48), fill=(255, 215, 80))
    f = font(34)
    names = ['YILDIRIM', 'KARAYEL', 'BOZKURT', 'GÜLŞEN', 'RÜZGAR', 'ŞİMŞEK', 'SERHAT', 'AKINCI', 'DORUK', 'ÇAĞLAYAN', 'TUFAN', 'ALAZ']
    for i, nm in enumerate(names):
        c, r = i // 6, i % 6
        x, y = 30 + c * 760, 100 + r * 66
        d.ellipse([x, y, x + 46, y + 46], fill=[(200, 40, 40), (250, 250, 250), (30, 90, 200), (240, 200, 40), (30, 30, 30), (230, 120, 30)][r])
        d.text((x + 14, y + 4), str(i + 1), font=font(30), fill=(0, 0, 0) if r in (1, 3) else (255, 255, 255))
        d.text((x + 70, y + 4), nm, font=f, fill=(235, 240, 250))
        d.text((x + 560, y + 4), f'{float(rng.uniform(1.4, 28)):.2f}', font=f, fill=(120, 230, 140))
    return im
