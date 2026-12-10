#!/usr/bin/env python3
"""Render the Jade holiday hearth loop.

  python3 render.py --still 12.5 out.png      one frame
  python3 render.py --video out.mp4           full seamless loop (T seconds)

Every moving part is periodic in T (integer cycles, wrapped spawn times,
noise that tiles in time), so frame N == frame 0 and the loop has no seam.
"""
import math
import subprocess
import sys
import time

import cv2
import numpy as np
from scipy.ndimage import map_coordinates

import scene as S

W, H = S.W, S.H
FPS = 30
T = 40.0
NF = int(FPS * T)
ROOM_EXP = 0.68
TAU = 2 * math.pi


# ---------------------------------------------------------------- periodic noise volume (tiles in t, y, x)
def periodic_noise(shape, beta, seed, kmax=None):
    rng = np.random.default_rng(seed)
    ks = [np.fft.fftfreq(n) * n for n in shape]
    KZ, KY, KX = np.meshgrid(*ks, indexing="ij")
    kk = np.sqrt(KX ** 2 + KY ** 2 + (KZ * 1.0) ** 2)
    kk[0, 0, 0] = 1.0
    amp = kk ** (-beta)
    amp[0, 0, 0] = 0.0
    if kmax:
        amp *= np.exp(-(kk / kmax) ** 4)
    spec = amp * np.exp(1j * rng.uniform(0, TAU, shape))
    n = np.real(np.fft.ifftn(spec))
    n /= n.std()
    return n.astype(np.float32)


def loop_wave(t, terms):
    """Sum of sines with integer cycles per loop -> periodic in T."""
    return sum(a * math.sin(TAU * m * t / T + p) for (a, m, p) in terms)


def gauss_sprite(r_glow, r_core=0.0, core_gain=0.0):
    R = int(math.ceil(r_glow * 2.6))
    yy, xx = np.mgrid[-R:R + 1, -R:R + 1].astype(np.float32)
    d2 = xx * xx + yy * yy
    s = np.exp(-d2 / (2 * (r_glow * 0.55) ** 2))
    if core_gain:
        s = s * 0.55 + core_gain * np.exp(-d2 / (2 * max(r_core, 0.6) ** 2))
    return s, R


def add_sprite(img, x, y, spr, R, rgb):
    xi, yi = int(round(x)), int(round(y))
    x0, y0, x1, y1 = xi - R, yi - R, xi + R + 1, yi + R + 1
    sx0, sy0 = max(0, -x0), max(0, -y0)
    x0c, y0c, x1c, y1c = max(0, x0), max(0, y0), min(img.shape[1], x1), min(img.shape[0], y1)
    if x1c <= x0c or y1c <= y0c:
        return
    sub = spr[sy0:sy0 + (y1c - y0c), sx0:sx0 + (x1c - x0c)]
    img[y0c:y1c, x0c:x1c] += sub[..., None] * np.asarray(rgb, np.float32)


def max_sprite(alpha, x, y, spr, R, a):
    xi, yi = int(round(x)), int(round(y))
    x0, y0, x1, y1 = xi - R, yi - R, xi + R + 1, yi + R + 1
    sx0, sy0 = max(0, -x0), max(0, -y0)
    x0c, y0c, x1c, y1c = max(0, x0), max(0, y0), min(alpha.shape[1], x1), min(alpha.shape[0], y1)
    if x1c <= x0c or y1c <= y0c:
        return
    sub = spr[sy0:sy0 + (y1c - y0c), sx0:sx0 + (x1c - x0c)] * a
    np.maximum(alpha[y0c:y1c, x0c:x1c], sub, out=alpha[y0c:y1c, x0c:x1c])


