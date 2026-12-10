#!/usr/bin/env python3
"""Stills + overlays for the courtyard holiday layer (written to ./out/season/).

  hearth-poster.jpg   frame used under the video and as the "living still" base
  fire-1.png, fire-2.png, tree-1.png   feathered crops cross-faded over the poster
  hearth-card.jpg     darkened scene behind the daytime holiday card
  lights-base.png, lights-g0..g2.png   string-light swag for the top edge (daytime)
  layers.json         crop rectangles (1920x1080 px) for season.json
"""
import json
import math
import os

import cv2
import numpy as np
import skia

import render as R
import scene as S

OUT = os.path.join(os.path.dirname(__file__), "out", "season")
os.makedirs(OUT, exist_ok=True)


def save_jpg(name, rgb, q=88):
    cv2.imwrite(os.path.join(OUT, name), cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, q, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])


def feathered_crop(rgb, rect, feather):
    x, y, w, h = rect
    crop = rgb[y:y + h, x:x + w]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy])
    a = np.clip(d / feather, 0, 1)
    a = a * a * (3 - 2 * a)
    rgba = np.dstack([crop, (a * 255).astype(np.uint8)])
    return rgba


def save_png(name, rgba):
    cv2.imwrite(os.path.join(OUT, name), cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA), [cv2.IMWRITE_PNG_COMPRESSION, 9])


def stills():
    h = R.Hearth()
    fixed = (1.0, 1.0)
    poster = h.frame(0.0, cam_t=0.0, snow=False, fixed=fixed)
    save_jpg("hearth-poster.jpg", poster)
    fire_rect = [600, 420, 720, 520]
    for i, t in enumerate([1.7, 3.9], 1):
        f = h.frame(t, cam_t=0.0, snow=False, fixed=fixed)
        save_png(f"fire-{i}.png", feathered_crop(f, fire_rect, 48))
    tree_rect = [20, 30, 560, 960]
    f = h.frame(13.3, cam_t=0.0, snow=False, fixed=fixed)
    save_png("tree-1.png", feathered_crop(f, tree_rect, 40))
    # card background: darker, a touch cooler, deepest in the middle where the words sit
    yy, xx = np.mgrid[0:S.H, 0:S.W].astype(np.float32)
    d = np.sqrt(((xx - 960) / 760) ** 2 + ((yy - 540) / 470) ** 2)
    shade = 0.30 + 0.18 * np.clip(d, 0, 1)
    card = poster.astype(np.float32) * shade[..., None]
    card = cv2.GaussianBlur(card, (0, 0), 2.2)
    save_jpg("hearth-card.jpg", np.clip(card, 0, 255).astype(np.uint8), 86)
    gx0, gy0, gx1, gy1 = S.GLASS
    # the window glass in output coordinates (camera fixed at its t=0 framing)
    s = 1.026 + 0.010 * math.sin(0.0)
    dx = 7 * math.sin(0.7)
    dy = 4 * math.sin(1.3)
    tx = lambda x: s * x + (1 - s) * 960 + dx
    ty = lambda y: s * y + (1 - s) * 560 + dy
    glass = [round(tx(gx0)), round(ty(gy0)), round(tx(gx1) - tx(gx0)), round(ty(gy1) - ty(gy0))]
    layers = {"fire": {"rect": fire_rect, "files": ["fire-1.png", "fire-2.png"]},
              "tree": {"rect": tree_rect, "files": ["tree-1.png"]},
              "glass": glass}
    json.dump(layers, open(os.path.join(OUT, "layers.json"), "w"), indent=1)
    return layers


# ---------------------------------------------------------------- string lights
LIGHT_COLORS = [("#d8322a", "#ff8a6a"), ("#e3ad3c", "#ffe08a"), ("#2f8f4e", "#8ef0a0"),
                ("#2fb7bd", "#9ff6fa"), ("#f1e3c4", "#fff6de")]


