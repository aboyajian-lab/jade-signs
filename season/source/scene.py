"""Jade courtyard holiday hearth: static layers.

Everything here is drawn from code (no stock footage, no third-party art), so
the loop is ours to use anywhere. Coordinates are 1920x1080 pixels.

Layers produced (float32, 0..1):
  outside  RGB   night view through the window (self-lit, not touched by firelight)
  room     RGBA  the room; alpha 0 where the window glass is
  logs     RGBA  logs + grate, drawn in front of the flames
  ember    A     crack mask on the logs that glows with the fire
  cat      RGBA  sleeping cat (own layer so it can breathe)
Plus light maps (AMB, FIRE, TREE, CANDLE) and the list of light bulbs.
"""
import math
import numpy as np
import skia

W, H = 1920, 1080
RNG = np.random.default_rng(20261209)

# ---------------------------------------------------------------- helpers
def hx(h, a=1.0):
    h = h.lstrip("#")
    return skia.Color4f(int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, a)

def ci(c):
    return c.toColor()

def paint(c=None, shader=None, blur=0.0, stroke=0.0, blend=None, alpha=None):
    p = skia.Paint(AntiAlias=True)
    if c is not None:
        p.setColor4f(c)
    if shader is not None:
        p.setShader(shader)
    if blur:
        p.setMaskFilter(skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, blur))
    if stroke:
        p.setStyle(skia.Paint.kStroke_Style)
        p.setStrokeWidth(stroke)
        p.setStrokeCap(skia.Paint.kRound_Cap)
        p.setStrokeJoin(skia.Paint.kRound_Join)
    if blend is not None:
        p.setBlendMode(blend)
    if alpha is not None:
        p.setAlphaf(alpha)
    return p

def lin(x0, y0, x1, y1, cols, pos=None):
    return skia.GradientShader.MakeLinear([skia.Point(x0, y0), skia.Point(x1, y1)], [ci(c) for c in cols], pos)

def rad(cx, cy, r, cols, pos=None, sx=1.0, sy=1.0):
    m = skia.Matrix()
    m.setScale(sx, sy, cx, cy)
    return skia.GradientShader.MakeRadial(skia.Point(cx, cy), r, [ci(c) for c in cols], pos, skia.TileMode.kClamp, 0, m)

def rect(x, y, w, h):
    return skia.Rect.MakeXYWH(x, y, w, h)

def path(pts, close=True):
    p = skia.Path()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    if close:
        p.close()
    return p

def to_np(surface):
    a = surface.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType, alphaType=skia.kUnpremul_AlphaType)
    return a.astype(np.float32) / 255.0

def mix(c1, c2, t):
    return skia.Color4f(c1.fR + (c2.fR - c1.fR) * t, c1.fG + (c2.fG - c1.fG) * t, c1.fB + (c2.fB - c1.fB) * t, c1.fA + (c2.fA - c1.fA) * t)

def jitter(c, amt):
    k = 1.0 + RNG.uniform(-amt, amt)
    return skia.Color4f(min(1, c.fR * k), min(1, c.fG * k), min(1, c.fB * k), c.fA)

# ---------------------------------------------------------------- geometry (shared with render.py)
GLASS = (1492, 172, 1768, 628)          # x0, y0, x1, y1 of the window glass
FIREBOX = (770, 548, 1150, 886)         # opening
FIRE_BASE_Y = 852
MANTEL_Y = 322                           # top of the shelf
TREE = dict(cx=300, top=118, base=962, hw=238)
MUG = (1440, 792)                        # steam origin
CAT_BOX = (1170, 905, 1480, 1062)        # crop that holds the cat
CANDLES = [(612, MANTEL_Y - 92, 1.0), (656, MANTEL_Y - 62, 0.85), (1264, MANTEL_Y - 62, 0.85), (1308, MANTEL_Y - 92, 1.0)]
LANTERN = (1546, 604)


# ================================================================ outside
def draw_outside():
    s = skia.Surface(W, H)
    with s as c:
        c.clear(skia.Color4f(0, 0, 0, 1))
        x0, y0, x1, y1 = GLASS
        c.drawRect(rect(1380, 100, 500, 640), paint(shader=lin(0, 150, 0, 600, [hx("#0a1430"), hx("#1a2a52"), hx("#3a4e7a")], [0, 0.6, 1])))
        # stars
        for _ in range(60):
            sx, sy = RNG.uniform(x0, x1), RNG.uniform(y0, 470)
            r = RNG.uniform(0.6, 1.5)
            c.drawCircle(sx, sy, r, paint(hx("#dfe6ff", RNG.uniform(0.25, 0.8))))
        # moon + halo
        c.drawCircle(1700, 248, 120, paint(shader=rad(1700, 248, 120, [hx("#c9d6ff", 0.35), hx("#c9d6ff", 0.0)])))
        c.drawCircle(1700, 248, 25, paint(hx("#f3efe2")))
        c.drawCircle(1708, 242, 24, paint(hx("#dcd7c8", 0.35)))
        # far hills
        hill = skia.Path()
        hill.moveTo(1380, 520)
        hill.cubicTo(1460, 470, 1560, 500, 1620, 488)
        hill.cubicTo(1700, 472, 1760, 492, 1880, 470)
        hill.lineTo(1880, 760); hill.lineTo(1380, 760); hill.close()
        c.drawPath(hill, paint(shader=lin(0, 470, 0, 640, [hx("#7d8db3"), hx("#a8b6d6")])))
        # houses on the hill with warm windows
        for (hx0, hy, hw_, hh) in [(1520, 470, 70, 42), (1640, 462, 56, 36), (1730, 474, 48, 30)]:
            c.drawRect(rect(hx0, hy, hw_, hh), paint(hx("#262c45")))
            roof = path([(hx0 - 8, hy + 2), (hx0 + hw_ / 2, hy - hh * 0.55), (hx0 + hw_ + 8, hy + 2)])
            c.drawPath(roof, paint(hx("#cdd6ec")))
            for k in range(2):
                wx = hx0 + 10 + k * (hw_ - 26)
                c.drawRect(rect(wx, hy + 12, 10, 12), paint(hx("#ffc276")))
                c.drawCircle(wx + 5, hy + 18, 16, paint(shader=rad(wx + 5, hy + 18, 16, [hx("#ffb760", 0.45), hx("#ffb760", 0)])))
        # near snow bank
        bank = skia.Path()
        bank.moveTo(1380, 590)
        bank.cubicTo(1480, 560, 1600, 600, 1700, 580)
        bank.cubicTo(1780, 566, 1830, 584, 1880, 576)
        bank.lineTo(1880, 760); bank.lineTo(1380, 760); bank.close()
        c.drawPath(bank, paint(shader=lin(0, 560, 0, 640, [hx("#c5d0ea"), hx("#e3e9f6")])))
        # pines
        for (px, pb, ph, pw) in [(1512, 612, 190, 78), (1604, 596, 120, 52), (1752, 606, 170, 70), (1690, 590, 80, 34)]:
            c.drawRect(rect(px - 4, pb - 14, 8, 18), paint(hx("#1c1712")))
            tiers = 5
            for k in range(tiers):
                f0 = k / tiers
                ty = pb - 10 - ph * f0 * 0.92
                tw = pw * (1 - f0 * 0.78)
                tri = path([(px - tw / 2, ty), (px, ty - ph * 0.34), (px + tw / 2, ty)])
                c.drawPath(tri, paint(hx("#14262a")))
                snowcap = path([(px - tw * 0.36, ty - ph * 0.06), (px, ty - ph * 0.33), (px + tw * 0.30, ty - ph * 0.07), (px + tw * 0.05, ty - ph * 0.12)])
                c.drawPath(snowcap, paint(hx("#d8e1f2", 0.85)))
    return to_np(s)[..., :3]