class Hearth:
    def __init__(self):
        t0 = time.time()
        L = S.build()
        print(f"scene built in {time.time() - t0:.1f}s", file=sys.stderr)
        room = L["room"]
        a = room[..., 3:4]
        pm = room[..., :3] * a
        self.P0 = (pm * L["amb"] + L["outside"] * (1 - a)).astype(np.float32)
        self.P1 = (pm * L["fire"]).astype(np.float32)
        self.P2 = (pm * L["tree"]).astype(np.float32)
        self.P3 = (pm * L["cand"]).astype(np.float32)
        self.inv_a = (1 - a[..., 0]).astype(np.float32)
        self.L = L
        self.bulbs = L["bulbs"]

        # firebox region for flames
        self.FR = (780, 500, 1140, 864)
        fx0, fy0, fx1, fy1 = self.FR
        self.gw, self.gh = 270, 273
        gy, gx = np.mgrid[0:self.gh, 0:self.gw].astype(np.float32)
        self.u = (gx + 0.5) / self.gw
        self.v = 1.0 - (gy + 0.5) / self.gh
        self.noise = periodic_noise((48, 64, 64), 1.35, 11, kmax=22)
        self.lownoise = periodic_noise((24, 16, 16), 2.0, 12)
        # opening mask (fire is hidden behind the surround above the arch)
        import skia
        s = skia.Surface(W, H)
        with s as c:
            c.clear(skia.Color4f(0, 0, 0, 0))
            ox0, oy0, ox1, oy1 = S.FIREBOX
            p = skia.Path(); p.moveTo(ox0 + 4, oy1); p.lineTo(ox0 + 4, oy0 + 44)
            p.quadTo((ox0 + ox1) / 2, oy0 - 26, ox1 - 4, oy0 + 44); p.lineTo(ox1 - 4, oy1); p.close()
            c.drawPath(p, S.paint(S.hx("#ffffff"), blur=2.0))
        self.open_mask = S.to_np(s)[fy0:fy1, fx0:fx1, 3]
        # fire palette
        stops = [(0.0, (0, 0, 0)), (0.12, (0.30, 0.03, 0.0)), (0.32, (0.85, 0.20, 0.02)),
                 (0.52, (1.0, 0.46, 0.06)), (0.72, (1.0, 0.72, 0.24)), (0.92, (1.0, 0.92, 0.62)), (1.25, (1.0, 0.98, 0.90))]
        xs = np.linspace(0, 1.25, 512)
        self.lut = np.stack([np.interp(xs, [s_[0] for s_ in stops], [s_[1][ch] for s_ in stops]) for ch in range(3)], -1).astype(np.float32)

        # logs
        lg = L["logs"]
        self.logs_a = lg[..., 3:4]
        self.logs_pm = lg[..., :3] * self.logs_a
        self.ember = L["ember"]
        # cat
        self.cat = L["cat"]
        cx0, cy0, cx1, cy1 = S.CAT_BOX
        self.cat_light = [m[cy0:cy1, cx0:cx1] for m in (L["amb"], L["fire"], L["tree"], L["cand"])]
        cpm = self.cat.copy(); cpm[..., :3] *= cpm[..., 3:4]
        self.cat_pm = cpm

        rng = np.random.default_rng(99)
        # sparks
        self.sparks = [dict(ph=rng.uniform(0, T), life=rng.uniform(0.9, 2.0), x=rng.uniform(870, 1050), y=rng.uniform(800, 836),
                            vy=rng.uniform(140, 260), dx=rng.uniform(-30, 30), w=rng.uniform(2, 5), wp=rng.uniform(0, TAU))
                       for _ in range(34)]
        # snow
        gx0, gy0, gx1, gy1 = S.GLASS
        self.snow = []
        for _ in range(300):
            z = rng.uniform(0, 1) ** 1.4
            self.snow.append(dict(x=rng.uniform(gx0 - 30, gx1 + 30), y=rng.uniform(0, 1), z=z,
                                  c=int(2 + round(z * 4)), m=int(rng.integers(1, 4)), amp=rng.uniform(4, 16) * (0.5 + z),
                                  ph=rng.uniform(0, TAU)))
        self.snow_spr = {}
        # steam
        self.steam = [dict(off=o, rate=r, ph=rng.uniform(0, TAU), m=m) for (o, r, m) in [(-8, 9, 2), (4, 10, 3), (12, 11, 1)]]
        # sprites
        self.spr_cache = {}
        self.star_spr = gauss_sprite(70)
        self.halo = gauss_sprite(46)
        self.spark_spr = gauss_sprite(4.0, 1.0, 2.0)
        self.steam_spr = {}
        # flicker waves (integer cycles)
        rr = np.random.default_rng(5)
        self.cand_waves = [[(rr.uniform(0.3, 1), int(m), rr.uniform(0, TAU)) for m in (37, 61, 97, 151)] for _ in range(6)]
        self.tongue = [(0.31, 0.12, 0.60, 5), (0.50, 0.15, 0.80, 3), (0.69, 0.12, 0.58, 7), (0.41, 0.09, 0.50, 11), (0.60, 0.09, 0.54, 9)]
        # vignette, dither
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        v = 1.0 - 0.30 * ((xx - 960) / 960) ** 2 - 0.42 * ((yy - 560) / 540) ** 2
        self.vig = np.clip(v, 0.5, 1.0)[..., None].astype(np.float32)
        self.dither = (np.random.default_rng(3).random((H, W, 1), dtype=np.float32) - 0.5) * (1.4 / 255)
        xs = np.linspace(0, 1.8, 4096).astype(np.float32)
        knee = 0.82
        ys = np.where(xs < knee, xs, 1 - (1 - knee) * np.exp(-(xs - knee) / (1 - knee)))
        self.tone = np.clip(ys ** (1 / 1.0) * 255.0, 0, 255).astype(np.float32)
        # pre-pass: fire brightness per frame (drives the room flicker)
        self.fire_mean = np.array([self.fire_field(i / FPS).mean() for i in range(0, NF, 3)], np.float32)
        self.fire_mean_avg = float(self.fire_mean.mean())
        print(f"init done in {time.time() - t0:.1f}s", file=sys.stderr)

    # ------------------------------------------------------------ fire
    def fire_field(self, t):
        nz = self.noise.shape
        tz = (t / T) * nz[0]
        u, v = self.u, self.v
        sway = 0.022 * math.sin(TAU * 3 * t / T + 0.4) + 0.012 * math.sin(TAU * 7 * t / T + 1.9)
        # low-frequency domain warp
        lw = map_coordinates(self.lownoise, [np.full(u.shape, (t / T) * 24), (v * 5 - 3 * t / T * 16) % 16, (u * 4) % 16], order=1, mode="grid-wrap")
        uu = u + (sway + 0.035 * lw) * v
        c1 = [np.full(u.shape, tz), v * nz[1] * 0.55 - (t / T) * nz[1] * 14, uu * nz[2] * 0.75]
        c2 = [np.full(u.shape, tz * 2 + 9), v * nz[1] * 1.15 - (t / T) * nz[1] * 30 + 21, uu * nz[2] * 1.6 + 17]
        n = map_coordinates(self.noise, c1, order=1, mode="grid-wrap") + 0.5 * map_coordinates(self.noise, c2, order=1, mode="grid-wrap")
        shape = np.zeros_like(u)
        for (u0, w0, h0, m) in self.tongue:
            h = h0 * (1 + 0.10 * math.sin(TAU * m * t / T + u0 * 9))
            col = np.exp(-((uu - u0) / w0) ** 2)
            shape = np.maximum(shape, col * np.clip(1 - v / h, 0, 1) ** 0.85)
        bed = np.exp(-((u - 0.5) / 0.30) ** 4) * np.clip(1 - v / 0.13, 0, 1)
        shape = np.maximum(shape, bed) * np.exp(-((uu - 0.5) / 0.33) ** 6)
        I = shape * 1.45 - np.maximum(0.40 + 0.30 * n, 0.07) * (0.15 + 1.30 * v)
        I *= np.clip(1 - (v - 0.62) / 0.26, 0, 1)
        return np.clip(I, 0, 1.25)

    def draw_fire(self, out, t, k):
        I = self.fire_field(t)
        idx = np.clip(I / 1.25 * 511, 0, 511).astype(np.int32)
        rgb = self.lut[idx]
        fx0, fy0, fx1, fy1 = self.FR
        big = cv2.resize(rgb, (fx1 - fx0, fy1 - fy0), interpolation=cv2.INTER_CUBIC)
        np.clip(big, 0, None, out=big)
        big *= self.open_mask[..., None] * 1.25
        out[fy0:fy1, fx0:fx1] += big
        # glow spilling out of the opening
        lum = cv2.resize(I, (45, 46), interpolation=cv2.INTER_AREA)
        gx0, gy0, gx1, gy1 = 560, 360, 1360, 1000
        cw, ch = (gx1 - gx0) // 8, (gy1 - gy0) // 8
        g = np.zeros((ch, cw), np.float32)
        ox, oy = (fx0 - gx0) // 8, (fy0 - gy0) // 8
        g[oy:oy + 46, ox:ox + 45] = lum
        g = cv2.GaussianBlur(g, (0, 0), 6.5)
        g = cv2.resize(g, (gx1 - gx0, gy1 - gy0), interpolation=cv2.INTER_CUBIC)
        out[gy0:gy1, gx0:gx1] += np.clip(g, 0, None)[..., None] * np.array([0.85, 0.36, 0.10], np.float32) * 0.85
        return I

    def draw_logs(self, out, t, k):
        fx0, fy0, fx1, fy1 = S.FIREBOX
        sl = (slice(760, 900), slice(780, 1140))
        light = (0.30 + 0.95 * k) * np.array([1.0, 0.55, 0.28], np.float32)
        a = self.logs_a[sl]
        out[sl] = out[sl] * (1 - a) + self.logs_pm[sl] * light
        em = self.ember[sl]
        tz = (t / T) * 24
        hh, ww = em.shape
        gy, gx = np.mgrid[0:hh // 10, 0:ww // 10].astype(np.float32)
        n = map_coordinates(self.lownoise, [np.full(gx.shape, tz), (gy * 0.6) % 16, (gx * 0.5) % 16], order=1, mode="grid-wrap")
        n = cv2.resize(n, (ww, hh), interpolation=cv2.INTER_CUBIC)
        pulse = np.clip(0.75 + 0.45 * n, 0.15, 1.6) * (0.75 + 0.35 * k)
        out[sl] += (em * pulse)[..., None] * np.array([1.0, 0.32, 0.05], np.float32) * 1.1

    def draw_sparks(self, out, t):
        spr, R = self.spark_spr
        top = S.FIREBOX[1] + 30
        for s in self.sparks:
            age = (t - s["ph"]) % T
            if age > s["life"]:
                continue
            y = s["y"] - s["vy"] * age + 40 * age * age * 0.0
            if y < top:
                continue
            x = s["x"] + s["dx"] * age + 6 * math.sin(age * s["w"] + s["wp"])
            b = (1 - age / s["life"]) ** 1.3 * (0.7 + 0.3 * math.sin(age * 40 + s["wp"]))
            add_sprite(out, x, y, spr, R, (1.0 * b * 1.6, 0.62 * b * 1.6, 0.22 * b * 1.6))

    # ------------------------------------------------------------ lights
    def sprite_for(self, r):
        key = int(round(r))
        if key not in self.spr_cache:
            self.spr_cache[key] = gauss_sprite(key * 1.0, key * 0.13, 2.4)
        return self.spr_cache[key]

    def draw_bulbs(self, out, t):
        for b in self.bulbs:
            br = b["base"] * (0.74 + 0.26 * math.sin(TAU * b["n"] * t / T + b["ph"]))
            if b["sparkle"]:
                br *= 0.6 + 1.1 * max(0.0, math.sin(TAU * b["sn"] * t / T + b["sph"])) ** 10
            spr, R = self.sprite_for(b["r"])
            c = b["c"]
            add_sprite(out, b["x"], b["y"], spr, R, (c[0] * br * 0.9, c[1] * br * 0.9, c[2] * br * 0.9))
        spr, R = self.star_spr
        sb = 0.42 + 0.08 * math.sin(TAU * 2 * t / T)
        add_sprite(out, S.TREE["cx"], S.TREE["top"] - 6, spr, R, (1.0 * sb, 0.82 * sb, 0.45 * sb))

    def flame(self, out, x, wick_y, k, t, waves, scale=1.0):
        n1 = loop_wave(t, waves) / 2.0
        n2 = loop_wave(t + 3.1, waves) / 2.0
        h = 30 * k * scale * (1 + 0.10 * n1)
        w = 7.5 * k * scale * (1 - 0.05 * n1)
        sway = 2.2 * n2 * scale
        R = int(h + 10)
        ys, xs = np.mgrid[-R:8, -14:15].astype(np.float32)
        vv = -ys / h
        prof = np.where(vv < 0.18, np.sqrt(np.clip(vv / 0.18, 0, 1)), np.clip(1 - (vv - 0.18) / 0.82, 0, 1) ** 0.75)
        hw = w * prof + 0.01
        dx = xs - sway * np.clip(vv, 0, 1) ** 1.5
        inside = np.clip(1 - np.abs(dx) / hw, 0, 1) * (vv > -0.05) * (vv < 1.0)
        a = np.clip(inside * 1.6, 0, 1) ** 0.8
        core = np.clip(1 - np.abs(dx) / (hw * 0.45 + 0.01), 0, 1) * (vv > 0.08) * (vv < 0.6)
        rgb = np.stack([a * 1.0 + core * 0.3, a * 0.62 + core * 0.45, a * 0.18 + core * 0.5], -1)
        blue = (np.clip(1 - vv / 0.14, 0, 1) * (vv > -0.04) * np.clip(1 - np.abs(dx) / (w * 0.8), 0, 1))[..., None] * np.array([0.10, 0.16, 0.45], np.float32)
        rgb = rgb * 1.5 + blue
        xi, yi = int(round(x)), int(round(wick_y))
        out[yi - R:yi + 8, xi - 14:xi + 15] += rgb.astype(np.float32)
        spr, Rh = self.halo
        hb = 0.20 * k * scale * (1 + 0.15 * n1)
        add_sprite(out, x, wick_y - h * 0.45, spr, Rh, (hb, hb * 0.66, hb * 0.32))
        return n1

    def draw_candles(self, out, t):
        acc = 0.0
        for i, (x, wy, k) in enumerate(S.CANDLES):
            acc += self.flame(out, x, wy, k, t, self.cand_waves[i])
        lx, ly = S.LANTERN
        acc += self.flame(out, lx, ly, 0.75, t, self.cand_waves[4])
        return acc / 5

    # ------------------------------------------------------------ snow, steam, cat
    def draw_snow(self, out, t):
        gx0, gy0, gx1, gy1 = S.GLASS
        pad = 20
        ax0, ay0, ax1, ay1 = gx0 - pad, gy0 - pad, gx1 + pad, gy1 + pad
        alpha = np.zeros((ay1 - ay0, ax1 - ax0), np.float32)
        span = (gy1 - gy0) + 80
        for f in self.snow:
            y = gy0 - 40 + ((f["y"] + f["c"] * t / T) % 1.0) * span
            x = f["x"] + f["amp"] * math.sin(TAU * f["m"] * t / T + f["ph"])
            r = 0.9 + 2.6 * f["z"]
            key = round(r * 2) / 2
            if key not in self.snow_spr:
                self.snow_spr[key] = gauss_sprite(key * 1.5)
            spr, R = self.snow_spr[key]
            max_sprite(alpha, x - ax0, y - ay0, spr, R, 0.45 + 0.5 * f["z"])
        ia = self.inv_a[ay0:ay1, ax0:ax1]
        a = (alpha * ia)[..., None]
        reg = out[ay0:ay1, ax0:ax1]
        reg *= (1 - a)
        reg += a * np.array([0.86, 0.90, 1.0], np.float32) * 0.72

    def draw_steam(self, out, t):
        mx, my = S.MUG
        for w in self.steam:
            for j in range(14):
                p = (j / 14 + w["rate"] * t / T) % 1.0
                h = p * 160
                x = mx + w["off"] + 14 * p * math.sin(TAU * (p * 1.3) + TAU * w["m"] * t / T + w["ph"])
                y = my - 4 - h
                r = 5 + 15 * p
                key = int(round(r))
                if key not in self.steam_spr:
                    self.steam_spr[key] = gauss_sprite(key)
                spr, R = self.steam_spr[key]
                a = 0.075 * math.sin(math.pi * p) ** 1.3
                add_sprite(out, x, y, spr, R, (a * 0.9, a * 0.82, a * 0.75))

    def draw_cat(self, out, t, k, g, cl):
        cx0, cy0, cx1, cy1 = S.CAT_BOX
        ch, cw = cy1 - cy0, cx1 - cx0
        br = math.sin(TAU * 12 * t / T)
        sy = 1 + 0.022 * br
        sx = 1 + 0.008 * br
        px, py = 1325 - cx0, 1050 - cy0
        M = np.float32([[sx, 0, (1 - sx) * px], [0, sy, (1 - sy) * py]])
        cat = cv2.warpAffine(self.cat_pm, M, (cw, ch), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        A, F, Tm, Cm = self.cat_light
        light = A + F * k + Tm * g + Cm * cl
        a = cat[..., 3:4]
        reg = out[cy0:cy1, cx0:cx1]
        reg *= (1 - a)
        reg += cat[..., :3] * light

    # ------------------------------------------------------------ frame
    def frame(self, t, cam_t=None, snow=True, fixed=None):
        i = int(round(t * FPS / 3)) % len(self.fire_mean)
        fm = self.fire_mean[i] / self.fire_mean_avg
        k = 0.80 + 0.20 * fm
        g = 1.0 + 0.05 * math.sin(TAU * 3 * t / T)
        if fixed:
            k, g = fixed
        out = self.P1 * k
        out += self.P0
        out += self.P2 * g
        cl_n = 0.0
        out += self.P3 * 1.0
        out *= ROOM_EXP                 # overnight: keep the room lamp-dark, let the fire and lights carry it
        if snow:
            self.draw_snow(out, t)
        self.draw_fire(out, t, k)
        self.draw_logs(out, t, k)
        self.draw_sparks(out, t)
        self.draw_cat(out, t, k, g, 1.0)
        self.draw_bulbs(out, t)
        self.draw_candles(out, t)
        self.draw_steam(out, t)
        # gentle camera breathing (zoom only ever >= 1.015, so edges never show)
        ct = t if cam_t is None else cam_t
        s = 1.026 + 0.010 * math.sin(TAU * ct / T)
        dx = 7 * math.sin(TAU * ct / T + 0.7)
        dy = 4 * math.sin(TAU * 2 * ct / T + 1.3)
        M = np.float32([[s, 0, (1 - s) * 960 + dx], [0, s, (1 - s) * 560 + dy]])
        out = cv2.warpAffine(out, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        out *= self.vig
        out += self.dither
        idx = np.clip(out * (4095 / 1.8), 0, 4095).astype(np.int32)
        return self.tone[idx].astype(np.uint8)


def main():
    h = Hearth()
    if sys.argv[1] == "--still":
        for spec in sys.argv[2:]:
            t, path = spec.split("=")
            img = h.frame(float(t))
            cv2.imwrite(path, cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
            print("wrote", path, file=sys.stderr)
        return
    if sys.argv[1] == "--video":
        path = sys.argv[2]
        crf = sys.argv[3] if len(sys.argv) > 3 else "21"
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
               "-c:v", "libx264", "-preset", "slow", "-tune", "film", "-crf", crf, "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1",
               "-g", "60", "-movflags", "+faststart", path]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        t0 = time.time()
        for i in range(NF):
            p.stdin.write(h.frame(i / FPS).tobytes())
            if i % 100 == 0:
                print(f"frame {i}/{NF}  {time.time() - t0:.0f}s", file=sys.stderr)
        p.stdin.close()
        p.wait()
        print("done", path, f"{time.time() - t0:.0f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