def lights():
    Wd, Hd = 3840, 84
    span, sag, y0 = 480, 24, 6
    base = skia.Surface(Wd, Hd)
    glows = [skia.Surface(Wd, Hd) for _ in range(3)]
    for g in glows:
        with g as c:
            c.clear(skia.Color4f(0, 0, 0, 0))
    bulbs = []
    with base as c:
        c.clear(skia.Color4f(0, 0, 0, 0))
        wire = skia.Path()
        for k in range(Wd // span + 1):
            xa = k * span
            wire.moveTo(xa, y0)
            wire.quadTo(xa + span / 2, y0 + 2 * sag, xa + span, y0)
        c.drawPath(wire, S.paint(S.hx("#000000", 0.55), stroke=4.5, blur=1.5))
        c.drawPath(wire, S.paint(S.hx("#1d3b26"), stroke=3.2))
        n_per = 6
        idx = 0
        for k in range(Wd // span):
            xa = k * span
            for j in range(n_per):
                t = (j + 0.5) / n_per
                x = xa + span * t
                y = y0 + 2 * sag * 2 * t * (1 - t) * 1.0
                bulbs.append((x, y, idx))
                idx += 1
        for (x, y, i) in bulbs:
            dark, lite = LIGHT_COLORS[i % len(LIGHT_COLORS)]
            # socket
            c.drawRoundRect(S.rect(x - 5, y - 1, 10, 13), 2, 2, S.paint(S.hx("#173020")))
            # C9 bulb (teardrop pointing down), unlit glass
            p = skia.Path()
            p.moveTo(x - 7, y + 12)
            p.cubicTo(x - 11, y + 22, x - 6, y + 34, x, y + 40)
            p.cubicTo(x + 6, y + 34, x + 11, y + 22, x + 7, y + 12)
            p.close()
            c.drawPath(p, S.paint(S.mix(S.hx(dark), S.hx("#000000"), 0.35)))
            c.drawPath(p, S.paint(S.hx("#ffffff", 0.18), stroke=1.2))
    for (x, y, i) in bulbs:
        dark, lite = LIGHT_COLORS[i % len(LIGHT_COLORS)]
        g = glows[i % 3]
        with g as c:
            c.drawCircle(x, y + 27, 30, S.paint(shader=S.rad(x, y + 27, 30, [S.hx(lite, 0.55), S.hx(lite, 0.18), S.hx(lite, 0.0)], [0, 0.45, 1])))
            p = skia.Path()
            p.moveTo(x - 7, y + 12)
            p.cubicTo(x - 11, y + 22, x - 6, y + 34, x, y + 40)
            p.cubicTo(x + 6, y + 34, x + 11, y + 22, x + 7, y + 12)
            p.close()
            c.drawPath(p, S.paint(shader=S.rad(x - 2, y + 22, 18, [S.hx("#ffffff"), S.hx(lite), S.hx(dark)], [0, 0.35, 1])))
    def png(name, surf):
        a = surf.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType, alphaType=skia.kUnpremul_AlphaType)
        save_png(name, a)
    png("lights-base.png", base)
    for k, g in enumerate(glows):
        png(f"lights-g{k}.png", g)


if __name__ == "__main__":
    layers = stills()
    lights()
    print(json.dumps(layers))
    for f in sorted(os.listdir(OUT)):
        print(f, os.path.getsize(os.path.join(OUT, f)))


def cards():
    """Backgrounds for the two extra daytime greeting cards: crops of the scene, enlarged and dimmed."""
    h = R.Hearth()
    f = h.frame(0.0, cam_t=0.0, snow=True, fixed=(1.0, 1.0)).astype(np.float32)
    for name, (x, y, w, hh) in {"card-tree.jpg": (0, 150, 1100, 619), "card-window.jpg": (900, 60, 1020, 574)}.items():
        big = cv2.GaussianBlur(cv2.resize(f[y:y + hh, x:x + w], (1920, 1080), interpolation=cv2.INTER_CUBIC), (0, 0), 1.6)
        yy, xx = np.mgrid[0:1080, 0:1920].astype(np.float32)
        d = np.sqrt(((xx - 960) / 800) ** 2 + ((yy - 540) / 480) ** 2)
        sh = 0.50 + 0.28 * np.clip(d, 0, 1)
        save_jpg(name, np.clip(big * sh[..., None], 0, 255).astype(np.uint8), 86)