# ================================================================ room pieces
def draw_wall(c):
    # wallpaper: deep burgundy with soft stripes and a thin gold pinstripe
    c.drawRect(rect(0, 0, W, H), paint(hx("#5c2220")))
    for x in range(0, W, 64):
        c.drawRect(rect(x, 0, 32, 700), paint(hx("#662725")))
        c.drawRect(rect(x + 31, 0, 2, 700), paint(hx("#a8774a", 0.35)))
    # small damask dots between stripes
    for x in range(16, W, 64):
        for y in range(40, 690, 54):
            c.drawCircle(x + (8 if (y // 54) % 2 else -8), y, 3.2, paint(hx("#7a3330", 0.8)))
    # crown molding
    c.drawRect(rect(0, 0, W, 34), paint(shader=lin(0, 0, 0, 34, [hx("#d8cbb4"), hx("#b8a587")])))
    c.drawRect(rect(0, 34, W, 6), paint(hx("#3a1715", 0.5), blur=3))
    # chair rail + wainscot
    c.drawRect(rect(0, 690, W, 260), paint(shader=lin(0, 690, 0, 950, [hx("#4a2a1a"), hx("#3a2015")])))
    c.drawRect(rect(0, 684, W, 14), paint(shader=lin(0, 684, 0, 698, [hx("#c7b391"), hx("#8f7a5a")])))
    c.drawRect(rect(0, 698, W, 8), paint(hx("#1a0c08", 0.45), blur=4))
    for x in range(20, W, 230):
        c.drawRect(rect(x, 728, 190, 190), paint(hx("#2a160e", 0.55), stroke=5))
        c.drawRect(rect(x + 4, 732, 190, 190), paint(hx("#7a5236", 0.35), stroke=2))
    # baseboard
    c.drawRect(rect(0, 928, W, 26), paint(shader=lin(0, 928, 0, 954, [hx("#c8b695"), hx("#8c7656")])))


def draw_floor(c):
    c.drawRect(rect(0, 952, W, H - 952), paint(shader=lin(0, 952, 0, H, [hx("#4e2f1c"), hx("#6a4127")])))
    vx, vy = 960, 420
    for i in range(-22, 23):
        xb = 960 + i * 120
        t0 = (952 - vy) / (H - vy)
        xt = vx + (xb - vx) * t0
        c.drawLine(xt, 952, xb, H, paint(hx("#2a170d", 0.55), stroke=2.2))
    for y in [975, 1004, 1040]:
        c.drawLine(0, y, W, y, paint(hx("#2a170d", 0.25), stroke=1.5))
    c.drawRect(rect(0, 952, W, 18), paint(hx("#1c0e07", 0.55), blur=8))


def draw_rug(c):
    rug = path([(560, 962), (1360, 962), (1500, H + 4), (420, H + 4)])
    c.drawPath(rug, paint(hx("#000000", 0.35), blur=10))
    c.drawPath(rug, paint(hx("#7e1f1d")))
    inner = path([(600, 974), (1320, 974), (1440, H + 4), (480, H + 4)])
    c.drawPath(inner, paint(hx("#d9c6a0"), stroke=6))
    inner2 = path([(632, 986), (1288, 986), (1392, H + 4), (528, H + 4)])
    c.drawPath(inner2, paint(hx("#2f4a3e"), stroke=5))
    for k in range(9):
        x = 680 + k * 70
        y = 1030
        d = path([(x, y - 16), (x + 14, y), (x, y + 16), (x - 14, y)])
        c.drawPath(d, paint(hx("#c99a4a", 0.75)))
    # fringe
    for x in range(566, 1360, 9):
        c.drawLine(x, 962, x - 2, 955, paint(hx("#d9c6a0", 0.8), stroke=1.6))


def draw_window(c):
    x0, y0, x1, y1 = GLASS
    # casing
    c.drawRect(rect(x0 - 40, y0 - 40, (x1 - x0) + 80, (y1 - y0) + 70), paint(hx("#000000", 0.4), blur=14))
    c.drawRect(rect(x0 - 34, y0 - 34, (x1 - x0) + 68, (y1 - y0) + 60), paint(shader=lin(x0 - 34, 0, x1 + 34, 0, [hx("#d9ccb2"), hx("#c4b393")])))
    c.drawRect(rect(x0 - 14, y0 - 14, (x1 - x0) + 28, (y1 - y0) + 28), paint(hx("#efe6d2")))
    # glass hole
    c.drawRect(rect(x0, y0, x1 - x0, y1 - y0), paint(blend=skia.BlendMode.kClear))
    # frost in the corners (partly transparent, lit warm by the fire later)
    c.save()
    c.clipRect(rect(x0, y0, x1 - x0, y1 - y0))
    for (fx, fy) in [(x0, y1), (x1, y1), (x0, y0), (x1, y0)]:
        r = 120 if fy == y1 else 70
        c.drawCircle(fx, fy, r, paint(shader=rad(fx, fy, r, [hx("#eef3ff", 0.55), hx("#eef3ff", 0.18), hx("#eef3ff", 0)], [0, 0.5, 1])))
    for _ in range(120):
        side = RNG.integers(0, 2)
        fx = x0 + RNG.uniform(0, 80) if side == 0 else x1 - RNG.uniform(0, 80)
        fy = y1 - RNG.uniform(0, 90)
        ang = RNG.uniform(0, math.pi)
        L = RNG.uniform(6, 20)
        c.drawLine(fx, fy, fx + L * math.cos(ang), fy - L * math.sin(ang), paint(hx("#f4f7ff", 0.35), stroke=1.1))
    # snow piled on the outside sill
    sp = skia.Path()
    sp.moveTo(x0, y1)
    sp.cubicTo(x0 + 60, y1 - 26, x0 + 140, y1 - 12, x0 + 200, y1 - 22)
    sp.cubicTo(x1 - 40, y1 - 30, x1 - 10, y1 - 14, x1, y1 - 18)
    sp.lineTo(x1, y1); sp.close()
    c.drawPath(sp, paint(hx("#e8eefb", 0.95)))
    c.restore()
    # muntins (2 x 3 grid) + meeting rail
    mx = (x0 + x1) / 2
    c.drawRect(rect(mx - 7, y0, 14, y1 - y0), paint(hx("#efe6d2")))
    for fy in [y0 + (y1 - y0) / 3, y0 + 2 * (y1 - y0) / 3]:
        c.drawRect(rect(x0, fy - 6, x1 - x0, 12), paint(hx("#efe6d2")))
    c.drawRect(rect(x0, (y0 + y1) / 2 - 10, x1 - x0, 20), paint(hx("#e6dcc6")))
    # sill
    c.drawRect(rect(x0 - 52, y1 + 14, (x1 - x0) + 104, 24), paint(shader=lin(0, y1 + 14, 0, y1 + 38, [hx("#f2e9d6"), hx("#bfae8e")])))
    c.drawRect(rect(x0 - 52, y1 + 38, (x1 - x0) + 104, 10), paint(hx("#1a0c08", 0.5), blur=5))


def draw_curtains(c):
    x0, y0, x1, y1 = GLASS
    # rod
    c.drawRect(rect(x0 - 120, y0 - 70, (x1 - x0) + 240, 10), paint(shader=lin(0, y0 - 70, 0, y0 - 60, [hx("#d6b56a"), hx("#7a5c25")])))
    c.drawCircle(x0 - 124, y0 - 65, 12, paint(hx("#c9a457")))
    c.drawCircle(x1 + 124, y0 - 65, 12, paint(hx("#c9a457")))
    for side in (-1, 1):
        top_x0 = x0 - 120 if side < 0 else x1 + 8
        top_x1 = x0 - 8 if side < 0 else x1 + 120
        tie_y = 520
        p = skia.Path()
        if side < 0:
            p.moveTo(top_x0, y0 - 62); p.lineTo(top_x1 + 16, y0 - 62)
            p.cubicTo(top_x1 + 24, y0 + 160, top_x1 - 30, tie_y - 60, top_x0 + 70, tie_y)
            p.cubicTo(top_x0 + 60, tie_y + 90, top_x0 + 90, 700, top_x0 + 110, 800)
            p.lineTo(top_x0 - 10, 800)
        else:
            p.moveTo(top_x1, y0 - 62); p.lineTo(top_x0 - 16, y0 - 62)
            p.cubicTo(top_x0 - 24, y0 + 160, top_x0 + 30, tie_y - 60, top_x1 - 70, tie_y)
            p.cubicTo(top_x1 - 60, tie_y + 90, top_x1 - 90, 700, top_x1 - 110, 800)
            p.lineTo(top_x1 + 10, 800)
        p.close()
        c.drawPath(p, paint(hx("#000000", 0.45), blur=12))
        c.save(); c.clipPath(p, doAntiAlias=True)
        cx0 = min(top_x0, top_x1) - 20
        cols, pos = [], []
        for k in range(9):
            cols.append(hx("#1f4a3a") if k % 2 == 0 else hx("#2f6a52")); pos.append(k / 8)
        c.drawRect(rect(cx0, y0 - 70, 170, 900), paint(shader=lin(cx0, 0, cx0 + 170, 0, cols, pos)))
        c.restore()
        # tie-back
        tx = top_x0 + 70 if side < 0 else top_x1 - 70
        c.drawRoundRect(rect(tx - 34, tie_y - 6, 68, 16), 8, 8, paint(hx("#c9a457")))


def draw_lantern(c):
    lx, ly = LANTERN
    base_y = GLASS[3] + 14
    c.drawRect(rect(lx - 26, base_y - 8, 52, 8), paint(hx("#1c1a18")))
    c.drawRect(rect(lx - 22, base_y - 74, 44, 66), paint(hx("#f2d9a8", 0.18)))
    for xx in (lx - 22, lx + 18):
        c.drawRect(rect(xx, base_y - 74, 4, 66), paint(hx("#1c1a18")))
    tri = path([(lx - 28, base_y - 74), (lx, base_y - 98), (lx + 28, base_y - 74)])
    c.drawPath(tri, paint(hx("#1c1a18")))
    c.drawCircle(lx, base_y - 104, 6, paint(hx("#1c1a18"), stroke=2.5))
    c.drawRect(rect(lx - 7, base_y - 40, 14, 32), paint(hx("#efe4cf")))


def draw_fireplace(c):
    fx0, fy0, fx1, fy1 = FIREBOX
    # shadow behind the whole unit
    c.drawRect(rect(590, 340, 740, 590), paint(hx("#000000", 0.5), blur=22))
    # brick surround
    c.drawRect(rect(700, 430, 520, 456), paint(hx("#7a3a26")))
    for row, y in enumerate(range(430, 886, 22)):
        off = 0 if row % 2 == 0 else 26
        for x in range(700 - off, 1220, 52):
            col = jitter(hx("#8a4630"), 0.16)
            c.drawRect(rect(max(700, x + 2), y + 2, min(48, 1218 - max(700, x + 2)), 18), paint(col))
    # painted wood mantel: pilasters + frieze
    cream = hx("#e6dccb")
    for x in (614, 1222):
        c.drawRect(rect(x, 362, 84, 545), paint(shader=lin(x, 0, x + 84, 0, [hx("#d8cdb9"), cream, hx("#c7bba5")], [0, 0.45, 1])))
        for k in range(3):
            c.drawRoundRect(rect(x + 18 + k * 18, 410, 8, 440), 4, 4, paint(hx("#b7aa93")))
        c.drawRect(rect(x - 8, 880, 100, 24), paint(hx("#d2c6b0")))
        c.drawRect(rect(x - 6, 362, 96, 22), paint(hx("#d2c6b0")))
    c.drawRect(rect(614, 362, 692, 70), paint(shader=lin(0, 362, 0, 432, [cream, hx("#cfc3ad")])))
    c.drawRect(rect(760, 380, 400, 34), paint(hx("#cdbfa6"), stroke=3))
    c.drawRect(rect(698, 430, 524, 8), paint(hx("#3a1d10", 0.55), blur=4))
    # firebox opening with a soft arch
    op = skia.Path()
    op.moveTo(fx0, fy1)
    op.lineTo(fx0, fy0 + 40)
    op.quadTo((fx0 + fx1) / 2, fy0 - 34, fx1, fy0 + 40)
    op.lineTo(fx1, fy1)
    op.close()
    c.drawPath(op, paint(hx("#1a0c07")))
    c.save(); c.clipPath(op, doAntiAlias=True)
    # back wall (smaller rectangle) + side walls in perspective
    bx0, bx1, by0 = 838, 1082, fy0 + 20
    c.drawRect(rect(fx0, fy0 - 40, fx1 - fx0, fy1 - fy0 + 40), paint(hx("#3a1a10")))
    for row, y in enumerate(range(int(by0), fy1, 18)):
        off = 0 if row % 2 else 20
        for x in range(bx0 - off, bx1, 40):
            col = jitter(hx("#5a2a1a"), 0.2)
            c.drawRect(rect(max(bx0, x + 2), y + 2, min(36, bx1 - 2 - max(bx0, x + 2)), 14), paint(col))
    lw = path([(fx0, fy0 - 40), (bx0, by0), (bx0, fy1 - 30), (fx0, fy1)])
    rw = path([(fx1, fy0 - 40), (bx1, by0), (bx1, fy1 - 30), (fx1, fy1)])
    c.drawPath(lw, paint(hx("#2a120a")))
    c.drawPath(rw, paint(hx("#2a120a")))
    for k in range(10):
        y = by0 + k * 30
        c.drawLine(fx0, y - 30 + k * 6, bx0, y, paint(hx("#160805", 0.6), stroke=2))
        c.drawLine(fx1, y - 30 + k * 6, bx1, y, paint(hx("#160805", 0.6), stroke=2))
    floorp = path([(fx0, fy1), (bx0, fy1 - 30), (bx1, fy1 - 30), (fx1, fy1)])
    c.drawPath(floorp, paint(hx("#1c0d08")))
    # soot towards the top
    c.drawRect(rect(fx0, fy0 - 40, fx1 - fx0, 200), paint(shader=lin(0, fy0 - 40, 0, fy0 + 160, [hx("#050202", 0.95), hx("#050202", 0)])))
    c.restore()
    c.drawPath(op, paint(hx("#2a160c"), stroke=6))
    # hearth slab
    c.drawRect(rect(574, 884, 772, 26), paint(shader=lin(0, 884, 0, 910, [hx("#b9ab96"), hx("#8f826f")])))
    c.drawRect(rect(574, 910, 772, 22), paint(hx("#6f6455")))
    c.drawRect(rect(574, 930, 772, 10), paint(hx("#120804", 0.6), blur=6))
    # mantel shelf
    c.drawRect(rect(560, MANTEL_Y + 34, 800, 14), paint(hx("#120804", 0.55), blur=8))
    c.drawRect(rect(566, MANTEL_Y, 788, 12), paint(shader=lin(0, MANTEL_Y, 0, MANTEL_Y + 12, [hx("#f0e8da"), hx("#ddd2c0")])))
    c.drawRect(rect(566, MANTEL_Y + 12, 788, 26), paint(shader=lin(0, MANTEL_Y + 12, 0, MANTEL_Y + 38, [hx("#d8ccb7"), hx("#bdb09a")])))


def draw_candle_bodies(c):
    for (x, wick_y, k) in CANDLES:
        h = MANTEL_Y - wick_y - 6
        w = 30 if k == 1.0 else 26
        c.drawRect(rect(x - w / 2 - 4, MANTEL_Y - 4, w + 8, 6), paint(hx("#000000", 0.35), blur=3))
        c.drawRoundRect(rect(x - w / 2, wick_y + 6, w, h), 4, 4, paint(shader=lin(x - w / 2, 0, x + w / 2, 0, [hx("#e8dcc4"), hx("#f6efe0"), hx("#d6c7aa")], [0, 0.4, 1])))
        c.drawOval(rect(x - w / 2, wick_y + 2, w, 9), paint(hx("#f8f2e6")))
        c.drawLine(x, wick_y + 7, x, wick_y - 2, paint(hx("#1a1310"), stroke=2))


def greenery_strand(c, pts, thick, n_per_seg=26, dark="#1a3a25", light="#3c6b45"):
    """Pine garland along a polyline: lots of short needle strokes."""
    for i in range(len(pts) - 1):
        (xa, ya), (xb, yb) = pts[i], pts[i + 1]
        for j in range(n_per_seg):
            t = RNG.uniform(0, 1)
            x = xa + (xb - xa) * t + RNG.normal(0, thick * 0.25)
            y = ya + (yb - ya) * t + RNG.normal(0, thick * 0.25)
            ang = RNG.uniform(0, 2 * math.pi)
            L = RNG.uniform(thick * 0.4, thick * 0.9)
            col = mix(hx(dark), hx(light), RNG.uniform(0, 1))
            c.drawLine(x, y, x + L * math.cos(ang), y + L * math.sin(ang), paint(col, stroke=RNG.uniform(2.0, 3.6)))


def catenary(xa, ya, xb, yb, sag, n):
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append((xa + (xb - xa) * t, ya + (yb - ya) * t + sag * 4 * t * (1 - t)))
    return pts


GARLAND_PATH = []
def draw_garland(c):
    global GARLAND_PATH
    swags = [(566, MANTEL_Y + 18, 760, MANTEL_Y + 18, 30), (760, MANTEL_Y + 18, 960, MANTEL_Y + 18, 34),
             (960, MANTEL_Y + 18, 1160, MANTEL_Y + 18, 34), (1160, MANTEL_Y + 18, 1354, MANTEL_Y + 18, 30)]
    pts = []
    for (xa, ya, xb, yb, sag) in swags:
        seg = catenary(xa, ya, xb, yb, sag, 16)
        pts.extend(seg if not pts else seg[1:])
    # base along the shelf top
    shelf = [(566 + k * 30, MANTEL_Y - 2 + RNG.normal(0, 2)) for k in range(27)]
    c.drawRect(rect(566, MANTEL_Y - 16, 788, 30), paint(hx("#000000", 0.25), blur=10))
    greenery_strand(c, shelf, 30, 30)
    greenery_strand(c, pts, 26, 22)
    # ends hanging down the pilasters
    for x in (582, 1338):
        drop = [(x, MANTEL_Y + 10 + k * 18) for k in range(9)]
        greenery_strand(c, drop, 22, 18)
    # berries + little bows
    for (bx, by) in [(760, MANTEL_Y + 22), (960, MANTEL_Y + 22), (1160, MANTEL_Y + 22)]:
        for k in range(5):
            c.drawCircle(bx + RNG.normal(0, 8), by + RNG.normal(4, 5), 4.5, paint(hx("#b8231d")))
        bow(c, bx, by - 4, 1.0)
    GARLAND_PATH = pts


def bow(c, x, y, s):
    red = hx("#b3241f")
    l = skia.Path(); l.moveTo(x, y); l.cubicTo(x - 30 * s, y - 22 * s, x - 34 * s, y + 14 * s, x, y); l.close()
    r = skia.Path(); r.moveTo(x, y); r.cubicTo(x + 30 * s, y - 22 * s, x + 34 * s, y + 14 * s, x, y); r.close()
    c.drawPath(l, paint(red)); c.drawPath(r, paint(red))
    c.drawLine(x, y, x - 14 * s, y + 30 * s, paint(red, stroke=7 * s))
    c.drawLine(x, y, x + 12 * s, y + 32 * s, paint(red, stroke=7 * s))
    c.drawCircle(x, y, 6 * s, paint(hx("#8e1814")))


WREATH = (960, 196, 98, 60)
def draw_wreath(c):
    cx, cy, ro, ri = WREATH
    c.drawCircle(cx + 4, cy + 10, ro + 6, paint(hx("#000000", 0.4), blur=14))
    rm = (ro + ri) / 2
    for _ in range(1400):
        a = RNG.uniform(0, 2 * math.pi)
        r = rm + RNG.normal(0, (ro - ri) * 0.22)
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        ang = a + math.pi / 2 + RNG.normal(0, 0.9)
        L = RNG.uniform(10, 22)
        col = mix(hx("#16331f"), hx("#3f7048"), RNG.uniform(0, 1))
        c.drawLine(x, y, x + L * math.cos(ang), y + L * math.sin(ang), paint(col, stroke=RNG.uniform(2.2, 3.8)))
    for _ in range(26):
        a = RNG.uniform(0, 2 * math.pi)
        r = rm + RNG.normal(0, 8)
        c.drawCircle(cx + r * math.cos(a), cy + r * math.sin(a), 5, paint(hx("#b8231d")))
    for _ in range(9):
        a = RNG.uniform(0, 2 * math.pi)
        r = rm + RNG.normal(0, 6)
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        c.drawOval(rect(x - 7, y - 9, 14, 18), paint(hx("#6b4a2a")))
    bow(c, cx, cy + ro - 14, 1.5)
    c.drawLine(cx, 40, cx, cy - ro + 6, paint(hx("#b3241f"), stroke=5))


STOCKINGS = [(700, "#a92a22", "#f1ebe0", 1), (850, "#2c5a43", "#f1ebe0", 1), (1070, "#e7dcc6", "#a92a22", -1), (1220, "#8c2a24", "#efe6d2", -1)]
def stocking_path(L):
    p = skia.Path()
    p.moveTo(-28, 0)
    p.lineTo(-28, L - 52)
    p.cubicTo(-28, L - 6, -6, L + 8, 30, L + 4)
    p.cubicTo(60, L + 2, 86, L - 8, 86, L - 30)
    p.cubicTo(86, L - 50, 62, L - 58, 42, L - 58)
    p.cubicTo(32, L - 58, 28, L - 64, 28, L - 76)
    p.lineTo(28, 0)
    p.close()
    return p


def draw_stockings(c):
    for i, (x, body, cuff, toe) in enumerate(STOCKINGS):
        top = MANTEL_Y + 40
        L = 150 + (i % 2) * 16
        c.save()
        c.translate(x, top)
        if toe < 0:
            c.scale(-1, 1)
        p = stocking_path(L)
        c.save(); c.translate(5, 7); c.drawPath(p, paint(hx("#000000", 0.45), blur=9)); c.restore()
        c.drawPath(p, paint(shader=lin(-28, 0, 86, 0, [mix(hx(body), hx("#ffffff"), 0.08), hx(body), mix(hx(body), hx("#000000"), 0.3)], [0, 0.35, 1])))
        c.save(); c.clipPath(p, doAntiAlias=True)
        if i == 3:   # plaid
            for xx in range(-40, 100, 22):
                c.drawRect(rect(xx, 0, 9, L + 20), paint(hx("#1e3a2c", 0.55)))
                c.drawRect(rect(xx + 14, 0, 2, L + 20), paint(hx("#e1c27a", 0.55)))
            for yy in range(10, L + 20, 22):
                c.drawRect(rect(-40, yy, 140, 9), paint(hx("#1e3a2c", 0.55)))
                c.drawRect(rect(-40, yy + 14, 140, 2), paint(hx("#e1c27a", 0.55)))
        elif i == 2:   # cream knit with a red band + little stars
            for yy in range(40, L - 70, 26):
                c.drawRect(rect(-40, yy, 140, 7), paint(hx("#a92a22", 0.85)))
            for k in range(4):
                c.drawCircle(-10 + (k % 2) * 22, 58 + k * 22, 3.2, paint(hx("#2c5a43")))
        else:
            for yy in range(46, L + 20, 13):
                c.drawLine(-40, yy, 100, yy, paint(hx("#ffffff", 0.07), stroke=3))
            for k in range(3):
                sx, sy = -6 + k * 9, 64 + k * 26
                c.drawCircle(sx, sy, 3.4, paint(hx(cuff, 0.9)))
        c.drawCircle(-24, L - 6, 30, paint(hx(cuff, 0.92)))
        c.drawCircle(88, L - 30, 31, paint(hx(cuff, 0.92)))
        c.restore()
        # fluffy cuff
        c.drawRoundRect(rect(-36, -4, 72, 40), 12, 12, paint(shader=lin(0, -4, 0, 36, [hx(cuff), mix(hx(cuff), hx("#000000"), 0.16)])))
        for k in range(13):
            c.drawCircle(-32 + k * 5.4, 34 + RNG.uniform(-1.5, 1.5), 4.5, paint(mix(hx(cuff), hx("#000000"), 0.10)))
        for k in range(6):
            c.drawCircle(-24 + k * 10, 4 + RNG.uniform(-1, 1), 5, paint(mix(hx(cuff), hx("#ffffff"), 0.15)))
        c.restore()
        c.drawLine(x, top - 14, x, top + 2, paint(hx("#c9a457"), stroke=3.5))
        c.drawCircle(x, top - 16, 4, paint(hx("#c9a457"), stroke=2.5))


ORN_COLORS = ["#b3241f", "#d6a443", "#e9e1cf", "#1f7f86", "#8c1c3b", "#3f6f4a"]
def tree_halfwidth(y):
    t = (y - TREE["top"]) / (TREE["base"] - TREE["top"])
    return TREE["hw"] * max(0.0, t) ** 0.92


def draw_tree(c):
    cx, top, base = TREE["cx"], TREE["top"], TREE["base"]
    c.drawOval(rect(cx - 260, base - 24, 520, 70), paint(hx("#000000", 0.5), blur=16))
    # trunk + skirt
    c.drawRect(rect(cx - 14, base - 30, 28, 56), paint(hx("#3a2414")))
    sk = skia.Path(); sk.addOval(rect(cx - 170, base + 6, 340, 50))
    c.drawPath(sk, paint(shader=rad(cx, base + 31, 170, [hx("#9c2a24"), hx("#6e1a17")], sy=0.16)))
    c.drawOval(rect(cx - 170, base + 6, 340, 50), paint(hx("#e6d9bf", 0.8), stroke=3))
    # tiers, back to front
    tiers = 8
    for tier in range(tiers):
        f0 = tier / tiers
        y_top = top + (base - top) * (f0 * 0.93)
        y_bot = top + (base - top) * min(1.0, (f0 + 1.3 / tiers))
        hw_b = tree_halfwidth(y_bot) * 1.02
        sil = skia.Path()
        sil.moveTo(cx, y_top - 6)
        n = 9
        pts = []
        for k in range(n + 1):
            t = k / n
            px = cx - hw_b + 2 * hw_b * t
            py = y_bot - 10 * math.sin(math.pi * t) + RNG.normal(0, 3)
            pts.append((px, py))
        sil.lineTo(*pts[0])
        for k in range(1, n + 1):
            mxp = (pts[k - 1][0] + pts[k][0]) / 2
            sil.quadTo(mxp, pts[k][1] + 18, pts[k][0], pts[k][1])
        sil.close()
        c.drawPath(sil, paint(hx("#0f2216")))
        c.save(); c.clipPath(sil, doAntiAlias=True)
        cnt = int(1400 * (0.35 + f0))
        for _ in range(cnt):
            yy = RNG.uniform(y_top, y_bot + 14)
            hw = tree_halfwidth(yy) * 1.04
            xx = cx + RNG.uniform(-hw, hw)
            side = (xx - cx) / max(hw, 1)
            ang = math.pi / 2 + side * 1.1 + RNG.normal(0, 0.35)
            L = RNG.uniform(10, 26)
            depth = RNG.uniform(0, 1)
            col = mix(hx("#123020"), hx("#477d50"), depth * (0.55 + 0.45 * (1 - abs(side))))
            c.drawLine(xx, yy, xx + L * math.cos(ang) * 0.9, yy + L * math.sin(ang) * 0.5,
                       paint(col, stroke=RNG.uniform(2.0, 3.4)))
        # inner shadow toward the trunk line
        c.drawRect(rect(cx - 40, y_top, 80, y_bot - y_top), paint(hx("#06120a", 0.35), blur=30))
        c.restore()
    # gold bead garland swags
    for k in range(5):
        y = top + 150 + k * 150
        hw = tree_halfwidth(y + 40)
        pts = catenary(cx - hw * 0.92, y, cx + hw * 0.92, y + 40, 26, 30)
        for i, (px, py) in enumerate(pts):
            if i % 1 == 0:
                c.drawCircle(px, py, 2.6, paint(hx("#e1bb62", 0.9)))
    # ornaments
    placed = []
    for _ in range(36):
        for _try in range(30):
            y = RNG.uniform(top + 120, base - 50)
            hw = tree_halfwidth(y) * 0.86
            x = cx + RNG.uniform(-hw, hw)
            if all((x - a) ** 2 + (y - b) ** 2 > 52 ** 2 for (a, b) in placed):
                break
        placed.append((x, y))
        r = RNG.uniform(9, 14)
        col = hx(ORN_COLORS[RNG.integers(0, len(ORN_COLORS))])
        c.drawLine(x, y - r - 6, x, y - r, paint(hx("#c9a457"), stroke=1.5))
        c.drawCircle(x + 2, y + 3, r, paint(hx("#000000", 0.4), blur=3))
        c.drawCircle(x, y, r, paint(shader=rad(x - r * 0.35, y - r * 0.35, r * 1.5, [mix(col, hx("#ffffff"), 0.45), col, mix(col, hx("#000000"), 0.55)], [0, 0.35, 1])))
        c.drawRect(rect(x - 3, y - r - 3, 6, 4), paint(hx("#c9a457")))
    # star body (glow is animated)
    sx, sy = cx, top - 6
    star = skia.Path()
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        rr = 34 if k % 2 == 0 else 14
        (star.moveTo if k == 0 else star.lineTo)(sx + rr * math.cos(a), sy + rr * math.sin(a))
    star.close()
    c.drawPath(star, paint(shader=rad(sx - 6, sy - 6, 40, [hx("#fff3c6"), hx("#e6b84c"), hx("#a8741f")], [0, 0.45, 1])))


def draw_presents(c):
    boxes = [(120, 902, 120, 74, "#a92a22", "#e3c26a"), (226, 924, 92, 56, "#e9e1cf", "#1f7f86"),
             (330, 896, 110, 84, "#2c5a43", "#c33a2c"), (430, 930, 84, 48, "#d2a24a", "#a92a22"),
             (40, 946, 90, 40, "#1f6f75", "#efe6d2")]
    for (x, y, w, h, body, rib) in boxes:
        c.drawRect(rect(x + 6, y + h - 6, w, 14), paint(hx("#000000", 0.45), blur=8))
        c.drawRect(rect(x, y, w, h), paint(shader=lin(x, 0, x + w, 0, [hx(body), mix(hx(body), hx("#000000"), 0.25)])))
        c.drawRect(rect(x - 3, y - 8, w + 6, 12), paint(mix(hx(body), hx("#ffffff"), 0.12)))
        c.drawRect(rect(x + w / 2 - 6, y - 8, 12, h + 8), paint(hx(rib)))
        c.drawRect(rect(x, y + h / 2 - 5, w, 10), paint(hx(rib)))
        bowc = hx(rib)
        lp = skia.Path(); lp.moveTo(x + w / 2, y - 8); lp.cubicTo(x + w / 2 - 30, y - 36, x + w / 2 - 34, y - 2, x + w / 2, y - 8); lp.close()
        rp = skia.Path(); rp.moveTo(x + w / 2, y - 8); rp.cubicTo(x + w / 2 + 30, y - 36, x + w / 2 + 34, y - 2, x + w / 2, y - 8); rp.close()
        c.drawPath(lp, paint(bowc)); c.drawPath(rp, paint(bowc))


def draw_table_and_mug(c):
    tx, ty = 1440, 838
    c.drawOval(rect(tx - 80, 930, 160, 26), paint(hx("#000000", 0.45), blur=8))
    c.drawRect(rect(tx - 9, ty + 12, 18, 106), paint(shader=lin(tx - 9, 0, tx + 9, 0, [hx("#3a2214"), hx("#6a4428"), hx("#2a170d")])))
    leg = path([(tx - 9, ty + 108), (tx - 56, ty + 120), (tx - 52, ty + 124), (tx, ty + 116), (tx + 52, ty + 124), (tx + 56, ty + 120), (tx + 9, ty + 108)])
    c.drawPath(leg, paint(hx("#3a2214")))
    c.drawOval(rect(tx - 80, ty - 2, 160, 34), paint(hx("#2a170d")))
    c.drawOval(rect(tx - 80, ty - 10, 160, 34), paint(shader=lin(0, ty - 10, 0, ty + 24, [hx("#7a4e2e"), hx("#4a2c18")])))
    # book
    c.drawRect(rect(tx - 64, ty - 6, 70, 12), paint(hx("#2c4a3a")))
    c.drawRect(rect(tx - 60, ty - 4, 64, 4), paint(hx("#efe6d2")))
    # mug
    mx, my = MUG
    c.drawOval(rect(mx - 26, ty - 2, 52, 12), paint(hx("#000000", 0.4), blur=4))
    c.drawRoundRect(rect(mx - 22, my + 6, 44, 46), 8, 8, paint(shader=lin(mx - 22, 0, mx + 22, 0, [hx("#c4362c"), hx("#e05046"), hx("#8e2019")], [0, 0.35, 1])))
    c.drawCircle(mx + 26, my + 26, 12, paint(hx("#b02c24"), stroke=6))
    c.drawOval(rect(mx - 22, my, 44, 14), paint(hx("#efe6d2")))
    c.drawOval(rect(mx - 18, my + 3, 36, 9), paint(hx("#5a3220")))
    for k in range(3):
        c.drawCircle(mx - 8 + k * 8, my + 5, 4, paint(hx("#f6efe4")))


def draw_armchair(c):
    # wing chair seen from behind-right, facing the fire
    body = hx("#6b4a2c")
    c.drawOval(rect(1520, 1036, 420, 50), paint(hx("#000000", 0.55), blur=14))
    back = skia.Path()
    back.moveTo(1640, 1050)
    back.cubicTo(1600, 900, 1600, 760, 1660, 700)
    back.cubicTo(1720, 650, 1860, 650, 1920, 680)
    back.lineTo(1920, 1050); back.close()
    c.drawPath(back, paint(shader=lin(1600, 0, 1920, 0, [hx("#8a6440"), hx("#ad8154"), hx("#6a4a2c")], [0, 0.4, 1])))
    c.drawPath(back, paint(hx("#f0c28a", 0.55), stroke=4))
    wing = skia.Path()
    wing.moveTo(1610, 820)
    wing.cubicTo(1570, 760, 1590, 700, 1660, 704)
    wing.cubicTo(1680, 760, 1670, 820, 1650, 860)
    wing.close()
    c.drawPath(wing, paint(shader=lin(1580, 0, 1670, 0, [hx("#a87c50"), hx("#7a5634")])))
    c.drawPath(wing, paint(hx("#f0c28a", 0.5), stroke=3))
    arm = skia.Path()
    arm.moveTo(1560, 1050)
    arm.lineTo(1556, 900)
    arm.cubicTo(1556, 860, 1600, 850, 1640, 860)
    arm.lineTo(1700, 870); arm.lineTo(1700, 1050); arm.close()
    c.drawPath(arm, paint(shader=lin(0, 850, 0, 1050, [hx("#a07650"), hx("#6a4a2c")])))
    c.drawOval(rect(1540, 852, 110, 52), paint(shader=lin(0, 852, 0, 904, [hx("#c0956a"), hx("#7a5634")])))
    c.drawArc(rect(1540, 852, 110, 52), 150, 120, False, paint(hx("#f6d2a0", 0.6), stroke=3))
    # buttons / piping
    for k in range(4):
        c.drawCircle(1720 + k * 50, 760 + (k % 2) * 40, 4, paint(hx("#3a2414")))
    c.drawLine(1560, 1048, 1920, 1048, paint(hx("#2a170d"), stroke=6))
    # plaid throw over the back
    th = skia.Path()
    th.moveTo(1690, 690)
    th.cubicTo(1760, 660, 1860, 662, 1920, 690)
    th.lineTo(1920, 900)
    th.cubicTo(1880, 920, 1840, 880, 1800, 910)
    th.cubicTo(1770, 930, 1730, 880, 1700, 900)
    th.cubicTo(1660, 820, 1660, 740, 1690, 690)
    th.close()
    c.drawPath(th, paint(hx("#000000", 0.4), blur=8))
    c.save(); c.clipPath(th, doAntiAlias=True)
    c.drawRect(rect(1640, 640, 300, 320), paint(hx("#9c2a24")))
    for x in range(1640, 1940, 46):
        c.drawRect(rect(x, 640, 16, 320), paint(hx("#2a3f33", 0.55)))
        c.drawRect(rect(x + 26, 640, 3, 320), paint(hx("#e1c27a", 0.6)))
    for y in range(640, 960, 46):
        c.drawRect(rect(1640, y, 300, 16), paint(hx("#2a3f33", 0.55)))
        c.drawRect(rect(1640, y + 26, 300, 3), paint(hx("#e1c27a", 0.6)))
    c.drawRect(rect(1640, 640, 300, 320), paint(shader=lin(1680, 0, 1920, 0, [hx("#000000", 0.0), hx("#000000", 0.35)])))
    c.restore()
    for x in range(1706, 1910, 8):
        yb = 900 + 14 * math.sin((x - 1700) / 30)
        c.drawLine(x, yb, x - 1, yb + 12, paint(hx("#9c2a24"), stroke=2))


def draw_cat(c):
    """Sleeping ginger cat, curled, on its own surface (crop coordinates)."""
    ox, oy = CAT_BOX[0], CAT_BOX[1]
    cx, cy = 1318 - ox, 992 - oy
    fur = hx("#c8732f")
    dark = hx("#8f4a1c")
    c.drawOval(rect(cx - 104, cy + 20, 212, 40), paint(hx("#000000", 0.5), blur=10))
    body = skia.Path(); body.addOval(rect(cx - 96, cy - 44, 192, 92))
    c.drawPath(body, paint(shader=rad(cx + 20, cy - 30, 140, [hx("#e19a52"), fur, dark], [0, 0.5, 1])))
    c.save(); c.clipPath(body, doAntiAlias=True)
    for k in range(7):
        a0 = -0.9 + k * 0.32
        x = cx + 30 + 70 * math.cos(a0 + math.pi / 2)
        c.drawArc(rect(cx - 40 + k * 14, cy - 60, 90, 120), 200, 70, False, paint(hx("#8f4a1c", 0.55), stroke=6))
    c.restore()
    # head tucked at the left, resting on the paws
    hxp, hyp = cx - 78, cy + 4
    c.drawOval(rect(hxp - 40, hyp - 30, 82, 62), paint(shader=rad(hxp + 6, hyp - 14, 70, [hx("#e8a35c"), fur, dark], [0, 0.55, 1])))
    for (ex, flip) in [(hxp - 26, -1), (hxp + 8, 1)]:
        ear = path([(ex - 12, hyp - 18), (ex + flip * 2 - 4, hyp - 46), (ex + 14, hyp - 22)])
        c.drawPath(ear, paint(fur))
        inner = path([(ex - 6, hyp - 20), (ex + flip * 2 - 3, hyp - 38), (ex + 8, hyp - 22)])
        c.drawPath(inner, paint(hx("#e8a49a", 0.8)))
    for (ex) in (hxp - 18, hxp + 6):
        c.drawArc(rect(ex - 9, hyp - 4, 18, 12), 20, 140, False, paint(hx("#3a1d0c"), stroke=2.5))
    c.drawCircle(hxp - 6, hyp + 12, 3.2, paint(hx("#c9706a")))
    # paws
    c.drawOval(rect(hxp - 20, hyp + 18, 46, 20), paint(hx("#f0d2ac")))
    # tail wrapping around the front
    tail = skia.Path()
    tail.moveTo(cx + 88, cy + 10)
    tail.cubicTo(cx + 110, cy + 60, cx - 20, cy + 70, cx - 70, cy + 44)
    c.drawPath(tail, paint(dark, stroke=24))
    c.drawPath(tail, paint(fur, stroke=17))
    c.drawCircle(cx - 70, cy + 44, 9, paint(hx("#f0d2ac")))


def draw_logs(c):
    fx0, fy0, fx1, fy1 = FIREBOX
    # grate
    for x in range(820, 1110, 26):
        c.drawLine(x, 872, x + 6, 840, paint(hx("#0e0b0a"), stroke=6))
    c.drawRect(rect(808, 866, 304, 10), paint(hx("#0e0b0a")))
    c.drawRect(rect(812, 840, 296, 7), paint(hx("#141010")))
    for x in (812, 1100):
        c.drawRect(rect(x - 8, 826, 16, 52), paint(hx("#0e0b0a")))
        c.drawCircle(x, 822, 10, paint(hx("#1a1412")))
    def log(x0, y0, x1, y1, r, bark):
        ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
        L = math.hypot(x1 - x0, y1 - y0)
        c.save(); c.translate(x0, y0); c.rotate(ang)
        c.drawRoundRect(rect(0, -r, L, 2 * r), r, r, paint(shader=lin(0, -r, 0, r, [mix(hx(bark), hx("#000000"), 0.1), hx(bark), mix(hx(bark), hx("#000000"), 0.65)], [0, 0.35, 1])))
        for k in range(14):
            yy = RNG.uniform(-r * 0.8, r * 0.8)
            xx = RNG.uniform(10, L - 40)
            c.drawLine(xx, yy, xx + RNG.uniform(20, 60), yy + RNG.normal(0, 2), paint(hx("#120a06", 0.6), stroke=2))
        c.drawOval(rect(L - r * 0.8, -r, r * 1.5, 2 * r), paint(hx("#b08a5e")))
        for k in range(3):
            c.drawOval(rect(L - r * 0.6 + k * 4, -r * (0.75 - k * 0.2), r * (1.1 - k * 0.3), 2 * r * (0.75 - k * 0.2)), paint(hx("#7a5634", 0.8), stroke=2))
        c.restore()
    log(830, 852, 1060, 846, 24, "#4a3020")
    log(880, 832, 1110, 838, 22, "#3e2818")
    log(860, 824, 1040, 780, 18, "#55382a")


def draw_ember_mask(c):
    # thin glowing cracks along the logs (drawn white; used as a mask)
    for _ in range(46):
        x = RNG.uniform(840, 1090)
        y = RNG.uniform(818, 870)
        L = RNG.uniform(10, 34)
        c.drawLine(x, y, x + L, y + RNG.normal(0, 3), paint(hx("#ffffff", RNG.uniform(0.5, 1.0)), stroke=RNG.uniform(1.5, 3.0)))
    c.drawRect(rect(815, 866, 290, 16), paint(hx("#ffffff", 0.9), blur=6))
    for _ in range(60):
        c.drawCircle(RNG.uniform(820, 1100), RNG.uniform(870, 884), RNG.uniform(2, 5), paint(hx("#ffffff", RNG.uniform(0.4, 1))))


# ================================================================ light bulbs
BULB_COLORS = {
    "warm": (1.0, 0.80, 0.52), "amber": (1.0, 0.56, 0.16), "red": (1.0, 0.22, 0.14),
    "green": (0.38, 1.0, 0.42), "blue": (0.42, 0.60, 1.0), "pink": (1.0, 0.45, 0.6),
}

def make_bulbs():
    bulbs = []
    cx, top, base = TREE["cx"], TREE["top"], TREE["base"]
    order = ["warm", "red", "green", "amber", "blue", "warm", "pink", "green", "red", "amber"]
    k = 0
    for strand in range(3):
        phase = strand * 2.1
        turns = 7.5
        for i in range(70):
            s = (i + 0.5) / 70
            y = top + 40 + s * (base - top - 70)
            th = s * turns * 2 * math.pi + phase
            hw = tree_halfwidth(y) * 0.95
            x = cx + hw * math.sin(th)
            depth = math.cos(th)
            if depth < -0.15:
                continue
            y += 18 * depth * 0.4
            col = order[k % len(order)]; k += 1
            bulbs.append(dict(x=x, y=y, c=BULB_COLORS[col], r=12 + 6 * max(depth, 0), base=0.55 + 0.45 * max(depth, 0), grp="tree"))
    for (px, py) in GARLAND_PATH[2::3]:
        bulbs.append(dict(x=px, y=py + 6, c=BULB_COLORS["warm"], r=11, base=0.8, grp="garland"))
    wx, wy, ro, ri = WREATH
    for i in range(14):
        a = i / 14 * 2 * math.pi + 0.2
        r = (ro + ri) / 2 + (8 if i % 2 else -6)
        bulbs.append(dict(x=wx + r * math.cos(a), y=wy + r * math.sin(a), c=BULB_COLORS["warm"], r=10, base=0.8, grp="wreath"))
    rng = np.random.default_rng(7)
    for b in bulbs:
        b["n"] = int(rng.integers(1, 5))           # slow breathing cycles per loop
        b["ph"] = float(rng.uniform(0, 2 * math.pi))
        b["sparkle"] = bool(rng.uniform() < 0.14) and b["grp"] == "tree"
        b["sn"] = int(rng.integers(9, 22))         # sparkle cycles per loop
        b["sph"] = float(rng.uniform(0, 2 * math.pi))
    return bulbs


# ================================================================ light maps
def light_maps():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    amb = np.empty((H, W, 3), np.float32)
    amb[..., 0], amb[..., 1], amb[..., 2] = 0.20, 0.20, 0.27
    d = np.hypot(xx - 1630, yy - 420)
    moon = 1.0 / (1.0 + (d / 330.0) ** 2)
    amb += moon[..., None] * np.array([0.10, 0.13, 0.22], np.float32)

    fire = np.zeros((H, W), np.float32)
    d = np.hypot((xx - 960) * 0.9, (yy - 760) * 1.15)
    fire += 1.25 / (1.0 + (d / 380.0) ** 2)
    pool = np.exp(-(((xx - 960) / 560.0) ** 2 + ((yy - 975) / 120.0) ** 2))
    fire += 0.55 * pool * (yy > 900)
    fx0, fy0, fx1, fy1 = FIREBOX
    inside = ((xx > fx0) & (xx < fx1) & (yy > fy0 - 60) & (yy < fy1)).astype(np.float32)
    inside *= np.clip((yy - (fy0 - 60)) / (fy1 - fy0 + 60), 0, 1) ** 0.7
    fire += 0.65 * inside
    # the shelf blocks direct light above it
    fire *= np.where(yy < MANTEL_Y + 30, 0.55, 1.0)
    # stockings + frieze sit right above the opening: they catch a lot of light
    fire += 0.25 * np.exp(-(((xx - 960) / 330.0) ** 2 + ((yy - 470) / 90.0) ** 2))
    fire_rgb = fire[..., None] * np.array([1.0, 0.58, 0.28], np.float32)

    tree = 0.55 * np.exp(-(((xx - TREE["cx"]) / 230.0) ** 2 + ((yy - 560) / 380.0) ** 2))
    tree += 0.18 * np.exp(-(((xx - 960) / 160.0) ** 2 + ((yy - 200) / 130.0) ** 2))   # wreath
    tree += 0.20 * np.exp(-(((xx - 960) / 420.0) ** 2 + ((yy - 350) / 50.0) ** 2))    # garland
    tree_rgb = tree[..., None] * np.array([1.0, 0.78, 0.55], np.float32)

    cand = np.zeros((H, W), np.float32)
    for (x, wy, k) in CANDLES:
        cand += 0.35 * k * np.exp(-(((xx - x) / 110.0) ** 2 + ((yy - wy) / 110.0) ** 2))
    lx, ly = LANTERN
    cand += 0.50 * np.exp(-(((xx - lx) / 170.0) ** 2 + ((yy - ly - 40) / 150.0) ** 2))
    cand_rgb = cand[..., None] * np.array([1.0, 0.72, 0.40], np.float32)
    return amb, fire_rgb, tree_rgb, cand_rgb


def build():
    room = skia.Surface(W, H)
    with room as c:
        c.clear(skia.Color4f(0, 0, 0, 0))
        draw_wall(c)
        draw_window(c)
        draw_curtains(c)
        draw_lantern(c)
        draw_floor(c)
        draw_rug(c)
        draw_fireplace(c)
        draw_wreath(c)
        draw_garland(c)
        draw_candle_bodies(c)
        draw_stockings(c)
        draw_tree(c)
        draw_presents(c)
        draw_table_and_mug(c)
        draw_armchair(c)
    logs = skia.Surface(W, H)
    with logs as c:
        c.clear(skia.Color4f(0, 0, 0, 0))
        draw_logs(c)
    ember = skia.Surface(W, H)
    with ember as c:
        c.clear(skia.Color4f(0, 0, 0, 0))
        draw_ember_mask(c)
    cw, ch = CAT_BOX[2] - CAT_BOX[0], CAT_BOX[3] - CAT_BOX[1]
    cat = skia.Surface(cw, ch)
    with cat as c:
        c.clear(skia.Color4f(0, 0, 0, 0))
        draw_cat(c)
    out = dict(outside=draw_outside(), room=to_np(room), logs=to_np(logs), ember=to_np(ember)[..., 3], cat=to_np(cat))
    out["amb"], out["fire"], out["tree"], out["cand"] = light_maps()
    out["bulbs"] = make_bulbs()
    return out
